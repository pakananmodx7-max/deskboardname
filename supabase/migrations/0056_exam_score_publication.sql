-- Smart Exam Studio — Phase 11.10: score publication control (the only way students see exam scores).
--
-- NOT applied to Production. Run only with the owner's approval. Requires 0047 (exams), 0054 (score
-- centre), 0055 (saving to the gradebook), the gradebook of 0023–0027 and the notifications of 0029
-- (with 0044/0045). It stops with a clear message if one is missing.
--
-- ADDITIVE: four new tables and new functions. The notifications CHECK constraints are rebuilt from
-- the values they hold today plus one new notification type ('exam_scores_published') and one entity
-- type ('exam_session'); nothing else of an existing table, policy or function changes. sgs_scores,
-- assignment_submissions and the accumulated-score formula are not touched. Re-runnable.
--
-- Design: a published score is a SNAPSHOT
--   * Confirming a total (11.8) and saving it to the gradebook (11.9) never publish anything.
--   * Only publish_exam_scores(), called after the teacher confirmed in a dialog, copies the confirmed
--     total of each chosen student into exam_score_publication_items (a snapshot: score, maximum,
--     the score-centre fingerprint, the gradebook cell it came from, who, when, version). A student
--     must be READY_TO_PUBLISH: reviewed in the score centre AND saved to the room's gradebook column
--     with the same value AND enrolled in that room AND the room's column still valid.
--   * Students read only their own live snapshot through my_exam_results(), which finds the student
--     from the session (auth.uid() -> students.linked_profile_id). It takes no student id, so a
--     client cannot ask for somebody else. There is NO student policy on any table: not on the new
--     tables and still not on sgs_scores.
--   * A snapshot is never edited. A teacher who corrects a score publishes a new version (the old
--     snapshot is ended as "superseded"); a teacher who withdraws a score revokes it (ended as
--     "revoked", with a reason). Editing sgs_scores after publishing changes nothing students see.
--   * Each publication is one transaction: everything is checked first, and any failure leaves
--     nothing published and nothing queued. The same request key never publishes twice.
--   * Notices go through an outbox written in that same transaction; deliver_exam_score_notices()
--     turns pending rows into notifications afterwards (one per student and publication, deduplicated,
--     failures kept for a retry). A revoked score cancels its pending notices. The notice says only
--     "ครูเผยแพร่ผลสอบแล้ว สามารถเข้าดูคะแนนได้ในระบบ" and the exam's title: never a score and never
--     another student.
--   * Every publish, republish and revoke is kept in an append-only history (before, after, maximum,
--     who, when, reason, version).
--
-- What it does NOT do
--   * Nothing is published automatically: not by confirming, not by saving to the gradebook, not by
--     opening a page. Blank, incomplete, absent or make-up students are never published (never as 0).
--   * The student's "คะแนนสะสม" is unchanged (it is built from assignment_submissions only); exam
--     results are shown as their own list.

begin;

do $$
begin
  if to_regclass('public.exam_sessions') is null or to_regprocedure('public.owns_exam_session(uuid)') is null then
    raise exception '0056 needs 0047_smart_exam_studio.sql — run it first';
  end if;
  if to_regprocedure('public.exam_score_rows(uuid)') is null or to_regprocedure('public.exam_score_owner_check(uuid,boolean)') is null then
    raise exception '0056 needs 0054_exam_score_center.sql — run it first';
  end if;
  if to_regclass('public.exam_gradebook_items') is null or to_regprocedure('public.exam_gradebook_column_problems(uuid,uuid,uuid)') is null then
    raise exception '0056 needs 0055_exam_gradebook_sync.sql — run it first';
  end if;
  if to_regclass('public.notifications') is null
     or not exists (select 1 from pg_constraint where conrelid = 'public.notifications'::regclass and conname = 'notifications_recipient_dedupe_key') then
    raise exception '0056 needs the notifications of 0029_notifications.sql — run it first';
  end if;
  if to_regprocedure('public.my_student_id()') is null then
    raise exception '0056 needs public.my_student_id() (student portal) — run the student migrations first';
  end if;
end $$;

-- ==================================================
-- Tables
-- ==================================================

-- one row per publish or revoke of an exam (a version); fixed once written
create table if not exists public.exam_score_publications (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  version integer not null check (version >= 1),
  action text not null check (action in ('publish', 'revoke')),
  -- chosen by the page once per confirmation; a repeated request with the same key returns this row
  request_key uuid not null,
  classroom_ids uuid[] not null default '{}',
  -- the teacher confirmed that some students of the chosen rooms are left out
  partial boolean not null default false,
  notify boolean not null default false,
  reason text check (reason is null or char_length(reason) <= 300),
  targeted integer not null default 0 check (targeted >= 0),
  published integer not null default 0 check (published >= 0),
  republished integer not null default 0 check (republished >= 0),
  revoked integer not null default 0 check (revoked >= 0),
  notices integer not null default 0 check (notices >= 0),
  no_account integer not null default 0 check (no_account >= 0),
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (exam_id, request_key),
  unique (exam_id, version)
);

-- the snapshot: what one student may see for one exam, from one publication
create table if not exists public.exam_score_publication_items (
  id uuid primary key default gen_random_uuid(),
  publication_id uuid not null references public.exam_score_publications (id) on delete cascade,
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  version integer not null check (version >= 1),
  student_id uuid not null references public.students (id) on delete cascade,
  classroom_id uuid not null references public.classrooms (id) on delete cascade,
  column_id uuid references public.sgs_score_columns (id) on delete set null,
  score numeric(9, 2) not null check (score >= 0),
  max_score numeric(9, 2) not null check (max_score > 0),
  objective numeric(9, 2),
  written numeric(9, 2),
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{32}$'),
  review_id uuid references public.exam_score_reviews (id) on delete set null,
  gradebook_item_id uuid references public.exam_gradebook_items (id) on delete set null,
  published_by uuid references public.profiles (id) on delete set null,
  published_at timestamptz not null default now(),
  -- set once, when a newer version replaces it or the teacher revokes it; then students no longer see it
  ended_at timestamptz,
  end_reason text check (end_reason is null or end_reason in ('superseded', 'revoked')),
  ended_publication_id uuid,
  ended_by uuid references public.profiles (id) on delete set null,
  check (score <= max_score),
  check ((ended_at is null) = (end_reason is null))
);
-- at most one live snapshot per exam and student
create unique index if not exists exam_score_publication_items_live on public.exam_score_publication_items (exam_id, student_id) where ended_at is null;
create index if not exists exam_score_publication_items_student_idx on public.exam_score_publication_items (student_id) where ended_at is null;
create index if not exists exam_score_publication_items_exam_idx on public.exam_score_publication_items (exam_id, classroom_id);

