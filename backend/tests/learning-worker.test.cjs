const assert = require('node:assert/strict');
const test = require('node:test');
const { LearningProcessingWorker } = require('../lib/worker/learningWorker.js');

const userId = '00000000-0000-0000-0000-000000000701';
const jobId = '20000000-0000-0000-0000-000000000701';
const lockedAt = '2026-12-25T10:00:00.000Z';

function createWorker({
  jobType = 'learning_generation',
  upsertError = null,
  completionError = null,
  failureError = null,
} = {}) {
  const calls = [];
  const logs = [];
  const writtenPlans = [];
  const job = {
    job_id: jobId,
    user_id: userId,
    job_type: jobType,
    payload: jobType === 'learning_assistant' ? { question: 'What should I study today?' } : {},
    attempt_count: 1,
    locked_at: lockedAt,
  };
  const profile = {
    preferences: { targetRole: 'Backend Developer' },
    reviewed_profile: {
      skills: ['JavaScript'],
      projects: ['Built a JavaScript API'],
      experience: [],
    },
  };

  const rpc = async (name, args) => {
    calls.push({ name, args });
    if (name === 'claim_learning_jobs') return { data: [job], error: null };
    if (name === 'complete_learning_job') return { data: null, error: completionError };
    if (name === 'fail_learning_job') return { data: null, error: failureError };
    throw new Error(`Unexpected RPC: ${name}`);
  };

  const from = (table) => {
    let queryData = null;
    const query = {
      select: () => query,
      eq: () => query,
      order: () => query,
      limit: async () => ({ data: table === 'job_recommendations' ? [] : queryData, error: null }),
      maybeSingle: async () => ({ data: queryData, error: null }),
      upsert: async (value) => {
        writtenPlans.push(value);
        return { data: null, error: upsertError };
      },
    };
    if (table === 'profiles') queryData = profile;
    return query;
  };

  const worker = new LearningProcessingWorker({ rpc, from }, {
    logger: {
      info: (...args) => logs.push(['info', ...args]),
      warn: (...args) => logs.push(['warn', ...args]),
      error: (...args) => logs.push(['error', ...args]),
    },
  });
  return { worker, calls, logs, writtenPlans };
}

test('claims a learning plan job, persists the plan, and records completion', async () => {
  const { worker, calls, writtenPlans, logs } = createWorker();

  assert.equal(await worker.processNext(), true);
  assert.equal(writtenPlans.length, 1);
  assert.equal(writtenPlans[0].user_id, userId);
  assert.equal(writtenPlans[0].plan.targetRole, 'Backend Developer');
  assert.equal(calls.some((call) => call.name === 'complete_learning_job'), true);
  assert.equal(logs.some(([level, message]) => level === 'info' && message.includes('Learning job completed')), true);
});

test('records a safe failure when learning-plan persistence fails', async () => {
  const { worker, calls, logs } = createWorker({
    upsertError: { code: '42501', message: 'private database detail' },
    failureError: { code: '08006', message: 'another private database detail' },
  });

  assert.equal(await worker.processNext(), true);
  const failedJob = calls.find((call) => call.name === 'fail_learning_job');
  assert.equal(failedJob.args.p_error_code, 'learning_plan_persist_failed');
  assert.equal(logs.some(([level, message]) => level === 'error' && message.includes('Could not record learning job failure')), true);
  assert.equal(JSON.stringify(logs).includes('private database detail'), false);
});

test('records a failure if a completion RPC reports an error', async () => {
  const { worker, calls } = createWorker({
    completionError: { code: 'XX000' },
  });

  assert.equal(await worker.processNext(), true);
  const failedJob = calls.find((call) => call.name === 'fail_learning_job');
  assert.equal(failedJob.args.p_error_code, 'learning_job_completion_failed');
});
