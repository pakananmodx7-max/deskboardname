-- Regression test: 0035_smart_doc_staff_directory.sql
-- DEV-ONLY: disposable local PostgreSQL 16 + supabase/tests/00_shim.sql +
-- migrations 0001–0035 (scripts/verify-migrations-local.sh). Never run on Supabase.
--
-- Roles used: A = school_admin, B = editor, C = viewer, D = teacher who is not a member,
-- S = student, anon. Covers staff CRUD + server validation, duplicates, department
-- assignments (many per person), position history, org hierarchy, school profile,
-- members, signers, Excel import (dry run + commit), account linking, RLS for the
-- Data Source Registry reads, storage paths, audit and isolation.

\set ON_ERROR_STOP 1

create schema if not exists smart_doc_test35;
grant usage on schema smart_doc_test35 to anon, authenticated;

create or replace function smart_doc_test35.expect_error(p_sql text, p_like text)
returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm not like p_like and sqlstate not like p_like then
      raise exception 'expected error like "%", got [%] %', p_like, sqlstate, sqlerrm;
    end if;
    return;
  end;
  raise exception 'expected error like "%" but it succeeded: %', p_like, p_sql;
end $$;

create or replace function smart_doc_test35.ok(p_cond boolean, p_label text)
returns void language plpgsql as $$
begin
  if p_cond is distinct from true then raise exception 'FAILED: %', p_label; end if;
  raise notice 'ok - %', p_label;
end $$;

create table smart_doc_test35.ids (key text primary key, id uuid not null);
grant all on smart_doc_test35.ids to anon, authenticated;
grant execute on all functions in schema smart_doc_test35 to anon, authenticated;

-- ── fixtures (superuser) ─────────────────────────────────────────────
reset role;
select clear_test_user();
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
  ('3a000000-0000-0000-0000-00000000000a', 'dir.admin@example.com', '{}', '{"krunameclass_allow_teacher":"true"}'),
  ('3b000000-0000-0000-0000-00000000000b', 'dir.editor@example.com', '{}', '{"krunameclass_allow_teacher":"true"}'),
  ('3c000000-0000-0000-0000-00000000000c', 'dir.viewer@example.com', '{}', '{"krunameclass_allow_teacher":"true"}'),
  ('3d000000-0000-0000-0000-00000000000d', 'dir.outsider@example.com', '{}', '{"krunameclass_allow_teacher":"true"}'),
  ('3e000000-0000-0000-0000-00000000000e', 'dir.student@example.com', '{"intended_role":"student"}', '{}')
on conflict (id) do nothing;

insert into smart_doc_test35.ids select 'school', id from public.smart_doc_schools where name = 'โรงเรียนสักงามวิทยา';
insert into public.smart_doc_school_members (school_id, profile_id, role)
select (select id from smart_doc_test35.ids where key = 'school'), p, r
from (values ('3a000000-0000-0000-0000-00000000000a'::uuid, 'school_admin'),
             ('3b000000-0000-0000-0000-00000000000b'::uuid, 'editor'),
             ('3c000000-0000-0000-0000-00000000000c'::uuid, 'viewer')) v(p, r);

-- a second school (to prove cross-school isolation)
insert into public.smart_doc_schools (name) values ('โรงเรียนอื่น (ทดสอบ)');
insert into smart_doc_test35.ids select 'school2', id from public.smart_doc_schools where name = 'โรงเรียนอื่น (ทดสอบ)';
insert into public.smart_doc_org_units (school_id, name) select id, 'ฝ่ายของโรงเรียนอื่น' from public.smart_doc_schools where name = 'โรงเรียนอื่น (ทดสอบ)';
insert into public.smart_doc_staff (school_id, first_name, last_name) select id, 'คนนอก', 'โรงเรียนอื่น' from public.smart_doc_schools where name = 'โรงเรียนอื่น (ทดสอบ)';
insert into smart_doc_test35.ids select 'staff_other_school', id from public.smart_doc_staff where first_name = 'คนนอก';
insert into smart_doc_test35.ids select 'unit_other_school', id from public.smart_doc_org_units where name = 'ฝ่ายของโรงเรียนอื่น';

