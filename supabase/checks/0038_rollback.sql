-- KrunameClass — ROLLBACK of migration 0038 (Secure Universal Hermes Gateway).
--
-- Removes ONLY what 0038 created: seven hermes_* tables, the hermes_*
-- functions, seven statement triggers, one row trigger, one index and the
-- three columns it added to agent_action_requests. The agent_* tables, their
-- own functions and every older object stay exactly as they were.
--
-- Rows that are lost: the job queue, worker registrations, the score change
-- log and — on requests proposed through 0038 — channel / guard.
-- Export what matters first:
--   select * from public.hermes_score_change_log;
-- Requests proposed through 0038 that are still pending are marked expired,
-- so nothing can be approved against a guard that no longer exists.

begin;

update public.agent_action_requests set status = 'expired'
 where channel <> 'legacy' and status = 'pending';

drop trigger if exists hermes_block_agent_writes on public.assignment_submissions;
drop trigger if exists hermes_block_agent_writes on public.sgs_scores;
drop trigger if exists hermes_block_agent_writes on public.sgs_score_columns;
drop trigger if exists hermes_block_agent_writes on public.assignments;
drop trigger if exists hermes_block_agent_writes on public.attendance_sessions;
drop trigger if exists hermes_block_agent_writes on public.attendance_records;
drop trigger if exists hermes_block_agent_writes on public.students;
drop trigger if exists hermes_action_requests_freeze on public.agent_action_requests;

drop function if exists public.hermes_status();
drop function if exists public.hermes_job_tool_context(text, text);
drop function if exists public.hermes_fail_job(text, uuid, text, text, boolean);
drop function if exists public.hermes_complete_job(text, uuid, jsonb, jsonb);
drop function if exists public.hermes_renew_job(text, uuid);
drop function if exists public.hermes_claim_job(text, text);
drop function if exists public.hermes_worker_heartbeat(text, text, text, text);
drop function if exists public.hermes_worker_id(text);
drop function if exists public.hermes_cancel_job(uuid);
drop function if exists public.hermes_submit_job(uuid, text, text, jsonb, text[], text, uuid);
drop function if exists public.hermes_reap_jobs();
drop function if exists public.hermes_revoke_worker(uuid);
drop function if exists public.hermes_register_worker(text, text);
drop function if exists public.hermes_finish_action(uuid, uuid, boolean, jsonb, text, text, jsonb);
drop function if exists public.hermes_reject_action(uuid);
drop function if exists public.hermes_approve_begin(uuid);
drop function if exists public.hermes_propose_action(uuid, text, jsonb, text, jsonb, jsonb, text, text, uuid, uuid);
drop function if exists public.hermes_expire_actions(uuid);
drop function if exists public.hermes_block_agent_writes();
drop function if exists public.hermes_action_requests_freeze();

drop table if exists public.hermes_job_events;
drop table if exists public.hermes_jobs;
drop table if exists public.hermes_workers;
drop table if exists public.hermes_score_change_log;
drop function if exists public.hermes_no_update();
drop table if exists public.hermes_tools;
drop table if exists public.hermes_settings;
drop function if exists public.hermes_enabled();
drop function if exists public.hermes_register_agent_session(text, uuid, timestamptz, uuid, uuid);
drop function if exists public.hermes_actor();
drop table if exists public.hermes_agent_sessions;

drop index if exists public.hermes_action_requests_job_idx;
alter table public.agent_action_requests
  drop constraint if exists hermes_action_channel_check,
  drop constraint if exists hermes_action_guard_check,
  drop column if exists channel,
  drop column if exists job_id,
  drop column if exists guard;

commit;
