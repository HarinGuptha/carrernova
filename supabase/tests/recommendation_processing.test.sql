begin;

select plan(40);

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
    '00000000-0000-0000-0000-000000000601',
    'authenticated',
    'authenticated',
    'recommendation-owner@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"display_name":"Recommendation Owner"}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000602',
    'authenticated',
    'authenticated',
    'recommendation-other@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"display_name":"Other User"}'::jsonb
  );

set local role anon;

select throws_ok(
  $$select public.request_personalized_recommendations()$$,
  '42501',
  null,
  'anonymous clients cannot request recommendation generation'
);

reset role;
set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '00000000-0000-0000-0000-000000000601',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000601","role":"authenticated"}',
  true
);

select throws_ok(
  $$select public.request_personalized_recommendations()$$,
  '22023',
  null,
  'manual refresh requires complete preferences and reviewed skills'
);

update public.profiles
set preferences = '{
  "targetRole":"Software Engineer",
  "domain":"Technology",
  "dreamCompany":"Example Co",
  "location":"London",
  "workMode":"Remote",
  "experienceLevel":"0-2 years",
  "locationDetails":{"city":"London","country":"United Kingdom","countryCode":"GB"}
}'::jsonb,
reviewed_profile = '{"skills":["TypeScript"]}'::jsonb
where id = '00000000-0000-0000-0000-000000000601';

select is(
  (
    select count(*)
    from public.processing_jobs
    where user_id = '00000000-0000-0000-0000-000000000601'
      and job_type = 'recommendation_generation'
  ),
  1::bigint,
  'a relevant profile update queues one recommendation job'
);

select is(
  (
    select status
    from public.processing_jobs
    where user_id = '00000000-0000-0000-0000-000000000601'
      and job_type = 'recommendation_generation'
  ),
  'queued',
  'profile-triggered recommendation work starts queued'
);

select lives_ok(
  $$select public.request_personalized_recommendations()$$,
  'manual refresh coalesces with an existing queued profile job'
);

select is(
  (
    select count(*)
    from public.processing_jobs
    where user_id = '00000000-0000-0000-0000-000000000601'
      and job_type = 'recommendation_generation'
      and status = 'queued'
  ),
  1::bigint,
  'duplicate queue requests do not create duplicate pending work'
);

update public.profiles
set display_name = 'Updated display name'
where id = '00000000-0000-0000-0000-000000000601';

select is(
  (
    select count(*)
    from public.processing_jobs
    where user_id = '00000000-0000-0000-0000-000000000601'
      and job_type = 'recommendation_generation'
  ),
  1::bigint,
  'unrelated display-name updates do not queue recommendations'
);

update public.profiles
set preferences = jsonb_set(preferences, '{dreamCompany}', '"Changed Co"'::jsonb)
where id = '00000000-0000-0000-0000-000000000601';

select is(
  (
    select count(*)
    from public.processing_jobs
    where user_id = '00000000-0000-0000-0000-000000000601'
      and job_type = 'recommendation_generation'
  ),
  2::bigint,
  'a relevant preference change creates a new idempotent generation request'
);

select is(
  (
    select count(*)
    from public.processing_jobs
    where user_id = '00000000-0000-0000-0000-000000000601'
      and job_type = 'recommendation_generation'
      and status = 'cancelled'
  ),
  1::bigint,
  'a newer profile request cancels superseded queued work'
);

select is(
  (
    select count(*)
    from public.processing_jobs
    where user_id = '00000000-0000-0000-0000-000000000601'
      and job_type = 'recommendation_generation'
      and status = 'queued'
  ),
  1::bigint,
  'only the latest profile request remains queued'
);

update public.profiles
set preferences = jsonb_set(preferences, '{unrelatedSetting}', '"enabled"'::jsonb)
where id = '00000000-0000-0000-0000-000000000601';

select is(
  (
    select count(*)
    from public.processing_jobs
    where user_id = '00000000-0000-0000-0000-000000000601'
      and job_type = 'recommendation_generation'
  ),
  2::bigint,
  'unrelated preference keys do not enqueue recommendation work'
);

