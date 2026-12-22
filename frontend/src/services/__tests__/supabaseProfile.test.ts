import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import type { User } from '@supabase/supabase-js';
import { getSupabaseClient } from '../../config/supabase';
import { getUserProfile } from '../supabaseProfile';

jest.mock('../../config/supabase', () => ({
  getSupabaseClient: jest.fn(),
}));

const mockGetSupabaseClient = getSupabaseClient as jest.MockedFunction<typeof getSupabaseClient>;
const user = {
  id: '00000000-0000-0000-0000-000000000801',
  email: 'profile@example.test',
  user_metadata: {},
} as User;
type RpcResult = { data: unknown; error: Error | null };
let profileResponses: { data: unknown; error: Error | null }[];
let rpc: jest.MockedFunction<(...args: unknown[]) => Promise<RpcResult>>;
let client: ReturnType<typeof getSupabaseClient>;

beforeEach(() => {
  jest.clearAllMocks();
  profileResponses = [];
  rpc = jest.fn<(...args: unknown[]) => Promise<RpcResult>>()
    .mockResolvedValue({ data: user.id, error: null });

  const query = {
    select: jest.fn(() => query),
    eq: jest.fn(() => query),
    maybeSingle: jest.fn(async () => profileResponses.shift()),
  };
  const clientMock = {
    from: jest.fn(() => query),
    rpc,
  };
  client = clientMock as unknown as ReturnType<typeof getSupabaseClient>;
  mockGetSupabaseClient.mockReturnValue(client);
});

describe('Supabase profiles', () => {
  test('recovers a missing row through the identity-bound RPC and reads the created profile', async () => {
    profileResponses = [
      { data: null, error: null },
      {
        data: {
          id: user.id,
          display_name: 'CareerNova User',
          photo_url: null,
          reviewed_profile: { skills: ['TypeScript'] },
          preferences: { targetRole: 'Developer' },
          stats: null,
          created_at: '2026-12-22T00:00:00.000Z',
          updated_at: '2026-12-22T00:00:00.000Z',
        },
        error: null,
      },
    ];

    await expect(getUserProfile(user)).resolves.toMatchObject({
      uid: user.id,
      displayName: 'CareerNova User',
      preferences: { targetRole: 'Developer' },
      reviewedProfile: { skills: ['TypeScript'] },
    });
    expect(rpc).toHaveBeenCalledWith('ensure_current_profile');
  });

  test('rejects a recovery response that does not match the authenticated user', async () => {
    profileResponses = [{ data: null, error: null }];
    rpc.mockResolvedValue({ data: 'another-user', error: null });

    await expect(getUserProfile(user))
      .rejects.toThrow('Supabase did not confirm the current profile identity.');
    expect(client.from).toHaveBeenCalledTimes(1);
  });

  test('fills missing fields when stored preferences are sparse JSON', async () => {
    profileResponses = [{
      data: {
        id: user.id,
        display_name: null,
        photo_url: null,
        reviewed_profile: null,
        preferences: { targetRole: 'Developer', locationDetails: { countryCode: 'IN' } },
        stats: null,
        created_at: null,
        updated_at: null,
      },
      error: null,
    }];

    await expect(getUserProfile(user)).resolves.toMatchObject({
      preferences: {
        targetRole: 'Developer',
        domain: '',
        dreamCompany: '',
        location: '',
        workMode: '',
        experienceLevel: '',
        locationDetails: { displayName: '', country: '', countryCode: 'IN' },
      },
    });
  });
});
