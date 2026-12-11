-- Smart Exam Studio (Phase 11.4): answer keys of the objective part — one working draft per exam
-- and paper set, immutable published versions, and the rule that says which key reads which sheet.
--
-- NOT applied to Production. Run only with the owner's approval, after 0047 and 0048.
-- (0046 belongs to the attendance un-mark branch; 0049 is the written-paper designer. Neither is
-- needed by this file.)
--
-- Purely ADDITIVE: three new tables, six functions, one trigger function. No existing table, row,
-- policy or function is changed. Nothing here writes a score, a gradebook cell or a notification.
--
-- Model
--   exam_sessions ─< exam_answer_keys            (exam + paper set: the draft being typed)
--                       └─< exam_answer_key_versions   (published, never edited)
--                               └─< exam_answer_key_items   (question, correct choice, marks, rule)
--   exam_answer_keys.active_version_id → the version in force, set by the teacher (never "latest")
--
-- No question text is stored anywhere: a key is a choice number per question.
--
-- How a sheet finds its key (resolve_exam_sheet_answer_key)
--   sheet code → exam_sheets (exam, paper set, template version it was printed from)
--              → the key of that exam and that paper set → its version in force
--   The key is refused when the paper set is unknown or differs, or when its number of questions
--   or choices is not the one of the template version the sheet was printed from. A key of set A
--   is therefore never used on a set B sheet, and a key made for a different layout is never used
--   on older paper.
--
-- Marks (the same rule is implemented in src/features/exam-studio/answer-key/model.ts)
--   weight of a question = 1 when score_mode is 'equal', its max_score when 'custom'
--   cancelled questions: 'full_marks' → every student gets the weight; 'drop' → the question is
--   left out of both the marks earned and the marks available
--   score = round(section_max_score × earned ÷ available, 2)
--   A blank answer scores 0 (or goes to review, the teacher's choice). Two or more marks on one
--   question, or a mark the reader is not sure about, always go to review; nothing is guessed.
--
-- Security model (same as 0047–0049)
--   * RLS: the exam's owner may SELECT. No insert/update/delete policy and no write privilege for
--     authenticated: every write goes through the functions below, which check ownership.
--   * Students, other teachers and signed-out visitors read nothing. There is no student-readable
--     path to a key in this migration or any earlier one.
--   * A published version and its items can never be updated (trigger), whoever asks.
--   * Re-runnable: one transaction; if-not-exists / or-replace; policies dropped-if-exists first.

begin;

do $$
begin
  if to_regclass('public.exam_sessions') is null or to_regprocedure('public.owns_exam_session(uuid)') is null then
    raise exception '0050 needs 0047_smart_exam_studio.sql — run it first';
  end if;
  if to_regclass('public.exam_sheets') is null or to_regclass('public.exam_sheet_template_versions') is null then
    raise exception '0050 needs 0048_exam_answer_sheets.sql — run it first';
  end if;
end $$;

-- ==================================================
-- Tables
-- ==================================================

create table if not exists public.exam_answer_keys (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  -- '' = the exam has a single paper set
  set_label text not null default '' check (set_label in ('', 'A', 'B', 'C', 'D')),
  -- the key being typed: { schema, answers[], score_mode, scores[]|null, cancelled[], cancel_policy, blank_rule }
  draft jsonb not null,
  draft_updated_at timestamptz not null default now(),
  -- the published version in force; null until the first publication
  active_version_id uuid,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (exam_id, set_label)
);

create table if not exists public.exam_answer_key_versions (
  id uuid primary key default gen_random_uuid(),
  key_id uuid not null references public.exam_answer_keys (id) on delete cascade,
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  set_label text not null check (set_label in ('', 'A', 'B', 'C', 'D')),
  version integer not null check (version >= 1),
  question_count integer not null check (question_count between 1 and 200),
  choice_count integer not null check (choice_count between 2 and 5),
  choice_style text not null check (choice_style in ('thai', 'latin')),
  -- full marks of the objective part when this version was published
  section_max_score numeric(7,2) not null check (section_max_score > 0),
  score_mode text not null check (score_mode in ('equal', 'custom')),
  cancelled_count integer not null default 0 check (cancelled_count >= 0),
  cancel_policy text check (cancel_policy is null or cancel_policy in ('full_marks', 'drop')),
  blank_rule text not null default 'zero' check (blank_rule in ('zero', 'review')),
  -- fixed on purpose: these are never guessed
  multiple_rule text not null default 'review' check (multiple_rule = 'review'),
  unclear_rule text not null default 'review' check (unclear_rule = 'review'),
  checksum text not null check (checksum ~ '^[0-9a-f]{64}$'),
  note text check (note is null or char_length(note) <= 500),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (key_id, version),
  check ((cancelled_count > 0) = (cancel_policy is not null))
);
create index if not exists exam_answer_key_versions_exam_idx on public.exam_answer_key_versions (exam_id, set_label, version desc);

create table if not exists public.exam_answer_key_items (
  version_id uuid not null references public.exam_answer_key_versions (id) on delete cascade,
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  question_index integer not null check (question_index between 1 and 200),
  -- 1 = first choice (ก / A); null only on a cancelled question that never had an answer
  correct_choice smallint check (correct_choice is null or correct_choice between 1 and 5),
  max_score numeric(9,4) not null check (max_score >= 0),
  rule text not null check (rule in ('single', 'cancelled')),
  primary key (version_id, question_index),
  check (rule = 'cancelled' or correct_choice is not null)
);
create index if not exists exam_answer_key_items_exam_idx on public.exam_answer_key_items (exam_id);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'exam_answer_keys_active_version_fk') then
    alter table public.exam_answer_keys
      add constraint exam_answer_keys_active_version_fk
      foreign key (active_version_id) references public.exam_answer_key_versions (id) on delete set null;
  end if;
