-- Smart Exam Studio — Phase 11.7: written scores typed in by the teacher.
--
-- NOT applied to Production. Run only with the owner's approval. Requires 0047 (exams) and 0052
-- (scan review); it stops with a clear message if either is missing. 0049 (written-document
-- designer) is optional: without it the columns come from the exam's own settings.
--
-- The teacher marks the written answers on paper, then types each student's marks into a table.
-- No scanning of written papers, no handwriting recognition, no AI marking.
--
-- ADDITIVE: three new tables, new functions, three new triggers. No existing row is changed except
-- that scan results of multi-page answer sheets get the extra review flag 'multipage' (see below).
-- Re-runnable.
--
-- Model
--   exam_sessions ─1 exam_written_gradings   the columns of the score table (one per exam), taken
--                                             from the exam's written section or from a published
--                                             version of a written document (0049), with the
--                                             maximum mark of every column
--   exam_sessions ─< exam_written_scores >── students, classrooms
--                                             one row per student: marks per column, attendance,
--                                             the total the SERVER worked out, a revision number
--   exam_sessions ─< exam_written_score_log   append-only history: before and after of every mark
--
-- Rules the database enforces (the web app checks the same, but the database decides)
--   * A mark is a number from 0 to the column's maximum with at most two decimal places. It is
--     stored as numeric, never as a binary floating-point number.
--   * An empty cell means "not marked yet". 0 means "marked, no marks". An empty cell is never
--     counted as 0.
--   * Absent (ขาดสอบ) and waiting for a make-up (รอสอบเพิ่ม) are states of their own; neither is
--     turned into 0. A student with marks cannot be set absent until the marks are cleared.
--   * The total and the state (not marked / partly / complete) are computed here, never taken from
--     the browser, and the total can never exceed the written section's maximum.
--   * Only the exam's owner reads or writes, only for students of the exam's own classrooms.
--   * Two tabs or two devices: every save names the revision it started from; a row changed in
--     between is NOT overwritten — it is returned as a conflict for the teacher to decide.
--   * Every change is written to exam_written_score_log with the value before and after, who and
--     when. The log cannot be changed, deleted or emptied.
--   * Nothing here writes sgs_scores, assignment_submissions or notifications, and nothing is shown
--     to students (no student policy, no published flag). Marks stay a private draft until the
--     score phases (11.8–11.10).
--
-- Preparation for 11.8: exam_score_summary() puts, per student, the confirmed objective score from
-- the reviewed scans next to the written total. It only ever uses CONFIRMED scan results, one per
-- student (a unique index of 0052 already forbids two), and refuses answer sheets of more than one
-- page, which cannot be joined into one score yet.
--
-- Multi-page objective sheets: a page of a multi-page sheet holds only part of the questions, and
-- leaving the other questions out would scale that part up to full marks. Until pages are joined,
-- such results carry the blocking flag 'multipage' and cannot be confirmed.

begin;

do $$
begin
  if to_regclass('public.exam_sessions') is null or to_regprocedure('public.owns_exam_session(uuid)') is null then
    raise exception '0053 needs 0047_smart_exam_studio.sql — run it first';
  end if;
  if to_regclass('public.exam_scan_review_log') is null or to_regprocedure('public.exam_scan_refresh(uuid)') is null then
    raise exception '0053 needs 0052_exam_scan_review.sql — run it first';
  end if;
end $$;

-- ==================================================
-- Tables
-- ==================================================

create table if not exists public.exam_written_gradings (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null unique references public.exam_sessions (id) on delete cascade,
  -- where the columns came from: the exam's written section, or a written document version (0049)
  source text not null check (source in ('config', 'designer')),
  -- the 0049 version the columns were copied from; no foreign key because 0049 is optional
  doc_version_id uuid,
  -- [{key, label, max, qid?, sub?}] in order; the columns are a copy, later edits of the document
  -- do not move marks that were already typed in
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 400),
  total_max numeric(7, 2) not null check (total_max > 0 and total_max <= 1000),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (source = 'designer' or doc_version_id is null)
);

