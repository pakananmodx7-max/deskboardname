-- Smart Exam Studio (Phase 11.1): exam sessions, their sections, the rooms that sit the exam and
-- the gradebook column each room's score will go to.
--
-- NOT applied to Production. Run only with the owner's approval
-- (docs/smart-exam-studio/ARCHITECTURE.md). Number 0046 is taken by the attendance un-mark
-- migration on its own branch, which is why this file is 0047; the two do not depend on each other.
-- Requires 0002 (subjects, subject_classrooms), 0023 (sgs_score_columns) and 0043 (teaches_subject).
--
-- Purely ADDITIVE: four new tables, three functions. No existing table, row, policy, function or
-- constraint is changed.
--
-- Model
--   profiles (owner) ─< exam_sessions >── subjects
--                         ├─< exam_sections        (objective / written parts and their marks)
--                         ├─< exam_classrooms >── classrooms, sgs_score_columns (destination)
--                         └─< exam_audit_log       (who changed what)
--
-- Security model
--   * An exam belongs to one teacher (owner_id) and one subject that teacher teaches.
--   * RLS gives the owner SELECT only. There is NO insert/update/delete policy, and the
--     authenticated role has no write privilege: every write goes through save_exam_session() or
--     set_exam_session_status(), which check ownership and validate the whole exam in one
--     transaction (marks of the parts add up to the exam total, rooms belong to the subject,
--     a destination column belongs to that same subject and room).
--   * Students, signed-out visitors and other teachers have no policy at all: they read nothing.
--     Nothing in this migration is student-readable. Score publication comes in a later migration
--     and will be its own explicit, teacher-triggered step.
--   * Nothing here writes to sgs_scores, assignment_submissions or notifications.
--   * Exams are archived, not deleted (no delete path).
--   * Re-runnable: one transaction; if-not-exists / or-replace; policies dropped-if-exists first.

begin;

do $$
begin
  if to_regclass('public.subject_classrooms') is null then
    raise exception '0047 needs 0002_subjects_topics.sql (public.subject_classrooms) — run it first';
  end if;
  if to_regclass('public.sgs_score_columns') is null then
    raise exception '0047 needs 0023_sgs_score_workspace.sql (public.sgs_score_columns) — run it first';
  end if;
  if to_regprocedure('public.teaches_subject(uuid)') is null then
    raise exception '0047 needs 0043_learning_content.sql (public.teaches_subject) — run it first';
  end if;
end $$;

-- ==================================================
-- Tables
-- ==================================================

