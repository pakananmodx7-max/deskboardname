-- Regression test: 0034_smart_documents_core.sql (Universal Document Core).
--
-- DEV-ONLY. Runs on a disposable local PostgreSQL 16 with
-- supabase/tests/00_shim.sql and migrations 0001–0034 applied
-- (scripts/verify-migrations-local.sh does exactly that). NEVER run on a
-- Supabase project: it enables the feature flag and creates fixtures.
--
-- Covers: feature flag, database isolation from existing tables, RLS per
-- role (teacher/other teacher/admin/student/anon), template visibility and
-- shares, template versioning + immutability, verification rules, draft
-- lifecycle (create/commit/conflict/finalize/cancel/delete/clone), change
-- sets (agent proposal, human acceptance), revision history, audit log,
-- direct-write lockdown and the storage bucket policies.

\set ON_ERROR_STOP 1

-- ── helpers ──────────────────────────────────────────────────────────
create schema if not exists smart_doc_test;
grant usage on schema smart_doc_test to anon, authenticated;

create or replace function smart_doc_test.expect_error(p_sql text, p_like text)
returns void
language plpgsql
as $$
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
end;
$$;

create or replace function smart_doc_test.ok(p_cond boolean, p_label text)
returns void
language plpgsql
as $$
begin
  if p_cond is distinct from true then
    raise exception 'FAILED: %', p_label;
  end if;
  raise notice 'ok - %', p_label;
end;
$$;

create table if not exists smart_doc_test.ids (key text primary key, id uuid not null);
grant all on smart_doc_test.ids to anon, authenticated;
grant execute on all functions in schema smart_doc_test to anon, authenticated;

-- ── fixtures (superuser) ─────────────────────────────────────────────
-- Teacher A, Teacher B, Teacher C, Admin, Student.
reset role;
select clear_test_user();
-- Production has no app_settings (0028 never applied); on a full replay it
-- exists and gates teacher sign-up, so open it for the fixtures.
do $$
begin
  if to_regclass('public.app_settings') is not null then
    execute $q$update public.app_settings set value = 'true' where key = 'enable_teacher_registration'$q$;
  end if;
end $$;
insert into auth.users (id, email, raw_user_meta_data) values
  ('a0000000-0000-0000-0000-00000000000a', 'sd.teacher.a@example.com', '{}'),
  ('b0000000-0000-0000-0000-00000000000b', 'sd.teacher.b@example.com', '{}'),
  ('c0000000-0000-0000-0000-00000000000c', 'sd.teacher.c@example.com', '{}'),
  ('d0000000-0000-0000-0000-00000000000d', 'sd.admin@example.com', '{}'),
  ('e0000000-0000-0000-0000-00000000000e', 'sd.student@example.com', '{"intended_role": "student"}')
on conflict (id) do nothing;
update public.profiles set role = 'admin' where id = 'd0000000-0000-0000-0000-00000000000d';

-- Snapshot of existing tables, compared at the end (isolation).
create table smart_doc_test.baseline as
select 'profiles' as t, count(*) as n from public.profiles
union all select 'students', count(*) from public.students
union all select 'classrooms', count(*) from public.classrooms
union all select 'assignments', count(*) from public.assignments
union all select 'storage_buckets', count(*) from storage.buckets;

-- ── 1. feature flag off (default) ────────────────────────────────────
do $$ begin
  perform smart_doc_test.ok((select value::text from public.smart_doc_settings where key = 'enabled') = 'false',
    'flag row exists in smart_doc_settings and defaults to false');
end $$;

set role authenticated;
select set_test_user('a0000000-0000-0000-0000-00000000000a');
do $$ begin
  perform smart_doc_test.ok(not public.smart_doc_is_staff(), 'flag off: teacher is not smart-doc staff');
  perform smart_doc_test.ok((select count(*) from public.smart_doc_categories) = 0, 'flag off: categories invisible');
  perform smart_doc_test.expect_error(
    $q$insert into public.smart_doc_templates (category_key, name) values ('memo', 'x')$q$, '%row-level security%');
  perform smart_doc_test.expect_error(
    $q$select public.smart_doc_create_document(gen_random_uuid(), 'x')$q$, '%ยังไม่เปิดใช้งาน%');
  perform smart_doc_test.expect_error($q$update public.smart_doc_settings set value = 'true'$q$, '%permission denied%');
  perform smart_doc_test.expect_error($q$select * from public.smart_doc_settings$q$, '%permission denied%');
end $$;

reset role;
update public.smart_doc_settings set value = 'true' where key = 'enabled';

