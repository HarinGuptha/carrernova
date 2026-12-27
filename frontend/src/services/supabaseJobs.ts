import { getSupabaseClient } from '../config/supabase';
import type { Job } from '../types/job';

export const RECOMMENDATION_PAGE_SIZE = 20;

export type RecommendationGenerationStatus = 'queued' | 'processing' | 'completed' | 'failed' | 'cancelled' | null;

export type PersonalizedJobsResult = {
  jobs: Job[];
  status: RecommendationGenerationStatus;
  failedSources: string[];
  hasMore: boolean;
  nextOffset: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function stringValue(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function optionalString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function numberValue(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function recommendationFromRow(value: unknown): Job | null {
  if (!isRecord(value)) return null;
  const snapshot = isRecord(value.job_snapshot) ? value.job_snapshot : {};
  const id = stringValue(value.job_id, stringValue(snapshot.jobId));
  if (!id) return null;

  const title = stringValue(snapshot.title, 'Title not provided');
  const companyName = optionalString(snapshot.companyName);
  const location = optionalString(snapshot.location);
  const requiredSkills = stringList(snapshot.requiredSkills);
  return {
    id,
    source: stringValue(value.source, stringValue(snapshot.source, 'unknown')),
    sourceJobId: stringValue(value.source_job_id, stringValue(snapshot.sourceJobId, id)),
    companyId: optionalString(snapshot.companyId),
    companyName,
    title,
    jobUrl: optionalString(snapshot.jobUrl),
    applicationUrl: optionalString(snapshot.applicationUrl),
    location,
    country: optionalString(snapshot.country),
    countryCode: optionalString(snapshot.countryCode),
    secondaryLocations: stringList(snapshot.secondaryLocations),
    description: stringValue(snapshot.description),
    department: optionalString(snapshot.department),
    team: optionalString(snapshot.team),
    remoteEligibility: optionalString(snapshot.remoteEligibility),
    seniority: optionalString(snapshot.seniority),
    requiredExperience: optionalString(snapshot.requiredExperience),
    skills: stringList(snapshot.skills),
    preferredSkills: stringList(snapshot.preferredSkills),
    tags: stringList(snapshot.tags),
    qualifications: stringList(snapshot.qualifications),
    requiredQualifications: stringList(snapshot.requiredQualifications),
    preferredQualifications: stringList(snapshot.preferredQualifications),
    compensation: optionalString(snapshot.compensation),
    currency: optionalString(snapshot.currency),
    workMode: stringValue(snapshot.workMode, 'unknown'),
    employmentType: stringValue(snapshot.employmentType, 'unknown'),
    requiredSkills,
    publishedAt: optionalString(snapshot.publishedAt),
    updatedAt: optionalString(snapshot.updatedAt),
    fetchedAt: stringValue(snapshot.fetchedAt, stringValue(value.generated_at)),
    isActive: typeof snapshot.isActive === 'boolean' ? snapshot.isActive : undefined,
    searchText: stringValue(snapshot.searchText, [title, companyName, location].filter(Boolean).join(' ')),
    matchScore: numberValue(value.match_score),
    matchedSkills: stringList(value.matched_skills),
    missingSkills: stringList(value.missing_skills),
    matchReasons: stringList(value.match_reasons),
  };
}

function statusValue(value: unknown): RecommendationGenerationStatus {
  if (
    value === 'queued'
    || value === 'processing'
    || value === 'completed'
    || value === 'failed'
    || value === 'cancelled'
  ) {
    return value;
  }
  return null;
}

function statusFailedSources(value: unknown) {
  if (!isRecord(value) || !isRecord(value.result)) return [];
  return stringList(value.result.failed_sources);
}

async function assertCurrentUser(userId: string) {
  const { data, error } = await getSupabaseClient().auth.getSession();
  if (error) throw new Error('Unable to verify the current Supabase session.');
  if (!userId || data.session?.user.id !== userId) {
    throw new Error('Recommendations are available only to the signed-in user.');
  }
}

async function getRecommendationStatus(client: ReturnType<typeof getSupabaseClient>, userId: string) {
  const activeResult = await client
    .from('processing_jobs')
    .select('status, result, updated_at')
    .eq('user_id', userId)
    .eq('job_type', 'recommendation_generation')
    .in('status', ['queued', 'processing'])
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (activeResult.error) {
    throw new Error('Unable to load personalized recommendation status.');
  }
  if (isRecord(activeResult.data)) return activeResult.data;

  const latestResult = await client
    .from('processing_jobs')
    .select('status, result, updated_at')
    .eq('user_id', userId)
    .eq('job_type', 'recommendation_generation')
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (latestResult.error) {
    throw new Error('Unable to load personalized recommendation status.');
  }
  return isRecord(latestResult.data) ? latestResult.data : null;
}

export async function getPersonalizedJobsForUser(
  userId: string,
  offset = 0,
): Promise<PersonalizedJobsResult> {
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new Error('Recommendation page offset must be a non-negative integer.');
  }

  const client = getSupabaseClient();
  await assertCurrentUser(userId);

  const [recommendationsResult, statusRow] = await Promise.all([
    client
      .from('job_recommendations')
      .select(
        'job_id, source, source_job_id, match_score, matched_skills, missing_skills, match_reasons, job_snapshot, generated_at',
        { count: 'exact' },
      )
      .eq('user_id', userId)
      .order('generated_at', { ascending: false })
      .order('job_id', { ascending: true })
      .range(offset, offset + RECOMMENDATION_PAGE_SIZE - 1),
    getRecommendationStatus(client, userId),
  ]);

  if (recommendationsResult.error) {
    throw new Error('Unable to load personalized recommendations.');
  }

  const rows = Array.isArray(recommendationsResult.data) ? recommendationsResult.data : [];
  const jobs = rows
    .map(recommendationFromRow)
    .filter((job): job is Job => job !== null);

  return {
    jobs,
    status: statusValue(statusRow?.status),
    failedSources: statusFailedSources(statusRow),
    hasMore: recommendationsResult.count === null
      ? rows.length === RECOMMENDATION_PAGE_SIZE
      : offset + rows.length < recommendationsResult.count,
    nextOffset: offset + rows.length,
  };
}

export async function requestPersonalizedRecommendationRefresh(): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('request_personalized_recommendations');
  if (error) {
    if (error.code === '22023') {
      throw new Error('Save your job preferences and review resume skills before refreshing.');
    }
    throw new Error('Unable to queue a recommendation refresh.');
  }
  if (typeof data !== 'string' || !data) {
    throw new Error('The recommendation refresh was not queued.');
  }
  return data;
}
