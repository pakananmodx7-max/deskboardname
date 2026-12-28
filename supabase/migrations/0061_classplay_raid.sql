-- ClassPlay Raid ออนไลน์: ครูเปิดห้อง นักเรียนเข้าด้วยรหัส 6 ตัว ช่วยกันปราบบอสครูเนม
--
-- ใช้กับโปรเจกต์ Supabase ของ KruName Class (ต้องมี public.profiles จาก 0001 แล้ว)
-- เพิ่มอย่างเดียว: schema classplay, ฟังก์ชัน public.classplay_raid(jsonb) และ policy อ่าน 1 ข้อ
-- บน realtime.messages ไม่แก้หรือลบตาราง ฟังก์ชัน หรือข้อมูลเดิม
-- ย้อนกลับ: supabase/checks/0061_rollback.sql
--
-- ความปลอดภัย
--   * ทุกตารางอยู่ใน schema classplay ซึ่ง API ไม่เปิดเผย เปิด RLS และไม่มีสิทธิ์ให้ anon/authenticated
--     ทางเดียวที่เบราว์เซอร์แตะข้อมูลได้คือ public.classplay_raid ซึ่งตรวจสิทธิ์ทุกครั้ง
--   * ครู = profiles.role teacher/admin และไม่ใช่ผู้ใช้ anonymous / นักเรียน = ผู้ใช้ใดก็ได้ที่ลงชื่อเข้าแล้ว
--   * key (เฉลย) ออกจากฐานข้อมูลเฉพาะหลังปิดรับคำตอบ คะแนนบวกตอนสรุปรอบเท่านั้น
--   * ตอบซ้ำไม่ได้ด้วย primary key (room_id, turn, user_id) และล็อกแถวห้องก่อนรับทุกคำตอบ
--   * Realtime เป็นช่องส่วนตัว classplay:<room id> ฟังได้เฉพาะครูเจ้าของและสมาชิกของห้องนั้น

begin;

do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception '0061 ต้องใช้ public.profiles ของ KruName Class (0001_init.sql)';
  end if;
end $$;

create schema classplay;
revoke all on schema classplay from public, anon;
grant usage on schema classplay to authenticated; -- ใช้เรียก can_listen ใน policy เท่านั้น
alter default privileges in schema classplay revoke all on tables from public, anon, authenticated;
alter default privileges in schema classplay revoke all on functions from public, anon, authenticated;

create table classplay.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  host uuid not null references auth.users (id) on delete cascade,
  req text not null check (char_length(req) between 16 and 64),
  title text not null,
  skin smallint not null check (skin between 0 and 3),
  rounds smallint not null check (rounds between 1 and 40),
  seconds smallint not null check (seconds between 5 and 120),
  phase text not null default 'wait' check (phase in ('wait', 'play', 'reveal', 'won', 'lost')),
  turn smallint not null default 0,
  until timestamptz,
  players smallint not null default 0,
  answered smallint not null default 0,
  hits smallint not null default 0,
  needed integer not null default 0,
  total integer not null default 0,
  rev integer not null default 1,
  ticked timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 hours',
  unique (host, req)
);
create index rooms_expiry on classplay.rooms (expires_at);

create table classplay.questions (
  room_id uuid not null references classplay.rooms (id) on delete cascade,
  turn smallint not null,
  question text not null,
  options text[] not null,
  key smallint not null,
  primary key (room_id, turn)
);

create table classplay.players (
  room_id uuid not null references classplay.rooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  seq integer not null,
  nick text not null,
  look smallint not null check (look between 0 and 3),
  points integer not null default 0,
  ms bigint not null default 0, -- เวลารวมของข้อที่ตอบถูก ใช้ตัดสินเมื่อคะแนนเท่ากัน
  primary key (room_id, user_id),
  unique (room_id, nick),
  unique (room_id, seq)
);
create index players_user on classplay.players (user_id);

