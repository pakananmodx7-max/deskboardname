-- Regression test: 0038_hermes_gateway.sql (Phase 6B)
-- DEV-ONLY: disposable local PostgreSQL 16 + supabase/tests/00_shim.sql +
-- migrations 0001–0038 (scripts/verify-migrations-local.sh). Never run on Supabase.
--
-- Roles: A, B = teachers; S = a student account; W1, W2 = workers; the
-- "agent" is teacher A's identity with the claim hermes_actor = 'agent'
-- (what the gateway mints for a job). All data is synthetic.
--
-- Covers: kill switch, authorization, RLS, cross-user isolation, approval
-- bypass, direct API calls, duplicate execution, expired approval, worker
-- authentication, cancellation, leases, timeouts, retries, score protection
-- (no score and no notification before approval) and that the earlier
-- agent_* flow still works.

\set ON_ERROR_STOP 1

create schema if not exists hermes_test38;
grant usage on schema hermes_test38 to anon, authenticated, service_role;

create or replace function hermes_test38.expect_error(p_sql text, p_like text)
returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm not like p_like and sqlstate not like p_like then
      raise exception 'expected error like "%", got [%] %', p_like, sqlstate, sqlerrm;
    end if;
    return;
  end;
  raise exception 'expected error like "%" but it succeeded: %', p_like, p_sql;
end $$;

create or replace function hermes_test38.ok(p_cond boolean, p_label text)
returns void language plpgsql as $$
begin
  if p_cond is distinct from true then raise exception 'FAILED: %', p_label; end if;
  raise notice 'ok - %', p_label;
end $$;

create table hermes_test38.kv (key text primary key, val jsonb not null);
grant all on hermes_test38.kv to anon, authenticated, service_role;
grant execute on all functions in schema hermes_test38 to anon, authenticated, service_role;

create or replace function hermes_test38.put(p_key text, p_val jsonb) returns jsonb language sql as $$
  insert into hermes_test38.kv values (p_key, p_val) on conflict (key) do update set val = excluded.val returning val
$$;
create or replace function hermes_test38.get(p_key text) returns jsonb language sql stable as $$
  select val from hermes_test38.kv where key = p_key
$$;
grant execute on all functions in schema hermes_test38 to anon, authenticated, service_role;

-- time travel for a test needs to step around the freeze triggers
create or replace function hermes_test38.age_request(p_id uuid) returns void language plpgsql security definer as $$
begin
  set local session_replication_role = replica;
  update public.agent_action_requests set expires_at = now() - interval '1 minute' where id = p_id;
  set local session_replication_role = origin;
end $$;

-- ── fixtures (superuser) ─────────────────────────────────────────────
reset role;
select clear_test_user();
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
  ('38000000-0000-0000-0000-00000000000a', 'gw.teacher.a@example.com', '{}', '{"krunameclass_allow_teacher":"true"}'),
  ('38000000-0000-0000-0000-00000000000b', 'gw.teacher.b@example.com', '{}', '{"krunameclass_allow_teacher":"true"}'),
  ('38000000-0000-0000-0000-00000000000e', 'gw.student@example.com', '{"intended_role":"student"}', '{}')
on conflict (id) do nothing;

insert into public.classrooms (id, teacher_id, name) values
  ('38000000-0001-0000-0000-00000000000a', '38000000-0000-0000-0000-00000000000a', 'TEST0038: ห้อง ก'),
  ('38000000-0001-0000-0000-00000000000b', '38000000-0000-0000-0000-00000000000b', 'TEST0038: ห้อง ข');
insert into public.students (id, first_name, last_name, student_code, linked_profile_id) values
  ('38000000-0002-0000-0000-000000000001', 'TEST0038: นักเรียน', 'หนึ่ง', 'T38-1', '38000000-0000-0000-0000-00000000000e'),
  ('38000000-0002-0000-0000-000000000002', 'TEST0038: นักเรียน', 'สอง', 'T38-2', null);
insert into public.classroom_students (classroom_id, student_id) values
  ('38000000-0001-0000-0000-00000000000a', '38000000-0002-0000-0000-000000000001'),
  ('38000000-0001-0000-0000-00000000000a', '38000000-0002-0000-0000-000000000002');
insert into public.subjects (id, teacher_id, name) values
  ('38000000-0003-0000-0000-00000000000a', '38000000-0000-0000-0000-00000000000a', 'TEST0038: วิชา ก');
insert into public.subject_classrooms (subject_id, classroom_id) values
  ('38000000-0003-0000-0000-00000000000a', '38000000-0001-0000-0000-00000000000a');
insert into public.assignments (id, subject_id, classroom_id, title, max_score, created_by) values
  ('38000000-0004-0000-0000-000000000001', '38000000-0003-0000-0000-00000000000a', '38000000-0001-0000-0000-00000000000a', 'TEST0038: งานที่ 1', 10,
   '38000000-0000-0000-0000-00000000000a');

-- agent credentials: one active connection per teacher (the token itself is never stored, only its hash)
insert into public.agent_connections (id, teacher_id, label, token_hash, token_hint, telegram_user_id) values
  ('38000000-0005-0000-0000-00000000000a', '38000000-0000-0000-0000-00000000000a', 'TEST0038 A', repeat('a', 63) || '1', 'aaaa', 380001),
  ('38000000-0005-0000-0000-00000000000b', '38000000-0000-0000-0000-00000000000b', 'TEST0038 B', repeat('b', 63) || '1', 'bbbb', 380002);

select hermes_test38.put('args_scores', '{"updates":[{"assignmentId":"38000000-0004-0000-0000-000000000001","studentId":"38000000-0002-0000-0000-000000000001","score":8}]}');
select hermes_test38.put('n_submissions', to_jsonb((select count(*) from public.assignment_submissions)));
select hermes_test38.put('n_notifications', to_jsonb((select count(*) from public.notifications)));
select hermes_test38.put('n_student_notifications', to_jsonb((select count(*) from public.notifications where recipient_user_id = '38000000-0000-0000-0000-00000000000e')));

-- ── 1. everything ships off ──────────────────────────────────────────
set role service_role;
select hermes_test38.ok(not public.hermes_enabled(), 'the kill switch is off after the migration');
select hermes_test38.ok(
  public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'set_assignment_scores_bulk', hermes_test38.get('args_scores'),
    'ให้คะแนน 1 รายการ', '{}', '{}', 'aaaaaaaaaaaaaaaa', 'agent', null, '38000000-0005-0000-0000-00000000000a') ->> 'code' = 'hermes_disabled',
  'kill switch off: a proposal is refused');
select hermes_test38.ok(
  public.hermes_submit_job('38000000-0000-0000-0000-00000000000a', 'chat', 'สวัสดี', '{}', array['list_classrooms'], 'bbbbbbbbbbbbbbbb') ->> 'code' = 'hermes_disabled',
  'kill switch off: a job is refused');
