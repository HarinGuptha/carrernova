create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  photo_url text,
  reviewed_profile jsonb,
  preferences jsonb not null default '{}'::jsonb,
  stats jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_reviewed_profile_object check (
    reviewed_profile is null or jsonb_typeof(reviewed_profile) = 'object'
  ),
  constraint profiles_preferences_object check (
    jsonb_typeof(preferences) = 'object'
  ),
  constraint profiles_stats_object check (
    stats is null or jsonb_typeof(stats) = 'object'
  )
);

create table public.resumes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  file_name text not null check (length(btrim(file_name)) > 0),
  mime_type text not null check (
    mime_type in (
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )
  ),
  size_bytes bigint check (size_bytes is null or (size_bytes >= 0 and size_bytes <= 10485760)),
  storage_path text not null unique,
  extraction_status text not null default 'pending' check (
    extraction_status in ('pending', 'processing', 'ready', 'invalid', 'failed')
  ),
  extracted_profile jsonb,
  reviewed_profile jsonb,
  validation_message text,
  extraction_error text,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint resumes_storage_path_owner check (
    storage_path like user_id::text || '/resumes/%'
  ),
  constraint resumes_user_id_id_unique unique (user_id, id),
  constraint resumes_extracted_profile_object check (
    extracted_profile is null or jsonb_typeof(extracted_profile) = 'object'
  ),
  constraint resumes_reviewed_profile_object check (
    reviewed_profile is null or jsonb_typeof(reviewed_profile) = 'object'
  )
);

create unique index resumes_one_active_per_user
  on public.resumes (user_id)
  where is_active;

create index resumes_user_created_at_idx
  on public.resumes (user_id, created_at desc);

create table public.job_recommendations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  job_id text not null check (length(btrim(job_id)) > 0),
  source text not null check (length(btrim(source)) > 0),
  source_job_id text not null check (length(btrim(source_job_id)) > 0),
  match_score numeric(5, 2) not null check (match_score between 0 and 100),
  matched_skills text[] not null default '{}',
  missing_skills text[] not null default '{}',
  match_reasons text[] not null default '{}',
  job_snapshot jsonb not null check (jsonb_typeof(job_snapshot) = 'object'),
  generated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint job_recommendations_user_job_unique unique (user_id, job_id)
);

create index job_recommendations_user_generated_at_idx
  on public.job_recommendations (user_id, generated_at desc);

create table public.processing_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  resume_id uuid,
  job_type text not null check (
    job_type in ('resume_processing', 'recommendation_generation')
  ),
  status text not null default 'queued' check (
    status in ('queued', 'processing', 'completed', 'failed', 'cancelled')
  ),
  idempotency_key text,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  result jsonb check (result is null or jsonb_typeof(result) = 'object'),
  error_code text,
  attempt_count integer not null default 0 check (attempt_count >= 0),
  available_at timestamptz not null default now(),
  locked_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint processing_jobs_resume_owner_fk
    foreign key (user_id, resume_id)
    references public.resumes (user_id, id)
    on delete cascade,
  constraint processing_jobs_resume_type check (
    (job_type = 'resume_processing' and resume_id is not null)
    or (job_type = 'recommendation_generation' and resume_id is null)
  )
);

create index processing_jobs_queue_idx
  on public.processing_jobs (available_at, created_at)
  where status = 'queued';

create index processing_jobs_user_created_at_idx
  on public.processing_jobs (user_id, created_at desc);

create unique index processing_jobs_idempotency_idx
  on public.processing_jobs (user_id, job_type, idempotency_key)
  where idempotency_key is not null;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create trigger resumes_set_updated_at
before update on public.resumes
for each row execute function public.set_updated_at();

create trigger job_recommendations_set_updated_at
before update on public.job_recommendations
for each row execute function public.set_updated_at();

create trigger processing_jobs_set_updated_at
before update on public.processing_jobs
for each row execute function public.set_updated_at();

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, photo_url)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'display_name', ''),
      nullif(new.raw_user_meta_data ->> 'full_name', '')
    ),
    nullif(new.raw_user_meta_data ->> 'avatar_url', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

alter table public.profiles enable row level security;
alter table public.resumes enable row level security;
alter table public.job_recommendations enable row level security;
alter table public.processing_jobs enable row level security;

create policy profiles_select_own
  on public.profiles for select to authenticated
  using ((select auth.uid()) = id);

create policy profiles_update_own
  on public.profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create policy resumes_select_own
  on public.resumes for select to authenticated
  using ((select auth.uid()) = user_id);

create policy resumes_insert_own
  on public.resumes for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy resumes_update_own
  on public.resumes for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy resumes_delete_own
  on public.resumes for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy job_recommendations_select_own
  on public.job_recommendations for select to authenticated
  using ((select auth.uid()) = user_id);

create policy processing_jobs_select_own
  on public.processing_jobs for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on table
  public.profiles,
  public.resumes,
  public.job_recommendations,
  public.processing_jobs
from anon, authenticated;

grant select on table public.profiles to authenticated;
grant update (display_name, photo_url, reviewed_profile, preferences)
  on table public.profiles to authenticated;

grant select, delete on table public.resumes to authenticated;
grant insert (id, user_id, file_name, mime_type, size_bytes, storage_path)
  on table public.resumes to authenticated;
grant update (reviewed_profile)
  on table public.resumes to authenticated;

grant select on table
  public.job_recommendations,
  public.processing_jobs
to authenticated;

grant all on table
  public.profiles,
  public.resumes,
  public.job_recommendations,
  public.processing_jobs
to service_role;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'resumes',
  'resumes',
  false,
  10485760,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]::text[]
)
on conflict (id) do update
set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy resumes_storage_select_own
  on storage.objects for select to authenticated
  using (
    bucket_id = 'resumes'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (storage.foldername(name))[2] = 'resumes'
    and exists (
      select 1
      from public.resumes as resume
      where resume.user_id = (select auth.uid())
        and resume.id::text = (storage.foldername(name))[3]
        and resume.storage_path = name
    )
  );

create policy resumes_storage_insert_own
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'resumes'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (storage.foldername(name))[2] = 'resumes'
    and exists (
      select 1
      from public.resumes as resume
      where resume.user_id = (select auth.uid())
        and resume.id::text = (storage.foldername(name))[3]
        and resume.storage_path = name
    )
  );

create policy resumes_storage_delete_own
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'resumes'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (storage.foldername(name))[2] = 'resumes'
  );
