-- KrunameClass — ROLLBACK of migration 0034 (Universal Smart Document Studio, Phase 1).
--
-- Removes ONLY what 0034 created. Existing tables, rows, policies and
-- functions are not touched.
--
-- It DELETES all Smart Documents data (templates, documents, revisions,
-- audit log). It refuses to run while the smart-doc-sources bucket still
-- holds files, and while the feature flag is ON.
--
-- Storage: Supabase blocks DELETE on storage.* tables from SQL (only the
-- Storage API may delete, so files are never orphaned). This script
-- therefore does NOT delete the bucket row. After it succeeds, delete the
-- now-empty bucket "smart-doc-sources" in Dashboard → Storage (⋯ → Delete
-- bucket). Until then the bucket is empty and no policy grants access to it.
--
-- Afterwards run 0034_precheck.sql: every 'required' row must be true again
-- (A3 once the bucket is deleted) and B1 must equal the original line
-- (storage_buckets stays +1 until the bucket is deleted).

begin;

do $$
begin
  if to_regclass('public.smart_doc_settings') is not null then
    if exists (select 1 from public.smart_doc_settings where key = 'enabled' and value::text = 'true') then
      raise exception 'Rollback refused: turn the feature flag off first (smart_doc_settings.enabled = false).';
    end if;
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'smart-doc-sources') then
    raise exception 'Rollback refused: bucket smart-doc-sources still has % file(s). Empty it via Storage first.',
      (select count(*) from storage.objects where bucket_id = 'smart-doc-sources');
  end if;
end;
$$;

-- storage policies (the empty bucket itself: delete it in the Dashboard)
drop policy if exists smart_doc_sources_insert on storage.objects;
drop policy if exists smart_doc_sources_select on storage.objects;
drop policy if exists smart_doc_sources_delete on storage.objects;

-- RPCs
drop function if exists public.smart_doc_clone_document(uuid, text);
drop function if exists public.smart_doc_delete_draft(uuid);
drop function if exists public.smart_doc_cancel_document(uuid, text);
drop function if exists public.smart_doc_finalize_document(uuid, bigint);
drop function if exists public.smart_doc_update_document_meta(uuid, text, text, text, text);
drop function if exists public.smart_doc_reject_change_set(uuid);
drop function if exists public.smart_doc_propose_change_set(uuid, bigint, jsonb, text);
drop function if exists public.smart_doc_commit_revision(uuid, bigint, jsonb, jsonb, uuid);
drop function if exists public.smart_doc_create_document(uuid, text, jsonb, text, text, text);
drop function if exists public.smart_doc_transition_template_version(uuid, text);
drop function if exists public.smart_doc_create_template_version(uuid, uuid);

-- tables (children first). The audit-log trigger blocks DELETE, not DROP.
drop table if exists public.smart_doc_audit_log;
drop table if exists public.smart_doc_revisions;
drop table if exists public.smart_doc_change_sets;
drop table if exists public.smart_doc_document_shares;
drop table if exists public.smart_doc_documents;
drop table if exists public.smart_doc_template_shares;
drop table if exists public.smart_doc_field_mappings;
drop table if exists public.smart_doc_template_versions;
drop table if exists public.smart_doc_templates;
drop table if exists public.smart_doc_source_files;
drop table if exists public.smart_doc_categories;

-- helpers and trigger functions
drop function if exists public.smart_doc_append_only();
drop function if exists public.smart_doc_shares_guard();
drop function if exists public.smart_doc_field_mappings_guard();
drop function if exists public.smart_doc_versions_guard();
drop function if exists public.smart_doc_templates_guard();
drop function if exists public.smart_doc_audit_trigger();
drop function if exists public.smart_doc_log(text, text, uuid, uuid, jsonb);
drop function if exists public.smart_doc_can_read_source_path(text);
drop function if exists public.smart_doc_can_read_source_file(uuid);
drop function if exists public.smart_doc_document_access(uuid);
drop function if exists public.smart_doc_version_access(uuid);
drop function if exists public.smart_doc_template_access(uuid);
drop function if exists public.smart_doc_require_staff();
drop function if exists public.smart_doc_actor_type();
drop function if exists public.smart_doc_is_admin();
drop function if exists public.smart_doc_is_staff();
drop function if exists public.smart_doc_enabled();
drop function if exists public.smart_doc_assert_valid_data(jsonb, jsonb, boolean);
drop function if exists public.smart_doc_validate_schema(jsonb, text, integer);
drop function if exists public.smart_doc_validate_data(jsonb, jsonb, boolean);
drop function if exists public.smart_doc_validate_node(jsonb, jsonb, text, boolean, integer);
drop function if exists public.smart_doc_is_iso_date(text);

-- the module's own settings table (0034 wrote nothing to any existing table
-- except the bucket row, which is deleted in the Dashboard)
drop table if exists public.smart_doc_settings;

commit;
