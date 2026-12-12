-- Smart Exam Studio — READ-ONLY state of 0049 before re-installing it (Phase 11.12 remediation).
-- Changes nothing: one SELECT. Answers: which project is this, was 0049 left half-installed,
-- which exam-assets policies exist, is there a migration-history record, is anything stored.
select 1 as n, 'project database name / server time' as item, current_database() || ' · ' || now()::text as value
union all select 2, '0049 tables present (0 = cleanly absent, 3 = installed, 1-2 = PARTIAL)',
  (select count(*)::text from (values ('exam_written_docs'), ('exam_written_doc_versions'), ('exam_written_sheets')) t(x) where to_regclass('public.' || x) is not null)
union all select 3, '0049 functions present (0 = cleanly absent, 6 = installed, 1-5 = PARTIAL)',
  (select count(distinct p.proname)::text from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public'
     and p.proname in ('owns_exam_written_doc','save_exam_written_doc','publish_exam_written_doc','set_exam_written_doc_status','new_exam_written_sheet_code','issue_exam_written_sheets'))
union all select 4, 'exam-assets bucket: exists / public / size limit / types',
  coalesce((select 'exists / ' || public::text || ' / ' || coalesce(file_size_limit::text, '-') || ' / ' || coalesce(array_to_string(allowed_mime_types, ','), '-') from storage.buckets where id = 'exam-assets'), 'MISSING')
union all select 5, 'exam-assets files stored', (select count(*)::text from storage.objects where bucket_id = 'exam-assets')
union all select 6, 'exam-assets policies present (expected names: insert, select, update, delete _owner)',
  coalesce((select string_agg(policyname || ' [' || cmd || ']', ', ' order by policyname) from pg_policies
     where schemaname = 'storage' and tablename = 'objects' and policyname like 'exam_assets_%'), 'none')
union all select 7, 'any OTHER storage policy that mentions exam-assets',
  coalesce((select string_agg(policyname, ', ') from pg_policies where schemaname = 'storage' and tablename = 'objects'
     and policyname not like 'exam_assets_%' and coalesce(qual, '') || coalesce(with_check, '') ilike '%exam-assets%'), 'none')
union all select 8, 'migration history table (SQL Editor runs are not recorded there)',
  case when to_regclass('supabase_migrations.schema_migrations') is null then 'no history table' else 'history table exists' end
union all select 9, '0047/0048 objects the pages need: exam_sessions, exam_sheet_templates, exam_sheets',
  (select string_agg(x || '=' || (to_regclass('public.' || x) is not null)::text, ', ') from (values ('exam_sessions'), ('exam_sheet_templates'), ('exam_sheets')) t(x))
union all select 10, 'written scores already started (0053) — unaffected by 0049',
  case when to_regclass('public.exam_written_gradings') is null then 'table not installed (0053 missing)'
       else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.exam_written_gradings', false, true, '')))[1]::text end
order by n;
