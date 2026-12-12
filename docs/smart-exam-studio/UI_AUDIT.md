# UI audit — Smart Exam Studio and student exam results (before polish)

Date: 12 Dec 2026. Code: `46b1a1e` (same app code as `97c6351`). Local test stack, fictional fixtures.
No code was changed for this audit. Screenshots: regression run on `46b1a1e` plus extra captures at
768 px (tablet) and 1440 px (desktop).

## Measured

- Horizontal page scroll: **none** on all 9 pages at 768 and 1440 px (measured), nor at 360/390 px
  (regression suites).
- Loading / empty / error states: every page has a skeleton, an empty state and an error state with a retry
  button (checked in code). The error message is generic ("เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง").
- When the session itself loads slowly the whole app shows the full-screen Class N splash first — that is the
  app shell, outside this scope.

## Findings (severity: H high, M medium, L low)

| # | Page | Finding | Sev |
|---|---|---|---|
| 1 | All Studio pages, phone | The Studio header (icon, title, subtitle) and the 13-pill menu repeat on every page and take about 330 px before any content; on the scanner the capture buttons start below the first screen | H |
| 2 | All Studio pages, desktop | 13 menu pills in two rows with no grouping; the order does not show the workflow (prepare → scan/mark → scores → publish → analyse) | M |
| 3 | All Studio pages, tablet | The menu row is cut at the right edge with no sign it scrolls | M |
| 4 | Scanner, scan review, score tiles (tablet) | Four tiles per row at 768 px: Thai labels break inside words ("ต้องตรวจ/ทาน", "QR ไม่ถูก/ต้อง", "การประมวล/ผล") and tiles get uneven heights | M |
| 5 | Score centre (tablet, phone) | Three stacked notices (private, multi-page, unknown scans) push the table below the first screen; on a phone they fill it | M |
| 6 | Score centre | Two primary buttons at once ("บันทึกลงสมุดคะแนน" and "ยืนยันคะแนนที่พร้อม") — the next step is not obvious | M |
| 7 | Score centre, written scores (tablet) | Wide tables: the name column wraps and the right-hand columns (total, status) are cut; the student column does not stay in place while scrolling | M |
| 8 | Scan review, phone | The sticky bottom bar (save correction) covers the last question rows; the reason select is truncated ("ดูจากภาพแล้ว…") | M |
| 9 | Gradebook sync | Steps 1–5 look like buttons but are plain labels; the current step is not marked. On tablet a single room card uses half the width | L |
| 10 | Publication list (tablet) | Five filters wrap into uneven rows; stat boxes differ in height because of the long label "คะแนนเปลี่ยนหลังเผยแพร่" | L |
| 11 | Student exam results, desktop | One narrow card at the left of a wide empty page; the score could carry more weight in the card | L |
| 12 | Analytics | Eight stat tiles in one row on desktop are small; fine on tablet / phone | L |
| 13 | Error state | Generic message, small, does not say which data failed or that nothing was changed | L |

Not found: no Thai text overlapping, no clipped buttons, no horizontal page scroll, student portal keeps its
blue theme.

## Proposed polish (UI only)

- A. Compact Studio header on phones (title only, subtitle hidden) and one sticky, scrollable menu row with
  edge fade; on desktop the same 13 entries grouped under four labels: เตรียมข้อสอบ / ตรวจ / คะแนน / วิเคราะห์.
  No entry removed, routes unchanged.
- B. Stat tiles: 2 per row up to 1023 px, 4 from 1024 px; labels kept on one or two whole-word lines.
- C. Notices: the private-score notice becomes one compact line with "อ่านเพิ่ม"; warnings that block an action
  stay fully visible and above the table. Wording unchanged.
- D. One primary button per page: the next step in the workflow; the others become secondary.
- E. Tables: student column sticky, horizontal scroll inside the card with a visible edge hint, room column
  narrower.
- F. Scan review on phones: bottom padding equal to the sticky bar; select shows the full reason.
- G. Gradebook steps as a stepper with the current step marked; room cards full width when there is one room.
- H. Publication list filters in a regular grid; stat boxes equal height.
- I. Student results: score larger, card width suited to desktop (two columns from 1024 px); blue theme kept.
- J. Error state: say what could not be loaded and that nothing was changed; keep retry.

Not touched: business logic, OMR geometry, score formulas, RLS, publication rules, routes, test ids,
privacy wording.

