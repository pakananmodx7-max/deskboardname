-- อ่านอย่างเดียว รันก่อน 0062 ทุกแถว required ต้องเป็น true
select 'R1' step, 'required' kind, to_regprocedure('public.classplay_raid(jsonb)') is not null and to_regclass('classplay.players') is not null ok, 'ติดตั้ง 0061 แล้ว' "check", '' detail
union all select 'R2', 'required', to_regprocedure('classplay.command(jsonb)') is null, 'ยังไม่เคยติดตั้ง 0062', ''
union all select 'R3', 'required', (select count(*) = 2 from information_schema.columns where table_schema = 'public' and table_name = 'students' and column_name in ('student_code', 'status')), 'มีทะเบียนนักเรียน', ''
union all select 'I1', 'info', true, 'นักเรียน active ที่ไม่มีเลข จะเข้าเกมไม่ได้', (select count(*)::text from public.students where status = 'active' and btrim(coalesce(student_code, '')) = '')
order by 1;
