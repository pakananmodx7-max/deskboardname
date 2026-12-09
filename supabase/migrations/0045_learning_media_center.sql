-- Learning Media Center (Phase 10): educational games, web apps, interactive media and other
-- external learning resources that teachers collect and publish to students.
--
-- NOT applied to Production. Run only with the owner's approval (see
-- docs/learning-media-center/LEARNING_MEDIA_CENTER.md). Requires 0011 (student identity helpers),
-- 0029 (notifications), 0043 (teaches_subject, learning_units) and 0044 (widened notification
-- CHECK constraints); it stops with a clear message if any is missing.
--
-- Purely ADDITIVE, with one exception made exactly as 0044 did it: the two CHECK constraints on
-- public.notifications are replaced by SUPERSETS ('media_published' / 'learning_media' added; every
-- existing value stays valid, no row is touched). Nothing else existing is changed or dropped.
--
-- Model
--   profiles (owner) ─< learning_media ─< learning_media_subjects   >── subjects        (related subjects)
--                                     ├─< learning_media_units      >── learning_units  (related units)
--                                     ├─< learning_media_classrooms >── classrooms      (target rooms)
--                                     └─< learning_media_views      >── students        (who opened it)
--   learning_media_embed_hosts: the allowlist of sites that may be shown inside an iframe.
--
-- A media item is written ONCE and reaches students through its audience:
--   'classrooms'  the rooms listed in learning_media_classrooms
--   'subjects'    every room linked (subject_classrooms) to a subject in learning_media_subjects
--   'school'      every approved student — only an admin may choose this (checked in RLS)
--
-- Security model
--   * Only the owner (owner_id = auth.uid(), a teacher or admin) reads or writes the item, its
--     links and its analytics. A subject link needs teaches_subject(); a unit link needs the unit's
--     subject to be taught by the caller; a classroom target must be the caller's own classroom or a
--     room linked to a subject the caller teaches. Regular teachers cannot reach other teachers'
--     rooms or the whole school.
--   * A student reads an item only when status = 'published' AND the audience reaches them, through
--     student_can_view_learning_media() (identity from my_student_id(), i.e. only after a teacher
--     approved the account link). Draft, hidden and archived items are unreadable by direct id.
--   * URL: https only, no user-info ('@'), no spaces, max 2000 chars — checked by a CHECK constraint,
--     so javascript:, data:, http: and friends can never be stored. 'embed' mode is accepted only
--     when the URL's host is in learning_media_embed_hosts (trigger); everything else is 'external'
--     (opened in a new tab). There is no HTML/script column: nothing a teacher types runs in the
--     app's origin. The app never appends tokens or student data to the URL.
--   * Opening is recorded only through open_learning_media() (server-stamped, checks visibility);
--     students cannot insert or edit rows directly. Opening a media item never changes scores,
--     submissions or attendance, and nothing here records "finished" or "passed" — no game result is
--     received.
--   * Covers: private bucket 'learning-media', path '<owner uid>/<random>.<ext>', images only, 2 MB.
--     A student reads a cover only when it belongs to an item they can see; the app uses short-lived
--     signed URLs.
--   * Notifications: one 'media_published' notice per student per item ever (dedupe 'media:<id>'),
--     only to approved, active students the audience reaches; the trigger never blocks publishing.
--   * Items are never hard-deleted by the app (no delete policy on learning_media): archive instead.
--   * Re-runnable: one transaction; if-not-exists / or-replace; each of THIS file's policies and
--     triggers is dropped-if-exists before it is created.

begin;

do $$
begin
  if to_regprocedure('public.my_student_id()') is null or to_regprocedure('public.is_my_classroom(uuid)') is null then
    raise exception '0045 needs 0011_student_portal_read_access.sql — run it first';
  end if;
  if to_regclass('public.notifications') is null then
    raise exception '0045 needs 0029_notifications.sql (public.notifications) — run it first';
  end if;
  if to_regprocedure('public.teaches_subject(uuid)') is null or to_regclass('public.learning_units') is null then
    raise exception '0045 needs 0043_learning_content.sql — run it first';
  end if;
  if to_regprocedure('public.learning_notify_day()') is null then
    raise exception '0045 needs 0044_learning_notifications.sql — run it first';
  end if;
