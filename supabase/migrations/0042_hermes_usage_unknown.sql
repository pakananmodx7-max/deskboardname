-- KrunameClass / Class N — Hermes job usage: "unknown" is not zero (Phase 6, P0-B.5)
--
-- STATUS: PREPARED, NOT APPLIED. Run by the owner after review:
--   supabase/checks/0042_precheck.sql → this file → supabase/checks/0042_postcheck.sql
-- Undo: supabase/checks/0042_rollback.sql. Requires 0038.
--
-- WHY. hermes_complete_job (0038) stored the runtime's token counts with
-- greatest(0, value). In PostgreSQL greatest(0, NULL) is 0, so a job whose
-- runtime reported no usage was recorded as "0 tokens" — indistinguishable from
-- a free answer, and wrong in every sum. On Production (2026-12-01) one
-- succeeded job shows 0 / 0.
--
-- WHAT. Only that function changes, and only the two token columns: a missing
-- or non-positive prompt-token count is stored as NULL for both. Every other
-- line of the function is the 0038 text (a CI test compares them). No table,
-- policy, grant or row is touched; rows already stored are corrected by the
-- last statement, which sets the 0 / 0 of SUCCEEDED jobs to NULL — the same
-- meaning, and reversible by the rollback only for rows completed afterwards.
begin;

do $$
begin
  if to_regprocedure('public.hermes_complete_job(text,uuid,jsonb,jsonb)') is null then
    raise exception '0042 needs migration 0038 (hermes_complete_job). Nothing was changed.';
  end if;
  if pg_get_functiondef('public.hermes_complete_job(text,uuid,jsonb,jsonb)'::regprocedure) like '%0042: unknown usage is stored as NULL%' then
    raise exception '0042 is already applied. Nothing was changed.';
  end if;
end $$;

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
         -- 0042: unknown usage is stored as NULL, never as 0. A runtime that reports no usage (or 0
         -- prompt tokens, which no answered call can have) used to become 0 through greatest(0, NULL).
         input_tokens = case when (v_usage ->> 'input_tokens')::integer > 0 then (v_usage ->> 'input_tokens')::integer end,
         output_tokens = case when (v_usage ->> 'input_tokens')::integer > 0 and (v_usage ->> 'output_tokens')::integer >= 0 then (v_usage ->> 'output_tokens')::integer end,
         duration_ms = greatest(0, (v_usage ->> 'duration_ms')::integer)
   where id = p_job_id;
  insert into public.hermes_job_events (job_id, user_id, worker_id, event, detail)
  values (p_job_id, v_job.user_id, v_id, 'complete', jsonb_build_object('tool_calls', v_job.tool_calls));
  return jsonb_build_object('ok', true, 'status', 'succeeded');
end;
$$;

-- rows written before this migration: a succeeded job with 0 prompt tokens never had a count
update public.hermes_jobs set input_tokens = null, output_tokens = null
 where status = 'succeeded' and input_tokens = 0;

commit;
