-- KrunameClass / Class N — Phase 6B: baseline of the agent_* tables
--
-- WHAT THIS IS. Production has four tables and thirteen functions that no
-- branch of this repository ever created (first seen by 0034_precheck.sql on
-- 2026-11-28, row I2). On 2026-11-29 the owner ran the read-only
-- supabase/diagnostics/agent_tables_inventory.sql on Production; this file
-- is GENERATED from that result (kept in
-- supabase/tests/fixtures/production_agent_inventory_2026_11_29.json), so a
-- fresh, staging or local database gets the same objects Production has.
--
-- ON PRODUCTION: DO NOT RUN. The tables exist there. If it is run anyway the
-- guard below raises an exception and nothing is changed — it never alters,
-- replaces or re-grants an existing object.
--
-- Two details are NOT in the inventory and are INFERRED (marked below); the
-- follow-up diagnostic supabase/diagnostics/phase6b_followup.sql reports the
-- real values (rows X1, X2, X3):
--   1. agent_action_requests.args_hash — a stored generated column. Nothing
--      in the thirteen functions writes it, both of them compare with it, and
--      agent_sha256_hex() is IMMUTABLE STRICT (what a generated column needs).
--   2. agent_activity_log.id — an identity column (bigint, NOT NULL, no
--      default, and every insert omits it).
--   3. EXECUTE privileges of the functions. Here: user-facing functions (they
--      use auth.uid()) to authenticated, everything else to service_role only.
-- Migration 0038 works with either shape of (1) and never depends on (3).
--
-- Undo (fresh databases only): supabase/checks/0037_rollback.sql

begin;

do $$
declare
  v_found int;
begin
  select count(*) into v_found from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r'
     and c.relname in ('agent_connections', 'agent_link_codes', 'agent_action_requests', 'agent_activity_log');
  if v_found > 0 then
    raise exception '0037 baseline: % of the 4 agent_* tables already exist (Production has them). Nothing was changed — skip this file.', v_found;
  end if;
  if to_regclass('public.profiles') is null then
    raise exception '0037 baseline: public.profiles is missing. Nothing was changed.';
  end if;
end;
$$;

set local search_path = public;

