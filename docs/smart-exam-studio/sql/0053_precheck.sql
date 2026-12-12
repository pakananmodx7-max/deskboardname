-- Read-only. Run BEFORE 0053. Rows 1-7 must be true; rows 8-10 are information only.
select * from (values
  (1, 'exam sessions, sections and rooms (0047)', to_regclass('public.exam_sessions') is not null and to_regclass('public.exam_sections') is not null and to_regclass('public.exam_classrooms') is not null),
  (2, 'owns_exam_session() + exam_audit_log (0047)', to_regprocedure('public.owns_exam_session(uuid)') is not null and to_regclass('public.exam_audit_log') is not null),
  (3, 'scan review installed (0052): review_state on scan results', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'exam_scan_results' and column_name = 'review_state')),
  (4, 'one confirmed result per student and page (0052)', exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'exam_scan_results_one_confirmed')),
  (5, 'answer sheet templates (0048): geometry is stored', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'exam_sheet_template_versions' and column_name = 'geometry')),
  (6, 'students + classroom_students (existing roster)', to_regclass('public.students') is not null and to_regclass('public.classroom_students') is not null),
  (7, 'no table of another feature uses the new names', (to_regclass('public.exam_written_gradings') is null and to_regclass('public.exam_written_scores') is null) or to_regprocedure('public.save_exam_written_scores(uuid,jsonb)') is not null),
  (8, 'info: 0053 already installed', to_regprocedure('public.save_exam_written_scores(uuid,jsonb)') is not null),
  (9, 'info: Written Exam Designer (0049) installed (optional for 0053)', to_regclass('public.exam_written_doc_versions') is not null),
  (10, 'info: scan results stored so far', (select count(*) = 0 from public.exam_scan_results))
) as t(n, item, ok) order by n;