end $$;

-- ==================================================
-- Helpers
-- ==================================================

-- Host of an https URL in lower case, or NULL when the URL is not a plain https URL.
create or replace function public.learning_media_url_host(p_url text)
returns text
language sql
immutable
set search_path = pg_temp
as $$
  select lower(substring(p_url from '^https://([A-Za-z0-9.-]+)(?::[0-9]{1,5})?(?:[/?#]|$)'))
$$;
grant execute on function public.learning_media_url_host(text) to authenticated;

create or replace function public.is_staff_member()
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher', 'admin'))
$$;
revoke all on function public.is_staff_member() from public, anon;
grant execute on function public.is_staff_member() to authenticated;

create or replace function public.is_admin_member()
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
$$;
revoke all on function public.is_admin_member() from public, anon;
grant execute on function public.is_admin_member() to authenticated;

-- A classroom the caller may publish to: their own room, or a room linked to a subject they teach.
create or replace function public.can_target_classroom(p_classroom_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.classrooms c where c.id = p_classroom_id and c.teacher_id = auth.uid())
      or exists (
        select 1 from public.subject_classrooms sc
        join public.subjects s on s.id = sc.subject_id
        where sc.classroom_id = p_classroom_id and s.teacher_id = auth.uid()
      )
$$;
revoke all on function public.can_target_classroom(uuid) from public, anon;
grant execute on function public.can_target_classroom(uuid) to authenticated;

-- ==================================================
-- Embed allowlist (iframe only for these hosts; anything else opens in a new tab)
-- ==================================================

create table if not exists public.learning_media_embed_hosts (
  host text primary key check (host ~ '^[a-z0-9.-]{3,253}$'),
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now()
);

insert into public.learning_media_embed_hosts (host, note) values
  ('wordwall.net', 'Wordwall'),
  ('www.geogebra.org', 'GeoGebra'),
  ('phet.colorado.edu', 'PhET Simulations'),
  ('learningapps.org', 'LearningApps'),
  ('scratch.mit.edu', 'Scratch'),
  ('view.genial.ly', 'Genially'),
  ('www.canva.com', 'Canva (เผยแพร่แบบฝัง)'),
  ('docs.google.com', 'Google Slides / Forms (เผยแพร่แบบฝัง)')
on conflict (host) do nothing;

alter table public.learning_media_embed_hosts enable row level security;
drop policy if exists "learning_media_embed_hosts_select" on public.learning_media_embed_hosts;
create policy "learning_media_embed_hosts_select" on public.learning_media_embed_hosts for select to authenticated
  using (true);
drop policy if exists "learning_media_embed_hosts_admin_write" on public.learning_media_embed_hosts;
create policy "learning_media_embed_hosts_admin_write" on public.learning_media_embed_hosts for all to authenticated
  using (public.is_admin_member()) with check (public.is_admin_member());
revoke all on public.learning_media_embed_hosts from anon;
grant select, insert, update, delete on public.learning_media_embed_hosts to authenticated;

-- ==================================================
-- learning_media
-- ==================================================

