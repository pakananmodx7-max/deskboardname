#!/usr/bin/env bash
# Local integration stack for the Hermes gateway — DEV ONLY, synthetic data only.
#
#   PostgreSQL 16 (local, disposable database)   ← migrations 0001–0038 of this repo
#   Supabase Auth (GoTrue, real image)           ← real sign-in, real JWTs, real admin API
#   PostgREST (real image)                       ← real RLS, as on Supabase
#   Deno                                         ← the real Edge Functions of this repo
#   proxy.mjs                                    ← one URL with /auth/v1 /rest/v1 /functions/v1
#   Supabase Storage (real image, opt-in)        ← STACK_STORAGE=1: real uploads + storage RLS
#
# It never contacts a Supabase project, needs no project key and reads no
# real data. It exists so that the Edge Functions are EXECUTED (not unit-
# tested) against real authentication and real Row Level Security.
#
#   scripts/hermes-local-stack/up.sh [hs256|es256]     then     node scripts/hermes-local-stack/it.mjs
#   scripts/hermes-local-stack/down.sh
#
# Signing mode: hs256 = Auth signs sessions with a shared secret (legacy
# projects); es256 = Auth signs with an asymmetric key (new projects). The
# gateway must work in both without being told which — that is tested.
#
# Needs: Docker, psql, node, and `deno` (or npx). Refuses a non-local PGHOST.
set -euo pipefail
cd "$(dirname "$0")/../.."
HERE=scripts/hermes-local-stack
MODE="${1:-hs256}"
STATE="${HERMES_STACK_STATE:-/tmp/classn-hermes-stack}"
DB=classn_hermes_it
export PGHOST="${PGHOST:-/var/run/postgresql}"
case "$PGHOST" in localhost | 127.0.0.1 | ::1 | /*) ;; *)
  echo "Refusing non-local PGHOST=$PGHOST" >&2
  exit 2
  ;;
esac
PORT_AUTH=54991
PORT_REST=54992
PORT_TOOLS=54993
PORT_GATEWAY=54994
PORT_AGENT=54995
PORT_API=54990
PORT_STORAGE=54980
STACK_STORAGE="${STACK_STORAGE:-0}"
psql_su() { psql -v ON_ERROR_STOP=1 -q -X "$@"; }

"$HERE/down.sh" >/dev/null 2>&1 || true
mkdir -p "$STATE"
node "$HERE/keys.mjs" "$MODE" "$STATE" "http://127.0.0.1:$PORT_API"
set -a
# shellcheck disable=SC1091
. "$STATE/stack.env"
set +a

echo "== database $DB"
psql_su -d postgres -c "drop database if exists $DB" -c "create database $DB"
psql_su -d postgres <<SQL
do \$\$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then create role supabase_auth_admin login noinherit createrole; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login noinherit; end if;
end \$\$;
alter role supabase_auth_admin password '$STACK_DB_PASSWORD';
alter role authenticator password '$STACK_DB_PASSWORD';
alter role supabase_auth_admin set search_path = auth;
grant anon, authenticated, service_role to authenticator;
SQL
psql_su -d "$DB" -c "create schema auth authorization supabase_auth_admin" -c "grant create on database $DB to supabase_auth_admin"

echo "== Supabase Auth (GoTrue) on :$PORT_AUTH"
jwt_keys=()
if [ -n "${STACK_GOTRUE_JWT_KEYS:-}" ]; then jwt_keys=(-e "GOTRUE_JWT_KEYS=$STACK_GOTRUE_JWT_KEYS"); fi
docker run -d --name classn-hermes-auth --network host \
  -e GOTRUE_API_HOST=127.0.0.1 -e PORT=$PORT_AUTH -e API_EXTERNAL_URL="http://127.0.0.1:$PORT_API/auth/v1" -e GOTRUE_SITE_URL="http://127.0.0.1:$PORT_API" \
  -e GOTRUE_DB_DRIVER=postgres -e DATABASE_URL="postgres://supabase_auth_admin:$STACK_DB_PASSWORD@127.0.0.1:5432/$DB?search_path=auth" \
  -e GOTRUE_JWT_SECRET="$STACK_JWT_SECRET" "${jwt_keys[@]}" -e GOTRUE_JWT_EXP=3600 -e GOTRUE_JWT_AUD=authenticated \
  -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role \
  -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true -e GOTRUE_DISABLE_SIGNUP=false \
  -e GOTRUE_RATE_LIMIT_EMAIL_SENT=100000 -e GOTRUE_RATE_LIMIT_VERIFY=100000 -e GOTRUE_RATE_LIMIT_TOKEN_REFRESH=100000 \
  supabase/gotrue:v2.170.0 >/dev/null
for _ in $(seq 1 60); do
  curl -fsS "http://127.0.0.1:$PORT_AUTH/health" >/dev/null 2>&1 && break
  sleep 1
done
curl -fsS "http://127.0.0.1:$PORT_AUTH/health" >/dev/null || {
  docker logs classn-hermes-auth 2>&1 | tail -20
  echo "Auth did not start" >&2
  exit 1
}

if [ "$STACK_STORAGE" = "1" ]; then
  # Storage creates its own `storage` schema; it must run before the shim, whose storage
  # stand-ins then find the real tables in place (create-if-not-exists) and only add helpers.
  echo "== Supabase Storage on :$PORT_STORAGE (opt-in)"
  psql_su -d postgres -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = 'supabase_storage_admin') then create role supabase_storage_admin login superuser; end if; end \$\$" \
    -c "alter role supabase_storage_admin password '$STACK_DB_PASSWORD'" \
    -c "alter role supabase_storage_admin set storage.allow_delete_query = 'true'"
  # The shim (like Supabase today) refuses DELETE on storage tables unless the session sets
  # storage.allow_delete_query, which only the Storage API does. This older storage-api image does not
  # set it per query, so its login role carries it: deletes through the Storage API work (still under
  # the bucket's RLS policies, as the requesting user), direct SQL deletes stay refused.
  mkdir -p "$STATE/storage-files"
  docker run -d --name classn-hermes-storage --network host \
    -e SERVER_PORT=$PORT_STORAGE -e PORT=$PORT_STORAGE -e SERVER_HOST=127.0.0.1 \
    -e ANON_KEY="$STACK_ANON_KEY" -e SERVICE_KEY="$STACK_SERVICE_KEY" -e AUTH_JWT_SECRET="$STACK_PGRST_JWT" -e PGRST_JWT_SECRET="$STACK_PGRST_JWT" \
    -e DATABASE_URL="postgres://supabase_storage_admin:$STACK_DB_PASSWORD@127.0.0.1:5432/$DB" \
    -e FILE_SIZE_LIMIT=52428800 -e STORAGE_BACKEND=file -e FILE_STORAGE_BACKEND_PATH="$STATE/storage-files" \
    -e TENANT_ID=stub -e REGION=local -e GLOBAL_S3_BUCKET=stub -e ENABLE_IMAGE_TRANSFORMATION=false \
    -v "$STATE/storage-files:$STATE/storage-files" supabase/storage-api:v1.11.13 >/dev/null
  for _ in $(seq 1 60); do
    curl -fsS "http://127.0.0.1:$PORT_STORAGE/status" >/dev/null 2>&1 && break
    sleep 1
  done
  curl -fsS "http://127.0.0.1:$PORT_STORAGE/status" >/dev/null || {
    docker logs classn-hermes-storage 2>&1 | tail -20
    echo "Storage did not start" >&2
    exit 1
  }
fi

echo "== schema: shim (storage, helpers) + every migration in supabase/migrations"
export PGOPTIONS="-c client_min_messages=warning"
psql_su -d "$DB" -f supabase/tests/00_shim.sql >/dev/null 2>&1
for f in supabase/migrations/*.sql; do
  psql_su -d "$DB" -f "$f" >/dev/null || {
    echo "migration failed: $f" >&2
    exit 1
  }
done
# Auth inserts users as supabase_auth_admin; the profile trigger and the API roles need the usual grants
psql_su -d "$DB" <<'SQL'
grant usage on schema public to supabase_auth_admin;
grant usage on schema auth to anon, authenticated, service_role;
grant select on all tables in schema auth to service_role;
-- local stack only: synthetic teachers are created through the Auth admin API
update public.app_settings set value = 'true' where key = 'enable_teacher_registration';
-- local stack only: Smart Documents on, so the assistant's document tools can be exercised
update public.smart_doc_settings set value = 'true'::jsonb where key = 'enabled';
SQL

echo "== PostgREST on :$PORT_REST"
docker run -d --name classn-hermes-rest --network host \
  -e PGRST_DB_URI="postgres://authenticator:$STACK_DB_PASSWORD@127.0.0.1:5432/$DB" -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon \
  -e PGRST_JWT_SECRET="$STACK_PGRST_JWT" -e PGRST_SERVER_HOST=127.0.0.1 -e PGRST_SERVER_PORT=$PORT_REST -e PGRST_JWT_AUD=authenticated \
  postgrest/postgrest:v12.2.3 >/dev/null
for _ in $(seq 1 40); do
  curl -fsS "http://127.0.0.1:$PORT_REST/" >/dev/null 2>&1 && break
  sleep 1
done

echo "== Edge Functions (Deno) on :$PORT_TOOLS and :$PORT_GATEWAY, API on :$PORT_API"
# the Deno binary itself is started (not a wrapper), so the recorded pid is the function's own
if command -v deno >/dev/null 2>&1; then DENO_BIN="$(command -v deno)"; else DENO_BIN="$(npx --yes deno@2.9.6 eval 'console.log(Deno.execPath())')"; fi
DENO=("$DENO_BIN")
# the functions are type-checked by Deno before they are started (serving alone would not check types)
# a CA bundle is passed to Deno only where one is configured (an empty value makes Deno fail every request)
if [ -z "${DENO_CERT:-}" ] && [ -n "${SSL_CERT_FILE:-}" ]; then export DENO_CERT="$SSL_CERT_FILE"; fi
if [ -z "${DENO_CERT:-}" ]; then unset DENO_CERT; fi
NO_COLOR=1 "$DENO_BIN" check supabase/functions/teacher-agent-tools/index.ts supabase/functions/hermes-gateway/index.ts supabase/functions/hermes-agent/index.ts >"$STATE/deno-check.log" 2>&1 || {
  tail -30 "$STATE/deno-check.log"
  echo "Deno type check failed" >&2
  exit 1
}
fn_env=(SUPABASE_URL="http://127.0.0.1:$PORT_API" SUPABASE_ANON_KEY="$STACK_ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$STACK_SERVICE_KEY")
# STACK_AGENT_MODE=hs256: the functions sign agent sessions themselves with this stack's own secret
if [ "${STACK_AGENT_MODE:-}" = "hs256" ]; then fn_env+=(HERMES_AGENT_SESSION_MODE=hs256 "HERMES_JWT_SECRET=$STACK_JWT_SECRET"); fi
if [ -n "${STACK_FUNCTION_EXTRA_ENV:-}" ]; then
  # shellcheck disable=SC2206
  fn_env+=($STACK_FUNCTION_EXTRA_ENV)
fi
env "${fn_env[@]}" DENO_SERVE_ADDRESS="tcp:127.0.0.1:$PORT_TOOLS" nohup "${DENO[@]}" run --allow-net --allow-env supabase/functions/teacher-agent-tools/index.ts >"$STATE/fn-tools.log" 2>&1 &
echo $! >"$STATE/fn-tools.pid"
env "${fn_env[@]}" DENO_SERVE_ADDRESS="tcp:127.0.0.1:$PORT_GATEWAY" nohup "${DENO[@]}" run --allow-net --allow-env supabase/functions/hermes-gateway/index.ts >"$STATE/fn-gateway.log" 2>&1 &
echo $! >"$STATE/fn-gateway.pid"
# hermes-agent (the function the VPS runtime calls), configured as in Production: on, its own HS256 agent JWT
env "${fn_env[@]}" HERMES_AGENT_ENABLED=true HERMES_AGENT_DOCUMENT_TOOLS="${STACK_DOCUMENT_TOOLS-all}" "HERMES_AGENT_JWT_SECRET=$STACK_JWT_SECRET" DENO_SERVE_ADDRESS="tcp:127.0.0.1:$PORT_AGENT" nohup "${DENO[@]}" run --allow-net --allow-env supabase/functions/hermes-agent/index.ts >"$STATE/fn-agent.log" 2>&1 &
echo $! >"$STATE/fn-agent.pid"
PORT_STORAGE=$([ "$STACK_STORAGE" = "1" ] && echo $PORT_STORAGE) PORT_API=$PORT_API PORT_AUTH=$PORT_AUTH PORT_REST=$PORT_REST PORT_TOOLS=$PORT_TOOLS PORT_GATEWAY=$PORT_GATEWAY PORT_AGENT=$PORT_AGENT nohup node "$HERE/proxy.mjs" >"$STATE/proxy.log" 2>&1 &
echo $! >"$STATE/proxy.pid"
for _ in $(seq 1 120); do
  a=$(curl -s -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$PORT_API/functions/v1/teacher-agent-tools" -d '{}' || true)
  b=$(curl -s -o /dev/null -w '%{http_code}' -X POST "http://127.0.0.1:$PORT_API/functions/v1/hermes-gateway" -d '{}' || true)
  if [ "$a" != "000" ] && [ "$a" != "502" ] && [ "$b" != "000" ] && [ "$b" != "502" ]; then break; fi
  sleep 1
done
echo "== ready ($MODE): http://127.0.0.1:$PORT_API   state: $STATE   (functions answered $a / $b)"
