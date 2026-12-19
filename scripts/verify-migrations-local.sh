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
# cycle for 0035 and 0036 → 0037 (agent_* baseline, compared with the
# Production inventory) → the same cycle for 0038 → SQL tests.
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
    case "$base" in 0034_*|0035_*|0036_*|0037_*|0038_*|0039_*|0040_*|0041_*|0042_*) continue ;; esac
    if [ -n "$skip" ] && [[ " $skip " == *" ${base:0:4} "* ]]; then continue; fi
    psql_db -f "$f" >/dev/null
    count=$((count + 1))
  done
  echo "  applied $count migration files${skip:+ (skipped: $skip)}"

  if [ "$name" = "prod" ]; then
    psql_db -f supabase/tests/fixtures/production_shape_2026_11_28.sql >/dev/null
    # Production had the agent_* tables before any of 0034–0038 (owner's inventory, 2026-11-29)
    psql_db -f supabase/migrations/0037_agent_tables_baseline.sql >/dev/null
    echo "  reshaped to Production (2026-11-28 preflight + 2026-11-29 agent_* inventory)"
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

  # ── 0037 (agent_* baseline): creates on a fresh database, refuses where the tables exist ──
  agent_shape() { psql_db -A -t -F $'\t' -f supabase/diagnostics/agent_tables_inventory.sql | python3 scripts/compare-agent-inventory.py; }
  if [ "$name" = "prod" ]; then
    if psql_db -f supabase/migrations/0037_agent_tables_baseline.sql >/dev/null 2>&1; then echo "  FAIL 0037 ran where the agent_* tables exist"; exit 1; fi
    echo "  ok 0037: refused where the agent_* tables already exist (Production); nothing changed"
  else
    psql_db -f supabase/migrations/0037_agent_tables_baseline.sql >/dev/null
    if psql_db -f supabase/migrations/0037_agent_tables_baseline.sql >/dev/null 2>&1; then echo "  FAIL 0037 ran twice"; exit 1; fi
    echo "  ok 0037: applied on a fresh database; second run refused"
  fi
  agent_shape || { echo "  FAIL 0037: the agent_* objects differ from the Production inventory"; exit 1; }

  # ── 0038 (Hermes gateway): preflight, apply, post-check, rollback round-trip, re-apply ──
  local pre38 base38 post38 after38
  pre38="$(assert_checks supabase/checks/0038_precheck.sql)"
  base38="$(printf '%s\n' "$pre38" | awk -F'|' '$1=="B1"{print $5}')"
  psql_db -f supabase/migrations/0038_hermes_gateway.sql >/dev/null
  post38="$(assert_checks supabase/checks/0038_postcheck.sql)"
  after38="$(printf '%s\n' "$post38" | awk -F'|' '$1=="P9"{print $5}')"
  if [ "$after38" != "$base38" ]; then echo "  FAIL 0038 baseline: expected [$base38] got [$after38]"; exit 1; fi
  psql_db -f supabase/checks/0038_rollback.sql >/dev/null
  if [ "$(printf '%s\n' "$(assert_checks supabase/checks/0038_precheck.sql)" | awk -F'|' '$1=="B1"{print $5}')" != "$base38" ]; then echo "  FAIL 0038 rollback baseline"; exit 1; fi
  agent_shape >/dev/null || { echo "  FAIL 0038 rollback: the agent_* objects are not back to the Production inventory"; exit 1; }
  psql_db -f supabase/migrations/0038_hermes_gateway.sql >/dev/null
  assert_checks supabase/checks/0038_postcheck.sql >/dev/null
  if psql_db -f supabase/migrations/0038_hermes_gateway.sql >/dev/null 2>&1; then echo "  FAIL 0038 ran twice"; exit 1; fi
  echo "  ok 0038: preflight, apply, post-check (counts identical, switches off), rollback restores the agent_* inventory, re-apply, second run refused"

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
  out="$(PGOPTIONS="-c client_min_messages=notice" psql_db -f supabase/tests/0038_hermes_gateway.sql 2>&1)" || { printf '%s\n' "$out" | tail -20; exit 1; }
  printf '%s\n' "$out" | grep -q 'ALL 0038 HERMES GATEWAY TESTS PASSED' || { printf '%s\n' "$out" | tail -20; exit 1; }
  oks="$(printf '%s\n' "$out" | grep -c 'ok - ' || true)"
  echo "  ok 0038: $oks SQL assertions"

  # 0039 (prepared for 6C): apply, rollback, re-apply, second run refused, then real concurrent sessions
  psql_db -f supabase/migrations/0039_agent_atomic_bulk_writes.sql >/dev/null
  psql_db -f supabase/checks/0039_rollback.sql >/dev/null
  psql_db -f supabase/migrations/0039_agent_atomic_bulk_writes.sql >/dev/null
  if psql_db -f supabase/migrations/0039_agent_atomic_bulk_writes.sql >/dev/null 2>&1; then echo "  FAIL 0039 ran twice"; exit 1; fi
  out="$(PSQL="psql -d $db" supabase/tests/0039_atomic_bulk_concurrency.sh 2>&1)" || { printf '%s\n' "$out" | tail -20; exit 1; }
  printf '%s\n' "$out" | grep -q '0039 ATOMIC BULK CHECKS PASSED' || { printf '%s\n' "$out" | tail -20; exit 1; }
  echo "  ok 0039: apply, rollback, re-apply, second run refused; $(printf '%s\n' "$out" | grep -c '^ok ') concurrency/rollback checks"

  # 0040 (Phase 6C): apply, rollback (functions back to their 0038 text), re-apply, second run refused, assertions
  local fn_before fn_after
  fn_before="$(psql_db -At -c "select md5(string_agg(pg_get_functiondef(p.oid), '' order by p.proname)) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('hermes_worker_heartbeat', 'hermes_claim_job', 'hermes_status')")"
  psql_db -f supabase/migrations/0040_hermes_web_assistant.sql >/dev/null
  psql_db -f supabase/checks/0040_rollback.sql >/dev/null
  fn_after="$(psql_db -At -c "select md5(string_agg(pg_get_functiondef(p.oid), '' order by p.proname)) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('hermes_worker_heartbeat', 'hermes_claim_job', 'hermes_status')")"
  if [ "$fn_before" != "$fn_after" ]; then echo "  FAIL 0040 rollback does not restore the 0038 functions"; exit 1; fi
  psql_db -f supabase/migrations/0040_hermes_web_assistant.sql >/dev/null
  if psql_db -f supabase/migrations/0040_hermes_web_assistant.sql >/dev/null 2>&1; then echo "  FAIL 0040 ran twice"; exit 1; fi
  out="$(PGOPTIONS="-c client_min_messages=notice" psql_db -f supabase/tests/0040_hermes_web_assistant.sql 2>&1)" || { printf '%s\n' "$out" | tail -20; exit 1; }
  printf '%s\n' "$out" | grep -q 'ALL 0040 WEB ASSISTANT TESTS PASSED' || { printf '%s\n' "$out" | tail -20; exit 1; }
  echo "  ok 0040: apply, rollback restores the 0038 functions, re-apply, second run refused; $(printf '%s\n' "$out" | grep -c 'ok - ') SQL assertions"

  # 0041 (Phase 6D): Smart Documents per person — precheck, apply, postcheck, rollback restores 0034's switch, re-apply, assertions
  local en_before en_after pre41 post41
  en_before="$(psql_db -At -c "select md5(pg_get_functiondef('public.smart_doc_enabled()'::regprocedure))")"
  pre41="$(assert_checks supabase/checks/0041_precheck.sql)"
  psql_db -f supabase/migrations/0041_smart_doc_access.sql >/dev/null
  post41="$(assert_checks supabase/checks/0041_postcheck.sql)"
  psql_db -f supabase/checks/0041_rollback.sql >/dev/null
  en_after="$(psql_db -At -c "select md5(pg_get_functiondef('public.smart_doc_enabled()'::regprocedure))")"
  if [ "$en_before" != "$en_after" ]; then echo "  FAIL 0041 rollback does not restore smart_doc_enabled()"; exit 1; fi
  if [ "$(printf '%s\n' "$(assert_checks supabase/checks/0041_precheck.sql)" | awk -F'|' '$1=="B1"{print $5}')" != "$(printf '%s\n' "$pre41" | awk -F'|' '$1=="B1"{print $5}')" ]; then echo "  FAIL 0041 rollback baseline"; exit 1; fi
  psql_db -f supabase/migrations/0041_smart_doc_access.sql >/dev/null
  if psql_db -f supabase/migrations/0041_smart_doc_access.sql >/dev/null 2>&1; then echo "  FAIL 0041 ran twice"; exit 1; fi
  out="$(PGOPTIONS="-c client_min_messages=notice" psql_db -f supabase/tests/0041_smart_doc_access.sql 2>&1)" || { printf '%s\n' "$out" | tail -20; exit 1; }
  printf '%s\n' "$out" | grep -q 'ALL 0041 SMART DOCUMENT ACCESS TESTS PASSED' || { printf '%s\n' "$out" | tail -20; exit 1; }
  echo "  ok 0041: precheck, apply, postcheck, rollback restores the single switch and the counts, re-apply, second run refused; $(printf '%s\n' "$out" | grep -c 'ok - ') SQL assertions"

  # 0042 (Phase 6 P0-B.5): unknown usage is NULL, not 0 — precheck, apply (a stored 0/0 becomes NULL), postcheck,
  # rollback restores the 0038 function text, re-apply, second run refused, assertions
  local cj_before cj_after pre42 post42
  cj_before="$(psql_db -At -c "select md5(pg_get_functiondef('public.hermes_complete_job(text,uuid,jsonb,jsonb)'::regprocedure))")"
  psql_db >/dev/null <<'SQL'
