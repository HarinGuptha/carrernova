const assert = require('node:assert/strict');
const { test } = require('node:test');
const { ResumeProcessingWorker } = require('../lib/worker/resumeWorker.js');
const { ResumeAiProcessingError } = require('../lib/services/aiResume.js');

const resumeId = '10000000-0000-0000-0000-000000000301';
const userId = '00000000-0000-0000-0000-000000000301';
const jobId = '20000000-0000-0000-0000-000000000301';
const lockedAt = '2026-12-21T12:00:00.000Z';
const job = {
  job_id: jobId,
  user_id: userId,
  resume_id: resumeId,
  file_name: 'resume.pdf',
  mime_type: 'application/pdf',
  size_bytes: 8,
  storage_path: `${userId}/resumes/${resumeId}/resume.pdf`,
  attempt_count: 1,
  locked_at: lockedAt,
};

function createWorker({
  claimedJob = job,
  downloadedFile = new Blob([Buffer.from('%PDF-1.4')]),
  extractResumeText = async () => 'Readable resume text with education, skills, projects and experience.'.repeat(3),
  validateDocumentText = () => ({ isReadable: true, hasCareerSignals: true }),
  classifyAndExtractResume = async () => ({
    validation: { isResume: true },
    extraction: {
      fullName: 'Alex Candidate',
      headline: 'Software engineer',
      skills: ['TypeScript'],
      education: [],
      experience: [],
      projects: [],
      certifications: [],
    },
  }),
  hasMeaningfulExtraction = () => true,
  removeError = null,
  failureUpdateError = null,
} = {}) {
  const calls = [];
  let downloadCount = 0;
  let cleanupCount = 0;
  const rpc = async (name, args) => {
    calls.push({ name, args });
    if (name === 'claim_resume_processing_job') {
      return { data: claimedJob ? [claimedJob] : [], error: null };
    }
    if (name === 'fail_resume_processing_job') {
      return { data: failureUpdateError ? null : 'queued', error: failureUpdateError };
    }
    return { data: null, error: null };
  };
  const client = {
    rpc,
    storage: {
      from: () => ({
        download: async () => {
          downloadCount += 1;
          return { data: downloadedFile, error: null };
        },
        remove: async () => {
          cleanupCount += 1;
          return { data: [], error: removeError };
        },
      }),
    },
  };
  const logs = [];
  const worker = new ResumeProcessingWorker(client, 'server-test-key', {
    extractResumeText,
    validateDocumentText,
    classifyAndExtractResume,
    hasMeaningfulExtraction,
    logger: {
      info: (...args) => logs.push(['info', ...args]),
      warn: (...args) => logs.push(['warn', ...args]),
      error: (...args) => logs.push(['error', ...args]),
    },
  });
  return {
    worker,
    calls,
    logs,
    getDownloadCount: () => downloadCount,
    getCleanupCount: () => cleanupCount,
  };
}

test('claims and completes a PDF extraction without writing user-reviewed fields', async () => {
  const { worker, calls } = createWorker();

  assert.equal(await worker.processNext(), true);
  const completion = calls.find((call) => call.name === 'complete_resume_processing');

  assert.deepEqual(completion.args, {
    p_job_id: jobId,
    p_locked_at: lockedAt,
    p_extraction_status: 'ready',
    p_extracted_profile: {
      fullName: 'Alex Candidate',
      headline: 'Software engineer',
      skills: ['TypeScript'],
      education: [],
      experience: [],
      projects: [],
      certifications: [],
    },
    p_validation_message: null,
  });
  assert.equal('p_reviewed_profile' in completion.args, false);
});

test('completes with locally extracted sections when AI processing times out', async () => {
  const { worker, calls, logs } = createWorker({
    extractResumeText: async () => [
      'Education',
      'BSc Computer Science',
      'Skills',
      'Go, Rust',
      'Projects',
      'Campus platform',
      'Experience',
      'Software intern',
      'Certifications',
      'Cloud Engineer Certificate',
    ].join('\n'),
    classifyAndExtractResume: async () => {
      throw new ResumeAiProcessingError('openrouter_timeout');
    },
  });

  assert.equal(await worker.processNext(), true);
  const completion = calls.find((call) => call.name === 'complete_resume_processing');

  assert.equal(completion.args.p_extraction_status, 'ready');
  assert.equal(completion.args.p_extracted_profile.extractionSource, 'local_fallback');
  assert.equal(completion.args.p_extracted_profile.fullName, '');
  assert.equal(completion.args.p_extracted_profile.headline, '');
  assert.deepEqual(completion.args.p_extracted_profile.skills, ['Go', 'Rust']);
  assert.deepEqual(completion.args.p_extracted_profile.certifications, ['Cloud Engineer Certificate']);
  assert.equal(calls.some((call) => call.name === 'fail_resume_processing_job'), false);
  assert.equal(JSON.stringify(logs).includes('openrouter_timeout'), true);
});

