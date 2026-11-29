-- KrunameClass — ROLLBACK of 0037 (agent_* baseline). FRESH DATABASES ONLY.
--
-- NEVER run this on Production: there the four agent_* tables were NOT
-- created by 0037 — they predate it and hold the Telegram connection.
-- The guard refuses to run when any of the tables holds a row.

begin;

do $$
declare
  v_rows bigint;
begin
  select (select count(*) from public.agent_connections) + (select count(*) from public.agent_link_codes)
       + (select count(*) from public.agent_action_requests) + (select count(*) from public.agent_activity_log) into v_rows;
  if v_rows > 0 then
    raise exception '0037 rollback refused: the agent_* tables hold % row(s). This is not a fresh database. Nothing was changed.', v_rows;
  end if;
  if to_regclass('public.hermes_jobs') is not null then
    raise exception '0037 rollback refused: 0038 is installed on top of it. Roll 0038 back first. Nothing was changed.';
  end if;
end;
$$;

drop table if exists public.agent_activity_log;
drop table if exists public.agent_action_requests;
drop table if exists public.agent_link_codes;
drop table if exists public.agent_connections;
drop function if exists public.agent_action_requests_freeze();
drop function if exists public.agent_authenticate(text, bigint);
drop function if exists public.agent_begin_execution(uuid, uuid, text);
drop function if exists public.agent_caller_is_teacher();
drop function if exists public.agent_create_link_code(bigint, text);
drop function if exists public.agent_create_request(uuid, uuid, text, jsonb, text, jsonb, text, integer);
drop function if exists public.agent_finish_execution(uuid, boolean, jsonb, text, text);
drop function if exists public.agent_heartbeat(uuid, text);
drop function if exists public.agent_log(uuid, uuid, uuid, text, text, boolean, text, jsonb);
drop function if exists public.agent_redeem_link_code(text, bigint, text, text);
drop function if exists public.agent_reject_request(uuid);
drop function if exists public.agent_revoke_connection(uuid);
drop function if exists public.agent_sha256_hex(text);

commit;
