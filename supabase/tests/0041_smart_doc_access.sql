-- Regression test: 0041_smart_doc_access.sql (Phase 6D)
-- DEV-ONLY: disposable PostgreSQL + shim + migrations through 0041. Synthetic data.
-- O = the owner (on the list) · T = another teacher · S = a student.
\set ON_ERROR_STOP 1
create schema if not exists smart_doc_test41;
grant usage on schema smart_doc_test41 to anon, authenticated, service_role;
create or replace function smart_doc_test41.ok(p_cond boolean, p_label text) returns void language plpgsql as $$
begin
  if p_cond is distinct from true then raise exception 'FAILED: %', p_label; end if;
  raise notice 'ok - %', p_label;
end $$;
create or replace function smart_doc_test41.fails(p_sql text, p_label text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then raise notice 'ok - %', p_label; return; end;
  raise exception 'FAILED (it succeeded): %', p_label;
end $$;
grant execute on all functions in schema smart_doc_test41 to anon, authenticated, service_role;

insert into auth.users (id, email, raw_app_meta_data) values
  ('41000000-0000-0000-0000-00000000000a', 'owner41@example.com', '{"krunameclass_allow_teacher":"true"}'),
  ('41000000-0000-0000-0000-00000000000b', 'teacher41@example.com', '{"krunameclass_allow_teacher":"true"}'),
  ('41000000-0000-0000-0000-00000000000c', 'student41@example.com', '{}');
update public.smart_doc_settings set value = 'true'::jsonb where key = 'enabled';
set session_replication_role = replica;
insert into public.smart_doc_templates (id, owner_id, category_key, name, visibility) values
  ('41000000-0000-0000-0000-0000000000f1', '41000000-0000-0000-0000-00000000000a', 'memo', 'owner template', 'system'),
  ('41000000-0000-0000-0000-0000000000f2', '41000000-0000-0000-0000-00000000000b', 'memo', 'teacher template', 'private');
insert into public.smart_doc_template_versions (id, template_id, version, status, created_by, verified_by, verified_at) values
  ('41000000-0000-0000-0000-0000000000e1', '41000000-0000-0000-0000-0000000000f1', 1, 'verified', '41000000-0000-0000-0000-00000000000a', '41000000-0000-0000-0000-00000000000a', now());
insert into public.smart_doc_schools (id, name) values ('41000000-0000-0000-0000-0000000000d1', 'โรงเรียนทดสอบ 41');
insert into public.smart_doc_school_members (school_id, profile_id, role) values
  ('41000000-0000-0000-0000-0000000000d1', '41000000-0000-0000-0000-00000000000a', 'school_admin'),
  ('41000000-0000-0000-0000-0000000000d1', '41000000-0000-0000-0000-00000000000b', 'editor');
insert into public.smart_doc_staff (school_id, first_name, last_name) values ('41000000-0000-0000-0000-0000000000d1', 'บุคลากร', 'ทดสอบ');
set session_replication_role = origin;

-- right after the migration: enabled, restricted, nobody listed → off for everyone
set role authenticated;
select public.set_test_user('41000000-0000-0000-0000-00000000000a');
select smart_doc_test41.ok(not public.smart_doc_enabled() and not public.smart_doc_is_staff(), 'nobody on the list: Smart Documents is off even for the owner');
select smart_doc_test41.ok((select count(*) from public.smart_doc_templates) = 0, 'and the owner sees no template');
select smart_doc_test41.fails($q$select * from public.smart_doc_access$q$, 'a signed-in account cannot read the access list');
select smart_doc_test41.fails($q$insert into public.smart_doc_access (profile_id) values ('41000000-0000-0000-0000-00000000000a')$q$, 'a signed-in account cannot add itself to the list');
select smart_doc_test41.fails($q$update public.smart_doc_settings set value = 'false'::jsonb where key = 'restricted'$q$, 'a signed-in account cannot lift the restriction');
reset role;

insert into public.smart_doc_access (profile_id, note) values ('41000000-0000-0000-0000-00000000000a', 'owner');

-- the owner: everything of Smart Documents works, under the same RLS as before
set role authenticated;
select public.set_test_user('41000000-0000-0000-0000-00000000000a');
select smart_doc_test41.ok(public.smart_doc_enabled() and public.smart_doc_is_staff(), 'the listed owner: Smart Documents is on');
select smart_doc_test41.ok(exists (select 1 from public.smart_doc_templates where id = '41000000-0000-0000-0000-0000000000f1') and not exists (select 1 from public.smart_doc_templates where id = '41000000-0000-0000-0000-0000000000f2'), 'the owner sees the templates they may see (not the other teacher''s private one)');
select smart_doc_test41.ok((public.smart_doc_create_document('41000000-0000-0000-0000-0000000000e1', 'เอกสารของเจ้าของ')).id is not null, 'the owner creates a document');
select smart_doc_test41.ok((select count(*) from public.smart_doc_staff where school_id = '41000000-0000-0000-0000-0000000000d1') = 1, 'the owner reads the staff directory of their school');

-- another teacher, same school, a system template exists: still nothing
select public.set_test_user('41000000-0000-0000-0000-00000000000b');
select smart_doc_test41.ok(not public.smart_doc_enabled() and not public.smart_doc_is_staff(), 'another teacher: off');
select smart_doc_test41.ok((select count(*) from public.smart_doc_templates) = 0 and (select count(*) from public.smart_doc_documents) = 0, 'another teacher sees no template (not even their own or a system one) and no document');
select smart_doc_test41.ok((select count(*) from public.smart_doc_staff) = 0 and (select count(*) from public.smart_doc_schools) = 0, 'another teacher, although a member of the school, reads no staff and no school');
select smart_doc_test41.fails($q$select public.smart_doc_create_document('41000000-0000-0000-0000-0000000000e1', 'x')$q$, 'another teacher cannot create a document');
select smart_doc_test41.fails($q$insert into public.smart_doc_templates (category_key, name) values ('memo', 'x')$q$, 'another teacher cannot create a template');

-- a student and nobody
select public.set_test_user('41000000-0000-0000-0000-00000000000c');
select smart_doc_test41.ok(not public.smart_doc_is_staff() and (select count(*) from public.smart_doc_documents) = 0, 'a student: off');
select public.set_test_user(null);
select smart_doc_test41.ok(not public.smart_doc_enabled(), 'no session: off');
reset role;

-- the global switch still wins; lifting the restriction restores the old behaviour
update public.smart_doc_settings set value = 'false'::jsonb where key = 'enabled';
set role authenticated;
select public.set_test_user('41000000-0000-0000-0000-00000000000a');
select smart_doc_test41.ok(not public.smart_doc_enabled(), 'enabled = false switches it off for the listed owner too');
reset role;
update public.smart_doc_settings set value = 'true'::jsonb where key = 'enabled';
update public.smart_doc_settings set value = 'false'::jsonb where key = 'restricted';
set role authenticated;
select public.set_test_user('41000000-0000-0000-0000-00000000000b');
select smart_doc_test41.ok(public.smart_doc_is_staff(), 'restricted = false: every teacher again, as before 0041');
reset role;
update public.smart_doc_settings set value = '"anything else"'::jsonb where key = 'restricted';
set role authenticated;
select smart_doc_test41.ok(not public.smart_doc_is_staff(), 'any value other than false keeps the list in force (fails closed)');
reset role;
delete from public.smart_doc_settings where key = 'restricted';
set role authenticated;
select smart_doc_test41.ok(not public.smart_doc_is_staff(), 'a missing "restricted" row also keeps the list in force');
reset role;

do $$ begin raise notice 'ALL 0041 SMART DOCUMENT ACCESS TESTS PASSED'; end $$;
