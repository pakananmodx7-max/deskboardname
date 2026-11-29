-- KrunameClass / Class N — atomic bulk writes for approved Hermes requests
--
-- STATUS: PREPARED FOR PHASE 6C, NOT APPLIED. Do not run on Production
-- until the owner approves it (together with 0038). Undo:
-- supabase/checks/0039_rollback.sql.
--
-- Requires the agent_* tables (Production has them; a fresh database gets
-- them from 0037) and the tables of 0001–0033. Independent of 0038.
--
-- WHAT IT ADDS
--   agent_action_requests.applied_at    set once, in the same transaction as
--                                       the write — an approved request is
--                                       applied at most once
--   agent_claim_for_apply(uuid, text)   internal: locks and claims the request
--   agent_apply_submission_status_bulk(uuid)
--   agent_apply_scores_bulk(uuid)
--   agent_apply_attendance_bulk(uuid)
--
-- HOW AN APPLY WORKS (all of it is one transaction)
--   1. The request must belong to the caller (auth.uid()), be for this tool,
--      be 'executing' (only agent_begin_execution sets that, after the
--      teacher approved the exact arguments) and not yet applied. Its row is
--      locked. Arguments and expected revisions are read FROM THE REQUEST —
--      never from the caller — so nothing but what the teacher approved can
--      be written.
--   2. Every target row is locked (FOR UPDATE, in a fixed order) and its
--      updated_at compared with the revision stored at proposal time
--      (preview._rev). A row that did not exist then must still not exist;
--      it is INSERTed, and a row created concurrently fails on the unique key.
--   3. Any mismatch, authorization failure or invalid value raises — and the
--      whole transaction, including every row already written and the claim,
--      is rolled back. All or nothing.
--   The apply functions are SECURITY INVOKER: the data is written with the
--   teacher's own session, so Row Level Security applies exactly as for the
--   web app. The ownership checks below repeat what RLS enforces, with a
--   clear message.
--
-- Error codes (SQLSTATE): KH409 stale revision · KH403 not allowed ·
-- KH412 request not executing / already applied · KH422 invalid arguments.
-- The audit trail stays where it is: agent_begin_execution logs 'approve',
-- agent_finish_execution logs 'execute' with the outcome.

begin;

do $$
begin
  if to_regclass('public.agent_action_requests') is null or to_regclass('public.assignment_submissions') is null
     or to_regclass('public.attendance_records') is null then
    raise exception '0039 cannot be applied; agent_action_requests / assignment_submissions / attendance_records missing. Nothing was changed.';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'agent_action_requests' and column_name = 'applied_at') then
    raise exception '0039 is already applied (agent_action_requests.applied_at exists). Nothing was changed.';
  end if;
end;
$$;

alter table public.agent_action_requests add column applied_at timestamptz;

-- ==================================================
-- The claim: who may apply which request, once.
create function public.agent_claim_for_apply(p_request_id uuid, p_tool text)
returns public.agent_action_requests
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.agent_action_requests;
begin
  if v_uid is null then
    raise exception 'กรุณาเข้าสู่ระบบก่อนใช้งาน' using errcode = 'KH403';
  end if;
  select * into v_row from public.agent_action_requests where id = p_request_id and teacher_id = v_uid for update;
  if not found or v_row.tool_name <> p_tool then
    raise exception 'ไม่พบคำขอนี้ หรือไม่ใช่คำขอของคุณ' using errcode = 'KH403';
  end if;
  if v_row.status <> 'executing' then
    raise exception 'คำขอนี้ไม่ได้อยู่ระหว่างการอนุมัติ (สถานะ %)', v_row.status using errcode = 'KH412';
  end if;
  if v_row.applied_at is not null then
    raise exception 'คำขอนี้ถูกบันทึกไปแล้ว' using errcode = 'KH412';
  end if;
  if v_row.executed_at is null or v_row.executed_at < now() - interval '10 minutes' then
    raise exception 'การอนุมัตินี้หมดเวลาแล้ว ให้ Hermes เสนอใหม่' using errcode = 'KH412';
  end if;
  if jsonb_typeof(v_row.preview -> '_rev') is distinct from 'object' then
    raise exception 'คำขอนี้ไม่มีข้อมูลรุ่นของข้อมูล จึงไม่บันทึก' using errcode = 'KH409';
  end if;
  update public.agent_action_requests set applied_at = now() where id = p_request_id;
  return v_row;
