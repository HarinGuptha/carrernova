begin;

create table public.career_hub_records (
  user_id uuid not null references public.profiles (id) on delete cascade,
  section text not null check (
    section in (
      'interview',
      'applications',
      'portfolio',
      'mentorship',
      'analytics',
      'achievements',
      'community',
      'planner'
    )
  ),
  item_id text not null check (length(btrim(item_id)) between 1 and 128),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (user_id, section, item_id)
);

create index career_hub_records_user_updated_idx
  on public.career_hub_records (user_id, updated_at desc);

create trigger career_hub_records_set_updated_at
before update on public.career_hub_records
for each row execute function public.set_updated_at();

alter table public.career_hub_records enable row level security;

create policy career_hub_records_select_own
  on public.career_hub_records for select to authenticated
  using ((select auth.uid()) = user_id);

create policy career_hub_records_insert_own
  on public.career_hub_records for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy career_hub_records_update_own
  on public.career_hub_records for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy career_hub_records_delete_own
  on public.career_hub_records for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on table public.career_hub_records from anon, authenticated;
grant select, insert, update, delete on table public.career_hub_records to authenticated;
grant all on table public.career_hub_records to service_role;

commit;