reset role;

update public.hermes_settings set enabled = true;
set role service_role;
select hermes_test38.ok(
  public.hermes_submit_job('38000000-0000-0000-0000-00000000000a', 'chat', 'สวัสดี', '{}', array['list_classrooms'], 'bbbbbbbbbbbbbbbb') ->> 'code' = 'hermes_disabled',
  'web jobs have their own switch: still refused while web_jobs_enabled is off');
select hermes_test38.ok(
  public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'set_assignment_scores_bulk', hermes_test38.get('args_scores'),
    'ให้คะแนน 1 รายการ', '{}', '{}', 'aaaaaaaaaaaaaaaa', 'agent', null, '38000000-0005-0000-0000-00000000000a') ->> 'code' = 'tool_disabled',
  'a write tool is off until the owner turns it on');
select hermes_test38.ok(
  public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'list_classrooms', '{}', 'x', '{}', '{}', 'aaaaaaaaaaaaaaaa', 'agent', null, '38000000-0005-0000-0000-00000000000a') ->> 'code' = 'unknown_tool'
  and public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'drop_everything', '{}', 'x', '{}', '{}', 'aaaaaaaaaaaaaaaa', 'agent', null, '38000000-0005-0000-0000-00000000000a') ->> 'code' = 'unknown_tool',
  'only a listed write tool can be proposed');
reset role;
update public.hermes_tools set enabled = true where name in ('set_assignment_scores_bulk', 'mark_attendance_bulk');
update public.hermes_settings set web_jobs_enabled = true;

-- ── 2. a proposal is a pending row and nothing else ──────────────────
set role service_role;
select hermes_test38.put('r1', public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'set_assignment_scores_bulk',
  hermes_test38.get('args_scores'), 'ให้คะแนน 1 รายการ', '{"items":[{"before":null,"after":8}]}', '{"fingerprint":"f1"}', 'aaaaaaaaaaaaaaaa', 'agent', null, '38000000-0005-0000-0000-00000000000a'));
select hermes_test38.ok((hermes_test38.get('r1') ->> 'ok')::boolean and hermes_test38.get('r1') -> 'request' ->> 'status' = 'pending',
  'a write tool called by an agent becomes a pending request');
select hermes_test38.ok(
  public.hermes_propose_action('38000000-0000-0000-0000-00000000000e', 'set_assignment_scores_bulk', hermes_test38.get('args_scores'), 'x', '{}', '{}', 'cccccccccccccccc', 'agent', null, '38000000-0005-0000-0000-00000000000a') ->> 'code' = 'forbidden',
  'a student account cannot have a proposal made for it');
select hermes_test38.ok(
  public.hermes_propose_action('38000000-0000-0000-0000-00000000000b', 'set_assignment_scores_bulk', hermes_test38.get('args_scores'), 'x', '{}', '{}', 'cccccccccccccccc', 'agent', null, '38000000-0005-0000-0000-00000000000a') ->> 'code' = 'connection_scope',
  'agent identity: a proposal for teacher B through teacher A''s connection is refused');
select hermes_test38.ok(
  public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'set_assignment_scores_bulk', hermes_test38.get('args_scores'), 'x', '{}', '{}', 'cccccccccccccccc', 'agent', null, gen_random_uuid()) ->> 'code' = 'connection_scope'
  and public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'set_assignment_scores_bulk', hermes_test38.get('args_scores'), 'x', '{}', '{}', 'cccccccccccccccc', 'agent') ->> 'code' = 'connection_scope',
  'agent identity: a proposal that names no real, active connection is refused');
reset role;
select hermes_test38.ok((select count(*) from public.assignment_submissions) = (hermes_test38.get('n_submissions'))::text::bigint,
  'score protection: the proposal wrote nothing to assignment_submissions');
select hermes_test38.ok((select count(*) from public.notifications) = (hermes_test38.get('n_notifications'))::text::bigint,
  'score protection: no student was notified by the proposal');
select hermes_test38.ok((select channel = 'agent' and guard ->> 'fingerprint' = 'f1' and connection_id = '38000000-0005-0000-0000-00000000000a'
  from public.agent_action_requests where id = (hermes_test38.get('r1') -> 'request' ->> 'id')::uuid), 'the request keeps its channel, its guard and the connection it came through');
select hermes_test38.ok((select count(*) = 1 from public.agent_activity_log where request_id = (hermes_test38.get('r1') -> 'request' ->> 'id')::uuid and event = 'propose'
  and connection_id = '38000000-0005-0000-0000-00000000000a'), 'the proposal is in the audit log, with the connection that made it');

-- idempotency
set role service_role;
select hermes_test38.ok(
  (select (j ->> 'duplicate')::boolean and j -> 'request' ->> 'id' = hermes_test38.get('r1') -> 'request' ->> 'id'
     from public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'set_assignment_scores_bulk', hermes_test38.get('args_scores'), 'ซ้ำ', '{}', '{}', 'aaaaaaaaaaaaaaaa', 'agent', null, '38000000-0005-0000-0000-00000000000a') j),
  'the same proposal again returns the same pending request');
select hermes_test38.ok(
  public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'set_assignment_scores_bulk', '{"updates":[]}', 'x', '{}', '{}', 'aaaaaaaaaaaaaaaa', 'agent', null, '38000000-0005-0000-0000-00000000000a') ->> 'code' = 'idempotency_conflict',
  'the same key with other arguments is refused');
select hermes_test38.ok(
  public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'set_assignment_scores_bulk', hermes_test38.get('args_scores'), 'x', '{}', '{}', 'not-hex', 'agent', null, '38000000-0005-0000-0000-00000000000a') ->> 'code' = 'invalid_idempotency_key',
  'a malformed idempotency key is refused');
select hermes_test38.expect_error(
  format($q$update public.agent_action_requests set preview = '{"items":[]}' where id = %L$q$, hermes_test38.get('r1') -> 'request' ->> 'id'), '%cannot be changed%');
select hermes_test38.expect_error(
  format($q$update public.agent_action_requests set guard = '{}' where id = %L$q$, hermes_test38.get('r1') -> 'request' ->> 'id'), '%cannot be changed%');
select hermes_test38.expect_error(
  format($q$update public.agent_action_requests set args = '{"updates":[]}' where id = %L$q$, hermes_test38.get('r1') -> 'request' ->> 'id'), '%cannot be changed%');
select hermes_test38.ok(true, 'what the teacher sees (preview), the guard and the arguments are frozen, even for service_role');
reset role;