-- snapshot of existing (non-0035) data
create table smart_doc_test35.baseline as
select 'profiles' t, count(*) n from public.profiles
union all select 'students', count(*) from public.students
union all select 'classrooms', count(*) from public.classrooms
union all select 'smart_doc_templates', count(*) from public.smart_doc_templates
union all select 'smart_doc_documents', count(*) from public.smart_doc_documents;

-- ── 1. flag off → nothing visible even for the school admin ──────────
update public.smart_doc_settings set value = 'false' where key = 'enabled';
set role authenticated;
select set_test_user('3a000000-0000-0000-0000-00000000000a');
do $$ begin
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_schools) = 0, 'flag off: school invisible to its admin');
  perform smart_doc_test35.expect_error(
    format($q$select public.smart_doc_save_staff(%L, null, '{"firstName":"ก","lastName":"ข"}')$q$, (select id from smart_doc_test35.ids where key = 'school')),
    '%ยังไม่เปิดใช้งาน%');
end $$;
reset role;
update public.smart_doc_settings set value = 'true' where key = 'enabled';
set role authenticated;

-- ── 2. visibility per role (what the Data Source Registry can read) ──
do $$ begin
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_schools) = 1, 'admin sees only own school');
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_org_units) = 4, 'admin sees the 4 default divisions');
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_learning_areas) = 8, 'admin sees the 8 learning areas');
  perform smart_doc_test35.ok(
    (select count(*) from public.smart_doc_staff where first_name = 'สุริยา' and last_name = 'ปราณี' and position like 'ผู้อำนวยการ%') = 1,
    'director นายสุริยา ปราณี is in the directory');
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_staff where first_name = 'คนนอก') = 0, 'other school staff invisible');
end $$;

select set_test_user('3d000000-0000-0000-0000-00000000000d');
do $$ begin
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_staff) = 0 and (select count(*) from public.smart_doc_schools) = 0,
    'teacher who is not a member sees nothing');
end $$;
select set_test_user('3e000000-0000-0000-0000-00000000000e');
do $$ begin
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_staff) = 0, 'student sees nothing');
end $$;
set role anon;
select clear_test_user();
do $$ begin
  perform smart_doc_test35.expect_error($q$select count(*) from public.smart_doc_staff$q$, '%permission denied%');
  perform smart_doc_test35.expect_error($q$select public.smart_doc_school_role(gen_random_uuid())$q$, '%permission denied%');
end $$;
set role authenticated;

-- ── 3. staff CRUD + server-side validation + history ─────────────────
select set_test_user('3a000000-0000-0000-0000-00000000000a');
do $$
declare
  v_school uuid := (select id from smart_doc_test35.ids where key = 'school');
  v_area uuid := (select id from public.smart_doc_learning_areas where name = 'คณิตศาสตร์');
  v_staff public.smart_doc_staff;
