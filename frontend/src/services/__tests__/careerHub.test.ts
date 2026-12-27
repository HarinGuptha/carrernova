import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { getSupabaseClient } from '../../config/supabase';
import {
  deleteCareerHubRecord,
  getCareerHubRecords,
  saveCareerHubRecord,
} from '../careerHub';

jest.mock('../../config/supabase', () => ({
  getSupabaseClient: jest.fn(),
}));

const mockGetSupabaseClient = getSupabaseClient as jest.MockedFunction<typeof getSupabaseClient>;
const userId = '00000000-0000-0000-0000-000000000901';

describe('Career Hub persistence', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('reads only owner-bound valid records', async () => {
    const query: Record<string, jest.Mock> = {};
    query.select = jest.fn(() => query);
    query.eq = jest.fn(() => query);
    query.order = jest.fn(async () => ({
      data: [
        { section: 'interview', item_id: 'interview:role', data: { answer: 'STAR answer' }, updated_at: '2026-12-27T10:00:00.000Z' },
        { section: 'unknown', item_id: 'skip', data: {}, updated_at: '2026-12-27T10:00:00.000Z' },
      ],
      error: null,
    }));
    const client = {
      auth: { getSession: jest.fn(async () => ({ data: { session: { user: { id: userId } } }, error: null })) },
      from: jest.fn(() => query),
    } as unknown as ReturnType<typeof getSupabaseClient>;
    mockGetSupabaseClient.mockReturnValue(client);

    await expect(getCareerHubRecords(userId)).resolves.toEqual([
      { section: 'interview', itemId: 'interview:role', data: { answer: 'STAR answer' }, updatedAt: '2026-12-27T10:00:00.000Z' },
    ]);
  });

  test('upserts and deletes for the signed-in user only', async () => {
    const query: Record<string, jest.Mock> = {};
    query.eq = jest.fn(() => query);
    query.upsert = jest.fn(async () => ({ data: null, error: null }));
    query.delete = jest.fn(() => query);
    const client = {
      auth: { getSession: jest.fn(async () => ({ data: { session: { user: { id: userId } } }, error: null })) },
      from: jest.fn(() => query),
    } as unknown as ReturnType<typeof getSupabaseClient>;
    mockGetSupabaseClient.mockReturnValue(client);

    await saveCareerHubRecord(userId, 'applications', 'application:1', { title: 'Example · Engineer', status: 'saved' });
    expect(query.upsert).toHaveBeenCalledWith({
      user_id: userId,
      section: 'applications',
      item_id: 'application:1',
      data: { title: 'Example · Engineer', status: 'saved' },
    }, { onConflict: 'user_id,section,item_id' });

    let eqCalls = 0;
    query.eq.mockImplementation(() => {
      eqCalls += 1;
      return eqCalls === 3
        ? Promise.resolve({ data: null, error: null })
        : query;
    });
    await deleteCareerHubRecord(userId, 'applications', 'application:1');
  });

  test('rejects a mismatched authenticated user', async () => {
    const client = {
      auth: { getSession: jest.fn(async () => ({ data: { session: { user: { id: 'different-user' } } }, error: null })) },
    } as unknown as ReturnType<typeof getSupabaseClient>;
    mockGetSupabaseClient.mockReturnValue(client);
    await expect(saveCareerHubRecord(userId, 'planner', 'event:1', { title: 'Practice' }))
      .rejects.toThrow('Career Hub data is available only to the signed-in user.');
  });
});