end;
$$;

-- the revision of one row at proposal time: a missing entry is refused (fail closed)
create function public.agent_expected_revision(p_rev jsonb, p_key text)
returns timestamptz
language plpgsql
immutable
set search_path = public, pg_temp
as $$
begin
  if not (p_rev ? p_key) then
    raise exception 'ไม่มีข้อมูลรุ่นของแถวนี้' using errcode = 'KH409';
  end if;
  return (p_rev ->> p_key)::timestamptz;
end;
$$;

-- updates must be a non-empty array of at most 50 objects with distinct keys (one or two key fields)
create function public.agent_bulk_updates(p_args jsonb, p_key_fields text[])
returns setof jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_updates jsonb := p_args -> 'updates';
  v_count integer;
begin
  if jsonb_typeof(v_updates) is distinct from 'array' then
    raise exception 'updates ต้องเป็นรายการ' using errcode = 'KH422';
  end if;
  v_count := jsonb_array_length(v_updates);
  if v_count < 1 or v_count > 50 then
    raise exception 'จำนวนรายการต้องอยู่ระหว่าง 1–50' using errcode = 'KH422';
  end if;
  if (select count(distinct concat_ws(':', e ->> p_key_fields[1], e ->> p_key_fields[2])) from jsonb_array_elements(v_updates) e) <> v_count then
    raise exception 'มีรายการซ้ำกันในคำขอเดียว' using errcode = 'KH422';
  end if;
  -- a fixed order, so two applies never lock the same rows in opposite orders
  return query
    select e from jsonb_array_elements(v_updates) e
     order by concat_ws(':', e ->> p_key_fields[1], e ->> p_key_fields[2]);
end;
$$;

-- ==================================================
-- Submission status and scores (assignment_submissions)
create function public.agent_apply_submission_rows(p_request public.agent_action_requests, p_with_score boolean)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_rev jsonb := p_request.preview -> '_rev';
  v_update jsonb;
  v_assignment_id uuid;
  v_student_id uuid;
  v_classroom_id uuid;
  v_max_score numeric;
  v_expected timestamptz;
  v_row public.assignment_submissions;
  v_status text;
  v_score numeric;
  v_items jsonb := '[]'::jsonb;
begin
  for v_update in select * from public.agent_bulk_updates(p_request.args, array['assignmentId', 'studentId']) loop
    v_assignment_id := (v_update ->> 'assignmentId')::uuid;
    v_student_id := (v_update ->> 'studentId')::uuid;
    if v_assignment_id is null or v_student_id is null then
      raise exception 'ข้อมูลงานหรือนักเรียนไม่ถูกต้อง' using errcode = 'KH422';
    end if;

    -- the assignment must be the caller's (its classroom is theirs); locked so its maximum cannot change meanwhile
    select a.classroom_id, a.max_score into v_classroom_id, v_max_score
      from public.assignments a join public.classrooms c on c.id = a.classroom_id
     where a.id = v_assignment_id and c.teacher_id = auth.uid()
       for share of a;
    if not found then
      raise exception 'ไม่พบงานนี้ หรือคุณไม่มีสิทธิ์เข้าถึง' using errcode = 'KH403';
    end if;

    if p_with_score then
      v_score := (v_update ->> 'score')::numeric;
      if v_score is null or v_score < 0 or v_score > v_max_score then
        raise exception 'คะแนนต้องอยู่ระหว่าง 0–%', v_max_score using errcode = 'KH422';
      end if;
    else
      v_status := v_update ->> 'status';
      if v_status is null or v_status not in ('not_submitted', 'submitted', 'late', 'missing') then
        raise exception 'สถานะการส่งงานไม่ถูกต้อง' using errcode = 'KH422';
      end if;
    end if;

    v_expected := public.agent_expected_revision(v_rev, v_assignment_id || ':' || v_student_id);

    select * into v_row from public.assignment_submissions
     where assignment_id = v_assignment_id and student_id = v_student_id
       for update;
    if found then
      if v_expected is null or v_row.updated_at <> v_expected then
        raise exception 'ข้อมูลเปลี่ยนไปหลังจากที่ Hermes เสนอ' using errcode = 'KH409';
      end if;
      if p_with_score then
        update public.assignment_submissions
           set score = v_score,
               status = case when status = 'not_submitted' then 'submitted' else status end,
               reviewed_at = now()
         where id = v_row.id
        returning status into v_status;
      else
        update public.assignment_submissions set status = v_status where id = v_row.id;
      end if;
    else
      if v_expected is not null then
        raise exception 'ข้อมูลเปลี่ยนไปหลังจากที่ Hermes เสนอ (แถวถูกลบ)' using errcode = 'KH409';
      end if;
      -- a first write: the student must currently be in the assignment's classroom (as the insert policy requires)
      if not exists (select 1 from public.classroom_students cs where cs.classroom_id = v_classroom_id and cs.student_id = v_student_id) then
        raise exception 'นักเรียนไม่ได้อยู่ในห้องเรียนของงานนี้' using errcode = 'KH403';
      end if;
      begin
        if p_with_score then
          v_status := 'submitted';
          insert into public.assignment_submissions (assignment_id, student_id, score, status, reviewed_at)
          values (v_assignment_id, v_student_id, v_score, v_status, now());
        else
          insert into public.assignment_submissions (assignment_id, student_id, status) values (v_assignment_id, v_student_id, v_status);
        end if;
      exception when unique_violation then
        raise exception 'ข้อมูลเปลี่ยนไปหลังจากที่ Hermes เสนอ (มีการบันทึกแถวนี้พร้อมกัน)' using errcode = 'KH409';
      end;
    end if;

    v_items := v_items || jsonb_build_array(jsonb_build_object('assignmentId', v_assignment_id, 'studentId', v_student_id, 'status', v_status)
                       || case when p_with_score then jsonb_build_object('score', v_score) else '{}'::jsonb end);
  end loop;
  return jsonb_build_object('changedCount', jsonb_array_length(v_items), 'items', v_items);
