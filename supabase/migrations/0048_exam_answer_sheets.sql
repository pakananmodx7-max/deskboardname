-- Smart Exam Studio (Phase 11.2): objective answer sheet templates, their immutable versions and
-- the answer sheets issued to students.
--
-- NOT applied to Production. Run only with the owner's approval, after 0047.
-- (0046 belongs to the attendance un-mark branch; it and this file do not depend on each other.)
--
-- Purely ADDITIVE: three new tables, five functions. No existing table, row, policy or function is
-- changed. Nothing here writes a score, a gradebook cell or a notification.
--
-- Model
--   profiles (owner) ─< exam_sheet_templates ─< exam_sheet_template_versions  (spec + geometry + checksum)
--   exam_sessions ─< exam_sheets >── exam_sheet_template_versions
--                         └──────── classrooms, students (null on a blank "generic" sheet)
--
-- Why versions: the reader of a later phase finds a bubble by the geometry stored with the version a
-- sheet was printed from. A version that has issued at least one sheet can never be changed; saving
-- the template again makes the next version, so paper already printed keeps reading correctly.
--
-- The QR on a sheet carries only exam_sheets.code (20 random hex characters) and a page number.
-- No name, student code or answer is in it; the code means nothing without this table, and this
-- table is readable only by the exam's owner.
--
-- Security model (same as 0047)
--   * RLS: the owner may SELECT. No insert/update/delete policy and no write privilege for
--     authenticated: every write goes through the functions below, which check ownership.
--   * Students, other teachers and signed-out visitors read nothing.
--   * Nothing is deleted: templates are archived, sheets are voided (and stay readable).
--   * Re-runnable: one transaction; if-not-exists / or-replace; policies dropped-if-exists first.

begin;

do $$
begin
  if to_regclass('public.exam_sessions') is null or to_regprocedure('public.owns_exam_session(uuid)') is null then
    raise exception '0048 needs 0047_smart_exam_studio.sql — run it first';
  end if;
  if to_regclass('public.classroom_students') is null then
    raise exception '0048 needs 0001 (public.classroom_students) — run it first';
  end if;
end $$;

-- ==================================================
-- Tables
-- ==================================================

create table if not exists public.exam_sheet_templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists exam_sheet_templates_owner_idx on public.exam_sheet_templates (owner_id, status);

create table if not exists public.exam_sheet_template_versions (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.exam_sheet_templates (id) on delete cascade,
  version integer not null check (version >= 1),
  -- what the teacher chose (columns, header style, instructions, shown fields, …)
  spec jsonb not null,
  -- the shared template geometry, exactly as the web app serialised it, and its SHA-256
  geometry text not null check (char_length(geometry) between 100 and 400000),
  geometry_checksum text not null check (geometry_checksum ~ '^[0-9a-f]{64}$'),
  question_count integer not null check (question_count between 1 and 200),
  choice_count integer not null check (choice_count between 2 and 5),
  choice_style text not null check (choice_style in ('thai', 'latin')),
  set_labels text[] not null default '{}' check (set_labels <@ array['A', 'B', 'C', 'D']::text[]),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (template_id, version)
);

create table if not exists public.exam_sheets (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  template_version_id uuid not null references public.exam_sheet_template_versions (id) on delete restrict,
  kind text not null check (kind in ('personalized', 'generic')),
  classroom_id uuid references public.classrooms (id) on delete set null,
  student_id uuid references public.students (id) on delete set null,
  set_label text check (set_label is null or set_label in ('A', 'B', 'C', 'D')),
  -- the opaque reference printed as the QR; all zeros is reserved for previews and never issued
  code text not null unique check (code ~ '^[0-9A-F]{20}$' and code <> '00000000000000000000'),
  status text not null default 'active' check (status in ('active', 'void')),
  void_reason text,
  issued_by uuid references public.profiles (id) on delete set null,
  issued_at timestamptz not null default now(),
  voided_at timestamptz,
  check (kind = 'personalized' or (student_id is null and classroom_id is null and set_label is null))
);
create index if not exists exam_sheets_exam_idx on public.exam_sheets (exam_id, status);
create index if not exists exam_sheets_version_idx on public.exam_sheets (template_version_id);
-- one sheet in force per student per exam: a second scan of the same code is a duplicate paper,
-- and a reprint with a new code makes the old paper recognisably out of date
create unique index if not exists exam_sheets_one_active_per_student
  on public.exam_sheets (exam_id, student_id) where status = 'active' and kind = 'personalized' and student_id is not null;