-- ── 3. direct API calls: a signed-in user cannot reach the server-only functions ──
set role authenticated;
select set_test_claims('38000000-0000-0000-0000-00000000000a', '{"session_id":"sess-browser"}');
select hermes_test38.expect_error($q$select public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'set_assignment_scores_bulk', '{}', 'x', '{}', '{}', 'dddddddddddddddd', 'agent', null, '38000000-0005-0000-0000-00000000000a')$q$, '42501');
select hermes_test38.expect_error($q$select public.hermes_finish_action('38000000-0000-0000-0000-000000000001', '38000000-0000-0000-0000-00000000000a', true, '{}')$q$, '42501');
select hermes_test38.expect_error($q$select public.hermes_submit_job('38000000-0000-0000-0000-00000000000a', 'chat', 'x', '{}', '{}', 'eeeeeeeeeeeeeeee')$q$, '42501');
select hermes_test38.expect_error($q$select public.hermes_claim_job(repeat('a', 64), repeat('b', 64))$q$, '42501');
select hermes_test38.expect_error($q$select public.hermes_job_tool_context(repeat('b', 64), 'list_classrooms')$q$, '42501');
select hermes_test38.expect_error($q$select public.hermes_register_worker('x', repeat('c', 64))$q$, '42501');
select hermes_test38.expect_error($q$select public.hermes_reap_jobs()$q$, '42501');
select hermes_test38.ok(true, 'direct API: propose / finish / submit / claim / tool context / register worker / reap are server-only');
select hermes_test38.expect_error($q$update public.agent_action_requests set status = 'succeeded'$q$, '42501');
select hermes_test38.expect_error($q$insert into public.agent_action_requests (teacher_id, tool_name, args, summary, idempotency_key, expires_at) values ('38000000-0000-0000-0000-00000000000a', 'set_assignment_scores_bulk', '{}', 'x', 'ffffffffffffffff', now() + interval '1 hour')$q$, '42501');
select hermes_test38.expect_error($q$insert into public.hermes_jobs (user_id, kind, prompt, idempotency_key) values ('38000000-0000-0000-0000-00000000000a', 'chat', 'x', 'ffffffffffffffff')$q$, '42501');
select hermes_test38.expect_error($q$update public.hermes_settings set enabled = true$q$, '42501');
select hermes_test38.expect_error($q$select * from public.hermes_workers$q$, '42501');
select hermes_test38.expect_error($q$insert into public.hermes_score_change_log (teacher_id, assignment_id, student_id) values ('38000000-0000-0000-0000-00000000000a', gen_random_uuid(), gen_random_uuid())$q$, '42501');
select hermes_test38.ok(true, 'direct API: a user cannot write requests, jobs, settings or the score log, nor read workers');
select hermes_test38.ok((select count(*) = 1 from public.agent_action_requests), 'RLS: teacher A sees their own request');

-- ── 4. cross-user isolation ──────────────────────────────────────────
select set_test_claims('38000000-0000-0000-0000-00000000000b', '{"session_id":"sess-b"}');
select hermes_test38.ok((select count(*) = 0 from public.agent_action_requests), 'RLS: teacher B sees none of A''s requests');
select hermes_test38.ok(public.hermes_approve_begin((hermes_test38.get('r1') -> 'request' ->> 'id')::uuid) ->> 'code' = 'not_found', 'teacher B cannot approve A''s request');
select hermes_test38.ok(public.hermes_reject_action((hermes_test38.get('r1') -> 'request' ->> 'id')::uuid) ->> 'code' = 'not_found', 'teacher B cannot reject A''s request');
select set_test_claims('38000000-0000-0000-0000-00000000000e', '{"session_id":"sess-s"}');
select hermes_test38.ok((select count(*) = 0 from public.agent_action_requests), 'RLS: a student sees no request (a proposed score is not visible to the student)');
select hermes_test38.ok(public.hermes_approve_begin((hermes_test38.get('r1') -> 'request' ->> 'id')::uuid) ->> 'code' = 'not_found', 'a student cannot approve');

-- ── 5. approval bypass: an agent session ─────────────────────────────
select set_test_claims('38000000-0000-0000-0000-00000000000a', '{"hermes_actor":"agent","session_id":"sess-agent"}');
select hermes_test38.ok(public.hermes_actor() = 'agent', 'the gateway-minted claim marks the session as an agent');
select hermes_test38.ok((select count(*) = 1 from public.classrooms), 'an agent session reads the teacher''s own classroom (RLS as the user)');
select hermes_test38.ok(public.hermes_approve_begin((hermes_test38.get('r1') -> 'request' ->> 'id')::uuid) ->> 'code' = 'agent_forbidden', 'approval bypass: an agent session cannot approve');
select hermes_test38.ok(public.hermes_reject_action((hermes_test38.get('r1') -> 'request' ->> 'id')::uuid) ->> 'code' = 'agent_forbidden', 'an agent session cannot reject either');
select hermes_test38.expect_error($q$insert into public.assignment_submissions (assignment_id, student_id, status, score) values ('38000000-0004-0000-0000-000000000001', '38000000-0002-0000-0000-000000000001', 'submitted', 10)$q$, '%agent session cannot write%');
select hermes_test38.expect_error($q$update public.assignment_submissions set score = 10$q$, '%agent session cannot write%');
select hermes_test38.expect_error($q$update public.assignments set max_score = 100 where id = '38000000-0004-0000-0000-000000000001'$q$, '%agent session cannot write%');
select hermes_test38.expect_error($q$delete from public.assignments where id = '38000000-0004-0000-0000-000000000001'$q$, '%agent session cannot write%');
select hermes_test38.expect_error($q$update public.students set first_name = 'x'$q$, '%agent session cannot write%');
select hermes_test38.expect_error($q$update public.sgs_scores set score = 1$q$, '%agent session cannot write%');
select hermes_test38.expect_error($q$insert into public.attendance_sessions (classroom_id, attendance_date, created_by) values ('38000000-0001-0000-0000-00000000000a', current_date, '38000000-0000-0000-0000-00000000000a')$q$, '%agent session cannot write%');
select hermes_test38.ok(true, 'score protection: an agent session cannot write scores, assignments, attendance or students — by table or by RPC');

