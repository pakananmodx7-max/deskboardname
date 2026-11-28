-- KrunameClass / Class N — Universal Smart Document Studio, Phase 4:
-- Template Verification Evidence
--
-- STATUS: PREPARED, NOT APPLIED. The owner runs it in the SQL Editor after
-- review: 0036_precheck.sql → this file → 0036_postcheck.sql.
-- Undo: 0036_rollback.sql. Runbook: docs/smart-documents/PRODUCTION_RUNBOOK_0036.md
--
-- Requires 0034 (installed 2026-11-28) and 0035 (installed 2026-11-28).
-- Uses from them only:
--   0034: smart_doc_require_staff(), smart_doc_is_staff(), smart_doc_is_admin(),
--         smart_doc_version_access(), smart_doc_append_only(), smart_doc_log(),
--         smart_doc_template_versions, smart_doc_templates, smart_doc_source_files
--   0035: smart_doc_school_role() — who may sign off a verification
-- Does NOT touch app_settings, any existing table, any existing policy, or
-- Storage. It adds ONE table, ONE view and THREE functions, all prefixed
-- smart_doc_.
--
-- Why: a template may only be called "ตรวจสอบแล้ว" when a real file was
-- tested AND a person with the right to do so confirmed the result. This
-- table is where that evidence lives: template version, capability, what
-- kind of test, the renderer, the fonts that were really used, the date,
-- the reviewer and a reference to the artifact. Rows are append-only, so a
-- status can always be traced back to its evidence.
--
-- Deliberately NOT stored here: the computed status. It is derived from the
-- evidence by one rule, in SQL (smart_doc_verification_status) and in
-- TypeScript (fidelity/capabilities.ts), so no one can set a status by
-- hand. Automated tests on synthetic files never raise a status.

begin;

do $$
declare
  v_missing text[] := '{}';
begin
  if to_regclass('public.smart_doc_template_verifications') is not null then
    raise exception '0036 is already applied (smart_doc_template_verifications exists). Nothing was changed.';
  end if;
  if to_regclass('public.smart_doc_template_versions') is null then v_missing := v_missing || 'migration 0034 (smart_doc_template_versions)'::text; end if;
  if to_regclass('public.smart_doc_source_files') is null then v_missing := v_missing || 'public.smart_doc_source_files'::text; end if;
  if to_regprocedure('public.smart_doc_require_staff()') is null then v_missing := v_missing || 'public.smart_doc_require_staff()'::text; end if;
  if to_regprocedure('public.smart_doc_version_access(uuid)') is null then v_missing := v_missing || 'public.smart_doc_version_access(uuid)'::text; end if;
  if to_regprocedure('public.smart_doc_append_only()') is null then v_missing := v_missing || 'public.smart_doc_append_only()'::text; end if;
  if to_regprocedure('public.smart_doc_log(text,text,uuid,uuid,jsonb)') is null then v_missing := v_missing || 'public.smart_doc_log(...)'::text; end if;
  if to_regprocedure('public.smart_doc_school_role(uuid)') is null then v_missing := v_missing || 'migration 0035 (smart_doc_school_role)'::text; end if;
  if to_regclass('public.profiles') is null then v_missing := v_missing || 'public.profiles'::text; end if;
  if cardinality(v_missing) > 0 then
    raise exception '0036 cannot run: missing %. Nothing was changed.', array_to_string(v_missing, ', ');
  end if;
end;
$$;

-- ── Evidence table ───────────────────────────────────────────────────────
-- One row per (version, capability, test). Append-only: a wrong entry is
-- corrected by adding a newer one, never by editing history.

