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
