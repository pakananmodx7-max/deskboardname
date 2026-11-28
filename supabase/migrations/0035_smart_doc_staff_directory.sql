-- KrunameClass / Class N — Universal Smart Document Studio, Phase 2:
-- School Profile, Organization Structure and Staff Directory
--
-- STATUS: PREPARED, NOT APPLIED. The owner runs it in the SQL Editor after
-- review: 0035_precheck.sql → this file → 0035_postcheck.sql.
-- Undo: 0035_rollback.sql. Runbook: docs/smart-documents/PRODUCTION_RUNBOOK_0035.md
--
-- Requires 0034 (installed on Production 2026-11-28). Uses from it only:
--   smart_doc_is_staff(), smart_doc_require_staff(), smart_doc_append_only().
-- Does NOT use public.app_settings (absent on Production) and does not
-- touch any table outside smart_doc_* except: one new private bucket row
-- (storage.buckets) and three policies on storage.objects scoped to it.
--
-- Adds (all new, prefix smart_doc_):
--   smart_doc_schools            school profile (name, logo, address, affiliation, letterhead, academic year)
--   smart_doc_school_members     who may read/edit a school's directory (school_admin | editor | viewer)
--   smart_doc_learning_areas     กลุ่มสาระการเรียนรู้
--   smart_doc_org_units          ฝ่ายงาน (hierarchical: parent_id)
--   smart_doc_staff              บุคลากร (account link optional)
--   smart_doc_staff_assignments  staff ↔ org unit (many-to-many, role in unit, primary flag)
--   smart_doc_staff_history      position/standing/status history (append-only)
--   smart_doc_school_signers     director / deputies / authorised signers
--   smart_doc_staff_imports      Excel import history
--   smart_doc_directory_audit    audit log (append-only)
--   bucket smart-doc-assets      school logo and other images (private)
--
-- Seeds only real defaults supplied by the owner: โรงเรียนสักงามวิทยา,
-- director นายสุริยา ปราณี, the four standard administrative divisions and
-- the eight learning areas. No sample/mock staff. All editable in the UI.
--
-- Access: everything requires smart_doc_is_staff() (0034 flag ON + teacher/
-- admin profile) AND membership of the school. Nobody is a member after
-- this migration: the owner adds themself with the one-line SQL in the
-- runbook. Staff rows are written only through RPCs that validate on the
-- server and record position history.

begin;

do $$
declare
  v_missing text[] := '{}';
begin
  if to_regclass('public.smart_doc_staff') is not null or to_regclass('public.smart_doc_schools') is not null then
    raise exception '0035 is already applied (smart_doc_staff exists). Nothing was changed.';
  end if;
  if to_regclass('public.smart_doc_settings') is null then v_missing := v_missing || 'migration 0034 (smart_doc_settings)'::text; end if;
  if to_regprocedure('public.smart_doc_is_staff()') is null then v_missing := v_missing || 'public.smart_doc_is_staff()'::text; end if;
  if to_regprocedure('public.smart_doc_require_staff()') is null then v_missing := v_missing || 'public.smart_doc_require_staff()'::text; end if;
  if to_regprocedure('public.smart_doc_append_only()') is null then v_missing := v_missing || 'public.smart_doc_append_only()'::text; end if;
  if to_regprocedure('public.set_updated_at()') is null then v_missing := v_missing || 'public.set_updated_at()'::text; end if;
  if to_regclass('public.profiles') is null then v_missing := v_missing || 'public.profiles'::text; end if;
  if to_regclass('storage.buckets') is null or to_regprocedure('storage.foldername(text)') is null then
    v_missing := v_missing || 'storage (buckets/foldername)'::text;
  end if;
  if cardinality(v_missing) > 0 then
    raise exception '0035 cannot run: missing %. Nothing was changed.', array_to_string(v_missing, ', ');
  end if;
end;
$$;

-- =====================================================================
-- 1. Tables
-- =====================================================================