select ok(
  not has_function_privilege(
    'authenticated',
    'public.enqueue_recommendation_generation(uuid,text)',
    'EXECUTE'
  )
  and has_function_privilege(
    'authenticated',
    'public.request_personalized_recommendations()',
    'EXECUTE'
  ),
  'authenticated users can call only the identity-bound refresh RPC'
);

select ok(
  has_function_privilege(
    'service_role',
    'public.claim_recommendation_generation_job()',
    'EXECUTE'
  )
  and has_function_privilege(
    'service_role',
    'public.complete_recommendation_generation_job(uuid,timestamptz,jsonb,boolean,jsonb)',
    'EXECUTE'
  )
  and has_function_privilege(
    'service_role',
    'public.fail_recommendation_generation_job(uuid,timestamptz,text,integer,integer)',
    'EXECUTE'
  ),
  'the trusted worker can claim, complete, and fail generation jobs'
);

select throws_ok(
  $$select * from public.claim_recommendation_generation_job()$$,
  '42501',
  null,
  'authenticated clients cannot claim recommendation jobs'
);

select throws_ok(
  $$select public.complete_recommendation_generation_job(gen_random_uuid(), now(), '[]'::jsonb, true)$$,
  '42501',
  null,
  'authenticated clients cannot persist worker recommendations'
);

select ok(
  exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and indexname = 'processing_jobs_one_active_recommendation_per_user_idx'
  ),
  'the database enforces one active recommendation worker per user'
);

reset role;
set local role service_role;

select is(
  (select count(*) from public.claim_recommendation_generation_job()),
  1::bigint,
  'the worker atomically claims the latest queued job'
);

select is(
  (
    select status
    from public.processing_jobs
    where user_id = '00000000-0000-0000-0000-000000000601'
      and job_type = 'recommendation_generation'
      and status = 'processing'
  ),
  'processing',
  'claiming a recommendation job records its processing state'
);

select throws_ok(
  $$
    insert into public.processing_jobs (
      user_id, job_type, status, idempotency_key, locked_at
    )
    values (
      '00000000-0000-0000-0000-000000000601',
      'recommendation_generation',
      'processing',
      'second-active-job',
      now()
    )
  $$,
  '23505',
  null,
  'a second active recommendation job for one user is rejected'
);

update public.processing_jobs
set locked_at = now() - interval '16 minutes'
where user_id = '00000000-0000-0000-0000-000000000601'
  and job_type = 'recommendation_generation'
  and status = 'processing';

do $$
begin
  perform public.claim_recommendation_generation_job();
end
$$;

select throws_ok(
  $$
    select public.complete_recommendation_generation_job(
      (
        select id from public.processing_jobs
        where user_id = '00000000-0000-0000-0000-000000000601'
          and job_type = 'recommendation_generation'
      ),
      now() - interval '16 minutes',
      '[]'::jsonb,
      true
    )
  $$,
  'P0002',
  null,
  'a stale worker cannot complete a reclaimed recommendation job'
);

select lives_ok(
  $$
    select public.complete_recommendation_generation_job(
      (
        select id from public.processing_jobs
        where user_id = '00000000-0000-0000-0000-000000000601'
          and job_type = 'recommendation_generation'
      ),
      (
        select locked_at from public.processing_jobs
        where user_id = '00000000-0000-0000-0000-000000000601'
          and job_type = 'recommendation_generation'
      ),
      jsonb_build_array(jsonb_build_object(
        'job_id', 'greenhouse_123',
        'source', 'greenhouse',
        'source_job_id', '123',
        'match_score', 80,
        'matched_skills', jsonb_build_array('TypeScript'),
        'missing_skills', jsonb_build_array('PostgreSQL'),
        'match_reasons', jsonb_build_array('Target role matches'),
        'job_snapshot', jsonb_build_object(
          'jobId', 'greenhouse_123',
          'source', 'greenhouse',
          'sourceJobId', '123',
          'title', 'Software Engineer',
          'companyName', 'Example Co',
          'applicationUrl', 'https://example.test/apply'
        )
      )),
      true,
      '[]'::jsonb
    )
  $$,
  'the trusted worker atomically stores recommendations and completes the job'
);

