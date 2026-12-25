-- KrunameClass — ROLLBACK of migration 0060 (guest media library). Removes only what 0060 added.
-- The teacher's media items (learning_media) are not touched; only their guest-library ticks go.
begin;
drop function if exists public.guest_media_library(text, text);
drop function if exists public.guest_media_tracks();
drop function if exists public.guest_media_client_hash();
drop table if exists public.guest_media_attempts;
drop table if exists public.learning_media_guest_tracks;
drop table if exists public.guest_media_tracks;
commit;
