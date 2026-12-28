-- ClassPlay: นักเรียนต้องใส่เลขประจำตัวก่อนเข้าห้อง (ต่อจาก 0061)
--
-- เลขต้องตรงกับนักเรียนสถานะ active ใน public.students แบบเดียวกับคลังสื่อ (0060) เลข 0 ข้างหน้ามีความหมาย
-- หนึ่งเลขเข้าได้หนึ่งคนต่อห้อง เลขเก็บไว้กับห้องและหายพร้อมห้องใน 2 ชั่วโมง ไม่ส่งกลับไปที่เบราว์เซอร์เครื่องใด
-- ใส่เลขผิดนับรวมกับรหัสห้องผิด ครบ 12 ครั้งใน 10 นาทีต้องรอ
-- คนที่อยู่ในห้องแล้วและกลับเข้ามาใหม่ไม่ต้องใส่เลขซ้ำ
--
-- กติกาเกมใน 0061 ไม่เปลี่ยน ฟังก์ชันเดิมย้ายไปเป็น classplay.command แล้วให้ฟังก์ชันใหม่ตรวจเลขก่อนเรียก
-- ย้อนกลับ: supabase/checks/0062_rollback.sql

begin;

alter table classplay.players add column sid text;
alter table classplay.players add constraint players_room_sid unique (room_id, sid);

alter function public.classplay_raid(jsonb) set schema classplay;
alter function classplay.classplay_raid(jsonb) rename to command;
revoke all on function classplay.command(jsonb) from public, anon, authenticated;

create function public.classplay_raid(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r classplay.rooms;
  v_sid text := btrim(coalesce(p ->> 'sid', ''));
  result jsonb;
begin
  if me is null or p ->> 'op' is distinct from 'join' then return classplay.command(p); end if;
  select * into r from classplay.rooms where code = upper(classplay.tidy(p ->> 'code', 8)) and expires_at > now();
  if r.id is null or r.host = me or r.phase <> 'wait'
     or exists (select 1 from classplay.players where room_id = r.id and user_id = me) then
    return classplay.command(p);
  end if;

  if (select count(*) from classplay.attempts where user_id = me and at > now() - interval '10 minutes') >= 12 then
    perform classplay.fail('ลองผิดหลายครั้ง รอสักครู่แล้วถามครูอีกครั้ง', 429);
  end if;
  if v_sid !~ '^[0-9]{1,15}$' then
    return jsonb_build_object('error', 'ใส่เลขประจำตัวนักเรียนเป็นตัวเลข (ใส่เลข 0 ข้างหน้าด้วย ถ้ามี)', 'status', 422);
  end if;
  -- ไม่ raise เพื่อให้แถวนับครั้งที่ผิดถูกบันทึกไว้
  if not exists (select 1 from public.students s where btrim(s.student_code) = v_sid and s.status = 'active') then
    insert into classplay.attempts (user_id) values (me);
    return jsonb_build_object('error', 'ไม่พบเลขประจำตัวนี้ในระบบ ตรวจดูอีกครั้ง (อย่าลืมเลข 0 ข้างหน้า)', 'status', 422);
  end if;

  begin
    result := classplay.command(p);
    update classplay.players set sid = v_sid where room_id = r.id and user_id = me;
  exception when unique_violation then
    perform classplay.fail('เลขประจำตัวนี้เข้าห้องแล้ว ถ้าไม่ใช่คุณ ให้แจ้งครู', 409);
  end;
  return result;
end $$;
revoke all on function public.classplay_raid(jsonb) from public, anon;
grant execute on function public.classplay_raid(jsonb) to authenticated;

commit;
