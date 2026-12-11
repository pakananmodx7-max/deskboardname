-- Smart Exam Studio — Phase 11.6: reviewing scan results.
--
-- NOT applied to Production. Run only with the owner's approval. Requires 0051 (scan results);
-- it stops with a clear message if 0051 is missing.
--
-- ADDITIVE: new columns on exam_scan_results (all nullable or defaulted), two new tables, new
-- functions, four triggers (two keep the review history from being changed or emptied; one is on
-- exam_answer_keys: when the key in force changes, the results of that set are flagged, never
-- re-marked). Existing rows keep every value they have. Three things that 0051 created are
-- tightened, never loosened:
--   * the trigger that protects the machine reading now protects the WHOLE machine record;
--   * a stored picture that a result points to can no longer be overwritten;
--   * a stored picture can only be deleted when no result still needs it.
-- Re-runnable.
--
-- What it guarantees
--   * The machine's record of a sheet (raw measurements, classified answers, QR identity, key
--     version, status, problem, preliminary score) is never changed. Everything a teacher decides
--     is stored beside it: corrected answers, manual identity, chosen set, chosen key version.
--   * Every decision is written to exam_scan_review_log (append-only: no update, no delete) with
--     the original reading, the previous value, the new value, the reason, who and when, and the
--     score before and after.
--   * The reviewed score is computed by the server with the answer key's rules. It is null while a
--     question, the identity, the set, the key or a duplicate is still unresolved.
--   * An unsure mark never becomes an answer by itself; only the teacher's explicit choice does.
--   * One student has at most one CONFIRMED result per exam and sheet page (unique index).
--   * Nothing here writes sgs_scores, assignment_submissions or notifications. No student policy.
--   * No picture is ever deleted by time. The retention setting exists but nothing acts on it.

begin;

