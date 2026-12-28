-- อ่านอย่างเดียว รันหลัง 0063 ทุกแถว required ต้องเป็น true
select 'P1' step, 'required' kind, (select count(*) = 7 and bool_and(rowsecurity) from pg_tables where schemaname = 'classplay') ok, 'ตารางครบ 7 และเปิด RLS' "check", '' detail
union all select 'P2', 'required', not exists (select 1 from information_schema.role_table_grants where table_schema = 'classplay' and grantee in ('anon', 'authenticated', 'PUBLIC')), 'เบราว์เซอร์อ่านตารางผลตรงไม่ได้', ''
union all select 'P3', 'required', has_function_privilege('authenticated', 'public.classplay_results(jsonb)', 'execute') and not has_function_privilege('anon', 'public.classplay_results(jsonb)', 'execute'), 'หน้าสรุปต้องลงชื่อเข้า', ''
union all select 'P4', 'required', not has_function_privilege('authenticated', 'classplay.register(uuid)', 'execute'), 'อ่านทะเบียนตรงไม่ได้', ''
union all select 'P5', 'required', (select count(*) = 2 from pg_trigger where tgrelid = 'classplay.rooms'::regclass and not tgisinternal), 'บันทึกผลอัตโนมัติ', ''
order by 1;
