import type { User } from '@supabase/supabase-js';
import { getSupabaseClient } from '../config/supabase';
import type { CandidatePreferences, CandidateProfile } from '../types/profile';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function stringValue(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function normalizeLocationDetails(value: unknown): CandidatePreferences['locationDetails'] {
  if (!isRecord(value)) {
    return undefined;
  }

  return {
    displayName: stringValue(value.displayName),
    country: stringValue(value.country),
    countryCode: stringValue(value.countryCode),
    ...(typeof value.state === 'string' ? { state: value.state } : {}),
    ...(typeof value.city === 'string' ? { city: value.city } : {}),
    ...(typeof value.postalCode === 'string' ? { postalCode: value.postalCode } : {}),
  };
}

function normalizePreferences(value: unknown): CandidatePreferences | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const locationDetails = normalizeLocationDetails(value.locationDetails);
  return {
    targetRole: stringValue(value.targetRole),
    domain: stringValue(value.domain),
    dreamCompany: stringValue(value.dreamCompany),
    location: stringValue(value.location),
    workMode: stringValue(value.workMode),
    experienceLevel: stringValue(value.experienceLevel),
    ...(typeof value.employmentType === 'string' ? { employmentType: value.employmentType } : {}),
    ...(locationDetails ? { locationDetails } : {}),
  };
}

export async function getUserProfile(user: User): Promise<CandidateProfile | null> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('profiles')
    .select('id, display_name, photo_url, reviewed_profile, preferences, stats, created_at, updated_at')
    .eq('id', user.id)
    .maybeSingle();

  if (error) {
    throw error;
  }
  let profile = data;
  if (!profile) {
    const { data: ensuredUserId, error: ensureError } = await client.rpc('ensure_current_profile');
    if (ensureError) {
      throw ensureError;
    }
    if (ensuredUserId !== user.id) {
      throw new Error('Supabase did not confirm the current profile identity.');
    }

    const { data: recoveredProfile, error: recoveredProfileError } = await client
      .from('profiles')
      .select('id, display_name, photo_url, reviewed_profile, preferences, stats, created_at, updated_at')
      .eq('id', user.id)
      .maybeSingle();
    if (recoveredProfileError) {
      throw recoveredProfileError;
    }
    profile = recoveredProfile;
  }
  if (!profile) {
    throw new Error('Supabase did not create the current user profile.');
  }

  const metadata = user.user_metadata;
  return {
    uid: profile.id,
    email: user.email ?? null,
    displayName: profile.display_name
      ?? (typeof metadata.display_name === 'string' ? metadata.display_name : null)
      ?? (typeof metadata.full_name === 'string' ? metadata.full_name : null),
    photoURL: profile.photo_url
      ?? (typeof metadata.avatar_url === 'string' ? metadata.avatar_url : null),
    reviewedProfile: profile.reviewed_profile,
    preferences: normalizePreferences(profile.preferences),
    stats: profile.stats,
    createdAt: profile.created_at,
    updatedAt: profile.updated_at,
  };
}

export type PreferenceRefreshStatus = 'not_requested' | 'requested' | 'not_ready' | 'failed';

export async function saveCandidatePreferences(
  userId: string,
  preferences: CandidatePreferences,
  previousPreferences?: CandidatePreferences,
): Promise<PreferenceRefreshStatus> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('profiles')
    .update({ preferences })
    .eq('id', userId)
    .select('id')
    .maybeSingle();

  if (error) {
    throw error;
  }
  if (!data) {
    throw new Error('The Supabase profile could not be found for this account.');
  }

  const previousEmploymentType = previousPreferences?.employmentType?.trim() ?? '';
  const savedEmploymentType = preferences.employmentType?.trim() ?? '';
  if (previousEmploymentType === savedEmploymentType) return 'not_requested';

  try {
    const { data: jobId, error: refreshError } = await client.rpc('request_personalized_recommendations');
    if (refreshError?.code === '22023') return 'not_ready';
    if (refreshError || typeof jobId !== 'string' || !jobId) return 'failed';
    return 'requested';
  } catch {
    return 'failed';
  }
}

export async function saveUserDisplayName(userId: string, displayName: string) {
  const { data, error } = await getSupabaseClient()
    .from('profiles')
    .update({ display_name: displayName.trim() })
    .eq('id', userId)
    .select('id')
    .maybeSingle();

  if (error) {
    throw error;
  }
  if (!data) {
    throw new Error('The Supabase profile could not be found for this account.');
  }
}
