-- KrunameClass — READ-ONLY check BEFORE applying migration 0060 (LINE student bridge). Only SELECT.
--   kind = 'required' → ok must be true · B1 is the baseline that P9 of the postcheck must match
with checks(step, kind, ok, check_name, detail) as (
  select 'R1', 'required', to_regclass('public.students') is not null and to_regclass('public.classroom_students') is not null
      and to_regclass('public.assignment_submissions') is not null, 'students, classrooms and assignments exist (0001/0006)', null::text
  union all
  select 'R2', 'required', to_regclass('public.course_announcements') is not null, 'course_announcements exists (0043)', null
  union all
  select 'R3', 'required', to_regclass('public.exam_score_publication_items') is not null and to_regclass('public.exam_score_publications') is not null,
    'exam score publication exists (0056)', null
  union all
  select 'R4', 'required', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'exam_score_publications' and column_name = 'notify'),
    'exam_score_publications.notify exists (the teacher''s notify choice)', null
  union all
  select 'R5', 'required', to_regclass('public.line_student_links') is null and to_regprocedure('public.line_link_student(text,text)') is null,
    '0060 is not applied yet', null
  union all
  select 'I1', 'info', null, 'students with a student code / codes shared by more than one student (cannot link by code)',
    format('%s / %s', (select count(*) from public.students where student_code is not null),
      (select count(*) from (select student_code from public.students where student_code is not null group by student_code having count(*) > 1) d))
  union all
  select 'B1', 'baseline', null, 'existing objects (P9 must equal this)', format('tables=%s policies=%s functions=%s triggers_on_items=%s',
    (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'p') and c.relname not like 'line\_%'),
    (select count(*) from pg_policies where schemaname = 'public'),
    (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname not like 'line\_%'),
    (select count(*) from pg_trigger where tgrelid = 'public.exam_score_publication_items'::regclass and not tgisinternal and tgname <> 'line_queue_exam_score_notice'))
)
select step, kind, ok, check_name, detail from checks order by case kind when 'required' then 1 when 'info' then 2 else 3 end, step;
