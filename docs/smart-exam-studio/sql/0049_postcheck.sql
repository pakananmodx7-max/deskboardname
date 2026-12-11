-- Read-only. Run AFTER 0049. Expected: 3 | 3 | 3 | 0 | 6 | true | true | true | true | true | 4 | 0
select
  (select count(*) from pg_tables where schemaname = 'public' and tablename in ('exam_written_docs','exam_written_doc_versions','exam_written_sheets')) as tables,
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname in ('exam_written_docs','exam_written_doc_versions','exam_written_sheets') and c.relrowsecurity) as rls_on,
  (select count(*) from pg_policies where schemaname = 'public' and tablename in ('exam_written_docs','exam_written_doc_versions','exam_written_sheets') and cmd = 'SELECT') as select_policies,
  (select count(*) from pg_policies where schemaname = 'public' and tablename in ('exam_written_docs','exam_written_doc_versions','exam_written_sheets') and cmd <> 'SELECT') as write_policies,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('owns_exam_written_doc','save_exam_written_doc','publish_exam_written_doc','set_exam_written_doc_status','new_exam_written_sheet_code','issue_exam_written_sheets')) as functions,
  not has_table_privilege('authenticated', 'public.exam_written_docs', 'insert, update, delete')
    and not has_table_privilege('authenticated', 'public.exam_written_doc_versions', 'insert, update, delete')
    and not has_table_privilege('authenticated', 'public.exam_written_sheets', 'insert, update, delete') as no_direct_writes,
  not has_function_privilege('anon', 'public.save_exam_written_doc(uuid,uuid,text,boolean,text,timestamptz)', 'execute')
    and not has_function_privilege('anon', 'public.publish_exam_written_doc(uuid,jsonb,jsonb,integer)', 'execute')
    and not has_function_privilege('anon', 'public.issue_exam_written_sheets(uuid,uuid,text,uuid[],uuid[],boolean)', 'execute') as not_callable_signed_out,
  not has_function_privilege('authenticated', 'public.new_exam_written_sheet_code()', 'execute') as code_generator_internal,
  (select count(*) from pg_indexes where schemaname = 'public' and indexname in ('exam_written_sheets_one_active_per_student','exam_written_sheets_one_active_generic')) = 2 as one_active_paper_rules,
  coalesce((select not public and file_size_limit = 2097152 and allowed_mime_types = array['image/jpeg','image/png'] from storage.buckets where id = 'exam-assets'), false) as private_bucket_2mb_images,
  (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'exam_assets_%') as storage_policies,
  (select count(*) from public.exam_written_sheets) as papers_so_far;
