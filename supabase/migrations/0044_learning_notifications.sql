-- Student Learning Portal V2 — Phase 4: in-app notifications for learning content.
--
-- NOT applied to Production. Run only with the owner's approval (see
-- docs/student-portal-v2/RELEASE_READINESS.md). Requires 0029 (notifications) and 0043 (learning
-- content); it stops with a clear message if either is missing.
--
-- Adds three event types to the EXISTING notification centre (public.notifications, 0029) —
-- the bell, unread count, mark-as-read, mark-all-as-read and history are the ones students already
-- have; nothing new is built beside them:
--   lesson_published        a unit is published to a student's classroom, or a lesson is
--                           published inside a unit that already is            -> students of the room
--   material_added          a block is added to a lesson students can already open -> same students
--   announcement_published  a course announcement is published                -> students of the
--                           target room (or of every room linked to the subject)
--
-- What changes on existing objects: the two CHECK constraints on public.notifications
-- (notification_type, entity_type) are replaced by SUPERSETS — every existing value stays valid and
-- no row is touched. Nothing else existing is changed or dropped.
--
-- Same security model as 0029: rows are created only by these SECURITY DEFINER trigger functions,
-- recipients come from ownership data (classroom membership + the approved account link), never
-- from client input; the functions are not callable by clients; every trigger body catches its own
-- errors (WARNING) so publishing content never fails because of a notification. Idempotent per
-- recipient via the existing unique (recipient_user_id, dedupe_key):
--   'learning:<unit_id>:<local date>'   one "new lessons" notice per unit per day (publishing a unit
--                                       with ten lessons is one notification, not eleven)
--   'material:<lesson_id>:<local date>' one "new material" notice per lesson per day, and none on a
--                                       day the student already got the "new lessons" notice
--   'announcement:<id>'                 once per announcement (re-publishing does not repeat it)
-- A unit scheduled for a classroom (available_from in the future) notifies nobody in that room at
-- publish time; the room is not notified later automatically (known limitation, documented).
-- No e-mail and no push: in-app only.
--
-- Re-runnable: one transaction; or-replace functions, drop-if-exists triggers, constraints dropped
-- and re-added by name.

begin;

do $$
begin
  if to_regclass('public.notifications') is null then
    raise exception '0044 needs 0029_notifications.sql (public.notifications) — run it first';
  end if;
  if to_regclass('public.learning_units') is null or to_regprocedure('public.learning_unit_live_in(uuid,uuid)') is null then
    raise exception '0044 needs 0043_learning_content.sql — run it first';
  end if;
end $$;

-- ==================================================
-- Widen the two CHECK constraints (superset of 0029's values)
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
  -- 0044
  'lesson_published',
  'material_added',
  'announcement_published'
));

alter table public.notifications add constraint notifications_entity_type_check check (entity_type in (
  'assignment_submission',
  'assignment',
  'student_link_request',
  -- 0044
  'learning_unit',
  'learning_lesson',
  'course_announcement'
));

