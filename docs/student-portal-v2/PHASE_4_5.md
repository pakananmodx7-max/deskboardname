# Student Learning Portal V2 — Phase 4 (Learning Experience) and Phase 5 (QA & Security)

Branch `feature/student-portal-v2`. Production web is `5318163` (Phases 1–3) and migration 0043 is
applied there. **Nothing in this document is deployed, and migration 0044 has not been run on
Production.** Release steps, the ER diagram, migration order, RLS, storage, backup and rollback are
covered in `RELEASE_READINESS.md`.

Status words:
- **Verified**: implemented and checked in a real browser and/or against the database (local stack).
- **Implemented**: in the code and unit-tested only.
- **Partially Implemented**: part of the request is missing; the note says which part.
- **Blocked**: cannot be done or checked without something outside this repository.
- **Not Started**: no work done yet.

## 1. Feature completion matrix

| # | Feature | Status | Evidence / note |
|---|---|---|---|
| 4.1 | Lesson player: breadcrumb, course header, outline sidebar, progress, previous/next, supporting documents, related work; phone: outline folds, nothing scrolls sideways | Verified | `learning-it` (student lesson, phone), `portal-qa-it` responsive at 6 widths |
| 4.1 | Blocks in the teacher's order; no lesson has to contain a video | Verified | `learning-it` (YouTube, PDF, text, assignment in order) |
| 4.2 | YouTube / approved video URL, normalised before embedding, no arbitrary iframe | Verified | DB refuses look-alike hosts (`youtube.com.evil.example`) and raw `.mp4`; the player URL is built from the video id |
| 4.2 | No autoplay, video not loaded until play is pressed, one player at a time | Verified | `learning-it` + `portal-qa-it` (25 videos in a subject, none preloaded; keyboard start) |
| 4.2 | Loading / error / unsupported states | Implemented | unit tests on the URL model; offline playback is not reachable in the test browser |
| 4.2 | Fullscreen, playback speed | Implemented | supplied by the provider's own player; the iframe allows fullscreen |
| 4.2 | Resume playback | Not Started | the position cannot be read from sandboxed provider iframes, so nothing claims it |
| 4.3 | PDF / image preview, download for PDF, PowerPoint and documents, external links | Partially Implemented | rendering verified with link-based files; **upload → signed URL in the browser not verified** (there is no Storage API locally; the Storage policies are verified in SQL) |
| 4.3 | Private files only through short-lived signed URLs, checked first | Verified | `learning-it` storage checks: other room, pending account and other teacher are all refused |
| 4.4 | Progress engine: not started / in progress / completed, first / last accessed, completed at, method = `student_marked`, one row per student × lesson × room | Verified | opening records "in progress"; play does not complete; only the RPC writes; direct inserts are refused |
| 4.4 | Progress never changes scores or submissions | Verified | checksum of scores and attendance is identical before and after every suite |
| 4.4 | Last playback position | Not Started | see 4.2 |
| 4.5 | Continue learning (subject, unit, lesson, cover, progress, last opened, button); hidden or unpublished lessons drop out; suggests a published lesson when there is no history | Verified | `learning-it` (shown, then gone after unpublish) |
| 4.6 | Library: search, subject / unit / type filters, latest or course order, grid / list, 24 per page; only published content of the student's own rooms | Verified | `learning-it`, `portal-qa-it` (400 materials, paged) |
| 4.7 | Learning history (opened, completed, last date, per-subject progress, not started, review button), kept apart from attendance | Verified | `learning-it` history; attendance checksum unchanged |
| 4.8 | Teacher analytics: eligible, started and completed counts; per unit, per lesson, per student; filters for room, unit, lesson, status and date range; CSV | Verified | `learning-it` (room order, rows, completed filter, CSV contains only the chosen room) |
| 4.8 | "Marked by the student" label; not treated as achievement | Verified | text checked in `learning-it` |
| 4.8 | XLSX export | Not Started | CSV only |
| 4.9 | Announcements: create, edit, pin, choose a room, publish, unpublish, archive; students see only their subject and room | Verified | `learning-it` (edit and pin, pinned first, unpublish hides it, edit does not notify again); RLS in `learning-it` and `portal-qa-it` |
| 4.10 | Notification centre reuses 0029 `notifications`; new lesson, new material and new announcement via migration 0044; one notice per day per unit, no duplicates; unread count, mark read, mark all, links, history | Verified (local) | `learning-it` notification checks; **0044 not on Production** |
| 4.10 | New assignment, due soon, score updated | Implemented (existing 0029) | whether 0029 is installed on Production is unknown; `docs/student-portal-v2/sql/0044_precheck.sql` reports it |
| 4.10 | Email / push | Not Started | out of scope for this round, as requested |
| 5.1 | Permission matrix (pending, approved, other room, owner teacher, other teacher, admin scope unchanged) | Verified | `portal-qa-it` API section (RLS) |
| 5.2 | IDOR, cross-room, cross-teacher, linking bypass, draft exposure, private storage, stored XSS, malicious URLs, unsafe iframe, upload rules, progress tampering, session handling | Verified | see §3 |
| 5.3 | Performance on school-sized data, no data from other students, paging, video lazy loading, per-user cache isolation | Verified, with known limits | see §4 |
| 5.4 | Responsive 360 / 390 / 768 / 1024 / 1440 / 1920, a11y names, labels, alt text, contrast, touch targets, keyboard focus | Verified | `portal-qa-it` |
| 5.5 | Empty / error states (no subjects, lessons, scores, attendance, work, announcements, materials; offline; database error; permission; session expired; not found) | Verified | `portal-qa-it` |
| 5.6 | Regression of the existing flows | Verified | see §5 |
| 5.7 | 18-step end-to-end | Verified, except step 5 | see §6 |