create table public.smart_doc_template_verifications (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.smart_doc_template_versions (id) on delete cascade,
  -- the 11 capabilities of the Template Capability Registry (fidelity/capabilities.ts)
  capability text not null check (capability in (
    'edit_text', 'change_date', 'change_year', 'replace_staff', 'add_remove_items', 'edit_table',
    'edit_exam', 'school_adaptation', 'export_docx', 'export_pdf', 'export_xlsx')),
  -- synthetic_test: invented fixture — never raises a status
  -- real_file_test / visual_regression / word_comparison: the school's own file
  -- human_review: a person opened or printed the result and confirmed it
  kind text not null check (kind in ('synthetic_test', 'real_file_test', 'visual_regression', 'word_comparison', 'human_review')),
  result text not null check (result in ('pass', 'fail')),
  -- which renderer produced what was judged; 'user-word' and 'pdf-direct'
  -- are authoritative, 'libreoffice-service' is not (ADR-0016)
  renderer text not null default 'none' check (renderer in ('user-word', 'pdf-direct', 'libreoffice-service', 'none')),
  -- [{"family": "TH SarabunPSK", "version": "...", "sha256": "..."}] — the
  -- fonts really used, so a result is never read as proof for another font
  fonts jsonb not null default '[]'::jsonb check (jsonb_typeof(fonts) = 'array'),
  -- {"case": "FID-07", "pages": 5, "diffPixels": 0, "artifact": "<path>"} — no personal data
  evidence jsonb not null default '{}'::jsonb check (jsonb_typeof(evidence) = 'object'),
  -- the file that was tested, when it is registered in the system
  source_file_id uuid references public.smart_doc_source_files (id) on delete set null,
  reviewer_id uuid default auth.uid() references public.profiles (id) on delete set null,
  reviewed_at timestamptz not null default now(),
  note text not null default '' check (char_length(note) <= 2000),
  created_at timestamptz not null default now(),
  -- a human sign-off states who did it
  constraint smart_doc_verifications_reviewer_required check (kind <> 'human_review' or reviewer_id is not null),
  -- a renderer-based judgement says which renderer it was
  constraint smart_doc_verifications_renderer_required check (kind not in ('visual_regression', 'word_comparison') or renderer <> 'none')
);
create index smart_doc_verifications_version_idx on public.smart_doc_template_verifications (version_id, capability, reviewed_at desc);

alter table public.smart_doc_template_verifications enable row level security;

-- Read: anyone who can see the template version. Writes go only through
-- the RPC below (no insert/update/delete policy exists).
create policy smart_doc_verifications_select on public.smart_doc_template_verifications
  for select to authenticated using (public.smart_doc_version_access(version_id) is not null);

create trigger smart_doc_verifications_append_only before update or delete on public.smart_doc_template_verifications
  for each row execute function public.smart_doc_append_only();

-- anon never reads it; authenticated reads only through the policy above
revoke all on table public.smart_doc_template_verifications from anon, authenticated;
grant select on table public.smart_doc_template_verifications to authenticated;

-- ── Who may sign off ─────────────────────────────────────────────────────
-- Automated evidence: whoever may edit the template.
-- human_review: a school editor/admin, or a Class N admin. A teacher cannot
-- declare their own import "ตรวจสอบแล้ว" on their own.

create or replace function public.smart_doc_can_review_template(p_version_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    public.smart_doc_is_admin()
    or exists (
      select 1
      from public.smart_doc_schools s
      where public.smart_doc_school_role(s.id) in ('school_admin', 'editor')
    ),
    false)
  and public.smart_doc_version_access(p_version_id) is not null
$$;

-- ── Record one piece of evidence ─────────────────────────────────────────

create or replace function public.smart_doc_record_verification(
  p_version_id uuid,
  p_capability text,
  p_kind text,
  p_result text,
  p_renderer text default 'none',
  p_fonts jsonb default '[]'::jsonb,
  p_evidence jsonb default '{}'::jsonb,
  p_source_file_id uuid default null,
  p_note text default ''
)
returns public.smart_doc_template_verifications
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_access text;
  v_row public.smart_doc_template_verifications;
  v_owner uuid;
