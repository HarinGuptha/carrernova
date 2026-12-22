begin;

create or replace function public.enqueue_resume_processing(p_resume_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_resume_status text;
  v_job_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.'
      using errcode = '42501';
  end if;

  select r.extraction_status
    into v_resume_status
  from public.resumes as r
  where r.id = p_resume_id
    and r.user_id = v_user_id
  for update;

  if not found then
    raise exception 'Resume not found.'
      using errcode = 'P0002';
  end if;

  if v_resume_status = 'invalid' then
    raise exception 'Invalid resumes cannot be processed again.'
      using errcode = '22023';
  end if;

  insert into public.processing_jobs as existing_job (
    user_id,
    resume_id,
    job_type,
    idempotency_key
  )
  values (
    v_user_id,
    p_resume_id,
    'resume_processing',
    p_resume_id::text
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
    where existing_job.status = 'failed'
  returning id into v_job_id;

  if v_job_id is null then
    select j.id
      into v_job_id
    from public.processing_jobs as j
    where j.user_id = v_user_id
      and j.resume_id = p_resume_id
      and j.job_type = 'resume_processing';
  end if;

  if v_resume_status in ('pending', 'failed') then
    update public.resumes
    set extraction_status = 'pending',
        validation_message = null,
        extraction_error = null
    where id = p_resume_id
      and user_id = v_user_id;
  end if;

  return v_job_id;
end;
$$;

revoke all on function public.enqueue_resume_processing(uuid)
  from public, anon;
grant execute on function public.enqueue_resume_processing(uuid)
  to authenticated;

create or replace function public.save_reviewed_resume_profile(
  p_resume_id uuid,
  p_reviewed_profile jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication is required.'
      using errcode = '42501';
  end if;

  if p_reviewed_profile is null
    or jsonb_typeof(p_reviewed_profile) <> 'object' then
    raise exception 'Reviewed profile must be a JSON object.'
      using errcode = '22023';
  end if;

  update public.resumes
  set reviewed_profile = p_reviewed_profile
  where id = p_resume_id
    and user_id = v_user_id
    and extraction_status = 'ready';

  if not found then
    raise exception 'Ready resume not found.'
      using errcode = 'P0002';
  end if;

  update public.profiles
  set reviewed_profile = p_reviewed_profile
  where id = v_user_id;

  if not found then
    raise exception 'Profile not found.'
      using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.save_reviewed_resume_profile(uuid, jsonb)
  from public, anon;
grant execute on function public.save_reviewed_resume_profile(uuid, jsonb)
  to authenticated;

create or replace function public.claim_resume_processing_job()
returns table (
  job_id uuid,
  user_id uuid,
  resume_id uuid,
  file_name text,
  mime_type text,
  size_bytes bigint,
  storage_path text,
  attempt_count integer,
  locked_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with candidate as (
    select j.id
    from public.processing_jobs as j
    where j.job_type = 'resume_processing'
      and (
        (j.status = 'queued' and j.available_at <= now())
        or (
          j.status = 'processing'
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
        locked_at = now(),
        started_at = coalesce(j.started_at, now())
    from candidate as c
    where j.id = c.id
    returning j.id, j.user_id, j.resume_id, j.attempt_count, j.locked_at
  ),
  processing_resume as (
    update public.resumes as r
    set extraction_status = 'processing',
        validation_message = null,
        extraction_error = null
    from claimed as c
    where r.id = c.resume_id
      and r.user_id = c.user_id
    returning
      r.id as resume_id,
      r.file_name,
      r.mime_type,
      r.size_bytes,
      r.storage_path
  )
  select
    c.id as job_id,
    c.user_id,
    c.resume_id,
    p.file_name,
    p.mime_type,
    p.size_bytes,
    p.storage_path,
    c.attempt_count,
    c.locked_at
  from claimed as c
  join processing_resume as p on p.resume_id = c.resume_id;
end;
$$;

revoke all on function public.claim_resume_processing_job()
  from public, anon, authenticated;
grant execute on function public.claim_resume_processing_job()
  to service_role;

create or replace function public.complete_resume_processing(
  p_job_id uuid,
  p_locked_at timestamptz,
  p_extraction_status text,
  p_extracted_profile jsonb,
  p_validation_message text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_resume_id uuid;
begin
  if p_extraction_status is null
    or p_extraction_status not in ('ready', 'invalid') then
    raise exception 'Unsupported resume processing result.'
      using errcode = '22023';
  end if;

  if p_extraction_status = 'ready'
    and (p_extracted_profile is null
      or jsonb_typeof(p_extracted_profile) <> 'object') then
    raise exception 'Ready extraction must be a JSON object.'
      using errcode = '22023';
  end if;

  if p_extraction_status = 'invalid'
    and (p_validation_message is null
      or length(btrim(p_validation_message)) = 0) then
    raise exception 'Invalid resumes require a validation message.'
      using errcode = '22023';
  end if;

  select j.user_id, j.resume_id
    into v_user_id, v_resume_id
  from public.processing_jobs as j
  where j.id = p_job_id
    and j.job_type = 'resume_processing'
    and j.status = 'processing'
    and j.locked_at = p_locked_at
  for update;

  if not found then
    raise exception 'Processing job not found or not claimed.'
      using errcode = 'P0002';
  end if;

  perform 1
  from public.profiles as p
  where p.id = v_user_id
  for update;

  if not found then
    raise exception 'Profile not found.'
      using errcode = 'P0002';
  end if;

  if p_extraction_status = 'ready' then
    update public.resumes
    set is_active = false
    where user_id = v_user_id
      and id <> v_resume_id
      and is_active;

    update public.resumes
    set extraction_status = 'ready',
        extracted_profile = p_extracted_profile,
        validation_message = null,
        extraction_error = null,
        is_active = true
    where id = v_resume_id
      and user_id = v_user_id;
  else
    update public.resumes
    set extraction_status = 'invalid',
        extracted_profile = null,
        validation_message = left(btrim(p_validation_message), 500),
        extraction_error = null,
        is_active = false
    where id = v_resume_id
      and user_id = v_user_id;
  end if;

  update public.processing_jobs
  set status = 'completed',
      result = jsonb_build_object('extraction_status', p_extraction_status),
      error_code = null,
      locked_at = null,
      completed_at = now()
  where id = p_job_id;
end;
$$;

revoke all on function public.complete_resume_processing(uuid, timestamptz, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.complete_resume_processing(uuid, timestamptz, text, jsonb, text)
  to service_role;

create or replace function public.fail_resume_processing_job(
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
  v_user_id uuid;
  v_resume_id uuid;
  v_attempt_count integer;
  v_next_status text;
begin
  if p_error_code is null
    or p_error_code !~ '^[a-z0-9_]{1,64}$'
    or p_retry_delay_seconds is null
    or p_retry_delay_seconds < 0
    or p_retry_delay_seconds > 86400
    or p_max_attempts is null
    or p_max_attempts < 1 then
    raise exception 'Invalid processing failure parameters.'
      using errcode = '22023';
  end if;

  select j.user_id, j.resume_id, j.attempt_count
    into v_user_id, v_resume_id, v_attempt_count
  from public.processing_jobs as j
  where j.id = p_job_id
    and j.job_type = 'resume_processing'
    and j.status = 'processing'
    and j.locked_at = p_locked_at
  for update;

  if not found then
    raise exception 'Processing job not found or not claimed.'
      using errcode = 'P0002';
  end if;

  v_next_status := case
    when v_attempt_count < p_max_attempts then 'queued'
    else 'failed'
  end;

  update public.processing_jobs
  set status = v_next_status,
      available_at = now()
        + pg_catalog.make_interval(secs => p_retry_delay_seconds),
      error_code = p_error_code,
      locked_at = null,
      completed_at = case
        when v_next_status = 'failed' then now()
        else null
      end
  where id = p_job_id;

  update public.resumes
  set extraction_status = case
        when v_next_status = 'failed' then 'failed'
        else 'pending'
      end,
      extraction_error = case
        when v_next_status = 'failed'
          then 'Resume processing failed. You can retry processing or upload another file.'
        else null
      end
  where id = v_resume_id
    and user_id = v_user_id;

  return v_next_status;
end;
$$;

revoke all on function public.fail_resume_processing_job(uuid, timestamptz, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.fail_resume_processing_job(uuid, timestamptz, text, integer, integer)
  to service_role;

commit;
