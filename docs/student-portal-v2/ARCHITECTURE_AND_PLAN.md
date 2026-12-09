# Student Learning Portal V2 — Audit, Architecture and Implementation Plan

Branch: `feature/student-portal-v2` (from `3f5f3a2`, the commit running in Production).
Everything below was read from this repository's code and migrations; nothing is assumed.

## 1. Audit (Phase 0)

### Stack
React 19 + Vite + TypeScript, Tailwind v4 tokens in `src/index.css`, shadcn-style components in
`src/components/ui`, `lucide-react` icons, Supabase (Auth, PostgREST + RLS, Storage, Edge Functions),
Vitest (unit), Playwright (browser), a local Supabase-shaped stack for integration tests
(`scripts/hermes-local-stack`, real GoTrue + PostgREST + RLS on PostgreSQL 16 with every migration).

### Student authentication and linking (kept unchanged)
| Piece | Where |
|---|---|
| Sign-up / sign-in (email + password, same Supabase Auth as teachers) | `src/pages/student/signup-page.tsx`, `login-page.tsx` (signs a non-student account straight out) |
| Password recovery | `student/forgot-password`, `student/reset-password` |
| Link request: student code → classroom → confirm → pending request | `link-account-page.tsx`, `student-link-service.ts`, migrations 0008–0010 |
| Teacher approval (the only way `students.linked_profile_id` is set) | `/teacher/students/requests`, RPCs `approve_/reject_student_link_request` |
| Portal gate | `StudentProtectedRoute` (session) + `StudentLayout` (`getMyStudentProfile()` must return the linked row, else → `/student/pending`) |
| Teacher area refuses student accounts | `ProtectedRoute` redirects `role = 'student'` |

### What a linked student can read (RLS, migrations 0011/0014/0012/0013/0015/0016)
`students` (own row), `classroom_students` (own), `classrooms`, `subject_classrooms`, `subjects`
(via membership), `assignments` (via membership), `assignment_submissions` (own; insert/update own
submission files only), `attendance_sessions` (via membership), `attendance_records` (own),
`lessons` + `lesson_resources` (published, via membership), lesson/assignment files (signed URLs),
`teacher_student_notifications` (own), `profiles` of teachers of their classrooms, own calendar
entries and avatar.

**Not readable by students:** the SGS score workspace (`sgs_score_columns`, `sgs_scores`, 0023/0025 —
teacher-only policies). Midterm/final scores and weighting set there therefore cannot be shown to
students without a new, reviewed read policy (a migration — Phase 3, needs approval).

### Existing data the portal reuses (single source of truth)
- Classes: `classrooms` (has `academic_year`, `semester`, `grade_level`, `section`), `subjects` (has
  `subject_code`, `teacher_id`, `academic_year`, `semester`), `subject_classrooms`.
- Work and scores: `assignments` (`max_score`, `due_date`, `is_archived`), `assignment_submissions`
  (`status` not_submitted/submitted/late/missing/excused, `score` nullable, `reviewed_at`).
- Attendance: `attendance_sessions` + `attendance_records` (`present`/`late`/`leave`/`absent`).
  The system's rate everywhere (teacher reports, analytics, student pages) is
  `present ÷ recorded sessions × 100`; a session that was never recorded has no record and is never
  counted as absent.
- Content: `lessons` (per subject + classroom, `sort_order`, `is_published`, `is_archived`) and
  `lesson_resources` (`slide`/`video`/`document`/`link`, HTTPS-only URLs, videos never uploaded).
- Messages: `teacher_student_notifications`.

### Risks found
- Subject teacher name: students may read `profiles` of their **classroom** teachers only; a subject
  taught by a different teacher than the classroom's shows no name until a policy is added (Phase 3).
