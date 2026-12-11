# Student Portal — Blue Edition

Status: on `feature/student-portal-blue`, **not deployed**. UI only: no migration, no change to
scores, attendance, sign-in, RLS, routes, CSP or the embed allowlist.

## Scope
Every student screen: sign-in, sign-up, forgot/reset password, link account, waiting for approval,
dashboard, my classrooms, course page, units, lesson player, library, learning media, game player,
grades, attendance, my work, notifications, profile, sidebar and the phone bottom bar.
Teacher and admin screens are unchanged.

## How the theme is scoped
All colours are CSS variables under `.student-portal` in `src/index.css`. The class is set by
`StudentLayout`, by the student sign-in pages, and on `<body>` while a student page is mounted
(`use-student-theme.ts`) so dialogs and toasts match; it is removed when the page unmounts.
The global `:root` tokens that teacher pages use were not edited. Components shared with teacher
pages (media covers, course covers, curriculum, lesson player) keep their old colours and get the
blue ones only through `[.student-portal_&]:` variants.

## Tokens (light)
| Token | Value | Note |
|---|---|---|
| Primary / hover | `#2563EB` / `#1D4ED8` | |
| Secondary / accent | `#60A5FA` / `#38BDF8` | `--sp-sky`, `--sp-accent` |
| Light blue | `#DBEAFE` | active menu item background |
| Background / surface / border | `#F3F7FE` / `#FFFFFF` / `#E1EAF6` | |
| Heading / text | `#19365D` / `#334155` | |
| Muted text | `#5A6A82` | requested `#64748B` is 4.42:1 on the background; darkened to pass 4.5:1 |
| Chip surface | `#EAF2FF` | `#2563EB` text on `#DBEAFE` is 4.17:1, so chips use a lighter tint |
| Success | `#15803D` for fills with white text, `#16A34A` for bars and icons | white on `#16A34A` is 3.3:1 |
| Warning / error | `#D97706` / `#DC2626` | |

Cards 16px radius, buttons 12px, thin shadows. Dark mode has matching blue values.
Hero gradients run `#1E40AF → #1D4ED8 → #2563EB` so white text passes 4.5:1 across the whole band.

## What changed on screen
- Sidebar: white; selected item light blue with a blue icon.
- Phone bottom bar: หน้าหลัก, ห้องเรียน, สื่อการเรียนรู้, คะแนน, เพิ่มเติม. "เพิ่มเติม" holds
  คลังการเรียนรู้, งานของฉัน, การเข้าเรียน, การแจ้งเตือน, โปรไฟล์. Routes are the same.
- Dashboard: compact blue welcome band (name, grade, room, code, number, term), four overview
  cards, my classrooms, continue learning, recommended media (new; real published media the student
  may open, teacher-featured first), work due soon, latest materials, announcements.
- Media centre: blue hero, 16:9 covers as the highlight. Player, sandbox, allowlist and CSP untouched.
- Learning-progress bars and the video cover are blue inside the portal. Attendance "present"
  stays green because it is a status colour.
- Fixed while reviewing: on phones the lower dashboard cards were wider than the screen.

## Checks run (local stack, invented data only)
| Check | Result |
|---|---|
| `student-ui-shots.mjs`: 16 student screens at 360/390/768/1024/1440/1920 px, nothing past the right edge | pass |
| Same script: 10 teacher screenshots compared with the code before this change | same (≤ 8 anti-aliased pixels, which also differ between two runs of the old code) |
| `portal-qa-it` (contrast, clipped text, touch targets, six widths, permissions, E2E) | 89/89 |
| `student-portal-it` · `learning-it` | 38/38 · 104/104 |
| `media-it` dev · production build with CSP · `media-teacher-accept-it` | 96/96 · 101/101 · 31/31 |
| Unit tests · typecheck · lint · build | 3826 passed · pass · 0 errors (108 warnings, same as before) · pass |

## Not checked
- Dark mode was restyled but not reviewed screen by screen.
- Real phones and Safari; the checks used Chromium.
- The live site: nothing here is deployed.

## Rollback
Web only. Redeploy the previous commit; there is nothing to undo in the database.