end $$;

-- ==================================================
-- A published version is history: it cannot be rewritten, by anyone
-- ==================================================

create or replace function public.exam_answer_key_history_is_fixed()
returns trigger
language plpgsql
as $$
begin
  raise exception 'เฉลยที่เผยแพร่แล้วแก้ไขไม่ได้ ให้เผยแพร่เป็นเวอร์ชันใหม่' using errcode = 'P0001';
end $$;

drop trigger if exists exam_answer_key_versions_fixed on public.exam_answer_key_versions;
create trigger exam_answer_key_versions_fixed before update on public.exam_answer_key_versions
  for each row execute function public.exam_answer_key_history_is_fixed();
drop trigger if exists exam_answer_key_items_fixed on public.exam_answer_key_items;
create trigger exam_answer_key_items_fixed before update on public.exam_answer_key_items
  for each row execute function public.exam_answer_key_history_is_fixed();

-- ==================================================
-- RLS: the exam's owner reads; nobody writes directly
-- ==================================================

alter table public.exam_answer_keys enable row level security;
alter table public.exam_answer_key_versions enable row level security;
alter table public.exam_answer_key_items enable row level security;

revoke all on public.exam_answer_keys, public.exam_answer_key_versions, public.exam_answer_key_items from public, anon, authenticated;
grant select on public.exam_answer_keys, public.exam_answer_key_versions, public.exam_answer_key_items to authenticated;

drop policy if exists exam_answer_keys_select_owner on public.exam_answer_keys;
create policy exam_answer_keys_select_owner on public.exam_answer_keys
  for select to authenticated using (public.owns_exam_session(exam_id));

drop policy if exists exam_answer_key_versions_select_owner on public.exam_answer_key_versions;
create policy exam_answer_key_versions_select_owner on public.exam_answer_key_versions
  for select to authenticated using (public.owns_exam_session(exam_id));

drop policy if exists exam_answer_key_items_select_owner on public.exam_answer_key_items;
create policy exam_answer_key_items_select_owner on public.exam_answer_key_items
  for select to authenticated using (public.owns_exam_session(exam_id));