select is(
  (
    select count(*)
    from public.job_recommendations
    where user_id = '00000000-0000-0000-0000-000000000601'
  ),
  1::bigint,
  'recommendation records are persisted for the claimed job owner'
);

select is(
  (
    select job_snapshot ->> 'title'
    from public.job_recommendations
    where user_id = '00000000-0000-0000-0000-000000000601'
      and job_id = 'greenhouse_123'
  ),
  'Software Engineer',
  'the recommendation retains a full job snapshot'
);

reset role;
set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '00000000-0000-0000-0000-000000000601',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000601","role":"authenticated"}',
  true
);

select is(
  (
    select count(*)
    from public.job_recommendations
    where user_id = '00000000-0000-0000-0000-000000000601'
  ),
  1::bigint,
  'an authenticated user can read their recommendations'
);

select throws_ok(
  $$
    insert into public.job_recommendations (
      user_id, job_id, source, source_job_id, match_score, job_snapshot
    )
    values (
      '00000000-0000-0000-0000-000000000601',
      'client-job',
      'greenhouse',
      'client-job',
      50,
      '{}'::jsonb
    )
  $$,
  '42501',
  null,
  'clients cannot insert recommendation records'
);

reset role;
set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '00000000-0000-0000-0000-000000000602',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000602","role":"authenticated"}',
  true
);

select is(
  (
    select count(*)
    from public.job_recommendations
    where user_id = '00000000-0000-0000-0000-000000000601'
  ),
  0::bigint,
  'another user cannot read the recommendation owner rows'
);

reset role;
set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '00000000-0000-0000-0000-000000000601',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000601","role":"authenticated"}',
  true
);

select lives_ok(
  $$select public.request_personalized_recommendations()$$,
  'a completed profile can request a later refresh'
);

reset role;
set local role service_role;

do $$
begin
  perform public.claim_recommendation_generation_job();
end
$$;

select throws_ok(
  $$
    select public.complete_recommendation_generation_job(
      (
        select id from public.processing_jobs
        where user_id = '00000000-0000-0000-0000-000000000601'
          and job_type = 'recommendation_generation'
          and status = 'processing'
      ),
      (
        select locked_at from public.processing_jobs
        where user_id = '00000000-0000-0000-0000-000000000601'
          and job_type = 'recommendation_generation'
          and status = 'processing'
      ),
      jsonb_build_array(
        jsonb_build_object(
          'job_id', 'greenhouse_duplicate',
          'source', 'greenhouse',
          'source_job_id', 'duplicate',
          'match_score', 70,
          'matched_skills', '[]'::jsonb,
          'missing_skills', '[]'::jsonb,
          'match_reasons', '[]'::jsonb,
          'job_snapshot', '{}'::jsonb
        ),
        jsonb_build_object(
          'job_id', 'greenhouse_duplicate',
          'source', 'greenhouse',
          'source_job_id', 'duplicate',
          'match_score', 70,
          'matched_skills', '[]'::jsonb,
          'missing_skills', '[]'::jsonb,
          'match_reasons', '[]'::jsonb,
          'job_snapshot', '{}'::jsonb
        )
      ),
      true,
      '[]'::jsonb
    )
  $$,
  '22023',
  null,
  'duplicate stable job identifiers in one worker result are rejected'
);

select lives_ok(
  $$
    select public.complete_recommendation_generation_job(
      (
        select id from public.processing_jobs
        where user_id = '00000000-0000-0000-0000-000000000601'
          and job_type = 'recommendation_generation'
          and status = 'processing'
      ),
      (
        select locked_at from public.processing_jobs
        where user_id = '00000000-0000-0000-0000-000000000601'
          and job_type = 'recommendation_generation'
          and status = 'processing'
      ),
      jsonb_build_array(jsonb_build_object(
        'job_id', 'greenhouse_123',
        'source', 'greenhouse',
        'source_job_id', '123',
        'match_score', 81,
        'matched_skills', jsonb_build_array('TypeScript'),
        'missing_skills', jsonb_build_array('PostgreSQL'),
        'match_reasons', jsonb_build_array('Target role matches'),
        'job_snapshot', jsonb_build_object(
          'jobId', 'greenhouse_123',
          'source', 'greenhouse',
          'sourceJobId', '123',
          'title', 'Software Engineer',
          'companyName', 'Example Co',
          'applicationUrl', 'https://example.test/apply'
        )
      )),
      false,
      jsonb_build_array('himalayas')
    )
  $$,
  'partial provider failure still persists successful source results'
);

