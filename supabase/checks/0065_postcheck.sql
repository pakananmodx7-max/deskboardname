-- อ่านอย่างเดียว รันหลัง 0065 ทุกแถว required ต้องเป็น true
select 'B1' step, 'required' kind, to_regclass('classplay.buzz') is not null and to_regclass('classplay.buzzes') is not null ok, 'มีตาราง Buzzer' "check", '' detail
union all select 'B2', 'required', (select count(*) = 9 and bool_and(rowsecurity) from pg_tables where schemaname = 'classplay'), 'ตารางครบ 9 เปิด RLS', ''
union all select 'B3', 'required', not has_table_privilege('authenticated', 'classplay.buzz', 'select')
  and not has_table_privilege('authenticated', 'classplay.buzzes', 'select')
  and not has_function_privilege('authenticated', 'classplay.entry(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'classplay.buzz_view(uuid,uuid)', 'execute'), 'เบราว์เซอร์แตะตารางและฟังก์ชันภายในไม่ได้', ''
union all select 'B4', 'required', has_function_privilege('authenticated', 'public.classplay_raid(jsonb)', 'execute') and not has_function_privilege('anon', 'public.classplay_raid(jsonb)', 'execute'), 'สิทธิ์เข้าเล่นเหมือนเดิม', ''
union all select 'B5', 'required', (select count(*) = 2 from pg_trigger where tgrelid = 'classplay.rooms'::regclass and not tgisinternal), 'บันทึกผลอัตโนมัติยังอยู่', ''
order by 1;
