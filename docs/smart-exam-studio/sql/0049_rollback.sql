-- Smart Exam Studio — RECOVERY for 0049 only. Run ONLY with the owner's approval, and only if 0049 must be
-- taken out again. It REFUSES to run when a teacher has already saved a written document, issued a paper
-- or uploaded a picture, so it can never remove real work. It touches nothing outside 0049:
-- no other table, no score, no gradebook value, no other bucket, no policy of another table.
begin;
do $$
declare v_docs bigint := 0; v_sheets bigint := 0; v_files bigint := 0;
begin
  if to_regclass('public.exam_written_docs') is not null then execute 'select count(*) from public.exam_written_docs' into v_docs; end if;
  if to_regclass('public.exam_written_sheets') is not null then execute 'select count(*) from public.exam_written_sheets' into v_sheets; end if;
  select count(*) into v_files from storage.objects where bucket_id = 'exam-assets';
  if v_docs > 0 or v_sheets > 0 or v_files > 0 then
    raise exception '0049 rollback refused: % documents, % papers, % pictures exist — nothing was removed', v_docs, v_sheets, v_files;
  end if;
end $$;
drop policy if exists "exam_assets_insert_owner" on storage.objects;
drop policy if exists "exam_assets_select_owner" on storage.objects;
drop policy if exists "exam_assets_update_owner" on storage.objects;
drop policy if exists "exam_assets_delete_owner" on storage.objects;
-- The empty private bucket exam-assets is left in place: Supabase does not allow deleting buckets with SQL.
-- With its policies gone nobody can use it. Remove it in Dashboard → Storage if wanted.
drop function if exists public.issue_exam_written_sheets(uuid, uuid, text, uuid[], uuid[], boolean);
drop function if exists public.new_exam_written_sheet_code();
drop function if exists public.set_exam_written_doc_status(uuid, text);
drop function if exists public.publish_exam_written_doc(uuid, jsonb, jsonb, integer);
drop function if exists public.save_exam_written_doc(uuid, uuid, text, boolean, text, timestamptz);
drop table if exists public.exam_written_sheets;          -- empty: checked above
drop table if exists public.exam_written_doc_versions;
drop table if exists public.exam_written_docs;
drop function if exists public.owns_exam_written_doc(uuid);
commit;