create table if not exists public.learning_media (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text check (description is null or char_length(description) <= 4000),
  how_to_use text check (how_to_use is null or char_length(how_to_use) <= 4000),
  objectives text[] not null default '{}' check (cardinality(objectives) <= 20),
  category text not null default 'other' check (category in (
    'educational_game', 'interactive_media', 'simulation', 'virtual_museum', 'web_app',
    'quiz_game', 'interactive_presentation', 'learning_website', 'other'
  )),
  url text not null check (
    char_length(url) <= 2000
    and url ~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'
  ),
  display_mode text not null default 'external' check (display_mode in ('external', 'embed')),
  cover_path text check (cover_path is null or char_length(cover_path) <= 300),
  audience text not null default 'classrooms' check (audience in ('classrooms', 'subjects', 'school')),
  featured boolean not null default false,
  sort_order integer not null default 0,
  status text not null default 'draft' check (status in ('draft', 'published', 'hidden', 'archived')),
  published_at timestamptz,
  publisher_name text check (publisher_name is null or char_length(publisher_name) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists learning_media_owner_idx on public.learning_media (owner_id, sort_order);
create index if not exists learning_media_published_idx on public.learning_media (status, published_at desc);

drop trigger if exists set_learning_media_updated_at on public.learning_media;
create trigger set_learning_media_updated_at
  before update on public.learning_media
  for each row execute function public.set_updated_at();

-- Server-side guards: embed host allowlist, publisher name snapshot, published_at stamp.
create or replace function public.learning_media_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- checked when the link or the mode is set, not on every update: if an admin later removes a host,
  -- the owner can still hide or archive the item (the app then shows it as a new-tab link)
  if new.display_mode = 'embed'
     and (tg_op = 'INSERT' or new.url is distinct from old.url or new.display_mode is distinct from old.display_mode)
     and not exists (
       select 1 from public.learning_media_embed_hosts h where h.host = public.learning_media_url_host(new.url)
     ) then
    raise exception 'เว็บไซต์นี้ยังไม่อยู่ในรายการที่ฝังในหน้าเว็บได้ — ใช้แบบเปิดในแท็บใหม่' using errcode = '22023';
  end if;
  if tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id or new.publisher_name is null then
    select coalesce(nullif(btrim(p.display_name), ''), 'ครูผู้สอน') into new.publisher_name
      from public.profiles p where p.id = new.owner_id;
  end if;
  if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
    new.published_at := now();
  end if;
  return new;
end;
$$;
revoke all on function public.learning_media_guard() from public, anon, authenticated;
drop trigger if exists learning_media_guard on public.learning_media;
create trigger learning_media_guard
  before insert or update on public.learning_media
  for each row execute function public.learning_media_guard();

-- ==================================================
-- Links and targets
-- ==================================================

create table if not exists public.learning_media_subjects (
  media_id uuid not null references public.learning_media (id) on delete cascade,
  subject_id uuid not null references public.subjects (id) on delete cascade,
  subject_name text check (subject_name is null or char_length(subject_name) <= 300),
  created_at timestamptz not null default now(),
  primary key (media_id, subject_id)
);
create index if not exists learning_media_subjects_subject_idx on public.learning_media_subjects (subject_id);

create or replace function public.learning_media_subjects_take_name()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  select s.name into new.subject_name from public.subjects s where s.id = new.subject_id;
  return new;
end;
$$;
revoke all on function public.learning_media_subjects_take_name() from public, anon, authenticated;
drop trigger if exists learning_media_subjects_take_name on public.learning_media_subjects;
create trigger learning_media_subjects_take_name
  before insert or update on public.learning_media_subjects
  for each row execute function public.learning_media_subjects_take_name();

create table if not exists public.learning_media_units (
  media_id uuid not null references public.learning_media (id) on delete cascade,
  unit_id uuid not null references public.learning_units (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (media_id, unit_id)
);
create index if not exists learning_media_units_unit_idx on public.learning_media_units (unit_id);

create table if not exists public.learning_media_classrooms (
  media_id uuid not null references public.learning_media (id) on delete cascade,
  classroom_id uuid not null references public.classrooms (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (media_id, classroom_id)
);
create index if not exists learning_media_classrooms_classroom_idx on public.learning_media_classrooms (classroom_id);

-- ==================================================
-- Opening history (one row per student and item)
-- ==================================================

create table if not exists public.learning_media_views (
  media_id uuid not null references public.learning_media (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  open_count integer not null default 1 check (open_count >= 1),
  first_opened_at timestamptz not null default now(),
  last_opened_at timestamptz not null default now(),
  primary key (media_id, student_id)
);
create index if not exists learning_media_views_student_idx on public.learning_media_views (student_id, last_opened_at desc);

-- ==================================================
-- Visibility
-- ==================================================

create or replace function public.student_can_view_learning_media(p_media_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select public.my_student_id() is not null and exists (
    select 1 from public.learning_media m
    where m.id = p_media_id
      and m.status = 'published'
      and (
        m.audience = 'school'
        or (m.audience = 'classrooms' and exists (
              select 1 from public.learning_media_classrooms mc
              where mc.media_id = m.id and public.is_my_classroom(mc.classroom_id)))
        or (m.audience = 'subjects' and exists (
              select 1 from public.learning_media_subjects ms
              join public.subject_classrooms sc on sc.subject_id = ms.subject_id
              where ms.media_id = m.id and public.is_my_classroom(sc.classroom_id)))
      )
  )
$$;
revoke all on function public.student_can_view_learning_media(uuid) from public, anon;
grant execute on function public.student_can_view_learning_media(uuid) to authenticated;

create or replace function public.owns_learning_media(p_media_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.learning_media m where m.id = p_media_id and m.owner_id = auth.uid())
$$;
revoke all on function public.owns_learning_media(uuid) from public, anon;
grant execute on function public.owns_learning_media(uuid) to authenticated;

-- ==================================================
-- RLS
-- ==================================================

alter table public.learning_media enable row level security;
alter table public.learning_media_subjects enable row level security;
alter table public.learning_media_units enable row level security;
alter table public.learning_media_classrooms enable row level security;
alter table public.learning_media_views enable row level security;

drop policy if exists "learning_media_select_owner" on public.learning_media;
create policy "learning_media_select_owner" on public.learning_media for select to authenticated
  using (owner_id = auth.uid());
drop policy if exists "learning_media_select_student" on public.learning_media;
create policy "learning_media_select_student" on public.learning_media for select to authenticated
  using (public.student_can_view_learning_media(id));
drop policy if exists "learning_media_insert_owner" on public.learning_media;
create policy "learning_media_insert_owner" on public.learning_media for insert to authenticated
  with check (
    owner_id = auth.uid() and public.is_staff_member()
    and (audience <> 'school' or public.is_admin_member())
  );
drop policy if exists "learning_media_update_owner" on public.learning_media;
create policy "learning_media_update_owner" on public.learning_media for update to authenticated
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid() and public.is_staff_member()
    and (audience <> 'school' or public.is_admin_member())
  );

drop policy if exists "learning_media_subjects_owner" on public.learning_media_subjects;
create policy "learning_media_subjects_owner" on public.learning_media_subjects for all to authenticated
  using (public.owns_learning_media(media_id))
  with check (public.owns_learning_media(media_id) and public.teaches_subject(subject_id));
drop policy if exists "learning_media_subjects_student" on public.learning_media_subjects;
create policy "learning_media_subjects_student" on public.learning_media_subjects for select to authenticated
  using (public.student_can_view_learning_media(media_id));

drop policy if exists "learning_media_units_owner" on public.learning_media_units;
create policy "learning_media_units_owner" on public.learning_media_units for all to authenticated
  using (public.owns_learning_media(media_id))
  with check (
    public.owns_learning_media(media_id)
    and exists (select 1 from public.learning_units u where u.id = unit_id and public.teaches_subject(u.subject_id))
  );
drop policy if exists "learning_media_units_student" on public.learning_media_units;
create policy "learning_media_units_student" on public.learning_media_units for select to authenticated
  using (public.student_can_view_learning_media(media_id) and public.student_can_view_learning_unit(unit_id));

drop policy if exists "learning_media_classrooms_owner" on public.learning_media_classrooms;
create policy "learning_media_classrooms_owner" on public.learning_media_classrooms for all to authenticated
  using (public.owns_learning_media(media_id))
  with check (public.owns_learning_media(media_id) and public.can_target_classroom(classroom_id));
-- students never read the target list (it would reveal other rooms); visibility is enough.

drop policy if exists "learning_media_views_student" on public.learning_media_views;
create policy "learning_media_views_student" on public.learning_media_views for select to authenticated
  using (student_id = public.my_student_id());
drop policy if exists "learning_media_views_owner" on public.learning_media_views;
create policy "learning_media_views_owner" on public.learning_media_views for select to authenticated
  using (public.owns_learning_media(media_id));

revoke all on public.learning_media, public.learning_media_subjects, public.learning_media_units,
  public.learning_media_classrooms, public.learning_media_views from anon;
grant select, insert, update on public.learning_media to authenticated;
grant select, insert, update, delete on public.learning_media_subjects, public.learning_media_units,
  public.learning_media_classrooms to authenticated;
grant select on public.learning_media_views to authenticated;
revoke insert, update, delete, truncate on public.learning_media_views from authenticated;

-- ==================================================
-- RPC: a student opens an item (the only way a view row is written)
-- ==================================================

create or replace function public.open_learning_media(p_media_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_student uuid := public.my_student_id();
begin
  if v_student is null then
    return; -- teachers previewing, or unlinked accounts: nothing is recorded
  end if;
  if not public.student_can_view_learning_media(p_media_id) then
    raise exception 'ไม่พบสื่อนี้ หรือสื่อยังไม่ได้เผยแพร่' using errcode = '42501';
  end if;
  insert into public.learning_media_views (media_id, student_id)
  values (p_media_id, v_student)
  on conflict (media_id, student_id) do update
    set open_count = public.learning_media_views.open_count + 1,
        last_opened_at = now();
end;
$$;
revoke all on function public.open_learning_media(uuid) from public, anon;
grant execute on function public.open_learning_media(uuid) to authenticated;

-- ==================================================
-- RPC: per-classroom statistics for the owner's item
-- eligible = active approved students of the room; opened = those with a view row.
-- ==================================================

create or replace function public.learning_media_classroom_stats(p_media_id uuid)
returns table (
  classroom_id uuid,
  classroom_name text,
  eligible_students integer,
  opened_students integer,
  open_count integer,
  last_opened_at timestamptz
)
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  with m as (
    select * from public.learning_media where id = p_media_id and owner_id = auth.uid()
  ),
  rooms as (
    select mc.classroom_id from m join public.learning_media_classrooms mc on mc.media_id = m.id
     where m.audience = 'classrooms'
    union
    select sc.classroom_id from m
      join public.learning_media_subjects ms on ms.media_id = m.id
      join public.subject_classrooms sc on sc.subject_id = ms.subject_id
     where m.audience = 'subjects'
    union
    select v_room.classroom_id from m
      join public.learning_media_views v on v.media_id = m.id
      join public.classroom_students v_room on v_room.student_id = v.student_id
     where m.audience = 'school'
  )
  select r.classroom_id, c.name,
         count(distinct st.id) filter (where st.status = 'active' and st.linked_profile_id is not null)::integer,
         count(distinct v.student_id)::integer,
         coalesce(sum(v.open_count), 0)::integer,
         max(v.last_opened_at)
    from rooms r
    join public.classrooms c on c.id = r.classroom_id
    left join public.classroom_students cs on cs.classroom_id = r.classroom_id
    left join public.students st on st.id = cs.student_id
    left join public.learning_media_views v on v.media_id = p_media_id and v.student_id = st.id
   where public.can_target_classroom(r.classroom_id) or public.is_admin_member()
   group by r.classroom_id, c.name
   order by c.name
$$;
revoke all on function public.learning_media_classroom_stats(uuid) from public, anon;
grant execute on function public.learning_media_classroom_stats(uuid) to authenticated;

-- ==================================================
-- Notifications: 'media_published' (superset of 0029 + 0044 values)
-- ==================================================

do $$
declare
  r record;
begin
  for r in
    select conname from pg_constraint
     where conrelid = 'public.notifications'::regclass and contype = 'c'
       and (pg_get_constraintdef(oid) ilike '%notification_type%' or pg_get_constraintdef(oid) ilike '%entity_type%')
  loop
    execute format('alter table public.notifications drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.notifications add constraint notifications_notification_type_check check (notification_type in (
  'assignment_submitted',
  'assignment_resubmitted',
  'link_request',
  'deadline_teacher',
  'link_approved',
  'link_rejected',
  'assignment_published',
  'submission_graded',
  'deadline_student',
  'lesson_published',
  'material_added',
  'announcement_published',
  -- 0045
  'media_published'
));

alter table public.notifications add constraint notifications_entity_type_check check (entity_type in (
  'assignment_submission',
  'assignment',
  'student_link_request',
  'learning_unit',
  'learning_lesson',
  'course_announcement',
  -- 0045
  'learning_media'
));

-- Recipients of a published item (optionally only one room). Never callable by clients.
create or replace function public.learning_notify_media(p_media_id uuid, p_only_classroom uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_media record;
begin
  select m.id, m.title, m.category, m.audience, m.status into v_media from public.learning_media m where m.id = p_media_id;
  if not found or v_media.status <> 'published' then return; end if;

  insert into public.notifications (recipient_user_id, actor_user_id, notification_type, title, body, entity_type, entity_id, metadata, dedupe_key)
  select distinct on (st.linked_profile_id)
         st.linked_profile_id, auth.uid(), 'media_published', 'มีสื่อการเรียนรู้ใหม่',
         left('“' || v_media.title || '”', 500),
         'learning_media', v_media.id,
         jsonb_build_object('media_id', v_media.id, 'media_title', v_media.title, 'category', v_media.category),
         'media:' || v_media.id
    from public.students st
    join public.profiles p on p.id = st.linked_profile_id
    join public.classroom_students cs on cs.student_id = st.id
   where st.status = 'active'
     and (p_only_classroom is null or cs.classroom_id = p_only_classroom)
     and (
       v_media.audience = 'school'
       or (v_media.audience = 'classrooms' and exists (
             select 1 from public.learning_media_classrooms mc where mc.media_id = v_media.id and mc.classroom_id = cs.classroom_id))
       or (v_media.audience = 'subjects' and exists (
             select 1 from public.learning_media_subjects ms
             join public.subject_classrooms sc on sc.subject_id = ms.subject_id
             where ms.media_id = v_media.id and sc.classroom_id = cs.classroom_id))
     )
   order by st.linked_profile_id
  on conflict on constraint notifications_recipient_dedupe_key do nothing;
end;
$$;
revoke all on function public.learning_notify_media(uuid, uuid) from public, anon, authenticated;

create or replace function public.notify_on_learning_media()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    if new.status = 'published' and (
         tg_op = 'INSERT' or old.status is distinct from 'published' or old.audience is distinct from new.audience
       ) then
      perform public.learning_notify_media(new.id, null);
    end if;
  exception when others then
    raise warning 'notify_on_learning_media skipped: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.notify_on_learning_media() from public, anon, authenticated;
drop trigger if exists notify_on_learning_media on public.learning_media;
create trigger notify_on_learning_media
  after insert or update of status, audience on public.learning_media
  for each row execute function public.notify_on_learning_media();

-- a room (or a subject) is added to an item that is already published
create or replace function public.notify_on_learning_media_target()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    if tg_table_name = 'learning_media_classrooms' then
      perform public.learning_notify_media(new.media_id, new.classroom_id);
    else
      perform public.learning_notify_media(new.media_id, null);
    end if;
  exception when others then
    raise warning 'notify_on_learning_media_target skipped: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.notify_on_learning_media_target() from public, anon, authenticated;
drop trigger if exists notify_on_learning_media_classroom on public.learning_media_classrooms;
create trigger notify_on_learning_media_classroom
  after insert on public.learning_media_classrooms
  for each row execute function public.notify_on_learning_media_target();
drop trigger if exists notify_on_learning_media_subject on public.learning_media_subjects;
create trigger notify_on_learning_media_subject
  after insert on public.learning_media_subjects
  for each row execute function public.notify_on_learning_media_target();

-- ==================================================
-- Storage: private bucket 'learning-media' for covers
-- ==================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('learning-media', 'learning-media', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create or replace function public.student_can_read_media_cover(p_object_name text)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.learning_media m
    where m.cover_path = p_object_name and public.student_can_view_learning_media(m.id)
  )
$$;
revoke all on function public.student_can_read_media_cover(text) from public, anon;
grant execute on function public.student_can_read_media_cover(text) to authenticated;

drop policy if exists "learning_media_cover_insert_staff" on storage.objects;
create policy "learning_media_cover_insert_staff" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'learning-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_staff_member()
  );
drop policy if exists "learning_media_cover_select_owner" on storage.objects;
create policy "learning_media_cover_select_owner" on storage.objects for select to authenticated
  using (bucket_id = 'learning-media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "learning_media_cover_update_owner" on storage.objects;
create policy "learning_media_cover_update_owner" on storage.objects for update to authenticated
  using (bucket_id = 'learning-media' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'learning-media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "learning_media_cover_delete_owner" on storage.objects;
create policy "learning_media_cover_delete_owner" on storage.objects for delete to authenticated
  using (bucket_id = 'learning-media' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "learning_media_cover_select_student" on storage.objects;
create policy "learning_media_cover_select_student" on storage.objects for select to authenticated
  using (bucket_id = 'learning-media' and public.student_can_read_media_cover(name));

commit;
