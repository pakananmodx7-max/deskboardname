-- 0057 pre-check (READ ONLY). Run in the Supabase SQL Editor before 0057. Every row should be true
-- except the "info" rows. Nothing is changed.
select n, item, ok from (values
  (1, '0047–0056 installed (exam_sessions … exam_score_publications)',
     to_regclass('public.exam_sessions') is not null and to_regclass('public.exam_sheets') is not null
     and to_regclass('public.exam_written_docs') is not null and to_regclass('public.exam_answer_keys') is not null
     and to_regclass('public.exam_scan_results') is not null and to_regclass('public.exam_scan_review_log') is not null
     and to_regclass('public.exam_written_scores') is not null and to_regclass('public.exam_score_reviews') is not null
     and to_regclass('public.exam_gradebook_batches') is not null and to_regclass('public.exam_score_publications') is not null),
  (2, 'storage buckets exam-scans and exam-assets exist and are private',
     (select count(*) from storage.buckets where id in ('exam-scans', 'exam-assets') and not public) = 2),
  (3, 'owner delete policies on both buckets exist (the browser deletes files through them)',
     (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects' and cmd = 'DELETE'
        and policyname in ('exam_scans_delete_owner', 'exam_assets_delete_owner')) = 2),
  (4, 'info: 0057 already installed', to_regclass('public.exam_deletion_log') is not null),
  (5, 'info: exams that would be BLOCKED today (published or saved to the gradebook) — count shown as ok=true',
     (select count(distinct exam_id) >= 0 from (select exam_id from public.exam_score_publications
        union select exam_id from public.exam_gradebook_items where state = 'synced') x))
) as t(n, item, ok) order by n;
