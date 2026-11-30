-- KrunameClass — READ-ONLY state of the Smart Documents owner-only release.
-- Only SELECT; never fails on a missing table. Run it before and after every
-- step of docs/smart-documents/phase6/DOCUMENT_STUDIO_OWNER_RELEASE.md and
-- compare with the "expected" column of that step. Shows no names or e-mails.
with v(k, sql) as (
  values
    ('listed',      case when to_regclass('public.smart_doc_access') is null then 'select null as v' else 'select count(*)::text as v from public.smart_doc_access' end),
    ('owner_admin', case when to_regclass('public.smart_doc_access') is null then 'select null as v' else
                      'select (count(*) > 0)::text as v from public.smart_doc_school_members m join public.smart_doc_access a on a.profile_id = m.profile_id where m.role = ''school_admin''' end),
    ('owner_role',  case when to_regclass('public.smart_doc_access') is null then 'select null as v' else
                      'select coalesce(string_agg(m.role, '',''), ''none'') as v from public.smart_doc_school_members m join public.smart_doc_access a on a.profile_id = m.profile_id' end),
    ('builtin',     'select count(*)::text as v from public.smart_doc_template_versions where notes like ''built-in:%'' and status = ''verified'''),
    ('evidence',    case when to_regclass('public.smart_doc_template_verifications') is null then 'select null as v' else 'select count(*)::text as v from public.smart_doc_template_verifications' end),
    ('write_tools', case when to_regclass('public.hermes_tools') is null then 'select null as v' else 'select count(*)::text as v from public.hermes_tools where access = ''write'' and enabled' end)
),
val as (
  select k, (xpath('/row/v/text()', query_to_xml(sql, false, true, '')))[1]::text as v from v
),
get(k, v) as (select k, v from val),
school as (
  select s.id, s.name is not null and btrim(s.name) <> '' as has_name,
         coalesce(nullif(btrim(s.affiliation), ''), nullif(btrim(s.area_office), '')) is not null as has_affiliation,
         s.current_academic_year is not null as has_year, s.current_semester is not null as has_semester,
         (select count(*) from public.smart_doc_staff st where st.school_id = s.id and st.work_status = 'active') as staff_active,
         (select count(*) from public.smart_doc_school_signers g where g.school_id = s.id) as signers,
         (select count(*) from public.smart_doc_school_members m where m.school_id = s.id) as members
  from public.smart_doc_schools s
),
checks(step, ok, check_name, detail) as (
  select 'M1', to_regclass('public.smart_doc_documents') is not null and to_regclass('public.smart_doc_staff') is not null,
    '0034 and 0035 installed (never run them again)', null::text
  union all
  select 'M2', to_regclass('public.smart_doc_template_verifications') is not null, '0036 installed', null
  union all
  select 'M3', to_regclass('public.smart_doc_access') is not null
      and pg_get_functiondef('public.smart_doc_enabled()'::regprocedure) like '%smart_doc_access%',
    '0041 installed (Smart Documents is per account)', null
  union all
  select 'M4', coalesce((select value::text from public.smart_doc_settings where key = 'restricted'), 'missing') = 'true',
    'restricted = true (owner-only mode)', coalesce((select value::text from public.smart_doc_settings where key = 'restricted'), 'missing')
  union all
  select 'O1', (select v from get where k = 'listed') = '1', 'exactly one account on the access list', coalesce((select v from get where k = 'listed'), 'no list yet')
  union all
  select 'O2', (select v from get where k = 'owner_admin') = 'true', 'that account is school_admin of a school', coalesce((select v from get where k = 'owner_role'), 'no list yet')
  union all
  select 'S1', (select count(*) from school) = 1, 'exactly one school', (select count(*)::text from school)
  union all
  select 'S2', coalesce((select bool_and(has_name and has_affiliation) from school), false), 'school name and affiliation / area office filled', null
  union all
  select 'S3', coalesce((select bool_and(has_year and has_semester) from school), false), 'current academic year and semester set',
    (select string_agg(format('year %s, semester %s', has_year, has_semester), '; ') from school)
  union all
  select 'S4', coalesce((select bool_and(signers > 0) from school), false), 'at least one signer (ผู้ลงนาม)', (select string_agg(signers::text, ',') from school)
  union all
  select 'S5', coalesce((select bool_and(staff_active > 1) from school), false), 'staff directory has more than one active person', (select string_agg(staff_active::text, ',') from school)
  union all
  select 'T1', (select v from get where k = 'builtin') = '5', 'the five built-in templates are installed', (select v from get where k = 'builtin')
  union all
  select 'T2', coalesce((select v from get where k = 'evidence'), '0') = '0' or (select v from get where k = 'evidence') is not null,
    'verification evidence rows (0 until a real file is checked)', coalesce((select v from get where k = 'evidence'), 'no table')
  union all
  select 'E1', coalesce((select value::text from public.smart_doc_settings where key = 'enabled'), 'missing') = 'true',
    'Smart Documents switched on', coalesce((select value::text from public.smart_doc_settings where key = 'enabled'), 'missing')
  union all
  select 'E2', (select count(*) from public.smart_doc_documents) >= 0, 'documents (info)', (select count(*)::text from public.smart_doc_documents)
  union all
  select 'H1', coalesce((select v from get where k = 'write_tools'), '0') = '0', 'no classroom write tool switched on in hermes_tools', coalesce((select v from get where k = 'write_tools'), 'no table')
)
select step, ok, check_name, detail from checks order by step;
