-- KrunameClass — ROLLBACK of migration 0042: hermes_complete_job goes back to its 0038 text.
-- Rows are not changed back: a NULL that 0042 wrote for "unknown" stays NULL (it never was a real 0).
begin;

create or replace function public.hermes_complete_job(p_token_hash text, p_job_id uuid, p_result jsonb, p_usage jsonb default null)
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

commit;
