-- Read-only. Run BEFORE 0052. Every row must be true except the last two (information only).
select * from (values
  (1, 'scan tables (0051)', to_regclass('public.exam_scan_batches') is not null and to_regclass('public.exam_scan_results') is not null),
  (2, 'exam_answer_key_mark() (0051)', to_regprocedure('public.exam_answer_key_mark(uuid,jsonb)') is not null),
  (3, 'the trigger that protects the machine reading (0051)', exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid where p.proname = 'exam_scan_reading_is_fixed' and not t.tgisinternal)),
  (4, 'owns_exam_session() + exam_audit_log (0047)', to_regprocedure('public.owns_exam_session(uuid)') is not null and to_regclass('public.exam_audit_log') is not null),
  (5, 'exam_sheets (0048) + answer keys (0050)', to_regclass('public.exam_sheets') is not null and to_regclass('public.exam_answer_keys') is not null and to_regclass('public.exam_answer_key_versions') is not null),
  (6, 'private bucket exam-scans (0051)', exists (select 1 from storage.buckets where id = 'exam-scans' and not public)),
  (7, 'storage policies of 0051 (4)', (select count(*) = 4 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'exam_scans_%')),
  (8, 'no table of another feature uses the new names', (to_regclass('public.exam_scan_review_log') is null and to_regclass('public.exam_scan_retention') is null) or to_regprocedure('public.confirm_exam_scan_result(uuid,text)') is not null),
  (9, 'info: 0052 already installed', to_regclass('public.exam_scan_review_log') is not null),
  (10, 'info: no scan result exists yet', (select count(*) = 0 from public.exam_scan_results))
) as t(n, item, ok) order by n;