-- ── 2. anon and students see nothing ─────────────────────────────────
set role anon;
select clear_test_user();
do $$ begin
  perform smart_doc_test.expect_error($q$select count(*) from public.smart_doc_categories$q$, '%permission denied%');
  perform smart_doc_test.expect_error($q$select public.smart_doc_create_document(gen_random_uuid(), 'x')$q$, '%permission denied%');
end $$;

set role authenticated;
select set_test_user('e0000000-0000-0000-0000-00000000000e');
do $$ begin
  perform smart_doc_test.ok(not public.smart_doc_is_staff(), 'student is not smart-doc staff');
  perform smart_doc_test.ok((select count(*) from public.smart_doc_categories) = 0, 'student sees no categories');
  perform smart_doc_test.expect_error(
    $q$insert into public.smart_doc_templates (category_key, name) values ('memo', 'x')$q$, '%row-level security%');
end $$;

-- ── 3. templates, versions, mappings (teacher A) ─────────────────────
select set_test_user('a0000000-0000-0000-0000-00000000000a');
do $$
declare
  v_tpl uuid;
  v_v1 public.smart_doc_template_versions;
begin
  perform smart_doc_test.ok((select count(*) from public.smart_doc_categories) = 10, 'teacher sees 10 categories');

  insert into public.smart_doc_templates (category_key, name, description)
  values ('worksheet', 'ใบงานคณิต ม.1', 'แบบฟอร์มทดสอบ') returning id into v_tpl;
  insert into smart_doc_test.ids values ('tpl_a', v_tpl);
  perform smart_doc_test.ok((select owner_id from public.smart_doc_templates where id = v_tpl) = auth.uid(), 'template owner is the caller');

  perform smart_doc_test.expect_error(
    $q$insert into public.smart_doc_templates (category_key, name, visibility) values ('memo', 'sys', 'system')$q$, '%ผู้ดูแลระบบ%');
  perform smart_doc_test.expect_error(
    $q$insert into public.smart_doc_templates (owner_id, category_key, name) values ('b0000000-0000-0000-0000-00000000000b', 'memo', 'spoof')$q$,
    '%permission denied%');

  v_v1 := public.smart_doc_create_template_version(v_tpl);
  insert into smart_doc_test.ids values ('v1_a', v_v1.id);
  perform smart_doc_test.ok(v_v1.version = 1 and v_v1.status = 'draft', 'first version is v1 draft');

  update public.smart_doc_template_versions set field_schema =
    '{"type":"object","required":["title"],"properties":{"title":{"type":"string"},"year":{"type":"integer"},"items":{"type":"array","items":{"type":"object","properties":{"q":{"type":"string"}}}}}}'::jsonb,
    repeatable_blocks = '[{"key":"items","path":"items"}]'::jsonb,
    formatters = '{"year":"buddhist-year"}'::jsonb
  where id = v_v1.id;
  insert into public.smart_doc_field_mappings (version_id, field_key, target_kind, locator)
  values (v_v1.id, 'title', 'native_slot', '{"slot":"title"}'), (v_v1.id, 'items[].q', 'native_slot', '{"slot":"item"}');
  perform smart_doc_test.ok((select count(*) from public.smart_doc_field_mappings where version_id = v_v1.id) = 2, 'draft mappings editable');

  perform smart_doc_test.expect_error(
    format($q$update public.smart_doc_template_versions set status = 'verified' where id = %L$q$, v_v1.id), '%permission denied%');

  perform public.smart_doc_transition_template_version(v_v1.id, 'in_review');
  perform smart_doc_test.expect_error(
    format($q$select public.smart_doc_transition_template_version(%L, 'retired')$q$, v_v1.id), '%เปลี่ยนสถานะ%');
  perform public.smart_doc_transition_template_version(v_v1.id, 'verified');
  perform smart_doc_test.ok((select status from public.smart_doc_template_versions where id = v_v1.id) = 'verified',
    'owner verifies own private template');

  -- RLS hides non-draft versions from UPDATE/DELETE (0 rows); the trigger
  -- is the second line of defence, tested below as superuser.
  update public.smart_doc_template_versions set notes = 'changed' where id = v_v1.id;
  perform smart_doc_test.ok(not found, 'verified version: UPDATE affects 0 rows');
  perform smart_doc_test.ok((select notes from public.smart_doc_template_versions where id = v_v1.id) = '', 'verified version content unchanged');
  perform smart_doc_test.expect_error(
    format($q$insert into public.smart_doc_field_mappings (version_id, field_key, target_kind, locator) values (%L, 'x', 'native_slot', '{"slot":"x"}')$q$, v_v1.id),
    '%ฉบับร่าง%');
  delete from public.smart_doc_template_versions where id = v_v1.id;
  perform smart_doc_test.ok(not found, 'verified version: DELETE affects 0 rows');

  -- v2 copies v1 including mappings, and is a fresh draft
  perform smart_doc_test.ok(
    (select (v).version = 2 and (v).status = 'draft' from (select public.smart_doc_create_template_version(v_tpl, v_v1.id) as v) s),
    'v2 created from v1');
  perform smart_doc_test.ok(
    (select count(*) from public.smart_doc_field_mappings m join public.smart_doc_template_versions v on v.id = m.version_id
     where v.template_id = v_tpl and v.version = 2) = 2, 'v2 copied mappings');