-- ── hashing helper (needed by the generated column) ───────────────────
CREATE OR REPLACE FUNCTION public.agent_sha256_hex(p_text text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE STRICT
 SET search_path TO 'public'
AS $function$
  select encode(sha256(convert_to(p_text, 'UTF8')), 'hex');
$function$;

-- ── agent_connections ───────────────────────────────────────────
create table public.agent_connections (
  id uuid default gen_random_uuid() not null,
  teacher_id uuid not null,
  label text not null,
  token_hash text not null,
  token_hint text not null,
  telegram_user_id bigint not null,
  status text default 'active'::text not null,
  created_at timestamp with time zone default now() not null,
  expires_at timestamp with time zone default (now() + '180 days'::interval) not null,
  last_used_at timestamp with time zone,
  last_heartbeat_at timestamp with time zone,
  bridge_version text,
  revoked_at timestamp with time zone,
  revoked_by uuid,
  constraint agent_connections_pkey PRIMARY KEY (id),
  constraint agent_connections_token_hash_key UNIQUE (token_hash),
  constraint agent_connections_revoked_by_fkey FOREIGN KEY (revoked_by) REFERENCES profiles(id) ON DELETE SET NULL,
  constraint agent_connections_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES profiles(id) ON DELETE CASCADE,
  constraint agent_connections_bridge_version_check CHECK (((bridge_version IS NULL) OR (char_length(bridge_version) <= 40))),
  constraint agent_connections_label_check CHECK (((char_length(btrim(label)) >= 1) AND (char_length(btrim(label)) <= 60))),
  constraint agent_connections_status_check CHECK ((status = ANY (ARRAY['active'::text, 'revoked'::text]))),
  constraint agent_connections_telegram_user_id_check CHECK ((telegram_user_id > 0)),
  constraint agent_connections_token_hash_check CHECK ((token_hash ~ '^[0-9a-f]{64}$'::text)),
  constraint agent_connections_token_hint_check CHECK (((char_length(token_hint) >= 1) AND (char_length(token_hint) <= 8)))
);
alter table public.agent_connections enable row level security;

-- ── agent_link_codes ────────────────────────────────────────────
create table public.agent_link_codes (
  id uuid default gen_random_uuid() not null,
  teacher_id uuid not null,
  code_hash text not null,
  telegram_user_id bigint not null,
  label text not null,
  created_at timestamp with time zone default now() not null,
  expires_at timestamp with time zone not null,
  used_at timestamp with time zone,
  attempts integer default 0 not null,
  connection_id uuid,
  constraint agent_link_codes_pkey PRIMARY KEY (id),
  constraint agent_link_codes_code_hash_key UNIQUE (code_hash),
  constraint agent_link_codes_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES agent_connections(id) ON DELETE SET NULL,
  constraint agent_link_codes_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES profiles(id) ON DELETE CASCADE,
  constraint agent_link_codes_attempts_check CHECK ((attempts >= 0)),
  constraint agent_link_codes_code_hash_check CHECK ((code_hash ~ '^[0-9a-f]{64}$'::text)),
  constraint agent_link_codes_label_check CHECK (((char_length(btrim(label)) >= 1) AND (char_length(btrim(label)) <= 60))),
  constraint agent_link_codes_telegram_user_id_check CHECK ((telegram_user_id > 0))
);
alter table public.agent_link_codes enable row level security;

-- ── agent_action_requests ───────────────────────────────────────
create table public.agent_action_requests (
  id uuid default gen_random_uuid() not null,
  teacher_id uuid not null,
  connection_id uuid,
  tool_name text not null,
  args jsonb not null,
  args_hash text generated always as (public.agent_sha256_hex(args::text)) stored,  -- INFERRED, see header
  summary text not null,
  preview jsonb default '{}'::jsonb not null,
  idempotency_key text not null,
  status text default 'pending'::text not null,
  created_at timestamp with time zone default now() not null,
  expires_at timestamp with time zone not null,
  decided_at timestamp with time zone,
  decided_by uuid,
  executed_at timestamp with time zone,
  finished_at timestamp with time zone,
  result jsonb,
  error_code text,
  error_message text,
  constraint agent_action_requests_pkey PRIMARY KEY (id),
  constraint agent_action_requests_teacher_id_idempotency_key_key UNIQUE (teacher_id, idempotency_key),
  constraint agent_action_requests_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES agent_connections(id) ON DELETE SET NULL,
  constraint agent_action_requests_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES profiles(id) ON DELETE SET NULL,
  constraint agent_action_requests_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES profiles(id) ON DELETE CASCADE,
  constraint agent_action_requests_args_check CHECK (((jsonb_typeof(args) = 'object'::text) AND (octet_length((args)::text) <= 65536))),
  constraint agent_action_requests_error_code_check CHECK (((error_code IS NULL) OR (char_length(error_code) <= 60))),
  constraint agent_action_requests_error_message_check CHECK (((error_message IS NULL) OR (char_length(error_message) <= 500))),
  constraint agent_action_requests_idempotency_key_check CHECK (((char_length(idempotency_key) >= 8) AND (char_length(idempotency_key) <= 100))),
  constraint agent_action_requests_preview_check CHECK ((octet_length((preview)::text) <= 65536)),
  constraint agent_action_requests_result_check CHECK (((result IS NULL) OR (octet_length((result)::text) <= 65536))),
  constraint agent_action_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'executing'::text, 'succeeded'::text, 'failed'::text, 'rejected'::text, 'expired'::text]))),
  constraint agent_action_requests_summary_check CHECK (((char_length(summary) >= 1) AND (char_length(summary) <= 2000))),
  constraint agent_action_requests_tool_name_check CHECK ((tool_name ~ '^[a-z][a-z_]{2,59}$'::text))
);
alter table public.agent_action_requests enable row level security;

-- ── agent_activity_log ──────────────────────────────────────────
create table public.agent_activity_log (
  id bigint generated always as identity,  -- INFERRED, see header
  teacher_id uuid,
  connection_id uuid,
  request_id uuid,
  event text not null,
  tool_name text,
  ok boolean not null,
  error_code text,
  detail jsonb default '{}'::jsonb not null,
  created_at timestamp with time zone default now() not null,
  constraint agent_activity_log_pkey PRIMARY KEY (id),
  constraint agent_activity_log_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES agent_connections(id) ON DELETE SET NULL,
  constraint agent_activity_log_request_id_fkey FOREIGN KEY (request_id) REFERENCES agent_action_requests(id) ON DELETE SET NULL,
  constraint agent_activity_log_teacher_id_fkey FOREIGN KEY (teacher_id) REFERENCES profiles(id) ON DELETE CASCADE,
  constraint agent_activity_log_detail_check CHECK ((octet_length((detail)::text) <= 4096)),
  constraint agent_activity_log_error_code_check CHECK (((error_code IS NULL) OR (char_length(error_code) <= 60))),
  constraint agent_activity_log_event_check CHECK ((event = ANY (ARRAY['read'::text, 'propose'::text, 'approve'::text, 'reject'::text, 'execute'::text, 'link_code'::text, 'link'::text, 'revoke'::text, 'heartbeat'::text, 'denied'::text, 'rate_limited'::text]))),
  constraint agent_activity_log_tool_name_check CHECK (((tool_name IS NULL) OR (char_length(tool_name) <= 60)))
);
alter table public.agent_activity_log enable row level security;

