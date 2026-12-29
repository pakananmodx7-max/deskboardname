-- ClassPlay Buzzer: ครูเปิดรอบ นักเรียนแข่งกดปุ่ม จอครูเห็นลำดับคนกดพร้อมเวลา (ต่อจาก 0064)
--
-- ห้อง Buzzer เป็นห้องธรรมดาใน classplay.rooms ที่มีแถวใน classplay.buzz คู่กัน จึงใช้ของเดิมได้ทั้งหมด:
-- รหัสห้อง QR การเข้าห้องด้วยชื่อเล่นและเลขประจำตัว (0062) การนำออก การปิดห้อง ช่อง Realtime ส่วนตัว
-- และการล้างเมื่อห้องหมดอายุ 2 ชั่วโมง ห้อง Buzzer อยู่ในสถานะ wait ตลอด นักเรียนมาสายจึงเข้าได้เสมอ
-- และไม่มีผลการเล่นถูกเก็บลง classplay.results
--
-- ความยุติธรรม
--   * ครูกดเปิดรอบ ปุ่มของทุกเครื่องเปิดพร้อมกันที่เวลา go ของเซิร์ฟเวอร์ (หลังนับถอยหลัง 3 วินาที)
--     ข้อความเปิดรอบจึงไปถึงช้าหรือเร็วไม่มีผล กดก่อน go เซิร์ฟเวอร์ไม่รับ
--   * ลำดับคือลำดับที่การกดถึงเซิร์ฟเวอร์ ตัดสินทีละคนใต้ล็อกของห้อง ไม่ใช้นาฬิกาของเครื่องนักเรียน
--     เวลาที่แสดงนับจาก go ถึงตอนที่เซิร์ฟเวอร์รับการกด
--   * กดได้คนละ 1 ครั้งต่อรอบ (primary key) อันดับไม่ซ้ำกัน (unique)
--
-- เขียนฐานข้อมูลน้อย: ครูเปิดหรือปิดรอบ = 1 แถว บันทึกเฉพาะ 10 คนแรกของแต่ละรอบ คนที่ช้ากว่านั้นไม่เขียนอะไร
-- เพิ่มอย่างเดียว: ตาราง classplay.buzz, classplay.buzzes และฟังก์ชันใหม่ ไม่แก้ตารางหรือข้อมูลเดิม
-- ฟังก์ชัน public.classplay_raid เดิม (0062) ย้ายไปเป็น classplay.entry แล้วให้ฟังก์ชันใหม่ห่อไว้ กติกาเกมเดิมไม่เปลี่ยน
-- ย้อนกลับ: supabase/checks/0065_rollback.sql

begin;

create table classplay.buzz (
  room_id uuid primary key references classplay.rooms (id) on delete cascade,
  round integer not null default 0,
  state text not null default 'idle' check (state in ('idle', 'open', 'lock')),
  go timestamptz,
  ver integer not null default 1
);

create table classplay.buzzes (
  room_id uuid not null,
  round integer not null,
  user_id uuid not null,
  place smallint not null check (place between 1 and 10),
  ms integer not null,
  primary key (room_id, round, user_id),
  unique (room_id, round, place),
  foreign key (room_id, user_id) references classplay.players (room_id, user_id) on delete cascade
);

alter table classplay.buzz enable row level security;
alter table classplay.buzzes enable row level security;
revoke all on classplay.buzz, classplay.buzzes from public, anon, authenticated;

create function classplay.epoch_ms(t timestamptz)
returns bigint language sql immutable set search_path = '' as $$
  select floor(extract(epoch from t) * 1000)::bigint
$$;

-- สถานะ Buzzer ที่แนบไปกับภาพห้อง (classplay.view) ของผู้ขอคนเดียว
create function classplay.buzz_view(room uuid, me uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'round', b.round, 'state', b.state, 'ver', b.ver, 'cap', 10,
    'go', classplay.epoch_ms(b.go), 'now', classplay.epoch_ms(clock_timestamp()),
    'hits', coalesce((select jsonb_agg(jsonb_build_object('seq', p.seq, 'place', z.place, 'ms', z.ms) order by z.place)
      from classplay.buzzes z join classplay.players p on p.room_id = z.room_id and p.user_id = z.user_id
      where z.room_id = b.room_id and z.round = b.round), '[]'::jsonb),
    'mine', (select jsonb_build_object('place', z.place, 'ms', z.ms)
      from classplay.buzzes z where z.room_id = b.room_id and z.round = b.round and z.user_id = me),
    -- จำนวนครั้งที่ได้ที่ 1 ของแต่ละคน คำนวณจากแถวที่มีอยู่แล้ว
    'firsts', coalesce((select jsonb_agg(jsonb_build_array(f.seq, f.n) order by f.n desc, f.seq)
      from (select p.seq, count(*)::integer n from classplay.buzzes z
              join classplay.players p on p.room_id = z.room_id and p.user_id = z.user_id
             where z.room_id = b.room_id and z.place = 1 group by p.seq) f), '[]'::jsonb))
  from classplay.buzz b where b.room_id = room
