-- 0059 — วิชาที่ครูพิมพ์เอง (typed subject) for Smart Exam Studio
-- Requires 0047 (exam_sessions, save_exam_session), 0055 (exam_gradebook_batches), 0056 (exam_score_publications)
-- and 0058 (exam_gradebook_channel_requests).
--
-- Why: some subjects a teacher examines are not theirs in the system (teaching for a colleague, a subject
-- set up under someone else). The teacher still needs answer sheets, scanning, written scores and a PDF /
-- CSV report. They type the subject name and pick rooms themselves.
--
-- What changes:
--   * exam_sessions.subject_id may be null; then subject_label (required) and subject_code_label hold the
--     typed subject. Exactly one of the two must be present (check constraint). Existing rows all have a
--     subject_id, so they are untouched.
--   * save_exam_session accepts either a subject the teacher teaches (unchanged rules: rooms must study that
--     subject) or a typed subject (rooms must be the teacher's own, not archived; no gradebook column).
--   * A typed-subject exam has no subject gradebook, so writing to the gradebook, creating gradebook columns
--     and publishing to students are refused at the table level (triggers below), whatever function asks.
--     Those functions already inner-join subjects, so they find nothing for such an exam; the triggers make
--     the refusal explicit and permanent.
--
-- What does not change: row level security (still owner-only), any grant, any existing row, sgs_scores,
-- student read paths. No data is modified. Safe to run again.

do $$
begin
  if to_regclass('public.exam_sessions') is null then raise exception '0059 needs 0047 (exam_sessions) — run it first. Nothing was changed.'; end if;
  if to_regclass('public.exam_gradebook_batches') is null then raise exception '0059 needs 0055 (exam_gradebook_batches) — run it first. Nothing was changed.'; end if;
  if to_regclass('public.exam_score_publications') is null then raise exception '0059 needs 0056 (exam_score_publications) — run it first. Nothing was changed.'; end if;
  if to_regclass('public.exam_gradebook_channel_requests') is null then raise exception '0059 needs 0058 (exam_gradebook_channel_requests) — run it first. Nothing was changed.'; end if;
end $$;

alter table public.exam_sessions add column if not exists subject_label text;
alter table public.exam_sessions add column if not exists subject_code_label text;
alter table public.exam_sessions alter column subject_id drop not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'exam_sessions_subject_or_label' and conrelid = 'public.exam_sessions'::regclass) then
    alter table public.exam_sessions add constraint exam_sessions_subject_or_label check (
      (subject_id is not null and subject_label is null and subject_code_label is null)
      or (subject_id is null and subject_label is not null and char_length(btrim(subject_label)) between 1 and 200
          and (subject_code_label is null or char_length(subject_code_label) <= 30))
    );
  end if;
end $$;

-- ==================================================
-- refuse gradebook and publication work for a typed-subject exam
-- ==================================================
create or replace function public.exam_requires_system_subject()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (select 1 from public.exam_sessions e where e.id = new.exam_id and e.subject_id is null) then
    raise exception 'วิชาที่พิมพ์เองไม่มีสมุดคะแนนในระบบ จึงบันทึกลงสมุดคะแนนหรือเผยแพร่ไม่ได้ ใช้ดาวน์โหลด PDF หรือ CSV แทน'
      using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.exam_requires_system_subject() from public, anon, authenticated;

drop trigger if exists exam_gradebook_batches_system_subject on public.exam_gradebook_batches;
create trigger exam_gradebook_batches_system_subject before insert on public.exam_gradebook_batches
  for each row execute function public.exam_requires_system_subject();
drop trigger if exists exam_score_publications_system_subject on public.exam_score_publications;
create trigger exam_score_publications_system_subject before insert on public.exam_score_publications
  for each row execute function public.exam_requires_system_subject();
drop trigger if exists exam_gradebook_channel_requests_system_subject on public.exam_gradebook_channel_requests;
create trigger exam_gradebook_channel_requests_system_subject before insert on public.exam_gradebook_channel_requests
  for each row execute function public.exam_requires_system_subject();