end $$;

-- ── 4. isolation between teachers ───────────────────────────────────
select set_test_user('b0000000-0000-0000-0000-00000000000b');
do $$
declare
  v_tpl uuid := (select id from smart_doc_test.ids where key = 'tpl_a');
  v_v1 uuid := (select id from smart_doc_test.ids where key = 'v1_a');
begin
  perform smart_doc_test.ok((select count(*) from public.smart_doc_templates where id = v_tpl) = 0, 'teacher B cannot see A''s private template');
  perform smart_doc_test.ok((select count(*) from public.smart_doc_template_versions where template_id = v_tpl) = 0, 'teacher B cannot see its versions');
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_create_document(%L, 'steal')$q$, v_v1), '%ไม่มีสิทธิ์%');
  update public.smart_doc_templates set name = 'hijack' where id = v_tpl;
  perform smart_doc_test.ok(not found, 'teacher B update of A''s template affects 0 rows');
end $$;

-- A shares with B as viewer
select set_test_user('a0000000-0000-0000-0000-00000000000a');
insert into public.smart_doc_template_shares (template_id, grantee_id, role)
select id, 'b0000000-0000-0000-0000-00000000000b', 'viewer' from smart_doc_test.ids where key = 'tpl_a';
do $$ begin
  perform smart_doc_test.expect_error(
    format($q$insert into public.smart_doc_template_shares (template_id, grantee_id, role) values (%L, 'e0000000-0000-0000-0000-00000000000e', 'viewer')$q$,
      (select id from smart_doc_test.ids where key = 'tpl_a')), '%เฉพาะบัญชีครู%');
end $$;

select set_test_user('b0000000-0000-0000-0000-00000000000b');
do $$
declare
  v_tpl uuid := (select id from smart_doc_test.ids where key = 'tpl_a');
begin
  perform smart_doc_test.ok(public.smart_doc_template_access(v_tpl) = 'viewer', 'shared viewer access');
  perform smart_doc_test.ok((select count(*) from public.smart_doc_template_versions where template_id = v_tpl) = 2, 'viewer sees versions');
  update public.smart_doc_templates set name = 'viewer edit' where id = v_tpl;
  perform smart_doc_test.ok(not found, 'viewer cannot edit template');
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_create_template_version(%L)$q$, v_tpl), '%ไม่มีสิทธิ์%');
end $$;

select set_test_user('c0000000-0000-0000-0000-00000000000c');
do $$ begin
  perform smart_doc_test.ok((select count(*) from public.smart_doc_templates) = 0, 'teacher C sees no templates');
end $$;

-- ── 5. shared / system templates need admin verification ─────────────
select set_test_user('b0000000-0000-0000-0000-00000000000b');
do $$
declare
  v_tpl uuid;
  v_ver uuid;
begin
  insert into public.smart_doc_templates (category_key, name, visibility) values ('memo', 'บันทึกข้อความกลาง', 'shared') returning id into v_tpl;
  v_ver := (public.smart_doc_create_template_version(v_tpl)).id;
  perform public.smart_doc_transition_template_version(v_ver, 'in_review');
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_transition_template_version(%L, 'verified')$q$, v_ver), '%ผู้ดูแลระบบ%');
  insert into smart_doc_test.ids values ('tpl_shared_b', v_tpl), ('v_shared_b', v_ver);
end $$;

select set_test_user('d0000000-0000-0000-0000-00000000000d');
do $$
declare
  v_ver uuid := (select id from smart_doc_test.ids where key = 'v_shared_b');
  v_sys uuid;
