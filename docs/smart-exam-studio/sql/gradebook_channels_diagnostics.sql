-- Gradebook column diagnostics (READ ONLY). Changes nothing; shows no student names or scores.
--
-- Why a column a teacher made does not appear in the list of an exam room. The page offers only
-- columns whose subject = the exam's subject AND room = the exam room (matched by id, not by name).
-- A column with other full marks or a formula appears but cannot be picked.
--
-- One row per exam room (the 30 most recently updated exams). Read the columns left to right:
--   same_subject_same_room   — what the page offers (label / full marks / why it cannot be used)
--   same_room_other_subject  — columns in this room but made under ANOTHER subject record
--                              (most common cause: two subject records with the same name)
--   same_subject_other_room  — columns of this subject in other rooms
--   room_checks              — room problems that block every column (teacher, archived, not linked, term)
select
  left(e.id::text, 8)                                   as exam,
  e.title                                               as exam_title,
  e.status                                              as exam_status,
  trim_scale(e.max_score)                               as exam_max,
  sj.name || coalesce(' [' || sj.subject_code || ']', '') || ' #' || left(sj.id::text, 8) as exam_subject,
  coalesce(e.academic_year, '-') || '/' || coalesce(e.semester, '-')   as exam_term,
  coalesce(sj.academic_year, '-') || '/' || coalesce(sj.semester, '-') as subject_term,
  cl.name                                               as room,
  coalesce(cl.academic_year, '-') || '/' || coalesce(cl.semester, '-') as room_term,
  concat_ws(', ',
    case when cl.teacher_id is distinct from e.owner_id then 'room teacher is not the exam owner' end,
    case when cl.archived_at is not null then 'room archived' end,
    case when not exists (select 1 from public.subject_classrooms sc where sc.subject_id = e.subject_id and sc.classroom_id = ec.classroom_id)
         then 'room not linked to this subject' end)    as room_checks,
  coalesce((select c.label || ' (เต็ม ' || trim_scale(c.max_score) || ')' from public.sgs_score_columns c where c.id = ec.sgs_column_id), '— none —') as current_column,
  coalesce((select string_agg(c.label || ' (เต็ม ' || trim_scale(c.max_score) || ')'
                    || case when c.max_score <> e.max_score then ' ✗ full marks differ' else '' end
                    || case when c.calculation_formula is not null and c.calculation_formula <> 'null'::jsonb then ' ✗ computed column' else '' end,
                    ' | ' order by c.position, c.label)
              from public.sgs_score_columns c where c.subject_id = e.subject_id and c.classroom_id = ec.classroom_id), '— none —') as same_subject_same_room,
  coalesce((select string_agg(c.label || ' (เต็ม ' || trim_scale(c.max_score) || ') in ' || s2.name || ' #' || left(s2.id::text, 8), ' | ' order by s2.name, c.label)
              from public.sgs_score_columns c join public.subjects s2 on s2.id = c.subject_id
             where c.classroom_id = ec.classroom_id and c.subject_id <> e.subject_id), '— none —') as same_room_other_subject,
  (select count(*) from public.sgs_score_columns c where c.subject_id = e.subject_id and c.classroom_id <> ec.classroom_id) as same_subject_other_room
from public.exam_sessions e
join public.exam_classrooms ec on ec.exam_id = e.id
join public.subjects sj on sj.id = e.subject_id
left join public.classrooms cl on cl.id = ec.classroom_id
where e.id in (select id from public.exam_sessions order by updated_at desc limit 30)
order by e.updated_at desc, cl.name;
