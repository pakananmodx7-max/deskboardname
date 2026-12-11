-- Smart Exam Studio (Phase 11.3): written-exam documents (question papers and written answer
-- papers), their immutable versions, the papers issued to students, and a private bucket for the
-- pictures a teacher puts in a document.
--
-- NOT applied to Production. Run only with the owner's approval, after 0047 and 0048.
--
-- Purely ADDITIVE: three new tables, six functions, one private storage bucket with four policies.
-- No existing table, row, policy or function is changed. Nothing here writes a score, a gradebook
-- cell or a notification.
--
-- Model
--   profiles (owner) ─< exam_written_docs ─< exam_written_doc_versions (content + checksum + question map + answer regions)
--   exam_sessions ─< exam_written_docs            (exam_id null = a reusable template)
--   exam_sessions ─< exam_written_sheets >── exam_written_doc_versions
--                         └──────── classrooms, students (null on a blank "generic" paper)
--
-- A document has a working draft (autosaved) and published versions. Papers are printed only from
-- a version; a version that has issued a paper can never change, so the grading phase finds each
-- question's answer area exactly where it was printed. Question identities (qid) live in the
-- content and do not change when the layout does.
--
-- The QR on every page carries only exam_written_sheets.code (20 random hex characters) and the
-- page number — no name, student code or question.
--
-- Security model (same as 0047/0048)
--   * RLS: the owner may SELECT. No write policy and no write privilege for authenticated: every
--     write goes through the functions below, which check ownership.
--   * Students, other teachers and signed-out visitors read nothing — drafts, questions, grading
--     references and pictures included.
--   * Pictures: private bucket, each teacher's own folder only, PNG/JPEG up to 2 MB.
--   * Nothing is deleted: documents are archived, papers are voided (and stay readable).
--   * Re-runnable: one transaction; if-not-exists / or-replace; policies dropped-if-exists first.

begin;

do $$
begin
  if to_regclass('public.exam_sessions') is null or to_regprocedure('public.owns_exam_session(uuid)') is null then
    raise exception '0049 needs 0047_smart_exam_studio.sql — run it first';
  end if;
  if to_regclass('public.exam_sheets') is null then
    raise exception '0049 needs 0048_exam_answer_sheets.sql — run it first';
  end if;
  if to_regclass('storage.buckets') is null then
    raise exception '0049 needs Supabase Storage (storage.buckets)';
  end if;
end $$;

-- ==================================================
-- Tables
-- ==================================================

create table if not exists public.exam_written_docs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  -- null = a template, reusable with any exam and course
  exam_id uuid references public.exam_sessions (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  doc_kind text not null check (doc_kind in ('exam', 'answer')),
  is_template boolean not null default false,
  status text not null default 'active' check (status in ('active', 'archived')),
  -- the working copy, as the text the web app serialises (schema classn-written/1)
  draft text not null check (octet_length(draft) <= 600000),
  draft_checksum text not null,
  draft_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not is_template or exam_id is null)
);
create index if not exists exam_written_docs_owner_idx on public.exam_written_docs (owner_id, status);
create index if not exists exam_written_docs_exam_idx on public.exam_written_docs (exam_id);

create table if not exists public.exam_written_doc_versions (
  id uuid primary key default gen_random_uuid(),
  doc_id uuid not null references public.exam_written_docs (id) on delete cascade,
  version integer not null check (version >= 1),
  content text not null,
  checksum text not null,
  -- [{qid, number, maxScore, subs}] — what the grading phase needs, independent of the layout
  question_map jsonb not null,
  -- [{qid, subId, role: answer|score, page, x, y, w, h}] in millimetres on the printed page
  layout_map jsonb not null,
  page_count integer not null check (page_count between 1 and 99),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (doc_id, version)
);

