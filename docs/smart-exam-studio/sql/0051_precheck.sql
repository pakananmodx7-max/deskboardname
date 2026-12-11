-- Read-only. Run BEFORE 0051. Every row must be true except the last (information only).
select * from (values
  (1, 'exam_sessions + owns_exam_session() (0047)', to_regclass('public.exam_sessions') is not null and to_regprocedure('public.owns_exam_session(uuid)') is not null),
  (2, 'exam_audit_log (0047)', to_regclass('public.exam_audit_log') is not null),
  (3, 'exam_sheets (0048)', to_regclass('public.exam_sheets') is not null),
  (4, 'exam_sheet_template_versions (0048)', to_regclass('public.exam_sheet_template_versions') is not null),
  (5, 'exam_answer_key_versions + items (0050)', to_regclass('public.exam_answer_key_versions') is not null and to_regclass('public.exam_answer_key_items') is not null),
  (6, 'resolve_exam_sheet_answer_key() (0050)', to_regprocedure('public.resolve_exam_sheet_answer_key(text,text)') is not null),
  (7, 'Supabase Storage is present', to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null),
  (8, 'no other bucket is already called exam-scans', not exists (select 1 from storage.buckets where id = 'exam-scans') or to_regclass('public.exam_scan_results') is not null),
  (9, 'info: 0051 already installed', to_regclass('public.exam_scan_results') is not null)
) as t(n, item, ok) order by n;
