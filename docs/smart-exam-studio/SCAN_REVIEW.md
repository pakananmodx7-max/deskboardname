# Smart Exam Studio — Phase 11.6: scan review workspace

Status: verified on the local stack and in headless Chromium only
(`scripts/hermes-local-stack/exam-review-it.mjs`; unit tests in `src/features/exam-studio/review/model.test.ts`
and `src/features/exam-studio/scan/engine.test.ts`).
**Every sheet image used is generated** — a PDF from the real answer-sheet generator with marks drawn in, or a
simulated photo. **No printed sheet has been scanned or photographed (Physically tested: no).** Nothing in
this document is a statement about accuracy on real paper.
Migration 0052 has not been run on Production and nothing of this phase is deployed.

## What the teacher gets

| Page | Route | What it is for |
|---|---|---|
| ตรวจทานผล (hub) | `/teacher/exams/review` (`?exam=`) | pick an exam, see its scan batches, the stored pictures and the history link |
| Review dashboard | `/teacher/exams/scan/:batchId/review` (`?scope=exam` for all batches of the exam) | counts, start buttons, filters, the list of sheets |
| Review workspace | the same route with `?sheet=<result id>` (`&mode=answers\|qr\|duplicate`) | one sheet: picture on the left, what was read and every decision on the right |
| ประวัติการตรวจ | `/teacher/exams/history` (`?exam=`) | every review decision of an exam: who, when, what, why |

The scanner page (11.5) links to the hub. Both menu entries, "ตรวจทานผล" and "ประวัติการตรวจ", are open;
"ตรวจข้อเขียน", "จัดการคะแนน" and "วิเคราะห์ผลสอบ" still say "not available yet".

**Dashboard.** Cards: all sheets, read, waiting for review (and open questions), QR problems, duplicates,
unreadable, preliminary average, reviewed so far (confirmed + kept as history). Filters: room, paper set,
status, number of problem questions, and a search over student name / code / file name. Start buttons: one
by one, all sheets with open questions, all QR problems, all duplicates, "confirm every complete sheet" (only
sheets with no issue at all — a sheet with a remark is never confirmed in bulk), "set aside the pages where no
sheet was found".

**Workspace.** Desktop: split screen. Phone: the picture first, then one tap to "คำตอบและการตัดสิน".

- Picture tools: zoom in/out (buttons, wheel, keys), pan (drag, arrow keys), rotate 90°, fit to width, fit to
  page, download (owner only, signed link). Overlays that can be switched on and off: what was read, bubble
  positions, corner marks, QR area; choosing a question highlights it. All of this is drawn over the picture
  in the browser: the stored file is never changed and no tool writes anything.
- Sheet panel: student, code, room, number, paper set, template version, key version (and whether it is still
  the one in force), the machine's preliminary score beside the score after review, the reader's confidence,
  how the sheet was identified, review status.
- Question table: number, a crop of the bubbles, what the machine read, the key, the result, confidence, and
  the answer used for marking. Statuses: ถูก, ผิด, เว้นว่าง, ฝนมากกว่าหนึ่งวง, ฝนไม่เต็มวง, ไม่ชัด, อ่านไม่ได้,
  ครูแก้ไขแล้ว (and ยกเลิก for a cancelled question).

## Rules that are enforced by the database, not by the page

1. **The machine record is immutable.** Measurements, answers, status, problem, preliminary score, identity
   from the QR, template and key version at scan time, picture path, source and batch cannot be changed by
   anyone, including the table owner (trigger `exam_scan_reading_is_fixed`; 0051 protected the reading only,
   0052 protects the whole record). The teacher's decisions live beside it in separate columns.
2. **Nothing unsure becomes an answer by itself.** A double mark, a half-filled bubble or an unclear mark
   stays an open question until the teacher chooses. The system never promotes it, in any code path.
3. **A sheet with an unresolved problem cannot be confirmed.** Blocking: unreadable, unknown owner, waiting
   for a re-read, unknown paper set, no key, key that does not fit the sheet, open questions, missing answers,
   no student, duplicate. Remarks (picture quality; marked with an older key) can be accepted, but only with
   a written reason, which is stored with the confirmation and in the history.
4. **Every decision goes through a function that checks ownership** (`owns_exam_session`), refuses an
   archived exam, writes a history row and an audit row, and marks the sheet again. There is no direct
   insert/update/delete privilege on results, history or the retention setting for any client role.
5. **A student is counted once.** A second scan of the same student is kept and flagged on both; neither is
   chosen automatically. The teacher opens them side by side and picks one ("ใช้ผลใบนี้", with a reason);
   the other is kept as history. A unique index allows one confirmed result per exam, student and page.