-- ==================================================
-- Recipients: approved, active students of the rooms where a unit is live
-- ==================================================
create or replace function public.learning_notify_unit(
  p_unit_id uuid,
  p_only_classroom uuid,
  p_type text,
  p_lesson_id uuid,
  p_dedupe_key text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_unit record;
  v_subject_name text;
  v_lesson_title text;
  v_title text;
begin
  select u.id, u.title, u.subject_id into v_unit from public.learning_units u where u.id = p_unit_id;
  if not found then return; end if;
  select s.name into v_subject_name from public.subjects s where s.id = v_unit.subject_id;
  if p_lesson_id is not null then
    select l.title into v_lesson_title from public.learning_lessons l where l.id = p_lesson_id;
  end if;
  v_title := case p_type when 'material_added' then 'มีสื่อการเรียนรู้ใหม่' else 'มีบทเรียนใหม่' end;

  insert into public.notifications (recipient_user_id, actor_user_id, notification_type, title, body, entity_type, entity_id, metadata, dedupe_key)
  select distinct on (st.linked_profile_id)
         st.linked_profile_id, auth.uid(), p_type, v_title,
         left(coalesce('“' || v_lesson_title || '” · ', '') || v_unit.title || ' · ' || coalesce(v_subject_name, '-'), 500),
         case when p_lesson_id is null then 'learning_unit' else 'learning_lesson' end,
         coalesce(p_lesson_id, v_unit.id),
         jsonb_build_object(
           'subject_id', v_unit.subject_id,
           'subject_name', v_subject_name,
           'classroom_id', luc.classroom_id,
           'classroom_name', c.name,
           'unit_id', v_unit.id,
           'unit_title', v_unit.title,
           'lesson_id', p_lesson_id,
           'lesson_title', v_lesson_title
         ),
         p_dedupe_key
    from public.learning_unit_classrooms luc
    join public.classrooms c on c.id = luc.classroom_id
    join public.classroom_students cs on cs.classroom_id = luc.classroom_id
    join public.students st on st.id = cs.student_id
    join public.profiles p on p.id = st.linked_profile_id
   where luc.unit_id = v_unit.id
     and (p_only_classroom is null or luc.classroom_id = p_only_classroom)
     and public.learning_unit_live_in(v_unit.id, luc.classroom_id)
     and st.status = 'active'
     -- a "new material" notice is skipped for a student who got "new lessons" for this unit today
     and (p_type <> 'material_added' or not exists (
           select 1 from public.notifications n
            where n.recipient_user_id = st.linked_profile_id
              and n.dedupe_key = 'learning:' || v_unit.id || ':' || to_char(now() at time zone 'Asia/Bangkok', 'YYYY-MM-DD')))
   order by st.linked_profile_id, luc.classroom_id
  on conflict on constraint notifications_recipient_dedupe_key do nothing;
end;
$$;

revoke all on function public.learning_notify_unit(uuid, uuid, text, uuid, text) from public, anon, authenticated;

create or replace function public.learning_notify_day() returns text
language sql stable set search_path = pg_temp
as $$ select to_char(now() at time zone 'Asia/Bangkok', 'YYYY-MM-DD') $$;

revoke all on function public.learning_notify_day() from public, anon, authenticated;

-- unit published (draft/hidden/archived -> published)
create or replace function public.notify_on_learning_unit_published()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    if new.status = 'published' and old.status is distinct from 'published' then
      perform public.learning_notify_unit(new.id, null, 'lesson_published', null, 'learning:' || new.id || ':' || public.learning_notify_day());
    end if;
  exception when others then
    raise warning 'notify_on_learning_unit_published skipped: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.notify_on_learning_unit_published() from public, anon, authenticated;

drop trigger if exists notify_on_learning_unit_published on public.learning_units;
create trigger notify_on_learning_unit_published
  after update of status on public.learning_units
  for each row execute function public.notify_on_learning_unit_published();

-- an already-published unit is published to another room (or its start date changes)
create or replace function public.notify_on_learning_unit_target()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    if exists (select 1 from public.learning_units u where u.id = new.unit_id and u.status = 'published') then
      perform public.learning_notify_unit(new.unit_id, new.classroom_id, 'lesson_published', null, 'learning:' || new.unit_id || ':' || public.learning_notify_day());
    end if;
  exception when others then
    raise warning 'notify_on_learning_unit_target skipped: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.notify_on_learning_unit_target() from public, anon, authenticated;

drop trigger if exists notify_on_learning_unit_target on public.learning_unit_classrooms;
create trigger notify_on_learning_unit_target
  after insert or update of available_from on public.learning_unit_classrooms
  for each row execute function public.notify_on_learning_unit_target();

-- a lesson is published inside a unit students can already see
create or replace function public.notify_on_learning_lesson_published()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  begin
    if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published')
       and exists (select 1 from public.learning_units u where u.id = new.unit_id and u.status = 'published') then
      perform public.learning_notify_unit(new.unit_id, null, 'lesson_published', new.id, 'learning:' || new.unit_id || ':' || public.learning_notify_day());
    end if;
  exception when others then
    raise warning 'notify_on_learning_lesson_published skipped: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.notify_on_learning_lesson_published() from public, anon, authenticated;

drop trigger if exists notify_on_learning_lesson_published on public.learning_lessons;
create trigger notify_on_learning_lesson_published
  after insert or update of status on public.learning_lessons
  for each row execute function public.notify_on_learning_lesson_published();

-- a material is added to a lesson students can already open (assignment links are not materials:
-- the assignment itself already notifies through 0029)
create or replace function public.notify_on_learning_block_added()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_unit uuid;
begin
  begin
    if new.kind <> 'assignment' then
      select l.unit_id into v_unit
        from public.learning_lessons l join public.learning_units u on u.id = l.unit_id
       where l.id = new.lesson_id and l.status = 'published' and u.status = 'published';
      if v_unit is not null then
        perform public.learning_notify_unit(v_unit, null, 'material_added', new.lesson_id, 'material:' || new.lesson_id || ':' || public.learning_notify_day());
      end if;
    end if;
  exception when others then
    raise warning 'notify_on_learning_block_added skipped: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.notify_on_learning_block_added() from public, anon, authenticated;

drop trigger if exists notify_on_learning_block_added on public.learning_blocks;
create trigger notify_on_learning_block_added
  after insert on public.learning_blocks
  for each row execute function public.notify_on_learning_block_added();

-- course announcement published
create or replace function public.notify_on_course_announcement()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_subject_name text;
begin
  begin
    if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published') then
      select s.name into v_subject_name from public.subjects s where s.id = new.subject_id;
      insert into public.notifications (recipient_user_id, actor_user_id, notification_type, title, body, entity_type, entity_id, metadata, dedupe_key)
      select distinct on (st.linked_profile_id)
             st.linked_profile_id, auth.uid(), 'announcement_published', 'ประกาศใหม่จากครู',
             left('“' || new.title || '” · ' || coalesce(v_subject_name, '-'), 500),
             'course_announcement', new.id,
             jsonb_build_object(
               'subject_id', new.subject_id,
               'subject_name', v_subject_name,
               'classroom_id', sc.classroom_id,
               'classroom_name', c.name,
               'announcement_id', new.id,
               'announcement_title', new.title
             ),
             'announcement:' || new.id
        from public.subject_classrooms sc
        join public.classrooms c on c.id = sc.classroom_id
        join public.classroom_students cs on cs.classroom_id = sc.classroom_id
        join public.students st on st.id = cs.student_id
        join public.profiles p on p.id = st.linked_profile_id
       where sc.subject_id = new.subject_id
         and (new.classroom_id is null or sc.classroom_id = new.classroom_id)
         and st.status = 'active'
       order by st.linked_profile_id, sc.classroom_id
      on conflict on constraint notifications_recipient_dedupe_key do nothing;
    end if;
  exception when others then
    raise warning 'notify_on_course_announcement skipped: %', sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.notify_on_course_announcement() from public, anon, authenticated;

drop trigger if exists notify_on_course_announcement on public.course_announcements;
create trigger notify_on_course_announcement
  after insert or update of status on public.course_announcements
  for each row execute function public.notify_on_course_announcement();

commit;