-- ==================================================
-- save_exam_session: system subject (unchanged rules) or typed subject
-- ==================================================
-- p_exam as in 0047, plus: subject_id may be null/empty, then subject_label (required) and
-- subject_code_label? describe the subject; rooms must be the caller's own; sgs_column_id must be empty.

create or replace function public.save_exam_session(p_exam jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid := nullif(p_exam->>'id', '')::uuid;
  v_subject uuid := nullif(p_exam->>'subject_id', '')::uuid;
  -- 0059: a subject the teacher types in, for a subject that is not theirs in the system
  v_label text := nullif(btrim(coalesce(p_exam->>'subject_label', '')), '');
  v_code_label text := nullif(btrim(coalesce(p_exam->>'subject_code_label', '')), '');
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
  if v_subject is not null then
    if not public.teaches_subject(v_subject) then
      raise exception 'ไม่มีสิทธิ์สร้างรายการสอบในรายวิชานี้' using errcode = '42501';
    end if;
    v_label := null; v_code_label := null;
  else
    if v_label is null then raise exception 'เลือกรายวิชา หรือพิมพ์ชื่อวิชา' using errcode = 'P0001'; end if;
    if char_length(v_label) > 200 then raise exception 'ชื่อวิชายาวเกินไป' using errcode = 'P0001'; end if;
    if v_code_label is not null and char_length(v_code_label) > 30 then raise exception 'รหัสวิชายาวเกินไป' using errcode = 'P0001'; end if;
  end if;

  if v_id is not null then
    select * into v_existing from public.exam_sessions where id = v_id for update;
    if not found or v_existing.owner_id <> v_uid then
      raise exception 'ไม่พบรายการสอบนี้' using errcode = '42501';
    end if;
    if v_existing.subject_id is distinct from v_subject and (
         exists (select 1 from public.exam_gradebook_batches b where b.exam_id = v_id)
         or exists (select 1 from public.exam_score_publications p where p.exam_id = v_id)) then
      raise exception 'รายการสอบนี้บันทึกลงสมุดคะแนนหรือเผยแพร่แล้ว จึงเปลี่ยนรายวิชาไม่ได้' using errcode = 'P0001';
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
    insert into public.exam_sessions (owner_id, subject_id, subject_label, subject_code_label, title, exam_type, format, academic_year, semester, exam_date, max_score, set_labels, note)
    values (v_uid, v_subject, v_label, v_code_label, btrim(p_exam->>'title'), p_exam->>'exam_type', v_format,
            nullif(btrim(p_exam->>'academic_year'), ''), nullif(btrim(p_exam->>'semester'), ''),
            nullif(p_exam->>'exam_date', '')::date, v_max, v_sets, nullif(btrim(p_exam->>'note'), ''))
    returning id into v_id;
  else
    update public.exam_sessions
       set subject_id = v_subject, subject_label = v_label, subject_code_label = v_code_label, title = btrim(p_exam->>'title'), exam_type = p_exam->>'exam_type', format = v_format,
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
    if v_subject is not null then
      if not exists (select 1 from public.subject_classrooms sc where sc.subject_id = v_subject and sc.classroom_id = v_room_id) then
        raise exception 'ห้องเรียนที่เลือกไม่ได้เรียนรายวิชานี้' using errcode = 'P0001';
      end if;
    else
      -- typed subject: any room this teacher owns and has not archived; no gradebook column (no subject gradebook)
      if not exists (select 1 from public.classrooms c where c.id = v_room_id and c.teacher_id = v_uid and c.archived_at is null) then
        raise exception 'เลือกได้เฉพาะห้องเรียนที่คุณดูแล' using errcode = '42501';
      end if;
      if v_col_id is not null then
        raise exception 'วิชาที่พิมพ์เองไม่มีสมุดคะแนนในระบบ จึงเลือกช่องคะแนนปลายทางไม่ได้' using errcode = 'P0001';
      end if;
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
          jsonb_build_object('max_score', v_max, 'format', v_format, 'typed_subject', v_subject is null, 'sections', jsonb_array_length(v_sections), 'classrooms', jsonb_array_length(v_rooms)));
  return v_id;
end $$;
revoke all on function public.save_exam_session(jsonb) from public, anon;
grant execute on function public.save_exam_session(jsonb) to authenticated;
