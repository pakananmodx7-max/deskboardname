# Learning Media Center (Phase 10)

Teachers collect educational games, web apps, simulations, virtual museums and other external
learning resources, and publish them to students — by URL, without a code change per item.

| Item | State |
|---|---|
| Web build (`feature/learning-media-center`) | Built and tested locally — **not deployed** |
| Migration `0045_learning_media_center.sql` | **Applied** on Production by the owner (2026-12-10, owner reported the pre-check, install and post-check passed) |
| `vercel.json` security headers | Tested against the production build served with these headers — **not yet live on Vercel** |

Every Production step needs the owner's approval first.

---

## 1. Routes and menus

| Who | Route | Page |
|---|---|---|
| Student | `/student/media` | Gallery: hero with search, featured item, recently opened, recommended (featured), newest, all; category chips, subject filter |
| Student | `/student/media/:mediaId` | Media page: stage (embed or new tab), how to use, objectives, related units, related media |
| Teacher | `/teacher/media` | Own items: "+ เพิ่มสื่อการเรียนรู้", search (title, description, subject), type and subject filters, status filter, order (drag or up/down buttons, only with no filter), publish / hide / archive (asks first) / restore, per-room statistics |
| Teacher | `/teacher/media/new`, `/teacher/media/:mediaId` | Editor: URL, display mode, category, texts, cover, audience, rooms, subjects, units; save draft / preview / publish / hide / archive |
| Teacher | `/teacher/media/:mediaId/preview` | The student page as the student will see it; records nothing |

Menus: student "สื่อการเรียนรู้" (sidebar; under "เพิ่มเติม" on phones), teacher "จัดการสื่อการเรียนรู้"
as a top-level sidebar entry (gamepad icon), right after the ระบบจัดการชั้นเรียน group; on phones it is
in the "เปิดเมนู" drawer.

### Release blocker "no teacher page to add media" (2026-12-10)

Reported from real use: teachers had no page or menu to add games or websites.

- **Root cause:** Production runs `d03ca5d`, which predates the whole Learning Media Center. The teacher
  pages were built on `feature/learning-media-center` (`c8143ab`) but that deploy was held, pending the
  read-only check of migration 0045. The live bundle has no "จัดการสื่อการเรียนรู้" and no `teacher/media`.
  No feature flag or role guard hid it; the page only hides the add button while 0045 is missing.
- **Also fixed on the branch:** the entry sat inside the ระบบจัดการชั้นเรียน group, so it disappeared
  whenever the group was closed (on any other section). It is now a top-level entry. The list page gained
  search, type and subject filters, an archive button with confirmation, and a clearly labelled
  "+ เพิ่มสื่อการเรียนรู้" button.
- **Still required:** the deploy, which makes all of this reach Production.

## 2. Data model (migration 0045)

```
profiles (owner) ─< learning_media ─< learning_media_subjects   >── subjects        related subjects
                                   ├─< learning_media_units      >── learning_units  related units (0043)
                                   ├─< learning_media_classrooms >── classrooms      target rooms
                                   └─< learning_media_views      >── students        who opened it, how often
learning_media_embed_hosts          the sites that may be shown inside an iframe (admin-managed)
storage bucket learning-media       covers only: private, JPEG/PNG/WebP, 2 MB, path <owner uid>/<random>.<ext>
```

`learning_media`: `title`, `description`, `how_to_use`, `objectives[]`, `category` (9 values),
`url`, `display_mode` (`external` | `embed`), `cover_path`, `audience`, `featured`, `sort_order`,
`status` (`draft` | `published` | `hidden` | `archived`), `published_at`, `publisher_name`, timestamps.

**Audience** — one item, written once, reaches students through:

| `audience` | Who sees it | Who may choose it |
|---|---|---|
| `classrooms` | students of the rooms in `learning_media_classrooms` | the teacher, for their own rooms or rooms linked to a subject they teach |
| `subjects` | every room linked (`subject_classrooms`) to a subject in `learning_media_subjects` | the teacher, for subjects they teach |
| `school` | every approved student | **admins only** (checked in RLS, not just hidden in the form) |

