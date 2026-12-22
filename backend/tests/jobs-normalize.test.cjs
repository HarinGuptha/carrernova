const assert = require('node:assert/strict');
const test = require('node:test');

const { toRawJob: greenhouseToRawJob } = require('../lib/jobs/greenhouse.js');
const { toRawJob: leverToRawJob } = require('../lib/jobs/lever.js');
const { toRawJob: ashbyToRawJob } = require('../lib/jobs/ashby.js');
const { toRawJob: externalToRawJob } = require('../lib/jobs/external.js');
const { toRaw: supplementalToRawJob } = require('../lib/jobs/supplemental.js');
const { toRawJob: jobsForceToRawJob } = require('../lib/jobs/jobsforceindia.js');
const { normalizeJob } = require('../lib/jobs/normalize.js');

const fetchedAt = '2026-12-21T00:00:00.000Z';
const config = {
  source: 'company',
  boardIdentifier: 'sample',
  enabled: true,
};

function normalize(raw, source = 'company', extraConfig = {}) {
  return normalizeJob(raw, { ...config, source, ...extraConfig }, fetchedAt);
}

test('normalizes only evidence-backed fields and keeps job and application URLs distinct', () => {
  const job = normalize({
    sourceJobId: 'posting-1',
    title: 'Senior Software Engineer',
    jobUrl: 'https://jobs.example/roles/1',
    applicationUrl: 'https://apply.example/roles/1',
    description: '<h2>Requirements</h2><ul><li>5+ years of experience</li><li>TypeScript and React required</li></ul><h2>Nice to have</h2><ul><li>Python experience</li></ul><p>Salary: USD 130,000 - USD 160,000 per year</p>',
  });

  assert.ok(job);
  assert.equal(job.source, 'company');
  assert.equal(job.sourceJobId, 'posting-1');
  assert.equal(job.fetchedAt, fetchedAt);
  assert.equal(job.isActive, true);
  assert.equal(job.jobUrl, 'https://jobs.example/roles/1');
  assert.equal(job.applicationUrl, 'https://apply.example/roles/1');
  assert.equal(job.companyName, undefined);
  assert.equal(job.companyId, undefined);
  assert.equal(job.location, undefined);
  assert.equal(job.workMode, 'unknown');
  assert.equal(job.employmentType, 'unknown');
  assert.equal(job.seniority, 'Senior');
  assert.equal(job.requiredExperience, '5+ years of experience');
  assert.deepEqual(job.requiredSkills, ['TypeScript', 'React']);
  assert.deepEqual(job.preferredSkills, ['Python']);
  assert.equal(job.currency, 'USD');
  assert.match(job.compensation, /USD 130,000 - USD 160,000/);
});

test('does not classify incidental description mentions as requirements or salary', () => {
  const job = normalize({
    sourceJobId: 'posting-2',
    title: 'Product Designer',
    jobUrl: 'https://jobs.example/roles/2',
    description: 'Our product team uses Python. The company raised $150,000 in funding.',
    employmentType: 'temporary',
    workMode: 'flexible schedule',
    isActive: false,
  });

  assert.ok(job);
  assert.deepEqual(job.requiredSkills, []);
  assert.equal(job.preferredSkills, undefined);
  assert.equal(job.requiredExperience, undefined);
  assert.equal(job.compensation, undefined);
  assert.equal(job.currency, undefined);
  assert.equal(job.employmentType, 'temporary');
  assert.equal(job.workMode, 'flexible schedule');
  assert.equal(job.isActive, false);
  assert.equal(job.applicationUrl, undefined);
});

test('extracts labeled description fields and respects explicit negative statements', () => {
  const labeled = normalize({
    sourceJobId: 'posting-labeled',
    title: 'Engineer',
    jobUrl: 'https://jobs.example/labeled',
    description: 'Location: London\nDepartment: Product\nTeam: Core\nWork mode: Hybrid\nEmployment type: Fixed term\nCountry code: gb\nRequired experience: Minimum 3 years',
  });
  assert.ok(labeled);
  assert.equal(labeled.location, 'London');
  assert.equal(labeled.department, 'Product');
  assert.equal(labeled.team, 'Core');
  assert.equal(labeled.workMode, 'hybrid');
  assert.equal(labeled.employmentType, 'Fixed term');
  assert.equal(labeled.countryCode, 'GB');
  assert.equal(labeled.requiredExperience, 'Minimum 3 years');

  const negative = normalize({
    sourceJobId: 'posting-negative',
    title: 'Engineer',
    jobUrl: 'https://jobs.example/negative',
    workMode: 'not remote',
    description: '<h2>Requirements</h2><ul><li>Python is not required</li><li>Not required: 5 years of experience</li></ul>',
  });
  assert.ok(negative);
  assert.equal(negative.workMode, 'not remote');
  assert.deepEqual(negative.requiredSkills, []);
  assert.equal(negative.requiredExperience, undefined);
});

