-- อ่านอย่างเดียว รันก่อน 0063 ทุกแถว required ต้องเป็น true
select 'R1' step, 'required' kind, to_regprocedure('classplay.command(jsonb)') is not null ok, 'ติดตั้ง 0062 แล้ว' "check", '' detail
union all select 'R2', 'required', to_regclass('classplay.results') is null and to_regprocedure('public.classplay_results(jsonb)') is null, 'ยังไม่เคยติดตั้ง 0063', ''
union all select 'R3', 'required', to_regclass('public.classroom_students') is not null and to_regclass('public.classrooms') is not null, 'มีห้องเรียน', ''
order by 1;
