
begin;

select plan(46);

insert into auth.users (
  id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data
)
values
  (
    '00000000-0000-0000-0000-000000000101',
    'authenticated',
    'authenticated',
    'm1-user-one@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"display_name":"M1 User One"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000102',
    'authenticated',
    'authenticated',
    'm1-user-two@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"display_name":"M1 User Two"}'::jsonb
  );

insert into public.resumes (
  id,
  user_id,
  file_name,
  mime_type,
  size_bytes,
  storage_path
)
values
  (
    '10000000-0000-0000-0000-000000000101',
    '00000000-0000-0000-0000-000000000101',
    'one.pdf',
    'application/pdf',
    1000,
    '00000000-0000-0000-0000-000000000101/resumes/10000000-0000-0000-0000-000000000101/one.pdf'
  ),
  (
    '10000000-0000-0000-0000-000000000102',
    '00000000-0000-0000-0000-000000000102',
    'two.pdf',
    'application/pdf',
    1000,
    '00000000-0000-0000-0000-000000000102/resumes/10000000-0000-0000-0000-000000000102/two.pdf'
  );

insert into public.job_recommendations (
  user_id,
  job_id,
  source,
  source_job_id,
  match_score,
  job_snapshot
)
values
  (
    '00000000-0000-0000-0000-000000000101',
    'job-one',
    'greenhouse',
    'source-one',
    75,
    '{"title":"Role One"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000102',
    'job-two',
    'lever',
    'source-two',
    65,
    '{"title":"Role Two"}'::jsonb
  );

insert into public.processing_jobs (
  user_id,
  job_type,
  resume_id,
  idempotency_key
)
values
  (
    '00000000-0000-0000-0000-000000000101',
    'resume_processing',
    '10000000-0000-0000-0000-000000000101',
    'resume-one'
  ),
  (
    '00000000-0000-0000-0000-000000000102',
    'resume_processing',
    '10000000-0000-0000-0000-000000000102',
    'resume-two'
  );

select is(
  (select public from storage.buckets where id = 'resumes'),
  false,
  'resume bucket is private'
);

select is(
  (select file_size_limit::bigint from storage.buckets where id = 'resumes'),
  10485760::bigint,
  'resume bucket enforces the 10 MiB size cap'
);

select ok(
  (
    select
      'application/pdf' = any(allowed_mime_types)
      and 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' = any(allowed_mime_types)
    from storage.buckets
    where id = 'resumes'
  ),
  'resume bucket accepts only the supported document formats'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.profiles'::regclass),
  'profiles has RLS enabled'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.resumes'::regclass),
  'resumes has RLS enabled'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.job_recommendations'::regclass),
  'job_recommendations has RLS enabled'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.processing_jobs'::regclass),
  'processing_jobs has RLS enabled'
);

select ok(
  not has_table_privilege('anon', 'public.profiles', 'SELECT')
    and not has_table_privilege('anon', 'public.resumes', 'SELECT')
    and not has_table_privilege('anon', 'public.job_recommendations', 'SELECT')
    and not has_table_privilege('anon', 'public.processing_jobs', 'SELECT'),
  'anonymous clients cannot read application tables'
);

set local role anon;

select throws_ok(
  $$select * from public.profiles$$,
  '42501',
  null,
  'an anonymous client cannot read profiles'
);

reset role;

select ok(
  exists (
    select 1
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'resumes_storage_insert_own'
  ),
  'resume uploads require the owner-specific Storage policy'
);

select ok(
  exists (
    select 1
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'resumes_storage_select_own'
      and roles @> array['authenticated'::name]
      and qual like '%auth.uid%'
      and qual like '%storage_path%'
  ),
  'resume downloads require matching owner metadata'
);

select ok(
  exists (
    select 1
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'resumes_storage_insert_own'
      and roles @> array['authenticated'::name]
      and with_check like '%auth.uid%'
      and with_check like '%storage_path%'
  ),
  'resume uploads require matching owner metadata'
);

select ok(
  exists (
    select 1
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'resumes_storage_delete_own'
      and roles @> array['authenticated'::name]
      and qual like '%auth.uid%'
      and qual like '%resumes%'
  ),
  'resume deletion is restricted to the owner path'
);

select ok(
  not exists (
    select 1
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname like 'resumes_storage_update%'
  ),
  'clients cannot update resume objects'
);

