-- Read-only. Run BEFORE 0054. Rows 1-7 must be true; rows 8-10 are information only.
select * from (values
  (1, 'exam sessions, sections and rooms + owns_exam_session() (0047)', to_regclass('public.exam_sessions') is not null and to_regclass('public.exam_sections') is not null and to_regclass('public.exam_classrooms') is not null and to_regprocedure('public.owns_exam_session(uuid)') is not null),
  (2, 'answer key versions (0050)', to_regclass('public.exam_answer_key_versions') is not null),
  (3, 'scan results and their review (0051 + 0052)', to_regclass('public.exam_scan_review_log') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'exam_scan_results' and column_name = 'resolved_student_id')),
  (4, 'one confirmed result per student and page (0052)', exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'exam_scan_results_one_confirmed')),
  (5, 'written scores (0053)', to_regclass('public.exam_written_scores') is not null and to_regclass('public.exam_written_gradings') is not null),
  (6, 'multi-page guard and page counter (0053)', to_regprocedure('public.exam_scan_result_pages(uuid,uuid)') is not null and exists (select 1 from pg_trigger where tgname = 'exam_scan_multipage_guard')),
  (7, 'no table of another feature uses the new names', (to_regclass('public.exam_score_reviews') is null and to_regclass('public.exam_score_review_log') is null) or to_regprocedure('public.review_exam_scores(uuid,jsonb)') is not null),
  (8, 'info: 0054 already installed', to_regprocedure('public.exam_score_center(uuid)') is not null),
  (9, 'info: confirmed scan results so far (none = true)', (select count(*) = 0 from public.exam_scan_results where review_state = 'confirmed')),
  (10, 'info: written score rows so far (none = true)', (select count(*) = 0 from public.exam_written_scores))
) as t(n, item, ok) order by n;