select is(
  (
    select count(*)
    from public.job_recommendations
    where user_id = '00000000-0000-0000-0000-000000000601'
      and job_id = 'greenhouse_123'
  ),
  1::bigint,
  'stable user/job identifiers upsert instead of duplicating recommendations'
);

select is(
  (
    select match_score
    from public.job_recommendations
    where user_id = '00000000-0000-0000-0000-000000000601'
      and job_id = 'greenhouse_123'
  ),
  81::numeric,
  'a later successful refresh updates the stable recommendation snapshot'
);

select is(
  (
    select count(*)
    from public.job_recommendations
    where user_id = '00000000-0000-0000-0000-000000000601'
  ),
  1::bigint,
  'partial source failures preserve older recommendations not refreshed'
);

reset role;
set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '00000000-0000-0000-0000-000000000601',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000601","role":"authenticated"}',
  true
);
select lives_ok(
  $$select public.request_personalized_recommendations()$$,
  'a user can enqueue an empty-result refresh'
);

reset role;
set local role service_role;

do $$
begin
  perform public.claim_recommendation_generation_job();
end
$$;

select lives_ok(
  $$
    select public.complete_recommendation_generation_job(
      (
        select id from public.processing_jobs
        where user_id = '00000000-0000-0000-0000-000000000601'
          and job_type = 'recommendation_generation'
          and status = 'processing'
      ),
      (
        select locked_at from public.processing_jobs
        where user_id = '00000000-0000-0000-0000-000000000601'
          and job_type = 'recommendation_generation'
          and status = 'processing'
      ),
      '[]'::jsonb,
      true,
      '[]'::jsonb
    )
  $$,
  'a complete successful generation removes stale recommendations'
);

select is(
  (
    select count(*)
    from public.job_recommendations
    where user_id = '00000000-0000-0000-0000-000000000601'
  ),
  0::bigint,
  'stale recommendations are removed only after a complete source fetch'
);

select lives_ok(
  $$select public.request_personalized_recommendations()$$,
  'a user can queue a retriable recommendation run'
);

reset role;
set local role service_role;

do $$
begin
  perform public.claim_recommendation_generation_job();
end
$$;

select is(
  (
    select public.fail_recommendation_generation_job(
      id,
      locked_at,
      'test_provider_failure',
      0,
      2
    )
    from public.processing_jobs
    where user_id = '00000000-0000-0000-0000-000000000601'
      and job_type = 'recommendation_generation'
      and status = 'processing'
  ),
  'queued',
  'a retryable failure returns the job to the queue'
);

select is(
  (
    select count(*)
    from public.processing_jobs
    where user_id = '00000000-0000-0000-0000-000000000601'
      and job_type = 'recommendation_generation'
      and status = 'queued'
  ),
  1::bigint,
  'retryable failures remain available for a later attempt'
);

do $$
begin
  perform public.claim_recommendation_generation_job();
end
$$;

select is(
  (
    select public.fail_recommendation_generation_job(
      id,
      locked_at,
      'test_provider_failure',
      0,
      2
    )
    from public.processing_jobs
    where user_id = '00000000-0000-0000-0000-000000000601'
      and job_type = 'recommendation_generation'
      and status = 'processing'
  ),
  'failed',
  'retry limits eventually mark generation jobs failed'
);

select is(
  (
    select status
    from public.processing_jobs
    where user_id = '00000000-0000-0000-0000-000000000601'
      and job_type = 'recommendation_generation'
  order by created_at desc
  limit 1
  ),
  'failed',
  'the exhausted retry job is recorded as failed'
);

select * from finish();
rollback;