set local role authenticated;

select set_config(
  'request.jwt.claim.sub',
  '00000000-0000-0000-0000-000000000101',
  true
);

select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000101","role":"authenticated"}',
  true
);

select is(
  (select count(*) from public.profiles),
  1::bigint,
  'a user can read only their own profile'
);

select is(
  (select count(*) from public.resumes),
  1::bigint,
  'a user can read only their own resumes'
);

select is(
  (select count(*) from public.job_recommendations),
  1::bigint,
  'a user can read only their own recommendations'
);

select is(
  (select count(*) from public.processing_jobs),
  1::bigint,
  'a user can read only their own processing jobs'
);

select lives_ok(
  $$
    insert into public.resumes (
      id,
      user_id,
      file_name,
      mime_type,
      size_bytes,
      storage_path
    )
    values (
      '10000000-0000-0000-0000-000000000103',
      '00000000-0000-0000-0000-000000000101',
      'maximum-size.pdf',
      'application/pdf',
      10485760,
      '00000000-0000-0000-0000-000000000101/resumes/10000000-0000-0000-0000-000000000103/maximum-size.pdf'
    )
  $$,
  'resume metadata permits a file exactly 10 MiB'
);

select throws_ok(
  $$
    insert into public.resumes (
      id,
      user_id,
      file_name,
      mime_type,
      size_bytes,
      storage_path
    )
    values (
      '10000000-0000-0000-0000-000000000104',
      '00000000-0000-0000-0000-000000000101',
      'oversized.pdf',
      'application/pdf',
      10485761,
      '00000000-0000-0000-0000-000000000104/resumes/10000000-0000-0000-0000-000000000104/oversized.pdf'
    )
  $$,
  '23514',
  null,
  'resume metadata rejects a file larger than 10 MiB'
);

select lives_ok(
  $$update public.profiles
    set display_name = 'Owner edit'
    where id = '00000000-0000-0000-0000-000000000101'$$,
  'a user can update their own profile'
);

-- Another user's profile must remain unchanged.
select lives_ok(
  $$update public.profiles
    set display_name = 'Unauthorized edit'
    where id = '00000000-0000-0000-0000-000000000102'$$,
  'a user cannot update another profile'
);

-- Verify the other user's profile as the database owner.
reset role;

select is(
  (select display_name
   from public.profiles
   where id = '00000000-0000-0000-0000-000000000102'),
  'M1 User Two',
  'another users profile remains unchanged'
);

set local role authenticated;

select lives_ok(
  $$update public.resumes
    set reviewed_profile = '{"skills":["reviewed"]}'::jsonb
    where id = '10000000-0000-0000-0000-000000000101'$$,
  'a user can update the reviewed profile on their own resume'
);

-- Another user's resume must remain unchanged.
select lives_ok(
  $$update public.resumes
    set reviewed_profile = '{"skills":["unauthorized"]}'::jsonb
    where id = '10000000-0000-0000-0000-000000000102'$$,
  'a user cannot update another users resume'
);

-- Verify the other user's resume as the database owner.
reset role;

select is(
  (select reviewed_profile
   from public.resumes
   where id = '10000000-0000-0000-0000-000000000102'),
  null::jsonb,
  'another users resume remains unchanged'
);

set local role authenticated;

select throws_ok(
  $$update public.resumes set extraction_status = 'ready' where id = '10000000-0000-0000-0000-000000000101'$$,
  '42501',
  null,
  'a client cannot update extraction status'
);

select throws_ok(
  $$update public.resumes set extracted_profile = '{"skills":["forged"]}'::jsonb where id = '10000000-0000-0000-0000-000000000101'$$,
  '42501',
  null,
  'a client cannot update extracted profile data'
);

select throws_ok(
  $$update public.resumes set validation_message = 'forged' where id = '10000000-0000-0000-0000-000000000101'$$,
  '42501',
  null,
  'a client cannot update worker validation messages'
);

select throws_ok(
  $$update public.resumes set extraction_error = 'forged' where id = '10000000-0000-0000-0000-000000000101'$$,
  '42501',
  null,
  'a client cannot update worker extraction errors'
);

select throws_ok(
  $$update public.resumes set is_active = true where id = '10000000-0000-0000-0000-000000000101'$$,
  '42501',
  null,
  'a client cannot change worker-controlled active state'
);

