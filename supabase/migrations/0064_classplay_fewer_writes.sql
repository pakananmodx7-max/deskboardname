-- ClassPlay: ลดการเขียนฐานข้อมูลระหว่างเล่น และล้างข้อมูลชั่วคราวเร็วขึ้น (ต่อจาก 0063)
--
-- เดิมหนึ่งคำตอบเขียน 2-3 แถว (คำตอบ, ตัวนับในห้อง, คะแนนผู้เล่น) ตอนนี้เขียนแถวคำตอบแถวเดียว
-- คะแนนและจำนวนคนตอบคำนวณจากคำตอบเมื่อต้องใช้ (classplay.tally) จึงไม่มีตัวเลขสองชุดให้ขัดกัน
-- คอลัมน์ players.points และ players.ms ไม่ใช้แล้ว คงไว้เพื่อให้ย้อนกลับได้
--
-- ล้าง: บัญชีนิรนามที่ไม่ได้ใช้เกิน 3 วัน (เดิม 14 วัน) ประวัติงานตั้งเวลาเกิน 3 วัน และตรวจทุกชั่วโมง (เดิมทุก 15 นาที)
-- ห้องหมดอายุยังเข้าไม่ได้ทันทีที่ครบ 2 ชั่วโมงเหมือนเดิม
-- ไม่แตะผลการเล่นที่ครูเก็บไว้ทำคะแนน (classplay.results, classplay.scores) กติกาเกมและสิทธิ์ไม่เปลี่ยน
-- ย้อนกลับ: supabase/checks/0064_rollback.sql

begin;

create function classplay.tally(room uuid, upto integer)
returns table (user_id uuid, points integer, ms bigint)
language sql stable set search_path = '' as $$
  select a.user_id, count(*)::integer, sum(a.ms)::bigint
    from classplay.answers a where a.room_id = room and a.turn <= upto and a.ok group by a.user_id
$$;
revoke all on function classplay.tally(uuid, integer) from public, anon, authenticated;

-- ดัชนีนี้ไม่จำเป็น: primary key ขึ้นต้นด้วย room_id อยู่แล้ว
drop index classplay.answers_player;
-- เว้นที่ในหน้าข้อมูลให้แก้แถวห้องได้โดยไม่ต้องเขียนดัชนีใหม่
alter table classplay.rooms set (fillfactor = 50);

create or replace function classplay.advance(r classplay.rooms)
returns classplay.rooms language plpgsql set search_path = '' as $$
declare
  q classplay.questions;
  clock timestamptz := clock_timestamp();
  next_phase text;
  v_answered integer;
  v_hits integer;
begin
  if r.phase = 'play' and (clock >= r.until or r.answered >= r.players) then
    select * into q from classplay.questions where room_id = r.id and turn = r.turn;
    select count(*), count(*) filter (where a.ok) into v_answered, v_hits
      from classplay.answers a where a.room_id = r.id and a.turn = r.turn;
    update classplay.rooms x set answered = v_answered, hits = v_hits, total = x.total + v_hits,
        phase = 'reveal', until = clock + interval '5500 milliseconds', rev = x.rev + 1
      where x.id = r.id returning * into r;
    perform classplay.send(r.id, 'reveal', jsonb_build_object(
      'rev', r.rev, 'phase', r.phase, 'turn', r.turn, 'remaining', 5500, 'key', q.key,
      'last', jsonb_build_object('hits', r.hits, 'miss', r.players - r.hits, 'answered', r.answered),
      'answered', r.answered, 'total', r.total, 'count', r.players,
      'hp', greatest(0, r.needed - r.total),
      'lives', greatest(0, classplay.max_lives(r) - r.turn * r.players + r.total),
      'outcome', classplay.outcome(r),
      'points', (select jsonb_agg(coalesce(t.points, 0) order by p.seq) from classplay.players p
        left join classplay.tally(r.id, r.turn) t on t.user_id = p.user_id where p.room_id = r.id)));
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

create or replace function classplay.view(r classplay.rooms, me uuid)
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
        'answered', a.user_id is not null, 'points', coalesce(t.points, 0),
        'ms', case when r.phase in ('won', 'lost') then coalesce(t.ms, 0) end) order by p.seq)
      from classplay.players p
      left join classplay.answers a on a.room_id = p.room_id and a.user_id = p.user_id and a.turn = r.turn
      left join classplay.tally(r.id, resolved) t on t.user_id = p.user_id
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

