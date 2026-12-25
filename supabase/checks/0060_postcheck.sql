-- KrunameClass — READ-ONLY check after applying migration 0060. Only SELECT.
with checks(step, ok, check_name, detail) as (
  select 'P1', (select count(*) from public.guest_media_tracks) >= 4, 'subjects seeded', (select string_agg(subject_name || ' ' || grade_label, ', ' order by sort_order) from public.guest_media_tracks)
  union all
  select 'P3', not has_table_privilege('anon', 'public.guest_media_tracks', 'select')
           and not has_table_privilege('anon', 'public.learning_media_guest_tracks', 'select')
           and not has_table_privilege('anon', 'public.guest_media_attempts', 'select')
           and not has_table_privilege('authenticated', 'public.guest_media_attempts', 'select'), 'no direct table access for anon; attempts closed to every client', null
  union all
  select 'P4', has_function_privilege('anon', 'public.guest_media_library(text,text)', 'execute')
           and has_function_privilege('anon', 'public.guest_media_tracks()', 'execute')
           and not has_function_privilege('anon', 'public.guest_media_client_hash()', 'execute'), 'anon may call only the two guest functions', null
  union all
  select 'P5', null, 'compare with pre-check B1 (students and media unchanged)', format('students=%s media=%s policies=%s',
    (select count(*) from public.students), (select count(*) from public.learning_media), (select count(*) from pg_policies where schemaname = 'public'))
)
select step, ok, check_name, detail from checks order by step;