create table if not exists public.exam_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  subject_id uuid not null references public.subjects (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  exam_type text not null check (exam_type in ('midterm', 'final', 'quiz', 'other')),
  format text not null check (format in ('objective', 'written', 'mixed')),
  academic_year text check (academic_year is null or char_length(academic_year) <= 10),
  semester text check (semester is null or char_length(semester) <= 10),
  exam_date date,
  max_score numeric(7,2) not null check (max_score > 0 and max_score <= 1000),
  -- paper sets (ชุดข้อสอบ): empty = a single set
  set_labels text[] not null default '{}'
    check (cardinality(set_labels) <= 4 and set_labels <@ array['A','B','C','D']),
  status text not null default 'draft' check (status in ('draft', 'ready', 'archived')),
  note text check (note is null or char_length(note) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists exam_sessions_owner_idx on public.exam_sessions (owner_id, created_at desc);
create index if not exists exam_sessions_subject_idx on public.exam_sessions (subject_id);

create table if not exists public.exam_sections (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  kind text not null check (kind in ('objective', 'written')),
  position integer not null check (position between 1 and 20),
  title text check (title is null or char_length(title) <= 200),
  question_count integer not null check (question_count between 1 and 200),
  max_score numeric(7,2) not null check (max_score > 0 and max_score <= 1000),
  -- objective parts only
  choice_count integer check (choice_count is null or choice_count between 2 and 5),
  choice_style text check (choice_style is null or choice_style in ('thai', 'latin')),
  -- marks per question, in order; null = every question carries max_score / question_count
  question_scores numeric(7,2)[],
  created_at timestamptz not null default now(),
  unique (exam_id, position),
  check ((kind = 'objective') = (choice_count is not null and choice_style is not null)),
  check (question_scores is null or cardinality(question_scores) = question_count)
);

create table if not exists public.exam_classrooms (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  classroom_id uuid not null references public.classrooms (id) on delete cascade,
  -- gradebook column this room's total will be saved to (chosen now or later); never written here
  sgs_column_id uuid references public.sgs_score_columns (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (exam_id, classroom_id)
);
create index if not exists exam_classrooms_classroom_idx on public.exam_classrooms (classroom_id);
create index if not exists exam_classrooms_column_idx on public.exam_classrooms (sgs_column_id);

create table if not exists public.exam_audit_log (
  id bigint generated always as identity primary key,
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null check (char_length(action) between 1 and 60),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists exam_audit_log_exam_idx on public.exam_audit_log (exam_id, created_at desc);

-- ==================================================
-- RLS: the owner reads; nobody writes directly
-- ==================================================

alter table public.exam_sessions enable row level security;
alter table public.exam_sections enable row level security;
alter table public.exam_classrooms enable row level security;
alter table public.exam_audit_log enable row level security;

revoke all on public.exam_sessions, public.exam_sections, public.exam_classrooms, public.exam_audit_log from public, anon, authenticated;
grant select on public.exam_sessions, public.exam_sections, public.exam_classrooms, public.exam_audit_log to authenticated;

create or replace function public.owns_exam_session(p_exam_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.exam_sessions e where e.id = p_exam_id and e.owner_id = auth.uid())
$$;
revoke all on function public.owns_exam_session(uuid) from public, anon;
grant execute on function public.owns_exam_session(uuid) to authenticated;

drop policy if exists exam_sessions_select_owner on public.exam_sessions;
create policy exam_sessions_select_owner on public.exam_sessions
  for select to authenticated using (owner_id = auth.uid());

drop policy if exists exam_sections_select_owner on public.exam_sections;
create policy exam_sections_select_owner on public.exam_sections
  for select to authenticated using (public.owns_exam_session(exam_id));

drop policy if exists exam_classrooms_select_owner on public.exam_classrooms;
create policy exam_classrooms_select_owner on public.exam_classrooms
  for select to authenticated using (public.owns_exam_session(exam_id));

drop policy if exists exam_audit_log_select_owner on public.exam_audit_log;
create policy exam_audit_log_select_owner on public.exam_audit_log
  for select to authenticated using (public.owns_exam_session(exam_id));

-- ==================================================
-- save_exam_session: create or update one exam, all-or-nothing
-- ==================================================
-- p_exam: { id?, subject_id, title, exam_type, format, academic_year?, semester?, exam_date?,
--           max_score, set_labels?: text[], note?,
--           sections: [{ kind, title?, question_count, max_score, choice_count?, choice_style?,
--                        question_scores?: number[] }],
--           classrooms: [{ classroom_id, sgs_column_id? }] }
-- Returns the exam id. Raises a Thai message when a rule is broken; nothing is saved then.

create or replace function public.save_exam_session(p_exam jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid := nullif(p_exam->>'id', '')::uuid;
  v_subject uuid := (p_exam->>'subject_id')::uuid;
  v_format text := p_exam->>'format';
  v_max numeric := (p_exam->>'max_score')::numeric;
  v_sets text[] := coalesce((select array_agg(x order by x) from (select distinct jsonb_array_elements_text(coalesce(p_exam->'set_labels', '[]'::jsonb)) as x) s), '{}');
  v_sections jsonb := coalesce(p_exam->'sections', '[]'::jsonb);
  v_rooms jsonb := coalesce(p_exam->'classrooms', '[]'::jsonb);
  v_existing public.exam_sessions;
  v_sec jsonb;
  v_room jsonb;
  v_pos integer := 0;
  v_sum numeric := 0;
  v_objective integer := 0;
  v_written integer := 0;
  v_scores numeric[];
  v_room_id uuid;
  v_col_id uuid;
  v_is_new boolean := false;
begin
  if v_uid is null then raise exception 'กรุณาเข้าสู่ระบบ' using errcode = '42501'; end if;
  if v_subject is null or not public.teaches_subject(v_subject) then
    raise exception 'ไม่มีสิทธิ์สร้างรายการสอบในรายวิชานี้' using errcode = '42501';
  end if;

  if v_id is not null then
    select * into v_existing from public.exam_sessions where id = v_id for update;
    if not found or v_existing.owner_id <> v_uid then
      raise exception 'ไม่พบรายการสอบนี้' using errcode = '42501';
    end if;
    if v_existing.status = 'archived' then
      raise exception 'รายการสอบนี้ถูกเก็บถาวรแล้ว นำกลับมาใช้ก่อนจึงจะแก้ไขได้' using errcode = 'P0001';
    end if;
  end if;

  if jsonb_typeof(v_sections) <> 'array' or jsonb_array_length(v_sections) = 0 then
    raise exception 'ต้องมีส่วนของข้อสอบอย่างน้อย 1 ส่วน' using errcode = 'P0001';
  end if;
  if jsonb_array_length(v_sections) > 20 then raise exception 'ส่วนของข้อสอบมากเกินไป' using errcode = 'P0001'; end if;
  if jsonb_typeof(v_rooms) <> 'array' or jsonb_array_length(v_rooms) = 0 then
    raise exception 'เลือกห้องเรียนอย่างน้อย 1 ห้อง' using errcode = 'P0001';
  end if;

  -- validate the parts before anything is written
  for v_sec in select * from jsonb_array_elements(v_sections) loop
    if v_sec->>'kind' = 'objective' then v_objective := v_objective + 1;
    elsif v_sec->>'kind' = 'written' then v_written := v_written + 1;
    else raise exception 'ประเภทส่วนของข้อสอบไม่ถูกต้อง' using errcode = 'P0001'; end if;
    v_sum := v_sum + (v_sec->>'max_score')::numeric;
    if v_sec ? 'question_scores' and jsonb_typeof(v_sec->'question_scores') = 'array' then
      select array_agg(x::numeric order by ord) into v_scores from jsonb_array_elements_text(v_sec->'question_scores') with ordinality as t(x, ord);
      if exists (select 1 from unnest(v_scores) s where s < 0) then
        raise exception 'คะแนนรายข้อต้องไม่ติดลบ' using errcode = 'P0001';
      end if;
      if (select sum(s) from unnest(v_scores) s) <> (v_sec->>'max_score')::numeric then
        raise exception 'คะแนนรายข้อรวมกันไม่เท่ากับคะแนนเต็มของส่วนนั้น' using errcode = 'P0001';
      end if;
    end if;
  end loop;
  if v_format = 'objective' and (v_objective = 0 or v_written > 0) then
    raise exception 'รูปแบบ "ปรนัยอย่างเดียว" ต้องมีเฉพาะส่วนปรนัย' using errcode = 'P0001';
  elsif v_format = 'written' and (v_written = 0 or v_objective > 0) then
    raise exception 'รูปแบบ "อัตนัยอย่างเดียว" ต้องมีเฉพาะส่วนอัตนัย' using errcode = 'P0001';
  elsif v_format = 'mixed' and (v_objective = 0 or v_written = 0) then
    raise exception 'รูปแบบ "ปรนัยและอัตนัย" ต้องมีทั้งสองส่วน' using errcode = 'P0001';
  end if;
  if v_sum <> v_max then
    raise exception 'คะแนนของทุกส่วนรวมกันได้ % แต่คะแนนเต็มของรายการสอบคือ %', trim_scale(v_sum), trim_scale(v_max) using errcode = 'P0001';
  end if;

  if v_id is null then
    v_is_new := true;
    insert into public.exam_sessions (owner_id, subject_id, title, exam_type, format, academic_year, semester, exam_date, max_score, set_labels, note)
    values (v_uid, v_subject, btrim(p_exam->>'title'), p_exam->>'exam_type', v_format,
            nullif(btrim(p_exam->>'academic_year'), ''), nullif(btrim(p_exam->>'semester'), ''),
            nullif(p_exam->>'exam_date', '')::date, v_max, v_sets, nullif(btrim(p_exam->>'note'), ''))
    returning id into v_id;
  else
    update public.exam_sessions
       set subject_id = v_subject, title = btrim(p_exam->>'title'), exam_type = p_exam->>'exam_type', format = v_format,
           academic_year = nullif(btrim(p_exam->>'academic_year'), ''), semester = nullif(btrim(p_exam->>'semester'), ''),
           exam_date = nullif(p_exam->>'exam_date', '')::date, max_score = v_max, set_labels = v_sets,
           note = nullif(btrim(p_exam->>'note'), ''), updated_at = now()
     where id = v_id;
    delete from public.exam_sections where exam_id = v_id;
  end if;

  for v_sec in select * from jsonb_array_elements(v_sections) loop
    v_pos := v_pos + 1;
    v_scores := null;
    if v_sec ? 'question_scores' and jsonb_typeof(v_sec->'question_scores') = 'array' then
      select array_agg(x::numeric order by ord) into v_scores from jsonb_array_elements_text(v_sec->'question_scores') with ordinality as t(x, ord);
    end if;
    insert into public.exam_sections (exam_id, kind, position, title, question_count, max_score, choice_count, choice_style, question_scores)
    values (v_id, v_sec->>'kind', v_pos, nullif(btrim(v_sec->>'title'), ''), (v_sec->>'question_count')::integer, (v_sec->>'max_score')::numeric,
            case when v_sec->>'kind' = 'objective' then coalesce((v_sec->>'choice_count')::integer, 4) end,
            case when v_sec->>'kind' = 'objective' then coalesce(v_sec->>'choice_style', 'thai') end,
            v_scores);
  end loop;

  -- rooms: keep rows that stay (their ids will be referenced by later phases), drop the rest
  delete from public.exam_classrooms ec
   where ec.exam_id = v_id
     and not exists (select 1 from jsonb_array_elements(v_rooms) r where (r->>'classroom_id')::uuid = ec.classroom_id);
  for v_room in select * from jsonb_array_elements(v_rooms) loop
    v_room_id := (v_room->>'classroom_id')::uuid;
    v_col_id := nullif(v_room->>'sgs_column_id', '')::uuid;
    if not exists (select 1 from public.subject_classrooms sc where sc.subject_id = v_subject and sc.classroom_id = v_room_id) then
      raise exception 'ห้องเรียนที่เลือกไม่ได้เรียนรายวิชานี้' using errcode = 'P0001';
    end if;
    if v_col_id is not null and not exists (
      select 1 from public.sgs_score_columns c where c.id = v_col_id and c.subject_id = v_subject and c.classroom_id = v_room_id
    ) then
      raise exception 'ช่องคะแนนปลายทางไม่ตรงกับรายวิชาและห้องเรียน' using errcode = 'P0001';
    end if;
    insert into public.exam_classrooms (exam_id, classroom_id, sgs_column_id) values (v_id, v_room_id, v_col_id)
    on conflict (exam_id, classroom_id) do update set sgs_column_id = excluded.sgs_column_id;
  end loop;

  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (v_id, v_uid, case when v_is_new then 'exam_created' else 'exam_updated' end,
          jsonb_build_object('max_score', v_max, 'format', v_format, 'sections', jsonb_array_length(v_sections), 'classrooms', jsonb_array_length(v_rooms)));
  return v_id;
end $$;
revoke all on function public.save_exam_session(jsonb) from public, anon;
grant execute on function public.save_exam_session(jsonb) to authenticated;

-- ==================================================
-- set_exam_session_status: draft <-> ready, archive / restore
-- ==================================================

create or replace function public.set_exam_session_status(p_exam_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_old text;
begin
  if p_status not in ('draft', 'ready', 'archived') then raise exception 'สถานะไม่ถูกต้อง' using errcode = 'P0001'; end if;
  select status into v_old from public.exam_sessions where id = p_exam_id and owner_id = auth.uid() for update;
  if not found then raise exception 'ไม่พบรายการสอบนี้' using errcode = '42501'; end if;
  if v_old = p_status then return; end if;
  update public.exam_sessions set status = p_status, updated_at = now() where id = p_exam_id;
  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (p_exam_id, auth.uid(), 'status_changed', jsonb_build_object('from', v_old, 'to', p_status));
end $$;
revoke all on function public.set_exam_session_status(uuid, text) from public, anon;
grant execute on function public.set_exam_session_status(uuid, text) to authenticated;

commit;
