-- ==================================================
-- Agent tables inventory — READ-ONLY (Phase 6A audit)
-- ==================================================
--
-- Purpose: Production has four tables that were NOT created by this
-- repository (seen by 0034_precheck.sql on 2026-11-28, row I2):
--   agent_connections, agent_link_codes, agent_action_requests, agent_activity_log
-- Phase 6 must reuse them where they fit instead of building a second
-- mechanism — but their columns, policies and the functions around them
-- are unknown from the repository. This script lists their SHAPE only.
--
-- THIS SCRIPT DOES NOT MODIFY ANYTHING. Every statement is a SELECT against
-- catalog views. It never reads a row of the tables themselves: no link
-- code, no token, no message, no user id is printed — only names, types,
-- policy text, function names and row COUNTS.
--
-- How to run: Supabase Dashboard → SQL Editor → paste → Run. It is ONE query
-- (the SQL Editor shows only the last result of a script), giving one grid:
-- section · object · detail. Send back that grid ("Download CSV"). Nothing here is secret, but
-- check section E before sharing: a function body is printed only when it
-- mentions one of the tables, and should not contain a credential.

with t as (
  select c.oid, c.relname
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'agent\_%' escape '\'
)
-- A. which tables exist, RLS on/off, estimated rows
select 'A table' as section, c.relname::text as object,
       jsonb_build_object('rls_enabled', c.relrowsecurity, 'rls_forced', c.relforcerowsecurity, 'estimated_rows', c.reltuples::bigint, 'comment', obj_description(c.oid)) as detail
from pg_class c join t on t.oid = c.oid
union all
-- B. columns
select 'B column', col.table_name || '.' || col.column_name,
       jsonb_build_object('position', col.ordinal_position, 'type', col.data_type, 'udt', col.udt_name, 'nullable', col.is_nullable, 'default', col.column_default)
from information_schema.columns col join t on t.relname = col.table_name
where col.table_schema = 'public'
union all
-- C. constraints (keys, checks, references to other tables)
select 'C constraint', t.relname || '.' || con.conname, jsonb_build_object('type', con.contype, 'definition', pg_get_constraintdef(con.oid))
from pg_constraint con join t on t.oid = con.conrelid
union all
-- D. RLS policies (who may read / write what)
select 'D policy', pol.tablename || '.' || pol.policyname,
       jsonb_build_object('cmd', pol.cmd, 'roles', pol.roles, 'using', pol.qual, 'with_check', pol.with_check)
from pg_policies pol join t on t.relname = pol.tablename
where pol.schemaname = 'public'
union all
-- E. functions that mention the tables (RPCs the Telegram/Hermes side may call)
select 'E function', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
       jsonb_build_object('security_definer', p.prosecdef, 'language', l.lanname, 'definition', pg_get_functiondef(p.oid))
from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_language l on l.oid = p.prolang
where n.nspname = 'public' and p.prokind = 'f'
  and (p.proname like 'agent\_%' escape '\' or pg_get_functiondef(p.oid) ~ 'agent_(connections|link_codes|action_requests|activity_log)')
union all
-- F. triggers on the tables
select 'F trigger', trg.event_object_table || '.' || trg.trigger_name,
       jsonb_build_object('timing', trg.action_timing, 'event', trg.event_manipulation, 'statement', trg.action_statement)
from information_schema.triggers trg join t on t.relname = trg.event_object_table
where trg.event_object_schema = 'public'
union all
-- G. indexes
select 'G index', idx.tablename || '.' || idx.indexname, jsonb_build_object('definition', idx.indexdef)
from pg_indexes idx join t on t.relname = idx.tablename
where idx.schemaname = 'public'
union all
-- H. table privileges of the API roles
select 'H grant', g.table_name || ' → ' || g.grantee, jsonb_build_object('privileges', string_agg(g.privilege_type, ', ' order by g.privilege_type))
from information_schema.role_table_grants g join t on t.relname = g.table_name
where g.table_schema = 'public' and g.grantee in ('anon', 'authenticated', 'service_role')
group by g.table_name, g.grantee
union all
-- I. Realtime publication membership (does the web app already get changes pushed?)
select 'I realtime', pub.tablename, jsonb_build_object('publication', pub.pubname)
from pg_publication_tables pub join t on t.relname = pub.tablename
where pub.schemaname = 'public'
union all
-- J. extensions relevant to Phase 6 (scheduling / outbound HTTP / vault) — shows what exists; Phase 6 adds none without approval
select 'J extension', e.extname::text, jsonb_build_object('version', e.extversion)
from pg_extension e where e.extname in ('pg_cron', 'pg_net', 'http', 'supabase_vault')
order by 1, 2;
