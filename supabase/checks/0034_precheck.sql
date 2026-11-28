-- KrunameClass — READ-ONLY preflight before applying migration 0034
-- (Universal Smart Document Studio, Phase 1). Only SELECT; never fails with
-- "relation does not exist": every optional relation is looked up with
-- to_regclass()/to_regprocedure() first, and counts run through
-- query_to_xml() only when the relation exists.
--
-- How to read the result:
--   kind = 'required' → ok must be true before applying 0034
--   kind = 'info'     → facts about this database (ok is null); read them
--   B1                → baseline line: copy it, the post-check P11 must match
--                       it except storage_buckets (+1)

with expected(tbl, mig) as (values
  ('profiles', '0001'), ('classrooms', '0001'), ('students', '0001'), ('classroom_students', '0001'),
  ('subjects', '0002'), ('subject_classrooms', '0002'), ('topics', '0002'),
  ('attendance_sessions', '0004'), ('attendance_records', '0004'),
  ('assignments', '0006'), ('assignment_submissions', '0006'),
  ('student_account_link_requests', '0008'),
  ('student_calendar_entries', '0012'), ('teacher_student_notifications', '0012'),
  ('assignment_resources', '0013'), ('lessons', '0015'), ('lesson_resources', '0015'),
  ('assignment_submission_resources', '0016'),
  ('google_oauth_connections', '0018'), ('google_oauth_states', '0018'),
  ('sgs_score_columns', '0023'), ('sgs_scores', '0023'),
  ('student_followup_notes', '0026'), ('app_settings', '0028'), ('notifications', '0029'),
  ('student_qr_identities', '0030'), ('assignment_submission_events', '0030'),
  ('classroom_lifecycle_events', '0032'), ('classroom_file_cleanup_queue', '0032'),
  ('workspace_notes', '0033'), ('workspace_links', '0033'), ('workspace_tasks', '0033')
),
public_tables as (
  select c.relname as tbl
  from pg_class c join pg_namespace s on s.oid = c.relnamespace
  where s.nspname = 'public' and c.relkind in ('r', 'p')
),
-- "n" rows of a relation, or -1 when it does not exist (no error either way)
counts as (
  select name,
    (xpath('/row/n/text()', query_to_xml(
       case when to_regclass(name) is null then 'select -1 as n' else format('select count(*) as n from %s', name) end,
       false, true, '')))[1]::text::bigint as n
  from (values ('public.profiles'), ('public.students'), ('public.classrooms'), ('public.assignments'),
               ('public.assignment_submissions'), ('public.workspace_tasks'), ('storage.buckets')) v(name)
),
cnt(name, shown) as (
  select name, case when n < 0 then 'missing' else n::text end from counts
),
checks(step, kind, ok, check_name, detail) as (
  -- ── required: what 0034 depends on ─────────────────────────────────
  select 'R1', 'required',
    to_regclass('public.profiles') is not null
      and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'id')
      and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'role'),
    'public.profiles exists with columns id and role', null::text
  union all
  select 'R2', 'required', to_regprocedure('public.set_updated_at()') is not null, 'public.set_updated_at() exists (0001)', null
  union all
  select 'R3', 'required', to_regprocedure('auth.uid()') is not null and to_regprocedure('auth.jwt()') is not null,
    'auth.uid() and auth.jwt() exist (Supabase Auth)', null
  union all
  select 'R4', 'required',
    to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null
      and to_regprocedure('storage.foldername(text)') is not null
      and exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit')
      and exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types'),
    'storage.buckets/objects/foldername() exist (Supabase Storage)', null
  union all
  select 'R5', 'required', to_regprocedure('gen_random_uuid()') is not null, 'gen_random_uuid() available', null
  -- ── required: 0034 not applied yet (migration history) ─────────────
  union all
  select 'A1', 'required', not exists (select 1 from public_tables where tbl like 'smart\_doc\_%'),
    'no smart_doc_ table exists yet', (select string_agg(tbl, ', ') from public_tables where tbl like 'smart\_doc\_%')
  union all
  select 'A2', 'required', not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'smart\_doc\_%'),
    'no smart_doc_ function exists yet', (select string_agg(distinct proname, ', ') from pg_proc where pronamespace = 'public'::regnamespace and proname like 'smart\_doc\_%')
  union all
  select 'A3', 'required',
    to_regclass('storage.buckets') is null
      or (xpath('/row/n/text()', query_to_xml($q$select count(*) as n from storage.buckets where id = 'smart-doc-sources'$q$, false, true, '')))[1]::text = '0',
    'no smart-doc-sources bucket yet', null
  union all
  select 'A4', 'required', not exists (select 1 from pg_policies where policyname like 'smart\_doc%'), 'no smart_doc policy yet', null
  union all
  select 'A5', 'required',
    case when to_regclass('supabase_migrations.schema_migrations') is null then true
         else (xpath('/row/n/text()', query_to_xml(
                $q$select count(*) as n from supabase_migrations.schema_migrations
                   where version like '0034%' or coalesce(name, '') ilike '%smart_doc%'$q$, false, true, '')))[1]::text = '0'
    end,
    'no Supabase CLI history record of 0034',
    case when to_regclass('supabase_migrations.schema_migrations') is null
         then 'no CLI history table (migrations are applied in the SQL Editor)' else 'CLI history table present' end
  -- ── info: facts about this database (do not block 0034) ────────────
  union all
  select 'I1', 'info', null,
    'repo tables (0001–0033) missing in this database',
    coalesce((select string_agg(e.tbl || ' (' || e.mig || ')', ', ' order by e.mig, e.tbl)
              from expected e where not exists (select 1 from public_tables p where p.tbl = e.tbl)), 'none')
  union all
  select 'I2', 'info', null,
    'public tables not created by repo migrations',
    coalesce((select string_agg(p.tbl, ', ' order by p.tbl) from public_tables p
              where p.tbl not like 'smart\_doc\_%' and not exists (select 1 from expected e where e.tbl = p.tbl)), 'none')
  union all
  select 'I3', 'info', null,
    'migration 0028 (teacher-registration gate) status',
    format('app_settings=%s, is_teacher_registration_enabled()=%s, handle_new_user gated=%s',
      case when to_regclass('public.app_settings') is null then 'missing' else 'present' end,
      case when to_regprocedure('public.is_teacher_registration_enabled()') is null then 'missing' else 'present' end,
      case when to_regprocedure('public.handle_new_user()') is null then 'function missing'
           when exists (select 1 from pg_proc where oid = to_regprocedure('public.handle_new_user()')
                        and prosrc ilike '%is_teacher_registration_enabled%') then 'yes' else 'no' end)
  union all
  select 'I4', 'info', null, 'public tables / RLS-enabled / policies',
    format('%s tables, %s with RLS, %s policies',
      (select count(*) from public_tables),
      (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity),
      (select count(*) from pg_policies where schemaname = 'public'))
  -- ── baseline (copy; compare with post-check P11) ───────────────────
  union all
  select 'B1', 'baseline', null, 'baseline counts (copy this line; post-check P11 must match except storage_buckets +1)',
    format('profiles=%s students=%s classrooms=%s assignments=%s submissions=%s workspace_tasks=%s storage_buckets=%s public_tables=%s public_policies=%s',
      (select shown from cnt where name = 'public.profiles'), (select shown from cnt where name = 'public.students'),
      (select shown from cnt where name = 'public.classrooms'), (select shown from cnt where name = 'public.assignments'),
      (select shown from cnt where name = 'public.assignment_submissions'), (select shown from cnt where name = 'public.workspace_tasks'),
      (select shown from cnt where name = 'storage.buckets'),
      (select count(*) from public_tables where tbl not like 'smart\_doc\_%'),
      (select count(*) from pg_policies where schemaname = 'public' and policyname not like 'smart\_doc%'))
)
select step, kind, ok, check_name, detail
from checks
order by case kind when 'required' then 1 when 'info' then 2 else 3 end, step;
