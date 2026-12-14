-- Regression test: 0046 clear_attendance_records ("ยกเลิกการเช็คชื่อ" รายบุคคล).
--
-- DEV-ONLY verification script, not a migration. Run against a disposable local Postgres with
-- every migration through 0046 applied plus 00_shim.sql (see
-- supabase/tests/0009_student_link_rpc_permissions.sql for the setup). NEVER against Supabase.
--
-- Synthetic fixtures only (rpctest-* names, 99999991/2/3/4-... ids). Covers: the owner clears
-- one student of one session; nothing else is touched (other students, the homeroom session,
-- another คาบ); clearing again or on a day without a session returns 0 and creates nothing;
-- another teacher, a student outside the room, an unlinked subject, an anonymous caller and a
-- Hermes agent session are all refused with nothing deleted; there is still no DELETE policy.

\set ON_ERROR_STOP 1

-- ==================================================
-- Fixtures (idempotent)
-- ==================================================
reset role;
select public.clear_test_user();

delete from public.attendance_records where attendance_session_id in (
  select id from public.attendance_sessions where classroom_id in ('99999992-0000-0000-0000-000000000046', '99999992-0000-0000-0000-000000000047')
);
delete from public.attendance_sessions where classroom_id in ('99999992-0000-0000-0000-000000000046', '99999992-0000-0000-0000-000000000047');
delete from public.subject_classrooms where subject_id in ('99999994-0000-0000-0000-000000000046', '99999994-0000-0000-0000-000000000047');
delete from public.subjects where id in ('99999994-0000-0000-0000-000000000046', '99999994-0000-0000-0000-000000000047');
delete from public.classroom_students where classroom_id in ('99999992-0000-0000-0000-000000000046', '99999992-0000-0000-0000-000000000047');
delete from public.students where created_by in ('99999991-0000-0000-0000-000000000046', '99999991-0000-0000-0000-000000000047');
delete from public.classrooms where id in ('99999992-0000-0000-0000-000000000046', '99999992-0000-0000-0000-000000000047');
delete from public.profiles where id in ('99999991-0000-0000-0000-000000000046', '99999991-0000-0000-0000-000000000047');
delete from auth.users where id in ('99999991-0000-0000-0000-000000000046', '99999991-0000-0000-0000-000000000047');

insert into auth.users (id, email) values
  ('99999991-0000-0000-0000-000000000046', 'rpctest-clear-teacher-a@example.com'),
  ('99999991-0000-0000-0000-000000000047', 'rpctest-clear-teacher-b@example.com');
insert into public.profiles (id, email, display_name, role) values
  ('99999991-0000-0000-0000-000000000046', 'rpctest-clear-teacher-a@example.com', 'Clear Test Teacher A', 'teacher'),
  ('99999991-0000-0000-0000-000000000047', 'rpctest-clear-teacher-b@example.com', 'Clear Test Teacher B', 'teacher')
on conflict (id) do update set email = excluded.email, display_name = excluded.display_name, role = excluded.role;

-- Room A (teacher A) with students 1-3; room B (teacher B) with student 4.
insert into public.classrooms (id, teacher_id, name) values
  ('99999992-0000-0000-0000-000000000046', '99999991-0000-0000-0000-000000000046', 'rpctest-clear-room-a'),
  ('99999992-0000-0000-0000-000000000047', '99999991-0000-0000-0000-000000000047', 'rpctest-clear-room-b');
insert into public.students (id, student_code, number, first_name, last_name, status, created_by) values
  ('99999993-0000-0000-0000-000000004601', '46001', 1, 'นักเรียนทดสอบ', 'หนึ่ง', 'active', '99999991-0000-0000-0000-000000000046'),
  ('99999993-0000-0000-0000-000000004602', '46002', 2, 'นักเรียนทดสอบ', 'สอง', 'active', '99999991-0000-0000-0000-000000000046'),
  ('99999993-0000-0000-0000-000000004603', '46003', 3, 'นักเรียนทดสอบ', 'สาม', 'active', '99999991-0000-0000-0000-000000000046'),
  ('99999993-0000-0000-0000-000000004604', '46004', 1, 'นักเรียนทดสอบ', 'สี่', 'active', '99999991-0000-0000-0000-000000000047');
