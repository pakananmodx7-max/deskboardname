-- KrunameClass — READ-ONLY preflight before applying migration 0036
-- (Smart Documents Phase 4: template verification evidence).
-- Only SELECT; never fails on a missing relation.
--
--   kind = 'required' → ok must be true before applying 0036
--   kind = 'info'     → facts; read them
--   B1                → copy it; post-check P11 must equal it exactly

with counts as (
  select name,
    (xpath('/row/n/text()', query_to_xml(
       case when to_regclass(name) is null then 'select -1 as n' else format('select count(*) as n from %s', name) end,
       false, true, '')))[1]::text::bigint as n
  from (values ('public.profiles'), ('public.students'), ('public.classrooms'), ('public.assignments'),
               ('public.assignment_submissions'), ('public.smart_doc_templates'), ('public.smart_doc_template_versions'),
               ('public.smart_doc_documents'), ('public.smart_doc_staff'), ('storage.buckets')) v(name)
),
cnt(name, shown) as (select name, case when n < 0 then 'missing' else n::text end from counts),
public_tables as (
  select c.relname as tbl from pg_class c join pg_namespace s on s.oid = c.relnamespace
  where s.nspname = 'public' and c.relkind in ('r', 'p')
),
checks(step, kind, ok, check_name, detail) as (
  select 'R1', 'required',
    to_regclass('public.smart_doc_template_versions') is not null
      and to_regclass('public.smart_doc_source_files') is not null
      and to_regprocedure('public.smart_doc_version_access(uuid)') is not null
      and to_regprocedure('public.smart_doc_require_staff()') is not null
      and to_regprocedure('public.smart_doc_append_only()') is not null
      and to_regprocedure('public.smart_doc_log(text,text,uuid,uuid,jsonb)') is not null,
    'migration 0034 is installed (template versions, access helpers, append-only, audit log)', null::text
  union all
  select 'R2', 'required',
    to_regprocedure('public.smart_doc_school_role(uuid)') is not null and to_regclass('public.smart_doc_schools') is not null,
    'migration 0035 is installed (school membership decides who may sign off)', null
  union all
  select 'R3', 'required', to_regclass('public.profiles') is not null,
    'public.profiles exists (reviewer reference)', null
  union all
  select 'A1', 'required', to_regclass('public.smart_doc_template_verifications') is null,
    'the 0036 table does not exist yet', null
  union all
  select 'A2', 'required',
    to_regprocedure('public.smart_doc_record_verification(uuid,text,text,text,text,jsonb,jsonb,uuid,text)') is null
      and to_regprocedure('public.smart_doc_verification_status(uuid)') is null
      and to_regprocedure('public.smart_doc_can_review_template(uuid)') is null,
    'no 0036 function exists yet', null
  union all
  select 'A3', 'required', to_regclass('public.smart_doc_template_verification_summary') is null,
    'no 0036 view exists yet', null
  union all
  select 'A4', 'required', not exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = 'smart_doc_template_verifications'),
    'no 0036 policy yet', null
  union all
  select 'I1', 'info', null, 'Smart Documents flag (smart_doc_settings.enabled)',
    case when to_regclass('public.smart_doc_settings') is null then 'missing'
         else (xpath('/row/v/text()', query_to_xml($q$select value::text as v from public.smart_doc_settings where key = 'enabled'$q$, false, true, '')))[1]::text end
  union all
  select 'I2', 'info', null, 'template versions that could carry evidence',
    (select shown from cnt where name = 'public.smart_doc_template_versions')
  union all
  select 'B1', 'baseline', null, 'baseline counts (copy; post-check P11 must match exactly — 0036 adds no bucket)',
    format('profiles=%s students=%s classrooms=%s assignments=%s submissions=%s smart_doc_templates=%s smart_doc_template_versions=%s smart_doc_documents=%s smart_doc_staff=%s storage_buckets=%s public_tables=%s public_policies=%s',
      (select shown from cnt where name = 'public.profiles'), (select shown from cnt where name = 'public.students'),
      (select shown from cnt where name = 'public.classrooms'), (select shown from cnt where name = 'public.assignments'),
      (select shown from cnt where name = 'public.assignment_submissions'), (select shown from cnt where name = 'public.smart_doc_templates'),
      (select shown from cnt where name = 'public.smart_doc_template_versions'), (select shown from cnt where name = 'public.smart_doc_documents'),
      (select shown from cnt where name = 'public.smart_doc_staff'), (select shown from cnt where name = 'storage.buckets'),
      (select count(*) from public_tables where tbl <> 'smart_doc_template_verifications'),
      (select count(*) from pg_policies where schemaname = 'public' and tablename <> 'smart_doc_template_verifications'))
)
select step, kind, ok, check_name, detail from checks
order by case kind when 'required' then 1 when 'info' then 2 else 3 end, step;
