-- Attendance: undo a mark for individual students ("ยกเลิกการเช็คชื่อ").
--
-- NOT applied to Production. Run only with the owner's approval
-- (docs/attendance/ATTENDANCE_UNMARK.md). Requires 0004/0005 (attendance); it stops with a
-- clear message if they are missing.
--
-- Why a function and not a policy: attendance_records has had NO delete policy since 0004 and
-- that stays so (no general DELETE is granted to anyone). A teacher who marked a student by
-- mistake could only change the mark to another status, never back to "ยังไม่เช็ค" (no record).
-- This adds ONE narrow, ownership-checked function that removes the records of the listed
-- students from ONE existing session, with exactly the checks save_attendance_session applies:
--   - signed in;
--   - the caller is the classroom's teacher;
--   - for a subject session: the caller teaches the subject and the subject is linked to the room;
--   - every listed student belongs to the classroom.
-- It never creates a session (if none exists there is nothing to undo: returns 0), never touches
-- another student's record, another session, a session row or any other table. Where 0038 is
-- installed, a Hermes agent session still cannot use it: its hermes_block_agent_writes trigger on
-- attendance_records fires on DELETE as well.
--
-- Additive only: one new function, nothing existing is changed or dropped. Re-runnable
-- (create or replace inside one transaction). Rollback: drop function
-- public.clear_attendance_records(uuid, date, uuid[], uuid, integer); — no data to restore.

begin;

do $$
begin
  if to_regclass('public.attendance_records') is null or to_regclass('public.attendance_sessions') is null then
    raise exception '0046 needs 0004/0005 attendance tables — run them first. Nothing was changed.';
  end if;
end $$;

create or replace function public.clear_attendance_records(
  p_classroom_id uuid,
  p_attendance_date date,
  p_student_ids uuid[],
  p_subject_id uuid default null,
  p_period_number integer default null
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session_id uuid;
  v_deleted integer := 0;
begin
  if auth.uid() is null then
    raise exception 'กรุณาเข้าสู่ระบบก่อนใช้งาน' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.classrooms c
    where c.id = p_classroom_id and c.teacher_id = auth.uid()
  ) then
    raise exception 'ไม่พบห้องเรียนนี้ หรือคุณไม่มีสิทธิ์เข้าถึง' using errcode = '42501';
  end if;

  if p_attendance_date is null then
    raise exception 'กรุณาระบุวันที่' using errcode = '22023';
  end if;

  if p_period_number is not null and p_period_number <= 0 then
    raise exception 'คาบเรียนไม่ถูกต้อง' using errcode = '22023';
  end if;

  if p_period_number is not null and p_subject_id is null then
    raise exception 'คาบเรียนต้องระบุรายวิชา' using errcode = '22023';
  end if;

  if p_subject_id is not null then
    if not exists (
      select 1 from public.subjects s
      where s.id = p_subject_id and s.teacher_id = auth.uid()
    ) then
      raise exception 'ไม่พบรายวิชานี้ หรือคุณไม่มีสิทธิ์เข้าถึง' using errcode = '42501';
    end if;

    if not exists (
      select 1 from public.subject_classrooms sc
      where sc.subject_id = p_subject_id and sc.classroom_id = p_classroom_id
    ) then
      raise exception 'ห้องเรียนนี้ไม่ได้เชื่อมกับรายวิชานี้' using errcode = '42501';
    end if;
  end if;

  if p_student_ids is null or cardinality(p_student_ids) = 0 then
    return 0;
  end if;

  if cardinality(p_student_ids) > 500 then
    raise exception 'รายชื่อนักเรียนมากเกินไป' using errcode = '22023';
  end if;

  if exists (select 1 from unnest(p_student_ids) as t(student_id) where t.student_id is null) then
    raise exception 'ข้อมูลนักเรียนไม่ถูกต้อง' using errcode = '22023';
  end if;

  if exists (
    select 1 from unnest(p_student_ids) as t(student_id)
    where not exists (
      select 1 from public.classroom_students cs
      where cs.classroom_id = p_classroom_id and cs.student_id = t.student_id
    )
  ) then
    raise exception 'นักเรียนไม่ได้อยู่ในห้องเรียนนี้' using errcode = '42501';
  end if;

  -- The one session these arguments name, found exactly as save_attendance_session's three
  -- unique keys define it. Never created here.
  select s.id into v_session_id
    from public.attendance_sessions s
   where s.classroom_id = p_classroom_id
     and s.attendance_date = p_attendance_date
     and s.subject_id is not distinct from p_subject_id
     and s.period_number is not distinct from p_period_number
   for update;

  if v_session_id is null then
    return 0;
  end if;

  delete from public.attendance_records r
   where r.attendance_session_id = v_session_id
     and r.student_id = any (p_student_ids);
  get diagnostics v_deleted = row_count;

  if v_deleted > 0 then
    update public.attendance_sessions set updated_at = now() where id = v_session_id;
  end if;

  return v_deleted;
end;
$$;

comment on function public.clear_attendance_records(uuid, date, uuid[], uuid, integer) is
  'ยกเลิกการเช็คชื่อรายบุคคล: removes the listed students'' records from one existing attendance session. Same ownership checks as save_attendance_session; never creates a session. (0046)';

revoke all on function public.clear_attendance_records(uuid, date, uuid[], uuid, integer) from public;
revoke all on function public.clear_attendance_records(uuid, date, uuid[], uuid, integer) from anon;
grant execute on function public.clear_attendance_records(uuid, date, uuid[], uuid, integer) to authenticated;

commit;