insert into public.classroom_students (classroom_id, student_id) values
  ('99999992-0000-0000-0000-000000000046', '99999993-0000-0000-0000-000000004601'),
  ('99999992-0000-0000-0000-000000000046', '99999993-0000-0000-0000-000000004602'),
  ('99999992-0000-0000-0000-000000000046', '99999993-0000-0000-0000-000000004603'),
  ('99999992-0000-0000-0000-000000000047', '99999993-0000-0000-0000-000000004604');

-- Subject A (teacher A) linked to room A; subject B (teacher A) NOT linked to room A.
insert into public.subjects (id, teacher_id, name) values
  ('99999994-0000-0000-0000-000000000046', '99999991-0000-0000-0000-000000000046', 'rpctest-clear-subject-a'),
  ('99999994-0000-0000-0000-000000000047', '99999991-0000-0000-0000-000000000046', 'rpctest-clear-subject-b');
insert into public.subject_classrooms (subject_id, classroom_id) values
  ('99999994-0000-0000-0000-000000000046', '99999992-0000-0000-0000-000000000046');

-- ==================================================
-- Assertions
-- ==================================================
do $$
declare
  c_room constant uuid := '99999992-0000-0000-0000-000000000046';
  c_room_b constant uuid := '99999992-0000-0000-0000-000000000047';
  c_subject constant uuid := '99999994-0000-0000-0000-000000000046';
  c_unlinked constant uuid := '99999994-0000-0000-0000-000000000047';
  c_s1 constant uuid := '99999993-0000-0000-0000-000000004601';
  c_s2 constant uuid := '99999993-0000-0000-0000-000000004602';
  c_s3 constant uuid := '99999993-0000-0000-0000-000000004603';
  c_s4 constant uuid := '99999993-0000-0000-0000-000000004604';
  c_day constant date := date '2026-12-01';
  v_all jsonb;
  v_n integer;
  v_sessions integer;
  v_failed boolean;
