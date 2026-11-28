-- KrunameClass — ROLLBACK of migration 0035 (school profile, organization
-- structure, staff directory). Removes ONLY what 0035 created; 0034 and all
-- earlier objects/data are untouched.
--
-- It DELETES the staff directory, school profile, departments, import
-- history and directory audit log. Refuses while the smart-doc-assets bucket
-- still holds files (delete them in Dashboard → Storage first).
--
-- Supabase blocks DELETE on storage.* tables from SQL, so the empty bucket
-- row is NOT deleted here: afterwards delete bucket "smart-doc-assets" in
-- Dashboard → Storage (⋯ → Delete bucket). Then run 0035_precheck.sql:
-- every 'required' row must be true again and B1 must equal the original.

begin;

do $$
begin
  if to_regclass('storage.objects') is not null
     and exists (select 1 from storage.objects where bucket_id = 'smart-doc-assets') then
    raise exception 'Rollback refused: bucket smart-doc-assets still has % file(s). Empty it via Storage first.',
      (select count(*) from storage.objects where bucket_id = 'smart-doc-assets');
  end if;
end;
$$;

drop policy if exists smart_doc_assets_select on storage.objects;
drop policy if exists smart_doc_assets_insert on storage.objects;
drop policy if exists smart_doc_assets_delete on storage.objects;

drop function if exists public.smart_doc_import_staff(uuid, text, text, jsonb, jsonb, boolean);
drop function if exists public.smart_doc_find_profile(uuid, text);
drop function if exists public.smart_doc_delete_staff(uuid);
drop function if exists public.smart_doc_save_staff(uuid, uuid, jsonb, date, text);

drop table if exists public.smart_doc_directory_audit;
drop table if exists public.smart_doc_staff_imports;
drop table if exists public.smart_doc_school_signers;
drop table if exists public.smart_doc_staff_history;
drop table if exists public.smart_doc_staff_assignments;
drop table if exists public.smart_doc_staff;
drop table if exists public.smart_doc_org_units;
drop table if exists public.smart_doc_learning_areas;
drop table if exists public.smart_doc_school_members;
drop table if exists public.smart_doc_schools;

drop function if exists public.smart_doc_members_guard();
drop function if exists public.smart_doc_same_school_guard();
drop function if exists public.smart_doc_org_units_guard();
drop function if exists public.smart_doc_directory_audit_trigger();
drop function if exists public.smart_doc_directory_log(text, text, uuid, uuid, jsonb);
drop function if exists public.smart_doc_validate_staff(jsonb);
drop function if exists public.smart_doc_school_role_for_path(text);
drop function if exists public.smart_doc_org_unit_school(uuid);
drop function if exists public.smart_doc_staff_school(uuid);
drop function if exists public.smart_doc_can_edit_school(uuid);
drop function if exists public.smart_doc_school_role(uuid);

commit;
