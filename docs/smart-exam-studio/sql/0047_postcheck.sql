-- Read-only. Run AFTER 0047. Expected: 4 | 4 | 4 | 0 | 3 | true | true | 0
select
  (select count(*) from pg_tables where schemaname = 'public' and tablename in ('exam_sessions','exam_sections','exam_classrooms','exam_audit_log')) as tables,
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname in ('exam_sessions','exam_sections','exam_classrooms','exam_audit_log') and c.relrowsecurity) as rls_on,
  (select count(*) from pg_policies where schemaname = 'public' and tablename like 'exam\_%' and cmd = 'SELECT') as select_policies,
  (select count(*) from pg_policies where schemaname = 'public' and tablename like 'exam\_%' and cmd <> 'SELECT') as write_policies,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('owns_exam_session','save_exam_session','set_exam_session_status')) as functions,
  not has_table_privilege('authenticated', 'public.exam_sessions', 'insert, update, delete') as no_direct_writes,
  not has_function_privilege('anon', 'public.save_exam_session(jsonb)', 'execute') as not_callable_signed_out,
  (select count(*) from public.exam_sessions) as exams_so_far;
