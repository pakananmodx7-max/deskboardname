-- Read-only. Run AFTER 0053. Rows 1-17 must be true; rows 18-20 are information only.
select * from (values
  (1, 'tables: exam_written_gradings, exam_written_scores, exam_written_score_log', to_regclass('public.exam_written_gradings') is not null and to_regclass('public.exam_written_scores') is not null and to_regclass('public.exam_written_score_log') is not null),
  (2, 'row level security on all three', (select count(*) = 3 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname in ('exam_written_gradings', 'exam_written_scores', 'exam_written_score_log') and c.relrowsecurity)),
  (3, 'read policies only (owner of the exam)', (select count(*) = 3 and bool_and(cmd = 'SELECT') from pg_policies where schemaname = 'public' and tablename in ('exam_written_gradings', 'exam_written_scores', 'exam_written_score_log'))),
  (4, 'no direct insert/update/delete for signed-in users', not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and table_name in ('exam_written_gradings', 'exam_written_scores', 'exam_written_score_log') and grantee in ('authenticated', 'anon') and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'))),
  (5, 'signed-out users cannot read the tables', not exists (select 1 from information_schema.role_table_grants where table_schema = 'public' and table_name in ('exam_written_gradings', 'exam_written_scores', 'exam_written_score_log') and grantee = 'anon')),
  (6, 'one row per exam and student', exists (select 1 from pg_constraint where conrelid = 'public.exam_written_scores'::regclass and contype = 'u')),
  (7, 'absent / make-up rows cannot hold marks (CHECK)', exists (select 1 from pg_constraint where conrelid = 'public.exam_written_scores'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%attendance%')),
  (8, 'history cannot be edited or deleted (trigger)', exists (select 1 from pg_trigger where tgrelid = 'public.exam_written_score_log'::regclass and tgname = 'exam_written_score_log_fixed')),
  (9, 'history cannot be truncated (trigger)', exists (select 1 from pg_trigger where tgrelid = 'public.exam_written_score_log'::regclass and tgname = 'exam_written_score_log_keep')),
  (10, 'multi-page objective sheets are blocked (trigger on scan results)', exists (select 1 from pg_trigger where tgrelid = 'public.exam_scan_results'::regclass and tgname = 'exam_scan_multipage_guard')),
  (11, 'start_exam_written_grading() callable by signed-in users', has_function_privilege('authenticated', 'public.start_exam_written_grading(uuid,uuid)', 'execute')),
  (12, 'save_exam_written_scores() callable by signed-in users', has_function_privilege('authenticated', 'public.save_exam_written_scores(uuid,jsonb)', 'execute')),
  (13, 'exam_score_summary() callable by signed-in users', has_function_privilege('authenticated', 'public.exam_score_summary(uuid)', 'execute')),
  (14, 'the three functions are NOT callable signed out', not has_function_privilege('anon', 'public.start_exam_written_grading(uuid,uuid)', 'execute') and not has_function_privilege('anon', 'public.save_exam_written_scores(uuid,jsonb)', 'execute') and not has_function_privilege('anon', 'public.exam_score_summary(uuid)', 'execute')),
  (15, 'internal helpers are NOT callable by signed-in users', not has_function_privilege('authenticated', 'public.exam_written_tally(jsonb,jsonb,text)', 'execute') and not has_function_privilege('authenticated', 'public.exam_written_items_from_config(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.exam_scan_result_pages(uuid,uuid)', 'execute')),
  (16, 'totals are exact decimals: 0.1 + 0.2 = 0.3', (select total = 0.3 from public.exam_written_tally('[{"key":"a"},{"key":"b"}]'::jsonb, '{"a":0.1,"b":0.2}'::jsonb, 'present'))),
  (17, 'blank is not zero: an empty row is "not_graded" with no total', (select state = 'not_graded' and total is null from public.exam_written_tally('[{"key":"a"}]'::jsonb, '{}'::jsonb, 'present'))),
  (18, 'info: score tables started so far', (select count(*) = 0 from public.exam_written_gradings)),
  (19, 'info: scan results flagged multi-page', (select count(*) = 0 from public.exam_scan_results where 'multipage' = any (issues))),
  (20, 'info: gradebook untouched by 0053 (no function writes sgs_scores)', not exists (select 1 from pg_proc where proname in ('start_exam_written_grading', 'save_exam_written_scores', 'exam_score_summary') and prosrc ilike '%sgs_scores%'))
) as t(n, item, ok) order by n;