begin
  v_staff := public.smart_doc_save_staff(v_school, null, jsonb_build_object(
    'prefix', 'ว่าที่ร้อยตรี', 'firstName', 'สมชาย', 'lastName', 'ใจดี', 'position', 'ครู', 'civilGrade', 2,
    'academicStanding', 'ชำนาญการ', 'staffType', 'civil_servant', 'learningAreaId', v_area, 'employeeCode', 'T001'), '2025-05-16', 'บรรจุ');
  insert into smart_doc_test35.ids values ('somchai', v_staff.id);
  perform smart_doc_test35.ok(v_staff.prefix = 'ว่าที่ร้อยตรี' and v_staff.civil_grade = 2 and v_staff.learning_area_id = v_area,
    'create staff with military rank prefix, คศ.2, ชำนาญการ, learning area');
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_staff_history where staff_id = v_staff.id and effective_on = '2025-05-16') = 1,
    'history row recorded on create with effective date');

  v_staff := public.smart_doc_save_staff(v_school, v_staff.id, jsonb_build_object(
    'prefix', 'ว่าที่ร้อยตรี', 'firstName', 'สมชาย', 'lastName', 'ใจดี', 'position', 'ครู', 'civilGrade', 3,
    'academicStanding', 'ชำนาญการพิเศษ', 'staffType', 'civil_servant', 'learningAreaId', v_area, 'employeeCode', 'T001'), '2026-10-01', 'เลื่อนวิทยฐานะ');
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_staff_history where staff_id = v_staff.id) = 2, 'grade/standing change adds history');
  perform public.smart_doc_save_staff(v_school, v_staff.id, jsonb_build_object(
    'prefix', 'ว่าที่ร้อยตรี', 'firstName', 'สมชาย', 'lastName', 'ใจดี', 'position', 'ครู', 'civilGrade', 3.0,
    'academicStanding', 'ชำนาญการพิเศษ', 'staffType', 'civil_servant', 'learningAreaId', v_area, 'employeeCode', 'T001', 'note', 'แก้หมายเหตุ'));
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_staff_history where staff_id = v_staff.id) = 2, 'note-only change adds no history (3.0 accepted as 3)');
  perform smart_doc_test35.ok(
    (select position || '|' || coalesce(academic_standing, '') from public.smart_doc_staff_history
     where staff_id = v_staff.id and effective_on <= '2026-01-01' order by effective_on desc, recorded_at desc limit 1) = 'ครู|ชำนาญการ',
    'position as of an earlier date comes from history');

  perform smart_doc_test35.expect_error(format($q$select public.smart_doc_save_staff(%L, null, '{"firstName":"ก"}')$q$, v_school), '%นามสกุล%');
  perform smart_doc_test35.expect_error(format($q$select public.smart_doc_save_staff(%L, null, '{"firstName":"ก","lastName":"ข","staffType":"contract_teacher","civilGrade":1}')$q$, v_school), '%คศ.%');
  perform smart_doc_test35.expect_error(format($q$select public.smart_doc_save_staff(%L, null, '{"firstName":"ก","lastName":"ข","academicStanding":"เก่งมาก"}')$q$, v_school), '%วิทยฐานะ%');
  perform smart_doc_test35.expect_error(format($q$select public.smart_doc_save_staff(%L, null, '{"firstName":"ก","lastName":"ข","salary":1}')$q$, v_school), '%ไม่รู้จักช่อง%');
  perform smart_doc_test35.expect_error(format($q$select public.smart_doc_save_staff(%L, null, '{"firstName":"ก","lastName":"ข","sortOrder":1.5}')$q$, v_school), '%จำนวนเต็ม%');
  perform smart_doc_test35.expect_error(format($q$select public.smart_doc_save_staff(%L, null, '{"firstName":"ก","lastName":"ข","workStatus":"fired"}')$q$, v_school), '%สถานะ%');
  v_staff := public.smart_doc_save_staff(v_school, null, jsonb_build_object('firstName', 'ทดสอบ', 'lastName', 'กลุ่มสาระ',
    'learningAreaId', (select id from public.smart_doc_learning_areas where name = 'ภาษาไทย')));
  perform smart_doc_test35.ok(v_staff.learning_area_id is not null, 'valid learning area of the same school accepted');
end $$;

do $$
declare
  v_school uuid := (select id from smart_doc_test35.ids where key = 'school');
begin
  perform smart_doc_test35.expect_error(
    format($q$select public.smart_doc_save_staff(%L, null, '{"firstName":"สม ชาย","lastName":"ใจ ดี"}')$q$, v_school), '%อยู่แล้ว%');
  perform smart_doc_test35.expect_error(
    format($q$select public.smart_doc_save_staff(%L, null, '{"firstName":"อีกคน","lastName":"หนึ่ง","employeeCode":"T001"}')$q$, v_school), '%อยู่แล้ว%');
  perform smart_doc_test35.expect_error(
    format($q$insert into public.smart_doc_staff (school_id, first_name, last_name) values (%L, 'แอบ', 'ใส่')$q$, v_school), '%permission denied%');
  perform smart_doc_test35.expect_error(
    format($q$select public.smart_doc_save_staff(%L, null, '{"firstName":"ก","lastName":"ข"}')$q$, (select id from smart_doc_test35.ids where key = 'school2')),
    '%ไม่มีสิทธิ์%');
  perform smart_doc_test35.expect_error(
    format($q$select public.smart_doc_save_staff(%L, null, jsonb_build_object('firstName','ก','lastName','ข','learningAreaId',%L))$q$, v_school, gen_random_uuid()),
    '%ไม่พบกลุ่มสาระ%');
end $$;

-- viewer reads but cannot write; editor writes
select set_test_user('3c000000-0000-0000-0000-00000000000c');
do $$ begin
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_staff) >= 2, 'viewer reads the directory');
  perform smart_doc_test35.expect_error(
    format($q$select public.smart_doc_save_staff(%L, null, '{"firstName":"ก","lastName":"ข"}')$q$, (select id from smart_doc_test35.ids where key = 'school')),
    '%ไม่มีสิทธิ์%');
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_directory_audit) = 0, 'viewer cannot read the audit log');
end $$;
select set_test_user('3b000000-0000-0000-0000-00000000000b');
do $$
declare
  v public.smart_doc_staff;
