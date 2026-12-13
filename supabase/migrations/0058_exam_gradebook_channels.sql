-- 0058 — Smart Exam Studio: find or create the gradebook column of each exam room
--
-- Needs 0055 (saving to the gradebook). Builds on it; nothing of 0055/0056 is changed.
--
-- Why: an exam can be saved to the gradebook (0055) and published (0056) only when each of its rooms
-- points at a column of the subject's gradebook (exam_classrooms.sgs_column_id). Until now the teacher
-- had to make that column by hand in the subject's score tab first, then pick it. This adds:
--
--   * exam_gradebook_channels(exam)  — read only. Per room: the column it uses now, the columns that
--     belong to this exam (made for it earlier, or named like the exam), the other usable columns, the
--     columns that look like it but cannot take the scores (other full marks, computed), and a
--     proposal: keep / reuse / choose / create / blocked. Matching is by id (subject, room, exam);
--     a name is only a hint, and a column is only used when every check of 0055 passes.
--   * resolve_exam_gradebook_channels(exam, request_key, rooms) — the teacher's confirmed choice per
--     room: use an existing column, or create the missing one (named after the exam, the exam's full
--     marks, the exam's subject and room). One room failing does not undo the others; every room gets
--     its own outcome and only the failed rooms need to be sent again.
--
-- Safety:
--   * Server-side checks only: exam owner, room teacher, room in the subject, room not archived,
--     term of subject/room/exam, full marks, not a computed column — the same checks as 0055
--     (exam_gradebook_column_problems + set_exam_gradebook_column).
--   * Never two columns for one exam room: the exam lock of 0055 serialises requests, a room that
--     already has a valid column is kept, a column made for the exam earlier is reused, and the link
--     table allows one column per exam and room. A request key already used returns the first answer.
--   * Writes no score, publishes nothing, sends no notification; sgs_scores is not read or written.
--     Students get no policy on the new tables.
--   * The column made here is an ordinary gradebook column of the teacher (it stays when the exam is
--     deleted, like any column chosen by hand).

begin;

do $$
begin
  if to_regclass('public.exam_gradebook_batches') is null
     or to_regprocedure('public.set_exam_gradebook_column(uuid,uuid,uuid)') is null
     or to_regprocedure('public.exam_gradebook_column_problems(uuid,uuid,uuid)') is null then
    raise exception '0058 needs 0055_exam_gradebook_sync.sql — run it first';
  end if;
end $$;

-- ==================================================
-- Tables
-- ==================================================

-- the column made for (or first adopted by) an exam in one room
create table if not exists public.exam_gradebook_column_links (
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  classroom_id uuid not null references public.classrooms (id) on delete cascade,
  column_id uuid not null references public.sgs_score_columns (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (exam_id, classroom_id)
);
create index if not exists exam_gradebook_column_links_column_idx on public.exam_gradebook_column_links (column_id);

-- one row per confirmed request; a repeated key returns the stored answer
create table if not exists public.exam_gradebook_channel_requests (
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  request_key uuid not null,
  actor_id uuid references public.profiles (id) on delete set null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (exam_id, request_key)
);

alter table public.exam_gradebook_column_links enable row level security;
alter table public.exam_gradebook_channel_requests enable row level security;
drop policy if exists exam_gradebook_column_links_owner_read on public.exam_gradebook_column_links;
create policy exam_gradebook_column_links_owner_read on public.exam_gradebook_column_links
  for select to authenticated using (public.owns_exam_session(exam_id));
drop policy if exists exam_gradebook_channel_requests_owner_read on public.exam_gradebook_channel_requests;
create policy exam_gradebook_channel_requests_owner_read on public.exam_gradebook_channel_requests
  for select to authenticated using (public.owns_exam_session(exam_id));
revoke all on public.exam_gradebook_column_links, public.exam_gradebook_channel_requests from public, anon, authenticated;
grant select on public.exam_gradebook_column_links, public.exam_gradebook_channel_requests to authenticated;

-- ==================================================
-- Helpers (internal)
-- ==================================================

-- "สอบกลางภาค", " สอบ  กลางภาค " and "สอบกลางภาค" written with other spacing compare equal
create or replace function public.exam_gradebook_label_key(p text)
returns text
language sql
immutable
as $$ select lower(regexp_replace(btrim(coalesce(p, '')), '\s+', '', 'g')) $$;
revoke all on function public.exam_gradebook_label_key(text) from public, anon, authenticated;

-- the name of a new column: the exam's title; if taken in this subject and room, with its full marks;
-- if that is taken too, numbered
create or replace function public.exam_gradebook_new_label(p_subject_id uuid, p_classroom_id uuid, p_title text, p_max numeric)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_base text := left(regexp_replace(btrim(coalesce(p_title, '')), '\s+', ' ', 'g'), 100);
  v_try text;
  n integer := 2;
begin
  if v_base = '' then v_base := 'คะแนนสอบ'; end if;
  v_try := v_base;
  if not exists (select 1 from public.sgs_score_columns where subject_id = p_subject_id and classroom_id = p_classroom_id and label = v_try) then
    return v_try;
  end if;
  v_try := v_base || ' (เต็ม ' || trim_scale(p_max)::text || ')';
  while exists (select 1 from public.sgs_score_columns where subject_id = p_subject_id and classroom_id = p_classroom_id and label = v_try) loop
    v_try := v_base || ' (' || n || ')';
    n := n + 1;
    if n > 50 then raise exception 'ตั้งชื่อช่องคะแนนใหม่ไม่ได้ (ชื่อซ้ำมากเกินไป)' using errcode = 'P0001'; end if;
  end loop;
  return v_try;
end;
$$;
revoke all on function public.exam_gradebook_new_label(uuid, uuid, text, numeric) from public, anon, authenticated;

-- one room of one exam, as the page needs it (the caller has already checked the owner)
create or replace function public.exam_gradebook_channel_room(p_exam_id uuid, p_classroom_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  e public.exam_sessions%rowtype;
  v_current uuid;
  v_current_problems text[];
  v_room_problems text[];
  v_link uuid;
  v_cols jsonb;
  v_matches jsonb;
  v_valid_matches uuid[];
  v_proposal text;
  v_proposed uuid;
begin
  select * into e from public.exam_sessions where id = p_exam_id;
  select ec.sgs_column_id into v_current from public.exam_classrooms ec where ec.exam_id = p_exam_id and ec.classroom_id = p_classroom_id;
  select l.column_id into v_link from public.exam_gradebook_column_links l where l.exam_id = p_exam_id and l.classroom_id = p_classroom_id;
  -- problems of the room itself (whatever the column): not the teacher, archived, not in the subject, term
  v_room_problems := array_remove(public.exam_gradebook_column_problems(p_exam_id, p_classroom_id, null), 'no_column');
  v_current_problems := case when v_current is null then null else public.exam_gradebook_column_problems(p_exam_id, p_classroom_id, v_current) end;

  -- every column of this subject and this room, with how it relates to the exam
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'label', c.label, 'max_score', c.max_score,
           'linked', c.id = v_link,
           'named', public.exam_gradebook_label_key(c.label) = public.exam_gradebook_label_key(e.title),
           'problems', to_jsonb(public.exam_gradebook_column_problems(p_exam_id, p_classroom_id, c.id)))
           order by c.position, c.label), '[]'::jsonb)
    into v_cols
    from public.sgs_score_columns c
   where c.subject_id = e.subject_id and c.classroom_id = p_classroom_id;

  -- the columns that belong to this exam: made for it, or named like it
  select coalesce(jsonb_agg(x), '[]'::jsonb) into v_matches
    from jsonb_array_elements(v_cols) x where (x->>'linked')::boolean or (x->>'named')::boolean;
  select coalesce(array_agg((x->>'id')::uuid), '{}') into v_valid_matches
    from jsonb_array_elements(v_matches) x where jsonb_array_length(x->'problems') = 0;

  if cardinality(v_room_problems) > 0 then
    v_proposal := 'blocked';
  elsif v_current is not null and cardinality(v_current_problems) = 0 then
    v_proposal := 'keep'; v_proposed := v_current;
  elsif v_link is not null and v_link = any (v_valid_matches) then
    v_proposal := 'reuse'; v_proposed := v_link;
  elsif cardinality(v_valid_matches) = 1 then
    v_proposal := 'reuse'; v_proposed := v_valid_matches[1];
  elsif cardinality(v_valid_matches) > 1 then
    v_proposal := 'choose';
  else
    v_proposal := 'create';
  end if;

  return jsonb_build_object(
    'classroom_id', p_classroom_id,
    'name', (select cl.name from public.classrooms cl where cl.id = p_classroom_id),
    'current_column_id', v_current,
    'current_label', (select c.label from public.sgs_score_columns c where c.id = v_current),
    'current_problems', to_jsonb(v_current_problems),
    'room_problems', to_jsonb(v_room_problems),
    'columns', v_cols,
    'proposal', v_proposal,
    'proposed_column_id', v_proposed,
    'new_label', case when v_proposal in ('create', 'choose') then public.exam_gradebook_new_label(e.subject_id, p_classroom_id, e.title, e.max_score) end);
