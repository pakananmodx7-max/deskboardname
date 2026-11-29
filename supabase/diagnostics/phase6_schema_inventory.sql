-- ==================================================
-- Phase 6 schema inventory — READ-ONLY (Phase 6A audit)
-- ==================================================
--
-- Purpose: the Hermes tools of Phase 6 will read and (after approval) write
-- students, attendance, assignments, submissions, scores and SGS columns.
-- Production has drifted from this repository's migration history before
-- (0012 and 0028 never applied; agent_* tables created outside the repo),
-- so the tools must be designed against what Production REALLY has. This
-- script compares the tables, columns, functions, triggers, storage bucket
-- and Realtime membership the tools rely on with the live database.
--
-- THIS SCRIPT DOES NOT MODIFY ANYTHING. It is ONE query over catalog views
-- (and the bucket's own settings row); it reads no student, score or
-- document row. Result: section · object · ok · detail.
--   ok = false  → Production differs from what the repository expects
--   ok = null   → information only (extra columns, policies, counts)
--
-- How to run: Supabase Dashboard → SQL Editor → paste → Run → Download CSV.
-- Run it together with agent_tables_inventory.sql.

with expected(table_name, columns) as (
  values
    ('classrooms', array['id', 'teacher_id', 'name', 'grade_level', 'section', 'academic_year', 'semester', 'is_active', 'created_at', 'updated_at', 'archived_at', 'archived_by']),
    ('classroom_students', array['id', 'classroom_id', 'student_id', 'joined_at']),
    ('students', array['id', 'student_code', 'number', 'first_name', 'last_name', 'nickname', 'email', 'phone', 'status', 'created_by', 'created_at', 'updated_at', 'linked_profile_id', 'avatar_path']),
    ('subjects', array['id', 'teacher_id', 'name', 'subject_code', 'description', 'academic_year', 'semester', 'is_active', 'created_at', 'updated_at']),
    ('subject_classrooms', array['id', 'subject_id', 'classroom_id', 'created_at']),
    ('assignments', array['id', 'subject_id', 'classroom_id', 'topic_id', 'title', 'description', 'max_score', 'due_date', 'is_archived', 'created_by', 'created_at', 'updated_at', 'submission_deadline', 'late_policy', 'accepting_submissions']),
    ('assignment_resources', array['id', 'assignment_id', 'resource_type', 'title', 'file_path', 'url', 'mime_type', 'sort_order', 'created_by', 'created_at', 'updated_at', 'drive_file_id']),
    ('assignment_submissions', array['id', 'assignment_id', 'student_id', 'status', 'score', 'note', 'created_at', 'updated_at', 'submitted_at', 'reviewed_at', 'recorded_via', 'recorded_by']),
    ('assignment_submission_resources', array['id', 'assignment_submission_id', 'resource_type', 'title', 'storage_path', 'external_url', 'text_content', 'original_filename', 'mime_type', 'file_size', 'sort_order', 'created_at', 'updated_at', 'deleted_at']),
    ('assignment_submission_events', array['id', 'assignment_id', 'student_id', 'event_type', 'previous_status', 'new_status', 'previous_submitted_at', 'new_submitted_at', 'reason', 'actor_id', 'created_at']),
    ('attendance_sessions', array['id', 'classroom_id', 'subject_id', 'attendance_date', 'created_by', 'created_at', 'updated_at', 'period_number']),
    ('attendance_records', array['id', 'attendance_session_id', 'student_id', 'status', 'note', 'created_at', 'updated_at']),
    ('sgs_score_columns', array['id', 'subject_id', 'classroom_id', 'label', 'max_score', 'position', 'created_by', 'created_at', 'updated_at', 'calculation_formula']),
    ('sgs_scores', array['id', 'column_id', 'student_id', 'score', 'created_at', 'updated_at', 'calculated_score', 'override_score', 'auto_suppressed', 'calculated_at']),
    ('student_followup_notes', array['id', 'student_id', 'classroom_id', 'subject_id', 'body', 'created_by', 'created_at', 'updated_at']),
    ('notifications', array['id', 'recipient_user_id', 'actor_user_id', 'notification_type', 'title', 'body', 'entity_type', 'entity_id', 'metadata', 'dedupe_key', 'read_at', 'created_at', 'updated_at']),
    ('profiles', array['id', 'display_name', 'email', 'role', 'created_at', 'updated_at']),
    ('smart_doc_documents', array['id', 'owner_id', 'template_version_id', 'category_key', 'title', 'status', 'data', 'numeral_style', 'academic_year', 'semester', 'source_document_id', 'head_seq', 'finalized_at', 'finalized_by', 'cancelled_at', 'cancelled_by', 'cancel_reason', 'created_at', 'updated_at']),
    ('smart_doc_change_sets', array['id', 'document_id', 'base_seq', 'commands', 'summary', 'status', 'actor_type', 'proposed_by', 'decided_by', 'decided_at', 'applied_seq', 'created_at']),
    ('smart_doc_revisions', array['id', 'document_id', 'seq', 'command', 'data_after', 'actor_type', 'actor_id', 'change_set_id', 'created_at']),
    ('smart_doc_audit_log', array['id', 'occurred_at', 'actor_id', 'actor_type', 'action', 'resource_type', 'resource_id', 'resource_owner_id', 'details']),
    ('smart_doc_settings', array['key', 'value', 'updated_at'])
),
found as (
  select c.table_name::text, array_agg(c.column_name::text order by c.ordinal_position) as columns,
         jsonb_object_agg(c.column_name, c.data_type) as types
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name in (select table_name from expected)
  group by c.table_name
)
-- A. tables and the columns the tools rely on
select 'A table' as section, e.table_name as object,
       (f.table_name is not null and e.columns <@ f.columns) as ok,
       jsonb_build_object(
         'exists', f.table_name is not null,
         'missing_columns', (select coalesce(jsonb_agg(x), '[]'::jsonb) from unnest(e.columns) x where f.columns is null or not (x = any (f.columns))),
         'extra_columns', (select coalesce(jsonb_agg(x), '[]'::jsonb) from unnest(coalesce(f.columns, '{}')) x where not (x = any (e.columns))),
         'types', f.types) as detail
from expected e left join found f on f.table_name = e.table_name
union all
-- B. row level security on those tables, with the names of their policies
select 'B rls', e.table_name, c.relrowsecurity,
       jsonb_build_object('policies', (select coalesce(jsonb_agg(p.policyname || ' [' || p.cmd || ']' order by p.policyname), '[]'::jsonb) from pg_policies p where p.schemaname = 'public' and p.tablename = e.table_name))
from expected e join pg_class c on c.relname = e.table_name join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
where c.relkind = 'r'
union all
-- C. functions the tools call or depend on
select 'C function', fn.name, exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = fn.name),
       jsonb_build_object('signatures', (select coalesce(jsonb_agg(pg_get_function_identity_arguments(p.oid)), '[]'::jsonb) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = fn.name))