-- the same holds for a session the gateway REGISTERED as an agent's — no custom claim involved,
-- which is how it works when the project signs tokens with a key the gateway does not have
reset role;
select public.hermes_register_agent_session('sess-registered-agent', '38000000-0000-0000-0000-00000000000a', now() + interval '1 hour', null, '38000000-0005-0000-0000-00000000000a');
set role authenticated;
select set_test_claims('38000000-0000-0000-0000-00000000000a', '{"session_id":"sess-registered-agent"}');
select hermes_test38.ok(public.hermes_actor() = 'agent', 'agent identity: a session registered by the gateway is an agent session, without any claim');
select hermes_test38.ok((select count(*) = 1 from public.classrooms), 'it reads the teacher''s own classroom');
select hermes_test38.ok(public.hermes_approve_begin((hermes_test38.get('r1') -> 'request' ->> 'id')::uuid) ->> 'code' = 'agent_forbidden', 'approval bypass: a registered agent session cannot approve');
select hermes_test38.expect_error($q$update public.assignment_submissions set score = 10$q$, '%agent session cannot write%');
select hermes_test38.expect_error($q$insert into public.assignment_submissions (assignment_id, student_id, status, score) values ('38000000-0004-0000-0000-000000000001', '38000000-0002-0000-0000-000000000001', 'submitted', 10)$q$, '%agent session cannot write%');
select hermes_test38.expect_error($q$select public.hermes_register_agent_session('x-session-id', '38000000-0000-0000-0000-00000000000a', now())$q$, '42501');
select hermes_test38.expect_error($q$select * from public.hermes_agent_sessions$q$, '42501');
select hermes_test38.expect_error($q$delete from public.hermes_agent_sessions$q$, '42501');
select hermes_test38.ok(true, 'direct score mutation: a registered agent session cannot write scores, and cannot unregister itself');
select set_test_claims('38000000-0000-0000-0000-00000000000b', '{"session_id":"sess-registered-agent-other"}');
select hermes_test38.ok(public.hermes_actor() = 'user', 'a session that was not registered is an ordinary user session');

-- the same teacher in a normal browser session writes as always
select set_test_claims('38000000-0000-0000-0000-00000000000a', '{"session_id":"sess-browser"}');
insert into public.assignment_submissions (assignment_id, student_id, status, score)
  values ('38000000-0004-0000-0000-000000000001', '38000000-0002-0000-0000-000000000002', 'submitted', 5);
select hermes_test38.ok((select count(*) = 1 from public.assignment_submissions where student_id = '38000000-0002-0000-0000-000000000002'),
  'regression: the teacher''s own session still writes scores directly');

-- ── 6. the teacher's own session approves, once ──────────────────────
select set_test_claims('38000000-0000-0000-0000-00000000000a', '{"session_id":"sess-browser"}');
select hermes_test38.put('a1', public.hermes_approve_begin((hermes_test38.get('r1') -> 'request' ->> 'id')::uuid));
select hermes_test38.ok((hermes_test38.get('a1') ->> 'ok')::boolean and hermes_test38.get('a1') ->> 'tool_name' = 'set_assignment_scores_bulk'
  and hermes_test38.get('a1') -> 'args' = hermes_test38.get('args_scores') and hermes_test38.get('a1') -> 'guard' ->> 'fingerprint' = 'f1',
  'the teacher''s browser session approves and gets back the frozen arguments and guard');
select hermes_test38.ok(public.hermes_approve_begin((hermes_test38.get('r1') -> 'request' ->> 'id')::uuid) ->> 'code' = 'not_pending',
  'duplicate execution: a second approval of the same request is refused');
select hermes_test38.ok(public.hermes_reject_action((hermes_test38.get('r1') -> 'request' ->> 'id')::uuid) ->> 'status' = 'executing', 'rejecting after approval changes nothing');

set role service_role;
select hermes_test38.ok(public.hermes_finish_action((hermes_test38.get('r1') -> 'request' ->> 'id')::uuid, '38000000-0000-0000-0000-00000000000b', true, '{}') ->> 'code' = 'not_executing',
  'the outcome can only be reported for the teacher who approved');
select hermes_test38.ok((public.hermes_finish_action((hermes_test38.get('r1') -> 'request' ->> 'id')::uuid, '38000000-0000-0000-0000-00000000000a', true, '{"changedCount":1}', null, null,
  '[{"assignmentId":"38000000-0004-0000-0000-000000000001","studentId":"38000000-0002-0000-0000-000000000001","oldScore":null,"newScore":8,"oldStatus":"not_submitted","newStatus":"submitted"}]') ->> 'ok')::boolean,
  'the outcome is recorded');
select hermes_test38.ok(public.hermes_finish_action((hermes_test38.get('r1') -> 'request' ->> 'id')::uuid, '38000000-0000-0000-0000-00000000000a', true, '{}') ->> 'code' = 'not_executing',
  'duplicate execution: the outcome is recorded once');
reset role;
select hermes_test38.ok((select status = 'succeeded' and decided_by = '38000000-0000-0000-0000-00000000000a' and finished_at is not null
  from public.agent_action_requests where id = (hermes_test38.get('r1') -> 'request' ->> 'id')::uuid), 'the request is succeeded and names who approved');
select hermes_test38.ok((select count(*) = 1 and bool_and(new_score = 8 and old_score is null) from public.hermes_score_change_log where request_id = (hermes_test38.get('r1') -> 'request' ->> 'id')::uuid),
  'the score change (before and after) is in the score change log');
select hermes_test38.ok((select array_agg(event order by id) = array['propose', 'approve', 'execute'] from public.agent_activity_log
  where request_id = (hermes_test38.get('r1') -> 'request' ->> 'id')::uuid), 'audit trail of the request: propose, approve, execute');
select hermes_test38.ok((select count(*) >= 2 from public.agent_activity_log where teacher_id = '38000000-0000-0000-0000-00000000000a' and event = 'denied' and error_code = 'agent_cannot_approve'),
  'and every approval an agent session attempted is on record as denied');
set role authenticated;
select set_test_claims('38000000-0000-0000-0000-00000000000b', '{"session_id":"sess-b"}');
select hermes_test38.ok((select count(*) = 0 from public.hermes_score_change_log), 'RLS: teacher B sees none of A''s score changes');
select set_test_claims('38000000-0000-0000-0000-00000000000a', '{"session_id":"sess-browser"}');
select hermes_test38.ok((select count(*) = 1 from public.hermes_score_change_log), 'teacher A sees their own score change');
reset role;
select hermes_test38.expect_error($q$update public.hermes_score_change_log set new_score = 10$q$, '%append-only%');
select hermes_test38.ok(true, 'the score change log cannot be edited');

-- a decided proposal can be proposed again as a new request
set role service_role;
select hermes_test38.put('r1b', public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'set_assignment_scores_bulk', hermes_test38.get('args_scores'), 'อีกครั้ง', '{}', '{}', 'aaaaaaaaaaaaaaaa', 'agent', null, '38000000-0005-0000-0000-00000000000a'));
select hermes_test38.ok((hermes_test38.get('r1b') ->> 'ok')::boolean and not (hermes_test38.get('r1b') ->> 'duplicate')::boolean
  and hermes_test38.get('r1b') -> 'request' ->> 'id' <> hermes_test38.get('r1') -> 'request' ->> 'id', 'after a decision the same proposal is a new request');

