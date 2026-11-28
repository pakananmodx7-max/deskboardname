-- KrunameClass — mark a NEW, EMPTY Supabase project as the staging database.
--
-- Run ONCE in the SQL editor of the STAGING project, right after
-- migrations 0001–0033 have been applied (docs/smart-documents/STAGING_PLAN.md
-- step S6). Never run it on Production.
--
-- What it does:
--   writes app_settings.environment = {"name": "staging", ...}
--   That row is what supabase/checks/assert_staging.sql looks for before
--   every staging migration and before seeding. Production never has it,
--   so the check stops a script that was pasted into the wrong project.
--
-- Safety: it refuses to run on a database that already holds data
-- (students, more than a handful of accounts, classrooms, subjects or
-- submissions). A freshly created staging project has none, Production
-- does — so even if this file is pasted into the Production SQL editor,
-- it raises an error and changes nothing.

do $$
declare
  v_users bigint;
  v_students bigint;
  v_classrooms bigint;
  v_subjects bigint;
  v_submissions bigint;
begin
  select count(*) into v_users from auth.users;
  select count(*) into v_students from public.students;
  select count(*) into v_classrooms from public.classrooms;
  select count(*) into v_subjects from public.subjects;
  select count(*) into v_submissions from public.assignment_submissions;

  if exists (select 1 from public.app_settings where key = 'environment') then
    raise notice 'This database is already marked: %',
      (select value from public.app_settings where key = 'environment');
    return;
  end if;

  if v_students > 0 or v_classrooms > 0 or v_subjects > 0 or v_submissions > 0 or v_users > 5 then
    raise exception
      'REFUSED: this database already contains data (auth users=%, students=%, classrooms=%, subjects=%, submissions=%). '
      'Only a brand-new staging project may be marked as staging. Nothing was changed.',
      v_users, v_students, v_classrooms, v_subjects, v_submissions;
  end if;

  insert into public.app_settings (key, value)
  values (
    'environment',
    jsonb_build_object('name', 'staging', 'marked_at', now(), 'note', 'Synthetic data only. Never copy production data here.')
  );

  raise notice 'Marked as STAGING.';
end;
$$;

select key, value from public.app_settings where key = 'environment';
