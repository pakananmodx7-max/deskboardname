-- Undo 0039_agent_atomic_bulk_writes.sql. Removes only what 0039 added.
-- After this, hermes-agent refuses the three bulk tools (atomic_write_unavailable);
-- it never falls back to writing row by row.
begin;
drop function if exists public.agent_apply_attendance_bulk(uuid);
drop function if exists public.agent_apply_scores_bulk(uuid);
drop function if exists public.agent_apply_submission_status_bulk(uuid);
drop function if exists public.agent_apply_submission_rows(public.agent_action_requests, boolean);
drop function if exists public.agent_bulk_updates(jsonb, text[]);
drop function if exists public.agent_expected_revision(jsonb, text);
drop function if exists public.agent_claim_for_apply(uuid, text);
alter table public.agent_action_requests drop column if exists applied_at;
commit;
