# Smart Exam Studio — Phase 11.8: score centre (จัดการคะแนน)

The score centre puts, per student, the objective score of the **confirmed** scan next to the written
total the teacher typed, and gives a total only when every part is complete. The teacher checks the
totals and confirms them. Everything stays private: nothing is written to the gradebook, nothing is
published, no notification is sent. Saving to the gradebook is Phase 11.9; publishing is Phase 11.10.

Status: implemented and verified in the test environment only (see "Tests"). Migration 0054 is **not**
applied to Production. Nothing of Phase 11.5–11.8 is deployed.

## Where

| Path | What |
|---|---|
| `/teacher/exams/scores` | choose an exam (menu entry "จัดการคะแนน") |
| `/teacher/exams/:examId/scores` | the score centre of one exam |

Both live inside the Studio layout (`src/app/router.tsx`). The menu entry is now open
(`studio-nav.ts`, `ready: true`, phase 11.8); "วิเคราะห์ผลสอบ" is still a later tool.

## Where every number comes from

```
exam_sessions ─< exam_classrooms ─< classroom_students        → the roster (by id)
exam_scan_results  (review_state = 'confirmed', resolved_student_id)  → objective   (0051 + 0052)
   └ resolved_key_version_id → exam_answer_key_versions (set, version, full marks)
exam_written_scores (student_id, revision, state, total)        → written      (0053)
exam_score_reviews  (fingerprint of all of the above)           → "reviewed"   (0054)
```

Students are matched by id only: exam → rooms → students; scans by `resolved_student_id`; written rows by
`student_id`. Never by name or number. The server builds every row (`exam_score_rows`, internal) and the
page only shows it (`exam_score_center`, owner only).

## Rules

* **Objective**: only a scan result the teacher confirmed in scan review (11.6) is used. Results that are
  waiting, set aside (rejected), unidentified (QR unreadable) or belong to a student outside the exam's
  rooms are never added. A student has at most one confirmed result per exam and page (unique index of
  0052), so a duplicate can never be counted twice. The confirmed result's set must be one of the exam's
  sets and its key version must belong to that set and carry the objective part's full marks.
* **Written**: the marks the teacher saved in ตรวจข้อเขียน (11.7). Blank is not zero: a student with one
  unmarked question has no written total. The written table must have been built for the current written
  maximum.
* **Total** = objective + written, in `numeric` (no floating point, no rounding on the way). It exists only
  when every part of the exam is complete and nothing is in the way. Otherwise the teacher sees a
  **preliminary** sum of what is already certain, always labelled "เบื้องต้น", never shown or exported as
  the total.
* **Absent / make-up** (recorded in ตรวจข้อเขียน) are never turned into 0.

## Status of a student

| Status (server) | Shown as | When |
|---|---|---|
| `WAITING_FOR_SCAN` | รอสแกน | objective part, no confirmed or waiting result (only rejected ones count as none) |
| `SCAN_NEEDS_REVIEW` | ผลสแกนรอตรวจทาน | a result of this student still waits in scan review (double marks, duplicates …) |
| `WAITING_FOR_WRITTEN` | รอกรอกคะแนนข้อเขียน | written part, nothing marked yet |
| `WRITTEN_INCOMPLETE` | ข้อเขียนยังไม่ครบ | some written questions marked, not all |
| `READY_TO_REVIEW` | พร้อมยืนยัน | every part complete; the total can be confirmed |
| `REVIEWED` | ยืนยันแล้ว | the teacher confirmed this exact total and no source changed since |
| `EXCEPTION` | ต้องแก้ไข / ขาดสอบ / รอสอบเพิ่ม | see the reasons below; never confirmable |

Exception reasons: `absent`, `makeup`, `absent_but_scanned` (absent recorded but a confirmed scan exists),
`multipage` (multi-page objective sheet, not supported yet), `two_rooms` (the student is in two rooms of
the exam — listed once, never counted twice), `room_mismatch` (the scan or the written row was stored
under another room), `scan_issue` (the confirmed result got an issue afterwards, e.g. the key changed),
`set_mismatch`, `key_mismatch`, `over_max`, `written_outdated`, `sections` (an exam with two objective or
two written parts cannot be totalled yet).

