# Smart Exam Studio (Phase 11) — audit, architecture, roadmap

Status of this document: written with Phase 11.0–11.1 on `feature/smart-exam-studio`.
**Production state (as far as this repository can know):** the Production branch is at `39b97cc` (Phases
11.1–11.4, deployed with the owner's approval). The owner reported running migrations 0047, 0048 and 0050;
their post-check tables were not shown to the developer. **0049 (written designer) is not known to have
been run. The SQL files of 0051 (scanner) were handed to the owner; whether they were run is not known to the
developer. The SQL files of 0052 (scan review) were handed to the owner; whether they were run is not known.
The SQL files of 0053 (written score entry) were handed to the owner; whether they were run is not known.
The SQL files of 0054 (score centre) were handed to the owner; whether they were run is not known.
0055 (gradebook save) has not been run. Phases 11.5, 11.6, 11.7, 11.8 and 11.9 are not deployed.**

| Part | Status |
|---|---|
| 11.0 Repository audit and architecture | Verified (this document; findings checked against the schema and the code) |
| 11.1 Exam configuration (menu, Studio overview, list, create/edit, archive) | Verified locally (`exam-studio-it.mjs` 57/57) |
| 11.2 Objective answer-sheet designer, PDF, template library | Verified locally (`exam-sheets-it.mjs` 104/104); printing on paper NOT TESTED — see `ANSWER_SHEETS.md` |
| 11.3 Written exam designer (documents, versions, personalised PDF, templates) | Verified locally (`exam-written-it.mjs` 142/142); printing on paper NOT TESTED — see `WRITTEN_DESIGNER.md` |
| 11.4 Answer key editor (draft, paste, paper sets, marks, cancelled questions, versions, sheet-to-key resolution) | Verified locally (`exam-key-it.mjs` 148/148); no scan results exist yet, so the regrade preview is exercised by unit tests only — see `ANSWER_KEYS.md` |
| 11.5 OMR scanning engine (OpenCV.js in a Web Worker, pdf.js, camera, queue, private results, server-side key comparison) | Verified in the test environment only (`exam-scan-it.mjs`, unit tests on SIMULATED sheets). Physically tested: NO — see `OMR_SCANNER.md` |
| 11.6 Scan review workspace (dashboard, split-screen review, manual correction, manual identification with re-read, duplicates, confirmation, history, stored-picture rules) | Verified in the test environment only (`exam-review-it.mjs`, unit tests; generated sheets). Physically tested: NO. Joining the pages of a multi-page sheet is NOT implemented — see `SCAN_REVIEW.md` |
| 11.7 Written score entry (score table, keyboard, paste from Excel, autosave, two-tab protection, history, absent / make-up; score summary prepared for 11.8; multi-page objective sheets blocked) | Verified in the test environment only (`exam-written-scores-it.mjs` 129/129, unit tests). Not tested on Safari or real phones — see `WRITTEN_SCORES.md` |
| 11.8 Score centre (objective from confirmed scans + written marks, total only when complete, statuses, exceptions, multi-room, confirm with stale protection, history, CSV export; still private) | Verified in the test environment only (`exam-score-center-it.mjs`, unit tests; scan results generated, not scanned). Not tested on Safari or real phones — see `SCORE_CENTER.md` |
| 11.9 Gradebook save (column per room checked by id, preview, conflicts, confirmation, idempotent save into the existing `sgs_scores`, retry, history; still private) | Verified in the test environment only (`exam-gradebook-it.mjs`, unit tests; scan results generated, not scanned). Not tested on Safari or real phones — see `GRADEBOOK_SYNC.md` |
| 11.10 Score publication (snapshot per publish, versions, partial publication with its own confirmation, revoke with reason, notice outbox delivered after commit, student page reads only live snapshots) | Verified in the test environment only (`exam-publication-it.mjs`, unit tests). Not tested on Safari or real phones — see `PUBLICATION.md` |
| 11.11 Exam analytics (summary, S.D., distribution, pass/fail, rooms, P / D / r, distractors, KR-20, alpha, draft vs published basis, CSV) — no migration | Verified in the test environment only (`exam-analytics-it.mjs` 70/70, 44 unit tests with independent reference values). Not tested on Safari or real phones — see `ANALYTICS.md` |
| 11.12 | Not started (accuracy trials with printed sheets, full acceptance run) |

## 1. Architecture audit (what exists today)

- **Stack:** React 19 + Vite + TypeScript + Tailwind v4, react-router, Supabase (Postgres with RLS,
  Auth, Storage, PostgREST). npm. Hosted on Vercel; Production branch
  `claude/classroom-management-ui-prototype-m8jk44` (at `5270b79` when this was written).
- **Roles:** `profiles.role` teacher / admin / student. Teacher pages sit under `TeacherLayout` and a
  `ProtectedRoute`; student pages under `StudentLayout`. Real protection is RLS in the database.
- **Ownership:** `classrooms.teacher_id`, `subjects.teacher_id`; a subject is taught in rooms
  through `subject_classrooms`; students are in rooms through `classroom_students`. A student's
  identity for RLS is `my_student_id()` (set only after a teacher approves the account link).
- **Migrations:** `supabase/migrations/0001…0045` are on Production (0043–0045 confirmed by the
  owner's check tables). `0046` exists only on the attendance un-mark branch and is not applied.
  This phase adds **`0047`**.
- **Tests:** Vitest unit tests, oxlint, `tsc -b`, and browser suites on a disposable local stack
  (`scripts/hermes-local-stack/`: Postgres + GoTrue + PostgREST + optional Storage) with invented data.
- **Design system:** global tokens in `src/index.css` for teacher pages; student pages are blue
  through `.student-portal` scoped tokens. Exam Studio uses the teacher tokens and existing components.

## 2. Existing gradebook flow — and what a student can see

There are **two** places a score lives today:

| Store | Written by | Student can read? | Counted in the student's totals? | Notifies? |
|---|---|---|---|---|
| `assignment_submissions.score` (งาน) | Teacher in the assignment / score pages | **Yes, immediately** — policy `assignment_submissions_select_own_student` (`student_id = my_student_id()`) | **Yes** — "คะแนนสะสม" on the student dashboard, grades page and course page is computed from these rows | **Yes** — trigger `notify_on_submission_change` (0029) tells the student when a score is entered |
| `sgs_score_columns` / `sgs_scores` (สมุดคะแนน per subject + room, e.g. "คะแนนกลางภาค") | Teacher in the subject's score tab, via `set_sgs_score_cell()` | **No** — only teacher policies exist; no student policy, no student view or RPC reads them | No | No |

Answer to the audit question: **a score typed into an assignment is visible to the student at once
and triggers a notification; a score typed into a gradebook column is not visible to students at all.**
Neither store has a "published / unpublished" switch.

Consequences for the exam system:
- Exam scores must **never** be written to `assignment_submissions` before publication: that table
  has no gate (visible + counted + notified on write).
- The gradebook column (`sgs_scores`) is a safe private destination: writing there does not expose
  anything to students. It is the "ช่องคะแนนของแต่ละห้อง" an exam maps to.
- Because students cannot read gradebook columns, "publish" cannot simply flip something that
  already exists. Publication needs its own student-readable record (section 3).

## 3. Proposed exam architecture

```
exam_sessions ─< exam_sections            (11.1, migration 0047)
      ├─< exam_classrooms >── sgs_score_columns (destination per room)
      ├─< exam_audit_log
      ├─< answer sheet templates / instances   (11.2–11.3)
      ├─< answer key versions                  (11.4)
      ├─< scan batches / results               (11.5, private Storage bucket)
      │     └─< review decisions + history     (11.6: beside the machine record, never over it)
      ├─< written scores (typed in by the teacher, per student and question; private draft)   (11.7)
      ├─< exam score drafts  (teacher-only staging: objective + written + total)   (11.8)
      └─< score publications (one row per exam + room, set only by the teacher)    (11.10)
```

**Publication gate (database level, not UI):**
1. Scanning, review and written grading write only to exam tables whose RLS has **no student
   policy**. A student, another teacher or a signed-out caller gets zero rows through the API.
2. "บันทึกเข้าระบบคะแนนแบบไม่เผยแพร่" writes the confirmed total into the chosen gradebook column
   with the existing `set_sgs_score_cell()` (atomic per cell, already audited) — still invisible to
   students, and the teacher sees it in the gradebook without typing it again.
3. "เผยแพร่" is a separate function the teacher calls per room. It inserts a `score_publications`
   row; a student reads their **own** published result only through a function that checks
   `my_student_id()` **and** the publication row. The notification is sent by that function, after
   the insert, deduplicated per exam + student.
4. Unpublished results are not in any table, view or RPC a student can reach, so they cannot leak
   through the dashboard, grades page, course page, cached responses or exports.

Open decision for the owner (needed before 11.10, not now): should a **published** exam score also
count in the student's "คะแนนสะสม"? Today that figure is built only from assignments, and the
standing rule is not to change the score formula. The default plan is to show published exam
results as their own list on the student's grades page and leave the accumulated figure unchanged.

**OMR geometry (11.2 / 11.5):** one template description (page size, registration marks, bubble
centres and radius, QR region, question map, template version) is the single input of both the PDF
generator and the reader, so what is printed is by construction what is read. Teachers change
counts and options, never raw positions.

## 4. Permission matrix

| Action | Owner teacher | Other teacher | Admin | Approved student | Signed out |
|---|---|---|---|---|---|
| Read an exam, its parts, rooms, audit log | Yes | No | No (same as other teacher) | No | No |
| Create / edit an exam (`save_exam_session`) | Only in a subject they teach | No | Only in a subject they teach | No | No |
| Change status / archive | Yes | No | No | No | No |
| Write exam tables directly | **No (nobody)** | No | No | No | No |
| Delete an exam | No one (archive only) | | | | |
| Read own published result (11.10) | – | – | – | Own, published only | No |

Admin rights are not widened: an admin is treated like any teacher here, as elsewhere in the app.

## 5. Data flow (target)

`configure exam` → `design sheet + PDF` → `answer key` → `scan (in the browser, images to a private
bucket)` → `review low-confidence items` → `objective draft (private)` → `written scores (private)`
→ `total (private)` → `save to gradebook column (private)` → **teacher presses publish** →
`student sees own result + one notification`.

## 6. What 11.1 delivers

- Sidebar entry **ตรวจข้อสอบ** (`/teacher/exams`), top level, also in the phone menu.
- Studio shell with the twelve tools. Ready: ภาพรวม, รายการสอบ, สร้างรายการสอบ. The other nine are
  listed with "เร็ว ๆ นี้" and open an honest "not available yet" page.
- Exam configuration: name, type (กลางภาค / ปลายภาค / แบบทดสอบ / อื่น ๆ), subject, term, year, date,
  full marks, format (objective / written / both), items and marks per part, 2–5 choices
  (ก ข ค ง จ or A B C D E), optional marks per question, sets A–D, one or many rooms, and each
  room's destination gradebook column. No question text anywhere.
- Checks, in the form and again in the database: parts add up to the exam's full marks; marks per
  question add up to the part; rooms belong to the subject; a column belongs to that subject and
  room. A column whose full marks differ from the exam's is a warning, not a block.
- Status: ฉบับร่าง → พร้อมใช้งาน → เก็บถาวร (restorable). No deletion.

Routes: `/teacher/exams`, `/teacher/exams/list`, `/teacher/exams/new`, `/teacher/exams/:examId/edit`,
and `/teacher/exams/{sheets,key,scan,written,review,scores,publication,analytics,templates,history}` (all open since 11.11; the pending page file is kept but no route uses it).

Files: `supabase/migrations/0047_smart_exam_studio.sql`, `src/features/exam-studio/*`,
`src/services/exam-studio-service.ts`, `src/pages/teacher/exams/*`, `src/app/router.tsx`,
`src/components/layout/nav-items.ts` (+ test), `scripts/hermes-local-stack/exam-studio-it.mjs`.

## 7. Migration 0047

Additive only: tables `exam_sessions`, `exam_sections`, `exam_classrooms`, `exam_audit_log`;
functions `owns_exam_session`, `save_exam_session`, `set_exam_session_status`; four SELECT policies.
No existing object is changed. It writes no score and no notification.

Order on Production (owner only, after a backup): `sql/0047_precheck.sql` → the migration →
`sql/0047_postcheck.sql`. If the web is deployed first, the Studio shows "not installed" and every
other page works as before. Rollback of the web: redeploy the previous commit. The tables can stay;
to remove them: `drop table exam_audit_log, exam_classrooms, exam_sections, exam_sessions cascade;`
plus the three functions (only while no exam data matters).

## 8. Tests run for 11.1 (local stack, invented data)

`exam-studio-it.mjs` — 57 checks: saving through the function, eight kinds of refused input leaving
nothing behind, no score/notification written, audit rows, no read for another teacher / student /
signed-out, no direct writes even for the owner, status rules; then in a browser on desktop and
phone: menu entry, twelve tools, the 40/20 + 2/10 = 30 example, total mismatch flagged, per-question
marks, sets, rooms and columns, list, edit, pending page, search, archive/restore, unknown id,
another teacher, a student sent away, six widths without overflow, no console errors.
The run started from a freshly built database (migrations 0001–0047 applied in order).

Regression on the same stack: unit tests 3836 passed; student-portal-it 38/38; learning-it 104/104;
media-it 96/96; media-teacher-accept-it 31/31; portal-qa-it 88/89 — the one failing check (student
password-reset request) fails identically on the deployed commit `5270b79` without this work, on this
freshly restarted test stack, so it is not caused by Exam Studio; it passed 89/89 before the restart.

Not tested: Production; Safari and real phones; a subject with hundreds of rooms.

## 9. Roadmap

| Phase | Content | Needs |
|---|---|---|
| 11.2 | OMR sheet designer, half-A4, two per A4, personalised + generic, PDF with embedded Thai font | geometry module shared with the reader; a migration for templates and sheet instances |
| 11.3 | Written-paper designer and template library | same template store |
| 11.4 | Answer key editor (grid, paste, sets, versions, cancelled items) | migration |
| 11.5 | Reader (OpenCV.js in a Web Worker), batches, private results — done, see `OMR_SCANNER.md` | migration 0051, printed-paper trials |
| 11.6 | Scan review workspace (correct a reading, identify a sheet by hand, duplicates, confirm, history, delete unneeded pictures) — done, see `SCAN_REVIEW.md`. Not done: joining the pages of a multi-page sheet | migration 0052, printed-paper trials, the school's retention period |
| 11.7 | Written score entry: the teacher marks the paper by hand and types the scores into a table (section 9a) — done, see `WRITTEN_SCORES.md`. No scanning of written papers, no handwriting OCR, no AI marking, no PDF annotation, no pen or highlight tools, no digital grading workspace | migration 0053 (needs 0047 and 0052; 0049 optional) |
| 11.8 | Score centre: objective (confirmed scans only) + written total per student, statuses, exceptions, confirm, history, export — still private — done, see `SCORE_CENTER.md` | migration 0054 (needs 0047, 0050, 0052, 0053) |
| 11.9 | Save confirmed totals into the existing gradebook column of each room, preview, conflicts, retry, history — still private — done, see `GRADEBOOK_SYNC.md` | migration 0055 (needs 0047, 0054 and the gradebook 0023–0027) |
| 11.10 | Publication gate, student view | owner decision in section 3 |
| 11.11 | Analytics from existing owner-only sources — done, see `ANALYTICS.md`. Scan-queue clean-up recorded in `BACKLOG.md` | none (no migration) |
| 11.12 | Accuracy trials with printed sheets, full acceptance run | printer, scanner, phone |

## 9a. Phase 11.7 — written score entry (requirement update, 11 Dec 2026)

The school marks written answers on the real paper. The system only records the scores. This replaces the
earlier plan ("table entry first, then on-image annotation"); the annotation part is dropped, not postponed.

**In scope**

1. The roster comes from the rooms of the exam (`exam_classrooms` → `classroom_students`), nothing is typed twice.
2. One table for the exam with a room filter: a row per student, a column per written question, a total column.
3. The columns come from the exam's written part: the questions of the written document chosen for the exam
   (Written Exam Designer, 11.3) when there is one, otherwise the number of written questions and the
   section's maximum from Exam Configuration (11.1). The maximum of each question is shown in the header.
4. The total per student is computed, never typed. Decimals: the precision the exam's own scores already
   use (two decimal places). The owner confirmed on 12 Dec 2026: no forced step (0.25, 0.75, 1.25 are all valid).
5. Keyboard first: Tab / Shift+Tab and arrow keys move between cells, Enter goes down; many students can be
   filled in one sitting.
6. Autosave, and an explicit "save draft"; a refresh loses nothing.
7. **An empty cell is "not marked yet", never zero.** A student is "marked" only when every written question
   has a score; the total of a partly marked student is shown as incomplete. Zero must be typed.
8. A score above the question's maximum, below zero, or with more decimals than allowed is refused — by the database,
   not only by the form.
9. Every change keeps who changed it, when, the previous and the new value (append-only history), as for
   scan review.
10. The teacher can change scores until the scores are confirmed in the score centre (11.8).

**Out of scope (will not be built):** scanning written papers, handwriting OCR, AI marking, PDF annotation,
pen / highlight / drawing tools, a digital grading workspace.

**Data and privacy (same rules as 11.5–11.6)**

- New private tables for written scores and their history; owner-only read by `owns_exam_session`, writes
  only through `security definer` functions; no direct write privilege; nothing readable by students.
- Written scores are a private draft. They are joined with the reviewed objective score of the same student
  (`exam_scan_results.reviewed_score` of the confirmed result) in the score centre (11.8), still private.
- Nothing is written to `assignment_submissions`. Nothing is written to `sgs_scores` before the gradebook
  step (11.9). No notification is sent. Nothing is published automatically (11.10 is the only door).

**Acceptance (from the owner):** scores can be entered per question; the total is right; a score above the
maximum is impossible; an unfilled cell shows "not marked"; a refresh keeps the data; each score belongs to
the right student and room; students cannot see anything; the teacher can come back and change scores
before confirming.

**Implemented (Phase 11.7, 12 Dec 2026):** all ten points above, plus the absent and make-up states, a
paste-from-Excel preview, protection against two tabs overwriting each other, a copy of unsaved marks kept in
the browser, and `exam_score_summary()` for 11.8. Details, tests and limits: `WRITTEN_SCORES.md`.

## 9b. Known issues carried into 11.10 (not hidden)

| Issue | Since | State | What protects the scores meanwhile |
|---|---|---|---|
| Objective sheets with more than one page are not joined | 11.6 | Not implemented | 0053 trigger: such a result is flagged `multipage`, can never be confirmed, and the summary calls it `unsupported` (no total) |
| Deleting a scan picture through the Storage API | 11.6 | Not tested against a real Storage service | The database refuses to drop a picture a result still needs |
| The "pause" check of the scan suite failed once, then passed twice | 11.6 | Flaky, cause not proven (timing on a busy machine) | Passed in every run since (11.7 regression 105/105); still reported |
| Physical OMR trial with printed paper, a scanner and phone photos | 11.5 | NOT TESTED | No accuracy figure is claimed |
| Safari / iOS and real phones | 11.5–11.8 | NOT TESTED (Chromium only, phone sizes emulated) | — |
| Objective-only exam: no way to record a student as absent | 11.8 | Absent / make-up are recorded in ตรวจข้อเขียน only | The student stays "รอสแกน" (no total, never 0) |
| Exams with two objective or two written parts | 11.8 | Not totalled | Shown as "ต้องแก้ไข" with the reason; never confirmable |
| Confirming a total does not lock the marks | 11.8 | By design | A later change makes the confirmation stale; the student must be confirmed again, and a value already saved to the gradebook then shows as "มีคะแนนเดิม" and needs an explicit overwrite |
| Gradebook column with other full marks (e.g. exam 30, column 20) | 11.9 | Not supported (no scaling) | Such a column is refused; nothing is converted silently |
| Computed (formula) gradebook columns | 11.9 | Cannot receive exam totals | Refused when chosen and again at save |
| Who last changed a gradebook cell | 11.9 | `sgs_scores` has no editor column | The preview shows when it changed; the sync history records who saved each exam value |

## 10. Risks and blockers

- **Physical accuracy cannot be proven in this environment.** Reading real printed, photographed
  sheets needs a printer and a camera; until a classroom trial is compared with hand marking, no
  accuracy figure will be claimed.
- **Migration number:** 0046 is on an unmerged branch. If that branch is dropped, the gap is harmless.
- **Scale:** 500 sheets in a browser depends on the device; it will be reported from measurements.
- **Thai font licence for PDFs:** only fonts already shipped with the app will be embedded unless
  the owner supplies others.
- **Owner decision pending:** whether published exam scores join "คะแนนสะสม".
