-- KrunameClass — READ-ONLY preflight before applying migration 0042. Only SELECT.
--   kind = 'required' → ok must be true before applying 0042
with checks(step, kind, ok, check_name, detail) as (
  select 'R1', 'required', to_regprocedure('public.hermes_complete_job(text,uuid,jsonb,jsonb)') is not null, '0038 is installed (hermes_complete_job)', null::text
  union all
  select 'R2', 'required', pg_get_functiondef('public.hermes_complete_job(text,uuid,jsonb,jsonb)'::regprocedure) not like '%0042: unknown usage is stored as NULL%', '0042 is not installed yet', null
  union all
  select 'R3', 'required', pg_get_functiondef('public.hermes_complete_job(text,uuid,jsonb,jsonb)'::regprocedure) like '%greatest(0, (v_usage ->> ''input_tokens'')::integer)%', 'the function is the 0038 version (not edited by hand)', null
  union all
  select 'I1', 'info', null, 'succeeded jobs stored with 0 prompt tokens (will become NULL = unknown)', (select count(*)::text from public.hermes_jobs where status = 'succeeded' and input_tokens = 0)
  union all
  select 'I2', 'info', null, 'jobs running now (apply when 0)', (select count(*)::text from public.hermes_jobs where status in ('queued', 'running'))
  union all
  select 'B1', 'baseline', null, 'copy; post-check P4 must equal it', format('jobs=%s tables=%s policies=%s functions=%s',
    (select count(*) from public.hermes_jobs),
    (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'p')),
    (select count(*) from pg_policies where schemaname = 'public'), (select count(*) from pg_proc where pronamespace = 'public'::regnamespace))
)
select step, kind, ok, check_name, detail from checks order by case kind when 'required' then 1 when 'info' then 2 else 3 end, step;
