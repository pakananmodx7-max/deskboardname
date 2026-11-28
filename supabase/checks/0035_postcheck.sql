-- KrunameClass — READ-ONLY post-check after applying migration 0035.
-- Every row with kind = 'required' must be ok = true.
-- P11 must equal the 0035 preflight B1 line except storage_buckets (+1).

with counts as (
  select name,
    (xpath('/row/n/text()', query_to_xml(
       case when to_regclass(name) is null then 'select -1 as n' else format('select count(*) as n from %s', name) end,
       false, true, '')))[1]::text::bigint as n
  from (values ('public.profiles'), ('public.students'), ('public.classrooms'), ('public.assignments'),
               ('public.assignment_submissions'), ('public.smart_doc_templates'), ('public.smart_doc_documents'),
               ('public.smart_doc_revisions'), ('storage.buckets')) v(name)
),
cnt(name, shown) as (select name, case when n < 0 then 'missing' else n::text end from counts),
public_tables as (
  select c.relname as tbl from pg_class c join pg_namespace s on s.oid = c.relnamespace
  where s.nspname = 'public' and c.relkind in ('r', 'p')
),
new_tables(tbl) as (values
  ('smart_doc_schools'), ('smart_doc_school_members'), ('smart_doc_learning_areas'), ('smart_doc_org_units'),
  ('smart_doc_staff'), ('smart_doc_staff_assignments'), ('smart_doc_staff_history'), ('smart_doc_school_signers'),
  ('smart_doc_staff_imports'), ('smart_doc_directory_audit')
),
internal(fn) as (values
  ('smart_doc_validate_staff'), ('smart_doc_directory_log'), ('smart_doc_directory_audit_trigger'),
  ('smart_doc_org_units_guard'), ('smart_doc_same_school_guard'), ('smart_doc_members_guard')
),
checks(step, kind, ok, check_name, detail) as (
  select 'P1', 'required',
    (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace and s.nspname = 'public'
     join new_tables n on n.tbl = c.relname where c.relrowsecurity) = 10,
    'ten 0035 tables exist with RLS enabled', null::text
  union all
  select 'P2', 'required',
    (select count(*) from pg_policies where schemaname = 'public' and tablename in (select tbl from new_tables)) = 26
    and (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'smart\_doc\_assets\_%') = 3,
    '26 table policies + 3 storage policies',
    format('public=%s storage=%s',
      (select count(*) from pg_policies where schemaname = 'public' and tablename in (select tbl from new_tables)),
      (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'smart\_doc\_assets\_%'))
  union all
  select 'P3', 'required',
    not exists (select 1 from pg_policies where schemaname = 'public' and tablename in (select tbl from new_tables) and roles <> '{authenticated}'),
    'every 0035 policy is for authenticated only', null
  union all
  select 'P4', 'required',
    not exists (select 1 from information_schema.role_table_grants
                where table_schema = 'public' and table_name in (select tbl from new_tables) and grantee = 'anon'),
    'anon has no privilege on 0035 tables', null
  union all
  select 'P5', 'required',
    not has_table_privilege('authenticated', 'public.smart_doc_staff', 'insert,update,delete')
    and not has_table_privilege('authenticated', 'public.smart_doc_staff_history', 'insert,update,delete')
    and not has_table_privilege('authenticated', 'public.smart_doc_staff_imports', 'insert,update,delete')
    and not has_table_privilege('authenticated', 'public.smart_doc_directory_audit', 'insert,update,delete')
    and not has_table_privilege('authenticated', 'public.smart_doc_schools', 'insert,delete'),
    'staff, history, imports and audit are written only through RPCs; schools cannot be created/deleted by clients', null
  union all
  select 'P6', 'required',
    not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'smart\_doc\_%'
                and has_function_privilege('anon', p.oid, 'execute'))
    and not exists (select 1 from pg_proc p join internal i on i.fn = p.proname
                    where p.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')),
    'anon cannot execute any smart_doc function; internal 0035 functions not callable by authenticated', null
  union all
  select 'P7', 'required',
    not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'smart\_doc\_%' and p.prosecdef
                and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')),
    'every SECURITY DEFINER smart_doc function pins search_path', null
  union all
  select 'P8', 'required',
    exists (select 1 from storage.buckets where id = 'smart-doc-assets' and not public and file_size_limit = 2097152 and cardinality(allowed_mime_types) = 3),
    'smart-doc-assets bucket is private, 2 MB, png/jpeg/webp', null
  union all
  select 'P9', 'required',
    (select count(*) from public.smart_doc_schools) = 1
    and exists (select 1 from public.smart_doc_schools where name = 'โรงเรียนสักงามวิทยา')
    and (select count(*) from public.smart_doc_org_units) = 4
    and (select count(*) from public.smart_doc_learning_areas) = 8
    and (select count(*) from public.smart_doc_staff) = 1
    and exists (select 1 from public.smart_doc_school_signers g join public.smart_doc_staff s on s.id = g.staff_id
                where g.role = 'director' and g.is_default and s.first_name = 'สุริยา' and s.last_name = 'ปราณี')
    and (select count(*) from public.smart_doc_staff_history) = 1,
    'defaults: 1 school, 4 divisions, 8 learning areas, director นายสุริยา ปราณี as default signer', null
  union all
  select 'P10', 'required',
    cardinality(public.smart_doc_validate_staff('{"firstName":"ก","lastName":"ข"}')) = 0
    and cardinality(public.smart_doc_validate_staff('{"firstName":"ก"}')) = 1
    and cardinality(public.smart_doc_validate_staff('{"firstName":"ก","lastName":"ข","staffType":"contract_teacher","civilGrade":2}')) = 1
    and cardinality(public.smart_doc_validate_staff('{"firstName":"ก","lastName":"ข","hack":1}')) = 1,
    'server-side staff validation works', null
  union all
  select 'P12', 'required',
    not exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
                where not t.tgisinternal and (t.tgname like 'smart\_doc%' or t.tgname like 'set\_smart\_doc%') and c.relname not like 'smart\_doc\_%'),
    'no trigger of this module on an existing table', null
  union all
  select 'P13', 'required', (select value::text from public.smart_doc_settings where key = 'enabled') = 'false',
    'Smart Documents flag is still OFF', null
  union all
  select 'I1', 'info', null, 'school members (add yourself as school_admin after this check — see runbook)',
    (select count(*)::text from public.smart_doc_school_members)
  union all
  select 'P11', 'baseline', null, 'baseline counts (must equal 0035 preflight B1 except storage_buckets +1)',
    format('profiles=%s students=%s classrooms=%s assignments=%s submissions=%s smart_doc_templates=%s smart_doc_documents=%s smart_doc_revisions=%s storage_buckets=%s public_tables=%s public_policies=%s',
      (select shown from cnt where name = 'public.profiles'), (select shown from cnt where name = 'public.students'),
      (select shown from cnt where name = 'public.classrooms'), (select shown from cnt where name = 'public.assignments'),
      (select shown from cnt where name = 'public.assignment_submissions'), (select shown from cnt where name = 'public.smart_doc_templates'),
      (select shown from cnt where name = 'public.smart_doc_documents'), (select shown from cnt where name = 'public.smart_doc_revisions'),
      (select shown from cnt where name = 'storage.buckets'),
      (select count(*) from public_tables where tbl not in (select tbl from new_tables)),
      (select count(*) from pg_policies where schemaname = 'public' and tablename not in (select tbl from new_tables)))
)
select step, kind, ok, check_name, detail from checks
order by case kind when 'required' then 1 when 'info' then 2 else 3 end, length(step), step;