-- every published / republished / revoked score; append-only
create table if not exists public.exam_score_publication_history (
  id bigint generated always as identity primary key,
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  publication_id uuid not null references public.exam_score_publications (id) on delete cascade,
  version integer not null,
  classroom_id uuid,
  student_id uuid references public.students (id) on delete set null,
  action text not null check (action in ('published', 'republished', 'revoked')),
  previous_score numeric(9, 2),
  new_score numeric(9, 2),
  max_score numeric(9, 2),
  reason text check (reason is null or char_length(reason) <= 300),
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists exam_score_publication_history_exam_idx on public.exam_score_publication_history (exam_id, id desc);

-- notices to send after a publication committed (the notification history of each student)
create table if not exists public.exam_score_publication_outbox (
  id uuid primary key default gen_random_uuid(),
  publication_id uuid not null references public.exam_score_publications (id) on delete cascade,
  item_id uuid not null references public.exam_score_publication_items (id) on delete cascade,
  exam_id uuid not null references public.exam_sessions (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  dedupe_key text not null,
  state text not null default 'pending' check (state in ('pending', 'sent', 'failed', 'cancelled')),
  attempts integer not null default 0 check (attempts >= 0),
  last_error text check (last_error is null or char_length(last_error) <= 300),
  notification_id uuid,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (recipient_id, dedupe_key)
);
create index if not exists exam_score_publication_outbox_exam_idx on public.exam_score_publication_outbox (exam_id, state);

-- ==================================================
-- Fixed history and snapshots
-- ==================================================

-- publications and history: never changed or deleted by anyone; only references to a removed account or
-- student empty, and removing the whole exam (a cascade) takes them with it
create or replace function public.exam_publication_history_is_fixed()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() < 2 then
      raise exception 'ประวัติการเผยแพร่คะแนนลบไม่ได้' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if (to_jsonb(new) - 'actor_id' - 'student_id') is distinct from (to_jsonb(old) - 'actor_id' - 'student_id')
     or (new.actor_id is not null and new.actor_id is distinct from old.actor_id)
     or ((to_jsonb(new)->>'student_id') is not null and (to_jsonb(new)->>'student_id') is distinct from (to_jsonb(old)->>'student_id')) then
    raise exception 'ประวัติการเผยแพร่คะแนนแก้ไขไม่ได้' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists exam_score_publications_fixed on public.exam_score_publications;
create trigger exam_score_publications_fixed before update or delete on public.exam_score_publications
  for each row execute function public.exam_publication_history_is_fixed();
drop trigger if exists exam_score_publication_history_fixed on public.exam_score_publication_history;
create trigger exam_score_publication_history_fixed before update or delete on public.exam_score_publication_history
  for each row execute function public.exam_publication_history_is_fixed();

-- a snapshot: its values never change; it may only be ended once (superseded or revoked)
create or replace function public.exam_publication_item_is_fixed()
returns trigger
language plpgsql
as $$
declare
  v_refs text[] := array['column_id', 'review_id', 'gradebook_item_id', 'published_by'];
  v_end text[] := array['ended_at', 'end_reason', 'ended_publication_id', 'ended_by'];
  k text;
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() < 2 then
      raise exception 'คะแนนที่เผยแพร่แล้วลบไม่ได้ ให้ถอนการเผยแพร่แทน' using errcode = 'P0001';
    end if;
    return old;
  end if;
  if (to_jsonb(new) - v_refs - v_end) is distinct from (to_jsonb(old) - v_refs - v_end) then
    raise exception 'คะแนนที่เผยแพร่แล้วแก้ไขไม่ได้ ให้เผยแพร่เวอร์ชันใหม่แทน' using errcode = 'P0001';
  end if;
  -- a reference may only empty (the referenced row was removed)
  foreach k in array v_refs loop
    if (to_jsonb(new)->>k) is not null and (to_jsonb(new)->>k) is distinct from (to_jsonb(old)->>k) then
      raise exception 'คะแนนที่เผยแพร่แล้วแก้ไขไม่ได้' using errcode = 'P0001';
    end if;
  end loop;
  if old.ended_at is not null then
    if new.ended_at is distinct from old.ended_at or new.end_reason is distinct from old.end_reason
       or new.ended_publication_id is distinct from old.ended_publication_id
       or (new.ended_by is not null and new.ended_by is distinct from old.ended_by) then
      raise exception 'คะแนนที่ถอนหรือแทนที่แล้วแก้ไขไม่ได้' using errcode = 'P0001';
    end if;
  elsif new.ended_at is null and (new.end_reason is not null or new.ended_publication_id is not null or new.ended_by is not null) then
    raise exception 'คะแนนที่เผยแพร่แล้วแก้ไขไม่ได้' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists exam_score_publication_items_fixed on public.exam_score_publication_items;
create trigger exam_score_publication_items_fixed before update or delete on public.exam_score_publication_items
  for each row execute function public.exam_publication_item_is_fixed();

create or replace function public.exam_publication_keep()
returns trigger
language plpgsql
as $$
begin
  raise exception 'ประวัติการเผยแพร่คะแนนลบไม่ได้' using errcode = 'P0001';
end;
$$;
drop trigger if exists exam_score_publications_keep on public.exam_score_publications;
create trigger exam_score_publications_keep before truncate on public.exam_score_publications
  for each statement execute function public.exam_publication_keep();
drop trigger if exists exam_score_publication_items_keep on public.exam_score_publication_items;
create trigger exam_score_publication_items_keep before truncate on public.exam_score_publication_items
  for each statement execute function public.exam_publication_keep();
drop trigger if exists exam_score_publication_history_keep on public.exam_score_publication_history;
create trigger exam_score_publication_history_keep before truncate on public.exam_score_publication_history
  for each statement execute function public.exam_publication_keep();

-- ==================================================
-- RLS: the exam's owner reads; nobody writes directly; NO student policy (students use my_exam_results)
-- ==================================================

alter table public.exam_score_publications enable row level security;
alter table public.exam_score_publication_items enable row level security;
alter table public.exam_score_publication_history enable row level security;
alter table public.exam_score_publication_outbox enable row level security;

drop policy if exists exam_score_publications_owner_read on public.exam_score_publications;
create policy exam_score_publications_owner_read on public.exam_score_publications
  for select to authenticated using (public.owns_exam_session(exam_id));
drop policy if exists exam_score_publication_items_owner_read on public.exam_score_publication_items;
create policy exam_score_publication_items_owner_read on public.exam_score_publication_items
  for select to authenticated using (public.owns_exam_session(exam_id));
drop policy if exists exam_score_publication_history_owner_read on public.exam_score_publication_history;
create policy exam_score_publication_history_owner_read on public.exam_score_publication_history
  for select to authenticated using (public.owns_exam_session(exam_id));
drop policy if exists exam_score_publication_outbox_owner_read on public.exam_score_publication_outbox;
create policy exam_score_publication_outbox_owner_read on public.exam_score_publication_outbox
  for select to authenticated using (public.owns_exam_session(exam_id));

revoke all on public.exam_score_publications, public.exam_score_publication_items,
              public.exam_score_publication_history, public.exam_score_publication_outbox from public, anon, authenticated;
grant select on public.exam_score_publications, public.exam_score_publication_items,
               public.exam_score_publication_history, public.exam_score_publication_outbox to authenticated;

-- ==================================================
-- Notifications: one new type and entity, added to whatever the constraints allow today
-- ==================================================

do $$
declare
  v_types text[];
  v_entities text[];
  r record;
begin
  -- the allowed values, written either as ARRAY['a'::text, …] or as '{a,b}'::text[]
  select array_agg(distinct v order by v) into v_types
    from pg_constraint c,
         lateral (select m[1] as v from regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
                  union
                  select unnest(string_to_array(m[1], ',')) from regexp_matches(pg_get_constraintdef(c.oid), '''\{([a-z_,]+)\}''', 'g') m) x
   where c.conrelid = 'public.notifications'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) ilike '%notification_type%';
  select array_agg(distinct v order by v) into v_entities
    from pg_constraint c,
         lateral (select m[1] as v from regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') m
                  union
                  select unnest(string_to_array(m[1], ',')) from regexp_matches(pg_get_constraintdef(c.oid), '''\{([a-z_,]+)\}''', 'g') m) x
   where c.conrelid = 'public.notifications'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) ilike '%entity_type%';
  -- never shrink the list by accident: the values of 0029 must be there
  if v_types is null or not ('assignment_submitted' = any (v_types)) or v_entities is null or not ('assignment' = any (v_entities)) then
    raise exception '0056: the notifications constraints are not the expected ones — stop and check them';
  end if;
  if not ('exam_scores_published' = any (v_types)) then v_types := array_append(v_types, 'exam_scores_published'); end if;
  if not ('exam_session' = any (v_entities)) then v_entities := array_append(v_entities, 'exam_session'); end if;
  for r in
    select conname from pg_constraint
     where conrelid = 'public.notifications'::regclass and contype = 'c'
       and (pg_get_constraintdef(oid) ilike '%notification_type%' or pg_get_constraintdef(oid) ilike '%entity_type%')
  loop
    execute format('alter table public.notifications drop constraint %I', r.conname);
  end loop;
  execute format('alter table public.notifications add constraint notifications_notification_type_check check (notification_type in (%s))',
                 (select string_agg(quote_literal(v), ', ' order by v) from unnest(v_types) v));
  execute format('alter table public.notifications add constraint notifications_entity_type_check check (entity_type in (%s))',
                 (select string_agg(quote_literal(v), ', ' order by v) from unnest(v_entities) v));
