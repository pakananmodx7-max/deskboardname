-- 0058 pre-check (READ ONLY). Run BEFORE 0058. Rows 1–4 must be true; row 5 just tells you whether 0058 is already there.
select n, item, ok from (values
  (1, '0055 gradebook sync installed (batches table + set_exam_gradebook_column + column problems)',
     to_regclass('public.exam_gradebook_batches') is not null
     and to_regprocedure('public.set_exam_gradebook_column(uuid,uuid,uuid)') is not null
     and to_regprocedure('public.exam_gradebook_column_problems(uuid,uuid,uuid)') is not null),
  (2, 'exam owner check of 0054/0055 present', to_regprocedure('public.exam_score_owner_check(uuid,boolean)') is not null),
  (3, 'gradebook columns table (0023) with its unique (subject, room, label)',
     exists (select 1 from pg_constraint where conrelid = to_regclass('public.sgs_score_columns') and contype = 'u')),
  (4, 'exam audit log present', to_regclass('public.exam_audit_log') is not null),
  (5, 'info: 0058 already installed (false = not yet, which is expected)',
     to_regclass('public.exam_gradebook_column_links') is not null)
) as t(n, item, ok) order by n;
