-- DEV-ONLY test fixture: reshape a fully replayed local database into the
-- shape of Production as reported by 0034_precheck.sql on 2026-11-28:
--   I1  missing: student_calendar_entries, teacher_student_notifications (0012), app_settings (0028)
--   I2  extra:   agent_action_requests, agent_activity_log, agent_connections, agent_link_codes
--   I3  app_settings=missing, is_teacher_registration_enabled()=missing, handle_new_user gated=no
--   B1  storage_buckets=3 (no "avatars" bucket from 0012), public_tables=33
-- Used by scripts/verify-migrations-local.sh (scenario "prod"). Never run on Supabase.

\set ON_ERROR_STOP 1

drop table if exists public.student_calendar_entries cascade;
drop table if exists public.teacher_student_notifications cascade;

-- 0028 never applied: no app_settings, no gate function, ungated sign-up trigger (0008 version)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text;
begin
  if new.raw_user_meta_data ->> 'intended_role' = 'student' then
    v_role := 'student';
  else
    v_role := 'teacher';
  end if;

  insert into public.profiles (id, email, display_name, role)
  values (
    new.id,
    new.email,
    nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
    v_role
  )
  on conflict (id) do nothing;

  return new;
end;
$$;
drop function if exists public.is_teacher_registration_enabled();
drop table if exists public.app_settings;

set storage.allow_delete_query = 'true';
delete from storage.buckets where id = 'avatars';
reset storage.allow_delete_query;

create table public.agent_action_requests (id uuid primary key default gen_random_uuid());
create table public.agent_activity_log (id bigserial primary key);
create table public.agent_connections (id uuid primary key default gen_random_uuid());
create table public.agent_link_codes (code text primary key);
alter table public.agent_action_requests enable row level security;
alter table public.agent_activity_log enable row level security;
alter table public.agent_connections enable row level security;
alter table public.agent_link_codes enable row level security;
