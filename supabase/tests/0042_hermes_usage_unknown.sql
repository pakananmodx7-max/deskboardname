-- Regression test: 0042_hermes_usage_unknown.sql (Phase 6, P0-B.5)
-- DEV-ONLY: disposable local PostgreSQL + shim + migrations through 0042
-- (scripts/verify-migrations-local.sh). Never run on Supabase. Synthetic data.
\set ON_ERROR_STOP 1

create schema if not exists hermes_test42;
create or replace function hermes_test42.ok(p_cond boolean, p_label text)
returns void language plpgsql as $$
begin
  if p_cond is distinct from true then raise exception 'FAILED: %', p_label; end if;
  raise notice 'ok - %', p_label;
end $$;

insert into auth.users (id, email, raw_app_meta_data) values
  ('42000000-0000-0000-0000-00000000000a', 'owner42@example.com', '{"krunameclass_allow_teacher":"true"}');
update public.hermes_settings set enabled = true, web_jobs_enabled = true, max_jobs_per_hour = 600, max_active_jobs = 20;
select public.hermes_register_worker_for('W42', repeat('4', 64), '42000000-0000-0000-0000-00000000000a');

-- one job per usage shape a runtime can send: submit → claim → complete, then read what was stored
create or replace function hermes_test42.run(p_n integer, p_usage jsonb) returns text language plpgsql as $$
declare
  v_job uuid;
  v_done jsonb;
  v_row public.hermes_jobs;
begin
  v_job := (public.hermes_submit_job('42000000-0000-0000-0000-00000000000a', 'assistant', 'q ' || p_n, '{}'::jsonb, '{}', lpad(p_n::text, 32, 'a')) #>> '{job,id}')::uuid;
  perform public.hermes_claim_job(repeat('4', 64), lpad(p_n::text, 64, 'b'));
  v_done := public.hermes_complete_job(repeat('4', 64), v_job, '{"text":"answer"}'::jsonb, p_usage);
  select * into v_row from public.hermes_jobs where id = v_job;
  return concat_ws('|', v_done ->> 'ok', v_row.status, coalesce(v_row.input_tokens::text, 'NULL'), coalesce(v_row.output_tokens::text, 'NULL'), coalesce(v_row.duration_ms::text, 'NULL'), coalesce(v_row.model, 'NULL'));
end $$;

select hermes_test42.ok(hermes_test42.run(1, '{"input_tokens": 13583, "output_tokens": 40, "duration_ms": 3000, "model": "m"}') = 'true|succeeded|13583|40|3000|m', 'reported usage is stored as reported');
select hermes_test42.ok(hermes_test42.run(2, null) = 'true|succeeded|NULL|NULL|0|NULL', 'no usage at all: tokens are NULL (unknown), not 0 (the duration column is not part of this change)');
select hermes_test42.ok(hermes_test42.run(3, '{"duration_ms": 2500, "model": "m"}') = 'true|succeeded|NULL|NULL|2500|m', 'usage without token counts: tokens NULL, the duration and model are kept');
select hermes_test42.ok(hermes_test42.run(4, '{"input_tokens": 0, "output_tokens": 0, "duration_ms": 900}') = 'true|succeeded|NULL|NULL|900|NULL', 'a runtime that says 0 prompt tokens for an answered job did not count them: NULL');
select hermes_test42.ok(hermes_test42.run(5, '{"input_tokens": 500, "duration_ms": 1}') = 'true|succeeded|500|NULL|1|NULL', 'prompt tokens known, completion tokens missing: 500 and NULL');
select hermes_test42.ok(hermes_test42.run(6, '{"input_tokens": 500, "output_tokens": 0}') = 'true|succeeded|500|0|0|NULL', 'a real 0 for completion tokens next to real prompt tokens stays 0');
select hermes_test42.ok((select count(*) from public.hermes_jobs where status = 'succeeded' and input_tokens = 0) = 0, 'no succeeded job carries 0 prompt tokens');
select hermes_test42.ok((select coalesce(sum(input_tokens), 0) from public.hermes_jobs where user_id = '42000000-0000-0000-0000-00000000000a') = 14583, 'sums add only what was reported (13583 + 500 + 500)');

do $$ begin raise notice 'ALL 0042 USAGE TESTS PASSED'; end $$;
