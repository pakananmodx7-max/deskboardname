-- KrunameClass / Class N — Universal Smart Document Studio, Phase 1: Document Core
--
-- STATUS: PREPARED, NOT APPLIED. Do not run on Production until the owner has
-- reviewed and approved it (docs/smart-documents/PHASE_1_REPORT.md).
-- Run order: 0034_precheck.sql → this file → 0034_postcheck.sql.
-- Undo:      0034_rollback.sql.
--
-- What it adds (all NEW objects, prefix smart_doc_):
--   tables    smart_doc_categories, smart_doc_source_files, smart_doc_templates,
--             smart_doc_template_versions, smart_doc_field_mappings,
--             smart_doc_template_shares, smart_doc_documents, smart_doc_document_shares,
--             smart_doc_revisions, smart_doc_change_sets, smart_doc_audit_log,
--             smart_doc_settings (the module's own feature flag)
--   bucket    smart-doc-sources (private) + its storage.objects policies
--   functions smart_doc_* (helpers, RPCs, triggers)
--
-- Depends only on: public.profiles (id, role), public.set_updated_at()
-- (0001), auth.uid()/auth.jwt(), storage.buckets/objects/foldername()
-- (Supabase). It does NOT use public.app_settings (0028), which is not
-- present on Production — see docs/smart-documents/PRODUCTION_RUNBOOK_0034.md.
--
-- What it does NOT do:
--   - no ALTER/DROP of any existing table, column, policy or function
--   - no INSERT/UPDATE/DELETE of any existing table's rows (the only
--     write outside smart_doc_* is the new bucket row in storage.buckets)
--   - nothing for students: every policy requires a teacher/admin profile
--
-- Server-side validation: every RPC that writes document data checks it
-- against the template version's field schema (smart_doc_validate_data);
-- finalize requires every required field. Agents (JWT claim
-- smart_doc_actor = 'agent') can only propose change sets.
--
-- Feature flag: every policy and RPC goes through smart_doc_is_staff(), which
-- is false while smart_doc_settings 'enabled' is false. With the flag
-- off (the default) the new tables are inert: nobody can read or write them
-- through the API.
--
-- Design: docs/smart-documents/adr/ (0001 core, 0002 fidelity, 0004 command
-- API, 0009 versioning, 0012 Phase 1 data model).

-- All-or-nothing: if any statement fails, nothing of 0034 remains.
begin;

-- Refuse to run twice, and fail fast (with a clear message) if anything
-- 0034 depends on is missing. Nothing is changed when this block raises.
do $$
declare
  v_missing text[] := '{}';
begin
  if to_regclass('public.smart_doc_documents') is not null or to_regclass('public.smart_doc_settings') is not null then
    raise exception '0034 is already applied (smart_doc objects exist). Nothing was changed.';
  end if;
  if to_regclass('public.profiles') is null then
    v_missing := v_missing || 'public.profiles'::text;
  elsif not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'role') then
    v_missing := v_missing || 'public.profiles.role'::text;
  end if;
  if to_regprocedure('public.set_updated_at()') is null then v_missing := v_missing || 'public.set_updated_at()'::text; end if;
  if to_regprocedure('auth.uid()') is null then v_missing := v_missing || 'auth.uid()'::text; end if;
  if to_regprocedure('auth.jwt()') is null then v_missing := v_missing || 'auth.jwt()'::text; end if;
  if to_regclass('storage.buckets') is null then v_missing := v_missing || 'storage.buckets'::text; end if;
  if to_regclass('storage.objects') is null then v_missing := v_missing || 'storage.objects'::text; end if;
  if to_regprocedure('storage.foldername(text)') is null then v_missing := v_missing || 'storage.foldername(text)'::text; end if;
  if cardinality(v_missing) > 0 then
    raise exception '0034 cannot run: missing %. Nothing was changed.', array_to_string(v_missing, ', ');
  end if;
end;
$$;

create extension if not exists pgcrypto;

-- =====================================================================
-- 1. Feature flag — the module's own settings table (no dependency on
--    public.app_settings). Readable/writable only from the SQL Editor
--    (service role / postgres) and SECURITY DEFINER functions.
-- =====================================================================

create table if not exists public.smart_doc_settings (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,60}$'),
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.smart_doc_settings enable row level security;
-- Deliberately no policies: anon/authenticated can neither read nor write.
revoke all on table public.smart_doc_settings from anon, authenticated;

insert into public.smart_doc_settings (key, value) values ('enabled', 'false'::jsonb)
on conflict (key) do nothing;

create or replace function public.smart_doc_enabled()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select value::text = 'true' from public.smart_doc_settings where key = 'enabled'), false)
$$;

comment on function public.smart_doc_enabled() is
  'Smart Documents feature flag (smart_doc_settings.enabled). Fails closed.';

create trigger set_smart_doc_settings_updated_at before update on public.smart_doc_settings
  for each row execute function public.set_updated_at();

-- =====================================================================
-- 2. Identity helpers (read profiles; never modify them)
-- =====================================================================

create or replace function public.smart_doc_is_staff()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.smart_doc_enabled()
     and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher', 'admin'))
$$;

create or replace function public.smart_doc_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.smart_doc_enabled()
     and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
$$;

-- 'agent' only when the caller's JWT carries smart_doc_actor = 'agent'. A
-- browser session cannot add claims to its signed JWT, so only a trusted
-- server component (the future Hermes job worker path, ADR-0005) can.
create or replace function public.smart_doc_actor_type()
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select case when coalesce(auth.jwt() ->> 'smart_doc_actor', '') = 'agent' then 'agent' else 'user' end
$$;

create or replace function public.smart_doc_require_staff()
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.smart_doc_enabled() then
    raise exception 'ระบบเอกสารอัจฉริยะยังไม่เปิดใช้งาน' using errcode = 'P0001', hint = 'smart_doc_disabled';
  end if;
  if not public.smart_doc_is_staff() then
    raise exception 'เฉพาะครูและผู้ดูแลระบบเท่านั้น' using errcode = '42501', hint = 'smart_doc_forbidden';
  end if;
  return auth.uid();
end;
$$;

-- =====================================================================
-- 2b. Server-side validation of document data against the template's
--     field schema (the same JSON Schema subset as
--     src/features/smart-documents/core/schema.ts — parity is tested with
--     supabase/tests/fixtures/smart_doc_validation_cases.json).
--     Drafts may leave required fields empty; type/shape errors and
--     fields the schema does not declare are never accepted.
-- =====================================================================

create or replace function public.smart_doc_is_iso_date(p_value text)
returns boolean
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_parts text[];
begin
  if p_value !~ '^\d{4}-\d{2}-\d{2}$' then
    return false;
  end if;
  v_parts := string_to_array(p_value, '-');
  if v_parts[1]::integer < 1000 then
    return false;
  end if;
  perform make_date(v_parts[1]::integer, v_parts[2]::integer, v_parts[3]::integer);
  return true;
exception when others then
  return false;
end;
$$;

create or replace function public.smart_doc_validate_node(
  p_schema jsonb, p_value jsonb, p_path text, p_complete boolean, p_depth integer)
returns text[]
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_issues text[] := '{}';
  v_type text := p_schema ->> 'type';
  v_vtype text := jsonb_typeof(p_value);
  v_label text := coalesce(p_schema ->> 'title', nullif(p_path, ''), 'เอกสาร');
  v_props jsonb := coalesce(p_schema -> 'properties', '{}'::jsonb);
  v_key text;
  v_child jsonb;
  v_item jsonb;
  v_index integer := 0;
  v_len integer;
  v_num numeric;
  v_sep text := case when p_path = '' then '' else '.' end;
