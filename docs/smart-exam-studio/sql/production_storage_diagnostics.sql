-- Smart Exam Studio — READ-ONLY storage and 0049 diagnostics (Phase 11.12 remediation audit).
-- Changes nothing: one SELECT. One row per fact, so no single true/false hides which part is missing.
with b(id, made_by, want_limit, want_types) as (values
  ('exam-scans',  '0051', 3145728, null::text[]),
  ('exam-assets', '0049', 2097152, null::text[])
)
select 10 + row_number() over (order by b.id) as n, 'bucket ' || b.id || ' (' || b.made_by || ')' as item,
  case when s.id is null then 'MISSING' else 'exists' end as found,
  coalesce(s.public::text, '-') as is_public,
  coalesce(s.file_size_limit::text, '-') as size_limit_bytes,
  coalesce(array_to_string(s.allowed_mime_types, ','), '-') as mime_types,
  (select count(*)::text from storage.objects o where o.bucket_id = b.id) as files
from b left join storage.buckets s on s.id = b.id
union all
select 20 + row_number() over (order by p.policyname), 'storage policy ' || p.policyname, p.cmd,
  array_to_string(p.roles, ','), '-',
  case when coalesce(p.qual, '') || coalesce(p.with_check, '') ilike '%exam-scans%' then 'exam-scans'
       when coalesce(p.qual, '') || coalesce(p.with_check, '') ilike '%exam-assets%' then 'exam-assets' else '?' end, '-'
from pg_policies p where p.schemaname = 'storage' and p.tablename = 'objects'
  and (coalesce(p.qual, '') || coalesce(p.with_check, '') ilike '%exam-scans%' or coalesce(p.qual, '') || coalesce(p.with_check, '') ilike '%exam-assets%')
union all
select 40 + row_number() over (order by t.name), '0049 table ' || t.name,
  case when to_regclass('public.' || t.name) is null then 'MISSING' else 'exists' end,
  coalesce((select c.relrowsecurity::text from pg_class c where c.oid = to_regclass('public.' || t.name)), '-'),
  (select count(*)::text from pg_policies p where p.schemaname = 'public' and p.tablename = t.name), '-', '-'
from (values ('exam_written_docs'), ('exam_written_doc_versions'), ('exam_written_sheets')) t(name)
union all
select 50 + row_number() over (order by f.name), '0049 function ' || f.name,
  case when exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = f.name) then 'exists' else 'MISSING' end,
  '-', '-', '-', '-'
from (values ('owns_exam_written_doc'), ('save_exam_written_doc'), ('publish_exam_written_doc'), ('set_exam_written_doc_status'),
             ('new_exam_written_sheet_code'), ('issue_exam_written_sheets')) f(name)
order by n;
