-- KrunameClass — READ-ONLY post-check after applying migration 0038.
-- Only SELECT. Every 'required' row must be ok = true.
-- P9 must equal the B1 line of the precheck exactly (no existing row changed).

with counts as (
  select name,
    (xpath('/row/n/text()', query_to_xml(
       case when to_regclass(name) is null then 'select -1 as n' else format('select count(*) as n from %s', name) end,
       false, true, '')))[1]::text::bigint as n
  from (values ('public.profiles'), ('public.students'), ('public.classrooms'), ('public.assignments'),
               ('public.assignment_submissions'), ('public.attendance_records'), ('public.sgs_scores'),
               ('public.notifications'), ('public.agent_connections'), ('public.agent_action_requests'),
               ('public.agent_activity_log')) v(name)
),
cnt(name, shown) as (select name, case when n < 0 then 'missing' else n::text end from counts),
new_tables(tbl) as (values ('hermes_settings'), ('hermes_tools'), ('hermes_workers'), ('hermes_jobs'), ('hermes_job_events'), ('hermes_score_change_log'), ('hermes_agent_sessions')),
blocked(tbl) as (values ('assignment_submissions'), ('sgs_scores'), ('sgs_score_columns'), ('assignments'), ('attendance_sessions'), ('attendance_records'), ('students')),
api_fns(fn) as (values ('hermes_actor'), ('hermes_enabled'), ('hermes_status'), ('hermes_approve_begin'), ('hermes_reject_action'), ('hermes_cancel_job')),
checks(step, kind, ok, check_name, detail) as (
  select 'P1', 'required', not exists (select 1 from new_tables where to_regclass('public.' || tbl) is null),
    'the seven hermes_* tables exist', (select string_agg(tbl, ', ') from new_tables where to_regclass('public.' || tbl) is null)
  union all
  select 'P2', 'required', not exists (select 1 from new_tables n join pg_class c on c.oid = to_regclass('public.' || n.tbl) where not c.relrowsecurity),
    'row level security is on for every hermes_* table', null
  union all
  select 'P3', 'required',
    (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'agent_action_requests'
       and column_name in ('channel', 'job_id', 'guard')) = 3,
    'agent_action_requests has channel, job_id, guard', null
  union all
  select 'P4', 'required', not exists (select 1 from blocked b where not exists (
       select 1 from pg_trigger t where t.tgrelid = to_regclass('public.' || b.tbl) and t.tgname = 'hermes_block_agent_writes')),
    'the agent write block is on all seven tables', null
  union all
  select 'P5', 'required',
    coalesce((xpath('/row/v/text()', query_to_xml('select (not enabled and not web_jobs_enabled)::text as v from public.hermes_settings', false, true, '')))[1]::text, 'false') = 'true',
    'the kill switch is OFF (enabled = false, web_jobs_enabled = false)', null
  union all
  select 'P6', 'required',
    coalesce((xpath('/row/v/text()', query_to_xml($q$select (count(*) filter (where access = 'write' and enabled) = 0 and count(*) = 12)::text as v from public.hermes_tools$q$, false, true, '')))[1]::text, 'false') = 'true',
    'twelve tools are listed and every write tool is OFF', null
  union all
  select 'P7', 'required', not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname like 'hermes\_%' and has_function_privilege('anon', p.oid, 'execute')),
    'anon can execute no hermes_* function', null
  union all
  select 'P8', 'required', not exists (
      select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname like 'hermes\_%' and has_function_privilege('authenticated', p.oid, 'execute')
         and p.proname not in (select fn from api_fns)),
    'a signed-in user can execute only: hermes_actor, hermes_enabled, hermes_status, hermes_approve_begin, hermes_reject_action, hermes_cancel_job',
    (select string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname like 'hermes\_%' and has_function_privilege('authenticated', p.oid, 'execute')
         and p.proname not in (select fn from api_fns))
  union all
  select 'P9', 'info', null, 'row counts after (must equal precheck B1)',
    (select string_agg(replace(name, 'public.', '') || '=' || shown, ' ' order by name) from cnt)
  union all
  select 'P10', 'required', not has_table_privilege('authenticated', 'public.hermes_workers', 'select')
      and not has_table_privilege('authenticated', 'public.hermes_settings', 'select')
      and not has_table_privilege('authenticated', 'public.hermes_agent_sessions', 'select')
      and not has_column_privilege('authenticated', 'public.hermes_jobs', 'tool_token_hash', 'select')
      and not has_table_privilege('authenticated', 'public.hermes_jobs', 'insert')
      and not has_table_privilege('authenticated', 'public.agent_action_requests', 'update'),
    'a signed-in user cannot read workers, settings, agent sessions or a tool token hash, and cannot write jobs or requests', null
  union all
  select 'P11', 'info', null,
    'pg_cron / pg_net installed (0038 uses neither and creates no scheduled job)', (select coalesce(string_agg(extname, ', '), 'none') from pg_extension where extname in ('pg_cron', 'pg_net'))
)
select step, kind, ok, check_name as "check", detail from checks order by step;