begin
  if p_depth > 32 then
    return array[format('%s: ข้อมูลซ้อนลึกเกินไป', v_label)];
  end if;
  if p_value is null or v_vtype = 'null' then
    return v_issues; -- presence is checked by "required"
  end if;

  if v_type = 'object' then
    if v_vtype is distinct from 'object' then
      return array[format('%s: ต้องเป็นกลุ่มข้อมูล', v_label)];
    end if;
    if p_complete then
      for v_key in select jsonb_array_elements_text(coalesce(p_schema -> 'required', '[]'::jsonb)) loop
        v_item := p_value -> v_key;
        if v_item is null or v_item = 'null'::jsonb or v_item = '""'::jsonb or v_item = '[]'::jsonb then
          v_issues := v_issues || format('กรุณากรอก %s', coalesce(v_props -> v_key ->> 'title', v_key));
        end if;
      end loop;
    end if;
    for v_key in select jsonb_object_keys(p_value) loop
      if not v_props ? v_key then
        v_issues := v_issues || format('%s%s%s: ไม่มีช่องนี้ในแบบฟอร์ม', p_path, v_sep, v_key);
      end if;
    end loop;
    for v_key, v_child in select key, value from jsonb_each(v_props) loop
      v_issues := v_issues || public.smart_doc_validate_node(v_child, p_value -> v_key, p_path || v_sep || v_key, p_complete, p_depth + 1);
    end loop;
    return v_issues;
  end if;

  if v_type = 'array' then
    if v_vtype is distinct from 'array' then
      return array[format('%s: ต้องเป็นรายการ', v_label)];
    end if;
    v_len := jsonb_array_length(p_value);
    if p_schema ? 'minItems' and v_len < (p_schema ->> 'minItems')::integer then
      v_issues := v_issues || format('%s: ต้องมีอย่างน้อย %s รายการ', v_label, p_schema ->> 'minItems');
    end if;
    if p_schema ? 'maxItems' and v_len > (p_schema ->> 'maxItems')::integer then
      v_issues := v_issues || format('%s: มีได้ไม่เกิน %s รายการ', v_label, p_schema ->> 'maxItems');
    end if;
    if p_schema ? 'items' then
      for v_item in select value from jsonb_array_elements(p_value) loop
        v_issues := v_issues || public.smart_doc_validate_node(p_schema -> 'items', v_item, p_path || '[' || v_index || ']', p_complete, p_depth + 1);
        v_index := v_index + 1;
      end loop;
    end if;
    return v_issues;
  end if;

  if v_type = 'string' then
    if v_vtype is distinct from 'string' then
      return array[format('%s: ต้องเป็นข้อความ', v_label)];
    end if;
    v_len := char_length(p_value #>> '{}');
    if p_schema ? 'minLength' and v_len < (p_schema ->> 'minLength')::integer then
      v_issues := v_issues || format('%s: ต้องยาวอย่างน้อย %s ตัวอักษร', v_label, p_schema ->> 'minLength');
    end if;
    if p_schema ? 'maxLength' and v_len > (p_schema ->> 'maxLength')::integer then
      v_issues := v_issues || format('%s: ยาวได้ไม่เกิน %s ตัวอักษร', v_label, p_schema ->> 'maxLength');
    end if;
    if p_schema ->> 'format' = 'date' and (p_value #>> '{}') <> '' and not public.smart_doc_is_iso_date(p_value #>> '{}') then
      v_issues := v_issues || format('%s: วันที่ไม่ถูกต้อง', v_label);
    end if;
  elsif v_type in ('number', 'integer') then
    if v_vtype is distinct from 'number' then
      return array[format('%s: ต้องเป็นตัวเลข', v_label)];
    end if;
    v_num := (p_value #>> '{}')::numeric;
    if v_type = 'integer' and v_num <> trunc(v_num) then
      v_issues := v_issues || format('%s: ต้องเป็นจำนวนเต็ม', v_label);
    end if;
    if p_schema ? 'minimum' and v_num < (p_schema ->> 'minimum')::numeric then
      v_issues := v_issues || format('%s: ต้องไม่น้อยกว่า %s', v_label, p_schema ->> 'minimum');
    end if;
    if p_schema ? 'maximum' and v_num > (p_schema ->> 'maximum')::numeric then
      v_issues := v_issues || format('%s: ต้องไม่เกิน %s', v_label, p_schema ->> 'maximum');
    end if;
  elsif v_type = 'boolean' then
    if v_vtype is distinct from 'boolean' then
      v_issues := v_issues || format('%s: ต้องเป็นใช่/ไม่ใช่', v_label);
    end if;
  else
    return array[format('%s: ชนิดข้อมูลในแบบฟอร์มไม่รองรับ', v_label)];
  end if;

  if p_schema ? 'enum' and not (p_schema -> 'enum') @> jsonb_build_array(p_value) then
    v_issues := v_issues || format('%s: ค่าไม่อยู่ในตัวเลือก', v_label);
  end if;
  return v_issues;
end;
$$;

-- Issues for a whole document ('{}' = valid). p_complete = finalizing.
create or replace function public.smart_doc_validate_data(p_schema jsonb, p_data jsonb, p_complete boolean)
returns text[]
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when jsonb_typeof(p_data) is distinct from 'object' then array['ข้อมูลเอกสารต้องเป็นกลุ่มข้อมูล']
    else public.smart_doc_validate_node(p_schema, p_data, '', p_complete, 0)
  end
$$;

-- Is a template's field schema usable? Checked when a version leaves draft.
create or replace function public.smart_doc_validate_schema(p_schema jsonb, p_path text default '', p_depth integer default 0)
returns text[]
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_issues text[] := '{}';
  v_type text := p_schema ->> 'type';
  v_key text;
  v_child jsonb;
begin
  if p_depth > 32 then
    return array['โครงสร้างแบบฟอร์มซ้อนลึกเกินไป'];
  end if;
  if jsonb_typeof(p_schema) is distinct from 'object' then
    return array[format('%s: โครงสร้างแบบฟอร์มต้องเป็น object', coalesce(nullif(p_path, ''), 'ระดับบนสุด'))];
  end if;
  if v_type is null or v_type not in ('object', 'array', 'string', 'number', 'integer', 'boolean') then
    v_issues := v_issues || format('%s: ชนิดข้อมูลไม่รองรับ (%s)', coalesce(nullif(p_path, ''), 'ระดับบนสุด'), coalesce(v_type, 'ไม่ระบุ'));
  end if;
  if p_path = '' and v_type is distinct from 'object' then
    v_issues := v_issues || 'ระดับบนสุดต้องเป็น object'::text;
  end if;
  if v_type = 'object' then
    for v_key, v_child in select key, value from jsonb_each(coalesce(p_schema -> 'properties', '{}'::jsonb)) loop
      if v_key !~ '^[A-Za-z][A-Za-z0-9_]*$' then
        v_issues := v_issues || format('ชื่อช่องไม่ถูกต้อง: %s', v_key);
      end if;
      v_issues := v_issues || public.smart_doc_validate_schema(v_child, p_path || '.' || v_key, p_depth + 1);
    end loop;
    for v_key in select jsonb_array_elements_text(coalesce(p_schema -> 'required', '[]'::jsonb)) loop
      if not coalesce(p_schema -> 'properties', '{}'::jsonb) ? v_key then
        v_issues := v_issues || format('ช่องบังคับ %s ไม่มีในโครงสร้าง', v_key);
      end if;
    end loop;
  elsif v_type = 'array' then
    if p_schema -> 'items' is null then
      v_issues := v_issues || format('%s: รายการต้องระบุ items', p_path);
    else
      v_issues := v_issues || public.smart_doc_validate_schema(p_schema -> 'items', p_path || '[]', p_depth + 1);
    end if;
  end if;
  return v_issues;
end;
$$;

create or replace function public.smart_doc_assert_valid_data(p_schema jsonb, p_data jsonb, p_complete boolean)
returns void
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_issues text[] := public.smart_doc_validate_data(p_schema, p_data, p_complete);
begin
  if cardinality(v_issues) > 0 then
    raise exception '%', v_issues[1]
      using errcode = '22023', hint = 'smart_doc_validation_failed',
            detail = array_to_string(v_issues[1:10], ' | ');
  end if;
end;
$$;

-- Not callable through the API on their own (used inside the RPCs below).
revoke all on function public.smart_doc_is_iso_date(text), public.smart_doc_validate_node(jsonb, jsonb, text, boolean, integer),
  public.smart_doc_validate_data(jsonb, jsonb, boolean), public.smart_doc_validate_schema(jsonb, text, integer),
  public.smart_doc_assert_valid_data(jsonb, jsonb, boolean)
from public, anon, authenticated;

-- =====================================================================
-- 3. Tables
-- =====================================================================

-- 3.1 Categories (reference data, managed by migrations only)
create table if not exists public.smart_doc_categories (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 500),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.smart_doc_categories (key, name, description, sort_order) values
  ('official_order',  'คำสั่งราชการ',            'คำสั่งแต่งตั้ง มอบหมายงาน', 10),
  ('memo',            'บันทึกข้อความ',            'บันทึกข้อความภายในหน่วยงาน', 20),
  ('official_letter', 'หนังสือราชการ',            'หนังสือภายนอก/ภายใน หนังสือประทับตรา', 30),
  ('exam',            'แบบฟอร์มข้อสอบ',           'ข้อสอบ แบบทดสอบ', 40),
  ('answer_sheet',    'กระดาษคำตอบ',             'กระดาษคำตอบตามจำนวนข้อ', 50),
  ('worksheet',       'ใบงาน',                   'ใบงาน ใบกิจกรรม', 60),
  ('lesson_plan',     'แผนการจัดการเรียนรู้',       'แผนการสอน หน่วยการเรียนรู้', 70),
  ('assessment',      'แบบประเมิน',               'แบบประเมิน แบบสังเกต', 80),
  ('report',          'รายงาน',                  'รายงานผลการดำเนินงาน/กิจกรรม', 90),
  ('other',           'อื่น ๆ',                   'แบบฟอร์มประเภทอื่น', 1000)
on conflict (key) do nothing;

-- 3.2 Original source files (immutable once uploaded)
create table if not exists public.smart_doc_source_files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  file_name text not null check (char_length(btrim(file_name)) between 1 and 255),
  format text not null check (format in ('docx', 'xlsx', 'pdf')),
  mime_type text not null check (mime_type in (
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/pdf')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 20971520),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  storage_path text not null unique,
  created_at timestamptz not null default now(),
  constraint smart_doc_source_files_path_owner check (split_part(storage_path, '/', 1) = owner_id::text),
  constraint smart_doc_source_files_format_mime check (
    (format = 'docx' and mime_type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    or (format = 'xlsx' and mime_type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    or (format = 'pdf' and mime_type = 'application/pdf'))
);
create index if not exists smart_doc_source_files_owner_idx on public.smart_doc_source_files (owner_id, created_at desc);

-- 3.3 Templates (identity) and versions (content)
create table if not exists public.smart_doc_templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  category_key text not null references public.smart_doc_categories (key),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 2000),
  -- private: owner + explicit shares · shared: every teacher can use · system: admin-managed
  visibility text not null default 'private' check (visibility in ('private', 'shared', 'system')),
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists smart_doc_templates_owner_idx on public.smart_doc_templates (owner_id);
create index if not exists smart_doc_templates_visibility_idx on public.smart_doc_templates (visibility) where not is_archived;

create table if not exists public.smart_doc_template_versions (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.smart_doc_templates (id) on delete cascade,
  version integer not null check (version > 0),
  status text not null default 'draft' check (status in ('draft', 'in_review', 'verified', 'retired')),
  render_strategy text not null default 'native' check (render_strategy in ('docx-patch', 'xlsx-patch', 'pdf-overlay', 'native')),
  source_file_id uuid references public.smart_doc_source_files (id) on delete restrict,
  instrumented_file_id uuid references public.smart_doc_source_files (id) on delete restrict,
  -- JSON Schema (object) of the editable data — drives the Dynamic Form
  field_schema jsonb not null default '{"type": "object", "properties": {}}'::jsonb check (jsonb_typeof(field_schema) = 'object'),
  -- [{ "key": "...", "path": "...", "itemSchemaRef": "...", "anchor": {...} }]
  repeatable_blocks jsonb not null default '[]'::jsonb check (jsonb_typeof(repeatable_blocks) = 'array'),
  -- { "<field path>": "date-official" | "buddhist-year" | ... }
  formatters jsonb not null default '{}'::jsonb check (jsonb_typeof(formatters) = 'object'),
  -- { "<field path>": { "source": "semester", "select": "academicYear" } }
  data_bindings jsonb not null default '{}'::jsonb check (jsonb_typeof(data_bindings) = 'object'),
  manifest_version integer not null default 1 check (manifest_version > 0),
  notes text not null default '' check (char_length(notes) <= 4000),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  submitted_at timestamptz,
  verified_by uuid references public.profiles (id) on delete set null,
  verified_at timestamptz,
  retired_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (template_id, version),
  constraint smart_doc_versions_source_required check (render_strategy = 'native' or source_file_id is not null),
  constraint smart_doc_versions_verified_stamp check (status not in ('verified', 'retired') or verified_at is not null)
);
create index if not exists smart_doc_versions_template_idx on public.smart_doc_template_versions (template_id, version desc);

create table if not exists public.smart_doc_field_mappings (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.smart_doc_template_versions (id) on delete cascade,
  field_key text not null check (field_key ~ '^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*|\[\])*$' and char_length(field_key) <= 200),
  target_kind text not null check (target_kind in (
    'docx_content_control', 'docx_bookmark', 'xlsx_cell', 'xlsx_defined_name',
    'pdf_form_field', 'pdf_coordinates', 'native_slot')),
  locator jsonb not null check (jsonb_typeof(locator) = 'object'),
  formatter text check (formatter is null or formatter ~ '^[a-z][a-z0-9-]{1,40}$'),
  block_key text check (block_key is null or block_key ~ '^[A-Za-z][A-Za-z0-9_]{0,60}$'),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (version_id, target_kind, locator)
);
create index if not exists smart_doc_field_mappings_version_idx on public.smart_doc_field_mappings (version_id, sort_order);

create table if not exists public.smart_doc_template_shares (
  template_id uuid not null references public.smart_doc_templates (id) on delete cascade,
  grantee_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('viewer', 'editor')),
  granted_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (template_id, grantee_id)
);
create index if not exists smart_doc_template_shares_grantee_idx on public.smart_doc_template_shares (grantee_id);

-- 3.4 Documents, revisions, change sets, shares
create table if not exists public.smart_doc_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete restrict,
  template_version_id uuid not null references public.smart_doc_template_versions (id) on delete restrict,
  category_key text not null references public.smart_doc_categories (key),
  title text not null check (char_length(btrim(title)) between 1 and 300),
  status text not null default 'draft' check (status in ('draft', 'final', 'cancelled')),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  numeral_style text not null default 'thai' check (numeral_style in ('thai', 'arabic', 'preserve')),
  academic_year text check (academic_year is null or academic_year ~ '^[0-9]{4}$'),
  semester text check (semester is null or semester ~ '^[1-3]$'),
  source_document_id uuid references public.smart_doc_documents (id) on delete set null,
  head_seq bigint not null default 0 check (head_seq >= 0),
  finalized_at timestamptz,
  finalized_by uuid references public.profiles (id) on delete set null,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles (id) on delete set null,
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint smart_doc_documents_final_stamp check (status = 'draft' or finalized_at is not null),
  constraint smart_doc_documents_cancel_stamp check (status <> 'cancelled' or cancelled_at is not null)
);
create index if not exists smart_doc_documents_owner_idx on public.smart_doc_documents (owner_id, updated_at desc);
create index if not exists smart_doc_documents_version_idx on public.smart_doc_documents (template_version_id);
create index if not exists smart_doc_documents_source_idx on public.smart_doc_documents (source_document_id);

create table if not exists public.smart_doc_document_shares (
  document_id uuid not null references public.smart_doc_documents (id) on delete cascade,
  grantee_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('viewer', 'editor')),
  granted_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (document_id, grantee_id)
);
create index if not exists smart_doc_document_shares_grantee_idx on public.smart_doc_document_shares (grantee_id);

create table if not exists public.smart_doc_change_sets (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.smart_doc_documents (id) on delete cascade,
  base_seq bigint not null check (base_seq >= 0),
  commands jsonb not null check (jsonb_typeof(commands) = 'array' and jsonb_array_length(commands) between 1 and 200),
  summary text not null default '' check (char_length(summary) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'superseded')),
  actor_type text not null check (actor_type in ('user', 'agent')),
  proposed_by uuid references public.profiles (id) on delete set null,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  applied_seq bigint,
  created_at timestamptz not null default now()
);
create index if not exists smart_doc_change_sets_document_idx on public.smart_doc_change_sets (document_id, created_at desc);

create table if not exists public.smart_doc_revisions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.smart_doc_documents (id) on delete cascade,
  seq bigint not null check (seq > 0),
  command jsonb not null check (jsonb_typeof(command) = 'object' and coalesce(jsonb_typeof(command -> 'type'), '') = 'string'),
  data_after jsonb not null check (jsonb_typeof(data_after) = 'object'),
  actor_type text not null check (actor_type in ('user', 'agent', 'system')),
  actor_id uuid references public.profiles (id) on delete set null,
  change_set_id uuid references public.smart_doc_change_sets (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (document_id, seq)
);

-- 3.5 Audit log (append-only; written only by SECURITY DEFINER code)
create table if not exists public.smart_doc_audit_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id uuid,
  actor_type text not null check (actor_type in ('user', 'agent', 'system')),
  action text not null check (action ~ '^[a-z_]+\.[a-z_]+$'),
  resource_type text not null check (resource_type in ('template', 'template_version', 'document', 'source_file', 'change_set')),
  resource_id uuid not null,
  resource_owner_id uuid,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object')
);
create index if not exists smart_doc_audit_log_resource_idx on public.smart_doc_audit_log (resource_type, resource_id, occurred_at desc);
create index if not exists smart_doc_audit_log_owner_idx on public.smart_doc_audit_log (resource_owner_id, occurred_at desc);
create index if not exists smart_doc_audit_log_actor_idx on public.smart_doc_audit_log (actor_id, occurred_at desc);

