-- ย้อนกลับ 0061 ลบเฉพาะสิ่งที่ 0061 เพิ่ม (รวม 0062 ถ้าติดตั้งแล้ว) ห้องเกมที่เปิดอยู่จะหายทั้งหมด
begin;
do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'classplay-cleanup';
  end if;
  if to_regclass('realtime.messages') is not null then
    drop policy if exists "classplay members listen" on realtime.messages;
  end if;
end $$;
drop function if exists public.classplay_raid(jsonb);
drop schema if exists classplay cascade;
commit;
-- บัญชีนิรนามของเกมยังอยู่ใน Authentication > Users (metadata app = classplay)
