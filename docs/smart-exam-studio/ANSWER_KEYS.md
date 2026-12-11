# Smart Exam Studio — Phase 11.4: answer keys

Status: verified on the local stack only (`scripts/hermes-local-stack/exam-key-it.mjs`, 148 checks; 24 unit tests).
**Migration 0050 has not been run on Production and nothing is deployed.**

## What the teacher gets

`/teacher/exams/key` (menu "กำหนดเฉลย"). Pick an exam that has an objective part, then type only the
answers — there is nowhere to type a question. Question count, number of choices, letter style and the
part's full marks come from the exam configuration (11.1) and cannot be typed again here.

- Table: question | answer buttons | marks | status | cancel. Keyboard: ก–จ / A–E / 1–5 set the answer and
  move on, ↑ ↓ Enter move, Backspace clears. Search by number or range, filter "no answer yet" / "cancelled".
- Paste many answers (`ก ข ค ง …`, `A B C D …`, `กขคง`, or numbered `1.ก 2.ข`), with a preview before
  anything changes. Wrong characters, choices the exam does not have, repeated numbers and too many answers
  block the import; too few is allowed with a warning.
- One key per paper set (A–D) on exams that have sets; a single key otherwise.
- Copy from another set or another exam of the same shape; undo after paste, copy and restore.
- Autosave (1.5 s) and manual save. A save that started from an older draft is refused, never merged.
  Unsaved edits survive a refresh or a lost connection (kept in the browser until saved).
- "Check and publish" shows a validation summary, the marking rules, what changes against the version in
  force, and asks for confirmation before a new version is made.
- History: every published version, which one is in force, view / use again as a draft / put in force.

## Data (migration 0050, additive, re-runnable, needs 0047 and 0048)

| Table | Holds |
|---|---|
| `exam_answer_keys` | one row per (exam, set). The draft (JSON `classn-key/1`) and `active_version_id` — the version in force |
| `exam_answer_key_versions` | one row per publication: exam, set, version number, question and choice count, letter style, part's full marks, marks mode, cancelled count and policy, blank / multiple / unclear rules, checksum, note, who, when |
| `exam_answer_key_items` | one row per question of a version: question index, correct choice, maximum marks, rule (`single` or `cancelled`) |

A published version and its items can never be updated (trigger, applies to the database owner too).
The tables have read-only policies for the exam's owner and no write privilege: every change goes through

| Function | Does |
|---|---|
| `save_exam_answer_key_draft` | validates shape and ranges, saves the draft, refuses a stale base (`P0002`) |
| `publish_exam_answer_key` | validates the **saved** draft (complete, marks add up, counts match the exam, cancelled questions have a policy the caller repeats, a change is acknowledged, not identical to the version in force), writes a new version, puts it in force |
| `set_exam_answer_key_active_version` | puts an earlier version of the same key back in force |
| `resolve_exam_sheet_answer_key` | what the reader (11.5) calls — see below |

Audit rows (`exam_audit_log`): `answer_key_created`, `answer_key_published`, `answer_key_active_changed`.
They record who, when, set and version — never the answers.

## Marking rule

- Equal marks: every question weighs the same and the score is `full marks × right ÷ counted`, divided
  exactly (30 questions for 20 marks is not rounded per question). Marks per question: the teacher's
  numbers, which must add up to the part's full marks.
- Blank: no marks, or "send to review" — the teacher's choice per key.
- More than one mark, or an unclear mark: always sent to review. This is fixed by a CHECK constraint;
  the system never guesses.
- Cancelled questions need a policy the teacher picks and confirms; nothing is preselected:
  1. **full marks** — everyone earns that question's marks;
  2. **drop** — the question leaves both sides and the rest is rescaled to the part's full marks, so the
     exam's total (and the gradebook column's maximum) stays the same. This is our reading of
     "ตัดข้อนั้นออกจากคะแนนเต็มและคำนวณใหม่"; if the school wants the total itself to shrink instead,
     that is a change to make before 11.8.
- Scores are rounded to 2 decimals at the end only.

## Which key marks which sheet (for 11.5)

`resolve_exam_sheet_answer_key(sheet_code, read_set_label)` returns a status and, only when `ok`, the key:
exam id, key version id and number, set, the sheet's template version id, counts, rules, and every
question's correct choice, marks and rule.

| Status | Meaning |
|---|---|
| `ok` | the key of the sheet's own set, in the version in force |
| `set_mismatch` | the set read from the paper differs from the set the sheet was printed for |
| `set_unknown` | a blank sheet and no (or an unknown) set was read |
| `no_key` | that set has no published key — another set's key is never used instead, and a draft is never used |
| `incompatible` | the key's question or choice count differs from the template version the sheet was printed from |
| `sheet_void` / `sheet_not_found` | replaced by a reprint / unknown code (also what other accounts get) |

"In force" is an explicit pointer, never "the newest". 11.5 must store the key version id with every
result so that a later change of key can be compared against it.

## After results exist

`regradePreview` (pure function, unit-tested) compares two key versions over a set of read sheets and
lists whose score would change and by how much. Until 11.5 there are no read sheets, so the publish
dialog says so plainly. The rule for 11.5–11.10: a new key version never changes a score the teacher has
confirmed or published by itself — it produces a preview the teacher accepts or not.

## Security

| Who | Keys, versions, items | Functions |
|---|---|---|
| Exam owner | read | all four |
| Another teacher | nothing | refused ("not found") |
| Student (even of the exam's own room) | nothing | refused |
| Signed out | nothing | no execute privilege |

No student page or student API touches these tables. Nothing here writes `sgs_scores`,
`assignment_submissions` or `notifications` (checked before and after the whole run).

## Known limits

- One correct choice per question (no "ก or ข both right", no partial credit).
- A key belongs to one exam; reuse across exams is by copying.
- The deliberate "another window saved first" refusal is answered with HTTP 500 (SQLSTATE `P0002`,
  same as the written designer); the page handles it, the browser console logs the failed request.
- Regrade preview is not wired to real results until 11.5.
- Not tested: Safari, a real phone, Production.

## Installing (only with approval)

Order: 0047 → 0048 → 0050 (0049 is independent of 0050). Run `sql/0050_precheck.sql`, the migration,
then `sql/0050_postcheck.sql`. Removing it later means dropping the three tables and five functions;
nothing else refers to them yet.