begin
  perform smart_doc_test.ok(public.smart_doc_is_admin(), 'admin recognised');
  perform public.smart_doc_transition_template_version(v_ver, 'verified');
  perform smart_doc_test.ok((select status from public.smart_doc_template_versions where id = v_ver) = 'verified', 'admin verifies shared template');
  insert into public.smart_doc_templates (category_key, name, visibility) values ('official_order', 'คำสั่งแต่งตั้ง (ระบบ)', 'system') returning id into v_sys;
  perform smart_doc_test.ok(v_sys is not null, 'admin creates system template');
  -- admin has no implicit access to teachers' private templates
  perform smart_doc_test.ok(public.smart_doc_template_access((select id from smart_doc_test.ids where key = 'tpl_a')) is null,
    'admin has no access to a private template');
end $$;

select set_test_user('c0000000-0000-0000-0000-00000000000c');
do $$ begin
  perform smart_doc_test.ok((select count(*) from public.smart_doc_templates where visibility in ('shared', 'system')) = 2,
    'every teacher sees shared and system templates');
end $$;

-- An agent can never verify, even the owner's own private template.
select set_test_user('a0000000-0000-0000-0000-00000000000a');
do $$
declare
  v_v2 uuid := (select v.id from public.smart_doc_template_versions v
                where v.template_id = (select id from smart_doc_test.ids where key = 'tpl_a') and v.version = 2);
begin
  insert into smart_doc_test.ids values ('v2_a', v_v2);
  perform public.smart_doc_transition_template_version(v_v2, 'in_review');
end $$;
select set_test_claims('a0000000-0000-0000-0000-00000000000a', '{"smart_doc_actor":"agent"}');
do $$ begin
  perform smart_doc_test.ok(public.smart_doc_actor_type() = 'agent', 'agent claim recognised');
  perform smart_doc_test.expect_error(
    format($q$select public.smart_doc_transition_template_version(%L, 'verified')$q$, (select id from smart_doc_test.ids where key = 'v2_a')),
    '%ผู้ช่วยอัตโนมัติ%');
end $$;

-- ── 6. documents: draft lifecycle ───────────────────────────────────
select set_test_user('a0000000-0000-0000-0000-00000000000a');
do $$
declare
  v_doc public.smart_doc_documents;
  v_v2 uuid := (select id from smart_doc_test.ids where key = 'v2_a');
begin
  -- direct writes are closed
  perform smart_doc_test.expect_error(
    format($q$insert into public.smart_doc_documents (owner_id, template_version_id, category_key, title) values (auth.uid(), %L, 'worksheet', 'x')$q$,
      (select id from smart_doc_test.ids where key = 'v1_a')), '%permission denied%');

  v_doc := public.smart_doc_create_document((select id from smart_doc_test.ids where key = 'v1_a'), 'ใบงานที่ 1', '{"title":"ใบงานที่ 1","year":2569}', '2569', '2');
  insert into smart_doc_test.ids values ('doc_a', v_doc.id);
  perform smart_doc_test.ok(v_doc.status = 'draft' and v_doc.head_seq = 1, 'document created as draft at seq 1');
  perform smart_doc_test.ok((select count(*) from public.smart_doc_revisions where document_id = v_doc.id) = 1, 'creation recorded as revision 1');

  perform smart_doc_test.expect_error(format($q$update public.smart_doc_documents set data = '{}' where id = %L$q$, v_doc.id), '%permission denied%');

  v_doc := public.smart_doc_commit_revision(v_doc.id, 1, '{"type":"set_field","path":["year"],"value":2570}', '{"title":"ใบงานที่ 1","year":2570}');
  perform smart_doc_test.ok(v_doc.head_seq = 2 and (v_doc.data ->> 'year') = '2570', 'commit advances head_seq and data');

  perform smart_doc_test.expect_error(
    format($q$select public.smart_doc_commit_revision(%L, 1, '{"type":"set_field"}', '{}')$q$, v_doc.id), '%ถูกแก้ไขโดยผู้อื่น%');
  perform smart_doc_test.expect_error(
    format($q$select public.smart_doc_commit_revision(%L, 2, '{"no_type":true}', '{}')$q$, v_doc.id), '%คำสั่งไม่ถูกต้อง%');
  perform smart_doc_test.expect_error(
    format($q$select public.smart_doc_commit_revision(%L, 2, '{"type":"x"}', '[]')$q$, v_doc.id), '%ข้อมูลเอกสารไม่ถูกต้อง%');

  -- a draft (in_review) version can be tried by its owner, retired cannot be used
  perform smart_doc_test.ok((public.smart_doc_create_document(v_v2, 'ทดลองร่าง')).status = 'draft', 'template owner can try an unverified version');

  perform smart_doc_test.expect_error($q$update public.smart_doc_revisions set command = '{"type":"x"}'$q$, '%permission denied%');
