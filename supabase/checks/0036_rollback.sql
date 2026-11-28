-- KrunameClass — ROLLBACK of migration 0036 (template verification evidence).
--
-- Deletes ONLY what 0036 created: one table (with its evidence rows), one
-- view and three functions. 0034, 0035 and everything older are untouched,
-- and no Storage object is involved.
--
-- The evidence rows are the proof behind every "ตรวจสอบแล้ว" status.
-- Export them before rolling back if they matter:
--   select * from public.smart_doc_template_verifications;

begin;

drop view if exists public.smart_doc_template_verification_summary;
drop function if exists public.smart_doc_verification_status(uuid);
drop function if exists public.smart_doc_record_verification(uuid, text, text, text, text, jsonb, jsonb, uuid, text);
drop function if exists public.smart_doc_can_review_template(uuid);
drop table if exists public.smart_doc_template_verifications;

commit;
