-- Rollback of 0060 (LINE student bridge). One transaction.
-- DELETES every LINE link, the notice outbox (with delivery status) and the LINE audit.
-- Export them first if they matter. Exam scores, publications, the gradebook and every other table
-- are untouched. Point the LINE OA webhook away from line-webhook (or turn LINE_BRIDGE_ENABLED off)
-- BEFORE running this, or the function will answer with errors.
begin;
set local lock_timeout = '5s';
drop trigger if exists line_queue_exam_score_notice on public.exam_score_publication_items;
drop function if exists public.line_queue_exam_score_notice();
drop function if exists public.line_teacher_unlink_student(uuid);
drop function if exists public.line_link_status_for_classroom(uuid);
drop function if exists public.line_teacher_teaches_student(uuid);
drop function if exists public.line_outbox_result(uuid, boolean, text, boolean);
drop function if exists public.line_outbox_claim(integer);
drop function if exists public.line_audit_read(text, text);
drop function if exists public.line_my_announcements(text, integer);
drop function if exists public.line_my_exam_results(text);
drop function if exists public.line_my_assignments(text);
drop function if exists public.line_me(text);
drop function if exists public.line_unlink(text, text);
drop function if exists public.line_link_student(text, text);
drop function if exists public.line_record_event(text, text);
drop function if exists public.line_student_for(text);
drop function if exists public.line_valid_user_id(text);
drop function if exists public.line_hash(text);
drop table if exists public.line_outbox;
drop table if exists public.line_bridge_audit;
drop table if exists public.line_webhook_events;
drop table if exists public.line_link_attempts;
drop table if exists public.line_student_links;
commit;
