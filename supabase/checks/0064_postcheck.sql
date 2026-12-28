-- อ่านอย่างเดียว รันหลัง 0064 ทุกแถว required ต้องเป็น true
select 'P1' step, 'required' kind, to_regprocedure('classplay.tally(uuid,integer)') is not null ok, 'คะแนนคำนวณจากคำตอบ' "check", '' detail
union all select 'P2', 'required', not has_function_privilege('authenticated', 'classplay.tally(uuid,integer)', 'execute')
  and not has_function_privilege('authenticated', 'classplay.command(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'classplay.cleanup()', 'execute')
  and not has_function_privilege('authenticated', 'classplay.advance(classplay.rooms)', 'execute')
  and not has_function_privilege('authenticated', 'classplay.view(classplay.rooms,uuid)', 'execute'), 'ฟังก์ชันภายในเรียกจากเบราว์เซอร์ไม่ได้', ''
union all select 'P3', 'required', has_function_privilege('authenticated', 'public.classplay_raid(jsonb)', 'execute') and not has_function_privilege('anon', 'public.classplay_raid(jsonb)', 'execute'), 'สิทธิ์เข้าเล่นเหมือนเดิม', ''
union all select 'P4', 'required', (select count(*) = 2 from pg_trigger where tgrelid = 'classplay.rooms'::regclass and not tgisinternal), 'บันทึกผลอัตโนมัติยังอยู่', ''
union all select 'P5', 'required', to_regclass('classplay.answers_player') is null and (select count(*) = 7 and bool_and(rowsecurity) from pg_tables where schemaname = 'classplay'), 'ตารางครบ 7 เปิด RLS', ''
order by 1;