create or replace function classplay.command(p jsonb)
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

  -- จำนวนคนตอบนับจากคำตอบจริง ไม่บันทึกซ้ำที่แถวห้องทุกครั้ง
  -- คำสั่ง state ไม่ได้ล็อกห้อง จึงไม่ให้นับถึงครบคน ผู้ส่งคำตอบคนสุดท้าย (ที่ล็อกแล้ว) เป็นผู้สรุปรอบ
  if r.phase = 'play' then
    select count(*) into n from classplay.answers where room_id = r.id and turn = r.turn;
    r.answered := least(n, r.players - 1);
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
        r.answered := n + 1;
        -- บอกจำนวนคนตอบไม่ถี่กว่า 3 วินาทีต่อห้อง เพื่อประหยัดการเขียนและข้อความ Realtime
        if r.answered < r.players and (r.ticked is null or clock_timestamp() - r.ticked > interval '3 seconds') then
          update classplay.rooms set ticked = clock_timestamp(), answered = r.answered where id = r.id returning * into r;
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
revoke all on function classplay.command(jsonb) from public, anon, authenticated;

create or replace function classplay.keep_result()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r classplay.rooms := case when tg_op = 'DELETE' then old else new end;
  played integer := r.turn - (r.phase = 'play')::integer;
  kept uuid;
begin
  -- ลบบัญชีครูจะลบห้องตามไปด้วย กรณีนั้นไม่ต้องเก็บ
  if played >= 1 and exists (select 1 from auth.users u where u.id = r.host) then
    insert into classplay.results (host, code, title, rounds, turns, outcome, needed, total, review)
    values (r.host, r.code, r.title, r.rounds, played,
      case when r.phase in ('won', 'lost') then r.phase else 'closed' end, r.needed, r.total,
      (select jsonb_agg(jsonb_build_array(q.question, q.options[q.key + 1],
          (select count(*) from classplay.answers a where a.room_id = r.id and a.turn = q.turn and a.ok)) order by q.turn)
        from classplay.questions q where q.room_id = r.id and q.turn <= played))
    returning id into kept;
    insert into classplay.scores (result_id, seq, sid, nick, points, answered, ms)
    select kept, p.seq, p.sid, p.nick, coalesce(t.points, 0),
      (select count(*) from classplay.answers a where a.room_id = r.id and a.user_id = p.user_id and a.turn <= played), coalesce(t.ms, 0)
    from classplay.players p left join classplay.tally(r.id, played) t on t.user_id = p.user_id where p.room_id = r.id;
  end if;
  return r;
end $$;

create or replace function classplay.cleanup()
returns void language plpgsql security definer set search_path = '' as $$
declare
  guest uuid;
begin
  delete from classplay.rooms where expires_at <= now();
  delete from classplay.attempts where at < now() - interval '1 day';
  for guest in
    select u.id from auth.users u
     where u.is_anonymous and u.raw_user_meta_data ->> 'app' = 'classplay'
       and u.created_at < now() - interval '3 days'
       and not exists (select 1 from auth.sessions s where s.user_id = u.id
         and greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'utc') > now() - interval '3 days')
       and not exists (select 1 from classplay.players p where p.user_id = u.id)
     limit 500
  loop
    begin
      delete from auth.users where id = guest and is_anonymous;
    exception when others then
      raise warning 'classplay cleanup: ลบบัญชีนิรนาม % ไม่ได้: %', guest, sqlerrm;
    end;
  end loop;
  -- pg_cron จดประวัติทุกครั้งที่ทำงานและไม่ลบเอง เก็บเฉพาะของงานนี้ไว้ 3 วัน
  if to_regclass('cron.job_run_details') is not null then
    execute $q$delete from cron.job_run_details d using cron.job j
      where j.jobid = d.jobid and j.jobname = 'classplay-cleanup' and d.end_time < now() - interval '3 days'$q$;
  end if;
end $$;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('classplay-cleanup', '7 * * * *', 'select classplay.cleanup()');
  end if;
end $$;

commit;