create table if not exists public.exam_written_sheets (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  doc_id uuid not null references public.exam_written_docs (id) on delete restrict,
  doc_version_id uuid not null references public.exam_written_doc_versions (id) on delete restrict,
  kind text not null check (kind in ('personalized', 'generic')),
  classroom_id uuid references public.classrooms (id) on delete set null,
  student_id uuid references public.students (id) on delete set null,
  code text not null unique check (code ~ '^[0-9A-F]{20}$' and code <> '00000000000000000000'),
  page_count integer not null check (page_count between 1 and 99),
  status text not null default 'active' check (status in ('active', 'void')),
  void_reason text,
  issued_by uuid references public.profiles (id) on delete set null,
  issued_at timestamptz not null default now(),
  voided_at timestamptz,
  check (kind = 'personalized' or (student_id is null and classroom_id is null))
);
create index if not exists exam_written_sheets_exam_idx on public.exam_written_sheets (exam_id, status);
create index if not exists exam_written_sheets_version_idx on public.exam_written_sheets (doc_version_id);
-- one paper in force per student for each document of an exam
create unique index if not exists exam_written_sheets_one_active_per_student
  on public.exam_written_sheets (doc_id, student_id) where status = 'active' and kind = 'personalized' and student_id is not null;
create unique index if not exists exam_written_sheets_one_active_generic
  on public.exam_written_sheets (doc_version_id) where status = 'active' and kind = 'generic';

-- ==================================================
-- Row level security: owner reads, nobody writes directly
-- ==================================================

alter table public.exam_written_docs enable row level security;
alter table public.exam_written_doc_versions enable row level security;
alter table public.exam_written_sheets enable row level security;

revoke all on public.exam_written_docs, public.exam_written_doc_versions, public.exam_written_sheets from public, anon, authenticated;
grant select on public.exam_written_docs, public.exam_written_doc_versions, public.exam_written_sheets to authenticated;

create or replace function public.owns_exam_written_doc(p_doc_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.exam_written_docs d where d.id = p_doc_id and d.owner_id = auth.uid())
$$;
revoke all on function public.owns_exam_written_doc(uuid) from public, anon;
grant execute on function public.owns_exam_written_doc(uuid) to authenticated;

drop policy if exists exam_written_docs_select_owner on public.exam_written_docs;
create policy exam_written_docs_select_owner on public.exam_written_docs
  for select to authenticated using (owner_id = auth.uid());

drop policy if exists exam_written_doc_versions_select_owner on public.exam_written_doc_versions;
create policy exam_written_doc_versions_select_owner on public.exam_written_doc_versions
  for select to authenticated using (public.owns_exam_written_doc(doc_id));

drop policy if exists exam_written_sheets_select_owner on public.exam_written_sheets;
create policy exam_written_sheets_select_owner on public.exam_written_sheets
  for select to authenticated using (public.owns_exam_session(exam_id));

-- ==================================================
-- save_exam_written_doc: create a document or save its draft (autosave and manual save)
--   p_base_updated_at: the draft_updated_at the editor loaded; when given and the stored draft is
--   newer (another tab or device saved), nothing is overwritten.
-- ==================================================