begin
  v := public.smart_doc_save_staff((select id from smart_doc_test35.ids where key = 'school'), null,
    '{"prefix":"นางสาว","firstName":"มาลี","lastName":"สอนดี","position":"ครูอัตราจ้าง","staffType":"contract_teacher"}');
  insert into smart_doc_test35.ids values ('malee', v.id);
  perform smart_doc_test35.ok(v.staff_type = 'contract_teacher', 'editor creates staff (no account needed)');
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_directory_audit where action = 'staff.insert') >= 2, 'editor reads audit entries');
end $$;

-- ── 4. org structure: hierarchy, cycles, duplicates ─────────────────
select set_test_user('3a000000-0000-0000-0000-00000000000a');
do $$
declare
  v_school uuid := (select id from smart_doc_test35.ids where key = 'school');
  v_acad uuid := (select id from public.smart_doc_org_units where name = 'ฝ่ายบริหารวิชาการ');
  v_sub uuid;
begin
  insert into public.smart_doc_org_units (school_id, parent_id, name, sort_order) values (v_school, v_acad, 'งานทะเบียนและวัดผล', 1) returning id into v_sub;
  insert into smart_doc_test35.ids values ('unit_sub', v_sub);
  perform smart_doc_test35.ok((select parent_id from public.smart_doc_org_units where id = v_sub) = v_acad, 'sub-unit under a division');
  perform smart_doc_test35.expect_error(format($q$update public.smart_doc_org_units set parent_id = %L where id = %L$q$, v_sub, v_acad), '%วนซ้ำ%');
  perform smart_doc_test35.expect_error(
    format($q$insert into public.smart_doc_org_units (school_id, parent_id, name) values (%L, %L, 'งานทะเบียนและวัดผล')$q$, v_school, v_acad), '%duplicate%');
  perform smart_doc_test35.expect_error(
    format($q$insert into public.smart_doc_org_units (school_id, parent_id, name) values (%L, %L, 'ข้ามโรงเรียน')$q$, v_school,
      (select id from smart_doc_test35.ids where key = 'unit_other_school')), '%โรงเรียนเดียวกัน%');
  update public.smart_doc_org_units set sort_order = 5, name = 'ฝ่ายบริหารวิชาการ' where id = v_acad;
  perform smart_doc_test35.ok(found, 'reorder/rename a division');
  perform smart_doc_test35.expect_error(format($q$delete from public.smart_doc_org_units where id = %L$q$, v_acad), '%foreign key%');
end $$;

select set_test_user('3c000000-0000-0000-0000-00000000000c');
do $$ begin
  update public.smart_doc_org_units set name = 'แก้โดย viewer' where name = 'ฝ่ายบริหารทั่วไป';
  perform smart_doc_test35.ok(not found, 'viewer cannot edit divisions');
end $$;

-- ── 5. department assignments (several per person) ──────────────────
select set_test_user('3a000000-0000-0000-0000-00000000000a');
do $$
declare
  v_staff uuid := (select id from smart_doc_test35.ids where key = 'somchai');
begin
  insert into public.smart_doc_staff_assignments (staff_id, org_unit_id, role_in_unit, is_primary)
  values (v_staff, (select id from smart_doc_test35.ids where key = 'unit_sub'), 'หัวหน้างาน', true),
         (v_staff, (select id from public.smart_doc_org_units where name = 'ฝ่ายบริหารทั่วไป'), 'กรรมการ', false);
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_staff_assignments where staff_id = v_staff) = 2, 'one person in two departments');
  perform smart_doc_test35.expect_error(
    format($q$insert into public.smart_doc_staff_assignments (staff_id, org_unit_id) values (%L, %L)$q$, v_staff,
      (select id from smart_doc_test35.ids where key = 'unit_other_school')), '%โรงเรียนเดียวกัน%');
end $$;

-- ── 6. school profile, members, signers ─────────────────────────────
select set_test_user('3b000000-0000-0000-0000-00000000000b');
do $$
declare
  v_school uuid := (select id from smart_doc_test35.ids where key = 'school');