## Confirming (reviewing) and keeping it consistent

`review_exam_scores(exam, [{student_id, fingerprint}])` confirms totals. The fingerprint is an md5 of every
source value the total was built from (rooms, maxima, the confirmed result and its score, set, key
version and confirmation time, the written row, its revision, total and attendance). The server
recomputes the row and refuses a student whose fingerprint no longer matches (**stale** — changed in
another tab or by another action since the page was loaded), who is not ready, or who is not in the
exam. Confirming the same total twice changes nothing (one row per student; a second call answers
"unchanged"); two tabs confirming at once are serialised by an advisory lock.

When the teacher later changes a written mark or reopens and corrects a scan, the stored fingerprint no
longer matches: the student goes back to "ready to review" (with the note that the data changed after
confirming) and the total shown is the recomputed one. Nothing is rewritten silently; the old confirmed
total stays in the history. `withdraw_exam_score_reviews` takes a confirmation back (kept in the history).

## Data and privacy (migration 0054)

* New tables `exam_score_reviews` (one per exam and student) and `exam_score_review_log` (append-only:
  triggers forbid update, delete and truncate). Row level security: the exam's owner reads; no write
  policy, no student policy, no grant to signed-out users. Writes only through the `security definer`
  functions, which check the owner (and refuse an archived exam).
* `exam_score_rows` and `exam_score_owner_check` are internal (not callable by signed-in users).
* No function of 0054 mentions `sgs_scores`, `assignment_submissions` or `notifications`; there is no
  "published" column. 0054 changes no existing table, row or function.
* Export: the page builds a CSV in the browser from what the owner-only function returned; the export is
  first written to the history (`log_exam_score_export`: who, how many rows, which filter). Cells are
  quoted and never start a formula. A total appears only when complete; a preliminary sum has its own
  column named "ยังไม่สมบูรณ์ ห้ามใช้เป็นคะแนน".

## The page

Desktop: a table with a sticky header (เลขที่, รหัส, ชื่อ-นามสกุล, ห้อง, ปรนัย, อัตนัย, คะแนนรวม with the
maxima in the headers, สถานะ). Status chips with counts, search, room filter, status filter
("ยังไม่ยืนยัน" too), sorting (room and number, name, total high → low, low → high, status; students
without a total always last), "ส่งออก CSV", "ยืนยันคะแนนที่พร้อม (n)". Warnings for multi-page sheets,
loose scans (with a link to scan review), a missing written table, and totals changed after confirming.
Phone: one card per student. A student's detail shows both parts, where each comes from, why there is no
total, the confirmation, links back to scan review (the exact sheet) and to written marking, and the
history of that student (score reviews, written edits, scan review decisions).

## Tests

* Unit: `src/features/exam-studio/score-center/model.test.ts` — labels, filters, sorting (no-total last),
  counts, CSV (formula guard, total only when complete, preliminary apart, exact decimals).
* Database, API and browser: `scripts/hermes-local-stack/exam-score-center-it.mjs` — the owner's 20
  acceptance cases with real sign-ins, plus other exam shapes (objective only, written only, written
  maximum changed, two objective parts, archived), permissions, direct writes refused, the history
  immutable, and the built app at 1440, 1024 and 390 px. Scan results in this suite are written straight
  into the database (generated, not scanned): it tests how results are combined, not how sheets are read.

## Limits (not hidden)

* Multi-page objective sheets are still not joined: such students are blocked with a clear message.
* An exam with two objective parts or two written parts cannot be totalled (the key, the scanner and the
  written table all use the first part of each kind).
* "Absent" and "make-up" can only be recorded in ตรวจข้อเขียน, so an objective-only exam has no way to mark
  a student absent yet: such a student simply stays "รอสแกน".
* Confirming is not a lock: the teacher can still change marks afterwards; the change shows up as
  "data changed after confirming" and needs a new confirmation. Phase 11.9 will decide what is locked
  when scores are saved to the gradebook.
* The race window between reading the fingerprint and writing the review is a single transaction at read
  committed; a source changed in that instant is caught on the next load (stale), not prevented.
* Not tested on Safari, iOS or real phones; not tested with Production data.