create table classplay.answers (
  room_id uuid not null,
  turn smallint not null,
  user_id uuid not null,
  choice smallint not null,
  ok boolean not null,
  ms integer not null,
  primary key (room_id, turn, user_id),
  foreign key (room_id, user_id) references classplay.players (room_id, user_id) on delete cascade
);
create index answers_player on classplay.answers (room_id, user_id);

create table classplay.attempts (
  user_id uuid not null,
  at timestamptz not null default now()
);
create index attempts_user on classplay.attempts (user_id, at);

alter table classplay.rooms enable row level security;
alter table classplay.questions enable row level security;
alter table classplay.players enable row level security;
alter table classplay.answers enable row level security;
alter table classplay.attempts enable row level security;
revoke all on all tables in schema classplay from public, anon, authenticated;

-- PostgREST แปลง SQLSTATE PTxyz เป็น HTTP xyz
create function classplay.fail(message text, status integer default 400)
returns void language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = 'PT' || status, message = message;
end $$;

create function classplay.is_teacher(uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) is false
     and exists (select 1 from public.profiles p where p.id = uid and p.role in ('teacher', 'admin'))
$$;

-- ใช้ใน policy ของ realtime.messages
create function classplay.can_listen(topic text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  room uuid;
  me uuid := auth.uid();
begin
  if me is null or topic !~ '^classplay:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return false; end if;
  room := substr(topic, 11)::uuid;
  return exists (select 1 from classplay.rooms r where r.id = room and r.host = me and r.expires_at > now())
      or exists (select 1 from classplay.players p join classplay.rooms r on r.id = p.room_id
                  where p.room_id = room and p.user_id = me and r.expires_at > now());
end $$;
grant execute on function classplay.can_listen(text) to authenticated;

create function classplay.send(room uuid, event text, payload jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    execute 'select realtime.send($1, $2, $3, true)' using payload, event, 'classplay:' || room;
  end if;
end $$;

create function classplay.tidy(value text, max integer)
returns text language sql immutable set search_path = '' as $$
  select btrim(left(btrim(coalesce(value, ''), E' \t\r\n'), max), E' \t\r\n')
$$;

create function classplay.max_lives(r classplay.rooms)
returns integer language sql immutable set search_path = '' as $$
  select r.players * r.rounds - r.needed + 1
$$;

create function classplay.outcome(r classplay.rooms)
returns text language sql immutable set search_path = '' as $$
  select case
    when r.total >= r.needed then 'won'
    when r.turn * r.players - r.total >= classplay.max_lives(r) or r.turn >= r.rounds then 'lost'
    else '' end
$$;

-- สับการ์ดแล้ววนจนครบจำนวนข้อ ไม่ให้ข้อเดิมติดกัน
create function classplay.deal(room uuid, cards jsonb, rounds integer)
returns void language plpgsql set search_path = '' as $$
declare
  bag integer[] := '{}';
  n integer := jsonb_array_length(cards);
  previous integer := -1;
  pick integer;
  opts text[];
  answer text;
begin
  for t in 1..rounds loop
    if cardinality(bag) = 0 then
      select array_agg(i order by random()) into bag from generate_series(0, n - 1) i;
      if bag[1] = previous then bag := bag[2:] || bag[1]; end if;
    end if;
    pick := bag[1];
    bag := bag[2:];
    previous := pick;
    answer := cards -> pick ->> 't';
    select array_agg(x.t order by random()) into opts from (
      select answer as t
      union all
      (select cards -> i ->> 't' from generate_series(0, n - 1) i where i <> pick order by random() limit 3)
    ) x;
    insert into classplay.questions (room_id, turn, question, options, key)
    values (room, t, cards -> pick ->> 'd', opts, array_position(opts, answer) - 1);
  end loop;
end $$;

-- ขยับรอบหนึ่งขั้นเมื่อถึงเวลา ผู้เรียกต้องล็อกแถวห้องไว้แล้ว จึงสรุปแต่ละรอบเพียงครั้งเดียว
create function classplay.advance(r classplay.rooms)
returns classplay.rooms language plpgsql set search_path = '' as $$
declare
  q classplay.questions;
  clock timestamptz := clock_timestamp();
  next_phase text;
begin
  if r.phase = 'play' and (clock >= r.until or r.answered >= r.players) then
    select * into q from classplay.questions where room_id = r.id and turn = r.turn;
    update classplay.players p set points = p.points + 1, ms = p.ms + a.ms
      from classplay.answers a
     where a.room_id = r.id and a.turn = r.turn and a.ok and p.room_id = a.room_id and p.user_id = a.user_id;
    update classplay.rooms x set
        hits = (select count(*) from classplay.answers a where a.room_id = x.id and a.turn = x.turn and a.ok),
        phase = 'reveal', until = clock + interval '5500 milliseconds', rev = x.rev + 1
      where x.id = r.id returning * into r;
    update classplay.rooms x set total = x.total + x.hits where x.id = r.id returning * into r;
    perform classplay.send(r.id, 'reveal', jsonb_build_object(
      'rev', r.rev, 'phase', r.phase, 'turn', r.turn, 'remaining', 5500, 'key', q.key,
      'last', jsonb_build_object('hits', r.hits, 'miss', r.players - r.hits, 'answered', r.answered),
      'answered', r.answered, 'total', r.total, 'count', r.players,
      'hp', greatest(0, r.needed - r.total),
      'lives', greatest(0, classplay.max_lives(r) - r.turn * r.players + r.total),
      'outcome', classplay.outcome(r),
      'points', (select jsonb_agg(p.points order by p.seq) from classplay.players p where p.room_id = r.id)));
  elsif r.phase = 'reveal' and clock >= r.until then
    next_phase := classplay.outcome(r);
    if next_phase <> '' then
      update classplay.rooms x set phase = next_phase, until = null, rev = x.rev + 1
        where x.id = r.id returning * into r;
      perform classplay.send(r.id, 'end', jsonb_build_object('rev', r.rev, 'phase', r.phase));
    else
      update classplay.rooms x set phase = 'play', turn = x.turn + 1, answered = 0, hits = 0, ticked = null,
          until = clock + make_interval(secs => x.seconds), rev = x.rev + 1
        where x.id = r.id returning * into r;
      perform classplay.announce(r);
    end if;
  end if;
  return r;
end $$;

-- โจทย์ใหม่ถึงทุกคนพร้อมกัน ไม่มี key ในข้อความนี้
create function classplay.announce(r classplay.rooms)
returns void language sql set search_path = '' as $$
  select classplay.send(r.id, 'play', jsonb_build_object(
    'rev', r.rev, 'phase', 'play', 'turn', r.turn, 'remaining', r.seconds * 1000, 'count', r.players,
    'needed', r.needed, 'maxLives', classplay.max_lives(r), 'total', r.total,
    'hp', greatest(0, r.needed - r.total),
    'lives', greatest(0, classplay.max_lives(r) - (r.turn - 1) * r.players + r.total),
    'question', q.question, 'options', to_jsonb(q.options)))
  from classplay.questions q where q.room_id = r.id and q.turn = r.turn
$$;

-- ภาพสถานะของห้องสำหรับผู้ขอคนเดียว (สัญญาเดียวกับ room.mjs)
create function classplay.view(r classplay.rooms, me uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  q classplay.questions;
  out jsonb;
  mine smallint;
  resolved integer := r.turn - (r.phase = 'play')::integer;
begin
  select * into q from classplay.questions where room_id = r.id and turn = r.turn;
  select choice into mine from classplay.answers where room_id = r.id and turn = r.turn and user_id = me;
  out := jsonb_build_object(
    'room', r.id, 'rev', r.rev, 'code', r.code, 'host', r.host = me, 'title', r.title, 'skin', r.skin,
    'rounds', r.rounds, 'seconds', r.seconds, 'phase', r.phase, 'turn', r.turn,
    'expires', floor(extract(epoch from r.expires_at) * 1000),
    'remaining', case when r.phase in ('play', 'reveal')
      then greatest(0, ceil(extract(epoch from r.until - clock_timestamp()) * 1000)) else 0 end,
    'needed', r.needed, 'total', r.total, 'hp', greatest(0, r.needed - r.total),
    'maxLives', case when r.phase = 'wait' then 0 else classplay.max_lives(r) end,
    'lives', case when r.phase = 'wait' then 0
      else greatest(0, classplay.max_lives(r) - resolved * r.players + r.total) end,
    'answered', r.answered, 'pick', mine,
    'question', q.question, 'options', to_jsonb(q.options),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('seq', p.seq, 'name', p.nick, 'look', p.look, 'self', p.user_id = me,
        'answered', a.user_id is not null, 'points', p.points,
        'ms', case when r.phase in ('won', 'lost') then p.ms end) order by p.seq)
      from classplay.players p
      left join classplay.answers a on a.room_id = p.room_id and a.user_id = p.user_id and a.turn = r.turn
      where p.room_id = r.id), '[]'::jsonb));
  out := out || jsonb_build_object('count', jsonb_array_length(out -> 'members'));
  if r.phase in ('reveal', 'won', 'lost') then
    out := out || jsonb_build_object('key', q.key, 'outcome', classplay.outcome(r),
      'last', jsonb_build_object('hits', r.hits, 'miss', r.players - r.hits, 'answered', r.answered));
  end if;
  if r.phase in ('won', 'lost') then
    out := out || (
      select jsonb_build_object(
        'summary', jsonb_agg(jsonb_build_array(z.question, z.options[z.key + 1]) order by z.turn),
        'review', jsonb_agg(jsonb_build_object('hits', z.hits, 'miss', r.players - z.hits,
          'pick', z.options[z.choice + 1]) order by z.turn))
      from (select s.*, a.choice,
              (select count(*) from classplay.answers h where h.room_id = s.room_id and h.turn = s.turn and h.ok) hits
              from classplay.questions s
              left join classplay.answers a on a.room_id = s.room_id and a.turn = s.turn and a.user_id = me
             where s.room_id = r.id and s.turn <= r.turn) z);
  end if;
  return out;