end;
$$;

create function public.agent_apply_submission_status_bulk(p_request_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  return public.agent_apply_submission_rows(public.agent_claim_for_apply(p_request_id, 'mark_submission_status_bulk'), false);
end;
$$;

create function public.agent_apply_scores_bulk(p_request_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  return public.agent_apply_submission_rows(public.agent_claim_for_apply(p_request_id, 'set_assignment_scores_bulk'), true);
end;
$$;

-- ==================================================
-- Attendance (attendance_sessions / attendance_records) — the same rules as
-- save_attendance_session (0005), plus the revision of every record.
create function public.agent_apply_attendance_bulk(p_request_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_request public.agent_action_requests := public.agent_claim_for_apply(p_request_id, 'mark_attendance_bulk');
  v_args jsonb := v_request.args;
  v_rev jsonb := v_request.preview -> '_rev';
  v_classroom_id uuid := (v_args ->> 'classroomId')::uuid;
  v_date date := (v_args ->> 'date')::date;
  v_subject_id uuid := (v_args ->> 'subjectId')::uuid;
  v_period integer := (v_args ->> 'periodNumber')::integer;
  v_session_id uuid;
  v_update jsonb;
  v_student_id uuid;
  v_status text;
  v_expected timestamptz;
  v_record public.attendance_records;
  v_count integer := 0;
begin
  if v_classroom_id is null or v_date is null then
    raise exception 'กรุณาระบุห้องเรียนและวันที่' using errcode = 'KH422';
  end if;
  if not exists (select 1 from public.classrooms c where c.id = v_classroom_id and c.teacher_id = auth.uid()) then
    raise exception 'ไม่พบห้องเรียนนี้ หรือคุณไม่มีสิทธิ์เข้าถึง' using errcode = 'KH403';
  end if;
  if v_period is not null and v_period <= 0 then
    raise exception 'คาบเรียนไม่ถูกต้อง' using errcode = 'KH422';
  end if;
  if v_subject_id is not null then
    if not exists (select 1 from public.subjects s where s.id = v_subject_id and s.teacher_id = auth.uid()) then
      raise exception 'ไม่พบรายวิชานี้ หรือคุณไม่มีสิทธิ์เข้าถึง' using errcode = 'KH403';
    end if;
    if not exists (select 1 from public.subject_classrooms sc where sc.subject_id = v_subject_id and sc.classroom_id = v_classroom_id) then
      raise exception 'ห้องเรียนนี้ไม่ได้เชื่อมกับรายวิชานี้' using errcode = 'KH403';
    end if;
  end if;

  -- the session row, upserted exactly as save_attendance_session does: this also locks it,
  -- so a concurrent attendance save of the same session waits for this transaction
  if v_subject_id is null then
    insert into public.attendance_sessions (classroom_id, subject_id, period_number, attendance_date, created_by)
    values (v_classroom_id, null, null, v_date, auth.uid())
    on conflict (classroom_id, attendance_date) where subject_id is null
    do update set updated_at = now()
    returning id into v_session_id;
  elsif v_period is null then
    insert into public.attendance_sessions (classroom_id, subject_id, period_number, attendance_date, created_by)
    values (v_classroom_id, v_subject_id, null, v_date, auth.uid())
    on conflict (classroom_id, subject_id, attendance_date) where subject_id is not null and period_number is null
    do update set updated_at = now()
    returning id into v_session_id;
  else
    insert into public.attendance_sessions (classroom_id, subject_id, period_number, attendance_date, created_by)
    values (v_classroom_id, v_subject_id, v_period, v_date, auth.uid())
    on conflict (classroom_id, subject_id, attendance_date, period_number) where subject_id is not null and period_number is not null
    do update set updated_at = now()
    returning id into v_session_id;
  end if;

  for v_update in select * from public.agent_bulk_updates(v_args, array['studentId']) loop
    v_student_id := (v_update ->> 'studentId')::uuid;
    v_status := v_update ->> 'status';
    if v_student_id is null then
      raise exception 'ข้อมูลนักเรียนไม่ถูกต้อง' using errcode = 'KH422';
    end if;
    if v_status is null or v_status not in ('present', 'late', 'leave', 'absent') then
      raise exception 'สถานะการเข้าเรียนไม่ถูกต้อง' using errcode = 'KH422';
    end if;
    if not exists (select 1 from public.classroom_students cs where cs.classroom_id = v_classroom_id and cs.student_id = v_student_id) then
      raise exception 'นักเรียนไม่ได้อยู่ในห้องเรียนนี้' using errcode = 'KH403';
    end if;

    v_expected := public.agent_expected_revision(v_rev, v_student_id::text);
    select * into v_record from public.attendance_records
     where attendance_session_id = v_session_id and student_id = v_student_id
       for update;
    if found then
      if v_expected is null or v_record.updated_at <> v_expected then
        raise exception 'ข้อมูลการเข้าเรียนเปลี่ยนไปหลังจากที่ Hermes เสนอ' using errcode = 'KH409';
      end if;
      update public.attendance_records
         set status = v_status, note = nullif(trim(v_update ->> 'note'), '')
       where id = v_record.id;
    else
      if v_expected is not null then
        raise exception 'ข้อมูลการเข้าเรียนเปลี่ยนไปหลังจากที่ Hermes เสนอ (แถวถูกลบ)' using errcode = 'KH409';
      end if;
      begin
        insert into public.attendance_records (attendance_session_id, student_id, status, note)
        values (v_session_id, v_student_id, v_status, nullif(trim(v_update ->> 'note'), ''));
      exception when unique_violation then
        raise exception 'ข้อมูลการเข้าเรียนเปลี่ยนไปหลังจากที่ Hermes เสนอ (มีการบันทึกพร้อมกัน)' using errcode = 'KH409';
      end;
    end if;
    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('sessionId', v_session_id, 'classroomId', v_classroom_id, 'subjectId', v_subject_id, 'date', v_date, 'changedCount', v_count);
end;
$$;

-- ==================================================
-- Grants: the apply functions are called with the approving teacher's session.
revoke all on function public.agent_claim_for_apply(uuid, text) from public, anon;
revoke all on function public.agent_expected_revision(jsonb, text) from public, anon;
revoke all on function public.agent_bulk_updates(jsonb, text[]) from public, anon;
revoke all on function public.agent_apply_submission_rows(public.agent_action_requests, boolean) from public, anon;
revoke all on function public.agent_apply_submission_status_bulk(uuid) from public, anon;
revoke all on function public.agent_apply_scores_bulk(uuid) from public, anon;
revoke all on function public.agent_apply_attendance_bulk(uuid) from public, anon;
grant execute on function
  public.agent_claim_for_apply(uuid, text),
  public.agent_expected_revision(jsonb, text),
  public.agent_bulk_updates(jsonb, text[]),
  public.agent_apply_submission_rows(public.agent_action_requests, boolean),
  public.agent_apply_submission_status_bulk(uuid),
  public.agent_apply_scores_bulk(uuid),
  public.agent_apply_attendance_bulk(uuid)
  to authenticated;

commit;
