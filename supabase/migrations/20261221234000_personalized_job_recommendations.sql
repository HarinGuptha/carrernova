begin;

create unique index processing_jobs_one_active_recommendation_per_user_idx
  on public.processing_jobs (user_id)
  where job_type = 'recommendation_generation'
    and status = 'processing';

create or replace function public.recommendation_profile_inputs(
  p_preferences jsonb,
  p_reviewed_profile jsonb
)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'targetRole', p_preferences -> 'targetRole',
    'domain', p_preferences -> 'domain',
    'dreamCompany', p_preferences -> 'dreamCompany',
    'location', p_preferences -> 'location',
    'workMode', p_preferences -> 'workMode',
    'experienceLevel', p_preferences -> 'experienceLevel',
    'city', p_preferences #> '{locationDetails,city}',
    'country', p_preferences #> '{locationDetails,country}',
    'countryCode', p_preferences #> '{locationDetails,countryCode}',
    'skills', p_reviewed_profile -> 'skills',
    'education', p_reviewed_profile -> 'education',
    'experience', p_reviewed_profile -> 'experience',
    'projects', p_reviewed_profile -> 'projects',
    'certifications', p_reviewed_profile -> 'certifications'
  );
$$;

revoke all on function public.recommendation_profile_inputs(jsonb, jsonb)
  from public, anon, authenticated;

create or replace function public.enqueue_recommendation_generation(
  p_user_id uuid,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job_id uuid;
begin
  if p_user_id is null
    or p_idempotency_key is null
    or length(btrim(p_idempotency_key)) = 0
    or length(p_idempotency_key) > 128 then
    raise exception 'Invalid recommendation queue request.'
      using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.profiles as p
    where p.id = p_user_id
  ) then
    raise exception 'Profile not found.'
      using errcode = 'P0002';
  end if;

  update public.processing_jobs
  set status = 'cancelled',
      error_code = 'superseded_by_newer_request',
      locked_at = null,
      completed_at = now()
  where user_id = p_user_id
    and job_type = 'recommendation_generation'
    and status = 'queued'
    and idempotency_key <> p_idempotency_key;

  insert into public.processing_jobs as existing_job (
    user_id,
    job_type,
    idempotency_key
  )
  values (
    p_user_id,
    'recommendation_generation',
    p_idempotency_key
  )
  on conflict (user_id, job_type, idempotency_key)
    where idempotency_key is not null
  do update
    set status = 'queued',
        attempt_count = 0,
        error_code = null,
        available_at = now(),
        locked_at = null,
        started_at = null,
        completed_at = null,
        result = null
    where existing_job.status in ('failed', 'completed', 'cancelled')
  returning id into v_job_id;

  if v_job_id is null then
    select j.id
      into v_job_id
    from public.processing_jobs as j
    where j.user_id = p_user_id
      and j.job_type = 'recommendation_generation'
      and j.idempotency_key = p_idempotency_key;
  end if;

  return v_job_id;
end;
$$;

revoke all on function public.enqueue_recommendation_generation(uuid, text)
  from public, anon, authenticated;

create or replace function public.enqueue_recommendations_on_profile_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inputs jsonb;
begin
  v_inputs := public.recommendation_profile_inputs(new.preferences, new.reviewed_profile);
  if v_inputs is not distinct from
    public.recommendation_profile_inputs(old.preferences, old.reviewed_profile) then
    return new;
  end if;

  perform public.enqueue_recommendation_generation(
    new.id,
    'profile:' || pg_catalog.md5(v_inputs::text)
  );
  return new;
end;
$$;

revoke all on function public.enqueue_recommendations_on_profile_change()
  from public, anon, authenticated;

create trigger profiles_enqueue_recommendations
after update of preferences, reviewed_profile on public.profiles
for each row
execute function public.enqueue_recommendations_on_profile_change();

create or replace function public.request_personalized_recommendations()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_preferences jsonb;
  v_reviewed_profile jsonb;
  v_inputs jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.'
      using errcode = '42501';
  end if;

  select p.preferences, p.reviewed_profile
    into v_preferences, v_reviewed_profile
  from public.profiles as p
  where p.id = v_user_id;

  if not found then
    raise exception 'Profile not found.'
      using errcode = 'P0002';
  end if;

  if coalesce(nullif(btrim(v_preferences ->> 'targetRole'), ''), '') = ''
    or coalesce(nullif(btrim(v_preferences ->> 'domain'), ''), '') = ''
    or coalesce(nullif(btrim(v_preferences ->> 'location'), ''), '') = ''
    or coalesce(nullif(btrim(v_preferences ->> 'workMode'), ''), '') = ''
    or coalesce(nullif(btrim(v_preferences ->> 'experienceLevel'), ''), '') = ''
    or jsonb_typeof(v_reviewed_profile -> 'skills') is distinct from 'array'
    or not exists (
      select 1
      from jsonb_array_elements_text(v_reviewed_profile -> 'skills') as skill
      where length(btrim(skill)) > 0
    ) then
    raise exception 'Complete your job preferences and review resume skills before refreshing recommendations.'
      using errcode = '22023';
  end if;

  v_inputs := public.recommendation_profile_inputs(v_preferences, v_reviewed_profile);
  return public.enqueue_recommendation_generation(
    v_user_id,
    'profile:' || pg_catalog.md5(v_inputs::text)
  );