create or replace function public.save_exam_written_doc(
  p_doc_id uuid,
  p_exam_id uuid,
  p_name text,
  p_is_template boolean,
  p_content text,
  p_base_updated_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid := p_doc_id;
  v_doc jsonb;
  v_kind text;
  v_row public.exam_written_docs%rowtype;
  v_sum text;
  v_now timestamptz := clock_timestamp();
begin
  if v_uid is null then raise exception 'กรุณาเข้าสู่ระบบ' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid and p.role in ('teacher', 'admin')) then
    raise exception 'เฉพาะครูเท่านั้นที่สร้างเอกสารข้อสอบได้' using errcode = '42501';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 160 then
    raise exception 'กรุณาตั้งชื่อเอกสาร (ไม่เกิน 160 ตัวอักษร)' using errcode = 'P0001';
  end if;
  if p_content is null or octet_length(p_content) > 600000 then
    raise exception 'เอกสารมีขนาดใหญ่เกินไป' using errcode = 'P0001';
  end if;
  begin
    v_doc := p_content::jsonb;
  exception when others then
    raise exception 'รูปแบบข้อมูลเอกสารไม่ถูกต้อง' using errcode = 'P0001';
  end;
  v_kind := v_doc ->> 'kind';
  if v_doc ->> 'schema' is distinct from 'classn-written/1' or v_kind is null or v_kind not in ('exam', 'answer')
     or jsonb_typeof(v_doc -> 'blocks') is distinct from 'array' or jsonb_typeof(v_doc -> 'page') is distinct from 'object'
     or jsonb_array_length(v_doc -> 'blocks') > 300 then
    raise exception 'รูปแบบข้อมูลเอกสารไม่ถูกต้อง' using errcode = 'P0001';
  end if;
  -- a picture must sit in the caller's own folder of the private bucket
  if exists (
    select 1 from jsonb_array_elements(v_doc -> 'blocks') b
     where b ->> 'type' in ('image', 'map') and coalesce(b ->> 'path', '') <> ''
       and (split_part(b ->> 'path', '/', 1) <> v_uid::text or b ->> 'path' !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg)$')
  ) then
    raise exception 'เอกสารอ้างถึงรูปภาพที่ไม่ใช่ของคุณครู' using errcode = '42501';
  end if;
  if coalesce(p_is_template, false) and p_exam_id is not null then
    raise exception 'แม่แบบต้องไม่ผูกกับรายการสอบ' using errcode = 'P0001';
  end if;
  if p_exam_id is not null and not exists (select 1 from public.exam_sessions e where e.id = p_exam_id and e.owner_id = v_uid) then
    raise exception 'ไม่พบรายการสอบนี้' using errcode = '42501';
  end if;
  v_sum := encode(sha256(convert_to(p_content, 'UTF8')), 'hex');

  if v_id is null then
    insert into public.exam_written_docs (owner_id, exam_id, name, doc_kind, is_template, draft, draft_checksum, draft_updated_at, created_at, updated_at)
    values (v_uid, p_exam_id, btrim(p_name), v_kind, coalesce(p_is_template, false), p_content, v_sum, v_now, v_now, v_now)
    returning id into v_id;
    return jsonb_build_object('doc_id', v_id, 'draft_updated_at', v_now, 'checksum', v_sum, 'created', true);
  end if;

  select * into v_row from public.exam_written_docs d where d.id = v_id and d.owner_id = v_uid for update;
  if not found then raise exception 'ไม่พบเอกสารนี้' using errcode = '42501'; end if;
  if v_row.status = 'archived' then raise exception 'เอกสารนี้ถูกเก็บถาวรแล้ว กรุณากู้คืนก่อนแก้ไข' using errcode = 'P0001'; end if;
  if p_base_updated_at is not null and v_row.draft_updated_at > p_base_updated_at then
    raise exception 'เอกสารนี้ถูกบันทึกจากหน้าต่างหรืออุปกรณ์อื่นหลังจากที่เปิดไว้ กรุณาโหลดหน้าใหม่ก่อนแก้ไขต่อ' using errcode = 'P0002';
  end if;
  -- the exam a document belongs to, and whether it is a template, are fixed once papers exist
  if (v_row.exam_id is distinct from p_exam_id or v_row.is_template <> coalesce(p_is_template, false))
     and exists (select 1 from public.exam_written_sheets s where s.doc_id = v_id) then
    raise exception 'เอกสารนี้ถูกใช้พิมพ์สอบแล้ว จึงย้ายไปรายการสอบอื่นไม่ได้ กรุณาทำสำเนา' using errcode = 'P0001';
  end if;
  update public.exam_written_docs
     set name = btrim(p_name), exam_id = p_exam_id, is_template = coalesce(p_is_template, false), doc_kind = v_kind,
         draft = p_content, draft_checksum = v_sum,
         draft_updated_at = case when v_row.draft_checksum = v_sum then v_row.draft_updated_at else v_now end,
         updated_at = v_now
   where id = v_id;
  return jsonb_build_object('doc_id', v_id, 'draft_updated_at', case when v_row.draft_checksum = v_sum then v_row.draft_updated_at else v_now end, 'checksum', v_sum, 'created', false);
