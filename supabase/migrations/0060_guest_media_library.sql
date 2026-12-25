-- Guest Media Library (คลังสื่อแบบเยี่ยมชม): a student opens the learning media of one subject
-- without signing in — they pick the subject (with its grade) and type only their student number
-- (เลขประจำตัว, kept exactly as stored, leading zeros included). No password, no email.
--
-- Applied on Production 2026-12-25 with the owner's approval, after
-- supabase/checks/0060_precheck.sql (see docs/learning-media-center/GUEST_LIBRARY.md). Requires 0045 (learning_media); stops with a clear message
-- if it is missing. Purely ADDITIVE: three new tables, three new functions; nothing existing is
-- changed or dropped. Rollback: supabase/checks/0060_rollback.sql.
--
-- Model
--   guest_media_tracks             the subjects a visitor can pick (code, subject name, grade label)
--   learning_media_guest_tracks    which of a teacher's media items appear in which subject's library
--   guest_media_attempts           failed student-number tries per hashed client address (rate limit)
--
-- Security model
--   * anon (no sign-in) has NO table access at all. It may call only two functions:
--       guest_media_tracks()                 the list of subjects — no student data
--       guest_media_library(track, number)   the published media of that subject, but only after the
--                                            student number matches an ACTIVE student record
--   * The only thing a visitor learns about students is "this number exists" (needed to let them
--     in). No name, room, grade, score, attendance or any other student field is ever returned.
--   * Rate limit: 10 wrong numbers per client address per 15 minutes; after that every try is refused
--     for the rest of the window, right or wrong. The address is stored only as an md5 hash, and
--     rows older than a day are removed as new ones are written.
--   * An item reaches the guest library only when its owner ticked that subject AND the item is
--     'published'. Draft, hidden and archived items never appear. Only the owner of an item can tick
--     or untick its subjects (RLS through owns_learning_media from 0045).
--   * Nothing here records a visit against a student, changes scores, submissions or attendance.

begin;

do $$
begin
  if to_regclass('public.learning_media') is null or to_regprocedure('public.owns_learning_media(uuid)') is null then
    raise exception '0060 needs 0045_learning_media_center.sql — run it first';
  end if;
end $$;

-- ==================================================
-- Subjects a visitor can pick
-- ==================================================