-- a blank sheet is photocopied, so one code per exam and template version is enough
create unique index if not exists exam_sheets_one_active_generic
  on public.exam_sheets (exam_id, template_version_id) where status = 'active' and kind = 'generic';

-- ==================================================
-- RLS: owner reads; nobody writes directly
-- ==================================================

alter table public.exam_sheet_templates enable row level security;
alter table public.exam_sheet_template_versions enable row level security;
alter table public.exam_sheets enable row level security;

revoke all on public.exam_sheet_templates, public.exam_sheet_template_versions, public.exam_sheets from public, anon, authenticated;
grant select on public.exam_sheet_templates, public.exam_sheet_template_versions, public.exam_sheets to authenticated;

create or replace function public.owns_exam_sheet_template(p_template_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.exam_sheet_templates t where t.id = p_template_id and t.owner_id = auth.uid())
$$;
revoke all on function public.owns_exam_sheet_template(uuid) from public, anon;
grant execute on function public.owns_exam_sheet_template(uuid) to authenticated;

drop policy if exists exam_sheet_templates_select_owner on public.exam_sheet_templates;
create policy exam_sheet_templates_select_owner on public.exam_sheet_templates
  for select to authenticated using (owner_id = auth.uid());

drop policy if exists exam_sheet_template_versions_select_owner on public.exam_sheet_template_versions;
create policy exam_sheet_template_versions_select_owner on public.exam_sheet_template_versions
  for select to authenticated using (public.owns_exam_sheet_template(template_id));

drop policy if exists exam_sheets_select_owner on public.exam_sheets;
create policy exam_sheets_select_owner on public.exam_sheets
  for select to authenticated using (public.owns_exam_session(exam_id));

-- ==================================================
-- save_exam_sheet_template: create a template, or save it again.
-- A version that already issued sheets is never touched: the save becomes the next version.
-- ==================================================