end $$;
revoke all on function public.save_exam_written_doc(uuid, uuid, text, boolean, text, timestamptz) from public, anon;
grant execute on function public.save_exam_written_doc(uuid, uuid, text, boolean, text, timestamptz) to authenticated;

-- ==================================================
-- publish_exam_written_doc: freeze the draft as a version that can be printed
--   A document of an exam must match the exam's written part: number of questions, a mark on
--   every question, and the total. A version nobody printed from is corrected in place.
-- ==================================================

create or replace function public.publish_exam_written_doc(p_doc_id uuid, p_question_map jsonb, p_layout_map jsonb, p_page_count integer)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.exam_written_docs%rowtype;
  v_doc jsonb;
  v_sec public.exam_sections%rowtype;
  v_count integer;
  v_total numeric;
  v_unscored integer;
  v_qids text[];
  v_map_qids text[];
  v_latest public.exam_written_doc_versions%rowtype;
  v_version integer;
  v_version_id uuid;
begin
  if v_uid is null then raise exception 'กรุณาเข้าสู่ระบบ' using errcode = '42501'; end if;
  select * into v_row from public.exam_written_docs d where d.id = p_doc_id and d.owner_id = v_uid for update;
  if not found then raise exception 'ไม่พบเอกสารนี้' using errcode = '42501'; end if;
  if v_row.status = 'archived' then raise exception 'เอกสารนี้ถูกเก็บถาวรแล้ว' using errcode = 'P0001'; end if;
  if p_page_count is null or p_page_count not between 1 and 99 then raise exception 'จำนวนหน้าไม่ถูกต้อง' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_question_map) is distinct from 'array' or jsonb_typeof(p_layout_map) is distinct from 'array'
     or octet_length(p_layout_map::text) > 300000 then
    raise exception 'ข้อมูลตำแหน่งคำตอบไม่ถูกต้อง' using errcode = 'P0001';
  end if;
  v_doc := v_row.draft::jsonb;
  select count(*), coalesce(sum((b ->> 'score')::numeric), 0), count(*) filter (where (b ->> 'score') is null or (b ->> 'score')::numeric <= 0),
         coalesce(array_agg(b ->> 'qid' order by b ->> 'qid'), '{}')
    into v_count, v_total, v_unscored, v_qids
    from jsonb_array_elements(v_doc -> 'blocks') b where b ->> 'type' = 'question';
  select coalesce(array_agg(q ->> 'qid' order by q ->> 'qid'), '{}') into v_map_qids from jsonb_array_elements(p_question_map) q;
  if v_qids <> v_map_qids or cardinality(v_qids) <> (select count(distinct x) from unnest(v_qids) x) then
    raise exception 'รายการคำถามไม่ตรงกับเอกสาร กรุณาบันทึกแล้วลองใหม่' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_layout_map) r where not (r ->> 'qid' = any (v_qids)) or r ->> 'role' not in ('answer', 'score')) then
    raise exception 'ข้อมูลตำแหน่งคำตอบไม่ตรงกับเอกสาร' using errcode = 'P0001';
  end if;
  if v_row.exam_id is not null then
    select * into v_sec from public.exam_sections s where s.exam_id = v_row.exam_id and s.kind = 'written' order by s.position limit 1;
    if not found then raise exception 'รายการสอบนี้ไม่มีส่วนอัตนัย' using errcode = 'P0001'; end if;
    if v_unscored > 0 then raise exception 'ยังมีคำถามที่ไม่ได้กำหนดคะแนน' using errcode = 'P0001'; end if;
    if v_count <> v_sec.question_count then
      raise exception 'รายการสอบกำหนดข้อเขียน % ข้อ แต่เอกสารมี % ข้อ', v_sec.question_count, v_count using errcode = 'P0001';
    end if;
    if abs(v_total - v_sec.max_score) > 0.005 then
      raise exception 'คะแนนรวมของเอกสาร (%) ไม่เท่ากับคะแนนเต็มอัตนัยของรายการสอบ (%)', trim(trailing '.' from trim(trailing '0' from v_total::text)), trim(trailing '.' from trim(trailing '0' from v_sec.max_score::text)) using errcode = 'P0001';
    end if;
  end if;

  select * into v_latest from public.exam_written_doc_versions v where v.doc_id = p_doc_id order by v.version desc limit 1;
  if found and v_latest.checksum = v_row.draft_checksum then
    return jsonb_build_object('version_id', v_latest.id, 'version', v_latest.version, 'new_version', false, 'checksum', v_latest.checksum);
  end if;
  if found and not exists (select 1 from public.exam_written_sheets s where s.doc_version_id = v_latest.id) then
    update public.exam_written_doc_versions
       set content = v_row.draft, checksum = v_row.draft_checksum, question_map = p_question_map, layout_map = p_layout_map,
           page_count = p_page_count, created_by = v_uid, created_at = now()
     where id = v_latest.id;
    return jsonb_build_object('version_id', v_latest.id, 'version', v_latest.version, 'new_version', false, 'checksum', v_row.draft_checksum);
  end if;
  v_version := coalesce(v_latest.version, 0) + 1;
  insert into public.exam_written_doc_versions (doc_id, version, content, checksum, question_map, layout_map, page_count, created_by)
  values (p_doc_id, v_version, v_row.draft, v_row.draft_checksum, p_question_map, p_layout_map, p_page_count, v_uid)
  returning id into v_version_id;
  if v_row.exam_id is not null then
    insert into public.exam_audit_log (exam_id, actor_id, action, detail)
    values (v_row.exam_id, v_uid, 'written_doc_published', jsonb_build_object('doc_id', p_doc_id, 'version', v_version, 'questions', v_count, 'total', v_total, 'pages', p_page_count));
  end if;
  return jsonb_build_object('version_id', v_version_id, 'version', v_version, 'new_version', true, 'checksum', v_row.draft_checksum);
