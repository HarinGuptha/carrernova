begin;

create or replace function public.ensure_current_profile()
returns uuid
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

  insert into public.profiles (id)
  values (v_user_id)
  on conflict (id) do nothing;

  return v_user_id;
end;
$$;

revoke all on function public.ensure_current_profile()
  from public, anon, authenticated;
grant execute on function public.ensure_current_profile()
  to authenticated;

commit;