- `lessons` have no "unit" level, cover image, or objectives; progress is not stored anywhere yet.
- Grades: the existing student formula counts every assignment's `max_score` in the total, graded or
  not (same as the teacher's `computeGradeRows`). V2 keeps it and labels it, and adds a separate
  "from graded work only" figure — it never invents weights or grades.

## 2. Architecture decisions

- **No second copy of classes, scores or attendance.** Every portal screen reads the tables above.
- **Units sit beside `lessons`** (changed in Phase 3, see `PHASE_2_3.md` §2): 0015 lessons belong to one
  classroom, so content is written once per subject in new tables and published to rooms; the 0015
  lessons are untouched and still shown.
- **Progress** (shipped in Phase 3) is `student_learning_progress`, keyed by student + lesson + classroom
  and written only through the `mark_learning_lesson` RPC; videos use manual "เรียนจบแล้ว", never "watched" from a page view.
- **Announcements** (shipped in Phase 3) per subject (all rooms or one room), readable via the same membership helpers as lessons.
- **Student theme** is a scoped token set (`.student-portal` in `src/index.css`) over the existing
  design system — same components, the requested palette, light and dark.

## 3. Phases and status

| Phase | Scope | Status |
|---|---|---|
| 0 | Audit, plan, risks | done (this file) |
| 1 | Layout, 8-item navigation (sidebar + mobile bottom bar), dashboard, my work, grades, attendance, notifications, profile — real data, no migration | done — local stack + browser: `scripts/hermes-local-stack/student-portal-it.mjs` 38/38 |
| 2 | My Classrooms, course cards, course detail with 6 tabs (overview, lessons, work, scores, attendance, announcements) | done — see `PHASE_2_3.md` |
| 3 | Migration 0043 (units, lessons, blocks, per-room publishing, progress, announcements, private bucket) + teacher Content Studio + student lesson player | done — `learning-it.mjs`; web deployed (`5318163`), **0043 applied on Production by the owner** |
| 4 | Lesson player (video only loads on play), document viewer, progress engine, continue learning, library on units, learning history, teacher analytics + CSV, announcements (edit/pin/unpublish), notification centre via migration 0044 | done locally — see `PHASE_4_5.md`; **0044 applied on Production by the owner; web not deployed yet** |
| 5 | QA: permission matrix, security, performance on school-sized data, responsive (6 widths), accessibility, empty/error states, regression, 18-step E2E | done locally — `portal-qa-it.mjs` 87/87, `learning-it.mjs` 104/104; see `PHASE_4_5.md` and `RELEASE_READINESS.md` |

Out of scope (as requested): missions, XP, badges, leaderboards, games, rewards, AI tutor, payments.

## 4. Phase 1 — what shipped

- **Navigation:** `student-nav-items.ts` (8 items; 4 on the phone bar, 4 under "เพิ่มเติม"),
  `student-sidebar.tsx` (desktop sidebar + phone bottom bar), `student-layout.tsx` (shell, skip link).
- **One notification feed** (`StudentFeedProvider` in `notification-bells.tsx`): account/work/grade
  notifications (0029) + teacher messages (0012) held once, so the bell, the menu badge and the
  การแจ้งเตือน page always show the same items and count.
- **Pages:** dashboard, งานของฉัน (`/student/assignments`), ผลการเรียน, การเข้าเรียน, คลังการเรียนรู้
  (published lesson materials that already exist), การแจ้งเตือน, โปรไฟล์.
- **Numbers** (`features/student-portal-v2/derive.ts`): score = existing formula (sum of scores ÷ full
  marks of every assignment), plus "from marked work" shown separately; 0 is a score, turned-in but
  not marked is "รอตรวจ", excused is excused. Attendance = present ÷ recorded sessions; unrecorded
  sessions are never counted as absent.
- **Not shown yet:** midterm/final/weights (SGS tables are teacher-only by RLS — needs a read policy,
  Phase 3, with approval); continue learning (needs the progress table, Phase 4); subject teacher name
  when that teacher is not the classroom teacher (profiles RLS).
- **Database:** no migration, no policy change.
