-- KrunameClass / Class N — Smart Documents owner-only release, STEP 6 (only if needed):
-- make the owner (the account on smart_doc_access) the school_admin of the school.
--
-- Run ONLY when the readiness check (supabase/checks/smart_doc_owner_release_check.sql)
-- shows O2 = false. DATA ONLY. Refuses unless there is exactly one school and
-- exactly one account on the access list. Running it twice changes nothing.
-- Why it matters: the staff directory, signers and school profile are read and
-- edited per school (0035 RLS) — without membership the owner sees no staff.
-- Undo (only if this script added the row): delete from public.smart_doc_school_members
--   where school_id = '<school id shown below>' and profile_id = '<owner id shown below>';
begin;

do $member$
declare
  v_owner uuid;
  v_school uuid;
  v_n integer;
begin
  if to_regclass('public.smart_doc_access') is null then
    raise exception 'Install migration 0041 and add the owner first. Nothing was changed.';
  end if;
  select count(*) into v_n from public.smart_doc_access;
  if v_n <> 1 then raise exception 'Need exactly one account on smart_doc_access (found %). Nothing was changed.', v_n; end if;
  select profile_id into v_owner from public.smart_doc_access;
  select count(*) into v_n from public.smart_doc_schools;
  if v_n <> 1 then raise exception 'Need exactly one school (found %). Choose the school by hand instead. Nothing was changed.', v_n; end if;
  select id into v_school from public.smart_doc_schools;
  insert into public.smart_doc_school_members (school_id, profile_id, role) values (v_school, v_owner, 'school_admin')
  on conflict (school_id, profile_id) do update set role = 'school_admin' where public.smart_doc_school_members.role <> 'school_admin';
end
$member$;

commit;

select m.school_id, m.profile_id, m.role from public.smart_doc_school_members m join public.smart_doc_access a on a.profile_id = m.profile_id;
