-- 0060 — LINE student bridge (ผู้ช่วยนักเรียนผ่าน LINE OA)
--
-- NOT applied to Production. Run only with the owner's approval, after 0001–0059.
-- Checks: supabase/checks/0060_precheck.sql / 0060_postcheck.sql. Undo: 0060_rollback.sql.
--
-- WHAT IT IS
--   A student adds the ClassN LINE OA, types their student code ONCE, and their LINE user id is
--   linked to that `students` row. Later messages are recognised by the LINE user id alone.
--   The `line-webhook` Edge Function (server side, service role) calls the functions below with the
--   LINE user id it took from a signature-verified LINE event; the student is ALWAYS looked up from
--   the link on the server — no function here accepts a student id from a LINE message.
--
-- WHY A NEW LINK TABLE (and not students.linked_profile_id of 0008)
--   0008 links a Supabase Auth *account* to a student, after a teacher approves it. A LINE user has no
--   Auth account, and the owner asked for code-only linking without approval or OTP. So the LINE link
--   is its own row (line_student_links); 0008 and the web Student Portal are not touched.
--
-- WHAT STUDENTS CAN READ THROUGH IT (the same rules as the web Student Portal)
--   * assignments of classrooms the student is currently enrolled in, not archived (0014 policy)
--   * their own assignment_submissions (status, score)                                    (0014)
--   * their own LIVE published exam snapshots (exam_score_publication_items, ended_at null) (0056)
--   * published course announcements of their subjects/classrooms                        (0043)
--   sgs_scores is NOT read: students have no access to the gradebook (0056: "still not on
--   sgs_scores"); exam scores reach students only through publication. Nothing unpublished is read.
--
-- SCORE NOTIFICATIONS
--   An AFTER INSERT trigger on exam_score_publication_items queues one LINE notice per live snapshot,
--   only when the teacher ticked "notify" for that publication and the student has an active LINE
--   link. It never blocks or fails a publication (any error is turned into a warning). The `line-notify`
--   Edge Function claims queued notices, re-checks that the snapshot is still live (a revoked or
--   superseded score is cancelled, never sent), pushes the message and records the result with retry.
--
-- RISK THE OWNER ACCEPTED (see docs/line-student-bot/SECURITY.md)
--   Linking with the student code alone means anyone who knows a student's code can link first.
--   Mitigations here: a code that matches 0 or >1 students, or a student already linked to another
--   LINE account, all get the same answer; failed attempts are rate limited per LINE user and
--   globally; a student or teacher can unlink, and a teacher can see who is linked.
--
-- What it does NOT change: any existing table, column, policy or function. Additive only.

begin;

do $$
begin
  if to_regclass('public.students') is null or to_regclass('public.classroom_students') is null then
    raise exception '0060 needs 0001 (students) — nothing was changed';
  end if;
  if to_regclass('public.assignment_submissions') is null then
    raise exception '0060 needs 0006 (assignments) — nothing was changed';
  end if;
  if to_regclass('public.course_announcements') is null then
    raise exception '0060 needs 0043 (course_announcements) — nothing was changed';
  end if;
  if to_regclass('public.exam_score_publication_items') is null or to_regclass('public.exam_score_publications') is null then
    raise exception '0060 needs 0056 (exam score publication) — nothing was changed';
  end if;
  if to_regclass('public.line_student_links') is not null then
    raise exception '0060 is already applied (line_student_links exists) — nothing was changed';
  end if;
end $$;

-- ==================================================
-- Tables (no client access at all: RLS on, no policies, no grants to anon/authenticated)
-- ==================================================

create table public.line_student_links (
  id uuid primary key default gen_random_uuid(),
  line_user_id text not null check (line_user_id ~ '^U[0-9a-f]{32}$'),
  student_id uuid not null references public.students (id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'unlinked')),
  linked_at timestamptz not null default now(),
  unlinked_at timestamptz,
  unlink_reason text check (unlink_reason is null or unlink_reason in ('unfollow', 'student_request', 'teacher')),
  unlinked_by uuid references public.profiles (id) on delete set null,
  check ((status = 'active') = (unlinked_at is null))
);
-- one LINE account = one student, one student = one LINE account (while active)
create unique index line_student_links_active_line_uidx on public.line_student_links (line_user_id) where status = 'active';
create unique index line_student_links_active_student_uidx on public.line_student_links (student_id) where status = 'active';

