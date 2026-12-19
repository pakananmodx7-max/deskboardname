-- Test: 0060 LINE student bridge. DEV-ONLY, disposable local Postgres with 00_shim.sql and every
-- migration through 0060 applied. NEVER against Supabase. Synthetic data only (ids 9999...60xx).
--
--   L1  a correct code links the LINE user; the next call says already_linked (no code needed)
--   L2  wrong, empty, malformed and ambiguous codes, and a student already linked to another LINE
--       account, all answer exactly "invalid" (nothing reveals whether a code exists)
--   L3  one LINE account = one student; one student = one LINE account
--   L4  5 failed attempts in 15 minutes → locked, even with the right code
--   L5  the global failure limit answers "busy"
--   R1  assignments: only the student's current rooms, not archived, the student's OWN submission
--   R2  student A's LINE user id never returns student B's submissions or scores
--   R3  exam results: only live published snapshots; revoked and unpublished are absent
--   R4  announcements: only published ones of the student's subjects/rooms
--   R5  an unlinked LINE user reads nothing
--   N1  publishing with notify queues one LINE notice per linked student; without notify, none
--   N2  a revoked score is cancelled at claim time, never returned for sending
--   N3  send results: ok → sent; retryable → pending with backoff; 5 failures → failed
--   N4  a student who unlinked is skipped
--   U1  unfollow / student request unlink; a teacher of the student can unlink, another cannot
--   P1  anon and authenticated cannot execute any service function; tables are closed to clients

\set ON_ERROR_STOP 1
reset role;
select public.clear_test_user();

-- ---------- fixtures ----------
delete from public.exam_sessions where id in ('99999995-0000-0000-0000-000000006001', '99999995-0000-0000-0000-000000006002');
delete from public.course_announcements where subject_id = '99999994-0000-0000-0000-000000006001';
delete from public.assignment_submissions where assignment_id in (select id from public.assignments where classroom_id in ('99999992-0000-0000-0000-000000006001', '99999992-0000-0000-0000-000000006002'));
delete from public.assignments where classroom_id in ('99999992-0000-0000-0000-000000006001', '99999992-0000-0000-0000-000000006002');
delete from public.line_outbox where student_id in (select id from public.students where created_by = '99999991-0000-0000-0000-000000006001');
delete from public.line_student_links where student_id in (select id from public.students where created_by = '99999991-0000-0000-0000-000000006001');
delete from public.line_link_attempts;
delete from public.subject_classrooms where subject_id = '99999994-0000-0000-0000-000000006001';
delete from public.subjects where id = '99999994-0000-0000-0000-000000006001';
delete from public.classroom_students where classroom_id in ('99999992-0000-0000-0000-000000006001', '99999992-0000-0000-0000-000000006002');
delete from public.students where created_by in ('99999991-0000-0000-0000-000000006001', '99999991-0000-0000-0000-000000006002');
delete from public.classrooms where id in ('99999992-0000-0000-0000-000000006001', '99999992-0000-0000-0000-000000006002');

insert into auth.users (id, email, raw_app_meta_data) values
  ('99999991-0000-0000-0000-000000006001', 'line-test-teacher-a@example.com', '{"krunameclass_allow_teacher":"true"}'),
  ('99999991-0000-0000-0000-000000006002', 'line-test-teacher-b@example.com', '{"krunameclass_allow_teacher":"true"}')
on conflict (id) do nothing;
insert into public.profiles (id, email, display_name, role) values
  ('99999991-0000-0000-0000-000000006001', 'line-test-teacher-a@example.com', 'LINE Test A', 'teacher'),
  ('99999991-0000-0000-0000-000000006002', 'line-test-teacher-b@example.com', 'LINE Test B', 'teacher')
on conflict (id) do update set role = excluded.role;

insert into public.classrooms (id, teacher_id, name) values
  ('99999992-0000-0000-0000-000000006001', '99999991-0000-0000-0000-000000006001', 'ม.5/1-line'),
  ('99999992-0000-0000-0000-000000006002', '99999991-0000-0000-0000-000000006002', 'ม.5/2-line');