6. **The key is never switched silently.** A result is marked with the key version stored at scan time. If
   a key is published or corrected later, the affected results are flagged (`key_outdated` / `no_key`); the
   teacher sees a before/after preview and decides, per sheet or for the whole list, with a reason.
7. **Nothing leaves this area.** No function of 0052 writes to `sgs_scores`, `assignment_submissions` or
   `notifications`; there is no "published" column. Confirming a sheet means "the teacher has checked it".

## Correcting an answer

Choices per question: ก–จ (as many as the template has), เว้นว่าง, "ยกเลิกข้อ: ให้เต็ม" (full marks for this
question on this sheet), "ยกเลิกข้อ: ไม่นับ" (leave it out of this sheet's total) — the last two only in the
form the key's own cancel policy allows — and "คืนค่าเครื่อง" (take the correction back). The score preview
is computed by the server without storing anything; saving needs a reason (five presets or free text).

Stored per change, append-only: the original measurement and classification of that question, the previous
value, the new value, the reason, who, when, and the score before and after.

## A sheet whose QR cannot be read

1. The teacher searches by student code, name, room or seat number. A search that matches several students
   lists them and selects nobody; the teacher must pick one, sees name / code / room / number, and confirms.
   A name alone is never used as the identifier — the stored link is the student id within a room of this exam.
2. The server refuses a student who is not in a room of this exam, and stops if that student already has a
   result in use: it shows the existing results and asks for an explicit "use this sheet instead" with a
   reason (the earlier result is then kept as history).
3. The server names the sheet that was issued to that student (or asks which unnamed template was used when
   there are several). The browser then reads the **stored** straightened picture again with that template —
   on the teacher's device, downloaded with the teacher's own sign-in; the picture is not sent anywhere else.
4. The answers arrive as a **new** result linked to the first (`reread_of`); the first result, with its
   machine record, is kept as history. The re-read refuses a picture whose corner marks do not fit, and a
   template of more than one page (the page number would be a guess — such a sheet must be scanned again).

## Data (migration 0052 — additive, re-runnable, needs 0051)

| Object | Purpose |
|---|---|
| `exam_scan_results` + 23 columns | review state, the teacher's identity / set / key choices, values derived by the server (`resolved_*`, `issues`, `open_count`, `reviewed_score`, `reviewed_detail`), picture release marks. `corrected` (from 0051) holds the teacher's answers |
| `exam_scan_review_log` | append-only history of every decision (11 kinds). Update, delete and truncate are refused by triggers; rows go only when the whole exam is removed |
| `exam_scan_retention` | one row: `keep_days`, `auto_delete` (default false), who approved and when. No client role can read or write it; the summary function reports it |
| 13 callable functions | correct, identify, save re-read, choose set, re-mark with the current key, use this result, set aside, restore, confirm, confirm batch, reopen, storage summary, release pictures |
| 4 triggers | machine record fixed; history fixed; history cannot be emptied; key change flags results |
| Storage policies (tightened) | a picture that a result in use points to cannot be overwritten or deleted, by anyone |

Existing rows keep every value. On install, every existing result gets its issues and reviewed score computed;
the reviewed score equals the preliminary score wherever nothing was corrected (checked by
`sql/0052_postcheck.sql`, row 19). Read-only checks: `sql/0052_precheck.sql`, `sql/0052_postcheck.sql`.

## Retention and deletion (design)

- The hub shows, per exam: number of stored pictures and their size, how many a result in use still needs
  (cannot be deleted), how many belong only to results that were set aside, and how many no result points to
  (for example an upload whose save failed).
- "ลบภาพที่ไม่จำเป็น" deletes only the last two groups, after a confirmation that states the number, the
  size and the consequence, and needs a reason. The result rows and their history stay; they show "picture
  removed". The action is recorded in the review history and the audit log.
- The storage policy enforces the same rule independently of the page: a delete request for a picture that
  a result in use needs deletes nothing, also for the owner.
- **No retention period is set and nothing is deleted by time.** `exam_scan_retention` exists so that an
  approved policy can be entered later (by an administrator, in the SQL editor); no function, trigger or
  scheduled job reads it for anything but display. Implementing timed deletion is a separate, later change
  that needs the school's approved period first.
- Deleting an exam removes its result rows and history (cascade) but not the files; they then count as
  "no result points to" and can be deleted by the owner. This is unchanged from 11.5.

## Security review

| Question | Answer | Checked by |
|---|---|---|
| Who reads results, history, pictures? | only the exam's owner (RLS select by `owns_exam_session`; storage select by folder) | API tests as another teacher, the linked student, signed out; browser as another teacher and as a student |
| Can another teacher act on a result? | no — all 13 functions refuse (`42501`) and write nothing | 14 calls × 3 identities |
| Direct table writes by the owner | none: correction, confirmation and deletion only through functions | REST update/insert/delete attempts |
| Guessing a batch or result id in the address bar | "ไม่พบชุดสแกนนี้"; no name, no picture, no history | browser, other teacher |
| Identifying a sheet as a student of another teacher's room, or of a room not in this exam | refused | API |
| Matching a second sheet to an already matched student | stopped; needs an explicit replace with a reason | API |
| Rewriting the machine record or the history | refused, also for the table owner (16 fields; update, delete, truncate) | SQL as owner |
| Pictures | private bucket; short-lived signed link for viewing/downloading; no public URL; another teacher / student / signed-out cannot download or sign | API |
| Deleting a picture that is evidence | refused by the storage policy for everyone | SQL as each role (see limits) |
| Score preview | computed by the server, stores nothing | API + browser |
| Side effects | `sgs_scores`, `assignment_submissions`, `notifications` row counts unchanged after the whole run | API + browser |
| Secrets, service key | none in the client; functions are `security definer` with a fixed `search_path` | code review |
| Text entered by the teacher (reasons) | stored as text, rendered by React as text; length-limited in the database | code review |
| Pictures sent to an outside service or AI | never; the re-read runs in the teacher's browser | code review |

## Test results (test environment only)

`exam-review-it.mjs`: **197/197 checks passed** (database/API with real sign-ins, then the built app in headless
Chromium). Covered: correct, wrong, blank, double mark, half-filled, unreadable, unclear QR, QR of another
exam, sheet scanned twice, student matched twice, manual identification and re-read, manual correction,
question cancelled for one sheet, score recalculation, key published / corrected after the scan, bulk
confirmation, archived exam, history and audit trail, cross-teacher and cross-room protection, stored
pictures and deletion rules, six widths (360–1920 px) without sideways scrolling, no console errors.

- **Raw detection preservation:** a fingerprint of the complete machine record of every scanned result is
  taken at scan time and compared after all decisions — identical in the API run (11 results, 29 decisions)
  and in the browser run (7 results).
- **Marking parity:** 120 random sheets marked by `exam_scan_mark` without corrections give the same score as
  the 11.5 marking function.
- Unit tests: review model 12, reader 44 (3 new for the re-read).
- Whole repository: typecheck clean, lint 108 warnings / 0 errors (unchanged baseline), 3996 unit tests
  passed (60 skipped), build passed.
- Regression suites of the earlier phases, same local stack: exam studio 57/57, answer sheets 104/104,
  written designer 142/142, answer keys 148/148, student portal 38/38, portal QA 89/89, scanner 105/105.
  The scanner suite needed two corrections to its own expectations, both because of 0052: a picture is
  deletable only after its result is set aside **and** released (not after setting aside alone), and that
  check now adds audit entries of its own. One scanner check ("paused: nothing more is read") failed in
  the first run (4 sheets, then 6) and passed in the rerun; the pause code was not changed in this
  phase, and the check depends on how long one page takes on the test machine.

Not tested: real paper, real scanners and phones, Safari / iOS, Production. Deleting files through the
Storage API could not be exercised end to end here (see limits).

## Known limits

- **Physical testing has not been done.** All pictures are generated.
- A sheet template that spans **more than one page** still gets no joined score: each page is its own
  result with "คำตอบไม่ครบทุกข้อ" and cannot be confirmed. Joining pages was listed for this phase and is
  **not implemented**. Templates up to the size that fits one half-A4 page are unaffected.
- A multi-page sheet whose QR is unreadable cannot be re-read (the page number would be a guess); it has to
  be scanned again.
- The local Storage server used for tests cannot run deletes, so "ลบภาพที่ไม่จำเป็น" was verified at the
  policy level in the database (as each role) and up to its confirmation dialog in the browser, not as a
  completed deletion through the Storage API.
- "ยกเลิกข้อ" on one sheet follows the key's cancel policy; when the key has no cancelled question and no
  policy, both forms are offered and the teacher chooses.
- When a key is published or its active version changes, every result of that exam and set is refreshed in
  the same transaction; with thousands of results that statement takes correspondingly longer (not measured
  beyond the test data).
- The history page shows the latest 500 decisions of an exam.
- The retention period is undecided (owner / school decision); until then nothing expires.