create table if not exists public.guest_media_tracks (
  code text primary key check (code ~ '^[a-z0-9_]{2,40}$'),
  subject_name text not null check (char_length(btrim(subject_name)) between 1 and 120),
  grade_label text not null check (char_length(btrim(grade_label)) between 1 and 40),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.guest_media_tracks (code, subject_name, grade_label, sort_order) values
  ('thai_history_m1', 'ประวัติศาสตร์ไทย', 'ม.1', 10),
  ('world_history_m6', 'ประวัติศาสตร์สากล', 'ม.6', 20),
  ('social_m2', 'สังคมศึกษา', 'ม.2', 30),
  ('social_m5', 'สังคมศึกษา', 'ม.5', 40)
on conflict (code) do nothing;

alter table public.guest_media_tracks enable row level security;
drop policy if exists "guest_media_tracks_select" on public.guest_media_tracks;
create policy "guest_media_tracks_select" on public.guest_media_tracks for select to authenticated
  using (true);
drop policy if exists "guest_media_tracks_admin_write" on public.guest_media_tracks;
create policy "guest_media_tracks_admin_write" on public.guest_media_tracks for all to authenticated
  using (public.is_admin_member()) with check (public.is_admin_member());
revoke all on public.guest_media_tracks from anon;
grant select, insert, update, delete on public.guest_media_tracks to authenticated;

-- ==================================================
-- Which items appear in which subject's guest library
-- ==================================================

create table if not exists public.learning_media_guest_tracks (
  media_id uuid not null references public.learning_media (id) on delete cascade,
  track_code text not null references public.guest_media_tracks (code) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (media_id, track_code)
);
create index if not exists learning_media_guest_tracks_track_idx on public.learning_media_guest_tracks (track_code);

alter table public.learning_media_guest_tracks enable row level security;
drop policy if exists "learning_media_guest_tracks_owner" on public.learning_media_guest_tracks;
create policy "learning_media_guest_tracks_owner" on public.learning_media_guest_tracks for all to authenticated
  using (public.owns_learning_media(media_id))
  with check (public.owns_learning_media(media_id) and public.is_staff_member());
revoke all on public.learning_media_guest_tracks from anon;
grant select, insert, delete on public.learning_media_guest_tracks to authenticated;

-- ==================================================
-- Failed tries (rate limit). No client role can read or write it.
-- ==================================================

create table if not exists public.guest_media_attempts (
  id bigint generated always as identity primary key,
  client_hash text not null,
  attempted_at timestamptz not null default now()
);
create index if not exists guest_media_attempts_client_idx on public.guest_media_attempts (client_hash, attempted_at desc);
alter table public.guest_media_attempts enable row level security;
revoke all on public.guest_media_attempts from anon, authenticated;

-- md5 of the first address in X-Forwarded-For (as PostgREST passes it), or 'unknown'
create or replace function public.guest_media_client_hash()
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select md5('guest-media:' || coalesce(
    nullif(btrim(split_part(coalesce(
      nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for',
      nullif(current_setting('request.headers', true), '')::json ->> 'x-real-ip',
      ''), ',', 1)), ''),
    'unknown'))
$$;
revoke all on function public.guest_media_client_hash() from public, anon, authenticated;

-- ==================================================
-- RPC: the subjects a visitor can pick
-- ==================================================

create or replace function public.guest_media_tracks()
returns table (code text, subject_name text, grade_label text)
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select t.code, t.subject_name, t.grade_label
    from public.guest_media_tracks t
   where t.is_active
   order by t.sort_order, t.code
$$;
revoke all on function public.guest_media_tracks() from public;
grant execute on function public.guest_media_tracks() to anon, authenticated;

-- ==================================================
-- RPC: one subject's library, for a valid student number
-- Returns jsonb, never raises for a visitor's mistake, so a failed try is kept (a raised error would
-- roll the rate-limit row back):
--   { "ok": false, "error": "bad_track" | "bad_number" | "not_found" | "rate_limited" }
--   { "ok": true, "track": {...}, "items": [ {id,title,description,how_to_use,category,url,featured,publisher_name}, … ] }
-- ==================================================

create or replace function public.guest_media_library(p_track text, p_student_number text)
returns jsonb
language plpgsql
security definer
volatile
set search_path = public, pg_temp
as $$
declare
  v_client text := public.guest_media_client_hash();
  v_track public.guest_media_tracks;
  v_number text := btrim(coalesce(p_student_number, ''));
  v_failures integer;
begin
  select count(*) into v_failures
    from public.guest_media_attempts a
   where a.client_hash = v_client and a.attempted_at > now() - interval '15 minutes';
  if v_failures >= 10 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  select * into v_track from public.guest_media_tracks t where t.code = p_track and t.is_active;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'bad_track');
  end if;

  if v_number !~ '^[0-9]{1,15}$' then
    return jsonb_build_object('ok', false, 'error', 'bad_number');
  end if;

  -- exact text match: '01234' and '1234' are different numbers
  if not exists (
    select 1 from public.students s where btrim(s.student_code) = v_number and s.status = 'active'
  ) then
    delete from public.guest_media_attempts where attempted_at < now() - interval '1 day';
    insert into public.guest_media_attempts (client_hash) values (v_client);
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  return jsonb_build_object(
    'ok', true,
    'track', jsonb_build_object('code', v_track.code, 'subject_name', v_track.subject_name, 'grade_label', v_track.grade_label),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'title', m.title, 'description', m.description, 'how_to_use', m.how_to_use,
               'category', m.category, 'url', m.url, 'featured', m.featured, 'publisher_name', m.publisher_name
             ) order by m.featured desc, m.sort_order, m.published_at desc nulls last)
        from public.learning_media m
        join public.learning_media_guest_tracks g on g.media_id = m.id
       where g.track_code = v_track.code and m.status = 'published'
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.guest_media_library(text, text) from public;
grant execute on function public.guest_media_library(text, text) to anon, authenticated;

commit;
