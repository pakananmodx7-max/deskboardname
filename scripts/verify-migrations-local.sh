#!/usr/bin/env bash
# Replay every migration in supabase/migrations/ on a DISPOSABLE local
# PostgreSQL 16, then run the committed post-checks and the staging
# identity/seed scripts. Proves the migration history builds a database
# from zero — the same thing creating the Supabase staging project does.
#
# NEVER point this at Supabase (staging or production). It creates and
# drops its own database and refuses to run against a non-local host.
#
# Usage:
#   PGHOST=localhost PGPORT=5432 PGUSER=postgres scripts/verify-migrations-local.sh
# (PGPASSWORD if the server needs one.) Used by .github/workflows/ci.yml.
set -euo pipefail

cd "$(dirname "$0")/.."

host="${PGHOST:-localhost}"
case "$host" in
  localhost|127.0.0.1|::1|/*) ;;
  *) echo "Refusing to run against non-local PGHOST=$host" >&2; exit 2 ;;
esac

export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"

db="classn_migration_replay_$$"
psql_db() { psql -v ON_ERROR_STOP=1 -q -X -d "$db" "$@"; }

cleanup() { dropdb --if-exists "$db" >/dev/null 2>&1 || true; }
trap cleanup EXIT

createdb "$db"
echo "== shim"
psql_db -f supabase/tests/00_shim.sql >/dev/null 2>&1

echo "== migrations"
count=0
for f in supabase/migrations/*.sql; do
  psql_db -f "$f" >/dev/null
  echo "  ok $(basename "$f")"
  count=$((count + 1))
done
echo "  applied $count migration files"

echo "== post-checks"
for f in supabase/checks/*_postcheck.sql; do
  # Rows whose boolean column is false fail the check.
  out="$(psql_db -A -F '|' -t -f "$f")"
  falses="$(printf '%s\n' "$out" | awk -F'|' '{for(i=1;i<=NF;i++) if($i=="f"){print; break}}')"
  if [ -n "$falses" ]; then
    echo "  FAIL $(basename "$f")"; printf '%s\n' "$falses"; exit 1
  fi
  echo "  ok $(basename "$f")"
done

echo "== staging identity guard"
if psql_db -f supabase/checks/assert_staging.sql >/dev/null 2>&1; then
  echo "  FAIL assert_staging.sql passed on an unmarked database"; exit 1
fi
echo "  ok assert_staging.sql refuses an unmarked database"
if psql_db -f supabase/staging/02_seed_synthetic.sql >/dev/null 2>&1; then
  echo "  FAIL seed ran on an unmarked database"; exit 1
fi
echo "  ok seed refuses an unmarked database"

psql_db -f supabase/staging/01_mark_as_staging.sql >/dev/null
psql_db -f supabase/checks/assert_staging.sql >/dev/null
echo "  ok empty database marked as staging; assert passes"

psql_db -c "update public.app_settings set value = 'true' where key = 'enable_teacher_registration'" >/dev/null
psql_db -c "insert into auth.users (email) values ('classn.staging.teacher1@example.com'), ('classn.staging.teacher2@example.com')" >/dev/null
psql_db -f supabase/staging/02_seed_synthetic.sql >/dev/null
psql_db -f supabase/staging/02_seed_synthetic.sql >/dev/null
students="$(psql_db -A -t -c "select count(*) from public.students")"
if [ "$students" != "40" ]; then
  echo "  FAIL expected 40 synthetic students after two seed runs, got $students"; exit 1
fi
echo "  ok synthetic seed is idempotent (40 students)"

echo "== done"
