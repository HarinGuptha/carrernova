begin;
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
    'employmentType', p_preferences -> 'employmentType',
    'experienceLevel', p_preferences -> 'experienceLevel',
    'city', p_preferences #> '{locationDetails,city}',
    'country', p_preferences #> '{locationDetails,country}',
    'countryCode', p_preferences #> '{locationDetails,countryCode}',
    'skills', p_reviewed_profile -> 'skills',
    'softSkills', p_reviewed_profile -> 'softSkills',
    'headline', p_reviewed_profile -> 'headline',
    'education', p_reviewed_profile -> 'education',
    'experience', p_reviewed_profile -> 'experience',
    'projects', p_reviewed_profile -> 'projects',
    'certifications', p_reviewed_profile -> 'certifications'
  );
$$;
revoke all on function public.recommendation_profile_inputs(jsonb, jsonb)
  from public, anon, authenticated;
commit;