test('uses local extraction when the AI response does not contain a usable profile', async () => {
  const { worker, calls } = createWorker({
    extractResumeText: async () => [
      'Education',
      'BSc Computer Science',
      'Skills',
      'TypeScript',
      'Projects',
      'Campus platform',
    ].join('\n'),
    classifyAndExtractResume: async () => ({
      validation: { isResume: false },
      extraction: {
        fullName: '',
        headline: '',
        skills: [],
        education: [],
        experience: [],
        projects: [],
        certifications: [],
      },
    }),
  });

  assert.equal(await worker.processNext(), true);
  const completion = calls.find((call) => call.name === 'complete_resume_processing');

  assert.equal(completion.args.p_extraction_status, 'ready');
  assert.equal(completion.args.p_extracted_profile.extractionSource, 'local_fallback');
  assert.deepEqual(completion.args.p_extracted_profile.education, ['BSc Computer Science']);
  assert.deepEqual(completion.args.p_extracted_profile.projects, ['Campus platform']);
  assert.equal(calls.some((call) => call.name === 'fail_resume_processing_job'), false);
});

test('marks mismatched MIME metadata invalid without downloading the object', async () => {
  const { worker, calls, getDownloadCount, getCleanupCount } = createWorker({
    claimedJob: { ...job, mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  });

  assert.equal(await worker.processNext(), true);
  assert.equal(getDownloadCount(), 0);
  assert.equal(calls.some((call) => call.name === 'complete_resume_processing'
    && call.args.p_extraction_status === 'invalid'), true);
  assert.equal(getCleanupCount(), 1);
});

test('rejects a storage path outside the claimed user and resume before downloading', async () => {
  const { worker, calls, getDownloadCount, getCleanupCount } = createWorker({
    claimedJob: { ...job, storage_path: `${userId}/resumes/another-resume/private.pdf` },
  });

  assert.equal(await worker.processNext(), true);
  assert.equal(getDownloadCount(), 0);
  assert.equal(getCleanupCount(), 0);
  assert.equal(calls.find((call) => call.name === 'complete_resume_processing').args.p_extraction_status, 'invalid');
});

test('logs a safe code when invalid object cleanup fails', async () => {
  const { worker, logs } = createWorker({
    removeError: new Error('storage path details must not be logged'),
    claimedJob: { ...job, mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  });

  assert.equal(await worker.processNext(), true);
  assert.equal(JSON.stringify(logs).includes('storage path details must not be logged'), false);
  assert.equal(JSON.stringify(logs).includes('invalid_object_cleanup_failed'), true);
});

test('marks an unreadable document invalid without sending it to the AI extractor', async () => {
  let aiCalled = false;
  const { worker, calls } = createWorker({
    extractResumeText: async () => { throw new Error('parser details must not be logged'); },
    classifyAndExtractResume: async () => {
      aiCalled = true;
      throw new Error('unexpected AI call');
    },
  });

  assert.equal(await worker.processNext(), true);
  assert.equal(aiCalled, false);
  assert.equal(calls.find((call) => call.name === 'complete_resume_processing').args.p_extraction_status, 'invalid');
  assert.equal(calls.some((call) => call.name === 'fail_resume_processing_job'), false);
});

test('schedules a retry for an AI service failure without exposing the error message', async () => {
  const { worker, calls, logs } = createWorker({
    classifyAndExtractResume: async () => { throw new Error('provider response contains private details'); },
  });

  assert.equal(await worker.processNext(), true);
  const failure = calls.find((call) => call.name === 'fail_resume_processing_job');

  assert.equal(failure.args.p_error_code, 'resume_processing_failed');
  assert.equal(failure.args.p_locked_at, lockedAt);
  assert.equal(failure.args.p_retry_delay_seconds, 15);
  assert.equal(failure.args.p_max_attempts, 5);
  assert.equal(JSON.stringify(logs).includes('provider response contains private details'), false);
});

test('preserves a safe AI provider error code for diagnosis', async () => {
  const { worker, calls, logs } = createWorker({
    classifyAndExtractResume: async () => {
      throw new ResumeAiProcessingError('openrouter_http_401');
    },
    hasMeaningfulExtraction: () => false,
  });

  assert.equal(await worker.processNext(), true);
  const failure = calls.find((call) => call.name === 'fail_resume_processing_job');

  assert.equal(failure.args.p_error_code, 'openrouter_http_401');
  assert.equal(JSON.stringify(logs).includes('openrouter_http_401'), true);
});

test('logs only a safe database error code when retry state cannot be saved', async () => {
  const { worker, logs } = createWorker({
    classifyAndExtractResume: async () => { throw new Error('private provider details'); },
    failureUpdateError: { code: '42501', message: 'private database details' },
  });

  await assert.rejects(worker.processNext(), /Unable to record the resume processing failure/);
  const serializedLogs = JSON.stringify(logs);

  assert.equal(serializedLogs.includes('42501'), true);
  assert.equal(serializedLogs.includes('private provider details'), false);
  assert.equal(serializedLogs.includes('private database details'), false);
});

test('rejects startup without the server-side AI key', () => {
  assert.throws(
    () => new ResumeProcessingWorker({}, ' '),
    /OPENROUTER_API_KEY is required/,
  );
});
