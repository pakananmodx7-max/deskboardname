# Smart Exam Studio — Phase 11.9: saving exam totals to the gradebook (บันทึกลงสมุดคะแนน)

The teacher confirms totals in the score centre (11.8). This phase writes those confirmed totals into the
**existing** gradebook column the teacher chooses for each room (`sgs_scores`, the subject's "สมุดคะแนน"),
after a preview and an explicit confirmation. The scores stay **private**: students see nothing, nothing is
published, no notification is sent, and `assignment_submissions` is never touched. Publishing is 11.10.

No new gradebook was built. The exam writes into `sgs_scores` through the existing `set_sgs_score_cell()`,
exactly as if the teacher had typed the value into the gradebook.

## Where

- Page: `/teacher/exams/:examId/gradebook`, opened from the score centre (button "บันทึกลงสมุดคะแนน").
  The Studio menu keeps "จัดการคะแนน" active on this page.
- Code: `src/pages/teacher/exams/exam-gradebook-page.tsx`, `src/features/exam-studio/gradebook/`
  (`model.ts`, `gradebook-ui.tsx`), `src/services/exam-gradebook-service.ts`.
- Database: `supabase/migrations/0055_exam_gradebook_sync.sql` (needs 0047, 0054 and the gradebook of
  0023–0027). Checks: `sql/0055_precheck.sql`, `sql/0055_postcheck.sql`.
- Tests: `src/features/exam-studio/gradebook/model.test.ts`, `scripts/hermes-local-stack/exam-gradebook-it.mjs`.

## 1. Audit of the existing gradebook (checked again for 11.9)

| Item | Finding |
|---|---|
| Tables | `sgs_score_columns(id, subject_id, classroom_id, label, max_score > 0, position, created_by, calculation_formula, …)`, unique (subject, room, label). `sgs_scores(id, column_id → columns ON DELETE CASCADE, student_id → students ON DELETE RESTRICT, score, calculated_score, override_score, auto_suppressed, calculated_at, created_at, updated_at)`, unique (column, student) |
| Policies on `sgs_scores` | select / insert / update for the room's teacher only (`classrooms.teacher_id = auth.uid()`; insert also checks enrolment). **No student policy, no delete policy** |
| Views | none reads `sgs_scores` |
| Functions | `set_sgs_score_cell` (security invoker, the only write path used here), `recalculate_sgs_score_column`, `reset_sgs_score_column_to_auto` (teacher, invoker), `classroom_deletion_counts` (not callable by signed-in users). After 0055 the only *definer* functions that read `sgs_scores` and that a signed-in user may call are `exam_gradebook_preview` and `sync_exam_to_gradebook`, both refusing anyone but the exam's owner (test checks this list) |
| Triggers | `enforce_sgs_scores_identity`, `hermes_block_agent_writes`, `set_sgs_scores_updated_at`. None sends a notification |
| Student pages | no student page, service or API call reads `sgs_*` (checked by the test with a search of the student code). The student "คะแนนสะสม" is computed from `assignment_submissions` only |
| Who changed a cell | `sgs_scores` has no editor column, only `updated_at`. The sync history below records who saved each exam value |
| Term | subjects, classrooms and exams each store `academic_year` / `semester` (e.g. "2569" / "2") |

**Conclusion:** writing an exam total into `sgs_scores` does not expose it to students — through the
policies, not through hidden buttons. So no private staging copy is needed; `sgs_scores` *is* the private
destination planned in 11.0.

## 2. Mapping (one column per room)

- The destination of each room is the existing `exam_classrooms.sgs_column_id` (also editable in the exam
  configuration since 11.1). The page offers the columns of **this subject and this room** only.
- `set_exam_gradebook_column(exam, room, column | null)` refuses (and saves nothing) when:
  the column does not exist, belongs to another subject or another room; its full marks differ from the
  exam's; it is computed from other work (`calculation_formula`); the caller is not the room's teacher;
  the room is archived or not in the subject; the academic year or term of subject, room and exam differ;
  the room is not in the exam; the exam is archived; the caller does not own the exam.
- Every change of column is written to `exam_audit_log` (`gradebook_column`, from → to).
- The same checks run again at every save, so a column that became wrong later (or was set by hand in an
  old database) is refused at save time (`mapping`).

Identification is by id only: exam, student, room (`classroom_id`), subject, column. Names and seat numbers
are only shown.

## 3. Preview (writes nothing)

`exam_gradebook_preview(exam)` returns the exam, subject, full marks and term; per room the column, its
problems, the candidate columns (each with its problems) and the counts (students, ready, pending, conflict,
saved, skipped, failed, already has a value); per student the confirmed total, the value in the gradebook
now (with when it last changed and whether it was typed by hand) and a state:

| State | Shown as | Meaning |
|---|---|---|
| `PENDING` | รอ | no room / no valid column / not enrolled / not confirmed in the score centre (scan not confirmed, written blank or incomplete, absent, make-up, multi-page, …). **No total is sent, never 0** |
| `READY` | พร้อมบันทึก | confirmed total, the gradebook cell is empty or already holds the same value |
| `CONFLICT` | มีคะแนนเดิม | the cell holds a different value: old and new are shown; the teacher chooses skip or overwrite |
| `SYNCED` | บันทึกแล้ว (ส่วนตัว) | saved by this exam and the cell still holds it |
| `SKIPPED` | ข้าม | the teacher chose to keep the old value for this confirmed total |
| `FAILED` | ไม่สำเร็จ | the last attempt failed for this confirmed total (can be retried) |

Opening the page or the confirmation dialog writes nothing (tested by counting every table).

## 4. Saving

`sync_exam_to_gradebook(exam, request_key, items)` with `items = [{student_id, fingerprint, action:
write | overwrite | skip, expected}]`:

1. Takes the exam lock (the same lock as confirming in the score centre), so saves and confirmations of
   one exam never interleave.
2. **Idempotent:** a request key already used for this exam returns the first result and writes nothing
   (double click, resent request, two identical requests at the same moment).
3. For each student, in its own sub-transaction (one failure never undoes the others):
   not in the exam → failed; skip → skipped; no room / bad column → refused; not enrolled → failed;
   not confirmed (status ≠ REVIEWED) → failed; the score-centre fingerprint differs from the one the teacher
   saw → failed (`stale`); then the cell is locked: same value → `unchanged` (nothing written); cell differs
   from the value the teacher saw → `changed` (refused even with overwrite); a different value without
   overwrite → `conflict`; otherwise `set_sgs_score_cell(column, student, 'override', total)` → `written`
   or `updated`.
4. One sync record per exam and student (`exam_gradebook_items`: state, score, full marks, previous value,
   fingerprint, review, room, column, batch, who, when) and one history row per student per request
   (`exam_gradebook_log`, append-only: outcome, before, after, full marks, reason, batch, who, when), plus
   the batch (`exam_gradebook_batches`: counts and per-student result).
5. Retrying only what failed writes those students; students already saved come back `unchanged` and their
   gradebook rows and sync records are not touched.

The page sends the request only from the confirmation dialog, with a new request key per confirmation; the
dialog lists every room with its column and how many are written, overwritten or skipped.

## 5. Privacy and rights

- New tables: RLS on, read policy for the exam owner only, no write privilege, no student policy, nothing
  for signed-out users. History and batches cannot be updated, deleted or truncated (triggers), even by the
  database owner.
- Another teacher, a student and a signed-out caller are refused by all three functions and read 0 rows.
- Nothing is written to `assignment_submissions` or `notifications`; no other gradebook column changes; the
  student's accumulated score does not change (tested).
- A gradebook column whose formula reads the exam column would recalculate on the teacher's next
  recalculation; columns are teacher-only, so this is still invisible to students.

## 6. Rollback / recovery

Nothing in 0055 changes an existing table, so rolling back the feature does not need a data repair:

1. **Stop using it:** deploy the previous app version (the page disappears; the gradebook keeps the values
   already saved, as if the teacher had typed them).
2. **Undo values saved by one batch** (only if the owner asks): for each row of
   `exam_gradebook_log where batch_id = … and outcome in ('written','updated')`, put back
   `previous_score` with `set_sgs_score_cell(column_id, student_id, 'override', previous_score)` — or
   `'clear_override'` when `previous_score` is null — as the room's teacher. The history keeps both values.
3. **Remove the feature from the database** (only if the owner asks, after step 1):
   `drop function public.sync_exam_to_gradebook(uuid,uuid,jsonb), public.exam_gradebook_preview(uuid),
   public.set_exam_gradebook_column(uuid,uuid,uuid), public.exam_gradebook_column_problems(uuid,uuid,uuid),
   public.exam_gradebook_digits(text);` then the three tables (their history is lost — export it first).
   `exam_classrooms.sgs_column_id` existed before 0055 and stays.

## 7. Tests

- Unit (`model.test.ts`, 10): who may be chosen, never overwriting without the choice, the request sent
  (fingerprint and the value seen), per-room plan and results, reasons in Thai, filters.
- Database + browser (`exam-gradebook-it.mjs`, invented data: three rooms of 40 students plus probe rooms):
  the 23 cases of the owner and the audit, terms, archived exams, history, transaction and concurrency
  checks; browser mapping, conflict, confirmation, result, history, 1024 px and 390 px, other teacher and
  student kept out, no console error.

Results on `c17b4d5` / `77faa9e` (local test stack, invented data):

| Suite | Result |
|---|---|
| exam-gradebook (new) | 124/124 |
| exam-score-center | 99/99 |
| exam-written-scores | 129/129 |
| exam-scan | 105/105 |
| exam-studio | 57/57 |
| exam-sheets | 104/104 |
| exam-written | 142/142 |
| exam-key | 148/148 |
| student-portal | 38/38 |
| exam-review | 123/124 in the chain (a teacher's browser sign-in timed out); the sign-in helper of the test was made to wait and retry (`77faa9e`); re-run alone 197/197 |
| portal-qa | did not run in the chain (the dev server did not start within its wait); re-run alone 89/89, password reset included |

Unit tests 4034 passed (60 skipped), typecheck and build pass, lint 108 warnings / 0 errors (unchanged).
CI passed on `c17b4d5` and `77faa9e` (6 jobs each, including the migration replay on a fresh Postgres).
Not tested: Safari, real phones, the Production database.

## 8. Limits (not hidden)

- The destination column must have the same full marks as the exam; no scaling (e.g. 30 → 20) is done.
- Computed (formula) columns cannot receive exam totals.
- A student in two rooms of the same exam is never saved until fixed in the score centre.
- A student confirmed again after saving shows as "มีคะแนนเดิม" and needs an explicit overwrite.
- Safari / iOS and real phones: NOT TESTED. Production: NOT TESTED (0055 not run there).