-- ── indexes (those not created by a constraint) ───────────────────────
CREATE INDEX agent_action_requests_connection_idx ON public.agent_action_requests USING btree (connection_id, created_at DESC);
CREATE INDEX agent_action_requests_teacher_status_idx ON public.agent_action_requests USING btree (teacher_id, status, created_at DESC);
CREATE INDEX agent_activity_log_connection_idx ON public.agent_activity_log USING btree (connection_id, created_at DESC);
CREATE INDEX agent_activity_log_teacher_idx ON public.agent_activity_log USING btree (teacher_id, created_at DESC);
CREATE UNIQUE INDEX agent_connections_active_telegram_idx ON public.agent_connections USING btree (telegram_user_id) WHERE (status = 'active'::text);
CREATE INDEX agent_connections_teacher_idx ON public.agent_connections USING btree (teacher_id, created_at DESC);
CREATE INDEX agent_link_codes_teacher_idx ON public.agent_link_codes USING btree (teacher_id, created_at DESC);

-- ── policies: a teacher reads only their own rows; nobody writes through the API ──
create policy agent_action_requests_select_own on public.agent_action_requests for select using ((teacher_id = auth.uid()));
create policy agent_activity_log_select_own on public.agent_activity_log for select using ((teacher_id = auth.uid()));
create policy agent_connections_select_own on public.agent_connections for select using ((teacher_id = auth.uid()));
create policy agent_link_codes_select_own on public.agent_link_codes for select using ((teacher_id = auth.uid()));

-- ── functions (bodies exactly as Production returned them, line endings normalised) ──
CREATE OR REPLACE FUNCTION public.agent_caller_is_teacher()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'teacher');
$function$;

CREATE OR REPLACE FUNCTION public.agent_action_requests_freeze()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.args is distinct from old.args or new.tool_name is distinct from old.tool_name
     or new.teacher_id is distinct from old.teacher_id or new.idempotency_key is distinct from old.idempotency_key
     or new.created_at is distinct from old.created_at then
    raise exception 'agent request arguments cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.agent_authenticate(p_token_hash text, p_telegram_user_id bigint)
 RETURNS TABLE(connection_id uuid, teacher_id uuid, telegram_user_id bigint, label text, recent_events integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_conn public.agent_connections;
begin
  select * into v_conn from public.agent_connections c where c.token_hash = p_token_hash;
  if not found or v_conn.status <> 'active' or v_conn.expires_at <= now() then
    return;
  end if;
  if p_telegram_user_id is distinct from v_conn.telegram_user_id then
    insert into public.agent_activity_log (teacher_id, connection_id, event, ok, error_code)
    values (v_conn.teacher_id, v_conn.id, 'denied', false, 'telegram_mismatch');
    return;
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_conn.teacher_id and p.role = 'teacher') then
    return;
  end if;
  update public.agent_connections set last_used_at = now() where id = v_conn.id;
  return query
    select v_conn.id, v_conn.teacher_id, v_conn.telegram_user_id, v_conn.label,
           (select count(*)::integer from public.agent_activity_log a
             where a.connection_id = v_conn.id and a.created_at > now() - interval '1 minute' and a.event in ('read', 'propose', 'denied', 'rate_limited'));
end;
$function$;

