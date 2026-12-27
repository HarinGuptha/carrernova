import { getSupabaseClient } from '../config/supabase';
import type { CareerHubRecord, CareerHubSection } from '../types/careerHub';

const sections = new Set<CareerHubSection>([
  'interview',
  'applications',
  'portfolio',
  'mentorship',
  'analytics',
  'achievements',
  'community',
  'planner',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

async function assertCurrentUser(userId: string) {
  const { data, error } = await getSupabaseClient().auth.getSession();
  if (error) throw new Error('Unable to verify the current Supabase session.');
  if (!userId || data.session?.user.id !== userId) {
    throw new Error('Career Hub data is available only to the signed-in user.');
  }
}

export async function getCareerHubRecords(userId: string): Promise<CareerHubRecord[]> {
  await assertCurrentUser(userId);
  const { data, error } = await getSupabaseClient()
    .from('career_hub_records')
    .select('section, item_id, data, updated_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });
  if (error) throw new Error('Unable to load your Career Hub data.');
  return (Array.isArray(data) ? data : []).flatMap((row) => {
    if (!isRecord(row)
      || typeof row.section !== 'string'
      || !sections.has(row.section as CareerHubSection)
      || typeof row.item_id !== 'string'
      || !isRecord(row.data)
      || typeof row.updated_at !== 'string') return [];
    return [{
      section: row.section as CareerHubSection,
      itemId: row.item_id,
      data: row.data,
      updatedAt: row.updated_at,
    }];
  });
}

export async function saveCareerHubRecord(
  userId: string,
  section: CareerHubSection,
  itemId: string,
  data: Record<string, unknown>,
): Promise<void> {
  if (!itemId.trim() || itemId.length > 128) throw new Error('Career Hub item identifier is invalid.');
  await assertCurrentUser(userId);
  const { error } = await getSupabaseClient()
    .from('career_hub_records')
    .upsert({
      user_id: userId,
      section,
      item_id: itemId,
      data,
    }, { onConflict: 'user_id,section,item_id' });
  if (error) throw new Error('Unable to save your Career Hub update.');
}

export async function deleteCareerHubRecord(
  userId: string,
  section: CareerHubSection,
  itemId: string,
): Promise<void> {
  await assertCurrentUser(userId);
  const { error } = await getSupabaseClient()
    .from('career_hub_records')
    .delete()
    .eq('user_id', userId)
    .eq('section', section)
    .eq('item_id', itemId);
  if (error) throw new Error('Unable to remove the Career Hub item.');
}

