-- 0046 check (read-only). Run in the Supabase SQL Editor BEFORE and AFTER the migration.
-- Before: rows 1-3 must be true; row 4 (installed) is false. After: every row true.
select item, ok from (values
  (1, 'attendance tables (0004/0005)', to_regclass('public.attendance_records') is not null and to_regclass('public.attendance_sessions') is not null),
  (2, 'save_attendance_session (0005)', to_regprocedure('public.save_attendance_session(uuid,date,jsonb,uuid,integer)') is not null),
  (3, 'still no DELETE policy on attendance_records', not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'attendance_records' and cmd in ('DELETE', 'ALL'))),
  (4, '0046 installed: clear_attendance_records', to_regprocedure('public.clear_attendance_records(uuid,date,uuid[],uuid,integer)') is not null),
  (5, 'anon cannot run it', coalesce(not has_function_privilege('anon', to_regprocedure('public.clear_attendance_records(uuid,date,uuid[],uuid,integer)'), 'execute'), false)),
  (6, 'signed-in users can run it (the function checks ownership)', coalesce(has_function_privilege('authenticated', to_regprocedure('public.clear_attendance_records(uuid,date,uuid[],uuid,integer)'), 'execute'), false))
) as t(n, item, ok) order by n;
