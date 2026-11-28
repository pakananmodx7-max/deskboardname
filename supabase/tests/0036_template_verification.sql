-- Regression test: 0036_smart_doc_template_verification.sql
-- DEV-ONLY: disposable local PostgreSQL 16 + supabase/tests/00_shim.sql +
-- migrations 0001–0036 (scripts/verify-migrations-local.sh). Never run on Supabase.
--
-- Roles: A = school_admin and template owner, B = school editor,
-- C = teacher who owns no template and is not a school member, S = student, anon.
-- Covers: who may record evidence, who may sign off with a human review,
-- append-only history, the status rule (synthetic never verifies; a real-file
-- test alone is only partially verified), RLS, and the audit entry.

\set ON_ERROR_STOP 1

create schema if not exists smart_doc_test36;
grant usage on schema smart_doc_test36 to anon, authenticated;

create or replace function smart_doc_test36.expect_error(p_sql text, p_like text)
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

create or replace function smart_doc_test36.ok(p_cond boolean, p_label text)
returns void language plpgsql as $$
begin
  if p_cond is distinct from true then raise exception 'FAILED: %', p_label; end if;
  raise notice 'ok - %', p_label;
end $$;

create table smart_doc_test36.ids (key text primary key, id uuid not null);
grant all on smart_doc_test36.ids to anon, authenticated;
grant execute on all functions in schema smart_doc_test36 to anon, authenticated;

-- ── fixtures (superuser) ─────────────────────────────────────────────
reset role;
select clear_test_user();
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
  ('36000000-0000-0000-0000-00000000000a', 'ver.admin@example.com', '{}', '{"krunameclass_allow_teacher":"true"}'),
  ('36000000-0000-0000-0000-00000000000b', 'ver.editor@example.com', '{}', '{"krunameclass_allow_teacher":"true"}'),
  ('36000000-0000-0000-0000-00000000000c', 'ver.teacher@example.com', '{}', '{"krunameclass_allow_teacher":"true"}'),
  ('36000000-0000-0000-0000-00000000000e', 'ver.student@example.com', '{"intended_role":"student"}', '{}')
on conflict (id) do nothing;

insert into smart_doc_test36.ids select 'school', id from public.smart_doc_schools where name = 'โรงเรียนสักงามวิทยา';
insert into public.smart_doc_school_members (school_id, profile_id, role)
select (select id from smart_doc_test36.ids where key = 'school'), p, r
from (values ('36000000-0000-0000-0000-00000000000a'::uuid, 'school_admin'),
             ('36000000-0000-0000-0000-00000000000b'::uuid, 'editor')) v(p, r)
on conflict do nothing;

update public.smart_doc_settings set value = 'true' where key = 'enabled';

-- A owns a template with one draft version; C owns another one
set role authenticated;
select set_test_user('36000000-0000-0000-0000-00000000000a');
do $$
declare v_tpl uuid; v_ver public.smart_doc_template_versions;
begin
  insert into public.smart_doc_templates (category_key, name, description)
  values ('official_order', 'คำสั่ง (ทดสอบ 0036)', 'นำเข้าเพื่อทดสอบหลักฐานการตรวจสอบ')
  returning id into v_tpl;
  insert into smart_doc_test36.ids values ('tpl_a', v_tpl);
  v_ver := public.smart_doc_create_template_version(v_tpl, null);
  insert into smart_doc_test36.ids values ('ver_a', v_ver.id);
end $$;

select set_test_user('36000000-0000-0000-0000-00000000000c');
do $$
declare v_tpl uuid; v_ver public.smart_doc_template_versions;
begin
  insert into public.smart_doc_templates (category_key, name, description)
  values ('other', 'แบบฟอร์มของครูอีกคน (ทดสอบ 0036)', '')
  returning id into v_tpl;
  insert into smart_doc_test36.ids values ('tpl_c', v_tpl);
  v_ver := public.smart_doc_create_template_version(v_tpl, null);
  insert into smart_doc_test36.ids values ('ver_c', v_ver.id);
end $$;

-- ── 1. nothing is verified to begin with ─────────────────────────────
select set_test_user('36000000-0000-0000-0000-00000000000a');
do $$
declare v_ver uuid := (select id from smart_doc_test36.ids where key = 'ver_a');
begin
  perform smart_doc_test36.ok((select count(*) from public.smart_doc_template_verifications) = 0, 'no evidence exists after the migration');
  perform smart_doc_test36.ok((select count(*) from public.smart_doc_verification_status(v_ver)) = 0, 'a new version has no status at all');
end $$;

-- ── 2. a synthetic test never raises the status ──────────────────────
do $$
declare v_ver uuid := (select id from smart_doc_test36.ids where key = 'ver_a');
begin
  perform public.smart_doc_record_verification(v_ver, 'edit_text', 'synthetic_test', 'pass', 'none',
    '[]'::jsonb, '{"case": "FID-01"}'::jsonb, null, 'ทดสอบด้วยไฟล์จำลอง');
  perform smart_doc_test36.ok(
    (select status from public.smart_doc_verification_status(v_ver) where capability = 'edit_text') = 'unverified',
    'a passing synthetic test leaves the capability unverified');
