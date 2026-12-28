-- ClassPlay: เก็บผลการเล่นของแต่ละห้องไว้ให้ครูดูย้อนหลังและทำคะแนน (ต่อจาก 0062)
--
-- ห้องเกมยังลบเองใน 2 ชั่วโมงเหมือนเดิม แต่ตอนจบเกม (หรือครูปิดห้องกลางเกม/ห้องหมดอายุหลังเล่นไปแล้วอย่างน้อย 1 ข้อ)
-- จะคัดลอกคะแนนมาเก็บที่ classplay.results และ classplay.scores จนกว่าครูจะลบเอง
-- เก็บเลขประจำตัว ชื่อเล่น และคะแนน ส่วนชื่อจริงกับห้องอ่านจากทะเบียนตอนเปิดดู
--
-- สิทธิ์: public.classplay_results ให้เฉพาะบัญชีครู และเห็นเฉพาะห้องที่ตนเองเปิด
-- ชื่อจริงแสดงเฉพาะนักเรียนที่ครูคนนั้นเพิ่มเองหรืออยู่ในห้องเรียนของตน (แบบเดียวกับ RLS ของ public.students)
-- เพิ่มอย่างเดียว ย้อนกลับ: supabase/checks/0063_rollback.sql (ผลที่เก็บไว้จะหายทั้งหมด)

begin;

create table classplay.results (
  id uuid primary key default gen_random_uuid(),
  host uuid not null references auth.users (id) on delete cascade,
  code text not null,
  title text not null,
  rounds smallint not null,
  turns smallint not null,
  outcome text not null check (outcome in ('won', 'lost', 'closed')),
  needed integer not null,
  total integer not null,
  review jsonb not null, -- [[โจทย์, คำตอบ, จำนวนคนตอบถูก], ...]
  played_at timestamptz not null default now()
);
create index results_host on classplay.results (host, played_at desc);

create table classplay.scores (
  result_id uuid not null references classplay.results (id) on delete cascade,
  seq integer not null,
  sid text,
  nick text not null,
  points integer not null,
  answered integer not null,
  ms bigint not null,
  primary key (result_id, seq)
);

alter table classplay.results enable row level security;
alter table classplay.scores enable row level security;
revoke all on classplay.results, classplay.scores from public, anon, authenticated;

create function classplay.keep_result()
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
    select kept, p.seq, p.sid, p.nick, p.points,
      (select count(*) from classplay.answers a where a.room_id = r.id and a.user_id = p.user_id and a.turn <= played), p.ms
    from classplay.players p where p.room_id = r.id;
  end if;
  return r;
end $$;
revoke all on function classplay.keep_result() from public, anon, authenticated;

create trigger keep_finished after update of phase on classplay.rooms
  for each row when (new.phase in ('won', 'lost') and old.phase not in ('won', 'lost'))
  execute function classplay.keep_result();
create trigger keep_closed before delete on classplay.rooms
  for each row when (old.phase in ('play', 'reveal'))
  execute function classplay.keep_result();

-- ทะเบียนเท่าที่ครูคนนี้มีสิทธิ์เห็น หนึ่งแถวต่อหนึ่งเลข
create function classplay.register(teacher uuid)
returns table (sid text, name text, room text, number integer)
language sql stable set search_path = '' as $$
  select distinct on (btrim(s.student_code)) btrim(s.student_code), btrim(s.first_name || ' ' || s.last_name), c.name, s.number
    from public.students s
    left join (public.classroom_students cs join public.classrooms c on c.id = cs.classroom_id and c.teacher_id = teacher)
      on cs.student_id = s.id
   where btrim(coalesce(s.student_code, '')) <> '' and (c.id is not null or s.created_by = teacher)
   order by btrim(s.student_code), c.id is null, c.is_active desc nulls last, s.status, cs.joined_at desc nulls last
$$;
revoke all on function classplay.register(uuid) from public, anon, authenticated;

create function public.classplay_results(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  op text := p ->> 'op';
  r classplay.results;
begin
  if me is null or not classplay.is_teacher(me) then perform classplay.fail('เฉพาะบัญชีครูเท่านั้น', 403); end if;
  if op = 'list' then
    return jsonb_build_object('results', coalesce((
      with register as materialized (select * from classplay.register(me)),
      recent as (select * from classplay.results x where x.host = me order by x.played_at desc limit 200)
      select jsonb_agg(jsonb_build_object('id', x.id, 'code', x.code, 'title', x.title, 'turns', x.turns, 'outcome', x.outcome,
        'played', floor(extract(epoch from x.played_at) * 1000), 'count', s.n, 'average', s.average, 'rooms', s.rooms) order by x.played_at desc)
      from recent x
      cross join lateral (select count(*) n, round(avg(y.points), 2) average, array_agg(distinct g.room) filter (where g.room is not null) rooms
        from classplay.scores y left join register g on g.sid = y.sid where y.result_id = x.id) s), '[]'::jsonb));
  end if;
  if coalesce(p ->> 'id', '') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then perform classplay.fail('ไม่พบผลการเล่นนี้', 404); end if;
  select * into r from classplay.results where id = (p ->> 'id')::uuid and host = me;
  if r.id is null then perform classplay.fail('ไม่พบผลการเล่นนี้', 404); end if;
  if op = 'delete' then
    delete from classplay.results where id = r.id;
    return jsonb_build_object('deleted', true);
  elsif op = 'get' then
    return jsonb_build_object('id', r.id, 'code', r.code, 'title', r.title, 'rounds', r.rounds, 'turns', r.turns, 'outcome', r.outcome,
      'needed', r.needed, 'total', r.total, 'review', r.review, 'played', floor(extract(epoch from r.played_at) * 1000),
      'players', (with register as materialized (select * from classplay.register(me))
        select jsonb_agg(jsonb_build_object('sid', s.sid, 'nick', s.nick, 'name', g.name, 'room', g.room, 'number', g.number,
          'points', s.points, 'answered', s.answered, 'ms', s.ms) order by g.room nulls last, g.number nulls last, s.sid, s.seq)
        from classplay.scores s left join register g on g.sid = s.sid where s.result_id = r.id));
  end if;
  perform classplay.fail('ไม่รู้จักคำสั่งนี้');
end $$;
revoke all on function public.classplay_results(jsonb) from public, anon;
grant execute on function public.classplay_results(jsonb) to authenticated;

commit;