-- ==================================================
-- exam_answer_key_clean_draft: check the shape of a draft against the exam and return it in one
-- canonical form. Internal (no grant): called by the functions below.
-- ==================================================

create or replace function public.exam_answer_key_clean_draft(p_draft jsonb, p_questions integer, p_choices integer)
returns jsonb
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_answers integer[];
  v_scores numeric[];
  v_cancelled integer[];
  v_mode text := coalesce(p_draft ->> 'score_mode', 'equal');
  v_policy text := nullif(p_draft ->> 'cancel_policy', '');
  v_blank text := coalesce(nullif(p_draft ->> 'blank_rule', ''), 'zero');
begin
  if p_draft is null or jsonb_typeof(p_draft) <> 'object' or jsonb_typeof(p_draft -> 'answers') is distinct from 'array' then
    raise exception 'รูปแบบข้อมูลเฉลยไม่ถูกต้อง' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_draft -> 'answers') <> p_questions then
    raise exception 'เฉลยมี % ข้อ แต่รายการสอบกำหนดไว้ % ข้อ', jsonb_array_length(p_draft -> 'answers'), p_questions using errcode = 'P0001';
  end if;
  begin
    select array_agg(x::integer order by ord) into v_answers from jsonb_array_elements_text(p_draft -> 'answers') with ordinality as t(x, ord);
  exception when others then
    raise exception 'รูปแบบข้อมูลเฉลยไม่ถูกต้อง' using errcode = 'P0001';
  end;
  if exists (select 1 from unnest(v_answers) a where a is null or a < 0 or a > p_choices) then
    raise exception 'มีคำตอบที่อยู่นอกตัวเลือกของข้อสอบ (ข้อสอบนี้มี % ตัวเลือก)', p_choices using errcode = 'P0001';
  end if;
  if v_mode not in ('equal', 'custom') then raise exception 'รูปแบบคะแนนไม่ถูกต้อง' using errcode = 'P0001'; end if;
  if v_mode = 'custom' then
    if jsonb_typeof(p_draft -> 'scores') is distinct from 'array' or jsonb_array_length(p_draft -> 'scores') <> p_questions then
      raise exception 'คะแนนรายข้อต้องมีครบ % ข้อ', p_questions using errcode = 'P0001';
    end if;
    begin
      -- a score not typed yet is kept as null; publication refuses it
      select array_agg(case when jsonb_typeof(x) = 'null' then null else (x #>> '{}')::numeric end order by ord) into v_scores
        from jsonb_array_elements(p_draft -> 'scores') with ordinality as t(x, ord);
    exception when others then
      raise exception 'คะแนนรายข้อต้องเป็นตัวเลข' using errcode = 'P0001';
    end;
    if exists (select 1 from unnest(v_scores) s where s is not null and (s < 0 or s > 1000 or round(s, 2) <> s)) then
      raise exception 'คะแนนรายข้อต้องอยู่ระหว่าง 0–1000 และมีทศนิยมไม่เกิน 2 ตำแหน่ง' using errcode = 'P0001';
    end if;
  end if;
  if p_draft ? 'cancelled' and jsonb_typeof(p_draft -> 'cancelled') = 'array' then
    begin
      select coalesce(array_agg(distinct x::integer order by x::integer), '{}') into v_cancelled from jsonb_array_elements_text(p_draft -> 'cancelled') as t(x);
    exception when others then
      raise exception 'รูปแบบข้อมูลเฉลยไม่ถูกต้อง' using errcode = 'P0001';
    end;
  else
    v_cancelled := '{}';
  end if;
  if exists (select 1 from unnest(v_cancelled) c where c < 1 or c > p_questions) then
    raise exception 'ข้อที่ยกเลิกอยู่นอกจำนวนข้อของข้อสอบ' using errcode = 'P0001';
  end if;
  if v_policy is not null and v_policy not in ('full_marks', 'drop') then raise exception 'นโยบายข้อที่ยกเลิกไม่ถูกต้อง' using errcode = 'P0001'; end if;
  if v_blank not in ('zero', 'review') then raise exception 'กติกาข้อที่เว้นว่างไม่ถูกต้อง' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'schema', 'classn-key/1',
    'answers', to_jsonb(v_answers),
    'score_mode', v_mode,
    'scores', case when v_mode = 'custom' then to_jsonb(v_scores) else 'null'::jsonb end,
    'cancelled', to_jsonb(v_cancelled),
    'cancel_policy', to_jsonb(v_policy),
    'blank_rule', v_blank);
end $$;
revoke all on function public.exam_answer_key_clean_draft(jsonb, integer, integer) from public, anon, authenticated;

-- ==================================================
-- save_exam_answer_key_draft: create the key of one paper set, or save its draft again.
-- A draft may be unfinished. p_base_updated_at, when given, must be the draft the caller started
-- from: a newer one (another window) is refused with P0002 instead of being overwritten.
-- ==================================================

create or replace function public.save_exam_answer_key_draft(p_exam_id uuid, p_set_label text, p_draft jsonb, p_base_updated_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_label text := coalesce(p_set_label, '');
  v_exam public.exam_sessions%rowtype;
  v_sec public.exam_sections%rowtype;
  v_key public.exam_answer_keys%rowtype;
  v_clean jsonb;
  v_now timestamptz := clock_timestamp();
begin
  if v_uid is null then raise exception 'กรุณาเข้าสู่ระบบ' using errcode = '42501'; end if;
  select * into v_exam from public.exam_sessions where id = p_exam_id and owner_id = v_uid;
  if not found then raise exception 'ไม่พบรายการสอบนี้' using errcode = '42501'; end if;
  if v_exam.status = 'archived' then raise exception 'รายการสอบนี้ถูกเก็บถาวรแล้ว นำกลับมาใช้ก่อนจึงจะแก้ไขเฉลยได้' using errcode = 'P0001'; end if;
  select * into v_sec from public.exam_sections where exam_id = p_exam_id and kind = 'objective' order by position limit 1;
  if not found then raise exception 'รายการสอบนี้ไม่มีส่วนปรนัย' using errcode = 'P0001'; end if;
  if cardinality(v_exam.set_labels) > 1 then
    if not (v_label = any (v_exam.set_labels)) then raise exception 'รายการสอบนี้ไม่มีชุดข้อสอบ %', v_label using errcode = 'P0001'; end if;
  elsif v_label <> '' then
    raise exception 'รายการสอบนี้มีชุดข้อสอบเดียว' using errcode = 'P0001';
  end if;
  v_clean := public.exam_answer_key_clean_draft(p_draft, v_sec.question_count, v_sec.choice_count);

  select * into v_key from public.exam_answer_keys where exam_id = p_exam_id and set_label = v_label for update;
  if not found then
    insert into public.exam_answer_keys (exam_id, set_label, draft, draft_updated_at, created_by, created_at, updated_at)
    values (p_exam_id, v_label, v_clean, v_now, v_uid, v_now, v_now)
    returning * into v_key;
    insert into public.exam_audit_log (exam_id, actor_id, action, detail)
    values (p_exam_id, v_uid, 'answer_key_created', jsonb_build_object('set_label', v_label));
  else
    if p_base_updated_at is not null and v_key.draft_updated_at <> p_base_updated_at then
      raise exception 'เฉลยนี้ถูกแก้ไขจากหน้าต่างอื่นแล้ว โหลดฉบับล่าสุดก่อนบันทึก' using errcode = 'P0002';
    end if;
    if v_key.draft is distinct from v_clean then
      update public.exam_answer_keys set draft = v_clean, draft_updated_at = v_now, updated_at = v_now where id = v_key.id;
    else
      v_now := v_key.draft_updated_at;
    end if;
  end if;
  return jsonb_build_object('key_id', v_key.id, 'draft_updated_at', v_now);
end $$;
revoke all on function public.save_exam_answer_key_draft(uuid, text, jsonb, timestamptz) from public, anon;
grant execute on function public.save_exam_answer_key_draft(uuid, text, jsonb, timestamptz) to authenticated;

-- ==================================================
-- publish_exam_answer_key: turn the saved draft into the next version and put it in force.
--   * every question that is not cancelled must have an answer
--   * custom marks must add up to the full marks of the objective part
--   * cancelled questions need a policy, and the caller must repeat it (p_cancel_policy) — the
--     teacher's explicit confirmation; the database never picks one
--   * when a version already exists the caller must pass p_acknowledge_changes after showing the
--     teacher what changes; a draft identical to the version in force is refused
-- Nothing is regraded here: no score exists yet in this phase, and later phases never change a
-- confirmed or published score on their own.
-- ==================================================

create or replace function public.publish_exam_answer_key(
  p_exam_id uuid,
  p_set_label text,
  p_cancel_policy text default null,
  p_acknowledge_changes boolean default false,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_label text := coalesce(p_set_label, '');
  v_exam public.exam_sessions%rowtype;
  v_sec public.exam_sections%rowtype;
  v_key public.exam_answer_keys%rowtype;
  v_d jsonb;
  v_answers integer[];
  v_scores numeric[];
  v_cancelled integer[];
  v_mode text;
  v_policy text;
  v_missing integer[];
  v_version integer;
  v_id uuid;
  v_sum text;
  v_old_sum text;
  v_text text := '';
  v_q integer;
  v_score numeric;
begin
  if v_uid is null then raise exception 'กรุณาเข้าสู่ระบบ' using errcode = '42501'; end if;
  select * into v_exam from public.exam_sessions where id = p_exam_id and owner_id = v_uid;
  if not found then raise exception 'ไม่พบรายการสอบนี้' using errcode = '42501'; end if;
  if v_exam.status = 'archived' then raise exception 'รายการสอบนี้ถูกเก็บถาวรแล้ว' using errcode = 'P0001'; end if;
  select * into v_sec from public.exam_sections where exam_id = p_exam_id and kind = 'objective' order by position limit 1;
  if not found then raise exception 'รายการสอบนี้ไม่มีส่วนปรนัย' using errcode = 'P0001'; end if;
  select * into v_key from public.exam_answer_keys where exam_id = p_exam_id and set_label = v_label for update;
  if not found then raise exception 'ยังไม่มีเฉลยของชุดนี้ บันทึกฉบับร่างก่อน' using errcode = 'P0001'; end if;
  if cardinality(v_exam.set_labels) > 1 and not (v_label = any (v_exam.set_labels)) or cardinality(v_exam.set_labels) <= 1 and v_label <> '' then
    raise exception 'ชุดข้อสอบของเฉลยไม่ตรงกับรายการสอบ' using errcode = 'P0001';
  end if;

  -- the exam may have changed since the draft was saved: check it again against today's counts
  v_d := public.exam_answer_key_clean_draft(v_key.draft, v_sec.question_count, v_sec.choice_count);
  select array_agg(x::integer order by ord) into v_answers from jsonb_array_elements_text(v_d -> 'answers') with ordinality as t(x, ord);
  select coalesce(array_agg(x::integer order by x::integer), '{}') into v_cancelled from jsonb_array_elements_text(v_d -> 'cancelled') as t(x);
  v_mode := v_d ->> 'score_mode';
  v_policy := v_d ->> 'cancel_policy';

  select array_agg(q order by q) into v_missing from generate_series(1, v_sec.question_count) q where v_answers[q] = 0 and not (q = any (v_cancelled));
  if v_missing is not null then
    raise exception 'ยังไม่ได้กำหนดเฉลย % ข้อ (เช่น ข้อ %)', cardinality(v_missing), v_missing[1] using errcode = 'P0001';
  end if;
  if cardinality(v_cancelled) >= v_sec.question_count then raise exception 'ยกเลิกทุกข้อไม่ได้' using errcode = 'P0001'; end if;
  if cardinality(v_cancelled) > 0 then
    if v_policy is null then raise exception 'เลือกนโยบายสำหรับข้อที่ยกเลิกก่อน' using errcode = 'P0001'; end if;
    if p_cancel_policy is distinct from v_policy then
      raise exception 'ต้องยืนยันนโยบายสำหรับข้อที่ยกเลิกก่อนเผยแพร่' using errcode = 'P0001';
    end if;
  else
    v_policy := null;
  end if;
  if v_mode = 'custom' then
    select array_agg(case when jsonb_typeof(x) = 'null' then null else (x #>> '{}')::numeric end order by ord) into v_scores
      from jsonb_array_elements(v_d -> 'scores') with ordinality as t(x, ord);
    if exists (select 1 from unnest(v_scores) s where s is null) then raise exception 'ยังกรอกคะแนนรายข้อไม่ครบ' using errcode = 'P0001'; end if;
    if (select sum(s) from unnest(v_scores) s) <> v_sec.max_score then
      raise exception 'คะแนนรายข้อรวมได้ % แต่คะแนนเต็มส่วนปรนัยคือ %', trim_scale((select sum(s) from unnest(v_scores) s)), trim_scale(v_sec.max_score) using errcode = 'P0001';
    end if;
    if v_policy = 'drop' and (select coalesce(sum(v_scores[q]), 0) from generate_series(1, v_sec.question_count) q where not (q = any (v_cancelled))) <= 0 then
      raise exception 'ข้อที่เหลือหลังตัดข้อที่ยกเลิกต้องมีคะแนนมากกว่า 0' using errcode = 'P0001';
    end if;
  end if;

  for v_q in 1..v_sec.question_count loop
    v_score := case when v_mode = 'custom' then v_scores[v_q] else round(v_sec.max_score / v_sec.question_count, 4) end;
    v_text := v_text || v_q || ':' || v_answers[v_q] || ':' || trim_scale(v_score) || ':' || case when v_q = any (v_cancelled) then 'x' else 's' end || ';';
  end loop;
  v_text := v_text || '|' || v_sec.question_count || '|' || v_sec.choice_count || '|' || v_sec.choice_style || '|' || trim_scale(v_sec.max_score)
    || '|' || v_mode || '|' || coalesce(v_policy, '-') || '|' || (v_d ->> 'blank_rule');
  v_sum := encode(sha256(convert_to(v_text, 'UTF8')), 'hex');

  select coalesce(max(version), 0) + 1 into v_version from public.exam_answer_key_versions where key_id = v_key.id;
  if v_version > 1 then
    select checksum into v_old_sum from public.exam_answer_key_versions where id = v_key.active_version_id;
    if v_old_sum = v_sum then raise exception 'เฉลยฉบับร่างเหมือนกับเวอร์ชันที่ใช้อยู่ ไม่มีอะไรต้องเผยแพร่' using errcode = 'P0001'; end if;
    if not coalesce(p_acknowledge_changes, false) then
      raise exception 'ต้องตรวจดูสิ่งที่เปลี่ยนจากเวอร์ชันเดิมและยืนยันก่อนเผยแพร่' using errcode = 'P0001';
    end if;
  end if;

  insert into public.exam_answer_key_versions (key_id, exam_id, set_label, version, question_count, choice_count, choice_style, section_max_score,
    score_mode, cancelled_count, cancel_policy, blank_rule, checksum, note, created_by)
  values (v_key.id, p_exam_id, v_label, v_version, v_sec.question_count, v_sec.choice_count, v_sec.choice_style, v_sec.max_score,
    v_mode, cardinality(v_cancelled), v_policy, v_d ->> 'blank_rule', v_sum, nullif(btrim(left(coalesce(p_note, ''), 500)), ''), v_uid)
  returning id into v_id;
  insert into public.exam_answer_key_items (version_id, exam_id, question_index, correct_choice, max_score, rule)
  select v_id, p_exam_id, q, nullif(v_answers[q], 0),
         case when v_mode = 'custom' then v_scores[q] else round(v_sec.max_score / v_sec.question_count, 4) end,
         case when q = any (v_cancelled) then 'cancelled' else 'single' end
    from generate_series(1, v_sec.question_count) q;
  update public.exam_answer_keys set active_version_id = v_id, updated_at = now() where id = v_key.id;
  -- the log says that a key changed, never what the answers are
  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (p_exam_id, v_uid, 'answer_key_published',
          jsonb_build_object('set_label', v_label, 'version', v_version, 'version_id', v_id, 'cancelled', cardinality(v_cancelled), 'cancel_policy', v_policy, 'score_mode', v_mode));
  return jsonb_build_object('version_id', v_id, 'version', v_version);
end $$;
revoke all on function public.publish_exam_answer_key(uuid, text, text, boolean, text) from public, anon;
grant execute on function public.publish_exam_answer_key(uuid, text, text, boolean, text) to authenticated;

-- ==================================================
-- set_exam_answer_key_active_version: put an earlier (or later) published version in force.
-- ==================================================

create or replace function public.set_exam_answer_key_active_version(p_key_id uuid, p_version_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_key public.exam_answer_keys%rowtype;
  v_ver public.exam_answer_key_versions%rowtype;
begin
  if v_uid is null then raise exception 'กรุณาเข้าสู่ระบบ' using errcode = '42501'; end if;
  select k.* into v_key from public.exam_answer_keys k join public.exam_sessions e on e.id = k.exam_id
   where k.id = p_key_id and e.owner_id = v_uid for update of k;
  if not found then raise exception 'ไม่พบเฉลยนี้' using errcode = '42501'; end if;
  if exists (select 1 from public.exam_sessions e where e.id = v_key.exam_id and e.status = 'archived') then
    raise exception 'รายการสอบนี้ถูกเก็บถาวรแล้ว' using errcode = 'P0001';
  end if;
  select * into v_ver from public.exam_answer_key_versions where id = p_version_id and key_id = p_key_id;
  if not found then raise exception 'ไม่พบเวอร์ชันนี้ในเฉลยชุดนี้' using errcode = 'P0001'; end if;
  if v_key.active_version_id is not distinct from p_version_id then return; end if;
  update public.exam_answer_keys set active_version_id = p_version_id, updated_at = now() where id = p_key_id;
  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (v_key.exam_id, v_uid, 'answer_key_active_changed',
          jsonb_build_object('set_label', v_key.set_label, 'version', v_ver.version, 'version_id', p_version_id));
end $$;
revoke all on function public.set_exam_answer_key_active_version(uuid, uuid) from public, anon;
grant execute on function public.set_exam_answer_key_active_version(uuid, uuid) to authenticated;

-- ==================================================
-- resolve_exam_sheet_answer_key: which key reads this sheet — for the reader of Phase 11.5.
--   p_sheet_code      the code printed in the sheet's QR
--   p_read_set_label  the paper set read from the set bubbles (blank sheets), or null
-- Returns { status, … }. Only status 'ok' carries a key. Statuses:
--   sheet_not_found   no such sheet among the caller's exams (also what another teacher gets)
--   sheet_void        the sheet was replaced by a reprint
--   set_unknown       the exam has several sets and this blank sheet's set was not given
--   set_mismatch      the set read from the paper is not the set the sheet was issued for
--   no_key            that paper set has no published key in force
--   incompatible      the key in force has a different number of questions or choices than the
--                     template version this sheet was printed from
-- ==================================================

create or replace function public.resolve_exam_sheet_answer_key(p_sheet_code text, p_read_set_label text default null)
returns jsonb
language plpgsql
security definer
stable
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_sheet public.exam_sheets%rowtype;
  v_exam public.exam_sessions%rowtype;
  v_tpl public.exam_sheet_template_versions%rowtype;
  v_key public.exam_answer_keys%rowtype;
  v_ver public.exam_answer_key_versions%rowtype;
  v_read text := nullif(upper(btrim(coalesce(p_read_set_label, ''))), '');
  v_label text;
  v_base jsonb;
begin
  if v_uid is null then raise exception 'กรุณาเข้าสู่ระบบ' using errcode = '42501'; end if;
  select s.* into v_sheet from public.exam_sheets s join public.exam_sessions e on e.id = s.exam_id
   where s.code = upper(btrim(coalesce(p_sheet_code, ''))) and e.owner_id = v_uid;
  if not found then return jsonb_build_object('status', 'sheet_not_found'); end if;
  select * into v_exam from public.exam_sessions where id = v_sheet.exam_id;
  select * into v_tpl from public.exam_sheet_template_versions where id = v_sheet.template_version_id;
  v_base := jsonb_build_object('sheet_id', v_sheet.id, 'exam_id', v_sheet.exam_id, 'sheet_kind', v_sheet.kind,
    'template_version_id', v_sheet.template_version_id, 'student_id', v_sheet.student_id, 'classroom_id', v_sheet.classroom_id);
  if v_sheet.status <> 'active' then return v_base || jsonb_build_object('status', 'sheet_void'); end if;

  if cardinality(v_exam.set_labels) > 1 then
    if v_sheet.set_label is not null then
      if v_read is not null and v_read <> v_sheet.set_label then
        return v_base || jsonb_build_object('status', 'set_mismatch', 'set_label', v_sheet.set_label, 'read_set_label', v_read);
      end if;
      v_label := v_sheet.set_label;
    elsif v_read is null or not (v_read = any (v_exam.set_labels)) then
      return v_base || jsonb_build_object('status', 'set_unknown', 'read_set_label', v_read);
    else
      v_label := v_read;
    end if;
  else
    v_label := '';
  end if;
  v_base := v_base || jsonb_build_object('set_label', v_label);

  select * into v_key from public.exam_answer_keys where exam_id = v_sheet.exam_id and set_label = v_label;
  if not found or v_key.active_version_id is null then return v_base || jsonb_build_object('status', 'no_key'); end if;
  select * into v_ver from public.exam_answer_key_versions where id = v_key.active_version_id;
  v_base := v_base || jsonb_build_object('key_id', v_key.id, 'key_version_id', v_ver.id, 'key_version', v_ver.version);
  if v_ver.question_count <> v_tpl.question_count or v_ver.choice_count <> v_tpl.choice_count then
    return v_base || jsonb_build_object('status', 'incompatible',
      'key_question_count', v_ver.question_count, 'sheet_question_count', v_tpl.question_count,
      'key_choice_count', v_ver.choice_count, 'sheet_choice_count', v_tpl.choice_count);
  end if;
  return v_base || jsonb_build_object(
    'status', 'ok',
    'question_count', v_ver.question_count, 'choice_count', v_ver.choice_count, 'choice_style', v_ver.choice_style,
    'section_max_score', v_ver.section_max_score, 'score_mode', v_ver.score_mode, 'cancel_policy', v_ver.cancel_policy,
    'blank_rule', v_ver.blank_rule, 'multiple_rule', v_ver.multiple_rule, 'unclear_rule', v_ver.unclear_rule,
    'items', (select jsonb_agg(jsonb_build_object('question_index', i.question_index, 'correct_choice', i.correct_choice, 'max_score', i.max_score, 'rule', i.rule) order by i.question_index)
                from public.exam_answer_key_items i where i.version_id = v_ver.id));
end $$;
revoke all on function public.resolve_exam_sheet_answer_key(text, text) from public, anon;
grant execute on function public.resolve_exam_sheet_answer_key(text, text) to authenticated;

commit;