-- ── 7. expiry, rejection, limits ─────────────────────────────────────
reset role;
select hermes_test38.age_request((hermes_test38.get('r1b') -> 'request' ->> 'id')::uuid);
set role authenticated;
select set_test_claims('38000000-0000-0000-0000-00000000000a', '{"session_id":"sess-browser"}');
select hermes_test38.ok(public.hermes_approve_begin((hermes_test38.get('r1b') -> 'request' ->> 'id')::uuid) ->> 'code' = 'expired', 'expired approval: an expired request cannot be approved');
select hermes_test38.ok((select status = 'expired' from public.agent_action_requests where id = (hermes_test38.get('r1b') -> 'request' ->> 'id')::uuid), 'and it is marked expired');

set role service_role;
select hermes_test38.put('r2', public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'mark_attendance_bulk', '{"classroomId":"38000000-0001-0000-0000-00000000000a"}', 'เช็กชื่อ', '{}', '{}', '1111111111111111', 'agent', null, '38000000-0005-0000-0000-00000000000a'));
set role authenticated;
select hermes_test38.ok(public.hermes_reject_action((hermes_test38.get('r2') -> 'request' ->> 'id')::uuid) ->> 'status' = 'rejected', 'the teacher rejects a request');
select hermes_test38.ok(public.hermes_approve_begin((hermes_test38.get('r2') -> 'request' ->> 'id')::uuid) ->> 'code' = 'not_pending', 'a rejected request cannot be approved');
reset role;
update public.hermes_settings set max_pending_actions = 1;
set role service_role;
select hermes_test38.put('r3', public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'mark_attendance_bulk', '{"n":1}', 'x', '{}', '{}', '2222222222222222', 'agent', null, '38000000-0005-0000-0000-00000000000a'));
select hermes_test38.ok(public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'mark_attendance_bulk', '{"n":2}', 'x', '{}', '{}', '3333333333333333', 'agent', null, '38000000-0005-0000-0000-00000000000a') ->> 'code' = 'too_many_pending',
  'the number of pending requests per teacher is limited');
reset role;
update public.hermes_settings set max_pending_actions = 20;
update public.hermes_tools set enabled = false where name = 'mark_attendance_bulk';
set role authenticated;
select hermes_test38.ok(public.hermes_approve_begin((hermes_test38.get('r3') -> 'request' ->> 'id')::uuid) ->> 'code' = 'tool_disabled', 'a tool switched off after the proposal cannot be approved');
reset role;
update public.hermes_tools set enabled = true where name = 'mark_attendance_bulk';

-- a proposal made through a connection that has since been revoked cannot be approved
set role service_role;
select hermes_test38.put('r5', public.hermes_propose_action('38000000-0000-0000-0000-00000000000b', 'mark_attendance_bulk', '{"n":5}', 'ของครู ข', '{}', '{}', '5555555555555550', 'agent', null, '38000000-0005-0000-0000-00000000000b'));
reset role;
update public.agent_connections set status = 'revoked', revoked_at = now() where id = '38000000-0005-0000-0000-00000000000b';
set role authenticated;
select set_test_claims('38000000-0000-0000-0000-00000000000b', '{"session_id":"sess-b"}');
select hermes_test38.ok(public.hermes_approve_begin((hermes_test38.get('r5') -> 'request' ->> 'id')::uuid) ->> 'code' = 'connection_revoked', 'expired credentials: a proposal from a revoked connection cannot be approved');
set role service_role;
select hermes_test38.ok(public.hermes_propose_action('38000000-0000-0000-0000-00000000000b', 'mark_attendance_bulk', '{"n":6}', 'x', '{}', '{}', '5555555555555551', 'agent', null, '38000000-0005-0000-0000-00000000000b') ->> 'code' = 'connection_scope',
  'expired credentials: a revoked connection can propose nothing more');
reset role;
select set_test_claims('38000000-0000-0000-0000-00000000000a', '{"session_id":"sess-browser"}');

-- ── 8. the earlier agent_* flow is untouched ─────────────────────────
set role service_role;
select hermes_test38.put('legacy', (select to_jsonb(r) from public.agent_create_request('38000000-0000-0000-0000-00000000000a', null, 'mark_attendance_bulk', '{"legacy":true}', 'legacy', '{}', 'legacy-key-0001', 30) r));
select hermes_test38.ok(hermes_test38.get('legacy') ->> 'channel' = 'legacy', 'a request made by the earlier functions is channel = legacy');
select hermes_test38.ok((public.agent_begin_execution((hermes_test38.get('legacy') ->> 'id')::uuid, '38000000-0000-0000-0000-00000000000a', public.agent_sha256_hex('{"legacy": true}')) ->> 'ok')::boolean,
  'regression: agent_begin_execution still works for it');
select public.agent_finish_execution((hermes_test38.get('legacy') ->> 'id')::uuid, true, '{}', null, null);
select hermes_test38.ok((select status = 'succeeded' from public.agent_action_requests where id = (hermes_test38.get('legacy') ->> 'id')::uuid), 'regression: agent_finish_execution still works for it');
select hermes_test38.put('legacy2', (select to_jsonb(r) from public.agent_create_request('38000000-0000-0000-0000-00000000000a', null, 'mark_attendance_bulk', '{"legacy":2}', 'legacy', '{}', 'legacy-key-0002', 30) r));
set role authenticated;
select hermes_test38.ok(public.hermes_approve_begin((hermes_test38.get('legacy2') ->> 'id')::uuid) ->> 'code' = 'not_supported', 'the new approval does not take over requests of the earlier system');
select hermes_test38.ok(public.agent_reject_request((hermes_test38.get('legacy2') ->> 'id')::uuid) = 'rejected', 'regression: agent_reject_request still works');
reset role;

-- ── 9. job queue: submit, isolation ──────────────────────────────────
set role service_role;
select hermes_test38.ok(public.hermes_submit_job('38000000-0000-0000-0000-00000000000e', 'chat', 'x', '{}', '{}', '4444444444444444') ->> 'code' = 'forbidden', 'a student account cannot submit a job');
select hermes_test38.put('j1', public.hermes_submit_job('38000000-0000-0000-0000-00000000000a', 'chat', 'ห้องไหนส่งงานน้อยที่สุด', '{"route":"/teacher"}',
  array['list_classrooms', 'get_missing_submissions', 'set_assignment_scores_bulk', 'create_assignment', 'no_such_tool'], '5555555555555555'));
select hermes_test38.ok((hermes_test38.get('j1') ->> 'ok')::boolean and hermes_test38.get('j1') -> 'job' ->> 'status' = 'queued', 'a teacher''s request joins the queue');
select hermes_test38.ok((select (j ->> 'duplicate')::boolean and j -> 'job' ->> 'id' = hermes_test38.get('j1') -> 'job' ->> 'id'
  from public.hermes_submit_job('38000000-0000-0000-0000-00000000000a', 'chat', 'ห้องไหนส่งงานน้อยที่สุด', '{}', '{}', '5555555555555555') j), 'idempotency: the same submission returns the same job');
