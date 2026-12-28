-- อ่านอย่างเดียว รันหลัง 0061 ทุกแถว required ต้องเป็น true และ B1 ต้องเท่าก่อนติดตั้ง
select 'P1' step, 'required' kind, (select count(*) = 5 and bool_and(rowsecurity) from pg_tables where schemaname = 'classplay') ok, 'ตารางครบ 5 และเปิด RLS' "check", '' detail
union all select 'P2', 'required', not exists (select 1 from information_schema.role_table_grants where table_schema = 'classplay' and grantee in ('anon', 'authenticated', 'PUBLIC')), 'เบราว์เซอร์อ่านเขียนตารางตรงไม่ได้', ''
union all select 'P3', 'required', has_function_privilege('authenticated', 'public.classplay_raid(jsonb)', 'execute') and not has_function_privilege('anon', 'public.classplay_raid(jsonb)', 'execute'), 'เรียกเกมได้เฉพาะผู้ลงชื่อเข้าแล้ว', ''
union all select 'P4', 'required', not has_function_privilege('authenticated', 'classplay.cleanup()', 'execute') and not has_function_privilege('authenticated', 'classplay.view(classplay.rooms,uuid)', 'execute'), 'ฟังก์ชันภายในปิดอยู่', ''
union all select 'P5', 'required', exists (select 1 from pg_policies where schemaname = 'realtime' and tablename = 'messages' and policyname = 'classplay members listen'), 'สิทธิ์ช่อง Realtime แยกห้อง', ''
union all select 'P6', 'info', to_regclass('cron.job') is not null, 'มี pg_cron สำหรับลบห้องอัตโนมัติ', ''
union all select 'B1', 'info', true, 'จำนวนหลังติดตั้ง', 'profiles=' || (select count(*) from public.profiles) || ' policies=' || (select count(*) from pg_policies where schemaname = 'public')
order by 1;
