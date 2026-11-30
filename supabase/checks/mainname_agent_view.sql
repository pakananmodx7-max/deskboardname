-- KrunameClass — READ-ONLY: what เมนเนม's runtime can see, under Row Level Security,
-- exactly as hermes-agent signs in for it (role authenticated, sub = the owner,
-- smart_doc_actor = agent). Run the whole file in the SQL Editor. It changes
-- nothing: SET LOCAL and set_config(..., true) last only until the end of this run.
-- Shows counts and yes/no only — no names.
select set_config('request.jwt.claims', json_build_object(
         'sub', (select profile_id::text from public.smart_doc_access order by granted_at limit 1),
         'role', 'authenticated', 'aud', 'authenticated',
         'smart_doc_actor', 'agent', 'classn_agent_connection', '00000000-0000-0000-0000-000000000000')::text, true);
select set_config('request.jwt.claim.sub', (select profile_id::text from public.smart_doc_access order by granted_at limit 1), true);
set local role authenticated;
select 'R0 running as (must be authenticated + the listed owner)' as check, current_user || ' / owner=' || (auth.uid() is not null)::text as value
union all select 'R1 smart_doc_enabled() for this caller', public.smart_doc_enabled()::text
union all select 'R2 smart_doc_is_staff()', public.smart_doc_is_staff()::text
union all select 'R3 schools visible', count(*)::text from public.smart_doc_schools
union all select 'R4 role in that school', coalesce((select string_agg(public.smart_doc_school_role(s.id), ',') from public.smart_doc_schools s), 'none')
union all select 'R5 active staff visible', count(*)::text from public.smart_doc_staff where work_status = 'active'
union all select 'R6 active staff with "ผู้อำนวยการ" in position', count(*)::text from public.smart_doc_staff where work_status = 'active' and position like '%ผู้อำนวยการ%'
union all select 'R7 signers visible', count(*)::text from public.smart_doc_school_signers
union all select 'R8 usable template versions visible', count(*)::text from public.smart_doc_template_versions where status = 'verified';