test('keeps skills and qualifications under ambiguous headings unclassified', () => {
  const job = normalize({
    sourceJobId: 'posting-ambiguous',
    title: 'Engineer',
    jobUrl: 'https://jobs.example/ambiguous',
    description: '<h2>Qualifications</h2><ul><li>Bachelor degree in engineering</li></ul><h2>Skills</h2><ul><li>Python</li></ul>',
  });

  assert.ok(job);
  assert.deepEqual(job.requiredSkills, []);
  assert.deepEqual(job.skills, ['Python']);
  assert.deepEqual(job.qualifications, ['Bachelor degree in engineering']);
  assert.equal(job.requiredQualifications, undefined);
  assert.equal(job.preferredQualifications, undefined);
});

test('Greenhouse mapping preserves job, department, office and custom metadata fields', () => {
  const raw = greenhouseToRawJob({
    id: 12,
    title: 'Data Engineer',
    absolute_url: 'https://boards.greenhouse.io/acme/jobs/12',
    location: { name: 'New York' },
    offices: [{ name: 'New York' }, { name: 'London' }],
    departments: [{ name: 'Data' }],
    content: '<p>Build pipelines</p>',
    updated_at: '2026-12-20T12:00:00Z',
    metadata: [
      { name: 'Work mode', value: 'Hybrid' },
      { name: 'Required skills', value: ['SQL'] },
      { name: 'Preferred qualifications', value: ['Cloud experience'] },
    ],
  }, { ...config, companyId: 'acme', companyName: 'Acme' });

  const job = normalize(raw, 'greenhouse', { companyId: 'acme', companyName: 'Acme' });
  assert.ok(job);
  assert.equal(job.sourceJobId, '12');
  assert.equal(job.jobUrl, 'https://boards.greenhouse.io/acme/jobs/12');
  assert.equal(job.applicationUrl, job.jobUrl);
  assert.equal(job.department, 'Data');
  assert.deepEqual(job.secondaryLocations, ['London']);
  assert.equal(job.workMode, 'hybrid');
  assert.deepEqual(job.requiredSkills, ['SQL']);
  assert.deepEqual(job.preferredQualifications, ['Cloud experience']);
  assert.equal(job.updatedAt, '2026-12-20T12:00:00Z');
});

test('Lever mapping retains distinct hosted and apply links plus all locations and categories', () => {
  const raw = leverToRawJob({
    id: 'lever-1',
    text: 'Backend Engineer',
    hostedUrl: 'https://jobs.lever.co/acme/lever-1',
    applyUrl: 'https://jobs.lever.co/acme/lever-1/apply',
    categories: {
      location: 'Toronto',
      allLocations: ['Toronto', 'Vancouver'],
      department: 'Engineering',
      team: 'Platform',
      commitment: 'Full-time',
      level: 'Senior',
    },
    workplaceType: 'Hybrid',
    descriptionPlain: 'Build APIs',
  }, { ...config, companyName: 'Acme' });

  const job = normalize(raw, 'lever', { companyId: 'acme', companyName: 'Acme' });
  assert.ok(job);
  assert.equal(job.jobUrl, 'https://jobs.lever.co/acme/lever-1');
  assert.equal(job.applicationUrl, 'https://jobs.lever.co/acme/lever-1/apply');
  assert.deepEqual(job.secondaryLocations, ['Vancouver']);
  assert.equal(job.department, 'Engineering');
  assert.equal(job.team, 'Platform');
  assert.equal(job.workMode, 'hybrid');
  assert.equal(job.employmentType, 'full-time');
  assert.equal(job.seniority, 'Senior');
});

