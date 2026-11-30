-- KrunameClass — READ-ONLY check after applying migration 0041. Only SELECT.
--   kind = 'required' → ok must be true
--   P6: tables = B1 + 1 · policies = B1 · functions = B1
with checks(step, kind, ok, check_name, detail) as (
  select 'P1', 'required', to_regclass('public.smart_doc_access') is not null, 'smart_doc_access exists', null::text
  union all
  select 'P2', 'required', (select relrowsecurity from pg_class where oid = 'public.smart_doc_access'::regclass)
      and (select count(*) from pg_policies where schemaname = 'public' and tablename = 'smart_doc_access') = 0,
    'the list has Row Level Security and no policy (not reachable through the API)', null
  union all
  select 'P3', 'required', not has_table_privilege('authenticated', 'public.smart_doc_access', 'select') and not has_table_privilege('anon', 'public.smart_doc_access', 'select'),
    'anon / authenticated cannot read the list', null
  union all
  select 'P4', 'required', (select value::text from public.smart_doc_settings where key = 'restricted') = 'true', 'restricted = true (owner-only mode)', null
  union all
  select 'P5', 'required', pg_get_functiondef('public.smart_doc_enabled()'::regprocedure) like '%smart_doc_access%', 'smart_doc_enabled() consults the access list', null
  union all
  select 'I1', 'info', null, 'accounts on the list (0 right after the migration)', (select count(*)::text from public.smart_doc_access)
  union all
  select 'P6', 'baseline', null, 'counts after 0041 (tables = B1 + 1; policies and functions = B1)',
    format('tables=%s policies=%s functions=%s',
      (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'p')),
      (select count(*) from pg_policies where schemaname = 'public'),
      (select count(*) from pg_proc where pronamespace = 'public'::regnamespace))
)
select step, kind, ok, check_name, detail from checks order by case kind when 'required' then 1 when 'info' then 2 else 3 end, step;