reset role;
select hermes_test38.ok((select allowed_tools = array['get_missing_submissions', 'list_classrooms', 'set_assignment_scores_bulk'] from public.hermes_jobs where id = (hermes_test38.get('j1') -> 'job' ->> 'id')::uuid),
  'scoped tools: unknown tools and tools that are switched off are dropped from the job');
set role authenticated;
select set_test_claims('38000000-0000-0000-0000-00000000000a', '{"session_id":"sess-browser"}');
select hermes_test38.ok((select count(*) = 1 from (select id, status, result from public.hermes_jobs) q), 'RLS: teacher A reads their own job');
select hermes_test38.expect_error($q$select tool_token_hash from public.hermes_jobs$q$, '42501');
select hermes_test38.ok(true, 'a user can never read the hash of a job''s tool token');
select set_test_claims('38000000-0000-0000-0000-00000000000b', '{"session_id":"sess-b"}');
select hermes_test38.ok((select count(*) = 0 from (select id from public.hermes_jobs) q) and (select count(*) = 0 from public.hermes_job_events), 'RLS: teacher B sees none of A''s jobs or events');
select hermes_test38.ok(public.hermes_cancel_job((hermes_test38.get('j1') -> 'job' ->> 'id')::uuid) ->> 'code' = 'not_found', 'teacher B cannot cancel A''s job');
select set_test_claims('38000000-0000-0000-0000-00000000000a', '{"hermes_actor":"agent"}');
select hermes_test38.ok(public.hermes_cancel_job((hermes_test38.get('j1') -> 'job' ->> 'id')::uuid) ->> 'code' = 'agent_forbidden', 'an agent session cannot cancel a job');
reset role;

-- ── 10. worker authentication, claim, lease ──────────────────────────
select hermes_test38.put('w1', to_jsonb(public.hermes_register_worker('TEST0038 worker 1', repeat('1', 64))));
select hermes_test38.put('w2', to_jsonb(public.hermes_register_worker('TEST0038 worker 2', repeat('2', 64))));
set role service_role;
select hermes_test38.ok(public.hermes_worker_heartbeat(repeat('9', 64), 'win32', '0.1.0', 'mock') ->> 'code' = 'unauthorized', 'worker authentication: an unknown token is refused');
select hermes_test38.ok(public.hermes_claim_job(repeat('9', 64), repeat('a', 64)) ->> 'code' = 'unauthorized', 'an unknown worker cannot claim');
select hermes_test38.ok((public.hermes_worker_heartbeat(repeat('1', 64), 'win32', '0.1.0', 'mock') ->> 'enabled')::boolean, 'a registered worker''s heartbeat is accepted');
select hermes_test38.put('c1', public.hermes_claim_job(repeat('1', 64), repeat('a', 64)));
select hermes_test38.ok(hermes_test38.get('c1') -> 'job' ->> 'id' = hermes_test38.get('j1') -> 'job' ->> 'id' and (hermes_test38.get('c1') -> 'job' ->> 'attempt')::int = 1,
  'the worker claims the queued job');
select hermes_test38.ok(not (hermes_test38.get('c1') -> 'job') ? 'user_id' and char_length(hermes_test38.get('c1') -> 'job' ->> 'session_key') = 32,
  'the worker is told no user id, only an opaque session key');
select hermes_test38.ok(public.hermes_claim_job(repeat('1', 64), repeat('b', 64)) ->> 'code' = 'busy', 'one job at a time per worker');
select hermes_test38.ok(public.hermes_claim_job(repeat('2', 64), repeat('b', 64)) -> 'job' = 'null'::jsonb, 'duplicate execution: a second worker cannot claim the same job');
select hermes_test38.ok(public.hermes_renew_job(repeat('2', 64), (hermes_test38.get('j1') -> 'job' ->> 'id')::uuid) ->> 'code' = 'lease_lost', 'a worker cannot renew another worker''s job');
select hermes_test38.ok(public.hermes_complete_job(repeat('2', 64), (hermes_test38.get('j1') -> 'job' ->> 'id')::uuid, '{"text":"x"}') ->> 'code' = 'lease_lost', 'nor complete it');

-- ── 11. a job's tool calls: token, scope, budget ─────────────────────
select hermes_test38.ok(public.hermes_job_tool_context(repeat('f', 64), 'list_classrooms') ->> 'code' = 'unauthorized', 'a wrong tool token is refused');
select hermes_test38.ok(public.hermes_job_tool_context(repeat('1', 64), 'list_classrooms') ->> 'code' = 'unauthorized', 'the worker token is not a tool token');
select hermes_test38.put('t1', public.hermes_job_tool_context(repeat('a', 64), 'list_classrooms'));
select hermes_test38.ok(hermes_test38.get('t1') ->> 'user_id' = '38000000-0000-0000-0000-00000000000a' and hermes_test38.get('t1') ->> 'access' = 'read',
  'the tool token resolves to the job''s own user and nobody else');
select hermes_test38.ok(public.hermes_job_tool_context(repeat('a', 64), 'get_student_summary') ->> 'code' = 'tool_not_allowed', 'scoped tools: a tool outside the job''s list is refused');
select hermes_test38.ok(public.hermes_job_tool_context(repeat('a', 64), 'create_assignment') ->> 'code' = 'tool_disabled', 'a tool that is switched off is refused');
select hermes_test38.ok(public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'mark_attendance_bulk', '{"n":3}', 'x', '{}', '{}', '6666666666666666', 'job',
  (hermes_test38.get('j1') -> 'job' ->> 'id')::uuid) ->> 'code' = 'job_scope', 'a job cannot propose a write outside its tool list');
select hermes_test38.ok(public.hermes_propose_action('38000000-0000-0000-0000-00000000000b', 'set_assignment_scores_bulk', '{"n":3}', 'x', '{}', '{}', '6666666666666666', 'job',
  (hermes_test38.get('j1') -> 'job' ->> 'id')::uuid) ->> 'code' = 'job_scope', 'cross-user: a job cannot propose for another teacher');
select hermes_test38.put('r4', public.hermes_propose_action('38000000-0000-0000-0000-00000000000a', 'set_assignment_scores_bulk', '{"n":4}', 'คะแนนจากงาน', '{}', '{}', '7777777777777777', 'job',
  (hermes_test38.get('j1') -> 'job' ->> 'id')::uuid));
select hermes_test38.ok((hermes_test38.get('r4') ->> 'ok')::boolean, 'a job proposes a write inside its tool list');
reset role;
update public.hermes_jobs set max_tool_calls = 1 where id = (hermes_test38.get('j1') -> 'job' ->> 'id')::uuid;
set role service_role;
select hermes_test38.ok(public.hermes_job_tool_context(repeat('a', 64), 'list_classrooms') ->> 'code' = 'tool_budget_exceeded', 'the number of tool calls per job is limited');