Categories (UI labels): เกมการศึกษา, สื่ออินเทอร์แอกทีฟ, สถานการณ์จำลอง, พิพิธภัณฑ์เสมือน, เว็บแอปพลิเคชัน,
เกมแบบทดสอบ, งานนำเสนออินเทอร์แอกทีฟ, เว็บไซต์การเรียนรู้, อื่น ๆ.

## 3. Authorization (RLS — enforced in the database)

| Table / object | Student (approved) | Owner teacher | Other teacher | Admin |
|---|---|---|---|---|
| `learning_media` | read only `published` items whose audience reaches them (`student_can_view_learning_media`) | read / insert / update own; no delete (archive) | nothing | same as owner + may use `school` |
| `learning_media_subjects` | read rows of visible items | write only subjects they teach | nothing | as owner |
| `learning_media_units` | read rows of visible items **and** units they can see (0043 rule) | write only units of subjects they teach | nothing | as owner |
| `learning_media_classrooms` | nothing (target list is not exposed) | write only rooms they may target (`can_target_classroom`) | nothing | as owner |
| `learning_media_views` | read own rows; write only through `open_learning_media()` | read rows of own items | nothing | — |
| `learning_media_embed_hosts` | read | read | read | write |
| Storage `learning-media` | read covers of visible items | upload / replace / delete in own folder | nothing | — |

- A pending (unapproved) account has no `my_student_id()`, so every student rule returns nothing.
- Draft / hidden / archived items are unreadable by direct id; the page shows "ไม่พบสื่อนี้".
- RPC `open_learning_media(id)`: records an opening (count + first/last time) only if the caller is a
  student who can see the item; it never touches scores, submissions or attendance.
- RPC `learning_media_classroom_stats(id)`: per target room — eligible students, how many opened it,
  total openings, last opening. Owner only.

## 4. Security review

| Risk | Control |
|---|---|
| `javascript:`, `data:`, `http:` and other unsafe URLs | CHECK constraint in the DB (`^https://host[:port][/?#…]`, no spaces, no `user@`, ≤ 2000 chars) **and** the same rule in the form |
| Arbitrary iframes | `embed` only when the URL's host is in `learning_media_embed_hosts` (trigger in the DB, and in the UI); the app's own host is never embedded; everything else opens in a new tab |
| Framed site reaching the app | `sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation"` on a **cross-origin** frame (it keeps its own origin, never ours), `allow="fullscreen"` only (no camera, microphone, geolocation …), `referrerpolicy="no-referrer"` |
| Tokens or student data sent to the game | The URL is stored and used exactly as the teacher typed it; nothing is appended; no `postMessage` bridge; Supabase tokens stay in our origin; new-tab links use `rel="noopener noreferrer"` and `referrerpolicy="no-referrer"` (tested: the site sees no referrer and no `window.opener`) |
| Tracking by third-party sites | The iframe loads only after the student presses "เริ่มใช้งานสื่อ" (no autoplay, nothing loads on page open). The page tells teachers to prefer sites that do not require student sign-up or personal data |
| Teacher HTML / scripts in our origin | There is no HTML field. Text fields are rendered as text by React |
| Site refuses to be framed (`X-Frame-Options`, CSP `frame-ancestors`) | The "เปิดในแท็บใหม่" button is always visible; after 10 s without a load the hint turns into a warning. **No proxy** is used to get around a refusal |
| Clickjacking of our app | `frame-ancestors 'self'` |
| Content-Security-Policy (`vercel.json`) | `frame-src 'self' https: blob:; frame-ancestors 'self'; object-src 'self' https: blob:; base-uri 'self'` — kept narrow on purpose so Supabase, fonts, YouTube, Drive previews and the Phase 4 PDF `<object>` keep working (tested) |
| Cover uploads | Private bucket, images only (no SVG, no HTML), 2 MB, own folder; the browser also checks type, extension/MIME match and size before upload; short-lived signed URLs |
| Game results counted as scores | Nothing receives results from games; openings are counted, never "finished" / "passed" |
| Notifications to the wrong room | Only students the audience reaches, approved and active; one notice per student per item ever (`dedupe 'media:<id>'`) |

## 5. Notifications

Uses the existing `notifications` table (0029) and the 0044 approach. 0045 widens the two CHECK
constraints to supersets (`media_published`, `learning_media`; no existing row changes) and adds:

