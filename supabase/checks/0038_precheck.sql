-- KrunameClass — READ-ONLY preflight before applying migration 0038
-- (Phase 6B: Secure Universal Hermes Gateway).
-- Only SELECT; never fails on a missing relation.
--
--   kind = 'required' → ok must be true before applying 0038
--   kind = 'info'     → facts; read them
--   B1                → copy it; post-check P9 must equal it exactly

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
needed(tbl) as (values ('profiles'), ('agent_action_requests'), ('agent_activity_log'), ('assignments'), ('assignment_submissions'),
                       ('attendance_sessions'), ('attendance_records'), ('students'), ('sgs_score_columns'), ('sgs_scores')),
checks(step, kind, ok, check_name, detail) as (
  select 'R1', 'required', not exists (select 1 from needed where to_regclass('public.' || tbl) is null),
    'every table 0038 builds on exists',
    (select string_agg(tbl, ', ') from needed where to_regclass('public.' || tbl) is null)
  union all
  select 'R2', 'required', to_regprocedure('public.agent_sha256_hex(text)') is not null,
    'agent_sha256_hex(text) exists (hash of a request''s arguments)', null
  union all
  select 'R3', 'required',
    (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'agent_action_requests'
       and column_name in ('id', 'teacher_id', 'tool_name', 'args', 'summary', 'preview', 'idempotency_key', 'status', 'expires_at',
                           'decided_at', 'decided_by', 'executed_at', 'finished_at', 'result', 'error_code', 'error_message')) = 16,
    'agent_action_requests has the 16 columns the approval flow uses', null
  union all
  select 'R4', 'required',
    (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'agent_activity_log'
       and column_name in ('teacher_id', 'request_id', 'event', 'tool_name', 'ok', 'error_code', 'detail')) = 7,
    'agent_activity_log has the 7 columns the audit trail uses', null
  union all
  select 'R5', 'required', coalesce((select pg_get_constraintdef(c.oid) from pg_constraint c
       where c.conrelid = to_regclass('public.agent_action_requests') and c.conname = 'agent_action_requests_status_check'), '')
       ~ 'pending.*executing.*succeeded.*failed.*rejected.*expired',
    'the request status set is pending / executing / succeeded / failed / rejected / expired', null
  union all
  select 'R6', 'required', coalesce((select pg_get_constraintdef(c.oid) from pg_constraint c
       where c.conrelid = to_regclass('public.agent_activity_log') and c.conname = 'agent_activity_log_event_check'), '')
       ~ 'propose.*approve.*reject.*execute.*denied.*rate_limited',
    'the audit events propose / approve / reject / execute / denied / rate_limited are accepted', null
  union all
  select 'A1', 'required', not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname like 'hermes\_%'),
    'no hermes_* relation exists yet', null
  union all
  select 'A2', 'required', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname like 'hermes\_%'),
    'no hermes_* function exists yet', null
  union all
  select 'A3', 'required', not exists (select 1 from information_schema.columns where table_schema = 'public'
       and table_name = 'agent_action_requests' and column_name in ('channel', 'job_id', 'guard', 'proposer_session')),
    'agent_action_requests has none of the four columns 0038 adds', null
  union all
  select 'A4', 'required', not exists (select 1 from pg_trigger t where not t.tgisinternal and t.tgname like 'hermes\_%'),
    'no hermes_* trigger exists yet', null
  union all
  select 'I1', 'info', null, 'args_hash is a generated column (0038 works either way)',
    coalesce((select (a.attgenerated <> '')::text from pg_attribute a
       where a.attrelid = to_regclass('public.agent_action_requests') and a.attname = 'args_hash'), 'column missing')
  union all
  select 'I2', 'info', null, 'requests in flight (pending or executing) — they stay with the earlier system, channel = legacy',
    coalesce((xpath('/row/n/text()', query_to_xml(
      case when to_regclass('public.agent_action_requests') is null then 'select 0 as n'
           else $q$select count(*) as n from public.agent_action_requests where status in ('pending', 'executing')$q$ end, false, true, '')))[1]::text, '0')
  union all
  select 'I3', 'info', null, 'triggers already on the seven tables that get the agent write block',
    (select string_agg(c.relname || '.' || t.tgname, ', ' order by c.relname, t.tgname) from pg_trigger t join pg_class c on c.oid = t.tgrelid
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and not t.tgisinternal
        and c.relname in ('assignment_submissions', 'sgs_scores', 'sgs_score_columns', 'assignments', 'attendance_sessions', 'attendance_records', 'students'))
  union all
  select 'I4', 'info', null, 'pg_cron / pg_net installed (0038 uses neither)',
    (select coalesce(string_agg(extname, ', '), 'none') from pg_extension where extname in ('pg_cron', 'pg_net'))
  union all
  select 'B1', 'info', null, 'row counts before (baseline)',
    (select string_agg(replace(name, 'public.', '') || '=' || shown, ' ' order by name) from cnt)
)
select step, kind, ok, check_name as "check", detail from checks order by step;
