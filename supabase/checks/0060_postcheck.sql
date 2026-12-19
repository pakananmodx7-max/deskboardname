-- KrunameClass — READ-ONLY check AFTER applying migration 0060. Only SELECT.
--   kind = 'required' → ok must be true · P9 must equal B1 of the precheck exactly
with checks(step, kind, ok, check_name, detail) as (
  select 'P1', 'required', (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace
      where s.nspname = 'public' and c.relname in ('line_student_links', 'line_link_attempts', 'line_webhook_events', 'line_bridge_audit', 'line_outbox') and c.relrowsecurity) = 5,
    'five line_* tables exist with RLS on', null::text
  union all
  select 'P2', 'required', not exists (select 1 from pg_policies where schemaname = 'public' and tablename like 'line\_%'),
    'no policy on line_* tables (clients cannot read or write them)', null
  union all
  select 'P3', 'required', not exists (select 1 from information_schema.role_table_grants
      where table_schema = 'public' and table_name like 'line\_%' and grantee in ('anon', 'authenticated')),
    'anon/authenticated have no table privilege on line_* tables', null
  union all
  select 'P4', 'required', (select bool_and(not has_function_privilege('anon', p.oid, 'execute') and not has_function_privilege('authenticated', p.oid, 'execute')
                                        and has_function_privilege('service_role', p.oid, 'execute'))
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
        ('line_record_event', 'line_link_student', 'line_unlink', 'line_me', 'line_my_assignments', 'line_my_exam_results', 'line_my_announcements', 'line_audit_read', 'line_outbox_claim', 'line_outbox_result')),
    'the ten bridge functions: service role only', null
  union all
  select 'P5', 'required', (select bool_and(has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute'))
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('line_link_status_for_classroom', 'line_teacher_unlink_student')),
    'the two teacher functions: signed-in users only (they check ownership)', null
  union all
  select 'P6', 'required', exists (select 1 from pg_trigger where tgname = 'line_queue_exam_score_notice' and tgrelid = 'public.exam_score_publication_items'::regclass),
    'the score notice trigger is on exam_score_publication_items', null
  union all
  select 'P7', 'required', (select count(*) from public.line_student_links) = 0 and (select count(*) from public.line_outbox) = 0,
    'no link and no notice exist yet (nothing was linked or sent automatically)', null
  union all
  select 'P8', 'required', not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'my_exam_results' and prosrc like '%line_%'),
    'my_exam_results (web Student Portal) is unchanged', null
  union all
  select 'P9', 'baseline', null, 'must equal B1', format('tables=%s policies=%s functions=%s triggers_on_items=%s',
    (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'p') and c.relname not like 'line\_%'),
    (select count(*) from pg_policies where schemaname = 'public'),
    (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname not like 'line\_%'),
    (select count(*) from pg_trigger where tgrelid = 'public.exam_score_publication_items'::regclass and not tgisinternal and tgname <> 'line_queue_exam_score_notice'))
)
select step, kind, ok, check_name, detail from checks order by case kind when 'required' then 1 else 3 end, step;
