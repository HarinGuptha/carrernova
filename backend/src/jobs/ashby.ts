import type { CompanySourceConfig, RawJob } from './types';
import { fetchJson } from './http';

export function toRawJob(job: Record<string, unknown>, config: CompanySourceConfig): RawJob {
  const compensation = job.compensation && typeof job.compensation === 'object'
    ? job.compensation as Record<string, unknown>
    : undefined;
  const compensationTiers = Array.isArray(compensation?.compensationTiers)
    ? compensation.compensationTiers.filter((tier): tier is Record<string, unknown> => Boolean(tier) && typeof tier === 'object')
    : [];
  const firstCompensationTier = compensationTiers[0];
  const minimumCompensation = typeof firstCompensationTier?.minValue === 'string' || typeof firstCompensationTier?.minValue === 'number'
    ? String(firstCompensationTier.minValue)
    : undefined;
  const maximumCompensation = typeof firstCompensationTier?.maxValue === 'string' || typeof firstCompensationTier?.maxValue === 'number'
    ? String(firstCompensationTier.maxValue)
    : undefined;
  const compensationInterval = typeof firstCompensationTier?.interval === 'string' ? firstCompensationTier.interval : undefined;
  const compensationText = typeof compensation?.compensationTierSummary === 'string'
    ? compensation.compensationTierSummary
    : typeof compensation?.scrapeableCompensationSalarySummary === 'string'
      ? compensation.scrapeableCompensationSalarySummary
      : minimumCompensation || maximumCompensation
        ? `${minimumCompensation ?? ''}${minimumCompensation && maximumCompensation ? ' - ' : ''}${maximumCompensation ?? ''}${compensationInterval ? ` / ${compensationInterval}` : ''}`
        : typeof job.compensation === 'string' ? job.compensation : undefined;
  const secondaryLocations = Array.isArray(job.secondaryLocations)
    ? job.secondaryLocations.map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).location === 'string') {
        return (item as Record<string, string>).location;
      }
      return undefined;
    }).filter((item): item is string => Boolean(item))
    : [];
  const workplaceType = typeof job.workplaceType === 'string'
    ? job.workplaceType
    : job.isRemote === true ? 'remote' : undefined;
  return {
    sourceJobId: typeof job.id === 'string' ? job.id : undefined,
    companyId: typeof job.companyId === 'string' ? job.companyId : undefined,
    title: typeof job.title === 'string' ? job.title : undefined,
    companyName: config.companyName,
    jobUrl: typeof job.jobUrl === 'string' ? job.jobUrl : undefined,
    applicationUrl: typeof job.applyUrl === 'string' ? job.applyUrl : undefined,
    location: typeof job.location === 'string' ? job.location : undefined,
    secondaryLocations: secondaryLocations.length ? secondaryLocations : undefined,
    country: typeof job.country === 'string' ? job.country : undefined,
    countryCode: typeof job.countryCode === 'string' ? job.countryCode : undefined,
    description: typeof job.descriptionPlain === 'string'
      ? job.descriptionPlain
      : typeof job.descriptionHtml === 'string' ? job.descriptionHtml : undefined,
    department: typeof job.department === 'string' ? job.department : undefined,
    team: typeof job.team === 'string' ? job.team : undefined,
    workMode: workplaceType,
    remoteEligibility: typeof job.remoteEligibility === 'string' ? job.remoteEligibility : undefined,
    employmentType: typeof job.employmentType === 'string' ? job.employmentType : undefined,
    seniority: typeof job.seniority === 'string' ? job.seniority : undefined,
    requiredExperience: typeof job.requiredExperience === 'string' ? job.requiredExperience : undefined,
    requiredSkills: Array.isArray(job.requiredSkills)
      ? job.requiredSkills.filter((skill): skill is string => typeof skill === 'string')
      : undefined,
    skills: Array.isArray(job.skills)
      ? job.skills.filter((skill): skill is string => typeof skill === 'string')
      : undefined,
    preferredSkills: Array.isArray(job.preferredSkills)
      ? job.preferredSkills.filter((skill): skill is string => typeof skill === 'string')
      : undefined,
    tags: Array.isArray(job.tags) ? job.tags.filter((tag): tag is string => typeof tag === 'string') : undefined,
    qualifications: Array.isArray(job.qualifications)
      ? job.qualifications.filter((item): item is string => typeof item === 'string')
      : undefined,
    requiredQualifications: Array.isArray(job.requiredQualifications)
      ? job.requiredQualifications.filter((item): item is string => typeof item === 'string')
      : undefined,
    preferredQualifications: Array.isArray(job.preferredQualifications)
      ? job.preferredQualifications.filter((item): item is string => typeof item === 'string')
      : undefined,
    compensation: compensationText,
    currency: typeof compensation?.currencyCode === 'string'
      ? compensation.currencyCode
      : typeof firstCompensationTier?.currencyCode === 'string' ? firstCompensationTier.currencyCode : undefined,
    publishedAt: typeof job.publishedAt === 'string' ? job.publishedAt : undefined,
    updatedAt: typeof job.updatedAt === 'string' ? job.updatedAt : undefined,
    isActive: typeof job.isListed === 'boolean' ? job.isListed : undefined,
  };
}

export async function fetchAshbyJobs(config: CompanySourceConfig): Promise<RawJob[]> {
  const payload = await fetchJson(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(config.boardIdentifier)}?includeCompensation=true`);
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { jobs?: unknown }).jobs)) return [];

  return (payload as { jobs: Array<Record<string, unknown>> }).jobs.map((job) => toRawJob(job, config));
}
