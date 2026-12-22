import { fetchJson } from './http';
import type { RawJob } from './types';

type ExternalSource = 'himalayas' | 'remoteok' | 'jobicy' | 'remotive';

function string(value: unknown) {
  return typeof value === 'string' ? value : undefined;
}

function stringOrNumber(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
}

function dateFromUnixSeconds(value: unknown) {
  return typeof value === 'number' ? new Date(value * 1000).toISOString() : string(value);
}

function list(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function toRawJob(item: Record<string, unknown>, source: ExternalSource): RawJob | null {
  const title = source === 'jobicy'
    ? string(item.jobTitle)
    : string(item.title) ?? string(item.position) ?? string(item.jobTitle);
  const jobUrl = string(item.jobUrl) ?? string(item.job_url) ?? string(item.detailUrl) ?? string(item.detail_url) ?? string(item.url);
  const applicationUrl = source === 'himalayas'
    ? string(item.applicationLink) ?? string(item.applyUrl) ?? jobUrl
    : string(item.applicationUrl) ?? string(item.applyUrl) ?? string(item.url) ?? string(item.job_url) ?? string(item.apply_url);
  if (!title || (!applicationUrl && !jobUrl)) return null;
  const companyName = string(item.companyName) ?? string(item.company_name) ?? string(item.company);
  const locationRestrictions = list(item.locationRestrictions);
  const locationValue = source === 'jobicy'
    ? string(item.jobGeo)
    : string(item.location);
  const description = source === 'jobicy'
    ? string(item.jobDescription) ?? string(item.jobExcerpt) ?? ''
    : string(item.description) ?? string(item.excerpt) ?? string(item.descriptionPlain) ?? string(item.job_description) ?? '';
  const employmentTypes = source === 'jobicy' ? list(item.jobType) : [];
  const salaryMin = stringOrNumber(source === 'jobicy' ? item.salaryMin : item.minSalary);
  const salaryMax = stringOrNumber(source === 'jobicy' ? item.salaryMax : item.maxSalary);
  const salaryPeriod = string(item.salaryPeriod);
  const currency = string(item.salaryCurrency) ?? string(item.currency);
  const requiredSkills = list(item.requiredSkills).length ? list(item.requiredSkills) : list(item.skillsRequired);
  const preferredSkills = list(item.preferredSkills).length ? list(item.preferredSkills) : list(item.skillsPreferred);
  const remoteEligibility = source === 'jobicy'
    ? string(item.jobGeo)
    : locationRestrictions.join(', ') || string(item.candidate_required_location);
  return {
    sourceJobId: stringOrNumber(item.guid) ?? stringOrNumber(item.id) ?? jobUrl ?? applicationUrl,
    companyId: string(item.companyId) ?? string(item.company_id),
    title,
    companyName,
    jobUrl,
    applicationUrl,
    location: locationValue,
    secondaryLocations: list(item.secondaryLocations).length ? list(item.secondaryLocations) : undefined,
    country: string(item.country),
    countryCode: string(item.countryCode) ?? string(item.country_code),
    description,
    department: string(item.department) ?? string(item.category) ?? string(item.job_category),
    team: string(item.team),
    workMode: 'remote',
    remoteEligibility,
    employmentType: employmentTypes.join(', ') || (string(item.employmentType) ?? string(item.job_type)),
    seniority: string(item.jobLevel) ?? string(item.seniority),
    requiredExperience: stringOrNumber(item.requiredExperience) ?? stringOrNumber(item.experience),
    requiredSkills: requiredSkills.length ? requiredSkills : undefined,
    skills: list(item.skills).length ? list(item.skills) : undefined,
    preferredSkills: preferredSkills.length ? preferredSkills : undefined,
    tags: list(item.tags).length ? list(item.tags) : list(item.jobTags).length ? list(item.jobTags) : undefined,
    qualifications: list(item.qualifications).length ? list(item.qualifications) : undefined,
    requiredQualifications: list(item.requiredQualifications).length ? list(item.requiredQualifications) : undefined,
    preferredQualifications: list(item.preferredQualifications).length ? list(item.preferredQualifications) : undefined,
    publishedAt: dateFromUnixSeconds(item.pubDate) ?? string(item.publication_date) ?? string(item.date),
    updatedAt: string(item.updatedAt) ?? string(item.updated_at),
    isActive: typeof item.isActive === 'boolean'
      ? item.isActive
      : typeof item.is_active === 'boolean' ? item.is_active : undefined,
    compensation: salaryMin || salaryMax ? `${salaryMin ?? ''}${salaryMin && salaryMax ? ' - ' : ''}${salaryMax ?? ''}${salaryPeriod ? ` / ${salaryPeriod}` : ''}` : stringOrNumber(item.salary) ?? string(item.salary_range),
    currency,
  };
}

function itemsFromPayload(payload: unknown, source: ExternalSource): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object');
  if (!payload || typeof payload !== 'object') {
    throw new Error(`${source} response is not an object or array`);
  }
  const record = payload as Record<string, unknown>;
  for (const key of ['jobs', 'results', 'data']) {
    if (Array.isArray(record[key])) return record[key].filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object');
  }
  throw new Error(`${source} response is missing a jobs collection`);
}

export async function fetchExternalJobs(source: ExternalSource): Promise<RawJob[]> {
  const urls: Record<ExternalSource, string> = {
    himalayas: 'https://himalayas.app/jobs/api?limit=20',
    remoteok: 'https://remoteok.com/api',
    jobicy: 'https://jobicy.com/api/jobs?count=100',
    remotive: 'https://remotive.com/api/remote-jobs?limit=100',
  };
  const payload = await fetchJson(urls[source], { headers: { Accept: 'application/json', 'User-Agent': 'CareerNova job discovery' } }, undefined, source);
  const items = itemsFromPayload(payload, source);
  const jobs = items.map((item) => toRawJob(item, source)).filter((job): job is RawJob => job !== null);
  console.log(`[Jobs] ${source} parsed job count=${jobs.length} rejected=${items.length - jobs.length}`);
  return jobs;
}
