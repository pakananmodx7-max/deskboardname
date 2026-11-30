-- KrunameClass — READ-ONLY preflight before applying migration 0041
-- (Smart Documents access list). Only SELECT.
--   kind = 'required' → ok must be true before applying 0041
--   kind = 'info'     → facts; read them (B1: copy it, post-check P6 must equal it)
with checks(step, kind, ok, check_name, detail) as (
  select 'R1', 'required', to_regclass('public.smart_doc_settings') is not null and to_regprocedure('public.smart_doc_enabled()') is not null,
    '0034 is installed (smart_doc_settings, smart_doc_enabled)', null::text
  union all
  select 'R2', 'required', to_regclass('public.smart_doc_access') is null, '0041 is not installed yet (no smart_doc_access)', null
  union all
  select 'R3', 'required', to_regclass('public.profiles') is not null, 'profiles exists', null
  union all
  select 'I1', 'info', null, 'Smart Documents switch today',
    case when to_regclass('public.smart_doc_settings') is null then 'missing'
         else (xpath('/row/v/text()', query_to_xml($q$select coalesce((select value::text from public.smart_doc_settings where key = 'enabled'), 'no row') as v$q$, false, true, '')))[1]::text end
  union all
  select 'I2', 'info', null, 'migrations 0035 / 0036 present',
    format('0035=%s 0036=%s', to_regclass('public.smart_doc_staff') is not null, to_regclass('public.smart_doc_template_verifications') is not null)
  union all
  select 'B1', 'baseline', null, 'counts before 0041',
    format('tables=%s policies=%s functions=%s',
      (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'p')),
      (select count(*) from pg_policies where schemaname = 'public'),
      (select count(*) from pg_proc where pronamespace = 'public'::regnamespace))
)
select step, kind, ok, check_name, detail from checks order by case kind when 'required' then 1 when 'info' then 2 else 3 end, step;