CREATE OR REPLACE FUNCTION public.agent_begin_execution(p_request_id uuid, p_teacher_id uuid, p_args_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row public.agent_action_requests;
begin
  select * into v_row from public.agent_action_requests where id = p_request_id and teacher_id = p_teacher_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  if v_row.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'not_pending', 'status', v_row.status);
  end if;
  if v_row.expires_at <= now() then
    update public.agent_action_requests set status = 'expired' where id = p_request_id;
    return jsonb_build_object('ok', false, 'code', 'expired');
  end if;
  if v_row.args_hash <> p_args_hash then
    return jsonb_build_object('ok', false, 'code', 'args_mismatch');
  end if;
  if v_row.connection_id is not null and not exists (select 1 from public.agent_connections c where c.id = v_row.connection_id and c.status = 'active') then
    update public.agent_action_requests set status = 'rejected', decided_at = now(), error_code = 'connection_revoked' where id = p_request_id;
    return jsonb_build_object('ok', false, 'code', 'connection_revoked');
  end if;
  update public.agent_action_requests
     set status = 'executing', decided_at = now(), decided_by = p_teacher_id, executed_at = now()
   where id = p_request_id;
  insert into public.agent_activity_log (teacher_id, connection_id, request_id, event, tool_name, ok)
  values (p_teacher_id, v_row.connection_id, p_request_id, 'approve', v_row.tool_name, true);
  return jsonb_build_object('ok', true, 'tool_name', v_row.tool_name, 'args', v_row.args, 'connection_id', v_row.connection_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.agent_create_link_code(p_telegram_user_id bigint, p_label text)
 RETURNS TABLE(code text, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex');
  v_raw text := '';
  v_code text;
  v_expires timestamptz := now() + interval '10 minutes';
  i integer;
begin
  if not public.agent_caller_is_teacher() then
    raise exception 'only teacher accounts can link Hermes' using errcode = '42501';
  end if;
  if p_telegram_user_id is null or p_telegram_user_id <= 0 or p_telegram_user_id > 9999999999999 then
    raise exception 'invalid Telegram user id' using errcode = '22023';
  end if;
  if p_label is null or char_length(btrim(p_label)) not between 1 and 60 then
    raise exception 'label must be 1-60 characters' using errcode = '22023';
  end if;
  if exists (select 1 from public.agent_connections c where c.telegram_user_id = p_telegram_user_id and c.status = 'active' and c.teacher_id <> auth.uid()) then
    raise exception 'this Telegram account is already linked to another Class N account' using errcode = '23505';
  end if;
  if (select count(*) from public.agent_link_codes l where l.teacher_id = auth.uid() and l.used_at is null and l.expires_at > now()) >= 3 then
    raise exception 'too many open link codes; wait for them to expire' using errcode = '54000';
  end if;

  -- uuid v4 has fixed version/variant nibbles; take bytes that are fully random.
  for i in 0..9 loop
    v_raw := v_raw || substr(v_alphabet, (get_byte(v_bytes, (array[0,1,2,3,4,5,10,11,12,13])[i + 1]) % 32) + 1, 1);
  end loop;
  v_code := 'CN-' || substr(v_raw, 1, 5) || '-' || substr(v_raw, 6, 5);

  insert into public.agent_link_codes (teacher_id, code_hash, telegram_user_id, label, expires_at)
  values (auth.uid(), public.agent_sha256_hex(v_code), p_telegram_user_id, btrim(p_label), v_expires);

  insert into public.agent_activity_log (teacher_id, event, ok, detail)
  values (auth.uid(), 'link_code', true, jsonb_build_object('telegram_user_id_suffix', right(p_telegram_user_id::text, 3)));

  return query select v_code, v_expires;
end;
$function$;

CREATE OR REPLACE FUNCTION public.agent_create_request(p_teacher_id uuid, p_connection_id uuid, p_tool text, p_args jsonb, p_summary text, p_preview jsonb, p_idempotency_key text, p_ttl_minutes integer)
 RETURNS SETOF agent_action_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_existing public.agent_action_requests;
begin
  select * into v_existing from public.agent_action_requests r where r.teacher_id = p_teacher_id and r.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.args_hash <> public.agent_sha256_hex(p_args::text) or v_existing.tool_name <> p_tool then
      raise exception 'idempotency key reused with different arguments' using errcode = '23505';
    end if;
    return next v_existing;
    return;
  end if;
  if (select count(*) from public.agent_action_requests r where r.connection_id = p_connection_id and r.status = 'pending' and r.expires_at > now()) >= 20 then
    raise exception 'too many pending requests for this connection' using errcode = '54000';
  end if;
  return query
    insert into public.agent_action_requests (teacher_id, connection_id, tool_name, args, summary, preview, idempotency_key, expires_at)
    values (p_teacher_id, p_connection_id, p_tool, p_args, p_summary, coalesce(p_preview, '{}'::jsonb), p_idempotency_key,
            now() + make_interval(mins => greatest(1, least(coalesce(p_ttl_minutes, 30), 1440))))
    returning *;
end;
$function$;

CREATE OR REPLACE FUNCTION public.agent_finish_execution(p_request_id uuid, p_ok boolean, p_result jsonb, p_error_code text, p_error_message text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row public.agent_action_requests;
begin
  select * into v_row from public.agent_action_requests where id = p_request_id for update;
  if not found or v_row.status <> 'executing' then
    raise exception 'request is not executing' using errcode = '55000';
  end if;
  update public.agent_action_requests
     set status = case when p_ok then 'succeeded' else 'failed' end,
         finished_at = now(),
         result = case when p_result is null or octet_length(p_result::text) > 65536 then null else p_result end,
         error_code = left(p_error_code, 60),
         error_message = left(p_error_message, 500)
   where id = p_request_id;
  insert into public.agent_activity_log (teacher_id, connection_id, request_id, event, tool_name, ok, error_code)
  values (v_row.teacher_id, v_row.connection_id, p_request_id, 'execute', v_row.tool_name, p_ok, left(p_error_code, 60));
end;
$function$;

CREATE OR REPLACE FUNCTION public.agent_heartbeat(p_connection_id uuid, p_bridge_version text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  update public.agent_connections
     set last_heartbeat_at = now(), bridge_version = left(p_bridge_version, 40)
   where id = p_connection_id and status = 'active';
$function$;

CREATE OR REPLACE FUNCTION public.agent_log(p_teacher_id uuid, p_connection_id uuid, p_request_id uuid, p_event text, p_tool text, p_ok boolean, p_error_code text, p_detail jsonb)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  insert into public.agent_activity_log (teacher_id, connection_id, request_id, event, tool_name, ok, error_code, detail)
  values (p_teacher_id, p_connection_id, p_request_id, p_event, p_tool, p_ok, left(p_error_code, 60), coalesce(p_detail, '{}'::jsonb));
$function$;

CREATE OR REPLACE FUNCTION public.agent_redeem_link_code(p_code_hash text, p_telegram_user_id bigint, p_token_hash text, p_token_hint text)
 RETURNS TABLE(connection_id uuid, teacher_label text, outcome text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_code public.agent_link_codes;
  v_conn_id uuid;
begin
  select * into v_code from public.agent_link_codes l where l.code_hash = p_code_hash for update;
  if not found then
    return query select null::uuid, null::text, 'invalid_code';
    return;
  end if;
  if v_code.used_at is not null then
    return query select null::uuid, null::text, 'code_used';
    return;
  end if;
  if v_code.expires_at <= now() then
    return query select null::uuid, null::text, 'code_expired';
    return;
  end if;
  if v_code.attempts >= 5 then
    return query select null::uuid, null::text, 'code_locked';
    return;
  end if;
  if p_telegram_user_id is distinct from v_code.telegram_user_id then
    update public.agent_link_codes set attempts = attempts + 1 where id = v_code.id;
    insert into public.agent_activity_log (teacher_id, event, ok, error_code) values (v_code.teacher_id, 'link', false, 'telegram_mismatch');
    return query select null::uuid, null::text, 'telegram_mismatch';
    return;
  end if;
  if not exists (select 1 from public.profiles p where p.id = v_code.teacher_id and p.role = 'teacher') then
    return query select null::uuid, null::text, 'not_teacher';
    return;
  end if;
  -- Re-linking the same Telegram account replaces its previous connection.
  update public.agent_connections set status = 'revoked', revoked_at = now(), revoked_by = v_code.teacher_id
   where telegram_user_id = p_telegram_user_id and status = 'active' and teacher_id = v_code.teacher_id;
  if exists (select 1 from public.agent_connections c where c.telegram_user_id = p_telegram_user_id and c.status = 'active') then
    return query select null::uuid, null::text, 'telegram_taken';
    return;
  end if;
  insert into public.agent_connections (teacher_id, label, token_hash, token_hint, telegram_user_id)
  values (v_code.teacher_id, v_code.label, p_token_hash, p_token_hint, p_telegram_user_id)
  returning id into v_conn_id;
  update public.agent_link_codes set used_at = now(), connection_id = v_conn_id where id = v_code.id;
  insert into public.agent_activity_log (teacher_id, connection_id, event, ok) values (v_code.teacher_id, v_conn_id, 'link', true);
  return query select v_conn_id, v_code.label, 'linked';
end;
$function$;

CREATE OR REPLACE FUNCTION public.agent_reject_request(p_request_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_row public.agent_action_requests;
begin
  select * into v_row from public.agent_action_requests where id = p_request_id and teacher_id = auth.uid() for update;
  if not found then
    raise exception 'request not found' using errcode = 'P0002';
  end if;
  if v_row.status <> 'pending' then
    return v_row.status;
  end if;
  if v_row.expires_at <= now() then
    update public.agent_action_requests set status = 'expired' where id = p_request_id;
    return 'expired';
  end if;
  update public.agent_action_requests set status = 'rejected', decided_at = now(), decided_by = auth.uid() where id = p_request_id;
  insert into public.agent_activity_log (teacher_id, connection_id, request_id, event, tool_name, ok)
  values (auth.uid(), v_row.connection_id, p_request_id, 'reject', v_row.tool_name, true);
  return 'rejected';
end;
$function$;

CREATE OR REPLACE FUNCTION public.agent_revoke_connection(p_connection_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_found boolean;
begin
  update public.agent_connections
     set status = 'revoked', revoked_at = now(), revoked_by = auth.uid()
   where id = p_connection_id and teacher_id = auth.uid() and status = 'active'
  returning true into v_found;
  if coalesce(v_found, false) then
    -- Pending proposals from a revoked connection can no longer be approved.
    update public.agent_action_requests set status = 'rejected', decided_at = now(), decided_by = auth.uid(), error_code = 'connection_revoked'
     where connection_id = p_connection_id and status = 'pending';
    insert into public.agent_activity_log (teacher_id, connection_id, event, ok) values (auth.uid(), p_connection_id, 'revoke', true);
  end if;
  return coalesce(v_found, false);
end;
$function$;

-- ── trigger ───────────────────────────────────────────────────────────
create trigger agent_action_requests_freeze before update on public.agent_action_requests for each row execute function public.agent_action_requests_freeze();

-- ── table privileges (inventory section H) ─────────────────────────────
revoke all on public.agent_connections, public.agent_link_codes, public.agent_action_requests, public.agent_activity_log from public, anon, authenticated;
grant select on public.agent_connections, public.agent_link_codes, public.agent_action_requests, public.agent_activity_log to authenticated;
grant all on public.agent_connections, public.agent_link_codes, public.agent_action_requests, public.agent_activity_log to service_role;

-- ── function privileges (INFERRED, see header) ─────────────────────────
revoke all on function public.agent_action_requests_freeze() from public, anon, authenticated;
grant execute on function public.agent_action_requests_freeze() to service_role;
revoke all on function public.agent_authenticate(text, bigint) from public, anon, authenticated;
grant execute on function public.agent_authenticate(text, bigint) to service_role;
revoke all on function public.agent_begin_execution(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.agent_begin_execution(uuid, uuid, text) to service_role;
revoke all on function public.agent_caller_is_teacher() from public, anon, authenticated;
grant execute on function public.agent_caller_is_teacher() to authenticated, service_role;
revoke all on function public.agent_create_link_code(bigint, text) from public, anon, authenticated;
grant execute on function public.agent_create_link_code(bigint, text) to authenticated, service_role;
revoke all on function public.agent_create_request(uuid, uuid, text, jsonb, text, jsonb, text, integer) from public, anon, authenticated;
grant execute on function public.agent_create_request(uuid, uuid, text, jsonb, text, jsonb, text, integer) to service_role;
revoke all on function public.agent_finish_execution(uuid, boolean, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.agent_finish_execution(uuid, boolean, jsonb, text, text) to service_role;
revoke all on function public.agent_heartbeat(uuid, text) from public, anon, authenticated;
grant execute on function public.agent_heartbeat(uuid, text) to service_role;
revoke all on function public.agent_log(uuid, uuid, uuid, text, text, boolean, text, jsonb) from public, anon, authenticated;
grant execute on function public.agent_log(uuid, uuid, uuid, text, text, boolean, text, jsonb) to service_role;
revoke all on function public.agent_redeem_link_code(text, bigint, text, text) from public, anon, authenticated;
grant execute on function public.agent_redeem_link_code(text, bigint, text, text) to service_role;
revoke all on function public.agent_reject_request(uuid) from public, anon, authenticated;
grant execute on function public.agent_reject_request(uuid) to authenticated, service_role;
revoke all on function public.agent_revoke_connection(uuid) from public, anon, authenticated;
grant execute on function public.agent_revoke_connection(uuid) to authenticated, service_role;
revoke all on function public.agent_sha256_hex(text) from public, anon, authenticated;
grant execute on function public.agent_sha256_hex(text) to authenticated, service_role;

commit;
