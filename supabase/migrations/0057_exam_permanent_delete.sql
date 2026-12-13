-- Smart Exam Studio — permanent delete of an exam (for test or unwanted exams).
--
-- NOT applied to Production. Run only with the owner's approval. Requires 0047–0056 (it stops with a
-- clear message if one is missing).
--
-- ADDITIVE: one new table (exam_deletion_log) and new functions (three callable by a signed-in teacher). No existing table, policy,
-- trigger, foreign key or function changes. sgs_scores, assignment_submissions, students,
-- classrooms, subjects, sgs_score_columns and the publication tables are never written. Re-runnable.
--
-- How a permanent delete works
--   1. exam_deletion_preview(exam) — read only. The owner sees what would be removed (counts of every
--      kind of record, number and size of stored files), what is kept, and what blocks the delete.
--   2. delete_exam_permanently(exam, confirm) — one transaction. The caller must own the exam and type
--      the exam's title or the word DELETE. Every check of the preview runs again under a row lock.
--      Records are removed table by table, children first, by explicit statements. Only at the end is
--      the exam row itself removed; by then every table that was emptied explicitly is checked to be
--      empty, so the remaining foreign-key cascades can only reach the exam's own append-only working
--      history (scan-review log, written-score log, score-review log, and gradebook attempts that wrote
--      nothing), which those tables only release through the removal of the whole exam (0052–0055).
--      Any failure rolls everything back: nothing is half deleted.
--      One minimal audit row is written in the same transaction (title, type, counts, file numbers:
--      no exam content, no answers, no scores, no student data).
--   3. The browser then deletes the files the function returned (the exam's own scan folder
--      <owner>/<exam>/ in 'exam-scans' and the picture folders <owner>/<doc>/ of the documents that were
--      deleted, in 'exam-assets'). The existing storage policies let a teacher delete only inside their
--      own folder, so no other file can be touched.
--   4. exam_deletion_check_files(deletion) — the server counts which of those files still exist and
--      records removed / failed in the audit row. Leftover files are listed so they can be deleted again.
--      Records go first and files second on purpose: a failure leaves at worst a private file that no
--      record points to (cleaned by a retry), never a record that points to a missing file.
--
-- What blocks a delete (the teacher cannot override it; it needs a separate, approved procedure)
--   * any score publication of the exam (published, superseded or revoked): students may have seen it
--   * any score saved to the gradebook (a synced item, or a batch that wrote or updated a cell)
--
-- What is never deleted
--   * students, classrooms, subjects, enrolments, sgs_scores, assignment_submissions, the gradebook
--     columns linked to the exam (only the link goes), answer-sheet templates, written-document templates,
--     and documents also used by another exam (they are only detached from this one).

begin;

