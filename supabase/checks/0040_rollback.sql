-- Undo 0040_hermes_web_assistant.sql: the three functions go back to their 0038
-- definitions, and the worker binding is removed. Workers registered for a
-- teacher are revoked first (an unbound worker must not inherit their role).
begin;
update public.hermes_workers set status = 'revoked', revoked_at = now() where user_id is not null and status = 'active';
drop function if exists public.hermes_register_worker_for(text, text, uuid);

create or replace function public.hermes_worker_heartbeat(p_token_hash text, p_platform text, p_version text, p_adapter text)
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

create or replace function public.hermes_claim_job(p_token_hash text, p_tool_token_hash text)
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

create or replace function public.hermes_status()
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

alter table public.hermes_workers drop column if exists user_id;
commit;