$$;

alter function public.classplay_raid(jsonb) set schema classplay;
alter function classplay.classplay_raid(jsonb) rename to entry;
revoke all on function classplay.entry(jsonb) from public, anon, authenticated;

create function public.classplay_raid(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  op text := p ->> 'op';
  r classplay.rooms;
  b classplay.buzz;
  v_code text := upper(classplay.tidy(p ->> 'code', 8));
  result jsonb;
  n integer;
  v_ms integer;
  v_seq integer;
  clock timestamptz;
begin
  if me is null then perform classplay.fail('กรุณาเข้าห้องอีกครั้ง', 403); end if;

  if op = 'buzz_create' then
    if not classplay.is_teacher(me) then perform classplay.fail('เฉพาะบัญชีครูเท่านั้นที่เปิดห้องได้', 403); end if;
    -- คำขอสร้างของครูคนเดียวกันเข้าทีละรายการ (ล็อกเดียวกับห้องปราบบอส) กดซ้ำด้วย token เดิมจึงได้ห้องเดิม
    perform pg_advisory_xact_lock(hashtextextended('classplay:' || me, 0));
    delete from classplay.rooms where expires_at <= now();
    select * into r from classplay.rooms where host = me and req = p ->> 'token';
    if not found then
      if coalesce(p ->> 'token', '') !~ '^[a-f0-9]{48}$' then perform classplay.fail('กรุณาลองสร้างห้องอีกครั้ง'); end if;
      delete from classplay.rooms where id in (select id from classplay.rooms where host = me and phase in ('won', 'lost'));
      if (select count(*) from classplay.rooms where host = me) >= 5 then
        perform classplay.fail('เปิดได้พร้อมกัน 5 ห้อง ปิดห้องที่ไม่ใช้ก่อน', 409);
      end if;
      for attempt in 1..8 loop
        select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', get_byte(x.v, i) % 32 + 1, 1), '')
          into v_code from (select uuid_send(gen_random_uuid()) v) x, generate_series(0, 5) i;
        insert into classplay.rooms (code, host, req, title, skin, rounds, seconds) values (
          v_code, me, p ->> 'token', coalesce(nullif(classplay.tidy(p ->> 'title', 80), ''), 'Buzzer ใครกดก่อน'), 0, 1, 5)
        on conflict (code) do nothing returning * into r;
        exit when r.id is not null;
      end loop;
      if r.id is null then perform classplay.fail('สร้างห้องไม่สำเร็จ กรุณาลองใหม่', 409); end if;
      insert into classplay.buzz (room_id) values (r.id);
    end if;
    return classplay.view(r, me) || jsonb_build_object('buzz', classplay.buzz_view(r.id, me));
  end if;

  if op in ('buzz_open', 'buzz_lock', 'buzz') then
    if v_code !~ '^[A-Z2-9]{6}$' then perform classplay.fail('ใส่รหัสห้อง 6 ตัว'); end if;
    select * into r from classplay.rooms where code = v_code and expires_at > now();
    if r.id is null then return jsonb_build_object('error', 'ไม่พบห้องนี้ หรือห้องปิดไปแล้ว', 'status', 404); end if;
    if not exists (select 1 from classplay.buzz where room_id = r.id) then perform classplay.fail('ห้องนี้ไม่ใช่ห้อง Buzzer'); end if;

    if op = 'buzz' then
      select seq into v_seq from classplay.players where room_id = r.id and user_id = me;
      if v_seq is null then perform classplay.fail('ไม่ได้อยู่ในห้องนี้ กรุณาเข้าห้องใหม่', 403); end if;
      -- ตัดสินทีละคนต่อห้อง ล็อกนี้ไม่เขียนอะไรลงฐานข้อมูล
      perform pg_advisory_xact_lock(hashtextextended('classplay-buzz:' || r.id, 0));
      -- อ่านเวลาหลังได้คิว ลำดับและเวลาจึงเรียงตรงกันเสมอ (การรอคิวใช้เวลาเพียงเสี้ยวมิลลิวินาที)
      clock := clock_timestamp();
      select * into b from classplay.buzz where room_id = r.id;
      if b.state <> 'open' or p ->> 'round' is distinct from b.round::text then
        return jsonb_build_object('slim', 'buzz', 'code', r.code, 'round', b.round, 'state', b.state, 'missed', true);
      end if;
      if clock < b.go then
        return jsonb_build_object('slim', 'buzz', 'code', r.code, 'round', b.round, 'state', b.state, 'early', true,
          'go', classplay.epoch_ms(b.go), 'now', classplay.epoch_ms(clock));
      end if;
      if not exists (select 1 from classplay.buzzes where room_id = r.id and round = b.round and user_id = me) then
        select count(*) into n from classplay.buzzes where room_id = r.id and round = b.round;
        if n < 10 then
          v_ms := least(greatest(0, extract(epoch from clock - b.go) * 1000), 2000000000)::integer;
          insert into classplay.buzzes (room_id, round, user_id, place, ms) values (r.id, b.round, me, n + 1, v_ms);
          perform classplay.send(r.id, 'buzz', jsonb_build_object('k', 'hit', 'ver', b.ver, 'round', b.round,
            'seq', v_seq, 'place', n + 1, 'ms', v_ms));
        else
          return jsonb_build_object('slim', 'buzz', 'code', r.code, 'round', b.round, 'state', b.state, 'late', true,
            'ms', greatest(0, extract(epoch from clock - b.go) * 1000)::integer);
        end if;
      end if;
      return jsonb_build_object('slim', 'buzz', 'code', r.code, 'round', b.round, 'state', b.state,
        'mine', (select jsonb_build_object('place', z.place, 'ms', z.ms)
          from classplay.buzzes z where z.room_id = r.id and z.round = b.round and z.user_id = me));
    end if;

    if r.host <> me then perform classplay.fail('ให้ครูเป็นผู้เปิดและปิดรอบ', 403); end if;
    perform pg_advisory_xact_lock(hashtextextended('classplay-buzz:' || r.id, 0));
    if op = 'buzz_open' then
      -- เปิดรอบใหม่เสมอ ปุ่มเปิดพร้อมกันทุกเครื่องหลังนับถอยหลัง 3 วินาที
      update classplay.buzz set round = round + 1, state = 'open', go = clock_timestamp() + interval '3 seconds', ver = ver + 1
        where room_id = r.id returning * into b;
      perform classplay.send(r.id, 'buzz', jsonb_build_object('k', 'open', 'ver', b.ver, 'round', b.round,
        'go', classplay.epoch_ms(b.go), 'now', classplay.epoch_ms(clock_timestamp())));
    else
      update classplay.buzz set state = 'lock', ver = ver + 1 where room_id = r.id and state = 'open' returning * into b;
      if found then
        perform classplay.send(r.id, 'buzz', jsonb_build_object('k', 'lock', 'ver', b.ver, 'round', b.round));
      end if;
    end if;
    return classplay.view(r, me) || jsonb_build_object('buzz', classplay.buzz_view(r.id, me));
  end if;

  -- ห้อง Buzzer ไม่มีคำถาม จึงเริ่มเกมปราบบอสไม่ได้
  if op = 'start' and exists (select 1 from classplay.buzz z join classplay.rooms x on x.id = z.room_id where x.code = v_code) then
    perform classplay.fail('ห้องนี้เป็นห้อง Buzzer ใช้ปุ่มเปิดรอบแทน');
  end if;

  result := classplay.entry(p);

  if op = 'mine' and jsonb_typeof(result -> 'rooms') = 'array' then
    return jsonb_build_object('rooms', coalesce((
      select jsonb_agg(x.v || jsonb_build_object('buzz', exists (
        select 1 from classplay.buzz z join classplay.rooms y on y.id = z.room_id where y.code = x.v ->> 'code' and y.host = me)) order by x.i)
      from jsonb_array_elements(result -> 'rooms') with ordinality x (v, i)), '[]'::jsonb));
  end if;

  if result ? 'room' and result ->> 'room' ~ '^[0-9a-f-]{36}$'
     and exists (select 1 from classplay.buzz where room_id = (result ->> 'room')::uuid) then
    result := result || jsonb_build_object('buzz', classplay.buzz_view((result ->> 'room')::uuid, me));
  end if;
  return result;
end $$;

revoke all on function classplay.buzz_view(uuid, uuid), classplay.epoch_ms(timestamptz) from public, anon, authenticated;
revoke all on function public.classplay_raid(jsonb) from public, anon;
grant execute on function public.classplay_raid(jsonb) to authenticated;

commit;
