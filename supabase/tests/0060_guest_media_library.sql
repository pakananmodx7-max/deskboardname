-- Regression test: 0060 guest media library (คลังสื่อแบบเยี่ยมชม).
--
-- DEV-ONLY verification script, not a migration. Run against a disposable local Postgres with every
-- migration through 0060 applied plus 00_shim.sql. NEVER against Supabase.
--
-- Synthetic fixtures only (rpctest-* names, 9999999x-...-0060 ids). Covers: a number with a leading
-- zero opens the library and the same number without the zero does not; an inactive student, a bad
-- number and an unknown subject are refused; only published, ticked items of that subject come back,
-- and no student field is in the answer; anon has no table access; another teacher cannot tick an
-- item; ten wrong numbers lock the client out, right number included.

\set ON_ERROR_STOP 1

reset role;
select public.clear_test_user();
delete from public.guest_media_attempts;
delete from public.learning_media where owner_id in ('99999991-0000-0000-0000-000000000060', '99999991-0000-0000-0000-000000000061');
delete from public.students where created_by = '99999991-0000-0000-0000-000000000060';
delete from public.profiles where id in ('99999991-0000-0000-0000-000000000060', '99999991-0000-0000-0000-000000000061');
delete from auth.users where id in ('99999991-0000-0000-0000-000000000060', '99999991-0000-0000-0000-000000000061');

insert into auth.users (id, email) values
  ('99999991-0000-0000-0000-000000000060', 'rpctest-guest-teacher-a@example.com'),
  ('99999991-0000-0000-0000-000000000061', 'rpctest-guest-teacher-b@example.com');
insert into public.profiles (id, email, display_name, role) values
  ('99999991-0000-0000-0000-000000000060', 'rpctest-guest-teacher-a@example.com', 'ครูทดสอบ ก', 'teacher'),
  ('99999991-0000-0000-0000-000000000061', 'rpctest-guest-teacher-b@example.com', 'ครูทดสอบ ข', 'teacher')
on conflict (id) do update set email = excluded.email, display_name = excluded.display_name, role = excluded.role;

insert into public.students (id, student_code, first_name, last_name, status, created_by) values
  ('99999993-0000-0000-0000-000000006001', '0060123', 'นักเรียนทดสอบ', 'หนึ่ง', 'active', '99999991-0000-0000-0000-000000000060'),
  ('99999993-0000-0000-0000-000000006002', '0060124', 'นักเรียนทดสอบ', 'สอง', 'inactive', '99999991-0000-0000-0000-000000000060');

insert into public.learning_media (id, owner_id, title, url, category, status) values
  ('99999995-0000-0000-0000-000000006001', '99999991-0000-0000-0000-000000000060', 'rpctest published ticked', 'https://wordwall.net/play/1', 'quiz_game', 'published'),
  ('99999995-0000-0000-0000-000000006002', '99999991-0000-0000-0000-000000000060', 'rpctest draft ticked', 'https://wordwall.net/play/2', 'quiz_game', 'draft'),
  ('99999995-0000-0000-0000-000000006003', '99999991-0000-0000-0000-000000000060', 'rpctest published other subject', 'https://wordwall.net/play/3', 'quiz_game', 'published'),
  ('99999995-0000-0000-0000-000000006004', '99999991-0000-0000-0000-000000000060', 'rpctest published unticked', 'https://wordwall.net/play/4', 'quiz_game', 'published');
insert into public.learning_media_guest_tracks (media_id, track_code) values
  ('99999995-0000-0000-0000-000000006001', 'social_m5'),
  ('99999995-0000-0000-0000-000000006002', 'social_m5'),
  ('99999995-0000-0000-0000-000000006003', 'social_m2');

do $$
declare
  v jsonb;
  v_failed boolean;
  i integer;
