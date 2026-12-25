-- KrunameClass — READ-ONLY preflight before applying migration 0060 (guest media library). Only SELECT.
--   kind = 'required' → ok must be true before applying 0060
with checks(step, kind, ok, check_name, detail) as (
  select 'R1', 'required', to_regclass('public.learning_media') is not null, '0045 is installed (learning_media)', null::text
  union all
  select 'R2', 'required', to_regprocedure('public.owns_learning_media(uuid)') is not null and to_regprocedure('public.is_admin_member()') is not null and to_regprocedure('public.is_staff_member()') is not null, '0045 helpers exist', null
  union all
  select 'R3', 'required', to_regclass('public.guest_media_tracks') is null, '0060 is not installed yet', null
  union all
  select 'I1', 'info', null, 'active students with a student number', (select count(*)::text from public.students where status = 'active' and nullif(btrim(student_code), '') is not null)
  union all
  select 'I2', 'info', null, 'active student numbers that start with 0', (select count(*)::text from public.students where status = 'active' and btrim(student_code) like '0%')
  union all
  select 'I3', 'info', null, 'active student numbers that are not digits only (cannot be typed in the guest library)', (select count(*)::text from public.students where status = 'active' and nullif(btrim(student_code), '') is not null and btrim(student_code) !~ '^[0-9]{1,15}$')
  union all
  select 'B1', 'baseline', null, 'copy; post-check P5 must equal it', format('students=%s media=%s policies=%s',
    (select count(*) from public.students), (select count(*) from public.learning_media), (select count(*) from pg_policies where schemaname = 'public'))
)
select step, kind, ok, check_name, detail from checks order by case kind when 'required' then 1 when 'info' then 2 else 3 end, step;