end $$;
revoke all on function public.publish_exam_written_doc(uuid, jsonb, jsonb, integer) from public, anon;
grant execute on function public.publish_exam_written_doc(uuid, jsonb, jsonb, integer) to authenticated;

create or replace function public.set_exam_written_doc_status(p_doc_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_status is null or p_status not in ('active', 'archived') then raise exception 'สถานะไม่ถูกต้อง' using errcode = 'P0001'; end if;
  update public.exam_written_docs set status = p_status, updated_at = now() where id = p_doc_id and owner_id = auth.uid();
  if not found then raise exception 'ไม่พบเอกสารนี้' using errcode = '42501'; end if;
end $$;
revoke all on function public.set_exam_written_doc_status(uuid, text) from public, anon;
grant execute on function public.set_exam_written_doc_status(uuid, text) to authenticated;

-- ==================================================
-- issue_exam_written_sheets: give papers their opaque codes (one per student, all pages share it)
-- ==================================================

create or replace function public.new_exam_written_sheet_code()
returns text
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  v_code text;
begin
  loop
    v_code := upper(substr(md5(gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text), 1, 20));
    exit when v_code <> '00000000000000000000'
      and not exists (select 1 from public.exam_written_sheets s where s.code = v_code)
      and not exists (select 1 from public.exam_sheets s where s.code = v_code);
  end loop;
  return v_code;
end $$;
revoke all on function public.new_exam_written_sheet_code() from public, anon, authenticated;

create or replace function public.issue_exam_written_sheets(
  p_exam_id uuid,
  p_version_id uuid,
  p_kind text,
  p_classroom_ids uuid[] default null,
  p_student_ids uuid[] default null,
  p_reissue boolean default false
)
returns table (sheet_id uuid, code text, kind text, classroom_id uuid, student_id uuid, reused boolean)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_exam public.exam_sessions%rowtype;
  v_ver public.exam_written_doc_versions%rowtype;
  v_doc public.exam_written_docs%rowtype;
  v_issued integer := 0;
  v_reused integer := 0;
  v_voided integer := 0;
  v_id uuid;
  v_code text;
  v_old public.exam_written_sheets%rowtype;
  r record;
begin
  if v_uid is null then raise exception 'กรุณาเข้าสู่ระบบ' using errcode = '42501'; end if;
  select * into v_exam from public.exam_sessions e where e.id = p_exam_id and e.owner_id = v_uid for update;
  if not found then raise exception 'ไม่พบรายการสอบนี้' using errcode = '42501'; end if;
  if v_exam.status = 'archived' then raise exception 'รายการสอบนี้ถูกเก็บถาวรแล้ว' using errcode = 'P0001'; end if;
  select v.* into v_ver from public.exam_written_doc_versions v where v.id = p_version_id;
  if found then select * into v_doc from public.exam_written_docs d where d.id = v_ver.doc_id and d.owner_id = v_uid; end if;
  if v_doc.id is null then raise exception 'ไม่พบเอกสารข้อเขียนนี้' using errcode = '42501'; end if;
  if v_doc.exam_id is distinct from p_exam_id then
    raise exception 'เอกสารนี้ไม่ได้เป็นของรายการสอบนี้ (แม่แบบต้องทำสำเนาเข้ารายการสอบก่อนพิมพ์)' using errcode = 'P0001';
  end if;
  if v_doc.status = 'archived' then raise exception 'เอกสารนี้ถูกเก็บถาวรแล้ว' using errcode = 'P0001'; end if;

  if p_kind = 'generic' then
    select * into v_old from public.exam_written_sheets s where s.doc_version_id = p_version_id and s.kind = 'generic' and s.status = 'active';
    if found and not p_reissue then
      v_reused := 1;
      sheet_id := v_old.id; code := v_old.code; kind := 'generic'; classroom_id := null; student_id := null; reused := true;
      return next;
    else
      if found then
        update public.exam_written_sheets set status = 'void', void_reason = 'reissued', voided_at = now() where id = v_old.id;
        v_voided := 1;
      end if;
      v_code := public.new_exam_written_sheet_code();
      insert into public.exam_written_sheets (exam_id, doc_id, doc_version_id, kind, code, page_count, issued_by)
      values (p_exam_id, v_doc.id, p_version_id, 'generic', v_code, v_ver.page_count, v_uid) returning id into v_id;
      v_issued := 1;
      sheet_id := v_id; code := v_code; kind := 'generic'; classroom_id := null; student_id := null; reused := false;
      return next;
    end if;
  elsif p_kind = 'personalized' then
    if p_classroom_ids is null or cardinality(p_classroom_ids) = 0 then raise exception 'กรุณาเลือกห้องเรียน' using errcode = 'P0001'; end if;
    if exists (select 1 from unnest(p_classroom_ids) c where not exists (select 1 from public.exam_classrooms ec where ec.exam_id = p_exam_id and ec.classroom_id = c)) then
      raise exception 'มีห้องเรียนที่ไม่ได้อยู่ในรายการสอบนี้' using errcode = '42501';
    end if;
    if p_student_ids is not null and exists (
      select 1 from unnest(p_student_ids) sid
       where not exists (select 1 from public.classroom_students cs where cs.student_id = sid and cs.classroom_id = any (p_classroom_ids))
    ) then
      raise exception 'มีนักเรียนที่ไม่ได้อยู่ในห้องเรียนที่เลือก' using errcode = '42501';
    end if;
    for r in
      with roster as (
        select distinct on (cs.student_id) cs.student_id, cs.classroom_id, st.number, st.first_name
          from public.classroom_students cs
          join public.students st on st.id = cs.student_id
         where cs.classroom_id = any (p_classroom_ids) and st.status = 'active'
         order by cs.student_id, cs.classroom_id
      )
      select * from roster ro where p_student_ids is null or ro.student_id = any (p_student_ids) order by ro.classroom_id, ro.number nulls last, ro.first_name, ro.student_id
    loop
      select * into v_old from public.exam_written_sheets s
       where s.doc_id = v_doc.id and s.student_id = r.student_id and s.kind = 'personalized' and s.status = 'active' for update;
      if found and not p_reissue and v_old.doc_version_id = p_version_id and v_old.classroom_id is not distinct from r.classroom_id then
        v_reused := v_reused + 1;
        sheet_id := v_old.id; code := v_old.code; kind := 'personalized'; classroom_id := r.classroom_id; student_id := r.student_id; reused := true;
        return next;
        continue;
      end if;
      if found then
        update public.exam_written_sheets set status = 'void', void_reason = case when p_reissue then 'reissued' else 'replaced' end, voided_at = now() where id = v_old.id;
        v_voided := v_voided + 1;
      end if;
      v_code := public.new_exam_written_sheet_code();
      insert into public.exam_written_sheets (exam_id, doc_id, doc_version_id, kind, classroom_id, student_id, code, page_count, issued_by)
      values (p_exam_id, v_doc.id, p_version_id, 'personalized', r.classroom_id, r.student_id, v_code, v_ver.page_count, v_uid) returning id into v_id;
      v_issued := v_issued + 1;
      sheet_id := v_id; code := v_code; kind := 'personalized'; classroom_id := r.classroom_id; student_id := r.student_id; reused := false;
      return next;
    end loop;
  else
    raise exception 'ประเภทกระดาษไม่ถูกต้อง' using errcode = 'P0001';
  end if;

  if v_issued > 0 or v_voided > 0 then
    insert into public.exam_audit_log (exam_id, actor_id, action, detail)
    values (p_exam_id, v_uid, 'written_sheets_issued', jsonb_build_object('kind', p_kind, 'doc_id', v_doc.id, 'doc_version_id', p_version_id, 'issued', v_issued, 'reused', v_reused, 'voided', v_voided));
  end if;
end $$;
revoke all on function public.issue_exam_written_sheets(uuid, uuid, text, uuid[], uuid[], boolean) from public, anon;
grant execute on function public.issue_exam_written_sheets(uuid, uuid, text, uuid[], uuid[], boolean) to authenticated;

-- ==================================================
-- Storage: private bucket 'exam-assets' for pictures in exam documents (owner's folder only)
-- ==================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exam-assets', 'exam-assets', false, 2097152, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;

drop policy if exists "exam_assets_insert_owner" on storage.objects;
create policy "exam_assets_insert_owner" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'exam-assets'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher', 'admin'))
  );
drop policy if exists "exam_assets_select_owner" on storage.objects;
create policy "exam_assets_select_owner" on storage.objects for select to authenticated
  using (bucket_id = 'exam-assets' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "exam_assets_update_owner" on storage.objects;
create policy "exam_assets_update_owner" on storage.objects for update to authenticated
  using (bucket_id = 'exam-assets' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'exam-assets' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "exam_assets_delete_owner" on storage.objects;
create policy "exam_assets_delete_owner" on storage.objects for delete to authenticated
  using (bucket_id = 'exam-assets' and (storage.foldername(name))[1] = auth.uid()::text);

commit;