begin
  set role authenticated;
  perform public.set_test_user('99999991-0000-0000-0000-000000000046');

  v_all := jsonb_build_array(
    jsonb_build_object('student_id', c_s1, 'status', 'absent', 'note', 'เช็คผิดคน'),
    jsonb_build_object('student_id', c_s2, 'status', 'present', 'note', null),
    jsonb_build_object('student_id', c_s3, 'status', 'late', 'note', null));
  perform public.save_attendance_session(c_room, c_day, v_all, c_subject, null);   -- subject, no คาบ
  perform public.save_attendance_session(c_room, c_day, v_all, c_subject, 2);      -- subject, คาบ 2
  perform public.save_attendance_session(c_room, c_day, v_all, null, null);        -- homeroom

  -- 1. The owner clears student 1 of the subject session: exactly one record goes.
  v_n := public.clear_attendance_records(c_room, c_day, array[c_s1], c_subject, null);
  if v_n <> 1 then raise exception 'FAIL 1: expected 1 cleared, got %', v_n; end if;
  if exists (
    select 1 from public.attendance_records r join public.attendance_sessions s on s.id = r.attendance_session_id
     where s.classroom_id = c_room and s.attendance_date = c_day and s.subject_id = c_subject and s.period_number is null and r.student_id = c_s1
  ) then raise exception 'FAIL 1: student 1 still has a record in the subject session'; end if;
  raise notice 'PASS 1: owner cleared one student (1 record)';

  -- 2. Nothing else moved: students 2-3 in that session, คาบ 2 and homeroom keep all three.
  select count(*) into v_n from public.attendance_records r join public.attendance_sessions s on s.id = r.attendance_session_id
   where s.classroom_id = c_room and s.attendance_date = c_day;
  if v_n <> 8 then raise exception 'FAIL 2: expected 8 records left (2 + 3 + 3), got %', v_n; end if;
  if not exists (
    select 1 from public.attendance_records r join public.attendance_sessions s on s.id = r.attendance_session_id
     where s.classroom_id = c_room and s.subject_id = c_subject and s.period_number = 2 and r.student_id = c_s1 and r.status = 'absent'
  ) then raise exception 'FAIL 2: คาบ 2 record of student 1 was touched'; end if;
  if not exists (
    select 1 from public.attendance_records r join public.attendance_sessions s on s.id = r.attendance_session_id
     where s.classroom_id = c_room and s.subject_id is null and r.student_id = c_s1
  ) then raise exception 'FAIL 2: homeroom record of student 1 was touched'; end if;
  raise notice 'PASS 2: other students, the คาบ-2 session and the homeroom session are untouched';

  -- 3. Clearing again is a no-op (0); a day with no session returns 0 and creates no session.
  v_n := public.clear_attendance_records(c_room, c_day, array[c_s1], c_subject, null);
  if v_n <> 0 then raise exception 'FAIL 3: second clear expected 0, got %', v_n; end if;
  select count(*) into v_sessions from public.attendance_sessions where classroom_id = c_room;
  v_n := public.clear_attendance_records(c_room, date '2026-12-02', array[c_s2], c_subject, null);
  if v_n <> 0 then raise exception 'FAIL 3: clear on a day without a session expected 0, got %', v_n; end if;
  if (select count(*) from public.attendance_sessions where classroom_id = c_room) <> v_sessions then
    raise exception 'FAIL 3: a session was created by clear_attendance_records';
  end if;
  raise notice 'PASS 3: repeat clear and missing session return 0; no session is ever created';

  -- 4. A student outside the room in the list: refused, and the in-room student is NOT cleared.
  v_failed := false;
  begin
    perform public.clear_attendance_records(c_room, c_day, array[c_s2, c_s4], c_subject, null);
  exception when insufficient_privilege then v_failed := true;
  end;
  if not v_failed then raise exception 'FAIL 4: a student from another room was accepted'; end if;
  if not exists (
    select 1 from public.attendance_records r join public.attendance_sessions s on s.id = r.attendance_session_id
     where s.classroom_id = c_room and s.subject_id = c_subject and s.period_number is null and r.student_id = c_s2
  ) then raise exception 'FAIL 4: student 2 was cleared by a refused call'; end if;
  raise notice 'PASS 4: a student outside the room is refused; nothing is deleted';

  -- 5. A subject not linked to the room is refused.
  v_failed := false;
  begin
    perform public.clear_attendance_records(c_room, c_day, array[c_s2], c_unlinked, null);
  exception when insufficient_privilege then v_failed := true;
  end;
  if not v_failed then raise exception 'FAIL 5: an unlinked subject was accepted'; end if;
  raise notice 'PASS 5: an unlinked subject is refused';

  -- 6. A คาบ without a subject is refused (that session cannot exist).
  v_failed := false;
  begin
    perform public.clear_attendance_records(c_room, c_day, array[c_s2], null, 2);
  exception when invalid_parameter_value then v_failed := true;
  end;
  if not v_failed then raise exception 'FAIL 6: a คาบ without a subject was accepted'; end if;
  raise notice 'PASS 6: คาบ without subject is refused';

  -- 7. Another teacher: refused for room A; nothing deleted.
  perform public.set_test_user('99999991-0000-0000-0000-000000000047');
  v_failed := false;
  begin
    perform public.clear_attendance_records(c_room, c_day, array[c_s2, c_s3], c_subject, null);
  exception when insufficient_privilege then v_failed := true;
  end;
  if not v_failed then raise exception 'FAIL 7: another teacher cleared room A'; end if;
  -- and the table itself still refuses a direct delete (no DELETE policy): 0 rows go.
  delete from public.attendance_records r using public.attendance_sessions s
   where s.id = r.attendance_session_id and s.classroom_id = c_room;
  perform public.set_test_user('99999991-0000-0000-0000-000000000046');
  delete from public.attendance_records r using public.attendance_sessions s
   where s.id = r.attendance_session_id and s.classroom_id = c_room;
  select count(*) into v_n from public.attendance_records r join public.attendance_sessions s on s.id = r.attendance_session_id
   where s.classroom_id = c_room and s.attendance_date = c_day;
  if v_n <> 8 then raise exception 'FAIL 7: expected 8 records after refused deletes, got %', v_n; end if;
  raise notice 'PASS 7: another teacher is refused; direct table deletes remove nothing (owner included)';

  -- 8. A Hermes agent session of the owner is blocked by the 0038 trigger.
  perform set_config('request.jwt.claims', json_build_object('sub', '99999991-0000-0000-0000-000000000046', 'role', 'authenticated', 'hermes_actor', 'agent')::text, false);
  v_failed := false;
  begin
    perform public.clear_attendance_records(c_room, c_day, array[c_s2], c_subject, null);
  exception when insufficient_privilege then v_failed := true;
  end;
  perform public.set_test_user('99999991-0000-0000-0000-000000000046');
  if not v_failed then raise exception 'FAIL 8: an agent session cleared a record'; end if;
  raise notice 'PASS 8: a Hermes agent session cannot clear';

  -- 9. Not signed in: refused.
  perform public.clear_test_user();
  v_failed := false;
  begin
    perform public.clear_attendance_records(c_room, c_day, array[c_s2], c_subject, null);
  exception when invalid_authorization_specification then v_failed := true;
  end;
  if not v_failed then raise exception 'FAIL 9: an unauthenticated call was accepted'; end if;
  raise notice 'PASS 9: not signed in is refused';

  reset role;
