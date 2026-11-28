#!/usr/bin/env bash
# Verify migration 0034 on DISPOSABLE local PostgreSQL 16 databases (with the
# Supabase shim in supabase/tests/00_shim.sql), in two scenarios:
#
#   A. full    — every migration 0001–0033 replayed (the repo's history)
#   B. prod    — full replay, then reshaped to Production as reported by
#                the preflight on 2026-11-28 (supabase/tests/fixtures/
#                production_shape_2026_11_28.sql): no 0012 tables, no 0028
#                (app_settings / gate), 3 buckets, agent_* tables
#
# For each: preflight → 0034 → post-check (+ baseline comparison) →
# rollback → preflight again (baseline identical) → re-apply → the same
# cycle for 0035 and 0036 → SQL tests.
#
# NEVER point this at Supabase. It creates and drops its own databases and
# refuses to run against a non-local host. Used by .github/workflows/ci.yml.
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

# Migrations installed on Production must never change — add a new one instead.
check_installed() {
  local file="$1" expected="$2" actual
  actual="$(sha256sum "$file" | cut -d' ' -f1)"
  if [ "$actual" != "$expected" ]; then
    echo "FAIL: $file differs from the version installed on Production." >&2
    echo "      Never edit an applied migration — add a new one." >&2
    exit 1
  fi
  echo "ok $(basename "$file") matches the version installed on Production"
}
check_installed supabase/migrations/0034_smart_documents_core.sql 7589b97ba3d731f60f4a79eab8c4cd9b040d80250a68e712906824f8c398733e  # 2026-11-28
check_installed supabase/migrations/0035_smart_doc_staff_directory.sql 7b950a5a62c0a9728ac7f4f792474344fc0be091e67f56560a30c630175c0043  # 2026-11-28
created=()
cleanup() { for d in "${created[@]:-}"; do [ -n "$d" ] && dropdb --if-exists "$d" >/dev/null 2>&1 || true; done; }
trap cleanup EXIT