Out of scope and not built: missions, XP, levels, badges, achievements, leaderboards, games, rewards,
AI tutor, payments.

## 2. Implementation summary

- **Migration 0044 (`supabase/migrations/0044_learning_notifications.sql`)**
  - Adds only: three notification types, three entity types, and five `SECURITY DEFINER` triggers. Clients cannot execute them.
  - Recipients are approved, linked, active students of the rooms where the unit is live.
  - Dedupe keys `learning:<unit>:<day>`, `material:<lesson>:<day>` and `announcement:<id>` use the existing unique `(recipient, dedupe_key)`.
  - A trigger failure becomes a warning and never blocks the teacher's save.
- **Student portal**
  - Lesson player:
    - video facade (nothing loads before play);
    - document viewer;
    - progress labels;
    - previous/next;
    - related work.
  - Dashboard:
    - continue learning;
    - latest materials from units and the older materials, merged;
    - course announcements, pinned first, merged with teacher messages.
  - Library rebuilt on units.
  - Learning history page.
  - Notification types, icons and links.
- **Teacher Studio**
  - Analytics tab with filters and CSV.
  - Announcements editor: edit, pin, unpublish, archive.
- **Phase 5 fixes found by the new QA suite**
  - Text colour tokens raised to WCAG AA. The palette red `#DC5757` is 3.8:1 on white, so text uses `#C13F3F`.
  - A Thai 404 page. Unknown addresses used to jump to the teacher dashboard.
  - "Subject not found" state. It used to be a silent redirect.
  - Per-user 20-second sharing of the classroom, subject and course reads (`src/lib/session-share.ts`). It is cleared on sign-in and sign-out, so nothing is cached across accounts.
  - Analytics filter layout fixed: selects overlapped, and bars were invisible outside the portal.

## 3. Security test results (local stack: real Postgres + RLS, GoTrue, PostgREST)

| Check | Result |
|---|---|
| Pending account reads no students, units, attendance, submissions or announcements, and cannot record progress; the browser sends it to `/student/pending` for every portal URL and teacher URL | pass |
| Approved student reads only own student row, attendance, scores, progress and notifications; cannot update scores or attendance, insert attendance, write progress directly, create notifications, or make itself a teacher | pass |
| Other-room student: only units published to their room; a lesson by id or by URL, even with the other room's id in the address, shows nothing; cannot record progress on it | pass |
| Other teacher: cannot see, change, add to, copy, unpublish or announce on the owner's units; cannot read their files | pass |
| Owner teacher: reads progress of their own students, cannot rewrite it, cannot raise own role | pass |
| Drafts and archived content: not readable by id or URL; units cannot be hard-deleted (archive only) | pass |
| Storage: private bucket, 25 MB limit, no video / html / js / svg types; uploads only under `<own id>/<own subject>/`; students cannot upload | pass (SQL / API) |
| Stored XSS: markup in announcements and text blocks is shown as text; `javascript:` links are not made into links; no page errors | pass |
| URLs: the database refuses `http:`, `data:`, look-alike YouTube hosts and raw video files | pass |
| Cache and session: sign-out clears the session; the next account in the same browser sees none of the previous student's data; an expired session goes to sign-in | pass |
| Existing scores and attendance: byte-for-byte checksum identical after every suite | pass |
| `service_role` in the built bundle | not present |

