-- 0057 post-check (READ ONLY). Run after 0057. Every row should be true. Nothing is changed or deleted.
select n, item, ok from (values
  (1, 'table exam_deletion_log exists with row level security', coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.exam_deletion_log')), false)),
  (2, 'one policy only: the owner reads their own rows (SELECT)',
     (select count(*) = 1 and bool_and(cmd = 'SELECT') from pg_policies where schemaname = 'public' and tablename = 'exam_deletion_log')),
  (3, 'signed-in users cannot insert/update/delete it directly',
     not has_table_privilege('authenticated', 'public.exam_deletion_log', 'insert')
     and not has_table_privilege('authenticated', 'public.exam_deletion_log', 'update')
     and not has_table_privilege('authenticated', 'public.exam_deletion_log', 'delete')),
  (4, 'audit rows are fixed (update/delete trigger) and cannot be truncated',
     (select count(*) from pg_trigger where tgrelid = to_regclass('public.exam_deletion_log') and tgname in ('exam_deletion_log_fixed', 'exam_deletion_log_keep')) = 2),
  (5, 'preview, delete and file check callable by signed-in teachers',
     has_function_privilege('authenticated', 'public.exam_deletion_preview(uuid)', 'execute')
     and has_function_privilege('authenticated', 'public.delete_exam_permanently(uuid,text)', 'execute')
     and has_function_privilege('authenticated', 'public.exam_deletion_check_files(uuid)', 'execute')),
  (6, 'NOTHING callable signed out',
     not has_function_privilege('anon', 'public.exam_deletion_preview(uuid)', 'execute')
     and not has_function_privilege('anon', 'public.delete_exam_permanently(uuid,text)', 'execute')
     and not has_function_privilege('anon', 'public.exam_deletion_check_files(uuid)', 'execute')),
  (7, 'internal helpers not callable by signed-in users',
     not has_function_privilege('authenticated', 'public.exam_deletion_plan(uuid,uuid)', 'execute')
     and not has_function_privilege('authenticated', 'public.exam_deletion_repeat(public.exam_deletion_log)', 'execute')),
  (8, 'the delete function never writes sgs_scores, assignment_submissions, students or publications',
     (select prosrc !~* '(delete from|update|insert into)\s+public\.(sgs_scores|assignment_submissions|students|classroom_students|exam_score_publication)'
        from pg_proc where proname = 'delete_exam_permanently')),
  (9, 'existing tables unchanged: sgs_scores still has no student policy',
     not exists (select 1 from pg_policies where tablename = 'sgs_scores' and qual ilike '%my_student_id%')),
  (10, 'info: permanent deletes so far (none = true)', (select count(*) = 0 from public.exam_deletion_log))
) as t(n, item, ok) order by n;
