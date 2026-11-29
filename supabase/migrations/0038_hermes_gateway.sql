-- KrunameClass / Class N — Phase 6B: Secure Universal Hermes Gateway
--
-- STATUS: PREPARED, NOT APPLIED. The owner runs it in the SQL Editor after
-- review: 0038_precheck.sql → this file → 0038_postcheck.sql.
-- Undo: 0038_rollback.sql. Runbook: docs/smart-documents/phase6/PHASE_6B_RUNBOOK.md
--
-- Requires the four agent_* tables (Production has them; a fresh database
-- gets them from 0037) and the tables of 0001–0033.
--
-- WHAT IT ADDS (every new object is prefixed hermes_)
--   1. Kill switch and per-tool switches     hermes_settings, hermes_tools
--      Agent sessions                        hermes_agent_sessions, hermes_actor()
--   2. Server-side approval                  3 columns + 1 trigger on
--      agent_action_requests, hermes_propose_action / hermes_approve_begin /
--      hermes_finish_action / hermes_reject_action
--   3. Grade protection                      hermes_score_change_log and a
--      statement trigger that refuses every write by an agent session on the
--      score, assignment, attendance and student tables
--   4. Job queue for the web assistant       hermes_jobs, hermes_job_events,
--      hermes_workers and the lease functions a worker reaches only through
--      the hermes-gateway Edge Function
--
-- WHAT IT CHANGES IN EXISTING OBJECTS — and nothing else:
--   • agent_action_requests: + channel, job_id, guard
--     (existing rows get channel = 'legacy'; no existing column, constraint,
--     policy, function or trigger of the agent_* tables is altered)
--   • 7 tables get ONE statement-level trigger each (hermes_block_agent_writes).
--     It does nothing unless the session is an AGENT session: one the gateway
--     opened for an agent credential and registered in hermes_agent_sessions
--     (or, where the project still signs with a shared secret, one carrying
--     the claim hermes_actor = 'agent'). A teacher's own session never is.
--
-- WHO IS AN AGENT is decided by the credential that was presented, checked
-- on the server against a stored hash — never by a request header such as
-- Origin, which any HTTP client can set (ADR-0030).
--
-- Everything ships OFF: hermes_settings.enabled = false and every write tool
-- disabled. While it is off, a proposal, an approval, a job and a worker
-- claim are all refused. Turning it on is the owner's decision, by SQL.
--
-- No cron job, no scheduled task, no notification: expired leases, timeouts
-- and expired approvals are swept lazily when a worker or a user next calls.

begin;

do $$
declare
  v_missing text[] := '{}';
  v_name text;
begin
  if to_regclass('public.hermes_jobs') is not null or to_regclass('public.hermes_settings') is not null then
    raise exception '0038 is already applied (hermes_* tables exist). Nothing was changed.';
  end if;
  foreach v_name in array array['profiles', 'agent_action_requests', 'agent_activity_log', 'assignments', 'assignment_submissions',
                                'attendance_sessions', 'attendance_records', 'students', 'sgs_score_columns', 'sgs_scores'] loop
    if to_regclass('public.' || v_name) is null then v_missing := v_missing || ('public.' || v_name); end if;
  end loop;
  if to_regprocedure('public.agent_sha256_hex(text)') is null then v_missing := v_missing || 'public.agent_sha256_hex(text)'::text; end if;
  if cardinality(v_missing) > 0 then
    raise exception '0038 cannot be applied; missing: %. Nothing was changed.', array_to_string(v_missing, ', ');
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'agent_action_requests'
              and column_name in ('channel', 'job_id', 'guard')) then
    raise exception '0038 cannot be applied; agent_action_requests already has one of channel / job_id / guard. Nothing was changed.';
  end if;
end;
$$;

-- ==================================================
-- 1. Switches
-- ==================================================

create table public.hermes_settings (
  id boolean primary key default true check (id),
  -- master kill switch: off = no proposal, no approval, no job, no worker claim
  enabled boolean not null default false,
  -- the queue behind the web assistant (Phase 6C); needs enabled as well
  web_jobs_enabled boolean not null default false,
  max_jobs_per_hour integer not null default 30 check (max_jobs_per_hour between 1 and 600),
  max_active_jobs integer not null default 3 check (max_active_jobs between 1 and 20),
  max_pending_actions integer not null default 20 check (max_pending_actions between 1 and 200),
  action_ttl_minutes integer not null default 30 check (action_ttl_minutes between 1 and 1440),
  job_timeout_seconds integer not null default 180 check (job_timeout_seconds between 30 and 900),
  lease_seconds integer not null default 60 check (lease_seconds between 15 and 300),
  queue_ttl_seconds integer not null default 600 check (queue_ttl_seconds between 60 and 86400),
  max_attempts integer not null default 2 check (max_attempts between 1 and 5),
  max_tool_calls integer not null default 24 check (max_tool_calls between 1 and 200),
  updated_at timestamptz not null default now()
);
insert into public.hermes_settings default values;
alter table public.hermes_settings enable row level security;

