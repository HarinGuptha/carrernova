const assert = require('node:assert/strict');
const test = require('node:test');

const { buildPersonalizedRecommendations, scoreJob } = require('../lib/jobs/match.js');
const { fetchJobsForceIndiaJobs } = require('../lib/jobs/jobsforceindia.js');
const { fetchSupplementalJobs } = require('../lib/jobs/supplemental.js');

const candidate = {
  reviewedProfile: { skills: ['TypeScript'] },
  preferences: {
    targetRole: 'Software Engineer',
    domain: 'Information Technology',
    dreamCompany: 'Google',
    location: 'England',
    workMode: 'On-site',
    experienceLevel: '0–2 years',
    locationDetails: {
      country: 'United Kingdom',
      countryCode: 'GB',
    },
  },
};

function job(overrides = {}) {
  return {
    id: 'test-job',
    source: 'company',
    sourceJobId: 'test-job',
    title: 'Junior Software Engineer',
    description: 'Build software products.',
    location: 'London, England',
    country: 'United Kingdom',
    countryCode: 'GB',
    workMode: 'onsite',
    employmentType: 'full-time',
    requiredSkills: ['TypeScript'],
    requiredQualifications: [],
    preferredSkills: [],
    qualifications: [],
    preferredQualifications: [],
    fetchedAt: '2026-01-01T00:00:00.000Z',
    isActive: true,
    searchText: 'junior software engineer london england',
    ...overrides,
  };
}

test('excludes on-site jobs outside the candidate country', () => {
  const indiaJob = job({
    location: 'Mumbai, India',
    country: 'India',
    countryCode: 'IN',
    searchText: 'software engineer mumbai india',
  });

  assert.equal(scoreJob(indiaJob, candidate), null);
});

test('excludes known mid-level roles for a 0–2 years preference', () => {
  const midLevelJob = job({
    title: 'Mid-Level Software Developer',
    seniority: 'Mid-Level',
    requiredExperience: '2-5 years',
  });

  assert.equal(scoreJob(midLevelJob, candidate), null);
});

test('excludes otherwise junior roles when explicit experience exceeds the selected range', () => {
  const experienceMismatch = job({ requiredExperience: '3+ years' });

  assert.equal(scoreJob(experienceMismatch, candidate), null);
});

test('excludes jobs when the selected work mode is not stated by the provider', () => {
  const unknownWorkMode = job({ workMode: 'unknown' });

  assert.equal(scoreJob(unknownWorkMode, candidate), null);
});

test('excludes jobs that do not match the saved employment type', () => {
  const internshipCandidate = {
    ...candidate,
    preferences: { ...candidate.preferences, employmentType: 'Internship' },
  };

  assert.equal(scoreJob(job({ employmentType: 'full-time' }), internshipCandidate), null);
  assert.ok(scoreJob(job({ employmentType: 'Internship' }), internshipCandidate));
});

test('keeps verified location, work-mode, and experience matches eligible', () => {
  assert.ok(scoreJob(job(), candidate));
});

test('excludes remote roles whose stated eligibility excludes the candidate country', () => {
  const restrictedRemoteJob = job({
    title: 'Junior Remote Software Engineer',
    workMode: 'remote',
    location: 'Remote',
    country: 'United States',
    countryCode: 'US',
    remoteEligibility: 'United States only',
    searchText: 'junior remote software engineer united states only',
  });

  assert.equal(scoreJob(restrictedRemoteJob, candidate), null);
});

test('excludes remote jobs with a known different country even when country codes are missing', () => {
  const remoteCandidate = {
    ...candidate,
    preferences: {
      ...candidate.preferences,
      workMode: 'Remote',
      locationDetails: { country: 'United Kingdom' },
    },
  };
  const indiaRemoteJob = job({
    title: 'Junior Remote Software Engineer',
    workMode: 'remote',
    location: 'Remote',
    country: 'India',
    countryCode: undefined,
    searchText: 'junior remote software engineer india',
  });

  assert.equal(scoreJob(indiaRemoteJob, remoteCandidate), null);
});

test('allows an explicitly worldwide remote job despite its source country field', () => {
  const remoteCandidate = {
    ...candidate,
    preferences: { ...candidate.preferences, workMode: 'Remote' },
  };
  const worldwideRemoteJob = job({
    title: 'Junior Remote Software Engineer',
    workMode: 'remote',
    location: 'Remote',
    country: 'United States',
    countryCode: 'US',
    remoteEligibility: 'Worldwide',
    searchText: 'junior remote software engineer worldwide',
  });

  assert.ok(scoreJob(worldwideRemoteJob, remoteCandidate));
});

test('reuses the existing match threshold and company-diversified ranking', () => {
  const jobs = [
    job({ id: 'job-a', companyId: 'same-company', companyName: 'Same Company' }),
    job({ id: 'job-b', companyId: 'same-company', companyName: 'Same Company' }),
    job({ id: 'job-c', companyId: 'other-company', companyName: 'Other Company' }),
    job({ id: 'job-ineligible', location: 'Toronto, Canada', country: 'Canada', countryCode: 'CA' }),
  ];

  const result = buildPersonalizedRecommendations(candidate, jobs);

  assert.deepEqual(result.recommendations.map((recommendation) => recommendation.jobId), [
    'job-a',
    'job-c',
    'job-b',
  ]);
  assert.equal(result.recommendations.some((recommendation) => recommendation.jobId === 'job-ineligible'), false);
  assert.equal(
    result.recommendations[0].matchScore,
    scoreJob(jobs[0], candidate).matchScore,
  );
});

test('does not send non-Indian cities to India-only job providers', async () => {
  const criteria = {
    countryCode: 'GB',
    country: 'United Kingdom',
    city: 'London',
  };

  assert.deepEqual(await fetchJobsForceIndiaJobs(criteria), []);
  assert.deepEqual(await fetchSupplementalJobs('101careers', criteria), []);
  assert.deepEqual(await fetchSupplementalJobs('egig', criteria), []);
});
