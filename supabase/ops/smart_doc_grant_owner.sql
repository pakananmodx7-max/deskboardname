-- KrunameClass / Class N — Smart Documents owner-only release, STEP 4:
-- put the owner's own account on the access list (smart_doc_access, 0041).
--
-- DATA ONLY. Edit ONE line before running: replace <อีเมลเจ้าของ> with the
-- e-mail the owner signs in with. Do not save the edited file anywhere else.
-- Refuses (and changes nothing) if 0041 is missing, the e-mail was not
-- replaced, or no such account exists. Running it twice changes nothing.
-- Undo: delete from public.smart_doc_access where profile_id = '<id shown below>';
begin;

do $grant$
declare
  v_email text := '<อีเมลเจ้าของ>';
  v_id uuid;
  v_count integer;
begin
  if to_regclass('public.smart_doc_access') is null then
    raise exception 'Install migration 0041 first. Nothing was changed.';
  end if;
  if v_email like '<%' or position('@' in v_email) = 0 then
    raise exception 'Replace <อีเมลเจ้าของ> with the owner''s sign-in e-mail. Nothing was changed.';
  end if;
  select count(*) into v_count from auth.users where lower(email) = lower(btrim(v_email));
  if v_count <> 1 then
    raise exception 'Found % accounts with that e-mail (need exactly 1). Nothing was changed.', v_count;
  end if;
  select u.id into v_id from auth.users u join public.profiles p on p.id = u.id where lower(u.email) = lower(btrim(v_email));
  if v_id is null then
    raise exception 'The account exists but has no profile row. Nothing was changed.';
  end if;
  insert into public.smart_doc_access (profile_id, note) values (v_id, 'owner') on conflict (profile_id) do nothing;
  select count(*) into v_count from public.smart_doc_access;
  if v_count > 1 then
    raise notice 'NOTE: % accounts are on the list now — owner-only means exactly 1. Check before going on.', v_count;
  end if;
end
$grant$;

commit;

select a.profile_id, a.note, a.granted_at from public.smart_doc_access a order by a.granted_at;
