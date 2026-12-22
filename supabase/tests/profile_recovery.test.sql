begin;

select plan(8);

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
    '00000000-0000-0000-0000-000000000701',
    'authenticated',
    'authenticated',
    'profile-recovery-a@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{}'::jsonb
  ),
  (
    '00000000-0000-0000-0000-000000000702',
    'authenticated',
    'authenticated',
    'profile-recovery-b@example.test',
    '',
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{}'::jsonb
  );

delete from public.profiles
where id in (
  '00000000-0000-0000-0000-000000000701',
  '00000000-0000-0000-0000-000000000702'
);

select ok(
  not has_function_privilege('anon', 'public.ensure_current_profile()', 'EXECUTE'),
  'anonymous clients cannot execute profile recovery'
);

select ok(
  has_function_privilege('authenticated', 'public.ensure_current_profile()', 'EXECUTE'),
  'authenticated clients can execute profile recovery'
);

set local role anon;

select throws_ok(
  $$select public.ensure_current_profile()$$,
  '42501',
  null,
  'anonymous profile recovery is rejected'
);

reset role;
set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '00000000-0000-0000-0000-000000000701',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000701","role":"authenticated"}',
  true
);

select is(
  public.ensure_current_profile()::text,
  '00000000-0000-0000-0000-000000000701',
  'profile recovery derives the first profile ID from the authenticated identity'
);

select is(
  (select count(*) from public.profiles where id = auth.uid()),
  1::bigint,
  'profile recovery creates the missing authenticated profile'
);

select is(
  public.ensure_current_profile()::text,
  '00000000-0000-0000-0000-000000000701',
  'profile recovery is idempotent for the current identity'
);

select set_config(
  'request.jwt.claim.sub',
  '00000000-0000-0000-0000-000000000702',
  true
);
select set_config(
  'request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-000000000702","role":"authenticated"}',
  true
);

select is(
  public.ensure_current_profile()::text,
  '00000000-0000-0000-0000-000000000702',
  'profile recovery cannot select another user ID'
);

select is(
  (select count(*) from public.profiles where id = auth.uid()),
  1::bigint,
  'profile recovery creates only the second authenticated user profile'
);

select * from finish();

rollback;