test('Ashby mapping keeps remote eligibility, secondary locations and published compensation', () => {
  const raw = ashbyToRawJob({
    id: 'ashby-1',
    title: 'Product Engineer',
    jobUrl: 'https://jobs.ashbyhq.com/acme/ashby-1',
    applyUrl: 'https://jobs.ashbyhq.com/acme/ashby-1/application',
    location: 'Remote',
    secondaryLocations: [{ location: 'Canada' }],
    workplaceType: 'Remote',
    employmentType: 'Full-time',
    department: 'Product',
    team: 'Core',
    descriptionPlain: 'Build product features',
    publishedAt: '2026-12-20T12:00:00Z',
    isListed: true,
    compensation: {
      compensationTierSummary: 'USD 140,000 - 180,000 annually',
      compensationTiers: [{ currencyCode: 'USD' }],
    },
  }, { ...config, companyName: 'Acme' });

  const job = normalize(raw, 'ashby', { companyId: 'acme', companyName: 'Acme' });
  assert.ok(job);
  assert.equal(job.jobUrl, 'https://jobs.ashbyhq.com/acme/ashby-1');
  assert.equal(job.applicationUrl, 'https://jobs.ashbyhq.com/acme/ashby-1/application');
  assert.deepEqual(job.secondaryLocations, ['Canada']);
  assert.equal(job.workMode, 'remote');
  assert.equal(job.compensation, 'USD 140,000 - 180,000 annually');
  assert.equal(job.currency, 'USD');
  assert.equal(job.publishedAt, '2026-12-20T12:00:00Z');
  assert.equal(job.isActive, true);
});

test('aggregator mappers do not invent company names or locations', () => {
  const external = externalToRawJob({
    id: 'remote-1',
    title: 'Remote Developer',
    url: 'https://remote.example/jobs/1',
    applicationUrl: 'https://apply.example/jobs/1',
    locationRestrictions: ['Canada'],
  }, 'remoteok');
  assert.ok(external);
  const externalJob = normalize(external, 'remoteok');
  assert.ok(externalJob);
  assert.equal(externalJob.companyName, undefined);
  assert.equal(externalJob.companyId, undefined);
  assert.equal(externalJob.location, undefined);
  assert.equal(externalJob.remoteEligibility, 'Canada');
  assert.equal(externalJob.jobUrl, 'https://remote.example/jobs/1');
  assert.equal(externalJob.applicationUrl, 'https://apply.example/jobs/1');

  const supplemental = supplementalToRawJob({
    id: 'supp-1',
    title: 'Analyst',
    apply_url: 'https://apply.example/supp-1',
  }, 'activevacancies');
  assert.ok(supplemental);
  const supplementalJob = normalize(supplemental, 'activevacancies');
  assert.ok(supplementalJob);
  assert.equal(supplementalJob.companyName, undefined);
  assert.equal(supplementalJob.location, undefined);
});

test('all remote aggregator providers retain their provider-specific input fields', () => {
  const fixtures = [
    ['himalayas', {
      guid: 'him-1',
      title: 'Platform Engineer',
      url: 'https://himalayas.app/jobs/him-1',
      applicationLink: 'https://apply.example/him-1',
      locationRestrictions: ['Canada'],
      pubDate: 1797854400,
    }],
    ['remoteok', {
      id: 101,
      position: 'Remote Analyst',
      url: 'https://remoteok.com/remote-jobs/101',
      company_name: 'Example Co',
      location: 'Canada',
      tags: ['data'],
    }],
    ['jobicy', {
      id: 'jobicy-1',
      jobTitle: 'Design Engineer',
      url: 'https://jobicy.com/jobs/jobicy-1',
      apply_url: 'https://apply.example/jobicy-1',
      companyName: 'Design Co',
      jobGeo: 'Canada',
      jobDescription: 'Design systems',
      jobType: ['Full-time'],
      salaryMin: 110000,
      salaryMax: 140000,
      salaryCurrency: 'CAD',
      salaryPeriod: 'year',
    }],
    ['remotive', {
      id: 'remotive-1',
      title: 'Support Engineer',
      url: 'https://remotive.com/remote-jobs/remotive-1',
      company_name: 'Support Co',
      candidate_required_location: 'United States',
      description: 'Support customers',
      job_type: 'Full-time',
      minSalary: 70000,
      maxSalary: 90000,
      currency: 'USD',
    }],
  ];

  for (const [source, payload] of fixtures) {
    const raw = externalToRawJob(payload, source);
    assert.ok(raw, `${source} mapper should retain a listing with a URL`);
    const job = normalize(raw, source);
    assert.ok(job, `${source} listing should normalize`);
    assert.equal(job.source, source);
    assert.ok(job.jobUrl || job.applicationUrl);
  }

  const jobicy = normalize(externalToRawJob(fixtures[2][1], 'jobicy'), 'jobicy');
  assert.equal(jobicy.employmentType, 'full-time');
  assert.equal(jobicy.currency, 'CAD');
  assert.match(jobicy.compensation, /110000 - 140000/);
  const remoteOk = normalize(externalToRawJob(fixtures[1][1], 'remoteok'), 'remoteok');
  assert.deepEqual(remoteOk.tags, ['data']);
});

