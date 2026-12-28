-- ย้อนกลับ 0062: เข้าห้องได้โดยไม่ต้องใส่เลขประจำตัว กลับไปเป็น 0061
begin;
drop function public.classplay_raid(jsonb);
alter function classplay.command(jsonb) rename to classplay_raid;
alter function classplay.classplay_raid(jsonb) set schema public;
revoke all on function public.classplay_raid(jsonb) from public, anon;
grant execute on function public.classplay_raid(jsonb) to authenticated;
alter table classplay.players drop constraint players_room_sid;
alter table classplay.players drop column sid;
commit;
