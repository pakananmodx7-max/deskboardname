# Student Learning Portal V2 — Release Readiness (Phases 0–5)

Status at the time of writing:

| Item | State |
|---|---|
| Web build up to Phase 3 (`5318163`) | **Deployed** to Production (owner approved) |
| Migration 0043 (learning content) | **Applied** on Production by the owner |
| Phase 4 + 5 web build (this branch, `feature/student-portal-v2`) | Built and tested locally — **not deployed** |
| Migration 0044 (learning notifications) | **Applied** on Production by the owner (pre-check all true; post-check 5 triggers, 7 functions, new and old types allowed) |

Migrations 0043 and 0044 were run on Production by the owner. Every other Production step below
needs the owner's approval first.

---

## 1. Architecture overview

```
Browser (React 19 + Vite, Vercel)                     Supabase (one project)
────────────────────────────────────                  ─────────────────────────────────────────
Student portal  /student/*  ─── anon key + user JWT ──▶ PostgREST ── RLS ──▶ public.* tables
Teacher pages   /teacher/*                              Auth (GoTrue)
Content Studio  /teacher/subjects/:id/content           Storage: bucket learning-files (private)
                                                         Triggers (SECURITY DEFINER) → notifications
```

- **No new server.** All reads and writes go through PostgREST with the signed-in user's JWT; RLS
  decides every row. No `service_role` key exists in the web build (checked: `grep` of `dist/`).
- **Single source of truth.** Classrooms, subjects, enrolment, assignments, submissions, scores,
  attendance and notifications are the existing tables. The portal only reads them. The new tables
  (0043) hold only what did not exist: learning units/lessons/blocks, per-room publishing, the
  student's own learning progress and course announcements.
- **Writes a student can make:** their own learning progress, only through the RPC
  `mark_learning_lesson()` (open / complete / reset), and marking their own notifications read.
  Nothing else.
- **Pending accounts** (no approved link) have no `my_student_id()`, so every student policy returns
  nothing, and the router sends them to `/student/pending` or `/student/link-account`.

### Code map

| Area | Files |
|---|---|
| Student layout + navigation (sidebar ≥ 1024 px, bottom bar + "เพิ่มเติม" below) | `src/layouts/student-layout.tsx`, `src/components/layout/student-sidebar.tsx`, `student-nav-items.ts` |
| Portal UI kit (cards, progress, empty/error/skeleton) and number rules | `src/features/student-portal-v2/{ui.tsx,derive.ts,courses.ts,course-cover.tsx,use-load.ts}` |
| Learning model, URL rules, players, outline | `src/features/learning/{model.ts,lesson-content.tsx,lesson-player.tsx,curriculum.tsx}` |
| Continue / library / history views | `src/features/learning/overview.ts` |
| Teacher analytics | `src/features/learning/analytics.ts`, `studio/progress-panel.tsx` |
| Services (all RLS-bound) | `src/services/{learning-content-service.ts,student-learning-service.ts,student-portal-service.ts}` |
| Per-user request sharing (no storage, cleared on sign-in/out) | `src/lib/session-share.ts` |
| Pages | `src/pages/student/**`, `src/pages/teacher/subjects/learning-studio-page.tsx`, `src/pages/not-found/not-found-page.tsx` |

### Routes

| Route | Page | Phase |
|---|---|---|
| `/student/dashboard` | หน้าหลัก | 1, 4 |
| `/student/subjects` | ห้องเรียนของฉัน | 2 |
| `/student/subjects/:subjectId?classroom=&tab=` | รายวิชา (6 แท็บ) | 2 |
| `/student/subjects/:subjectId/lessons/:lessonId?classroom=` | Lesson player | 3, 4 |
| `/student/library` | คลังการเรียนรู้ | 4 |
| `/student/learning-history` | ประวัติการเรียนรู้ | 4 (new) |
| `/student/assignments`, `/student/grades`, `/student/attendance`, `/student/notifications`, `/student/profile` | existing pages, restyled | 1 |
| `/teacher/subjects/:subjectId/content` | จัดการเนื้อหาการเรียนรู้ (เนื้อหา · ประกาศ · ความก้าวหน้าของนักเรียน) | 3, 4 |
| `*` | 404 "ไม่พบหน้าที่ต้องการ" (before: silently sent to `/teacher/dashboard`) | 5 (new) |

---

## 2. Database schema

### ER diagram (0043 + how 0044 hooks in)

```mermaid
erDiagram
  subjects ||--o{ learning_units : has
  learning_units ||--o{ learning_lessons : has
  learning_lessons ||--o{ learning_blocks : has
  learning_units ||--o{ learning_unit_classrooms : "published to"
  classrooms ||--o{ learning_unit_classrooms : receives
  subjects ||--o{ subject_classrooms : "taught in (existing)"
  classrooms ||--o{ classroom_students : "existing"
  students ||--o{ classroom_students : "existing"
  students ||--o{ student_learning_progress : records
  learning_lessons ||--o{ student_learning_progress : tracked
  classrooms ||--o{ student_learning_progress : context
  assignments ||--o{ learning_blocks : "linked (kind=assignment)"
  subjects ||--o{ course_announcements : has
  classrooms |o--o{ course_announcements : "optional room"
  profiles ||--o{ notifications : "recipient (existing 0029)"
  learning_units ||..o{ notifications : "0044 trigger: lesson_published"
  learning_blocks ||..o{ notifications : "0044 trigger: material_added"
  course_announcements ||..o{ notifications : "0044 trigger: announcement_published"
```

