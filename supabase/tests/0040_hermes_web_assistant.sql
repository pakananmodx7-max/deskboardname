-- Regression test: 0040_hermes_web_assistant.sql (Phase 6C)
-- DEV-ONLY: disposable local PostgreSQL + shim + migrations through 0040
-- (scripts/verify-migrations-local.sh). Never run on Supabase. Synthetic data.
--
-- A, B = teachers. WA = a worker bound to A (it sits next to A's runtime).
-- WU = an unbound worker (its runtime calls tools with the job's own token).
\set ON_ERROR_STOP 1

create schema if not exists hermes_test40;
create or replace function hermes_test40.ok(p_cond boolean, p_label text)
returns void language plpgsql as $$
begin
  if p_cond is distinct from true then raise exception 'FAILED: %', p_label; end if;
  raise notice 'ok - %', p_label;
end $$;
create table hermes_test40.kv (key text primary key, val jsonb);
create or replace function hermes_test40.put(p_key text, p_val jsonb) returns jsonb language sql as $$
  insert into hermes_test40.kv values (p_key, p_val) on conflict (key) do update set val = excluded.val returning val
$$;
create or replace function hermes_test40.get(p_key text) returns jsonb language sql stable as $$ select val from hermes_test40.kv where key = p_key $$;
grant usage on schema hermes_test40 to anon, authenticated, service_role;
grant all on hermes_test40.kv to anon, authenticated, service_role;
grant execute on all functions in schema hermes_test40 to anon, authenticated, service_role;

insert into auth.users (id, email, raw_app_meta_data) values
  ('40000000-0000-0000-0000-00000000000a', 'a40@example.com', '{"krunameclass_allow_teacher":"true"}'),
  ('40000000-0000-0000-0000-00000000000b', 'b40@example.com', '{"krunameclass_allow_teacher":"true"}');
update public.hermes_settings set enabled = true, web_jobs_enabled = true, max_active_jobs = 10;

select hermes_test40.ok(public.hermes_register_worker_for('WA', repeat('a', 64), '40000000-0000-0000-0000-00000000000a') is not null, 'a worker is registered for teacher A');
select hermes_test40.ok(public.hermes_register_worker('WU', repeat('c', 64)) is not null, 'an unbound worker (0038 function) still registers');
do $$ begin
  begin
    perform public.hermes_register_worker_for('bad', repeat('d', 64), gen_random_uuid());
    raise exception 'FAILED: a worker for a non-teacher was accepted';
  exception when sqlstate '22023' then raise notice 'ok - a worker cannot be registered for an account that is not a teacher';
  end;
end $$;

select hermes_test40.ok(public.hermes_worker_heartbeat(repeat('a', 64), 'p', 'v', 'api') ->> 'scope' = 'user', 'heartbeat tells a bound worker it is bound (not to whom)');
select hermes_test40.ok(not (public.hermes_worker_heartbeat(repeat('a', 64), 'p', 'v', 'api') ? 'user_id'), 'the heartbeat reply carries no user id');
select hermes_test40.ok(public.hermes_worker_heartbeat(repeat('c', 64), 'p', 'v', 'mock') ->> 'scope' = 'any', 'heartbeat tells an unbound worker its scope is any');

-- status is per caller
set role authenticated;
select public.set_test_user('40000000-0000-0000-0000-00000000000b');
reset role;
update public.hermes_workers set last_heartbeat_at = now() - interval '10 minutes' where label = 'WU';
set role authenticated;
select hermes_test40.ok((public.hermes_status() ->> 'worker_online')::boolean = false, 'teacher B: no worker serves B (A''s worker does not count)');
select public.set_test_user('40000000-0000-0000-0000-00000000000a');
select hermes_test40.ok((public.hermes_status() ->> 'worker_online')::boolean = true, 'teacher A: the worker bound to A is online');
reset role;

-- B queues first, A second: the bound worker must skip B's job
select hermes_test40.put('jb', public.hermes_submit_job('40000000-0000-0000-0000-00000000000b', 'assistant', 'B asks', '{}'::jsonb, '{}', repeat('b', 32)));
select hermes_test40.put('ja1', public.hermes_submit_job('40000000-0000-0000-0000-00000000000a', 'assistant', 'A asks 1', '{}'::jsonb, '{}', repeat('1', 32)));
select hermes_test40.ok(public.hermes_claim_job(repeat('c', 64), repeat('e', 64)) -> 'job' = 'null'::jsonb, 'an unbound worker is never handed an assistant job (its runtime would act as someone else)');
select hermes_test40.put('c1', public.hermes_claim_job(repeat('a', 64), repeat('e', 64)));
select hermes_test40.ok(hermes_test40.get('c1') #>> '{job,id}' = hermes_test40.get('ja1') #>> '{job,id}', 'the worker bound to A is handed A''s job, although B''s was queued first');
select hermes_test40.ok(hermes_test40.get('c1') #> '{job,history}' = '[]'::jsonb and not (hermes_test40.get('c1') -> 'job' ? 'user_id'), 'a first turn carries an empty history and no user id');
select hermes_test40.ok(public.hermes_complete_job(repeat('a', 64), (hermes_test40.get('ja1') #>> '{job,id}')::uuid, '{"text":"answer one"}'::jsonb, null) ->> 'ok' = 'true', 'A''s job completes');
select hermes_test40.ok(public.hermes_claim_job(repeat('a', 64), repeat('f', 64)) -> 'job' = 'null'::jsonb, 'with only B''s job left, the worker bound to A is handed nothing');
select hermes_test40.ok((select status from public.hermes_jobs where id = (hermes_test40.get('jb') #>> '{job,id}')::uuid) = 'queued', 'B''s job stays queued (it will expire unanswered) — it was never run as A');

-- second turn of the same conversation carries the first; another conversation does not
select hermes_test40.put('ja2', public.hermes_submit_job('40000000-0000-0000-0000-00000000000a', 'assistant', 'A asks 2', '{}'::jsonb, '{}', repeat('2', 32),
  (hermes_test40.get('ja1') #>> '{job,conversation_id}')::uuid));
select hermes_test40.put('c2', public.hermes_claim_job(repeat('a', 64), repeat('0', 64)));
select hermes_test40.ok(hermes_test40.get('c2') #>> '{job,history,0,prompt}' = 'A asks 1' and hermes_test40.get('c2') #>> '{job,history,0,reply}' = 'answer one', 'the next turn carries the previous question and answer');
select hermes_test40.ok(hermes_test40.get('c2') #>> '{job,session_key}' = hermes_test40.get('c1') #>> '{job,session_key}', 'both turns share one opaque session key');
select public.hermes_complete_job(repeat('a', 64), (hermes_test40.get('ja2') #>> '{job,id}')::uuid, '{"text":"answer two"}'::jsonb, null);
select hermes_test40.put('ja3', public.hermes_submit_job('40000000-0000-0000-0000-00000000000a', 'assistant', 'A new chat', '{}'::jsonb, '{}', repeat('3', 32)));
select hermes_test40.put('c3', public.hermes_claim_job(repeat('a', 64), repeat('5', 64)));
select hermes_test40.ok(hermes_test40.get('c3') #> '{job,history}' = '[]'::jsonb and hermes_test40.get('c3') #>> '{job,session_key}' <> hermes_test40.get('c1') #>> '{job,session_key}', 'a new conversation starts with no history and its own session key');

-- an unbound worker still serves the other kinds for anyone (tools go through the gateway as the job's own user)
select hermes_test40.put('jb2', public.hermes_submit_job('40000000-0000-0000-0000-00000000000b', 'chat', 'B chat', '{}'::jsonb, '{}', repeat('4', 32)));
update public.hermes_workers set last_heartbeat_at = now() where label = 'WU';
select hermes_test40.ok(public.hermes_claim_job(repeat('c', 64), repeat('6', 64)) #>> '{job,id}' = hermes_test40.get('jb2') #>> '{job,id}', 'an unbound worker is still handed a job of another kind');

do $$ begin raise notice 'ALL 0040 WEB ASSISTANT TESTS PASSED'; end $$;
