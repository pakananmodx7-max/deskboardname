-- Run BEFORE 0044_learning_notifications.sql (read-only). Every "ok" must be true.
select 'notifications table (0029)' as item, to_regclass('public.notifications') is not null as ok
union all select 'dedupe constraint (0029)', exists (select 1 from pg_constraint where conname = 'notifications_recipient_dedupe_key')
union all select 'learning tables (0043)', to_regclass('public.learning_units') is not null and to_regclass('public.course_announcements') is not null
union all select 'learning_unit_live_in() (0043)', to_regprocedure('public.learning_unit_live_in(uuid,uuid)') is not null
union all select 'students.linked_profile_id (0008)', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'students' and column_name = 'linked_profile_id')
union all select 'info: 0044 already installed', exists (select 1 from pg_trigger where tgname = 'notify_on_course_announcement');
