-- ==================================================
-- Phase 6B follow-up — READ-ONLY
-- ==================================================
--
-- The two Phase 6A inventories (run on Production 2026-11-29) left a few
-- facts open. This script answers them. It is ONE query (the SQL Editor
-- shows only the last result of a script): section · object · detail.
--
-- THIS SCRIPT DOES NOT MODIFY ANYTHING. Catalog views, plus COUNTS and the
-- LATEST timestamp of the four agent_* tables. It prints no token, no link
-- code, no label, no Telegram id, no user id, no message and no argument of
-- any request — only how many rows there are, of which kind, and when the
-- last one was written.
--
-- How to run: Supabase Dashboard → SQL Editor → paste → Run → Download CSV.
--
-- What each section answers
--   M  which migrations are installed (one marker object per migration);
--      M0036 answers "is 0036 installed?" — the Phase 6A inventory could not
--   X  the three details of the agent_* objects the baseline (0037) inferred:
--      X1 is args_hash a generated column, X2 is the log id an identity
--      column, X3 who may EXECUTE each agent_* function
--   U  whether the agent_* tables are in use: row counts, last activity,
--      events and tools seen (decides whether the bridge that runs today
--      uses them at all)
--   S  scheduling: pg_cron / pg_net presence (Phase 6 adds neither)
--   G  whether the Phase 6B objects exist yet (they should not)

with marker(step, label, present) as (
  values
    ('M0012', 'student calendar + in-app notifications (student_calendar_entries)', to_regclass('public.student_calendar_entries') is not null),
    ('M0012b', 'students.avatar_path', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'students' and column_name = 'avatar_path')),
    ('M0018', 'Google Drive connections (google_oauth_connections)', to_regclass('public.google_oauth_connections') is not null),
    ('M0027', 'SGS score origin (sgs_scores.calculated_score)', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sgs_scores' and column_name = 'calculated_score')),
    ('M0028', 'app_settings', to_regclass('public.app_settings') is not null),
    ('M0029', 'notifications', to_regclass('public.notifications') is not null),
    ('M0030', 'student QR identities (student_qr_identities)', to_regclass('public.student_qr_identities') is not null),
    ('M0032', 'classroom archive (classroom_lifecycle_events)', to_regclass('public.classroom_lifecycle_events') is not null),
    ('M0033', 'teacher workspace (workspace_tasks)', to_regclass('public.workspace_tasks') is not null),
    ('M0034', 'Smart Documents core (smart_doc_documents)', to_regclass('public.smart_doc_documents') is not null),
    ('M0035', 'staff directory (smart_doc_staff)', to_regclass('public.smart_doc_staff') is not null),
    ('M0036', 'template verification evidence (smart_doc_template_verifications)', to_regclass('public.smart_doc_template_verifications') is not null),
    ('M0037', 'agent_* tables (baseline; Production had them before 0037 existed)', to_regclass('public.agent_action_requests') is not null),
    ('M0038', 'Hermes gateway (hermes_jobs)', to_regclass('public.hermes_jobs') is not null)
)
select 'M migration' as section, step || ' ' || label as object, jsonb_build_object('installed', present) as detail from marker

union all
-- X1. is args_hash generated, and from what
select 'X1 generated column', 'agent_action_requests.args_hash',
  jsonb_build_object('generated', a.attgenerated <> '', 'expression', pg_get_expr(d.adbin, d.adrelid))
from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
where a.attrelid = to_regclass('public.agent_action_requests') and a.attname = 'args_hash'

union all
-- X2. is the log id an identity column ('a' = always, 'd' = by default, '' = no)
select 'X2 identity column', 'agent_activity_log.id',
  jsonb_build_object('identity', a.attidentity, 'default', pg_get_expr(d.adbin, d.adrelid))
from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
where a.attrelid = to_regclass('public.agent_activity_log') and a.attname = 'id'

union all
-- X3. who may call each agent_* function through the API
select 'X3 function privilege', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
  jsonb_build_object(
    'anon', has_function_privilege('anon', p.oid, 'execute'),
    'authenticated', has_function_privilege('authenticated', p.oid, 'execute'),
    'service_role', has_function_privilege('service_role', p.oid, 'execute'),
    'owner', pg_get_userbyid(p.proowner))
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'agent\_%'

union all
-- U. use of the tables — counts and latest timestamps only
select 'U usage', 'agent_connections', jsonb_build_object(
  'rows', count(*), 'active', count(*) filter (where status = 'active'), 'revoked', count(*) filter (where status = 'revoked'),
  'last_created', max(created_at), 'last_used', max(last_used_at), 'last_heartbeat', max(last_heartbeat_at),
  'bridge_versions', coalesce(jsonb_agg(distinct bridge_version) filter (where bridge_version is not null), '[]'::jsonb))
from public.agent_connections
union all
select 'U usage', 'agent_link_codes', jsonb_build_object('rows', count(*), 'used', count(*) filter (where used_at is not null), 'last_created', max(created_at))
from public.agent_link_codes
union all
select 'U usage', 'agent_action_requests', jsonb_build_object('rows', count(*), 'last_created', max(created_at),
  'by_status', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) as n from public.agent_action_requests group by status) s), '{}'::jsonb),
  'by_tool', coalesce((select jsonb_object_agg(tool_name, n) from (select tool_name, count(*) as n from public.agent_action_requests group by tool_name) t), '{}'::jsonb))
from public.agent_action_requests
union all
select 'U usage', 'agent_activity_log', jsonb_build_object('rows', count(*), 'first', min(created_at), 'last', max(created_at),
  'by_event', coalesce((select jsonb_object_agg(event, n) from (select event, count(*) as n from public.agent_activity_log group by event) e), '{}'::jsonb),
  'by_tool', coalesce((select jsonb_object_agg(coalesce(tool_name, '(none)'), n) from (select tool_name, count(*) as n from public.agent_activity_log group by tool_name) t), '{}'::jsonb))
from public.agent_activity_log

union all
-- S. scheduling and outbound HTTP from the database
select 'S scheduling', x.name, jsonb_build_object('installed', exists (select 1 from pg_extension e where e.extname = x.name),
  'job_table', to_regclass(x.job_table) is not null)
from (values ('pg_cron', 'cron.job'), ('pg_net', 'net.http_request_queue')) x(name, job_table)

union all
-- G. Phase 6B objects (expected: none before 0038 is applied)
select 'G gateway object', c.relname::text, jsonb_build_object('kind', c.relkind, 'rls_enabled', c.relrowsecurity)
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname like 'hermes\_%' and c.relkind in ('r', 'v')

order by 1, 2;