insert into public.students (id, student_code, number, first_name, last_name, status, created_by) values
  ('99999993-0000-0000-0000-000000006001', '69060001', 1, 'เอ', 'ทดสอบ', 'active', '99999991-0000-0000-0000-000000006001'),
  ('99999993-0000-0000-0000-000000006002', '69060002', 2, 'บี', 'ทดสอบ', 'active', '99999991-0000-0000-0000-000000006001'),
  ('99999993-0000-0000-0000-000000006003', '69060099', 3, 'ซ้ำหนึ่ง', 'ทดสอบ', 'active', '99999991-0000-0000-0000-000000006001'),
  ('99999993-0000-0000-0000-000000006004', '69060099', 1, 'ซ้ำสอง', 'ทดสอบ', 'active', '99999991-0000-0000-0000-000000006002'),
  ('99999993-0000-0000-0000-000000006005', '69060005', 2, 'ดี', 'ห้องบี', 'active', '99999991-0000-0000-0000-000000006002');
insert into public.classroom_students (classroom_id, student_id) values
  ('99999992-0000-0000-0000-000000006001', '99999993-0000-0000-0000-000000006001'),
  ('99999992-0000-0000-0000-000000006001', '99999993-0000-0000-0000-000000006002'),
  ('99999992-0000-0000-0000-000000006002', '99999993-0000-0000-0000-000000006005');
insert into public.subjects (id, teacher_id, name) values ('99999994-0000-0000-0000-000000006001', '99999991-0000-0000-0000-000000006001', 'สังคมศึกษา-line');
insert into public.subject_classrooms (subject_id, classroom_id) values ('99999994-0000-0000-0000-000000006001', '99999992-0000-0000-0000-000000006001');

insert into public.assignments (id, subject_id, classroom_id, title, max_score, due_date, is_archived) values
  ('99999996-0000-0000-0000-000000006001', '99999994-0000-0000-0000-000000006001', '99999992-0000-0000-0000-000000006001', 'ใบงานเศรษฐศาสตร์', 10, current_date - 3, false),
  ('99999996-0000-0000-0000-000000006002', '99999994-0000-0000-0000-000000006001', '99999992-0000-0000-0000-000000006001', 'แบบฝึกหัดภูมิศาสตร์', 10, current_date + 5, false),
  ('99999996-0000-0000-0000-000000006003', '99999994-0000-0000-0000-000000006001', '99999992-0000-0000-0000-000000006001', 'รายงานกลุ่ม', 20, current_date - 1, false),
  ('99999996-0000-0000-0000-000000006004', '99999994-0000-0000-0000-000000006001', '99999992-0000-0000-0000-000000006001', 'แบบทดสอบย่อย', 10, current_date - 7, false),
  ('99999996-0000-0000-0000-000000006005', '99999994-0000-0000-0000-000000006001', '99999992-0000-0000-0000-000000006001', 'งานที่เก็บถาวร', 10, current_date + 1, true);
-- A: submitted (awaiting) on #3, scored 8 on #4. B: scored 3 on #1 (A must never see it).
insert into public.assignment_submissions (assignment_id, student_id, status, score) values
  ('99999996-0000-0000-0000-000000006003', '99999993-0000-0000-0000-000000006001', 'submitted', null),
  ('99999996-0000-0000-0000-000000006004', '99999993-0000-0000-0000-000000006001', 'submitted', 8),
  ('99999996-0000-0000-0000-000000006001', '99999993-0000-0000-0000-000000006002', 'submitted', 3);

insert into public.course_announcements (subject_id, classroom_id, title, body, status, published_at) values
  ('99999994-0000-0000-0000-000000006001', null, 'สอบกลางภาคสัปดาห์หน้า', 'เตรียมตัวด้วยนะ', 'published', now() - interval '1 day'),
  ('99999994-0000-0000-0000-000000006001', '99999992-0000-0000-0000-000000006001', 'ห้อง ม.5/1 ส่งงานวันศุกร์', null, 'published', now()),
  ('99999994-0000-0000-0000-000000006001', null, 'ฉบับร่าง (ไม่ควรเห็น)', null, 'draft', null);