Full column list, constraints and the reasons for this shape: `PHASE_2_3.md` §2. 0044 adds **no
table and no column**.

### Learning progress (4.4) — what is stored and what is not

| Field asked for | Where |
|---|---|
| Student / enrolment / course / lesson reference | `student_id`, `classroom_id` (the enrolment context), `lesson_id` (→ subject) |
| First accessed | `first_opened_at` |
| Last accessed | `last_opened_at` |
| Completed at | `completed_at` |
| Completion method | always the student's own mark — the RPC is the only writer, so the method is implied and shown as "นักเรียนทำเครื่องหมายเอง" everywhere |
| Last playback position | **not stored** — the embedded players (YouTube/Drive/Vimeo) are sandboxed iframes; the app cannot read their position without loading the providers' JS APIs, so it does not pretend to |

Opening a lesson records `in_progress`; only the button "ทำเครื่องหมายว่าเรียนจบแล้ว" records
`completed`. Pressing play records nothing. Progress never touches scores, submissions or attendance
(checksum-tested).

---

## 3. Migration order

| # | File | On Production | Notes |
|---|---|---|---|
| … | `0001` – `0042` | as before | unchanged by this project |
| 0043 | `0043_learning_content.sql` | **applied** | 6 tables, 12 functions, 28 policies, bucket `learning-files` |
| 0044 | `0044_learning_notifications.sql` | **applied** (owner) | needs 0029 + 0043; adds 3 notification types and 5 triggers |

0044 checks its prerequisites itself and stops with a clear message if 0029 or 0043 is missing.

### Migration audit (all files)

Searched every file in `supabase/migrations/` for `drop table`, `truncate`, `drop column`,
`alter column … type`, `drop schema` and `delete from`:

- No migration drops a table or column, truncates, or changes a column type.
- `delete from` appears only **inside functions** that a user calls on purpose and that check
  ownership (0022 delete a subject with its attendance, 0032 delete an archived classroom, 0034 delete
  a draft document, 0035 delete a staff row, 0038 clean expired agent sessions). Running a migration
  never deletes data.
- 0043 and 0044 only add. Their `drop … if exists` lines drop **their own** triggers/policies/
  constraints so that a re-run recreates them. 0044 replaces the two `notifications` CHECK
  constraints with supersets (every existing value is still allowed; no row is touched).

---

## 4. Environment variables

No new variable. The portal uses the existing ones:

| Variable | Needed | Note |
|---|---|---|
| `VITE_SUPABASE_URL` | yes | public |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | yes | the anon/publishable key only — never `service_role` |
| others in `.env.example` | unchanged | not used by the portal |

Feature flag in code: `VIDEO_UPLOADS_ENABLED = false` (`src/features/learning/model.ts`). Uploaded
video stays off until storage and bandwidth cost is decided; YouTube / Drive / Vimeo links are used.

---

## 5. Storage setup

Created by 0043 (already on Production): bucket **`learning-files`**, private, 25 MiB per file, MIME
allow-list PDF / PowerPoint / Word / Excel / JPEG / PNG / WebP (no video, HTML, JS or SVG). Path
`<teacher_id>/<subject_id>/<random>.<ext>`. Students get 5-minute signed URLs only for files a
readable block (or unit cover) points at. Policies: `PHASE_2_3.md` §4.

Still to confirm on Production (the local stack has no Storage API): one real PDF upload in the
Studio and opening it as a student.

---

## 6. RLS policy documentation

