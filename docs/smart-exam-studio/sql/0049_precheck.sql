-- Read-only. Run BEFORE 0049. Every row must be true except the last (information only).
select * from (values
  (1, 'exam_sessions (0047)', to_regclass('public.exam_sessions') is not null),
  (2, 'exam_sections (0047)', to_regclass('public.exam_sections') is not null),
  (3, 'exam_audit_log (0047)', to_regclass('public.exam_audit_log') is not null),
  (4, 'owns_exam_session() (0047)', to_regprocedure('public.owns_exam_session(uuid)') is not null),
  (5, 'exam_sheets (0048)', to_regclass('public.exam_sheets') is not null),
  (6, 'classroom_students', to_regclass('public.classroom_students') is not null),
  (7, 'Supabase Storage', to_regclass('storage.buckets') is not null),
  (8, 'info: 0049 already installed', to_regclass('public.exam_written_docs') is not null)
) as t(n, item, ok) order by n;