- `notify_on_learning_media` — when an item becomes `published` (or its audience changes while published);
- `notify_on_learning_media_classroom` / `_subject` — when a room or subject is added to a published item
  (only the new students get a notice).

The triggers never block publishing: errors become a `WARNING`.

## 6. Analytics (teacher)

Per item: openings, distinct students, last opened; per target room: eligible students, students who
opened it, openings, last opened. Shown with the note that opening is not the same as finishing or
passing, and that it does not affect scores or attendance.

## 7. Teacher guide (ภาษาไทย)

1. เมนู **จัดการสื่อการเรียนรู้** (แถบด้านซ้าย ไอคอนจอยเกม; บนมือถือกด "เปิดเมนู") → กด **+ เพิ่มสื่อการเรียนรู้**
2. ใส่ **ชื่อสื่อ** และ **ลิงก์** (ต้องขึ้นต้นด้วย `https://`)
3. เลือก **วิธีแสดง**
   - **เปิดในแท็บใหม่** (ค่าเริ่มต้น) ใช้ได้กับทุกเว็บไซต์
   - **ฝังในหน้า** ใช้ได้เฉพาะเว็บไซต์ในรายการที่อนุญาต (Wordwall, GeoGebra, PhET, LearningApps,
     Scratch, Genially, Canva, Google Slides/Forms) ถ้าเว็บไซต์ไม่อนุญาตให้ฝัง นักเรียนกด "เปิดในแท็บใหม่" ได้เสมอ
4. เลือก **ประเภทสื่อ** แล้วเขียนคำอธิบาย วิธีใช้งาน และจุดประสงค์ (บรรทัดละ 1 ข้อ)
5. ใส่ **ภาพปก** (JPG, PNG หรือ WebP ไม่เกิน 2 MB) ถ้าไม่ใส่ ระบบใช้ภาพปกตามประเภทสื่อ
6. เลือก **ผู้ได้รับสื่อ**: เฉพาะห้องที่เลือก หรือทุกห้องของรายวิชาที่เลือก (ทั้งโรงเรียนเฉพาะผู้ดูแลระบบ)
7. เลือกรายวิชาและหน่วยการเรียนรู้ที่เกี่ยวข้อง (ไม่บังคับ แต่ช่วยให้นักเรียนกรองหาได้)
8. กด **บันทึกฉบับร่าง** → **ดูตัวอย่างในมุมมองนักเรียน** → **เผยแพร่**
   นักเรียนที่ได้รับสื่อจะได้รับแจ้งเตือน 1 ครั้ง
9. ต้องการให้หายจากหน้านักเรียนชั่วคราว กด **ซ่อน**; เลิกใช้ถาวร กด **เก็บถาวร** (ไม่มีการลบข้อมูล)
10. กด **สถิติ** ที่รายการสื่อ เพื่อดูจำนวนนักเรียนที่เคยเปิดแยกตามห้อง
    ตัวเลขนี้คือ "เคยเปิด" ไม่ใช่ "เล่นจบ" หรือ "ผ่าน" และไม่มีผลต่อคะแนนหรือการเข้าเรียน

ข้อแนะนำ: เลือกเว็บไซต์ที่ไม่บังคับให้นักเรียนสมัครสมาชิกหรือกรอกข้อมูลส่วนตัว
เกมที่ครูสร้างเองควรเผยแพร่บนโดเมนแยก (เช่น GitHub Pages หรือ Vercel อีกโปรเจกต์) แล้วนำลิงก์มาใส่

## 8. Student guide (ภาษาไทย)

1. เมนู **สื่อการเรียนรู้** (บนมือถืออยู่ใต้ "เพิ่มเติม")
2. ค้นหาจากชื่อสื่อ รายวิชา หรือชื่อครู หรือกรองตามประเภทและรายวิชา
3. กดการ์ดสื่อเพื่อดูรายละเอียด แล้วกด **เริ่มใช้งานสื่อ** (สื่อแบบฝัง) หรือ **เปิดในแท็บใหม่**
4. ถ้าสื่อไม่แสดงในกรอบ ให้กด **เปิดในแท็บใหม่**
5. สื่อที่เคยเปิดจะอยู่ในหัวข้อ "เปิดล่าสุด" การเปิดสื่อไม่มีผลต่อคะแนนหรือการเข้าเรียน