begin
  perform public.smart_doc_require_staff();
  v_access := public.smart_doc_version_access(p_version_id);
  if v_access is null then
    raise exception 'ไม่พบแม่แบบนี้ หรือคุณไม่มีสิทธิ์' using errcode = '42501', hint = 'smart_doc_forbidden';
  end if;
  if v_access not in ('owner', 'editor') then
    raise exception 'เฉพาะเจ้าของหรือผู้แก้ไขแม่แบบบันทึกผลการตรวจสอบได้' using errcode = '42501', hint = 'smart_doc_forbidden';
  end if;
  if p_kind = 'human_review' and not public.smart_doc_can_review_template(p_version_id) then
    raise exception 'การยืนยันผลด้วยคน ต้องทำโดยผู้มีสิทธิ์ของโรงเรียน (editor หรือ school_admin)'
      using errcode = '42501', hint = 'smart_doc_forbidden';
  end if;
  if p_source_file_id is not null and not public.smart_doc_can_read_source_file(p_source_file_id) then
    raise exception 'ไม่พบไฟล์ที่ใช้ทดสอบ หรือคุณไม่มีสิทธิ์ใช้ไฟล์นี้' using errcode = '42501';
  end if;

  insert into public.smart_doc_template_verifications (
    version_id, capability, kind, result, renderer, fonts, evidence, source_file_id, reviewer_id, note)
  values (
    p_version_id, p_capability, p_kind, p_result, coalesce(p_renderer, 'none'),
    coalesce(p_fonts, '[]'::jsonb), coalesce(p_evidence, '{}'::jsonb), p_source_file_id,
    coalesce(auth.uid(), null), coalesce(p_note, ''))
  returning * into v_row;

  select t.owner_id into v_owner
  from public.smart_doc_template_versions v
  join public.smart_doc_templates t on t.id = v.template_id
  where v.id = p_version_id;
  perform public.smart_doc_log('template_version.verify', 'template_version', p_version_id, v_owner,
    jsonb_build_object('capability', p_capability, 'kind', p_kind, 'result', p_result, 'renderer', coalesce(p_renderer, 'none')));
  return v_row;
end;
$$;

-- ── Status derived from the evidence (the only way a status exists) ───────
-- Mirrors fidelity/capabilities.ts statusOf():
--   a failed non-synthetic test, or no passing real-file test → unverified
--   a passing real-file test, no human sign-off               → partially_verified
--   both                                                     → verified
-- 'limited_support' is a property of the file type, not of evidence, so it
-- is decided by the client from the template's structure.

create or replace function public.smart_doc_verification_status(p_version_id uuid)
returns table (capability text, status text, evidence_count bigint, last_reviewed_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    e.capability,
    case
      when bool_or(e.kind <> 'synthetic_test' and e.result = 'fail') then 'unverified'
      when not bool_or(e.kind = 'real_file_test' and e.result = 'pass') then 'unverified'
      when bool_or(e.kind = 'human_review' and e.result = 'pass') then 'verified'
      else 'partially_verified'
    end as status,
    count(*) as evidence_count,
    max(e.reviewed_at) as last_reviewed_at
  from public.smart_doc_template_verifications e
  where e.version_id = p_version_id
    and public.smart_doc_version_access(p_version_id) is not null
  group by e.capability
$$;

-- One row per version and capability, for lists (RLS of the table applies).
create view public.smart_doc_template_verification_summary
with (security_invoker = true) as
select
  e.version_id,
  e.capability,
  count(*) as evidence_count,
  bool_or(e.kind = 'real_file_test' and e.result = 'pass') as real_file_pass,
  bool_or(e.kind = 'human_review' and e.result = 'pass') as human_pass,
  bool_or(e.kind <> 'synthetic_test' and e.result = 'fail') as has_failure,
  max(e.reviewed_at) as last_reviewed_at
from public.smart_doc_template_verifications e
group by e.version_id, e.capability;

revoke all on table public.smart_doc_template_verification_summary from anon, authenticated;
grant select on table public.smart_doc_template_verification_summary to authenticated;

-- only the RPC may write evidence; the helpers are read-only for clients
revoke all on function public.smart_doc_can_review_template(uuid) from anon;
revoke all on function public.smart_doc_verification_status(uuid) from anon;
revoke all on function public.smart_doc_record_verification(uuid, text, text, text, text, jsonb, jsonb, uuid, text) from anon;

commit;
