-- อ่านอย่างเดียว รันหลัง 0062 ทุกแถว required ต้องเป็น true
select 'P1' step, 'required' kind, has_function_privilege('authenticated', 'public.classplay_raid(jsonb)', 'execute') and not has_function_privilege('anon', 'public.classplay_raid(jsonb)', 'execute') ok, 'เรียกเกมได้เฉพาะผู้ลงชื่อเข้าแล้ว' "check", '' detail
union all select 'P2', 'required', not has_function_privilege('authenticated', 'classplay.command(jsonb)', 'execute'), 'ข้ามการตรวจเลขไม่ได้', ''
union all select 'P3', 'required', exists (select 1 from pg_constraint where conname = 'players_room_sid'), 'หนึ่งเลขต่อหนึ่งคนในห้อง', ''
union all select 'P4', 'required', not exists (select 1 from information_schema.role_table_grants where table_schema = 'classplay' and grantee in ('anon', 'authenticated', 'PUBLIC')), 'เบราว์เซอร์อ่านเลขจากตารางไม่ได้', ''
order by 1;
