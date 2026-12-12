# Phase 11.7 — written score entry (ตรวจข้อเขียน)

The teacher marks written answers **on the real paper** and types the marks into a table. Nothing is scanned,
read by OCR, marked by AI, annotated or drawn on. The marks are a **private draft**: they are not in the
gradebook, no notification is sent, and students cannot see them.

Status: verified in the test environment only (local stack, invented data, Chromium). Safari and real phones:
NOT TESTED. Migration 0053 has **not** been run on Production.

## Where

- Menu: Smart Exam Studio → **ตรวจข้อเขียน** (`/teacher/exams/written`, `?exam=<id>` opens one exam).
- The list shows the teacher's exams that have a written part and are not archived. An archived exam can
  still be opened by link and is read-only.

## The table

| Column | Source |
|---|---|
| เลขที่, ชื่อ-นามสกุล, รหัส, ห้อง | the rooms of the exam (`exam_classrooms` → `classroom_students`, active students) |
| ข้อ 1 … ข้อ n, with "เต็ม x" in the header | the score table of the exam (below) |
| อัตนัยรวม (เต็ม …) | computed — never typed; recomputed by the server on every save |
| สถานะการตรวจ | ยังไม่ตรวจ / ตรวจบางข้อ / ตรวจครบ / ขาดสอบ / รอสอบเพิ่ม |
| การสอบ | มาสอบ / ขาดสอบ / รอสอบเพิ่ม |
| การบันทึก | บันทึกแล้ว / ยังไม่บันทึก / กำลังบันทึก / กรอกผิด / บันทึกไม่สำเร็จ / ถูกแก้จากที่อื่น |

The student columns and the header stay in place while scrolling. Below 768 px the table becomes one card per
student. Filters: room, search (name, code or number), "เฉพาะที่ยังตรวจไม่ครบ".

### Where the columns come from

The first time an exam is opened the teacher creates its score table (`start_exam_written_grading`):

- **ตามที่รายการสอบกำหนด** (Exam Configuration, 11.1): one column per written question. The maximum per question
  is the one set in the exam; if none was set, the written maximum is shared equally in hundredths with the
  remainder on the last question (10 over 3 questions → 3.33, 3.33, 3.34), so the columns always add up exactly.
- **A Written Exam Designer document** (11.3), when one with published versions belongs to the exam: one column
  per question, or one per sub-question (1.1, 1.2 …), keyed by the designer's question ID. A document whose
  number of questions or total does not match the exam is refused.

The table can be rebuilt (other source) only while no student has a mark. If the exam's written maximum is
changed after marks were entered, the table becomes read-only until the maximum matches again.

## Rules (checked by the database, not only by the page)

- Marks are decimals with **at most 2 decimal places**, no forced step (0.25, 0.75, 1.25 are valid).
- No negative marks; no mark above the question's maximum; the total cannot exceed the written maximum.
- Marks travel as decimal text and are stored as `numeric`: 0.1 + 0.2 is exactly 0.3.
- **A blank cell is "not marked yet". 0 is a mark** ("ตรวจแล้วได้ศูนย์").
- **ขาดสอบ** and **รอสอบเพิ่ม** are states, never an automatic zero; a row in either state holds no marks
  (the teacher clears them in the same save).
- Every message that refuses a mark names the student and the question.

## Entering marks

- Tab / Shift+Tab: next / previous cell. Enter or ↓: same question, next student; Shift+Enter or ↑: previous
  student. ← / → at the edge of the text move between questions. Esc puts the cell back.
- A wrong cell turns red and its row is not saved until fixed; the status line counts the wrong cells.
- **Paste from Excel / Google Sheets** ("วางจาก Excel", or paste a block into any cell): a preview lists every
  student, question and value before → after. When the first column holds student codes of this exam, rows are
  matched by code (name columns are skipped); otherwise the block is placed from the chosen cell, row by row as
  the table is shown. Blank pasted cells change nothing. Unknown codes, marks over the maximum and absent
  students are listed, and "ใส่คะแนนลงตาราง" stays disabled until they are fixed. Nothing is stored before
  the teacher applies the preview.

## Saving

- **Autosave** 1.2 s after typing stops, and a "บันทึก" button. Incomplete rows are saved as drafts.
- Each row carries the revision it was loaded with. If another tab or device saved that student in between, the
  server answers **conflict** and stores nothing; the page shows the current marks and lets the teacher choose
  "ใช้ค่าในระบบ" or "ใช้ค่าที่ฉันกรอก".
- Marks not yet confirmed by the server are also kept **in this browser** (localStorage, per teacher and exam).
  If the connection drops, the page says so and retries by itself (4 s, doubling up to 60 s, and when the
  browser comes back online). If the page is closed before saving, the marks are offered back next time
  ("กู้คืนแล้วบันทึก" / "ทิ้ง"). Leaving with unsaved marks asks for confirmation.
- A save of several rows is all or nothing; when one row breaks a rule, the page saves row by row so the good
  rows are kept and the bad row is named.

## History

Every save that changes something writes one line to `exam_written_score_log`: who, when, each changed question
with the value before and after, attendance before and after, total before and after. Saving the same value
again writes nothing. The history cannot be edited, deleted or truncated, even by the database owner (triggers).
Starting or rebuilding a score table is also written to `exam_audit_log`. The history button on each row shows it.

## Privacy

- Three new tables, RLS on, **read** only by the exam's owner (`owns_exam_session`); no insert / update / delete
  privilege for anyone signed in: writes go only through the two `security definer` functions above.
- Students (even one linked to a marked row), other teachers and signed-out users read nothing; the summary
  function refuses them.
- Nothing is written to `sgs_scores`, `assignment_submissions` or `notifications` (checked before and after the
  whole test run). Nothing is published.

## Prepared for 11.8 — `exam_score_summary(exam_id)` (read-only, owner only)

Per student: objective state and score, written state and total, overall state and total.

- Only a **confirmed** scan result counts; pending and set-aside results never do.
- The database already allows one confirmed result per student and page (0052), so a sheet cannot be counted twice.
- **Multi-page objective sheets** (not joined yet): 0053 adds a trigger that flags such a result `multipage`
  and refuses to confirm it, whoever calls; the summary calls the student's objective part `unsupported` and
  gives no total. Existing results get the flag when 0053 runs.
- The overall total exists only when both parts are complete; absent / make-up is passed through, never 0.

## Migration 0053

Order: 0047 → 0048 → 0050 → 0051 → 0052 → **0053** (0049 is optional; 0053 reads it only when a designer
document is chosen). Re-runnable; adds tables, functions and one trigger; deletes nothing.
Read-only checks: `sql/0053_precheck.sql` (rows 1–7 true) and `sql/0053_postcheck.sql` (rows 1–17 true).

## Tests

- Unit: `src/features/exam-studio/written-scores/model.test.ts` (17) — parsing marks, totals, Excel paste plans.
- Integration + browser: `scripts/hermes-local-stack/exam-written-scores-it.mjs` — **129/129** on the local
  stack: every acceptance case of the brief, conflicts, permissions (other teacher, other room, student,
  signed out, direct writes), history immutability, summary and multi-page guard, the built app at 1440 px,
  phone 390 px and six widths, offline, restore, two tabs, no console errors, no gradebook or notification writes.

## Not done / limits

- Safari / iOS and real phones: NOT TESTED.
- The browser copy of unsaved marks lives only in that browser; another device does not see it.
- A table of several hundred students is one page (no paging); not measured beyond the test rooms.
- Multi-page objective sheets: blocked, not joined (planned with the score centre).