insert into public.exam_sessions (id, owner_id, subject_id, title, exam_type, format, max_score, status) values
  ('99999995-0000-0000-0000-000000006001', '99999991-0000-0000-0000-000000006001', '99999994-0000-0000-0000-000000006001', 'สอบกลางภาค', 'midterm', 'objective', 50, 'ready'),
  ('99999995-0000-0000-0000-000000006002', '99999991-0000-0000-0000-000000006001', '99999994-0000-0000-0000-000000006001', 'สอบย่อย 1', 'quiz', 'objective', 20, 'ready');

-- ---------- assertions ----------
do $$
declare
  c_line_a constant text := 'U' || repeat('a', 32);
  c_line_b constant text := 'U' || repeat('b', 32);
  c_line_x constant text := 'U' || repeat('c', 32);
  c_line_y constant text := 'U' || repeat('d', 32);
  c_s_a constant uuid := '99999993-0000-0000-0000-000000006001';
  c_s_b constant uuid := '99999993-0000-0000-0000-000000006002';
  c_room constant uuid := '99999992-0000-0000-0000-000000006001';
  c_exam1 constant uuid := '99999995-0000-0000-0000-000000006001';
  c_exam2 constant uuid := '99999995-0000-0000-0000-000000006002';
  v_out text; v_name text; v_n integer; v_txt text; v_pub uuid; v_item_a uuid; v_ob uuid; r record; v_failed boolean;