## 4. Performance (one student, school-sized data)

The fixture has 3 rooms × 40 students, 8 subjects × 5 units × 5 lessons × 3 blocks (600 materials),
120 assignments, 2,400 attendance records and 300 notifications.

| Page | Measured |
|---|---|
| Dashboard | ~2.4–2.8 s to content on the local stack, 46 API requests, ~726 KB, largest response 601 rows (the student's own published materials), no other student's data |
| Library | 28 requests, ~565 KB, 24 cards per page |
| Lesson | no video loaded before play (25 videos in the subject) |
| Notifications | 300 rows read in pages (largest response 21) |

Known limits:
- The dashboard still repeats some GETs: classrooms ×6, subjects ×5, profiles ×3, and a few others ×2–3. They are small, but they could be merged later.
- The main bundle is 2.66 MB (715 KB gzip) and is not code-split. The same was true before this round.

## 5. Regression of existing flows

| Flow | How it was checked | Result |
|---|---|---|
| Student signup → link page | browser (`/student/signup`, phone size) | pass, role `student` |
| Not approved → no portal | browser | pass |
| Link request → teacher approves on `/teacher/students/requests` → student opens the dashboard | browser for the teacher and the student; request through the same RLS path as the link page | pass |
| Student and teacher password-reset pages | browser: Thai confirmation, no internal error text | pass (the email itself is not sent on the local stack) |
| Teacher login, classrooms, attendance, grades, assignments, submissions | `it.mjs` 71/71, `student-portal-it.mjs` 38/38, `learning-it.mjs` (scores and attendance tabs read the existing records) | pass |
| Approval UI | `ui-it.mjs` 9/9 | pass |
| Student QR | unit tests (`qr-submission-service.test.ts`) | pass, not checked in the browser this round |
| Password-reset logic | unit tests (`password-recovery.test.ts`) | pass |

## 6. 18-step end-to-end (`learning-it.mjs`, local stack, Chromium)

| Step | Result |
|---|---|
| 1 Teacher signs in · 2 chooses the subject · 3 unit · 4 lesson | pass |
| 5 Video + PDF | pass with a YouTube block and a **linked** PDF. Uploading a PDF file was not run, because there is no Storage API locally |
| 6 Draft · 7 preview (no progress, role unchanged) · 8 publish to the chosen room | pass |
| 9 Student signs in · 10 sees the subject · 11 opens the lesson · 12 opens its documents · 13 marks it completed | pass |
| 14 Back to the dashboard, "เรียนต่อ" | pass |
| 15 Teacher sees the progress | pass |
| 16 Teacher unpublishes · 17 the lesson is unavailable by URL, gone from continue learning and the library, progress kept | pass |
| 18 Another room's student cannot open it, by URL or id | pass |

## 7. Quality gate (this commit)

| Gate | Result |
|---|---|
| `tsc -b` | pass |
| `vitest run` | 3,792 passed / 58 skipped (233 files) |
| `oxlint` | 0 errors, 108 warnings, the same count as before this round (existing kinds) |
| `vite build` | pass |
| `learning-it.mjs` | 104/104 |
| `portal-qa-it.mjs` | 87/87 |
| `student-portal-it.mjs` | 38/38 |
| `it.mjs` | 71/71 |
| `ui-it.mjs` | 9/9 |
| CI | see the report for the pushed commit |

These checks ran on a local stack, not on staging. Anything that needs the real Production
database or Storage is still unconfirmed:
- Storage upload;
- whether 0029 is installed;
- real YouTube playback.

## 8. Release blockers / before release

1. **0044:** the owner approves it, then runs `docs/student-portal-v2/sql/0044_precheck.sql` → the migration → `0044_postcheck.sql`. The web build works without 0044: the learning notices simply do not appear.
2. **After the web deploy:** upload one real PDF in the Studio and open it as a student. This path is not verified anywhere yet.
3. **Deploy approval:** fast-forward Production from `5318163`.