---

# Closure report — UI/UX Polish (Modern RawBlock — Academic Edition)

Branch `feature/smart-exam-studio`. UI-only commits, separate from feature commits. No change to database
schema, routes, business logic, OMR geometry or thresholds, score formulas, gradebook mapping, RLS,
publication snapshots, notification rules or test IDs. CSS architecture and tokens:
`docs/design-system/CSS_ARCHITECTURE.md`.

| Group | Commit | What changed |
|---|---|---|
| UI-1 | `652c7da` | `.theme-academic` scope (white / grey / charcoal, blue accent, flat cards); shared tokens on `:root` that reproduce the old look; Studio header compact on phones; 13 menu entries grouped in 4 (เตรียมข้อสอบ / ตรวจ / คะแนน / วิเคราะห์และคลัง), one scrolling row with edge fade on phone and tablet |
| UI-2 | `2cd8588` | Scanner: compact title, private note one line + "อ่านเพิ่ม", capture buttons in the first phone screen; camera dialog full screen on phones with a sticky 48 px shutter |
| UI-3 | `6ecd36e` | Scan review on phones: correction bar in two rows, full-width reason select, rows keep clear of the sticky bar |
| UI-4 | `8ef0d92` | Written scores: `TableFrame` (keyboard-scrollable, edge shade), name column wider, room truncated with tooltip |
| UI-5 | `8e3c297` | Score centre: notices compact, one primary button, sticky number + name columns, code under the name |
| UI-6 | `bf664f9`, `b998a1e` | Gradebook: real `Stepper` (done / current / upcoming); one room card uses the full width. Fix in `b998a1e`: at 768 px the first stepper cut step 4 and hid step 5 — steps now share the width |
| UI-7 | `f923fce` | Publication list: filters in a 2 / 4 / 8-column grid, equal-height count boxes; shared `FilterChip`; privacy note as compact `Notice` |
| UI-8 | `3d06c15` | Student exam results (blue theme kept): full-width rows, larger score with % bar, side panel from 1024 px |
| UI-9 | `4ac823e` | `ErrorState` names what failed, says nothing was saved or changed, keeps retry; analytics tiles 2 / 4 per row |

## Findings → status

| # | Finding | Status |
|---|---|---|
| 1 | Studio header + menu took ~330 px on phones | Fixed (UI-1, UI-2) |
| 2 | 13 ungrouped menu pills | Fixed: 4 labelled groups, workflow order, nothing removed |
| 3 | Tablet menu cut with no hint | Fixed: edge fade, current entry scrolled into view |
| 4 | Tiles break Thai words, uneven heights | Fixed: `StatGrid` 2 / 4 per row, `.kc-label`, equal height |
| 5 | Three notices push the table down | Fixed: private notice compact below 1024 px; blocking warnings stay in full |
| 6 | Two primary buttons in the score centre | Fixed: only the next step is primary |
| 7 | Wide tables cut, name column not fixed | Fixed: `TableFrame`, sticky columns, edge shade |
| 8 | Scan review bar covers rows, select cut | Fixed (UI-3) |
| 9 | Gradebook steps looked like buttons | Fixed: `Stepper` with the current step marked |
| 10 | Publication filters uneven | Fixed (UI-7) |
| 11 | Student results one narrow card | Fixed (UI-8) |
| 12 | Eight small analytics tiles | Fixed: two rows of four |
| 13 | Generic error state | Fixed (UI-9) |

## Measured after the change (code `b998a1e`, local test stack, fictional fixtures)

- Sideways page scroll: 0 px on all 9 pages at 390, 768 and 1440 px.
- Error state with a forced server error (student results, score centre; phone and desktop): retry shown,
  no internal detail shown, 0 px overflow.
- Contrast in `.theme-academic` (WCAG AA): text 14.8:1, secondary text 6.0:1, white on primary 6.4:1.
- Typecheck clean; oxlint 108 warnings, 0 errors (same as before); unit tests 249 files / 4121 tests passed.

## Not done / limits

- The stepper reference image mentioned in the request was not received; a standard numbered stepper was
  used. It can be restyled once the image is sent.
- Physical devices (iPhone Safari, Android Chrome) not tested — Chromium emulation only.
- In long titles on phones the browser can break a Thai compound between two real words (e.g. "เผย|แพร่").
