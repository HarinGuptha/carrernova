begin;

select plan(28);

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
    '00000000-0000-0000-0000-000000000201',
    'authenticated',
    'authenticated',
    'resume-owner@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"display_name":"Resume Owner"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000202',
    'authenticated',
    'authenticated',
    'resume-other@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"display_name":"Other User"}'::jsonb
  );

insert into public.resumes (
  id,
  user_id,
  file_name,
  mime_type,
  size_bytes,
  storage_path,
  extraction_status,
  extracted_profile
)
values
  (
    '10000000-0000-0000-0000-000000000201',
    '00000000-0000-0000-0000-000000000201',
    'owner.pdf',
    'application/pdf',
    1000,
    '00000000-0000-0000-0000-000000000201/resumes/10000000-0000-0000-0000-000000000201/owner.pdf',
    'ready',
    '{"skills":["initial extraction"]}'::jsonb
  ),
  (
    '10000000-0000-0000-0000-000000000202',
    '00000000-0000-0000-0000-000000000202',
    'other.pdf',
    'application/pdf',
    1000,
    '00000000-0000-0000-0000-000000000202/resumes/10000000-0000-0000-0000-000000000202/other.pdf',
    'pending',
    null
  ),
  (
    '10000000-0000-0000-0000-000000000203',
    '00000000-0000-0000-0000-000000000201',
    'retry.pdf',
    'application/pdf',
    1000,
    '00000000-0000-0000-0000-000000000201/resumes/10000000-0000-0000-0000-000000000203/retry.pdf',
    'pending',
    null
  );

set local role anon;

select throws_ok(
  $$select public.enqueue_resume_processing('10000000-0000-0000-0000-000000000201')$$,
  '42501',
  null,
  'anonymous clients cannot enqueue resume processing'
);

reset role;
set local role authenticated;

select set_config(
  'request.jwt.claim.sub',
  '00000000-0000-0000-0000-000000000201',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000201","role":"authenticated"}',
  true
);

select lives_ok(
  $$select public.enqueue_resume_processing('10000000-0000-0000-0000-000000000201')$$,
  'an owner can enqueue their resume'
);

select lives_ok(
  $$select public.enqueue_resume_processing('10000000-0000-0000-0000-000000000201')$$,
  'repeated enqueue requests are idempotent'
);

select is(
  (
    select count(*)
    from public.processing_jobs
    where user_id = '00000000-0000-0000-0000-000000000201'
      and resume_id = '10000000-0000-0000-0000-000000000201'
  ),
  1::bigint,
  'only one processing job exists per resume'
);

select throws_ok(
  $$select public.enqueue_resume_processing('10000000-0000-0000-0000-000000000202')$$,
  'P0002',
  null,
  'an owner cannot enqueue another users resume'
);

select lives_ok(
  $$
    select public.save_reviewed_resume_profile(
      '10000000-0000-0000-0000-000000000201',
      '{"skills":["reviewed"]}'::jsonb
    )
  $$,
  'an owner can save a reviewed profile'
);

select is(
  (
    select reviewed_profile
    from public.profiles
    where id = '00000000-0000-0000-0000-000000000201'
  ),
  '{"skills":["reviewed"]}'::jsonb,
  'saving a reviewed profile updates the account profile'
);

select is(
  (
    select reviewed_profile
    from public.resumes
    where id = '10000000-0000-0000-0000-000000000201'
  ),
  '{"skills":["reviewed"]}'::jsonb,
  'saving a reviewed profile updates resume review data'
);

select throws_ok(
  $$
    select public.save_reviewed_resume_profile(
      '10000000-0000-0000-0000-000000000202',
      '{"skills":["forged"]}'::jsonb
    )
  $$,
  'P0002',
  null,
  'an owner cannot save another users reviewed profile'
);

select throws_ok(
  $$select * from public.claim_resume_processing_job()$$,
  '42501',
  null,
  'authenticated clients cannot claim worker jobs'
);

select ok(
  has_function_privilege(
    'service_role',
    'public.claim_resume_processing_job()',
    'EXECUTE'
  ),
  'the trusted worker can claim processing jobs'
);

select ok(
  not has_function_privilege(
    'authenticated',
    'public.complete_resume_processing(uuid,timestamptz,text,jsonb,text)',
    'EXECUTE'
  )
  and not has_function_privilege(
    'authenticated',
    'public.fail_resume_processing_job(uuid,timestamptz,text,integer,integer)',
    'EXECUTE'
  ),
  'clients cannot complete or fail worker jobs'
);