end $$;

-- ==================================================
-- Readiness of every student (internal)
-- ==================================================
--   READY_TO_PUBLISH   reviewed in the score centre, saved to the room's gradebook column with the same
--                      value, enrolled, valid column; not yet published with this exact total
--   ALREADY_PUBLISHED  the live snapshot holds this exact total (same fingerprint)
--   PENDING_REVIEW     the teacher still has to act: scan review, score-centre confirmation, or saving
--                      to the gradebook
--   INCOMPLETE         a part is missing: no scan, written marks blank or partial, absent, make-up
--   EXCEPTION          something is in the way: two rooms, not enrolled, room column invalid, the
--                      gradebook cell differs from the confirmed total, a failed save, a score-centre
--                      exception (multi-page sheet, mismatch, …)
create or replace function public.exam_publication_rows(p_exam_id uuid)
returns table (
  student_id uuid,
  classroom_id uuid,
  center_status text,
  reasons text[],
  total numeric,
  objective numeric,
  written numeric,
  fingerprint text,
  review_id uuid,
  column_id uuid,
  column_label text,
  cell_score numeric,
  gradebook_item_id uuid,
  gradebook_state text,
  enrolled boolean,
  room_problems text[],
  live_item_id uuid,
  live_score numeric,
  live_version integer,
  live_at timestamptz,
  live_fingerprint text,
  state text,
  reason text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with rooms as (
    select ec.classroom_id, ec.sgs_column_id as column_id, col.label as column_label,
           public.exam_gradebook_column_problems(p_exam_id, ec.classroom_id, ec.sgs_column_id) as problems
      from public.exam_classrooms ec
      left join public.sgs_score_columns col on col.id = ec.sgs_column_id
     where ec.exam_id = p_exam_id
  ), base as (
    select r.student_id, r.classroom_id, r.status, r.reasons, r.total, r.obj_score, r.wri_total, r.fingerprint, r.review_id,
           rm.column_id, rm.column_label, rm.problems,
           cell.score as cell_score,
           it.id as gb_id, it.state as gb_state, it.column_id as gb_column, it.score as gb_score,
           (r.classroom_id is not null and exists (
             select 1 from public.classroom_students cs where cs.classroom_id = r.classroom_id and cs.student_id = r.student_id)) as enrolled,
           li.id as li_id, li.score as li_score, li.version as li_version, li.published_at as li_at, li.fingerprint as li_fp
      from public.exam_score_rows(p_exam_id) r
      left join rooms rm on rm.classroom_id = r.classroom_id
      left join public.sgs_scores cell on cell.column_id = rm.column_id and cell.student_id = r.student_id
      left join public.exam_gradebook_items it on it.exam_id = p_exam_id and it.student_id = r.student_id
      left join public.exam_score_publication_items li on li.exam_id = p_exam_id and li.student_id = r.student_id and li.ended_at is null
  ), decided as (
    select b.*,
      case
        when b.classroom_id is null or not b.enrolled then 'EXCEPTION'
        when b.status = 'EXCEPTION' and b.reasons <@ array['absent', 'makeup'] then 'INCOMPLETE'
        when b.status = 'EXCEPTION' then 'EXCEPTION'
        when b.status in ('WAITING_FOR_SCAN', 'WAITING_FOR_WRITTEN', 'WRITTEN_INCOMPLETE') then 'INCOMPLETE'
        when b.status in ('SCAN_NEEDS_REVIEW', 'READY_TO_REVIEW') then 'PENDING_REVIEW'
        when b.status <> 'REVIEWED' then 'PENDING_REVIEW'
        when b.problems is null or cardinality(b.problems) > 0 then 'EXCEPTION'
        when b.gb_state = 'synced' and b.gb_column = b.column_id
             and b.cell_score is not distinct from b.total and b.gb_score is not distinct from b.total then
          case when b.li_id is not null and b.li_score is not distinct from b.total and b.li_fp = b.fingerprint
               then 'ALREADY_PUBLISHED' else 'READY_TO_PUBLISH' end
        when b.cell_score is not null and b.cell_score is distinct from b.total then 'EXCEPTION'
        when b.gb_state = 'failed' then 'EXCEPTION'
        else 'PENDING_REVIEW'
      end as st,
      case
        when b.classroom_id is null then 'two_rooms'
        when not b.enrolled then 'not_enrolled'
        when b.status = 'EXCEPTION' then coalesce(b.reasons[1], 'exception')
        when b.status <> 'REVIEWED' then lower(b.status)
        when b.problems is null or cardinality(b.problems) > 0 then 'mapping'
        when b.gb_state = 'synced' and b.gb_column = b.column_id
             and b.cell_score is not distinct from b.total and b.gb_score is not distinct from b.total then
          case when b.li_id is not null and not (b.li_score is not distinct from b.total and b.li_fp = b.fingerprint) then 'changed_since_published' end
        when b.cell_score is not null and b.cell_score is distinct from b.total then 'gradebook_differs'
        when b.gb_state = 'failed' then 'gradebook_failed'
        else 'not_in_gradebook'
      end as why
      from base b
  )
  select d.student_id, d.classroom_id, d.status, d.reasons,
         case when d.status = 'REVIEWED' then d.total end,
         case when d.status = 'REVIEWED' then d.obj_score end,
         case when d.status = 'REVIEWED' then d.wri_total end,
         d.fingerprint, d.review_id, d.column_id, d.column_label, d.cell_score, d.gb_id, d.gb_state, d.enrolled, d.problems,
         d.li_id, d.li_score, d.li_version, d.li_at, d.li_fp,
         d.st, d.why
    from decided d
$$;
revoke all on function public.exam_publication_rows(uuid) from public, anon, authenticated;

-- the notice text (one place; also shown in the confirmation dialog)
create or replace function public.exam_publication_notice_text()
returns text
language sql
immutable
as $$ select 'ครูเผยแพร่ผลสอบแล้ว สามารถเข้าดูคะแนนได้ในระบบ'::text $$;
revoke all on function public.exam_publication_notice_text() from public, anon;
grant execute on function public.exam_publication_notice_text() to authenticated;

-- ==================================================
-- Teacher: overview of every exam (reads only)
-- ==================================================

create or replace function public.exam_publication_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_out jsonb := '[]'::jsonb;
  e record;
  v_rows jsonb;
begin
  if v_uid is null then raise exception 'ต้องเข้าสู่ระบบก่อน' using errcode = '42501'; end if;
  for e in
    select x.*, sj.name as subject_name, sj.subject_code
      from public.exam_sessions x join public.subjects sj on sj.id = x.subject_id
     where x.owner_id = v_uid
     order by x.updated_at desc, x.id
  loop
    with pr as (select * from public.exam_publication_rows(e.id))
    select jsonb_build_object(
      'exam_id', e.id, 'title', e.title, 'exam_type', e.exam_type, 'status', e.status,
      'academic_year', e.academic_year, 'semester', e.semester, 'exam_date', e.exam_date, 'max_score', e.max_score,
      'subject', jsonb_build_object('id', e.subject_id, 'name', e.subject_name, 'code', e.subject_code),
      'students', (select count(*) from pr),
      'ready', (select count(*) from pr where pr.state = 'READY_TO_PUBLISH'),
      'pending', (select count(*) from pr where pr.state = 'PENDING_REVIEW'),
      'incomplete', (select count(*) from pr where pr.state = 'INCOMPLETE'),
      'exception', (select count(*) from pr where pr.state = 'EXCEPTION'),
      'published', (select count(*) from pr where pr.live_item_id is not null),
      'outdated', (select count(*) from pr where pr.live_item_id is not null and pr.state <> 'ALREADY_PUBLISHED'),
      'last_published_at', (select max(p.created_at) from public.exam_score_publications p where p.exam_id = e.id and p.action = 'publish'),
      'rooms', coalesce((select jsonb_agg(jsonb_build_object(
          'classroom_id', ec.classroom_id, 'name', cl.name,
          'students', (select count(*) from pr where pr.classroom_id = ec.classroom_id),
          'ready', (select count(*) from pr where pr.classroom_id = ec.classroom_id and pr.state = 'READY_TO_PUBLISH'),
          'published', (select count(*) from pr where pr.classroom_id = ec.classroom_id and pr.live_item_id is not null),
          'not_ready', (select count(*) from pr where pr.classroom_id = ec.classroom_id and pr.state in ('PENDING_REVIEW', 'INCOMPLETE', 'EXCEPTION'))
        ) order by cl.name) from public.exam_classrooms ec left join public.classrooms cl on cl.id = ec.classroom_id where ec.exam_id = e.id), '[]'::jsonb)
    ) into v_rows;
    v_out := v_out || jsonb_build_array(v_rows);
  end loop;
  return v_out;
end;
$$;

-- ==================================================
-- Teacher: one exam (reads only)
-- ==================================================

create or replace function public.exam_publication_detail(p_exam_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  e public.exam_sessions%rowtype;
  v_out jsonb;
begin
  e := public.exam_score_owner_check(p_exam_id, false);

  with pr as (
    select r.*, s.student_code, s.number, s.first_name, s.last_name, s.linked_profile_id is not null as has_account,
           cl.name as classroom_name
      from public.exam_publication_rows(p_exam_id) r
      join public.students s on s.id = r.student_id
      left join public.classrooms cl on cl.id = r.classroom_id
  )
  select jsonb_build_object(
    'exam_id', e.id, 'title', e.title, 'exam_type', e.exam_type, 'status', e.status, 'max_score', e.max_score,
    'academic_year', e.academic_year, 'semester', e.semester, 'exam_date', e.exam_date,
    'subject', (select jsonb_build_object('id', sj.id, 'name', sj.name, 'code', sj.subject_code) from public.subjects sj where sj.id = e.subject_id),
    'notice_text', public.exam_publication_notice_text(),
    'rooms', coalesce((select jsonb_agg(jsonb_build_object(
        'classroom_id', ec.classroom_id, 'name', cl.name,
        'is_teacher', cl.teacher_id = auth.uid(),
        'column_id', ec.sgs_column_id, 'column_label', col.label, 'column_max', col.max_score,
        'problems', to_jsonb(public.exam_gradebook_column_problems(p_exam_id, ec.classroom_id, ec.sgs_column_id)),
        'students', (select count(*) from pr where pr.classroom_id = ec.classroom_id),
        'ready', (select count(*) from pr where pr.classroom_id = ec.classroom_id and pr.state = 'READY_TO_PUBLISH'),
        'pending', (select count(*) from pr where pr.classroom_id = ec.classroom_id and pr.state = 'PENDING_REVIEW'),
        'incomplete', (select count(*) from pr where pr.classroom_id = ec.classroom_id and pr.state = 'INCOMPLETE'),
        'exception', (select count(*) from pr where pr.classroom_id = ec.classroom_id and pr.state = 'EXCEPTION'),
        'already', (select count(*) from pr where pr.classroom_id = ec.classroom_id and pr.state = 'ALREADY_PUBLISHED'),
        'published', (select count(*) from pr where pr.classroom_id = ec.classroom_id and pr.live_item_id is not null)
      ) order by cl.name)
      from public.exam_classrooms ec
      left join public.classrooms cl on cl.id = ec.classroom_id
      left join public.sgs_score_columns col on col.id = ec.sgs_column_id
     where ec.exam_id = p_exam_id), '[]'::jsonb),
    'students', coalesce((select jsonb_agg(jsonb_build_object(
        'student_id', pr.student_id, 'student_code', pr.student_code, 'number', pr.number,
        'first_name', pr.first_name, 'last_name', pr.last_name, 'has_account', pr.has_account,
        'classroom_id', pr.classroom_id, 'classroom_name', pr.classroom_name,
        'column_label', pr.column_label,
        'state', pr.state, 'reason', pr.reason, 'center_status', pr.center_status, 'reasons', to_jsonb(pr.reasons),
        'total', pr.total, 'objective', pr.objective, 'written', pr.written, 'fingerprint', pr.fingerprint,
        'cell_score', pr.cell_score,
        'published_score', pr.live_score, 'published_version', pr.live_version, 'published_at', pr.live_at
      ) order by pr.classroom_name nulls last, pr.number nulls last, pr.student_code, pr.student_id) from pr), '[]'::jsonb),
    'versions', coalesce((select jsonb_agg(jsonb_build_object(
        'publication_id', p.id, 'version', p.version, 'action', p.action, 'created_at', p.created_at,
        'by', (select pf.display_name from public.profiles pf where pf.id = p.actor_id),
        'rooms', (select coalesce(jsonb_agg(cl.name order by cl.name), '[]'::jsonb) from public.classrooms cl where cl.id = any (p.classroom_ids)),
        'partial', p.partial, 'notify', p.notify, 'reason', p.reason,
        'targeted', p.targeted, 'published', p.published, 'republished', p.republished, 'revoked', p.revoked,
        'notices', p.notices, 'no_account', p.no_account
      ) order by p.version desc) from public.exam_score_publications p where p.exam_id = p_exam_id), '[]'::jsonb),
    'notices', jsonb_build_object(
      'pending', (select count(*) from public.exam_score_publication_outbox o where o.exam_id = p_exam_id and o.state = 'pending'),
      'sent', (select count(*) from public.exam_score_publication_outbox o where o.exam_id = p_exam_id and o.state = 'sent'),
      'failed', (select count(*) from public.exam_score_publication_outbox o where o.exam_id = p_exam_id and o.state = 'failed'),
      'cancelled', (select count(*) from public.exam_score_publication_outbox o where o.exam_id = p_exam_id and o.state = 'cancelled'))
  ) into v_out;
  return v_out;
end;
$$;

-- ==================================================
-- Teacher: history of one exam (reads only)
-- ==================================================

create or replace function public.exam_publication_log(p_exam_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  e public.exam_sessions%rowtype;
begin
  e := public.exam_score_owner_check(p_exam_id, false);
  return jsonb_build_object(
    'exam_id', e.id, 'title', e.title, 'max_score', e.max_score,
    'entries', coalesce((select jsonb_agg(x.j order by x.id desc) from (
        select h.id, jsonb_build_object(
          'id', h.id, 'publication_id', h.publication_id, 'version', h.version, 'action', h.action,
          'student_id', h.student_id, 'student_code', s.student_code, 'number', s.number,
          'first_name', s.first_name, 'last_name', s.last_name, 'classroom_name', cl.name,
          'previous_score', h.previous_score, 'new_score', h.new_score, 'max_score', h.max_score,
          'reason', h.reason, 'created_at', h.created_at,
          'by', (select pf.display_name from public.profiles pf where pf.id = h.actor_id)) as j
          from public.exam_score_publication_history h
          left join public.students s on s.id = h.student_id
          left join public.classrooms cl on cl.id = h.classroom_id
         where h.exam_id = p_exam_id
         order by h.id desc
         limit 2000) x), '[]'::jsonb),
    'notices', coalesce((select jsonb_agg(jsonb_build_object(
          'student_id', o.student_id, 'student_code', s.student_code, 'first_name', s.first_name, 'last_name', s.last_name,
          'version', p.version, 'state', o.state, 'attempts', o.attempts, 'last_error', o.last_error,
          'sent_at', o.sent_at, 'updated_at', o.updated_at
        ) order by o.updated_at desc, o.id)
        from public.exam_score_publication_outbox o
        join public.exam_score_publications p on p.id = o.publication_id
        left join public.students s on s.id = o.student_id
       where o.exam_id = p_exam_id), '[]'::jsonb)
  );
end;
$$;

-- ==================================================
-- Teacher: publish (after the teacher confirmed in the dialog)
-- ==================================================
-- p_request_key       chosen by the page for this confirmation; a repeat returns the first result
-- p_scope             the rooms the teacher chose (every student must belong to one of them)
-- p_items             [{ student_id, fingerprint, score, published_version }]: what the teacher saw —
--                     the score-centre fingerprint, the confirmed total, and the live version (null =
--                     never published). Anything different now refuses the WHOLE publication.
-- p_partial_confirmed the teacher confirmed that some students of the chosen rooms are left out
-- p_notify            queue a notice for every newly published or changed score
create or replace function public.publish_exam_scores(
  p_exam_id uuid, p_request_key uuid, p_scope uuid[], p_items jsonb,
  p_partial_confirmed boolean default false, p_notify boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e public.exam_sessions%rowtype;
  v_uid uuid := auth.uid();
  v_prev public.exam_score_publications%rowtype;
  v_pub uuid := gen_random_uuid();
  v_version integer;
  v_bad integer;
  v_left integer;
  v_new integer;
  v_re integer;
  v_notices integer := 0;
  v_no_account integer := 0;
  v_scope uuid[];
begin
  e := public.exam_score_owner_check(p_exam_id, true);
  if p_request_key is null then
    raise exception 'ไม่มีรหัสคำขอ' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'ยังไม่ได้เลือกนักเรียนที่จะเผยแพร่' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 3000 then
    raise exception 'เผยแพร่ได้ครั้งละไม่เกิน 3000 คน' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) x
     where jsonb_typeof(x) <> 'object'
        or coalesce(x->>'student_id', '') !~ '^[0-9a-fA-F-]{36}$'
        or coalesce(x->>'fingerprint', '') !~ '^[0-9a-f]{32}$'
        or jsonb_typeof(x->'score') <> 'number'
        or (x ? 'published_version' and jsonb_typeof(x->'published_version') not in ('number', 'null'))
  ) then
    raise exception 'ข้อมูลที่ส่งมาไม่ถูกต้อง' using errcode = '22023';
  end if;
  if (select count(distinct x->>'student_id') from jsonb_array_elements(p_items) x) <> jsonb_array_length(p_items) then
    raise exception 'มีนักเรียนซ้ำในคำขอเดียวกัน' using errcode = '22023';
  end if;
  v_scope := (select coalesce(array_agg(distinct s), '{}') from unnest(coalesce(p_scope, '{}'::uuid[])) s where s is not null);
  if cardinality(v_scope) = 0 then
    raise exception 'ยังไม่ได้เลือกห้องเรียนที่จะเผยแพร่' using errcode = '22023';
  end if;

  -- one publication (and one score-centre confirmation / gradebook save) of this exam at a time
  perform pg_advisory_xact_lock(hashtext('exam_score_reviews'), hashtext(p_exam_id::text));

  -- the same request again: return what it did the first time, change nothing
  select * into v_prev from public.exam_score_publications p where p.exam_id = p_exam_id and p.request_key = p_request_key;
  if found then
    return jsonb_build_object('publication_id', v_prev.id, 'version', v_prev.version, 'action', v_prev.action, 'replayed', true,
      'published', v_prev.published, 'republished', v_prev.republished, 'notices', v_prev.notices,
      'no_account', v_prev.no_account, 'partial', v_prev.partial, 'created_at', v_prev.created_at);
  end if;

  -- every chosen room: a room of this exam whose teacher is the caller
  if exists (select 1 from unnest(v_scope) s where not exists (select 1 from public.exam_classrooms ec where ec.exam_id = p_exam_id and ec.classroom_id = s)) then
    raise exception 'ห้องเรียนที่เลือกไม่อยู่ในรายการสอบนี้' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(v_scope) s join public.classrooms cl on cl.id = s where cl.teacher_id is distinct from v_uid) then
    raise exception 'คุณไม่ใช่ครูประจำห้องเรียนที่เลือก จึงเผยแพร่คะแนนของห้องนี้ไม่ได้' using errcode = '42501';
  end if;

  drop table if exists pg_temp.exam_publication_now;
  create temp table exam_publication_now on commit drop as select * from public.exam_publication_rows(p_exam_id);
  drop table if exists pg_temp.exam_publication_req;
  create temp table exam_publication_req on commit drop as
    select (x->>'student_id')::uuid as sid, x->>'fingerprint' as fp, (x->>'score')::numeric as score,
           case when jsonb_typeof(x->'published_version') = 'number' then (x->>'published_version')::integer end as seen_version
      from jsonb_array_elements(p_items) x;

  -- everything is checked before anything is written: one student that is not exactly as the teacher
  -- saw it refuses the whole publication (nothing is published, nothing is queued)
  select count(*) into v_bad
    from pg_temp.exam_publication_req q
    left join pg_temp.exam_publication_now n on n.student_id = q.sid
   where n.student_id is null
      or n.state <> 'READY_TO_PUBLISH'
      or not (n.classroom_id = any (v_scope))
      or n.fingerprint is distinct from q.fp
      or n.total is distinct from q.score
      or n.total is null or n.total < 0 or n.total > e.max_score
      or n.live_version is distinct from q.seen_version;
  if v_bad > 0 then
    raise exception 'คะแนนของนักเรียน % คนเปลี่ยนไปหรือยังไม่พร้อมเผยแพร่ ระบบไม่ได้เผยแพร่คะแนนใด ๆ โปรดโหลดข้อมูลล่าสุดแล้วตรวจอีกครั้ง', v_bad
      using errcode = 'P0001';
  end if;

  -- partial publication: someone of the chosen rooms is left out (not ready, or not chosen)
  select count(*) into v_left
    from pg_temp.exam_publication_now n
   where n.classroom_id = any (v_scope)
     and n.state <> 'ALREADY_PUBLISHED'
     and not exists (select 1 from pg_temp.exam_publication_req q where q.sid = n.student_id);
  if v_left > 0 and not coalesce(p_partial_confirmed, false) then
    raise exception 'มีนักเรียน % คนในห้องที่เลือกที่จะยังไม่ได้รับคะแนน ต้องยืนยันการเผยแพร่บางส่วนก่อน', v_left
      using errcode = 'P0001';
  end if;

  select count(*) filter (where n.live_item_id is null), count(*) filter (where n.live_item_id is not null)
    into v_new, v_re
    from pg_temp.exam_publication_req q join pg_temp.exam_publication_now n on n.student_id = q.sid;

  if coalesce(p_notify, false) then
    select count(*) filter (where s.linked_profile_id is not null), count(*) filter (where s.linked_profile_id is null)
      into v_notices, v_no_account
      from pg_temp.exam_publication_req q
      join pg_temp.exam_publication_now n on n.student_id = q.sid
      join public.students s on s.id = q.sid
     where n.live_score is distinct from n.total;
  end if;

  select coalesce(max(p.version), 0) + 1 into v_version from public.exam_score_publications p where p.exam_id = p_exam_id;

  insert into public.exam_score_publications (id, exam_id, version, action, request_key, classroom_ids, partial, notify,
    targeted, published, republished, notices, no_account, actor_id)
  values (v_pub, p_exam_id, v_version, 'publish', p_request_key, v_scope, v_left > 0, coalesce(p_notify, false),
    v_new + v_re, v_new, v_re, v_notices, v_no_account, v_uid);

  -- the snapshots being replaced end now (students then see only the new one)
  update public.exam_score_publication_items it
     set ended_at = now(), end_reason = 'superseded', ended_publication_id = v_pub, ended_by = v_uid
    from pg_temp.exam_publication_req q
   where it.exam_id = p_exam_id and it.student_id = q.sid and it.ended_at is null;

  insert into public.exam_score_publication_items (publication_id, exam_id, version, student_id, classroom_id, column_id,
    score, max_score, objective, written, fingerprint, review_id, gradebook_item_id, published_by)
  select v_pub, p_exam_id, v_version, n.student_id, n.classroom_id, n.column_id,
         n.total, e.max_score, n.objective, n.written, n.fingerprint, n.review_id, n.gradebook_item_id, v_uid
    from pg_temp.exam_publication_req q join pg_temp.exam_publication_now n on n.student_id = q.sid;

  insert into public.exam_score_publication_history (exam_id, publication_id, version, classroom_id, student_id, action,
    previous_score, new_score, max_score, actor_id)
  select p_exam_id, v_pub, v_version, n.classroom_id, n.student_id,
         case when n.live_item_id is null then 'published' else 'republished' end,
         n.live_score, n.total, e.max_score, v_uid
    from pg_temp.exam_publication_req q join pg_temp.exam_publication_now n on n.student_id = q.sid;

  -- the notices are queued in the same transaction: they exist only if the publication committed
  if coalesce(p_notify, false) then
    insert into public.exam_score_publication_outbox (publication_id, item_id, exam_id, student_id, recipient_id, dedupe_key)
    select v_pub, it.id, p_exam_id, it.student_id, s.linked_profile_id, 'exam-scores:' || v_pub::text
      from public.exam_score_publication_items it
      join pg_temp.exam_publication_now n on n.student_id = it.student_id
      join public.students s on s.id = it.student_id
     where it.publication_id = v_pub
       and s.linked_profile_id is not null
       and n.live_score is distinct from n.total
    on conflict (recipient_id, dedupe_key) do nothing;
  end if;

  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (p_exam_id, v_uid, 'scores_published', jsonb_build_object('publication_id', v_pub, 'version', v_version,
    'rooms', to_jsonb(v_scope), 'published', v_new, 'republished', v_re, 'partial', v_left > 0, 'notices', v_notices));

  return jsonb_build_object('publication_id', v_pub, 'version', v_version, 'action', 'publish', 'replayed', false,
    'published', v_new, 'republished', v_re, 'notices', v_notices, 'no_account', v_no_account,
    'partial', v_left > 0, 'left_out', v_left, 'created_at', now());
end;
$$;

-- ==================================================
-- Teacher: revoke published scores (students stop seeing them; nothing is deleted)
-- ==================================================

create or replace function public.revoke_exam_scores(p_exam_id uuid, p_request_key uuid, p_student_ids uuid[], p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e public.exam_sessions%rowtype;
  v_uid uuid := auth.uid();
  v_prev public.exam_score_publications%rowtype;
  v_pub uuid := gen_random_uuid();
  v_version integer;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_n integer;
  v_rooms uuid[];
begin
  e := public.exam_score_owner_check(p_exam_id, true);
  if p_request_key is null then
    raise exception 'ไม่มีรหัสคำขอ' using errcode = '22023';
  end if;
  if p_student_ids is null or cardinality(p_student_ids) = 0 then
    raise exception 'ยังไม่ได้เลือกนักเรียน' using errcode = '22023';
  end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 300 then
    raise exception 'ต้องระบุเหตุผลการถอนการเผยแพร่ (3–300 ตัวอักษร)' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('exam_score_reviews'), hashtext(p_exam_id::text));

  select * into v_prev from public.exam_score_publications p where p.exam_id = p_exam_id and p.request_key = p_request_key;
  if found then
    return jsonb_build_object('publication_id', v_prev.id, 'version', v_prev.version, 'action', v_prev.action, 'replayed', true,
      'revoked', v_prev.revoked, 'created_at', v_prev.created_at);
  end if;

  select count(*), coalesce(array_agg(distinct it.classroom_id), '{}') into v_n, v_rooms
    from public.exam_score_publication_items it
   where it.exam_id = p_exam_id and it.ended_at is null and it.student_id = any (p_student_ids);
  if v_n = 0 then
    raise exception 'นักเรียนที่เลือกไม่มีคะแนนที่เผยแพร่อยู่' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(v_rooms) s join public.classrooms cl on cl.id = s where cl.teacher_id is distinct from v_uid) then
    raise exception 'คุณไม่ใช่ครูประจำห้องเรียนของนักเรียนที่เลือก จึงถอนการเผยแพร่ไม่ได้' using errcode = '42501';
  end if;

  select coalesce(max(p.version), 0) + 1 into v_version from public.exam_score_publications p where p.exam_id = p_exam_id;
  insert into public.exam_score_publications (id, exam_id, version, action, request_key, classroom_ids, reason, targeted, revoked, actor_id)
  values (v_pub, p_exam_id, v_version, 'revoke', p_request_key, v_rooms, v_reason, v_n, v_n, v_uid);

  insert into public.exam_score_publication_history (exam_id, publication_id, version, classroom_id, student_id, action,
    previous_score, new_score, max_score, reason, actor_id)
  select p_exam_id, v_pub, v_version, it.classroom_id, it.student_id, 'revoked', it.score, null, it.max_score, v_reason, v_uid
    from public.exam_score_publication_items it
   where it.exam_id = p_exam_id and it.ended_at is null and it.student_id = any (p_student_ids);

  -- notices not delivered yet are not sent for a score that is gone
  update public.exam_score_publication_outbox o
     set state = 'cancelled', updated_at = now(), last_error = 'revoked'
   where o.exam_id = p_exam_id and o.state in ('pending', 'failed')
     and o.item_id in (select it.id from public.exam_score_publication_items it
                        where it.exam_id = p_exam_id and it.ended_at is null and it.student_id = any (p_student_ids));

  update public.exam_score_publication_items it
     set ended_at = now(), end_reason = 'revoked', ended_publication_id = v_pub, ended_by = v_uid
   where it.exam_id = p_exam_id and it.ended_at is null and it.student_id = any (p_student_ids);

  insert into public.exam_audit_log (exam_id, actor_id, action, detail)
  values (p_exam_id, v_uid, 'scores_revoked', jsonb_build_object('publication_id', v_pub, 'version', v_version,
    'revoked', v_n, 'reason', v_reason));

  return jsonb_build_object('publication_id', v_pub, 'version', v_version, 'action', 'revoke', 'replayed', false,
    'revoked', v_n, 'created_at', now());