begin
  set local role service_role;

  -- L1
  select outcome, first_name into v_out, v_name from public.line_link_student(c_line_a, ' 6906 0001 ');
  if v_out <> 'linked' or v_name <> 'เอ' then raise exception 'FAIL L1 link: % %', v_out, v_name; end if;
  select outcome into v_out from public.line_link_student(c_line_a, 'anything');
  if v_out <> 'already_linked' then raise exception 'FAIL L1 already_linked: %', v_out; end if;
  if (select student_id from public.line_me(c_line_a)) <> c_s_a then raise exception 'FAIL L1 line_me'; end if;
  raise notice 'PASS L1 link, then recognised without a code';

  -- L2 (4 failures for LINE user x)
  for v_txt in select unnest(array['00000000', '', '69 06x 0001!', '69060099']) loop
    select outcome into v_out from public.line_link_student(c_line_x, v_txt);
    if v_out <> 'invalid' then raise exception 'FAIL L2 code "%" → %', v_txt, v_out; end if;
  end loop;
  -- already linked to LINE a → same "invalid" for LINE y (and y gets no hint)
  select outcome, first_name into v_out, v_name from public.line_link_student(c_line_y, '69060001');
  if v_out <> 'invalid' or v_name is not null then raise exception 'FAIL L2 taken: %', v_out; end if;
  raise notice 'PASS L2 wrong / empty / malformed / ambiguous / taken all answer "invalid"';

  -- L3: LINE a cannot take a second student (already_linked, still A)
  select outcome into v_out from public.line_link_student(c_line_a, '69060002');
  if v_out <> 'already_linked' or (select count(*) from public.line_student_links where line_user_id = c_line_a and status = 'active') <> 1 then
    raise exception 'FAIL L3'; end if;
  select outcome into v_out from public.line_link_student(c_line_b, '69060002');
  if v_out <> 'linked' then raise exception 'FAIL L3 B link: %', v_out; end if;
  raise notice 'PASS L3 one LINE ↔ one student';

  -- L4: x has 4 failures; a 5th, then even the right code is locked
  select outcome into v_out from public.line_link_student(c_line_x, '1');
  select outcome into v_out from public.line_link_student(c_line_x, '69060005');
  if v_out <> 'locked' then raise exception 'FAIL L4 expected locked, got %', v_out; end if;
  if exists (select 1 from public.line_student_links where line_user_id = c_line_x) then raise exception 'FAIL L4 linked while locked'; end if;
  raise notice 'PASS L4 locked after 5 failures, even with a right code';

  -- L5
  insert into public.line_link_attempts (line_user_id, ok) select 'U' || lpad(to_hex(g), 32, '0'), false from generate_series(1, 100) g;
  select outcome into v_out from public.line_link_student('U' || repeat('e', 32), '69060005');
  if v_out <> 'busy' then raise exception 'FAIL L5: %', v_out; end if;
  delete from public.line_link_attempts;
  raise notice 'PASS L5 global failure limit → busy';

  -- R1 / R2
  select count(*) into v_n from public.line_my_assignments(c_line_a);
  if v_n <> 4 then raise exception 'FAIL R1 expected 4 (archived excluded), got %', v_n; end if;
  select status, score into r from public.line_my_assignments(c_line_a) where assignment_id = '99999996-0000-0000-0000-000000006001';
  if r.status <> 'not_submitted' or r.score is not null then raise exception 'FAIL R2 A sees B''s submission: % %', r.status, r.score; end if;
  select score into v_n from public.line_my_assignments(c_line_a) where assignment_id = '99999996-0000-0000-0000-000000006004';
  if v_n <> 8 then raise exception 'FAIL R1 own score'; end if;
  select score into v_n from public.line_my_assignments(c_line_b) where assignment_id = '99999996-0000-0000-0000-000000006001';
  if v_n <> 3 then raise exception 'FAIL R2 B own score'; end if;
  raise notice 'PASS R1/R2 own rooms, own submissions only';

  -- R4
  select count(*) into v_n from public.line_my_announcements(c_line_a, 10);
  if v_n <> 2 or exists (select 1 from public.line_my_announcements(c_line_a, 10) where title like 'ฉบับร่าง%') then
    raise exception 'FAIL R4 got %', v_n; end if;
  raise notice 'PASS R4 published announcements only';

  -- R5
  if exists (select 1 from public.line_my_assignments(c_line_x)) or exists (select 1 from public.line_my_exam_results(c_line_x))
     or exists (select 1 from public.line_my_announcements(c_line_x, 5)) or exists (select 1 from public.line_me(c_line_x)) then
    raise exception 'FAIL R5 unlinked user read something'; end if;
  raise notice 'PASS R5 unlinked LINE user reads nothing';

  -- N1: exam 1 published WITH notify to A and B; exam 2 published WITHOUT notify to A
  reset role;
  insert into public.exam_score_publications (exam_id, version, action, request_key, classroom_ids, notify)
  values (c_exam1, 1, 'publish', gen_random_uuid(), array[c_room], true) returning id into v_pub;
  insert into public.exam_score_publication_items (publication_id, exam_id, version, student_id, classroom_id, score, max_score, fingerprint)
  values (v_pub, c_exam1, 1, c_s_a, c_room, 41, 50, repeat('a', 32)) returning id into v_item_a;
  insert into public.exam_score_publication_items (publication_id, exam_id, version, student_id, classroom_id, score, max_score, fingerprint)
  values (v_pub, c_exam1, 1, c_s_b, c_room, 37, 50, repeat('b', 32));
  insert into public.exam_score_publications (exam_id, version, action, request_key, classroom_ids, notify)
  values (c_exam2, 1, 'publish', gen_random_uuid(), array[c_room], false) returning id into v_pub;
  insert into public.exam_score_publication_items (publication_id, exam_id, version, student_id, classroom_id, score, max_score, fingerprint)
  values (v_pub, c_exam2, 1, c_s_a, c_room, 15, 20, repeat('c', 32));
  if (select count(*) from public.line_outbox) <> 2 then raise exception 'FAIL N1 expected 2 notices, got %', (select count(*) from public.line_outbox); end if;
  if exists (select 1 from public.line_outbox o join public.exam_score_publication_items it on it.id = o.publication_item_id where it.exam_id = c_exam2) then
    raise exception 'FAIL N1 notice queued without notify'; end if;
  -- the same snapshot cannot be queued twice
  insert into public.line_outbox (kind, dedupe_key, student_id, publication_item_id)
  values ('exam_score', 'exam:' || c_exam1 || ':' || c_s_a || ':v1', c_s_a, v_item_a) on conflict (dedupe_key) do nothing;
  if (select count(*) from public.line_outbox) <> 2 then raise exception 'FAIL N1 duplicate queued'; end if;
  raise notice 'PASS N1 one notice per linked student, only when notify, never twice';

  -- R3: A sees both live results (exam 2 is published even without notify); revoke exam 1 for A
  set local role service_role;
  select count(*) into v_n from public.line_my_exam_results(c_line_a);
  if v_n <> 2 then raise exception 'FAIL R3 expected 2 live results, got %', v_n; end if;
  reset role;
  update public.exam_score_publication_items set ended_at = now(), end_reason = 'revoked' where id = v_item_a;
  set local role service_role;
  if exists (select 1 from public.line_my_exam_results(c_line_a) where exam_id = c_exam1) then raise exception 'FAIL R3 revoked still visible'; end if;
  if exists (select 1 from public.line_my_exam_results(c_line_b) where exam_id = c_exam2) then raise exception 'FAIL R3 B sees A''s exam'; end if;
  raise notice 'PASS R3 live published results only; revoked hidden; no cross-student';

  -- N2: claim → A's revoked notice cancelled, B's returned
  select count(*) into v_n from public.line_outbox_claim(10);
  if v_n <> 1 then raise exception 'FAIL N2 expected 1 to send, got %', v_n; end if;
  select * into r from public.line_outbox o where o.student_id = c_s_a;
  if r.status <> 'cancelled' then raise exception 'FAIL N2 revoked notice is %', r.status; end if;
  select * into r from public.line_outbox o where o.student_id = c_s_b;
  if r.status <> 'sending' or r.attempts <> 1 then raise exception 'FAIL N2 B notice %/%', r.status, r.attempts; end if;
  v_ob := r.id;
  raise notice 'PASS N2 revoked score cancelled, never sent';

  -- N3: retryable failure → pending later; claim again immediately → nothing due
  if public.line_outbox_result(v_ob, false, 'http_500', true) <> 'pending' then raise exception 'FAIL N3 retry'; end if;
  if (select next_attempt_at from public.line_outbox where id = v_ob) <= now() then raise exception 'FAIL N3 no backoff'; end if;
  if exists (select 1 from public.line_outbox_claim(10)) then raise exception 'FAIL N3 claimed before backoff'; end if;
  reset role;
  update public.line_outbox set next_attempt_at = now() where id = v_ob;
  set local role service_role;
  select line_user_id into v_txt from public.line_outbox_claim(10);
  if v_txt <> c_line_b then raise exception 'FAIL N3 wrong recipient %', v_txt; end if;
  if public.line_outbox_result(v_ob, true) <> 'sent' then raise exception 'FAIL N3 sent'; end if;
  if public.line_outbox_result(v_ob, true) <> 'sent' then raise exception 'FAIL N3 second ack changed state'; end if;
  -- permanent failure path
  reset role;
  update public.line_outbox set status = 'pending', attempts = 4, next_attempt_at = now(), sent_at = null, finished_at = null where id = v_ob;
  set local role service_role;
  perform public.line_outbox_claim(10);
  if public.line_outbox_result(v_ob, false, 'http_500', true) <> 'failed' then raise exception 'FAIL N3 5th failure not final'; end if;
  raise notice 'PASS N3 sent / retry with backoff / failed after 5 attempts';

  -- N4: B unlinks; a pending notice for B is skipped
  reset role;
  update public.line_outbox set status = 'pending', attempts = 0, next_attempt_at = now(), finished_at = null where id = v_ob;
  set local role service_role;
  if not public.line_unlink(c_line_b, 'student_request') then raise exception 'FAIL U1 unlink'; end if;
  if exists (select 1 from public.line_outbox_claim(10)) then raise exception 'FAIL N4 sent to unlinked'; end if;
  if (select status from public.line_outbox where id = v_ob) <> 'skipped' then raise exception 'FAIL N4 not skipped'; end if;
  if exists (select 1 from public.line_my_assignments(c_line_b)) then raise exception 'FAIL U1 unlinked still reads'; end if;
  raise notice 'PASS N4/U1 unlinked: skipped and reads nothing';

  -- U1: unfollow; re-link needs the code again
  if not public.line_unlink(c_line_a, 'unfollow') then raise exception 'FAIL U1 unfollow'; end if;
  select outcome into v_out from public.line_link_student(c_line_a, 'whatever');
  if v_out <> 'invalid' then raise exception 'FAIL U1 re-link without code: %', v_out; end if;
  select outcome into v_out from public.line_link_student(c_line_a, '69060001');
  if v_out <> 'linked' then raise exception 'FAIL U1 re-link: %', v_out; end if;
  raise notice 'PASS U1 unfollow unlinks; re-link needs the code';

  -- U1 teachers
  reset role;
  set local role authenticated;
  perform public.set_test_user('99999991-0000-0000-0000-000000006002');
  v_failed := false;
  begin perform public.line_teacher_unlink_student(c_s_a); exception when sqlstate '42501' then v_failed := true; end;
  if not v_failed then raise exception 'FAIL U1 other teacher could unlink'; end if;
  v_failed := false;
  begin perform public.line_link_status_for_classroom(c_room); exception when sqlstate '42501' then v_failed := true; end;
  if not v_failed then raise exception 'FAIL U1 other teacher read link status'; end if;
  perform public.set_test_user('99999991-0000-0000-0000-000000006001');
  if (select count(*) from public.line_link_status_for_classroom(c_room) where linked) <> 1 then raise exception 'FAIL U1 status'; end if;
  if not public.line_teacher_unlink_student(c_s_a) then raise exception 'FAIL U1 teacher unlink'; end if;
  perform public.clear_test_user();
  raise notice 'PASS U1 own teacher sees and unlinks; another teacher cannot';

  -- P1
  reset role;
  foreach v_txt in array array['anon', 'authenticated'] loop
    execute format('set local role %I', v_txt);
    v_failed := false;
    begin perform public.line_link_student(c_line_x, '69060005'); exception when insufficient_privilege then v_failed := true; end;
    if not v_failed then raise exception 'FAIL P1 % can link', v_txt; end if;
    v_failed := false;
    begin perform public.line_my_assignments(c_line_a); exception when insufficient_privilege then v_failed := true; end;
    if not v_failed then raise exception 'FAIL P1 % can read assignments', v_txt; end if;
    v_failed := false;
    begin perform public.line_outbox_claim(1); exception when insufficient_privilege then v_failed := true; end;
    if not v_failed then raise exception 'FAIL P1 % can claim', v_txt; end if;
    v_failed := false;
    begin perform count(*) from public.line_student_links; exception when insufficient_privilege then v_failed := true; end;
    if not v_failed then raise exception 'FAIL P1 % reads links table', v_txt; end if;
    reset role;
  end loop;
  raise notice 'PASS P1 clients cannot call service functions or read tables';

  -- audit never stores a code
  if exists (select 1 from public.line_bridge_audit where code ~ '^[0-9]{5,}$') then raise exception 'FAIL audit stored a code'; end if;
  raise notice 'PASS audit holds no student codes';
end $$;

-- N1 bis: a failure inside the notice trigger never blocks a publication
reset role;
do $$
declare v_pub uuid;
begin
  alter table public.line_outbox add constraint line_outbox_test_block check (kind <> 'exam_score') not valid;
  insert into public.line_student_links (line_user_id, student_id) values ('U' || repeat('f', 32), '99999993-0000-0000-0000-000000006002');
  insert into public.exam_score_publications (exam_id, version, action, request_key, classroom_ids, notify)
  values ('99999995-0000-0000-0000-000000006002', 2, 'publish', gen_random_uuid(), array['99999992-0000-0000-0000-000000006001'::uuid], true) returning id into v_pub;
  insert into public.exam_score_publication_items (publication_id, exam_id, version, student_id, classroom_id, score, max_score, fingerprint)
  values (v_pub, '99999995-0000-0000-0000-000000006002', 2, '99999993-0000-0000-0000-000000006002', '99999992-0000-0000-0000-000000006001', 18, 20, repeat('d', 32));
  alter table public.line_outbox drop constraint line_outbox_test_block;
  raise notice 'PASS N1 bis a LINE queue failure does not block publishing';
end $$;