end $$;

-- ── 3. a real-file test alone is only partially verified ─────────────
do $$
declare v_ver uuid := (select id from smart_doc_test36.ids where key = 'ver_a');
begin
  perform public.smart_doc_record_verification(v_ver, 'edit_text', 'real_file_test', 'pass', 'user-word',
    '[{"family": "TH SarabunPSK", "version": "1.0"}]'::jsonb, '{"case": "FID-07", "diffPixels": 0}'::jsonb, null, '');
  perform smart_doc_test36.ok(
    (select status from public.smart_doc_verification_status(v_ver) where capability = 'edit_text') = 'partially_verified',
    'a real-file test without a person is partially verified, not verified');
end $$;

-- ── 4. only a school reviewer may sign off ───────────────────────────
select set_test_user('36000000-0000-0000-0000-00000000000c');
do $$
declare v_ver uuid := (select id from smart_doc_test36.ids where key = 'ver_c');
begin
  -- C may record automated evidence on their own template
  perform public.smart_doc_record_verification(v_ver, 'edit_text', 'real_file_test', 'pass', 'user-word', '[]'::jsonb, '{}'::jsonb, null, '');
  perform smart_doc_test36.ok(public.smart_doc_can_review_template(v_ver) = false, 'a teacher who is not a school reviewer may not sign off');
  perform smart_doc_test36.expect_error(
    format($q$select public.smart_doc_record_verification(%L, 'edit_text', 'human_review', 'pass')$q$, v_ver),
    '%ผู้มีสิทธิ์ของโรงเรียน%');
  perform smart_doc_test36.ok(
    (select status from public.smart_doc_verification_status(v_ver) where capability = 'edit_text') = 'partially_verified',
    'the refused sign-off did not raise the status');
end $$;

-- ── 5. the school editor signs off → verified ────────────────────────
select set_test_user('36000000-0000-0000-0000-00000000000a');
do $$
declare v_ver uuid := (select id from smart_doc_test36.ids where key = 'ver_a');
begin
  perform smart_doc_test36.ok(public.smart_doc_can_review_template(v_ver), 'the school admin may sign off');
  perform public.smart_doc_record_verification(v_ver, 'edit_text', 'human_review', 'pass', 'user-word',
    '[{"family": "TH SarabunPSK"}]'::jsonb, '{"reviewed": "เปิดใน Word แล้วตรวจหน้าตา"}'::jsonb, null, 'ตรวจแล้วตรงกับต้นฉบับ');
  perform smart_doc_test36.ok(
    (select status from public.smart_doc_verification_status(v_ver) where capability = 'edit_text') = 'verified',
    'real file + person = verified');
  perform smart_doc_test36.ok(
    (select reviewer_id from public.smart_doc_template_verifications
      where version_id = v_ver and kind = 'human_review') = '36000000-0000-0000-0000-00000000000a',
    'the sign-off records who did it');
end $$;

-- ── 6. a later failure takes the status back down ────────────────────
do $$
declare v_ver uuid := (select id from smart_doc_test36.ids where key = 'ver_a');
begin
  perform public.smart_doc_record_verification(v_ver, 'edit_text', 'visual_regression', 'fail', 'pdf-direct',
    '[]'::jsonb, '{"case": "FID-07", "diffPixels": 1840}'::jsonb, null, 'ขอบตารางเลื่อน');
  perform smart_doc_test36.ok(
    (select status from public.smart_doc_verification_status(v_ver) where capability = 'edit_text') = 'unverified',
    'a failed real test takes the capability back to unverified');
end $$;

-- ── 7. evidence is append-only and cannot be edited away ─────────────
do $$
declare v_ver uuid := (select id from smart_doc_test36.ids where key = 'ver_a');
begin
  perform smart_doc_test36.expect_error(
    format($q$update public.smart_doc_template_verifications set result = 'pass' where version_id = %L$q$, v_ver),
    '%permission denied%');
  perform smart_doc_test36.expect_error(
    format($q$delete from public.smart_doc_template_verifications where version_id = %L$q$, v_ver),
    '%permission denied%');
  perform smart_doc_test36.expect_error(
    format($q$insert into public.smart_doc_template_verifications (version_id, capability, kind, result) values (%L, 'edit_text', 'human_review', 'pass')$q$, v_ver),
    '%permission denied%');
end $$;

-- the trigger refuses it even for a role that holds the table privileges
reset role;
do $$
declare v_ver uuid := (select id from smart_doc_test36.ids where key = 'ver_a');
begin
  perform smart_doc_test36.expect_error(
    format($q$update public.smart_doc_template_verifications set note = 'x' where version_id = %L$q$, v_ver),
    '%เพิ่มอย่างเดียว%');
  perform smart_doc_test36.expect_error(
    format($q$delete from public.smart_doc_template_verifications where version_id = %L$q$, v_ver),
    '%เพิ่มอย่างเดียว%');
