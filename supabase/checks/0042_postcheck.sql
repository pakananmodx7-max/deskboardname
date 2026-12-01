-- KrunameClass — READ-ONLY check after applying migration 0042. Only SELECT.
--   kind = 'required' → ok must be true · P4 must equal B1 of the preflight exactly
with checks(step, kind, ok, check_name, detail) as (
  select 'P1', 'required', pg_get_functiondef('public.hermes_complete_job(text,uuid,jsonb,jsonb)'::regprocedure) like '%0042: unknown usage is stored as NULL%', 'hermes_complete_job stores unknown usage as NULL', null::text
  union all
  select 'P2', 'required', not has_function_privilege('anon', 'public.hermes_complete_job(text,uuid,jsonb,jsonb)', 'execute')
      and not has_function_privilege('authenticated', 'public.hermes_complete_job(text,uuid,jsonb,jsonb)', 'execute')
      and has_function_privilege('service_role', 'public.hermes_complete_job(text,uuid,jsonb,jsonb)', 'execute'),
    'the function is still callable by the service role only', null
  union all
  select 'P3', 'required', (select count(*) from public.hermes_jobs where status = 'succeeded' and input_tokens = 0) = 0, 'no succeeded job is stored with 0 prompt tokens any more', null
  union all
  select 'P4', 'baseline', null, 'must equal B1', format('jobs=%s tables=%s policies=%s functions=%s',
    (select count(*) from public.hermes_jobs),
    (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'p')),
    (select count(*) from pg_policies where schemaname = 'public'), (select count(*) from pg_proc where pronamespace = 'public'::regnamespace))
)
select step, kind, ok, check_name, detail from checks order by case kind when 'required' then 1 else 3 end, step;