create table if not exists public.exam_written_scores (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  classroom_id uuid not null references public.classrooms (id) on delete cascade,
  -- {column key: mark}; a missing key is an unmarked cell
  scores jsonb not null default '{}'::jsonb check (jsonb_typeof(scores) = 'object'),
  attendance text not null default 'present' check (attendance in ('present', 'absent', 'makeup')),
  -- computed by the server: the sum of the marks typed in so far (null when none, or not present)
  total numeric(7, 2),
  graded_count integer not null default 0 check (graded_count >= 0),
  item_count integer not null check (item_count >= 1),
  state text not null check (state in ('not_graded', 'partial', 'complete', 'absent', 'makeup')),
  revision integer not null default 1 check (revision >= 1),
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (exam_id, student_id),
  check (attendance = 'present' or (scores = '{}'::jsonb and total is null))
);
create index if not exists exam_written_scores_room_idx on public.exam_written_scores (exam_id, classroom_id);

create table if not exists public.exam_written_score_log (
  id bigint generated always as identity primary key,
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  student_id uuid references public.students (id) on delete set null,
  action text not null check (action in ('scores', 'grading_started', 'grading_rebuilt')),
  -- [{key, label, before, after}] — null before = the cell was empty, null after = it was cleared
  changes jsonb not null default '[]'::jsonb check (jsonb_typeof(changes) = 'array'),
  attendance_before text,
  attendance_after text,
  total_before numeric(7, 2),
  total_after numeric(7, 2),
  revision integer,
  detail jsonb,
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists exam_written_score_log_exam_idx on public.exam_written_score_log (exam_id, id desc);
create index if not exists exam_written_score_log_student_idx on public.exam_written_score_log (exam_id, student_id, id desc);

-- the history cannot be changed or deleted; only references to a removed account or student empty
create or replace function public.exam_written_score_log_is_fixed()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    -- only the removal of the whole exam (a cascade) may take its history with it
    if pg_trigger_depth() < 2 then
      raise exception 'ประวัติการแก้คะแนนลบไม่ได้' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if (to_jsonb(new) - 'actor_id' - 'student_id') is distinct from (to_jsonb(old) - 'actor_id' - 'student_id')
     or (new.actor_id is not null and new.actor_id is distinct from old.actor_id)
     or (new.student_id is not null and new.student_id is distinct from old.student_id) then
    raise exception 'ประวัติการแก้คะแนนแก้ไขไม่ได้' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists exam_written_score_log_fixed on public.exam_written_score_log;
create trigger exam_written_score_log_fixed before update or delete on public.exam_written_score_log
  for each row execute function public.exam_written_score_log_is_fixed();

create or replace function public.exam_written_score_log_keep()
returns trigger
language plpgsql
as $$
begin
  raise exception 'ประวัติการแก้คะแนนลบไม่ได้' using errcode = 'P0001';
end;
$$;
drop trigger if exists exam_written_score_log_keep on public.exam_written_score_log;
create trigger exam_written_score_log_keep before truncate on public.exam_written_score_log
  for each statement execute function public.exam_written_score_log_keep();

-- ==================================================
-- RLS: the owner reads; nobody writes directly; no student policy
-- ==================================================

alter table public.exam_written_gradings enable row level security;
alter table public.exam_written_scores enable row level security;
alter table public.exam_written_score_log enable row level security;

revoke all on public.exam_written_gradings, public.exam_written_scores, public.exam_written_score_log from public, anon, authenticated;
grant select on public.exam_written_gradings, public.exam_written_scores, public.exam_written_score_log to authenticated;

drop policy if exists exam_written_gradings_select_owner on public.exam_written_gradings;
create policy exam_written_gradings_select_owner on public.exam_written_gradings
  for select to authenticated using (public.owns_exam_session(exam_id));
drop policy if exists exam_written_scores_select_owner on public.exam_written_scores;
create policy exam_written_scores_select_owner on public.exam_written_scores
  for select to authenticated using (public.owns_exam_session(exam_id));
drop policy if exists exam_written_score_log_select_owner on public.exam_written_score_log;
create policy exam_written_score_log_select_owner on public.exam_written_score_log
  for select to authenticated using (public.owns_exam_session(exam_id));

-- ==================================================
-- Internal helpers (not callable by signed-in users)
-- ==================================================

-- total, number of marked columns and state of one row
create or replace function public.exam_written_tally(p_items jsonb, p_scores jsonb, p_attendance text,
  out total numeric, out graded integer, out item_count integer, out state text)
language sql
immutable
set search_path = public, pg_temp
as $$
  with i as (select x ->> 'key' as key from jsonb_array_elements(p_items) x),
       s as (select i.key, (p_scores ->> i.key)::numeric as v from i)
  select case when p_attendance = 'present' and count(s.v) > 0 then sum(s.v) end,
         count(s.v)::integer,
         count(*)::integer,
         case when p_attendance in ('absent', 'makeup') then p_attendance
              when count(s.v) = 0 then 'not_graded'
              when count(s.v) < count(*) then 'partial'
              else 'complete' end
    from s
$$;

-- the columns of a written section: one per question, the section's marks per question, or an
-- equal share in hundredths with the remainder on the last question so the columns add up exactly
create or replace function public.exam_written_items_from_config(p_exam_id uuid)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  s public.exam_sections%rowtype;
  v_items jsonb := '[]'::jsonb;
  v_share numeric;
  v_used numeric := 0;
  v_max numeric;
  i integer;
begin
  select * into s from public.exam_sections where exam_id = p_exam_id and kind = 'written' order by position limit 1;
  if not found then return null; end if;
  v_share := trunc(s.max_score * 100 / s.question_count) / 100;
  for i in 1 .. s.question_count loop
    if s.question_scores is not null then
      v_max := s.question_scores[i];
    elsif i < s.question_count then
      v_max := v_share;
    else
      v_max := s.max_score - v_used;
    end if;
    v_used := v_used + v_max;
    v_items := v_items || jsonb_build_object('key', 'w' || i, 'label', i::text, 'max', v_max);
  end loop;
  return v_items;
end;
$$;

-- the number of pages of the answer sheet a scan result belongs to (null when unknown)
create or replace function public.exam_scan_result_pages(p_sheet_id uuid, p_template_version_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_array_length(tv.geometry::jsonb -> 'pages')
    from public.exam_sheet_template_versions tv
   where tv.id = coalesce((select s.template_version_id from public.exam_sheets s where s.id = p_sheet_id), p_template_version_id)
$$;

-- multi-page answer sheets: flagged for review and never confirmed until pages are joined
create or replace function public.exam_scan_multipage_guard()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_pages integer;
begin
  v_pages := public.exam_scan_result_pages(coalesce(new.manual_sheet_id, new.sheet_id), new.template_version_id);
  if coalesce(v_pages, 1) <= 1 then return new; end if;
  if new.review_state = 'confirmed' and (tg_op = 'INSERT' or old.review_state is distinct from 'confirmed') then
    raise exception 'กระดาษคำตอบปรนัยแบบหลายหน้ายังรวมคะแนนไม่ได้ จึงยืนยันผลนี้ไม่ได้' using errcode = 'P0001';
  end if;
  if new.review_state <> 'set_aside' and not ('multipage' = any (coalesce(new.issues, '{}'))) then
    new.issues := coalesce(new.issues, '{}') || array['multipage'];
  end if;
  return new;
end;
$$;
drop trigger if exists exam_scan_multipage_guard on public.exam_scan_results;
create trigger exam_scan_multipage_guard before insert or update on public.exam_scan_results
  for each row execute function public.exam_scan_multipage_guard();

-- ==================================================
-- Start (or rebuild) the score table of an exam
-- ==================================================

create or replace function public.start_exam_written_grading(p_exam_id uuid, p_doc_version_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_exam public.exam_sessions%rowtype;
  s public.exam_sections%rowtype;
  g public.exam_written_gradings%rowtype;
  v_found boolean;
  v_items jsonb;
  v_source text := case when p_doc_version_id is null then 'config' else 'designer' end;
  v_map jsonb;
  v_doc_exam uuid;
  v_doc_owner uuid;
  v_doc_status text;
  q jsonb;
  sub jsonb;
  v_questions integer := 0;
  v_total numeric;
  v_marked integer;
begin
  if v_uid is null then raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501'; end if;
  select * into v_exam from public.exam_sessions where id = p_exam_id and owner_id = v_uid;
  if not found then raise exception 'ไม่พบรายการสอบนี้ หรือคุณไม่มีสิทธิ์' using errcode = '42501'; end if;
  if v_exam.status = 'archived' then raise exception 'รายการสอบนี้เก็บเข้าคลังแล้ว แก้ไขคะแนนไม่ได้' using errcode = 'P0001'; end if;
  select * into s from public.exam_sections where exam_id = p_exam_id and kind = 'written' order by position limit 1;
  if not found then raise exception 'รายการสอบนี้ไม่มีส่วนอัตนัย' using errcode = 'P0001'; end if;

  if p_doc_version_id is null then
    v_items := public.exam_written_items_from_config(p_exam_id);
  else
    if to_regclass('public.exam_written_doc_versions') is null then
      raise exception 'ยังไม่ได้ติดตั้งเครื่องมือออกแบบข้อสอบอัตนัย ใช้ข้อตามที่รายการสอบกำหนดแทนได้' using errcode = 'P0001';
    end if;
    -- dynamic: the written-document tables (0049) may not exist where this migration runs
    execute 'select v.question_map, d.exam_id, d.owner_id, d.status
               from public.exam_written_doc_versions v join public.exam_written_docs d on d.id = v.doc_id
              where v.id = $1'
       into v_map, v_doc_exam, v_doc_owner, v_doc_status using p_doc_version_id;
    if v_map is null or v_doc_owner is distinct from v_uid or v_doc_exam is distinct from p_exam_id then
      raise exception 'ไม่พบเอกสารข้อสอบอัตนัยฉบับนี้ในรายการสอบนี้' using errcode = 'P0001';
    end if;
    if v_doc_status <> 'active' then raise exception 'เอกสารฉบับนี้ถูกเก็บถาวรแล้ว' using errcode = 'P0001'; end if;
    v_items := '[]'::jsonb;
    for q in select x from jsonb_array_elements(v_map) x order by (x ->> 'number')::integer loop
      v_questions := v_questions + 1;
      if jsonb_typeof(q -> 'subs') = 'array' and jsonb_array_length(q -> 'subs') > 0
         and not exists (select 1 from jsonb_array_elements(q -> 'subs') y where y -> 'maxScore' is null or jsonb_typeof(y -> 'maxScore') <> 'number') then
        for sub in select y from jsonb_array_elements(q -> 'subs') y loop
          v_items := v_items || jsonb_build_object('key', 'q:' || (q ->> 'qid') || ':' || (sub ->> 'id'), 'label', sub ->> 'label',
            'max', (sub ->> 'maxScore')::numeric, 'qid', q ->> 'qid', 'sub', sub ->> 'id');
        end loop;
      else
        v_items := v_items || jsonb_build_object('key', 'q:' || (q ->> 'qid'), 'label', q ->> 'number', 'max', (q ->> 'maxScore')::numeric, 'qid', q ->> 'qid');
      end if;
    end loop;
    if v_questions <> s.question_count then
      raise exception 'เอกสารฉบับนี้มีข้อเขียน % ข้อ แต่รายการสอบกำหนด % ข้อ', v_questions, s.question_count using errcode = 'P0001';
    end if;
  end if;

  if v_items is null or jsonb_array_length(v_items) = 0 then raise exception 'สร้างตารางคะแนนไม่ได้' using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_array_elements(v_items) x where (x ->> 'max')::numeric <= 0 or (x ->> 'max')::numeric <> round((x ->> 'max')::numeric, 2)) then
    raise exception 'คะแนนเต็มของบางข้อไม่ถูกต้อง' using errcode = 'P0001';
  end if;
  select sum((x ->> 'max')::numeric) into v_total from jsonb_array_elements(v_items) x;
  if v_total <> s.max_score then
    raise exception 'คะแนนเต็มรวมของข้อ (%) ไม่เท่ากับคะแนนเต็มอัตนัยของรายการสอบ (%)',
      trim(trailing '.' from trim(trailing '0' from v_total::text)), trim(trailing '.' from trim(trailing '0' from s.max_score::text)) using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtext('exam_written_scores'), hashtext(p_exam_id::text));
  select * into g from public.exam_written_gradings where exam_id = p_exam_id for update;
  v_found := found;
  if v_found and g.source = v_source and g.doc_version_id is not distinct from p_doc_version_id and g.items = v_items and g.total_max = s.max_score then
    return jsonb_build_object('grading_id', g.id, 'items', g.items, 'total_max', g.total_max, 'changed', false);
  end if;
  if v_found then
    select count(*) into v_marked from public.exam_written_scores where exam_id = p_exam_id and scores <> '{}'::jsonb;
    if v_marked > 0 then
      raise exception 'มีคะแนนที่กรอกไว้แล้ว % คน จึงเปลี่ยนข้อของตารางคะแนนไม่ได้', v_marked using errcode = 'P0001';
    end if;
    update public.exam_written_gradings set source = v_source, doc_version_id = p_doc_version_id, items = v_items, total_max = s.max_score, updated_at = now()
     where id = g.id returning * into g;
    -- rows that only hold an attendance state follow the new columns
    update public.exam_written_scores w
       set (item_count, state, total, graded_count) = (select t.item_count, t.state, t.total, t.graded from public.exam_written_tally(v_items, w.scores, w.attendance) t)
     where w.exam_id = p_exam_id;
  else
    insert into public.exam_written_gradings (exam_id, source, doc_version_id, items, total_max, created_by)
    values (p_exam_id, v_source, p_doc_version_id, v_items, s.max_score, v_uid) returning * into g;
  end if;
  insert into public.exam_written_score_log (exam_id, action, detail, actor_id)
  values (p_exam_id, case when v_found then 'grading_rebuilt' else 'grading_started' end,
          jsonb_build_object('source', v_source, 'doc_version_id', p_doc_version_id, 'columns', jsonb_array_length(v_items), 'total_max', s.max_score), v_uid);
  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (p_exam_id, v_uid, case when v_found then 'written_grading_rebuilt' else 'written_grading_started' end,
          jsonb_build_object('source', v_source, 'doc_version_id', p_doc_version_id, 'columns', jsonb_array_length(v_items)));
  return jsonb_build_object('grading_id', g.id, 'items', g.items, 'total_max', g.total_max, 'changed', true);
end;
$$;

-- ==================================================
-- Save marks and attendance (a batch: autosave, a pasted block, a whole room)
-- ==================================================
-- p_rows: [{ student_id, classroom_id, base_revision (null for a student without a row yet),
--            changes: { column key: "1.25" | 1.25 | null }, attendance?: present|absent|makeup }]
-- A value that breaks a rule stops the whole batch with a message naming the student and the
-- column, and nothing of the batch is kept. A row changed elsewhere since base_revision is not
-- touched and comes back with status 'conflict' and the values now stored.

create or replace function public.save_exam_written_scores(p_exam_id uuid, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_exam public.exam_sessions%rowtype;
  g public.exam_written_gradings%rowtype;
  v_section_max numeric;
  x jsonb;
  v_student uuid;
  v_room uuid;
  v_base integer;
  v_changes jsonb;
  v_att text;
  cur public.exam_written_scores%rowtype;
  v_found boolean;
  v_scores jsonb;
  v_old_att text;
  v_new_att text;
  k text;
  v jsonb;
  v_text text;
  v_num numeric;
  v_item jsonb;
  v_who text;
  v_log jsonb;
  v_old_total numeric;
  t record;
  v_out jsonb := '[]'::jsonb;
  v_saved integer := 0;
  v_conflicts integer := 0;
  v_seen uuid[] := '{}';
begin
  if v_uid is null then raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501'; end if;
  select * into v_exam from public.exam_sessions where id = p_exam_id and owner_id = v_uid;
  if not found then raise exception 'ไม่พบรายการสอบนี้ หรือคุณไม่มีสิทธิ์' using errcode = '42501'; end if;
  if v_exam.status = 'archived' then raise exception 'รายการสอบนี้เก็บเข้าคลังแล้ว แก้ไขคะแนนไม่ได้' using errcode = 'P0001'; end if;
  select * into g from public.exam_written_gradings where exam_id = p_exam_id;
  if not found then raise exception 'ยังไม่ได้สร้างตารางคะแนนข้อเขียนของรายการสอบนี้' using errcode = 'P0001'; end if;
  select max_score into v_section_max from public.exam_sections where exam_id = p_exam_id and kind = 'written' order by position limit 1;
  if v_section_max is null or v_section_max <> g.total_max then
    raise exception 'คะแนนเต็มอัตนัยของรายการสอบถูกเปลี่ยนหลังสร้างตารางคะแนน ตั้งค่ารายการสอบกลับเป็น % คะแนน หรือสร้างตารางใหม่ก่อนกรอกคะแนน',
      trim(trailing '.' from trim(trailing '0' from g.total_max::text)) using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 500 then
    raise exception 'ข้อมูลคะแนนไม่ถูกต้อง' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('exam_written_scores'), hashtext(p_exam_id::text));

  for x in select y from jsonb_array_elements(p_rows) y loop
    if jsonb_typeof(x) <> 'object' then raise exception 'ข้อมูลคะแนนไม่ถูกต้อง' using errcode = 'P0001'; end if;
    begin
      v_student := (x ->> 'student_id')::uuid;
      v_room := (x ->> 'classroom_id')::uuid;
      v_base := (x ->> 'base_revision')::integer;
    exception when others then
      raise exception 'ข้อมูลนักเรียนไม่ถูกต้อง' using errcode = 'P0001';
    end;
    if v_student is null or v_room is null then raise exception 'ต้องระบุนักเรียนและห้องเรียน' using errcode = 'P0001'; end if;
    if v_student = any (v_seen) then raise exception 'มีนักเรียนคนเดียวกันซ้ำในการบันทึกครั้งเดียว' using errcode = 'P0001'; end if;
    v_seen := v_seen || v_student;
    if not exists (
      select 1 from public.exam_classrooms ec join public.classroom_students cs on cs.classroom_id = ec.classroom_id
       where ec.exam_id = p_exam_id and ec.classroom_id = v_room and cs.student_id = v_student) then
      raise exception 'นักเรียนคนนี้ไม่ได้อยู่ในห้องเรียนที่รายการสอบนี้กำหนด' using errcode = 'P0001';
    end if;
    select coalesce(nullif(btrim(st.first_name || ' ' || st.last_name), ''), 'นักเรียน') || coalesce(' (เลขที่ ' || st.number || ')', '')
      into v_who from public.students st where st.id = v_student;
    v_changes := coalesce(x -> 'changes', '{}'::jsonb);
    if jsonb_typeof(v_changes) <> 'object' then raise exception 'ข้อมูลคะแนนไม่ถูกต้อง' using errcode = 'P0001'; end if;
    v_att := nullif(x ->> 'attendance', '');
    if v_att is not null and v_att not in ('present', 'absent', 'makeup') then raise exception 'สถานะการสอบไม่ถูกต้อง' using errcode = 'P0001'; end if;

    select * into cur from public.exam_written_scores where exam_id = p_exam_id and student_id = v_student for update;
    v_found := found;
    if (v_found and v_base is distinct from cur.revision) or (not v_found and v_base is not null) then
      v_conflicts := v_conflicts + 1;
      v_out := v_out || jsonb_build_object('student_id', v_student, 'status', 'conflict',
        'revision', case when v_found then cur.revision end, 'scores', case when v_found then cur.scores else '{}'::jsonb end,
        'attendance', case when v_found then cur.attendance else 'present' end, 'total', case when v_found then cur.total end,
        'state', case when v_found then cur.state else 'not_graded' end, 'updated_at', case when v_found then cur.updated_at end);
      continue;
    end if;

    v_scores := case when v_found then cur.scores else '{}'::jsonb end;
    v_old_att := case when v_found then cur.attendance else 'present' end;
    v_old_total := case when v_found then cur.total end;
    v_new_att := coalesce(v_att, v_old_att);
    v_log := '[]'::jsonb;
    for k, v in select * from jsonb_each(v_changes) loop
      select y into v_item from jsonb_array_elements(g.items) y where y ->> 'key' = k;
      if v_item is null then raise exception 'ไม่พบข้อนี้ในตารางคะแนน กรุณาโหลดหน้าใหม่' using errcode = 'P0001'; end if;
      if jsonb_typeof(v) = 'null' then
        if v_scores ? k then
          v_log := v_log || jsonb_build_object('key', k, 'label', v_item ->> 'label', 'before', v_scores -> k, 'after', null);
          v_scores := v_scores - k;
        end if;
        continue;
      end if;
      v_text := case jsonb_typeof(v) when 'number' then v::text when 'string' then btrim(v #>> '{}') end;
      if v_text is null or v_text = '' then
        raise exception '%: คะแนนข้อ % ไม่ใช่ตัวเลข', v_who, v_item ->> 'label' using errcode = 'P0001';
      end if;
      if v_text ~ '^-' then
        raise exception '%: คะแนนข้อ % ติดลบไม่ได้', v_who, v_item ->> 'label' using errcode = 'P0001';
      end if;
      if v_text !~ '^[0-9]{1,4}(\.[0-9]{1,2})?$' then
        raise exception '%: คะแนนข้อ % ต้องเป็นตัวเลข ทศนิยมไม่เกิน 2 ตำแหน่ง', v_who, v_item ->> 'label' using errcode = 'P0001';
      end if;
      v_num := v_text::numeric;
      if v_num > (v_item ->> 'max')::numeric then
        raise exception '%: คะแนนข้อ % เกินคะแนนเต็ม (% คะแนน)', v_who, v_item ->> 'label',
          trim(trailing '.' from trim(trailing '0' from (v_item ->> 'max'))) using errcode = 'P0001';
      end if;
      if not (v_scores ? k) or (v_scores ->> k)::numeric <> v_num then
        v_log := v_log || jsonb_build_object('key', k, 'label', v_item ->> 'label', 'before', v_scores -> k, 'after', to_jsonb(v_num));
        v_scores := jsonb_set(v_scores, array[k], to_jsonb(v_num));
      end if;
    end loop;
    if v_new_att <> 'present' and v_scores <> '{}'::jsonb then
      raise exception '%: ล้างคะแนนของนักเรียนคนนี้ก่อน แล้วจึงบันทึกว่าขาดสอบหรือรอสอบเพิ่ม', v_who using errcode = 'P0001';
    end if;
    select * into t from public.exam_written_tally(g.items, v_scores, v_new_att);
    if t.total is not null and t.total > g.total_max then
      raise exception '%: คะแนนรวมเกินคะแนนเต็มอัตนัย', v_who using errcode = 'P0001';
    end if;

    if jsonb_array_length(v_log) = 0 and v_new_att = v_old_att then
      -- nothing changed: say so without writing a revision or a history line
      v_out := v_out || jsonb_build_object('student_id', v_student, 'status', 'unchanged',
        'revision', case when v_found then cur.revision end, 'scores', v_scores, 'attendance', v_new_att, 'total', t.total, 'state', t.state,
        'updated_at', case when v_found then cur.updated_at end);
      continue;
    end if;

    if v_found then
      update public.exam_written_scores
         set scores = v_scores, attendance = v_new_att, total = t.total, graded_count = t.graded, item_count = t.item_count, state = t.state,
             classroom_id = v_room, revision = revision + 1, updated_by = v_uid, updated_at = now()
       where id = cur.id returning * into cur;
    else
      insert into public.exam_written_scores (exam_id, student_id, classroom_id, scores, attendance, total, graded_count, item_count, state, updated_by)
      values (p_exam_id, v_student, v_room, v_scores, v_new_att, t.total, t.graded, t.item_count, t.state, v_uid)
      returning * into cur;
    end if;
    insert into public.exam_written_score_log (exam_id, student_id, action, changes, attendance_before, attendance_after, total_before, total_after, revision, actor_id)
    values (p_exam_id, v_student, 'scores', v_log, v_old_att, v_new_att, v_old_total, cur.total, cur.revision, v_uid);
    v_saved := v_saved + 1;
    v_out := v_out || jsonb_build_object('student_id', v_student, 'status', 'saved', 'revision', cur.revision, 'scores', cur.scores,
      'attendance', cur.attendance, 'total', cur.total, 'state', cur.state, 'updated_at', cur.updated_at);
  end loop;
  return jsonb_build_object('saved', v_saved, 'conflicts', v_conflicts, 'rows', v_out);
end;
$$;

-- ==================================================
-- Read-only summary for the score centre (11.8): objective + written, per student
-- ==================================================

create or replace function public.exam_score_summary(p_exam_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_obj public.exam_sections%rowtype;
  v_wri public.exam_sections%rowtype;
  v_has_obj boolean;
  v_has_wri boolean;
  v_out jsonb;
begin
  if v_uid is null then raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501'; end if;
  if not exists (select 1 from public.exam_sessions where id = p_exam_id and owner_id = v_uid) then
    raise exception 'ไม่พบรายการสอบนี้ หรือคุณไม่มีสิทธิ์' using errcode = '42501';
  end if;
  select * into v_obj from public.exam_sections where exam_id = p_exam_id and kind = 'objective' order by position limit 1;
  v_has_obj := found;
  select * into v_wri from public.exam_sections where exam_id = p_exam_id and kind = 'written' order by position limit 1;
  v_has_wri := found;

  with roster as (
    select distinct on (cs.student_id) cs.student_id, ec.classroom_id
      from public.exam_classrooms ec join public.classroom_students cs on cs.classroom_id = ec.classroom_id
     where ec.exam_id = p_exam_id
     order by cs.student_id, ec.classroom_id
  ), scans as (
    select r.resolved_student_id as student_id,
           count(*) filter (where r.review_state = 'confirmed') as confirmed,
           count(*) filter (where r.review_state = 'pending') as pending,
           max(r.reviewed_score) filter (where r.review_state = 'confirmed') as score,
           bool_or(coalesce(public.exam_scan_result_pages(coalesce(r.manual_sheet_id, r.sheet_id), r.template_version_id), 1) > 1) as multipage
      from public.exam_scan_results r
     where r.exam_id = p_exam_id and r.review_state <> 'set_aside' and r.resolved_student_id is not null
     group by r.resolved_student_id
  ), parts as (
    select ro.student_id, ro.classroom_id,
           case when not v_has_obj then 'none'
                when sc.multipage then 'unsupported'
                when coalesce(sc.confirmed, 0) = 1 then 'confirmed'
                when coalesce(sc.confirmed, 0) > 1 then 'unsupported'
                when coalesce(sc.pending, 0) > 0 then 'pending'
                else 'missing' end as obj_state,
           case when v_has_obj and not coalesce(sc.multipage, false) and coalesce(sc.confirmed, 0) = 1 then sc.score end as obj_score,
           case when not v_has_wri then 'none' else coalesce(w.state, 'not_graded') end as wri_state,
           case when v_has_wri then w.total end as wri_total,
           coalesce(w.graded_count, 0) as wri_graded
      from roster ro
      left join scans sc on sc.student_id = ro.student_id
      left join public.exam_written_scores w on w.exam_id = p_exam_id and w.student_id = ro.student_id
  )
  select jsonb_build_object(
    'objective_max', case when v_has_obj then v_obj.max_score end,
    'written_max', case when v_has_wri then v_wri.max_score end,
    'multipage', exists (select 1 from parts where obj_state = 'unsupported'),
    'students', coalesce(jsonb_agg(jsonb_build_object(
      'student_id', p.student_id, 'classroom_id', p.classroom_id,
      'objective_state', p.obj_state, 'objective', p.obj_score,
      'written_state', p.wri_state, 'written', p.wri_total, 'written_graded', p.wri_graded,
      'state', case when p.wri_state in ('absent', 'makeup') then p.wri_state
                    when p.obj_state in ('none', 'confirmed') and p.wri_state in ('none', 'complete') then 'complete'
                    else 'pending' end,
      'total', case when p.obj_state in ('none', 'confirmed') and p.wri_state in ('none', 'complete')
                    then coalesce(p.obj_score, 0) + coalesce(p.wri_total, 0) end
    ) order by p.classroom_id, p.student_id), '[]'::jsonb))
    into v_out
    from parts p;
  return v_out;
end;
$$;

-- ==================================================
-- Privileges
-- ==================================================

revoke all on function public.exam_written_tally(jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function public.exam_written_items_from_config(uuid) from public, anon, authenticated;
revoke all on function public.exam_scan_result_pages(uuid, uuid) from public, anon, authenticated;
revoke all on function public.exam_scan_multipage_guard() from public, anon, authenticated;
revoke all on function public.exam_written_score_log_is_fixed() from public, anon, authenticated;
revoke all on function public.exam_written_score_log_keep() from public, anon, authenticated;
revoke all on function public.start_exam_written_grading(uuid, uuid) from public, anon;
revoke all on function public.save_exam_written_scores(uuid, jsonb) from public, anon;
revoke all on function public.exam_score_summary(uuid) from public, anon;
grant execute on function public.start_exam_written_grading(uuid, uuid) to authenticated;
grant execute on function public.save_exam_written_scores(uuid, jsonb) to authenticated;
grant execute on function public.exam_score_summary(uuid) to authenticated;

-- results already stored: a multi-page sheet gets its flag now (the guard trigger adds it)
update public.exam_scan_results r set issues = r.issues
 where r.review_state <> 'set_aside'
   and coalesce(public.exam_scan_result_pages(coalesce(r.manual_sheet_id, r.sheet_id), r.template_version_id), 1) > 1;

commit;
