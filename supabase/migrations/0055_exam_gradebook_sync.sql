-- Smart Exam Studio — Phase 11.9: save confirmed exam totals to the existing gradebook (still private).
--
-- NOT applied to Production. Run only with the owner's approval. Requires 0047 (exams and their rooms,
-- exam_classrooms.sgs_column_id), 0054 (the score centre) and the gradebook of 0023–0027
-- (sgs_score_columns, sgs_scores, set_sgs_score_cell with the "override" action). It stops with a clear
-- message if one is missing.
--
-- ADDITIVE: three new tables and new functions. No existing table, column, policy or function is
-- changed. Rows of sgs_scores are written only through the existing set_sgs_score_cell(), exactly as if
-- the teacher had typed the value into the gradebook. Re-runnable.
--
-- Why sgs_scores is a private destination (checked in Phase 11.0 and again for 11.9)
--   * sgs_scores and sgs_score_columns have teacher policies only (the classroom's teacher). There is no
--     student policy, no view and no student-callable function that reads them, and no trigger sends a
--     notification. The student's "คะแนนสะสม" is built from assignment_submissions only.
--   * So a score written here is seen by the teacher in the subject's gradebook and by nobody else.
--     Publishing to students is Phase 11.10 and is NOT done here.
--
-- What it does
--   * The destination of each room is the existing exam_classrooms.sgs_column_id (chosen in the exam
--     configuration). set_exam_gradebook_column() changes it with stricter checks: same subject and
--     room, same maximum as the exam, not a calculated column, the caller is the room's teacher, the room
--     is not archived, and the academic year and term of subject, room and exam agree. The same checks run
--     again at every save (a column changed later is refused then).
--   * exam_gradebook_preview() lists, per room, the destination and every problem that blocks it, and per
--     student the total confirmed in the score centre, the value already in the gradebook cell and the
--     state: READY, PENDING, CONFLICT, SYNCED, SKIPPED, FAILED. Nothing is written by a preview.
--   * sync_exam_to_gradebook() writes the totals the teacher selected, after the teacher confirmed:
--       - only totals the teacher confirmed in the score centre (status REVIEWED, same fingerprint);
--       - only into the room's own column, only for students enrolled in that room;
--       - an existing different value is never overwritten unless the teacher chose "overwrite" for that
--         student, and only when the cell still holds the value the teacher saw (else "changed");
--       - one student failing does not undo the others (each student is its own sub-transaction);
--       - the same request (same request key) is never applied twice: a repeat returns the first result;
--         a new request for a student already saved with the same value writes nothing ("unchanged").
--   * Every outcome goes to an append-only history (who, when, before, after, maximum, batch, reason).
--
-- What it does NOT do
--   * Nothing is written to assignment_submissions or notifications, nothing is published, and the
--     student's accumulated score does not change. No student policy is added.
--   * Blank or incomplete scores are never sent as 0: such students are PENDING and cannot be sent.

begin;

do $$
begin
  if to_regclass('public.exam_classrooms') is null or to_regprocedure('public.owns_exam_session(uuid)') is null then
    raise exception '0055 needs 0047_smart_exam_studio.sql — run it first';
  end if;
  if to_regprocedure('public.exam_score_rows(uuid)') is null or to_regclass('public.exam_score_reviews') is null then
    raise exception '0055 needs 0054_exam_score_center.sql — run it first';
  end if;
  if to_regclass('public.sgs_scores') is null
     or to_regprocedure('public.set_sgs_score_cell(uuid,uuid,text,numeric)') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sgs_scores' and column_name = 'override_score') then
    raise exception '0055 needs the gradebook with score origin (0023_sgs_score_workspace.sql … 0027_sgs_score_origin.sql) — run them first';
  end if;
end $$;

-- ==================================================
-- Tables
-- ==================================================

-- one row per confirmed "save to gradebook" request
create table if not exists public.exam_gradebook_batches (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  -- chosen by the page once per confirmation; a repeated request with the same key returns this row
  request_key uuid not null,
  actor_id uuid references public.profiles (id) on delete set null,
  requested integer not null default 0 check (requested >= 0),
  written integer not null default 0 check (written >= 0),
  updated integer not null default 0 check (updated >= 0),
  unchanged integer not null default 0 check (unchanged >= 0),
  skipped integer not null default 0 check (skipped >= 0),
  conflicts integer not null default 0 check (conflicts >= 0),
  failed integer not null default 0 check (failed >= 0),
  -- per student: { student_id, classroom_id, outcome, previous, score, reason }
  result jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (exam_id, request_key)
);
create index if not exists exam_gradebook_batches_exam_idx on public.exam_gradebook_batches (exam_id, created_at desc);

-- the latest state of each student of the exam (one row per exam and student)
create table if not exists public.exam_gradebook_items (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  classroom_id uuid not null references public.classrooms (id) on delete cascade,
  column_id uuid references public.sgs_score_columns (id) on delete set null,
  state text not null check (state in ('synced', 'skipped', 'failed')),
  -- the total sent (synced) or that was to be sent (skipped / failed)
  score numeric(9, 2) check (score is null or score >= 0),
  max_score numeric(9, 2) check (max_score is null or max_score > 0),
  -- the value the cell held just before this exam wrote to it
  previous_score numeric,
  fingerprint text check (fingerprint is null or fingerprint ~ '^[0-9a-f]{32}$'),
  review_id uuid references public.exam_score_reviews (id) on delete set null,
  batch_id uuid not null references public.exam_gradebook_batches (id) on delete cascade deferrable initially deferred,
  reason text check (reason is null or char_length(reason) <= 300),
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (exam_id, student_id)
);
create index if not exists exam_gradebook_items_room_idx on public.exam_gradebook_items (exam_id, classroom_id);

-- every outcome of every request; append-only
create table if not exists public.exam_gradebook_log (
  id bigint generated always as identity primary key,
  batch_id uuid not null references public.exam_gradebook_batches (id) on delete cascade deferrable initially deferred,
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  student_id uuid references public.students (id) on delete set null,
  classroom_id uuid,
  column_id uuid,
  outcome text not null check (outcome in ('written', 'updated', 'unchanged', 'skipped', 'conflict', 'changed', 'failed', 'mapping')),
  previous_score numeric,
  new_score numeric(9, 2),
  max_score numeric(9, 2),
  reason text check (reason is null or char_length(reason) <= 300),
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists exam_gradebook_log_exam_idx on public.exam_gradebook_log (exam_id, id desc);
create index if not exists exam_gradebook_log_student_idx on public.exam_gradebook_log (exam_id, student_id, id desc);

-- the history and the batches cannot be changed or deleted; only references to a removed account or
-- student empty, and the removal of the whole exam (a cascade) takes them with it
create or replace function public.exam_gradebook_history_is_fixed()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() < 2 then
      raise exception 'ประวัติการบันทึกคะแนนลงสมุดคะแนนลบไม่ได้' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if (to_jsonb(new) - 'actor_id' - 'student_id') is distinct from (to_jsonb(old) - 'actor_id' - 'student_id')
     or (new.actor_id is not null and new.actor_id is distinct from old.actor_id)
     or (to_jsonb(new) ? 'student_id' and (to_jsonb(new)->>'student_id') is not null
         and (to_jsonb(new)->>'student_id') is distinct from (to_jsonb(old)->>'student_id')) then
    raise exception 'ประวัติการบันทึกคะแนนลงสมุดคะแนนแก้ไขไม่ได้' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists exam_gradebook_log_fixed on public.exam_gradebook_log;
create trigger exam_gradebook_log_fixed before update or delete on public.exam_gradebook_log
  for each row execute function public.exam_gradebook_history_is_fixed();
drop trigger if exists exam_gradebook_batches_fixed on public.exam_gradebook_batches;
create trigger exam_gradebook_batches_fixed before update or delete on public.exam_gradebook_batches
  for each row execute function public.exam_gradebook_history_is_fixed();

create or replace function public.exam_gradebook_history_keep()
returns trigger
language plpgsql
as $$
begin
  raise exception 'ประวัติการบันทึกคะแนนลงสมุดคะแนนลบไม่ได้' using errcode = 'P0001';
end;
$$;
drop trigger if exists exam_gradebook_log_keep on public.exam_gradebook_log;
create trigger exam_gradebook_log_keep before truncate on public.exam_gradebook_log
  for each statement execute function public.exam_gradebook_history_keep();
drop trigger if exists exam_gradebook_batches_keep on public.exam_gradebook_batches;
create trigger exam_gradebook_batches_keep before truncate on public.exam_gradebook_batches
  for each statement execute function public.exam_gradebook_history_keep();

-- ==================================================
-- RLS: the owner reads; nobody writes directly; no student policy
-- ==================================================

alter table public.exam_gradebook_batches enable row level security;
alter table public.exam_gradebook_items enable row level security;
alter table public.exam_gradebook_log enable row level security;

drop policy if exists exam_gradebook_batches_owner_read on public.exam_gradebook_batches;
create policy exam_gradebook_batches_owner_read on public.exam_gradebook_batches
  for select to authenticated using (public.owns_exam_session(exam_id));
drop policy if exists exam_gradebook_items_owner_read on public.exam_gradebook_items;
create policy exam_gradebook_items_owner_read on public.exam_gradebook_items
  for select to authenticated using (public.owns_exam_session(exam_id));
drop policy if exists exam_gradebook_log_owner_read on public.exam_gradebook_log;
create policy exam_gradebook_log_owner_read on public.exam_gradebook_log
  for select to authenticated using (public.owns_exam_session(exam_id));

revoke all on public.exam_gradebook_batches, public.exam_gradebook_items, public.exam_gradebook_log from public, anon, authenticated;
grant select on public.exam_gradebook_batches, public.exam_gradebook_items, public.exam_gradebook_log to authenticated;

-- ==================================================
-- Helpers (internal)
-- ==================================================

-- "2569", "ปีการศึกษา 2569" and " 2569 " are the same year; blank means "not recorded" (not compared)
create or replace function public.exam_gradebook_digits(p text)
returns text
language sql
immutable
as $$ select nullif(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '') $$;
revoke all on function public.exam_gradebook_digits(text) from public, anon, authenticated;

-- why a column may not receive this exam's totals in this room (empty = it may)
create or replace function public.exam_gradebook_column_problems(p_exam_id uuid, p_classroom_id uuid, p_column_id uuid)
returns text[]
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case when p_column_id is null then array['no_column'] else array_remove(array[
    case when col.id is null then 'no_column' end,
    case when col.id is not null and col.subject_id <> e.subject_id then 'wrong_subject' end,
    case when col.id is not null and col.classroom_id <> p_classroom_id then 'wrong_room' end,
    case when col.id is not null and col.max_score <> e.max_score then 'max_mismatch' end,
    case when col.id is not null and col.calculation_formula is not null and col.calculation_formula <> 'null'::jsonb then 'formula' end
  ], null) end
    || array_remove(array[
    case when cl.id is null then 'no_room' end,
    case when cl.id is not null and cl.teacher_id is distinct from auth.uid() then 'not_room_teacher' end,
    case when cl.id is not null and cl.archived_at is not null then 'room_archived' end,
    case when not exists (select 1 from public.subject_classrooms sc where sc.subject_id = e.subject_id and sc.classroom_id = p_classroom_id) then 'room_not_in_subject' end,
    case when public.exam_gradebook_digits(e.academic_year) is not null and (
           public.exam_gradebook_digits(e.academic_year) is distinct from coalesce(public.exam_gradebook_digits(sj.academic_year), public.exam_gradebook_digits(e.academic_year))
        or public.exam_gradebook_digits(e.academic_year) is distinct from coalesce(public.exam_gradebook_digits(cl.academic_year), public.exam_gradebook_digits(e.academic_year)))
         or public.exam_gradebook_digits(e.semester) is not null and (
           public.exam_gradebook_digits(e.semester) is distinct from coalesce(public.exam_gradebook_digits(sj.semester), public.exam_gradebook_digits(e.semester))
        or public.exam_gradebook_digits(e.semester) is distinct from coalesce(public.exam_gradebook_digits(cl.semester), public.exam_gradebook_digits(e.semester)))
         then 'term_mismatch' end
  ], null)
    from public.exam_sessions e
    join public.subjects sj on sj.id = e.subject_id
    left join public.classrooms cl on cl.id = p_classroom_id
    left join public.sgs_score_columns col on col.id = p_column_id
   where e.id = p_exam_id
$$;
revoke all on function public.exam_gradebook_column_problems(uuid, uuid, uuid) from public, anon, authenticated;

-- ==================================================
-- Choose the destination column of one room
-- ==================================================

create or replace function public.set_exam_gradebook_column(p_exam_id uuid, p_classroom_id uuid, p_column_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e public.exam_sessions%rowtype;
  v_old uuid;
  v_problems text[];
begin
  e := public.exam_score_owner_check(p_exam_id, true);
  select ec.sgs_column_id into v_old from public.exam_classrooms ec where ec.exam_id = p_exam_id and ec.classroom_id = p_classroom_id for update;
  if not found then
    raise exception 'ห้องเรียนนี้ไม่อยู่ในรายการสอบ' using errcode = 'P0001';
  end if;
  if p_column_id is not null then
    v_problems := public.exam_gradebook_column_problems(p_exam_id, p_classroom_id, p_column_id);
    if 'no_column' = any (v_problems) or 'wrong_subject' = any (v_problems) or 'wrong_room' = any (v_problems) then
      raise exception 'ช่องคะแนนปลายทางไม่ตรงกับรายวิชาและห้องเรียน' using errcode = 'P0001';
    end if;
    if 'not_room_teacher' = any (v_problems) then
      raise exception 'คุณไม่ใช่ครูประจำสมุดคะแนนของห้องนี้ จึงเลือกช่องคะแนนของห้องนี้ไม่ได้' using errcode = '42501';
    end if;
    if 'max_mismatch' = any (v_problems) then
      raise exception 'คะแนนเต็มของช่องคะแนนไม่เท่ากับคะแนนเต็มของรายการสอบ (%)', e.max_score using errcode = 'P0001';
    end if;
    if 'formula' = any (v_problems) then
      raise exception 'ช่องคะแนนนี้คำนวณจากงานอื่นอัตโนมัติ เลือกช่องที่กรอกคะแนนเองแทน' using errcode = 'P0001';
    end if;
    if 'term_mismatch' = any (v_problems) then
      raise exception 'ปีการศึกษาหรือภาคเรียนของรายวิชา ห้องเรียน และรายการสอบไม่ตรงกัน' using errcode = 'P0001';
    end if;
    if 'room_archived' = any (v_problems) then
      raise exception 'ห้องเรียนนี้ถูกเก็บเข้าคลังแล้ว' using errcode = 'P0001';
    end if;
    if cardinality(v_problems) > 0 then
      raise exception 'ห้องเรียนนี้ไม่อยู่ในรายวิชาของรายการสอบ' using errcode = 'P0001';
    end if;
  end if;
  if v_old is not distinct from p_column_id then
    return jsonb_build_object('classroom_id', p_classroom_id, 'column_id', p_column_id, 'changed', false);
  end if;
  update public.exam_classrooms set sgs_column_id = p_column_id where exam_id = p_exam_id and classroom_id = p_classroom_id;
  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (p_exam_id, auth.uid(), 'gradebook_column', jsonb_build_object('classroom_id', p_classroom_id, 'from', v_old, 'to', p_column_id));
  return jsonb_build_object('classroom_id', p_classroom_id, 'column_id', p_column_id, 'changed', true);
end;
$$;

-- ==================================================
-- Preview: what would be saved where (writes nothing)
-- ==================================================

create or replace function public.exam_gradebook_preview(p_exam_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  e public.exam_sessions%rowtype;
  v_out jsonb;
begin
  e := public.exam_score_owner_check(p_exam_id, false);

  with rooms as (
    select ec.classroom_id, cl.name as classroom_name, ec.sgs_column_id as column_id,
           col.label as column_label, col.max_score as column_max,
           public.exam_gradebook_column_problems(p_exam_id, ec.classroom_id, ec.sgs_column_id) as problems
      from public.exam_classrooms ec
      left join public.classrooms cl on cl.id = ec.classroom_id
      left join public.sgs_score_columns col on col.id = ec.sgs_column_id
     where ec.exam_id = p_exam_id
  ), sr as (
    select r.student_id, r.classroom_id, r.status, r.reasons, r.total, r.fingerprint, r.review_id,
           s.student_code, s.number, s.first_name, s.last_name,
           rm.classroom_name, rm.column_id, rm.column_max, rm.problems,
           cell.score as cell_score, cell.override_score as cell_override, cell.calculated_score as cell_calculated,
           cell.updated_at as cell_updated_at,
           it.state as item_state, it.score as item_score, it.column_id as item_column, it.fingerprint as item_fingerprint,
           it.reason as item_reason, it.updated_at as item_at, it.actor_id as item_actor, it.batch_id as item_batch,
           exists (select 1 from public.classroom_students cs where cs.classroom_id = r.classroom_id and cs.student_id = r.student_id) as enrolled
      from public.exam_score_rows(p_exam_id) r
      join public.students s on s.id = r.student_id
      left join rooms rm on rm.classroom_id = r.classroom_id
      left join public.sgs_scores cell on cell.column_id = rm.column_id and cell.student_id = r.student_id
      left join public.exam_gradebook_items it on it.exam_id = p_exam_id and it.student_id = r.student_id
  ), st as (
    select sr.*,
      case
        when sr.classroom_id is null or sr.problems is null or cardinality(sr.problems) > 0 or not sr.enrolled then 'PENDING'
        when sr.status <> 'REVIEWED' then 'PENDING'
        when sr.item_state = 'synced' and sr.item_column = sr.column_id and sr.cell_score is not distinct from sr.total then 'SYNCED'
        when sr.item_state = 'skipped' and sr.item_column = sr.column_id and sr.item_fingerprint = sr.fingerprint then 'SKIPPED'
        when sr.cell_score is not null and sr.cell_score is distinct from sr.total then 'CONFLICT'
        when sr.item_state = 'failed' and sr.item_fingerprint = sr.fingerprint then 'FAILED'
        else 'READY'
      end as state,
      case
        when sr.classroom_id is null then 'no_room'
        when sr.problems is null or cardinality(sr.problems) > 0 then 'mapping'
        when not sr.enrolled then 'not_enrolled'
        when sr.status <> 'REVIEWED' then lower(sr.status)
      end as pending_reason
      from sr
  )
  select jsonb_build_object(
    'exam_id', e.id,
    'title', e.title,
    'status', e.status,
    'max_score', e.max_score,
    'academic_year', e.academic_year,
    'semester', e.semester,
    'subject', (select jsonb_build_object('id', sj.id, 'name', sj.name, 'code', sj.subject_code, 'academic_year', sj.academic_year, 'semester', sj.semester)
                  from public.subjects sj where sj.id = e.subject_id),
    'rooms', coalesce((select jsonb_agg(jsonb_build_object(
        'classroom_id', rm.classroom_id, 'name', rm.classroom_name,
        'column_id', rm.column_id, 'column_label', rm.column_label, 'column_max', rm.column_max,
        'problems', to_jsonb(rm.problems),
        'candidates', coalesce((select jsonb_agg(jsonb_build_object(
              'id', col.id, 'label', col.label, 'max_score', col.max_score,
              'problems', to_jsonb(public.exam_gradebook_column_problems(p_exam_id, rm.classroom_id, col.id)))
            order by col.position, col.label)
            from public.sgs_score_columns col where col.subject_id = e.subject_id and col.classroom_id = rm.classroom_id), '[]'::jsonb),
        'students', (select count(*) from st where st.classroom_id = rm.classroom_id),
        'ready', (select count(*) from st where st.classroom_id = rm.classroom_id and st.state = 'READY'),
        'pending', (select count(*) from st where st.classroom_id = rm.classroom_id and st.state = 'PENDING'),
        'conflict', (select count(*) from st where st.classroom_id = rm.classroom_id and st.state = 'CONFLICT'),
        'synced', (select count(*) from st where st.classroom_id = rm.classroom_id and st.state = 'SYNCED'),
        'skipped', (select count(*) from st where st.classroom_id = rm.classroom_id and st.state = 'SKIPPED'),
        'failed', (select count(*) from st where st.classroom_id = rm.classroom_id and st.state = 'FAILED'),
        'existing', (select count(*) from st where st.classroom_id = rm.classroom_id and st.cell_score is not null)
      ) order by rm.classroom_name) from rooms rm), '[]'::jsonb),
    -- students who are in no single room of the exam (two rooms): never sent
    'unplaced', (select count(*) from st where st.classroom_id is null),
    'students', coalesce((select jsonb_agg(jsonb_build_object(
        'student_id', st.student_id, 'student_code', st.student_code, 'number', st.number,
        'first_name', st.first_name, 'last_name', st.last_name,
        'classroom_id', st.classroom_id, 'classroom_name', st.classroom_name,
        'column_id', st.column_id, 'column_max', st.column_max,
        'center_status', st.status, 'reasons', to_jsonb(st.reasons),
        'total', case when st.status = 'REVIEWED' then st.total end,
        'fingerprint', case when st.status = 'REVIEWED' then st.fingerprint end,
        'state', st.state, 'pending_reason', st.pending_reason,
        'cell_score', st.cell_score, 'cell_manual', st.cell_override is not null, 'cell_calculated', st.cell_calculated,
        'cell_updated_at', st.cell_updated_at,
        'same', st.cell_score is not null and st.cell_score is not distinct from st.total and st.state = 'READY',
        'edited_after_sync', st.item_state = 'synced' and st.item_column = st.column_id and st.cell_score is distinct from st.item_score,
        'item_state', st.item_state, 'item_score', st.item_score, 'item_reason', st.item_reason, 'item_at', st.item_at,
        'item_by', (select p.display_name from public.profiles p where p.id = st.item_actor)
      ) order by st.classroom_name nulls last, st.number nulls last, st.student_code, st.student_id) from st), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$$;

-- ==================================================
-- Save to the gradebook (after the teacher confirmed)
-- ==================================================
-- p_request_key: chosen by the page for this confirmation. A request with a key already used for this
--   exam returns the first result and writes nothing (a double click, a resent request).
-- p_items: [{ student_id, fingerprint, action: 'write' | 'overwrite' | 'skip', expected: number | null }]
--   fingerprint  the score-centre fingerprint the teacher saw (a changed source refuses the student)
--   expected     the gradebook value the teacher saw (null = empty); a cell changed since is refused
--   overwrite    the teacher confirmed replacing a different existing value for this student
create or replace function public.sync_exam_to_gradebook(p_exam_id uuid, p_request_key uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e public.exam_sessions%rowtype;
  v_uid uuid := auth.uid();
  v_batch uuid := gen_random_uuid();
  v_prev public.exam_gradebook_batches%rowtype;
  v_item jsonb;
  v_sid uuid;
  v_action text;
  v_fp text;
  v_expected numeric;
  r record;
  v_col uuid;
  v_col_max numeric;
  v_problems text[];
  v_room_found boolean;
  v_cur numeric;
  v_outcome text;
  v_reason text;
  v_result jsonb := '[]'::jsonb;
  c_written integer := 0; c_updated integer := 0; c_unchanged integer := 0; c_skipped integer := 0;
  c_conflicts integer := 0; c_failed integer := 0;
begin
  e := public.exam_score_owner_check(p_exam_id, true);
  if p_request_key is null then
    raise exception 'ไม่มีรหัสคำขอ' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'ยังไม่ได้เลือกนักเรียน' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 2000 then
    raise exception 'ส่งได้ครั้งละไม่เกิน 2000 คน' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) x
     where jsonb_typeof(x) <> 'object'
        or coalesce(x->>'student_id', '') !~ '^[0-9a-fA-F-]{36}$'
        or coalesce(x->>'action', '') not in ('write', 'overwrite', 'skip')
        or (x ? 'expected' and jsonb_typeof(x->'expected') not in ('number', 'null'))
        or (coalesce(x->>'action', '') <> 'skip' and coalesce(x->>'fingerprint', '') !~ '^[0-9a-f]{32}$')
  ) then
    raise exception 'ข้อมูลที่ส่งมาไม่ถูกต้อง' using errcode = '22023';
  end if;
  if (select count(distinct x->>'student_id') from jsonb_array_elements(p_items) x) <> jsonb_array_length(p_items) then
    raise exception 'มีนักเรียนซ้ำในคำขอเดียวกัน' using errcode = '22023';
  end if;

  -- one save (and one score-centre confirmation) of this exam at a time
  perform pg_advisory_xact_lock(hashtext('exam_score_reviews'), hashtext(p_exam_id::text));

  -- the same request again: return what it did the first time, write nothing
  select * into v_prev from public.exam_gradebook_batches b where b.exam_id = p_exam_id and b.request_key = p_request_key;
  if found then
    return jsonb_build_object('batch_id', v_prev.id, 'replayed', true, 'created_at', v_prev.created_at,
      'counts', jsonb_build_object('requested', v_prev.requested, 'written', v_prev.written, 'updated', v_prev.updated,
        'unchanged', v_prev.unchanged, 'skipped', v_prev.skipped, 'conflicts', v_prev.conflicts, 'failed', v_prev.failed),
      'rows', v_prev.result);
  end if;

  drop table if exists pg_temp.exam_gradebook_rows;
  create temp table exam_gradebook_rows on commit drop as select * from public.exam_score_rows(p_exam_id);
  drop table if exists pg_temp.exam_gradebook_rooms;
  create temp table exam_gradebook_rooms on commit drop as
    select ec.classroom_id, ec.sgs_column_id as column_id, col.max_score as column_max,
           public.exam_gradebook_column_problems(p_exam_id, ec.classroom_id, ec.sgs_column_id) as problems
      from public.exam_classrooms ec
      left join public.sgs_score_columns col on col.id = ec.sgs_column_id
     where ec.exam_id = p_exam_id;

  for v_item in select x from jsonb_array_elements(p_items) x loop
    v_sid := (v_item->>'student_id')::uuid;
    v_action := v_item->>'action';
    v_fp := v_item->>'fingerprint';
    v_expected := case when jsonb_typeof(v_item->'expected') = 'number' then (v_item->>'expected')::numeric end;
    v_outcome := null; v_reason := null; v_cur := null;
    v_col := null; v_col_max := null; v_problems := null; v_room_found := false;

    -- no row: every field of r is null (the student is not in this exam)
    select * into r from pg_temp.exam_gradebook_rows g where g.student_id = v_sid;
    if r.student_id is not null and r.classroom_id is not null then
      select x.column_id, x.column_max, coalesce(x.problems, array['no_column']), true
        into v_col, v_col_max, v_problems, v_room_found
        from pg_temp.exam_gradebook_rooms x where x.classroom_id = r.classroom_id;
      v_room_found := coalesce(v_room_found, false);
    end if;

    begin
      if r.student_id is null then
        v_outcome := 'failed'; v_reason := 'not_in_exam';
      elsif v_action = 'skip' then
        v_outcome := 'skipped';
      elsif r.classroom_id is null or not v_room_found then
        v_outcome := 'failed'; v_reason := 'no_room';
      elsif cardinality(v_problems) > 0 then
        v_outcome := 'mapping'; v_reason := array_to_string(v_problems, ',');
      elsif not exists (select 1 from public.classroom_students cs where cs.classroom_id = r.classroom_id and cs.student_id = v_sid) then
        v_outcome := 'failed'; v_reason := 'not_enrolled';
      elsif r.status <> 'REVIEWED' then
        v_outcome := 'failed'; v_reason := 'not_reviewed:' || lower(r.status);
      elsif r.fingerprint is distinct from v_fp then
        v_outcome := 'failed'; v_reason := 'stale';
      elsif r.total is null or r.total > v_col_max or r.total > e.max_score then
        v_outcome := 'failed'; v_reason := 'over_max';
      else
        select s.score into v_cur from public.sgs_scores s
         where s.column_id = v_col and s.student_id = v_sid for update;
        if not found then v_cur := null; end if;
        if v_cur is not distinct from r.total then
          v_outcome := 'unchanged';
        elsif v_cur is distinct from v_expected then
          v_outcome := 'changed'; v_reason := 'the gradebook cell changed after the preview';
        elsif v_cur is not null and v_action <> 'overwrite' then
          v_outcome := 'conflict';
        else
          perform public.set_sgs_score_cell(v_col, v_sid, 'override', r.total);
          v_outcome := case when v_cur is null then 'written' else 'updated' end;
        end if;
      end if;

      if v_outcome in ('written', 'updated', 'unchanged') then
        insert into public.exam_gradebook_items as it (exam_id, student_id, classroom_id, column_id, state, score, max_score,
               previous_score, fingerprint, review_id, batch_id, reason, actor_id)
        values (p_exam_id, v_sid, r.classroom_id, v_col, 'synced', r.total, v_col_max,
               v_cur, r.fingerprint, r.review_id, v_batch, null, v_uid)
        on conflict (exam_id, student_id) do update set
          classroom_id = excluded.classroom_id, column_id = excluded.column_id, state = 'synced', score = excluded.score,
          max_score = excluded.max_score,
          -- "unchanged" keeps the value that was there before the first write
          previous_score = case when v_outcome = 'unchanged' and it.state = 'synced' and it.column_id = excluded.column_id and it.score = excluded.score
                                then it.previous_score else excluded.previous_score end,
          fingerprint = excluded.fingerprint, review_id = excluded.review_id,
          batch_id = case when v_outcome = 'unchanged' and it.state = 'synced' and it.column_id = excluded.column_id and it.score = excluded.score
                          then it.batch_id else excluded.batch_id end,
          reason = null,
          actor_id = case when v_outcome = 'unchanged' and it.state = 'synced' and it.column_id = excluded.column_id and it.score = excluded.score
                          then it.actor_id else excluded.actor_id end,
          updated_at = case when v_outcome = 'unchanged' and it.state = 'synced' and it.column_id = excluded.column_id and it.score = excluded.score
                            then it.updated_at else now() end;
      elsif v_outcome = 'skipped' and r.student_id is not null and r.classroom_id is not null then
        insert into public.exam_gradebook_items as it (exam_id, student_id, classroom_id, column_id, state, score, max_score,
               previous_score, fingerprint, review_id, batch_id, reason, actor_id)
        values (p_exam_id, v_sid, r.classroom_id, v_col, 'skipped', r.total, v_col_max,
               null, r.fingerprint, r.review_id, v_batch, nullif(left(v_item->>'reason', 300), ''), v_uid)
        on conflict (exam_id, student_id) do update set
          classroom_id = excluded.classroom_id, column_id = excluded.column_id, state = 'skipped', score = excluded.score,
          max_score = excluded.max_score, fingerprint = excluded.fingerprint, review_id = excluded.review_id,
          batch_id = excluded.batch_id, reason = excluded.reason, actor_id = excluded.actor_id, updated_at = now();
      end if;
    exception when others then
      -- this student only: whatever was written for them is undone, the others stay
      v_outcome := 'failed'; v_reason := left(sqlerrm, 300);
    end;

    if v_outcome = 'failed' and r.student_id is not null and r.classroom_id is not null then
      insert into public.exam_gradebook_items as it (exam_id, student_id, classroom_id, column_id, state, score, max_score,
             previous_score, fingerprint, review_id, batch_id, reason, actor_id)
      -- the fingerprint the teacher SENT: a failure of an outdated view ("stale") does not stick to the new total
      values (p_exam_id, v_sid, r.classroom_id, v_col, 'failed', r.total, v_col_max,
             null, coalesce(v_fp, r.fingerprint), r.review_id, v_batch, left(v_reason, 300), v_uid)
      on conflict (exam_id, student_id) do update set
        -- a failure never hides a value that was saved before: a synced row stays synced
        state = case when it.state = 'synced' then it.state else 'failed' end,
        reason = excluded.reason, batch_id = case when it.state = 'synced' then it.batch_id else excluded.batch_id end,
        fingerprint = case when it.state = 'synced' then it.fingerprint else excluded.fingerprint end,
        updated_at = case when it.state = 'synced' then it.updated_at else now() end;
    end if;

    insert into public.exam_gradebook_log (batch_id, exam_id, student_id, classroom_id, column_id, outcome,
           previous_score, new_score, max_score, reason, actor_id)
    values (v_batch, p_exam_id, case when r.student_id is not null then v_sid end, r.classroom_id, v_col, v_outcome,
           v_cur, case when v_outcome <> 'skipped' then r.total end, v_col_max,
           left(coalesce(v_reason, case when v_outcome = 'skipped' then nullif(v_item->>'reason', '') end), 300), v_uid);

    v_result := v_result || jsonb_build_object('student_id', v_sid, 'classroom_id', r.classroom_id, 'outcome', v_outcome,
      'previous', v_cur, 'score', case when v_outcome in ('written', 'updated', 'unchanged') then r.total end, 'reason', v_reason);
    case v_outcome
      when 'written' then c_written := c_written + 1;
      when 'updated' then c_updated := c_updated + 1;
      when 'unchanged' then c_unchanged := c_unchanged + 1;
      when 'skipped' then c_skipped := c_skipped + 1;
      when 'conflict' then c_conflicts := c_conflicts + 1;
      when 'changed' then c_conflicts := c_conflicts + 1;
      else c_failed := c_failed + 1;
    end case;
  end loop;

  insert into public.exam_gradebook_batches (id, exam_id, request_key, actor_id, requested, written, updated, unchanged,
         skipped, conflicts, failed, result)
  values (v_batch, p_exam_id, p_request_key, v_uid, jsonb_array_length(p_items), c_written, c_updated, c_unchanged,
         c_skipped, c_conflicts, c_failed, v_result);

  return jsonb_build_object('batch_id', v_batch, 'replayed', false, 'created_at', now(),
    'counts', jsonb_build_object('requested', jsonb_array_length(p_items), 'written', c_written, 'updated', c_updated,
      'unchanged', c_unchanged, 'skipped', c_skipped, 'conflicts', c_conflicts, 'failed', c_failed),
    'rows', v_result);
end;
$$;

-- ==================================================
-- Grants: signed-in teachers call the public functions (each checks the owner); helpers are internal
-- ==================================================

revoke all on function public.set_exam_gradebook_column(uuid, uuid, uuid) from public, anon;
revoke all on function public.exam_gradebook_preview(uuid) from public, anon;
revoke all on function public.sync_exam_to_gradebook(uuid, uuid, jsonb) from public, anon;
grant execute on function public.set_exam_gradebook_column(uuid, uuid, uuid) to authenticated;
grant execute on function public.exam_gradebook_preview(uuid) to authenticated;
grant execute on function public.sync_exam_to_gradebook(uuid, uuid, jsonb) to authenticated;

commit;