insert into auth.users (id, email, raw_app_meta_data) values ('42000000-0000-0000-0000-0000000000ff', 'legacy42@example.com', '{"krunameclass_allow_teacher":"true"}');
insert into public.hermes_jobs (user_id, kind, prompt, idempotency_key, status, input_tokens, output_tokens)
  values ('42000000-0000-0000-0000-0000000000ff', 'assistant', 'legacy', repeat('f', 32), 'succeeded', 0, 0);
SQL
  pre42="$(assert_checks supabase/checks/0042_precheck.sql)"
  psql_db -f supabase/migrations/0042_hermes_usage_unknown.sql >/dev/null
  post42="$(assert_checks supabase/checks/0042_postcheck.sql)"
  if [ "$(printf '%s\n' "$pre42" | awk -F'|' '$1=="B1"{print $5}')" != "$(printf '%s\n' "$post42" | awk -F'|' '$1=="P4"{print $5}')" ]; then echo "  FAIL 0042 baseline changed"; exit 1; fi
  if [ "$(psql_db -At -c "select coalesce(input_tokens::text, 'NULL') from public.hermes_jobs where idempotency_key = repeat('f', 32)")" != "NULL" ]; then echo "  FAIL 0042 did not correct the stored 0"; exit 1; fi
  psql_db -f supabase/checks/0042_rollback.sql >/dev/null
  cj_after="$(psql_db -At -c "select md5(pg_get_functiondef('public.hermes_complete_job(text,uuid,jsonb,jsonb)'::regprocedure))")"
  if [ "$cj_before" != "$cj_after" ]; then echo "  FAIL 0042 rollback does not restore the 0038 function"; exit 1; fi
  psql_db -f supabase/migrations/0042_hermes_usage_unknown.sql >/dev/null
  if psql_db -f supabase/migrations/0042_hermes_usage_unknown.sql >/dev/null 2>&1; then echo "  FAIL 0042 ran twice"; exit 1; fi
  out="$(PGOPTIONS="-c client_min_messages=notice" psql_db -f supabase/tests/0042_hermes_usage_unknown.sql 2>&1)" || { printf '%s\n' "$out" | tail -20; exit 1; }
  printf '%s\n' "$out" | grep -q 'ALL 0042 USAGE TESTS PASSED' || { printf '%s\n' "$out" | tail -20; exit 1; }
  echo "  ok 0042: precheck, apply (stored 0 becomes NULL), postcheck, rollback restores the 0038 function, re-apply, second run refused; $(printf '%s\n' "$out" | grep -c 'ok - ') SQL assertions"

  # 0046: ยกเลิกการเช็คชื่อ รายบุคคล — applied by the loop above; re-applied here (re-runnable), then the
  # behaviour test now that 0038's agent write block is installed too.
  psql_db -f supabase/migrations/0046_attendance_clear_records.sql >/dev/null
  out="$(PGOPTIONS="-c client_min_messages=notice" psql_db -f supabase/tests/0046_attendance_clear_records.sql 2>&1)" || { printf '%s\n' "$out" | tail -20; exit 1; }
  [ "$(printf '%s\n' "$out" | grep -c 'PASS ')" = "10" ] || { printf '%s\n' "$out" | tail -20; exit 1; }
  echo "  ok 0046: re-apply, owner clears one student only, refusals (other teacher, other room, unlinked subject, agent, anon), no DELETE policy; 10 SQL assertions"

  # 0060: LINE student bridge — applied by the loop; rollback → precheck → apply → postcheck (baseline) → test
  psql_db -f supabase/checks/0060_rollback.sql >/dev/null
  pre="$(assert_checks supabase/checks/0060_precheck.sql)"
  psql_db -f supabase/migrations/0060_line_student_bridge.sql >/dev/null
  post="$(assert_checks supabase/checks/0060_postcheck.sql)"
  [ "$(printf '%s\n' "$pre" | awk -F'|' '$1=="B1"{print $5}')" = "$(printf '%s\n' "$post" | awk -F'|' '$1=="P9"{print $5}')" ] || { echo "  FAIL 0060 baseline differs" >&2; exit 1; }
  out="$(PGOPTIONS="-c client_min_messages=notice" psql_db -f supabase/tests/0060_line_student_bridge.sql 2>&1)" || { printf '%s\n' "$out" | tail -20; exit 1; }
  [ "$(printf '%s\n' "$out" | grep -c 'PASS ')" = "18" ] || { printf '%s\n' "$out" | tail -20; exit 1; }
  echo "  ok 0060: rollback, precheck, apply, postcheck (baseline equal), 18 SQL assertions (linking, limits, isolation, published-only, outbox)"
}

run_scenario full ""
run_scenario prod ""
echo "== done"