run_scenario() {
  local name="$1" skip="$2"
  local db="classn_verify_${name}_$$"
  created+=("$db")
  psql_db() { psql -v ON_ERROR_STOP=1 -q -X -d "$db" "$@"; }
  # Fail if a required row has ok = false. Columns: step|kind|ok|check|detail
  assert_checks() {
    local out bad
    out="$(psql_db -A -F '|' -t -f "$1")"
    bad="$(printf '%s\n' "$out" | awk -F'|' '$2=="required" && $3!="t"')"
    if [ -z "$out" ]; then echo "  FAIL $(basename "$1") produced no rows (the query itself failed)" >&2; exit 1; fi
    if [ -n "$bad" ]; then echo "  FAIL $(basename "$1")" >&2; printf '%s\n' "$bad" >&2; exit 1; fi
    printf '%s\n' "$out"
  }
  baseline() { printf '%s\n' "$1" | awk -F'|' '$1=="B1"||$1=="P11"{print $5}'; }

  echo "===== scenario $name ====="
  createdb "$db"
  psql_db -f supabase/tests/00_shim.sql >/dev/null 2>&1

  local count=0
  for f in supabase/migrations/*.sql; do
    local base; base="$(basename "$f")"
    case "$base" in 0034_*|0035_*|0036_*|0037_*|0038_*|0039_*) continue ;; esac
    if [ -n "$skip" ] && [[ " $skip " == *" ${base:0:4} "* ]]; then continue; fi
    psql_db -f "$f" >/dev/null
    count=$((count + 1))
  done
  echo "  applied $count migration files${skip:+ (skipped: $skip)}"

  if [ "$name" = "prod" ]; then
    psql_db -f supabase/tests/fixtures/production_shape_2026_11_28.sql >/dev/null
    echo "  reshaped to Production (2026-11-28 preflight)"
  fi

  # synthetic rows in existing tables so the baseline is not all zeros
  psql_db >/dev/null <<'SQL'
insert into auth.users (id, email, raw_app_meta_data) values
  ('11111111-0000-0000-0000-000000000001', 'baseline.teacher@example.com', '{"krunameclass_allow_teacher": "true"}');
insert into public.classrooms (id, teacher_id, name, academic_year, semester)
  values ('11111111-0000-0000-0000-0000000000c1', '11111111-0000-0000-0000-000000000001', 'ม.1/1 (baseline)', '2569', '2');
insert into public.students (id, first_name, last_name, created_by)
  values ('11111111-0000-0000-0000-0000000000a1', 'ทดสอบ', 'ฐานข้อมูล', '11111111-0000-0000-0000-000000000001');
SQL

  local pre base_before post base_after expected again
  pre="$(assert_checks supabase/checks/0034_precheck.sql)"
  base_before="$(baseline "$pre")"
  echo "  ok preflight"
  printf '%s\n' "$pre" | awk -F'|' '$2=="info"{printf "     %s %s: %s\n", $1, $4, $5}'
  echo "     B1 $base_before"

  psql_db -f supabase/migrations/0034_smart_documents_core.sql >/dev/null
  post="$(assert_checks supabase/checks/0034_postcheck.sql)"
  base_after="$(baseline "$post")"
  expected="$(printf '%s' "$base_before" | awk '{
    for (i = 1; i <= NF; i++) { split($i, kv, "="); if (kv[1] == "storage_buckets") kv[2]++; $i = kv[1] "=" kv[2] }
    print }')"
  if [ "$base_after" != "$expected" ]; then
    echo "  FAIL baseline changed: expected [$expected] got [$base_after]"; exit 1
  fi
  echo "  ok 0034 applied; post-check passed; existing tables/policies/rows unchanged (+1 bucket)"

  psql_db -f supabase/checks/0034_rollback.sql >/dev/null
  # The rollback leaves the empty bucket (SQL may not delete storage rows);
  # simulate the owner's Dashboard step "Delete bucket" (Storage API).
  psql_db -c "set storage.allow_delete_query = 'true'; delete from storage.buckets where id = 'smart-doc-sources'" >/dev/null
  again="$(assert_checks supabase/checks/0034_precheck.sql)"
  if [ "$(baseline "$again")" != "$base_before" ]; then
    echo "  FAIL rollback did not restore baseline: [$base_before] vs [$(baseline "$again")]"; exit 1
  fi
  echo "  ok rollback restores the exact pre-0034 state"

  psql_db -f supabase/migrations/0034_smart_documents_core.sql >/dev/null
  assert_checks supabase/checks/0034_postcheck.sql >/dev/null
  if psql_db -f supabase/migrations/0034_smart_documents_core.sql >/dev/null 2>&1; then
    echo "  FAIL 0034 ran twice"; exit 1
  fi
  echo "  ok re-applied; a second run is refused"

  for f in supabase/checks/00{30,31,32,33}_postcheck.sql; do
    if [ -n "$skip" ] && [[ " $skip " == *" $(basename "$f" | cut -c1-4) "* ]]; then continue; fi
    out="$(psql_db -A -F '|' -t -f "$f")"
    if printf '%s\n' "$out" | awk -F'|' '{for(i=1;i<=NF;i++) if($i=="f"){found=1}} END{exit !found}'; then
      echo "  FAIL $(basename "$f") after 0034"; printf '%s\n' "$out"; exit 1
    fi
  done
  echo "  ok earlier post-checks still pass"

  # ── 0035 (staff directory): same cycle ──────────────────────────────
  local pre35 base35 post35 after35 expected35
  pre35="$(assert_checks supabase/checks/0035_precheck.sql)"
  base35="$(baseline "$pre35")"
  psql_db -f supabase/migrations/0035_smart_doc_staff_directory.sql >/dev/null
  post35="$(assert_checks supabase/checks/0035_postcheck.sql)"
  after35="$(baseline "$post35")"
  expected35="$(printf '%s' "$base35" | awk '{
    for (i = 1; i <= NF; i++) { split($i, kv, "="); if (kv[1] == "storage_buckets") kv[2]++; $i = kv[1] "=" kv[2] }
    print }')"
  if [ "$after35" != "$expected35" ]; then echo "  FAIL 0035 baseline: expected [$expected35] got [$after35]"; exit 1; fi
  psql_db -f supabase/checks/0035_rollback.sql >/dev/null
  psql_db -c "set storage.allow_delete_query = 'true'; delete from storage.buckets where id = 'smart-doc-assets'" >/dev/null
  if [ "$(baseline "$(assert_checks supabase/checks/0035_precheck.sql)")" != "$base35" ]; then echo "  FAIL 0035 rollback baseline"; exit 1; fi
  psql_db -f supabase/migrations/0035_smart_doc_staff_directory.sql >/dev/null
  assert_checks supabase/checks/0035_postcheck.sql >/dev/null
  if psql_db -f supabase/migrations/0035_smart_doc_staff_directory.sql >/dev/null 2>&1; then echo "  FAIL 0035 ran twice"; exit 1; fi
  echo "  ok 0035: preflight, apply, post-check (+1 bucket only), rollback round-trip, re-apply, second run refused"

  # ── 0036 (template verification evidence): same cycle, no bucket ─────
  local pre36 base36 post36 after36 again36
  pre36="$(assert_checks supabase/checks/0036_precheck.sql)"
  base36="$(baseline "$pre36")"
  psql_db -f supabase/migrations/0036_smart_doc_template_verification.sql >/dev/null
  post36="$(assert_checks supabase/checks/0036_postcheck.sql)"
  after36="$(baseline "$post36")"
  if [ "$after36" != "$base36" ]; then echo "  FAIL 0036 baseline: expected [$base36] got [$after36]"; exit 1; fi
  psql_db -f supabase/checks/0036_rollback.sql >/dev/null
  again36="$(assert_checks supabase/checks/0036_precheck.sql)"
  if [ "$(baseline "$again36")" != "$base36" ]; then echo "  FAIL 0036 rollback baseline"; exit 1; fi
  psql_db -f supabase/migrations/0036_smart_doc_template_verification.sql >/dev/null
  assert_checks supabase/checks/0036_postcheck.sql >/dev/null
  if psql_db -f supabase/migrations/0036_smart_doc_template_verification.sql >/dev/null 2>&1; then echo "  FAIL 0036 ran twice"; exit 1; fi
  echo "  ok 0036: preflight, apply, post-check (counts identical), rollback round-trip, re-apply, second run refused"

  local out oks
  out="$(PGOPTIONS="-c client_min_messages=notice" psql_db -f supabase/tests/0034_smart_documents_core.sql 2>&1)" || { printf '%s\n' "$out" | tail -20; exit 1; }
  printf '%s\n' "$out" | grep -q 'ALL 0034 SMART DOCUMENT TESTS PASSED' || { printf '%s\n' "$out" | tail -20; exit 1; }
  oks="$(printf '%s\n' "$out" | grep -c 'ok - ' || true)"
  echo "  ok 0034: $oks SQL assertions"
  out="$(PGOPTIONS="-c client_min_messages=notice" psql_db -f supabase/tests/0035_staff_directory.sql 2>&1)" || { printf '%s\n' "$out" | tail -20; exit 1; }
  printf '%s\n' "$out" | grep -q 'ALL 0035 STAFF DIRECTORY TESTS PASSED' || { printf '%s\n' "$out" | tail -20; exit 1; }
  oks="$(printf '%s\n' "$out" | grep -c 'ok - ' || true)"
  echo "  ok 0035: $oks SQL assertions"
  out="$(PGOPTIONS="-c client_min_messages=notice" psql_db -f supabase/tests/0036_template_verification.sql 2>&1)" || { printf '%s\n' "$out" | tail -20; exit 1; }
  printf '%s\n' "$out" | grep -q 'ALL 0036 TEMPLATE VERIFICATION TESTS PASSED' || { printf '%s\n' "$out" | tail -20; exit 1; }
  oks="$(printf '%s\n' "$out" | grep -c 'ok - ' || true)"
  echo "  ok 0036: $oks SQL assertions"
}

run_scenario full ""
run_scenario prod ""
echo "== done"
