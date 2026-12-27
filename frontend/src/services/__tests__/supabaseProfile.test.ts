import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import type { User } from '@supabase/supabase-js';
import { getSupabaseClient } from '../../config/supabase';
import { getUserProfile, saveCandidatePreferences } from '../supabaseProfile';
import type { CandidatePreferences } from '../../types/profile';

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
    update: jest.fn(() => query),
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
  const previousPreferences: CandidatePreferences = {
    targetRole: 'Developer',
    domain: 'Technology',
    dreamCompany: '',
    location: 'Japan',
    workMode: 'Remote',
    experienceLevel: '0–2 years',
    employmentType: 'Full-time',
  };

  test('does not make a duplicate refresh request when employment type is unchanged', async () => {
    profileResponses = [{ data: { id: user.id }, error: null }];

    await expect(saveCandidatePreferences(user.id, previousPreferences, previousPreferences))
      .resolves.toBe('not_requested');
    expect(rpc).not.toHaveBeenCalled();
  });

  test('queues a refresh when employment type changes outside the database trigger inputs', async () => {
    profileResponses = [{ data: { id: user.id }, error: null }];
    rpc.mockResolvedValue({ data: '20000000-0000-0000-0000-000000000801', error: null });
    const updatedPreferences = { ...previousPreferences, employmentType: 'Internship' };

    await expect(saveCandidatePreferences(user.id, updatedPreferences, previousPreferences))
      .resolves.toBe('requested');
    expect(rpc).toHaveBeenCalledWith('request_personalized_recommendations');
  });

  test('reports when saved preferences are not ready for recommendations', async () => {
    profileResponses = [{ data: { id: user.id }, error: null }];
    rpc.mockResolvedValue({
      data: null,
      error: Object.assign(new Error('profile incomplete'), { code: '22023' }),
    });

    await expect(saveCandidatePreferences(
      user.id,
      { ...previousPreferences, employmentType: 'Internship' },
      previousPreferences,
    )).resolves.toBe('not_ready');
  });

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