end $$;

-- append-only and version locks also hold for privileged code paths
reset role;
do $$ begin
  perform smart_doc_test.expect_error(
    format($q$update public.smart_doc_template_versions set notes = 'x' where id = %L$q$, (select id from smart_doc_test.ids where key = 'v1_a')),
    '%ไม่ใช่ฉบับร่าง%');
  perform smart_doc_test.expect_error(
    format($q$delete from public.smart_doc_template_versions where id = %L$q$, (select id from smart_doc_test.ids where key = 'v1_a')),
    '%ฉบับร่าง%');
  perform smart_doc_test.expect_error($q$update public.smart_doc_revisions set actor_type = 'system'$q$, '%เพิ่มอย่างเดียว%');
  perform smart_doc_test.expect_error($q$delete from public.smart_doc_audit_log$q$, '%เพิ่มอย่างเดียว%');
end $$;
set role authenticated;

-- teacher B: no access until shared as editor; then can edit but not finalize
select set_test_user('b0000000-0000-0000-0000-00000000000b');
do $$
declare
  v_doc uuid := (select id from smart_doc_test.ids where key = 'doc_a');
begin
  perform smart_doc_test.ok((select count(*) from public.smart_doc_documents where id = v_doc) = 0, 'teacher B cannot see A''s document');
  perform smart_doc_test.ok((select count(*) from public.smart_doc_revisions where document_id = v_doc) = 0, 'teacher B cannot see its revisions');
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_commit_revision(%L, 2, '{"type":"x"}', '{}')$q$, v_doc), '%ไม่มีสิทธิ์%');
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_clone_document(%L)$q$, v_doc), '%ไม่มีสิทธิ์%');
end $$;

select set_test_user('a0000000-0000-0000-0000-00000000000a');
insert into public.smart_doc_document_shares (document_id, grantee_id, role)
select id, 'b0000000-0000-0000-0000-00000000000b', 'editor' from smart_doc_test.ids where key = 'doc_a';

select set_test_user('b0000000-0000-0000-0000-00000000000b');
do $$
declare
  v_doc uuid := (select id from smart_doc_test.ids where key = 'doc_a');
begin
  perform smart_doc_test.ok(public.smart_doc_document_access(v_doc) = 'editor', 'shared editor access');
  perform smart_doc_test.ok((public.smart_doc_commit_revision(v_doc, 2, '{"type":"set_field","path":["title"],"value":"แก้โดย B"}',
    '{"title":"แก้โดย B","year":2570}')).head_seq = 3, 'editor commits a revision');
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_finalize_document(%L, 3)$q$, v_doc), '%เฉพาะเจ้าของ%');
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_delete_draft(%L)$q$, v_doc), '%เฉพาะเจ้าของ%');
  perform smart_doc_test.expect_error(
    format($q$insert into public.smart_doc_document_shares (document_id, grantee_id, role) values (%L, 'c0000000-0000-0000-0000-00000000000c', 'viewer')$q$, v_doc),
    '%row-level security%');
end $$;

-- ── 7. change sets: agent proposes, human decides ────────────────────
select set_test_claims('a0000000-0000-0000-0000-00000000000a', '{"smart_doc_actor":"agent"}');
do $$
declare
  v_doc uuid := (select id from smart_doc_test.ids where key = 'doc_a');
  v_cs public.smart_doc_change_sets;
begin
  v_cs := public.smart_doc_propose_change_set(v_doc, 3, '[{"type":"shift_year","delta":1}]', 'เปลี่ยนปีเป็น 2571');
  perform smart_doc_test.ok(v_cs.status = 'pending' and v_cs.actor_type = 'agent', 'agent proposal stored as pending agent change set');
  insert into smart_doc_test.ids values ('cs_agent', v_cs.id);
  perform smart_doc_test.expect_error(
    format($q$select public.smart_doc_commit_revision(%L, 3, '{"type":"apply_change_set"}', '{"title":"x"}', %L)$q$, v_doc, v_cs.id),
    '%ผู้ช่วยอัตโนมัติ%');
  perform smart_doc_test.expect_error(
    format($q$select public.smart_doc_commit_revision(%L, 3, '{"type":"set_field"}', '{"title":"agent direct"}')$q$, v_doc),
    '%แก้เอกสารโดยตรงไม่ได้%');
  perform smart_doc_test.expect_error(
    format($q$select public.smart_doc_update_document_meta(%L, 'agent title', null, null, 'thai')$q$, v_doc), '%ผู้ช่วยอัตโนมัติ%');
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_finalize_document(%L, 3)$q$, v_doc), '%ผู้ช่วยอัตโนมัติ%');
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_delete_draft(%L)$q$, v_doc), '%ผู้ช่วยอัตโนมัติ%');
end $$;

