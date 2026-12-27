const assert = require('node:assert/strict');
const { test } = require('node:test');
const { RecommendationProcessingWorker } = require('../lib/worker/recommendationWorker.js');

const userId = '00000000-0000-0000-0000-000000000601';
const jobId = '20000000-0000-0000-0000-000000000601';
const lockedAt = '2026-12-21T12:00:00.000Z';
const claimedJob = {
  job_id: jobId,
  user_id: userId,
  attempt_count: 1,
  locked_at: lockedAt,
};
const profile = {
  preferences: {
    targetRole: 'Software Engineer',
    domain: 'Technology',
    location: 'London',
    workMode: 'Remote',
    experienceLevel: '0-2 years',
    locationDetails: { city: 'London', country: 'United Kingdom', countryCode: 'GB' },
  },
  reviewed_profile: { skills: ['TypeScript'] },
};
const recommendation = {
  jobId: 'greenhouse_123',
  matchScore: 80,
  matchedSkills: ['TypeScript'],
  missingSkills: ['PostgreSQL'],
  matchReasons: ['Target role matches'],
  source: 'greenhouse',
  sourceJobId: '123',
  title: 'Software Engineer',
  companyName: 'Example Co',
  description: 'Build software.',
  applicationUrl: 'https://example.test/apply',
  workMode: 'remote',
  employmentType: 'full-time',
  requiredSkills: ['TypeScript', 'PostgreSQL'],
  searchText: 'software engineer example co',
  fetchedAt: '2026-12-21T11:00:00.000Z',
  isActive: true,
};

function createWorker({
  claimed = claimedJob,
  loadedProfile = profile,
  profileSnapshots = [loadedProfile],
  profileError = null,
  fetchResult = { jobs: [], failures: [], successfulSources: ['greenhouse'] },
  fetchError = null,
  recommendations = [recommendation],
  matchDiagnostics = {},
  buildRecommendations,
} = {}) {
  const calls = [];
  const profileFilters = [];
  const fetchCriteria = [];
  const candidates = [];
  let profileLoadIndex = 0;
  let fetchCount = 0;
  const rpc = async (name, args) => {
    calls.push({ name, args });
    if (name === 'claim_recommendation_generation_job') {
      return { data: claimed ? [claimed] : [], error: null };
    }
    if (name === 'fail_recommendation_generation_job') {
      return { data: 'queued', error: null };
    }
    return { data: recommendations.length, error: null };
  };
  const profileQuery = {
    select: () => profileQuery,
    eq: (_column, value) => {
      profileFilters.push(value);
      return profileQuery;
    },
    maybeSingle: async () => ({
      data: profileSnapshots[Math.min(profileLoadIndex++, profileSnapshots.length - 1)],
      error: profileError,
    }),
  };
  const client = {
    rpc,
    from: () => profileQuery,
  };
  const logs = [];
  const worker = new RecommendationProcessingWorker(client, {
    fetchJobs: async (criteria) => {
      fetchCriteria.push(criteria);
      fetchCount += 1;
      if (fetchError) throw fetchError;
      return fetchResult;
    },
    buildRecommendations: (candidate, jobs) => {
      candidates.push(candidate);
      if (buildRecommendations) return buildRecommendations(candidate, jobs);
      return {
        recommendations,
        diagnostics: {
          locationRejected: 0,
          locationEligible: 0,
          workModeRejected: 0,
          workModeEligible: 0,
          roleDomainRejected: 0,
          experienceRejected: 0,
          domainRelevant: 0,
          roleRelevant: 0,
          experienceCompatible: 0,
          skillRelevant: 0,
          ...matchDiagnostics,
        },
        sourceEligible: new Map(recommendations.map((item) => [item.source, recommendations.length])),
        sourceRelevant: new Map(),
        companyCounts: new Map(),
        scoredRecommendationCount: recommendations.length,
      };
    },
    logger: {
      info: (...args) => logs.push(['info', ...args]),
      warn: (...args) => logs.push(['warn', ...args]),
      error: (...args) => logs.push(['error', ...args]),
    },
  });

  return { worker, calls, profileFilters, fetchCriteria, candidates, logs, getFetchCount: () => fetchCount };
}

test('claims a job, loads its owner profile, and saves recommendations under the claimed job', async () => {
  const { worker, calls, profileFilters } = createWorker();

  assert.equal(await worker.processNext(), true);
  assert.deepEqual(profileFilters, [userId, userId]);
  const completion = calls.find((call) => call.name === 'complete_recommendation_generation_job');
  assert.deepEqual(completion.args, {
    p_job_id: jobId,
    p_locked_at: lockedAt,
    p_recommendations: [{
      job_id: 'greenhouse_123',
      source: 'greenhouse',
      source_job_id: '123',
      match_score: 80,
      matched_skills: ['TypeScript'],
      missing_skills: ['PostgreSQL'],
      match_reasons: ['Target role matches'],
      job_snapshot: recommendation,
    }],
    p_remove_stale: true,
    p_failed_sources: [],
  });
  assert.equal('p_user_id' in completion.args, false);
});

