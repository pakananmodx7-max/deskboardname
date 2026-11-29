#!/bin/bash
# Verification of 0039_agent_atomic_bulk_writes.sql, with real concurrent sessions.
#
# DEV-ONLY. Never run against a real database. Needs a disposable Postgres
# with the shim and every migration through 0039 applied (as the .sql tests):
#
#   PSQL="psql -h localhost -p 5432 -U postgres -d scratch" \
#     supabase/tests/0039_atomic_bulk_concurrency.sh
#
#   B1  all rows valid → all written once; a second apply is refused (KH412)
#   B2  one stale row of three → KH409 and NO row changes (rollback, claim too)
#   B3  one invalid value → KH422, no row changes
#   B4  the teacher edits a row while the apply waits for it → KH409 after the
#       wait; the teacher's edit stays, nothing else is written
#   B5  a row that did not exist is created concurrently → KH409, no writes
#   B6  attendance saved concurrently for the same session → KH409, no writes
#   B7  another teacher cannot apply the request (KH403)
#   B8  a request that is not executing (pending: not approved) → KH412
set -u
: "${PSQL:?set PSQL to a psql command for a DISPOSABLE database}"
sql() { $PSQL -v ON_ERROR_STOP=1 -X -q -At "$@"; }
fail() { echo "FAIL: $*"; exit 1; }
O=$(mktemp -d)
trap 'rm -rf "$O"' EXIT

T=10000000-0000-0000-0000-00000000d039
U=10000000-0000-0000-0000-00000000e039
C=20000000-0000-0000-0000-00000000d039
SUBJ=40000000-0000-0000-0000-00000000d039
S1=30000000-0000-0000-0000-00000000d001
S2=30000000-0000-0000-0000-00000000d002
S3=30000000-0000-0000-0000-00000000d003
A=50000000-0000-0000-0000-00000000d039

sql <<SQL || fail "fixture"
insert into auth.users (id, email, raw_app_meta_data) values
  ('$T', 'atomic-t@example.com', '{"krunameclass_allow_teacher":"true"}'),
  ('$U', 'atomic-u@example.com', '{"krunameclass_allow_teacher":"true"}');
insert into public.classrooms (id, teacher_id, name) values ('$C', '$T', 'ATOMIC');
insert into public.students (id, created_by, first_name, last_name) values ('$S1', '$T', 'ก', '1'), ('$S2', '$T', 'ข', '2'), ('$S3', '$T', 'ค', '3');
insert into public.classroom_students (classroom_id, student_id) values ('$C', '$S1'), ('$C', '$S2'), ('$C', '$S3');
insert into public.subjects (id, teacher_id, name) values ('$SUBJ', '$T', 'วิชา');
insert into public.subject_classrooms (subject_id, classroom_id) values ('$SUBJ', '$C');
insert into public.assignments (id, subject_id, classroom_id, title, max_score) values ('$A', '$SUBJ', '$C', 'งาน', 10);
insert into public.assignment_submissions (assignment_id, student_id, status, score) values ('$A', '$S1', 'submitted', 4), ('$A', '$S2', 'submitted', 5);
SQL

as_t="set role authenticated; select public.set_test_user('$T');"
as_u="set role authenticated; select public.set_test_user('$U');"
# request <tool> <args json> [status] → id; preview._rev = the CURRENT revision of every target row (as hermes-agent stores it)
request() {
  sql -c "insert into public.agent_action_requests (teacher_id, tool_name, args, summary, preview, idempotency_key, status, expires_at, executed_at)
    select '$T', '$1', a, 'test', jsonb_build_object('_rev', coalesce((
      select jsonb_object_agg(k, (select to_jsonb(s.updated_at) from public.assignment_submissions s where s.assignment_id::text = split_part(k, ':', 1) and s.student_id::text = split_part(k, ':', 2)))
        from (select (e->>'assignmentId') || ':' || (e->>'studentId') k from jsonb_array_elements(a->'updates') e where e ? 'assignmentId') x), '{}'::jsonb)
      || coalesce((select jsonb_object_agg(e->>'studentId', (select to_jsonb(r.updated_at) from public.attendance_records r join public.attendance_sessions ss on ss.id = r.attendance_session_id
             where ss.classroom_id = '$C' and ss.attendance_date = (a->>'date')::date and ss.subject_id is null and r.student_id::text = e->>'studentId'))
        from jsonb_array_elements(a->'updates') e where not (e ? 'assignmentId')), '{}'::jsonb)),
      'atomic-test-' || gen_random_uuid(), '${3:-executing}', now() + interval '1 hour', now()
    from (select '$2'::jsonb a) q returning id" | tail -1
}
scores() { sql -c "select string_agg(coalesce(score::text, '-'), ',' order by student_id) from public.assignment_submissions where assignment_id = '$A'" | tail -1; }
applied() { sql -c "select coalesce(applied_at::text, 'none') from public.agent_action_requests where id = '$1'" | tail -1; }
apply() { sql -c "$as_t select public.$1('$2')" 2>&1; }

