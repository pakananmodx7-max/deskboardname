-- Run AFTER 0045 (read-only). Expected right after install:
--   tables 6 · rls_on 6 · policies 13 · storage_policies 5 · functions 14 · triggers 6
--   bucket_private true · bucket_images_only true · embed_hosts 8 · new_types_allowed true
--   old_types_kept true · media_items 0 · media_notices 0   (the last two grow as teachers publish)
select
  (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname in ('learning_media', 'learning_media_subjects', 'learning_media_units', 'learning_media_classrooms', 'learning_media_views', 'learning_media_embed_hosts')) as tables,
  (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relrowsecurity and relname in ('learning_media', 'learning_media_subjects', 'learning_media_units', 'learning_media_classrooms', 'learning_media_views', 'learning_media_embed_hosts')) as rls_on,
  (select count(*) from pg_policies where schemaname = 'public' and tablename like 'learning_media%') as policies,
  (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'learning_media_cover_%') as storage_policies,
  (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('learning_media_url_host', 'is_staff_member', 'is_admin_member', 'can_target_classroom', 'learning_media_guard', 'learning_media_subjects_take_name', 'student_can_view_learning_media', 'owns_learning_media', 'open_learning_media', 'learning_media_classroom_stats', 'student_can_read_media_cover', 'learning_notify_media', 'notify_on_learning_media', 'notify_on_learning_media_target')) as functions,
  (select count(*) from pg_trigger where not tgisinternal and tgname in ('set_learning_media_updated_at', 'learning_media_guard', 'learning_media_subjects_take_name', 'notify_on_learning_media', 'notify_on_learning_media_classroom', 'notify_on_learning_media_subject')) as triggers,
  (select not public from storage.buckets where id = 'learning-media') as bucket_private,
  (select allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'] and file_size_limit = 2097152 from storage.buckets where id = 'learning-media') as bucket_images_only,
  (select count(*) from public.learning_media_embed_hosts) as embed_hosts,
  (select pg_get_constraintdef(oid) like '%media_published%' from pg_constraint where conname = 'notifications_notification_type_check') as new_types_allowed,
  (select pg_get_constraintdef(oid) like '%assignment_published%' and pg_get_constraintdef(oid) like '%announcement_published%' and pg_get_constraintdef(oid) like '%link_request%' from pg_constraint where conname = 'notifications_notification_type_check') as old_types_kept,
  (select count(*) from public.learning_media) as media_items,
  (select count(*) from public.notifications where notification_type = 'media_published') as media_notices;