-- ── 12. cancellation ─────────────────────────────────────────────────
select hermes_test38.ok(not (public.hermes_renew_job(repeat('1', 64), (hermes_test38.get('j1') -> 'job' ->> 'id')::uuid) ->> 'cancel')::boolean, 'renewing the lease: no cancellation yet');
set role authenticated;
select set_test_claims('38000000-0000-0000-0000-00000000000a', '{"session_id":"sess-browser"}');
select hermes_test38.ok(public.hermes_cancel_job((hermes_test38.get('j1') -> 'job' ->> 'id')::uuid) ->> 'status' = 'cancelling', 'the teacher cancels a running job');
select hermes_test38.ok((select status = 'rejected' and error_code = 'job_cancelled' from public.agent_action_requests where id = (hermes_test38.get('r4') -> 'request' ->> 'id')::uuid),
  'cancellation withdraws the job''s undecided proposals');
set role service_role;
select hermes_test38.ok((public.hermes_renew_job(repeat('1', 64), (hermes_test38.get('j1') -> 'job' ->> 'id')::uuid) ->> 'cancel')::boolean, 'the worker learns of the cancellation at its next renewal');
select hermes_test38.ok(public.hermes_job_tool_context(repeat('a', 64), 'list_classrooms') ->> 'code' = 'job_not_active', 'a cancelled job''s tool token stops working at once');
select hermes_test38.ok(public.hermes_complete_job(repeat('1', 64), (hermes_test38.get('j1') -> 'job' ->> 'id')::uuid, '{"text":"สาย"}') ->> 'status' = 'cancelled', 'a result that arrives after the cancellation is discarded');
reset role;
select hermes_test38.ok((select status = 'cancelled' and result is null and tool_token_hash is null from public.hermes_jobs where id = (hermes_test38.get('j1') -> 'job' ->> 'id')::uuid), 'the job is cancelled, without a result or a token');

-- a queued job is cancelled at once
set role service_role;
select hermes_test38.put('j2', public.hermes_submit_job('38000000-0000-0000-0000-00000000000a', 'chat', 'คิวที่สอง', '{}', array['list_classrooms'], '8888888888888888'));
set role authenticated;
select hermes_test38.ok(public.hermes_cancel_job((hermes_test38.get('j2') -> 'job' ->> 'id')::uuid) ->> 'status' = 'cancelled', 'a queued job is cancelled immediately');
set role service_role;
select hermes_test38.ok(public.hermes_claim_job(repeat('1', 64), repeat('c', 64)) -> 'job' = 'null'::jsonb, 'a cancelled job is never handed to a worker');

-- ── 13. completion, usage, retry, lost lease, timeout ────────────────
select hermes_test38.put('j3', public.hermes_submit_job('38000000-0000-0000-0000-00000000000a', 'chat', 'งานที่สาม', '{}', array['list_classrooms'], '9999999999999999'));
select hermes_test38.put('c3', public.hermes_claim_job(repeat('1', 64), repeat('c', 64)));
select hermes_test38.ok(public.hermes_fail_job(repeat('1', 64), (hermes_test38.get('j3') -> 'job' ->> 'id')::uuid, 'runtime_unreachable', 'connection refused', true) ->> 'status' = 'queued', 'retry: a retryable failure puts the job back');
select hermes_test38.ok(public.hermes_claim_job(repeat('1', 64), repeat('d', 64)) -> 'job' = 'null'::jsonb, 'retry: with a delay before the next attempt');
reset role;
update public.hermes_jobs set not_before = now() where id = (hermes_test38.get('j3') -> 'job' ->> 'id')::uuid;
set role service_role;
select hermes_test38.put('c3b', public.hermes_claim_job(repeat('2', 64), repeat('d', 64)));
select hermes_test38.ok((hermes_test38.get('c3b') -> 'job' ->> 'attempt')::int = 2, 'the second attempt goes to whichever worker is free');
select hermes_test38.ok(public.hermes_job_tool_context(repeat('c', 64), 'list_classrooms') ->> 'code' = 'unauthorized', 'the first attempt''s tool token died with it');
select hermes_test38.ok(public.hermes_fail_job(repeat('2', 64), (hermes_test38.get('j3') -> 'job' ->> 'id')::uuid, 'runtime_unreachable', 'again', true) ->> 'status' = 'failed', 'retry stops at max_attempts');

select hermes_test38.put('j4', public.hermes_submit_job('38000000-0000-0000-0000-00000000000a', 'chat', 'งานที่สี่', '{}', array['list_classrooms'], 'abababababababab'));
select hermes_test38.put('c4', public.hermes_claim_job(repeat('1', 64), repeat('e', 64)));
select hermes_test38.ok(public.hermes_complete_job(repeat('1', 64), (hermes_test38.get('j4') -> 'job' ->> 'id')::uuid, '"just text"') ->> 'code' = 'invalid_result', 'a malformed result fails the job');
select hermes_test38.put('j5', public.hermes_submit_job('38000000-0000-0000-0000-00000000000a', 'chat', 'งานที่ห้า', '{}', array['list_classrooms'], 'cdcdcdcdcdcdcdcd'));
select hermes_test38.put('c5', public.hermes_claim_job(repeat('1', 64), repeat('e', 64)));
select hermes_test38.ok(public.hermes_complete_job(repeat('1', 64), (hermes_test38.get('j5') -> 'job' ->> 'id')::uuid, '{"text":"ห้อง ก"}',
  '{"model":"runtime-default","provider":"as-configured","input_tokens":120,"output_tokens":30,"duration_ms":900}') ->> 'status' = 'succeeded', 'result delivery: the worker reports the result');
select hermes_test38.ok(public.hermes_complete_job(repeat('1', 64), (hermes_test38.get('j5') -> 'job' ->> 'id')::uuid, '{"text":"ซ้ำ"}') ->> 'code' = 'lease_lost', 'duplicate execution: a result is accepted once');
reset role;
select hermes_test38.ok((select status = 'succeeded' and result ->> 'text' = 'ห้อง ก' and model = 'runtime-default' and input_tokens = 120 and output_tokens = 30 and tool_token_hash is null
  from public.hermes_jobs where id = (hermes_test38.get('j5') -> 'job' ->> 'id')::uuid), 'usage tracking: model, provider and tokens are stored as the runtime reported them');