reset role;
set local role service_role;

select is(
  (select count(*) from public.claim_resume_processing_job()),
  1::bigint,
  'the worker claims one queued resume job'
);

select is(
  (
    select extraction_status
    from public.resumes
    where id = '10000000-0000-0000-0000-000000000201'
  ),
  'processing',
  'claiming a job marks its resume as processing'
);

update public.processing_jobs
set locked_at = now() - interval '16 minutes'
where resume_id = '10000000-0000-0000-0000-000000000201';

do $$
begin
  perform public.claim_resume_processing_job();
end
$$;

select throws_ok(
  $$
    select public.complete_resume_processing(
      (
        select id
        from public.processing_jobs
        where resume_id = '10000000-0000-0000-0000-000000000201'
      ),
      now() - interval '16 minutes',
      'ready',
      '{"skills":["stale worker"]}'::jsonb,
      null
    )
  $$,
  'P0002',
  null,
  'a stale worker cannot complete a job after it is reclaimed'
);

select lives_ok(
  $$
    select public.complete_resume_processing(
      (
        select id
        from public.processing_jobs
        where resume_id = '10000000-0000-0000-0000-000000000201'
      ),
      (
        select locked_at
        from public.processing_jobs
        where resume_id = '10000000-0000-0000-0000-000000000201'
      ),
      'ready',
      '{"skills":["server extracted"]}'::jsonb,
      null
    )
  $$,
  'the trusted worker can complete resume extraction'
);

select is(
  (
    select extracted_profile
    from public.resumes
    where id = '10000000-0000-0000-0000-000000000201'
  ),
  '{"skills":["server extracted"]}'::jsonb,
  'worker extraction is stored separately'
);

select is(
  (
    select reviewed_profile
    from public.resumes
    where id = '10000000-0000-0000-0000-000000000201'
  ),
  '{"skills":["reviewed"]}'::jsonb,
  'worker extraction does not overwrite the users resume review'
);

select is(
  (
    select reviewed_profile
    from public.profiles
    where id = '00000000-0000-0000-0000-000000000201'
  ),
  '{"skills":["reviewed"]}'::jsonb,
  'worker extraction does not overwrite the users profile review'
);

reset role;
set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '00000000-0000-0000-0000-000000000201',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000201","role":"authenticated"}',
  true
);

select lives_ok(
  $$select public.enqueue_resume_processing('10000000-0000-0000-0000-000000000203')$$,
  'an owner can enqueue a second resume'
);

reset role;
set local role service_role;

select is(
  (select count(*) from public.claim_resume_processing_job()),
  1::bigint,
  'the worker claims a second queued resume'
);

select lives_ok(
  $$
    select public.fail_resume_processing_job(
      (
        select id
        from public.processing_jobs
        where resume_id = '10000000-0000-0000-0000-000000000203'
      ),
      (
        select locked_at
        from public.processing_jobs
        where resume_id = '10000000-0000-0000-0000-000000000203'
      ),
      'test_processing_error',
      0,
      1
    )
  $$,
  'the worker can record a processing failure'
);

select is(
  (
    select status
    from public.processing_jobs
    where resume_id = '10000000-0000-0000-0000-000000000203'
  ),
  'failed',
  'a job at its attempt limit becomes failed'
);

select is(
  (
    select extraction_status
    from public.resumes
    where id = '10000000-0000-0000-0000-000000000203'
  ),
  'failed',
  'a terminal job marks its resume as failed'
);

reset role;
set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '00000000-0000-0000-0000-000000000201',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000201","role":"authenticated"}',
  true
);

select lives_ok(
  $$select public.enqueue_resume_processing('10000000-0000-0000-0000-000000000203')$$,
  'an owner can retry a terminally failed resume'
);

select is(
  (
    select status
    from public.processing_jobs
    where resume_id = '10000000-0000-0000-0000-000000000203'
  ),
  'queued',
  'retrying resets the failed job to queued'
);

select is(
  (
    select attempt_count
    from public.processing_jobs
    where resume_id = '10000000-0000-0000-0000-000000000203'
  ),
  0,
  'retrying resets the attempt count'
);

select is(
  (
    select extraction_status
    from public.resumes
    where id = '10000000-0000-0000-0000-000000000203'
  ),
  'pending',
  'retrying resets the resume to pending'
);

select * from extensions.finish();

rollback;
