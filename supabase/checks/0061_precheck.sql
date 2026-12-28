-- อ่านอย่างเดียว รันก่อน 0061 ทุกแถว required ต้องเป็น true
select 'R1' step, 'required' kind, to_regclass('public.profiles') is not null ok, 'มีตาราง profiles' "check", '' detail
union all select 'R2', 'required', to_regnamespace('classplay') is null, 'ยังไม่เคยติดตั้ง classplay', ''
union all select 'R3', 'required', to_regprocedure('public.classplay_raid(jsonb)') is null, 'ชื่อฟังก์ชันว่างอยู่', ''
union all select 'R4', 'required', to_regclass('realtime.messages') is not null, 'มี Realtime Authorization', ''
union all select 'R5', 'required', to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null, 'มี realtime.send', ''
union all select 'I1', 'info', exists (select 1 from pg_available_extensions where name = 'pg_cron'), 'ใช้ pg_cron ลบห้องหมดอายุได้', ''
union all select 'B1', 'info', true, 'จำนวนก่อนติดตั้ง', 'profiles=' || (select count(*) from public.profiles) || ' policies=' || (select count(*) from pg_policies where schemaname = 'public')
order by 1;
