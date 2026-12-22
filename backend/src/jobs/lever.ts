import type { CompanySourceConfig, RawJob } from './types';
import { fetchJson } from './http';

function date(value: unknown) {
  if (typeof value === 'string') return value;
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

export function toRawJob(item: Record<string, unknown>, config: CompanySourceConfig): RawJob {
  const categories = item.categories && typeof item.categories === 'object'
    ? item.categories as Record<string, unknown>
    : {};
  const allLocations = Array.isArray(categories.allLocations)
    ? categories.allLocations.filter((location): location is string => typeof location === 'string')
    : [];
  const location = typeof categories.location === 'string' ? categories.location : allLocations[0];
  const lists = Array.isArray(item.lists)
    ? item.lists.filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
      .map((entry) => {
        const title = typeof entry.text === 'string' ? entry.text : '';
        const content = typeof entry.content === 'string' ? entry.content : '';
        return title || content ? `${title}${title && content ? ':\n' : ''}${content}` : '';
      })
      .filter(Boolean)
    : [];
  const description = [
    typeof item.descriptionPlain === 'string' ? item.descriptionPlain : typeof item.description === 'string' ? item.description : '',
    ...lists,
  ].filter(Boolean).join('\n\n');
  const hostedUrl = typeof item.hostedUrl === 'string' ? item.hostedUrl : undefined;
  const salaryRange = item.salaryRange && typeof item.salaryRange === 'object'
    ? item.salaryRange as Record<string, unknown>
    : undefined;
  const salaryMin = typeof salaryRange?.min === 'string' || typeof salaryRange?.min === 'number' ? String(salaryRange.min) : undefined;
  const salaryMax = typeof salaryRange?.max === 'string' || typeof salaryRange?.max === 'number' ? String(salaryRange.max) : undefined;
  const salaryInterval = typeof salaryRange?.interval === 'string' ? salaryRange.interval : undefined;
  const compensation = typeof salaryRange?.text === 'string'
    ? salaryRange.text
    : typeof salaryRange?.description === 'string'
      ? salaryRange.description
      : salaryMin || salaryMax
        ? `${salaryMin ?? ''}${salaryMin && salaryMax ? ' - ' : ''}${salaryMax ?? ''}${salaryInterval ? ` / ${salaryInterval}` : ''}`
        : undefined;
  return {
    sourceJobId: typeof item.id === 'string' ? item.id : undefined,
    companyId: typeof item.companyId === 'string' ? item.companyId : undefined,
    title: typeof item.text === 'string' ? item.text : undefined,
    companyName: config.companyName,
    jobUrl: hostedUrl,
    applicationUrl: typeof item.applyUrl === 'string' ? item.applyUrl : hostedUrl,
    location,
    secondaryLocations: allLocations.filter((secondaryLocation) => secondaryLocation !== location),
    country: typeof item.country === 'string' ? item.country : undefined,
    countryCode: typeof item.countryCode === 'string' ? item.countryCode : undefined,
    description: description || undefined,
    department: typeof categories.department === 'string' ? categories.department : undefined,
    team: typeof categories.team === 'string' ? categories.team : undefined,
    workMode: typeof item.workplaceType === 'string' ? item.workplaceType : undefined,
    remoteEligibility: typeof item.remoteEligibility === 'string' ? item.remoteEligibility : undefined,
    employmentType: typeof categories.commitment === 'string' ? categories.commitment : undefined,
    seniority: typeof categories.level === 'string' ? categories.level : undefined,
    requiredExperience: typeof item.requiredExperience === 'string' ? item.requiredExperience : undefined,
    requiredSkills: Array.isArray(item.requiredSkills)
      ? item.requiredSkills.filter((skill): skill is string => typeof skill === 'string')
      : undefined,
    skills: Array.isArray(item.skills) ? item.skills.filter((skill): skill is string => typeof skill === 'string') : undefined,
    preferredSkills: Array.isArray(item.preferredSkills)
      ? item.preferredSkills.filter((skill): skill is string => typeof skill === 'string')
      : undefined,
    tags: Array.isArray(item.tags) ? item.tags.filter((tag): tag is string => typeof tag === 'string') : undefined,
    qualifications: Array.isArray(item.qualifications)
      ? item.qualifications.filter((value): value is string => typeof value === 'string')
      : undefined,
    requiredQualifications: Array.isArray(item.requiredQualifications)
      ? item.requiredQualifications.filter((value): value is string => typeof value === 'string')
      : undefined,
    preferredQualifications: Array.isArray(item.preferredQualifications)
      ? item.preferredQualifications.filter((value): value is string => typeof value === 'string')
      : undefined,
    compensation,
    currency: typeof salaryRange?.currency === 'string'
      ? salaryRange.currency
      : typeof salaryRange?.currencyCode === 'string' ? salaryRange.currencyCode : undefined,
    publishedAt: date(item.createdAt),
    updatedAt: date(item.lastPostingUpdateAt) ?? date(item.updatedAt),
    isActive: typeof item.isListed === 'boolean' ? item.isListed : undefined,
  };
}

export async function fetchLeverJobs(config: CompanySourceConfig): Promise<RawJob[]> {
  const payload = await fetchJson(`https://api.lever.co/v0/postings/${encodeURIComponent(config.boardIdentifier)}?mode=json`);
  if (!Array.isArray(payload)) return [];

  return payload
    .filter((job): job is Record<string, unknown> => Boolean(job) && typeof job === 'object')
    .map((job) => toRawJob(job, config));
}