test('refetches with the latest profile when preferences change during provider fetching', async () => {
  const japanProfile = {
    ...profile,
    preferences: {
      ...profile.preferences,
      location: 'Japan',
      employmentType: 'Internship',
      locationDetails: { city: 'Tokyo', country: 'Japan', countryCode: 'JP' },
    },
  };
  const { worker, calls, fetchCriteria, candidates } = createWorker({
    profileSnapshots: [profile, japanProfile, japanProfile],
  });

  assert.equal(await worker.processNext(), true);
  assert.equal(fetchCriteria.length, 2);
  assert.equal(fetchCriteria[0].countryCode, 'GB');
  assert.equal(fetchCriteria[1].countryCode, 'JP');
  assert.equal(fetchCriteria[1].employmentType, 'Internship');
  assert.equal(candidates[1].preferences.location, 'Japan');
  assert.equal(calls.some((call) => call.name === 'complete_recommendation_generation_job'), true);
});

test('refetches when employment type changes during provider fetching', async () => {
  const updatedProfile = {
    ...profile,
    preferences: { ...profile.preferences, employmentType: 'Internship' },
  };
  const { worker, fetchCriteria } = createWorker({
    profileSnapshots: [profile, updatedProfile, updatedProfile],
  });

  assert.equal(await worker.processNext(), true);
  assert.equal(fetchCriteria.length, 2);
  assert.equal(fetchCriteria[1].employmentType, 'Internship');
});

test('logs aggregate matching drop-off counts without candidate details', async () => {
  const { worker, logs } = createWorker({
    fetchResult: {
      jobs: [{ id: 'one' }, { id: 'two' }, { id: 'three' }],
      failures: [],
      successfulSources: ['greenhouse'],
    },
    matchDiagnostics: {
      locationRejected: 1,
      locationEligible: 2,
      workModeRejected: 1,
      workModeEligible: 1,
      roleDomainRejected: 0,
      experienceRejected: 0,
    },
  });

  assert.equal(await worker.processNext(), true);
  const diagnosticLog = logs.find(([level, message]) => (
    level === 'info' && message === '[RecommendationWorker] Match diagnostics.'
  ));

  assert.deepEqual(diagnosticLog[2], {
    jobId,
    jobsFetched: 3,
    locationRejected: 1,
    locationEligible: 2,
    workModeRejected: 1,
    workModeEligible: 1,
    roleDomainRejected: 0,
    experienceRejected: 0,
    eligibleBeforeScoreThreshold: 1,
    scoreThresholdPassed: 1,
    recommendationCount: 1,
  });
});

test('keeps recommendations from failed sources while processing successful sources', async () => {
  const { worker, calls } = createWorker({
    fetchResult: {
      jobs: [],
      failures: ['greenhouse:airbnb'],
      successfulSources: ['remotive'],
    },
  });

  assert.equal(await worker.processNext(), true);
  const completion = calls.find((call) => call.name === 'complete_recommendation_generation_job');
  assert.equal(completion.args.p_remove_stale, false);
  assert.deepEqual(completion.args.p_failed_sources, ['greenhouse:airbnb']);
  assert.equal(calls.some((call) => call.name === 'fail_recommendation_generation_job'), false);
});

test('retries when every provider failed without overwriting existing recommendations', async () => {
  const { worker, calls } = createWorker({
    claimed: { ...claimedJob, attempt_count: 3 },
    fetchResult: { jobs: [], failures: ['greenhouse:airbnb'], successfulSources: [] },
  });

  assert.equal(await worker.processNext(), true);
  assert.equal(calls.some((call) => call.name === 'complete_recommendation_generation_job'), false);
  const failure = calls.find((call) => call.name === 'fail_recommendation_generation_job');
  assert.equal(failure.args.p_error_code, 'all_job_sources_failed');
  assert.equal(failure.args.p_retry_delay_seconds, 60);
  assert.equal(failure.args.p_max_attempts, 5);
});

test('clears stale recommendations without fetching providers when the profile is incomplete', async () => {
  const { worker, calls, getFetchCount } = createWorker({
    loadedProfile: { preferences: {}, reviewed_profile: {} },
  });

  assert.equal(await worker.processNext(), true);
  assert.equal(getFetchCount(), 0);
  const completion = calls.find((call) => call.name === 'complete_recommendation_generation_job');
  assert.deepEqual(completion.args.p_recommendations, []);
  assert.equal(completion.args.p_remove_stale, true);
});

test('does not expose provider error details in worker logs', async () => {
  const { worker, calls, logs } = createWorker({
    fetchError: new Error('provider response includes sensitive URL data'),
  });

  assert.equal(await worker.processNext(), true);
  assert.equal(calls.some((call) => call.name === 'fail_recommendation_generation_job'), true);
  assert.equal(JSON.stringify(logs).includes('sensitive URL data'), false);
});
