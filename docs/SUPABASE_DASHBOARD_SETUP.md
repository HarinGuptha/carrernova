# Supabase Dashboard Setup and Validation

This guide covers schema inspection and optional test setup in an isolated Supabase development project. New users use Supabase Auth. No identities or historical application data are imported from another backend.

> **Do not use this guide to apply migrations to production.** The owner reports that `20261221221200_resume_processing_worker.sql`, `20261221234000_personalized_job_recommendations.sql`, and `20261222002000_profile_recovery_rpc.sql` have already been applied to production. Preserve the existing Supabase account and uploaded resume; do not reset the project or rerun migrations. Use only a disposable local or dedicated development project for the setup and test procedures below. Hosted state was not independently inspected in this repository session.

## What is in the repository

Apply these migrations in timestamp order:

1. [`supabase/migrations/20261221114400_supabase_foundation.sql`](../supabase/migrations/20261221114400_supabase_foundation.sql)
2. [`supabase/migrations/20261221221200_resume_processing_worker.sql`](../supabase/migrations/20261221221200_resume_processing_worker.sql)
3. [`supabase/migrations/20261221234000_personalized_job_recommendations.sql`](../supabase/migrations/20261221234000_personalized_job_recommendations.sql)
4. [`supabase/migrations/20261222002000_profile_recovery_rpc.sql`](../supabase/migrations/20261222002000_profile_recovery_rpc.sql)

The first creates `profiles`, `resumes`, `job_recommendations`, and `processing_jobs`; their indexes, constraints and timestamp/auth triggers; table grants and RLS policies; and the private `resumes` Storage bucket and policies. The second adds resume enqueue/profile-save RPCs and service-role-only resume worker RPCs. The third adds relevant-profile-change enqueueing, authenticated manual refresh, database-enforced per-user worker claims, retry/stale-claim handling, and atomic user-owned recommendation persistence. The fourth adds a narrowly granted authenticated RPC that recreates only the caller's missing profile row without granting direct profile inserts. These migrations do not create an extension.

The other files are not migrations:

| File | Purpose | Dashboard use |
| --- | --- | --- |
| [`supabase/tests/foundation_rls.test.sql`](../supabase/tests/foundation_rls.test.sql) | 46 pgTAP assertions with synthetic Auth users and a final rollback | Can be run as one SQL script in SQL Editor after enabling pgTAP. It is a test, not a migration. |
| [`supabase/tests/resume_processing.test.sql`](../supabase/tests/resume_processing.test.sql) | 28 pgTAP assertions for enqueue ownership/idempotency, reviewed-profile saves, worker-only RPCs, and retry transitions | Run separately after migrations 1 and 2, as one SQL Editor script. It does not upload Storage objects. |
| [`supabase/tests/recommendation_processing.test.sql`](../supabase/tests/recommendation_processing.test.sql) | 40 pgTAP assertions for selective profile enqueueing, identity-bound refresh, job ownership, retries, stale-claim fencing, and stable recommendation upserts | Run separately after all three migrations, as one SQL Editor script. The partial unique index assertion is not a substitute for testing two concurrently running workers. |
| [`supabase/tests/profile_recovery.test.sql`](../supabase/tests/profile_recovery.test.sql) | 8 pgTAP assertions for authenticated, identity-bound, idempotent profile recovery | Run separately after migration 4, as one SQL Editor script. |
| [`supabase/tests/recommendation_concurrency.integration.mjs`](../supabase/tests/recommendation_concurrency.integration.mjs) | Sends concurrent service-role claim RPCs with disposable local Auth users and queued jobs | Local-only integration test; refuses non-local URLs and cleans up created rows/users. Requires the migrations and local Supabase service key. |
| [`supabase/tests/storage_access.integration.mjs`](../supabase/tests/storage_access.integration.mjs) | Exercises real Storage HTTP operations against a local Supabase URL | Not a Dashboard script. It deliberately rejects hosted URLs; use the live-client test steps below for a hosted development project. |
| [`supabase/config.toml`](../supabase/config.toml) | Supabase CLI configuration containing `project_id = "careernova"` | CLI-only; do not paste it into SQL Editor. The value is not a hosted project reference. |

