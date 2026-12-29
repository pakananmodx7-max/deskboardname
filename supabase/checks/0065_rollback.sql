-- ย้อนกลับ 0065: เอา Buzzer ออก กลับไปเป็น 0064 ห้อง Buzzer ที่เปิดอยู่จะถูกปิด ห้องปราบบอสและผลที่เก็บไว้ไม่กระทบ
begin;
delete from classplay.rooms where id in (select room_id from classplay.buzz);
drop function public.classplay_raid(jsonb);
alter function classplay.entry(jsonb) rename to classplay_raid;
alter function classplay.classplay_raid(jsonb) set schema public;
revoke all on function public.classplay_raid(jsonb) from public, anon;
grant execute on function public.classplay_raid(jsonb) to authenticated;
drop function classplay.buzz_view(uuid, uuid);
drop function classplay.epoch_ms(timestamptz);
drop table classplay.buzzes;
drop table classplay.buzz;
commit;