-- =====================================================================
-- 4. Access helpers (SECURITY DEFINER — break RLS recursion between
--    templates/documents and their share tables)
-- =====================================================================

-- 'owner' | 'editor' | 'viewer' | null
create or replace function public.smart_doc_template_access(p_template_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when not public.smart_doc_is_staff() then null
    when t.owner_id = auth.uid() then 'owner'
    -- admins curate the school-wide library (shared + system), never private templates
    when t.visibility in ('system', 'shared') and public.smart_doc_is_admin() then 'editor'
    when s.role = 'editor' then 'editor'
    when s.role = 'viewer' then 'viewer'
    when t.visibility in ('system', 'shared') and not t.is_archived then 'viewer'
    else null
  end
  from public.smart_doc_templates t
  left join public.smart_doc_template_shares s on s.template_id = t.id and s.grantee_id = auth.uid()
  where t.id = p_template_id
$$;

create or replace function public.smart_doc_version_access(p_version_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.smart_doc_template_access(v.template_id)
  from public.smart_doc_template_versions v
  where v.id = p_version_id
$$;

-- Documents: owner and explicit shares only (admins get no implicit access
-- to other teachers' documents — exams and student data stay private).
create or replace function public.smart_doc_document_access(p_document_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when not public.smart_doc_is_staff() then null
    when d.owner_id = auth.uid() then 'owner'
    when s.role is not null then s.role
    else null
  end
  from public.smart_doc_documents d
  left join public.smart_doc_document_shares s on s.document_id = d.id and s.grantee_id = auth.uid()
  where d.id = p_document_id
$$;

-- A source file is readable by its owner and by anyone who can read a
-- template version that uses it.
create or replace function public.smart_doc_can_read_source_file(p_source_file_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.smart_doc_is_staff() and (
    exists (select 1 from public.smart_doc_source_files f where f.id = p_source_file_id and f.owner_id = auth.uid())
    or exists (
      select 1 from public.smart_doc_template_versions v
      where (v.source_file_id = p_source_file_id or v.instrumented_file_id = p_source_file_id)
        and public.smart_doc_template_access(v.template_id) is not null
    )
  )
$$;

create or replace function public.smart_doc_can_read_source_path(p_path text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.smart_doc_source_files f
    where f.storage_path = p_path and public.smart_doc_can_read_source_file(f.id)
  )
$$;

-- =====================================================================
-- 5. Audit
-- =====================================================================

create or replace function public.smart_doc_log(
  p_action text, p_resource_type text, p_resource_id uuid, p_owner_id uuid, p_details jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into public.smart_doc_audit_log (actor_id, actor_type, action, resource_type, resource_id, resource_owner_id, details)
  values (
    auth.uid(),
    case when auth.uid() is null then 'system' else public.smart_doc_actor_type() end,
    p_action, p_resource_type, p_resource_id, p_owner_id, coalesce(p_details, '{}'::jsonb)
  )
$$;

create or replace function public.smart_doc_audit_trigger()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row record;
  v_owner uuid;
  v_action text := lower(tg_op);
begin
  if tg_op = 'DELETE' then
    v_row := old;
  else
    v_row := new;
  end if;

  if tg_table_name = 'smart_doc_templates' then
    perform public.smart_doc_log('template.' || v_action, 'template', v_row.id, v_row.owner_id,
      jsonb_build_object('name', v_row.name, 'visibility', v_row.visibility));
  elsif tg_table_name = 'smart_doc_template_versions' then
    select t.owner_id into v_owner from public.smart_doc_templates t where t.id = v_row.template_id;
    if tg_op = 'UPDATE' then
      if old.status is distinct from new.status then
        v_action := 'status';
      end if;
    end if;
    perform public.smart_doc_log('template_version.' || v_action, 'template_version', v_row.id, v_owner,
      jsonb_build_object('template_id', v_row.template_id, 'version', v_row.version, 'status', v_row.status));
  elsif tg_table_name = 'smart_doc_source_files' then
    perform public.smart_doc_log('source_file.' || v_action, 'source_file', v_row.id, v_row.owner_id,
      jsonb_build_object('file_name', v_row.file_name, 'format', v_row.format, 'sha256', v_row.sha256));
  elsif tg_table_name = 'smart_doc_documents' then
    if tg_op = 'UPDATE' then
      if old.status is distinct from new.status then
        v_action := 'status';
      elsif old.title is distinct from new.title or old.numeral_style is distinct from new.numeral_style
            or old.academic_year is distinct from new.academic_year or old.semester is distinct from new.semester then
        v_action := 'meta';
      else
        return null; -- content changes are recorded in smart_doc_revisions
      end if;
    end if;
    perform public.smart_doc_log('document.' || v_action, 'document', v_row.id, v_row.owner_id,
      jsonb_build_object('title', v_row.title, 'status', v_row.status, 'head_seq', v_row.head_seq));
  elsif tg_table_name = 'smart_doc_template_shares' then
    select t.owner_id into v_owner from public.smart_doc_templates t where t.id = v_row.template_id;
    perform public.smart_doc_log('template.share_' || v_action, 'template', v_row.template_id, v_owner,
      jsonb_build_object('grantee_id', v_row.grantee_id, 'role', v_row.role));
  elsif tg_table_name = 'smart_doc_document_shares' then
    select d.owner_id into v_owner from public.smart_doc_documents d where d.id = v_row.document_id;
    perform public.smart_doc_log('document.share_' || v_action, 'document', v_row.document_id, v_owner,
      jsonb_build_object('grantee_id', v_row.grantee_id, 'role', v_row.role));
  elsif tg_table_name = 'smart_doc_change_sets' then
    select d.owner_id into v_owner from public.smart_doc_documents d where d.id = v_row.document_id;
    if tg_op = 'UPDATE' then
      if old.status is not distinct from new.status then return null; end if;
      v_action := new.status;
    end if;
    perform public.smart_doc_log('change_set.' || v_action, 'change_set', v_row.id, v_owner,
      jsonb_build_object('document_id', v_row.document_id, 'base_seq', v_row.base_seq,
        'actor_type', v_row.actor_type, 'commands', jsonb_array_length(v_row.commands)));
  end if;
  return null;
end;
$$;

-- =====================================================================
-- 6. Integrity triggers
-- =====================================================================

create or replace function public.smart_doc_templates_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    new.owner_id := coalesce(auth.uid(), new.owner_id);
    if new.visibility = 'system' and not public.smart_doc_is_admin() and auth.uid() is not null then
      raise exception 'เฉพาะผู้ดูแลระบบสร้างแบบฟอร์มระบบได้' using errcode = '42501';
    end if;
  elsif tg_op = 'UPDATE' then
    if new.owner_id is distinct from old.owner_id or new.id is distinct from old.id then
      raise exception 'เปลี่ยนเจ้าของแบบฟอร์มไม่ได้' using errcode = '42501';
    end if;
    if new.visibility is distinct from old.visibility and auth.uid() is not null then
      if old.owner_id <> auth.uid() and not public.smart_doc_is_admin() then
        raise exception 'เฉพาะเจ้าของแบบฟอร์มเปลี่ยนการมองเห็นได้' using errcode = '42501';
      end if;
      if (new.visibility = 'system' or old.visibility = 'system') and not public.smart_doc_is_admin() then
        raise exception 'เฉพาะผู้ดูแลระบบจัดการแบบฟอร์มระบบได้' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- Content of a version is editable only while it is a draft. Status and
-- stamps change only through smart_doc_transition_template_version()
-- (column grants keep them out of reach of direct UPDATEs).
create or replace function public.smart_doc_versions_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'ลบได้เฉพาะฉบับร่างของแบบฟอร์ม' using errcode = '42501';
    end if;
    return old;
  end if;
  if old.status <> 'draft' and (
       new.field_schema is distinct from old.field_schema
    or new.repeatable_blocks is distinct from old.repeatable_blocks
    or new.formatters is distinct from old.formatters
    or new.data_bindings is distinct from old.data_bindings
    or new.render_strategy is distinct from old.render_strategy
    or new.source_file_id is distinct from old.source_file_id
    or new.instrumented_file_id is distinct from old.instrumented_file_id
    or new.manifest_version is distinct from old.manifest_version
    or new.notes is distinct from old.notes) then
    raise exception 'แบบฟอร์มฉบับนี้ไม่ใช่ฉบับร่างแล้ว แก้ไขไม่ได้ — สร้างเวอร์ชันใหม่แทน' using errcode = '42501', hint = 'smart_doc_version_locked';
  end if;
  if new.template_id is distinct from old.template_id or new.version is distinct from old.version then
    raise exception 'เปลี่ยนแบบฟอร์มหรือเลขเวอร์ชันไม่ได้' using errcode = '42501';
  end if;
  -- A version may only point at source files the caller can already read
  -- (otherwise referencing another teacher's file id would expose it).
  if auth.uid() is not null and (
       (new.source_file_id is not null and new.source_file_id is distinct from old.source_file_id
        and not public.smart_doc_can_read_source_file(new.source_file_id))
    or (new.instrumented_file_id is not null and new.instrumented_file_id is distinct from old.instrumented_file_id
        and not public.smart_doc_can_read_source_file(new.instrumented_file_id))) then
    raise exception 'ไม่พบไฟล์ต้นฉบับ หรือคุณไม่มีสิทธิ์ใช้ไฟล์นี้' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Mappings belong to the version's content: draft-only as well.
create or replace function public.smart_doc_field_mappings_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
begin
  select status into v_status from public.smart_doc_template_versions
  where id = case when tg_op = 'DELETE' then old.version_id else new.version_id end;
  -- version already gone (cascade delete of a draft version)
  if v_status is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if v_status <> 'draft' then
    raise exception 'แก้ตำแหน่งข้อมูลได้เฉพาะฉบับร่างของแบบฟอร์ม' using errcode = '42501', hint = 'smart_doc_version_locked';
  end if;
  if tg_op = 'UPDATE' and new.version_id is distinct from old.version_id then
    raise exception 'ย้ายตำแหน่งข้อมูลข้ามเวอร์ชันไม่ได้' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- Shares: only teachers/admins can be grantees, never the owner.
create or replace function public.smart_doc_shares_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner uuid;
begin
  if not exists (select 1 from public.profiles p where p.id = new.grantee_id and p.role in ('teacher', 'admin')) then
    raise exception 'แชร์ได้เฉพาะบัญชีครู' using errcode = '22023';
  end if;
  if tg_table_name = 'smart_doc_template_shares' then
    select owner_id into v_owner from public.smart_doc_templates where id = new.template_id;
  else
    select owner_id into v_owner from public.smart_doc_documents where id = new.document_id;
  end if;
  if new.grantee_id = v_owner then
    raise exception 'ไม่ต้องแชร์ให้เจ้าของ' using errcode = '22023';
  end if;
  new.granted_by := coalesce(auth.uid(), new.granted_by);
  return new;
end;
$$;

-- Revisions and the audit log are append-only for everyone, including
-- SECURITY DEFINER code paths (a document delete cascades revisions away,
-- which is the only way they disappear).
create or replace function public.smart_doc_append_only()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception '% เป็นข้อมูลแบบเพิ่มอย่างเดียว แก้ไขไม่ได้', tg_table_name using errcode = '42501';
end;
$$;

create trigger smart_doc_templates_guard before insert or update on public.smart_doc_templates
  for each row execute function public.smart_doc_templates_guard();
create trigger smart_doc_versions_guard before update or delete on public.smart_doc_template_versions
  for each row execute function public.smart_doc_versions_guard();
create trigger smart_doc_field_mappings_guard before insert or update or delete on public.smart_doc_field_mappings
  for each row execute function public.smart_doc_field_mappings_guard();
create trigger smart_doc_template_shares_guard before insert or update on public.smart_doc_template_shares
  for each row execute function public.smart_doc_shares_guard();
create trigger smart_doc_document_shares_guard before insert or update on public.smart_doc_document_shares
  for each row execute function public.smart_doc_shares_guard();
create trigger smart_doc_revisions_append_only before update on public.smart_doc_revisions
  for each row execute function public.smart_doc_append_only();
create trigger smart_doc_audit_log_append_only before update or delete on public.smart_doc_audit_log
  for each row execute function public.smart_doc_append_only();

create trigger set_smart_doc_templates_updated_at before update on public.smart_doc_templates
  for each row execute function public.set_updated_at();
create trigger set_smart_doc_template_versions_updated_at before update on public.smart_doc_template_versions
  for each row execute function public.set_updated_at();
create trigger set_smart_doc_documents_updated_at before update on public.smart_doc_documents
  for each row execute function public.set_updated_at();

create trigger smart_doc_templates_audit after insert or update or delete on public.smart_doc_templates
  for each row execute function public.smart_doc_audit_trigger();
create trigger smart_doc_template_versions_audit after insert or update or delete on public.smart_doc_template_versions
  for each row execute function public.smart_doc_audit_trigger();
create trigger smart_doc_source_files_audit after insert or delete on public.smart_doc_source_files
  for each row execute function public.smart_doc_audit_trigger();
create trigger smart_doc_documents_audit after insert or update or delete on public.smart_doc_documents
  for each row execute function public.smart_doc_audit_trigger();
create trigger smart_doc_template_shares_audit after insert or delete on public.smart_doc_template_shares
  for each row execute function public.smart_doc_audit_trigger();
create trigger smart_doc_document_shares_audit after insert or delete on public.smart_doc_document_shares
  for each row execute function public.smart_doc_audit_trigger();
create trigger smart_doc_change_sets_audit after insert or update on public.smart_doc_change_sets
  for each row execute function public.smart_doc_audit_trigger();

-- =====================================================================
-- 7. RPCs — the only write path for version status, documents,
--    revisions and change sets (Document Command API, ADR-0004)
-- =====================================================================

create or replace function public.smart_doc_create_template_version(p_template_id uuid, p_copy_from uuid default null)
returns public.smart_doc_template_versions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.smart_doc_require_staff();
  v_next integer;
  v_from public.smart_doc_template_versions;
  v_new public.smart_doc_template_versions;
begin
  if coalesce(public.smart_doc_template_access(p_template_id), '') not in ('owner', 'editor') then
    raise exception 'ไม่พบแบบฟอร์ม หรือคุณไม่มีสิทธิ์แก้ไข' using errcode = '42501';
  end if;
  perform 1 from public.smart_doc_templates where id = p_template_id for update;
  select coalesce(max(version), 0) + 1 into v_next from public.smart_doc_template_versions where template_id = p_template_id;

  if p_copy_from is not null then
    select * into v_from from public.smart_doc_template_versions where id = p_copy_from and template_id = p_template_id;
    if not found then
      raise exception 'ไม่พบเวอร์ชันต้นแบบในแบบฟอร์มนี้' using errcode = 'P0002';
    end if;
    insert into public.smart_doc_template_versions (
      template_id, version, render_strategy, source_file_id, instrumented_file_id, field_schema,
      repeatable_blocks, formatters, data_bindings, manifest_version, notes, created_by)
    values (
      p_template_id, v_next, v_from.render_strategy, v_from.source_file_id, v_from.instrumented_file_id, v_from.field_schema,
      v_from.repeatable_blocks, v_from.formatters, v_from.data_bindings, v_from.manifest_version, v_from.notes, v_uid)
    returning * into v_new;
    insert into public.smart_doc_field_mappings (version_id, field_key, target_kind, locator, formatter, block_key, sort_order)
    select v_new.id, field_key, target_kind, locator, formatter, block_key, sort_order
    from public.smart_doc_field_mappings where version_id = p_copy_from;
  else
    insert into public.smart_doc_template_versions (template_id, version, created_by)
    values (p_template_id, v_next, v_uid)
    returning * into v_new;
  end if;
  return v_new;
end;
$$;

-- draft → in_review → verified → retired; in_review → draft (send back).
-- Verifying: the owner may verify a PRIVATE template; shared/system
-- templates need an admin. An agent may never verify (ADR-0005/0009).
create or replace function public.smart_doc_transition_template_version(p_version_id uuid, p_to text)
returns public.smart_doc_template_versions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.smart_doc_require_staff();
  v_ver public.smart_doc_template_versions;
  v_tpl public.smart_doc_templates;
  v_access text;
begin
  select * into v_ver from public.smart_doc_template_versions where id = p_version_id for update;
  if not found then
    raise exception 'ไม่พบเวอร์ชันของแบบฟอร์ม' using errcode = 'P0002';
  end if;
  select * into v_tpl from public.smart_doc_templates where id = v_ver.template_id;
  v_access := public.smart_doc_template_access(v_tpl.id);
  if coalesce(v_access, '') not in ('owner', 'editor') then
    raise exception 'ไม่พบแบบฟอร์ม หรือคุณไม่มีสิทธิ์แก้ไข' using errcode = '42501';
  end if;

  if not ((v_ver.status, p_to) in (('draft', 'in_review'), ('in_review', 'draft'), ('in_review', 'verified'), ('verified', 'retired'))) then
    raise exception 'เปลี่ยนสถานะจาก % เป็น % ไม่ได้', v_ver.status, p_to using errcode = '22023';
  end if;

  if p_to in ('in_review', 'verified') and cardinality(public.smart_doc_validate_schema(v_ver.field_schema)) > 0 then
    raise exception 'โครงสร้างแบบฟอร์มไม่ถูกต้อง: %', (public.smart_doc_validate_schema(v_ver.field_schema))[1]
      using errcode = '22023', hint = 'smart_doc_validation_failed';
  end if;

  if p_to = 'verified' then
    if public.smart_doc_actor_type() = 'agent' then
      raise exception 'ผู้ช่วยอัตโนมัติรับรองแบบฟอร์มไม่ได้' using errcode = '42501';
    end if;
    if not (public.smart_doc_is_admin() or (v_tpl.visibility = 'private' and v_tpl.owner_id = v_uid)) then
      raise exception 'แบบฟอร์มที่ใช้ร่วมกันต้องให้ผู้ดูแลระบบรับรอง' using errcode = '42501';
    end if;
    if v_ver.render_strategy <> 'native' and not exists (select 1 from public.smart_doc_field_mappings where version_id = v_ver.id) then
      raise exception 'แบบฟอร์มที่มีไฟล์ต้นฉบับต้องกำหนดตำแหน่งข้อมูลก่อนรับรอง' using errcode = '22023';
    end if;
  end if;

  update public.smart_doc_template_versions set
    status = p_to,
    submitted_at = case when p_to = 'in_review' then now() else submitted_at end,
    verified_by = case when p_to = 'verified' then v_uid else verified_by end,
    verified_at = case when p_to = 'verified' then now() else verified_at end,
    retired_at = case when p_to = 'retired' then now() else retired_at end
  where id = p_version_id
  returning * into v_ver;
  return v_ver;
end;
$$;

create or replace function public.smart_doc_create_document(
  p_template_version_id uuid,
  p_title text,
  p_data jsonb default '{}'::jsonb,
  p_academic_year text default null,
  p_semester text default null,
  p_numeral_style text default 'thai')
returns public.smart_doc_documents
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.smart_doc_require_staff();
  v_ver public.smart_doc_template_versions;
  v_tpl public.smart_doc_templates;
  v_access text;
  v_doc public.smart_doc_documents;
begin
  select * into v_ver from public.smart_doc_template_versions where id = p_template_version_id;
  if not found then
    raise exception 'ไม่พบแบบฟอร์ม' using errcode = 'P0002';
  end if;
  select * into v_tpl from public.smart_doc_templates where id = v_ver.template_id;
  v_access := public.smart_doc_template_access(v_tpl.id);
  if v_access is null then
    raise exception 'ไม่พบแบบฟอร์ม หรือคุณไม่มีสิทธิ์ใช้' using errcode = '42501';
  end if;
  -- Only verified versions, except template editors trying out their own draft.
  if v_ver.status <> 'verified' and v_access not in ('owner', 'editor') then
    raise exception 'แบบฟอร์มนี้ยังไม่ผ่านการรับรอง' using errcode = '22023', hint = 'smart_doc_version_not_verified';
  end if;
  if v_ver.status = 'retired' then
    raise exception 'แบบฟอร์มเวอร์ชันนี้เลิกใช้แล้ว' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_data, '{}'::jsonb)) is distinct from 'object' or coalesce(pg_column_size(p_data), 0) > 1048576 then
    raise exception 'ข้อมูลเอกสารไม่ถูกต้องหรือใหญ่เกินไป' using errcode = '22023';
  end if;
  perform public.smart_doc_assert_valid_data(v_ver.field_schema, coalesce(p_data, '{}'::jsonb), false);

  insert into public.smart_doc_documents (owner_id, template_version_id, category_key, title, data, academic_year, semester, numeral_style, head_seq)
  values (v_uid, v_ver.id, v_tpl.category_key, btrim(p_title), coalesce(p_data, '{}'::jsonb), p_academic_year, p_semester, coalesce(p_numeral_style, 'thai'), 1)
  returning * into v_doc;

  insert into public.smart_doc_revisions (document_id, seq, command, data_after, actor_type, actor_id)
  values (v_doc.id, 1, jsonb_build_object('type', 'create_from_template', 'templateVersionId', v_ver.id), v_doc.data,
          public.smart_doc_actor_type(), v_uid);
  return v_doc;
end;
$$;

-- Commit one command. The browser (and later the Edge Function) runs the
-- shared TypeScript reducer + validator and sends the resulting data; this
-- function enforces permission, draft status, optimistic locking (base_seq
-- must equal head_seq) and the append-only history. With p_change_set_id
-- it also marks that pending change set as accepted.
create or replace function public.smart_doc_commit_revision(
  p_document_id uuid,
  p_base_seq bigint,
  p_command jsonb,
  p_data_after jsonb,
  p_change_set_id uuid default null)
returns public.smart_doc_documents
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.smart_doc_require_staff();
  v_doc public.smart_doc_documents;
  v_cs public.smart_doc_change_sets;
  v_seq bigint;
  v_schema jsonb;
begin
  -- An agent never writes directly: it proposes a change set and a person
  -- applies it (ADR-0004/0005).
  if public.smart_doc_actor_type() = 'agent' then
    raise exception 'ผู้ช่วยอัตโนมัติแก้เอกสารโดยตรงไม่ได้ — ใช้ข้อเสนอการแก้ไข' using errcode = '42501';
  end if;
  if coalesce(public.smart_doc_document_access(p_document_id), '') not in ('owner', 'editor') then
    raise exception 'ไม่พบเอกสาร หรือคุณไม่มีสิทธิ์แก้ไข' using errcode = '42501';
  end if;
  select * into v_doc from public.smart_doc_documents where id = p_document_id for update;
  if v_doc.status <> 'draft' then
    raise exception 'แก้ไขได้เฉพาะฉบับร่าง' using errcode = '22023', hint = 'smart_doc_not_draft';
  end if;
  if p_base_seq is distinct from v_doc.head_seq then
    raise exception 'เอกสารถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดฉบับล่าสุด' using errcode = '40001', hint = 'smart_doc_conflict';
  end if;
  if jsonb_typeof(p_command) is distinct from 'object' or jsonb_typeof(p_command -> 'type') is distinct from 'string' then
    raise exception 'คำสั่งไม่ถูกต้อง' using errcode = '22023';
  end if;
  if jsonb_typeof(p_data_after) is distinct from 'object' or pg_column_size(p_data_after) > 1048576 then
    raise exception 'ข้อมูลเอกสารไม่ถูกต้องหรือใหญ่เกินไป' using errcode = '22023';
  end if;
  if pg_column_size(p_command) > 1048576 then
    raise exception 'คำสั่งใหญ่เกินไป' using errcode = '22023';
  end if;
  select field_schema into v_schema from public.smart_doc_template_versions where id = v_doc.template_version_id;
  perform public.smart_doc_assert_valid_data(v_schema, p_data_after, false);

  if p_change_set_id is not null then
    select * into v_cs from public.smart_doc_change_sets where id = p_change_set_id and document_id = p_document_id for update;
    if not found or v_cs.status <> 'pending' then
      raise exception 'ข้อเสนอการแก้ไขนี้ไม่อยู่ในสถานะรออนุมัติ' using errcode = '22023';
    end if;
  end if;

  v_seq := v_doc.head_seq + 1;
  insert into public.smart_doc_revisions (document_id, seq, command, data_after, actor_type, actor_id, change_set_id)
  -- The server cannot replay the commands, so the revision is attributed to
  -- the person who committed it; change_set_id links it to the proposal
  -- (and to who proposed it). Nobody can make data look agent-written.
  values (p_document_id, v_seq, p_command, p_data_after, 'user', v_uid, p_change_set_id);

  update public.smart_doc_documents set data = p_data_after, head_seq = v_seq
  where id = p_document_id
  returning * into v_doc;

  if p_change_set_id is not null then
    update public.smart_doc_change_sets
      set status = 'accepted', decided_by = v_uid, decided_at = now(), applied_seq = v_seq
      where id = p_change_set_id;
  end if;
  return v_doc;
end;
$$;

create or replace function public.smart_doc_propose_change_set(
  p_document_id uuid, p_base_seq bigint, p_commands jsonb, p_summary text default '')
returns public.smart_doc_change_sets
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.smart_doc_require_staff();
  v_doc public.smart_doc_documents;
  v_cs public.smart_doc_change_sets;
begin
  if coalesce(public.smart_doc_document_access(p_document_id), '') not in ('owner', 'editor') then
    raise exception 'ไม่พบเอกสาร หรือคุณไม่มีสิทธิ์แก้ไข' using errcode = '42501';
  end if;
  select * into v_doc from public.smart_doc_documents where id = p_document_id;
  if v_doc.status <> 'draft' then
    raise exception 'เสนอการแก้ไขได้เฉพาะฉบับร่าง' using errcode = '22023', hint = 'smart_doc_not_draft';
  end if;
  if p_base_seq is null or p_base_seq > v_doc.head_seq or p_base_seq < 0 then
    raise exception 'base_seq ไม่ถูกต้อง' using errcode = '22023';
  end if;
  if jsonb_typeof(p_commands) is distinct from 'array' or jsonb_array_length(p_commands) = 0 then
    raise exception 'ต้องมีคำสั่งอย่างน้อยหนึ่งรายการ' using errcode = '22023';
  end if;
  if pg_column_size(p_commands) > 1048576 then
    raise exception 'ข้อเสนอการแก้ไขใหญ่เกินไป' using errcode = '22023';
  end if;
  insert into public.smart_doc_change_sets (document_id, base_seq, commands, summary, actor_type, proposed_by)
  values (p_document_id, p_base_seq, p_commands, coalesce(p_summary, ''), public.smart_doc_actor_type(), v_uid)
  returning * into v_cs;
  return v_cs;
end;
$$;

create or replace function public.smart_doc_reject_change_set(p_change_set_id uuid)
returns public.smart_doc_change_sets
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.smart_doc_require_staff();
  v_cs public.smart_doc_change_sets;
begin
  select * into v_cs from public.smart_doc_change_sets where id = p_change_set_id for update;
  if not found or coalesce(public.smart_doc_document_access(v_cs.document_id), '') not in ('owner', 'editor') then
    raise exception 'ไม่พบข้อเสนอการแก้ไข หรือคุณไม่มีสิทธิ์' using errcode = '42501';
  end if;
  if v_cs.status <> 'pending' then
    raise exception 'ข้อเสนอนี้ได้รับการตัดสินแล้ว' using errcode = '22023';
  end if;
  update public.smart_doc_change_sets set status = 'rejected', decided_by = v_uid, decided_at = now()
  where id = p_change_set_id returning * into v_cs;
  return v_cs;
end;
$$;

create or replace function public.smart_doc_update_document_meta(
  p_document_id uuid, p_title text, p_academic_year text, p_semester text, p_numeral_style text)
returns public.smart_doc_documents
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_doc public.smart_doc_documents;
begin
  perform public.smart_doc_require_staff();
  if public.smart_doc_actor_type() = 'agent' then
    raise exception 'ผู้ช่วยอัตโนมัติแก้ข้อมูลเอกสารโดยตรงไม่ได้' using errcode = '42501';
  end if;
  if coalesce(public.smart_doc_document_access(p_document_id), '') not in ('owner', 'editor') then
    raise exception 'ไม่พบเอกสาร หรือคุณไม่มีสิทธิ์แก้ไข' using errcode = '42501';
  end if;
  update public.smart_doc_documents set
    title = btrim(p_title), academic_year = p_academic_year, semester = p_semester, numeral_style = p_numeral_style
  where id = p_document_id and status = 'draft'
  returning * into v_doc;
  if not found then
    raise exception 'แก้ไขได้เฉพาะฉบับร่าง' using errcode = '22023', hint = 'smart_doc_not_draft';
  end if;
  return v_doc;
end;
$$;

-- Finalize: owner only, a human decision (never an agent).
create or replace function public.smart_doc_finalize_document(p_document_id uuid, p_base_seq bigint)
returns public.smart_doc_documents
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.smart_doc_require_staff();
  v_doc public.smart_doc_documents;
begin
  if public.smart_doc_actor_type() = 'agent' then
    raise exception 'ผู้ช่วยอัตโนมัติยืนยันเอกสารฉบับจริงไม่ได้' using errcode = '42501';
  end if;
  if coalesce(public.smart_doc_document_access(p_document_id), '') <> 'owner' then
    raise exception 'เฉพาะเจ้าของเอกสารยืนยันฉบับจริงได้' using errcode = '42501';
  end if;
  select * into v_doc from public.smart_doc_documents where id = p_document_id for update;
  if v_doc.status <> 'draft' then
    raise exception 'เอกสารนี้ไม่ใช่ฉบับร่าง' using errcode = '22023', hint = 'smart_doc_not_draft';
  end if;
  if p_base_seq is distinct from v_doc.head_seq then
    raise exception 'เอกสารถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดฉบับล่าสุด' using errcode = '40001', hint = 'smart_doc_conflict';
  end if;
  perform public.smart_doc_assert_valid_data(
    (select field_schema from public.smart_doc_template_versions where id = v_doc.template_version_id), v_doc.data, true);
  update public.smart_doc_change_sets set status = 'superseded', decided_at = now()
  where document_id = p_document_id and status = 'pending';
  update public.smart_doc_documents set status = 'final', finalized_at = now(), finalized_by = v_uid
  where id = p_document_id returning * into v_doc;
  return v_doc;
end;
$$;

create or replace function public.smart_doc_cancel_document(p_document_id uuid, p_reason text)
returns public.smart_doc_documents
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.smart_doc_require_staff();
  v_doc public.smart_doc_documents;
begin
  if public.smart_doc_actor_type() = 'agent' then
    raise exception 'ผู้ช่วยอัตโนมัติยกเลิกเอกสารไม่ได้' using errcode = '42501';
  end if;
  if coalesce(public.smart_doc_document_access(p_document_id), '') <> 'owner' then
    raise exception 'เฉพาะเจ้าของเอกสารยกเลิกได้' using errcode = '42501';
  end if;
  update public.smart_doc_documents set
    status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid, cancel_reason = nullif(btrim(coalesce(p_reason, '')), '')
  where id = p_document_id and status = 'final'
  returning * into v_doc;
  if not found then
    raise exception 'ยกเลิกได้เฉพาะเอกสารฉบับจริง (ฉบับร่างให้ลบแทน)' using errcode = '22023';
  end if;
  return v_doc;
end;
$$;

create or replace function public.smart_doc_delete_draft(p_document_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.smart_doc_require_staff();
  if public.smart_doc_actor_type() = 'agent' then
    raise exception 'ผู้ช่วยอัตโนมัติลบเอกสารไม่ได้' using errcode = '42501';
  end if;
  if coalesce(public.smart_doc_document_access(p_document_id), '') <> 'owner' then
    raise exception 'เฉพาะเจ้าของเอกสารลบได้' using errcode = '42501';
  end if;
  delete from public.smart_doc_documents where id = p_document_id and status = 'draft';
  if not found then
    raise exception 'ลบได้เฉพาะฉบับร่าง' using errcode = '22023';
  end if;
end;
$$;

-- Reuse: copy a readable document (e.g. last year's) into a new draft of
-- the caller. Year/date changes are then ordinary commands (shift_year).
create or replace function public.smart_doc_clone_document(p_source_document_id uuid, p_title text default null)
returns public.smart_doc_documents
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := public.smart_doc_require_staff();
  v_src public.smart_doc_documents;
  v_ver public.smart_doc_template_versions;
  v_doc public.smart_doc_documents;
begin
  if public.smart_doc_document_access(p_source_document_id) is null then
    raise exception 'ไม่พบเอกสาร หรือคุณไม่มีสิทธิ์' using errcode = '42501';
  end if;
  select * into v_src from public.smart_doc_documents where id = p_source_document_id;
  select * into v_ver from public.smart_doc_template_versions where id = v_src.template_version_id;
  if public.smart_doc_template_access(v_ver.template_id) is null then
    raise exception 'คุณไม่มีสิทธิ์ใช้แบบฟอร์มของเอกสารนี้' using errcode = '42501';
  end if;
  if v_ver.status = 'retired' then
    raise exception 'แบบฟอร์มเวอร์ชันของเอกสารนี้เลิกใช้แล้ว' using errcode = '22023', hint = 'smart_doc_version_retired';
  end if;
  perform public.smart_doc_assert_valid_data(v_ver.field_schema, v_src.data, false);

  insert into public.smart_doc_documents (owner_id, template_version_id, category_key, title, data, academic_year, semester, numeral_style, source_document_id, head_seq)
  values (v_uid, v_src.template_version_id, v_src.category_key, coalesce(nullif(btrim(p_title), ''), v_src.title || ' (สำเนา)'),
          v_src.data, v_src.academic_year, v_src.semester, v_src.numeral_style, v_src.id, 1)
  returning * into v_doc;

  insert into public.smart_doc_revisions (document_id, seq, command, data_after, actor_type, actor_id)
  values (v_doc.id, 1, jsonb_build_object('type', 'clone_from_document', 'sourceDocumentId', v_src.id, 'sourceSeq', v_src.head_seq),
          v_doc.data, public.smart_doc_actor_type(), v_uid);
  return v_doc;
end;
$$;

-- =====================================================================
-- 8. Row Level Security
-- =====================================================================

alter table public.smart_doc_categories enable row level security;
alter table public.smart_doc_source_files enable row level security;
alter table public.smart_doc_templates enable row level security;
alter table public.smart_doc_template_versions enable row level security;
alter table public.smart_doc_field_mappings enable row level security;
alter table public.smart_doc_template_shares enable row level security;
alter table public.smart_doc_documents enable row level security;
alter table public.smart_doc_document_shares enable row level security;
alter table public.smart_doc_change_sets enable row level security;
alter table public.smart_doc_revisions enable row level security;
alter table public.smart_doc_audit_log enable row level security;

-- categories
create policy smart_doc_categories_select on public.smart_doc_categories
  for select to authenticated using (public.smart_doc_is_staff());

-- source files: owner inserts/reads/deletes (delete blocked by FK while in use)
-- (the owner_id check comes first: helper functions cannot see a row that
-- is being inserted, and INSERT ... RETURNING is checked against SELECT)
create policy smart_doc_source_files_select on public.smart_doc_source_files
  for select to authenticated
  using ((public.smart_doc_is_staff() and owner_id = auth.uid()) or public.smart_doc_can_read_source_file(id));
create policy smart_doc_source_files_insert on public.smart_doc_source_files
  for insert to authenticated with check (public.smart_doc_is_staff() and owner_id = auth.uid());
create policy smart_doc_source_files_delete on public.smart_doc_source_files
  for delete to authenticated using (public.smart_doc_is_staff() and owner_id = auth.uid());

-- templates
create policy smart_doc_templates_select on public.smart_doc_templates
  for select to authenticated
  using ((public.smart_doc_is_staff() and owner_id = auth.uid()) or public.smart_doc_template_access(id) is not null);
create policy smart_doc_templates_insert on public.smart_doc_templates
  for insert to authenticated with check (public.smart_doc_is_staff() and owner_id = auth.uid());
create policy smart_doc_templates_update on public.smart_doc_templates
  for update to authenticated
  using (public.smart_doc_template_access(id) in ('owner', 'editor'))
  with check (public.smart_doc_template_access(id) in ('owner', 'editor'));
create policy smart_doc_templates_delete on public.smart_doc_templates
  for delete to authenticated using (public.smart_doc_is_staff() and owner_id = auth.uid());

-- versions (insert via RPC; content updates on drafts; delete drafts)
create policy smart_doc_versions_select on public.smart_doc_template_versions
  for select to authenticated using (public.smart_doc_template_access(template_id) is not null);
create policy smart_doc_versions_update on public.smart_doc_template_versions
  for update to authenticated
  using (status = 'draft' and public.smart_doc_template_access(template_id) in ('owner', 'editor'))
  with check (status = 'draft' and public.smart_doc_template_access(template_id) in ('owner', 'editor'));
create policy smart_doc_versions_delete on public.smart_doc_template_versions
  for delete to authenticated
  using (status = 'draft' and public.smart_doc_template_access(template_id) in ('owner', 'editor'));

-- field mappings (draft check is in the trigger)
create policy smart_doc_field_mappings_select on public.smart_doc_field_mappings
  for select to authenticated using (public.smart_doc_version_access(version_id) is not null);
create policy smart_doc_field_mappings_insert on public.smart_doc_field_mappings
  for insert to authenticated with check (public.smart_doc_version_access(version_id) in ('owner', 'editor'));
create policy smart_doc_field_mappings_update on public.smart_doc_field_mappings
  for update to authenticated
  using (public.smart_doc_version_access(version_id) in ('owner', 'editor'))
  with check (public.smart_doc_version_access(version_id) in ('owner', 'editor'));
create policy smart_doc_field_mappings_delete on public.smart_doc_field_mappings
  for delete to authenticated using (public.smart_doc_version_access(version_id) in ('owner', 'editor'));

-- template shares: owner manages; grantee sees own grant
create policy smart_doc_template_shares_select on public.smart_doc_template_shares
  for select to authenticated
  using (public.smart_doc_is_staff() and (grantee_id = auth.uid() or public.smart_doc_template_access(template_id) = 'owner'));
create policy smart_doc_template_shares_insert on public.smart_doc_template_shares
  for insert to authenticated with check (public.smart_doc_template_access(template_id) = 'owner');
create policy smart_doc_template_shares_update on public.smart_doc_template_shares
  for update to authenticated
  using (public.smart_doc_template_access(template_id) = 'owner')
  with check (public.smart_doc_template_access(template_id) = 'owner');
create policy smart_doc_template_shares_delete on public.smart_doc_template_shares
  for delete to authenticated using (public.smart_doc_template_access(template_id) = 'owner' or (public.smart_doc_is_staff() and grantee_id = auth.uid()));

-- documents: read by owner/shares; every write goes through RPCs
create policy smart_doc_documents_select on public.smart_doc_documents
  for select to authenticated using (public.smart_doc_document_access(id) is not null);

create policy smart_doc_document_shares_select on public.smart_doc_document_shares
  for select to authenticated
  using (public.smart_doc_is_staff() and (grantee_id = auth.uid() or public.smart_doc_document_access(document_id) = 'owner'));
create policy smart_doc_document_shares_insert on public.smart_doc_document_shares
  for insert to authenticated with check (public.smart_doc_document_access(document_id) = 'owner');
create policy smart_doc_document_shares_update on public.smart_doc_document_shares
  for update to authenticated
  using (public.smart_doc_document_access(document_id) = 'owner')
  with check (public.smart_doc_document_access(document_id) = 'owner');
create policy smart_doc_document_shares_delete on public.smart_doc_document_shares
  for delete to authenticated using (public.smart_doc_document_access(document_id) = 'owner' or (public.smart_doc_is_staff() and grantee_id = auth.uid()));

create policy smart_doc_revisions_select on public.smart_doc_revisions
  for select to authenticated using (public.smart_doc_document_access(document_id) is not null);
create policy smart_doc_change_sets_select on public.smart_doc_change_sets
  for select to authenticated using (public.smart_doc_document_access(document_id) is not null);

-- audit log: your own actions, actions on what you own; admins see all
create policy smart_doc_audit_log_select on public.smart_doc_audit_log
  for select to authenticated
  using (public.smart_doc_is_staff() and (actor_id = auth.uid() or resource_owner_id = auth.uid() or public.smart_doc_is_admin()));

-- =====================================================================
-- 9. Privileges (Supabase grants everything to anon/authenticated by
--    default — narrow it explicitly)
-- =====================================================================

revoke all on table
  public.smart_doc_categories, public.smart_doc_source_files, public.smart_doc_templates,
  public.smart_doc_template_versions, public.smart_doc_field_mappings, public.smart_doc_template_shares,
  public.smart_doc_documents, public.smart_doc_document_shares, public.smart_doc_change_sets,
  public.smart_doc_revisions, public.smart_doc_audit_log
from anon, authenticated;

grant select on table
  public.smart_doc_categories, public.smart_doc_source_files, public.smart_doc_templates,
  public.smart_doc_template_versions, public.smart_doc_field_mappings, public.smart_doc_template_shares,
  public.smart_doc_documents, public.smart_doc_document_shares, public.smart_doc_change_sets,
  public.smart_doc_revisions, public.smart_doc_audit_log
to authenticated;

grant insert (file_name, format, mime_type, size_bytes, sha256, storage_path) on public.smart_doc_source_files to authenticated;
grant delete on public.smart_doc_source_files to authenticated;

grant insert (category_key, name, description, visibility) on public.smart_doc_templates to authenticated;
grant update (category_key, name, description, visibility, is_archived) on public.smart_doc_templates to authenticated;
grant delete on public.smart_doc_templates to authenticated;

grant update (render_strategy, source_file_id, instrumented_file_id, field_schema, repeatable_blocks, formatters,
              data_bindings, manifest_version, notes) on public.smart_doc_template_versions to authenticated;
grant delete on public.smart_doc_template_versions to authenticated;

grant insert (version_id, field_key, target_kind, locator, formatter, block_key, sort_order) on public.smart_doc_field_mappings to authenticated;
grant update (field_key, target_kind, locator, formatter, block_key, sort_order) on public.smart_doc_field_mappings to authenticated;
grant delete on public.smart_doc_field_mappings to authenticated;

grant insert (template_id, grantee_id, role) on public.smart_doc_template_shares to authenticated;
grant update (role) on public.smart_doc_template_shares to authenticated;
grant delete on public.smart_doc_template_shares to authenticated;

grant insert (document_id, grantee_id, role) on public.smart_doc_document_shares to authenticated;
grant update (role) on public.smart_doc_document_shares to authenticated;
grant delete on public.smart_doc_document_shares to authenticated;

-- functions: nothing for anon; authenticated may call helpers (used inside
-- policies) and RPCs; internal trigger/log functions are not callable.
revoke all on function
  public.smart_doc_enabled(), public.smart_doc_is_staff(), public.smart_doc_is_admin(), public.smart_doc_actor_type(),
  public.smart_doc_require_staff(), public.smart_doc_template_access(uuid), public.smart_doc_version_access(uuid),
  public.smart_doc_document_access(uuid), public.smart_doc_can_read_source_file(uuid), public.smart_doc_can_read_source_path(text),
  public.smart_doc_log(text, text, uuid, uuid, jsonb), public.smart_doc_audit_trigger(), public.smart_doc_templates_guard(),
  public.smart_doc_versions_guard(), public.smart_doc_field_mappings_guard(), public.smart_doc_shares_guard(),
  public.smart_doc_append_only(),
  public.smart_doc_create_template_version(uuid, uuid), public.smart_doc_transition_template_version(uuid, text),
  public.smart_doc_create_document(uuid, text, jsonb, text, text, text),
  public.smart_doc_commit_revision(uuid, bigint, jsonb, jsonb, uuid),
  public.smart_doc_propose_change_set(uuid, bigint, jsonb, text), public.smart_doc_reject_change_set(uuid),
  public.smart_doc_update_document_meta(uuid, text, text, text, text),
  public.smart_doc_finalize_document(uuid, bigint), public.smart_doc_cancel_document(uuid, text),
  public.smart_doc_delete_draft(uuid), public.smart_doc_clone_document(uuid, text)
from public, anon;

grant execute on function
  public.smart_doc_enabled(), public.smart_doc_is_staff(), public.smart_doc_is_admin(), public.smart_doc_actor_type(),
  public.smart_doc_template_access(uuid), public.smart_doc_version_access(uuid), public.smart_doc_document_access(uuid),
  public.smart_doc_can_read_source_file(uuid), public.smart_doc_can_read_source_path(text),
  public.smart_doc_create_template_version(uuid, uuid), public.smart_doc_transition_template_version(uuid, text),
  public.smart_doc_create_document(uuid, text, jsonb, text, text, text),
  public.smart_doc_commit_revision(uuid, bigint, jsonb, jsonb, uuid),
  public.smart_doc_propose_change_set(uuid, bigint, jsonb, text), public.smart_doc_reject_change_set(uuid),
  public.smart_doc_update_document_meta(uuid, text, text, text, text),
  public.smart_doc_finalize_document(uuid, bigint), public.smart_doc_cancel_document(uuid, text),
  public.smart_doc_delete_draft(uuid), public.smart_doc_clone_document(uuid, text)
to authenticated;

-- Supabase also grants EXECUTE on new functions to authenticated directly:
-- take it back from everything that is internal.
revoke all on function
  public.smart_doc_require_staff(), public.smart_doc_log(text, text, uuid, uuid, jsonb), public.smart_doc_audit_trigger(),
  public.smart_doc_templates_guard(), public.smart_doc_versions_guard(), public.smart_doc_field_mappings_guard(),
  public.smart_doc_shares_guard(), public.smart_doc_append_only()
from authenticated;
revoke all on sequence public.smart_doc_audit_log_id_seq from anon, authenticated;

-- =====================================================================
-- 10. Storage: private bucket for original source files
--     Path: <owner uuid>/<random>.<ext>
-- =====================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'smart-doc-sources',
  'smart-doc-sources',
  false,
  20971520,
  array[
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/pdf'
  ]
)
on conflict (id) do nothing;

create policy smart_doc_sources_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'smart-doc-sources'
    and public.smart_doc_is_staff()
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy smart_doc_sources_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'smart-doc-sources'
    and public.smart_doc_is_staff()
    and ((storage.foldername(name))[1] = auth.uid()::text or public.smart_doc_can_read_source_path(name))
  );

-- Delete only files that are not (or no longer) registered.
create policy smart_doc_sources_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'smart-doc-sources'
    and public.smart_doc_is_staff()
    and (storage.foldername(name))[1] = auth.uid()::text
    and not exists (select 1 from public.smart_doc_source_files f where f.storage_path = name)
  );

commit;