create or replace function public.save_exam_sheet_template(p_template_id uuid, p_name text, p_spec jsonb, p_geometry text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid := p_template_id;
  v_geo jsonb;
  v_q integer;
  v_c integer;
  v_style text;
  v_sets text[];
  v_bubbles integer;
  v_sum text;
  v_latest public.exam_sheet_template_versions%rowtype;
  v_version_id uuid;
  v_version integer;
  v_new boolean := false;
begin
  if v_uid is null then raise exception 'กรุณาเข้าสู่ระบบ' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiles p where p.id = v_uid and p.role in ('teacher', 'admin')) then
    raise exception 'เฉพาะครูเท่านั้นที่สร้างแม่แบบกระดาษคำตอบได้' using errcode = '42501';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 120 then
    raise exception 'กรุณาตั้งชื่อแม่แบบ (ไม่เกิน 120 ตัวอักษร)' using errcode = 'P0001';
  end if;
  if p_spec is null or jsonb_typeof(p_spec) <> 'object' or p_geometry is null then
    raise exception 'ข้อมูลแม่แบบไม่ครบ' using errcode = 'P0001';
  end if;

  begin
    v_geo := p_geometry::jsonb;
    v_q := (p_spec ->> 'questionCount')::integer;
    v_c := (p_spec ->> 'choiceCount')::integer;
    v_style := p_spec ->> 'choiceStyle';
    v_sets := coalesce(array(select jsonb_array_elements_text(coalesce(p_spec -> 'setLabels', '[]'::jsonb))), '{}');
    select coalesce(sum(jsonb_array_length(pg -> 'bubbles')), 0) into v_bubbles from jsonb_array_elements(v_geo -> 'pages') pg;
  exception when others then
    raise exception 'รูปแบบข้อมูลแม่แบบไม่ถูกต้อง' using errcode = 'P0001';
  end;

  if v_q is null or v_q not between 1 and 200 then raise exception 'จำนวนข้อต้องอยู่ระหว่าง 1–200 ข้อ' using errcode = 'P0001'; end if;
  if v_c is null or v_c not between 2 and 5 then raise exception 'จำนวนตัวเลือกต้องอยู่ระหว่าง 2–5 ตัวเลือก' using errcode = 'P0001'; end if;
  if v_style is null or v_style not in ('thai', 'latin') then raise exception 'รูปแบบตัวเลือกไม่ถูกต้อง' using errcode = 'P0001'; end if;
  if not (v_sets <@ array['A', 'B', 'C', 'D']::text[]) or cardinality(v_sets) <> (select count(distinct s) from unnest(v_sets) s) then
    raise exception 'ชุดข้อสอบต้องเป็น A–D และไม่ซ้ำกัน' using errcode = 'P0001';
  end if;
  -- the geometry must describe exactly this sheet, with full-size bubbles
  if v_geo ->> 'schema' is distinct from 'classn-omr/1'
     or (v_geo ->> 'questionCount')::integer is distinct from v_q
     or (v_geo ->> 'choiceCount')::integer is distinct from v_c
     or v_bubbles <> v_q * v_c
     or (v_geo ->> 'bubbleRadius')::numeric < 2.0
     or ((v_geo -> 'variant') is not null and jsonb_typeof(v_geo -> 'variant') <> 'null') <> (cardinality(v_sets) > 1) then
    raise exception 'ตำแหน่งวงคำตอบของแม่แบบไม่ตรงกับจำนวนข้อและตัวเลือก กรุณาเปิดหน้าออกแบบใหม่แล้วบันทึกอีกครั้ง' using errcode = 'P0001';
  end if;
  v_sum := encode(sha256(convert_to(p_geometry, 'UTF8')), 'hex');

  if v_id is null then
    insert into public.exam_sheet_templates (owner_id, name) values (v_uid, btrim(p_name)) returning id into v_id;
    v_version := 1;
    v_new := true;
  else
    perform 1 from public.exam_sheet_templates t where t.id = v_id and t.owner_id = v_uid for update;
    if not found then raise exception 'ไม่พบแม่แบบนี้' using errcode = '42501'; end if;
    if exists (select 1 from public.exam_sheet_templates t where t.id = v_id and t.status = 'archived') then
      raise exception 'แม่แบบนี้ถูกเก็บถาวรแล้ว กรุณากู้คืนก่อนแก้ไข' using errcode = 'P0001';
    end if;
    update public.exam_sheet_templates set name = btrim(p_name), updated_at = now() where id = v_id;
    select * into v_latest from public.exam_sheet_template_versions v where v.template_id = v_id order by v.version desc limit 1;
    if found and v_latest.spec = p_spec and v_latest.geometry = p_geometry then
      return jsonb_build_object('template_id', v_id, 'version_id', v_latest.id, 'version', v_latest.version, 'new_version', false, 'checksum', v_latest.geometry_checksum);
    end if;
    if found and not exists (select 1 from public.exam_sheets s where s.template_version_id = v_latest.id) then
      -- nothing was printed from the latest version yet: it may still be corrected in place
      update public.exam_sheet_template_versions
         set spec = p_spec, geometry = p_geometry, geometry_checksum = v_sum, question_count = v_q, choice_count = v_c,
             choice_style = v_style, set_labels = v_sets, created_by = v_uid, created_at = now()
       where id = v_latest.id;
      return jsonb_build_object('template_id', v_id, 'version_id', v_latest.id, 'version', v_latest.version, 'new_version', false, 'checksum', v_sum);
    end if;
    v_version := coalesce(v_latest.version, 0) + 1;
    v_new := true;
  end if;

  insert into public.exam_sheet_template_versions (template_id, version, spec, geometry, geometry_checksum, question_count, choice_count, choice_style, set_labels, created_by)
  values (v_id, v_version, p_spec, p_geometry, v_sum, v_q, v_c, v_style, v_sets, v_uid)
  returning id into v_version_id;
  return jsonb_build_object('template_id', v_id, 'version_id', v_version_id, 'version', v_version, 'new_version', v_new, 'checksum', v_sum);
end $$;
revoke all on function public.save_exam_sheet_template(uuid, text, jsonb, text) from public, anon;
grant execute on function public.save_exam_sheet_template(uuid, text, jsonb, text) to authenticated;