end $$;

create function public.classplay_raid(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  op text := p ->> 'op';
  r classplay.rooms;
  mine classplay.players;
  v_code text := upper(classplay.tidy(p ->> 'code', 8));
  cards jsonb;
  who text;
  n integer;
  started timestamptz;
begin
  if me is null then perform classplay.fail('กรุณาเข้าห้องอีกครั้ง', 403); end if;
  if op is null or op not in ('create', 'mine', 'join', 'start', 'answer', 'state', 'remove', 'leave', 'close') then
    perform classplay.fail('ไม่รู้จักคำสั่งนี้');
  end if;
  if pg_column_size(p) > 150000 then perform classplay.fail('บทเรียนใหญ่เกินไป', 413); end if;

  if op in ('create', 'mine') and not classplay.is_teacher(me) then
    perform classplay.fail('เฉพาะบัญชีครูเท่านั้นที่เปิดห้องได้', 403);
  end if;

  if op = 'mine' then
    return jsonb_build_object('rooms', coalesce((
      select jsonb_agg(jsonb_build_object('code', x.code, 'title', x.title, 'phase', x.phase,
        'count', (select count(*) from classplay.players y where y.room_id = x.id)) order by x.created_at desc)
      from classplay.rooms x where x.host = me and x.expires_at > now() and x.phase in ('wait', 'play', 'reveal')), '[]'::jsonb));
  end if;

  if op = 'create' then
    -- คำขอสร้างของครูคนเดียวกันเข้าทีละรายการ กดซ้ำด้วย token เดิมจึงได้ห้องเดิม
    perform pg_advisory_xact_lock(hashtextextended('classplay:' || me, 0));
    delete from classplay.rooms where expires_at <= now();
    select * into r from classplay.rooms where host = me and req = p ->> 'token';
    if found then return classplay.view(r, me); end if;
    if coalesce(p ->> 'token', '') !~ '^[a-f0-9]{48}$' then perform classplay.fail('กรุณาลองสร้างห้องอีกครั้ง'); end if;
    if jsonb_typeof(p -> 'cards') is distinct from 'array' or jsonb_array_length(p -> 'cards') not between 2 and 40 then
      perform classplay.fail('เลือกบทเรียนที่มีการ์ด 2–40 ใบ');
    end if;
    select jsonb_agg(jsonb_build_object('t', classplay.tidy(c ->> 't', 120), 'd', classplay.tidy(c ->> 'd', 600)))
      into cards from jsonb_array_elements(p -> 'cards') c;
    if exists (select 1 from jsonb_array_elements(cards) c where c ->> 't' = '' or c ->> 'd' = '')
       or (select count(distinct c ->> 't') <> count(*) or count(distinct c ->> 'd') <> count(*) from jsonb_array_elements(cards) c) then
      perform classplay.fail('ตรวจคำและความหมายที่ว่างหรือซ้ำกันในบทเรียน');
    end if;
    -- ครูหนึ่งคนเปิดได้ 5 ห้อง เกินแล้วปิดห้องเก่าที่ไม่ได้กำลังเล่น
    delete from classplay.rooms where id in (
      select id from classplay.rooms where host = me and phase in ('won', 'lost'));
    if (select count(*) from classplay.rooms where host = me) >= 5 then
      perform classplay.fail('เปิดได้พร้อมกัน 5 ห้อง ปิดห้องที่ไม่ใช้ก่อน', 409);
    end if;
    for attempt in 1..8 loop
      select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', get_byte(b.v, i) % 32 + 1, 1), '')
        into v_code from (select uuid_send(gen_random_uuid()) v) b, generate_series(0, 5) i;
      insert into classplay.rooms (code, host, req, title, skin, rounds, seconds) values (
        v_code, me, p ->> 'token',
        coalesce(nullif(classplay.tidy(p ->> 'title', 80), ''), 'ทบทวนความรู้'),
        case when p ->> 'skin' in ('0', '1', '2', '3') then (p ->> 'skin')::smallint else 0 end,
        case when p ->> 'rounds' in ('5', '8', '10', '15', '20', '24', '30') then (p ->> 'rounds')::smallint else 15 end,
        case when p ->> 'seconds' in ('10', '15', '20', '25', '30', '40', '60') then (p ->> 'seconds')::smallint else 25 end)
      on conflict (code) do nothing returning * into r;
      exit when r.id is not null;
    end loop;
    if r.id is null then perform classplay.fail('สร้างห้องไม่สำเร็จ กรุณาลองใหม่', 409); end if;
    perform classplay.deal(r.id, cards, r.rounds);
    return classplay.view(r, me);
  end if;

  if v_code !~ '^[A-Z2-9]{6}$' then perform classplay.fail('ใส่รหัสห้อง 6 ตัว'); end if;
  if op = 'join' and (select count(*) from classplay.attempts where user_id = me and at > now() - interval '10 minutes') >= 12 then
    perform classplay.fail('ลองรหัสผิดหลายครั้ง รอสักครู่แล้วถามรหัสจากครูอีกครั้ง', 429);
  end if;

  -- อ่านเฉย ๆ ไม่ล็อก จะล็อกเมื่อเป็นคำสั่งที่เปลี่ยนห้อง หรือถึงเวลาขยับรอบ
  select * into r from classplay.rooms where code = v_code and expires_at > now();
  if r.id is not null and (op <> 'state' or (r.phase in ('play', 'reveal') and clock_timestamp() >= r.until)) then
    select * into r from classplay.rooms where id = r.id for update;
  end if;
  if r.id is null then
    if op = 'join' then insert into classplay.attempts (user_id) values (me); end if;
    return jsonb_build_object('error', 'ไม่พบห้องนี้ หรือห้องปิดไปแล้ว', 'status', 404);
  end if;
  select * into mine from classplay.players where room_id = r.id and user_id = me;

  if op = 'join' and mine.user_id is null then
    if r.host = me then perform classplay.fail('จอครูเข้าร่วมเป็นนักเรียนไม่ได้'); end if;
    if r.phase <> 'wait' then perform classplay.fail('ห้องเริ่มเล่นแล้ว รอครูเปิดรอบใหม่', 409); end if;
    who := classplay.tidy(regexp_replace(classplay.tidy(p ->> 'nick', 40),
      '[\u0001-\u001F\u007F<>&"''`\\{}\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]', '', 'g'), 20);
    if who = '' then perform classplay.fail('ใส่ชื่อเล่นก่อนเข้าห้อง'); end if;
    if coalesce(p ->> 'look', '') not in ('0', '1', '2', '3') then perform classplay.fail('เลือกชุดนักรบ'); end if;
    if exists (select 1 from classplay.players where room_id = r.id and nick = who) then
      perform classplay.fail('ชื่อนี้มีคนใช้แล้ว ลองชื่ออื่น', 409);
    end if;
    select count(*), coalesce(max(seq), 0) + 1 into n, mine.seq from classplay.players where room_id = r.id;
    if n >= 60 then perform classplay.fail('ห้องเต็ม 60 คนแล้ว', 409); end if;
    insert into classplay.players (room_id, user_id, seq, nick, look)
      values (r.id, me, mine.seq, who, (p ->> 'look')::smallint) returning * into mine;
    update classplay.rooms set rev = rev + 1 where id = r.id returning * into r;
    perform classplay.send(r.id, 'join', jsonb_build_object('rev', r.rev, 'seq', mine.seq, 'name', mine.nick, 'look', mine.look));
  end if;

  if r.host <> me and mine.user_id is null then
    perform classplay.fail('ไม่ได้อยู่ในห้องนี้ กรุณาเข้าห้องใหม่', 403);
  end if;

  if op = 'close' then
    if r.host <> me then perform classplay.fail('เฉพาะเจ้าของห้องเท่านั้น', 403); end if;
    perform classplay.send(r.id, 'closed', jsonb_build_object('rev', r.rev + 1));
    delete from classplay.rooms where id = r.id;
    return jsonb_build_object('closed', true);
  end if;

  if op in ('leave', 'remove') then
    if (op = 'remove') <> (r.host = me) then perform classplay.fail('ไม่มีสิทธิ์', 403); end if;
    if r.phase <> 'wait' then perform classplay.fail('เริ่มเกมแล้ว', 409); end if;
    delete from classplay.players where room_id = r.id
      and case when op = 'leave' then user_id = me else nick = p ->> 'nick' end returning seq into n;
    if n is not null then
      update classplay.rooms set rev = rev + 1 where id = r.id returning * into r;
      perform classplay.send(r.id, 'gone', jsonb_build_object('rev', r.rev, 'seq', n));
    end if;
    if op = 'leave' then return jsonb_build_object('closed', true); end if;
  end if;

  if op = 'start' then
    if r.host <> me then perform classplay.fail('ให้ครูเป็นผู้เริ่มเกม', 403); end if;
    if r.phase = 'wait' then
      select count(*) into n from classplay.players where room_id = r.id;
      if n < 2 then perform classplay.fail('รอนักเรียนอย่างน้อย 2 คน'); end if;
      -- พลังบอสโตตามจำนวนคน ทีมใหญ่จึงชนะเร็วสุดได้ที่ 65% ของจำนวนข้อเท่าเดิม
      update classplay.rooms x set phase = 'play', turn = 1, players = n, answered = 0,
          needed = ceil(n * x.rounds * 65 / 100.0), until = clock_timestamp() + make_interval(secs => x.seconds), rev = x.rev + 1
        where x.id = r.id returning * into r;
      perform classplay.announce(r);
    end if;
  end if;

  if op = 'answer' then
    if r.host = me then perform classplay.fail('จอครูส่งคำตอบไม่ได้', 403); end if;
    if r.phase = 'play' and p ->> 'turn' = r.turn::text and clock_timestamp() < r.until then
      if coalesce(p ->> 'index', '') !~ '^[0-3]$'
         or (p ->> 'index')::int >= (select cardinality(options) from classplay.questions where room_id = r.id and turn = r.turn) then
        perform classplay.fail('คำตอบไม่ถูกต้อง');
      end if;
      started := r.until - make_interval(secs => r.seconds);
      insert into classplay.answers (room_id, turn, user_id, choice, ok, ms)
        select r.id, r.turn, me, (p ->> 'index')::smallint, q.key = (p ->> 'index')::smallint,
               greatest(0, extract(epoch from clock_timestamp() - started) * 1000)::integer
          from classplay.questions q where q.room_id = r.id and q.turn = r.turn
        on conflict do nothing;
      if found then
        update classplay.rooms set answered = answered + 1 where id = r.id returning * into r;
        -- บอกจำนวนคนตอบไม่ถี่กว่า 1.5 วินาทีต่อห้อง เพื่อประหยัดข้อความ Realtime
        if r.answered < r.players and (r.ticked is null or clock_timestamp() - r.ticked > interval '1500 milliseconds') then
          update classplay.rooms set ticked = clock_timestamp() where id = r.id returning * into r;
          perform classplay.send(r.id, 'tick', jsonb_build_object('turn', r.turn, 'answered', r.answered));
        end if;
      end if;
      if r.answered < r.players then
        return jsonb_build_object('slim', true, 'code', r.code, 'turn', r.turn, 'answered', r.answered,
          'pick', (select choice from classplay.answers where room_id = r.id and turn = r.turn and user_id = me));
      end if;
    end if;
  end if;

  r := classplay.advance(r);
  return classplay.view(r, me);
end $$;
revoke all on function public.classplay_raid(jsonb) from public, anon;
grant execute on function public.classplay_raid(jsonb) to authenticated;

-- ลบห้องหมดอายุ (คำถาม สมาชิก คำตอบ หายตามกัน) และบัญชีนิรนามของเกมนี้ที่ไม่ใช้เกิน 14 วัน
create function classplay.cleanup()
returns void language plpgsql security definer set search_path = '' as $$
declare
  guest uuid;
begin
  delete from classplay.rooms where expires_at <= now();
  delete from classplay.attempts where at < now() - interval '1 day';
  for guest in
    select u.id from auth.users u
     where u.is_anonymous and u.raw_user_meta_data ->> 'app' = 'classplay'
       and u.created_at < now() - interval '14 days'
       and not exists (select 1 from classplay.players p where p.user_id = u.id)
     limit 500
  loop
    begin
      delete from auth.users where id = guest and is_anonymous;
    exception when others then
      raise warning 'classplay cleanup: ลบบัญชีนิรนาม % ไม่ได้: %', guest, sqlerrm;
    end;
  end loop;
end $$;
revoke all on function classplay.cleanup() from public, anon, authenticated;
revoke all on function classplay.fail(text, integer), classplay.is_teacher(uuid), classplay.send(uuid, text, jsonb),
  classplay.tidy(text, integer), classplay.max_lives(classplay.rooms), classplay.outcome(classplay.rooms),
  classplay.deal(uuid, jsonb, integer), classplay.advance(classplay.rooms), classplay.announce(classplay.rooms),
  classplay.view(classplay.rooms, uuid) from public, anon, authenticated;
revoke all on function classplay.can_listen(text) from public, anon;

do $$
begin
  if to_regclass('realtime.messages') is not null then
    execute $p$
      create policy "classplay members listen" on realtime.messages for select to authenticated
      using (realtime.messages.extension = 'broadcast' and classplay.can_listen((select realtime.topic())))
    $p$;
  else
    raise warning 'ไม่พบ realtime.messages จึงยังไม่ได้สร้างสิทธิ์ช่อง Realtime';
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('classplay-cleanup', '*/15 * * * *', 'select classplay.cleanup()');
  else
    raise warning 'ไม่พบ pg_cron ห้องหมดอายุจะถูกลบเมื่อมีครูสร้างห้องใหม่เท่านั้น';
  end if;
end $$;

commit;
