# Phase 11.10 — Score publication control (เผยแพร่คะแนนสอบ)

Publishing is the ONLY way a student ever sees an exam score. Confirming a total in the score
centre (11.8) and saving it to the gradebook (11.9) publish nothing and send nothing. The teacher
chooses rooms or individual students, reads a confirmation that names exactly what will happen, and
presses publish themselves. Nothing publishes automatically.

Migration: `supabase/migrations/0056_exam_score_publication.sql` (after 0055). Pre/post-check:
`docs/smart-exam-studio/sql/0056_precheck.sql`, `0056_postcheck.sql`.
**Installed on the local test database only — NOT run on Production.**

## 1. Snapshot architecture

A publish copies the confirmed totals into `exam_score_publication_items` — a snapshot. Students
read snapshots, never the gradebook:

- `exam_score_publications` — one row per publish/revoke action: version (1, 2, …), request key,
  rooms, partial flag, counters, who, when. Append-only (trigger-enforced).
- `exam_score_publication_items` — one snapshot per student per version: score, max, objective,
  written, fingerprint, room, column, who published. A snapshot is **live** while `ended_at is
  null`; at most one live snapshot per exam + student (partial unique index). Ending reasons:
  `superseded` (a newer version replaced it) or `revoked`. Snapshots are never edited or deleted —
  the trigger allows only the one open→ended transition.
- `exam_score_publication_history` — append-only audit: action (published / republished / revoked),
  previous and new score, reason, actor, time.
- `exam_score_publication_outbox` — queued notices (see §4).

If the teacher changes a score after publishing, students keep seeing the old snapshot until the
teacher publishes a new version; the page marks such students "คะแนนเปลี่ยนหลังเผยแพร่".

## 2. Server functions (all SECURITY DEFINER, owner-checked, anon revoked)

| Function | What it does |
|---|---|
| `exam_publication_overview()` | every exam of the caller with ready/published/outdated counts per room |
| `exam_publication_detail(exam)` | per-student states, versions, notice counts, the notice text |
| `publish_exam_scores(exam, request_key, scope, items, partial_confirmed, notify)` | the one write door |
| `revoke_exam_scores(exam, request_key, student_ids, reason)` | ends live snapshots; reason 3–300 chars required |
| `deliver_exam_score_notices(exam)` | sends queued notices (also the retry button) |
| `exam_publication_log(exam)` | the history page (entries + notices) |
| `my_exam_results()` | **the only student door**: own live snapshots, identified from the session (`my_student_id()`), no parameter |

`publish_exam_scores` checks everything before writing anything: every item must be
`READY_TO_PUBLISH` (confirmed in 11.8 AND saved to the gradebook in 11.9 AND the gradebook cell
still equals the confirmed total), in a chosen room whose teacher is the caller, with the exact
fingerprint, score and live version the teacher saw. One mismatch refuses the whole request —
nothing partial ever happens. Publishing students who are waiting/absent/make-up is impossible, and
a blank is never turned into 0.

Partial publication (someone in a chosen room is left out) must be confirmed separately
(`partial_confirmed`), and the result is marked partial.

Replay safety: the `request_key` of a confirmation is stored; the same key again (double click,
resent request, two tabs) returns the first result and writes nothing. A `pg_advisory_xact_lock`
on the exam serialises publishes with 11.8 confirmations and 11.9 saves.

## 3. States the teacher sees

`READY_TO_PUBLISH` (confirmed + saved + unchanged), `ALREADY_PUBLISHED` (live snapshot equals the
confirmed total), `PENDING_REVIEW` (confirmed but not saved, or waiting on 11.8), `INCOMPLETE`
(blank / absent / make-up — with the reason, never 0), `EXCEPTION` (room/mapping problems,
gradebook differs, multi-page, …). Reasons are the 11.8/11.9 reason words plus
`changed_since_published`.

## 4. Notices (outbox)

Queued **inside** the publish transaction (they exist only if the publish committed), delivered by
`deliver_exam_score_notices` afterwards — the UI calls it right after a successful publish, and a
retry button exists. Each notice: its own sub-transaction, at most 5 attempts, state
pending/sent/failed/cancelled with the last error. The notification row (type
`exam_scores_published`) carries the fixed sentence "ครูเผยแพร่ผลสอบแล้ว สามารถเข้าดูคะแนนได้ในระบบ",
the exam title and subject — **never a score, never another student**. Dedupe: outbox unique
(recipient, dedupe key) + the 0029 notifications dedupe constraint, so a notice is never delivered
twice. A revoke cancels undelivered notices for the revoked students; delivery of an ended snapshot
is cancelled as `not_live`. Students without a linked account are counted (`no_account`) and shown
to the teacher. A republish notice says "ผลสอบมีการปรับปรุง".

## 5. UI

- Teacher: `/teacher/exams/publication` (list with filters and per-room status),
  `/teacher/exams/:examId/publication` (per-student table/cards, choose ready, publish with the
  confirmation dialog, revoke with reason, deliver/retry notices, read-only when archived),
  `/teacher/exams/:examId/publication/history` (versions, per-student entries, notices). Studio
  menu entry 13: "เผยแพร่คะแนนสอบ"; the gradebook page links here.
- Student: `/student/grades/exams` (ผลสอบ) — reads `my_exam_results()` only; a republished score
  carries "คะแนนปรับใหม่"; a revoked score disappears. Linked from the grades page; the
  `exam_scores_published` notification opens it.

## 6. What never changes

`sgs_scores` (still no student policy), `assignment_submissions`, the accumulated score and its
formula. The publication functions never touch those tables (asserted by the post-check and the
suite). RLS on all four publication tables: owner SELECT only; no INSERT/UPDATE/DELETE policies;
students and anon read nothing — the student door is `my_exam_results()` alone.

## 7. Tests

- Unit: `src/features/exam-studio/publication/model.test.ts`.
- Integration + browser: `scripts/hermes-local-stack/exam-publication-it.mjs` — the real path
  (mark → confirm → save → publish) with real sign-ins; ~60 checks covering: nothing visible
  before publish (RPC + REST); ready/blank/absent/make-up/unsynced states; partial refusal and
  partial confirm; zero published as zero; decimals; replay by request key; two identical requests
  at once; duplicate student; malformed items; stale fingerprint; wrong seen-version; republish as
  a new version (student sees only the newest, marked updated); multi-room publish; revoke with
  reason (+ cancelled notices, history kept); notice delivery, no-score payload, exactly-once,
  failure + retry with attempt counts; other teacher / student / anon refused on every function;
  archived exam refused; snapshot and history immutability (even for the database owner);
  `sgs_scores`, `assignment_submissions` and other notifications byte-identical before/after.
  Browser part: list → detail → confirm dialog → result → history, student page on a phone
  profile, other teacher and student kept out, 1440/1024/390 px without sideways scrolling.

Not tested: Safari / real phones; Production (migration 0056 not run there).
