import type { CompanySourceConfig, RawJob } from './types';
import { fetchJson } from './http';

function string(value: unknown) {
  return typeof value === 'string' ? value : undefined;
}

function records(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    : [];
}

function metadataValue(metadata: Record<string, unknown>[], ...names: string[]) {
  const field = metadata.find((entry) => {
    const name = typeof entry.name === 'string' ? entry.name.trim().toLowerCase() : '';
    return names.includes(name);
  });
  return field?.value;
}

function metadataString(metadata: Record<string, unknown>[], ...names: string[]) {
  const value = metadataValue(metadata, ...names);
  return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
}

function metadataList(metadata: Record<string, unknown>[], ...names: string[]) {
  const value = metadataValue(metadata, ...names);
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : undefined;
}

export function toRawJob(job: Record<string, unknown>, config: CompanySourceConfig): RawJob {
  const boardLocation = job.location && typeof job.location === 'object'
    ? string((job.location as Record<string, unknown>).name)
    : undefined;
  const metadata = records(job.metadata);
  const metadataLocation = metadataString(metadata, 'location');
  const officeRecords = records(job.offices);
  const offices = officeRecords
    .map((office) => string(office.name) ?? string(office.location))
    .filter((name): name is string => Boolean(name));
  const primaryOffice = officeRecords.find((office) => office.primary === true);
  const location = boardLocation ?? string(primaryOffice?.name) ?? offices[0] ?? metadataLocation;
  const secondaryLocations = offices.filter((office) => office !== location);
  const departments = records(job.departments)
    .map((department) => string(department.name))
    .filter((name): name is string => Boolean(name));
  const jobUrl = string(job.absolute_url);
  return {
    sourceJobId: typeof job.id === 'number' || typeof job.id === 'string' ? String(job.id) : undefined,
    companyId: string(job.company_id),
    title: string(job.title),
    companyName: config.companyName,
    jobUrl,
    applicationUrl: jobUrl,
    location,
    secondaryLocations: secondaryLocations.length
      ? secondaryLocations
      : metadataList(metadata, 'secondary locations', 'additional locations'),
    description: string(job.content),
    department: departments.length ? departments.join(', ') : metadataString(metadata, 'department'),
    team: metadataString(metadata, 'team'),
    workMode: metadataString(metadata, 'work mode', 'workplace type'),
    remoteEligibility: metadataString(metadata, 'remote eligibility', 'remote restrictions'),
    employmentType: metadataString(metadata, 'employment type', 'commitment'),
    seniority: metadataString(metadata, 'seniority', 'level'),
    requiredExperience: metadataString(metadata, 'required experience', 'experience'),
    requiredSkills: metadataList(metadata, 'required skills'),
    skills: metadataList(metadata, 'skills'),
    preferredSkills: metadataList(metadata, 'preferred skills'),
    tags: metadataList(metadata, 'tags'),
    qualifications: metadataList(metadata, 'qualifications'),
    requiredQualifications: metadataList(metadata, 'required qualifications'),
    preferredQualifications: metadataList(metadata, 'preferred qualifications'),
    compensation: metadataString(metadata, 'compensation', 'salary'),
    currency: metadataString(metadata, 'currency'),
    country: metadataString(metadata, 'country'),
    countryCode: metadataString(metadata, 'country code'),
    publishedAt: string(job.created_at),
    updatedAt: string(job.updated_at),
    isActive: typeof job.is_active === 'boolean' ? job.is_active : undefined,
  };
}

export async function fetchGreenhouseJobs(config: CompanySourceConfig): Promise<RawJob[]> {
  const payload = await fetchJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(config.boardIdentifier)}/jobs?content=true`);
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { jobs?: unknown }).jobs)) return [];

  return (payload as { jobs: Array<Record<string, unknown>> }).jobs.map((job) => toRawJob(job, config));
}
