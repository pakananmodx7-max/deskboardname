-- Smart Exam Studio — READ-ONLY status of migrations 0047–0056 (Phase 11.12 acceptance audit).
-- Changes nothing: one SELECT. Run it in the Supabase SQL Editor and read the "ok" column.
-- Every row should be true. A false row names the migration whose objects are missing.
with want(n, migration, tables) as (values
  (1,  '0047 exam sessions',        array['exam_sessions','exam_sections','exam_classrooms','exam_audit_log']),
  (2,  '0048 answer sheets',        array['exam_sheet_templates','exam_sheet_template_versions','exam_sheets']),
  (3,  '0049 written exam designer', array['exam_written_docs','exam_written_doc_versions','exam_written_sheets']),
  (4,  '0050 answer keys',          array['exam_answer_keys','exam_answer_key_versions','exam_answer_key_items']),
  (5,  '0051 scans',                array['exam_scan_batches','exam_scan_results']),
  (6,  '0052 scan review',          array['exam_scan_review_log','exam_scan_retention']),
  (7,  '0053 written scores',       array['exam_written_gradings','exam_written_scores','exam_written_score_log']),
  (8,  '0054 score centre',         array['exam_score_reviews','exam_score_review_log']),
  (9,  '0055 gradebook sync',       array['exam_gradebook_batches','exam_gradebook_items','exam_gradebook_log']),
  (10, '0056 score publication',    array['exam_score_publications','exam_score_publication_items','exam_score_publication_history','exam_score_publication_outbox'])
), per as (
  select w.n, w.migration, cardinality(w.tables) as expected,
    (select count(*) from unnest(w.tables) t where to_regclass('public.' || t) is not null) as present,
    (select count(*) from unnest(w.tables) t join pg_class c on c.oid = to_regclass('public.' || t) where c.relrowsecurity) as with_rls,
    (select count(*) from unnest(w.tables) t join pg_policies p on p.schemaname = 'public' and p.tablename = t
       where p.qual ilike '%my_student_id%' or p.qual ilike '%linked_profile_id%') as student_policies
  from want w
)
select n, migration || ' — tables ' || present || '/' || expected || ', row level security ' || with_rls || '/' || expected
         || ', student policies ' || student_policies as item,
       (present = expected and with_rls = expected and student_policies = 0) as ok
from per
union all
select 11, 'functions: scan, review, written, score centre, gradebook, publication, student results',
  (select count(*) = 9 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname in
    ('save_exam_scan_result','confirm_exam_scan_result','save_exam_written_scores','exam_score_center','review_exam_scores',
     'sync_exam_to_gradebook','publish_exam_scores','revoke_exam_scores','my_exam_results'))
union all
select 12, 'storage: exam-scans and exam-assets exist and are private',
  (select count(*) = 2 from storage.buckets where id in ('exam-scans','exam-assets') and public = false)
union all
select 13, 'gradebook: sgs_scores still has no policy for students',
  (select count(*) = 0 from pg_policies where schemaname = 'public' and tablename = 'sgs_scores'
     and (qual ilike '%my_student_id%' or qual ilike '%linked_profile_id%'))
union all
select 14, 'signed-out visitors cannot call my_exam_results',
  not has_function_privilege('anon', 'public.my_exam_results()', 'execute')
order by n;