begin
  update public.smart_doc_schools set address = 'ตำบลทดสอบ', affiliation = 'สำนักงานคณะกรรมการการศึกษาขั้นพื้นฐาน' where id = v_school;
  perform smart_doc_test35.ok(found, 'editor updates the school profile');
  perform smart_doc_test35.expect_error(format($q$update public.smart_doc_schools set current_academic_year = 99 where id = %L$q$, v_school), '%check%');
  perform smart_doc_test35.expect_error($q$insert into public.smart_doc_schools (name) values ('ใหม่')$q$, '%permission denied%');
  perform smart_doc_test35.expect_error(
    format($q$insert into public.smart_doc_school_members (school_id, profile_id, role) values (%L, '3d000000-0000-0000-0000-00000000000d', 'viewer')$q$, v_school),
    '%row-level security%');
  insert into public.smart_doc_school_signers (school_id, staff_id, role, signature_title)
  values (v_school, (select id from smart_doc_test35.ids where key = 'somchai'), 'deputy_director', 'รองผู้อำนวยการ');
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_school_signers where school_id = v_school) = 2, 'deputy added as signer');
  perform smart_doc_test35.expect_error(
    format($q$insert into public.smart_doc_school_signers (school_id, staff_id, role) values (%L, %L, 'authorized_signer')$q$, v_school,
      (select id from smart_doc_test35.ids where key = 'staff_other_school')), '%ของโรงเรียนนี้%');
end $$;
select set_test_user('3c000000-0000-0000-0000-00000000000c');
do $$ begin
  update public.smart_doc_schools set address = 'viewer' where true;
  perform smart_doc_test35.ok(not found, 'viewer cannot edit the school profile');
end $$;
select set_test_user('3a000000-0000-0000-0000-00000000000a');
do $$
declare
  v_school uuid := (select id from smart_doc_test35.ids where key = 'school');
begin
  insert into public.smart_doc_school_members (school_id, profile_id, role) values (v_school, '3d000000-0000-0000-0000-00000000000d', 'viewer');
  perform smart_doc_test35.ok(found, 'school admin adds a member');
  perform smart_doc_test35.expect_error(
    format($q$delete from public.smart_doc_school_members where school_id = %L and profile_id = '3a000000-0000-0000-0000-00000000000a'$q$, v_school),
    '%อย่างน้อยหนึ่งคน%');
  -- account linking
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_find_profile(v_school, 'DIR.EDITOR@example.com')) = 1, 'find a teacher account by e-mail');
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_find_profile(v_school, 'dir.student@example.com')) = 0, 'student accounts are never offered');
  perform public.smart_doc_save_staff(v_school, (select id from smart_doc_test35.ids where key = 'malee'),
    '{"prefix":"นางสาว","firstName":"มาลี","lastName":"สอนดี","position":"ครูอัตราจ้าง","staffType":"contract_teacher","profileId":"3b000000-0000-0000-0000-00000000000b"}');
  perform smart_doc_test35.ok((select profile_id from public.smart_doc_staff where id = (select id from smart_doc_test35.ids where key = 'malee')) = '3b000000-0000-0000-0000-00000000000b',
    'staff linked to a Class N account (optional)');
  perform smart_doc_test35.expect_error(
    format($q$select public.smart_doc_save_staff(%L, null, '{"firstName":"ซ้ำ","lastName":"บัญชี","profileId":"3b000000-0000-0000-0000-00000000000b"}')$q$, v_school),
    '%อยู่แล้ว%');
  perform smart_doc_test35.expect_error(
    format($q$select public.smart_doc_save_staff(%L, null, '{"firstName":"นักเรียน","lastName":"เชื่อม","profileId":"3e000000-0000-0000-0000-00000000000e"}')$q$, v_school),
    '%บัญชีครู%');
end $$;
select set_test_user('3c000000-0000-0000-0000-00000000000c');
do $$ begin
  perform smart_doc_test35.expect_error(
    format($q$select * from public.smart_doc_find_profile(%L, 'dir.editor@example.com')$q$, (select id from smart_doc_test35.ids where key = 'school')), '%ไม่มีสิทธิ์%');
end $$;

