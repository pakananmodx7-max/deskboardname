-- KrunameClass / Class N — Smart Documents: who may use it (Phase 6D)
--
-- STATUS: PREPARED, NOT APPLIED. Run by the owner after review:
--   supabase/checks/0041_precheck.sql → this file → supabase/checks/0041_postcheck.sql
-- Undo: supabase/checks/0041_rollback.sql. Requires 0034.
--
-- WHY. smart_doc_settings.enabled switches Smart Documents on for EVERY
-- teacher at once. The first release is for the owner only, so the switch
-- becomes per person: on for an account only when the feature is enabled
-- AND that account is on the access list.
--
-- HOW. Every policy and function of 0034–0036 already asks one question —
-- smart_doc_enabled() (through smart_doc_is_staff / _is_admin /
-- _require_staff). Only that function changes; no policy, table or row of
-- Smart Documents is touched, so Row Level Security and the school scope of
-- the staff directory work exactly as before for whoever is let in.
--
--   smart_doc_access            the accounts let in (no policy: nobody reads
--                               or writes it through the API)
--   smart_doc_settings.restricted = true
--                               the default after this migration. Setting it
--                               to false later opens Smart Documents to all
--                               staff again (the behaviour before 0041).
--   smart_doc_enabled()         enabled AND (not restricted OR caller listed)
--
-- After this migration NOBODY is on the list: the owner adds their own
-- account by SQL (see the runbook). Fails closed: no session, an unknown
-- account, or a missing settings row all mean "off".

begin;

do $$
begin
  if to_regclass('public.smart_doc_settings') is null or to_regprocedure('public.smart_doc_enabled()') is null then
    raise exception '0041 cannot be applied; 0034 (smart_doc_settings, smart_doc_enabled) is not installed. Nothing was changed.';
  end if;
  if to_regclass('public.smart_doc_access') is not null then
    raise exception '0041 is already applied (smart_doc_access exists). Nothing was changed.';
  end if;
end;
$$;

create table public.smart_doc_access (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  note text not null default '' check (char_length(note) <= 200),
  granted_at timestamptz not null default now()
);
alter table public.smart_doc_access enable row level security;
-- deliberately no policies: the list is managed in the SQL Editor only
revoke all on table public.smart_doc_access from anon, authenticated;

insert into public.smart_doc_settings (key, value) values ('restricted', 'true'::jsonb)
on conflict (key) do nothing;

create or replace function public.smart_doc_enabled()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select value::text = 'true' from public.smart_doc_settings where key = 'enabled'), false)
     and (
       -- only an explicit "false" opens the feature to all staff; anything else keeps the list in force
       coalesce((select value::text = 'false' from public.smart_doc_settings where key = 'restricted'), false)
       or exists (select 1 from public.smart_doc_access a where a.profile_id = auth.uid())
     )
$$;

comment on function public.smart_doc_enabled() is
  'Smart Documents is on FOR THE CALLER: smart_doc_settings.enabled and (not restricted or the caller is in smart_doc_access). Fails closed.';

commit;