from (values ('save_attendance_session'), ('set_sgs_score_cell'), ('recalculate_sgs_score_column'), ('reset_sgs_score_column_to_auto'), ('check_submission_score_within_max'), ('enforce_submission_field_ownership'), ('teacher_owns_submission'), ('notify_on_submission_change'), ('notify_on_assignment_published'), ('smart_doc_enabled'), ('smart_doc_actor_type'), ('smart_doc_propose_change_set')) as fn(name)
union all
-- D. triggers with side effects a write tool must tell the teacher about (score bound, student notifications)
select 'D trigger', tr.table_name || '.' || tr.trigger_name,
       exists (select 1 from information_schema.triggers t where t.event_object_schema = 'public' and t.event_object_table = tr.table_name and t.trigger_name = tr.trigger_name),
       jsonb_build_object('events', (select coalesce(jsonb_agg(distinct t.event_manipulation), '[]'::jsonb) from information_schema.triggers t where t.event_object_schema = 'public' and t.event_object_table = tr.table_name and t.trigger_name = tr.trigger_name))
from (values ('assignment_submissions', 'assignment_submissions_score_within_max'), ('assignment_submissions', 'notify_on_submission_change'), ('assignments', 'notify_on_assignment_published'), ('sgs_scores', 'enforce_sgs_scores_identity')) as tr(table_name, trigger_name)
union all
-- E. the private bucket of student work (what file types and sizes grading can meet)
select 'E bucket', b.id, (b.public = false), jsonb_build_object('public', b.public, 'file_size_limit', b.file_size_limit, 'allowed_mime_types', b.allowed_mime_types)
from storage.buckets b where b.id in ('submission-files', 'assignment-files', 'lesson-files')
union all
-- F. Realtime publication (which tables the web app can already subscribe to)
select 'F realtime', pub.tablename, null, jsonb_build_object('publication', pub.pubname)
from pg_publication_tables pub where pub.schemaname = 'public'
union all
-- G. every other table of the public schema that the repository does not know (drift), names only
select 'G unknown table', c.relname::text, null, jsonb_build_object('rls_enabled', c.relrowsecurity, 'estimated_rows', c.reltuples::bigint)
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and c.relname not in ('app_settings', 'assignment_resources', 'assignment_submission_events', 'assignment_submission_resources', 'assignment_submissions', 'assignments', 'attendance_records', 'attendance_sessions', 'classroom_file_cleanup_queue', 'classroom_lifecycle_events', 'classroom_students', 'classrooms', 'google_oauth_connections', 'google_oauth_states', 'lesson_resources', 'lessons', 'notifications', 'profiles', 'sgs_score_columns', 'sgs_scores', 'smart_doc_audit_log', 'smart_doc_categories', 'smart_doc_change_sets', 'smart_doc_directory_audit', 'smart_doc_document_shares', 'smart_doc_documents', 'smart_doc_field_mappings', 'smart_doc_learning_areas', 'smart_doc_org_units', 'smart_doc_revisions', 'smart_doc_school_members', 'smart_doc_school_signers', 'smart_doc_schools', 'smart_doc_settings', 'smart_doc_source_files', 'smart_doc_staff', 'smart_doc_staff_assignments', 'smart_doc_staff_history', 'smart_doc_staff_imports', 'smart_doc_template_shares', 'smart_doc_template_verifications', 'smart_doc_template_versions', 'smart_doc_templates', 'student_account_link_requests', 'student_calendar_entries', 'student_followup_notes', 'student_qr_identities', 'students', 'subject_classrooms', 'subject_students', 'subjects', 'teacher_student_notifications', 'topics', 'workspace_links', 'workspace_notes', 'workspace_tasks')
order by 1, 2;