end;
$$;

-- ==================================================
-- Teacher: deliver queued notices (after a publication committed; also the retry)
-- ==================================================
-- Each notice is its own sub-transaction: one failure is kept as 'failed' (with the error) and the
-- others still go. A notice already delivered is never delivered twice (outbox state + the
-- notifications (recipient, dedupe_key) constraint). Up to 5 attempts per notice.
create or replace function public.deliver_exam_score_notices(p_exam_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e public.exam_sessions%rowtype;
  v_uid uuid := auth.uid();
  o record;
  v_nid uuid;
  v_sent integer := 0;
  v_failed integer := 0;
  v_cancelled integer := 0;
  v_subject text;
begin
  e := public.exam_score_owner_check(p_exam_id, false);
  perform pg_advisory_xact_lock(hashtext('exam_score_notices'), hashtext(p_exam_id::text));
  select sj.name into v_subject from public.subjects sj where sj.id = e.subject_id;

  for o in
    select ob.*, it.ended_at as item_ended, p.version,
           (select count(*) from public.exam_score_publication_items prev
             where prev.exam_id = ob.exam_id and prev.student_id = ob.student_id and prev.version < p.version) > 0 as is_update
      from public.exam_score_publication_outbox ob
      join public.exam_score_publication_items it on it.id = ob.item_id
      join public.exam_score_publications p on p.id = ob.publication_id
     where ob.exam_id = p_exam_id and ob.state in ('pending', 'failed') and ob.attempts < 5
     order by ob.created_at, ob.id
  loop
    if o.item_ended is not null then
      update public.exam_score_publication_outbox set state = 'cancelled', updated_at = now(), last_error = 'not_live'
       where id = o.id;
      v_cancelled := v_cancelled + 1;
      continue;
    end if;
    begin
      v_nid := null;
      insert into public.notifications (recipient_user_id, actor_user_id, notification_type, title, body, entity_type, entity_id, metadata, dedupe_key)
      values (o.recipient_id, v_uid, 'exam_scores_published',
              left(case when o.is_update then 'ผลสอบมีการปรับปรุง' else 'ผลสอบเผยแพร่แล้ว' end, 200),
              public.exam_publication_notice_text(),
              'exam_session', p_exam_id,
              -- never a score and never another student
              jsonb_build_object('exam_id', p_exam_id, 'exam_title', e.title, 'subject_name', v_subject, 'updated', o.is_update),
              o.dedupe_key)
      on conflict on constraint notifications_recipient_dedupe_key do nothing
      returning id into v_nid;
      if v_nid is null then
        select n.id into v_nid from public.notifications n where n.recipient_user_id = o.recipient_id and n.dedupe_key = o.dedupe_key;
      end if;
      update public.exam_score_publication_outbox
         set state = 'sent', attempts = attempts + 1, notification_id = v_nid, sent_at = now(), updated_at = now(), last_error = null
       where id = o.id;
      v_sent := v_sent + 1;
    exception when others then
      update public.exam_score_publication_outbox
         set state = 'failed', attempts = attempts + 1, updated_at = now(), last_error = left(sqlerrm, 300)
       where id = o.id;
      v_failed := v_failed + 1;
    end;
  end loop;

  return jsonb_build_object('sent', v_sent, 'failed', v_failed, 'cancelled', v_cancelled,
    'remaining', (select count(*) from public.exam_score_publication_outbox ob where ob.exam_id = p_exam_id and ob.state in ('pending', 'failed')));
end;
$$;

-- ==================================================
-- Student: my own published exam results (the only student door)
-- ==================================================
-- The student is found from the session; there is no parameter. Only live snapshots are returned:
-- nothing that was never published, nothing revoked, nothing replaced by a newer version.
create or replace function public.my_exam_results()
returns table (
  exam_id uuid,
  title text,
  exam_type text,
  exam_date date,
  academic_year text,
  semester text,
  subject_id uuid,
  subject_name text,
  subject_code text,
  classroom_name text,
  score numeric,
  max_score numeric,
  version integer,
  published_at timestamptz,
  updated boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select it.exam_id, x.title, x.exam_type, x.exam_date, x.academic_year, x.semester,
         sj.id, sj.name, sj.subject_code, cl.name,
         it.score, it.max_score, it.version, it.published_at,
         exists (select 1 from public.exam_score_publication_items prev
                  where prev.exam_id = it.exam_id and prev.student_id = it.student_id and prev.version < it.version
                    and prev.end_reason = 'superseded')
    from public.exam_score_publication_items it
    join public.exam_sessions x on x.id = it.exam_id
    join public.subjects sj on sj.id = x.subject_id
    left join public.classrooms cl on cl.id = it.classroom_id
   where auth.uid() is not null
     and it.student_id = public.my_student_id()
     and it.ended_at is null
   order by it.published_at desc, it.exam_id
$$;

-- ==================================================
-- Who may call what
-- ==================================================

revoke all on function public.exam_publication_overview() from public, anon;
revoke all on function public.exam_publication_detail(uuid) from public, anon;
revoke all on function public.exam_publication_log(uuid) from public, anon;
revoke all on function public.publish_exam_scores(uuid, uuid, uuid[], jsonb, boolean, boolean) from public, anon;
revoke all on function public.revoke_exam_scores(uuid, uuid, uuid[], text) from public, anon;
revoke all on function public.deliver_exam_score_notices(uuid) from public, anon;
revoke all on function public.my_exam_results() from public, anon;
grant execute on function public.exam_publication_overview() to authenticated;
grant execute on function public.exam_publication_detail(uuid) to authenticated;
grant execute on function public.exam_publication_log(uuid) to authenticated;
grant execute on function public.publish_exam_scores(uuid, uuid, uuid[], jsonb, boolean, boolean) to authenticated;
grant execute on function public.revoke_exam_scores(uuid, uuid, uuid[], text) to authenticated;
grant execute on function public.deliver_exam_score_notices(uuid) to authenticated;
grant execute on function public.my_exam_results() to authenticated;

revoke all on function public.exam_publication_history_is_fixed() from public, anon, authenticated;
revoke all on function public.exam_publication_item_is_fixed() from public, anon, authenticated;
revoke all on function public.exam_publication_keep() from public, anon, authenticated;

commit;
