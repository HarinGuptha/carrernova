import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { getSupabaseClient } from '../../config/supabase';
import {
  getRecommendedCodeforcesProblems,
  getPracticeProgress,
  parseUpcomingCodeforcesContests,
  savePracticeProgress,
} from '../codingPractice';

jest.mock('../../config/supabase', () => ({
  getSupabaseClient: jest.fn(),
}));

const mockGetSupabaseClient = getSupabaseClient as jest.MockedFunction<typeof getSupabaseClient>;
const userId = '00000000-0000-0000-0000-000000000801';
let client: ReturnType<typeof getSupabaseClient>;
let upserted: Record<string, unknown>[];
let queriedUserIds: string[];
let rows: unknown[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

beforeEach(() => {
  jest.clearAllMocks();
  upserted = [];
  queriedUserIds = [];
  rows = [
    { platform: 'leetcode', problem_id: 'daily:2026-12-25', status: 'attempted' },
    { platform: 'invalid', problem_id: 'skip', status: 'solved' },
  ];
  const query: Record<string, jest.Mock> = {};
  query.select = jest.fn(() => query);
  query.eq = jest.fn((...args: unknown[]) => {
    if (args[0] === 'user_id' && typeof args[1] === 'string') queriedUserIds.push(args[1]);
    return query;
  });
  query.order = jest.fn(async () => ({ data: rows, error: null }));
  query.upsert = jest.fn(async (...args: unknown[]) => {
    const value = args[0];
    if (!isRecord(value)) throw new Error('Expected practice progress data.');
    upserted.push(value);
    return { data: null, error: null };
  });
  client = {
    auth: {
      getSession: jest.fn(async () => ({
        data: { session: { user: { id: userId } } },
        error: null,
      })),
    },
    from: jest.fn(() => query),
  } as unknown as ReturnType<typeof getSupabaseClient>;
  mockGetSupabaseClient.mockReturnValue(client);
});

describe('coding practice integrations', () => {
  test('parses only future Codeforces contests and sorts by start time', () => {
    const now = Date.parse('2026-12-25T00:00:00.000Z');
    const contests = parseUpcomingCodeforcesContests({
      status: 'OK',
      result: [
        { id: 2, name: 'Later', phase: 'BEFORE', startTimeSeconds: now / 1000 + 7200, durationSeconds: 7200 },
        { id: 1, name: 'Earlier', phase: 'BEFORE', startTimeSeconds: now / 1000 + 3600, durationSeconds: 5400 },
        { id: 3, name: 'Finished', phase: 'FINISHED', startTimeSeconds: now / 1000 + 1800, durationSeconds: 3600 },
        { id: 4, name: 'Past', phase: 'BEFORE', startTimeSeconds: now / 1000 - 1, durationSeconds: 3600 },
        { id: 'invalid', name: 'Invalid ID', phase: 'BEFORE', startTimeSeconds: now / 1000 + 1, durationSeconds: 3600 },
      ],
    }, now);

    expect(contests).toHaveLength(2);
    expect(contests.map((contest) => contest.name)).toEqual(['Earlier', 'Later']);
    expect(contests[0]).toMatchObject({
      id: 1,
      durationMinutes: 90,
      url: 'https://codeforces.com/contests/1',
    });
  });

  test('rejects invalid Codeforces API responses', () => {
    expect(() => parseUpcomingCodeforcesContests({ status: 'FAILED' }))
      .toThrow('Codeforces contest data is unavailable.');
  });

  test('recommends official problems near the candidate readiness and excludes solved problems', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        status: 'OK',
        result: {
          problems: [
            { contestId: 123, index: 'A', name: 'Graph Basics', rating: 800, tags: ['graphs'] },
            { contestId: 124, index: 'B', name: 'Solved Graphs', rating: 1200, tags: ['graphs'] },
            { contestId: 125, index: 'C', name: 'Graph Paths', rating: 1300, tags: ['graphs'] },
            { contestId: 126, index: 'D', name: 'Too Advanced', rating: 1800, tags: ['graphs'] },
            { contestId: 127, index: 'E', name: 'Unrated', tags: ['graphs'] },
          ],
          problemStatistics: [],
        },
      }),
    } as Response);

    await expect(getRecommendedCodeforcesProblems(['Graph traversal'], 40, ['124:B'])).resolves.toEqual([
      {
        id: '125:C',
        name: 'Graph Paths',
        rating: 1300,
        tags: ['graphs'],
        url: 'https://codeforces.com/problemset/problem/125/C',
      },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('problemset.problems?tags=graphs'),
      expect.any(Object),
    );
  });

  test('reads only valid self-reported statuses for the signed-in user', async () => {
    await expect(getPracticeProgress(userId)).resolves.toEqual([
      { platform: 'leetcode', problemId: 'daily:2026-12-25', status: 'attempted' },
    ]);
    expect(queriedUserIds).toEqual([userId]);
  });

  test('persists a status only for the current authenticated user', async () => {
    await savePracticeProgress(userId, 'leetcode', 'daily:2026-12-25', 'solved');
    expect(upserted).toEqual([{
      user_id: userId,
      platform: 'leetcode',
      problem_id: 'daily:2026-12-25',
      status: 'solved',
    }]);

    const mismatchedClient = {
      ...client,
      auth: {
        getSession: jest.fn(async () => ({
          data: { session: { user: { id: 'another-user' } } },
          error: null,
        })),
      },
    };
    mockGetSupabaseClient.mockReturnValue(mismatchedClient as unknown as ReturnType<typeof getSupabaseClient>);
    await expect(savePracticeProgress(userId, 'leetcode', 'daily:2026-12-25', 'solved'))
      .rejects.toThrow('Practice progress is available only to the signed-in user.');
    expect(upserted).toHaveLength(1);
  });
});
