-- ย้อนกลับ 0063: ผลการเล่นที่เก็บไว้จะหายทั้งหมด โหลด PDF ที่ต้องใช้ก่อน
begin;
drop function public.classplay_results(jsonb);
drop trigger keep_finished on classplay.rooms;
drop trigger keep_closed on classplay.rooms;
drop function classplay.keep_result();
drop function classplay.register(uuid);
drop table classplay.scores;
drop table classplay.results;
commit;
