import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { getSupabaseClient } from '../../config/supabase';
import {
  getPersonalizedJobsForUser,
  requestPersonalizedRecommendationRefresh,
} from '../supabaseJobs';

jest.mock('../../config/supabase', () => ({
  getSupabaseClient: jest.fn(),
}));

const mockGetSupabaseClient = getSupabaseClient as jest.MockedFunction<typeof getSupabaseClient>;
const userId = '00000000-0000-0000-0000-000000000501';
let client: ReturnType<typeof getSupabaseClient>;
let fromCallCount: number;
let queriedUserIds: string[];
let queryRanges: number[][];
let recommendationRows: unknown[];
let recommendationCount: number;
let activeGenerationStatus: { status: string; result: unknown } | null;
let latestGenerationStatus: { status: string; result: unknown } | null;

beforeEach(() => {
  jest.clearAllMocks();
  queriedUserIds = [];
  queryRanges = [];
  fromCallCount = 0;
  recommendationCount = 1;
  recommendationRows = [{
    job_id: 'greenhouse_123',
    source: 'greenhouse',
    source_job_id: '123',
    match_score: 78,
    matched_skills: ['TypeScript'],
    missing_skills: ['PostgreSQL'],
    match_reasons: ['Target role matches'],
    generated_at: '2026-12-21T12:00:00.000Z',
    job_snapshot: {
      jobId: 'greenhouse_123',
      source: 'greenhouse',
      sourceJobId: '123',
      companyName: 'Example Co',
      title: 'Software Engineer',
      description: 'Build software.',
      location: 'Remote',
      workMode: 'remote',
      employmentType: 'full-time',
      requiredSkills: ['TypeScript'],
      applicationUrl: 'https://example.test/apply',
      searchText: 'software engineer example co',
      fetchedAt: '2026-12-21T11:00:00.000Z',
      isActive: true,
    },
  }];
  activeGenerationStatus = null;
  latestGenerationStatus = { status: 'completed', result: null };

  const tableQuery = (table: string) => {
    const query: Record<string, jest.Mock> = {};
    let activeStatusQuery = false;
    for (const method of ['select', 'eq', 'order', 'in']) {
      query[method] = jest.fn((...args: unknown[]) => {
        if (method === 'eq' && args[0] === 'user_id' && typeof args[1] === 'string') {
          queriedUserIds.push(args[1]);
        }
        if (method === 'in' && table === 'processing_jobs' && args[0] === 'status') {
          activeStatusQuery = true;
        }
        return query;
      });
    }
    query.limit = jest.fn(() => {
      return query;
    });
    query.range = jest.fn(async (...args: unknown[]) => {
      const [from, to] = args;
      if (typeof from !== 'number' || typeof to !== 'number') {
        throw new Error('Expected numeric recommendation range.');
      }
      queryRanges.push([from, to]);
      return { data: recommendationRows, error: null, count: recommendationCount };
    });
    query.maybeSingle = jest.fn(async () => ({
      data: activeStatusQuery ? activeGenerationStatus : latestGenerationStatus,
      error: null,
    }));
    return query;
  };

  const clientMock = {
    auth: {
      getSession: jest.fn(async () => ({
        data: { session: { user: { id: userId } } },
        error: null,
      })),
    },
    from: jest.fn((table: string) => {
      fromCallCount += 1;
      return tableQuery(table);
    }),
    rpc: jest.fn(async () => ({ data: '20000000-0000-0000-0000-000000000501', error: null })),
  };
  client = clientMock as unknown as ReturnType<typeof getSupabaseClient>;
  mockGetSupabaseClient.mockReturnValue(client);
});

describe('Supabase personalized recommendations', () => {
  test('reads a bounded, authenticated user-only result and maps its saved job snapshot', async () => {
    const result = await getPersonalizedJobsForUser(userId);

    expect(queriedUserIds).toEqual([userId, userId, userId]);
    expect(queryRanges).toEqual([[0, 19]]);
    expect(result.status).toBe('completed');
    expect(result.failedSources).toEqual([]);
    expect(result.jobs).toHaveLength(1);
    expect(result.hasMore).toBe(false);
    expect(result.nextOffset).toBe(1);
    expect(result.jobs[0]).toMatchObject({
      id: 'greenhouse_123',
      sourceJobId: '123',
      title: 'Software Engineer',
      companyName: 'Example Co',
      applicationUrl: 'https://example.test/apply',
      matchScore: 78,
      matchedSkills: ['TypeScript'],
      missingSkills: ['PostgreSQL'],
    });
  });

  test('requests the next bounded page and reports remaining recommendations', async () => {
    recommendationRows = Array.from({ length: 20 }, (_, index) => ({
      job_id: `lever_${index}`,
      source: 'lever',
      source_job_id: String(index),
      match_score: 62,
      matched_skills: [],
      missing_skills: [],
      match_reasons: [],
      generated_at: '2026-12-20T12:00:00.000Z',
      job_snapshot: { title: 'Engineer', workMode: 'remote', employmentType: 'full-time' },
    }));
    recommendationCount = 41;

    const result = await getPersonalizedJobsForUser(userId, 20);

    expect(queryRanges).toEqual([[20, 39]]);
    expect(result.jobs).toHaveLength(20);
    expect(result.hasMore).toBe(true);
    expect(result.nextOffset).toBe(40);
  });

  test('prefers an active refresh over a newer terminal row and surfaces partial failures', async () => {
    activeGenerationStatus = { status: 'queued', result: null };
    latestGenerationStatus = { status: 'completed', result: { failed_sources: ['greenhouse:acme'] } };

    const activeResult = await getPersonalizedJobsForUser(userId);
    expect(activeResult.status).toBe('queued');
    expect(activeResult.failedSources).toEqual([]);

    activeGenerationStatus = null;
    const partialResult = await getPersonalizedJobsForUser(userId);
    expect(partialResult.status).toBe('completed');
    expect(partialResult.failedSources).toEqual(['greenhouse:acme']);
  });

  test('rejects invalid recommendation page offsets before querying', async () => {
    await expect(getPersonalizedJobsForUser(userId, -1))
      .rejects.toThrow('Recommendation page offset must be a non-negative integer.');
    expect(fromCallCount).toBe(0);
  });

  test('refuses to query another user when the session identity does not match', async () => {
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

    await expect(getPersonalizedJobsForUser(userId))
      .rejects.toThrow('Recommendations are available only to the signed-in user.');
    expect(fromCallCount).toBe(0);
  });

  test('requests refresh through the authenticated RPC without accepting a user ID', async () => {
    await expect(requestPersonalizedRecommendationRefresh())
      .resolves.toBe('20000000-0000-0000-0000-000000000501');
    expect(client.rpc).toHaveBeenCalledWith('request_personalized_recommendations');
  });
});
