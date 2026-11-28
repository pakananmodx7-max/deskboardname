-- KrunameClass — READ-ONLY pre-check before applying migration 0034
-- (Universal Smart Document Studio, Phase 1). Only SELECT. Run it in the
-- SQL editor of the target project and keep the result: post-check row
-- P11 must show the same baseline counts.
--
-- Every row H1–H7 and H9 must be ok = true before applying 0034.

select 'H1' as n, 'migration 0033 applied (workspace tables exist)' as check_name,
  (select count(*) from pg_tables where schemaname = 'public' and tablename in ('workspace_notes', 'workspace_links', 'workspace_tasks')) = 3 as ok,
  null::text as detail
union all
select 'H2', 'required existing objects present (profiles, app_settings, set_updated_at, auth.uid, storage.foldername)',
  to_regclass('public.profiles') is not null
  and to_regclass('public.app_settings') is not null
  and to_regprocedure('public.set_updated_at()') is not null
  and to_regprocedure('auth.uid()') is not null
  and to_regprocedure('storage.foldername(text)') is not null,
  null
union all
select 'H3', 'no smart_doc_ table exists yet',
  not exists (select 1 from pg_tables where schemaname = 'public' and tablename like 'smart\_doc\_%'),
  (select string_agg(tablename, ', ') from pg_tables where schemaname = 'public' and tablename like 'smart\_doc\_%')
union all
select 'H4', 'no smart_doc_ function exists yet',
  not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'smart\_doc\_%'),
  (select string_agg(proname, ', ') from pg_proc where pronamespace = 'public'::regnamespace and proname like 'smart\_doc\_%')
union all
select 'H5', 'no smart-doc-sources bucket yet',
  not exists (select 1 from storage.buckets where id = 'smart-doc-sources'), null
union all
select 'H6', 'no smart_doc storage policy yet',
  not exists (select 1 from pg_policies where schemaname = 'storage' and policyname like 'smart\_doc%'), null
union all
select 'H7', 'feature-flag key not used yet',
  not exists (select 1 from public.app_settings where key = 'enable_smart_documents'), null
union all
select 'H9', 'migration history: no Supabase CLI record of a 0034 / smart_doc migration',
  case when to_regclass('supabase_migrations.schema_migrations') is null then true
       else (xpath('/row/n/text()', query_to_xml(
              $q$select count(*) as n from supabase_migrations.schema_migrations
                 where version like '0034%' or coalesce(name, '') ilike '%smart_doc%'$q$, false, true, '')))[1]::text = '0'
  end,
  case when to_regclass('supabase_migrations.schema_migrations') is null
       then 'no CLI history table (migrations are applied in the SQL Editor — expected for this project)'
       else 'CLI history table present' end
union all
select 'H8', 'baseline counts (copy this line; P11 must match)', null,
  format('profiles=%s students=%s classrooms=%s assignments=%s submissions=%s app_settings=%s storage_buckets=%s public_policies=%s',
    (select count(*) from public.profiles), (select count(*) from public.students), (select count(*) from public.classrooms),
    (select count(*) from public.assignments), (select count(*) from public.assignment_submissions),
    (select count(*) from public.app_settings), (select count(*) from storage.buckets),
    (select count(*) from pg_policies where schemaname = 'public' and policyname not like 'smart\_doc%'))
order by n;
