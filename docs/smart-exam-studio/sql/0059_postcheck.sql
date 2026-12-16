-- 0059 check AFTER (read only). Every row should be true. Changes nothing.
select n, item, ok from (values
  (1, 'columns subject_label and subject_code_label exist', (select count(*) = 2 from information_schema.columns where table_schema = 'public' and table_name = 'exam_sessions' and column_name in ('subject_label', 'subject_code_label'))),
  (2, 'subject_id may be empty now', (select is_nullable = 'YES' from information_schema.columns where table_schema = 'public' and table_name = 'exam_sessions' and column_name = 'subject_id')),
  (3, 'check: either a subject or a typed name', exists (select 1 from pg_constraint where conname = 'exam_sessions_subject_or_label' and conrelid = 'public.exam_sessions'::regclass)),
  (4, 'gradebook, publication and column-creation refuse typed-subject exams (3 triggers)', (select count(*) = 3 from pg_trigger where tgname in ('exam_gradebook_batches_system_subject', 'exam_score_publications_system_subject', 'exam_gradebook_channel_requests_system_subject') and not tgisinternal)),
  (5, 'save_exam_session understands typed subjects', (select pg_get_functiondef('public.save_exam_session(jsonb)'::regprocedure) like '%subject_label%')),
  (6, 'save_exam_session: signed-out visitors cannot run it', not has_function_privilege('anon', 'public.save_exam_session(jsonb)', 'execute')),
  (7, 'row level security still on for exam_sessions', (select relrowsecurity from pg_class where oid = 'public.exam_sessions'::regclass)),
  (8, 'existing exams unchanged: all still have their subject and no typed name', not exists (select 1 from public.exam_sessions where subject_id is not null and (subject_label is not null or subject_code_label is not null))),
  (9, 'sgs_scores still has no policy for students', not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'sgs_scores' and (roles @> array['anon']::name[] or qual ilike '%student%')))
) t(n, item, ok) order by n;
