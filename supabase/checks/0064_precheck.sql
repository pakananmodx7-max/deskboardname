-- อ่านอย่างเดียว รันก่อน 0064 ทุกแถว required ต้องเป็น true
select 'W1' step, 'required' kind, to_regprocedure('public.classplay_results(jsonb)') is not null ok, 'ติดตั้ง 0063 แล้ว' "check", '' detail
union all select 'W2', 'required', to_regprocedure('classplay.tally(uuid,integer)') is null, 'ยังไม่เคยติดตั้ง 0064', ''
union all select 'W3', 'required', to_regclass('auth.sessions') is not null, 'มีตาราง auth.sessions', ''
union all select 'W4', 'info', (select count(*) = 0 from classplay.rooms where phase in ('play', 'reveal') and expires_at > now()), 'ไม่มีห้องกำลังเล่น (มีก็ติดตั้งได้ แต่รอให้จบก่อนดีกว่า)', ''
order by 1;