begin
  perform set_config('request.headers', '{"x-forwarded-for": "203.0.113.60, 10.0.0.1"}', false);
  set role anon;

  -- 1. the four subjects
  if (select count(*) from public.guest_media_tracks()) <> 4 then raise exception 'FAIL 1: expected 4 subjects'; end if;
  raise notice 'PASS 1: anon lists the four subjects';

  -- 2. a number with its leading zero opens the library: only the published, ticked item
  v := public.guest_media_library('social_m5', '0060123');
  if not (v ->> 'ok')::boolean then raise exception 'FAIL 2: valid number refused: %', v; end if;
  if jsonb_array_length(v -> 'items') <> 1 or v -> 'items' -> 0 ->> 'title' <> 'rpctest published ticked' then
    raise exception 'FAIL 2: wrong items: %', v -> 'items';
  end if;
  raise notice 'PASS 2: only the published item ticked for this subject comes back';

  -- 3. nothing about the student is in the answer
  if v::text ~ '(first_name|last_name|นักเรียนทดสอบ|student_id|classroom|99999993)' then raise exception 'FAIL 3: student data leaked: %', v; end if;
  raise notice 'PASS 3: the answer holds no student data';

  -- 4. the zero matters; inactive, malformed and unknown-subject are refused
  if public.guest_media_library('social_m5', '60123') ->> 'error' <> 'not_found' then raise exception 'FAIL 4: number without its zero accepted'; end if;
  if public.guest_media_library('social_m5', '0060124') ->> 'error' <> 'not_found' then raise exception 'FAIL 4: inactive student accepted'; end if;
  if public.guest_media_library('social_m5', '1 or 1=1') ->> 'error' <> 'bad_number' then raise exception 'FAIL 4: malformed number accepted'; end if;
  if public.guest_media_library('nope', '0060123') ->> 'error' <> 'bad_track' then raise exception 'FAIL 4: unknown subject accepted'; end if;
  raise notice 'PASS 4: missing zero, inactive, malformed and unknown subject are refused';

  -- 5. anon has no table access
  v_failed := false;
  begin perform 1 from public.guest_media_attempts; exception when insufficient_privilege then v_failed := true; end;
  if not v_failed then raise exception 'FAIL 5: anon read guest_media_attempts'; end if;
  v_failed := false;
  begin perform 1 from public.learning_media_guest_tracks; exception when insufficient_privilege then v_failed := true; end;
  if not v_failed then raise exception 'FAIL 5: anon read learning_media_guest_tracks'; end if;
  v_failed := false;
  begin perform public.guest_media_client_hash(); exception when insufficient_privilege then v_failed := true; end;
  if not v_failed then raise exception 'FAIL 5: anon called guest_media_client_hash'; end if;
  raise notice 'PASS 5: anon has no direct table access';

  -- 6. rate limit: 2 wrong so far; 8 more lock this client, right number included; another client is fine
  for i in 1..8 loop perform public.guest_media_library('social_m5', '9999' || i); end loop;
  if public.guest_media_library('social_m5', '0060123') ->> 'error' <> 'rate_limited' then raise exception 'FAIL 6: not locked after 10 wrong numbers'; end if;
  perform set_config('request.headers', '{"x-forwarded-for": "198.51.100.7"}', false);
  if not (public.guest_media_library('social_m5', '0060123') ->> 'ok')::boolean then raise exception 'FAIL 6: another client was locked too'; end if;
  raise notice 'PASS 6: 10 wrong numbers lock one client for 15 minutes; other clients unaffected';

  -- 7. another teacher cannot tick (or see) teacher A's item
  reset role;
  set role authenticated;
  perform public.set_test_user('99999991-0000-0000-0000-000000000061');
  v_failed := false;
  begin
    insert into public.learning_media_guest_tracks (media_id, track_code) values ('99999995-0000-0000-0000-000000006004', 'social_m5');
  exception when insufficient_privilege then v_failed := true;
  end;
  if not v_failed then raise exception 'FAIL 7: another teacher ticked an item they do not own'; end if;
  if exists (select 1 from public.learning_media_guest_tracks) then raise exception 'FAIL 7: another teacher sees the ticks'; end if;

  -- 8. the owner can tick and untick
  perform public.set_test_user('99999991-0000-0000-0000-000000000060');
  insert into public.learning_media_guest_tracks (media_id, track_code) values ('99999995-0000-0000-0000-000000006004', 'social_m5');
  delete from public.learning_media_guest_tracks where media_id = '99999995-0000-0000-0000-000000006004';
  raise notice 'PASS 7: only the owner ticks an item';
  reset role;
  perform public.clear_test_user();
end $$;

reset role;
select 'ALL 0060 GUEST LIBRARY TESTS PASSED' as result;
