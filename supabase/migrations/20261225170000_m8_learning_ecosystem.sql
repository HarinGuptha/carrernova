begin;

alter table public.processing_jobs drop constraint if exists processing_jobs_job_type_check;
alter table public.processing_jobs add constraint processing_jobs_job_type_check
  check (
    job_type in (
      'resume_processing',
      'recommendation_generation',
      'learning_generation',
      'learning_assistant'
    )
  );

alter table public.processing_jobs drop constraint if exists processing_jobs_resume_type;
alter table public.processing_jobs add constraint processing_jobs_resume_type
  check (
    (job_type = 'resume_processing' and resume_id is not null)
    or (
      job_type in (
        'recommendation_generation',
        'learning_generation',
        'learning_assistant'
      )
      and resume_id is null
    )
  );

create table public.learning_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  plan jsonb not null check (jsonb_typeof(plan) = 'object'),
  fingerprint text not null,
  generated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint learning_plans_user_unique unique (user_id)
);

create index learning_plans_generated_at_idx
  on public.learning_plans (user_id, generated_at desc);

create trigger learning_plans_set_updated_at
before update on public.learning_plans
for each row execute function public.set_updated_at();

alter table public.learning_plans enable row level security;

create policy learning_plans_select_own
  on public.learning_plans for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on table public.learning_plans from anon, authenticated;
grant select on table public.learning_plans to authenticated;
grant all on table public.learning_plans to service_role;

create or replace function public.request_learning_plan_generation()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_job_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.'
      using errcode = '42501';
  end if;

  insert into public.processing_jobs as existing_job (
    user_id,
    job_type,
    idempotency_key,
    payload
  )
  values (
    v_user_id,
    'learning_generation',
    'learning-plan:' || v_user_id::text,
    '{}'::jsonb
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
    select j.id into v_job_id
    from public.processing_jobs as j
    where j.user_id = v_user_id
      and j.job_type = 'learning_generation'
      and j.idempotency_key = 'learning-plan:' || v_user_id::text;
  end if;
  return v_job_id;
end;
$$;

revoke all on function public.request_learning_plan_generation() from public, anon;
grant execute on function public.request_learning_plan_generation() to authenticated;

create or replace function public.ask_learning_assistant(p_question text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_job_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.'
      using errcode = '42501';
  end if;
  if p_question is null or length(btrim(p_question)) = 0 or length(p_question) > 1000 then
    raise exception 'Ask a focused question of 1 to 1000 characters.'
      using errcode = '22023';
  end if;
  insert into public.processing_jobs (
    user_id,
    job_type,
    payload
  )
  values (
    v_user_id,
    'learning_assistant',
    jsonb_build_object('question', btrim(p_question))
  )
  returning id into v_job_id;
  return v_job_id;
end;
$$;

revoke all on function public.ask_learning_assistant(text) from public, anon;
grant execute on function public.ask_learning_assistant(text) to authenticated;

create or replace function public.claim_learning_jobs()
returns table (
  job_id uuid,
  user_id uuid,
  job_type text,
  payload jsonb,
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
  where j.job_type in ('learning_generation', 'learning_assistant')
    and j.status = 'processing'
    and j.locked_at < now() - interval '15 minutes';

  return query
  with candidate as (
    select j.id
    from public.processing_jobs as j
    where j.job_type in ('learning_generation', 'learning_assistant')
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
    returning j.id, j.user_id, j.job_type, j.payload, j.attempt_count, j.locked_at
  )
  select c.id, c.user_id, c.job_type, c.payload, c.attempt_count, c.locked_at
  from claimed as c;
end;
$$;

revoke all on function public.claim_learning_jobs() from public, anon, authenticated;
grant execute on function public.claim_learning_jobs() to service_role;

create or replace function public.complete_learning_job(
  p_job_id uuid,
  p_result jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.processing_jobs
  set status = 'completed',
      result = p_result,
      completed_at = now(),
      error_code = null
  where id = p_job_id
    and job_type in ('learning_generation', 'learning_assistant')
    and status = 'processing';
end;
$$;

revoke all on function public.complete_learning_job(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.complete_learning_job(uuid, jsonb) to service_role;

create or replace function public.fail_learning_job(
  p_job_id uuid,
  p_error_code text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.processing_jobs
  set status = 'failed',
      error_code = left(p_error_code, 64),
      completed_at = now()
  where id = p_job_id
    and job_type in ('learning_generation', 'learning_assistant')
    and status = 'processing';
end;
$$;

revoke all on function public.fail_learning_job(uuid, text) from public, anon, authenticated;
grant execute on function public.fail_learning_job(uuid, text) to service_role;

commit;
