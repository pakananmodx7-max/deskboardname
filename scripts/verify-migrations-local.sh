#!/usr/bin/env bash
# Replay every migration in supabase/migrations/ on a DISPOSABLE local
# PostgreSQL 16 (with the Supabase shim in supabase/tests/00_shim.sql),
# run the committed pre/post-checks, prove the 0034 rollback round-trips,
# and run the Smart Documents SQL regression test.
#
# NEVER point this at Supabase. It creates and drops its own database and
# refuses to run against a non-local host.
#
# Usage:
#   PGHOST=localhost PGPORT=5432 PGUSER=postgres scripts/verify-migrations-local.sh
# (PGPASSWORD if needed.) Used by .github/workflows/ci.yml.
#
# Limits: the shim is not Supabase. It proves SQL validity, ordering, RLS
# and RPC behaviour in plain PostgreSQL; it does not exercise GoTrue,
# PostgREST or the Storage API (docs/smart-documents/adr/0011-*.md).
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
rows() { psql_db -A -F '|' -t -f "$1"; }
# Fail if any row of a check file has ok = false (3rd column "f").
assert_checks() {
  local file="$1" out falses
  out="$(rows "$file")"
  falses="$(printf '%s\n' "$out" | awk -F'|' '$3=="f"')"
  if [ -n "$falses" ]; then echo "  FAIL $(basename "$file")"; printf '%s\n' "$falses"; exit 1; fi
  printf '%s\n' "$out"
}
baseline() { printf '%s\n' "$1" | awk -F'|' '$1=="H8"||$1=="P11"{print $4}'; }

cleanup() { dropdb --if-exists "$db" >/dev/null 2>&1 || true; }
trap cleanup EXIT

createdb "$db"
echo "== shim"
psql_db -f supabase/tests/00_shim.sql >/dev/null 2>&1

echo "== migrations before 0034"
count=0
for f in supabase/migrations/*.sql; do
  case "$(basename "$f")" in 0034_*|0035_*|0036_*|0037_*|0038_*|0039_*) continue ;; esac
  psql_db -f "$f" >/dev/null
  count=$((count + 1))
done
echo "  applied $count migration files"

echo "== synthetic rows in existing tables (so the baseline is not all zeros)"
psql_db >/dev/null <<'SQL'
insert into auth.users (id, email, raw_app_meta_data) values
  ('11111111-0000-0000-0000-000000000001', 'baseline.teacher@example.com', '{"krunameclass_allow_teacher": "true"}');
insert into public.classrooms (id, teacher_id, name, academic_year, semester)
  values ('11111111-0000-0000-0000-0000000000c1', '11111111-0000-0000-0000-000000000001', 'ม.1/1 (baseline)', '2569', '2');
insert into public.students (id, first_name, last_name, created_by)
  values ('11111111-0000-0000-0000-0000000000a1', 'ทดสอบ', 'ฐานข้อมูล', '11111111-0000-0000-0000-000000000001');
SQL
echo "  ok"

echo "== 0034 pre-check"
pre="$(assert_checks supabase/checks/0034_precheck.sql)"
base_before="$(baseline "$pre")"
echo "  ok ($base_before)"

echo "== apply 0034"
psql_db -f supabase/migrations/0034_smart_documents_core.sql >/dev/null
post="$(assert_checks supabase/checks/0034_postcheck.sql)"
base_after="$(baseline "$post")"
expected="$(printf '%s' "$base_before" | awk '{
  for (i = 1; i <= NF; i++) { split($i, kv, "="); if (kv[1] == "app_settings" || kv[1] == "storage_buckets") kv[2]++; $i = kv[1] "=" kv[2] }
  print }')"
if [ "$base_after" != "$expected" ]; then
  echo "  FAIL baseline changed: expected [$expected] got [$base_after]"; exit 1
fi
echo "  ok post-check; existing counts unchanged (+1 app_settings row, +1 bucket)"

echo "== rollback 0034 and re-check"
psql_db -f supabase/checks/0034_rollback.sql >/dev/null
# The rollback leaves the empty bucket (SQL may not delete storage rows);
# simulate the owner's Dashboard step "Delete bucket" (Storage API).
psql_db -c "set storage.allow_delete_query = 'true'; delete from storage.buckets where id = 'smart-doc-sources'" >/dev/null
again="$(assert_checks supabase/checks/0034_precheck.sql)"
if [ "$(baseline "$again")" != "$base_before" ]; then
  echo "  FAIL rollback did not restore baseline: [$base_before] vs [$(baseline "$again")]"; exit 1
fi
echo "  ok rollback restores the exact pre-0034 state"

echo "== re-apply 0034 and later migrations"
for f in supabase/migrations/*.sql; do
  case "$(basename "$f")" in 0034_*|0035_*|0036_*|0037_*|0038_*|0039_*) psql_db -f "$f" >/dev/null ;; esac
done
assert_checks supabase/checks/0034_postcheck.sql >/dev/null
echo "  ok"

echo "== earlier post-checks still pass"
for f in supabase/checks/00{30,31,32,33}_postcheck.sql; do
  assert_checks "$f" >/dev/null
  echo "  ok $(basename "$f")"
done

echo "== smart documents regression test"
out="$(PGOPTIONS="-c client_min_messages=notice" psql_db -f supabase/tests/0034_smart_documents_core.sql 2>&1)" || { printf '%s\n' "$out" | tail -20; exit 1; }
oks="$(printf '%s\n' "$out" | grep -c 'ok - ' || true)"
printf '%s\n' "$out" | grep -q 'ALL 0034 SMART DOCUMENT TESTS PASSED' || { printf '%s\n' "$out" | tail -20; exit 1; }
echo "  ok $oks assertions"

echo "== done"
