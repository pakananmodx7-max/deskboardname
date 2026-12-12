-- Smart Exam Studio — Phase 11.8: the score centre (objective + written, still private).
--
-- NOT applied to Production. Run only with the owner's approval. Requires 0047 (exams), 0050 (answer
-- keys), 0051 + 0052 (scan results and their review) and 0053 (written scores); it stops with a clear
-- message if one is missing.
--
-- ADDITIVE: two new tables and new functions. No existing table, row or function is changed.
-- Re-runnable.
--
-- What it does
--   * exam_score_center() puts, per student of the exam's rooms, the objective score of the CONFIRMED
--     scan result next to the written total the teacher typed, and says how complete each part is.
--     Students are matched by id only (exam -> exam_classrooms -> classroom_students; scans by
--     resolved_student_id; written rows by student_id), never by name or number.
--   * A total is given only when every part is complete. A partial sum is returned separately as
--     "preliminary" for the teacher, and never counts as a score.
--   * An empty part is never zero: a student without a confirmed scan, with unmarked written
--     questions, absent or waiting for a make-up exam has no total.
--   * The teacher can mark complete totals as reviewed. The review keeps a fingerprint of every
--     source it was based on (scan result, key version, written row revision, attendance, maxima).
--     When a source changes afterwards the review no longer matches and the student is "ready to
--     review" again; nothing is re-written silently. Reviews and withdrawals are written to an
--     append-only history.
--
-- What it does NOT do
--   * Nothing here writes sgs_scores, assignment_submissions or notifications, and nothing changes a
--     student's accumulated score. There is no "published" state and no student policy: students
--     read nothing. Saving to the gradebook is Phase 11.9; publishing is Phase 11.10.
--   * It never changes a scan reading, a scan review, a written score or their histories.

begin;

do $$
begin
  if to_regclass('public.exam_sessions') is null or to_regprocedure('public.owns_exam_session(uuid)') is null then
    raise exception '0054 needs 0047_smart_exam_studio.sql — run it first';
  end if;
  if to_regclass('public.exam_answer_key_versions') is null then
    raise exception '0054 needs 0050_exam_answer_keys.sql — run it first';
  end if;
  if to_regclass('public.exam_scan_review_log') is null or to_regprocedure('public.exam_scan_refresh(uuid)') is null then
    raise exception '0054 needs 0052_exam_scan_review.sql — run it first';
  end if;
  if to_regclass('public.exam_written_scores') is null or to_regprocedure('public.exam_scan_result_pages(uuid,uuid)') is null then
    raise exception '0054 needs 0053_exam_written_scores.sql — run it first';
  end if;
end $$;

-- ==================================================
-- Tables
-- ==================================================

-- one row per exam and student: the total the teacher looked at and accepted, with what it was based on
create table if not exists public.exam_score_reviews (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  classroom_id uuid not null references public.classrooms (id) on delete cascade,
  objective numeric(9, 2),
  written numeric(7, 2),
  total numeric(9, 2) not null check (total >= 0),
  max_score numeric(7, 2) not null check (max_score > 0),
  scan_result_id uuid references public.exam_scan_results (id) on delete set null,
  key_version_id uuid references public.exam_answer_key_versions (id) on delete set null,
  written_score_id uuid references public.exam_written_scores (id) on delete set null,
  written_revision integer,
  -- md5 of every source value the total was built from (see exam_score_rows)
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{32}$'),
  revision integer not null default 1 check (revision >= 1),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz not null default now(),
  -- a withdrawn review is kept (history) but no longer counts
  withdrawn_at timestamptz,
  withdrawn_by uuid references public.profiles (id) on delete set null,
  unique (exam_id, student_id),
  check (total <= max_score)
);
create index if not exists exam_score_reviews_room_idx on public.exam_score_reviews (exam_id, classroom_id);

