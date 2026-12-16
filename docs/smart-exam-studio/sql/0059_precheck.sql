-- 0059 check BEFORE (read only). Run in the Supabase SQL Editor. Changes nothing.
select n, item, ok from (values
  (1, '0047 exam_sessions exists', to_regclass('public.exam_sessions') is not null),
  (2, '0055 exam_gradebook_batches exists', to_regclass('public.exam_gradebook_batches') is not null),
  (3, '0056 exam_score_publications exists', to_regclass('public.exam_score_publications') is not null),
  (4, '0058 exam_gradebook_channel_requests exists', to_regclass('public.exam_gradebook_channel_requests') is not null),
  (5, 'info: 0059 not yet installed (true = not installed)', not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'exam_sessions' and column_name = 'subject_label')),
  (6, 'every existing exam has a subject (true expected)', not exists (select 1 from public.exam_sessions where subject_id is null))
) t(n, item, ok) order by n;
