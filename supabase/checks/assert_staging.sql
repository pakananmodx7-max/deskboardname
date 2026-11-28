-- KrunameClass — environment identity check: "is this the STAGING database?"
--
-- READ-ONLY. Paste this block at the TOP of any SQL you run for the
-- Smart Documents work (migrations, seed, tests) in the Supabase SQL
-- editor. The editor runs the whole text as one request, so if this
-- raises, nothing after it runs.
--
-- It passes only on a database that was marked with
-- supabase/staging/01_mark_as_staging.sql. Production is never marked,
-- so on Production it always fails — before anything else executes.
--
-- See docs/smart-documents/STAGING_PLAN.md ("Before every migration").

do $$
declare
  v_env jsonb;
begin
  select value into v_env from public.app_settings where key = 'environment';

  if v_env is null or v_env ->> 'name' is distinct from 'staging' then
    raise exception
      'STOP: this is not the staging database (app_settings.environment = %). Nothing was run.',
      coalesce(v_env::text, 'missing');
  end if;

  raise notice 'Environment check passed: STAGING (marked %).', v_env ->> 'marked_at';
end;
$$;
