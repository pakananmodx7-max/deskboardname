-- Read-only. Run BEFORE 0055. Rows 1-7 must be true; rows 8-11 are information only.
select * from (values
  (1, 'exam sessions and rooms with a gradebook column + owns_exam_session() (0047)', to_regclass('public.exam_classrooms') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'exam_classrooms' and column_name = 'sgs_column_id') and to_regprocedure('public.owns_exam_session(uuid)') is not null),
  (2, 'score centre: exam_score_rows() and reviews (0054)', to_regprocedure('public.exam_score_rows(uuid)') is not null and to_regclass('public.exam_score_reviews') is not null and to_regprocedure('public.exam_score_owner_check(uuid,boolean)') is not null),
  (3, 'gradebook columns and scores (0023-0027)', to_regclass('public.sgs_score_columns') is not null and to_regclass('public.sgs_scores') is not null),
  (4, 'gradebook score origin: override_score + set_sgs_score_cell() (0027)', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sgs_scores' and column_name = 'override_score') and to_regprocedure('public.set_sgs_score_cell(uuid,uuid,text,numeric)') is not null),
  (5, 'sgs_scores: no student policy and no delete policy', not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'sgs_scores' and (cmd = 'DELETE' or qual ilike '%linked_profile%' or qual ilike '%my_student%'))),
  (6, 'no view reads sgs_scores', not exists (select 1 from pg_views where schemaname = 'public' and definition ilike '%sgs_scores%')),
  (7, 'no table of another feature uses the new names', (to_regclass('public.exam_gradebook_batches') is null and to_regclass('public.exam_gradebook_items') is null and to_regclass('public.exam_gradebook_log') is null) or to_regprocedure('public.sync_exam_to_gradebook(uuid,uuid,jsonb)') is not null),
  (8, 'info: 0055 already installed', to_regprocedure('public.sync_exam_to_gradebook(uuid,uuid,jsonb)') is not null),
  (9, 'info: exam rooms with a gradebook column already chosen (none = true)', (select count(*) = 0 from public.exam_classrooms where sgs_column_id is not null)),
  (10, 'info: confirmed exam totals so far (none = true)', (select count(*) = 0 from public.exam_score_reviews where withdrawn_at is null)),
  (11, 'info: no trigger on sgs_scores mentions notifications', not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid where t.tgrelid = 'public.sgs_scores'::regclass and not t.tgisinternal and p.prosrc ilike '%notification%'))
) as t(n, item, ok) order by n;
