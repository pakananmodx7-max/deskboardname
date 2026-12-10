-- READ-ONLY verification of migration 0045 on Production, before the web deploy.
-- Changes nothing. One row per item: what is expected, what is there, and ok = true/false.
-- Every row must be ok = true. Paste the whole result back.
with
  t as (
    select relname, relrowsecurity from pg_class
    where relnamespace = 'public'::regnamespace and relkind = 'r'
      and relname in ('learning_media', 'learning_media_subjects', 'learning_media_units', 'learning_media_classrooms', 'learning_media_views', 'learning_media_embed_hosts')
  ),
  sp as (
    select policyname, cmd from pg_policies where schemaname = 'storage' and policyname like 'learning_media_cover_%'
  ),
  b as (
    select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'learning-media'
  ),
  checks(item, expected, actual) as (
    values
      ('tables', '6', (select count(*)::text from t)),
      ('tables with RLS on', '6', (select count(*)::text from t where relrowsecurity)),
      ('table policies', '13', (select count(*)::text from pg_policies where schemaname = 'public' and tablename like 'learning_media%')),
      ('no delete policy on learning_media', '0', (select count(*)::text from pg_policies where schemaname = 'public' and tablename = 'learning_media' and cmd in ('DELETE', 'ALL'))),
      ('functions', '14', (select count(*)::text from pg_proc where pronamespace = 'public'::regnamespace and proname in ('learning_media_url_host', 'is_staff_member', 'is_admin_member', 'can_target_classroom', 'learning_media_guard', 'learning_media_subjects_take_name', 'student_can_view_learning_media', 'owns_learning_media', 'open_learning_media', 'learning_media_classroom_stats', 'student_can_read_media_cover', 'learning_notify_media', 'notify_on_learning_media', 'notify_on_learning_media_target'))),
      ('guard checks embed only when link/mode changes', 'true', (select (prosrc like '%new.url is distinct from old.url%')::text from pg_proc where proname = 'learning_media_guard' and pronamespace = 'public'::regnamespace)),
      ('triggers', '6', (select count(*)::text from pg_trigger where not tgisinternal and tgname in ('set_learning_media_updated_at', 'learning_media_guard', 'learning_media_subjects_take_name', 'notify_on_learning_media', 'notify_on_learning_media_classroom', 'notify_on_learning_media_subject'))),
      ('url must be https (CHECK)', 'true', (select (count(*) > 0)::text from pg_constraint where conrelid = 'public.learning_media'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%https://%')),
      ('bucket learning-media is private', 'false', (select public::text from b)),
      ('bucket size limit (bytes)', '2097152', (select file_size_limit::text from b)),
      ('bucket file types', 'image/jpeg,image/png,image/webp', (select array_to_string(allowed_mime_types, ',') from b)),
      ('storage policies', '5', (select count(*)::text from sp)),
      ('storage policy commands', 'DELETE,INSERT,SELECT,SELECT,UPDATE', (select string_agg(cmd, ',' order by cmd) from sp)),
      ('embed allowlist hosts', '8', (select count(*)::text from public.learning_media_embed_hosts)),
      ('notification type media_published allowed', 'true', (select (pg_get_constraintdef(oid) like '%media_published%')::text from pg_constraint where conname = 'notifications_notification_type_check')),
      ('older notification types kept', 'true', (select (pg_get_constraintdef(oid) like '%assignment_published%' and pg_get_constraintdef(oid) like '%announcement_published%' and pg_get_constraintdef(oid) like '%link_request%')::text from pg_constraint where conname = 'notifications_notification_type_check')),
      ('0045 functions not callable by anon (signed-out)', 'false', (select bool_or(has_function_privilege('anon', p.oid, 'execute'))::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('is_staff_member', 'is_admin_member', 'can_target_classroom', 'learning_media_guard', 'learning_media_subjects_take_name', 'student_can_view_learning_media', 'owns_learning_media', 'open_learning_media', 'learning_media_classroom_stats', 'student_can_read_media_cover', 'learning_notify_media', 'notify_on_learning_media', 'notify_on_learning_media_target')))
  )
select item, expected, coalesce(actual, '(missing)') as actual, coalesce(actual, '') = expected as ok from checks
union all
select 'info: media items so far', '-', (select count(*)::text from public.learning_media), true
union all
select 'info: media notices so far', '-', (select count(*)::text from public.notifications where notification_type = 'media_published'), true;