end;
$$;

revoke all on function public.request_personalized_recommendations()
  from public, anon;
grant execute on function public.request_personalized_recommendations()
  to authenticated;

create or replace function public.claim_recommendation_generation_job()
returns table (
  job_id uuid,
  user_id uuid,
  attempt_count integer,
  locked_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.processing_jobs as j
  set status = 'failed',
      error_code = 'worker_lease_expired',
      locked_at = null,
      completed_at = now()
  where j.job_type = 'recommendation_generation'
    and j.status = 'processing'
    and j.attempt_count >= 5
    and j.locked_at < now() - interval '15 minutes';

  begin
    return query
    with candidate as (
      select j.id
      from public.processing_jobs as j
      where j.job_type = 'recommendation_generation'
        and (
          (
            j.status = 'queued'
            and j.available_at <= now()
            and not exists (
              select 1
              from public.processing_jobs as active_job
              where active_job.user_id = j.user_id
                and active_job.job_type = 'recommendation_generation'
                and active_job.status = 'processing'
            )
          )
          or (
            j.status = 'processing'
            and j.attempt_count < 5
            and j.locked_at < now() - interval '15 minutes'
          )
        )
      order by j.available_at, j.created_at
      for update skip locked
      limit 1
    ),
    claimed as (
      update public.processing_jobs as j
      set status = 'processing',
          attempt_count = j.attempt_count + 1,
          error_code = null,
          locked_at = now(),
          started_at = coalesce(j.started_at, now()),
          completed_at = null
      from candidate as c
      where j.id = c.id
      returning j.id, j.user_id, j.attempt_count, j.locked_at
    )
    select c.id, c.user_id, c.attempt_count, c.locked_at
    from claimed as c;
  exception
    when unique_violation then
      return;
  end;
end;
$$;

revoke all on function public.claim_recommendation_generation_job()
  from public, anon, authenticated;
grant execute on function public.claim_recommendation_generation_job()
  to service_role;

create or replace function public.complete_recommendation_generation_job(
  p_job_id uuid,
  p_locked_at timestamptz,
  p_recommendations jsonb,
  p_remove_stale boolean,
  p_failed_sources jsonb default '[]'::jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_written_count integer;
begin
  if p_recommendations is null
    or jsonb_typeof(p_recommendations) <> 'array'
    or jsonb_array_length(p_recommendations) > 100
    or p_remove_stale is null
    or p_failed_sources is null
    or jsonb_typeof(p_failed_sources) <> 'array'
    or jsonb_array_length(p_failed_sources) > 100 then
    raise exception 'Invalid recommendation completion payload.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_recommendations) as item(value)
    where jsonb_typeof(item.value) <> 'object'
      or coalesce(nullif(btrim(item.value ->> 'job_id'), ''), '') = ''
      or coalesce(nullif(btrim(item.value ->> 'source'), ''), '') = ''
      or coalesce(nullif(btrim(item.value ->> 'source_job_id'), ''), '') = ''
      or case
        when jsonb_typeof(item.value -> 'match_score') = 'number' then
          not ((item.value ->> 'match_score')::numeric between 0 and 100)
        else true
      end
      or coalesce(jsonb_typeof(item.value -> 'matched_skills'), 'array') <> 'array'
      or coalesce(jsonb_typeof(item.value -> 'missing_skills'), 'array') <> 'array'
      or coalesce(jsonb_typeof(item.value -> 'match_reasons'), 'array') <> 'array'
      or jsonb_typeof(item.value -> 'job_snapshot') is distinct from 'object'
  ) then
    raise exception 'A recommendation contains invalid or incomplete fields.'
      using errcode = '22023';
  end if;

  if exists (
    select item.value ->> 'job_id'
    from jsonb_array_elements(p_recommendations) as item(value)
    group by item.value ->> 'job_id'
    having count(*) > 1
  ) then
    raise exception 'Duplicate stable job identifiers are not allowed.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_failed_sources) as item(value)
    where jsonb_typeof(item.value) <> 'string'
      or length(item.value #>> '{}') > 128
  ) then
    raise exception 'Invalid failed source list.'
      using errcode = '22023';
  end if;

  select j.user_id
    into v_user_id
  from public.processing_jobs as j
  where j.id = p_job_id
    and j.job_type = 'recommendation_generation'
    and j.status = 'processing'
    and j.locked_at = p_locked_at
  for update;

  if not found then
    raise exception 'Recommendation job not found or not claimed.'
      using errcode = 'P0002';
  end if;

  insert into public.job_recommendations as existing_recommendation (
    user_id,
    job_id,
    source,
    source_job_id,
    match_score,
    matched_skills,
    missing_skills,
    match_reasons,
    job_snapshot,
    generated_at
  )
  select
    v_user_id,
    item.value ->> 'job_id',
    item.value ->> 'source',
    item.value ->> 'source_job_id',
    (item.value ->> 'match_score')::numeric,
    array(
      select jsonb_array_elements_text(coalesce(item.value -> 'matched_skills', '[]'::jsonb))
    ),
    array(
      select jsonb_array_elements_text(coalesce(item.value -> 'missing_skills', '[]'::jsonb))
    ),
    array(
      select jsonb_array_elements_text(coalesce(item.value -> 'match_reasons', '[]'::jsonb))
    ),
    item.value -> 'job_snapshot',
    now()
  from jsonb_array_elements(p_recommendations) as item(value)
  on conflict (user_id, job_id)
  do update set
    source = excluded.source,
    source_job_id = excluded.source_job_id,
    match_score = excluded.match_score,
    matched_skills = excluded.matched_skills,
    missing_skills = excluded.missing_skills,
    match_reasons = excluded.match_reasons,
    job_snapshot = excluded.job_snapshot,
    generated_at = excluded.generated_at;

  get diagnostics v_written_count = row_count;

  if p_remove_stale then
    delete from public.job_recommendations as recommendation
    where recommendation.user_id = v_user_id
      and not exists (
        select 1
        from jsonb_array_elements(p_recommendations) as item(value)
        where item.value ->> 'job_id' = recommendation.job_id
      );
  end if;

  update public.processing_jobs
  set status = 'completed',
      result = jsonb_build_object(
        'recommendation_count', v_written_count,
        'failed_sources', p_failed_sources,
        'stale_recommendations_removed', p_remove_stale
      ),
      error_code = null,
      locked_at = null,
      completed_at = now()
  where id = p_job_id;

  return v_written_count;
end;
$$;

revoke all on function public.complete_recommendation_generation_job(uuid, timestamptz, jsonb, boolean, jsonb)
  from public, anon, authenticated;
grant execute on function public.complete_recommendation_generation_job(uuid, timestamptz, jsonb, boolean, jsonb)
  to service_role;

create or replace function public.fail_recommendation_generation_job(
  p_job_id uuid,
  p_locked_at timestamptz,
  p_error_code text,
  p_retry_delay_seconds integer,
  p_max_attempts integer default 5
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt_count integer;
  v_next_status text;
begin
  if p_error_code is null
    or p_error_code !~ '^[a-z0-9_]{1,64}$'
    or p_retry_delay_seconds is null
    or p_retry_delay_seconds < 0
    or p_retry_delay_seconds > 86400
    or p_max_attempts is null
    or p_max_attempts < 1
    or p_max_attempts > 20 then
    raise exception 'Invalid recommendation processing failure parameters.'
      using errcode = '22023';
  end if;

  select j.attempt_count
    into v_attempt_count
  from public.processing_jobs as j
  where j.id = p_job_id
    and j.job_type = 'recommendation_generation'
    and j.status = 'processing'
    and j.locked_at = p_locked_at
  for update;

  if not found then
    raise exception 'Recommendation job not found or not claimed.'
      using errcode = 'P0002';
  end if;

  v_next_status := case
    when v_attempt_count < p_max_attempts then 'queued'
    else 'failed'
  end;

  update public.processing_jobs
  set status = v_next_status,
      available_at = now() + pg_catalog.make_interval(secs => p_retry_delay_seconds),
      error_code = p_error_code,
      result = null,
      locked_at = null,
      completed_at = case
        when v_next_status = 'failed' then now()
        else null
      end
  where id = p_job_id;

  return v_next_status;
end;
$$;

revoke all on function public.fail_recommendation_generation_job(uuid, timestamptz, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.fail_recommendation_generation_job(uuid, timestamptz, text, integer, integer)
  to service_role;

commit;