-- ==================================================
-- set_exam_sheet_template_status: archive / restore
-- ==================================================

create or replace function public.set_exam_sheet_template_status(p_template_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_status not in ('active', 'archived') then raise exception 'สถานะไม่ถูกต้อง' using errcode = 'P0001'; end if;
  update public.exam_sheet_templates set status = p_status, updated_at = now() where id = p_template_id and owner_id = auth.uid();
  if not found then raise exception 'ไม่พบแม่แบบนี้' using errcode = '42501'; end if;
end $$;
revoke all on function public.set_exam_sheet_template_status(uuid, text) from public, anon;
grant execute on function public.set_exam_sheet_template_status(uuid, text) to authenticated;

-- ==================================================
-- issue_exam_sheets: give sheets their codes.
--   p_kind 'generic'      → one blank sheet code for this exam and template version
--   p_kind 'personalized' → one sheet per student of the chosen rooms (or of p_student_ids)
--   p_set_mode            → 'none' (student marks the set), 'rotate' (A, B, … by seat number) or a set label
--   p_reissue             → give new codes even where a matching sheet exists (the old one is voided)
-- A student keeps the same code when the same sheet is asked for again, so a reprint is the same paper.
-- ==================================================

create or replace function public.new_exam_sheet_code()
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
    exit when v_code <> '00000000000000000000' and not exists (select 1 from public.exam_sheets s where s.code = v_code);
  end loop;
  return v_code;
end $$;
revoke all on function public.new_exam_sheet_code() from public, anon, authenticated;

create or replace function public.issue_exam_sheets(
  p_exam_id uuid,
  p_version_id uuid,
  p_kind text,
  p_classroom_ids uuid[] default null,
  p_student_ids uuid[] default null,
  p_set_mode text default 'none',
  p_reissue boolean default false
)
returns table (sheet_id uuid, code text, kind text, classroom_id uuid, student_id uuid, set_label text, reused boolean)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_exam public.exam_sessions%rowtype;
  v_ver public.exam_sheet_template_versions%rowtype;
  v_sec public.exam_sections%rowtype;
  v_sets text[];
  v_issued integer := 0;
  v_reused integer := 0;
  v_voided integer := 0;
  v_id uuid;
  v_code text;
  v_label text;
  v_old public.exam_sheets%rowtype;
  r record;
begin
  if v_uid is null then raise exception 'กรุณาเข้าสู่ระบบ' using errcode = '42501'; end if;
  select * into v_exam from public.exam_sessions e where e.id = p_exam_id and e.owner_id = v_uid for update;
  if not found then raise exception 'ไม่พบรายการสอบนี้' using errcode = '42501'; end if;
  if v_exam.status = 'archived' then raise exception 'รายการสอบนี้ถูกเก็บถาวรแล้ว' using errcode = 'P0001'; end if;

  select v.* into v_ver from public.exam_sheet_template_versions v
    join public.exam_sheet_templates t on t.id = v.template_id
   where v.id = p_version_id and t.owner_id = v_uid;
  if not found then raise exception 'ไม่พบแม่แบบกระดาษคำตอบนี้' using errcode = '42501'; end if;

  select * into v_sec from public.exam_sections s where s.exam_id = p_exam_id and s.kind = 'objective' order by s.position limit 1;
  if not found then raise exception 'รายการสอบนี้ไม่มีส่วนปรนัย จึงไม่ใช้กระดาษคำตอบแบบฝน' using errcode = 'P0001'; end if;
  v_sets := case when cardinality(v_exam.set_labels) > 1 then v_exam.set_labels else '{}'::text[] end;
  if v_ver.question_count <> v_sec.question_count or v_ver.choice_count <> coalesce(v_sec.choice_count, 4)
     or v_ver.choice_style <> coalesce(v_sec.choice_style, 'thai')
     or not (v_ver.set_labels <@ v_sets and v_sets <@ v_ver.set_labels) then
    raise exception 'แม่แบบนี้ไม่ตรงกับรายการสอบ (จำนวนข้อ ตัวเลือก หรือชุดข้อสอบต่างกัน) กรุณาบันทึกแม่แบบใหม่จากรายการสอบนี้' using errcode = 'P0001';
  end if;

  if p_kind = 'generic' then
    select * into v_old from public.exam_sheets s where s.exam_id = p_exam_id and s.template_version_id = p_version_id and s.kind = 'generic' and s.status = 'active';
    if found and not p_reissue then
      v_reused := 1;
      sheet_id := v_old.id; code := v_old.code; kind := 'generic'; classroom_id := null; student_id := null; set_label := null; reused := true;
      return next;
    else
      if found then
        update public.exam_sheets set status = 'void', void_reason = 'reissued', voided_at = now() where id = v_old.id;
        v_voided := 1;
      end if;
      v_code := public.new_exam_sheet_code();
      insert into public.exam_sheets (exam_id, template_version_id, kind, code, issued_by) values (p_exam_id, p_version_id, 'generic', v_code, v_uid) returning id into v_id;
      v_issued := 1;
      sheet_id := v_id; code := v_code; kind := 'generic'; classroom_id := null; student_id := null; set_label := null; reused := false;
      return next;
    end if;
  elsif p_kind = 'personalized' then
    if p_set_mode is null or not (p_set_mode in ('none', 'rotate') or p_set_mode = any (v_sets)) then
      raise exception 'การกำหนดชุดข้อสอบไม่ถูกต้อง' using errcode = 'P0001';
    end if;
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
      ), seated as (
        -- the seat order is taken over the whole room so that printing a few students later gives the same sets
        select ro.*, row_number() over (partition by ro.classroom_id order by ro.number nulls last, ro.first_name, ro.student_id) as seat from roster ro
      )
      select * from seated se where p_student_ids is null or se.student_id = any (p_student_ids) order by se.classroom_id, se.seat
    loop
      v_label := case
        when cardinality(v_sets) = 0 or p_set_mode = 'none' then null
        when p_set_mode = 'rotate' then v_sets[((r.seat - 1) % cardinality(v_sets)) + 1]
        else p_set_mode end;
      select * into v_old from public.exam_sheets s
       where s.exam_id = p_exam_id and s.student_id = r.student_id and s.kind = 'personalized' and s.status = 'active' for update;
      if found and not p_reissue and v_old.template_version_id = p_version_id and v_old.set_label is not distinct from v_label
         and v_old.classroom_id is not distinct from r.classroom_id then
        v_reused := v_reused + 1;
        sheet_id := v_old.id; code := v_old.code; kind := 'personalized'; classroom_id := r.classroom_id; student_id := r.student_id; set_label := v_label; reused := true;
        return next;
        continue;
      end if;
      if found then
        update public.exam_sheets set status = 'void', void_reason = case when p_reissue then 'reissued' else 'replaced' end, voided_at = now() where id = v_old.id;
        v_voided := v_voided + 1;
      end if;
      v_code := public.new_exam_sheet_code();
      insert into public.exam_sheets (exam_id, template_version_id, kind, classroom_id, student_id, set_label, code, issued_by)
      values (p_exam_id, p_version_id, 'personalized', r.classroom_id, r.student_id, v_label, v_code, v_uid) returning id into v_id;
      v_issued := v_issued + 1;
      sheet_id := v_id; code := v_code; kind := 'personalized'; classroom_id := r.classroom_id; student_id := r.student_id; set_label := v_label; reused := false;
      return next;
    end loop;
  else
    raise exception 'ประเภทกระดาษคำตอบไม่ถูกต้อง' using errcode = 'P0001';
  end if;

  if v_issued > 0 or v_voided > 0 then
    insert into public.exam_audit_log (exam_id, actor_id, action, detail)
    values (p_exam_id, v_uid, 'sheets_issued', jsonb_build_object('kind', p_kind, 'template_version_id', p_version_id, 'issued', v_issued, 'reused', v_reused, 'voided', v_voided, 'set_mode', p_set_mode));
  end if;
end $$;
revoke all on function public.issue_exam_sheets(uuid, uuid, text, uuid[], uuid[], text, boolean) from public, anon;
grant execute on function public.issue_exam_sheets(uuid, uuid, text, uuid[], uuid[], text, boolean) to authenticated;

commit;
