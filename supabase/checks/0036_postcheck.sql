-- KrunameClass — READ-ONLY post-check after applying migration 0036.
-- Only SELECT and read-only function calls; changes nothing.
--
--   kind = 'required' → every row must be ok = true
--   P11               → must equal B1 from the preflight EXACTLY (0036 adds no bucket)

with public_tables as (
  select c.relname as tbl from pg_class c join pg_namespace s on s.oid = c.relnamespace
  where s.nspname = 'public' and c.relkind in ('r', 'p')
),
counts as (
  select name,
    (xpath('/row/n/text()', query_to_xml(
       case when to_regclass(name) is null then 'select -1 as n' else format('select count(*) as n from %s', name) end,
       false, true, '')))[1]::text::bigint as n
  from (values ('public.profiles'), ('public.students'), ('public.classrooms'), ('public.assignments'),
               ('public.assignment_submissions'), ('public.smart_doc_templates'), ('public.smart_doc_template_versions'),
               ('public.smart_doc_documents'), ('public.smart_doc_staff'), ('storage.buckets')) v(name)
),
cnt(name, shown) as (select name, case when n < 0 then 'missing' else n::text end from counts),
cols as (
  select string_agg(column_name, ',' order by column_name) as names
  from information_schema.columns
  where table_schema = 'public' and table_name = 'smart_doc_template_verifications'
),
checks(step, kind, ok, check_name, detail) as (
  select 'P1', 'required',
    to_regclass('public.smart_doc_template_verifications') is not null
      and (select relrowsecurity from pg_class where oid = 'public.smart_doc_template_verifications'::regclass),
    'the evidence table exists with RLS enabled', null::text
  union all
  select 'P2', 'required',
    (select names from cols) like '%capability%' and (select names from cols) like '%renderer%'
      and (select names from cols) like '%fonts%' and (select names from cols) like '%reviewer_id%'
      and (select names from cols) like '%reviewed_at%' and (select names from cols) like '%evidence%'
      and (select names from cols) like '%version_id%',
    'records version, capability, renderer, fonts, reviewer, date and evidence', (select names from cols)
  union all
  select 'P3', 'required',
    (select count(*) from pg_policies where schemaname = 'public' and tablename = 'smart_doc_template_verifications') = 1
      and not exists (
        select 1 from pg_policies
        where schemaname = 'public' and tablename = 'smart_doc_template_verifications' and cmd <> 'SELECT'),
    'exactly one policy, read-only: writes go only through the RPC', null
  union all
  select 'P4', 'required',
    not has_table_privilege('authenticated', 'public.smart_doc_template_verifications', 'INSERT')
      and not has_table_privilege('authenticated', 'public.smart_doc_template_verifications', 'UPDATE')
      and not has_table_privilege('authenticated', 'public.smart_doc_template_verifications', 'DELETE')
      and has_table_privilege('authenticated', 'public.smart_doc_template_verifications', 'SELECT'),
    'clients may read but not write the table directly', null
  union all
  select 'P5', 'required',
    not has_table_privilege('anon', 'public.smart_doc_template_verifications', 'SELECT')
      and not has_table_privilege('anon', 'public.smart_doc_template_verifications', 'INSERT'),
    'anon has no access', null
  union all
  select 'P6', 'required',
    exists (select 1 from pg_trigger where tgrelid = 'public.smart_doc_template_verifications'::regclass
              and tgname = 'smart_doc_verifications_append_only' and not tgisinternal),
    'evidence is append-only (no update, no delete)', null
  union all
  select 'P7', 'required',
    to_regprocedure('public.smart_doc_record_verification(uuid,text,text,text,text,jsonb,jsonb,uuid,text)') is not null
      and to_regprocedure('public.smart_doc_verification_status(uuid)') is not null
      and to_regprocedure('public.smart_doc_can_review_template(uuid)') is not null
      and to_regclass('public.smart_doc_template_verification_summary') is not null,
    'the three functions and the summary view exist', null
  union all
  select 'P8', 'required',
    (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('smart_doc_record_verification', 'smart_doc_verification_status', 'smart_doc_can_review_template')
       and (p.proconfig is null or not exists (select 1 from unnest(p.proconfig) c where c like 'search\_path=%'))) = 0,
    'every 0036 function pins search_path', null
  union all
  select 'P10', 'required',
    not exists (
      select 1 from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      where not t.tgisinternal and n.nspname in ('public', 'storage', 'auth')
        and c.relname <> 'smart_doc_template_verifications'
        and t.tgname like 'smart\_doc\_verifications%'),
    'no 0036 trigger on any other table', null
  union all
  select 'P14', 'required',
    (select count(*) from pg_constraint
     where conrelid = 'public.smart_doc_template_verifications'::regclass
       and conname in ('smart_doc_verifications_reviewer_required', 'smart_doc_verifications_renderer_required')) = 2,
    'a human sign-off names its reviewer; a render comparison names its renderer', null
  union all
  select 'P12', 'required',
    (select count(*) from public.smart_doc_template_verifications) = 0,
    'no evidence row was seeded (nothing is pre-verified)', null
  union all
  select 'P13', 'required',
    coalesce((select (value #>> '{}') = 'false' or value::text = 'false' from public.smart_doc_settings where key = 'enabled'), false),
    'the Smart Documents flag is still off', null
  union all
  select 'P11', 'baseline', null, 'counts after 0036 (must equal B1 exactly)',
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