select set_test_user('a0000000-0000-0000-0000-00000000000a');
do $$
declare
  v_doc uuid := (select id from smart_doc_test.ids where key = 'doc_a');
  v_cs uuid := (select id from smart_doc_test.ids where key = 'cs_agent');
  v_res public.smart_doc_documents;
  v_rej public.smart_doc_change_sets;
begin
  v_res := public.smart_doc_commit_revision(v_doc, 3, '{"type":"apply_change_set"}', '{"title":"แก้โดย B","year":2571}', v_cs);
  perform smart_doc_test.ok(v_res.head_seq = 4, 'owner accepts agent change set');
  perform smart_doc_test.ok((select status = 'accepted' and applied_seq = 4 from public.smart_doc_change_sets where id = v_cs), 'change set marked accepted');
  perform smart_doc_test.ok(
    (select r.actor_type = 'user' and r.actor_id = auth.uid() and r.change_set_id = v_cs and c.actor_type = 'agent'
     from public.smart_doc_revisions r join public.smart_doc_change_sets c on c.id = r.change_set_id
     where r.document_id = v_doc and r.seq = 4),
    'accepted revision: committed by the person, linked to the agent proposal');

  v_rej := public.smart_doc_reject_change_set((public.smart_doc_propose_change_set(v_doc, 4, '[{"type":"set_field"}]', 'x')).id);
  perform smart_doc_test.ok(v_rej.status = 'rejected', 'change set rejected');
  perform public.smart_doc_propose_change_set(v_doc, 4, '[{"type":"set_field"}]', 'pending at finalize');

  -- finalize, then the draft is locked
  v_res := public.smart_doc_finalize_document(v_doc, 4);
  perform smart_doc_test.ok(v_res.status = 'final' and v_res.finalized_at is not null, 'owner finalizes');
  perform smart_doc_test.ok((select count(*) from public.smart_doc_change_sets where document_id = v_doc and status = 'pending') = 0,
    'pending change sets superseded at finalize');
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_commit_revision(%L, 4, '{"type":"x"}', '{}')$q$, v_doc), '%ฉบับร่าง%');
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_update_document_meta(%L, 't', null, null, 'thai')$q$, v_doc), '%ฉบับร่าง%');
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_delete_draft(%L)$q$, v_doc), '%ฉบับร่าง%');

  -- reuse last year's final document
  v_res := public.smart_doc_clone_document(v_doc, 'ใบงานที่ 1 ปี 2571');
  perform smart_doc_test.ok(v_res.status = 'draft' and v_res.source_document_id = v_doc and (v_res.data ->> 'year') = '2571',
    'clone creates a new draft with the source data');
  perform public.smart_doc_delete_draft(v_res.id);
  perform smart_doc_test.ok(not exists (select 1 from public.smart_doc_documents where id = v_res.id), 'owner deletes a draft');

  v_res := public.smart_doc_cancel_document(v_doc, 'ทดสอบยกเลิก');
  perform smart_doc_test.ok(v_res.status = 'cancelled', 'owner cancels a final document');
end $$;

-- ── 8. audit log ─────────────────────────────────────────────────────
do $$
declare
  v_doc uuid := (select id from smart_doc_test.ids where key = 'doc_a');
begin
  perform smart_doc_test.ok((select count(*) from public.smart_doc_audit_log where resource_id = v_doc and action = 'document.status') >= 2,
    'document status changes audited');
  perform smart_doc_test.ok(exists (select 1 from public.smart_doc_audit_log where action = 'change_set.insert' and actor_type = 'agent'),
    'agent proposal audited as agent');
  perform smart_doc_test.ok(exists (select 1 from public.smart_doc_audit_log where action = 'template_version.status'),
    'version status changes audited');
  perform smart_doc_test.expect_error($q$insert into public.smart_doc_audit_log (actor_type, action, resource_type, resource_id) values ('user', 'x.y', 'document', gen_random_uuid())$q$,
    '%permission denied%');
  perform smart_doc_test.expect_error($q$select public.smart_doc_log('x.y', 'document', gen_random_uuid(), null)$q$, '%permission denied%');