## 9. Adding a site to the embed allowlist

Admins only (RLS), in the SQL Editor:

```sql
insert into public.learning_media_embed_hosts (host, note) values ('example-games.org', 'reason / owner');
```

Use the exact host (`www.` matters). Check first that the site allows framing and does not require
student accounts. Removing a host takes effect at once for students: existing `embed` items on that
host are shown as "open in a new tab" links. Their owners can still edit, hide or archive them; only
setting a new `embed` link on that host is refused.

## 10. Deployment

Order (each step needs the owner's approval):

1. **Backup** (Supabase → Database → Backups; confirm a backup from today).
2. SQL Editor: `docs/learning-media-center/sql/0045_precheck.sql` — every `ok` true (last row is info).
3. SQL Editor: `supabase/migrations/0045_learning_media_center.sql` — one transaction, re-runnable.
4. SQL Editor: `docs/learning-media-center/sql/0045_postcheck.sql` — expected
   `6 | 6 | 13 | 5 | 14 | 6 | t | t | 8 | t | t | 0 | 0`.
5. Deploy the web build (fast-forward the Production branch).
6. Pilot: one teacher publishes one item to one test room (embed + new tab, cover upload); a student
   of that room sees it and gets the notice; a student of another room does not.

The web build may go out before 0045: the media pages then say the feature is not installed yet, and
nothing else changes. 0045 may also go in before the web build: no existing page reads the new tables.

No new environment variables. No Edge Functions. No `service_role` in the browser.

## 11. Rollback

- **Web:** redeploy the previous Production build in Vercel. The 0045 tables stay and are unused.
- **Stop media notifications only** (keeps all data):
  ```sql
  drop trigger if exists notify_on_learning_media on public.learning_media;
  drop trigger if exists notify_on_learning_media_classroom on public.learning_media_classrooms;
  drop trigger if exists notify_on_learning_media_subject on public.learning_media_subjects;
  ```
- **Hide everything from students** (keeps all data): `update public.learning_media set status = 'hidden' where status = 'published';`
- Dropping the 0045 tables would delete teachers' media and is **not** part of the rollback plan.

## 12. Tests

`scripts/hermes-local-stack/media-it.mjs` on the local stack (real Auth, PostgREST, RLS, every
migration): URL rules, embed allowlist, school-wide for admins only, cross-teacher and cross-room
refusals, drafts/hidden/archived by id, unapproved accounts, openings only through the RPC, statistics
owner-only, notifications once and only to the right rooms, private covers, scores and attendance
unchanged; browser flows for teacher and student on desktop, tablet and phone.
`MEDIA_IT_DIST=1` runs the same against the production build with the `vercel.json` headers and fails
on any CSP violation.

`scripts/hermes-local-stack/media-teacher-accept-it.mjs` is the acceptance test of the teacher flow,
with a **real cover upload**: start the stack with `STACK_STORAGE=1 scripts/hermes-local-stack/up.sh hs256`
(adds the real `supabase/storage-api`, routed at `/storage/v1`). Desktop and phone: sidebar entry (with
the classroom group closed) → media page → "+ เพิ่มสื่อการเรียนรู้" → upload a PNG cover → game URL →
test room → preview → publish → list search/type/subject filters and archive → student of that room is
notified, sees the cover and plays the game in the page → student of another room gets nothing and
"ไม่พบสื่อนี้" by direct URL.

## 13. Known limitations

- **Cover upload tested against the real Storage API locally** (`STACK_STORAGE=1`), not yet on
  Production Storage. Test one upload during the pilot.
- **A refused frame cannot be detected reliably** by the page (browsers do not report
  `X-Frame-Options` refusals to the parent). The page shows a hint and keeps the new-tab button visible.
- **No "finished" or score from games** by design — openings only.
- **The allowlist is edited in SQL** by an admin; there is no screen for it yet.
- **CSP only on Vercel.** The headers come from `vercel.json`; the Vite dev server does not send them.
- Out of scope this round: missions, XP, levels, leaderboards, rewards, currency, game scores into real
  scores, single sign-on with external games.