set role service_role;
select hermes_test38.put('j6', public.hermes_submit_job('38000000-0000-0000-0000-00000000000a', 'chat', 'งานที่หก', '{}', array['list_classrooms'], 'efefefefefefefef'));
select hermes_test38.put('c6', public.hermes_claim_job(repeat('1', 64), repeat('e', 64)));
reset role;
update public.hermes_jobs set lease_expires_at = now() - interval '1 second' where id = (hermes_test38.get('j6') -> 'job' ->> 'id')::uuid;
set role service_role;
select hermes_test38.ok(public.hermes_job_tool_context(repeat('e', 64), 'list_classrooms') ->> 'code' = 'job_not_active', 'a job whose lease ran out can call no tool');
select hermes_test38.put('c6b', public.hermes_claim_job(repeat('2', 64), repeat('f', 64)));
select hermes_test38.ok(hermes_test38.get('c6b') -> 'job' ->> 'id' = hermes_test38.get('j6') -> 'job' ->> 'id' and (hermes_test38.get('c6b') -> 'job' ->> 'attempt')::int = 2,
  'job lease: a job whose worker went silent is handed to another worker');
select hermes_test38.ok(public.hermes_complete_job(repeat('1', 64), (hermes_test38.get('j6') -> 'job' ->> 'id')::uuid, '{"text":"สาย"}') ->> 'code' = 'lease_lost',
  'duplicate execution: the first worker''s late result is refused');
reset role;
update public.hermes_jobs set deadline_at = now() - interval '1 second' where id = (hermes_test38.get('j6') -> 'job' ->> 'id')::uuid;
set role service_role;
select hermes_test38.ok(public.hermes_renew_job(repeat('2', 64), (hermes_test38.get('j6') -> 'job' ->> 'id')::uuid) ->> 'code' = 'timeout', 'timeout: a job past its deadline is failed');
reset role;
select hermes_test38.ok((select status = 'failed' and error_code = 'timeout' from public.hermes_jobs where id = (hermes_test38.get('j6') -> 'job' ->> 'id')::uuid), 'and marked timeout');

-- a queued job nobody picks up expires (lazy sweep, no cron)
set role service_role;
select hermes_test38.put('j7', public.hermes_submit_job('38000000-0000-0000-0000-00000000000a', 'chat', 'งานที่เจ็ด', '{}', array['list_classrooms'], '0101010101010101'));
reset role;
update public.hermes_jobs set created_at = now() - interval '1 hour' where id = (hermes_test38.get('j7') -> 'job' ->> 'id')::uuid;
select public.hermes_reap_jobs();
select hermes_test38.ok((select status = 'expired' and error_code = 'no_worker' from public.hermes_jobs where id = (hermes_test38.get('j7') -> 'job' ->> 'id')::uuid), 'a job no worker picked up expires');

-- limits
update public.hermes_settings set max_jobs_per_hour = 1;
set role service_role;
select hermes_test38.ok(public.hermes_submit_job('38000000-0000-0000-0000-00000000000a', 'chat', 'เกินโควตา', '{}', '{}', '0202020202020202') ->> 'code' = 'rate_limited', 'usage: jobs per hour are limited per user');
select hermes_test38.put('jb', public.hermes_submit_job('38000000-0000-0000-0000-00000000000b', 'chat', 'ของครู ข', '{}', array['list_classrooms'], '0303030303030303'));
select hermes_test38.ok((hermes_test38.get('jb') ->> 'ok')::boolean, 'the limit is per user: teacher B is not affected by A''s usage');
reset role;
update public.hermes_settings set max_jobs_per_hour = 30;

-- ── 14. revoking a worker, and the kill switch during a run ──────────
set role service_role;
select hermes_test38.put('cb', public.hermes_claim_job(repeat('1', 64), repeat('7', 64)));
select hermes_test38.ok(hermes_test38.get('cb') -> 'job' ->> 'id' = hermes_test38.get('jb') -> 'job' ->> 'id', 'worker 1 runs teacher B''s job');
select hermes_test38.ok(public.hermes_job_tool_context(repeat('7', 64), 'list_classrooms') ->> 'user_id' = '38000000-0000-0000-0000-00000000000b',
  'cross-user: this job''s token resolves to teacher B, never to A');
reset role;
update public.hermes_settings set enabled = false;
set role service_role;
select hermes_test38.ok(public.hermes_job_tool_context(repeat('7', 64), 'list_classrooms') ->> 'code' = 'hermes_disabled', 'kill switch: a running job''s tool calls stop');
select hermes_test38.ok((public.hermes_renew_job(repeat('1', 64), (hermes_test38.get('jb') -> 'job' ->> 'id')::uuid) ->> 'cancel')::boolean, 'kill switch: the worker is told to stop');
select hermes_test38.ok(public.hermes_claim_job(repeat('2', 64), repeat('8', 64)) ->> 'enabled' = 'false', 'kill switch: no new job is handed out');
set role authenticated;
select set_test_claims('38000000-0000-0000-0000-00000000000a', '{"session_id":"sess-browser"}');
select hermes_test38.ok(public.hermes_approve_begin((hermes_test38.get('r3') -> 'request' ->> 'id')::uuid) ->> 'code' = 'hermes_disabled', 'kill switch: nothing can be approved');
select hermes_test38.ok((public.hermes_status() ->> 'enabled')::boolean = false, 'the web app can read that the assistant is off');
set role anon;
select clear_test_user();
select hermes_test38.expect_error($q$select public.hermes_status()$q$, '42501');
select hermes_test38.expect_error($q$select public.hermes_approve_begin(gen_random_uuid())$q$, '42501');
select hermes_test38.ok(true, 'anon can call nothing');
reset role;
update public.hermes_settings set enabled = true;
select hermes_test38.ok(public.hermes_revoke_worker((hermes_test38.get('w1') #>> '{}')::uuid), 'the owner revokes worker 1');
set role service_role;
select hermes_test38.ok(public.hermes_worker_heartbeat(repeat('1', 64), 'win32', '0.1.0', 'mock') ->> 'code' = 'unauthorized', 'worker authentication: a revoked worker is refused');
select hermes_test38.ok(public.hermes_complete_job(repeat('1', 64), (hermes_test38.get('jb') -> 'job' ->> 'id')::uuid, '{"text":"x"}') ->> 'code' = 'unauthorized', 'and cannot report a result');
select hermes_test38.ok(public.hermes_job_tool_context(repeat('7', 64), 'list_classrooms') ->> 'code' = 'unauthorized', 'and the tool token of the job it held is gone');
reset role;

-- ── 15. nothing reached a student before approval ────────────────────
select hermes_test38.ok((select count(*) from public.notifications where recipient_user_id = '38000000-0000-0000-0000-00000000000e')
  = (hermes_test38.get('n_student_notifications'))::text::bigint, 'score protection: after every proposal above, the student account received no new notification');
select hermes_test38.ok((select count(*) = 0 from public.assignment_submissions where student_id = '38000000-0002-0000-0000-000000000001'),
  'score protection: the proposed score of 8 was never written by the database functions — only the approved executor writes it');

do $$ begin raise notice 'ALL 0038 HERMES GATEWAY TESTS PASSED'; end $$;
