-- Read-only. Run BEFORE 0047. Every row must be true except the last (information only).
select * from (values
  (1, 'subject_classrooms (0002)', to_regclass('public.subject_classrooms') is not null),
  (2, 'sgs_score_columns (0023)', to_regclass('public.sgs_score_columns') is not null),
  (3, 'teaches_subject() (0043)', to_regprocedure('public.teaches_subject(uuid)') is not null),
  (4, 'profiles', to_regclass('public.profiles') is not null),
  (5, 'info: 0047 already installed', to_regclass('public.exam_sessions') is not null)
) as t(n, item, ok) order by n;
