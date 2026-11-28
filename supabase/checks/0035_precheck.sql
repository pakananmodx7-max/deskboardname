-- KrunameClass — READ-ONLY preflight before applying migration 0035
-- (Smart Documents Phase 2: school profile, organization structure, staff
-- directory). Only SELECT; never fails on a missing relation.
--
--   kind = 'required' → ok must be true before applying 0035
--   kind = 'info'     → facts; read them
--   B1                → copy it; post-check P11 must equal it except storage_buckets (+1)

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
checks(step, kind, ok, check_name, detail) as (
  select 'R1', 'required',
    to_regclass('public.smart_doc_settings') is not null and to_regclass('public.smart_doc_documents') is not null
      and to_regprocedure('public.smart_doc_is_staff()') is not null
      and to_regprocedure('public.smart_doc_require_staff()') is not null
      and to_regprocedure('public.smart_doc_append_only()') is not null,
    'migration 0034 is installed (smart_doc_settings, smart_doc_is_staff, smart_doc_append_only)', null::text
  union all
  select 'R2', 'required', to_regclass('public.profiles') is not null and to_regprocedure('public.set_updated_at()') is not null,
    'public.profiles and public.set_updated_at() exist', null
  union all
  select 'R3', 'required',
    to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null
      and to_regprocedure('storage.foldername(text)') is not null,
    'Supabase Storage tables and storage.foldername() exist', null
  union all
  select 'A1', 'required', not exists (select 1 from public_tables p join new_tables n on n.tbl = p.tbl),
    'none of the 0035 tables exists yet', (select string_agg(p.tbl, ', ') from public_tables p join new_tables n on n.tbl = p.tbl)
  union all
  select 'A2', 'required',
    to_regprocedure('public.smart_doc_save_staff(uuid,uuid,jsonb,date,text)') is null
      and to_regprocedure('public.smart_doc_school_role(uuid)') is null,
    'no 0035 function exists yet', null
  union all
  select 'A3', 'required',
    to_regclass('storage.buckets') is null
      or (xpath('/row/n/text()', query_to_xml($q$select count(*) as n from storage.buckets where id = 'smart-doc-assets'$q$, false, true, '')))[1]::text = '0',
    'no smart-doc-assets bucket yet', null
  union all
  select 'A4', 'required', not exists (select 1 from pg_policies where policyname like 'smart\_doc\_assets\_%'
                                         or (schemaname = 'public' and tablename in (select tbl from new_tables))),
    'no 0035 policy yet', null
  union all
  select 'I1', 'info', null, 'Smart Documents flag (smart_doc_settings.enabled)',
    case when to_regclass('public.smart_doc_settings') is null then 'missing'
         else (xpath('/row/v/text()', query_to_xml($q$select value::text as v from public.smart_doc_settings where key = 'enabled'$q$, false, true, '')))[1]::text end
  union all
  select 'B1', 'baseline', null, 'baseline counts (copy; post-check P11 must match except storage_buckets +1)',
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
order by case kind when 'required' then 1 when 'info' then 2 else 3 end, step;