end $$;

select set_test_user('c0000000-0000-0000-0000-00000000000c');
do $$ begin
  perform smart_doc_test.ok((select count(*) from public.smart_doc_audit_log) = 0, 'unrelated teacher sees no audit entries');
end $$;

-- ── 9. storage bucket ────────────────────────────────────────────────
select set_test_user('a0000000-0000-0000-0000-00000000000a');
do $$
declare
  v_file uuid;
begin
  insert into storage.objects (bucket_id, name, owner) values ('smart-doc-sources', 'a0000000-0000-0000-0000-00000000000a/f1.docx', auth.uid());
  perform smart_doc_test.expect_error(
    $q$insert into storage.objects (bucket_id, name) values ('smart-doc-sources', 'b0000000-0000-0000-0000-00000000000b/evil.docx')$q$,
    '%row-level security%');
  insert into public.smart_doc_source_files (file_name, format, mime_type, size_bytes, sha256, storage_path)
  values ('คำสั่ง.docx', 'docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 1234,
          repeat('a', 64), 'a0000000-0000-0000-0000-00000000000a/f1.docx')
  returning id into v_file;
  perform smart_doc_test.expect_error(
    $q$insert into public.smart_doc_source_files (file_name, format, mime_type, size_bytes, sha256, storage_path)
       values ('x.docx', 'docx', 'application/pdf', 1, repeat('b', 64), 'a0000000-0000-0000-0000-00000000000a/x.docx')$q$, '%format_mime%');
  perform smart_doc_test.expect_error(
    $q$insert into public.smart_doc_source_files (file_name, format, mime_type, size_bytes, sha256, storage_path)
       values ('x.pdf', 'pdf', 'application/pdf', 1, repeat('b', 64), 'b0000000-0000-0000-0000-00000000000b/x.pdf')$q$, '%path_owner%');
  -- registered file cannot be removed from storage (simulating the Storage API session)
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects where bucket_id = 'smart-doc-sources' and name = 'a0000000-0000-0000-0000-00000000000a/f1.docx';
  perform smart_doc_test.ok(found is false, 'registered source object cannot be deleted');
  insert into smart_doc_test.ids values ('file_a', v_file);
end $$;

select set_test_user('b0000000-0000-0000-0000-00000000000b');
do $$ begin
  perform smart_doc_test.ok((select count(*) from storage.objects where bucket_id = 'smart-doc-sources') = 0, 'teacher B cannot see A''s source object');
  perform smart_doc_test.ok((select count(*) from public.smart_doc_source_files) = 0, 'teacher B cannot see A''s source file row');
end $$;

-- ── 9b. server-side validation ───────────────────────────────────────
select set_test_user('a0000000-0000-0000-0000-00000000000a');
do $$
declare
  v_doc public.smart_doc_documents;
  v_v1 uuid := (select id from smart_doc_test.ids where key = 'v1_a');
  v_tpl uuid;
  v_bad uuid;
begin
  -- create_document validates the initial data
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_create_document(%L, 'bad', '{"year":"2569"}')$q$, v_v1), '%ต้องเป็นตัวเลข%');
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_create_document(%L, 'bad', '{"hack":true}')$q$, v_v1), '%ไม่มีช่องนี้%');
  v_doc := public.smart_doc_create_document(v_v1, 'validation', '{}');
  -- commit validates the result, whatever the client claims
  perform smart_doc_test.expect_error(
    format($q$select public.smart_doc_commit_revision(%L, 1, '{"type":"set_field"}', '{"items":[{"q":5}]}')$q$, v_doc.id), '%ต้องเป็นข้อความ%');
  perform smart_doc_test.expect_error(
    format($q$select public.smart_doc_commit_revision(%L, 1, '{"type":"set_field"}', '{"items":[{"q":"x","evil":"<script>"}]}')$q$, v_doc.id), '%ไม่มีช่องนี้%');
  perform smart_doc_test.ok((select head_seq from public.smart_doc_documents where id = v_doc.id) = 1, 'rejected commits leave the document unchanged');
  -- an incomplete draft cannot be finalized, even by calling the RPC directly
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_finalize_document(%L, 1)$q$, v_doc.id), '%กรุณากรอก%');
  v_doc := public.smart_doc_commit_revision(v_doc.id, 1, '{"type":"set_field"}', '{"title":"ครบแล้ว"}');
  perform smart_doc_test.ok((public.smart_doc_finalize_document(v_doc.id, 2)).status = 'final', 'complete draft finalizes');

  -- a broken field schema cannot leave draft
  insert into public.smart_doc_templates (category_key, name) values ('other', 'schema check') returning id into v_tpl;
  v_bad := (public.smart_doc_create_template_version(v_tpl)).id;
  update public.smart_doc_template_versions set field_schema = '{"type":"object","properties":{"x":{"type":"date"}}}' where id = v_bad;
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_transition_template_version(%L, 'in_review')$q$, v_bad), '%โครงสร้างแบบฟอร์มไม่ถูกต้อง%');
  update public.smart_doc_template_versions set field_schema = '{"type":"object","required":["missing"],"properties":{}}' where id = v_bad;
  perform smart_doc_test.expect_error(format($q$select public.smart_doc_transition_template_version(%L, 'in_review')$q$, v_bad), '%ช่องบังคับ%');
  insert into smart_doc_test.ids values ('tpl_schema_a', v_tpl), ('v_schema_a', v_bad);
