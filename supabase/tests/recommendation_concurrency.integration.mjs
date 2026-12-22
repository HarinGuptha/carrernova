import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the local Supabase stack.');
}

const baseUrl = new URL(supabaseUrl);
if (
  baseUrl.protocol !== 'http:'
  || !['127.0.0.1', 'localhost'].includes(baseUrl.hostname)
) {
  throw new Error('This concurrency integration test only permits a local HTTP Supabase URL.');
}

const apiUrl = baseUrl.origin;
const headers = {
  apikey: serviceRoleKey,
  authorization: `Bearer ${serviceRoleKey}`,
  'content-type': 'application/json',
};
const createdUserIds = [];
const jobIds = [];

async function request(path, options = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    ...options,
    headers: { ...headers, ...options.headers },
  });
  if (!response.ok) {
    await response.arrayBuffer();
    throw new Error(`Local recommendation concurrency check failed with HTTP ${response.status}.`);
  }
  if (response.status === 204) return null;
  return response.json();
}

async function createUser() {
  const user = await request('/auth/v1/admin/users', {
    method: 'POST',
    body: JSON.stringify({
      email: `recommendation-${randomUUID()}@example.test`,
      password: `Local-${randomUUID()}-Aa1!`,
      email_confirm: true,
    }),
  });
  assert.ok(user.id, 'Local Auth did not return the new user UUID.');
  createdUserIds.push(user.id);
  return user.id;
}

async function createQueuedJob(userId, suffix) {
  const rows = await request('/rest/v1/processing_jobs', {
    method: 'POST',
    headers: { prefer: 'return=representation' },
    body: JSON.stringify({
      user_id: userId,
      job_type: 'recommendation_generation',
      idempotency_key: `${randomUUID()}-${suffix}`,
    }),
  });
  assert.ok(Array.isArray(rows) && rows[0]?.id, 'Local queue did not return the inserted job.');
  jobIds.push(rows[0].id);
}

const owners = [];
try {
  owners.push(await createUser());
  owners.push(await createUser());
  await createQueuedJob(owners[0], 'one');
  await createQueuedJob(owners[0], 'two');
  await createQueuedJob(owners[1], 'three');

  const claimResults = await Promise.all(
    Array.from({ length: 8 }, () => request('/rest/v1/rpc/claim_recommendation_generation_job', {
      method: 'POST',
      body: '{}',
    })),
  );
  const claimed = claimResults.flatMap((rows) => Array.isArray(rows) ? rows : []);
  const claimedOwners = claimed.map((row) => row.user_id);
  assert.equal(
    new Set(claimedOwners).size,
    claimedOwners.length,
    'Concurrent workers claimed multiple recommendation jobs for the same user.',
  );

  const activeRows = await request(
    `/rest/v1/processing_jobs?user_id=in.(${owners.join(',')})&job_type=eq.recommendation_generation&status=eq.processing&select=user_id`,
  );
  assert.equal(
    new Set(activeRows.map((row) => row.user_id)).size,
    activeRows.length,
    'The database contains multiple active recommendation jobs for one user.',
  );

  console.log('Local concurrent recommendation claims passed per-user exclusivity checks.');
} finally {
  if (jobIds.length) {
    const ids = jobIds.map(encodeURIComponent).join(',');
    await request(`/rest/v1/processing_jobs?id=in.(${ids})`, { method: 'DELETE' });
  }
  for (const userId of createdUserIds) {
    await request(`/auth/v1/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
  }
}
