-- อ่านอย่างเดียว รันก่อน 0065 ทุกแถว required ต้องเป็น true
select 'Z1' step, 'required' kind, to_regprocedure('classplay.tally(uuid,integer)') is not null and to_regprocedure('public.classplay_raid(jsonb)') is not null ok, 'ติดตั้ง 0064 แล้ว' "check", '' detail
union all select 'Z2', 'required', to_regclass('classplay.buzz') is null and to_regprocedure('classplay.entry(jsonb)') is null, 'ยังไม่เคยติดตั้ง 0065', ''
union all select 'Z3', 'required', (select count(*) = 7 from pg_tables where schemaname = 'classplay'), 'ตาราง ClassPlay เดิมครบ 7', ''
union all select 'Z4', 'info', (select count(*) = 0 from classplay.rooms where phase in ('play', 'reveal') and expires_at > now()), 'ไม่มีห้องกำลังเล่น (มีก็ติดตั้งได้ ห้องเดิมเล่นต่อได้ตามปกติ)', ''
order by 1;