The SQL tests declare plans of 46, 28, 40, and 8 respectively; those are test counts, **not** evidence that the tests have passed. None of the files enables pgTAP itself.

## 1. Prepare a safe Dashboard project

1. Sign in to the Supabase Dashboard and create or select a disposable **development/test** project with a fresh database. Do not select production or any project containing data that must be preserved.
2. Before running SQL, confirm the project name and project reference in the Dashboard. Keep the database password in a password manager; it is not needed for the SQL Editor steps below.
3. Open **SQL Editor** for that project. SQL Editor statements run with elevated database access. A query run there as `postgres` is not by itself proof that client RLS works.
4. Do not use the project for real user data during these tests.

## 2. Enable pgTAP for the SQL test file

The migration does not need any extension enabled manually. `gen_random_uuid()` is available in the supported PostgreSQL version, while `auth.uid()` and `storage.foldername()` are supplied by Supabase Auth and Storage.

To run `foundation_rls.test.sql`, enable pgTAP first:

1. In the Dashboard open **Database → Extensions**.
2. Search for `pgtap` and enable it.
3. Confirm it is installed:

   ```sql
   select extname
   from pg_extension
   where extname = 'pgtap';
   ```

The test file calls pgTAP functions such as `plan`, `ok`, `throws_ok`, and `finish` without creating the extension. Do not enable unrelated extensions just for this migration.

## 3. Apply all four migrations in order

1. Open [`20261221114400_supabase_foundation.sql`](../supabase/migrations/20261221114400_supabase_foundation.sql) in the repository.
2. Copy the **entire file** into the development project's SQL Editor, confirm the project, and run it once.
3. Only after the foundation migration succeeds, run the **entire** [`20261221221200_resume_processing_worker.sql`](../supabase/migrations/20261221221200_resume_processing_worker.sql) file.
4. After the resume-worker migration succeeds, run [`20261221234000_personalized_job_recommendations.sql`](../supabase/migrations/20261221234000_personalized_job_recommendations.sql).
5. After the recommendation migration succeeds, run [`20261222002000_profile_recovery_rpc.sql`](../supabase/migrations/20261222002000_profile_recovery_rpc.sql).
6. If any file reports an error, stop and inspect the resulting schema before doing anything else. Do not blindly rerun a migration.

The foundation migration uses `CREATE TABLE`, `CREATE POLICY`, and `CREATE TRIGGER` statements that are not generally rerunnable after a partial or successful application. The worker migration is transactional, but it does not replace or repair a missing foundation schema.

