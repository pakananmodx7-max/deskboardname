-- READ ONLY. Answers: "was the exam's score column created as an ASSIGNMENT (ตรวจงานและคะแนน)
-- instead of an SGS column (คะแนน SGS)?"  Exam Studio can only write to sgs_score_columns, so an
-- assignment never appears in its column picker. No student names, no scores. Changes nothing.
select
  left(e.id::text, 8)                                   as exam,
  e.title                                               as exam_title,
  e.max_score                                           as exam_max,
  c.name                                                as room,
  (ec.sgs_column_id is not null)                        as has_sgs_column_mapped,
  (select count(*) from public.sgs_score_columns col
    where col.subject_id = e.subject_id and col.classroom_id = ec.classroom_id) as sgs_columns_in_room,
  (select string_agg(a.title || ' (เต็ม ' || a.max_score || ')', ', ')
     from public.assignments a
    where a.subject_id = e.subject_id and a.classroom_id = ec.classroom_id
      and coalesce(a.is_archived, false) = false
      and (a.title ilike '%' || split_part(e.title, ' ', 1) || '%' or a.max_score = e.max_score)) as similar_assignments
from public.exam_sessions e
join public.exam_classrooms ec on ec.exam_id = e.id
join public.classrooms c on c.id = ec.classroom_id
order by e.created_at desc, c.name
limit 60;
