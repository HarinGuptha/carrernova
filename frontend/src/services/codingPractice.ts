import { getSupabaseClient } from '../config/supabase';

export type PracticePlatform = 'leetcode' | 'codeforces' | 'codechef' | 'hackerrank' | 'sqlbolt';
export type PracticeStatus = 'not_started' | 'attempted' | 'solved' | 'needs_revision';

export type CodeforcesContest = {
  id: number;
  name: string;
  startTime: string;
  durationMinutes: number;
  url: string;
};

export type CodeforcesProblem = {
  id: string;
  name: string;
  rating: number | null;
  tags: string[];
  url: string;
};

export type PracticeProgress = {
  platform: PracticePlatform;
  problemId: string;
  status: PracticeStatus;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isPracticePlatform(value: unknown): value is PracticePlatform {
  return value === 'leetcode'
    || value === 'codeforces'
    || value === 'codechef'
    || value === 'hackerrank'
    || value === 'sqlbolt';
}

function isPracticeStatus(value: unknown): value is PracticeStatus {
  return value === 'not_started'
    || value === 'attempted'
    || value === 'solved'
    || value === 'needs_revision';
}

function isCodeforcesResponse(value: unknown): value is Record<string, unknown> & { status: 'OK'; result: unknown } {
  return isRecord(value) && value.status === 'OK' && 'result' in value;
}

type CachedCodeforcesResponse = {
  expiresAt: number;
  value: unknown;
};

const codeforcesCache = new Map<string, CachedCodeforcesResponse>();
const codeforcesRequests = new Map<string, Promise<unknown>>();
let codeforcesQueue = Promise.resolve();
let lastCodeforcesRequestAt = 0;
const codeforcesCacheMilliseconds = 10 * 60 * 1000;
const codeforcesMinimumIntervalMilliseconds = 2100;

async function codeforcesRequest(path: string, forceRefresh = false): Promise<unknown> {
  const cached = codeforcesCache.get(path);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) return cached.value;
  const inFlight = codeforcesRequests.get(path);
  if (inFlight) return inFlight;

  const request = codeforcesQueue.then(async () => {
    const wait = codeforcesMinimumIntervalMilliseconds - (Date.now() - lastCodeforcesRequestAt);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastCodeforcesRequestAt = Date.now();

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    try {
      const response = await fetch(`https://codeforces.com/api/${path}`, { signal: controller.signal });
      if (!response.ok) throw new Error('Codeforces could not provide data right now.');
      const result: unknown = await response.json();
      if (!isCodeforcesResponse(result)) throw new Error('Codeforces returned invalid data.');
      codeforcesCache.set(path, { value: result, expiresAt: Date.now() + codeforcesCacheMilliseconds });
      return result;
    } finally {
      clearTimeout(timeout);
    }
  });
  codeforcesQueue = request.then(() => undefined, () => undefined);
  codeforcesRequests.set(path, request);
  try {
    return await request;
  } finally {
    codeforcesRequests.delete(path);
  }
}

export function parseUpcomingCodeforcesContests(value: unknown, now = Date.now()): CodeforcesContest[] {
  if (!isRecord(value) || value.status !== 'OK' || !Array.isArray(value.result)) {
    throw new Error('Codeforces contest data is unavailable.');
  }

  return value.result
    .filter((item): item is Record<string, unknown> => isRecord(item)
      && item.phase === 'BEFORE'
      && typeof item.id === 'number'
      && Number.isSafeInteger(item.id)
      && typeof item.name === 'string'
      && item.name.trim().length > 0
      && typeof item.startTimeSeconds === 'number'
      && Number.isFinite(item.startTimeSeconds)
      && item.startTimeSeconds * 1000 > now
      && typeof item.durationSeconds === 'number'
      && Number.isFinite(item.durationSeconds)
      && item.durationSeconds > 0)
    .map((contest) => ({
      id: contest.id as number,
      name: contest.name as string,
      startTime: new Date((contest.startTimeSeconds as number) * 1000).toISOString(),
      durationMinutes: Math.round((contest.durationSeconds as number) / 60),
      url: `https://codeforces.com/contests/${contest.id}`,
    }))
    .sort((left, right) => Date.parse(left.startTime) - Date.parse(right.startTime))
    .slice(0, 5);
}

