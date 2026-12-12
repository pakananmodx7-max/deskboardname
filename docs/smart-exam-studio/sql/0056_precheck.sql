-- Read-only. Run BEFORE 0056. Rows 1-6 must be true; rows 7-10 are information only.
select * from (values
  (1, 'exam sessions + owns_exam_session() (0047)', to_regclass('public.exam_sessions') is not null and to_regprocedure('public.owns_exam_session(uuid)') is not null),
  (2, 'score centre: exam_score_rows() + confirmed reviews (0054)', to_regprocedure('public.exam_score_rows(uuid)') is not null and to_regclass('public.exam_score_reviews') is not null),
  (3, 'gradebook sync of 0055 (sync_exam_to_gradebook + exam_gradebook_items)', to_regprocedure('public.sync_exam_to_gradebook(uuid,uuid,jsonb)') is not null and to_regclass('public.exam_gradebook_items') is not null),
  (4, 'notifications of 0029 with the dedupe constraint', to_regclass('public.notifications') is not null and exists (select 1 from pg_constraint where conrelid = 'public.notifications'::regclass and conname = 'notifications_recipient_dedupe_key')),
  (5, 'students carry linked_profile_id + my_student_id() (0008)', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'students' and column_name = 'linked_profile_id') and to_regprocedure('public.my_student_id()') is not null),
  (6, 'no other feature uses the new names', (to_regclass('public.exam_score_publications') is null and to_regclass('public.exam_score_publication_items') is null and to_regclass('public.exam_score_publication_history') is null and to_regclass('public.exam_score_publication_outbox') is null) or to_regprocedure('public.publish_exam_scores(uuid,uuid,uuid[],jsonb,boolean,boolean)') is not null),
  (7, 'info: 0056 already installed', to_regprocedure('public.publish_exam_scores(uuid,uuid,uuid[],jsonb,boolean,boolean)') is not null),
  (8, 'info: sgs_scores has no student policy and no delete policy', not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'sgs_scores' and (cmd = 'DELETE' or qual ilike '%linked_profile%' or qual ilike '%my_student%'))),
  (9, 'info: notification types allowed today', (select count(*) > 0 from pg_constraint where conrelid = 'public.notifications'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%notification_type%')),
  (10, 'info: confirmed exam totals so far (none = true)', (select count(*) = 0 from public.exam_score_reviews where withdrawn_at is null))
) as t(n, item, ok) order by n;