-- failed/successful link attempts, for rate limiting. Never the typed code.
create table public.line_link_attempts (
  id bigint generated always as identity primary key,
  line_user_id text not null,
  ok boolean not null,
  attempted_at timestamptz not null default now()
);
create index line_link_attempts_user_idx on public.line_link_attempts (line_user_id, attempted_at desc);
create index line_link_attempts_time_idx on public.line_link_attempts (attempted_at desc) where not ok;

-- webhook events already handled (LINE may redeliver the same event)
create table public.line_webhook_events (
  webhook_event_id text primary key check (char_length(webhook_event_id) between 1 and 100),
  event_type text not null check (char_length(event_type) <= 40),
  received_at timestamptz not null default now()
);

-- audit: what happened, for whom (hashed LINE id, student id), never message text or codes
create table public.line_bridge_audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  event text not null check (event in ('link', 'link_failed', 'unlink', 'read', 'notify_sent', 'notify_failed', 'notify_cancelled', 'notify_skipped')),
  line_user_hash text check (line_user_hash is null or line_user_hash ~ '^[0-9a-f]{64}$'),
  student_id uuid references public.students (id) on delete set null,
  code text check (code is null or char_length(code) <= 40)
);
create index line_bridge_audit_at_idx on public.line_bridge_audit (at desc);

-- LINE notices to send (outbox) + their delivery status
create table public.line_outbox (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('exam_score')),
  dedupe_key text not null unique check (char_length(dedupe_key) <= 200),
  student_id uuid not null references public.students (id) on delete cascade,
  publication_item_id uuid references public.exam_score_publication_items (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'cancelled', 'skipped')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 80),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  finished_at timestamptz
);
create index line_outbox_due_idx on public.line_outbox (next_attempt_at) where status in ('pending', 'sending');

alter table public.line_student_links enable row level security;
alter table public.line_link_attempts enable row level security;
alter table public.line_webhook_events enable row level security;
alter table public.line_bridge_audit enable row level security;
alter table public.line_outbox enable row level security;
revoke all on public.line_student_links, public.line_link_attempts, public.line_webhook_events, public.line_bridge_audit, public.line_outbox from public, anon, authenticated;

-- ==================================================
-- Helpers (internal)
-- ==================================================

