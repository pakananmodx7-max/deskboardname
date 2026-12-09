# Student Learning Portal V2 — Phase 2 (Digital Classroom) and Phase 3 (Content Studio)

Status: built and tested on the local stack. **Migration 0043 is NOT applied to Production** and the
web build is **not deployed**. Both need the owner's approval (section 8).

## 1. What was built

### Phase 2 — student (no migration needed for the classroom data itself)
| Route | Page |
|---|---|
| `/student/subjects` | ห้องเรียนของฉัน — every subject of the student's classroom(s), found from `classroom_students` × `subject_classrooms` × `subjects` (no class code). Search, term filter, current / past / all. |
| `/student/subjects/:subjectId?classroom=&tab=` | Course detail — header (designed default cover, code, teacher, room, term, score, attendance, lessons completed, progress bar) and 6 tabs: ภาพรวม, บทเรียน, งาน, คะแนน, การเข้าเรียน, ประกาศ |
| `/student/subjects/:subjectId/lessons/:lessonId?classroom=` | Lesson player — content, outline (sidebar on desktop, folding list on the phone), previous / next, "ทำเครื่องหมายว่าเรียนจบแล้ว" |

Course card: cover, name, code, teacher, grade/room, units, lessons, progress, current score,
attendance rate, work not turned in, "เข้าสู่ห้องเรียน". Numbers come from the existing tables with
the Phase 1 rules (`features/student-portal-v2/derive.ts`, `courses.ts`): score = existing formula;
attendance = present ÷ recorded sessions (an unrecorded session is never "absent"); 0 points ≠ not
marked. Nothing about scores or attendance is stored again.

The บทเรียน tab shows units published to the student's room as an accordion (unit → lessons → number
of materials, progress and ยังไม่เริ่ม / กำลังเรียน / เรียนจบแล้ว). The lessons created earlier in the
0015 system stay visible under "บทเรียนจากระบบเดิม". With nothing published the tab says
"คุณครูยังไม่ได้เผยแพร่บทเรียนในรายวิชานี้". No sample content is created anywhere.

If 0043 is not installed, every page still works: units, progress and announcements show their empty
state and the rest (cards, work, scores, attendance, 0015 lessons) is unchanged.

### Phase 3 — teacher
`/teacher/subjects/:subjectId/content` — "จัดการเนื้อหาการเรียนรู้", opened from a button on the
existing subject pages (no separate teacher dashboard).

- **Left:** units and their lessons, add unit / add lesson, reorder by dragging or with ขึ้น/ลง
  buttons (keyboard-usable), archived items with "นำกลับมา".
- **Centre:** unit editor (title, description, objectives, cover image) or lesson editor (title,
  description, content blocks). Blocks: ข้อความประกอบ, คลิป YouTube, ลิงก์วิดีโอ (Google Drive /
  Vimeo), PDF, รูปภาพ, สไลด์นำเสนอ, เอกสารดาวน์โหลด, ลิงก์ภายนอก, งานจากระบบเดิม — any number, any
  order. "อัปโหลดวิดีโอ" is shown disabled (feature flag `VIDEO_UPLOADS_ENABLED = false`).
- **Right:** status, target classrooms (only rooms linked to the subject) with an optional start date
  per room, last update, "ดูตัวอย่างในมุมมองนักเรียน", บันทึก, เผยแพร่ / อัปเดตการเผยแพร่,
  ยกเลิกเผยแพร่, ซ่อน, ทำสำเนา, คัดลอกไปยังรายวิชาอื่น / หน่วยอื่น, เก็บถาวร (with the number of
  lessons and student-progress rows affected).
- **Tabs:** เนื้อหา, ประกาศ (to all rooms or one room), ความก้าวหน้า (per room: opened / completed).
- Tablet and phone: the three columns stack.

Preview renders the student lesson view inside a dialog from the teacher's own data: no student
account, no progress row, no role change (verified in the end-to-end test).

## 2. Data model (migration `supabase/migrations/0043_learning_content.sql`)

```mermaid
erDiagram
  subjects ||--o{ learning_units : "has"
  learning_units ||--o{ learning_lessons : "has"
  learning_lessons ||--o{ learning_blocks : "has"
  learning_units ||--o{ learning_unit_classrooms : "published to"
  classrooms ||--o{ learning_unit_classrooms : "receives"
  students ||--o{ student_learning_progress : "records"
  learning_lessons ||--o{ student_learning_progress : "tracked"
  classrooms ||--o{ student_learning_progress : "context"
  assignments ||--o{ learning_blocks : "linked by (kind=assignment)"
  subjects ||--o{ course_announcements : "has"
  classrooms |o--o{ course_announcements : "optional room"
  learning_units {
    uuid id PK
    uuid subject_id FK
    text title
    text description
    text_array objectives
    text cover_path
    int sort_order
    text status "draft|published|hidden|archived"
    timestamptz published_at
    uuid copied_from
  }
  learning_lessons {
    uuid id PK
    uuid unit_id FK
    uuid subject_id FK "set by trigger"
    text title
    text summary
    int sort_order
    text status
  }
  learning_blocks {
    uuid id PK
    uuid lesson_id FK
    text kind
    text title
    text body "plain text, max 20000"
    text url "https only"
    text file_path "learning-files bucket"
    uuid assignment_id FK
    int sort_order
  }
  learning_unit_classrooms {
    uuid unit_id FK
    uuid classroom_id FK
    timestamptz available_from
  }
  student_learning_progress {
    uuid student_id FK
    uuid lesson_id FK
    uuid classroom_id FK
    text status "in_progress|completed"
    timestamptz completed_at
  }
  course_announcements {
    uuid id PK
    uuid subject_id FK
    uuid classroom_id FK "null = all rooms"
    text status "draft|published|archived"
    bool pinned
  }
```