do $$
begin
  if to_regclass('public.exam_scan_results') is null or to_regprocedure('public.exam_answer_key_mark(uuid,jsonb)') is null then
    raise exception '0052 needs 0051_exam_scans.sql — run it first';
  end if;
  if to_regclass('storage.objects') is null then
    raise exception '0052 needs Supabase Storage (storage.objects)';
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 1. Review columns (the teacher's side of a result)
-- ---------------------------------------------------------------------------------------------
alter table public.exam_scan_results
  -- 'pending' = not confirmed yet; 'confirmed' = the teacher confirmed it; 'set_aside' = kept as history, not used
  add column if not exists review_state text not null default 'pending',
  add column if not exists set_aside_reason text,
  add column if not exists reviewed_by uuid references public.profiles (id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists exception_reason text,
  -- identity given by the teacher (the QR's identity stays in student_id / classroom_id / sheet_id)
  add column if not exists manual_student_id uuid references public.students (id) on delete set null,
  add column if not exists manual_classroom_id uuid references public.classrooms (id) on delete set null,
  add column if not exists manual_sheet_id uuid references public.exam_sheets (id) on delete set null,
  add column if not exists manual_set_label text,
  add column if not exists identified_by uuid references public.profiles (id) on delete set null,
  add column if not exists identified_at timestamptz,
  -- a picture read again after the teacher said whose sheet it is: the new row points to the first one
  add column if not exists reread_of uuid references public.exam_scan_results (id) on delete set null,
  -- the key version the teacher chose to mark with (null = the version resolved when the sheet was scanned)
  add column if not exists review_key_version_id uuid references public.exam_answer_key_versions (id) on delete set null,
  -- what is in force after review (kept up to date by exam_scan_refresh)
  add column if not exists resolved_student_id uuid references public.students (id) on delete set null,
  add column if not exists resolved_classroom_id uuid references public.classrooms (id) on delete set null,
  add column if not exists resolved_set_label text,
  add column if not exists resolved_key_version_id uuid references public.exam_answer_key_versions (id) on delete set null,
  -- what still stands between this result and a confirmation
  add column if not exists issues text[] not null default '{}',
  add column if not exists open_count integer not null default 0,
  add column if not exists reviewed_score numeric(9, 2),
  add column if not exists reviewed_detail jsonb,
  -- the picture was released for deletion (the reading stays)
  add column if not exists image_removed_at timestamptz,
  add column if not exists image_removed_by uuid references public.profiles (id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'exam_scan_results_review_state_check') then
    alter table public.exam_scan_results add constraint exam_scan_results_review_state_check
      check (review_state in ('pending', 'confirmed', 'set_aside'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'exam_scan_results_manual_set_check') then
    alter table public.exam_scan_results add constraint exam_scan_results_manual_set_check
      check (manual_set_label is null or manual_set_label in ('A', 'B', 'C', 'D'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'exam_scan_results_confirmed_check') then
    alter table public.exam_scan_results add constraint exam_scan_results_confirmed_check
      check (review_state <> 'confirmed' or (reviewed_at is not null and reviewed_score is not null));
  end if;
end $$;

create index if not exists exam_scan_results_image_idx on public.exam_scan_results (image_path) where image_path is not null;
create index if not exists exam_scan_results_student_idx on public.exam_scan_results (exam_id, resolved_student_id) where resolved_student_id is not null;
-- a student cannot have two confirmed results for the same exam and sheet page
create unique index if not exists exam_scan_results_one_confirmed
  on public.exam_scan_results (exam_id, resolved_student_id, (coalesce(sheet_page, 1)))
  where review_state = 'confirmed' and resolved_student_id is not null;

-- ---------------------------------------------------------------------------------------------
-- 2. The whole machine record is fixed (0051 protected the reading; this protects the rest too)
-- ---------------------------------------------------------------------------------------------
create or replace function public.exam_scan_reading_is_fixed()
returns trigger
language plpgsql
as $$
begin
  if new.raw is distinct from old.raw or new.answers is distinct from old.answers or new.batch_id is distinct from old.batch_id
     or new.exam_id is distinct from old.exam_id or new.sheet_code is distinct from old.sheet_code
     or new.source_name is distinct from old.source_name or new.source_page is distinct from old.source_page
     or new.created_at is distinct from old.created_at or new.image_path is distinct from old.image_path
     or new.sheet_page is distinct from old.sheet_page or new.set_label is distinct from old.set_label
     or new.read_set_label is distinct from old.read_set_label or new.status is distinct from old.status
     or new.problem is distinct from old.problem or new.review_count is distinct from old.review_count
     or new.preliminary_score is distinct from old.preliminary_score or new.score_detail is distinct from old.score_detail
     -- a reference may only be emptied (by the database, when the record it points to is removed)
     or (new.sheet_id is distinct from old.sheet_id and new.sheet_id is not null)
     or (new.student_id is distinct from old.student_id and new.student_id is not null)
     or (new.classroom_id is distinct from old.classroom_id and new.classroom_id is not null)
     or (new.template_version_id is distinct from old.template_version_id and new.template_version_id is not null)
     or (new.key_version_id is distinct from old.key_version_id and new.key_version_id is not null)
     or (new.duplicate_of is distinct from old.duplicate_of and new.duplicate_of is not null)
     or (new.reread_of is distinct from old.reread_of and new.reread_of is not null)
     or (new.created_by is distinct from old.created_by and new.created_by is not null) then
    raise exception 'ผลการอ่านจากการสแกนแก้ไขไม่ได้ การแก้ไขของครูต้องบันทึกแยกต่างหาก' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Review history (append-only)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.exam_scan_review_log (
  id bigint generated always as identity primary key,
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  result_id uuid not null references public.exam_scan_results (id) on delete cascade,
  action text not null check (action in ('answer', 'identify', 'set', 'rekey', 'use', 'set_aside', 'restore', 'confirm', 'reopen', 'reread', 'image_released')),
  question_index integer check (question_index is null or question_index between 1 and 200),
  -- what the machine measured and decided (for an answer: its mark and the whole reading of the question)
  original jsonb,
  previous jsonb,
  value jsonb,
  reason text check (reason is null or char_length(reason) <= 300),
  previous_score numeric(9, 2),
  new_score numeric(9, 2),
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists exam_scan_review_log_result_idx on public.exam_scan_review_log (result_id, id);
create index if not exists exam_scan_review_log_exam_idx on public.exam_scan_review_log (exam_id, id desc);

create or replace function public.exam_scan_review_log_is_fixed()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    -- only the removal of the whole exam (a cascade) may take its history with it
    if pg_trigger_depth() < 2 then
      raise exception 'ประวัติการตรวจทานลบไม่ได้' using errcode = 'P0001';
    end if;
    return old;
  end if;
  -- the only change allowed: the actor's reference is emptied when that account is removed
  if (to_jsonb(new) - 'actor_id') is distinct from (to_jsonb(old) - 'actor_id') or new.actor_id is not null then
    raise exception 'ประวัติการตรวจทานแก้ไขไม่ได้' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists exam_scan_review_log_fixed on public.exam_scan_review_log;
create trigger exam_scan_review_log_fixed before update or delete on public.exam_scan_review_log
  for each row execute function public.exam_scan_review_log_is_fixed();

-- TRUNCATE does not fire row triggers, so the history gets its own guard. The roles the app uses have
-- no TRUNCATE privilege at all; this one stops a maintenance statement from emptying the trail by accident.
create or replace function public.exam_scan_review_log_keep()
returns trigger
language plpgsql
as $$
begin
  raise exception 'ประวัติการตรวจทานลบไม่ได้' using errcode = 'P0001';
end;
$$;
drop trigger if exists exam_scan_review_log_keep on public.exam_scan_review_log;
create trigger exam_scan_review_log_keep before truncate on public.exam_scan_review_log
  for each statement execute function public.exam_scan_review_log_keep();

alter table public.exam_scan_review_log enable row level security;
drop policy if exists "exam_scan_review_log_select_owner" on public.exam_scan_review_log;
create policy "exam_scan_review_log_select_owner" on public.exam_scan_review_log for select to authenticated
  using (public.owns_exam_session(exam_id));
revoke all on public.exam_scan_review_log from anon, authenticated;
grant select on public.exam_scan_review_log to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Retention setting — a place to record an approved policy later. NOTHING reads it to delete
--    anything: there is no timed deletion in this migration. Changing it is an administrator's
--    action in the SQL editor (no client role can read or write it).
-- ---------------------------------------------------------------------------------------------
create table if not exists public.exam_scan_retention (
  id boolean primary key default true check (id),
  keep_days integer check (keep_days is null or keep_days between 30 and 3650),
  auto_delete boolean not null default false,
  approved_by text check (approved_by is null or char_length(approved_by) <= 200),
  approved_at timestamptz,
  note text check (note is null or char_length(note) <= 1000),
  updated_at timestamptz not null default now(),
  check (not auto_delete or (keep_days is not null and approved_by is not null and approved_at is not null))
);
insert into public.exam_scan_retention (id) values (true) on conflict (id) do nothing;
alter table public.exam_scan_retention enable row level security;
revoke all on public.exam_scan_retention from anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. Marking with the teacher's corrections (internal)
--    p_corrected: question -> 1..5 (the answer), 0 (blank), -3 (not this sheet's fault: full marks
--    for the question), -4 (leave the question out of this sheet's total). A corrected question is
--    decided; an uncorrected one follows the 0051 rule (unsure marks stay open).
-- ---------------------------------------------------------------------------------------------
create or replace function public.exam_scan_mark(p_version_id uuid, p_answers jsonb, p_corrected jsonb)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v public.exam_answer_key_versions%rowtype;
  i record;
  m integer;
  c integer;
  w numeric;
  k text;
  v_earned numeric := 0;
  v_available numeric := 0;
  v_correct integer := 0;
  v_wrong integer := 0;
  v_blank integer := 0;
  v_void integer := 0;
  v_review integer[] := '{}';
  v_missing integer := 0;
  v_score numeric;
  v_outcome text;
  v_questions jsonb := '[]'::jsonb;
begin
  select * into v from public.exam_answer_key_versions where id = p_version_id;
  if not found then return null; end if;
  for i in select question_index, correct_choice, max_score, rule from public.exam_answer_key_items where version_id = p_version_id order by question_index loop
    k := i.question_index::text;
    w := case when v.score_mode = 'custom' then round(i.max_score * 100) else 1 end;
    m := case when p_answers ? k then (p_answers ->> k)::integer end;
    c := case when p_corrected ? k then (p_corrected ->> k)::integer end;
    if i.rule = 'cancelled' then
      if v.cancel_policy = 'full_marks' then v_available := v_available + w; v_earned := v_earned + w; end if;
      v_outcome := 'cancelled';
    elsif c = -3 then
      v_available := v_available + w; v_earned := v_earned + w; v_void := v_void + 1; v_outcome := 'void_full';
    elsif c = -4 then
      v_void := v_void + 1; v_outcome := 'void_drop';
    else
      v_available := v_available + w;
      if c is not null then
        if c = 0 then v_blank := v_blank + 1; v_outcome := 'blank';
        elsif c = i.correct_choice then v_correct := v_correct + 1; v_earned := v_earned + w; v_outcome := 'correct';
        else v_wrong := v_wrong + 1; v_outcome := 'wrong';
        end if;
      elsif m is null then v_missing := v_missing + 1; v_outcome := 'missing';
      elsif m < 0 or (m = 0 and v.blank_rule = 'review') then v_review := v_review || i.question_index; v_outcome := 'open';
      elsif m = 0 then v_blank := v_blank + 1; v_outcome := 'blank';
      elsif m = i.correct_choice then v_correct := v_correct + 1; v_earned := v_earned + w; v_outcome := 'correct';
      else v_wrong := v_wrong + 1; v_outcome := 'wrong';
      end if;
    end if;
    v_questions := v_questions || jsonb_build_object('q', i.question_index, 'read', m, 'corrected', c, 'key', i.correct_choice, 'outcome', v_outcome);
  end loop;
  v_score := case when v_available > 0 then round(v.section_max_score * v_earned / v_available, 2) else 0 end;
  return jsonb_build_object(
    'score', case when v_missing = 0 and cardinality(v_review) = 0 then v_score end,
    'provisional', v_score, 'correct', v_correct, 'wrong', v_wrong, 'blank', v_blank, 'void', v_void,
    'review', to_jsonb(v_review), 'missing', v_missing, 'section_max_score', v.section_max_score,
    'key_version', v.version, 'questions', v_questions);
end;
$$;
revoke all on function public.exam_scan_mark(uuid, jsonb, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 6. What is in force for a result, and what still blocks it (internal)
--    issues: unreadable, identity, reread, set, no_key, incompatible, answers, missing, student,
--            duplicate (these block a confirmation) · quality, key_outdated (need a stated reason)
-- ---------------------------------------------------------------------------------------------
create or replace function public.exam_scan_refresh_duplicates(p_exam_id uuid)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  with live as (
    select r.id, r.resolved_student_id as student, coalesce(r.sheet_page, 1) as page,
           case when s.kind = 'personalized' then s.id end as own_sheet
      from public.exam_scan_results r
      left join public.exam_sheets s on s.id = coalesce(r.manual_sheet_id, r.sheet_id)
     where r.exam_id = p_exam_id and r.review_state <> 'set_aside' and r.status <> 'unreadable'
  ), flagged as (
    select l.id,
           ((l.student is not null and count(*) over (partition by l.student, l.page) > 1)
            or (l.own_sheet is not null and count(*) over (partition by l.own_sheet, l.page) > 1)) as dup
      from live l
  )
  update public.exam_scan_results r
     set issues = case when f.dup then array_append(array_remove(r.issues, 'duplicate'), 'duplicate') else array_remove(r.issues, 'duplicate') end
    from flagged f
   where f.id = r.id and f.dup is distinct from ('duplicate' = any (r.issues));
  update public.exam_scan_results r set issues = array_remove(r.issues, 'duplicate')
   where r.exam_id = p_exam_id and 'duplicate' = any (r.issues) and (r.review_state = 'set_aside' or r.status = 'unreadable');
end;
$$;
revoke all on function public.exam_scan_refresh_duplicates(uuid) from public, anon, authenticated;

create or replace function public.exam_scan_refresh(p_id uuid)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
declare
  r public.exam_scan_results%rowtype;
  e public.exam_sessions%rowtype;
  s public.exam_sheets%rowtype;
  t public.exam_sheet_template_versions%rowtype;
  k public.exam_answer_key_versions%rowtype;
  v_issues text[] := '{}';
  v_student uuid;
  v_room uuid;
  v_label text;
  v_key uuid;
  v_active uuid;
  v_detail jsonb;
  v_open integer := 0;
  v_score numeric;
begin
  select * into r from public.exam_scan_results where id = p_id;
  if not found then return; end if;
  select * into e from public.exam_sessions where id = r.exam_id;
  select * into s from public.exam_sheets where id = coalesce(r.manual_sheet_id, r.sheet_id);
  v_student := coalesce(r.manual_student_id, r.student_id);
  v_room := coalesce(r.manual_classroom_id, r.classroom_id);

  if r.status = 'unreadable' then
    if r.problem in ('no_qr', 'bad_qr') then
      v_issues := array[case when r.manual_sheet_id is null then 'identity' else 'reread' end];
    else
      v_issues := array['unreadable'];
    end if;
  else
    -- which paper set: the teacher's choice, else the printed set (unless the bubbled set contradicts it), else the bubbled set
    if cardinality(e.set_labels) > 1 then
      if r.manual_set_label is not null then v_label := r.manual_set_label;
      elsif s.set_label is not null then
        if r.read_set_label is null or r.read_set_label = s.set_label then v_label := s.set_label; end if;
      else v_label := r.read_set_label;
      end if;
      if v_label is null or not (v_label = any (e.set_labels)) then v_label := null; v_issues := array_append(v_issues, 'set'); end if;
    else
      v_label := '';
    end if;

    -- which key version: never picked here — only the one stored at scan time or chosen by the teacher
    if v_label is not null then
      select * into k from public.exam_answer_key_versions
       where id = coalesce(r.review_key_version_id, r.key_version_id) and exam_id = r.exam_id and set_label = v_label;
      if not found then
        v_issues := array_append(v_issues, 'no_key');
      else
        select * into t from public.exam_sheet_template_versions where id = coalesce(s.template_version_id, r.template_version_id);
        if t.id is null or k.question_count <> t.question_count or k.choice_count <> t.choice_count then
          v_issues := array_append(v_issues, 'incompatible');
        else
          v_key := k.id;
          v_detail := public.exam_scan_mark(k.id, r.answers, coalesce(r.corrected, '{}'::jsonb));
          v_open := jsonb_array_length(v_detail -> 'review');
          v_score := (v_detail ->> 'score')::numeric;
          if v_open > 0 then v_issues := array_append(v_issues, 'answers'); end if;
          if (v_detail ->> 'missing')::integer > 0 then v_issues := array_append(v_issues, 'missing'); end if;
          select active_version_id into v_active from public.exam_answer_keys where exam_id = r.exam_id and set_label = v_label;
          if v_active is distinct from k.id then v_issues := array_append(v_issues, 'key_outdated'); end if;
        end if;
      end if;
    end if;
    if v_student is null then v_issues := array_append(v_issues, 'student'); end if;
    if r.problem = 'quality' then v_issues := array_append(v_issues, 'quality'); end if;
  end if;
  if r.review_state = 'set_aside' then v_issues := '{}'; end if;

  update public.exam_scan_results
     set resolved_student_id = v_student, resolved_classroom_id = v_room, resolved_set_label = v_label,
         resolved_key_version_id = v_key, issues = v_issues, open_count = v_open,
         reviewed_score = case when review_state = 'confirmed' and v_score is null then reviewed_score else v_score end,
         reviewed_detail = v_detail
   where id = p_id;
  perform public.exam_scan_refresh_duplicates(r.exam_id);
end;
$$;
revoke all on function public.exam_scan_refresh(uuid) from public, anon, authenticated;

create or replace function public.exam_scan_result_inserted()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.exam_scan_refresh(new.id);
  return null;
end;
$$;
revoke all on function public.exam_scan_result_inserted() from public, anon, authenticated;
drop trigger if exists exam_scan_results_review_init on public.exam_scan_results;
create trigger exam_scan_results_review_init after insert on public.exam_scan_results
  for each row execute function public.exam_scan_result_inserted();

-- the caller's own result, with the exam locked for the length of the transaction (internal)
create or replace function public.exam_scan_owned_result(p_id uuid, p_write boolean)
returns public.exam_scan_results
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  r public.exam_scan_results%rowtype;
  v_status text;
begin
  if v_uid is null then raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501'; end if;
  select x.* into r from public.exam_scan_results x join public.exam_sessions e on e.id = x.exam_id
   where x.id = p_id and e.owner_id = v_uid;
  if not found then raise exception 'ไม่พบผลสแกนนี้ หรือคุณไม่มีสิทธิ์' using errcode = '42501'; end if;
  select status into v_status from public.exam_sessions where id = r.exam_id;
  if p_write then
    if v_status = 'archived' then raise exception 'รายการสอบนี้เก็บเข้าคลังแล้ว แก้ไขผลตรวจไม่ได้' using errcode = 'P0001'; end if;
    perform pg_advisory_xact_lock(hashtext('exam_scan_review'), hashtext(r.exam_id::text));
    select * into r from public.exam_scan_results where id = p_id;
  end if;
  return r;
end;
$$;
revoke all on function public.exam_scan_owned_result(uuid, boolean) from public, anon, authenticated;

create or replace function public.exam_scan_reason(p_reason text)
returns text
language plpgsql
immutable
as $$
declare
  v text := left(nullif(btrim(coalesce(p_reason, '')), ''), 300);
begin
  if v is null or char_length(v) < 3 then raise exception 'ต้องระบุเหตุผล (อย่างน้อย 3 ตัวอักษร)' using errcode = 'P0001'; end if;
  return v;
end;
$$;
revoke all on function public.exam_scan_reason(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 7. Correcting answers. p_changes: { "12": 3, "15": 0, "20": -3, "7": null }  (null = take the
--    correction back). p_apply = false only shows the score before and after.
-- ---------------------------------------------------------------------------------------------
create or replace function public.correct_exam_scan_answers(p_result_id uuid, p_changes jsonb, p_reason text default null, p_apply boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  r public.exam_scan_results%rowtype;
  t public.exam_sheet_template_versions%rowtype;
  k public.exam_answer_key_versions%rowtype;
  c record;
  v_new jsonb;
  v_q integer;
  v_val integer;
  v_m integer;
  v_prev jsonb;
  v_changed integer[] := '{}';
  v_after jsonb;
  v_reason text;
begin
  r := public.exam_scan_owned_result(p_result_id, coalesce(p_apply, true));
  if r.review_state = 'confirmed' then raise exception 'กระดาษใบนี้ยืนยันแล้ว ต้องเปิดตรวจทานใหม่ก่อนจึงจะแก้ได้' using errcode = 'P0001'; end if;
  if r.review_state = 'set_aside' then raise exception 'ผลสแกนนี้ไม่ได้ใช้งาน นำกลับมาใช้ก่อนจึงจะแก้ได้' using errcode = 'P0001'; end if;
  if r.status = 'unreadable' then raise exception 'กระดาษใบนี้อ่านไม่ได้ จึงไม่มีคำตอบให้แก้' using errcode = 'P0001'; end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or (select count(*) from jsonb_object_keys(p_changes)) not between 1 and 200 then
    raise exception 'รายการแก้ไขไม่ถูกต้อง' using errcode = 'P0001';
  end if;
  select tv.* into t from public.exam_sheets s join public.exam_sheet_template_versions tv on tv.id = s.template_version_id
   where s.id = coalesce(r.manual_sheet_id, r.sheet_id);
  if not found then raise exception 'ไม่พบแม่แบบของกระดาษใบนี้' using errcode = 'P0001'; end if;
  if r.resolved_key_version_id is not null then
    select * into k from public.exam_answer_key_versions where id = r.resolved_key_version_id;
  end if;

  v_new := coalesce(r.corrected, '{}'::jsonb);
  for c in select key, value from jsonb_each(p_changes) loop
    if c.key !~ '^[0-9]{1,3}$' then raise exception 'เลขข้อไม่ถูกต้อง' using errcode = 'P0001'; end if;
    v_q := c.key::integer;
    if v_q < 1 or v_q > t.question_count then raise exception 'ไม่มีข้อ % ในกระดาษใบนี้', v_q using errcode = 'P0001'; end if;
    if jsonb_typeof(c.value) = 'null' then v_val := null;
    elsif jsonb_typeof(c.value) = 'number' and (c.value #>> '{}') ~ '^-?[0-9]{1,2}$' then v_val := (c.value #>> '{}')::integer;
    else raise exception 'คำตอบที่แก้ไขไม่ถูกต้อง' using errcode = 'P0001';
    end if;
    if v_val is not null and not (v_val between 0 and t.choice_count or v_val in (-3, -4)) then
      raise exception 'คำตอบที่เลือกไม่อยู่ในตัวเลือกของกระดาษใบนี้' using errcode = 'P0001';
    end if;
    -- leaving a question out follows the answer key's rule for cancelled questions when it has one;
    -- when it has none, the teacher's explicit choice (-3 or -4) is the rule for this sheet
    if v_val = -3 and k.cancel_policy = 'drop' then
      raise exception 'เฉลยชุดนี้กำหนดให้ตัดข้อที่ยกเลิกออกจากคะแนนเต็ม จึงให้คะแนนเต็มข้อนี้ไม่ได้' using errcode = 'P0001';
    end if;
    if v_val = -4 and k.cancel_policy = 'full_marks' then
      raise exception 'เฉลยชุดนี้กำหนดให้คะแนนเต็มแก่ข้อที่ยกเลิก จึงตัดข้อนี้ออกจากคะแนนเต็มไม่ได้' using errcode = 'P0001';
    end if;
    v_m := case when r.answers ? c.key then (r.answers ->> c.key)::integer end;
    -- the same answer the machine read clearly: there is nothing to correct
    if v_val is not null and v_m between 1 and 5 and v_val = v_m then v_val := null; end if;
    v_prev := v_new -> c.key;
    if (v_prev is null and v_val is null) or (v_prev is not null and v_val is not null and (v_prev #>> '{}')::integer = v_val) then continue; end if;
    v_new := case when v_val is null then v_new - c.key else v_new || jsonb_build_object(c.key, v_val) end;
    v_changed := v_changed || v_q;
  end loop;

  if k.id is not null then v_after := public.exam_scan_mark(k.id, r.answers, v_new); end if;
  if not coalesce(p_apply, true) or cardinality(v_changed) = 0 then
    return jsonb_build_object('applied', false, 'changed', to_jsonb(v_changed), 'previous_score', r.reviewed_score,
      'new_score', v_after -> 'score', 'summary', v_after - 'questions');
  end if;

  v_reason := public.exam_scan_reason(p_reason);
  update public.exam_scan_results set corrected = nullif(v_new, '{}'::jsonb) where id = r.id;
  insert into public.exam_scan_review_log (exam_id, result_id, action, question_index, original, previous, value, reason, previous_score, new_score, actor_id)
  select r.exam_id, r.id, 'answer', q.q,
         jsonb_build_object('mark', r.answers -> q.q::text,
           'reading', (select x from jsonb_array_elements(case when jsonb_typeof(r.raw -> 'questions') = 'array' then r.raw -> 'questions' else '[]'::jsonb end) x where (x ->> 'q')::integer = q.q limit 1)),
         r.corrected -> q.q::text, v_new -> q.q::text, v_reason, r.reviewed_score, (v_after ->> 'score')::numeric, v_uid
    from unnest(v_changed) as q (q);
  perform public.exam_scan_refresh(r.id);
  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (r.exam_id, v_uid, 'scan_answers_corrected', jsonb_build_object('result_id', r.id, 'questions', to_jsonb(v_changed),
    'previous_score', r.reviewed_score, 'new_score', v_after -> 'score', 'reason', v_reason));
  return jsonb_build_object('applied', true, 'changed', to_jsonb(v_changed), 'previous_score', r.reviewed_score,
    'new_score', v_after -> 'score', 'summary', v_after - 'questions');
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. Saying whose sheet it is (generic sheet, unreadable QR, or a sheet used by another student)
--    Returns { status: 'ok' | 'conflict', … }. On a conflict nothing is written: the teacher must
--    choose (p_on_conflict = 'replace' sets the other result(s) of that student aside).
-- ---------------------------------------------------------------------------------------------
create or replace function public.identify_exam_scan_result(
  p_result_id uuid, p_student_id uuid, p_classroom_id uuid, p_sheet_id uuid default null,
  p_reason text default null, p_on_conflict text default 'stop')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  r public.exam_scan_results%rowtype;
  s public.exam_sheets%rowtype;
  v_sheet uuid;
  v_reason text := left(nullif(btrim(coalesce(p_reason, '')), ''), 300);
  v_conflicts jsonb;
  x record;
  n integer;
begin
  r := public.exam_scan_owned_result(p_result_id, true);
  if r.review_state <> 'pending' then raise exception 'ระบุตัวนักเรียนได้เฉพาะผลที่ยังไม่ยืนยันและยังใช้งานอยู่' using errcode = 'P0001'; end if;
  if p_student_id is null or p_classroom_id is null then raise exception 'ต้องเลือกนักเรียนและห้องเรียนให้ชัดเจน' using errcode = 'P0001'; end if;
  if not exists (
    select 1 from public.exam_classrooms ec join public.classroom_students cs on cs.classroom_id = ec.classroom_id
     where ec.exam_id = r.exam_id and ec.classroom_id = p_classroom_id and cs.student_id = p_student_id) then
    raise exception 'นักเรียนคนนี้ไม่ได้อยู่ในห้องเรียนที่รายการสอบนี้กำหนด' using errcode = 'P0001';
  end if;

  if r.status = 'unreadable' then
    if r.problem not in ('no_qr', 'bad_qr') then
      raise exception 'กระดาษใบนี้อ่านไม่ได้ ระบุตัวด้วยมือไม่ได้ ให้สแกนกระดาษใบนี้ใหม่' using errcode = 'P0001';
    end if;
    if r.image_path is null or r.image_removed_at is not null then
      raise exception 'ไม่มีภาพของกระดาษใบนี้เก็บไว้ จึงอ่านคำตอบใหม่ไม่ได้ ให้สแกนกระดาษใบนี้ใหม่' using errcode = 'P0001';
    end if;
    if p_sheet_id is not null then
      select * into s from public.exam_sheets where id = p_sheet_id and exam_id = r.exam_id and status = 'active'
         and (kind = 'generic' or student_id = p_student_id);
      if not found then raise exception 'กระดาษคำตอบที่เลือกไม่ใช่ของรายการสอบนี้หรือของนักเรียนคนนี้' using errcode = 'P0001'; end if;
    else
      select * into s from public.exam_sheets where exam_id = r.exam_id and status = 'active' and kind = 'personalized' and student_id = p_student_id;
      if not found then
        select count(*) into n from public.exam_sheets where exam_id = r.exam_id and status = 'active' and kind = 'generic';
        if n <> 1 then
          return jsonb_build_object('status', 'choose_sheet', 'sheets', coalesce((
            select jsonb_agg(jsonb_build_object('sheet_id', g.id, 'template_version_id', g.template_version_id) order by g.issued_at)
              from public.exam_sheets g where g.exam_id = r.exam_id and g.status = 'active' and g.kind = 'generic'), '[]'::jsonb));
        end if;
        select * into s from public.exam_sheets where exam_id = r.exam_id and status = 'active' and kind = 'generic';
      end if;
    end if;
    v_sheet := s.id;
  elsif r.student_id is not null and r.student_id <> p_student_id and v_reason is null then
    raise exception 'กระดาษใบนี้พิมพ์ชื่อนักเรียนอีกคนหนึ่ง ต้องระบุเหตุผลที่เปลี่ยน' using errcode = 'P0001';
  end if;

  -- the same student may not hold two results in use: stop and let the teacher choose
  select jsonb_agg(jsonb_build_object('id', o.id, 'batch_id', o.batch_id, 'source_name', o.source_name, 'source_page', o.source_page,
           'review_state', o.review_state, 'reviewed_score', o.reviewed_score, 'created_at', o.created_at) order by o.created_at)
    into v_conflicts
    from public.exam_scan_results o
   where o.exam_id = r.exam_id and o.id <> r.id and o.review_state <> 'set_aside' and o.status <> 'unreadable'
     and o.resolved_student_id = p_student_id and coalesce(o.sheet_page, 1) = coalesce(r.sheet_page, 1);
  if v_conflicts is not null then
    if coalesce(p_on_conflict, 'stop') <> 'replace' then
      return jsonb_build_object('status', 'conflict', 'existing', v_conflicts);
    end if;
    if v_reason is null then raise exception 'ต้องระบุเหตุผลที่ใช้กระดาษใบนี้แทนผลเดิมของนักเรียนคนนี้' using errcode = 'P0001'; end if;
    for x in select o.* from public.exam_scan_results o
              where o.exam_id = r.exam_id and o.id <> r.id and o.review_state <> 'set_aside' and o.status <> 'unreadable'
                and o.resolved_student_id = p_student_id and coalesce(o.sheet_page, 1) = coalesce(r.sheet_page, 1) loop
      update public.exam_scan_results set review_state = 'set_aside', set_aside_reason = 'เลือกใช้ผลสแกนอีกใบของนักเรียนคนเดียวกัน', reviewed_by = null, reviewed_at = null where id = x.id;
      insert into public.exam_scan_review_log (exam_id, result_id, action, previous, value, reason, previous_score, actor_id)
      values (r.exam_id, x.id, 'set_aside', jsonb_build_object('review_state', x.review_state), jsonb_build_object('in_favour_of', r.id), v_reason, x.reviewed_score, v_uid);
      perform public.exam_scan_refresh(x.id);
    end loop;
  end if;

  update public.exam_scan_results
     set manual_student_id = case when r.student_id = p_student_id then null else p_student_id end,
         manual_classroom_id = case when r.student_id = p_student_id then null else p_classroom_id end,
         manual_sheet_id = coalesce(v_sheet, manual_sheet_id), identified_by = v_uid, identified_at = now()
   where id = r.id;
  insert into public.exam_scan_review_log (exam_id, result_id, action, original, previous, value, reason, actor_id)
  values (r.exam_id, r.id, 'identify',
    jsonb_build_object('student_id', r.student_id, 'classroom_id', r.classroom_id, 'sheet_id', r.sheet_id, 'problem', r.problem),
    jsonb_build_object('student_id', r.manual_student_id, 'classroom_id', r.manual_classroom_id, 'sheet_id', r.manual_sheet_id),
    jsonb_build_object('student_id', p_student_id, 'classroom_id', p_classroom_id, 'sheet_id', v_sheet), v_reason, v_uid);
  perform public.exam_scan_refresh(r.id);
  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (r.exam_id, v_uid, 'scan_student_identified', jsonb_build_object('result_id', r.id, 'student_id', p_student_id, 'classroom_id', p_classroom_id,
    'sheet_id', v_sheet, 'replaced', coalesce(jsonb_array_length(v_conflicts), 0), 'reason', v_reason));
  return jsonb_build_object('status', 'ok', 'needs_reread', v_sheet is not null, 'sheet_id', v_sheet,
    'template_version_id', s.template_version_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. A picture read again with the template of the sheet the teacher named (QR unreadable).
--    The first result stays as history (set aside); the new reading is a new, fixed record.
--    p_read: { raw, answers, read_set?, quality? (boolean) }
-- ---------------------------------------------------------------------------------------------
create or replace function public.save_exam_scan_reread(p_result_id uuid, p_read jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  r public.exam_scan_results%rowtype;
  s public.exam_sheets%rowtype;
  v_raw jsonb := p_read -> 'raw';
  v_answers jsonb := coalesce(p_read -> 'answers', '{}'::jsonb);
  v_read_set text := upper(nullif(btrim(p_read ->> 'read_set'), ''));
  v_problem text := case when coalesce((p_read ->> 'quality')::boolean, false) then 'quality' end;
  v_key jsonb;
  v_marked jsonb;
  v_key_version uuid;
  v_set text;
  v_review integer := 0;
  v_score numeric;
  v_status text;
  v_id uuid;
  k text;
  n integer;
begin
  r := public.exam_scan_owned_result(p_result_id, true);
  if r.review_state <> 'pending' or r.problem not in ('no_qr', 'bad_qr') or r.manual_sheet_id is null then
    raise exception 'อ่านภาพใหม่ได้เฉพาะกระดาษที่อ่าน QR ไม่ได้และครูระบุตัวนักเรียนแล้ว' using errcode = 'P0001';
  end if;
  if r.image_path is null or r.image_removed_at is not null then raise exception 'ไม่มีภาพของกระดาษใบนี้เก็บไว้' using errcode = 'P0001'; end if;
  select * into s from public.exam_sheets where id = r.manual_sheet_id and exam_id = r.exam_id and status = 'active';
  if not found then raise exception 'กระดาษคำตอบที่ระบุไว้ใช้ไม่ได้แล้ว ให้ระบุตัวนักเรียนใหม่' using errcode = 'P0001'; end if;
  -- without a QR the page number of a multi-page sheet is unknown, and it is not guessed
  if (select jsonb_array_length(tv.geometry::jsonb -> 'pages') from public.exam_sheet_template_versions tv where tv.id = s.template_version_id) > 1 then
    raise exception 'กระดาษคำตอบแบบหลายหน้าที่อ่าน QR ไม่ได้ ระบบไม่เดาเลขหน้า ให้สแกนกระดาษใบนี้ใหม่' using errcode = 'P0001';
  end if;
  if v_raw is null or jsonb_typeof(v_raw) <> 'object' or pg_column_size(v_raw) > 400000 then raise exception 'ข้อมูลการอ่านไม่ถูกต้อง' using errcode = 'P0001'; end if;
  if jsonb_typeof(v_answers) <> 'object' or (select count(*) from jsonb_object_keys(v_answers)) not between 1 and 400 then raise exception 'คำตอบที่อ่านได้ไม่ถูกต้อง' using errcode = 'P0001'; end if;
  for k in select jsonb_object_keys(v_answers) loop
    if k !~ '^[0-9]{1,3}$' or jsonb_typeof(v_answers -> k) <> 'number' then raise exception 'คำตอบที่อ่านได้ไม่ถูกต้อง' using errcode = 'P0001'; end if;
    n := (v_answers ->> k)::integer;
    if n < -2 or n > 5 then raise exception 'คำตอบที่อ่านได้ไม่ถูกต้อง' using errcode = 'P0001'; end if;
  end loop;
  if v_read_set is not null and v_read_set not in ('A', 'B', 'C', 'D') then v_read_set := null; end if;

  v_key := public.resolve_exam_sheet_answer_key(s.code, v_read_set);
  v_set := v_key ->> 'set_label';
  if v_key ->> 'status' <> 'ok' then
    v_problem := v_key ->> 'status';
  else
    v_key_version := (v_key ->> 'key_version_id')::uuid;
    v_marked := public.exam_answer_key_mark(v_key_version, v_answers);
  end if;
  select count(*) into v_review from jsonb_each_text(v_answers) a where a.value::integer < 0;
  if v_marked is not null then
    v_review := jsonb_array_length(v_marked -> 'review');
    v_score := (v_marked ->> 'score')::numeric;
  end if;
  v_status := case when v_problem is not null or v_review > 0 or (v_marked is not null and (v_marked ->> 'missing')::integer > 0) then 'needs_review' else 'read' end;

  -- the first result becomes history before the new one is counted
  update public.exam_scan_results set review_state = 'set_aside', set_aside_reason = 'อ่านภาพใหม่หลังครูระบุตัวนักเรียน' where id = r.id;
  insert into public.exam_scan_results (
    batch_id, exam_id, source_name, source_page, image_path, sheet_id, sheet_code, sheet_page, student_id, classroom_id,
    set_label, read_set_label, template_version_id, key_version_id, status, problem, raw, answers,
    review_count, preliminary_score, score_detail, created_by,
    reread_of, manual_student_id, manual_classroom_id, identified_by, identified_at)
  values (
    r.batch_id, r.exam_id, r.source_name, r.source_page, r.image_path, s.id, s.code, 1, s.student_id, s.classroom_id,
    v_set, v_read_set, s.template_version_id, v_key_version, v_status, v_problem, v_raw || jsonb_build_object('reread_of', r.id), v_answers,
    v_review, v_score, v_marked, v_uid,
    r.id, case when s.student_id = r.manual_student_id then null else r.manual_student_id end,
    case when s.student_id = r.manual_student_id then null else r.manual_classroom_id end, r.identified_by, r.identified_at)
  returning id into v_id;
  perform public.exam_scan_refresh(r.id);
  insert into public.exam_scan_review_log (exam_id, result_id, action, value, actor_id)
  values (r.exam_id, r.id, 'reread', jsonb_build_object('new_result_id', v_id), v_uid),
         (r.exam_id, v_id, 'reread', jsonb_build_object('reread_of', r.id, 'sheet_id', s.id), v_uid);
  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (r.exam_id, v_uid, 'scan_sheet_reread', jsonb_build_object('result_id', r.id, 'new_result_id', v_id, 'sheet_id', s.id));
  return jsonb_build_object('id', v_id, 'status', v_status, 'problem', v_problem);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 10. Paper set chosen by the teacher (set not bubbled, or bubbled against the printed set)
-- ---------------------------------------------------------------------------------------------
create or replace function public.set_exam_scan_result_set(p_result_id uuid, p_set_label text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  r public.exam_scan_results%rowtype;
  e public.exam_sessions%rowtype;
  v_label text := upper(nullif(btrim(coalesce(p_set_label, '')), ''));
  v_reason text;
  v_version uuid;
  v_new numeric;
begin
  r := public.exam_scan_owned_result(p_result_id, true);
  if r.review_state <> 'pending' or r.status = 'unreadable' then raise exception 'เลือกชุดข้อสอบได้เฉพาะผลที่อ่านได้และยังไม่ยืนยัน' using errcode = 'P0001'; end if;
  select * into e from public.exam_sessions where id = r.exam_id;
  if cardinality(e.set_labels) <= 1 then raise exception 'รายการสอบนี้มีชุดเดียว' using errcode = 'P0001'; end if;
  if v_label is null or not (v_label = any (e.set_labels)) then raise exception 'ชุดข้อสอบนี้ไม่มีในรายการสอบ' using errcode = 'P0001'; end if;
  v_reason := public.exam_scan_reason(p_reason);
  -- the key in force for that set, taken now because the teacher asked for it
  select active_version_id into v_version from public.exam_answer_keys where exam_id = r.exam_id and set_label = v_label;
  update public.exam_scan_results set manual_set_label = v_label, review_key_version_id = v_version where id = r.id;
  perform public.exam_scan_refresh(r.id);
  select reviewed_score into v_new from public.exam_scan_results where id = r.id;
  insert into public.exam_scan_review_log (exam_id, result_id, action, original, previous, value, reason, previous_score, new_score, actor_id)
  values (r.exam_id, r.id, 'set', jsonb_build_object('printed', r.set_label, 'bubbled', r.read_set_label),
    jsonb_build_object('set', r.resolved_set_label, 'key_version_id', r.resolved_key_version_id),
    jsonb_build_object('set', v_label, 'key_version_id', v_version), v_reason, r.reviewed_score, v_new, v_uid);
  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (r.exam_id, v_uid, 'scan_set_chosen', jsonb_build_object('result_id', r.id, 'set', v_label, 'key_version_id', v_version, 'reason', v_reason));
  return jsonb_build_object('set', v_label, 'key_version_id', v_version, 'previous_score', r.reviewed_score, 'new_score', v_new);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 11. Marking with the key version in force now (a key published or corrected after the scan).
--     Never automatic: p_apply = false only shows what would change. Confirmed results are skipped.
-- ---------------------------------------------------------------------------------------------
create or replace function public.rekey_exam_scan_results(p_result_ids uuid[], p_apply boolean default false, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  r public.exam_scan_results%rowtype;
  t public.exam_sheet_template_versions%rowtype;
  k public.exam_answer_key_versions%rowtype;
  v_reason text;
  v_id uuid;
  v_active uuid;
  v_after jsonb;
  v_new numeric;
  v_items jsonb := '[]'::jsonb;
  v_changed integer := 0;
  v_exam uuid;
begin
  if p_result_ids is null or cardinality(p_result_ids) not between 1 and 600 then raise exception 'เลือกผลสแกน 1–600 รายการ' using errcode = 'P0001'; end if;
  if coalesce(p_apply, false) then v_reason := public.exam_scan_reason(p_reason); end if;
  foreach v_id in array p_result_ids loop
    r := public.exam_scan_owned_result(v_id, coalesce(p_apply, false));
    v_exam := r.exam_id;
    if r.review_state <> 'pending' then
      v_items := v_items || jsonb_build_object('id', r.id, 'status', r.review_state); continue;
    end if;
    if r.status = 'unreadable' or r.resolved_set_label is null then
      v_items := v_items || jsonb_build_object('id', r.id, 'status', 'not_ready'); continue;
    end if;
    select active_version_id into v_active from public.exam_answer_keys where exam_id = r.exam_id and set_label = r.resolved_set_label;
    if v_active is null then v_items := v_items || jsonb_build_object('id', r.id, 'status', 'no_key'); continue; end if;
    if v_active = r.resolved_key_version_id then v_items := v_items || jsonb_build_object('id', r.id, 'status', 'current'); continue; end if;
    select * into k from public.exam_answer_key_versions where id = v_active;
    select tv.* into t from public.exam_sheets s join public.exam_sheet_template_versions tv on tv.id = s.template_version_id
     where s.id = coalesce(r.manual_sheet_id, r.sheet_id);
    if t.id is null or k.question_count <> t.question_count or k.choice_count <> t.choice_count then
      v_items := v_items || jsonb_build_object('id', r.id, 'status', 'incompatible'); continue;
    end if;
    v_after := public.exam_scan_mark(k.id, r.answers, coalesce(r.corrected, '{}'::jsonb));
    v_new := (v_after ->> 'score')::numeric;
    v_items := v_items || jsonb_build_object('id', r.id, 'status', 'change', 'previous_score', r.reviewed_score, 'new_score', v_new,
      'open', jsonb_array_length(v_after -> 'review'), 'to_version', k.version);
    v_changed := v_changed + 1;
    if coalesce(p_apply, false) then
      update public.exam_scan_results set review_key_version_id = k.id where id = r.id;
      perform public.exam_scan_refresh(r.id);
      insert into public.exam_scan_review_log (exam_id, result_id, action, original, previous, value, reason, previous_score, new_score, actor_id)
      values (r.exam_id, r.id, 'rekey', jsonb_build_object('key_version_id', r.key_version_id),
        jsonb_build_object('key_version_id', r.resolved_key_version_id), jsonb_build_object('key_version_id', k.id, 'version', k.version),
        v_reason, r.reviewed_score, v_new, v_uid);
    end if;
  end loop;
  if coalesce(p_apply, false) and v_changed > 0 then
    insert into public.exam_audit_log (exam_id, actor_id, action, detail)
    values (v_exam, v_uid, 'scan_results_rekeyed', jsonb_build_object('results', v_changed, 'reason', v_reason));
  end if;
  return jsonb_build_object('applied', coalesce(p_apply, false), 'changed', v_changed, 'items', v_items);
end;
$$;

-- When the key in force for a paper set changes (published or switched after the scan), the
-- results of that set are looked at again so that they SAY the key they were marked with is no
-- longer the one in force (issue key_outdated) — or that a key now exists. The key used for a
-- result is not changed here: that stays the teacher's decision (rekey_exam_scan_results).
create or replace function public.exam_scan_key_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if tg_op = 'UPDATE' and new.active_version_id is not distinct from old.active_version_id then return null; end if;
  for v_id in
    select r.id from public.exam_scan_results r
     where r.exam_id = new.exam_id and r.status <> 'unreadable' and r.review_state <> 'set_aside'
       and coalesce(r.resolved_set_label, new.set_label) = new.set_label
  loop
    perform public.exam_scan_refresh(v_id);
  end loop;
  return null;
end;
$$;
revoke all on function public.exam_scan_key_changed() from public, anon, authenticated;
drop trigger if exists exam_answer_keys_scan_refresh on public.exam_answer_keys;
create trigger exam_answer_keys_scan_refresh after insert or update of active_version_id on public.exam_answer_keys
  for each row execute function public.exam_scan_key_changed();

-- ---------------------------------------------------------------------------------------------
-- 12. Duplicates: keep every scan, use one. Setting a result aside, bringing it back.
-- ---------------------------------------------------------------------------------------------
create or replace function public.use_exam_scan_result(p_result_id uuid, p_reason text)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  r public.exam_scan_results%rowtype;
  s public.exam_sheets%rowtype;
  x record;
  v_reason text;
  n integer := 0;
begin
  r := public.exam_scan_owned_result(p_result_id, true);
  if r.status = 'unreadable' then raise exception 'กระดาษใบนี้อ่านไม่ได้ เลือกใช้ไม่ได้' using errcode = 'P0001'; end if;
  if r.review_state = 'confirmed' then raise exception 'ผลนี้ยืนยันแล้วและใช้งานอยู่' using errcode = 'P0001'; end if;
  v_reason := public.exam_scan_reason(p_reason);
  select * into s from public.exam_sheets where id = coalesce(r.manual_sheet_id, r.sheet_id);
  for x in select o.* from public.exam_scan_results o
            left join public.exam_sheets os on os.id = coalesce(o.manual_sheet_id, o.sheet_id)
            where o.exam_id = r.exam_id and o.id <> r.id and o.review_state <> 'set_aside' and o.status <> 'unreadable'
              and coalesce(o.sheet_page, 1) = coalesce(r.sheet_page, 1)
              and ((r.resolved_student_id is not null and o.resolved_student_id = r.resolved_student_id)
                   or (s.kind = 'personalized' and os.id = s.id)) loop
    update public.exam_scan_results set review_state = 'set_aside', set_aside_reason = 'เลือกใช้ผลสแกนอีกใบ', reviewed_by = null, reviewed_at = null where id = x.id;
    insert into public.exam_scan_review_log (exam_id, result_id, action, previous, value, reason, previous_score, actor_id)
    values (r.exam_id, x.id, 'set_aside', jsonb_build_object('review_state', x.review_state), jsonb_build_object('in_favour_of', r.id), v_reason, x.reviewed_score, v_uid);
    perform public.exam_scan_refresh(x.id);
    n := n + 1;
  end loop;
  if r.review_state = 'set_aside' then
    update public.exam_scan_results set review_state = 'pending', set_aside_reason = null where id = r.id;
  end if;
  insert into public.exam_scan_review_log (exam_id, result_id, action, previous, value, reason, actor_id)
  values (r.exam_id, r.id, 'use', jsonb_build_object('review_state', r.review_state), jsonb_build_object('set_aside', n), v_reason, v_uid);
  perform public.exam_scan_refresh(r.id);
  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (r.exam_id, v_uid, 'scan_duplicate_resolved', jsonb_build_object('result_id', r.id, 'set_aside', n, 'reason', v_reason));
  return n;
end;
$$;

create or replace function public.set_aside_exam_scan_results(p_result_ids uuid[], p_reason text)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  r public.exam_scan_results%rowtype;
  v_reason text := public.exam_scan_reason(p_reason);
  v_id uuid;
  v_exam uuid;
  n integer := 0;
begin
  if p_result_ids is null or cardinality(p_result_ids) not between 1 and 600 then raise exception 'เลือกผลสแกน 1–600 รายการ' using errcode = 'P0001'; end if;
  foreach v_id in array p_result_ids loop
    r := public.exam_scan_owned_result(v_id, true);
    v_exam := r.exam_id;
    if r.review_state = 'confirmed' then raise exception 'มีผลที่ยืนยันแล้วอยู่ในรายการ ต้องเปิดตรวจทานใหม่ก่อน' using errcode = 'P0001'; end if;
    if r.review_state = 'set_aside' then continue; end if;
    update public.exam_scan_results set review_state = 'set_aside', set_aside_reason = v_reason where id = r.id;
    insert into public.exam_scan_review_log (exam_id, result_id, action, previous, reason, previous_score, actor_id)
    values (r.exam_id, r.id, 'set_aside', jsonb_build_object('review_state', r.review_state, 'issues', to_jsonb(r.issues)), v_reason, r.reviewed_score, v_uid);
    perform public.exam_scan_refresh(r.id);
    n := n + 1;
  end loop;
  if n > 0 then
    insert into public.exam_audit_log (exam_id, actor_id, action, detail)
    values (v_exam, v_uid, 'scan_results_set_aside', jsonb_build_object('results', n, 'reason', v_reason));
  end if;
  return n;
end;
$$;

create or replace function public.restore_exam_scan_result(p_result_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  r public.exam_scan_results%rowtype;
begin
  r := public.exam_scan_owned_result(p_result_id, true);
  if r.review_state <> 'set_aside' then return; end if;
  if exists (select 1 from public.exam_scan_results n where n.reread_of = r.id and n.review_state <> 'set_aside') then
    raise exception 'ผลนี้ถูกแทนด้วยผลที่อ่านภาพใหม่แล้ว นำกลับมาใช้ไม่ได้' using errcode = 'P0001';
  end if;
  update public.exam_scan_results
     set review_state = 'pending', set_aside_reason = null,
         -- a picture that was released but is still stored is kept again
         image_removed_at = case when image_removed_at is not null and exists (
           select 1 from storage.objects o where o.bucket_id = 'exam-scans' and o.name = exam_scan_results.image_path) then null else image_removed_at end,
         image_removed_by = case when image_removed_at is not null and exists (
           select 1 from storage.objects o where o.bucket_id = 'exam-scans' and o.name = exam_scan_results.image_path) then null else image_removed_by end
   where id = r.id;
  insert into public.exam_scan_review_log (exam_id, result_id, action, previous, actor_id)
  values (r.exam_id, r.id, 'restore', jsonb_build_object('review_state', 'set_aside', 'reason', r.set_aside_reason), v_uid);
  perform public.exam_scan_refresh(r.id);
  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (r.exam_id, v_uid, 'scan_result_restored', jsonb_build_object('result_id', r.id));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 13. Confirming, confirming every clean sheet of a batch, reopening
-- ---------------------------------------------------------------------------------------------
create or replace function public.confirm_exam_scan_result(p_result_id uuid, p_exception_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  r public.exam_scan_results%rowtype;
  v_blocking text[];
  v_soft text[];
  v_reason text := left(nullif(btrim(coalesce(p_exception_reason, '')), ''), 300);
begin
  r := public.exam_scan_owned_result(p_result_id, true);
  if r.review_state = 'confirmed' then return jsonb_build_object('status', 'confirmed', 'score', r.reviewed_score); end if;
  if r.review_state = 'set_aside' then raise exception 'ผลสแกนนี้ไม่ได้ใช้งาน ยืนยันไม่ได้' using errcode = 'P0001'; end if;
  perform public.exam_scan_refresh(r.id);
  select * into r from public.exam_scan_results where id = p_result_id;
  select coalesce(array_agg(i), '{}') into v_blocking from unnest(r.issues) i where i not in ('quality', 'key_outdated');
  select coalesce(array_agg(i), '{}') into v_soft from unnest(r.issues) i where i in ('quality', 'key_outdated');
  if cardinality(v_blocking) > 0 or r.reviewed_score is null then
    raise exception 'ยังยืนยันกระดาษใบนี้ไม่ได้ ต้องจัดการปัญหาที่ค้างอยู่ก่อน' using errcode = 'P0001', detail = array_to_string(v_blocking, ',');
  end if;
  if cardinality(v_soft) > 0 and (v_reason is null or char_length(v_reason) < 3) then
    raise exception 'กระดาษใบนี้มีข้อสังเกต ต้องระบุเหตุผลที่ยอมรับก่อนยืนยัน' using errcode = 'P0001', detail = array_to_string(v_soft, ',');
  end if;
  begin
    update public.exam_scan_results set review_state = 'confirmed', reviewed_by = v_uid, reviewed_at = now(),
           exception_reason = case when cardinality(v_soft) > 0 then v_reason end where id = r.id;
  exception when unique_violation then
    raise exception 'นักเรียนคนนี้มีผลที่ยืนยันแล้วอีกใบหนึ่ง เลือกก่อนว่าจะใช้ผลใด' using errcode = 'P0001';
  end;
  insert into public.exam_scan_review_log (exam_id, result_id, action, value, reason, new_score, actor_id)
  values (r.exam_id, r.id, 'confirm', jsonb_build_object('accepted', to_jsonb(v_soft), 'student_id', r.resolved_student_id, 'key_version_id', r.resolved_key_version_id),
    case when cardinality(v_soft) > 0 then v_reason end, r.reviewed_score, v_uid);
  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (r.exam_id, v_uid, 'scan_result_confirmed', jsonb_build_object('result_id', r.id, 'score', r.reviewed_score, 'accepted', to_jsonb(v_soft), 'reason', case when cardinality(v_soft) > 0 then v_reason end));
  return jsonb_build_object('status', 'confirmed', 'score', r.reviewed_score);
end;
$$;

create or replace function public.confirm_exam_scan_batch(p_batch_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_exam public.exam_sessions%rowtype;
  x record;
  n integer := 0;
begin
  if v_uid is null then raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501'; end if;
  select e.* into v_exam from public.exam_scan_batches b join public.exam_sessions e on e.id = b.exam_id where b.id = p_batch_id and e.owner_id = v_uid;
  if not found then raise exception 'ไม่พบชุดสแกนนี้ หรือคุณไม่มีสิทธิ์' using errcode = '42501'; end if;
  if v_exam.status = 'archived' then raise exception 'รายการสอบนี้เก็บเข้าคลังแล้ว แก้ไขผลตรวจไม่ได้' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('exam_scan_review'), hashtext(v_exam.id::text));
  -- only sheets with nothing left to decide: no open question, no remark, a known student, a score
  for x in select r.* from public.exam_scan_results r
            where r.batch_id = p_batch_id and r.review_state = 'pending' and r.issues = '{}' and r.reviewed_score is not null
              and r.resolved_student_id is not null order by r.created_at loop
    begin
      update public.exam_scan_results set review_state = 'confirmed', reviewed_by = v_uid, reviewed_at = now() where id = x.id;
    exception when unique_violation then continue;
    end;
    insert into public.exam_scan_review_log (exam_id, result_id, action, value, new_score, actor_id)
    values (x.exam_id, x.id, 'confirm', jsonb_build_object('bulk', true, 'student_id', x.resolved_student_id, 'key_version_id', x.resolved_key_version_id), x.reviewed_score, v_uid);
    n := n + 1;
  end loop;
  if n > 0 then
    insert into public.exam_audit_log (exam_id, actor_id, action, detail)
    values (v_exam.id, v_uid, 'scan_results_confirmed', jsonb_build_object('batch_id', p_batch_id, 'results', n));
  end if;
  return n;
end;
$$;

create or replace function public.reopen_exam_scan_result(p_result_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  r public.exam_scan_results%rowtype;
  v_reason text;
begin
  r := public.exam_scan_owned_result(p_result_id, true);
  if r.review_state <> 'confirmed' then return; end if;
  v_reason := public.exam_scan_reason(p_reason);
  update public.exam_scan_results set review_state = 'pending', reviewed_by = null, reviewed_at = null, exception_reason = null where id = r.id;
  insert into public.exam_scan_review_log (exam_id, result_id, action, previous, reason, previous_score, actor_id)
  values (r.exam_id, r.id, 'reopen', jsonb_build_object('reviewed_by', r.reviewed_by, 'reviewed_at', r.reviewed_at, 'exception_reason', r.exception_reason), v_reason, r.reviewed_score, v_uid);
  perform public.exam_scan_refresh(r.id);
  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (r.exam_id, v_uid, 'scan_result_reopened', jsonb_build_object('result_id', r.id, 'reason', v_reason));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 14. Stored pictures: how much is kept, and releasing the ones no result needs.
--     A picture is needed while any result that points to it is in use (pending or confirmed).
--     Pictures of results set aside (unused duplicates, discarded pages) and files that no result
--     points to may be removed. Nothing is removed by time.
-- ---------------------------------------------------------------------------------------------
create or replace function public.exam_scan_image_is_free(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select not exists (select 1 from public.exam_scan_results r where r.image_path = p_name and r.image_removed_at is null);
$$;
revoke all on function public.exam_scan_image_is_free(text) from public, anon;
grant execute on function public.exam_scan_image_is_free(text) to authenticated;

create or replace function public.exam_scan_storage_summary(p_exam_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_out jsonb;
begin
  if v_uid is null then raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501'; end if;
  if not exists (select 1 from public.exam_sessions where id = p_exam_id and owner_id = v_uid) then
    raise exception 'ไม่พบรายการสอบนี้ หรือคุณไม่มีสิทธิ์' using errcode = '42501';
  end if;
  with files as (
    select o.name, coalesce((o.metadata ->> 'size')::bigint, 0) as bytes
      from storage.objects o
     where o.bucket_id = 'exam-scans' and o.name like v_uid::text || '/' || p_exam_id::text || '/%'
  ), refs as (
    select f.name, f.bytes, count(r.id) as refs,
           count(r.id) filter (where r.review_state <> 'set_aside') as live,
           count(r.id) filter (where r.image_removed_at is null) as kept
      from files f left join public.exam_scan_results r on r.image_path = f.name
     group by f.name, f.bytes
  )
  select jsonb_build_object(
    'files', count(*), 'bytes', coalesce(sum(bytes), 0),
    'in_use', jsonb_build_object('files', count(*) filter (where live > 0), 'bytes', coalesce(sum(bytes) filter (where live > 0), 0)),
    'not_needed', jsonb_build_object('files', count(*) filter (where refs > 0 and live = 0 and kept > 0), 'bytes', coalesce(sum(bytes) filter (where refs > 0 and live = 0 and kept > 0), 0)),
    'released', jsonb_build_object('files', count(*) filter (where refs > 0 and live = 0 and kept = 0), 'bytes', coalesce(sum(bytes) filter (where refs > 0 and live = 0 and kept = 0), 0)),
    'unattached', jsonb_build_object('files', count(*) filter (where refs = 0), 'bytes', coalesce(sum(bytes) filter (where refs = 0), 0)))
    into v_out from refs;
  return v_out || jsonb_build_object(
    'missing', (select count(*) from public.exam_scan_results r where r.exam_id = p_exam_id and r.image_path is not null and r.image_removed_at is null
                 and not exists (select 1 from storage.objects o where o.bucket_id = 'exam-scans' and o.name = r.image_path)),
    'retention', (select jsonb_build_object('keep_days', keep_days, 'auto_delete', auto_delete, 'approved_at', approved_at) from public.exam_scan_retention where id));
end;
$$;

-- Marks the pictures of results set aside as released and returns every path that may be deleted
-- now (released pictures and files no result points to). The files themselves are removed through
-- the Storage API by the owner; the storage policy below refuses anything else.
create or replace function public.release_exam_scan_images(p_exam_id uuid, p_reason text default null, p_release boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_status text;
  v_reason text;
  v_released integer := 0;
  v_paths jsonb;
begin
  if v_uid is null then raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501'; end if;
  select status into v_status from public.exam_sessions where id = p_exam_id and owner_id = v_uid;
  if not found then raise exception 'ไม่พบรายการสอบนี้ หรือคุณไม่มีสิทธิ์' using errcode = '42501'; end if;
  if coalesce(p_release, true) then
    v_reason := public.exam_scan_reason(p_reason);
    perform pg_advisory_xact_lock(hashtext('exam_scan_review'), hashtext(p_exam_id::text));
    with done as (
      update public.exam_scan_results r set image_removed_at = now(), image_removed_by = v_uid
       where r.exam_id = p_exam_id and r.review_state = 'set_aside' and r.image_path is not null and r.image_removed_at is null
         and not exists (select 1 from public.exam_scan_results x where x.image_path = r.image_path and x.review_state <> 'set_aside')
      returning r.id, r.exam_id, r.image_path
    ), logged as (
      insert into public.exam_scan_review_log (exam_id, result_id, action, value, reason, actor_id)
      select d.exam_id, d.id, 'image_released', jsonb_build_object('image_path', d.image_path), v_reason, v_uid from done d
      returning 1
    )
    select count(*) into v_released from logged;
    if v_released > 0 then
      insert into public.exam_audit_log (exam_id, actor_id, action, detail)
      values (p_exam_id, v_uid, 'scan_images_released', jsonb_build_object('results', v_released, 'reason', v_reason));
    end if;
  end if;
  select coalesce(jsonb_agg(o.name order by o.name), '[]'::jsonb) into v_paths
    from storage.objects o
   where o.bucket_id = 'exam-scans' and o.name like v_uid::text || '/' || p_exam_id::text || '/%'
     and public.exam_scan_image_is_free(o.name);
  return jsonb_build_object('released', v_released, 'paths', v_paths);
end;
$$;

-- A picture a result points to cannot be overwritten, and cannot be deleted until it is released.
drop policy if exists "exam_scans_update_owner" on storage.objects;
create policy "exam_scans_update_owner" on storage.objects for update to authenticated
  using (bucket_id = 'exam-scans' and (storage.foldername(name))[1] = auth.uid()::text and public.exam_scan_image_is_free(name))
  with check (bucket_id = 'exam-scans' and (storage.foldername(name))[1] = auth.uid()::text
    and public.exam_scan_folder_is_mine((storage.foldername(name))[2]) and public.exam_scan_image_is_free(name));
drop policy if exists "exam_scans_delete_owner" on storage.objects;
create policy "exam_scans_delete_owner" on storage.objects for delete to authenticated
  using (bucket_id = 'exam-scans' and (storage.foldername(name))[1] = auth.uid()::text and public.exam_scan_image_is_free(name));

-- ---------------------------------------------------------------------------------------------
-- 15. Privileges, and the review state of results that already exist
-- ---------------------------------------------------------------------------------------------
revoke all on function public.correct_exam_scan_answers(uuid, jsonb, text, boolean) from public, anon;
revoke all on function public.identify_exam_scan_result(uuid, uuid, uuid, uuid, text, text) from public, anon;
revoke all on function public.save_exam_scan_reread(uuid, jsonb) from public, anon;
revoke all on function public.set_exam_scan_result_set(uuid, text, text) from public, anon;
revoke all on function public.rekey_exam_scan_results(uuid[], boolean, text) from public, anon;
revoke all on function public.use_exam_scan_result(uuid, text) from public, anon;
revoke all on function public.set_aside_exam_scan_results(uuid[], text) from public, anon;
revoke all on function public.restore_exam_scan_result(uuid) from public, anon;
revoke all on function public.confirm_exam_scan_result(uuid, text) from public, anon;
revoke all on function public.confirm_exam_scan_batch(uuid) from public, anon;
revoke all on function public.reopen_exam_scan_result(uuid, text) from public, anon;
revoke all on function public.exam_scan_storage_summary(uuid) from public, anon;
revoke all on function public.release_exam_scan_images(uuid, text, boolean) from public, anon;
grant execute on function public.correct_exam_scan_answers(uuid, jsonb, text, boolean) to authenticated;
grant execute on function public.identify_exam_scan_result(uuid, uuid, uuid, uuid, text, text) to authenticated;
grant execute on function public.save_exam_scan_reread(uuid, jsonb) to authenticated;
grant execute on function public.set_exam_scan_result_set(uuid, text, text) to authenticated;
grant execute on function public.rekey_exam_scan_results(uuid[], boolean, text) to authenticated;
grant execute on function public.use_exam_scan_result(uuid, text) to authenticated;
grant execute on function public.set_aside_exam_scan_results(uuid[], text) to authenticated;
grant execute on function public.restore_exam_scan_result(uuid) to authenticated;
grant execute on function public.confirm_exam_scan_result(uuid, text) to authenticated;
grant execute on function public.confirm_exam_scan_batch(uuid) to authenticated;
grant execute on function public.reopen_exam_scan_result(uuid, text) to authenticated;
grant execute on function public.exam_scan_storage_summary(uuid) to authenticated;
grant execute on function public.release_exam_scan_images(uuid, text, boolean) to authenticated;

do $$
declare
  x record;
begin
  for x in select id from public.exam_scan_results order by created_at loop
    perform public.exam_scan_refresh(x.id);
  end loop;
end $$;

commit;
