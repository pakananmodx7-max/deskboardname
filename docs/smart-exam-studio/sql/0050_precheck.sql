-- Read-only. Run BEFORE 0050. Every row must be true except the last (information only).
select * from (values
  (1, 'exam_sessions (0047)', to_regclass('public.exam_sessions') is not null),
  (2, 'exam_sections (0047)', to_regclass('public.exam_sections') is not null),
  (3, 'exam_audit_log (0047)', to_regclass('public.exam_audit_log') is not null),
  (4, 'owns_exam_session() (0047)', to_regprocedure('public.owns_exam_session(uuid)') is not null),
  (5, 'exam_sheets (0048)', to_regclass('public.exam_sheets') is not null),
  (6, 'exam_sheet_template_versions (0048)', to_regclass('public.exam_sheet_template_versions') is not null),
  (7, 'info: 0050 already installed', to_regclass('public.exam_answer_keys') is not null)
) as t(n, item, ok) order by n;