do $$
begin
  if to_regclass('public.exam_sessions') is null or to_regclass('public.exam_sheets') is null
     or to_regclass('public.exam_written_docs') is null or to_regclass('public.exam_answer_keys') is null
     or to_regclass('public.exam_scan_results') is null or to_regclass('public.exam_scan_review_log') is null
     or to_regclass('public.exam_written_scores') is null or to_regclass('public.exam_score_reviews') is null
     or to_regclass('public.exam_gradebook_batches') is null or to_regclass('public.exam_score_publications') is null then
    raise exception '0057 ต้องติดตั้ง Migration 0047–0056 ก่อน';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 1. Audit of permanent deletes (minimal, append-only)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.exam_deletion_log (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null,                       -- no foreign key: the exam no longer exists
  owner_id uuid references public.profiles (id) on delete set null,
  title text not null check (char_length(title) <= 300),
  exam_type text,
  format text,
  academic_year text,
  semester text,
  counts jsonb not null default '{}'::jsonb,   -- numbers of removed records per kind, nothing else
  asset_folders uuid[] not null default '{}',  -- ids of the deleted documents (their picture folders)
  files_expected integer not null default 0 check (files_expected >= 0),
  files_removed integer check (files_removed >= 0),
  files_failed integer check (files_failed >= 0),
  files_checked_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists exam_deletion_log_exam_idx on public.exam_deletion_log (exam_id);
create index if not exists exam_deletion_log_owner_idx on public.exam_deletion_log (owner_id, created_at desc);

alter table public.exam_deletion_log enable row level security;
drop policy if exists exam_deletion_log_select_owner on public.exam_deletion_log;
create policy exam_deletion_log_select_owner on public.exam_deletion_log
  for select to authenticated using (owner_id = auth.uid());
revoke all on public.exam_deletion_log from anon;
revoke insert, update, delete, truncate on public.exam_deletion_log from authenticated;
grant select on public.exam_deletion_log to authenticated;

-- the record of a delete is never removed and only its file numbers (and an emptied owner) may change
create or replace function public.exam_deletion_log_is_fixed()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'บันทึกการลบถาวรลบไม่ได้' using errcode = 'P0001';
  end if;
  if (to_jsonb(new) - array['files_removed', 'files_failed', 'files_checked_at', 'owner_id'])
       is distinct from (to_jsonb(old) - array['files_removed', 'files_failed', 'files_checked_at', 'owner_id'])
     or (new.owner_id is not null and new.owner_id is distinct from old.owner_id) then
    raise exception 'บันทึกการลบถาวรแก้ไขไม่ได้' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists exam_deletion_log_fixed on public.exam_deletion_log;
create trigger exam_deletion_log_fixed before update or delete on public.exam_deletion_log
  for each row execute function public.exam_deletion_log_is_fixed();

create or replace function public.exam_deletion_log_keep()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'บันทึกการลบถาวรลบไม่ได้' using errcode = 'P0001';
end;
$$;
drop trigger if exists exam_deletion_log_keep on public.exam_deletion_log;
create trigger exam_deletion_log_keep before truncate on public.exam_deletion_log
  for each statement execute function public.exam_deletion_log_keep();

-- ---------------------------------------------------------------------------------------------
-- 2. What a delete would do (internal; the owner is checked by the callers)
-- ---------------------------------------------------------------------------------------------
create or replace function public.exam_deletion_plan(p_exam_id uuid, p_owner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  e public.exam_sessions;
  v_docs uuid[];
  v_detach integer;
  v_counts jsonb;
  v_blockers jsonb := '[]'::jsonb;
  v_pub integer;
  v_synced integer;
  v_gb_written integer;
  v_gb_attempts integer;
  v_scan_files integer; v_scan_bytes bigint;
  v_asset_files integer; v_asset_bytes bigint;
  v_columns integer;
begin
  select * into e from public.exam_sessions where id = p_exam_id and owner_id = p_owner;
  if not found then return null; end if;

  -- documents deleted with the exam: its own, not a template, not used by another exam
  select coalesce(array_agg(d.id), '{}') into v_docs
    from public.exam_written_docs d
   where d.exam_id = p_exam_id and d.owner_id = p_owner and not d.is_template
     and not exists (select 1 from public.exam_written_sheets s where s.doc_id = d.id and s.exam_id <> p_exam_id);
  select count(*) into v_detach from public.exam_written_docs d where d.exam_id = p_exam_id and not (d.id = any (v_docs));

  select count(*) into v_pub from public.exam_score_publications where exam_id = p_exam_id;
  select count(*) into v_synced from public.exam_gradebook_items where exam_id = p_exam_id and state = 'synced';
  select count(*) into v_gb_written from public.exam_gradebook_batches where exam_id = p_exam_id and (written > 0 or updated > 0);
  select count(*) into v_gb_attempts from public.exam_gradebook_batches where exam_id = p_exam_id and written = 0 and updated = 0;

  if v_pub > 0 then
    v_blockers := v_blockers || jsonb_build_object('code', 'published', 'count', v_pub,
      'message', 'รายการนี้เคยเผยแพร่คะแนนให้นักเรียนแล้ว ' || v_pub || ' ครั้ง ประวัติการเผยแพร่ต้องเก็บไว้ ลบถาวรเองไม่ได้ ต้องให้ผู้ดูแลระบบอนุมัติเป็นกรณีพิเศษ');
  end if;
  if v_synced > 0 or v_gb_written > 0 then
    v_blockers := v_blockers || jsonb_build_object('code', 'gradebook', 'count', greatest(v_synced, v_gb_written),
      'message', 'รายการนี้เคยบันทึกคะแนนลงสมุดคะแนนแล้ว ประวัติการบันทึกต้องเก็บไว้ ลบถาวรเองไม่ได้ ต้องให้ผู้ดูแลระบบอนุมัติเป็นกรณีพิเศษ');
  end if;

  select count(*), coalesce(sum((o.metadata ->> 'size')::bigint), 0) into v_scan_files, v_scan_bytes
    from storage.objects o
   where o.bucket_id = 'exam-scans' and o.name like p_owner::text || '/' || p_exam_id::text || '/%';
  select count(*), coalesce(sum((o.metadata ->> 'size')::bigint), 0) into v_asset_files, v_asset_bytes
    from storage.objects o
   where o.bucket_id = 'exam-assets' and (storage.foldername(o.name))[1] = p_owner::text
     and (storage.foldername(o.name))[2] = any (select x::text from unnest(v_docs) x);
  select count(*) into v_columns from public.exam_classrooms where exam_id = p_exam_id and sgs_column_id is not null;

  v_counts := jsonb_build_object(
    'classrooms', (select count(*) from public.exam_classrooms where exam_id = p_exam_id),
    'sections', (select count(*) from public.exam_sections where exam_id = p_exam_id),
    'answer_sheets', (select count(*) from public.exam_sheets where exam_id = p_exam_id),
    'written_docs', coalesce(array_length(v_docs, 1), 0),
    'written_doc_versions', (select count(*) from public.exam_written_doc_versions where doc_id = any (v_docs)),
    'written_sheets', (select count(*) from public.exam_written_sheets where exam_id = p_exam_id),
    'answer_keys', (select count(*) from public.exam_answer_keys where exam_id = p_exam_id),
    'answer_key_versions', (select count(*) from public.exam_answer_key_versions where exam_id = p_exam_id),
    'answer_key_items', (select count(*) from public.exam_answer_key_items where exam_id = p_exam_id),
    'scan_batches', (select count(*) from public.exam_scan_batches where exam_id = p_exam_id),
    'scan_results', (select count(*) from public.exam_scan_results where exam_id = p_exam_id),
    'scan_review_log', (select count(*) from public.exam_scan_review_log where exam_id = p_exam_id),
    'written_scores', (select count(*) from public.exam_written_scores where exam_id = p_exam_id),
    'written_gradings', (select count(*) from public.exam_written_gradings where exam_id = p_exam_id),
    'written_score_log', (select count(*) from public.exam_written_score_log where exam_id = p_exam_id),
    'score_reviews', (select count(*) from public.exam_score_reviews where exam_id = p_exam_id),
    'score_review_log', (select count(*) from public.exam_score_review_log where exam_id = p_exam_id),
    'gradebook_attempts', v_gb_attempts,
    'audit_log', (select count(*) from public.exam_audit_log where exam_id = p_exam_id)
  );

  return jsonb_build_object(
    'exam', jsonb_build_object('id', e.id, 'title', e.title, 'status', e.status, 'exam_type', e.exam_type,
                               'format', e.format, 'academic_year', e.academic_year, 'semester', e.semester),
    'counts', v_counts,
    'files', jsonb_build_object('scans', v_scan_files, 'scan_bytes', v_scan_bytes,
                                'assets', v_asset_files, 'asset_bytes', v_asset_bytes),
    'kept', jsonb_build_object('gradebook_columns', v_columns, 'shared_docs', v_detach),
    'doc_ids', to_jsonb(v_docs),
    'blockers', v_blockers,
    'can_delete', jsonb_array_length(v_blockers) = 0
  );
end;
$$;
revoke all on function public.exam_deletion_plan(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Preview for the owner (read only)
-- ---------------------------------------------------------------------------------------------
create or replace function public.exam_deletion_preview(p_exam_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_plan jsonb;
begin
  if auth.uid() is null then raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501'; end if;
  v_plan := public.exam_deletion_plan(p_exam_id, auth.uid());
  if v_plan is null then raise exception 'ไม่พบรายการสอบ หรือไม่ใช่รายการของคุณ' using errcode = 'P0001'; end if;
  return v_plan - 'doc_ids';
end;
$$;
revoke all on function public.exam_deletion_preview(uuid) from public, anon;
grant execute on function public.exam_deletion_preview(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. The permanent delete (one transaction)
-- ---------------------------------------------------------------------------------------------
-- the answer to a repeated request: the earlier result, with the files of the exam still stored
create or replace function public.exam_deletion_repeat(p_log public.exam_deletion_log)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object('deletion_id', p_log.id, 'title', p_log.title, 'counts', p_log.counts, 'repeated', true,
    'files', jsonb_build_object(
      'scans', coalesce((select jsonb_agg(o.name order by o.name) from storage.objects o where o.bucket_id = 'exam-scans'
                          and o.name like p_log.owner_id::text || '/' || p_log.exam_id::text || '/%'), '[]'::jsonb),
      'assets', coalesce((select jsonb_agg(o.name order by o.name) from storage.objects o where o.bucket_id = 'exam-assets'
                          and (storage.foldername(o.name))[1] = p_log.owner_id::text
                          and (storage.foldername(o.name))[2] = any (select x::text from unnest(p_log.asset_folders) x)), '[]'::jsonb)));
$$;
revoke all on function public.exam_deletion_repeat(public.exam_deletion_log) from public, anon, authenticated;
create or replace function public.delete_exam_permanently(p_exam_id uuid, p_confirm text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  e public.exam_sessions;
  v_plan jsonb;
  v_docs uuid[];
  v_scans text[];
  v_assets text[];
  v_log public.exam_deletion_log;
  v_left integer;
begin
  if v_uid is null then raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501'; end if;

  -- already deleted by this teacher (a repeated request after a lost answer): report it again
  select * into v_log from public.exam_deletion_log where exam_id = p_exam_id and owner_id = v_uid;
  if found then return public.exam_deletion_repeat(v_log); end if;

  select * into e from public.exam_sessions where id = p_exam_id and owner_id = v_uid for update;
  if not found then
    -- a second request that waited for the first one: the first has just deleted it
    select * into v_log from public.exam_deletion_log where exam_id = p_exam_id and owner_id = v_uid;
    if found then return public.exam_deletion_repeat(v_log); end if;
    raise exception 'ไม่พบรายการสอบ หรือไม่ใช่รายการของคุณ' using errcode = 'P0001';
  end if;
  if p_confirm is null or (btrim(p_confirm) <> 'DELETE' and btrim(p_confirm) <> btrim(e.title)) then
    raise exception 'พิมพ์ชื่อรายการสอบหรือคำว่า DELETE ให้ตรงก่อนลบ' using errcode = 'P0001';
  end if;

  v_plan := public.exam_deletion_plan(p_exam_id, v_uid);
  if not (v_plan ->> 'can_delete')::boolean then
    raise exception '%', (v_plan -> 'blockers' -> 0 ->> 'message') using errcode = 'P0001';
  end if;
  select coalesce(array_agg(x::uuid), '{}') into v_docs from jsonb_array_elements_text(v_plan -> 'doc_ids') x;

  -- the files that belong to this exam, listed before anything is removed
  select coalesce(array_agg(o.name order by o.name), '{}') into v_scans
    from storage.objects o
   where o.bucket_id = 'exam-scans' and o.name like v_uid::text || '/' || p_exam_id::text || '/%';
  select coalesce(array_agg(o.name order by o.name), '{}') into v_assets
    from storage.objects o
   where o.bucket_id = 'exam-assets' and (storage.foldername(o.name))[1] = v_uid::text
     and (storage.foldername(o.name))[2] = any (select x::text from unnest(v_docs) x);

  -- children first, one table at a time
  delete from public.exam_score_reviews where exam_id = p_exam_id;
  delete from public.exam_written_scores where exam_id = p_exam_id;
  delete from public.exam_written_gradings where exam_id = p_exam_id;
  delete from public.exam_scan_results where exam_id = p_exam_id;          -- takes each result's own review log
  delete from public.exam_scan_batches where exam_id = p_exam_id;
  delete from public.exam_answer_key_items where exam_id = p_exam_id;
  delete from public.exam_answer_key_versions where exam_id = p_exam_id;
  delete from public.exam_answer_keys where exam_id = p_exam_id;
  delete from public.exam_sheets where exam_id = p_exam_id;
  delete from public.exam_written_sheets where exam_id = p_exam_id;
  delete from public.exam_written_doc_versions where doc_id = any (v_docs);
  delete from public.exam_written_docs where id = any (v_docs);
  update public.exam_written_docs set exam_id = null where exam_id = p_exam_id;  -- shared or templates: kept
  delete from public.exam_classrooms where exam_id = p_exam_id;                 -- the gradebook column itself stays
  delete from public.exam_sections where exam_id = p_exam_id;
  delete from public.exam_audit_log where exam_id = p_exam_id;

  -- nothing may be left for a cascade except the exam's own append-only working history
  select (select count(*) from public.exam_score_reviews where exam_id = p_exam_id)
       + (select count(*) from public.exam_written_scores where exam_id = p_exam_id)
       + (select count(*) from public.exam_written_gradings where exam_id = p_exam_id)
       + (select count(*) from public.exam_scan_results where exam_id = p_exam_id)
       + (select count(*) from public.exam_scan_batches where exam_id = p_exam_id)
       + (select count(*) from public.exam_answer_keys where exam_id = p_exam_id)
       + (select count(*) from public.exam_answer_key_versions where exam_id = p_exam_id)
       + (select count(*) from public.exam_answer_key_items where exam_id = p_exam_id)
       + (select count(*) from public.exam_sheets where exam_id = p_exam_id)
       + (select count(*) from public.exam_written_sheets where exam_id = p_exam_id)
       + (select count(*) from public.exam_written_docs where exam_id = p_exam_id)
       + (select count(*) from public.exam_classrooms where exam_id = p_exam_id)
       + (select count(*) from public.exam_sections where exam_id = p_exam_id)
       + (select count(*) from public.exam_audit_log where exam_id = p_exam_id)
       + (select count(*) from public.exam_score_publications where exam_id = p_exam_id)
       + (select count(*) from public.exam_score_publication_items where exam_id = p_exam_id)
       + (select count(*) from public.exam_score_publication_outbox where exam_id = p_exam_id)
       + (select count(*) from public.exam_gradebook_items where exam_id = p_exam_id and state = 'synced')
       + (select count(*) from public.exam_gradebook_batches where exam_id = p_exam_id and (written > 0 or updated > 0))
    into v_left;
  if v_left <> 0 then
    raise exception 'ลบไม่สำเร็จ: ยังมีข้อมูลที่เชื่อมกับรายการนี้ค้างอยู่ จึงยกเลิกทั้งหมด' using errcode = 'P0001';
  end if;

  delete from public.exam_sessions where id = p_exam_id and owner_id = v_uid;

  insert into public.exam_deletion_log (exam_id, owner_id, title, exam_type, format, academic_year, semester,
                                        counts, asset_folders, files_expected)
  values (p_exam_id, v_uid, left(e.title, 300), e.exam_type, e.format, e.academic_year, e.semester,
          v_plan -> 'counts', v_docs, coalesce(array_length(v_scans, 1), 0) + coalesce(array_length(v_assets, 1), 0))
  returning * into v_log;

  return jsonb_build_object('deletion_id', v_log.id, 'title', v_log.title, 'counts', v_log.counts, 'repeated', false,
    'files', jsonb_build_object('scans', to_jsonb(v_scans), 'assets', to_jsonb(v_assets)));
end;
$$;
revoke all on function public.delete_exam_permanently(uuid, text) from public, anon;
grant execute on function public.delete_exam_permanently(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. After the browser deleted the files: the server counts what is left and records it
-- ---------------------------------------------------------------------------------------------
create or replace function public.exam_deletion_check_files(p_deletion_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_log public.exam_deletion_log;
  v_left jsonb;
  v_n integer;
begin
  if v_uid is null then raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501'; end if;
  select * into v_log from public.exam_deletion_log where id = p_deletion_id and owner_id = v_uid for update;
  if not found then raise exception 'ไม่พบบันทึกการลบ' using errcode = 'P0001'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('bucket', o.bucket_id, 'name', o.name) order by o.bucket_id, o.name), '[]'::jsonb)
    into v_left
    from storage.objects o
   where (o.bucket_id = 'exam-scans' and o.name like v_uid::text || '/' || v_log.exam_id::text || '/%')
      or (o.bucket_id = 'exam-assets' and (storage.foldername(o.name))[1] = v_uid::text
          and (storage.foldername(o.name))[2] = any (select x::text from unnest(v_log.asset_folders) x));

  v_n := jsonb_array_length(v_left);
  update public.exam_deletion_log
     set files_failed = v_n,
         files_removed = greatest(files_expected - v_n, 0),
         files_checked_at = now()
   where id = v_log.id
  returning * into v_log;

  return jsonb_build_object('deletion_id', v_log.id, 'expected', v_log.files_expected,
    'removed', v_log.files_removed, 'left', v_left);
end;
$$;
revoke all on function public.exam_deletion_check_files(uuid) from public, anon;
grant execute on function public.exam_deletion_check_files(uuid) to authenticated;

commit;

notify pgrst, 'reload schema';