U3="{\"updates\":[{\"assignmentId\":\"$A\",\"studentId\":\"$S1\",\"score\":6},{\"assignmentId\":\"$A\",\"studentId\":\"$S2\",\"score\":7},{\"assignmentId\":\"$A\",\"studentId\":\"$S3\",\"score\":8}]}"

# B2 — one stale row: rollback ----------------------------------------
R=$(request set_assignment_scores_bulk "$U3")
sql -c "update public.agent_action_requests set preview = jsonb_set(preview, '{_rev,$A:$S2}', '\"2000-01-01T00:00:00+00:00\"') where id = '$R'" >/dev/null
out=$(apply agent_apply_scores_bulk "$R")
echo "$out" | grep -q "ข้อมูลเปลี่ยนไป" || fail "B2 expected KH409: $out"
[ "$(scores)" = "4,5" ] || fail "B2 rows changed: $(scores)"
[ "$(applied "$R")" = none ] || fail "B2 the claim was not rolled back"
echo "ok   B2 one stale row of three → nothing written, claim rolled back"

# B3 — one invalid value ----------------------------------------------
R=$(request set_assignment_scores_bulk "{\"updates\":[{\"assignmentId\":\"$A\",\"studentId\":\"$S1\",\"score\":6},{\"assignmentId\":\"$A\",\"studentId\":\"$S2\",\"score\":11}]}")
out=$(apply agent_apply_scores_bulk "$R")
echo "$out" | grep -q "คะแนนต้องอยู่ระหว่าง" || fail "B3 expected KH422: $out"
[ "$(scores)" = "4,5" ] || fail "B3 rows changed: $(scores)"
echo "ok   B3 one score above the maximum → nothing written"

# B7 — another teacher ------------------------------------------------
R=$(request set_assignment_scores_bulk "$U3")
out=$(sql -c "$as_u select public.agent_apply_scores_bulk('$R')" 2>&1)
echo "$out" | grep -q "ไม่ใช่คำขอของคุณ" || fail "B7 expected KH403: $out"
[ "$(scores)" = "4,5" ] || fail "B7 rows changed"
echo "ok   B7 another teacher cannot apply it"

# B1 — success once, then refused -------------------------------------
out=$(apply agent_apply_scores_bulk "$R")
echo "$out" | grep -q '"changedCount": 3' || fail "B1 expected 3 changes: $out"
[ "$(scores)" = "6,7,8" ] || fail "B1 scores: $(scores)"
out=$(apply agent_apply_scores_bulk "$R")
echo "$out" | grep -q "ถูกบันทึกไปแล้ว" || fail "B1 duplicate apply expected KH412: $out"
[ "$(scores)" = "6,7,8" ] || fail "B1 changed on duplicate"
echo "ok   B1 all rows written once; a second apply is refused"

# B8 — not approved ---------------------------------------------------
R=$(request set_assignment_scores_bulk "{\"updates\":[{\"assignmentId\":\"$A\",\"studentId\":\"$S1\",\"score\":1}]}" pending)
out=$(apply agent_apply_scores_bulk "$R")
echo "$out" | grep -q "ไม่ได้อยู่ระหว่างการอนุมัติ" || fail "B8 expected KH412: $out"
[ "$(scores)" = "6,7,8" ] || fail "B8 changed"
echo "ok   B8 a pending (not approved) request cannot be applied"

