import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const supabaseUrl = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !anonKey) {
  throw new Error('Set SUPABASE_URL and SUPABASE_ANON_KEY from the local Supabase stack status.');
}

const baseUrl = new URL(supabaseUrl);
if (
  baseUrl.protocol !== 'http:'
  || !['127.0.0.1', 'localhost'].includes(baseUrl.hostname)
) {
  throw new Error('This integration test only permits a local HTTP Supabase URL.');
}

const apiUrl = baseUrl.origin;
const emailSuffix = `${Date.now()}-${randomUUID()}@example.test`;
const fileName = 'storage-policy-test.pdf';
const fileBytes = Buffer.from('%PDF-1.4\nCareerNova local Storage policy test\n');

async function signUp(label) {
  const response = await fetch(`${apiUrl}/auth/v1/signup`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      email: `${label}-${emailSuffix}`,
      password: `Local-test-${randomUUID()}-Aa1!`,
    }),
  });
  const result = await response.json();
  assert.equal(response.ok, true, `Local ${label} signup failed with HTTP ${response.status}.`);
  assert.ok(result.access_token, `Local ${label} signup returned no session; check local email confirmation settings.`);
  assert.ok(result.user?.id, `Local ${label} signup returned no user id.`);

  return { id: result.user.id, accessToken: result.access_token };
}

function headersFor(user, extra = {}) {
  return {
    apikey: anonKey,
    authorization: `Bearer ${user.accessToken}`,
    ...extra,
  };
}

function storageObjectUrl(path) {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  return `${apiUrl}/storage/v1/object/resumes/${encodedPath}`;
}

async function downloadOwnObject(user, path) {
  return fetch(`${apiUrl}/storage/v1/object/authenticated/resumes/${path.split('/').map(encodeURIComponent).join('/')}`, {
    headers: headersFor(user),
  });
}

const owner = await signUp('owner');
const otherUser = await signUp('other');
const resumeId = randomUUID();
const storagePath = `${owner.id}/resumes/${resumeId}/${fileName}`;
const crossUploadResumeId = randomUUID();
const crossUploadPath = `${owner.id}/resumes/${crossUploadResumeId}/cross-user-upload.pdf`;
const resumeMetadataUrl = `${apiUrl}/rest/v1/resumes`;

async function insertResumeMetadata(id, path, name) {
  return fetch(`${resumeMetadataUrl}?select=id`, {
    method: 'POST',
    headers: headersFor(owner, {
      'content-type': 'application/json',
      prefer: 'return=minimal',
    }),
    body: JSON.stringify({
      id,
      user_id: owner.id,
      file_name: name,
      mime_type: 'application/pdf',
      size_bytes: fileBytes.length,
      storage_path: path,
    }),
  });
}

const metadataResponse = await insertResumeMetadata(resumeId, storagePath, fileName);
assert.equal(metadataResponse.ok, true, `Owner resume metadata insert failed with HTTP ${metadataResponse.status}.`);
const crossUploadMetadataResponse = await insertResumeMetadata(
  crossUploadResumeId,
  crossUploadPath,
  'cross-user-upload.pdf',
);
assert.equal(
  crossUploadMetadataResponse.ok,
  true,
  `Owner cross-upload target metadata insert failed with HTTP ${crossUploadMetadataResponse.status}.`,
);

const uploadResponse = await fetch(storageObjectUrl(storagePath), {
  method: 'POST',
  headers: headersFor(owner, {
    'content-type': 'application/pdf',
    'x-upsert': 'false',
  }),
  body: fileBytes,
});
assert.equal(uploadResponse.ok, true, `Owner resume upload failed with HTTP ${uploadResponse.status}.`);

const ownerDownload = await downloadOwnObject(owner, storagePath);
assert.equal(ownerDownload.status, 200, 'Owner cannot download their own resume object.');
assert.deepEqual(Buffer.from(await ownerDownload.arrayBuffer()), fileBytes);

const anonymousDownload = await fetch(
  `${apiUrl}/storage/v1/object/authenticated/resumes/${storagePath.split('/').map(encodeURIComponent).join('/')}`,
  { headers: { apikey: anonKey } },
);
assert.notEqual(anonymousDownload.status, 200, 'Anonymous client downloaded a private resume object.');
await anonymousDownload.arrayBuffer();

const otherUserDownload = await downloadOwnObject(otherUser, storagePath);
assert.notEqual(otherUserDownload.status, 200, 'Another user downloaded this resume object.');
await otherUserDownload.arrayBuffer();

const crossUserUpload = await fetch(storageObjectUrl(crossUploadPath), {
  method: 'POST',
  headers: headersFor(otherUser, {
    'content-type': 'application/pdf',
    'x-upsert': 'false',
  }),
  body: fileBytes,
});
assert.equal(crossUserUpload.ok, false, 'Another user uploaded to this resume object path.');

const crossUserUpdate = await fetch(storageObjectUrl(storagePath), {
  method: 'POST',
  headers: headersFor(otherUser, {
    'content-type': 'application/pdf',
    'x-upsert': 'true',
  }),
  body: Buffer.from('%PDF-1.4\nunauthorized replacement\n'),
});
assert.equal(crossUserUpdate.ok, false, 'Another user updated this resume object.');

const crossUserDelete = await fetch(`${apiUrl}/storage/v1/object/resumes`, {
  method: 'DELETE',
  headers: headersFor(otherUser, { 'content-type': 'application/json' }),
  body: JSON.stringify({ prefixes: [storagePath] }),
});
await crossUserDelete.arrayBuffer();

const ownerDownloadAfterDeniedActions = await downloadOwnObject(owner, storagePath);
assert.equal(ownerDownloadAfterDeniedActions.status, 200, 'Another user deleted or changed the owner resume object.');
assert.deepEqual(Buffer.from(await ownerDownloadAfterDeniedActions.arrayBuffer()), fileBytes);

const ownerDelete = await fetch(`${apiUrl}/storage/v1/object/resumes`, {
  method: 'DELETE',
  headers: headersFor(owner, { 'content-type': 'application/json' }),
  body: JSON.stringify({ prefixes: [storagePath] }),
});
assert.equal(ownerDelete.ok, true, `Owner resume delete failed with HTTP ${ownerDelete.status}.`);

const metadataDelete = await fetch(`${resumeMetadataUrl}?id=eq.${resumeId}`, {
  method: 'DELETE',
  headers: headersFor(owner),
});
assert.equal(metadataDelete.ok, true, `Owner resume metadata cleanup failed with HTTP ${metadataDelete.status}.`);
const crossUploadMetadataDelete = await fetch(`${resumeMetadataUrl}?id=eq.${crossUploadResumeId}`, {
  method: 'DELETE',
  headers: headersFor(owner),
});
assert.equal(
  crossUploadMetadataDelete.ok,
  true,
  `Owner cross-upload metadata cleanup failed with HTTP ${crossUploadMetadataDelete.status}.`,
);

console.log('Local Storage access checks passed for anonymous, owner, and cross-user access.');
