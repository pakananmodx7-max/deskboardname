-- KrunameClass — READ-ONLY post-check after applying migration 0034
-- (Universal Smart Document Studio, Phase 1). Only SELECT; no error if some
-- pre-existing table is absent on this database.
--
-- Every row with kind = 'required' must be ok = true.
-- P11 must equal the preflight B1 line except storage_buckets (+1).

with counts as (
  select name,
    (xpath('/row/n/text()', query_to_xml(
       case when to_regclass(name) is null then 'select -1 as n' else format('select count(*) as n from %s', name) end,
       false, true, '')))[1]::text::bigint as n
  from (values ('public.profiles'), ('public.students'), ('public.classrooms'), ('public.assignments'),
               ('public.assignment_submissions'), ('public.workspace_tasks'), ('storage.buckets')) v(name)
),
cnt(name, shown) as (select name, case when n < 0 then 'missing' else n::text end from counts),
public_tables as (
  select c.relname as tbl from pg_class c join pg_namespace s on s.oid = c.relnamespace
  where s.nspname = 'public' and c.relkind in ('r', 'p')
),
smart(name) as (values
  ('smart_doc_settings'), ('smart_doc_categories'), ('smart_doc_source_files'), ('smart_doc_templates'),
  ('smart_doc_template_versions'), ('smart_doc_field_mappings'), ('smart_doc_template_shares'), ('smart_doc_documents'),
  ('smart_doc_document_shares'), ('smart_doc_change_sets'), ('smart_doc_revisions'), ('smart_doc_audit_log')
),
checks(step, kind, ok, check_name, detail) as (
  select 'P1', 'required',
    (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace and s.nspname = 'public'
     join smart on smart.name = c.relname where c.relrowsecurity) = 12,
    'twelve smart_doc tables exist with RLS enabled', null::text
  union all
  select 'P2', 'required', (select value::text from public.smart_doc_settings where key = 'enabled') = 'false',
    'feature flag smart_doc_settings.enabled exists and is OFF', (select value::text from public.smart_doc_settings where key = 'enabled')
  union all
  select 'P3', 'required', not public.smart_doc_enabled(), 'flag off → smart_doc_enabled() is false', null
  union all
  select 'P4', 'required',
    (select count(*) from pg_policies where schemaname = 'public' and policyname like 'smart\_doc%') = 27
    and (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'smart\_doc%') = 3,
    '27 table policies + 3 storage policies',
    format('public=%s storage=%s',
      (select count(*) from pg_policies where schemaname = 'public' and policyname like 'smart\_doc%'),
      (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'smart\_doc%'))
  union all
  select 'P5', 'required', not exists (select 1 from pg_policies where policyname like 'smart\_doc%' and roles <> '{authenticated}'),
    'every smart_doc policy is for authenticated only', null
  union all
  select 'P6', 'required',
    not exists (select 1 from information_schema.role_table_grants
                where table_schema = 'public' and table_name like 'smart\_doc\_%' and grantee = 'anon'),
    'anon has no table privilege on smart_doc tables', null
  union all
  select 'P7', 'required',
    not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'smart\_doc\_%'
                and has_function_privilege('anon', p.oid, 'execute')),
    'anon cannot execute any smart_doc function', null
  union all
  select 'P8', 'required',
    not has_table_privilege('authenticated', 'public.smart_doc_documents', 'insert,update,delete')
    and not has_table_privilege('authenticated', 'public.smart_doc_revisions', 'insert,update,delete')
    and not has_table_privilege('authenticated', 'public.smart_doc_change_sets', 'insert,update,delete')
    and not has_table_privilege('authenticated', 'public.smart_doc_audit_log', 'insert,update,delete')
    and not has_table_privilege('authenticated', 'public.smart_doc_settings', 'select,insert,update,delete')
    and not has_column_privilege('authenticated', 'public.smart_doc_template_versions', 'status', 'update'),
    'authenticated cannot write documents/revisions/change sets/audit or touch settings directly', null
  union all
  select 'P9', 'required',
    exists (select 1 from storage.buckets where id = 'smart-doc-sources' and not public and file_size_limit = 20971520
            and cardinality(allowed_mime_types) = 3),
    'smart-doc-sources bucket is private, 20 MB, docx/xlsx/pdf only', null
  union all
  select 'P10', 'required', (select count(*) from public.smart_doc_categories) = 10, '10 document categories seeded', null
  union all
  select 'P12', 'required',
    not exists (
      select 1 from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.proname in ('smart_doc_log', 'smart_doc_require_staff', 'smart_doc_audit_trigger', 'smart_doc_templates_guard',
                          'smart_doc_versions_guard', 'smart_doc_field_mappings_guard', 'smart_doc_shares_guard', 'smart_doc_append_only',
                          'smart_doc_is_iso_date', 'smart_doc_validate_node', 'smart_doc_validate_data', 'smart_doc_validate_schema',
                          'smart_doc_assert_valid_data')
        and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))),
    'internal functions (log, triggers, validators) not callable by anon/authenticated', null
  union all
  select 'P13', 'required',
    not exists (
      select 1 from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname like 'smart\_doc\_%' and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')),
    'every SECURITY DEFINER smart_doc function pins search_path',
    (select count(*)::text || ' definer functions' from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'smart\_doc\_%' and p.prosecdef)
  union all
  select 'P14', 'required',
    cardinality(public.smart_doc_validate_data('{"type":"object","required":["t"],"properties":{"t":{"type":"string"},"y":{"type":"integer"}}}', '{"y":"x"}', false)) = 1
    and cardinality(public.smart_doc_validate_data('{"type":"object","properties":{"t":{"type":"string"}}}', '{"extra":1}', false)) = 1
    and cardinality(public.smart_doc_validate_data('{"type":"object","required":["t"],"properties":{"t":{"type":"string"}}}', '{}', false)) = 0
    and cardinality(public.smart_doc_validate_data('{"type":"object","required":["t"],"properties":{"t":{"type":"string"}}}', '{}', true)) = 1,
    'server-side validation rejects bad data and accepts a valid draft', null
  union all
  select 'P15', 'required',
    not exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
                where not t.tgisinternal and t.tgname like 'smart\_doc%' and c.relname not like 'smart\_doc\_%')
    and not exists (select 1 from pg_policies where policyname like 'smart\_doc%' and schemaname = 'public' and tablename not like 'smart\_doc\_%')
    and not exists (select 1 from pg_policies where policyname like 'smart\_doc%' and schemaname = 'storage' and tablename <> 'objects')
    and not exists (select 1 from pg_policies where policyname like 'smart\_doc%' and schemaname not in ('public', 'storage')),
    'no trigger or policy of this module on an existing table (except the 3 bucket policies on storage.objects)', null
  union all
  select 'P16', 'required',
    not has_sequence_privilege('authenticated', 'public.smart_doc_audit_log_id_seq', 'usage')
    and not has_sequence_privilege('anon', 'public.smart_doc_audit_log_id_seq', 'usage'),
    'audit-log sequence not usable by anon/authenticated', null
  union all
  select 'P11', 'baseline', null, 'baseline counts (must equal preflight B1 except storage_buckets +1)',
    format('profiles=%s students=%s classrooms=%s assignments=%s submissions=%s workspace_tasks=%s storage_buckets=%s public_tables=%s public_policies=%s',
      (select shown from cnt where name = 'public.profiles'), (select shown from cnt where name = 'public.students'),
      (select shown from cnt where name = 'public.classrooms'), (select shown from cnt where name = 'public.assignments'),
      (select shown from cnt where name = 'public.assignment_submissions'), (select shown from cnt where name = 'public.workspace_tasks'),
      (select shown from cnt where name = 'storage.buckets'),
      (select count(*) from public_tables where tbl not like 'smart\_doc\_%'),
      (select count(*) from pg_policies where schemaname = 'public' and policyname not like 'smart\_doc%'))
)
select step, kind, ok, check_name, detail
from checks
order by case kind when 'required' then 1 else 2 end, length(step), step;