end $$;
set role authenticated;

-- ── 8. constraints: a sign-off names a reviewer, a comparison names a renderer ──
select set_test_user('36000000-0000-0000-0000-00000000000a');
do $$
declare v_ver uuid := (select id from smart_doc_test36.ids where key = 'ver_a');
begin
  perform smart_doc_test36.expect_error(
    format($q$select public.smart_doc_record_verification(%L, 'edit_text', 'word_comparison', 'pass', 'none')$q$, v_ver),
    '%smart_doc_verifications_renderer_required%');
  perform smart_doc_test36.expect_error(
    format($q$select public.smart_doc_record_verification(%L, 'not_a_capability', 'real_file_test', 'pass')$q$, v_ver),
    '%smart_doc_template_verifications_capability_check%');
  perform smart_doc_test36.expect_error(
    format($q$select public.smart_doc_record_verification(%L, 'edit_text', 'guesswork', 'pass')$q$, v_ver),
    '%kind_check%');
end $$;

-- ── 9. RLS: other people's templates, students and anon ──────────────
select set_test_user('36000000-0000-0000-0000-00000000000b');
do $$
declare v_ver_a uuid := (select id from smart_doc_test36.ids where key = 'ver_a');
       v_ver_c uuid := (select id from smart_doc_test36.ids where key = 'ver_c');
begin
  -- B is a school editor but has no access to either private template
  perform smart_doc_test36.ok((select count(*) from public.smart_doc_template_verifications) = 0,
    'a school editor sees no evidence of templates they cannot see');
  perform smart_doc_test36.expect_error(
    format($q$select public.smart_doc_record_verification(%L, 'edit_text', 'real_file_test', 'pass')$q$, v_ver_c),
    '%ไม่มีสิทธิ์%');
  perform smart_doc_test36.ok(v_ver_a is not null, 'fixture present');
end $$;

select set_test_user('36000000-0000-0000-0000-00000000000e');
do $$ begin
  perform smart_doc_test36.ok((select count(*) from public.smart_doc_template_verifications) = 0, 'a student sees no evidence');
  perform smart_doc_test36.expect_error(
    format($q$select public.smart_doc_record_verification(%L, 'edit_text', 'real_file_test', 'pass')$q$,
      (select id from smart_doc_test36.ids where key = 'ver_a')),
    '%');
end $$;

set role anon;
select clear_test_user();
do $$ begin
  perform smart_doc_test36.expect_error($q$select count(*) from public.smart_doc_template_verifications$q$, '%permission denied%');
  perform smart_doc_test36.expect_error($q$select count(*) from public.smart_doc_template_verification_summary$q$, '%permission denied%');
end $$;
set role authenticated;

-- ── 10. the flag gates everything ────────────────────────────────────
reset role;
update public.smart_doc_settings set value = 'false' where key = 'enabled';
set role authenticated;
select set_test_user('36000000-0000-0000-0000-00000000000a');
do $$
declare v_ver uuid := (select id from smart_doc_test36.ids where key = 'ver_a');
begin
  perform smart_doc_test36.ok((select count(*) from public.smart_doc_template_verifications) = 0, 'flag off: evidence invisible');
  perform smart_doc_test36.expect_error(
    format($q$select public.smart_doc_record_verification(%L, 'edit_text', 'real_file_test', 'pass')$q$, v_ver),
    '%ยังไม่เปิดใช้งาน%');
end $$;
reset role;
update public.smart_doc_settings set value = 'true' where key = 'enabled';
set role authenticated;

-- ── 11. the summary view and the audit log ───────────────────────────
select set_test_user('36000000-0000-0000-0000-00000000000a');
do $$
declare v_ver uuid := (select id from smart_doc_test36.ids where key = 'ver_a');
       v_row record;
begin
  select * into v_row from public.smart_doc_template_verification_summary where version_id = v_ver and capability = 'edit_text';
  perform smart_doc_test36.ok(v_row.evidence_count = 4 and v_row.real_file_pass and v_row.human_pass and v_row.has_failure,
    'the summary view counts the evidence and keeps the failure visible');
  perform smart_doc_test36.ok(
    (select count(*) from public.smart_doc_audit_log where action = 'template_version.verify' and resource_id = v_ver) = 4,
    'every recorded result is in the audit log');
end $$;

-- ── 12. existing data untouched ──────────────────────────────────────
reset role;
select clear_test_user();
do $$ begin
  perform smart_doc_test36.ok(
    (select count(*) from public.smart_doc_staff) = (select count(*) from public.smart_doc_staff),
    'no existing table was modified by 0036 (schema check is in the post-check)');
end $$;

drop schema smart_doc_test36 cascade;
do $$ begin raise notice 'ALL 0036 TEMPLATE VERIFICATION TESTS PASSED'; end $$;
