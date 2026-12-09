-- Student Learning Portal V2 — Phase 3: learning content (units, lessons, content blocks),
-- per-classroom publishing, student progress and course announcements.
--
-- NOT applied to Production. Run only with the owner's approval (see
-- docs/student-portal-v2/PHASE_2_3.md). Purely ADDITIVE: new tables, new helper functions, new
-- policies, one new private storage bucket. No existing table, policy, function or row is changed,
-- and nothing is dropped. The 0015 "lessons"/"lesson_resources" tables keep working untouched;
-- the student portal shows them next to the new units as "บทเรียนเดิม".
--
-- Model
--   subjects (0002) ─< learning_units ─< learning_lessons ─< learning_blocks
--                         │                     └──< student_learning_progress >── students (0001)
--                         └─< learning_unit_classrooms >── classrooms (0001)   (where a unit is published)
--   subjects (0002) ─< course_announcements (optional classroom_id)
--
-- Content is written once per SUBJECT and published to any of the subject's classrooms
-- (learning_unit_classrooms), so a teacher who teaches the same subject to several rooms never
-- rebuilds it per room, and can still publish to one room first or schedule it (available_from).
--
-- Security model (same patterns as 0011/0013/0015)
--   * Teacher: the owner of the subject (subjects.teacher_id = auth.uid()) manages its content.
--     A classroom target must be linked to the subject (subject_classrooms).
--   * Student: identity is my_student_id()/is_my_classroom() (0011) — only ever set after the
--     teacher approved the account link, so an unapproved account sees nothing.
--     A student reads a unit only when unit.status = 'published' AND it is published to a classroom
--     they belong to (and available_from has passed); a lesson only when lesson.status = 'published'
--     and its unit is readable; blocks and files only through a readable lesson. Draft, hidden and
--     archived content is unreadable by direct URL/id because the check is in RLS, not the UI.
--   * Files: private bucket 'learning-files', path '<teacher_id>/<subject_id>/<random>'. A student
--     can read an object only if a readable block (or a readable unit's cover) points at it; the
--     app hands out short-lived signed URLs. A block may only point at a file in the subject
--     owner's own folder, so nobody can expose another teacher's file by referencing its path.
--   * Progress is written only through mark_learning_lesson() (server-stamped times, checks the
--     lesson is readable), never by direct insert/update.
--   * Units and lessons are never hard-deleted by the app (no delete policy): archive instead, so
--     student progress is never lost by editing or archiving. Blocks can be deleted.
--   * Re-runnable: one transaction; tables/functions use if-not-exists/or-replace and each of THIS
--     file's own policies is dropped-if-exists before it is created (no other policy is touched).
--   * Uploaded VIDEO is not supported: the bucket accepts no video MIME type and no block kind
--     stores a video file (the app keeps "อัปโหลดวิดีโอ" behind a feature flag that is off).

begin;

-- ==================================================
-- Helpers (SECURITY DEFINER, narrow, same style as 0015)
-- ==================================================

create or replace function public.teaches_subject(p_subject_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.subjects s where s.id = p_subject_id and s.teacher_id = auth.uid())
$$;
revoke all on function public.teaches_subject(uuid) from public, anon;
grant execute on function public.teaches_subject(uuid) to authenticated;

-- ==================================================
-- learning_units
-- ==================================================

create table if not exists public.learning_units (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text check (description is null or char_length(description) <= 4000),
  objectives text[] not null default '{}' check (cardinality(objectives) <= 30),
  cover_path text check (cover_path is null or char_length(cover_path) <= 300),
  sort_order integer not null default 0,
  status text not null default 'draft' check (status in ('draft', 'published', 'hidden', 'archived')),
  published_at timestamptz,
  copied_from uuid references public.learning_units (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists learning_units_subject_idx on public.learning_units (subject_id, sort_order);

drop trigger if exists set_learning_units_updated_at on public.learning_units;
create trigger set_learning_units_updated_at
  before update on public.learning_units
  for each row execute function public.set_updated_at();

-- ==================================================
-- learning_lessons (subject_id is copied from the unit by a trigger, for policies and indexes)
-- ==================================================

create table if not exists public.learning_lessons (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.learning_units (id) on delete cascade,
  subject_id uuid not null references public.subjects (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  summary text check (summary is null or char_length(summary) <= 4000),
  sort_order integer not null default 0,
  status text not null default 'draft' check (status in ('draft', 'published', 'hidden', 'archived')),
  published_at timestamptz,
  copied_from uuid references public.learning_lessons (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists learning_lessons_unit_idx on public.learning_lessons (unit_id, sort_order);
create index if not exists learning_lessons_subject_idx on public.learning_lessons (subject_id);

create or replace function public.learning_lessons_take_subject()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  select u.subject_id into new.subject_id from public.learning_units u where u.id = new.unit_id;
  if new.subject_id is null then
    raise exception 'learning unit not found' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke all on function public.learning_lessons_take_subject() from public, anon, authenticated;

drop trigger if exists learning_lessons_take_subject on public.learning_lessons;
create trigger learning_lessons_take_subject
  before insert or update of unit_id, subject_id on public.learning_lessons
  for each row execute function public.learning_lessons_take_subject();

drop trigger if exists set_learning_lessons_updated_at on public.learning_lessons;
create trigger set_learning_lessons_updated_at
  before update on public.learning_lessons
  for each row execute function public.set_updated_at();

-- ==================================================
-- learning_blocks — the content of a lesson, any number, any order
-- ==================================================

create table if not exists public.learning_blocks (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.learning_lessons (id) on delete cascade,
  kind text not null check (kind in ('text', 'youtube', 'video_url', 'pdf', 'image', 'presentation', 'link', 'document', 'assignment')),
  title text check (title is null or char_length(title) <= 200),
  -- Plain text. The app renders it as text (paragraphs and "- " bullets), never as HTML.
  body text check (body is null or char_length(body) <= 20000),
  url text check (url is null or (char_length(url) <= 2000 and url ~* '^https://')),
  file_path text check (file_path is null or char_length(file_path) <= 300),
  file_name text check (file_name is null or char_length(file_name) <= 200),
  mime_type text check (mime_type is null or char_length(mime_type) <= 120),
  file_size bigint check (file_size is null or file_size between 0 and 26214400),
  assignment_id uuid references public.assignments (id) on delete set null,
  sort_order integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint learning_blocks_shape check (
    case kind
      when 'text' then body is not null and url is null and file_path is null and assignment_id is null
      -- YouTube only: the player is always built from the 11-character id, never from the raw URL.
      when 'youtube' then file_path is null and url ~* '^https://(www\.|m\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com)/'
      -- Approved video hosts only (embedded through their own player URLs).
      when 'video_url' then file_path is null and url ~* '^https://(drive\.google\.com|vimeo\.com|player\.vimeo\.com)/'
      when 'link' then url is not null and file_path is null
      when 'image' then file_path is not null and url is null
      when 'pdf' then (file_path is null) <> (url is null)
      when 'presentation' then (file_path is null) <> (url is null)
      when 'document' then (file_path is null) <> (url is null)
      when 'assignment' then url is null and file_path is null
      else false
    end
  )
);
create index if not exists learning_blocks_lesson_idx on public.learning_blocks (lesson_id, sort_order);
create index if not exists learning_blocks_file_idx on public.learning_blocks (file_path) where file_path is not null;

drop trigger if exists set_learning_blocks_updated_at on public.learning_blocks;
create trigger set_learning_blocks_updated_at
  before update on public.learning_blocks
  for each row execute function public.set_updated_at();

-- ==================================================
-- learning_unit_classrooms — where a unit is published (and from when)
-- ==================================================

create table if not exists public.learning_unit_classrooms (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.learning_units (id) on delete cascade,
  classroom_id uuid not null references public.classrooms (id) on delete cascade,
  available_from timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (unit_id, classroom_id)
);
create index if not exists learning_unit_classrooms_classroom_idx on public.learning_unit_classrooms (classroom_id);

-- ==================================================
-- student_learning_progress — per student, per lesson, per classroom (the enrollment context)
-- ==================================================

create table if not exists public.student_learning_progress (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  lesson_id uuid not null references public.learning_lessons (id) on delete cascade,
  classroom_id uuid not null references public.classrooms (id) on delete cascade,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  first_opened_at timestamptz not null default now(),
  last_opened_at timestamptz not null default now(),
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (student_id, lesson_id, classroom_id)
);
create index if not exists student_learning_progress_lesson_idx on public.student_learning_progress (lesson_id);

-- ==================================================
-- course_announcements — per subject; classroom_id null = every classroom of the subject
-- ==================================================

create table if not exists public.course_announcements (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects (id) on delete cascade,
  classroom_id uuid references public.classrooms (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  body text check (body is null or char_length(body) <= 4000),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  pinned boolean not null default false,
  published_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists course_announcements_subject_idx on public.course_announcements (subject_id, published_at desc);

drop trigger if exists set_course_announcements_updated_at on public.course_announcements;
create trigger set_course_announcements_updated_at
  before update on public.course_announcements
  for each row execute function public.set_updated_at();

-- ==================================================
-- Visibility helpers
-- ==================================================

create or replace function public.teaches_learning_lesson(p_lesson_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.learning_lessons l
    join public.subjects s on s.id = l.subject_id
    where l.id = p_lesson_id and s.teacher_id = auth.uid()
  )
$$;
revoke all on function public.teaches_learning_lesson(uuid) from public, anon;
grant execute on function public.teaches_learning_lesson(uuid) to authenticated;

-- Is this unit published to classroom p_classroom_id right now (and is that classroom still
-- linked to the unit's subject)?
create or replace function public.learning_unit_live_in(p_unit_id uuid, p_classroom_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.learning_units u
    join public.learning_unit_classrooms uc on uc.unit_id = u.id
    join public.subject_classrooms sc on sc.subject_id = u.subject_id and sc.classroom_id = uc.classroom_id
    where u.id = p_unit_id
      and u.status = 'published'
      and uc.classroom_id = p_classroom_id
      and (uc.available_from is null or uc.available_from <= now())
  )
$$;
revoke all on function public.learning_unit_live_in(uuid, uuid) from public, anon;
grant execute on function public.learning_unit_live_in(uuid, uuid) to authenticated;

create or replace function public.student_can_view_learning_unit(p_unit_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.learning_unit_classrooms uc
    where uc.unit_id = p_unit_id
      and public.is_my_classroom(uc.classroom_id)
      and public.learning_unit_live_in(p_unit_id, uc.classroom_id)
  )
$$;
revoke all on function public.student_can_view_learning_unit(uuid) from public, anon;
grant execute on function public.student_can_view_learning_unit(uuid) to authenticated;

create or replace function public.student_can_view_learning_lesson(p_lesson_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.learning_lessons l
    where l.id = p_lesson_id
      and l.status = 'published'
      and public.student_can_view_learning_unit(l.unit_id)
  )
$$;
revoke all on function public.student_can_view_learning_lesson(uuid) from public, anon;
grant execute on function public.student_can_view_learning_lesson(uuid) to authenticated;

-- A block may point only at a file in the subject owner's own folder, and only at an assignment
-- of the same subject.
create or replace function public.learning_block_refs_ok(p_lesson_id uuid, p_file_path text, p_assignment_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select
    (p_file_path is null or exists (
      select 1 from public.learning_lessons l join public.subjects s on s.id = l.subject_id
      where l.id = p_lesson_id and split_part(p_file_path, '/', 1) = s.teacher_id::text
        and p_file_path !~ '(^|/)\.\.?(/|$)'
    ))
    and (p_assignment_id is null or exists (
      select 1 from public.learning_lessons l join public.assignments a on a.subject_id = l.subject_id
      where l.id = p_lesson_id and a.id = p_assignment_id
    ))
$$;
revoke all on function public.learning_block_refs_ok(uuid, text, uuid) from public, anon;
grant execute on function public.learning_block_refs_ok(uuid, text, uuid) to authenticated;

-- ==================================================
-- RLS
-- ==================================================

alter table public.learning_units enable row level security;
alter table public.learning_lessons enable row level security;
alter table public.learning_blocks enable row level security;
alter table public.learning_unit_classrooms enable row level security;
alter table public.student_learning_progress enable row level security;
alter table public.course_announcements enable row level security;

revoke all on public.learning_units, public.learning_lessons, public.learning_blocks,
  public.learning_unit_classrooms, public.student_learning_progress, public.course_announcements from anon;
-- Units, lessons and progress are never deleted by the app; progress is written only by the RPC.
revoke delete, truncate on public.learning_units, public.learning_lessons, public.course_announcements from authenticated;
revoke insert, update, delete, truncate on public.student_learning_progress from authenticated;

-- learning_units
drop policy if exists "learning_units_select_teacher" on public.learning_units;
create policy "learning_units_select_teacher" on public.learning_units for select
  using (public.teaches_subject(subject_id));
drop policy if exists "learning_units_select_student" on public.learning_units;
create policy "learning_units_select_student" on public.learning_units for select
  using (public.student_can_view_learning_unit(id));
drop policy if exists "learning_units_insert_teacher" on public.learning_units;
create policy "learning_units_insert_teacher" on public.learning_units for insert
  with check (
    public.teaches_subject(subject_id) and created_by = auth.uid()
    and (cover_path is null or split_part(cover_path, '/', 1) = auth.uid()::text)
  );
drop policy if exists "learning_units_update_teacher" on public.learning_units;
create policy "learning_units_update_teacher" on public.learning_units for update
  using (public.teaches_subject(subject_id))
  with check (
    public.teaches_subject(subject_id)
    and (cover_path is null or split_part(cover_path, '/', 1) = auth.uid()::text)
  );

-- learning_lessons
drop policy if exists "learning_lessons_select_teacher" on public.learning_lessons;
create policy "learning_lessons_select_teacher" on public.learning_lessons for select
  using (public.teaches_subject(subject_id));
drop policy if exists "learning_lessons_select_student" on public.learning_lessons;
create policy "learning_lessons_select_student" on public.learning_lessons for select
  using (public.student_can_view_learning_lesson(id));
drop policy if exists "learning_lessons_insert_teacher" on public.learning_lessons;
create policy "learning_lessons_insert_teacher" on public.learning_lessons for insert
  with check (public.teaches_subject(subject_id) and created_by = auth.uid());
drop policy if exists "learning_lessons_update_teacher" on public.learning_lessons;
create policy "learning_lessons_update_teacher" on public.learning_lessons for update
  using (public.teaches_subject(subject_id))
  with check (public.teaches_subject(subject_id));

-- learning_blocks
drop policy if exists "learning_blocks_select_teacher" on public.learning_blocks;
create policy "learning_blocks_select_teacher" on public.learning_blocks for select
  using (public.teaches_learning_lesson(lesson_id));
drop policy if exists "learning_blocks_select_student" on public.learning_blocks;
create policy "learning_blocks_select_student" on public.learning_blocks for select
  using (public.student_can_view_learning_lesson(lesson_id));
drop policy if exists "learning_blocks_insert_teacher" on public.learning_blocks;
create policy "learning_blocks_insert_teacher" on public.learning_blocks for insert
  with check (
    public.teaches_learning_lesson(lesson_id) and created_by = auth.uid()
    and public.learning_block_refs_ok(lesson_id, file_path, assignment_id)
  );
drop policy if exists "learning_blocks_update_teacher" on public.learning_blocks;
create policy "learning_blocks_update_teacher" on public.learning_blocks for update
  using (public.teaches_learning_lesson(lesson_id))
  with check (
    public.teaches_learning_lesson(lesson_id)
    and public.learning_block_refs_ok(lesson_id, file_path, assignment_id)
  );
drop policy if exists "learning_blocks_delete_teacher" on public.learning_blocks;
create policy "learning_blocks_delete_teacher" on public.learning_blocks for delete
  using (public.teaches_learning_lesson(lesson_id));

-- learning_unit_classrooms (teacher only; students never need the targeting rows)
drop policy if exists "learning_unit_classrooms_select_teacher" on public.learning_unit_classrooms;
create policy "learning_unit_classrooms_select_teacher" on public.learning_unit_classrooms for select
  using (exists (select 1 from public.learning_units u where u.id = unit_id and public.teaches_subject(u.subject_id)));
drop policy if exists "learning_unit_classrooms_insert_teacher" on public.learning_unit_classrooms;
create policy "learning_unit_classrooms_insert_teacher" on public.learning_unit_classrooms for insert
  with check (
    created_by = auth.uid()
    and exists (
      select 1 from public.learning_units u
      join public.subject_classrooms sc on sc.subject_id = u.subject_id and sc.classroom_id = learning_unit_classrooms.classroom_id
      where u.id = unit_id and public.teaches_subject(u.subject_id)
    )
  );
drop policy if exists "learning_unit_classrooms_update_teacher" on public.learning_unit_classrooms;
create policy "learning_unit_classrooms_update_teacher" on public.learning_unit_classrooms for update
  using (exists (select 1 from public.learning_units u where u.id = unit_id and public.teaches_subject(u.subject_id)))
  with check (
    exists (
      select 1 from public.learning_units u
      join public.subject_classrooms sc on sc.subject_id = u.subject_id and sc.classroom_id = learning_unit_classrooms.classroom_id
      where u.id = unit_id and public.teaches_subject(u.subject_id)
    )
  );
drop policy if exists "learning_unit_classrooms_delete_teacher" on public.learning_unit_classrooms;
create policy "learning_unit_classrooms_delete_teacher" on public.learning_unit_classrooms for delete
  using (exists (select 1 from public.learning_units u where u.id = unit_id and public.teaches_subject(u.subject_id)));

-- student_learning_progress (read only; written by mark_learning_lesson)
drop policy if exists "student_learning_progress_select_student" on public.student_learning_progress;
create policy "student_learning_progress_select_student" on public.student_learning_progress for select
  using (student_id = public.my_student_id());
drop policy if exists "student_learning_progress_select_teacher" on public.student_learning_progress;
create policy "student_learning_progress_select_teacher" on public.student_learning_progress for select
  using (public.teaches_learning_lesson(lesson_id));

-- course_announcements
drop policy if exists "course_announcements_select_teacher" on public.course_announcements;
create policy "course_announcements_select_teacher" on public.course_announcements for select
  using (public.teaches_subject(subject_id));
drop policy if exists "course_announcements_select_student" on public.course_announcements;
create policy "course_announcements_select_student" on public.course_announcements for select
  using (
    status = 'published'
    and (
      (classroom_id is null and public.is_my_subject(subject_id))
      or (classroom_id is not null and public.is_my_classroom(classroom_id) and exists (
        select 1 from public.subject_classrooms sc
        where sc.subject_id = course_announcements.subject_id and sc.classroom_id = course_announcements.classroom_id
      ))
    )
  );
drop policy if exists "course_announcements_insert_teacher" on public.course_announcements;
create policy "course_announcements_insert_teacher" on public.course_announcements for insert
  with check (
    public.teaches_subject(subject_id) and created_by = auth.uid()
    and (classroom_id is null or exists (
      select 1 from public.subject_classrooms sc
      where sc.subject_id = course_announcements.subject_id and sc.classroom_id = course_announcements.classroom_id
    ))
  );
drop policy if exists "course_announcements_update_teacher" on public.course_announcements;
create policy "course_announcements_update_teacher" on public.course_announcements for update
  using (public.teaches_subject(subject_id))
  with check (
    public.teaches_subject(subject_id)
    and (classroom_id is null or exists (
      select 1 from public.subject_classrooms sc
      where sc.subject_id = course_announcements.subject_id and sc.classroom_id = course_announcements.classroom_id
    ))
  );

-- ==================================================
-- RPCs
-- ==================================================

-- The student's own progress. p_action: 'open' (start / touch), 'complete', 'reset'.
-- Times are stamped here; the lesson must be readable to the caller in that classroom.
create or replace function public.mark_learning_lesson(p_lesson_id uuid, p_classroom_id uuid, p_action text)
returns public.student_learning_progress
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_student uuid := public.my_student_id();
  v_unit uuid;
  v_row public.student_learning_progress;
begin
  if v_student is null then
    raise exception 'not a linked student' using errcode = '42501';
  end if;
  if p_action not in ('open', 'complete', 'reset') then
    raise exception 'unknown action' using errcode = '22023';
  end if;
  select l.unit_id into v_unit from public.learning_lessons l where l.id = p_lesson_id and l.status = 'published';
  if v_unit is null or not public.is_my_classroom(p_classroom_id) or not public.learning_unit_live_in(v_unit, p_classroom_id) then
    raise exception 'lesson not available' using errcode = '42501';
  end if;

  insert into public.student_learning_progress as p (student_id, lesson_id, classroom_id, status, completed_at)
  values (v_student, p_lesson_id, p_classroom_id,
          case when p_action = 'complete' then 'completed' else 'in_progress' end,
          case when p_action = 'complete' then now() end)
  on conflict (student_id, lesson_id, classroom_id) do update set
    last_opened_at = now(),
    updated_at = now(),
    status = case p_action when 'complete' then 'completed' when 'reset' then 'in_progress' else p.status end,
    completed_at = case p_action when 'complete' then coalesce(p.completed_at, now()) when 'reset' then null else p.completed_at end
  returning * into v_row;
  return v_row;
end;
$$;
revoke all on function public.mark_learning_lesson(uuid, uuid, text) from public, anon;
grant execute on function public.mark_learning_lesson(uuid, uuid, text) to authenticated;

-- Copy a lesson (with its blocks) into a unit the caller owns. The copy starts as a draft.
-- An assignment link survives only inside the same subject. Files are shared, not duplicated
-- (they stay in the same teacher's folder).
create or replace function public.copy_learning_lesson(p_lesson_id uuid, p_target_unit_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_src public.learning_lessons;
  v_target_subject uuid;
  v_new uuid;
begin
  select * into v_src from public.learning_lessons where id = p_lesson_id;
  select subject_id into v_target_subject from public.learning_units where id = p_target_unit_id;
  if v_src.id is null or v_target_subject is null
     or not public.teaches_subject(v_src.subject_id) or not public.teaches_subject(v_target_subject) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  insert into public.learning_lessons (unit_id, subject_id, title, summary, sort_order, status, copied_from, created_by)
  values (p_target_unit_id, v_target_subject, v_src.title, v_src.summary,
          coalesce((select max(sort_order) + 1 from public.learning_lessons where unit_id = p_target_unit_id), 0),
          'draft', v_src.id, auth.uid())
  returning id into v_new;

  insert into public.learning_blocks (lesson_id, kind, title, body, url, file_path, file_name, mime_type, file_size, assignment_id, sort_order, created_by)
  select v_new, b.kind, b.title, b.body, b.url, b.file_path, b.file_name, b.mime_type, b.file_size,
         case when v_target_subject = v_src.subject_id then b.assignment_id end,
         b.sort_order, auth.uid()
  from public.learning_blocks b
  where b.lesson_id = v_src.id
    and (b.kind <> 'assignment' or v_target_subject = v_src.subject_id);
  return v_new;
end;
$$;
revoke all on function public.copy_learning_lesson(uuid, uuid) from public, anon;
grant execute on function public.copy_learning_lesson(uuid, uuid) to authenticated;

-- Copy a unit (lessons and blocks included) into a subject the caller teaches (the same subject
-- = "ทำสำเนา"). The copy is a draft and is published nowhere until the teacher chooses.
create or replace function public.copy_learning_unit(p_unit_id uuid, p_target_subject_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_src public.learning_units;
  v_new uuid;
  v_lesson record;
  v_new_lesson uuid;
begin
  select * into v_src from public.learning_units where id = p_unit_id;
  if v_src.id is null or not public.teaches_subject(v_src.subject_id) or not public.teaches_subject(p_target_subject_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  insert into public.learning_units (subject_id, title, description, objectives, cover_path, sort_order, status, copied_from, created_by)
  values (p_target_subject_id,
          case when p_target_subject_id = v_src.subject_id then left(v_src.title || ' (สำเนา)', 200) else v_src.title end,
          v_src.description, v_src.objectives, v_src.cover_path,
          coalesce((select max(sort_order) + 1 from public.learning_units where subject_id = p_target_subject_id), 0),
          'draft', v_src.id, auth.uid())
  returning id into v_new;

  for v_lesson in
    select id from public.learning_lessons where unit_id = v_src.id and status <> 'archived' order by sort_order, created_at
  loop
    v_new_lesson := public.copy_learning_lesson(v_lesson.id, v_new);
    -- keep the source order and publish state of each lesson inside the (draft) copy
    update public.learning_lessons n set sort_order = s.sort_order, status = s.status
    from public.learning_lessons s where n.id = v_new_lesson and s.id = v_lesson.id;
  end loop;
  return v_new;
end;
$$;
revoke all on function public.copy_learning_unit(uuid, uuid) from public, anon;
grant execute on function public.copy_learning_unit(uuid, uuid) to authenticated;

-- ==================================================
-- Storage: private bucket 'learning-files'
-- Path: '<teacher_id>/<subject_id>/<random file name>'. No video types (see header).
-- ==================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'learning-files',
  'learning-files',
  false,
  26214400,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/jpeg',
    'image/png',
    'image/webp'
  ]
)
on conflict (id) do nothing;

create or replace function public.student_can_read_learning_file(p_object_name text)
returns boolean
language sql
security definer
stable
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.learning_blocks b
    where b.file_path = p_object_name and public.student_can_view_learning_lesson(b.lesson_id)
  ) or exists (
    select 1 from public.learning_units u
    where u.cover_path = p_object_name and public.student_can_view_learning_unit(u.id)
  )
$$;
revoke all on function public.student_can_read_learning_file(text) from public, anon;
grant execute on function public.student_can_read_learning_file(text) to authenticated;

-- n-th folder segment as uuid, NULL (never an error) when missing or malformed — same reasoning
-- as lesson_files_path_lesson_id (0015).
create or replace function public.learning_files_path_uuid(p_object_name text, p_segment integer)
returns uuid
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v text;
begin
  v := (storage.foldername(p_object_name))[p_segment];
  if v is null then
    return null;
  end if;
  return v::uuid;
exception
  when invalid_text_representation then
    return null;
end;
$$;
revoke all on function public.learning_files_path_uuid(text, integer) from public, anon;
grant execute on function public.learning_files_path_uuid(text, integer) to authenticated;

-- Upload only into '<own uid>/<a subject the caller teaches>/…'.
drop policy if exists "learning_files_insert_teacher" on storage.objects;
create policy "learning_files_insert_teacher" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'learning-files'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.teaches_subject(public.learning_files_path_uuid(name, 2))
  );
drop policy if exists "learning_files_select_teacher" on storage.objects;
create policy "learning_files_select_teacher" on storage.objects for select to authenticated
  using (bucket_id = 'learning-files' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "learning_files_update_teacher" on storage.objects;
create policy "learning_files_update_teacher" on storage.objects for update to authenticated
  using (bucket_id = 'learning-files' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'learning-files' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "learning_files_delete_teacher" on storage.objects;
create policy "learning_files_delete_teacher" on storage.objects for delete to authenticated
  using (bucket_id = 'learning-files' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "learning_files_select_student" on storage.objects;
create policy "learning_files_select_student" on storage.objects for select to authenticated
  using (bucket_id = 'learning-files' and public.student_can_read_learning_file(name));

commit;