test('all supplemental provider adapters retain source fields without assumed company or location', () => {
  const fixtures = [
    ['activevacancies', {
      id: 'active-1',
      title: 'Data Analyst',
      apply_url: 'https://apply.example/active-1',
      company_name: 'Analytics Co',
      location: { city: 'Pune', country: 'India' },
      work_mode: 'Hybrid',
      required_skills: ['SQL'],
    }],
    ['101careers', {
      id: 'careers-1',
      title: 'Backend Developer',
      url: 'https://101.careers/jobs/careers-1',
      country: 'India',
      country_code: 'IN',
      employment_type: 'Full-time',
    }],
    ['egig', {
      id: 'egig-1',
      title: 'QA Engineer',
      detail_url: 'https://egig.in/jobs/egig-1',
      qualifications: ['Testing experience'],
      published_at: '2026-12-20',
    }],
    ['remoshift', {
      id: 'remoshift-1',
      title: 'Product Manager',
      apply_url: 'https://apply.example/remoshift-1',
      salary: 'INR 1,000,000',
      salary_currency: 'INR',
    }],
  ];

  for (const [source, payload] of fixtures) {
    const raw = supplementalToRawJob(payload, source);
    assert.ok(raw, `${source} mapper should retain a listing with a URL`);
    const job = normalize(raw, source);
    assert.ok(job, `${source} listing should normalize`);
    assert.equal(job.source, source);
    assert.ok(job.jobUrl || job.applicationUrl);
  }

  const active = normalize(supplementalToRawJob(fixtures[0][1], 'activevacancies'), 'activevacancies');
  assert.equal(active.companyName, 'Analytics Co');
  assert.equal(active.location, 'Pune, India');
  assert.deepEqual(active.requiredSkills, ['SQL']);

  const egig = normalize(supplementalToRawJob(fixtures[2][1], 'egig'), 'egig');
  assert.equal(egig.companyName, undefined);
  assert.equal(egig.location, undefined);
  assert.deepEqual(egig.qualifications, ['Testing experience']);
});

test('JobsForce mapping uses supplied company, location, qualifications and direct links only', () => {
  const raw = jobsForceToRawJob({
    id: 'india-1',
    title: 'Frontend Engineer',
    url: 'https://jobsforceindia.com/jobs/india-1',
    apply_url: 'https://apply.example/india-1',
    hiring: { employer: 'Acme India' },
    location: { city: 'Pune', country: 'India' },
    work_mode: 'Hybrid',
    experience: { label: '2-4 years' },
    skills: ['React'],
    skills_preferred: ['TypeScript'],
    qualifications: ['Bachelor degree'],
    salary: { min: 1000000, max: 1500000, currency: 'INR' },
  });

  assert.ok(raw);
  const job = normalize(raw, 'jobsforceindia');
  assert.ok(job);
  assert.equal(job.companyName, 'Acme India');
  assert.equal(job.location, 'Pune, India');
  assert.equal(job.jobUrl, 'https://jobsforceindia.com/jobs/india-1');
  assert.equal(job.applicationUrl, 'https://apply.example/india-1');
  assert.equal(job.requiredExperience, '2-4 years');
  assert.deepEqual(job.skills, ['React']);
  assert.deepEqual(job.preferredSkills, ['TypeScript']);
  assert.deepEqual(job.qualifications, ['Bachelor degree']);
  assert.equal(job.compensation, '1000000 - 1500000');
  assert.equal(job.currency, 'INR');
});
