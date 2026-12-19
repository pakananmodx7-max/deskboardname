#!/usr/bin/env bash
# Rehearse the Document Studio owner-only release (DOCUMENT_STUDIO_OWNER_RELEASE.md)
# on a DISPOSABLE local PostgreSQL database shaped like Production as the owner
# reported it on 2026-11-30: 0034, 0035, 0037–0040 installed, 0036 NOT installed,
# Smart Documents off, 1 school, 1 staff, 0 templates, 0 documents. The one school
# and the one staff member are the rows 0035 itself inserts — no fixture adds any.
#
# Runs the exact files of the runbook, in its order, and the ways each step must
# refuse. NEVER point this at Supabase (refuses a non-local PGHOST). Used by CI.
set -euo pipefail
cd "$(dirname "$0")/.."
host="${PGHOST:-localhost}"
case "$host" in localhost|127.0.0.1|::1|/*) ;; *) echo "Refusing to run against non-local PGHOST=$host" >&2; exit 2 ;; esac
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"

db="classn_rehearse_$$"
[ -n "${KEEP_DB:-}" ] || trap 'dropdb --if-exists "$db" >/dev/null 2>&1 || true' EXIT
q() { psql -v ON_ERROR_STOP=1 -q -X -d "$db" "$@"; }
val() { psql -v ON_ERROR_STOP=1 -q -X -At -d "$db" -c "$1"; }
pass=0
ok() { pass=$((pass + 1)); echo "  ok $1"; }
fail() { echo "  FAIL $1" >&2; exit 1; }
# a numbered pre/post-check: every 'required' row must be ok = t
checks() {
  local out bad
  out="$(q -A -F '|' -t -f "$1")"
  [ -n "$out" ] || fail "$(basename "$1") produced no rows"
  bad="$(printf '%s\n' "$out" | awk -F'|' '$2=="required" && $3!="t"')"
  [ -z "$bad" ] || { printf '%s\n' "$bad" >&2; fail "$(basename "$1")"; }
  printf '%s\n' "$out"
}
baseline() { printf '%s\n' "$1" | awk -F'|' '$2=="baseline"{print $5}'; }
# the release check: step|ok|name|detail → "M1=t M2=f …"
state() { q -A -F '|' -t -f supabase/checks/smart_doc_owner_release_check.sql | awk -F'|' '{printf "%s=%s ", $1, $2}'; }
has() { [[ " $(state) " == *" $1 "* ]]; }
refuses() { # file, expected message part, label
  local out
  if out="$(sed "${4:-}" "$1" | q 2>&1)"; then fail "$3 (it ran)"; fi
  [[ "$out" == *"$2"* ]] || { echo "$out" >&2; fail "$3 (wrong reason)"; }
  ok "$3"
}
enabled() { val "select value::text from public.smart_doc_settings where key = 'enabled'"; }

echo "== Production shape"
createdb "$db"
q -f supabase/tests/00_shim.sql >/dev/null 2>&1
for f in supabase/migrations/*.sql; do
  case "$(basename "$f")" in 003[4-9]_*|004[0-9]_*|005[0-9]_*|006[0-9]_*) continue ;; esac
  q -f "$f" >/dev/null
done
q -f supabase/tests/fixtures/production_shape_2026_11_28.sql >/dev/null
for m in 0037_agent_tables_baseline 0034_smart_documents_core 0035_smart_doc_staff_directory; do q -f supabase/migrations/$m.sql >/dev/null; done
for f in supabase/migrations/0038_*.sql supabase/migrations/0039_*.sql supabase/migrations/0040_*.sql; do q -f "$f" >/dev/null; done
q >/dev/null <<'SQL'
insert into auth.users (id, email, raw_app_meta_data) values
  ('77000000-0000-0000-0000-00000000000a', 'owner.rehearsal@example.com', '{"krunameclass_allow_teacher":"true"}'),
  ('77000000-0000-0000-0000-00000000000b', 'teacher.rehearsal@example.com', '{"krunameclass_allow_teacher":"true"}');
SQL
[ "$(val "select count(*) from public.smart_doc_schools")|$(val "select count(*) from public.smart_doc_staff")|$(val "select count(*) from public.smart_doc_templates")|$(enabled)" = "1|1|0|false" ] \
  && ok "shape as reported: 1 school, 1 staff (both from 0035 itself), 0 templates, Smart Documents off" || fail "shape"
has "M1=t" && has "M2=f" && has "M3=f" && has "E1=f" && ok "release check: 0034/0035 yes, 0036 no, 0041 no, off" || fail "release check at start: $(state)"
refuses supabase/ops/smart_doc_enable_owner_only.sql "0036 is not installed" "switching on now is refused (0036 missing)"
refuses supabase/migrations/0034_smart_documents_core.sql "already applied" "0034 refuses to run again"
refuses supabase/migrations/0035_smart_doc_staff_directory.sql "already" "0035 refuses to run again"

echo "== Step 2: 0036"
pre="$(checks supabase/checks/0036_precheck.sql)"; ok "0036 precheck: every required row true"
q -f supabase/migrations/0036_smart_doc_template_verification.sql >/dev/null
post="$(checks supabase/checks/0036_postcheck.sql)"; ok "0036 postcheck: every required row true"
[ "$(baseline "$pre")" = "$(baseline "$post")" ] && ok "0036 baseline B1 = P11 (no row of any other table changed)" || fail "0036 baseline: [$(baseline "$pre")] vs [$(baseline "$post")]"
refuses supabase/migrations/0036_smart_doc_template_verification.sql "already applied" "0036 refuses to run twice"
refuses supabase/ops/smart_doc_enable_owner_only.sql "0041 is not installed" "switching on is refused before 0041 (it would open to everyone)"

echo "== Step 3: 0041"
pre="$(checks supabase/checks/0041_precheck.sql)"; ok "0041 precheck: every required row true"
q -f supabase/migrations/0041_smart_doc_access.sql >/dev/null
post="$(checks supabase/checks/0041_postcheck.sql)"; ok "0041 postcheck: every required row true"
refuses supabase/migrations/0041_smart_doc_access.sql "already" "0041 refuses to run twice"
has "M3=t" && has "M4=t" && has "O1=f" && ok "release check: per account, restricted, nobody listed" || fail "after 0041: $(state)"
refuses supabase/seeds/smart_doc_builtin_templates.sql "smart_doc_access first" "the template seed is refused while nobody is listed"
refuses supabase/ops/smart_doc_enable_owner_only.sql "Nobody is on smart_doc_access" "switching on is refused while nobody is listed"

echo "== Step 4: owner on the list"
refuses supabase/ops/smart_doc_grant_owner.sql "Replace <" "the grant refuses until the e-mail is filled in"
refuses supabase/ops/smart_doc_grant_owner.sql "Found 0 accounts" "an e-mail that is not an account is refused" "s/<อีเมลเจ้าของ>/nobody@example.com/"
sed "s/<อีเมลเจ้าของ>/Owner.Rehearsal@example.com/" supabase/ops/smart_doc_grant_owner.sql | q >/dev/null
sed "s/<อีเมลเจ้าของ>/owner.rehearsal@example.com/" supabase/ops/smart_doc_grant_owner.sql | q >/dev/null
[ "$(val "select count(*) || '|' || min(profile_id::text) from public.smart_doc_access")" = "1|77000000-0000-0000-0000-00000000000a" ] && ok "the owner is listed once (run twice, e-mail case ignored)" || fail "grant"
has "O1=t" && has "O2=f" && ok "release check: one account listed, not yet school_admin" || fail "after grant: $(state)"

echo "== Step 5: built-in templates"
refuses supabase/ops/smart_doc_enable_owner_only.sql "Built-in templates installed: 0 of 5" "switching on is refused before the templates"
q -f supabase/seeds/smart_doc_builtin_templates.sql >/dev/null
q -f supabase/seeds/smart_doc_builtin_templates.sql >/dev/null
[ "$(val "select count(*) from public.smart_doc_templates where visibility = 'system'")" = "5" ] && has "T1=t" && ok "five templates, installed once (seed run twice)" || fail "seed"
[ "$(val "select count(*) from public.smart_doc_template_verifications")" = "0" ] && ok "no verification evidence was invented (badge stays 'not verified')" || fail "evidence"

echo "== Step 6: school"
q -f supabase/ops/smart_doc_owner_school_admin.sql >/dev/null
q -f supabase/ops/smart_doc_owner_school_admin.sql >/dev/null
has "O2=t" && has "S1=t" && ok "the owner is school_admin of the one school (run twice)" || fail "school admin: $(state)"
has "S5=f" && ok "release check names what the owner still fills in: $(state | tr ' ' '\n' | grep '^S.=f' | tr '\n' ' ')" || fail "school gaps: $(state)"

echo "== Step 7: switch on (owner only)"
q -f supabase/ops/smart_doc_enable_owner_only.sql >/dev/null
has "E1=t" && ok "switched on" || fail "enable"
as() { val "set role authenticated; select public.set_test_user('$1'); select public.smart_doc_enabled()::text || '|' || (select count(*) from public.smart_doc_templates)::text || '|' || (select count(*) from public.smart_doc_staff)::text"; }
owner="$(as 77000000-0000-0000-0000-00000000000a | tail -1)"; other="$(as 77000000-0000-0000-0000-00000000000b | tail -1)"
[ "$owner" = "true|5|1" ] && ok "the owner: on, sees 5 templates and the school's staff ($owner)" || fail "owner view $owner"
[ "$other" = "false|0|0" ] && ok "another teacher: off, sees nothing ($other)" || fail "other view $other"
created="$(val "set role authenticated; select public.set_test_user('77000000-0000-0000-0000-00000000000a'); select (public.smart_doc_create_document((select v.id from public.smart_doc_template_versions v where v.notes = 'built-in:memo'), 'ฉบับทดสอบ', '{}'::jsonb, '2569')).status" | tail -1)"
[ "$created" = "draft" ] && ok "the owner creates a draft from a built-in template" || fail "create: $created"
if val "set role authenticated; select public.set_test_user('77000000-0000-0000-0000-00000000000b'); select public.smart_doc_create_document((select v.id from public.smart_doc_template_versions v where v.notes = 'built-in:memo'), 'x', '{}'::jsonb, '2569')" >/dev/null 2>&1; then fail "another teacher created a document"; fi
ok "another teacher cannot create one"
has "H1=t" && ok "no classroom write tool is on in hermes_tools" || fail "write tools: $(state)"

echo "== Rollback"
q -f supabase/ops/smart_doc_disable.sql >/dev/null
[ "$(enabled)" = "false" ] && [ "$(as 77000000-0000-0000-0000-00000000000a | tail -1 | cut -d'|' -f1)" = "false" ] && [ "$(val "select count(*) from public.smart_doc_documents")" = "1" ] \
  && ok "switch off: off for the owner too, the document is kept" || fail "disable"

echo "REHEARSAL PASSED — $pass checks"
