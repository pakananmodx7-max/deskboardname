-- Run BEFORE 0045_learning_media_center.sql (read-only). Every "ok" must be true, except the last
-- row, which only says whether 0045 is already installed (false on a first install).
select 'my_student_id() / is_my_classroom() (0011)' as item, to_regprocedure('public.my_student_id()') is not null and to_regprocedure('public.is_my_classroom(uuid)') is not null as ok
union all select 'notifications table + dedupe key (0029)', to_regclass('public.notifications') is not null and exists (select 1 from pg_constraint where conname = 'notifications_recipient_dedupe_key')
union all select 'teaches_subject() + learning_units (0043)', to_regprocedure('public.teaches_subject(uuid)') is not null and to_regclass('public.learning_units') is not null
union all select 'student_can_view_learning_unit() (0043)', to_regprocedure('public.student_can_view_learning_unit(uuid)') is not null
union all select 'learning_notify_day() (0044)', to_regprocedure('public.learning_notify_day()') is not null
union all select 'notification types widened by 0044', exists (select 1 from pg_constraint where conname = 'notifications_notification_type_check' and pg_get_constraintdef(oid) like '%announcement_published%')
union all select 'storage schema present', to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null
union all select 'no bucket named learning-media yet (or 0045 installed)', not exists (select 1 from storage.buckets where id = 'learning-media') or to_regclass('public.learning_media') is not null
union all select 'info: 0045 already installed', to_regclass('public.learning_media') is not null;
