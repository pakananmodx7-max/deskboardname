-- KrunameClass / Class N — Smart Documents owner-only release, STEP 7:
-- switch Smart Documents on — which, after 0041, means on ONLY for the
-- accounts on smart_doc_access.
--
-- Refuses (and changes nothing) unless ALL of these hold:
--   0036 installed · 0041 installed and smart_doc_enabled() consults the list ·
--   restricted = true · at least one account listed · the five built-in templates installed.
-- So it cannot open Smart Documents to every teacher by mistake.
-- Undo at once: supabase/ops/smart_doc_disable.sql (off for everyone; no data is lost).
begin;

do $enable$
declare
  v_listed integer;
  v_templates integer;
begin
  if to_regclass('public.smart_doc_template_verifications') is null then
    raise exception 'Migration 0036 is not installed. Nothing was changed.';
  end if;
  if to_regclass('public.smart_doc_access') is null
     or pg_get_functiondef('public.smart_doc_enabled()'::regprocedure) not like '%smart_doc_access%' then
    raise exception 'Migration 0041 is not installed. Enabling now would open Smart Documents to EVERY teacher. Nothing was changed.';
  end if;
  if coalesce((select value::text from public.smart_doc_settings where key = 'restricted'), '') <> 'true' then
    raise exception 'restricted is not true — this would open Smart Documents to every teacher. Nothing was changed.';
  end if;
  select count(*) into v_listed from public.smart_doc_access;
  if v_listed = 0 then
    raise exception 'Nobody is on smart_doc_access — run supabase/ops/smart_doc_grant_owner.sql first. Nothing was changed.';
  end if;
  select count(*) into v_templates from public.smart_doc_template_versions where notes like 'built-in:%' and status = 'verified';
  if v_templates < 5 then
    raise exception 'Built-in templates installed: % of 5 — run supabase/seeds/smart_doc_builtin_templates.sql first. Nothing was changed.', v_templates;
  end if;
  if v_listed > 1 then
    raise notice 'NOTE: % accounts are on the list; all of them get Smart Documents.', v_listed;
  end if;
  update public.smart_doc_settings set value = 'true'::jsonb where key = 'enabled';
end
$enable$;

commit;

select key, value from public.smart_doc_settings where key in ('enabled', 'restricted') order by key;
