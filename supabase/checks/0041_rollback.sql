-- KrunameClass — ROLLBACK of migration 0041 (Smart Documents access list).
-- smart_doc_enabled() goes back to its 0034 definition (one global switch),
-- the list and the 'restricted' setting are removed. Nothing else changes.
-- NOTE: after this, enabled = true means on for EVERY teacher again.
begin;

create or replace function public.smart_doc_enabled()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select value::text = 'true' from public.smart_doc_settings where key = 'enabled'), false)
$$;

comment on function public.smart_doc_enabled() is
  'Smart Documents feature flag (smart_doc_settings.enabled). Fails closed.';

delete from public.smart_doc_settings where key = 'restricted';
drop table if exists public.smart_doc_access;

commit;