end
$$;

-- 10. Grants and policies.
do $$
begin
  if has_function_privilege('anon', 'public.clear_attendance_records(uuid,date,uuid[],uuid,integer)', 'execute') then
    raise exception 'FAIL 10: anon can execute clear_attendance_records';
  end if;
  if not has_function_privilege('authenticated', 'public.clear_attendance_records(uuid,date,uuid[],uuid,integer)', 'execute') then
    raise exception 'FAIL 10: authenticated cannot execute clear_attendance_records';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'attendance_records' and cmd in ('DELETE', 'ALL')) then
    raise exception 'FAIL 10: a DELETE policy exists on attendance_records';
  end if;
  raise notice 'PASS 10: anon cannot execute; authenticated can; still no DELETE policy';
end
$$;

-- Cleanup.
reset role;
select public.clear_test_user();
delete from public.attendance_records where attendance_session_id in (
  select id from public.attendance_sessions where classroom_id in ('99999992-0000-0000-0000-000000000046', '99999992-0000-0000-0000-000000000047')
);
delete from public.attendance_sessions where classroom_id in ('99999992-0000-0000-0000-000000000046', '99999992-0000-0000-0000-000000000047');
delete from public.subject_classrooms where subject_id in ('99999994-0000-0000-0000-000000000046', '99999994-0000-0000-0000-000000000047');
delete from public.subjects where id in ('99999994-0000-0000-0000-000000000046', '99999994-0000-0000-0000-000000000047');
delete from public.classroom_students where classroom_id in ('99999992-0000-0000-0000-000000000046', '99999992-0000-0000-0000-000000000047');
delete from public.students where created_by in ('99999991-0000-0000-0000-000000000046', '99999991-0000-0000-0000-000000000047');
delete from public.classrooms where id in ('99999992-0000-0000-0000-000000000046', '99999992-0000-0000-0000-000000000047');
delete from public.profiles where id in ('99999991-0000-0000-0000-000000000046', '99999991-0000-0000-0000-000000000047');
delete from auth.users where id in ('99999991-0000-0000-0000-000000000046', '99999991-0000-0000-0000-000000000047');