export async function getUpcomingCodeforcesContests(forceRefresh = false): Promise<CodeforcesContest[]> {
  try {
    return parseUpcomingCodeforcesContests(await codeforcesRequest('contest.list?gym=false', forceRefresh));
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Codeforces ')) throw error;
    throw new Error('Unable to load Codeforces contests. Check your connection and retry.');
  }
}

function codeforcesTagForSkills(skills: string[]) {
  const focus = skills.join(' ').toLowerCase();
  if (/\b(graph|tree|bfs|dfs)\b/.test(focus)) return 'graphs';
  if (/\b(dynamic programming|dp)\b/.test(focus)) return 'dp';
  if (/\b(string|text)\b/.test(focus)) return 'strings';
  if (/\b(math|number theory)\b/.test(focus)) return 'math';
  if (/\b(array|data structure|algorithm)\b/.test(focus)) return 'implementation';
  return 'implementation';
}

export async function getRecommendedCodeforcesProblems(
  weakSkills: string[],
  readiness: number,
  completedProblemIds: string[],
): Promise<CodeforcesProblem[]> {
  try {
    const tag = codeforcesTagForSkills(weakSkills);
    const response = await codeforcesRequest(`problemset.problems?tags=${encodeURIComponent(tag)}`);
    if (!isRecord(response) || !isRecord(response.result) || !Array.isArray(response.result.problems)) {
      throw new Error('Codeforces problem data is unavailable.');
    }

    const completed = new Set(completedProblemIds);
    const preferredRating = readiness < 35 ? 900 : readiness < 70 ? 1200 : 1500;
    const problems = response.result.problems.flatMap((item): CodeforcesProblem[] => {
      if (!isRecord(item)
        || typeof item.contestId !== 'number'
        || !Number.isSafeInteger(item.contestId)
        || typeof item.index !== 'string'
        || typeof item.name !== 'string'
        || !Array.isArray(item.tags)) return [];
      const id = `${item.contestId}:${item.index}`;
      if (completed.has(id)) return [];
      const tags = item.tags.filter((value): value is string => typeof value === 'string');
      const rating = typeof item.rating === 'number' && Number.isFinite(item.rating) ? item.rating : null;
      if (rating === null || rating < Math.max(800, preferredRating - 300) || rating > preferredRating + 300) return [];
      return [{
        id,
        name: item.name,
        rating,
        tags,
        url: `https://codeforces.com/problemset/problem/${item.contestId}/${encodeURIComponent(item.index)}`,
      }];
    });

    return problems
      .sort((left, right) => {
        const leftDistance = left.rating === null ? Number.MAX_SAFE_INTEGER : Math.abs(left.rating - preferredRating);
        const rightDistance = right.rating === null ? Number.MAX_SAFE_INTEGER : Math.abs(right.rating - preferredRating);
        return leftDistance - rightDistance;
      })
      .slice(0, 10);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Codeforces ')) throw error;
    throw new Error('Unable to load Codeforces problem recommendations. Check your connection and retry.');
  }
}

async function assertCurrentUser(userId: string) {
  const { data, error } = await getSupabaseClient().auth.getSession();
  if (error) throw new Error('Unable to verify the current Supabase session.');
  if (!userId || data.session?.user.id !== userId) {
    throw new Error('Practice progress is available only to the signed-in user.');
  }
}

export async function getPracticeProgress(userId: string): Promise<PracticeProgress[]> {
  await assertCurrentUser(userId);
  const { data, error } = await getSupabaseClient()
    .from('practice_progress')
    .select('platform, problem_id, status')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });

  if (error) throw new Error('Unable to load your practice progress.');
  return (Array.isArray(data) ? data : []).flatMap((row) => {
    if (!isRecord(row)
      || !isPracticePlatform(row.platform)
      || typeof row.problem_id !== 'string'
      || !isPracticeStatus(row.status)) return [];
    return [{ platform: row.platform, problemId: row.problem_id, status: row.status }];
  });
}

export async function savePracticeProgress(
  userId: string,
  platform: PracticePlatform,
  problemId: string,
  status: PracticeStatus,
): Promise<void> {
  if (!problemId.trim() || problemId.length > 256) {
    throw new Error('Practice item identifier is invalid.');
  }
  await assertCurrentUser(userId);
  const { error } = await getSupabaseClient()
    .from('practice_progress')
    .upsert({
      user_id: userId,
      platform,
      problem_id: problemId,
      status,
    }, { onConflict: 'user_id,platform,problem_id' });

  if (error) throw new Error('Unable to save your practice progress.');
}