create function public.line_hash(p_text text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$ select encode(sha256(convert_to(coalesce(p_text, ''), 'UTF8')), 'hex') $$;

create function public.line_valid_user_id(p_line_user_id text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$ select coalesce(p_line_user_id ~ '^U[0-9a-f]{32}$', false) $$;

-- the student linked to this LINE user id, or null
create function public.line_student_for(p_line_user_id text)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select l.student_id from public.line_student_links l
   where l.line_user_id = p_line_user_id and l.status = 'active'
$$;

-- ==================================================
-- Webhook: event de-duplication
-- ==================================================

-- true = first time this event id is seen (handle it); false = already handled (ignore)
create function public.line_record_event(p_event_id text, p_event_type text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_new boolean;
begin
  if p_event_id is null or char_length(p_event_id) not between 1 and 100 then
    raise exception 'invalid event id' using errcode = '22023';
  end if;
  insert into public.line_webhook_events (webhook_event_id, event_type)
  values (p_event_id, left(coalesce(p_event_type, 'unknown'), 40))
  on conflict (webhook_event_id) do nothing;
  v_new := found;
  -- keep the table small: LINE redelivers for a limited time only
  if v_new and random() < 0.01 then
    delete from public.line_webhook_events where received_at < now() - interval '7 days';
    delete from public.line_link_attempts where attempted_at < now() - interval '2 days';
  end if;
  return v_new;
end;
$$;

-- ==================================================
-- Linking
-- ==================================================

-- Outcomes: linked | already_linked | invalid | locked | busy
--   invalid is the ONLY answer for: unknown code, code shared by several students, student already
--   linked to another LINE account, malformed code. The caller cannot tell them apart.
create function public.line_link_student(p_line_user_id text, p_student_code text)
returns table (outcome text, first_name text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_code text := regexp_replace(coalesce(p_student_code, ''), '\s', '', 'g');
  v_hash text := public.line_hash(p_line_user_id);
  v_student uuid;
  v_name text;
  v_matches integer;
  v_reason text;
begin
  if not public.line_valid_user_id(p_line_user_id) then
    raise exception 'invalid LINE user id' using errcode = '22023';
  end if;

  -- already linked: nothing to check, nothing counted
  select l.student_id, s.first_name into v_student, v_name
    from public.line_student_links l join public.students s on s.id = l.student_id
   where l.line_user_id = p_line_user_id and l.status = 'active';
  if v_student is not null then
    return query select 'already_linked'::text, v_name;
    return;
  end if;

  -- rate limits (failed attempts only): 5 per LINE user per 15 minutes, 100 across all users per 10 minutes
  if (select count(*) from public.line_link_attempts a
       where a.line_user_id = p_line_user_id and not a.ok and a.attempted_at > now() - interval '15 minutes') >= 5 then
    insert into public.line_bridge_audit (event, line_user_hash, code) values ('link_failed', v_hash, 'locked');
    return query select 'locked'::text, null::text;
    return;
  end if;
  if (select count(*) from public.line_link_attempts a
       where not a.ok and a.attempted_at > now() - interval '10 minutes') >= 100 then
    insert into public.line_bridge_audit (event, line_user_hash, code) values ('link_failed', v_hash, 'busy');
    return query select 'busy'::text, null::text;
    return;
  end if;

  if v_code !~ '^[A-Za-z0-9-]{1,32}$' then
    v_reason := 'malformed';
  else
    select count(*) into v_matches from public.students s where s.student_code = v_code;
    if v_matches = 0 then
      v_reason := 'not_found';
    elsif v_matches > 1 then
      v_reason := 'ambiguous';
    else
      select s.id, s.first_name into v_student, v_name from public.students s where s.student_code = v_code;
      if exists (select 1 from public.line_student_links l where l.student_id = v_student and l.status = 'active') then
        v_reason := 'taken';
        v_student := null;
      end if;
    end if;
  end if;

  if v_reason is null then
    begin
      insert into public.line_student_links (line_user_id, student_id) values (p_line_user_id, v_student);
    exception when unique_violation then
      v_reason := 'taken';  -- lost a race with another LINE account
    end;
  end if;

  insert into public.line_link_attempts (line_user_id, ok) values (p_line_user_id, v_reason is null);
  if v_reason is null then
    insert into public.line_bridge_audit (event, line_user_hash, student_id) values ('link', v_hash, v_student);
    return query select 'linked'::text, v_name;
  else
    insert into public.line_bridge_audit (event, line_user_hash, code) values ('link_failed', v_hash, v_reason);
    return query select 'invalid'::text, null::text;
  end if;
end;
$$;

-- student unlinks from LINE (command "ยกเลิกการเชื่อมต่อ") or blocks the OA (unfollow)
create function public.line_unlink(p_line_user_id text, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_student uuid;
begin
  if p_reason not in ('unfollow', 'student_request') then
    raise exception 'invalid reason' using errcode = '22023';
  end if;
  update public.line_student_links
     set status = 'unlinked', unlinked_at = now(), unlink_reason = p_reason
   where line_user_id = p_line_user_id and status = 'active'
  returning student_id into v_student;
  if v_student is null then
    return false;
  end if;
  insert into public.line_bridge_audit (event, line_user_hash, student_id, code) values ('unlink', public.line_hash(p_line_user_id), v_student, p_reason);
  return true;
end;
$$;

-- ==================================================
-- Reads for the linked student (all keyed by the LINE user id → link → student)
-- ==================================================

create function public.line_me(p_line_user_id text)
returns table (student_id uuid, first_name text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.id, s.first_name from public.students s
   where s.id = public.line_student_for(p_line_user_id)
$$;

-- every non-archived assignment of the student's current classrooms, with the student's own submission
create function public.line_my_assignments(p_line_user_id text)
returns table (
  assignment_id uuid, title text, subject_name text, classroom_name text,
  due_date date, max_score numeric, status text, score numeric, reviewed_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with me as (select public.line_student_for(p_line_user_id) as sid)
  select a.id, a.title, coalesce(sj.name, '-'), coalesce(c.name, '-'),
         a.due_date, a.max_score, coalesce(sub.status, 'not_submitted'), sub.score, sub.reviewed_at
    from me
    join public.classroom_students cs on cs.student_id = me.sid
    join public.assignments a on a.classroom_id = cs.classroom_id and a.is_archived = false
    left join public.subjects sj on sj.id = a.subject_id
    left join public.classrooms c on c.id = a.classroom_id
    left join public.assignment_submissions sub on sub.assignment_id = a.id and sub.student_id = me.sid
   where me.sid is not null
   order by a.due_date nulls last, a.title
$$;

-- the student's LIVE published exam results only (same rows as my_exam_results of 0056)
create function public.line_my_exam_results(p_line_user_id text)
returns table (
  exam_id uuid, title text, exam_type text, exam_date date, subject_name text,
  score numeric, max_score numeric, version integer, published_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select it.exam_id, x.title, x.exam_type, x.exam_date, sj.name, it.score, it.max_score, it.version, it.published_at
    from public.exam_score_publication_items it
    join public.exam_sessions x on x.id = it.exam_id
    join public.subjects sj on sj.id = x.subject_id
   where it.student_id = public.line_student_for(p_line_user_id)
     and it.ended_at is null
   order by it.published_at desc, it.exam_id
$$;

-- published announcements the student can read on the web (0043 student policy), newest first
create function public.line_my_announcements(p_line_user_id text, p_limit integer default 5)
returns table (title text, body text, subject_name text, published_at timestamptz, pinned boolean)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with me as (select public.line_student_for(p_line_user_id) as sid),
  my_rooms as (select cs.classroom_id from me join public.classroom_students cs on cs.student_id = me.sid),
  my_subjects as (select distinct sc.subject_id from public.subject_classrooms sc where sc.classroom_id in (select classroom_id from my_rooms))
  select an.title, an.body, sj.name, an.published_at, an.pinned
    from public.course_announcements an
    join public.subjects sj on sj.id = an.subject_id
   where an.status = 'published'
     and (
       (an.classroom_id is null and an.subject_id in (select subject_id from my_subjects))
       or (an.classroom_id in (select classroom_id from my_rooms)
           and exists (select 1 from public.subject_classrooms sc where sc.subject_id = an.subject_id and sc.classroom_id = an.classroom_id))
     )
   order by an.pinned desc, an.published_at desc nulls last
   limit greatest(1, least(coalesce(p_limit, 5), 20))
$$;

-- one audit row per data read (what kind, which student), never the content
create function public.line_audit_read(p_line_user_id text, p_what text)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into public.line_bridge_audit (event, line_user_hash, student_id, code)
  select 'read', public.line_hash(p_line_user_id), public.line_student_for(p_line_user_id), left(p_what, 40)
   where public.line_student_for(p_line_user_id) is not null
$$;

-- ==================================================
-- Score notices: queued at publication time, sent by line-notify
-- ==================================================

create function public.line_queue_exam_score_notice()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- never let LINE affect publishing: any problem here becomes a warning
  begin
    if new.ended_at is null
       and exists (select 1 from public.exam_score_publications p where p.id = new.publication_id and p.notify)
       and exists (select 1 from public.line_student_links l where l.student_id = new.student_id and l.status = 'active') then
      insert into public.line_outbox (kind, dedupe_key, student_id, publication_item_id)
      values ('exam_score', 'exam:' || new.exam_id || ':' || new.student_id || ':v' || new.version, new.student_id, new.id)
      on conflict (dedupe_key) do nothing;
    end if;
  exception when others then
    raise warning 'line notice not queued (%): publication continues', sqlstate;
  end;
  return new;
end;
$$;

create trigger line_queue_exam_score_notice
  after insert on public.exam_score_publication_items
  for each row execute function public.line_queue_exam_score_notice();

-- Claims due notices for sending. A notice whose score is no longer live (revoked or replaced by a
-- newer version) is cancelled; one whose student is no longer linked is skipped. Only live, published
-- snapshots are returned, with the LINE user id the message goes to.
create function public.line_outbox_claim(p_limit integer default 20)
returns table (
  outbox_id uuid, line_user_id text, attempt integer,
  title text, subject_name text, score numeric, max_score numeric, version integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r record;
  v_line text;
  v_live boolean;
begin
  for r in
    select o.* from public.line_outbox o
     where o.status in ('pending', 'sending')
       and o.next_attempt_at <= now()
       and (o.locked_until is null or o.locked_until < now())
     order by o.next_attempt_at
     limit greatest(1, least(coalesce(p_limit, 20), 100))
     for update skip locked
  loop
    select l.line_user_id into v_line from public.line_student_links l where l.student_id = r.student_id and l.status = 'active';
    select (it.ended_at is null) into v_live from public.exam_score_publication_items it where it.id = r.publication_item_id;
    if not coalesce(v_live, false) then
      update public.line_outbox set status = 'cancelled', finished_at = now(), locked_until = null where id = r.id;
      insert into public.line_bridge_audit (event, student_id, code) values ('notify_cancelled', r.student_id, 'not_live');
    elsif v_line is null then
      update public.line_outbox set status = 'skipped', finished_at = now(), locked_until = null where id = r.id;
      insert into public.line_bridge_audit (event, student_id, code) values ('notify_skipped', r.student_id, 'not_linked');
    else
      update public.line_outbox set status = 'sending', attempts = attempts + 1, locked_until = now() + interval '2 minutes' where id = r.id;
      return query
        select r.id, v_line, r.attempts + 1, x.title, sj.name, it.score, it.max_score, it.version
          from public.exam_score_publication_items it
          join public.exam_sessions x on x.id = it.exam_id
          join public.subjects sj on sj.id = x.subject_id
         where it.id = r.publication_item_id;
    end if;
  end loop;
end;
$$;

-- Records a send result. Retryable failures wait 1, 5, 15, 60 minutes; after 5 attempts → failed.
create function public.line_outbox_result(p_outbox_id uuid, p_ok boolean, p_error text default null, p_retryable boolean default true)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r public.line_outbox;
  v_status text;
begin
  select * into r from public.line_outbox where id = p_outbox_id for update;
  if r.id is null or r.status <> 'sending' then
    return coalesce(r.status, 'unknown');
  end if;
  if p_ok then
    v_status := 'sent';
    update public.line_outbox set status = 'sent', sent_at = now(), finished_at = now(), locked_until = null, last_error = null where id = r.id;
    insert into public.line_bridge_audit (event, student_id) values ('notify_sent', r.student_id);
  elsif p_retryable and r.attempts < 5 then
    v_status := 'pending';
    update public.line_outbox
       set status = 'pending', locked_until = null, last_error = left(p_error, 80),
           next_attempt_at = now() + (array[interval '1 minute', interval '5 minutes', interval '15 minutes', interval '60 minutes'])[least(r.attempts, 4)]
     where id = r.id;
  else
    v_status := 'failed';
    update public.line_outbox set status = 'failed', finished_at = now(), locked_until = null, last_error = left(p_error, 80) where id = r.id;
    insert into public.line_bridge_audit (event, student_id, code) values ('notify_failed', r.student_id, left(p_error, 40));
  end if;
  return v_status;
end;
$$;

-- ==================================================
-- Teachers (web): who is linked, and unlinking (to let a student re-link another LINE account)
-- ==================================================

create function public.line_teacher_teaches_student(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.classroom_students cs join public.classrooms c on c.id = cs.classroom_id
     where cs.student_id = p_student_id and c.teacher_id = auth.uid()
  )
$$;

create function public.line_link_status_for_classroom(p_classroom_id uuid)
returns table (student_id uuid, linked boolean, linked_at timestamptz)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.classrooms c where c.id = p_classroom_id and c.teacher_id = auth.uid()) then
    raise exception 'ไม่พบห้องเรียนนี้ หรือคุณไม่มีสิทธิ์เข้าถึง' using errcode = '42501';
  end if;
  return query
    select cs.student_id, l.id is not null, l.linked_at
      from public.classroom_students cs
      left join public.line_student_links l on l.student_id = cs.student_id and l.status = 'active'
     where cs.classroom_id = p_classroom_id;
end;
$$;

create function public.line_teacher_unlink_student(p_student_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_line text;
begin
  if auth.uid() is null or not public.line_teacher_teaches_student(p_student_id) then
    raise exception 'ไม่พบนักเรียนนี้ หรือคุณไม่มีสิทธิ์' using errcode = '42501';
  end if;
  update public.line_student_links
     set status = 'unlinked', unlinked_at = now(), unlink_reason = 'teacher', unlinked_by = auth.uid()
   where student_id = p_student_id and status = 'active'
  returning line_user_id into v_line;
  if v_line is null then
    return false;
  end if;
  insert into public.line_bridge_audit (event, line_user_hash, student_id, code) values ('unlink', public.line_hash(v_line), p_student_id, 'teacher');
  return true;
end;
$$;

-- ==================================================
-- Who may call what
--   service_role only: everything the Edge Functions use (they hold the LINE-verified user id)
--   authenticated (teachers): the two teacher functions, which check ownership themselves
-- ==================================================

revoke all on function public.line_hash(text) from public, anon, authenticated;
revoke all on function public.line_valid_user_id(text) from public, anon, authenticated;
revoke all on function public.line_student_for(text) from public, anon, authenticated;
revoke all on function public.line_record_event(text, text) from public, anon, authenticated;
revoke all on function public.line_link_student(text, text) from public, anon, authenticated;
revoke all on function public.line_unlink(text, text) from public, anon, authenticated;
revoke all on function public.line_me(text) from public, anon, authenticated;
revoke all on function public.line_my_assignments(text) from public, anon, authenticated;
revoke all on function public.line_my_exam_results(text) from public, anon, authenticated;
revoke all on function public.line_my_announcements(text, integer) from public, anon, authenticated;
revoke all on function public.line_audit_read(text, text) from public, anon, authenticated;
revoke all on function public.line_queue_exam_score_notice() from public, anon, authenticated;
revoke all on function public.line_outbox_claim(integer) from public, anon, authenticated;
revoke all on function public.line_outbox_result(uuid, boolean, text, boolean) from public, anon, authenticated;
revoke all on function public.line_teacher_teaches_student(uuid) from public, anon;
revoke all on function public.line_link_status_for_classroom(uuid) from public, anon;
revoke all on function public.line_teacher_unlink_student(uuid) from public, anon;

grant execute on function public.line_record_event(text, text) to service_role;
grant execute on function public.line_link_student(text, text) to service_role;
grant execute on function public.line_unlink(text, text) to service_role;
grant execute on function public.line_me(text) to service_role;
grant execute on function public.line_my_assignments(text) to service_role;
grant execute on function public.line_my_exam_results(text) to service_role;
grant execute on function public.line_my_announcements(text, integer) to service_role;
grant execute on function public.line_audit_read(text, text) to service_role;
grant execute on function public.line_outbox_claim(integer) to service_role;
grant execute on function public.line_outbox_result(uuid, boolean, text, boolean) to service_role;
grant execute on function public.line_teacher_teaches_student(uuid) to authenticated;
grant execute on function public.line_link_status_for_classroom(uuid) to authenticated;
grant execute on function public.line_teacher_unlink_student(uuid) to authenticated;

commit;