**Migration-history caveat:** running SQL through the hosted Dashboard does not record this file as applied in the CLI migration history. Do not later assume `supabase db push` knows it was run. If the project will later be managed with CLI migrations, agree on a reviewed baseline/history synchronization before using CLI deployment commands. Supabase documents this caveat in its [database migration guide](https://supabase.com/docs/guides/deployment/database-migrations).

## 4. Verify tables, RLS, triggers, and grants

Run these read-only queries in SQL Editor after the migration.

### Tables and RLS

```sql
select
  n.nspname as schema_name,
  c.relname as table_name,
  c.relrowsecurity as rls_enabled
from pg_class as c
join pg_namespace as n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and c.relname in (
    'profiles',
    'resumes',
    'job_recommendations',
    'processing_jobs'
  )
order by c.relname;
```

Expect exactly four rows and `rls_enabled = true` for each. `relforcerowsecurity` is not enabled by this migration; that is not an error.

### Policies

```sql
select
  schemaname,
  tablename,
  policyname,
  roles,
  cmd,
  qual,
  with_check
from pg_policies
where (schemaname = 'public' and tablename in (
         'profiles',
         'resumes',
         'job_recommendations',
         'processing_jobs'
       ))
   or (schemaname = 'storage'
       and tablename = 'objects'
       and policyname like 'resumes_storage_%')
order by schemaname, tablename, policyname;
```

Expect these public-table policies:

- `profiles_select_own`, `profiles_update_own`
- `resumes_select_own`, `resumes_insert_own`, `resumes_update_own`, `resumes_delete_own`
- `job_recommendations_select_own`
- `processing_jobs_select_own`

Expect these Storage policies:

- `resumes_storage_select_own`: authenticated user plus matching user, resume ID, and `storage_path`.
- `resumes_storage_insert_own`: authenticated user plus matching user, resume ID, and `storage_path`.
- `resumes_storage_delete_own`: authenticated user restricted to their own `{user-id}/resumes/` path.
- No `resumes_storage_update` policy.

The delete policy is owner-path restricted; unlike select/insert, it does not require a matching resume metadata row. The three Storage policies do not make a public bucket.

### Table-level grants

```sql
select grantee, table_name, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in (
    'profiles',
    'resumes',
    'job_recommendations',
    'processing_jobs'
  )
  and grantee in ('anon', 'authenticated', 'service_role')
order by table_name, grantee, privilege_type;
```

Expected client access:

- `anon`: no grants on these four tables.
- `authenticated`: profile read; resume read/delete; recommendation read; processing-job read.
- `service_role`: server-side access only. It bypasses RLS; never put its secret key in Expo or use it for client-isolation tests.

Column-level grants are separate; inspect them with:

```sql
select grantee, table_name, column_name, privilege_type
from information_schema.column_privileges
where table_schema = 'public'
  and table_name in ('profiles', 'resumes')
  and grantee in ('anon', 'authenticated', 'service_role')
order by table_name, grantee, column_name, privilege_type;
```

Authenticated profile updates should be limited to `display_name`, `photo_url`, `reviewed_profile`, and `preferences`. Authenticated resume inserts are limited to `id`, `user_id`, `file_name`, `mime_type`, `size_bytes`, and `storage_path`; after upload, the owner can update only `reviewed_profile`. The original file name, MIME type, size, and Storage path remain immutable so metadata continues to describe the uploaded object. Extraction fields, errors/messages, and `is_active` are worker-controlled.

The worker and profile-recovery migrations add these function privileges:

- `authenticated` can call `enqueue_resume_processing(uuid)` for their own resume and `save_reviewed_resume_profile(uuid,jsonb)` for an owned, ready resume.
- `authenticated` can call `ensure_current_profile()`; the function derives its only permitted profile ID from `auth.uid()`. It does not grant direct profile insert access.
- `service_role` alone can call `claim_resume_processing_job()`, `complete_resume_processing(uuid,timestamptz,text,jsonb,text)`, and `fail_resume_processing_job(uuid,timestamptz,text,integer,integer)`.
- Clients cannot create/update queue rows directly or claim, complete, or fail jobs. The enqueue RPC uses a per-resume idempotency key. Claimed jobs use a 15-minute lease so a crashed worker's job can be retried; the returned claim timestamp fences off a stale worker after a job is reclaimed.

### Triggers

```sql
select
  c.relname as table_name,
  t.tgname as trigger_name,
  pg_get_triggerdef(t.oid) as definition
from pg_trigger as t
join pg_class as c on c.oid = t.tgrelid
join pg_namespace as n on n.oid = c.relnamespace
where not t.tgisinternal
  and (
    (n.nspname = 'public' and c.relname in (
      'profiles', 'resumes', 'job_recommendations', 'processing_jobs'
    ))
    or (n.nspname = 'auth' and c.relname = 'users')
  )
order by n.nspname, c.relname, t.tgname;
```

Expect four `*_set_updated_at` triggers and `on_auth_user_created` on `auth.users`.

## 5. Verify the private resume bucket and policies

The migration creates the bucket. Do not create a duplicate in the Storage UI.

1. Open **Storage** in the Dashboard and confirm a `resumes` bucket exists and is **private**.
2. Confirm its size limit is **10 MiB** and allowed MIME types are only:
   - `application/pdf`
   - `application/vnd.openxmlformats-officedocument.wordprocessingml.document`
3. Confirm the three `resumes_storage_*` policies shown by the policy query above. Storage access is controlled by RLS policies on `storage.objects`; bucket settings alone do not prove cross-user isolation.

The following read-only query checks bucket settings:

```sql
select id, name, public, file_size_limit, allowed_mime_types
from storage.buckets
where id = 'resumes';
```

Expect `public = false`, `file_size_limit = 10485760`, and the two MIME types above.

## 6. Run the pgTAP assertions in Dashboard SQL Editor

After enabling pgTAP, run each file as a **separate** SQL Editor script, copying the entire file:

1. [`foundation_rls.test.sql`](../supabase/tests/foundation_rls.test.sql) covers the foundation schema, owner access, client denials, metadata constraints, and policy definitions.
2. [`resume_processing.test.sql`](../supabase/tests/resume_processing.test.sql) covers enqueue ownership/idempotency, atomic reviewed-profile saves, and service-role worker RPCs.
3. [`recommendation_processing.test.sql`](../supabase/tests/recommendation_processing.test.sql) covers profile-change filtering, authenticated refresh, per-user queue constraints, ownership/RLS, retries, and stable job snapshots.
4. [`profile_recovery.test.sql`](../supabase/tests/profile_recovery.test.sql) deletes only synthetic profiles inside its rollback transaction and verifies that authenticated recovery recreates a profile for the JWT identity only.

Review each file's `finish()` results:

- The foundation plan should be `1..46`; the resume-worker plan should be `1..28`; the recommendation-worker plan should be `1..40`; the profile-recovery plan should be `1..8`.
- Every assertion should be `ok`.
- Any `not ok`, SQL error, or missing result is a failure to investigate, not a pass.

The SQL files test Storage policy definitions/bucket metadata and database RPCs; they do **not** upload or download actual Storage objects. Policy-existence assertions do not prove cross-user Storage isolation. Dashboard SQL Editor runs with elevated access by default, so a plain query in the editor is not an RLS test. The pgTAP files explicitly switch roles and set JWT claims for database assertions.

Supabase's documented automated runner is `supabase test db`; that runner is CLI-based. The Dashboard SQL Editor execution above is a manual alternative for this SQL/pgTAP file, but does not provide the CLI runner's automated process exit status.

## 7. Optional manual isolation check with two real test accounts

For an additional account-based check:

1. In **Authentication → Users**, create two disposable development users. Record their user UUIDs as `USER_A_UUID` and `USER_B_UUID`; do not share their passwords.
2. Both users should have a `public.profiles` row created by the migration's `on_auth_user_created` trigger.
3. In SQL Editor, run the following as a single transaction after replacing the two UUID placeholders and making the test filenames unique. This seeds only temporary resume metadata; it does not create Storage objects.

   ```sql
   begin;

   insert into public.resumes (user_id, file_name, mime_type, storage_path)
   values
     ('USER_A_UUID', 'dashboard-rls-a-unique.pdf', 'application/pdf',
      'USER_A_UUID/resumes/dashboard-rls-a-unique.pdf'),
     ('USER_B_UUID', 'dashboard-rls-b-unique.pdf', 'application/pdf',
      'USER_B_UUID/resumes/dashboard-rls-b-unique.pdf');

   set local role authenticated;
   select set_config('request.jwt.claim.sub', 'USER_A_UUID', true);
   select set_config(
     'request.jwt.claims',
     '{"sub":"USER_A_UUID","role":"authenticated"}',
     true
   );
   select auth.uid(); -- should be USER_A_UUID
   select file_name from public.resumes; -- should show only A's test row
   select file_name from public.resumes
     where file_name = 'dashboard-rls-b-unique.pdf'; -- should show zero rows

   select set_config('request.jwt.claim.sub', 'USER_B_UUID', true);
   select set_config(
     'request.jwt.claims',
     '{"sub":"USER_B_UUID","role":"authenticated"}',
     true
   );
   select auth.uid(); -- should be USER_B_UUID
   select file_name from public.resumes; -- should show only B's test row
   select file_name from public.resumes
     where file_name = 'dashboard-rls-a-unique.pdf'; -- should show zero rows

   rollback;
   ```

Replace each placeholder everywhere, including inside the JSON claim, with the actual UUID (without angle brackets). Keep the insert and all checks in the same editor run so `SET LOCAL` and the final rollback apply. If the editor reports an error, stop and inspect before retrying.

This check validates table RLS under simulated authenticated claims. It is not an end-to-end Auth/API request test.

## 8. Test Storage isolation through a real client

The Dashboard's SQL Editor and Storage browser are privileged administrative tools; do not use their apparent access as evidence that user A or user B can or cannot reach an object. Do not use a secret/service-role key for this test.

The local [`storage_access.integration.mjs`](../supabase/tests/storage_access.integration.mjs) test signs up two disposable users through the local Auth API and makes Storage HTTP requests using each user's access token. It attempts owner upload/download/delete and cross-user download/upload/overwrite/delete; after B's delete attempt it verifies A's object still downloads with unchanged bytes. This is actual local API-level isolation coverage, not just a query for policy existence. The test deliberately rejects hosted URLs.

For hosted-development validation, use two independent Supabase clients signed in as disposable test accounts, with only the project's **publishable** key. These checks require actual authenticated sessions because the Dashboard SQL Editor and Storage browser do not exercise a user's JWT:

1. As user A, insert a `public.resumes` metadata row using an ID and path of `{A-user-id}/resumes/{resume-id}/test.pdf`, then upload a small PDF to that exact path in the private `resumes` bucket.
2. Verify user A can download the object and receives the same bytes.
3. As user B, attempt to download that path, upload to a second A-owned metadata path, overwrite the existing object (`upsert`), and delete it.
4. Verify B cannot download/upload/overwrite it. After B's delete attempt, sign in as A again and confirm the original object still downloads unchanged.
5. With no user session, verify the private object cannot be downloaded.
6. As A, delete the test object and metadata, then remove both disposable users in **Authentication → Users**.

Use authenticated client SDK calls (`storage.from('resumes').upload`, `download`, and `remove`) or equivalent HTTP requests carrying each user's JWT. Do not use a service-role key. Keep the existing integration test local-only; do not remove its guard or repoint it at a hosted project. A dedicated temporary client/API test with two real sessions is required to validate hosted-development Storage behavior.

## 9. Generate TypeScript types without the CLI

Supabase documents Dashboard type generation:

1. Open the development project's **API** page (the Dashboard route is `https://supabase.com/dashboard/project/<PROJECT_REF>/api?page=tables-intro`).
2. Find the TypeScript/database types section and generate or download types for the `public` schema.
3. Save the generated content as `frontend/src/types/database.types.ts`; review that it includes the four foundation tables and their columns. Do not hand-author it or include keys/passwords.
4. Commit the generated file only after confirming it corresponds to the development schema you validated.

The frontend currently reads only `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in [`frontend/src/config/supabase.ts`](../frontend/src/config/supabase.ts). It does not currently pass a `Database` type to `createClient`, so generating the file does not by itself change runtime behavior. Do not add a secret key to frontend variables.

If Dashboard type generation is unavailable in your account/UI, use the official [type-generation guide](https://supabase.com/docs/guides/api/rest/generating-types) for its optional CLI workflow. It requires a CLI and project access token; do not put a database password or secret key in the Expo app.

## Environment variable names to use

The existing frontend configuration expects exactly:

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

Use the project's URL and public publishable key from the Dashboard's **Connect** dialog or **Settings → API Keys**. These `EXPO_PUBLIC_*` values are shipped in the client. Never use `service_role`, a secret key, a database password, or a worker secret there. Current new Supabase projects use publishable keys; do not substitute a secret key because a policy test is inconvenient.

## Supabase Auth, Google, and GitHub OAuth setup for M3/M6

The frontend implements email/password, Google OAuth, and GitHub OAuth through Supabase Auth. Provider credentials and allow-listed redirects must be configured separately in the development Supabase project.

Do these steps only in a dedicated development Supabase project:

1. In **Authentication → URL Configuration**, set the development web Site URL to the exact local web origin you use (Expo web commonly uses `http://localhost:8081`).
2. Add these development redirect URLs to the allow list:
   - `http://localhost:8081` for web signup confirmation and web OAuth.
   - `careernova://auth/callback` for native signup confirmation and OAuth.
   - Add any other local host/port only when it is actually used. Do not use wildcard redirects.
3. In **Authentication → Providers → Google**, enable Google and note the Supabase callback URL shown by the Dashboard. It is normally `https://<project-ref>.supabase.co/auth/v1/callback`.
4. In Google Cloud Console, create a **Web application** OAuth client for this browser-based Supabase OAuth flow. Add the Supabase callback URL from step 3 as an **Authorized redirect URI**. Add the actual web origin (for example `http://localhost:8081`) as an **Authorized JavaScript origin**.
5. Enter that OAuth client ID and client secret in the development project's Google provider settings in Supabase. Keep the client secret in Supabase/Google Cloud only; it is not an Expo environment variable.
6. In **Authentication → Providers → GitHub**, enable GitHub and note the same Supabase callback URL. In GitHub **Settings → Developer settings → OAuth Apps**, create a dedicated OAuth App; set its homepage to the development web origin and its authorization callback to the Supabase callback URL. Enter its client ID and secret in Supabase's GitHub provider settings. Do not use the app deep link as GitHub's callback URL; Supabase redirects to the allow-listed app URL after provider authentication.
7. In **Authentication → Providers → Email**, keep email confirmation enabled for the verification flow. Review the confirmation email template so its confirmation URL redirects to the `emailRedirectTo` supplied by the app.
8. For native testing, install a newly built Android/iOS development app after confirming the app scheme is `careernova`. The app uses the system browser and PKCE, then handles `careernova://auth/callback`. Expo Go uses a different linking URI and is not the supported validation target for this stable custom scheme. OAuth has not been validated on a real device until you perform this step.
9. Test web and native Google and GitHub sign-in independently, plus email signup, confirmation-link return, resend, sign-out, and session restoration. A successful web OAuth test does not prove that native deep-link return works.

The current native flows use Supabase `signInWithOAuth` through the browser; they do not use Google native ID-token sign-in. Platform-specific Google Android/iOS client IDs would be a separate design if the app later adopts native ID-token sign-in.

## M4 resume worker setup and checks

The frontend creates a new UUID-based resume row first, uploads the file to its exact private user path, and then calls `enqueue_resume_processing`. The trusted worker claims the queue with its server-only service key, downloads from the private bucket, reuses the existing PDF/DOCX parser and AI extractor, and updates only machine extraction fields. It never writes `reviewed_profile` from extraction. For invalid files, the worker attempts object removal only when the path matches the claimed user and resume; the metadata/status row remains in resume history if removal succeeds or fails. The app polls resume metadata while a job is pending or processing; Realtime is not required for this flow.

Once the Dashboard migrations and SQL tests have been reviewed:

1. In `backend/`, create a local secret file from the template with `Copy-Item .env.example .env`.
2. Set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `OPENROUTER_API_KEY` in `backend/.env`. Use development-only credentials; never copy these values to `frontend/.env`.
3. Install backend dependencies with `npm ci`, then run `npm test` using Node.js 22.
4. Start both development workers with `npm run worker` (`npm run worker:resume` remains an alias). They poll the database queues and should remain running while testing uploads and recommendations.
5. In the app, use a new Supabase Auth test account to upload a PDF and DOCX separately. Confirm metadata exists before the Storage object, the status reaches `ready`/`invalid`/`failed`, and a later extraction does not overwrite reviewed profile data.
6. Repeat with a second account and confirm that it cannot download or overwrite the first account's object. The SQL tests do not substitute for these authenticated Storage client operations.

The procedures in this guide are instructions only. No Supabase project was accessed for this repository cleanup, no production database operation was performed, and no deployment was made.

## M5 personalized recommendation setup and checks

The M5 migration queues work only when recommendation-relevant preferences or reviewed profile fields change. Authenticated manual refresh calls an RPC that derives the user from `auth.uid()`; clients cannot choose another user's ID or write recommendation rows. The worker uses the existing provider adapters, normalization, deduplication, eligibility checks, score threshold, and ranking logic. It fetches jobs in memory and stores only per-user recommendations and their snapshots—there is no required global jobs catalogue.

The queue uses an idempotency key derived from the relevant profile inputs, a 15-minute claim lease with stale-worker fencing, a partial unique index that allows at most one processing recommendation job per user, a five-attempt limit, and exponential retry delays. When one or more providers fail but others succeed, successful recommendations are saved and stale recommendations are retained; stale rows are removed only after a generation where all invoked sources succeeded.

After applying migrations 1-3 to a development-only project:

1. Start `npm run worker` from `backend/` with development-only `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. `OPENROUTER_API_KEY` is also required because this process runs resume and recommendation workers together.
2. Create a fresh Supabase Auth account, save complete job preferences, and save reviewed resume skills. Confirm a queued `recommendation_generation` row is created for that account.
3. Use the existing **Refresh job matches** action. Confirm it calls the authenticated refresh RPC and cannot supply a user ID.
4. Confirm the Discover screen reads only rows for the current authenticated UUID, and that processing status eventually resolves to the saved recommendations or an explicit failure.
5. To exercise concurrent claims, start the local Supabase stack and run `npm run test:recommendation-concurrency` from `backend/` with local `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` values. It sends concurrent claims and asserts no user has more than one active job. It refuses hosted URLs.
6. Observe provider adapters individually in development logs or tests. A unit mapping test does not prove a live provider endpoint is currently available.

The recommendation pgTAP tests and local worker unit tests have not been executed against Supabase or live provider endpoints here. The SQL assertion count alone does not demonstrate database, provider, or two-process concurrency validation.

## M6 frontend profile recovery and pagination

The active frontend checks the signed-in Supabase UUID before profile, resume, and recommendation access. New accounts normally receive a profile from the Auth insert trigger. If a profile row is missing, the frontend calls `ensure_current_profile()`, which derives the UUID from `auth.uid()`; it does not accept a user ID and does not grant direct client insert access to `profiles`.

Discover fetches recommendations in 20-row pages ordered by generated time and stable job ID. Search, filters, and match sorting apply to the loaded pages; **Load more opportunities** fetches the next page. The screen polls while generation is queued or processing and cleans up its timer on unmount/user change.

The `profile_recovery.test.sql` test verifies the RPC permissions and user binding. After all four migrations are applied in a development-only project, also verify profile recovery under an authenticated test account and verify that the second account cannot read either the first account's profile, resumes, processing jobs, or recommendations. Run web and Android OAuth separately for both configured providers; automated tests do not prove provider-console configuration or native deep-link behavior.

## Manual completion checklist

- [ ] Confirmed the selected project is a dedicated development/test project.
- [ ] Applied all four migrations in order to a dedicated development project and reviewed errors/results.
- [ ] Confirmed the four tables exist and all have RLS enabled.
- [ ] Confirmed the expected public and Storage policies and client grants.
- [ ] Confirmed the private bucket's 10 MiB and PDF/DOCX settings.
- [ ] Enabled pgTAP and reviewed the 46 foundation, 28 resume-worker, 40 recommendation-worker, and 8 profile-recovery assertions, if running the SQL test files.
- [ ] Tested actual Storage operations with two authenticated clients, not the Dashboard's privileged UI.
- [ ] Generated and reviewed TypeScript types from the validated development project.
- [ ] Configured Google, GitHub, and Auth redirect URLs only in the development project and separately tested web and native callback flows.
- [ ] Started the worker with development-only server credentials and verified fresh-account PDF/DOCX processing.
- [ ] Removed disposable test users and client-side test data.

## Official references

- [Supabase pgTAP extension](https://supabase.com/docs/guides/database/extensions/pgtap)
- [Supabase RLS guidance](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control)
- [Supabase TypeScript type generation](https://supabase.com/docs/guides/api/rest/generating-types)
- [Supabase database migration guidance](https://supabase.com/docs/guides/deployment/database-migrations)
- [Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-login/auth-google)
- [Supabase PKCE flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow)
