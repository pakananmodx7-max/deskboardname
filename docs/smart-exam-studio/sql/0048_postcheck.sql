-- Read-only. Run AFTER 0048. Expected: 3 | 3 | 3 | 0 | 5 | true | true | true | true | 0
select
  (select count(*) from pg_tables where schemaname = 'public' and tablename in ('exam_sheet_templates','exam_sheet_template_versions','exam_sheets')) as tables,
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname in ('exam_sheet_templates','exam_sheet_template_versions','exam_sheets') and c.relrowsecurity) as rls_on,
  (select count(*) from pg_policies where schemaname = 'public' and tablename in ('exam_sheet_templates','exam_sheet_template_versions','exam_sheets') and cmd = 'SELECT') as select_policies,
  (select count(*) from pg_policies where schemaname = 'public' and tablename in ('exam_sheet_templates','exam_sheet_template_versions','exam_sheets') and cmd <> 'SELECT') as write_policies,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('owns_exam_sheet_template','save_exam_sheet_template','set_exam_sheet_template_status','new_exam_sheet_code','issue_exam_sheets')) as functions,
  not has_table_privilege('authenticated', 'public.exam_sheets', 'insert, update, delete')
    and not has_table_privilege('authenticated', 'public.exam_sheet_templates', 'insert, update, delete')
    and not has_table_privilege('authenticated', 'public.exam_sheet_template_versions', 'insert, update, delete') as no_direct_writes,
  not has_function_privilege('anon', 'public.save_exam_sheet_template(uuid,text,jsonb,text)', 'execute')
    and not has_function_privilege('anon', 'public.issue_exam_sheets(uuid,uuid,text,uuid[],uuid[],text,boolean)', 'execute') as not_callable_signed_out,
  not has_function_privilege('authenticated', 'public.new_exam_sheet_code()', 'execute') as code_generator_internal,
  (select count(*) from pg_indexes where schemaname = 'public' and indexname in ('exam_sheets_one_active_per_student','exam_sheets_one_active_generic')) = 2 as one_active_sheet_rules,
  (select count(*) from public.exam_sheets) as sheets_so_far;