Why this shape (it differs from the Phase 0 sketch, which put `unit_id` on the 0015 `lessons`):
0015 lessons belong to one subject **and one classroom**, so reusing them would mean copying content
per room — exactly what 3.6 forbids. Content is therefore written once per **subject** and published
to rooms through `learning_unit_classrooms` (with a per-room start date). 0015 is left untouched and
shown alongside.

Constraints: FKs everywhere (`on delete cascade` from parent content, `set null` for `assignment_id`
and authors); unique `(unit_id, classroom_id)` and `(student_id, lesson_id, classroom_id)`; length
and count checks on every text field; a per-kind shape check on blocks (a YouTube block must be a
YouTube host, a video link must be Drive/Vimeo, every URL `https://`, files ≤ 25 MiB); indexes on every
FK used for reads; `created_at` / `updated_at` with the existing `set_updated_at()` trigger.

**Progress is kept per (student, lesson, classroom)** — the enrolment context — and copying creates
new lessons, so copying or editing never touches existing progress. Units and lessons cannot be
deleted (no delete grant/policy), only archived.

## 3. RLS policies (summary)

| Table | Teacher (owner of the subject) | Student (approved, via `my_student_id()`) | Others |
|---|---|---|---|
| learning_units | select / insert / update | select when `published` **and** published to one of their rooms **and** `available_from` passed | nothing |
| learning_lessons | select / insert / update | select when `published` and its unit is readable | nothing |
| learning_blocks | select / insert / update / delete; file must be in the owner's folder, assignment in the same subject | select when the lesson is readable | nothing |
| learning_unit_classrooms | all, only for rooms linked to the subject | — | nothing |
| student_learning_progress | select for their subjects | select own; **write only through `mark_learning_lesson()`** | nothing |
| course_announcements | select / insert / update | select `published`, of a subject in their room, for all rooms or their room | nothing |

`anon` has no grants; `delete` is revoked on units/lessons/announcements and every direct write is
revoked on progress. RPCs (`security definer`, fixed `search_path`): `mark_learning_lesson`
(open / complete / reset; checks the lesson is readable to this student in this room; server
timestamps), `copy_learning_lesson`, `copy_learning_unit` (copies are drafts, published nowhere; an
assignment link survives only within the same subject).

## 4. Storage

Bucket `learning-files`: **private**, 25 MiB, PDF / PowerPoint / Word / Excel / JPEG / PNG / WebP —
no video type. Path `<teacher_id>/<subject_id>/<random>.<ext>`.

| Policy | Rule |
|---|---|
| learning_files_insert_teacher | own folder, and `teaches_subject(<subject_id>)` |
| learning_files_select/update/delete_teacher | own folder |
| learning_files_select_student | `student_can_read_learning_file(name)`: some readable block (or a readable unit's cover) points at this object |

The browser checks extension **and** MIME type together and the size before upload; the bucket
enforces size and MIME again. Students receive 5-minute signed URLs.

## 5. Untrusted content

- Text blocks are stored as plain text and rendered as React text (a small `##` / `-` convention for
  headings and bullets) — no HTML is ever injected (`<script>` shows as text; tested).
- Video players are built only from a parsed ID: `youtube-nocookie.com/embed/<id>`,
  `drive.google.com/file/d/<id>/preview`, `player.vimeo.com/video/<id>`; the iframe is sandboxed and
  sends no referrer. A link the app cannot parse is never embedded.
- External links: `https://` only, `rel="noopener noreferrer"`.

## 6. Tests

| Test | Result |
|---|---|
| `scripts/hermes-local-stack/learning-it.mjs` (real Auth, PostgREST, RLS, all migrations, Chromium desktop + iPhone 13 + iPad Mini) | 69 / 69 |
| `scripts/hermes-local-stack/student-portal-it.mjs` (Phase 1 regression) | 38 / 38 |
| Unit tests (`npx vitest run`) | all pass |
| `npx tsc -b`, `npm run build`, `npx oxlint src` | pass (lint: warnings of the kind the code base already has, no errors) |
| 0043 applied twice on the same database | second run succeeds, data kept |

The local stack has **no Storage API**, so uploading a file from the browser was not exercised; the
storage policies were tested in SQL as each user (`storage.objects` with RLS). The PDF in the browser
test is a Drive link. YouTube does not load in the offline test browser (the player area is black);
the test checks the iframe's address instead.

## 7. Known limitations

- `subjects` has no cover column: every course uses the designed default cover (a unit can have its
  own cover image).
- Midterm / final scores and weights are still not shown: the SGS tables are teacher-only by RLS.
- Subject teacher's name: shown only when students may read that profile (0012: their classroom
  teachers).
- Announcements are per subject (all rooms or one room); no attachments.
- Learning Library (`/student/library`) still lists only 0015 materials — it moves onto units in
  Phase 4.
- Uploaded video is off until storage/bandwidth cost is decided (see the Supabase / R2 note).

## 8. Install and rollback (owner, after approval)

1. Back up: Supabase → Database → Backups (or `pg_dump` of `public` + `storage.buckets`).
2. Run `0043_learning_content.sql` once in the SQL editor. It is one transaction; it only adds.
3. Check: `select count(*) from pg_policies where policyname like 'learning%' or tablename in
   ('student_learning_progress','course_announcements');` → 28. Bucket `learning-files` exists and is
   private.
4. Deploy the web build.

The web build works with or without 0043, so the order 2 → 4 can also be 4 → 2.

**Rollback:** redeploy the previous web build. The tables can stay (nothing reads them). Removing
them entirely is a manual, destructive step — export first, then drop the 6 tables, the 12 functions
and the 5 storage policies, and empty and delete the bucket. Never needed for a web rollback.
