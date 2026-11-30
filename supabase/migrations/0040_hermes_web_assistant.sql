-- KrunameClass / Class N — Phase 6C: the web assistant on the existing queue
--
-- STATUS: PREPARED, NOT APPLIED. Requires 0038 (hermes_* queue). Run by the
-- owner after 0038 and 0039. Undo: supabase/checks/0040_rollback.sql.
--
-- WHY. The Hermes runtime on the owner's VPS calls Class N through its own
-- MCP bridge, which is linked to ONE teacher (the connection token). A web
-- job run by that runtime therefore reads and proposes AS THAT TEACHER,
-- whoever queued the job. So a worker that sits next to such a runtime must
-- only ever be handed that teacher's jobs.
--
-- WHAT IT ADDS / CHANGES — nothing else:
--   hermes_workers.user_id            the one teacher a worker serves
--                                     (null = a worker whose runtime calls
--                                     tools with the job's own token: tests)
--   hermes_register_worker_for(...)   registers a worker for one teacher
--   hermes_worker_heartbeat           + 'scope' ('user' | 'any') in the reply
--   hermes_claim_job                  a bound worker is handed only its own
--                                     teacher's jobs; an 'assistant' job is
--                                     handed only to a bound worker; the job
--                                     carries the last turns of its
--                                     conversation (short, the user's own)
--   hermes_status()                   worker_online = a worker that serves
--                                     the CALLER is online; worker_registered
--                                     = one exists for the caller at all
-- No table of class data is touched. No cron, no notification.

begin;

do $$
begin
  if to_regclass('public.hermes_workers') is null or to_regclass('public.hermes_jobs') is null then
    raise exception '0040 cannot be applied; 0038 (hermes_workers, hermes_jobs) is not installed. Nothing was changed.';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'hermes_workers' and column_name = 'user_id') then
    raise exception '0040 is already applied (hermes_workers.user_id exists). Nothing was changed.';
  end if;
end;
$$;

alter table public.hermes_workers add column user_id uuid references public.profiles (id) on delete cascade;

-- The owner runs this in the SQL Editor with the hash the worker printed on
-- its own machine and the id of the teacher whose runtime it sits next to.
create function public.hermes_register_worker_for(p_label text, p_token_hash text, p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.profiles p where p.id = p_user_id and p.role = 'teacher') then
    raise exception 'a worker can only serve a teacher account' using errcode = '22023';
  end if;
  insert into public.hermes_workers (label, token_hash, user_id) values (btrim(p_label), p_token_hash, p_user_id) returning id into v_id;
  insert into public.hermes_job_events (worker_id, user_id, event) values (v_id, p_user_id, 'worker_register');
  return v_id;
end;
$$;

create or replace function public.hermes_worker_heartbeat(p_token_hash text, p_platform text, p_version text, p_adapter text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid := public.hermes_worker_id(p_token_hash);
  v_set public.hermes_settings;
  v_user uuid;
begin
  if v_id is null then
    return jsonb_build_object('ok', false, 'code', 'unauthorized');
  end if;
  select * into v_set from public.hermes_settings where id;
  update public.hermes_workers
     set last_heartbeat_at = now(), platform = left(p_platform, 40), version = left(p_version, 40), adapter = left(p_adapter, 40)
   where id = v_id
  returning user_id into v_user;
  -- the worker learns only WHETHER it is bound, never to whom
  return jsonb_build_object('ok', true, 'worker_id', v_id,
    'enabled', coalesce(v_set.enabled, false) and coalesce(v_set.web_jobs_enabled, false),
    'lease_seconds', v_set.lease_seconds,
    'scope', case when v_user is null then 'any' else 'user' end);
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
  v_user uuid;
  v_set public.hermes_settings;
  v_job public.hermes_jobs;
  v_history jsonb;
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
  select w.user_id into v_user from public.hermes_workers w where w.id = v_id;

  perform public.hermes_reap_jobs();

  if exists (select 1 from public.hermes_jobs j where j.worker_id = v_id and j.status = 'running') then
    return jsonb_build_object('ok', false, 'code', 'busy');
  end if;

  select * into v_job from public.hermes_jobs
   where status = 'queued' and not_before <= now()
     and (v_user is null or user_id = v_user)
     and (kind <> 'assistant' or v_user is not null)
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

  -- the last finished turns of THIS conversation of THIS user, oldest first, cut short (token budget)
  select coalesce(jsonb_agg(jsonb_build_object('prompt', h.prompt, 'reply', h.reply) order by h.created_at), '[]'::jsonb) into v_history
    from (select left(j.prompt, 500) as prompt, left(coalesce(j.result ->> 'text', ''), 800) as reply, j.created_at
            from public.hermes_jobs j
           where j.user_id = v_job.user_id and j.conversation_id = v_job.conversation_id
             and j.status = 'succeeded' and j.created_at < v_job.created_at
           order by j.created_at desc
           limit 4) h;

  -- the worker gets no user id: an opaque key keeps one user's conversation
  -- apart from another's inside the runtime
  return jsonb_build_object('ok', true, 'enabled', true, 'job', jsonb_build_object(
    'id', v_job.id, 'kind', v_job.kind, 'prompt', v_job.prompt, 'context', v_job.context,
    'allowed_tools', to_jsonb(v_job.allowed_tools), 'attempt', v_job.attempt,
    'deadline_at', v_job.deadline_at, 'lease_expires_at', v_job.lease_expires_at, 'lease_seconds', v_set.lease_seconds,
    'max_tool_calls', v_job.max_tool_calls, 'history', v_history,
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
    'worker_online', exists (select 1 from public.hermes_workers w
                              where w.status = 'active' and w.last_heartbeat_at > now() - interval '2 minutes'
                                and (w.user_id is null or w.user_id = auth.uid())),
    -- a worker exists for the caller at all (online or not): the web shows the assistant only then
    'worker_registered', exists (select 1 from public.hermes_workers w
                                  where w.status = 'active' and (w.user_id is null or w.user_id = auth.uid())),
    'write_tools', coalesce((select jsonb_agg(t.name order by t.name) from public.hermes_tools t where t.access = 'write' and t.enabled), '[]'::jsonb))
  from public.hermes_settings s where s.id
$$;

revoke all on function public.hermes_register_worker_for(text, text, uuid) from public, anon, authenticated;
grant execute on function public.hermes_register_worker_for(text, text, uuid) to service_role;

commit;
