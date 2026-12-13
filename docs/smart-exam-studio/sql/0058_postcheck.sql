-- 0058 post-check (READ ONLY). Run AFTER 0058. Every row should be true. Nothing is changed.
select n, item, ok from (values
  (1, 'tables exam_gradebook_column_links and exam_gradebook_channel_requests exist with row level security',
     coalesce((select bool_and(relrowsecurity) and count(*) = 2 from pg_class
                where oid in (to_regclass('public.exam_gradebook_column_links'), to_regclass('public.exam_gradebook_channel_requests'))), false)),
  (2, 'one owner-read policy (SELECT) on each, and NO student policy',
     (select count(*) = 2 and bool_and(cmd = 'SELECT') and bool_and(qual ilike '%owns_exam_session%') from pg_policies
       where schemaname = 'public' and tablename in ('exam_gradebook_column_links', 'exam_gradebook_channel_requests'))),
  (3, 'signed-in users cannot insert/update/delete them directly',
     not has_table_privilege('authenticated', 'public.exam_gradebook_column_links', 'insert')
     and not has_table_privilege('authenticated', 'public.exam_gradebook_column_links', 'update')
     and not has_table_privilege('authenticated', 'public.exam_gradebook_column_links', 'delete')
     and not has_table_privilege('authenticated', 'public.exam_gradebook_channel_requests', 'insert')
     and not has_table_privilege('authenticated', 'public.exam_gradebook_channel_requests', 'update')),
  (4, 'signed-out users cannot read them',
     not has_table_privilege('anon', 'public.exam_gradebook_column_links', 'select')
     and not has_table_privilege('anon', 'public.exam_gradebook_channel_requests', 'select')),
  (5, 'teacher functions callable signed in',
     has_function_privilege('authenticated', 'public.exam_gradebook_channels(uuid)', 'execute')
     and has_function_privilege('authenticated', 'public.resolve_exam_gradebook_channels(uuid,uuid,jsonb)', 'execute')),
  (6, 'NOTHING callable signed out',
     not has_function_privilege('anon', 'public.exam_gradebook_channels(uuid)', 'execute')
     and not has_function_privilege('anon', 'public.resolve_exam_gradebook_channels(uuid,uuid,jsonb)', 'execute')),
  (7, 'internal helpers not callable by signed-in users',
     not has_function_privilege('authenticated', 'public.exam_gradebook_channel_room(uuid,uuid)', 'execute')
     and not has_function_privilege('authenticated', 'public.exam_gradebook_new_label(uuid,uuid,text,numeric)', 'execute')
     and not has_function_privilege('authenticated', 'public.exam_gradebook_label_key(text)', 'execute')),
  (8, 'no 0058 function reads or writes sgs_scores, assignment_submissions or notifications',
     (select bool_and(prosrc !~* '(sgs_scores\b|assignment_submissions|notifications)') from pg_proc
       where pronamespace = 'public'::regnamespace
         and proname in ('exam_gradebook_channels', 'resolve_exam_gradebook_channels', 'exam_gradebook_channel_room', 'exam_gradebook_new_label'))),
  (9, 'the column is checked by 0055 before use (resolve calls set_exam_gradebook_column)',
     (select prosrc ~ 'set_exam_gradebook_column' from pg_proc where proname = 'resolve_exam_gradebook_channels')),
  (10, 'existing tables unchanged: sgs_scores still has no student policy',
     not exists (select 1 from pg_policies where tablename = 'sgs_scores' and qual ilike '%my_student_id%')),
  (11, 'info: columns created by the system so far (none = true)', (select count(*) = 0 from public.exam_gradebook_column_links))
) as t(n, item, ok) order by n;