- Learning tables and storage: `PHASE_2_3.md` §3–4 (28 + 5 policies).
- 0044 adds **no policy**. Notifications keep 0029's rules: a user reads and marks read only their own
  rows; nobody can insert from the client (tested: a student's insert is refused). The new rows are
  created only by the 0044 trigger functions (`SECURITY DEFINER`, fixed `search_path`, `EXECUTE`
  revoked from `public`, `anon`, `authenticated`). Recipients are derived from
  `learning_unit_classrooms` / `subject_classrooms` × `classroom_students` × `students`
  (`status = 'active'`, `linked_profile_id` set — i.e. approved accounts only).

### Permission matrix (tested — `portal-qa-it.mjs`, `learning-it.mjs`)

| Action | Pending account | Approved student | Student of another room | Owner teacher | Other teacher |
|---|---|---|---|---|---|
| Open portal pages | → pending/link page | yes | yes (own data) | n/a | n/a |
| Read students / scores / attendance | nothing | own rows only | own rows only | own classes | own classes |
| Change scores / attendance | no | no | no | existing teacher pages | no |
| Read published units of a room | nothing | own rooms | own rooms | all of own subjects | nothing |
| Read draft / hidden / archived content | no | no (by id and URL too) | no | yes | no |
| Record learning progress | no | own, via RPC, readable lessons only | no (other room's lesson refused) | no direct write | no |
| Read learning progress | no | own only | own only | students of own subjects | nothing |
| Create / publish content, announcements | no | no | no | own subjects, rooms linked to the subject | no |
| Read private files | no | files of readable lessons | no | own folder | no |
| Create notifications | no | no | no | no (triggers only) | no |
| Raise own role | no | no | no | no | no |

Admin: the portal adds no admin rule; admin keeps exactly the scope of the existing policies.

---

## 7. Deployment checklist (owner)

Order: **web first is safe** (every page works without 0044: the three new notification types simply
never appear). Recommended:

1. [ ] Back up (section 8).
2. [ ] Run `docs/student-portal-v2/sql/0044_precheck.sql` in the SQL editor → every `ok` = true.
       If "notifications table (0029)" is false, 0029 was never applied: stop and report — 0044
       must not be run, and the existing notification bell is not working on Production either.
3. [ ] Run `supabase/migrations/0044_learning_notifications.sql` once (one transaction).
4. [ ] Run `docs/student-portal-v2/sql/0044_postcheck.sql` → triggers 5, functions 7,
       new_types_allowed t, old_types_kept t, learning_notices_so_far 0.
5. [ ] Deploy the web build (fast-forward the Production branch to the tested commit).
6. [ ] Smoke test with real accounts (section 9).

## 8. Backup plan

- Supabase → Database → Backups: confirm a backup from today exists (daily backups on paid plans),
  or take `pg_dump --schema=public --data-only -t public.notifications` before step 3 (0044 touches
  only that table's two CHECK constraints).
- Vercel keeps every previous deployment; nothing to back up on the web side.

## 9. Smoke test after deployment

1. Teacher: subject → "จัดการเนื้อหาการเรียนรู้" → add a unit and a lesson → add a YouTube clip and
   **upload one PDF** → ดูตัวอย่างในมุมมองนักเรียน → choose the room → เผยแพร่.
2. Student (approved): bell shows "มีบทเรียนใหม่" (only after 0044) → open it → the lesson opens →
   press play → open the PDF → "ทำเครื่องหมายว่าเรียนจบแล้ว".
3. Student: หน้าหลัก "เรียนต่อจากครั้งล่าสุด", คลังการเรียนรู้, ประวัติการเรียนรู้ show the lesson.
4. Teacher: แท็บ "ความก้าวหน้าของนักเรียน" shows the student; ส่งออก CSV.
5. Teacher: ยกเลิกเผยแพร่ → the student's link shows "ไม่พร้อมให้เรียน".
6. Compare one student's score and attendance with the teacher's pages (must be identical).

## 10. Rollback plan

| What | How | Data impact |
|---|---|---|
| Web build | Vercel → redeploy the previous Production deployment (`5318163`) | none |
| 0044 | Drop the 5 triggers and 7 functions it created (names in the post-check). The CHECK constraints can stay as they are (supersets). Notification rows already created can stay or be deleted by type. | none on scores, attendance, content |
| 0043 | Not needed for a web rollback; see `PHASE_2_3.md` §8 (destructive, export first) | — |

---

## 11. Known issues and limits

- **Not verified on Production:** file upload to Storage from the browser (no Storage API locally);
  real YouTube playback (the test browser is offline — the player address is checked instead).
- **Last playback position / resume** is not implemented (cannot be read from sandboxed provider
  iframes); completion is the student's own mark and is labelled so everywhere.
- **Playback speed / fullscreen:** provided by the YouTube / Vimeo / Drive player itself; the app
  allows fullscreen on the iframe.
- **Notifications for a room with a future start date** (`available_from`) are not sent when the date
  arrives — only at publish time for rooms already live.
- **"งานใกล้ครบกำหนด" / "คะแนนได้รับการอัปเดต" / "มีงานใหม่"** come from the existing 0029 triggers;
  0029 is installed on Production (confirmed by the owner's 0044 pre-check).
- **Midterm/final scores and weights** are still not shown to students: the SGS tables are
  teacher-only by RLS (unchanged on purpose).
- **Subject teacher's name** shows only when the student may read that profile (their classroom
  teachers).
- **Course cover:** `subjects` has no cover column; a designed default cover is used.
- **Dashboard load** with school-sized data: ~46 API requests, ~730 KB, largest response ~600 rows (the
  student's own published materials). Some lists are still read by more than one widget; reads of
  classrooms/subjects/courses are now shared per user for 20 s.
- Teacher analytics CSV is the only export (no XLSX).
- Colours: the palette's error red `#DC5757` is 3.8:1 on white, so text and badges in the portal use
  `#C13F3F` (5.2:1); bars and icons keep the palette colour.
