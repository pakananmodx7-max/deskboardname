-- Smart Exam Studio — Phase 11.5: scan batches and PRIVATE scan results of answer sheets.
--
-- NOT applied to Production. Run only with the owner's approval. Requires 0047 (exams), 0048
-- (answer sheets) and 0050 (answer keys); it stops with a clear message if one is missing.
--
-- Purely ADDITIVE: two new tables, seven functions, one private storage bucket with four policies.
-- Nothing existing is changed. Re-runnable.
--
-- What it guarantees
--   * A scan result is private: only the exam's owner reads it. No student policy, no student
--     function, nothing here writes sgs_scores, assignment_submissions or notifications.
--   * The reader runs in the teacher's browser. What it sends is NOT trusted for identity or for
--     the score: the server looks the sheet code up in THIS exam, resolves the answer key with
--     the Phase 11.4 rule (the sheet's own set, the version in force) and computes the
--     preliminary score itself from the classified marks.
--   * `raw` (what the reader measured) can never be changed afterwards (trigger). A teacher's
--     correction (Phase 11.6) goes to a separate column.
--   * A second scan of the same sheet page is kept and flagged as a duplicate; nothing is
--     overwritten.
--   * The preliminary score is null while any question still needs a person.

begin;

do $$
begin
  if to_regclass('public.exam_sessions') is null or to_regprocedure('public.owns_exam_session(uuid)') is null then
    raise exception '0051 needs 0047_smart_exam_studio.sql — run it first';
  end if;
  if to_regclass('public.exam_sheets') is null then
    raise exception '0051 needs 0048_exam_answer_sheets.sql — run it first';
  end if;
  if to_regprocedure('public.resolve_exam_sheet_answer_key(text,text)') is null then
    raise exception '0051 needs 0050_exam_answer_keys.sql — run it first';
  end if;
  if to_regclass('storage.buckets') is null then
    raise exception '0051 needs Supabase Storage (storage.buckets)';
  end if;
end $$;

create table if not exists public.exam_scan_batches (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  ink text not null check (ink in ('pencil', 'blue_pen')),
  source text not null check (source in ('scanner', 'camera')),
  -- the calibration profile (thresholds) and reader version this batch was read with
  profile jsonb not null,
  engine text not null check (char_length(engine) between 1 and 60),
  status text not null default 'open' check (status in ('open', 'finished', 'cancelled')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists exam_scan_batches_exam_idx on public.exam_scan_batches (exam_id, created_at desc);

create table if not exists public.exam_scan_results (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.exam_scan_batches (id) on delete cascade,
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  -- where the image came from: a file name and the page (or sheet) inside it
  source_name text not null check (char_length(source_name) between 1 and 200),
  source_page integer not null default 1 check (source_page between 1 and 2000),
  -- the straightened sheet image in the private bucket (owner's folder), or null if none was kept
  image_path text,
  -- identity, as established by the SERVER from the QR's opaque code
  sheet_id uuid references public.exam_sheets (id) on delete set null,
  sheet_code text check (sheet_code is null or sheet_code ~ '^[0-9A-F]{20}$'),
  sheet_page integer check (sheet_page is null or sheet_page between 1 and 9),
  student_id uuid references public.students (id) on delete set null,
  classroom_id uuid references public.classrooms (id) on delete set null,
  set_label text check (set_label is null or set_label in ('', 'A', 'B', 'C', 'D')),
  read_set_label text check (read_set_label is null or read_set_label in ('A', 'B', 'C', 'D')),
  template_version_id uuid references public.exam_sheet_template_versions (id) on delete set null,
  key_version_id uuid references public.exam_answer_key_versions (id) on delete set null,
  -- 'read' = every question decided by rule; 'needs_review' = a person must look; 'unreadable' = no answers
  status text not null check (status in ('read', 'needs_review', 'unreadable')),
  problem text check (problem is null or problem in (
    'no_sheet', 'no_qr', 'bad_qr', 'unknown_sheet', 'frame', 'low_resolution', 'page', 'quality',
    'sheet_void', 'set_unknown', 'set_mismatch', 'no_key', 'incompatible', 'duplicate', 'error')),
  duplicate_of uuid references public.exam_scan_results (id) on delete set null,
  -- what the reader measured, never changed afterwards
  raw jsonb not null,
  -- question number -> 1..5 (choice), 0 (blank), -1 (more than one mark), -2 (unclear)
  answers jsonb not null default '{}'::jsonb,
  -- reserved for Phase 11.6: the teacher's corrections, kept apart from the reading
  corrected jsonb,
  review_count integer not null default 0 check (review_count >= 0),
  -- preliminary and private; null while a question still needs a person or no key applies
  preliminary_score numeric(9, 2),
  score_detail jsonb,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists exam_scan_results_batch_idx on public.exam_scan_results (batch_id, created_at);
create index if not exists exam_scan_results_exam_idx on public.exam_scan_results (exam_id, created_at desc);
create index if not exists exam_scan_results_sheet_idx on public.exam_scan_results (sheet_id, sheet_page) where sheet_id is not null;

create or replace function public.exam_scan_reading_is_fixed()
returns trigger
language plpgsql
as $$
begin
  if new.raw is distinct from old.raw or new.answers is distinct from old.answers or new.batch_id is distinct from old.batch_id
     or new.exam_id is distinct from old.exam_id or new.sheet_code is distinct from old.sheet_code
     or new.source_name is distinct from old.source_name or new.created_at is distinct from old.created_at then
    raise exception 'ผลการอ่านจากการสแกนแก้ไขไม่ได้ การแก้ไขของครูต้องบันทึกแยกต่างหาก' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists exam_scan_results_fixed on public.exam_scan_results;
create trigger exam_scan_results_fixed before update on public.exam_scan_results
  for each row execute function public.exam_scan_reading_is_fixed();

alter table public.exam_scan_batches enable row level security;
alter table public.exam_scan_results enable row level security;
drop policy if exists "exam_scan_batches_select_owner" on public.exam_scan_batches;
create policy "exam_scan_batches_select_owner" on public.exam_scan_batches for select to authenticated
  using (public.owns_exam_session(exam_id));
drop policy if exists "exam_scan_results_select_owner" on public.exam_scan_results;
create policy "exam_scan_results_select_owner" on public.exam_scan_results for select to authenticated
  using (public.owns_exam_session(exam_id));
revoke all on public.exam_scan_batches, public.exam_scan_results from anon, authenticated;
grant select on public.exam_scan_batches, public.exam_scan_results to authenticated;

-- The marking rule of Phase 11.4 (answer-key/model.ts markSheet), on the server.
-- Internal: not callable by any client role.
create or replace function public.exam_answer_key_mark(p_version_id uuid, p_answers jsonb)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v public.exam_answer_key_versions%rowtype;
  i record;
  m integer;
  w numeric;
  v_earned numeric := 0;
  v_available numeric := 0;
  v_correct integer := 0;
  v_wrong integer := 0;
  v_blank integer := 0;
  v_review integer[] := '{}';
  v_missing integer := 0;
  v_score numeric;
begin
  select * into v from public.exam_answer_key_versions where id = p_version_id;
  if not found then return null; end if;
  for i in select question_index, correct_choice, max_score, rule from public.exam_answer_key_items where version_id = p_version_id order by question_index loop
    w := case when v.score_mode = 'custom' then round(i.max_score * 100) else 1 end;
    if i.rule = 'cancelled' then
      if v.cancel_policy = 'full_marks' then v_available := v_available + w; v_earned := v_earned + w; end if;
      continue;
    end if;
    v_available := v_available + w;
    if not (p_answers ? i.question_index::text) then v_missing := v_missing + 1; continue; end if;
    m := (p_answers ->> i.question_index::text)::integer;
    if m < 0 or (m = 0 and v.blank_rule = 'review') then v_review := v_review || i.question_index;
    elsif m = 0 then v_blank := v_blank + 1;
    elsif m = i.correct_choice then v_correct := v_correct + 1; v_earned := v_earned + w;
    else v_wrong := v_wrong + 1;
    end if;
  end loop;
  v_score := case when v_available > 0 then round(v.section_max_score * v_earned / v_available, 2) else 0 end;
  return jsonb_build_object(
    'score', case when v_missing = 0 and cardinality(v_review) = 0 then v_score end,
    'provisional', v_score, 'correct', v_correct, 'wrong', v_wrong, 'blank', v_blank,
    'review', to_jsonb(v_review), 'missing', v_missing, 'section_max_score', v.section_max_score);
end;
$$;
revoke all on function public.exam_answer_key_mark(uuid, jsonb) from public, anon, authenticated;

create or replace function public.start_exam_scan_batch(p_exam_id uuid, p_ink text, p_source text, p_profile jsonb, p_engine text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_exam public.exam_sessions%rowtype;
  v_id uuid;
begin
  if v_uid is null then raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501'; end if;
  select * into v_exam from public.exam_sessions where id = p_exam_id and owner_id = v_uid;
  if not found then raise exception 'ไม่พบรายการสอบนี้ หรือคุณไม่มีสิทธิ์' using errcode = '42501'; end if;
  if v_exam.status = 'archived' then raise exception 'รายการสอบนี้ถูกเก็บถาวรแล้ว สแกนเพิ่มไม่ได้' using errcode = 'P0001'; end if;
  if p_ink not in ('pencil', 'blue_pen') or p_source not in ('scanner', 'camera') then raise exception 'โหมดการสแกนไม่ถูกต้อง' using errcode = 'P0001'; end if;
  if p_profile is null or jsonb_typeof(p_profile) <> 'object' or pg_column_size(p_profile) > 4000 then raise exception 'ค่าการอ่านไม่ถูกต้อง' using errcode = 'P0001'; end if;
  insert into public.exam_scan_batches (exam_id, ink, source, profile, engine, created_by)
  values (p_exam_id, p_ink, p_source, p_profile, left(coalesce(nullif(btrim(p_engine), ''), 'unknown'), 60), v_uid)
  returning id into v_id;
  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (p_exam_id, v_uid, 'scan_batch_started', jsonb_build_object('batch_id', v_id, 'ink', p_ink, 'source', p_source));
  return v_id;
end;
$$;

create or replace function public.finish_exam_scan_batch(p_batch_id uuid, p_cancelled boolean default false)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_batch public.exam_scan_batches%rowtype;
begin
  if v_uid is null then raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501'; end if;
  select b.* into v_batch from public.exam_scan_batches b join public.exam_sessions e on e.id = b.exam_id
   where b.id = p_batch_id and e.owner_id = v_uid for update of b;
  if not found then raise exception 'ไม่พบชุดสแกนนี้ หรือคุณไม่มีสิทธิ์' using errcode = '42501'; end if;
  if v_batch.status <> 'open' then return; end if;
  update public.exam_scan_batches set status = case when p_cancelled then 'cancelled' else 'finished' end, finished_at = now() where id = p_batch_id;
  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (v_batch.exam_id, v_uid, 'scan_batch_finished', jsonb_build_object(
    'batch_id', p_batch_id, 'cancelled', coalesce(p_cancelled, false),
    'results', (select count(*) from public.exam_scan_results where batch_id = p_batch_id)));
end;
$$;

-- One read sheet (or one image in which no sheet could be read).
-- p_result: { source_name, source_page, image_path?, code?, page?, read_set?, problem?, raw, answers }
create or replace function public.save_exam_scan_result(p_batch_id uuid, p_result jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_batch public.exam_scan_batches%rowtype;
  v_sheet public.exam_sheets%rowtype;
  v_code text := upper(nullif(btrim(p_result ->> 'code'), ''));
  v_page integer := nullif(p_result ->> 'page', '')::integer;
  v_read_set text := upper(nullif(btrim(p_result ->> 'read_set'), ''));
  v_problem text := nullif(btrim(p_result ->> 'problem'), '');
  v_raw jsonb := p_result -> 'raw';
  v_answers jsonb := coalesce(p_result -> 'answers', '{}'::jsonb);
  v_image text := nullif(btrim(p_result ->> 'image_path'), '');
  v_name text := left(coalesce(nullif(btrim(p_result ->> 'source_name'), ''), 'ไม่ทราบชื่อไฟล์'), 200);
  v_source_page integer := coalesce(nullif(p_result ->> 'source_page', '')::integer, 1);
  v_key jsonb;
  v_marked jsonb;
  v_status text;
  v_review integer := 0;
  v_score numeric;
  v_dup uuid;
  v_id uuid;
  v_set text;
  v_key_version uuid;
  k text;
  n integer;
begin
  if v_uid is null then raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501'; end if;
  select b.* into v_batch from public.exam_scan_batches b join public.exam_sessions e on e.id = b.exam_id
   where b.id = p_batch_id and e.owner_id = v_uid;
  if not found then raise exception 'ไม่พบชุดสแกนนี้ หรือคุณไม่มีสิทธิ์' using errcode = '42501'; end if;
  if v_batch.status <> 'open' then raise exception 'ชุดสแกนนี้ปิดแล้ว เริ่มชุดใหม่เพื่อสแกนต่อ' using errcode = 'P0001'; end if;
  if v_raw is null or jsonb_typeof(v_raw) <> 'object' or pg_column_size(v_raw) > 400000 then raise exception 'ข้อมูลการอ่านไม่ถูกต้อง' using errcode = 'P0001'; end if;
  if jsonb_typeof(v_answers) <> 'object' or (select count(*) from jsonb_object_keys(v_answers)) > 400 then raise exception 'คำตอบที่อ่านได้ไม่ถูกต้อง' using errcode = 'P0001'; end if;
  for k in select jsonb_object_keys(v_answers) loop
    if k !~ '^[0-9]{1,3}$' or jsonb_typeof(v_answers -> k) <> 'number' then raise exception 'คำตอบที่อ่านได้ไม่ถูกต้อง' using errcode = 'P0001'; end if;
    n := (v_answers ->> k)::integer;
    if n < -2 or n > 5 then raise exception 'คำตอบที่อ่านได้ไม่ถูกต้อง' using errcode = 'P0001'; end if;
  end loop;
  if v_problem is not null and v_problem not in ('no_sheet', 'no_qr', 'bad_qr', 'unknown_sheet', 'frame', 'low_resolution', 'page', 'quality', 'error') then
    raise exception 'สถานะการอ่านไม่ถูกต้อง' using errcode = 'P0001';
  end if;
  if v_read_set is not null and v_read_set not in ('A', 'B', 'C', 'D') then v_read_set := null; end if;
  if v_source_page < 1 or v_source_page > 2000 then v_source_page := 1; end if;
  -- the picture must sit in the caller's own folder of the private bucket, under this exam and batch
  if v_image is not null and v_image not like v_uid::text || '/' || v_batch.exam_id::text || '/' || p_batch_id::text || '/%' then
    raise exception 'ที่เก็บภาพไม่ถูกต้อง' using errcode = 'P0001';
  end if;

  -- identity comes from the database, never from what the browser says the QR means
  if v_code is not null and v_code ~ '^[0-9A-F]{20}$' then
    select * into v_sheet from public.exam_sheets where code = v_code and exam_id = v_batch.exam_id;
    if not found then v_problem := 'unknown_sheet'; end if;
  else
    v_code := null;
    v_problem := coalesce(v_problem, 'no_qr');
  end if;

  -- 'quality' (dark, bright or blurred image) does not stop the reading: it only keeps the result in review
  if v_problem is null or v_problem = 'quality' then
    v_key := public.resolve_exam_sheet_answer_key(v_code, v_read_set);
    if v_key ->> 'status' <> 'ok' then
      v_problem := case v_key ->> 'status' when 'sheet_not_found' then 'unknown_sheet' else v_key ->> 'status' end;
      v_set := v_key ->> 'set_label';
    else
      v_set := v_key ->> 'set_label';
      v_key_version := (v_key ->> 'key_version_id')::uuid;
      v_marked := public.exam_answer_key_mark(v_key_version, v_answers);
    end if;
  end if;

  select count(*) into v_review from jsonb_each_text(v_answers) a where a.value::integer < 0;
  if v_marked is not null then
    v_review := jsonb_array_length(v_marked -> 'review');
    v_score := (v_marked ->> 'score')::numeric;
  end if;

  -- the same sheet page read before: keep both, flag this one
  if v_sheet.id is not null and (v_problem is null or v_problem = 'quality') then
    select id into v_dup from public.exam_scan_results
     where sheet_id = v_sheet.id and sheet_page is not distinct from v_page and (problem is null or problem = 'quality')
     order by created_at limit 1;
    if v_dup is not null then v_problem := 'duplicate'; end if;
  end if;

  v_status := case
    when v_problem in ('no_sheet', 'no_qr', 'bad_qr', 'unknown_sheet', 'frame', 'low_resolution', 'page', 'error', 'sheet_void') then 'unreadable'
    when v_problem is not null or v_review > 0 or (v_marked is not null and (v_marked ->> 'missing')::integer > 0) then 'needs_review'
    else 'read' end;
  if v_status = 'unreadable' or v_problem in ('set_unknown', 'set_mismatch', 'no_key', 'incompatible') then v_score := null; end if;

  insert into public.exam_scan_results (
    batch_id, exam_id, source_name, source_page, image_path, sheet_id, sheet_code, sheet_page, student_id, classroom_id,
    set_label, read_set_label, template_version_id, key_version_id, status, problem, duplicate_of, raw, answers,
    review_count, preliminary_score, score_detail, created_by)
  values (
    p_batch_id, v_batch.exam_id, v_name, v_source_page, v_image, v_sheet.id, v_code, v_page, v_sheet.student_id, v_sheet.classroom_id,
    v_set, v_read_set, v_sheet.template_version_id, v_key_version, v_status, v_problem, v_dup, v_raw, v_answers,
    v_review, v_score, v_marked, v_uid)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'status', v_status, 'problem', v_problem, 'review_count', v_review,
    'preliminary_score', v_score, 'student_id', v_sheet.student_id, 'classroom_id', v_sheet.classroom_id,
    'set_label', v_set, 'key_version_id', v_key_version, 'duplicate_of', v_dup);
end;
$$;

revoke all on function public.start_exam_scan_batch(uuid, text, text, jsonb, text) from public, anon;
revoke all on function public.finish_exam_scan_batch(uuid, boolean) from public, anon;
revoke all on function public.save_exam_scan_result(uuid, jsonb) from public, anon;
grant execute on function public.start_exam_scan_batch(uuid, text, text, jsonb, text) to authenticated;
grant execute on function public.finish_exam_scan_batch(uuid, boolean) to authenticated;
grant execute on function public.save_exam_scan_result(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Storage: private bucket 'exam-scans' for straightened sheet images (owner's folder only).
-- Path: <owner id>/<exam id>/<batch id>/<file>. JPEG / PNG / WebP up to 3 MB each.
-- Retention: the owner can delete the files of an exam at any time; see docs (OMR_SCANNER.md).
-- ---------------------------------------------------------------------------------------------
-- A file may only be put under <owner>/<exam>/…  where <exam> is an exam the caller owns: a signed-in
-- account that owns no exam (a student, for one) cannot store anything in this bucket.
create or replace function public.exam_scan_folder_is_mine(p_exam text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case when p_exam ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then exists (select 1 from public.exam_sessions e where e.id = p_exam::uuid and e.owner_id = auth.uid())
    else false end;
$$;
revoke all on function public.exam_scan_folder_is_mine(text) from public, anon;
grant execute on function public.exam_scan_folder_is_mine(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exam-scans', 'exam-scans', false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "exam_scans_insert_owner" on storage.objects;
create policy "exam_scans_insert_owner" on storage.objects for insert to authenticated
  with check (bucket_id = 'exam-scans' and (storage.foldername(name))[1] = auth.uid()::text
    and public.exam_scan_folder_is_mine((storage.foldername(name))[2]));
drop policy if exists "exam_scans_select_owner" on storage.objects;
create policy "exam_scans_select_owner" on storage.objects for select to authenticated
  using (bucket_id = 'exam-scans' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "exam_scans_update_owner" on storage.objects;
create policy "exam_scans_update_owner" on storage.objects for update to authenticated
  using (bucket_id = 'exam-scans' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'exam-scans' and (storage.foldername(name))[1] = auth.uid()::text
    and public.exam_scan_folder_is_mine((storage.foldername(name))[2]));
drop policy if exists "exam_scans_delete_owner" on storage.objects;
create policy "exam_scans_delete_owner" on storage.objects for delete to authenticated
  using (bucket_id = 'exam-scans' and (storage.foldername(name))[1] = auth.uid()::text);

commit;