# B4 — concurrent edit of an existing row -----------------------------
R=$(request mark_submission_status_bulk "{\"updates\":[{\"assignmentId\":\"$A\",\"studentId\":\"$S1\",\"status\":\"late\"},{\"assignmentId\":\"$A\",\"studentId\":\"$S2\",\"status\":\"missing\"}]}")
sql -c "begin; $as_t update public.assignment_submissions set score = 9 where assignment_id = '$A' and student_id = '$S1'; select pg_sleep(2); commit;" >"$O/b4a" 2>&1 &
W=$!
sleep 0.5
start=$(date +%s.%N)
out=$(apply agent_apply_submission_status_bulk "$R")
end=$(date +%s.%N)
wait $W || fail "B4 teacher edit failed: $(cat "$O/b4a")"
echo "$out" | grep -q "ข้อมูลเปลี่ยนไป" || fail "B4 expected KH409: $out"
[ "$(echo "$end - $start > 1" | bc)" = 1 ] || fail "B4 the apply did not wait for the teacher's edit"
[ "$(scores)" = "9,7,8" ] || fail "B4 scores: $(scores)"
[ "$(sql -c "select string_agg(status, ',' order by student_id) from public.assignment_submissions where assignment_id = '$A'" | tail -1)" = "submitted,submitted,submitted" ] || fail "B4 a status changed"
echo "ok   B4 a concurrent edit: the apply waits, then writes nothing; the teacher's 9 stays"

# B5 — a missing row created concurrently ----------------------------
S4=30000000-0000-0000-0000-00000000d004
sql -c "insert into public.students (id, created_by, first_name, last_name) values ('$S4', '$T', 'ง', '4'); insert into public.classroom_students (classroom_id, student_id) values ('$C', '$S4')" >/dev/null
R=$(request mark_submission_status_bulk "{\"updates\":[{\"assignmentId\":\"$A\",\"studentId\":\"$S1\",\"status\":\"late\"},{\"assignmentId\":\"$A\",\"studentId\":\"$S4\",\"status\":\"late\"}]}")
sql -c "begin; $as_t insert into public.assignment_submissions (assignment_id, student_id, status) values ('$A', '$S4', 'submitted'); select pg_sleep(2); commit;" >"$O/b5a" 2>&1 &
W=$!
sleep 0.5
out=$(apply agent_apply_submission_status_bulk "$R")
wait $W || fail "B5 teacher insert failed: $(cat "$O/b5a")"
echo "$out" | grep -q "ข้อมูลเปลี่ยนไป" || fail "B5 expected KH409: $out"
[ "$(sql -c "select string_agg(status, ',' order by student_id) from public.assignment_submissions where assignment_id = '$A'" | tail -1)" = "submitted,submitted,submitted,submitted" ] || fail "B5 a status changed"
echo "ok   B5 a row created concurrently: nothing written (S1 untouched too)"

# B6 — attendance saved concurrently ---------------------------------
R=$(request mark_attendance_bulk "{\"classroomId\":\"$C\",\"date\":\"2026-12-01\",\"updates\":[{\"studentId\":\"$S1\",\"status\":\"late\"},{\"studentId\":\"$S2\",\"status\":\"absent\"}]}")
sql -c "begin; $as_t select public.save_attendance_session('$C', '2026-12-01', '[{\"student_id\":\"$S2\",\"status\":\"present\"}]'::jsonb) is not null; select pg_sleep(2); commit;" >"$O/b6a" 2>&1 &
W=$!
sleep 0.5
out=$(apply agent_apply_attendance_bulk "$R")
wait $W || fail "B6 attendance save failed: $(cat "$O/b6a")"
echo "$out" | grep -q "เปลี่ยนไป" || fail "B6 expected KH409: $out"
[ "$(sql -c "select string_agg(r.status, ',') from public.attendance_records r join public.attendance_sessions s on s.id = r.attendance_session_id where s.classroom_id = '$C' and s.attendance_date = '2026-12-01'" | tail -1)" = "present" ] || fail "B6 records changed"
echo "ok   B6 attendance saved at the same moment: the apply waits, then writes nothing"

# attendance success (rev now includes S2's record)
R=$(request mark_attendance_bulk "{\"classroomId\":\"$C\",\"date\":\"2026-12-01\",\"updates\":[{\"studentId\":\"$S1\",\"status\":\"late\"},{\"studentId\":\"$S2\",\"status\":\"absent\"}]}")
out=$(apply agent_apply_attendance_bulk "$R")
echo "$out" | grep -q '"changedCount": 2' || fail "attendance apply: $out"
echo "ok   attendance with current revisions is written in one transaction"

echo "0039 ATOMIC BULK CHECKS PASSED"