end $$;

-- a version may not point at another teacher's source file
select set_test_user('b0000000-0000-0000-0000-00000000000b');
do $$
declare
  v_tpl uuid;
  v_ver uuid;
  v_file uuid := (select id from smart_doc_test.ids where key = 'file_a');
begin
  insert into public.smart_doc_templates (category_key, name) values ('memo', 'steal file') returning id into v_tpl;
  v_ver := (public.smart_doc_create_template_version(v_tpl)).id;
  perform smart_doc_test.expect_error(
    format($q$update public.smart_doc_template_versions set render_strategy = 'docx-patch', source_file_id = %L where id = %L$q$, v_file, v_ver),
    '%ไม่มีสิทธิ์ใช้ไฟล์นี้%');
  perform smart_doc_test.ok(not public.smart_doc_can_read_source_file(v_file), 'teacher B still cannot read A''s source file');
end $$;

select set_test_user('a0000000-0000-0000-0000-00000000000a');
do $$
declare
  v_ver uuid := (select id from smart_doc_test.ids where key = 'v_schema_a');
begin
  update public.smart_doc_template_versions set render_strategy = 'docx-patch', source_file_id = (select id from smart_doc_test.ids where key = 'file_a') where id = v_ver;
  perform smart_doc_test.ok(found, 'owner can attach their own source file');
end $$;

-- validation parity with the TypeScript validator (same fixture file)
reset role;
\set cases `cat supabase/tests/fixtures/smart_doc_validation_cases.json`
select set_config('smart_doc_test.cases', :'cases', false);
do $$
declare
  c jsonb;
  v_draft boolean;
  v_final boolean;
  n integer := 0;
begin
  for c in select value from jsonb_array_elements(current_setting('smart_doc_test.cases')::jsonb) loop
    v_draft := cardinality(public.smart_doc_validate_data(c -> 'schema', c -> 'data', false)) = 0;
    v_final := cardinality(public.smart_doc_validate_data(c -> 'schema', c -> 'data', true)) = 0;
    if v_draft is distinct from (c ->> 'draft')::boolean or v_final is distinct from (c ->> 'final')::boolean then
      raise exception 'FAILED: validation case "%" draft=% final=% (expected %/%)', c ->> 'name', v_draft, v_final, c ->> 'draft', c ->> 'final';
    end if;
    n := n + 1;
  end loop;
  perform smart_doc_test.ok(n >= 30, format('server validator matches %s shared validation cases', n));
end $$;
set role authenticated;

-- ── 10. isolation: existing tables untouched ─────────────────────────
reset role;
select clear_test_user();
do $$ begin
  perform smart_doc_test.ok(
    (select count(*) from smart_doc_test.baseline b
     where b.n <> case b.t
       when 'profiles' then (select count(*) from public.profiles)
       when 'students' then (select count(*) from public.students)
       when 'classrooms' then (select count(*) from public.classrooms)
       when 'assignments' then (select count(*) from public.assignments)
       when 'storage_buckets' then (select count(*) from storage.buckets)
     end) = 0,
    'existing tables have the same row counts after all smart_doc operations');
  perform smart_doc_test.ok(
    not exists (select 1 from pg_policies where schemaname = 'public' and tablename not like 'smart_doc_%' and policyname like 'smart_doc%'),
    'no smart_doc policy on an existing public table');
end $$;

-- cleanup of test-only objects (fixtures stay in this disposable DB)
drop schema smart_doc_test cascade;
\echo 'ALL 0034 SMART DOCUMENT TESTS PASSED'
