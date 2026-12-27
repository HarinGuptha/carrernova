begin;

create table public.practice_progress (
  user_id uuid not null references public.profiles (id) on delete cascade,
  platform text not null check (
    platform in ('leetcode', 'codeforces', 'codechef', 'hackerrank', 'sqlbolt')
  ),
  problem_id text not null check (
    length(btrim(problem_id)) between 1 and 256
  ),
  status text not null default 'not_started' check (
    status in ('not_started', 'attempted', 'solved', 'needs_revision')
  ),
  updated_at timestamptz not null default now(),
  primary key (user_id, platform, problem_id)
);

create index practice_progress_user_updated_at_idx
  on public.practice_progress (user_id, updated_at desc);

create trigger practice_progress_set_updated_at
before update on public.practice_progress
for each row execute function public.set_updated_at();

alter table public.practice_progress enable row level security;

create policy practice_progress_select_own
  on public.practice_progress for select to authenticated
  using ((select auth.uid()) = user_id);

create policy practice_progress_insert_own
  on public.practice_progress for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy practice_progress_update_own
  on public.practice_progress for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy practice_progress_delete_own
  on public.practice_progress for delete to authenticated
  using ((select auth.uid()) = user_id);

revoke all on table public.practice_progress from anon, authenticated;
grant select, insert, update, delete on table public.practice_progress to authenticated;
grant all on table public.practice_progress to service_role;

commit;