create table if not exists public.exam_score_review_log (
  id bigint generated always as identity primary key,
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  student_id uuid references public.students (id) on delete set null,
  action text not null check (action in ('reviewed', 'withdrawn', 'exported')),
  total_before numeric(9, 2),
  total_after numeric(9, 2),
  -- what the review was based on: objective, written, scan result, key version, written revision, fingerprint
  sources jsonb,
  reason text check (reason is null or char_length(reason) <= 300),
  detail jsonb,
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists exam_score_review_log_exam_idx on public.exam_score_review_log (exam_id, id desc);
create index if not exists exam_score_review_log_student_idx on public.exam_score_review_log (exam_id, student_id, id desc);

-- the history cannot be changed or deleted; only references to a removed account or student empty
create or replace function public.exam_score_review_log_is_fixed()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    -- only the removal of the whole exam (a cascade) may take its history with it
    if pg_trigger_depth() < 2 then
      raise exception 'ประวัติการตรวจคะแนนลบไม่ได้' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if (to_jsonb(new) - 'actor_id' - 'student_id') is distinct from (to_jsonb(old) - 'actor_id' - 'student_id')
     or (new.actor_id is not null and new.actor_id is distinct from old.actor_id)
     or (new.student_id is not null and new.student_id is distinct from old.student_id) then
    raise exception 'ประวัติการตรวจคะแนนแก้ไขไม่ได้' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists exam_score_review_log_fixed on public.exam_score_review_log;
create trigger exam_score_review_log_fixed before update or delete on public.exam_score_review_log
  for each row execute function public.exam_score_review_log_is_fixed();

create or replace function public.exam_score_review_log_keep()
returns trigger
language plpgsql
as $$
begin
  raise exception 'ประวัติการตรวจคะแนนลบไม่ได้' using errcode = 'P0001';
end;
$$;
drop trigger if exists exam_score_review_log_keep on public.exam_score_review_log;
create trigger exam_score_review_log_keep before truncate on public.exam_score_review_log
  for each statement execute function public.exam_score_review_log_keep();

-- ==================================================
-- RLS: the owner reads; nobody writes directly; no student policy
-- ==================================================

alter table public.exam_score_reviews enable row level security;
alter table public.exam_score_review_log enable row level security;

revoke all on public.exam_score_reviews, public.exam_score_review_log from public, anon, authenticated;
grant select on public.exam_score_reviews, public.exam_score_review_log to authenticated;

drop policy if exists exam_score_reviews_select_owner on public.exam_score_reviews;
create policy exam_score_reviews_select_owner on public.exam_score_reviews
  for select to authenticated using (public.owns_exam_session(exam_id));
drop policy if exists exam_score_review_log_select_owner on public.exam_score_review_log;
create policy exam_score_review_log_select_owner on public.exam_score_review_log
  for select to authenticated using (public.owns_exam_session(exam_id));

-- ==================================================
-- The rows of the score centre (internal: no ownership check, not callable by signed-in users)
-- ==================================================
--
-- status (one per student):
--   EXCEPTION            something must be sorted out first (reasons[] says what): absent, makeup,
--                        absent_but_scanned, multipage, two_rooms, room_mismatch, scan_issue,
--                        set_mismatch, key_mismatch, over_max, written_outdated, sections
--   WAITING_FOR_SCAN     the exam has an objective part and no result of this student is confirmed
--                        or waiting (rejected = only set-aside results)
--   SCAN_NEEDS_REVIEW    a result of this student is still waiting for the teacher in scan review
--   WAITING_FOR_WRITTEN  the exam has a written part and nothing is marked yet
--   WRITTEN_INCOMPLETE   some written questions are marked, not all
--   READY_TO_REVIEW      every part is complete; the total can be reviewed
--   REVIEWED             the teacher reviewed this exact total and no source changed since
create or replace function public.exam_score_rows(p_exam_id uuid)
returns table (
  student_id uuid,
  classroom_id uuid,
  classroom_ids uuid[],
  obj_state text,
  obj_score numeric,
  scan_result_id uuid,
  scan_batch_id uuid,
  scan_set_label text,
  key_version_id uuid,
  key_version integer,
  scan_reviewed_at timestamptz,
  scan_pending integer,
  scan_set_aside integer,
  scan_issues text[],
  open_result_id uuid,
  open_batch_id uuid,
  wri_state text,
  wri_total numeric,
  wri_graded integer,
  wri_items integer,
  written_score_id uuid,
  written_revision integer,
  attendance text,
  status text,
  reasons text[],
  preliminary numeric,
  total numeric,
  fingerprint text,
  review_id uuid,
  reviewed_at timestamptz,
  reviewed_by uuid,
  review_total numeric,
  review_stale boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  e public.exam_sessions%rowtype;
  v_obj public.exam_sections%rowtype;
  v_wri public.exam_sections%rowtype;
  v_has_obj boolean;
  v_has_wri boolean;
  v_sections_ok boolean;
  v_grading_max numeric;
  v_has_grading boolean;
begin
  select * into e from public.exam_sessions where id = p_exam_id;
  if not found then return; end if;
  select * into v_obj from public.exam_sections s where s.exam_id = p_exam_id and s.kind = 'objective' order by s.position limit 1;
  v_has_obj := found;
  select * into v_wri from public.exam_sections s where s.exam_id = p_exam_id and s.kind = 'written' order by s.position limit 1;
  v_has_wri := found;
  -- the answer key, the scanner and the written table all use the FIRST part of each kind; an exam
  -- with two objective or two written parts cannot be totalled correctly, so it is refused here
  v_sections_ok := (select count(*) filter (where s.kind = 'objective') <= 1 and count(*) filter (where s.kind = 'written') <= 1
                      from public.exam_sections s where s.exam_id = p_exam_id);
  select g.total_max into v_grading_max from public.exam_written_gradings g where g.exam_id = p_exam_id;
  v_has_grading := found;

  return query
  with roster as (
    -- a student in two rooms of the same exam is listed ONCE (never counted twice) and flagged
    select cs.student_id as sid, array_agg(distinct ec.classroom_id order by ec.classroom_id) as rooms
      from public.exam_classrooms ec join public.classroom_students cs on cs.classroom_id = ec.classroom_id
     where ec.exam_id = p_exam_id
     group by cs.student_id
  ), scans as (
    select r.resolved_student_id as sid,
           count(*) filter (where r.review_state = 'confirmed')::integer as n_confirmed,
           count(*) filter (where r.review_state = 'pending')::integer as n_pending,
           count(*) filter (where r.review_state = 'set_aside')::integer as n_set_aside,
           bool_or(r.review_state <> 'set_aside' and ('multipage' = any (r.issues)
                   or coalesce(public.exam_scan_result_pages(coalesce(r.manual_sheet_id, r.sheet_id), r.template_version_id), 1) > 1)) as multipage
      from public.exam_scan_results r
     where r.exam_id = p_exam_id and r.resolved_student_id is not null
     group by r.resolved_student_id
  ), base as (
    select ro.sid, ro.rooms, ro.rooms[1] as room,
           sc.n_confirmed, sc.n_pending, sc.n_set_aside, coalesce(sc.multipage, false) as multipage,
           c.id as c_id, c.batch_id as c_batch, c.reviewed_score as c_score, c.resolved_set_label as c_set,
           c.resolved_key_version_id as c_key, c.resolved_classroom_id as c_room, c.reviewed_at as c_at, c.issues as c_issues,
           kv.version as kv_version, kv.set_label as kv_set, kv.section_max_score as kv_max,
           op.id as o_id, op.batch_id as o_batch,
           w.id as w_id, w.classroom_id as w_room, w.state as w_state, w.total as w_total, w.graded_count as w_graded,
           w.item_count as w_items, w.revision as w_rev, w.attendance as w_att,
           rv.id as rv_id, rv.fingerprint as rv_fp, rv.reviewed_at as rv_at, rv.reviewed_by as rv_by, rv.total as rv_total
      from roster ro
      left join scans sc on sc.sid = ro.sid
      left join lateral (
        select r.* from public.exam_scan_results r
         where r.exam_id = p_exam_id and r.resolved_student_id = ro.sid and r.review_state = 'confirmed'
         order by r.reviewed_at desc nulls last, r.id limit 1
      ) c on true
      left join public.exam_answer_key_versions kv on kv.id = c.resolved_key_version_id
      left join lateral (
        -- the result that still waits for the teacher (to link to scan review)
        select r.id, r.batch_id from public.exam_scan_results r
         where r.exam_id = p_exam_id and r.resolved_student_id = ro.sid and r.review_state = 'pending'
         order by r.created_at, r.id limit 1
      ) op on true
      left join public.exam_written_scores w on w.exam_id = p_exam_id and w.student_id = ro.sid
      left join public.exam_score_reviews rv on rv.exam_id = p_exam_id and rv.student_id = ro.sid and rv.withdrawn_at is null
  ), parts as (
    select b.*,
           case when not v_has_obj then 'none'
                when b.multipage then 'unsupported'
                when coalesce(b.n_confirmed, 0) >= 1 then 'confirmed'
                when coalesce(b.n_pending, 0) > 0 then 'pending'
                when coalesce(b.n_set_aside, 0) > 0 then 'rejected'
                else 'missing' end as o_state,
           case when not v_has_wri then 'none' else coalesce(b.w_state, 'not_graded') end as wr_state,
           case when not v_has_wri then null else coalesce(b.w_att, 'present') end as att
      from base b
  ), checked as (
    select p.*,
           array_remove(array[
             case when not v_sections_ok then 'sections' end,
             case when p.att = 'absent' then 'absent' end,
             case when p.att = 'makeup' then 'makeup' end,
             case when p.att in ('absent', 'makeup') and coalesce(p.n_confirmed, 0) > 0 then 'absent_but_scanned' end,
             case when p.o_state = 'unsupported' then 'multipage' end,
             case when cardinality(p.rooms) > 1 then 'two_rooms' end,
             case when (p.o_state = 'confirmed' and p.c_room is not null and not (p.c_room = any (p.rooms)))
                    or (p.w_id is not null and not (p.w_room = any (p.rooms))) then 'room_mismatch' end,
             case when p.o_state = 'confirmed' and cardinality(coalesce(p.c_issues, '{}')) > 0 then 'scan_issue' end,
             case when p.o_state = 'confirmed' and (
                    p.c_key is null or p.kv_set is distinct from p.c_set
                    or (cardinality(e.set_labels) > 1 and not (coalesce(p.c_set, '') = any (e.set_labels)))
                    or (cardinality(e.set_labels) <= 1 and coalesce(p.c_set, '') <> '')) then 'set_mismatch' end,
             case when p.o_state = 'confirmed' and p.kv_max is distinct from v_obj.max_score then 'key_mismatch' end,
             case when (p.o_state = 'confirmed' and (p.c_score < 0 or p.c_score > v_obj.max_score))
                    or (v_has_wri and p.w_total is not null and p.w_total > v_wri.max_score) then 'over_max' end,
             case when v_has_wri and v_has_grading and v_grading_max <> v_wri.max_score
                    and p.wr_state not in ('absent', 'makeup') then 'written_outdated' end
           ], null) as why
      from parts p
  ), decided as (
    select c.*,
           case when cardinality(c.why) > 0 then 'EXCEPTION'
                when c.o_state in ('missing', 'rejected') then 'WAITING_FOR_SCAN'
                when c.o_state = 'pending' then 'SCAN_NEEDS_REVIEW'
                when c.wr_state = 'not_graded' then 'WAITING_FOR_WRITTEN'
                when c.wr_state = 'partial' then 'WRITTEN_INCOMPLETE'
                else 'READY' end as st,
           md5(concat_ws('|',
             p_exam_id, c.sid, array_to_string(c.rooms, ','), e.max_score,
             case when v_has_obj then v_obj.max_score end, case when v_has_wri then v_wri.max_score end,
             c.o_state, c.c_id, c.c_score, c.c_key, c.c_set, c.c_at,
             c.wr_state, c.w_id, c.w_rev, c.w_total, c.att, v_grading_max)) as fp
      from checked c
  )
  select d.sid, d.room, d.rooms,
         d.o_state,
         case when d.o_state = 'confirmed' then d.c_score end,
         case when d.o_state = 'confirmed' then d.c_id end,
         case when d.o_state = 'confirmed' then d.c_batch end,
         case when d.o_state = 'confirmed' then d.c_set end,
         case when d.o_state = 'confirmed' then d.c_key end,
         case when d.o_state = 'confirmed' then d.kv_version end,
         case when d.o_state = 'confirmed' then d.c_at end,
         coalesce(d.n_pending, 0), coalesce(d.n_set_aside, 0),
         case when d.o_state = 'confirmed' then coalesce(d.c_issues, '{}') else '{}'::text[] end,
         d.o_id, d.o_batch,
         d.wr_state,
         case when v_has_wri then d.w_total end,
         coalesce(d.w_graded, 0),
         case when v_has_wri then coalesce(d.w_items, 0) else 0 end,
         d.w_id, d.w_rev, d.att,
         case when d.st = 'READY' and d.rv_id is not null and d.rv_fp = d.fp then 'REVIEWED'
              when d.st = 'READY' then 'READY_TO_REVIEW'
              else d.st end,
         d.why,
         -- preliminary (teacher only, never a score): what is already certain, when something is
         case when d.att in ('absent', 'makeup') then null
              when (d.o_state = 'confirmed' and d.c_score is not null) or (v_has_wri and d.w_total is not null)
              then coalesce(case when d.o_state = 'confirmed' then d.c_score end, 0) + coalesce(case when v_has_wri then d.w_total end, 0) end,
         -- the total exists only when every part is complete and nothing is in the way
         case when d.st = 'READY' then coalesce(case when d.o_state = 'confirmed' then d.c_score end, 0) + coalesce(case when v_has_wri then d.w_total end, 0) end,
         d.fp,
         d.rv_id, d.rv_at, d.rv_by, d.rv_total,
         d.rv_id is not null and d.rv_fp <> d.fp
    from decided d;
end;
$$;
revoke all on function public.exam_score_rows(uuid) from public, anon, authenticated;

-- ==================================================
-- What the teacher can call
-- ==================================================

create or replace function public.exam_score_owner_check(p_exam_id uuid, p_write boolean)
returns public.exam_sessions
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  e public.exam_sessions%rowtype;
begin
  if v_uid is null then raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501'; end if;
  select * into e from public.exam_sessions where id = p_exam_id and owner_id = v_uid;
  if not found then raise exception 'ไม่พบรายการสอบนี้ หรือคุณไม่มีสิทธิ์' using errcode = '42501'; end if;
  if p_write and e.status = 'archived' then
    raise exception 'รายการสอบนี้เก็บเข้าคลังแล้ว แก้ไขไม่ได้' using errcode = 'P0001';
  end if;
  return e;
end;
$$;
revoke all on function public.exam_score_owner_check(uuid, boolean) from public, anon, authenticated;

-- the whole score centre of one exam (owner only)
create or replace function public.exam_score_center(p_exam_id uuid)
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

  with sr as (
    select r.*, s.student_code, s.number, s.first_name, s.last_name, cl.name as classroom_name
      from public.exam_score_rows(p_exam_id) r
      join public.students s on s.id = r.student_id
      left join public.classrooms cl on cl.id = r.classroom_id
  ), roster as (
    select distinct cs.student_id from public.exam_classrooms ec join public.classroom_students cs on cs.classroom_id = ec.classroom_id where ec.exam_id = p_exam_id
  ), loose as (
    -- scan results that are not tied to a student of this exam (QR unreadable, or someone else)
    select r.id, r.batch_id, r.review_state, r.resolved_student_id
      from public.exam_scan_results r
     where r.exam_id = p_exam_id and r.review_state <> 'set_aside'
       and (r.resolved_student_id is null or r.resolved_student_id not in (select student_id from roster))
  )
  select jsonb_build_object(
    'exam_id', e.id,
    'title', e.title,
    'format', e.format,
    'status', e.status,
    'max_score', e.max_score,
    'set_labels', to_jsonb(e.set_labels),
    'objective_max', (select s.max_score from public.exam_sections s where s.exam_id = p_exam_id and s.kind = 'objective' order by s.position limit 1),
    'written_max', (select s.max_score from public.exam_sections s where s.exam_id = p_exam_id and s.kind = 'written' order by s.position limit 1),
    'sections_supported', (select count(*) filter (where s.kind = 'objective') <= 1 and count(*) filter (where s.kind = 'written') <= 1 from public.exam_sections s where s.exam_id = p_exam_id),
    'written_table', exists (select 1 from public.exam_written_gradings g where g.exam_id = p_exam_id),
    'unidentified', (select count(*) from loose where resolved_student_id is null),
    'outside_roster', (select count(*) from loose where resolved_student_id is not null),
    'loose_batch_id', (select batch_id from loose order by review_state = 'pending' desc, id limit 1),
    'rooms', coalesce((select jsonb_agg(jsonb_build_object('classroom_id', ec.classroom_id, 'name', cl.name) order by cl.name)
                         from public.exam_classrooms ec left join public.classrooms cl on cl.id = ec.classroom_id where ec.exam_id = p_exam_id), '[]'::jsonb),
    'students', coalesce((select jsonb_agg(jsonb_build_object(
        'student_id', r.student_id, 'student_code', r.student_code, 'number', r.number,
        'first_name', r.first_name, 'last_name', r.last_name,
        'classroom_id', r.classroom_id, 'classroom_name', r.classroom_name, 'classroom_ids', to_jsonb(r.classroom_ids),
        'objective_state', r.obj_state, 'objective', r.obj_score,
        'scan_result_id', r.scan_result_id, 'scan_batch_id', r.scan_batch_id, 'set_label', r.scan_set_label,
        'key_version_id', r.key_version_id, 'key_version', r.key_version, 'scan_reviewed_at', r.scan_reviewed_at,
        'scan_pending', r.scan_pending, 'scan_set_aside', r.scan_set_aside, 'scan_issues', to_jsonb(r.scan_issues),
        'open_result_id', r.open_result_id, 'open_batch_id', r.open_batch_id,
        'written_state', r.wri_state, 'written', r.wri_total, 'written_graded', r.wri_graded, 'written_items', r.wri_items,
        'written_score_id', r.written_score_id, 'written_revision', r.written_revision, 'attendance', r.attendance,
        'status', r.status, 'reasons', to_jsonb(r.reasons),
        'preliminary', r.preliminary, 'total', r.total, 'fingerprint', r.fingerprint,
        'review_id', r.review_id, 'reviewed_at', r.reviewed_at, 'review_total', r.review_total, 'review_stale', r.review_stale
      ) order by r.classroom_name, r.number nulls last, r.student_code, r.student_id) from sr r), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$$;

-- mark complete totals as reviewed. Each item repeats the fingerprint the teacher saw; when a source
-- changed in the meantime the item is refused as 'stale' (nothing is written for it).
-- p_items: [{ student_id, fingerprint }]
create or replace function public.review_exam_scores(p_exam_id uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  e public.exam_sessions%rowtype;
  v_max numeric;
  it record;
  v_out jsonb := '[]'::jsonb;
  v_status text;
  v_reviewed integer := 0;
  v_stale integer := 0;
  v_not_ready integer := 0;
  v_unchanged integer := 0;
  v_before numeric;
begin
  e := public.exam_score_owner_check(p_exam_id, true);
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'ไม่มีนักเรียนที่จะยืนยันคะแนน' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_items) > 2000 then raise exception 'ยืนยันได้ครั้งละไม่เกิน 2000 คน' using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) x where jsonb_typeof(x) <> 'object' or coalesce(x ->> 'fingerprint', '') !~ '^[0-9a-f]{32}$'
               or coalesce(x ->> 'student_id', '') !~ '^[0-9a-fA-F-]{36}$') then
    raise exception 'ข้อมูลที่ส่งมาไม่ถูกต้อง' using errcode = 'P0001';
  end if;
  -- one review at a time per exam: two tabs cannot both write the same student
  perform pg_advisory_xact_lock(hashtext('exam_score_reviews'), hashtext(p_exam_id::text));
  v_max := e.max_score;

  for it in
    select i.student_id as want_id, i.fingerprint as want_fp, r.*
      from (select distinct on ((x ->> 'student_id')::uuid) (x ->> 'student_id')::uuid as student_id, x ->> 'fingerprint' as fingerprint
              from jsonb_array_elements(p_items) x) i
      left join public.exam_score_rows(p_exam_id) r on r.student_id = i.student_id
  loop
    if it.student_id is null then
      v_status := 'not_found'; v_not_ready := v_not_ready + 1;
    elsif it.fingerprint <> it.want_fp then
      v_status := 'stale'; v_stale := v_stale + 1;
    elsif it.status = 'REVIEWED' then
      v_status := 'unchanged'; v_unchanged := v_unchanged + 1;
    elsif it.status <> 'READY_TO_REVIEW' or it.total is null then
      v_status := 'not_ready'; v_not_ready := v_not_ready + 1;
    else
      select rv.total into v_before from public.exam_score_reviews rv where rv.exam_id = p_exam_id and rv.student_id = it.student_id and rv.withdrawn_at is null;
      insert into public.exam_score_reviews as rv (exam_id, student_id, classroom_id, objective, written, total, max_score, scan_result_id,
          key_version_id, written_score_id, written_revision, fingerprint, reviewed_by, reviewed_at)
      values (p_exam_id, it.student_id, it.classroom_id, it.obj_score, it.wri_total, it.total, v_max, it.scan_result_id,
          it.key_version_id, it.written_score_id, it.written_revision, it.fingerprint, v_uid, now())
      on conflict (exam_id, student_id) do update
        set classroom_id = excluded.classroom_id, objective = excluded.objective, written = excluded.written, total = excluded.total,
            max_score = excluded.max_score, scan_result_id = excluded.scan_result_id, key_version_id = excluded.key_version_id,
            written_score_id = excluded.written_score_id, written_revision = excluded.written_revision, fingerprint = excluded.fingerprint,
            reviewed_by = excluded.reviewed_by, reviewed_at = excluded.reviewed_at, withdrawn_at = null, withdrawn_by = null,
            revision = rv.revision + 1;
      insert into public.exam_score_review_log (exam_id, student_id, action, total_before, total_after, sources, actor_id)
      values (p_exam_id, it.student_id, 'reviewed', v_before, it.total,
              jsonb_build_object('objective', it.obj_score, 'written', it.wri_total, 'scan_result_id', it.scan_result_id,
                'key_version', it.key_version, 'set_label', it.scan_set_label, 'written_revision', it.written_revision,
                'classroom_id', it.classroom_id, 'fingerprint', it.fingerprint), v_uid);
      v_status := 'reviewed'; v_reviewed := v_reviewed + 1;
    end if;
    v_out := v_out || jsonb_build_object('student_id', it.want_id, 'status', v_status);
  end loop;

  return jsonb_build_object('reviewed', v_reviewed, 'stale', v_stale, 'not_ready', v_not_ready, 'unchanged', v_unchanged, 'rows', v_out);
end;
$$;

-- take reviews back (the student goes back to "ready to review"); the reviews stay in the history
create or replace function public.withdraw_exam_score_reviews(p_exam_id uuid, p_student_ids uuid[], p_reason text default null)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  e public.exam_sessions%rowtype;
  v_reason text := nullif(btrim(left(coalesce(p_reason, ''), 300)), '');
  v_n integer := 0;
  rv record;
begin
  e := public.exam_score_owner_check(p_exam_id, true);
  if p_student_ids is null or cardinality(p_student_ids) = 0 then return 0; end if;
  if cardinality(p_student_ids) > 2000 then raise exception 'ยกเลิกได้ครั้งละไม่เกิน 2000 คน' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('exam_score_reviews'), hashtext(p_exam_id::text));
  for rv in
    update public.exam_score_reviews set withdrawn_at = now(), withdrawn_by = v_uid
     where exam_id = p_exam_id and student_id = any (p_student_ids) and withdrawn_at is null
    returning student_id, total, objective, written, scan_result_id, written_revision, fingerprint
  loop
    insert into public.exam_score_review_log (exam_id, student_id, action, total_before, total_after, sources, reason, actor_id)
    values (p_exam_id, rv.student_id, 'withdrawn', rv.total, null,
            jsonb_build_object('objective', rv.objective, 'written', rv.written, 'scan_result_id', rv.scan_result_id,
              'written_revision', rv.written_revision, 'fingerprint', rv.fingerprint), v_reason, v_uid);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- an export of the score centre is a disclosure of private scores: it is written to the history
create or replace function public.log_exam_score_export(p_exam_id uuid, p_rows integer, p_scope text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e public.exam_sessions%rowtype;
begin
  e := public.exam_score_owner_check(p_exam_id, false);
  insert into public.exam_score_review_log (exam_id, action, detail, actor_id)
  values (p_exam_id, 'exported', jsonb_build_object('rows', greatest(coalesce(p_rows, 0), 0), 'scope', left(coalesce(p_scope, ''), 100)), auth.uid());
end;
$$;

revoke all on function public.exam_score_review_log_is_fixed() from public, anon, authenticated;
revoke all on function public.exam_score_review_log_keep() from public, anon, authenticated;
revoke all on function public.exam_score_center(uuid) from public, anon;
revoke all on function public.review_exam_scores(uuid, jsonb) from public, anon;
revoke all on function public.withdraw_exam_score_reviews(uuid, uuid[], text) from public, anon;
revoke all on function public.log_exam_score_export(uuid, integer, text) from public, anon;
grant execute on function public.exam_score_center(uuid) to authenticated;
grant execute on function public.review_exam_scores(uuid, jsonb) to authenticated;
grant execute on function public.withdraw_exam_score_reviews(uuid, uuid[], text) to authenticated;
grant execute on function public.log_exam_score_export(uuid, integer, text) to authenticated;

commit;
