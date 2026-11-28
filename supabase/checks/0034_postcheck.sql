-- KrunameClass — READ-ONLY post-check after applying migration 0034
-- (Universal Smart Document Studio, Phase 1). Only SELECT.
-- Every row P1–P10 must be ok = true. P11 must equal the pre-check H8 line
-- except app_settings (+1: enable_smart_documents) and storage_buckets
-- (+1: smart-doc-sources).

with t(name) as (values
  ('smart_doc_categories'), ('smart_doc_source_files'), ('smart_doc_templates'), ('smart_doc_template_versions'),
  ('smart_doc_field_mappings'), ('smart_doc_template_shares'), ('smart_doc_documents'), ('smart_doc_document_shares'),
  ('smart_doc_change_sets'), ('smart_doc_revisions'), ('smart_doc_audit_log'))
select 'P1' as n, 'eleven smart_doc tables exist with RLS enabled' as check_name,
  (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace and s.nspname = 'public'
   join t on t.name = c.relname where c.relrowsecurity) = 11 as ok,
  null::text as detail
union all
select 'P2', 'feature flag present and OFF',
  (select value::text from public.app_settings where key = 'enable_smart_documents') = 'false',
  (select value::text from public.app_settings where key = 'enable_smart_documents')
union all
select 'P3', 'flag off → helper reports disabled', not public.smart_doc_enabled(), null
union all
select 'P4', '27 table policies + 3 storage policies',
  (select count(*) from pg_policies where schemaname = 'public' and policyname like 'smart\_doc%') = 27
  and (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'smart\_doc%') = 3,
  format('public=%s storage=%s',
    (select count(*) from pg_policies where schemaname = 'public' and policyname like 'smart\_doc%'),
    (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'smart\_doc%'))
union all
select 'P5', 'every smart_doc policy is for authenticated only',
  not exists (select 1 from pg_policies where policyname like 'smart\_doc%' and roles <> '{authenticated}'), null
union all
select 'P6', 'anon has no table privilege on smart_doc tables',
  not exists (select 1 from information_schema.role_table_grants
              where table_schema = 'public' and table_name like 'smart\_doc\_%' and grantee = 'anon'), null
union all
select 'P7', 'anon cannot execute any smart_doc function',
  not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'smart\_doc\_%'
              and has_function_privilege('anon', p.oid, 'execute')), null
union all
select 'P8', 'authenticated cannot write documents/revisions/change sets/audit directly',
  not has_table_privilege('authenticated', 'public.smart_doc_documents', 'insert,update,delete')
  and not has_table_privilege('authenticated', 'public.smart_doc_revisions', 'insert,update,delete')
  and not has_table_privilege('authenticated', 'public.smart_doc_change_sets', 'insert,update,delete')
  and not has_table_privilege('authenticated', 'public.smart_doc_audit_log', 'insert,update,delete')
  and not has_column_privilege('authenticated', 'public.smart_doc_template_versions', 'status', 'update'),
  null
union all
select 'P9', 'smart-doc-sources bucket is private, 20 MB, docx/xlsx/pdf only',
  exists (select 1 from storage.buckets where id = 'smart-doc-sources' and not public and file_size_limit = 20971520
          and cardinality(allowed_mime_types) = 3), null
union all
select 'P10', '10 document categories seeded',
  (select count(*) from public.smart_doc_categories) = 10, null
union all
select 'P11', 'baseline counts (compare with pre-check H8)', null,
  format('profiles=%s students=%s classrooms=%s assignments=%s submissions=%s app_settings=%s storage_buckets=%s public_policies=%s',
    (select count(*) from public.profiles), (select count(*) from public.students), (select count(*) from public.classrooms),
    (select count(*) from public.assignments), (select count(*) from public.assignment_submissions),
    (select count(*) from public.app_settings), (select count(*) from storage.buckets),
    (select count(*) from pg_policies where schemaname = 'public' and policyname not like 'smart\_doc%'))
order by n;