create table public.hermes_tools (
  name text primary key check (name ~ '^[a-z][a-z_]{2,59}$'),
  access text not null check (access in ('read', 'write')),
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.hermes_tools enable row level security;

-- The twelve tools of the deployed registry. Reads are on (they were always
-- available and run under the caller's own RLS). Writes are OFF until the
-- owner turns each one on.
insert into public.hermes_tools (name, access, enabled) values
  ('list_classrooms', 'read', true),
  ('list_assignments', 'read', true),
  ('get_missing_submissions', 'read', true),
  ('get_classroom_summary', 'read', true),
  ('get_student_summary', 'read', true),
  ('get_classroom_submission_summary', 'read', true),
  ('create_assignment', 'write', false),
  ('copy_assignment_to_classrooms', 'write', false),
  ('mark_attendance_bulk', 'write', false),
  ('mark_submission_status', 'write', false),
  ('mark_submission_status_bulk', 'write', false),
  ('set_assignment_scores_bulk', 'write', false);

-- Sessions the gateway opened FOR AN AGENT. A tool call made with an agent
-- credential (a connection token, or a job's tool token) runs under a real,
-- short-lived session of the user the credential belongs to, so Row Level
-- Security applies exactly as for that user. The gateway records the id of
-- that session here BEFORE it uses it; from then on the database knows the
-- session is an agent's — whatever key the project signs its tokens with,
-- and without any custom claim.
create table public.hermes_agent_sessions (
  session_id text primary key check (char_length(session_id) between 8 and 80),
  user_id uuid not null references public.profiles (id) on delete cascade,
  job_id uuid,
  connection_id uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index hermes_agent_sessions_expiry_idx on public.hermes_agent_sessions (expires_at);
alter table public.hermes_agent_sessions enable row level security;

-- 'agent' for a registered agent session (or the claim hermes_actor = 'agent',
-- which only a holder of the project's signing secret could mint); 'user'
-- otherwise. A registered session stays an agent session for its whole life.
create function public.hermes_actor()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when coalesce(auth.jwt() ->> 'hermes_actor', '') = 'agent' then 'agent'
    when nullif(auth.jwt() ->> 'session_id', '') is not null
         and exists (select 1 from public.hermes_agent_sessions s where s.session_id = auth.jwt() ->> 'session_id') then 'agent'
    else 'user'
  end
$$;

create function public.hermes_register_agent_session(
  p_session_id text,
  p_user_id uuid,
  p_expires_at timestamptz,
  p_job_id uuid default null,
  p_connection_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- lazy sweep (no cron): rows are kept a day past their token's expiry
  delete from public.hermes_agent_sessions where expires_at < now() - interval '1 day';
  insert into public.hermes_agent_sessions (session_id, user_id, expires_at, job_id, connection_id)
  values (p_session_id, p_user_id, p_expires_at, p_job_id, p_connection_id)
  on conflict (session_id) do nothing;
end;
$$;

create function public.hermes_enabled()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select enabled from public.hermes_settings where id), false)
$$;

-- ==================================================
-- 2. Server-side approval, on the existing agent_action_requests
-- ==================================================

alter table public.agent_action_requests
  add column channel text not null default 'legacy',
  add column job_id uuid,
  add column guard jsonb not null default '{}'::jsonb,
  add constraint hermes_action_channel_check check (channel in ('legacy', 'agent', 'job')),
  add constraint hermes_action_guard_check check (jsonb_typeof(guard) = 'object' and octet_length(guard::text) <= 16384);

create index hermes_action_requests_job_idx on public.agent_action_requests (job_id) where job_id is not null;

-- What the teacher is shown (summary, preview) and what the approval is
-- checked against (guard, expiry, who proposed) cannot change after the
-- proposal. Rows of the earlier system (channel = 'legacy') are left alone.
create function public.hermes_action_requests_freeze()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.channel is distinct from old.channel or new.job_id is distinct from old.job_id
     or new.guard is distinct from old.guard then
    raise exception 'the origin of an agent request cannot be changed' using errcode = '42501';
  end if;
  if old.channel <> 'legacy' and (new.summary is distinct from old.summary or new.preview is distinct from old.preview
     or new.expires_at is distinct from old.expires_at or new.connection_id is distinct from old.connection_id) then
    raise exception 'an agent request cannot be changed after it was proposed' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger hermes_action_requests_freeze
  before update on public.agent_action_requests
  for each row execute function public.hermes_action_requests_freeze();

-- Sweeps one teacher's requests: pending past its expiry → expired; an
-- approval that began but never reported back within 10 minutes → failed.
create function public.hermes_expire_actions(p_teacher_id uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.agent_action_requests
     set status = 'expired'
   where teacher_id = p_teacher_id and channel <> 'legacy' and status = 'pending' and expires_at <= now();
  update public.agent_action_requests
     set status = 'failed', finished_at = now(), error_code = 'execution_abandoned'
   where teacher_id = p_teacher_id and channel <> 'legacy' and status = 'executing' and executed_at <= now() - interval '10 minutes';
$$;

-- A write tool called by an agent ends HERE — a pending row, never a write.
-- Called only by the Edge Functions (service_role) after they verified the
-- agent's credential; summary, preview and guard are computed by server code
-- from the arguments, never taken from the agent. The credential is checked
-- AGAIN here: a proposal must name the active connection ('agent') or the
-- running job ('job') it came through, and that must belong to the teacher.
create function public.hermes_propose_action(
  p_teacher_id uuid,
  p_tool text,
  p_args jsonb,
  p_summary text,
  p_preview jsonb,
  p_guard jsonb,
  p_idempotency_key text,
  p_channel text,
  p_job_id uuid default null,
  p_connection_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_set public.hermes_settings;
  v_tool public.hermes_tools;
  v_row public.agent_action_requests;
  v_hash text;
  v_key text;
begin
  select * into v_set from public.hermes_settings where id;
  if not coalesce(v_set.enabled, false) then
    return jsonb_build_object('ok', false, 'code', 'hermes_disabled');
  end if;
  if p_channel is null or p_channel not in ('agent', 'job') then
    return jsonb_build_object('ok', false, 'code', 'invalid_channel');
  end if;
  if p_idempotency_key is null or p_idempotency_key !~ '^[a-f0-9]{16,64}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_idempotency_key');
  end if;
  if p_args is null or jsonb_typeof(p_args) <> 'object' or octet_length(p_args::text) > 65536
     or octet_length(coalesce(p_preview, '{}'::jsonb)::text) > 65536 or octet_length(coalesce(p_guard, '{}'::jsonb)::text) > 16384 then
    return jsonb_build_object('ok', false, 'code', 'too_large');
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_teacher_id and p.role = 'teacher') then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  select * into v_tool from public.hermes_tools where name = p_tool;
  if not found or v_tool.access <> 'write' then
    return jsonb_build_object('ok', false, 'code', 'unknown_tool');
  end if;
  if not v_tool.enabled then
    insert into public.agent_activity_log (teacher_id, event, tool_name, ok, error_code, detail)
    values (p_teacher_id, 'denied', p_tool, false, 'tool_disabled', jsonb_build_object('channel', p_channel));
    return jsonb_build_object('ok', false, 'code', 'tool_disabled');
  end if;
  if p_channel = 'job' and not exists (
       select 1 from public.hermes_jobs j
        where j.id = p_job_id and j.user_id = p_teacher_id and j.status = 'running' and p_tool = any (j.allowed_tools)) then
    insert into public.agent_activity_log (teacher_id, event, tool_name, ok, error_code, detail)
    values (p_teacher_id, 'denied', p_tool, false, 'job_scope', jsonb_build_object('channel', p_channel, 'job_id', p_job_id));
    return jsonb_build_object('ok', false, 'code', 'job_scope');
  end if;
  if p_channel = 'agent' and not exists (
       select 1 from public.agent_connections c
        where c.id = p_connection_id and c.teacher_id = p_teacher_id and c.status = 'active' and c.expires_at > now()) then
    insert into public.agent_activity_log (teacher_id, event, tool_name, ok, error_code, detail)
    values (p_teacher_id, 'denied', p_tool, false, 'connection_scope', jsonb_build_object('channel', p_channel));
    return jsonb_build_object('ok', false, 'code', 'connection_scope');
  end if;

  perform public.hermes_expire_actions(p_teacher_id);
  v_hash := public.agent_sha256_hex(p_args::text);

  -- the same proposal again while the first is still pending → the same row
  select * into v_row from public.agent_action_requests r
   where r.teacher_id = p_teacher_id and r.status = 'pending' and r.expires_at > now()
     and (r.idempotency_key = p_idempotency_key or r.idempotency_key like p_idempotency_key || '.%')
   order by r.created_at desc limit 1;
  if found then
    if v_row.tool_name <> p_tool or public.agent_sha256_hex(v_row.args::text) <> v_hash then
      return jsonb_build_object('ok', false, 'code', 'idempotency_conflict');
    end if;
    return jsonb_build_object('ok', true, 'duplicate', true, 'request', jsonb_build_object(
      'id', v_row.id, 'status', v_row.status, 'expires_at', v_row.expires_at, 'summary', v_row.summary));
  end if;

  if (select count(*) from public.agent_action_requests r
       where r.teacher_id = p_teacher_id and r.status = 'pending' and r.expires_at > now()) >= v_set.max_pending_actions then
    insert into public.agent_activity_log (teacher_id, event, tool_name, ok, error_code)
    values (p_teacher_id, 'rate_limited', p_tool, false, 'too_many_pending');
    return jsonb_build_object('ok', false, 'code', 'too_many_pending');
  end if;

  -- the key is unique per teacher for ever; a repeat of an already decided
  -- proposal is a new request and gets a suffixed key
  v_key := p_idempotency_key;
  if exists (select 1 from public.agent_action_requests r where r.teacher_id = p_teacher_id and r.idempotency_key = v_key) then
    v_key := p_idempotency_key || '.' || (floor(extract(epoch from clock_timestamp()) * 1000))::bigint::text;
  end if;

  insert into public.agent_action_requests
    (teacher_id, connection_id, tool_name, args, summary, preview, idempotency_key, expires_at, channel, job_id, guard)
  values
    (p_teacher_id, case when p_channel = 'agent' then p_connection_id end, p_tool, p_args,
     left(coalesce(nullif(btrim(p_summary), ''), p_tool), 2000), coalesce(p_preview, '{}'::jsonb), v_key,
     now() + make_interval(mins => v_set.action_ttl_minutes), p_channel, p_job_id, coalesce(p_guard, '{}'::jsonb))
  returning * into v_row;

  insert into public.agent_activity_log (teacher_id, connection_id, request_id, event, tool_name, ok, detail)
  values (p_teacher_id, v_row.connection_id, v_row.id, 'propose', p_tool, true, jsonb_build_object('channel', p_channel, 'job_id', p_job_id));

  return jsonb_build_object('ok', true, 'duplicate', false, 'request', jsonb_build_object(
    'id', v_row.id, 'status', v_row.status, 'expires_at', v_row.expires_at, 'summary', v_row.summary));
end;
$$;

-- The approval. Runs as the signed-in teacher (auth.uid()), so the database
-- itself decides who approves — not a parameter. Moves pending → executing
-- exactly once (row lock) and hands back the frozen arguments. Refused for an
-- agent session, for another teacher, when expired, when off, and when the
-- connection the proposal came through was revoked in the meantime.
create function public.hermes_approve_begin(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.agent_action_requests;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;
  if public.hermes_actor() = 'agent' then
    insert into public.agent_activity_log (teacher_id, request_id, event, ok, error_code)
    values (v_uid, null, 'denied', false, 'agent_cannot_approve');
    return jsonb_build_object('ok', false, 'code', 'agent_forbidden');
  end if;
  if not public.hermes_enabled() then
    return jsonb_build_object('ok', false, 'code', 'hermes_disabled');
  end if;

  select * into v_row from public.agent_action_requests where id = p_request_id and teacher_id = v_uid for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_row.channel = 'legacy' then
    return jsonb_build_object('ok', false, 'code', 'not_supported');
  end if;
  if v_row.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'not_pending', 'status', v_row.status);
  end if;
  if v_row.expires_at <= now() then
    update public.agent_action_requests set status = 'expired' where id = p_request_id;
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid and p.role = 'teacher') then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if not exists (select 1 from public.hermes_tools t where t.name = v_row.tool_name and t.access = 'write' and t.enabled) then
    return jsonb_build_object('ok', false, 'code', 'tool_disabled');
  end if;
  if v_row.connection_id is not null and not exists (
       select 1 from public.agent_connections c where c.id = v_row.connection_id and c.status = 'active') then
    update public.agent_action_requests set status = 'rejected', decided_at = now(), error_code = 'connection_revoked' where id = p_request_id;
    return jsonb_build_object('ok', false, 'code', 'connection_revoked');
  end if;

  update public.agent_action_requests
     set status = 'executing', decided_at = now(), decided_by = v_uid, executed_at = now()
   where id = p_request_id;
  insert into public.agent_activity_log (teacher_id, request_id, event, tool_name, ok, detail)
  values (v_uid, p_request_id, 'approve', v_row.tool_name, true, jsonb_build_object('channel', v_row.channel));

  return jsonb_build_object('ok', true, 'request_id', v_row.id, 'tool_name', v_row.tool_name, 'args', v_row.args,
    'guard', v_row.guard, 'args_hash', public.agent_sha256_hex(v_row.args::text), 'channel', v_row.channel, 'job_id', v_row.job_id);
end;
$$;

create function public.hermes_reject_action(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.agent_action_requests;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;
  if public.hermes_actor() = 'agent' then
    return jsonb_build_object('ok', false, 'code', 'agent_forbidden');
  end if;
  select * into v_row from public.agent_action_requests where id = p_request_id and teacher_id = v_uid for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_row.channel = 'legacy' then
    return jsonb_build_object('ok', false, 'code', 'not_supported');
  end if;
  if v_row.status <> 'pending' then
    return jsonb_build_object('ok', true, 'status', v_row.status);
  end if;
  if v_row.expires_at <= now() then
    update public.agent_action_requests set status = 'expired' where id = p_request_id;
    return jsonb_build_object('ok', true, 'status', 'expired');
  end if;
  update public.agent_action_requests set status = 'rejected', decided_at = now(), decided_by = v_uid where id = p_request_id;
  insert into public.agent_activity_log (teacher_id, request_id, event, tool_name, ok)
  values (v_uid, p_request_id, 'reject', v_row.tool_name, true);
  return jsonb_build_object('ok', true, 'status', 'rejected');
end;
$$;

-- ==================================================
-- 3. Grade protection
-- ==================================================

-- Every score a request changed: before and after, who approved, when.
-- Hermes first (decision D6); the channel column is where other entry points
-- join later.
create table public.hermes_score_change_log (
  id bigint generated always as identity primary key,
  request_id uuid,
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  assignment_id uuid not null,
  student_id uuid not null,
  old_score numeric,
  new_score numeric,
  old_status text,
  new_status text,
  channel text not null default 'hermes' check (channel in ('hermes')),
  created_at timestamptz not null default now()
);
create index hermes_score_change_log_teacher_idx on public.hermes_score_change_log (teacher_id, created_at desc);
create index hermes_score_change_log_cell_idx on public.hermes_score_change_log (assignment_id, student_id, created_at desc);
alter table public.hermes_score_change_log enable row level security;
create policy hermes_score_change_log_select_own on public.hermes_score_change_log
  for select using (teacher_id = auth.uid());

create function public.hermes_no_update()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end;
$$;

create trigger hermes_score_change_log_no_update
  before update on public.hermes_score_change_log
  for each row execute function public.hermes_no_update();

-- Reports the outcome of an approved request, once. Called only by the Edge
-- Function that ran it under the approving teacher's own session.
create function public.hermes_finish_action(
  p_request_id uuid,
  p_teacher_id uuid,
  p_ok boolean,
  p_result jsonb,
  p_error_code text default null,
  p_error_message text default null,
  p_score_changes jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.agent_action_requests;
begin
  select * into v_row from public.agent_action_requests where id = p_request_id and teacher_id = p_teacher_id for update;
  if not found or v_row.status <> 'executing' or v_row.channel = 'legacy' then
    return jsonb_build_object('ok', false, 'code', 'not_executing');
  end if;
  update public.agent_action_requests
     set status = case when p_ok then 'succeeded' else 'failed' end,
         finished_at = now(),
         result = case when p_result is null or octet_length(p_result::text) > 65536 then null else p_result end,
         error_code = left(p_error_code, 60),
         error_message = left(p_error_message, 500)
   where id = p_request_id;

  if p_score_changes is not null and jsonb_typeof(p_score_changes) = 'array' then
    insert into public.hermes_score_change_log (request_id, teacher_id, assignment_id, student_id, old_score, new_score, old_status, new_status)
    select p_request_id, p_teacher_id, (c ->> 'assignmentId')::uuid, (c ->> 'studentId')::uuid,
           (c ->> 'oldScore')::numeric, (c ->> 'newScore')::numeric, left(c ->> 'oldStatus', 40), left(c ->> 'newStatus', 40)
      from jsonb_array_elements(p_score_changes) c
     where c ? 'assignmentId' and c ? 'studentId';
  end if;

  insert into public.agent_activity_log (teacher_id, request_id, event, tool_name, ok, error_code)
  values (p_teacher_id, p_request_id, 'execute', v_row.tool_name, p_ok, left(p_error_code, 60));
  return jsonb_build_object('ok', true, 'status', case when p_ok then 'succeeded' else 'failed' end);
end;
$$;

-- Defence in depth. A job's tool calls run under a short-lived JWT the
-- gateway mints for the job's own user with hermes_actor = 'agent'. RLS
-- already limits it to that user's rows; this trigger makes it read-only on
-- the tables that hold grades, work, attendance and the roster, whatever
-- path the write takes (table API or an RPC that writes for the caller).
create function public.hermes_block_agent_writes()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if public.hermes_actor() = 'agent' then
    raise exception 'an agent session cannot write to %: propose the change and let the teacher approve it', tg_table_name
      using errcode = '42501';
  end if;
  return null;
end;
$$;

create trigger hermes_block_agent_writes before insert or update or delete on public.assignment_submissions
  for each statement execute function public.hermes_block_agent_writes();
create trigger hermes_block_agent_writes before insert or update or delete on public.sgs_scores
  for each statement execute function public.hermes_block_agent_writes();
create trigger hermes_block_agent_writes before insert or update or delete on public.sgs_score_columns
  for each statement execute function public.hermes_block_agent_writes();
create trigger hermes_block_agent_writes before insert or update or delete on public.assignments
  for each statement execute function public.hermes_block_agent_writes();
create trigger hermes_block_agent_writes before insert or update or delete on public.attendance_sessions
  for each statement execute function public.hermes_block_agent_writes();
create trigger hermes_block_agent_writes before insert or update or delete on public.attendance_records
  for each statement execute function public.hermes_block_agent_writes();
create trigger hermes_block_agent_writes before insert or update or delete on public.students
  for each statement execute function public.hermes_block_agent_writes();

-- ==================================================
-- 4. Job queue for the web assistant
-- ==================================================

-- A worker is the small program next to the Hermes runtime. It holds ONE
-- secret, generated on its own machine; only the SHA-256 of it is stored
-- here. It reaches nothing but the hermes-gateway Edge Function.
create table public.hermes_workers (
  id uuid primary key default gen_random_uuid(),
  label text not null check (char_length(btrim(label)) between 1 and 60),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'active' check (status in ('active', 'revoked')),
  platform text check (platform is null or char_length(platform) <= 40),
  version text check (version is null or char_length(version) <= 40),
  adapter text check (adapter is null or char_length(adapter) <= 40),
  created_at timestamptz not null default now(),
  last_heartbeat_at timestamptz,
  revoked_at timestamptz
);
alter table public.hermes_workers enable row level security;

create table public.hermes_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid not null default gen_random_uuid(),
  kind text not null check (kind ~ '^[a-z][a-z_.]{2,39}$'),
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled', 'expired')),
  prompt text not null check (char_length(prompt) between 1 and 8000),
  context jsonb not null default '{}'::jsonb check (jsonb_typeof(context) = 'object' and octet_length(context::text) <= 8192),
  allowed_tools text[] not null default '{}' check (cardinality(allowed_tools) <= 80),
  idempotency_key text not null check (idempotency_key ~ '^[a-f0-9]{16,64}$'),
  attempt integer not null default 0 check (attempt >= 0),
  max_attempts integer not null default 2 check (max_attempts between 1 and 5),
  not_before timestamptz not null default now(),
  worker_id uuid references public.hermes_workers (id) on delete set null,
  lease_expires_at timestamptz,
  deadline_at timestamptz,
  cancel_requested_at timestamptz,
  tool_token_hash text check (tool_token_hash is null or tool_token_hash ~ '^[0-9a-f]{64}$'),
  tool_calls integer not null default 0 check (tool_calls >= 0),
  max_tool_calls integer not null default 24 check (max_tool_calls between 1 and 200),
  result jsonb check (result is null or octet_length(result::text) <= 65536),
  error_code text check (error_code is null or char_length(error_code) <= 60),
  error_message text check (error_message is null or char_length(error_message) <= 500),
  model text check (model is null or char_length(model) <= 120),
  provider text check (provider is null or char_length(provider) <= 60),
  input_tokens integer check (input_tokens is null or input_tokens >= 0),
  output_tokens integer check (output_tokens is null or output_tokens >= 0),
  duration_ms integer check (duration_ms is null or duration_ms >= 0),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  constraint hermes_jobs_user_idempotency_key unique (user_id, idempotency_key)
);
create index hermes_jobs_queue_idx on public.hermes_jobs (not_before, created_at) where status = 'queued';
create index hermes_jobs_running_idx on public.hermes_jobs (lease_expires_at) where status = 'running';
create index hermes_jobs_user_idx on public.hermes_jobs (user_id, created_at desc);
create unique index hermes_jobs_tool_token_idx on public.hermes_jobs (tool_token_hash) where tool_token_hash is not null;
alter table public.hermes_jobs enable row level security;
create policy hermes_jobs_select_own on public.hermes_jobs for select using (user_id = auth.uid());

create table public.hermes_job_events (
  id bigint generated always as identity primary key,
  job_id uuid references public.hermes_jobs (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete cascade,
  worker_id uuid,
  event text not null check (event in ('submit', 'claim', 'tool', 'complete', 'fail', 'retry', 'cancel_request', 'cancel',
                                       'timeout', 'lease_expired', 'expire', 'denied', 'worker_register', 'worker_revoke')),
  detail jsonb not null default '{}'::jsonb check (octet_length(detail::text) <= 2048),
  created_at timestamptz not null default now()
);
create index hermes_job_events_job_idx on public.hermes_job_events (job_id, created_at);
create index hermes_job_events_user_idx on public.hermes_job_events (user_id, created_at desc);
alter table public.hermes_job_events enable row level security;
create policy hermes_job_events_select_own on public.hermes_job_events for select using (user_id = auth.uid());

create trigger hermes_job_events_no_update
  before update on public.hermes_job_events
  for each row execute function public.hermes_no_update();

-- Registers a worker. The owner runs this in the SQL Editor with the hash
-- the worker printed on its own machine (the secret never leaves it).
create function public.hermes_register_worker(p_label text, p_token_hash text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  insert into public.hermes_workers (label, token_hash) values (btrim(p_label), p_token_hash) returning id into v_id;
  insert into public.hermes_job_events (worker_id, event) values (v_id, 'worker_register');
  return v_id;
end;
$$;

-- Revoking stops the worker at its next call and frees whatever it holds.
create function public.hermes_revoke_worker(p_worker_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_found boolean;
begin
  update public.hermes_workers set status = 'revoked', revoked_at = now()
   where id = p_worker_id and status = 'active' returning true into v_found;
  if coalesce(v_found, false) then
    update public.hermes_jobs set lease_expires_at = now(), tool_token_hash = null
     where worker_id = p_worker_id and status = 'running';
    insert into public.hermes_job_events (worker_id, event) values (p_worker_id, 'worker_revoke');
  end if;
  return coalesce(v_found, false);
end;
$$;

-- Lazy sweep (no cron): timeouts, lost leases, cancelled-while-running and
-- jobs nobody picked up. Runs whenever a worker claims or a user submits.
create function public.hermes_reap_jobs()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_set public.hermes_settings;
  v_n integer := 0;
  v_c integer;
begin
  select * into v_set from public.hermes_settings where id;

  with done as (
    update public.hermes_jobs set status = 'cancelled', finished_at = now(), tool_token_hash = null, lease_expires_at = null
     where status = 'running' and cancel_requested_at is not null and lease_expires_at <= now()
    returning id, user_id, worker_id)
  insert into public.hermes_job_events (job_id, user_id, worker_id, event) select id, user_id, worker_id, 'cancel' from done;
  get diagnostics v_c = row_count; v_n := v_n + v_c;

  with done as (
    update public.hermes_jobs set status = 'failed', finished_at = now(), error_code = 'timeout', tool_token_hash = null, lease_expires_at = null
     where status = 'running' and deadline_at <= now()
    returning id, user_id, worker_id)
  insert into public.hermes_job_events (job_id, user_id, worker_id, event) select id, user_id, worker_id, 'timeout' from done;
  get diagnostics v_c = row_count; v_n := v_n + v_c;

  with done as (
    update public.hermes_jobs set status = 'queued', worker_id = null, lease_expires_at = null, deadline_at = null, tool_token_hash = null, not_before = now()
     where status = 'running' and lease_expires_at <= now() and attempt < max_attempts
    returning id, user_id)
  insert into public.hermes_job_events (job_id, user_id, event, detail) select id, user_id, 'lease_expired', '{"requeued": true}'::jsonb from done;
  get diagnostics v_c = row_count; v_n := v_n + v_c;

  with done as (
    update public.hermes_jobs set status = 'failed', finished_at = now(), error_code = 'worker_lost', tool_token_hash = null, lease_expires_at = null
     where status = 'running' and lease_expires_at <= now() and attempt >= max_attempts
    returning id, user_id, worker_id)
  insert into public.hermes_job_events (job_id, user_id, worker_id, event, detail) select id, user_id, worker_id, 'lease_expired', '{"requeued": false}'::jsonb from done;
  get diagnostics v_c = row_count; v_n := v_n + v_c;

  with done as (
    update public.hermes_jobs set status = 'expired', finished_at = now(), error_code = 'no_worker'
     where status = 'queued' and created_at <= now() - make_interval(secs => coalesce(v_set.queue_ttl_seconds, 600))
    returning id, user_id)
  insert into public.hermes_job_events (job_id, user_id, event) select id, user_id, 'expire' from done;
  get diagnostics v_c = row_count; v_n := v_n + v_c;

  return v_n;
end;
$$;

-- A user's request joins the queue. Called by hermes-gateway (service_role)
-- after it verified the session and computed the allowed tools for the kind
-- of work from the Tool Registry; tools that are switched off are dropped.
create function public.hermes_submit_job(
  p_user_id uuid,
  p_kind text,
  p_prompt text,
  p_context jsonb,
  p_allowed_tools text[],
  p_idempotency_key text,
  p_conversation_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_set public.hermes_settings;
  v_job public.hermes_jobs;
  v_tools text[];
begin
  select * into v_set from public.hermes_settings where id;
  if not coalesce(v_set.enabled, false) or not coalesce(v_set.web_jobs_enabled, false) then
    return jsonb_build_object('ok', false, 'code', 'hermes_disabled');
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_user_id and p.role = 'teacher') then
    return jsonb_build_object('ok', false, 'code', 'forbidden');
  end if;
  if p_idempotency_key is null or p_idempotency_key !~ '^[a-f0-9]{16,64}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_idempotency_key');
  end if;
  if p_prompt is null or char_length(btrim(p_prompt)) = 0 or char_length(p_prompt) > 8000
     or octet_length(coalesce(p_context, '{}'::jsonb)::text) > 8192 or jsonb_typeof(coalesce(p_context, '{}'::jsonb)) <> 'object' then
    return jsonb_build_object('ok', false, 'code', 'invalid_arguments');
  end if;

  perform public.hermes_reap_jobs();

  select * into v_job from public.hermes_jobs where user_id = p_user_id and idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'job', jsonb_build_object('id', v_job.id, 'status', v_job.status, 'conversation_id', v_job.conversation_id));
  end if;

  if (select count(*) from public.hermes_jobs j where j.user_id = p_user_id and j.created_at > now() - interval '1 hour') >= v_set.max_jobs_per_hour then
    insert into public.hermes_job_events (user_id, event, detail) values (p_user_id, 'denied', '{"code": "rate_limited"}'::jsonb);
    return jsonb_build_object('ok', false, 'code', 'rate_limited');
  end if;
  if (select count(*) from public.hermes_jobs j where j.user_id = p_user_id and j.status in ('queued', 'running')) >= v_set.max_active_jobs then
    return jsonb_build_object('ok', false, 'code', 'too_many_active');
  end if;

  select coalesce(array_agg(distinct t.name), '{}') into v_tools
    from unnest(coalesce(p_allowed_tools, '{}'::text[])) req(name)
    join public.hermes_tools t on t.name = req.name and t.enabled;

  insert into public.hermes_jobs (user_id, kind, prompt, context, allowed_tools, idempotency_key, conversation_id, max_attempts, max_tool_calls)
  values (p_user_id, p_kind, p_prompt, coalesce(p_context, '{}'::jsonb), v_tools, p_idempotency_key,
          coalesce(p_conversation_id, gen_random_uuid()), v_set.max_attempts, v_set.max_tool_calls)
  returning * into v_job;
  insert into public.hermes_job_events (job_id, user_id, event, detail)
  values (v_job.id, p_user_id, 'submit', jsonb_build_object('kind', p_kind, 'tools', cardinality(v_tools)));

  return jsonb_build_object('ok', true, 'duplicate', false, 'job', jsonb_build_object('id', v_job.id, 'status', v_job.status, 'conversation_id', v_job.conversation_id));
end;
$$;

-- Stopping is always allowed, also while the kill switch is off. A queued
-- job ends now; a running one is flagged and the worker stops at its next
-- lease renewal. Proposals the job made and nobody decided yet are withdrawn.
create function public.hermes_cancel_job(p_job_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_job public.hermes_jobs;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;
  if public.hermes_actor() = 'agent' then
    return jsonb_build_object('ok', false, 'code', 'agent_forbidden');
  end if;
  select * into v_job from public.hermes_jobs where id = p_job_id and user_id = v_uid for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_job.status = 'queued' then
    update public.hermes_jobs set status = 'cancelled', finished_at = now(), cancel_requested_at = now() where id = p_job_id;
    insert into public.hermes_job_events (job_id, user_id, event) values (p_job_id, v_uid, 'cancel');
  elsif v_job.status = 'running' then
    update public.hermes_jobs set cancel_requested_at = coalesce(cancel_requested_at, now()) where id = p_job_id;
    insert into public.hermes_job_events (job_id, user_id, event) values (p_job_id, v_uid, 'cancel_request');
  else
    return jsonb_build_object('ok', true, 'status', v_job.status);
  end if;
  update public.agent_action_requests
     set status = 'rejected', decided_at = now(), decided_by = v_uid, error_code = 'job_cancelled'
   where job_id = p_job_id and teacher_id = v_uid and status = 'pending';
  return jsonb_build_object('ok', true, 'status', case when v_job.status = 'queued' then 'cancelled' else 'cancelling' end);
end;
$$;

create function public.hermes_worker_id(p_token_hash text)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select w.id from public.hermes_workers w where w.token_hash = p_token_hash and w.status = 'active'
$$;

create function public.hermes_worker_heartbeat(p_token_hash text, p_platform text, p_version text, p_adapter text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid := public.hermes_worker_id(p_token_hash);
  v_set public.hermes_settings;
begin
  if v_id is null then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;
  select * into v_set from public.hermes_settings where id;
  update public.hermes_workers
     set last_heartbeat_at = now(), platform = left(p_platform, 40), version = left(p_version, 40), adapter = left(p_adapter, 40)
   where id = v_id;
  return jsonb_build_object('ok', true, 'worker_id', v_id,
    'enabled', coalesce(v_set.enabled, false) and coalesce(v_set.web_jobs_enabled, false),
    'lease_seconds', v_set.lease_seconds);
end;
$$;

-- One job at a time per worker (the runtime it drives serves one user at a
-- time; see ADR-0029). p_tool_token_hash is the hash of a random secret the
-- gateway made for this claim: the job's tool calls are accepted only with it.
create function public.hermes_claim_job(p_token_hash text, p_tool_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid := public.hermes_worker_id(p_token_hash);
  v_set public.hermes_settings;
  v_job public.hermes_jobs;
begin
  if v_id is null then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;
  if p_tool_token_hash is null or p_tool_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid_arguments');
  end if;
  select * into v_set from public.hermes_settings where id;
  if not coalesce(v_set.enabled, false) or not coalesce(v_set.web_jobs_enabled, false) then
    return jsonb_build_object('ok', true, 'enabled', false, 'job', null);
  end if;

  perform public.hermes_reap_jobs();

  if exists (select 1 from public.hermes_jobs j where j.worker_id = v_id and j.status = 'running') then
    return jsonb_build_object('ok', false, 'code', 'busy');
  end if;

  select * into v_job from public.hermes_jobs
   where status = 'queued' and not_before <= now()
   order by created_at
   for update skip locked
   limit 1;
  if not found then
    return jsonb_build_object('ok', true, 'enabled', true, 'job', null);
  end if;

  update public.hermes_jobs
     set status = 'running', worker_id = v_id, attempt = attempt + 1, started_at = now(),
         deadline_at = now() + make_interval(secs => v_set.job_timeout_seconds),
         lease_expires_at = now() + make_interval(secs => v_set.lease_seconds),
         tool_token_hash = p_tool_token_hash
   where id = v_job.id
  returning * into v_job;
  insert into public.hermes_job_events (job_id, user_id, worker_id, event, detail)
  values (v_job.id, v_job.user_id, v_id, 'claim', jsonb_build_object('attempt', v_job.attempt));

  -- the worker gets no user id: an opaque key keeps one user's conversation
  -- apart from another's inside the runtime
  return jsonb_build_object('ok', true, 'enabled', true, 'job', jsonb_build_object(
    'id', v_job.id, 'kind', v_job.kind, 'prompt', v_job.prompt, 'context', v_job.context,
    'allowed_tools', to_jsonb(v_job.allowed_tools), 'attempt', v_job.attempt,
    'deadline_at', v_job.deadline_at, 'lease_expires_at', v_job.lease_expires_at, 'lease_seconds', v_set.lease_seconds,
    'max_tool_calls', v_job.max_tool_calls,
    'session_key', left(public.agent_sha256_hex(v_job.user_id::text || ':' || v_job.conversation_id::text), 32)));
end;
$$;

create function public.hermes_renew_job(p_token_hash text, p_job_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid := public.hermes_worker_id(p_token_hash);
  v_set public.hermes_settings;
  v_job public.hermes_jobs;
begin
  if v_id is null then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;
  select * into v_set from public.hermes_settings where id;
  select * into v_job from public.hermes_jobs where id = p_job_id and worker_id = v_id and status = 'running' for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'lease_lost');
  end if;
  if v_job.deadline_at <= now() then
    update public.hermes_jobs set status = 'failed', finished_at = now(), error_code = 'timeout', tool_token_hash = null, lease_expires_at = null where id = p_job_id;
    insert into public.hermes_job_events (job_id, user_id, worker_id, event) values (p_job_id, v_job.user_id, v_id, 'timeout');
    return jsonb_build_object('ok', false, 'code', 'timeout');
  end if;
  if not coalesce(v_set.enabled, false) then
    -- kill switch thrown while the job runs: stop it
    update public.hermes_jobs set cancel_requested_at = coalesce(cancel_requested_at, now()) where id = p_job_id;
    return jsonb_build_object('ok', true, 'cancel', true, 'reason', 'hermes_disabled');
  end if;
  update public.hermes_jobs
     set lease_expires_at = least(now() + make_interval(secs => v_set.lease_seconds), deadline_at)
   where id = p_job_id
  returning * into v_job;
  return jsonb_build_object('ok', true, 'cancel', v_job.cancel_requested_at is not null, 'lease_expires_at', v_job.lease_expires_at);
end;
$$;

create function public.hermes_complete_job(p_token_hash text, p_job_id uuid, p_result jsonb, p_usage jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid := public.hermes_worker_id(p_token_hash);
  v_job public.hermes_jobs;
  v_usage jsonb := coalesce(p_usage, '{}'::jsonb);
begin
  if v_id is null then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;
  select * into v_job from public.hermes_jobs where id = p_job_id and worker_id = v_id and status = 'running' for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'lease_lost');
  end if;
  if v_job.cancel_requested_at is not null then
    update public.hermes_jobs set status = 'cancelled', finished_at = now(), tool_token_hash = null, lease_expires_at = null where id = p_job_id;
    insert into public.hermes_job_events (job_id, user_id, worker_id, event) values (p_job_id, v_job.user_id, v_id, 'cancel');
    return jsonb_build_object('ok', true, 'status', 'cancelled');
  end if;
  if v_job.deadline_at <= now() then
    update public.hermes_jobs set status = 'failed', finished_at = now(), error_code = 'timeout', tool_token_hash = null, lease_expires_at = null where id = p_job_id;
    insert into public.hermes_job_events (job_id, user_id, worker_id, event) values (p_job_id, v_job.user_id, v_id, 'timeout');
    return jsonb_build_object('ok', false, 'code', 'timeout');
  end if;
  if p_result is null or jsonb_typeof(p_result) <> 'object' or octet_length(p_result::text) > 65536 then
    update public.hermes_jobs set status = 'failed', finished_at = now(), error_code = 'invalid_result', tool_token_hash = null, lease_expires_at = null where id = p_job_id;
    insert into public.hermes_job_events (job_id, user_id, worker_id, event, detail) values (p_job_id, v_job.user_id, v_id, 'fail', '{"code": "invalid_result"}'::jsonb);
    return jsonb_build_object('ok', false, 'code', 'invalid_result');
  end if;
  update public.hermes_jobs
     set status = 'succeeded', finished_at = now(), result = p_result, tool_token_hash = null, lease_expires_at = null,
         model = left(v_usage ->> 'model', 120), provider = left(v_usage ->> 'provider', 60),
         input_tokens = greatest(0, (v_usage ->> 'input_tokens')::integer), output_tokens = greatest(0, (v_usage ->> 'output_tokens')::integer),
         duration_ms = greatest(0, (v_usage ->> 'duration_ms')::integer)
   where id = p_job_id;
  insert into public.hermes_job_events (job_id, user_id, worker_id, event, detail)
  values (p_job_id, v_job.user_id, v_id, 'complete', jsonb_build_object('tool_calls', v_job.tool_calls));
  return jsonb_build_object('ok', true, 'status', 'succeeded');
end;
$$;

create function public.hermes_fail_job(p_token_hash text, p_job_id uuid, p_error_code text, p_error_message text, p_retryable boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid := public.hermes_worker_id(p_token_hash);
  v_job public.hermes_jobs;
begin
  if v_id is null then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;
  select * into v_job from public.hermes_jobs where id = p_job_id and worker_id = v_id and status = 'running' for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'lease_lost');
  end if;
  if v_job.cancel_requested_at is not null then
    update public.hermes_jobs set status = 'cancelled', finished_at = now(), tool_token_hash = null, lease_expires_at = null where id = p_job_id;
    insert into public.hermes_job_events (job_id, user_id, worker_id, event) values (p_job_id, v_job.user_id, v_id, 'cancel');
    return jsonb_build_object('ok', true, 'status', 'cancelled');
  end if;
  if coalesce(p_retryable, false) and v_job.attempt < v_job.max_attempts and v_job.deadline_at > now() then
    update public.hermes_jobs
       set status = 'queued', worker_id = null, lease_expires_at = null, deadline_at = null, tool_token_hash = null,
           not_before = now() + make_interval(secs => 15 * v_job.attempt), error_code = left(p_error_code, 60), error_message = left(p_error_message, 500)
     where id = p_job_id;
    insert into public.hermes_job_events (job_id, user_id, worker_id, event, detail)
    values (p_job_id, v_job.user_id, v_id, 'retry', jsonb_build_object('code', left(p_error_code, 60), 'attempt', v_job.attempt));
    return jsonb_build_object('ok', true, 'status', 'queued');
  end if;
  update public.hermes_jobs
     set status = 'failed', finished_at = now(), tool_token_hash = null, lease_expires_at = null,
         error_code = left(coalesce(p_error_code, 'failed'), 60), error_message = left(p_error_message, 500)
   where id = p_job_id;
  insert into public.hermes_job_events (job_id, user_id, worker_id, event, detail)
  values (p_job_id, v_job.user_id, v_id, 'fail', jsonb_build_object('code', left(p_error_code, 60)));
  return jsonb_build_object('ok', true, 'status', 'failed');
end;
$$;

-- Is this tool call allowed for this job, right now? Answers who the job
-- belongs to — the only way a job's tool token turns into a user.
create function public.hermes_job_tool_context(p_tool_token_hash text, p_tool text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.hermes_jobs;
  v_tool public.hermes_tools;
begin
  if not public.hermes_enabled() then
    return jsonb_build_object('ok', false, 'code', 'hermes_disabled');
  end if;
  if p_tool_token_hash is null or p_tool_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;
  select * into v_job from public.hermes_jobs where tool_token_hash = p_tool_token_hash and status = 'running' for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;
  if v_job.lease_expires_at <= now() or v_job.deadline_at <= now() or v_job.cancel_requested_at is not null then
    return jsonb_build_object('ok', false, 'code', 'job_not_active');
  end if;
  select * into v_tool from public.hermes_tools where name = p_tool;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'unknown_tool');
  end if;
  if not v_tool.enabled or not (p_tool = any (v_job.allowed_tools)) then
    insert into public.hermes_job_events (job_id, user_id, worker_id, event, detail)
    values (v_job.id, v_job.user_id, v_job.worker_id, 'denied', jsonb_build_object('tool', p_tool, 'code', case when v_tool.enabled then 'tool_not_allowed' else 'tool_disabled' end));
    return jsonb_build_object('ok', false, 'code', case when v_tool.enabled then 'tool_not_allowed' else 'tool_disabled' end);
  end if;
  if v_job.tool_calls >= v_job.max_tool_calls then
    return jsonb_build_object('ok', false, 'code', 'tool_budget_exceeded');
  end if;
  update public.hermes_jobs set tool_calls = tool_calls + 1 where id = v_job.id;
  insert into public.hermes_job_events (job_id, user_id, worker_id, event, detail)
  values (v_job.id, v_job.user_id, v_job.worker_id, 'tool', jsonb_build_object('tool', p_tool));
  return jsonb_build_object('ok', true, 'user_id', v_job.user_id, 'job_id', v_job.id, 'access', v_tool.access);
end;
$$;

-- What the web app may know: is the assistant on, is a worker listening.
create function public.hermes_status()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'enabled', coalesce(s.enabled, false),
    'web_jobs_enabled', coalesce(s.enabled, false) and coalesce(s.web_jobs_enabled, false),
    'worker_online', exists (select 1 from public.hermes_workers w where w.status = 'active' and w.last_heartbeat_at > now() - interval '2 minutes'),
    'write_tools', coalesce((select jsonb_agg(t.name order by t.name) from public.hermes_tools t where t.access = 'write' and t.enabled), '[]'::jsonb))
  from public.hermes_settings s where s.id
$$;

-- ==================================================
-- 5. Privileges: nothing is reachable through the API unless listed here
-- ==================================================

revoke all on public.hermes_settings, public.hermes_tools, public.hermes_workers, public.hermes_jobs,
              public.hermes_job_events, public.hermes_score_change_log, public.hermes_agent_sessions from public, anon, authenticated;
grant all on public.hermes_settings, public.hermes_tools, public.hermes_workers, public.hermes_jobs,
             public.hermes_job_events, public.hermes_score_change_log, public.hermes_agent_sessions to service_role;
grant select on public.hermes_job_events, public.hermes_score_change_log to authenticated;
-- a user reads their own jobs, but never the hash of a tool token
grant select (id, user_id, conversation_id, kind, status, prompt, context, allowed_tools, attempt, cancel_requested_at, tool_calls,
              result, error_code, error_message, model, provider, input_tokens, output_tokens, duration_ms, created_at, started_at, finished_at)
  on public.hermes_jobs to authenticated;

revoke all on function public.hermes_actor() from public, anon;
revoke all on function public.hermes_enabled() from public, anon;
revoke all on function public.hermes_status() from public, anon;
revoke all on function public.hermes_approve_begin(uuid) from public, anon;
revoke all on function public.hermes_reject_action(uuid) from public, anon;
revoke all on function public.hermes_cancel_job(uuid) from public, anon;
grant execute on function public.hermes_actor(), public.hermes_enabled(), public.hermes_status(), public.hermes_approve_begin(uuid),
                          public.hermes_reject_action(uuid), public.hermes_cancel_job(uuid) to authenticated, service_role;

revoke all on function public.hermes_action_requests_freeze() from public, anon, authenticated;
revoke all on function public.hermes_no_update() from public, anon, authenticated;
revoke all on function public.hermes_block_agent_writes() from public, anon, authenticated;
revoke all on function public.hermes_expire_actions(uuid) from public, anon, authenticated;
revoke all on function public.hermes_propose_action(uuid, text, jsonb, text, jsonb, jsonb, text, text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.hermes_register_agent_session(text, uuid, timestamptz, uuid, uuid) from public, anon, authenticated;
revoke all on function public.hermes_finish_action(uuid, uuid, boolean, jsonb, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.hermes_register_worker(text, text) from public, anon, authenticated;
revoke all on function public.hermes_revoke_worker(uuid) from public, anon, authenticated;
revoke all on function public.hermes_reap_jobs() from public, anon, authenticated;
revoke all on function public.hermes_submit_job(uuid, text, text, jsonb, text[], text, uuid) from public, anon, authenticated;
revoke all on function public.hermes_worker_id(text) from public, anon, authenticated;
revoke all on function public.hermes_worker_heartbeat(text, text, text, text) from public, anon, authenticated;
revoke all on function public.hermes_claim_job(text, text) from public, anon, authenticated;
revoke all on function public.hermes_renew_job(text, uuid) from public, anon, authenticated;
revoke all on function public.hermes_complete_job(text, uuid, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.hermes_fail_job(text, uuid, text, text, boolean) from public, anon, authenticated;
revoke all on function public.hermes_job_tool_context(text, text) from public, anon, authenticated;
grant execute on function
  public.hermes_expire_actions(uuid),
  public.hermes_propose_action(uuid, text, jsonb, text, jsonb, jsonb, text, text, uuid, uuid),
  public.hermes_register_agent_session(text, uuid, timestamptz, uuid, uuid),
  public.hermes_finish_action(uuid, uuid, boolean, jsonb, text, text, jsonb),
  public.hermes_register_worker(text, text),
  public.hermes_revoke_worker(uuid),
  public.hermes_reap_jobs(),
  public.hermes_submit_job(uuid, text, text, jsonb, text[], text, uuid),
  public.hermes_worker_id(text),
  public.hermes_worker_heartbeat(text, text, text, text),
  public.hermes_claim_job(text, text),
  public.hermes_renew_job(text, uuid),
  public.hermes_complete_job(text, uuid, jsonb, jsonb),
  public.hermes_fail_job(text, uuid, text, text, boolean),
  public.hermes_job_tool_context(text, text)
  to service_role;

commit;