-- ── 7. Excel import: dry run, duplicates, errors, commit ─────────────
select set_test_user('3a000000-0000-0000-0000-00000000000a');
do $$
declare
  v_school uuid := (select id from smart_doc_test35.ids where key = 'school');
  v_rows jsonb := jsonb_build_array(
    jsonb_build_object('row', 2, 'data', jsonb_build_object('prefix','นาย','firstName','ใหม่','lastName','หนึ่ง','position','ครู','civilGrade',1),
                       'learningArea', 'ภาษาไทย', 'units', jsonb_build_array(jsonb_build_object('name','ฝ่ายบริหารงานบุคคล','role','เจ้าหน้าที่','primary',true))),
    jsonb_build_object('row', 3, 'data', jsonb_build_object('prefix','ว่าที่ร้อยตรี','firstName','สมชาย','lastName','ใจดี','position','ครู','civilGrade',3,
                       'academicStanding','ชำนาญการพิเศษ','employeeCode','T001','note','อัปเดตจากไฟล์')),
    jsonb_build_object('row', 4, 'data', jsonb_build_object('firstName','ใหม่','lastName','หนึ่ง')),
    jsonb_build_object('row', 5, 'data', jsonb_build_object('firstName','ขาด')),
    jsonb_build_object('row', 6, 'data', jsonb_build_object('firstName','ฝ่าย','lastName','ไม่มี'), 'units', jsonb_build_array(jsonb_build_object('name','ฝ่ายที่ไม่มีจริง'))));
  v_res jsonb;
  v_before integer := (select count(*) from public.smart_doc_staff);
begin
  v_res := public.smart_doc_import_staff(v_school, 'staff.xlsx', repeat('a', 64), '{"ชื่อ":"firstName"}', v_rows, true);
  perform smart_doc_test35.ok((v_res ->> 'insert')::int = 1 and (v_res ->> 'update')::int = 1 and (v_res ->> 'error')::int = 3,
    format('dry run plans 1 insert, 1 update, 3 errors (%s)', v_res - 'rows'));
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_staff) = v_before, 'dry run writes nothing');
  perform smart_doc_test35.ok(
    exists (select 1 from jsonb_array_elements(v_res -> 'rows') r where (r.value ->> 'row')::int = 4 and r.value::text like '%ซ้ำกับแถวอื่นในไฟล์%'),
    'duplicate inside the file is reported');
  perform smart_doc_test35.expect_error(
    format($q$select public.smart_doc_import_staff(%L, 'staff.xlsx', null, '{}', %L::jsonb, false)$q$, v_school, v_rows::text), '%แถวที่ไม่ถูกต้อง%');
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_staff) = v_before, 'a real run with error rows writes nothing');

  v_res := public.smart_doc_import_staff(v_school, 'staff.xlsx', repeat('a', 64), '{"ชื่อ":"firstName"}',
    jsonb_build_array(v_rows -> 0, v_rows -> 1), false);
  perform smart_doc_test35.ok((v_res ->> 'insert')::int = 1 and (v_res ->> 'update')::int = 1 and v_res ->> 'importId' is not null,
    'import of the valid rows commits 1 insert + 1 update');
  perform smart_doc_test35.ok(
    (select count(*) from public.smart_doc_staff s join public.smart_doc_staff_assignments a on a.staff_id = s.id
     join public.smart_doc_org_units u on u.id = a.org_unit_id
     where s.first_name = 'ใหม่' and u.name = 'ฝ่ายบริหารงานบุคคล' and a.is_primary and a.role_in_unit = 'เจ้าหน้าที่') = 1,
    'imported department assignment (primary, role in unit)');
  perform smart_doc_test35.ok(
    (select learning_area_id from public.smart_doc_staff where first_name = 'ใหม่') = (select id from public.smart_doc_learning_areas where name = 'ภาษาไทย'),
    'imported learning area resolved by name');
  perform smart_doc_test35.ok((select note from public.smart_doc_staff where employee_code = 'T001') = 'อัปเดตจากไฟล์', 'existing person matched by employee code and updated');
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_staff_imports where school_id = v_school) = 1, 'import history recorded');
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_staff_history h join public.smart_doc_staff s on s.id = h.staff_id
                               where s.first_name = 'ใหม่' and h.note like 'นำเข้าจาก staff.xlsx%') = 1, 'history notes the import file');
  perform smart_doc_test35.ok((select count(*) from public.smart_doc_directory_audit where action = 'import.insert') = 1, 'import audited');