select throws_ok(
  $$update public.resumes set user_id = '00000000-0000-0000-0000-000000000102' where id = '10000000-0000-0000-0000-000000000101'$$,
  '42501',
  null,
  'a client cannot transfer resume ownership'
);

select throws_ok(
  $$update public.resumes set storage_path = '00000000-0000-0000-0000-000000000101/resumes/10000000-0000-0000-0000-000000000101/moved.pdf' where id = '10000000-0000-0000-0000-000000000101'$$,
  '42501',
  null,
  'a client cannot change the resume storage path'
);

select throws_ok(
  $$update public.resumes set file_name = 'renamed.pdf' where id = '10000000-0000-0000-0000-000000000101'$$,
  '42501',
  null,
  'a client cannot change the original resume file name'
);

select throws_ok(
  $$update public.resumes set mime_type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' where id = '10000000-0000-0000-0000-000000000101'$$,
  '42501',
  null,
  'a client cannot change the uploaded resume MIME type'
);

select throws_ok(
  $$update public.resumes set size_bytes = 2000 where id = '10000000-0000-0000-0000-000000000101'$$,
  '42501',
  null,
  'a client cannot change the uploaded resume size'
);

select throws_ok(
  $$
    insert into public.resumes (
      user_id,
      file_name,
      mime_type,
      storage_path,
      extraction_status,
      extracted_profile
    )
    values (
      '00000000-0000-0000-0000-000000000101',
      'forged.pdf',
      'application/pdf',
      '00000000-0000-0000-0000-000000000101/resumes/20000000-0000-0000-0000-000000000101/forged.pdf',
      'ready',
      '{"skills":["forged"]}'::jsonb
    )
  $$,
  '42501',
  null,
  'a client cannot set worker-owned resume fields'
);

select throws_ok(
  $$
    insert into public.job_recommendations (
      user_id,
      job_id,
      source,
      source_job_id,
      match_score,
      job_snapshot
    )
    values (
      '00000000-0000-0000-0000-000000000101',
      'client-job',
      'greenhouse',
      'client-source-job',
      100,
      '{"title":"Forged"}'::jsonb
    )
  $$,
  '42501',
  null,
  'a client cannot insert recommendations'
);

select throws_ok(
  $$update public.job_recommendations set match_score = 100 where user_id = '00000000-0000-0000-0000-000000000101'$$,
  '42501',
  null,
  'a client cannot update recommendations'
);

select throws_ok(
  $$delete from public.job_recommendations where user_id = '00000000-0000-0000-0000-000000000101'$$,
  '42501',
  null,
  'a client cannot delete recommendations'
);

select throws_ok(
  $$
    insert into public.processing_jobs (user_id, job_type)
    values ('00000000-0000-0000-0000-000000000101', 'recommendation_generation')
  $$,
  '42501',
  null,
  'a client cannot insert processing jobs'
);

select throws_ok(
  $$
    insert into public.profiles (id)
    values ('00000000-0000-0000-0000-000000000101')
  $$,
  '42501',
  null,
  'a client cannot create profiles directly'
);

select throws_ok(
  $$
    insert into public.resumes (
      user_id,
      file_name,
      mime_type,
      storage_path
    )
    values (
      '00000000-0000-0000-0000-000000000102',
      'other-user.pdf',
      'application/pdf',
      '00000000-0000-0000-0000-000000000102/resumes/20000000-0000-0000-0000-000000000102/other-user.pdf'
    )
  $$,
  '42501',
  null,
  'a user cannot insert a resume for another user'
);

-- Another user's resume must not be deleted.

select lives_ok(
  $$delete from public.resumes
    where id = '10000000-0000-0000-0000-000000000102'$$,
  'a user cannot delete another users resume'
);

-- Verify the other user's resume as the database owner.
reset role;

select is(
  (select count(*)
   from public.resumes
   where id = '10000000-0000-0000-0000-000000000102'),
  1::bigint,
  'another users resume remains present'
);

set local role authenticated;

select lives_ok(
  $$delete from public.resumes
    where id = '10000000-0000-0000-0000-000000000101'$$,
  'a user can delete their own resume metadata'
);

reset role;

select * from extensions.finish();

rollback;
