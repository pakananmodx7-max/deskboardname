-- KrunameClass / Class N — Smart Documents: switch OFF for every account (the owner included).
-- Immediate rollback of supabase/ops/smart_doc_enable_owner_only.sql. No data is deleted.
update public.smart_doc_settings set value = 'false'::jsonb where key = 'enabled';
select key, value from public.smart_doc_settings where key in ('enabled', 'restricted') order by key;