create table public.smart_doc_schools (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  short_name text check (short_name is null or char_length(short_name) <= 60),
  logo_path text check (logo_path is null or logo_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,120}$'),
  address text check (address is null or char_length(address) <= 500),
  affiliation text check (affiliation is null or char_length(affiliation) <= 200),       -- สังกัด
  area_office text check (area_office is null or char_length(area_office) <= 200),       -- สพม./สพป.
  phone text check (phone is null or char_length(phone) <= 60),
  email text check (email is null or char_length(email) <= 200),
  website text check (website is null or char_length(website) <= 200),
  -- header lines / garuda / logo placement for templates: { "lines": [...], "showGaruda": true, ... }
  letterhead jsonb not null default '{}'::jsonb check (jsonb_typeof(letterhead) = 'object' and pg_column_size(letterhead) <= 16384),
  current_academic_year integer check (current_academic_year is null or current_academic_year between 2400 and 2800),
  current_semester text check (current_semester is null or current_semester in ('1', '2', '3')),
  default_numeral_style text not null default 'thai' check (default_numeral_style in ('thai', 'arabic')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.smart_doc_school_members (
  school_id uuid not null references public.smart_doc_schools (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('school_admin', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (school_id, profile_id)
);
create index smart_doc_school_members_profile_idx on public.smart_doc_school_members (profile_id);

create table public.smart_doc_learning_areas (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.smart_doc_schools (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (school_id, name)
);

create table public.smart_doc_org_units (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.smart_doc_schools (id) on delete cascade,
  parent_id uuid references public.smart_doc_org_units (id) on delete restrict,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 1000),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint smart_doc_org_units_not_self check (parent_id is null or parent_id <> id)
);
create index smart_doc_org_units_school_idx on public.smart_doc_org_units (school_id, parent_id, sort_order);
create unique index smart_doc_org_units_sibling_name_idx
  on public.smart_doc_org_units (school_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), name);

create table public.smart_doc_staff (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.smart_doc_schools (id) on delete cascade,
  profile_id uuid references public.profiles (id) on delete set null,
  prefix text not null default '' check (char_length(prefix) <= 60),                  -- คำนำหน้า / ยศ
  first_name text not null check (char_length(btrim(first_name)) between 1 and 100),
  last_name text not null check (char_length(btrim(last_name)) between 1 and 100),
  position text not null default '' check (char_length(position) <= 120),             -- ตำแหน่งทางราชการ
  civil_grade smallint check (civil_grade is null or civil_grade between 1 and 5),    -- คศ.
  academic_standing text check (academic_standing is null or academic_standing in
    ('ชำนาญการ', 'ชำนาญการพิเศษ', 'เชี่ยวชาญ', 'เชี่ยวชาญพิเศษ')),                       -- วิทยฐานะ
  staff_type text not null default 'civil_servant' check (staff_type in
    ('civil_servant', 'government_employee', 'contract_teacher', 'permanent_employee', 'temporary_employee', 'other')),
  learning_area_id uuid references public.smart_doc_learning_areas (id) on delete set null,
  work_status text not null default 'active' check (work_status in
    ('active', 'on_leave', 'transferred_out', 'retired', 'resigned', 'other')),
  employee_code text check (employee_code is null or char_length(btrim(employee_code)) between 1 and 40),
  note text not null default '' check (char_length(note) <= 1000),
  sort_order integer not null default 0,
  -- matching key for duplicate detection (spaces and case ignored)
  name_key text generated always as (lower(regexp_replace(first_name || last_name, '\s+', '', 'g'))) stored,
  created_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- คศ. and วิทยฐานะ apply to ข้าราชการครูและบุคลากรทางการศึกษา only
  constraint smart_doc_staff_grade_type check (
    (civil_grade is null and academic_standing is null) or staff_type = 'civil_servant')
);
create unique index smart_doc_staff_name_key_idx on public.smart_doc_staff (school_id, name_key);
create unique index smart_doc_staff_employee_code_idx on public.smart_doc_staff (school_id, employee_code) where employee_code is not null;
create unique index smart_doc_staff_profile_idx on public.smart_doc_staff (school_id, profile_id) where profile_id is not null;
create index smart_doc_staff_learning_area_idx on public.smart_doc_staff (learning_area_id);

create table public.smart_doc_staff_assignments (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.smart_doc_staff (id) on delete cascade,
  org_unit_id uuid not null references public.smart_doc_org_units (id) on delete cascade,
  role_in_unit text not null default '' check (char_length(role_in_unit) <= 120),   -- ตำแหน่งในฝ่ายงาน
  is_primary boolean not null default false,                                        -- ฝ่ายงานประจำ
  starts_on date,
  ends_on date,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (staff_id, org_unit_id, role_in_unit),
  constraint smart_doc_staff_assignments_dates check (starts_on is null or ends_on is null or starts_on <= ends_on)
);
create index smart_doc_staff_assignments_unit_idx on public.smart_doc_staff_assignments (org_unit_id, sort_order);

create table public.smart_doc_staff_history (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.smart_doc_staff (id) on delete cascade,
  effective_on date not null,
  prefix text not null,
  position text not null,
  civil_grade smallint,
  academic_standing text,
  staff_type text not null,
  work_status text not null,
  note text not null default '',
  recorded_by uuid references public.profiles (id) on delete set null,
  recorded_at timestamptz not null default now()
);
create index smart_doc_staff_history_staff_idx on public.smart_doc_staff_history (staff_id, effective_on desc, recorded_at desc);

create table public.smart_doc_school_signers (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.smart_doc_schools (id) on delete cascade,
  staff_id uuid not null references public.smart_doc_staff (id) on delete cascade,
  role text not null check (role in ('director', 'deputy_director', 'acting_director', 'authorized_signer')),
  signature_title text not null default '' check (char_length(signature_title) <= 200),   -- ตำแหน่งใต้ลายเซ็น
  is_default boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (school_id, staff_id, role)
);
create unique index smart_doc_school_signers_default_idx on public.smart_doc_school_signers (school_id) where is_default;

create table public.smart_doc_staff_imports (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.smart_doc_schools (id) on delete cascade,
  file_name text not null check (char_length(file_name) between 1 and 255),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  mapping jsonb not null default '{}'::jsonb check (jsonb_typeof(mapping) = 'object'),
  row_count integer not null check (row_count >= 0),
  inserted_count integer not null default 0,
  updated_count integer not null default 0,
  skipped_count integer not null default 0,
  results jsonb not null default '[]'::jsonb check (jsonb_typeof(results) = 'array'),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index smart_doc_staff_imports_school_idx on public.smart_doc_staff_imports (school_id, created_at desc);

create table public.smart_doc_directory_audit (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id uuid,
  school_id uuid,
  action text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),
  resource_type text not null check (resource_type in
    ('school', 'member', 'learning_area', 'org_unit', 'staff', 'assignment', 'signer', 'import')),
  resource_id uuid,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object')
);
create index smart_doc_directory_audit_school_idx on public.smart_doc_directory_audit (school_id, occurred_at desc);

-- =====================================================================
-- 2. Access helpers
-- =====================================================================

-- 'school_admin' | 'editor' | 'viewer' | null (flag off, not staff, or not a member)
create or replace function public.smart_doc_school_role(p_school_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case when public.smart_doc_is_staff() then
    (select m.role from public.smart_doc_school_members m where m.school_id = p_school_id and m.profile_id = auth.uid())
  end
$$;

create or replace function public.smart_doc_can_edit_school(p_school_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.smart_doc_school_role(p_school_id) in ('school_admin', 'editor'), false)
$$;

create or replace function public.smart_doc_staff_school(p_staff_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select school_id from public.smart_doc_staff where id = p_staff_id
$$;

create or replace function public.smart_doc_org_unit_school(p_org_unit_id uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select school_id from public.smart_doc_org_units where id = p_org_unit_id
$$;

-- Role for a storage object path "<school uuid>/<file>"; null for any other
-- path (never casts an arbitrary folder name, so it is safe to evaluate on
-- objects of other buckets).
create or replace function public.smart_doc_school_role_for_path(p_name text)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_folder text := (storage.foldername(p_name))[1];
begin
  if v_folder is null or v_folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  return public.smart_doc_school_role(v_folder::uuid);
end;
$$;

-- =====================================================================
-- 3. Server-side validation of a staff record (JSON from the client or an
--    import row). Same rules as src/features/smart-documents/directory/staff-validation.ts
-- =====================================================================

create or replace function public.smart_doc_validate_staff(p jsonb)
returns text[]
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_issues text[] := '{}';
  v_key text;
  v_allowed text[] := array['prefix', 'firstName', 'lastName', 'position', 'civilGrade', 'academicStanding', 'staffType',
                            'learningAreaId', 'workStatus', 'employeeCode', 'profileId', 'note', 'sortOrder'];
  v_type text := coalesce(p ->> 'staffType', 'civil_servant');
begin
  if jsonb_typeof(p) is distinct from 'object' then
    return array['ข้อมูลบุคลากรไม่ถูกต้อง'];
  end if;
  for v_key in select jsonb_object_keys(p) loop
    if not v_key = any (v_allowed) then
      v_issues := v_issues || format('ไม่รู้จักช่อง %s', v_key);
    end if;
  end loop;
  if coalesce(btrim(p ->> 'firstName'), '') = '' then v_issues := v_issues || 'กรุณากรอกชื่อ'::text; end if;
  if coalesce(btrim(p ->> 'lastName'), '') = '' then v_issues := v_issues || 'กรุณากรอกนามสกุล'::text; end if;
  if char_length(coalesce(p ->> 'firstName', '')) > 100 or char_length(coalesce(p ->> 'lastName', '')) > 100 then
    v_issues := v_issues || 'ชื่อหรือนามสกุลยาวเกิน 100 ตัวอักษร'::text;
  end if;
  if char_length(coalesce(p ->> 'prefix', '')) > 60 then v_issues := v_issues || 'คำนำหน้ายาวเกิน 60 ตัวอักษร'::text; end if;
  if char_length(coalesce(p ->> 'position', '')) > 120 then v_issues := v_issues || 'ตำแหน่งยาวเกิน 120 ตัวอักษร'::text; end if;
  if v_type not in ('civil_servant', 'government_employee', 'contract_teacher', 'permanent_employee', 'temporary_employee', 'other') then
    v_issues := v_issues || format('ประเภทบุคลากรไม่ถูกต้อง: %s', v_type);
  end if;
  if p ? 'workStatus' and p ->> 'workStatus' is not null
     and p ->> 'workStatus' not in ('active', 'on_leave', 'transferred_out', 'retired', 'resigned', 'other') then
    v_issues := v_issues || format('สถานะการปฏิบัติงานไม่ถูกต้อง: %s', p ->> 'workStatus');
  end if;
  if p ? 'civilGrade' and p -> 'civilGrade' <> 'null'::jsonb then
    if jsonb_typeof(p -> 'civilGrade') <> 'number' or (p ->> 'civilGrade')::numeric not in (1, 2, 3, 4, 5) then
      v_issues := v_issues || 'ระดับ คศ. ต้องเป็น 1–5'::text;
    elsif v_type <> 'civil_servant' then
      v_issues := v_issues || 'ระดับ คศ. ใช้กับข้าราชการครูและบุคลากรทางการศึกษาเท่านั้น'::text;
    end if;
  end if;
  if p ? 'academicStanding' and p -> 'academicStanding' <> 'null'::jsonb then
    if p ->> 'academicStanding' not in ('ชำนาญการ', 'ชำนาญการพิเศษ', 'เชี่ยวชาญ', 'เชี่ยวชาญพิเศษ') then
      v_issues := v_issues || format('วิทยฐานะไม่ถูกต้อง: %s', p ->> 'academicStanding');
    elsif v_type <> 'civil_servant' then
      v_issues := v_issues || 'วิทยฐานะใช้กับข้าราชการครูและบุคลากรทางการศึกษาเท่านั้น'::text;
    end if;
  end if;
  if p ? 'employeeCode' and p -> 'employeeCode' <> 'null'::jsonb and char_length(btrim(p ->> 'employeeCode')) not between 1 and 40 then
    v_issues := v_issues || 'เลขประจำตัวต้องยาว 1–40 ตัวอักษร'::text;
  end if;
  if p ? 'sortOrder' and p -> 'sortOrder' <> 'null'::jsonb
     and (jsonb_typeof(p -> 'sortOrder') <> 'number' or (p ->> 'sortOrder')::numeric <> trunc((p ->> 'sortOrder')::numeric)
          or abs((p ->> 'sortOrder')::numeric) > 1000000) then
    v_issues := v_issues || 'ลำดับต้องเป็นจำนวนเต็ม'::text;
  end if;
  if char_length(coalesce(p ->> 'note', '')) > 1000 then v_issues := v_issues || 'หมายเหตุยาวเกิน 1000 ตัวอักษร'::text; end if;
  if p ? 'learningAreaId' and p -> 'learningAreaId' <> 'null'::jsonb and (p ->> 'learningAreaId') !~ '^[0-9a-f-]{36}$' then
    v_issues := v_issues || 'กลุ่มสาระไม่ถูกต้อง'::text;
  end if;
  if p ? 'profileId' and p -> 'profileId' <> 'null'::jsonb and (p ->> 'profileId') !~ '^[0-9a-f-]{36}$' then
    v_issues := v_issues || 'บัญชีที่เชื่อมไม่ถูกต้อง'::text;
  end if;
  return v_issues;
end;
$$;

-- =====================================================================
-- 4. Audit + integrity triggers
-- =====================================================================

create or replace function public.smart_doc_directory_log(
  p_action text, p_resource_type text, p_resource_id uuid, p_school_id uuid, p_details jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into public.smart_doc_directory_audit (actor_id, school_id, action, resource_type, resource_id, details)
  values (auth.uid(), p_school_id, p_action, p_resource_type, p_resource_id, coalesce(p_details, '{}'::jsonb))
$$;

create or replace function public.smart_doc_directory_audit_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row record;
  v_op text := lower(tg_op);
  v_type text;
  v_school uuid;
  v_id uuid;
  v_details jsonb := '{}'::jsonb;
begin
  if tg_op = 'DELETE' then v_row := old; else v_row := new; end if;
  if tg_table_name = 'smart_doc_schools' then
    v_type := 'school'; v_school := v_row.id; v_id := v_row.id; v_details := jsonb_build_object('name', v_row.name);
  elsif tg_table_name = 'smart_doc_school_members' then
    v_type := 'member'; v_school := v_row.school_id; v_id := v_row.profile_id; v_details := jsonb_build_object('role', v_row.role);
  elsif tg_table_name = 'smart_doc_learning_areas' then
    v_type := 'learning_area'; v_school := v_row.school_id; v_id := v_row.id; v_details := jsonb_build_object('name', v_row.name);
  elsif tg_table_name = 'smart_doc_org_units' then
    v_type := 'org_unit'; v_school := v_row.school_id; v_id := v_row.id;
    v_details := jsonb_build_object('name', v_row.name, 'parent_id', v_row.parent_id);
  elsif tg_table_name = 'smart_doc_staff' then
    v_type := 'staff'; v_school := v_row.school_id; v_id := v_row.id;
    v_details := jsonb_build_object('name', btrim(v_row.prefix || v_row.first_name || ' ' || v_row.last_name), 'position', v_row.position);
  elsif tg_table_name = 'smart_doc_staff_assignments' then
    v_type := 'assignment'; v_school := public.smart_doc_org_unit_school(v_row.org_unit_id); v_id := v_row.id;
    v_details := jsonb_build_object('staff_id', v_row.staff_id, 'org_unit_id', v_row.org_unit_id, 'role_in_unit', v_row.role_in_unit);
  elsif tg_table_name = 'smart_doc_school_signers' then
    v_type := 'signer'; v_school := v_row.school_id; v_id := v_row.id;
    v_details := jsonb_build_object('staff_id', v_row.staff_id, 'role', v_row.role);
  elsif tg_table_name = 'smart_doc_staff_imports' then
    v_type := 'import'; v_school := v_row.school_id; v_id := v_row.id;
    v_details := jsonb_build_object('file_name', v_row.file_name, 'inserted', v_row.inserted_count, 'updated', v_row.updated_count);
  else
    return null;
  end if;
  perform public.smart_doc_directory_log(v_type || '.' || v_op, v_type, v_id, v_school, v_details);
  return null;
end;
$$;

-- org units: parent in the same school, no cycles, at most 8 levels
create or replace function public.smart_doc_org_units_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cursor uuid := new.parent_id;
  v_depth integer := 0;
begin
  if tg_op = 'UPDATE' and new.school_id is distinct from old.school_id then
    raise exception 'ย้ายฝ่ายงานข้ามโรงเรียนไม่ได้' using errcode = '42501';
  end if;
  while v_cursor is not null loop
    if v_cursor = new.id then
      raise exception 'โครงสร้างฝ่ายงานวนซ้ำ (ฝ่ายเป็นฝ่ายย่อยของตัวเอง)' using errcode = '22023';
    end if;
    v_depth := v_depth + 1;
    if v_depth > 8 then
      raise exception 'โครงสร้างฝ่ายงานลึกเกิน 8 ระดับ' using errcode = '22023';
    end if;
    if public.smart_doc_org_unit_school(v_cursor) is distinct from new.school_id then
      raise exception 'ฝ่ายงานหลักต้องอยู่ในโรงเรียนเดียวกัน' using errcode = '22023';
    end if;
    select parent_id into v_cursor from public.smart_doc_org_units where id = v_cursor;
  end loop;
  return new;
end;
$$;

-- assignments and signers: both sides in the same school
create or replace function public.smart_doc_same_school_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_table_name = 'smart_doc_staff_assignments' then
    if public.smart_doc_staff_school(new.staff_id) is distinct from public.smart_doc_org_unit_school(new.org_unit_id) then
      raise exception 'บุคลากรและฝ่ายงานต้องอยู่ในโรงเรียนเดียวกัน' using errcode = '22023';
    end if;
  elsif tg_table_name = 'smart_doc_school_signers' then
    if public.smart_doc_staff_school(new.staff_id) is distinct from new.school_id then
      raise exception 'ผู้ลงนามต้องเป็นบุคลากรของโรงเรียนนี้' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

-- a school always keeps at least one school_admin
create or replace function public.smart_doc_members_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.role = 'school_admin' and (tg_op = 'DELETE' or new.role <> 'school_admin')
     and auth.uid() is not null
     and not exists (select 1 from public.smart_doc_school_members m
                     where m.school_id = old.school_id and m.role = 'school_admin' and m.profile_id <> old.profile_id) then
    raise exception 'ต้องมีผู้ดูแลโรงเรียนอย่างน้อยหนึ่งคน' using errcode = '22023';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger smart_doc_org_units_guard before insert or update on public.smart_doc_org_units
  for each row execute function public.smart_doc_org_units_guard();
create trigger smart_doc_staff_assignments_guard before insert or update on public.smart_doc_staff_assignments
  for each row execute function public.smart_doc_same_school_guard();
create trigger smart_doc_school_signers_guard before insert or update on public.smart_doc_school_signers
  for each row execute function public.smart_doc_same_school_guard();
create trigger smart_doc_school_members_guard before update or delete on public.smart_doc_school_members
  for each row execute function public.smart_doc_members_guard();
create trigger smart_doc_staff_history_append_only before update on public.smart_doc_staff_history
  for each row execute function public.smart_doc_append_only();
create trigger smart_doc_directory_audit_append_only before update or delete on public.smart_doc_directory_audit
  for each row execute function public.smart_doc_append_only();

create trigger set_smart_doc_schools_updated_at before update on public.smart_doc_schools
  for each row execute function public.set_updated_at();
create trigger set_smart_doc_org_units_updated_at before update on public.smart_doc_org_units
  for each row execute function public.set_updated_at();
create trigger set_smart_doc_staff_updated_at before update on public.smart_doc_staff
  for each row execute function public.set_updated_at();

create trigger smart_doc_schools_audit after update on public.smart_doc_schools
  for each row execute function public.smart_doc_directory_audit_trigger();
create trigger smart_doc_school_members_audit after insert or update or delete on public.smart_doc_school_members
  for each row execute function public.smart_doc_directory_audit_trigger();
create trigger smart_doc_learning_areas_audit after insert or update or delete on public.smart_doc_learning_areas
  for each row execute function public.smart_doc_directory_audit_trigger();
create trigger smart_doc_org_units_audit after insert or update or delete on public.smart_doc_org_units
  for each row execute function public.smart_doc_directory_audit_trigger();
create trigger smart_doc_staff_audit after insert or update or delete on public.smart_doc_staff
  for each row execute function public.smart_doc_directory_audit_trigger();
create trigger smart_doc_staff_assignments_audit after insert or update or delete on public.smart_doc_staff_assignments
  for each row execute function public.smart_doc_directory_audit_trigger();
create trigger smart_doc_school_signers_audit after insert or update or delete on public.smart_doc_school_signers
  for each row execute function public.smart_doc_directory_audit_trigger();
create trigger smart_doc_staff_imports_audit after insert on public.smart_doc_staff_imports
  for each row execute function public.smart_doc_directory_audit_trigger();

-- =====================================================================
-- 5. RPCs — the only write path for staff and imports
-- =====================================================================

-- Insert (p_staff_id null) or update one staff member. Records a history row
-- whenever prefix/position/grade/standing/type/status changes (and on insert).
create or replace function public.smart_doc_save_staff(
  p_school_id uuid, p_staff_id uuid, p_data jsonb, p_effective_on date default null, p_history_note text default null)
returns public.smart_doc_staff
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.smart_doc_require_staff();
  v_issues text[];
  v_old public.smart_doc_staff;
  v_new public.smart_doc_staff;
  v_profile uuid := nullif(p_data ->> 'profileId', '')::uuid;
  v_area uuid := nullif(p_data ->> 'learningAreaId', '')::uuid;
begin
  if not public.smart_doc_can_edit_school(p_school_id) then
    raise exception 'คุณไม่มีสิทธิ์แก้ไขทะเบียนบุคลากรของโรงเรียนนี้' using errcode = '42501';
  end if;
  v_issues := public.smart_doc_validate_staff(p_data);
  if cardinality(v_issues) > 0 then
    raise exception '%', v_issues[1] using errcode = '22023', hint = 'smart_doc_validation_failed',
      detail = array_to_string(v_issues, ' | ');
  end if;
  if v_area is not null and not exists (select 1 from public.smart_doc_learning_areas where id = v_area and school_id = p_school_id) then
    raise exception 'ไม่พบกลุ่มสาระนี้ในโรงเรียน' using errcode = '22023', hint = 'smart_doc_validation_failed';
  end if;
  if v_profile is not null and not exists (select 1 from public.profiles where id = v_profile and role in ('teacher', 'admin')) then
    raise exception 'เชื่อมได้เฉพาะบัญชีครูหรือผู้ดูแล' using errcode = '22023', hint = 'smart_doc_validation_failed';
  end if;

  if p_staff_id is null then
    insert into public.smart_doc_staff (school_id, profile_id, prefix, first_name, last_name, position, civil_grade, academic_standing,
      staff_type, learning_area_id, work_status, employee_code, note, sort_order, created_by, updated_by)
    values (p_school_id, v_profile, coalesce(btrim(p_data ->> 'prefix'), ''), btrim(p_data ->> 'firstName'), btrim(p_data ->> 'lastName'),
      coalesce(btrim(p_data ->> 'position'), ''), ((p_data ->> 'civilGrade')::numeric)::smallint, nullif(p_data ->> 'academicStanding', ''),
      coalesce(p_data ->> 'staffType', 'civil_servant'), v_area, coalesce(p_data ->> 'workStatus', 'active'),
      nullif(btrim(coalesce(p_data ->> 'employeeCode', '')), ''), coalesce(p_data ->> 'note', ''),
      coalesce(((p_data ->> 'sortOrder')::numeric)::integer, 0), v_uid, v_uid)
    returning * into v_new;
  else
    select * into v_old from public.smart_doc_staff where id = p_staff_id and school_id = p_school_id for update;
    if not found then
      raise exception 'ไม่พบบุคลากร' using errcode = 'P0002';
    end if;
    update public.smart_doc_staff set
      profile_id = v_profile,
      prefix = coalesce(btrim(p_data ->> 'prefix'), ''),
      first_name = btrim(p_data ->> 'firstName'),
      last_name = btrim(p_data ->> 'lastName'),
      position = coalesce(btrim(p_data ->> 'position'), ''),
      civil_grade = ((p_data ->> 'civilGrade')::numeric)::smallint,
      academic_standing = nullif(p_data ->> 'academicStanding', ''),
      staff_type = coalesce(p_data ->> 'staffType', 'civil_servant'),
      learning_area_id = v_area,
      work_status = coalesce(p_data ->> 'workStatus', 'active'),
      employee_code = nullif(btrim(coalesce(p_data ->> 'employeeCode', '')), ''),
      note = coalesce(p_data ->> 'note', ''),
      sort_order = coalesce(((p_data ->> 'sortOrder')::numeric)::integer, v_old.sort_order),
      updated_by = v_uid
    where id = p_staff_id
    returning * into v_new;
  end if;

  if p_staff_id is null
     or (v_old.prefix, v_old.position, v_old.civil_grade, v_old.academic_standing, v_old.staff_type, v_old.work_status)
        is distinct from (v_new.prefix, v_new.position, v_new.civil_grade, v_new.academic_standing, v_new.staff_type, v_new.work_status) then
    insert into public.smart_doc_staff_history (staff_id, effective_on, prefix, position, civil_grade, academic_standing, staff_type,
      work_status, note, recorded_by)
    values (v_new.id, coalesce(p_effective_on, current_date), v_new.prefix, v_new.position, v_new.civil_grade, v_new.academic_standing,
      v_new.staff_type, v_new.work_status, coalesce(p_history_note, ''), v_uid);
  end if;
  return v_new;
exception
  when unique_violation then
    raise exception 'มีบุคลากรชื่อนี้ เลขประจำตัวนี้ หรือบัญชีนี้อยู่แล้ว' using errcode = '23505', hint = 'smart_doc_duplicate';
end;
$$;

create or replace function public.smart_doc_delete_staff(p_staff_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_school uuid;
begin
  perform public.smart_doc_require_staff();
  v_school := public.smart_doc_staff_school(p_staff_id);
  if v_school is null or not public.smart_doc_can_edit_school(v_school) then
    raise exception 'ไม่พบบุคลากร หรือคุณไม่มีสิทธิ์' using errcode = '42501';
  end if;
  delete from public.smart_doc_staff where id = p_staff_id;
end;
$$;

-- Find a Class N account to link (exact e-mail, teacher/admin only).
create or replace function public.smart_doc_find_profile(p_school_id uuid, p_email text)
returns table (id uuid, display_name text, email text, role text)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.smart_doc_require_staff();
  if not public.smart_doc_can_edit_school(p_school_id) then
    raise exception 'คุณไม่มีสิทธิ์' using errcode = '42501';
  end if;
  return query
    select p.id, p.display_name, p.email, p.role
    from public.profiles p
    where lower(p.email) = lower(btrim(p_email)) and p.role in ('teacher', 'admin')
    limit 1;
end;
$$;

-- Excel import. p_rows: [{ "row": 2, "data": {staff fields}, "units": [{"name": "...", "role": "...", "primary": true}],
--                          "learningArea": "ภาษาไทย" }]
-- Matching: employeeCode first, then name (spaces/case ignored). Duplicates inside the file are errors.
-- p_dry_run = true returns the plan without writing (used for the preview).
-- A real run writes only when there is no error row, in one transaction.
create or replace function public.smart_doc_import_staff(
  p_school_id uuid, p_file_name text, p_sha256 text, p_mapping jsonb, p_rows jsonb, p_dry_run boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.smart_doc_require_staff();
  v_item jsonb;
  v_data jsonb;
  v_issues text[];
  v_results jsonb := '[]'::jsonb;
  v_seen_keys text[] := '{}';
  v_seen_codes text[] := '{}';
  v_key text;
  v_code text;
  v_existing uuid;
  v_action text;
  v_area uuid;
  v_unit jsonb;
  v_unit_id uuid;
  v_ins integer := 0;
  v_upd integer := 0;
  v_err integer := 0;
  v_saved public.smart_doc_staff;
  v_import_id uuid;
begin
  if not public.smart_doc_can_edit_school(p_school_id) then
    raise exception 'คุณไม่มีสิทธิ์นำเข้าข้อมูลของโรงเรียนนี้' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'ไม่มีข้อมูลที่จะนำเข้า' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 2000 or pg_column_size(p_rows) > 4194304 then
    raise exception 'นำเข้าได้ครั้งละไม่เกิน 2,000 แถว' using errcode = '22023';
  end if;

  -- pass 1: validate and plan every row
  for v_item in select value from jsonb_array_elements(p_rows) loop
    v_data := coalesce(v_item -> 'data', '{}'::jsonb);
    v_issues := public.smart_doc_validate_staff(v_data);
    v_area := null;
    if coalesce(v_item ->> 'learningArea', '') <> '' then
      select id into v_area from public.smart_doc_learning_areas
      where school_id = p_school_id and lower(btrim(name)) = lower(btrim(v_item ->> 'learningArea'));
      if v_area is null then v_issues := v_issues || format('ไม่พบกลุ่มสาระ "%s"', v_item ->> 'learningArea'); end if;
    end if;
    for v_unit in select value from jsonb_array_elements(coalesce(v_item -> 'units', '[]'::jsonb)) loop
      if not exists (select 1 from public.smart_doc_org_units where school_id = p_school_id and lower(btrim(name)) = lower(btrim(v_unit ->> 'name'))) then
        v_issues := v_issues || format('ไม่พบฝ่ายงาน "%s"', v_unit ->> 'name');
      end if;
    end loop;

    v_key := lower(regexp_replace(coalesce(v_data ->> 'firstName', '') || coalesce(v_data ->> 'lastName', ''), '\s+', '', 'g'));
    v_code := nullif(btrim(coalesce(v_data ->> 'employeeCode', '')), '');
    if v_key <> '' and v_key = any (v_seen_keys) then v_issues := v_issues || 'ชื่อซ้ำกับแถวอื่นในไฟล์'::text; end if;
    if v_code is not null and v_code = any (v_seen_codes) then v_issues := v_issues || 'เลขประจำตัวซ้ำกับแถวอื่นในไฟล์'::text; end if;
    v_seen_keys := v_seen_keys || v_key;
    if v_code is not null then v_seen_codes := v_seen_codes || v_code; end if;

    v_existing := null;
    if v_code is not null then
      select id into v_existing from public.smart_doc_staff where school_id = p_school_id and employee_code = v_code;
    end if;
    if v_existing is null and v_key <> '' then
      select id into v_existing from public.smart_doc_staff where school_id = p_school_id and name_key = v_key;
    end if;

    v_action := case when cardinality(v_issues) > 0 then 'error' when v_existing is null then 'insert' else 'update' end;
    if v_action = 'error' then v_err := v_err + 1; elsif v_action = 'insert' then v_ins := v_ins + 1; else v_upd := v_upd + 1; end if;
    v_results := v_results || jsonb_build_object('row', v_item -> 'row', 'action', v_action, 'staffId', v_existing,
      'issues', to_jsonb(v_issues), 'areaId', v_area);
  end loop;

  if p_dry_run or v_err > 0 then
    if not p_dry_run then
      raise exception 'มี % แถวที่ไม่ถูกต้อง — แก้ไขหรือนำออกก่อนนำเข้า', v_err using errcode = '22023', hint = 'smart_doc_validation_failed';
    end if;
    return jsonb_build_object('dryRun', true, 'insert', v_ins, 'update', v_upd, 'error', v_err, 'rows', v_results);
  end if;

  -- pass 2: write (same transaction; any failure rolls back everything)
  for v_item, v_unit in
    select r.value, res.value
    from jsonb_array_elements(p_rows) with ordinality r(value, i)
    join jsonb_array_elements(v_results) with ordinality res(value, j) on r.i = res.j
  loop
    v_data := (coalesce(v_item -> 'data', '{}'::jsonb) - 'learningAreaId')
      || case when v_unit ->> 'areaId' is not null then jsonb_build_object('learningAreaId', v_unit ->> 'areaId') else '{}'::jsonb end;
    v_saved := public.smart_doc_save_staff(p_school_id, nullif(v_unit ->> 'staffId', '')::uuid, v_data, current_date,
      format('นำเข้าจาก %s', p_file_name));
    for v_unit_id, v_key, v_action in
      select u.id, coalesce(x.value ->> 'role', ''), coalesce(x.value ->> 'primary', 'false')
      from jsonb_array_elements(coalesce(v_item -> 'units', '[]'::jsonb)) x
      join public.smart_doc_org_units u on u.school_id = p_school_id and lower(btrim(u.name)) = lower(btrim(x.value ->> 'name'))
    loop
      insert into public.smart_doc_staff_assignments (staff_id, org_unit_id, role_in_unit, is_primary)
      values (v_saved.id, v_unit_id, v_key, v_action = 'true')
      on conflict (staff_id, org_unit_id, role_in_unit) do update set is_primary = excluded.is_primary;
    end loop;
  end loop;

  insert into public.smart_doc_staff_imports (school_id, file_name, sha256, mapping, row_count, inserted_count, updated_count, skipped_count, results, created_by)
  values (p_school_id, btrim(p_file_name), nullif(p_sha256, ''), coalesce(p_mapping, '{}'::jsonb), jsonb_array_length(p_rows), v_ins, v_upd, 0, v_results, v_uid)
  returning id into v_import_id;

  return jsonb_build_object('dryRun', false, 'importId', v_import_id, 'insert', v_ins, 'update', v_upd, 'error', 0, 'rows', v_results);
end;
$$;

-- =====================================================================
-- 6. Row Level Security
-- =====================================================================

alter table public.smart_doc_schools enable row level security;
alter table public.smart_doc_school_members enable row level security;
alter table public.smart_doc_learning_areas enable row level security;
alter table public.smart_doc_org_units enable row level security;
alter table public.smart_doc_staff enable row level security;
alter table public.smart_doc_staff_assignments enable row level security;
alter table public.smart_doc_staff_history enable row level security;
alter table public.smart_doc_school_signers enable row level security;
alter table public.smart_doc_staff_imports enable row level security;
alter table public.smart_doc_directory_audit enable row level security;

create policy smart_doc_schools_select on public.smart_doc_schools
  for select to authenticated using (public.smart_doc_school_role(id) is not null);
create policy smart_doc_schools_update on public.smart_doc_schools
  for update to authenticated using (public.smart_doc_can_edit_school(id)) with check (public.smart_doc_can_edit_school(id));

create policy smart_doc_school_members_select on public.smart_doc_school_members
  for select to authenticated
  using (public.smart_doc_is_staff() and (profile_id = auth.uid() or public.smart_doc_school_role(school_id) = 'school_admin'));
create policy smart_doc_school_members_insert on public.smart_doc_school_members
  for insert to authenticated with check (public.smart_doc_school_role(school_id) = 'school_admin');
create policy smart_doc_school_members_update on public.smart_doc_school_members
  for update to authenticated
  using (public.smart_doc_school_role(school_id) = 'school_admin') with check (public.smart_doc_school_role(school_id) = 'school_admin');
create policy smart_doc_school_members_delete on public.smart_doc_school_members
  for delete to authenticated using (public.smart_doc_school_role(school_id) = 'school_admin');

create policy smart_doc_learning_areas_select on public.smart_doc_learning_areas
  for select to authenticated using (public.smart_doc_school_role(school_id) is not null);
create policy smart_doc_learning_areas_insert on public.smart_doc_learning_areas
  for insert to authenticated with check (public.smart_doc_can_edit_school(school_id));
create policy smart_doc_learning_areas_update on public.smart_doc_learning_areas
  for update to authenticated using (public.smart_doc_can_edit_school(school_id)) with check (public.smart_doc_can_edit_school(school_id));
create policy smart_doc_learning_areas_delete on public.smart_doc_learning_areas
  for delete to authenticated using (public.smart_doc_can_edit_school(school_id));

create policy smart_doc_org_units_select on public.smart_doc_org_units
  for select to authenticated using (public.smart_doc_school_role(school_id) is not null);
create policy smart_doc_org_units_insert on public.smart_doc_org_units
  for insert to authenticated with check (public.smart_doc_can_edit_school(school_id));
create policy smart_doc_org_units_update on public.smart_doc_org_units
  for update to authenticated using (public.smart_doc_can_edit_school(school_id)) with check (public.smart_doc_can_edit_school(school_id));
create policy smart_doc_org_units_delete on public.smart_doc_org_units
  for delete to authenticated using (public.smart_doc_can_edit_school(school_id));

create policy smart_doc_staff_select on public.smart_doc_staff
  for select to authenticated using (public.smart_doc_school_role(school_id) is not null);

create policy smart_doc_staff_assignments_select on public.smart_doc_staff_assignments
  for select to authenticated using (public.smart_doc_school_role(public.smart_doc_staff_school(staff_id)) is not null);
create policy smart_doc_staff_assignments_insert on public.smart_doc_staff_assignments
  for insert to authenticated with check (public.smart_doc_can_edit_school(public.smart_doc_staff_school(staff_id)));
create policy smart_doc_staff_assignments_update on public.smart_doc_staff_assignments
  for update to authenticated
  using (public.smart_doc_can_edit_school(public.smart_doc_staff_school(staff_id)))
  with check (public.smart_doc_can_edit_school(public.smart_doc_staff_school(staff_id)));
create policy smart_doc_staff_assignments_delete on public.smart_doc_staff_assignments
  for delete to authenticated using (public.smart_doc_can_edit_school(public.smart_doc_staff_school(staff_id)));

create policy smart_doc_staff_history_select on public.smart_doc_staff_history
  for select to authenticated using (public.smart_doc_school_role(public.smart_doc_staff_school(staff_id)) is not null);

create policy smart_doc_school_signers_select on public.smart_doc_school_signers
  for select to authenticated using (public.smart_doc_school_role(school_id) is not null);
create policy smart_doc_school_signers_insert on public.smart_doc_school_signers
  for insert to authenticated with check (public.smart_doc_can_edit_school(school_id));
create policy smart_doc_school_signers_update on public.smart_doc_school_signers
  for update to authenticated using (public.smart_doc_can_edit_school(school_id)) with check (public.smart_doc_can_edit_school(school_id));
create policy smart_doc_school_signers_delete on public.smart_doc_school_signers
  for delete to authenticated using (public.smart_doc_can_edit_school(school_id));

create policy smart_doc_staff_imports_select on public.smart_doc_staff_imports
  for select to authenticated using (public.smart_doc_school_role(school_id) is not null);

create policy smart_doc_directory_audit_select on public.smart_doc_directory_audit
  for select to authenticated using (public.smart_doc_school_role(school_id) in ('school_admin', 'editor'));

-- =====================================================================
-- 7. Privileges (narrow Supabase's default grants)
-- =====================================================================

revoke all on table
  public.smart_doc_schools, public.smart_doc_school_members, public.smart_doc_learning_areas, public.smart_doc_org_units,
  public.smart_doc_staff, public.smart_doc_staff_assignments, public.smart_doc_staff_history, public.smart_doc_school_signers,
  public.smart_doc_staff_imports, public.smart_doc_directory_audit
from anon, authenticated;

grant select on table
  public.smart_doc_schools, public.smart_doc_school_members, public.smart_doc_learning_areas, public.smart_doc_org_units,
  public.smart_doc_staff, public.smart_doc_staff_assignments, public.smart_doc_staff_history, public.smart_doc_school_signers,
  public.smart_doc_staff_imports, public.smart_doc_directory_audit
to authenticated;

grant update (name, short_name, logo_path, address, affiliation, area_office, phone, email, website, letterhead,
              current_academic_year, current_semester, default_numeral_style) on public.smart_doc_schools to authenticated;
grant insert (school_id, profile_id, role), update (role), delete on public.smart_doc_school_members to authenticated;
grant insert (school_id, name, sort_order, is_active), update (name, sort_order, is_active), delete on public.smart_doc_learning_areas to authenticated;
grant insert (school_id, parent_id, name, description, sort_order, is_active),
      update (parent_id, name, description, sort_order, is_active), delete on public.smart_doc_org_units to authenticated;
grant insert (staff_id, org_unit_id, role_in_unit, is_primary, starts_on, ends_on, sort_order),
      update (role_in_unit, is_primary, starts_on, ends_on, sort_order), delete on public.smart_doc_staff_assignments to authenticated;
grant insert (school_id, staff_id, role, signature_title, is_default, sort_order),
      update (role, signature_title, is_default, sort_order), delete on public.smart_doc_school_signers to authenticated;

revoke all on sequence public.smart_doc_directory_audit_id_seq from anon, authenticated;

revoke all on function
  public.smart_doc_school_role(uuid), public.smart_doc_school_role_for_path(text), public.smart_doc_can_edit_school(uuid), public.smart_doc_staff_school(uuid),
  public.smart_doc_org_unit_school(uuid), public.smart_doc_validate_staff(jsonb),
  public.smart_doc_directory_log(text, text, uuid, uuid, jsonb), public.smart_doc_directory_audit_trigger(),
  public.smart_doc_org_units_guard(), public.smart_doc_same_school_guard(), public.smart_doc_members_guard(),
  public.smart_doc_save_staff(uuid, uuid, jsonb, date, text), public.smart_doc_delete_staff(uuid),
  public.smart_doc_find_profile(uuid, text), public.smart_doc_import_staff(uuid, text, text, jsonb, jsonb, boolean)
from public, anon, authenticated;

-- helpers used inside policies + the RPCs
grant execute on function
  public.smart_doc_school_role(uuid), public.smart_doc_school_role_for_path(text), public.smart_doc_can_edit_school(uuid), public.smart_doc_staff_school(uuid),
  public.smart_doc_org_unit_school(uuid),
  public.smart_doc_save_staff(uuid, uuid, jsonb, date, text), public.smart_doc_delete_staff(uuid),
  public.smart_doc_find_profile(uuid, text), public.smart_doc_import_staff(uuid, text, text, jsonb, jsonb, boolean)
to authenticated;

-- =====================================================================
-- 8. Storage: private bucket for the school logo and other images
--    Path: <school id>/<file>
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('smart-doc-assets', 'smart-doc-assets', false, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy smart_doc_assets_select on storage.objects
  for select to authenticated
  using (bucket_id = 'smart-doc-assets' and public.smart_doc_school_role_for_path(name) is not null);
create policy smart_doc_assets_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'smart-doc-assets' and public.smart_doc_school_role_for_path(name) in ('school_admin', 'editor'));
create policy smart_doc_assets_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'smart-doc-assets' and public.smart_doc_school_role_for_path(name) in ('school_admin', 'editor'));

-- =====================================================================
-- 9. Real defaults supplied by the owner (editable in the UI)
-- =====================================================================

do $$
declare
  v_school uuid;
  v_director uuid;
  v_name text;
  v_order integer := 0;
begin
  insert into public.smart_doc_schools (name, short_name, current_academic_year, current_semester, letterhead)
  values ('โรงเรียนสักงามวิทยา', 'สักงามวิทยา', 2569, '2',
          jsonb_build_object('lines', jsonb_build_array('โรงเรียนสักงามวิทยา'), 'showGaruda', true, 'showLogo', true))
  returning id into v_school;

  foreach v_name in array array['ฝ่ายบริหารวิชาการ', 'ฝ่ายบริหารงานบุคคล', 'ฝ่ายบริหารงบประมาณ', 'ฝ่ายบริหารทั่วไป'] loop
    v_order := v_order + 10;
    insert into public.smart_doc_org_units (school_id, name, sort_order) values (v_school, v_name, v_order);
  end loop;

  v_order := 0;
  foreach v_name in array array['ภาษาไทย', 'คณิตศาสตร์', 'วิทยาศาสตร์และเทคโนโลยี', 'สังคมศึกษา ศาสนา และวัฒนธรรม',
                                'สุขศึกษาและพลศึกษา', 'ศิลปะ', 'การงานอาชีพ', 'ภาษาต่างประเทศ'] loop
    v_order := v_order + 10;
    insert into public.smart_doc_learning_areas (school_id, name, sort_order) values (v_school, v_name, v_order);
  end loop;

  insert into public.smart_doc_staff (school_id, prefix, first_name, last_name, position, staff_type, sort_order)
  values (v_school, 'นาย', 'สุริยา', 'ปราณี', 'ผู้อำนวยการโรงเรียนสักงามวิทยา', 'civil_servant', 1)
  returning id into v_director;
  insert into public.smart_doc_staff_history (staff_id, effective_on, prefix, position, civil_grade, academic_standing, staff_type, work_status, note)
  values (v_director, current_date, 'นาย', 'ผู้อำนวยการโรงเรียนสักงามวิทยา', null, null, 'civil_servant', 'active', 'ค่าเริ่มต้นจาก migration 0035');
  insert into public.smart_doc_school_signers (school_id, staff_id, role, signature_title, is_default, sort_order)
  values (v_school, v_director, 'director', 'ผู้อำนวยการโรงเรียนสักงามวิทยา', true, 1);
end;
$$;

commit;