end;
$$;
revoke all on function public.exam_gradebook_channel_room(uuid, uuid) from public, anon, authenticated;

-- ==================================================
-- Read: the destination of every room (writes nothing)
-- ==================================================

create or replace function public.exam_gradebook_channels(p_exam_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  e public.exam_sessions%rowtype;
begin
  e := public.exam_score_owner_check(p_exam_id, false);
  return jsonb_build_object(
    'exam_id', e.id, 'title', e.title, 'status', e.status, 'max_score', e.max_score,
    'academic_year', e.academic_year, 'semester', e.semester,
    'subject', (select jsonb_build_object('id', sj.id, 'name', sj.name, 'code', sj.subject_code) from public.subjects sj where sj.id = e.subject_id),
    'rooms', coalesce((select jsonb_agg(public.exam_gradebook_channel_room(p_exam_id, ec.classroom_id) order by cl.name, ec.classroom_id)
                         from public.exam_classrooms ec
                         left join public.classrooms cl on cl.id = ec.classroom_id
                        where ec.exam_id = p_exam_id), '[]'::jsonb));
end;
$$;

-- ==================================================
-- Write: use or create the column of each room the teacher confirmed
-- ==================================================

-- p_rooms: [{ "classroom_id": uuid, "action": "use" | "create", "column_id": uuid (for "use") }]
create or replace function public.resolve_exam_gradebook_channels(p_exam_id uuid, p_request_key uuid, p_rooms jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  e public.exam_sessions%rowtype;
  v_prev jsonb;
  r jsonb;
  v_room uuid;
  v_action text;
  v_col uuid;
  v_current uuid;
  v_link uuid;
  v_problems text[];
  v_label text;
  v_outcome text;
  v_results jsonb := '[]'::jsonb;
  v_out jsonb;
  c_kept integer := 0; c_used integer := 0; c_created integer := 0; c_failed integer := 0;
begin
  e := public.exam_score_owner_check(p_exam_id, true);
  if p_request_key is null then raise exception 'ต้องมีรหัสคำขอ' using errcode = 'P0001'; end if;
  if p_rooms is null or jsonb_typeof(p_rooms) <> 'array' or jsonb_array_length(p_rooms) = 0 then
    raise exception 'ไม่มีห้องเรียนที่จะเตรียมช่องคะแนน' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_rooms) > 60 then raise exception 'ส่งห้องเรียนได้ครั้งละไม่เกิน 60 ห้อง' using errcode = 'P0001'; end if;

  -- the same lock as confirming totals and saving to the gradebook: requests of one exam never interleave
  perform pg_advisory_xact_lock(hashtext('exam_score_reviews'), hashtext(p_exam_id::text));

  select q.result into v_prev from public.exam_gradebook_channel_requests q where q.exam_id = p_exam_id and q.request_key = p_request_key;
  if found then
    return v_prev || jsonb_build_object('replayed', true);
  end if;

  for r in select * from jsonb_array_elements(p_rooms) loop
    v_room := null; v_col := null; v_label := null; v_outcome := null;
    begin
      begin
        v_room := (r->>'classroom_id')::uuid;
        v_col := nullif(r->>'column_id', '')::uuid;
      exception when others then
        raise exception 'ข้อมูลห้องเรียนไม่ถูกต้อง' using errcode = 'P0001';
      end;
      v_action := r->>'action';
      if v_action is null or v_action not in ('use', 'create') then
        raise exception 'คำสั่งไม่ถูกต้อง' using errcode = 'P0001';
      end if;
      select ec.sgs_column_id into v_current from public.exam_classrooms ec
       where ec.exam_id = p_exam_id and ec.classroom_id = v_room for update;
      if not found then raise exception 'ห้องเรียนนี้ไม่อยู่ในรายการสอบ' using errcode = 'P0001'; end if;

      if v_action = 'use' then
        if v_col is null then raise exception 'ยังไม่ได้เลือกช่องคะแนน' using errcode = 'P0001'; end if;
        -- every check of 0055 (subject, room, full marks, computed, teacher, term, archived)
        perform public.set_exam_gradebook_column(p_exam_id, v_room, v_col);
        v_outcome := case when v_current is not distinct from v_col then 'kept' else 'used' end;
      else
        select l.column_id into v_link from public.exam_gradebook_column_links l where l.exam_id = p_exam_id and l.classroom_id = v_room;
        if v_current is not null and cardinality(public.exam_gradebook_column_problems(p_exam_id, v_room, v_current)) = 0 then
          -- already has a valid column (another request got here first): never a second one
          v_col := v_current; v_outcome := 'kept';
        elsif v_link is not null and cardinality(public.exam_gradebook_column_problems(p_exam_id, v_room, v_link)) = 0 then
          v_col := v_link;
          perform public.set_exam_gradebook_column(p_exam_id, v_room, v_col);
          v_outcome := 'used';
        else
          v_problems := array_remove(public.exam_gradebook_column_problems(p_exam_id, v_room, null), 'no_column');
          if 'not_room_teacher' = any (v_problems) then
            raise exception 'คุณไม่ใช่ครูประจำสมุดคะแนนของห้องนี้ จึงสร้างช่องคะแนนของห้องนี้ไม่ได้' using errcode = '42501';
          elsif 'room_archived' = any (v_problems) then
            raise exception 'ห้องเรียนนี้ถูกเก็บเข้าคลังแล้ว' using errcode = 'P0001';
          elsif 'room_not_in_subject' = any (v_problems) then
            raise exception 'ห้องเรียนนี้ไม่อยู่ในรายวิชาของรายการสอบ' using errcode = 'P0001';
          elsif 'term_mismatch' = any (v_problems) then
            raise exception 'ปีการศึกษาหรือภาคเรียนของรายวิชา ห้องเรียน และรายการสอบไม่ตรงกัน' using errcode = 'P0001';
          elsif cardinality(v_problems) > 0 then
            raise exception 'สร้างช่องคะแนนของห้องนี้ไม่ได้ (%)', array_to_string(v_problems, ', ') using errcode = 'P0001';
          end if;
          if e.max_score is null or e.max_score <= 0 then
            raise exception 'รายการสอบยังไม่มีคะแนนเต็ม' using errcode = 'P0001';
          end if;
          v_label := public.exam_gradebook_new_label(e.subject_id, v_room, e.title, e.max_score);
          insert into public.sgs_score_columns (subject_id, classroom_id, label, max_score, position, created_by)
          values (e.subject_id, v_room, v_label, e.max_score,
                  coalesce((select max(c.position) from public.sgs_score_columns c where c.subject_id = e.subject_id and c.classroom_id = v_room), 0) + 1,
                  v_uid)
          returning id into v_col;
          insert into public.exam_gradebook_column_links (exam_id, classroom_id, column_id, created_by)
          values (p_exam_id, v_room, v_col, v_uid)
          on conflict (exam_id, classroom_id) do update set column_id = excluded.column_id, created_by = excluded.created_by, created_at = now();
          perform public.set_exam_gradebook_column(p_exam_id, v_room, v_col);
          insert into public.exam_audit_log (exam_id, actor_id, action, detail)
          values (p_exam_id, v_uid, 'gradebook_column_created',
                  jsonb_build_object('classroom_id', v_room, 'column_id', v_col, 'label', v_label, 'max_score', e.max_score));
          v_outcome := 'created';
        end if;
      end if;

      case v_outcome when 'kept' then c_kept := c_kept + 1; when 'used' then c_used := c_used + 1; else c_created := c_created + 1; end case;
      v_results := v_results || jsonb_build_object('classroom_id', v_room, 'outcome', v_outcome, 'column_id', v_col,
        'label', (select c.label from public.sgs_score_columns c where c.id = v_col));
    exception when others then
      -- this room only: what it did is undone, the other rooms keep their outcome
      c_failed := c_failed + 1;
      v_results := v_results || jsonb_build_object('classroom_id', v_room, 'outcome', 'failed', 'message', left(sqlerrm, 300));
    end;
  end loop;

  v_out := jsonb_build_object('request_key', p_request_key, 'replayed', false,
    'counts', jsonb_build_object('kept', c_kept, 'used', c_used, 'created', c_created, 'failed', c_failed),
    'rooms', v_results);
  insert into public.exam_gradebook_channel_requests (exam_id, request_key, actor_id, result) values (p_exam_id, p_request_key, v_uid, v_out);
  return v_out;
end;
$$;

revoke all on function public.exam_gradebook_channels(uuid) from public, anon;
revoke all on function public.resolve_exam_gradebook_channels(uuid, uuid, jsonb) from public, anon;
grant execute on function public.exam_gradebook_channels(uuid) to authenticated;
grant execute on function public.resolve_exam_gradebook_channels(uuid, uuid, jsonb) to authenticated;

commit;