end $$;
select set_test_user('3c000000-0000-0000-0000-00000000000c');
do $$ begin
  perform smart_doc_test35.expect_error(
    format($q$select public.smart_doc_import_staff(%L, 'x.xlsx', null, '{}', '[{"row":2,"data":{"firstName":"ก","lastName":"ข"}}]', true)$q$,
      (select id from smart_doc_test35.ids where key = 'school')), '%ไม่มีสิทธิ์%');
end $$;

-- ── 8. history is append-only; delete staff ─────────────────────────
do $$ begin
  perform smart_doc_test35.expect_error($q$update public.smart_doc_staff_history set position = 'x'$q$, '%permission denied%');
end $$;
reset role;
do $$ begin
  perform smart_doc_test35.expect_error($q$update public.smart_doc_staff_history set position = 'x'$q$, '%เพิ่มอย่างเดียว%');
  perform smart_doc_test35.expect_error($q$delete from public.smart_doc_directory_audit$q$, '%เพิ่มอย่างเดียว%');
end $$;
set role authenticated;
select set_test_user('3b000000-0000-0000-0000-00000000000b');
do $$
declare
  v uuid := (select id from public.smart_doc_staff where first_name = 'ใหม่');
begin
  perform public.smart_doc_delete_staff(v);
  perform smart_doc_test35.ok(not exists (select 1 from public.smart_doc_staff where id = v), 'editor deletes a staff record');
  perform smart_doc_test35.expect_error(format($q$select public.smart_doc_delete_staff(%L)$q$, (select id from smart_doc_test35.ids where key = 'staff_other_school')), '%ไม่มีสิทธิ์%');
end $$;

-- ── 9. storage: logo path rules; other buckets unaffected ───────────
reset role;
insert into storage.objects (bucket_id, name) values ('lesson-files', 'not-a-uuid/file.pdf'), ('smart-doc-sources', 'x/y.docx');
set role authenticated;
select set_test_user('3a000000-0000-0000-0000-00000000000a');
do $$
declare
  v_school uuid := (select id from smart_doc_test35.ids where key = 'school');
begin
  insert into storage.objects (bucket_id, name) values ('smart-doc-assets', v_school::text || '/logo.png');
  perform smart_doc_test35.ok(found, 'admin uploads the school logo into the school folder');
  perform smart_doc_test35.expect_error(
    format($q$insert into storage.objects (bucket_id, name) values ('smart-doc-assets', %L)$q$, (select id from smart_doc_test35.ids where key = 'school2')::text || '/logo.png'),
    '%row-level security%');
  perform smart_doc_test35.expect_error($q$insert into storage.objects (bucket_id, name) values ('smart-doc-assets', 'not-a-uuid/logo.png')$q$, '%row-level security%');
  perform smart_doc_test35.ok((select count(*) from storage.objects where bucket_id = 'smart-doc-assets') = 1, 'admin sees the logo');
  perform smart_doc_test35.ok((select count(*) from storage.objects) >= 1, 'reading across buckets with non-uuid folders raises no error');
end $$;
select set_test_user('3d000000-0000-0000-0000-00000000000d');
do $$ begin
  perform smart_doc_test35.ok((select count(*) from storage.objects where bucket_id = 'smart-doc-assets') = 1, 'member viewer (D, added in §6) sees the logo');
end $$;
select set_test_user('3e000000-0000-0000-0000-00000000000e');
do $$ begin
  perform smart_doc_test35.ok((select count(*) from storage.objects where bucket_id = 'smart-doc-assets') = 0, 'student cannot see the logo');
end $$;

-- ── 10. isolation ───────────────────────────────────────────────────
reset role;
select clear_test_user();
do $$ begin
  perform smart_doc_test35.ok(
    (select count(*) from smart_doc_test35.baseline b where b.n <> case b.t
       when 'profiles' then (select count(*) from public.profiles)
       when 'students' then (select count(*) from public.students)
       when 'classrooms' then (select count(*) from public.classrooms)
       when 'smart_doc_templates' then (select count(*) from public.smart_doc_templates)
       when 'smart_doc_documents' then (select count(*) from public.smart_doc_documents) end) = 0,
    'existing tables and 0034 tables unchanged by directory operations');
end $$;

drop schema smart_doc_test35 cascade;
\echo 'ALL 0035 STAFF DIRECTORY TESTS PASSED'
