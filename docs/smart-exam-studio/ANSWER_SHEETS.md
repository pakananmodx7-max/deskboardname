# Smart Exam Studio — Phase 11.2: objective answer sheets

Branch `feature/smart-exam-studio`. **Not deployed. Migrations 0047 and 0048 have not been run on
Production.** Nothing in this phase writes a score, a gradebook cell or a notification.

| Part | Status |
|---|---|
| Shared sheet geometry (one source for PDF, preview and the future reader) | Verified (unit + rasterised-PDF tests) |
| PDF export: A4 two-up, A5, personalised, blank, per room, combined, chosen students | Verified locally |
| Real QR per sheet, read back from the rasterised PDF | Verified locally |
| Designer page, template library, versions | Verified locally in a browser (desktop + phone layout) |
| Migration 0048 (templates, versions, sheets) | Verified on a local database; **not on Production** |
| Printed on paper, cut, photographed or scanned | **NOT TESTED** (no printer or camera here) |
| Reading marked sheets from photos (OMR) | Not started (Phase 11.5) |

## 1. Shared geometry specification (`classn-omr/1`)

Source: `src/features/exam-studio/omr/geometry.ts` (+ `units.ts`). The PDF renderer
(`sheet-pdf.ts`), the on-screen preview (`sheet-preview.tsx`) and the tests all draw from the object
it returns; there is no second copy of any position. The reader of Phase 11.5 must load the same
stored text.

- Unit millimetres, origin top-left of one sheet, one sheet = 210 × 148 mm. It fits both a half of
  A4 (148.5 mm) and real A5 (148 mm) without scaling.
- Papers: `a4x2` = 210 × 297 mm, sheets at y = 0.25 and 148.75, dashed cut line at 148.5;
  `a5` = 210 × 148 mm, one sheet. mm → pt = 72 / 25.4, y flipped for PDF. No CSS scaling anywhere.
- Corner marks: four solid 5 mm squares, centres (8.5, 8.5) (201.5, 8.5) (8.5, 139.5) (201.5, 139.5),
  2 mm quiet zone, 6 mm from the paper edge.
- Orientation bar: 6 × 2.5 mm at (14, 6), beside the top-left mark only — an upside-down image is
  recognisable; each half of an A4 has its own complete set, so halves are told apart.
- QR: version 2 (25 modules), error correction Q, 0.8 mm per module = 20 mm, quiet zone 3.2 mm,
  at (173.8, 9.2). Drawn as vector rectangles.
- Bubbles: radius 2.2 mm (never reduced), choice pitch 6.4 mm, row pitch 6.5 mm (minimum 5.4),
  at most 16 rows and 6 columns per sheet. Set bubbles at y = 38.5 when the exam has 2–4 sets.
- Each bubble is `{q, c, x, y}` (question number, choice index, centre). Each page carries its
  question range, columns, rows and labels.
- Stored as text with a fixed key order; SHA-256 of that text is the checksum. The database
  computes the same checksum (verified equal to the browser's).

Capacity on one sheet: 4 choices up to 80 questions, 5 choices up to 64, 2–3 choices up to 96.
Above that the layout continues on further sheets (at most 4), each with its own page digit in the
QR, and the designer warns. 20/30/40/50/60 questions × 2–5 choices all pass the layout checks on one
sheet. Bubbles are never shrunk to fit.

Layout checks before export (`checkGeometry`, `checkLayoutInput`): every question present, bubbles
= questions × choices, no overlap, numbers clear of bubbles, everything inside the printable area,
marks and QR quiet zones free, QR module ≥ 0.6 mm, objective full marks equal to the exam's.

## 2. Sheet identity and QR

Payload: `SES1:` + 20 hex characters + one page digit. The 20 characters are random, issued by the
database (`issue_exam_sheets`); they contain no name, student code, room or answer. The database row
links the code to exam, template version, room, student and set. `00000000000000000000` is the
preview code: it is never issued and a preview PDF says "ตัวอย่าง — ห้ามใช้สอบ".

- Personalised: one sheet in force per (exam, student). Downloading again returns the same code
  (a reprint is the same paper). A different template version, or "ออกรหัสใหม่", voids the old row
  (kept, never deleted) and issues a new code; the page asks first.
- Blank: one code per (exam, template version); the student writes their name; the teacher will
  match it at review time.
- An odd class leaves the last half page empty — no sheet is invented.
- Sets: none, alternate A-B-… by seat number, or one set for all. A pre-assigned set is printed as
  a solid set bubble.

## 3. Templates and versions

`save_exam_sheet_template` checks the settings and the geometry (schema, counts, bubbles =
questions × choices, radius ≥ 2 mm, set bubbles present when needed). The latest version is
corrected in place only while no sheet was issued from it; afterwards a save makes the next version
and the old one keeps its geometry and checksum. Renaming never makes a version. Templates can be
copied, archived and restored; a template can be used with any exam whose question count, choices,
label style and sets match (`template-fit.ts`, enforced again in `issue_exam_sheets`).

## 4. Migration 0048

`supabase/migrations/0048_exam_answer_sheets.sql` — additive, one transaction, re-runnable, requires
0047. Tables `exam_sheet_templates`, `exam_sheet_template_versions`, `exam_sheets`; RLS on all three
with owner-only SELECT policies and no write privilege for signed-in users; functions
`owns_exam_sheet_template`, `save_exam_sheet_template`, `set_exam_sheet_template_status`,
`issue_exam_sheets`, and the internal `new_exam_sheet_code`.

Order on Production (owner only, after a backup, **only when approved**): 0047 pre-check → 0047 →
0047 post-check → `sql/0048_precheck.sql` → 0048 → `sql/0048_postcheck.sql`. 0046 belongs to the
attendance branch and is independent. Without 0048 the two pages say "ยังไม่ได้ติดตั้ง" and the
rest of the app is unaffected.

## 5. Routes and files

Routes (teacher): `/teacher/exams/sheets[?exam=<id>]`, `/teacher/exams/templates`; the exam card has
a "กระดาษคำตอบ" shortcut.

New: `src/features/exam-studio/omr/{units,geometry,sheet-code,spec,sheet-pdf,sheet-preview,sheet-assets,template-fit}.ts(x)`
with `geometry.test.ts`, `sheet-pdf.test.ts`; `src/services/exam-sheet-service.ts`;
`src/pages/teacher/exams/{exam-sheets-page,exam-templates-page}.tsx`;
`scripts/hermes-local-stack/exam-sheets-it.mjs`; `docs/smart-exam-studio/sql/0048_*.sql`.
Changed: `studio-nav.ts`, `router.tsx`, `exam-list-page.tsx`. No new dependency
(`@cantoo/pdf-lib`, `fontkit`, `qrcode`, `jsqr` were already in the project).

Font: Sarabun (SIL OFL, already shipped), fully embedded, Thai shaped with fontkit so vowels and tone
marks sit correctly. TH Sarabun PSK is not used.

## 6. Tests (invented data only)

- Unit (`npx vitest run src/features/exam-studio/omr`): units; 1–60 questions × 2–5 choices;
  multi-page; fixed columns; set bubbles; marks; damaged geometry detected; stable checksum; QR
  payload; PDF page sizes; long Thai text shortened and reported.
- Rasterised PDF (pdftoppm, 200 dpi; skipped where poppler is missing): corner marks solid at their
  coordinates, orientation bar only top-left, QR decoded from pixels, every bubble ring on its
  coordinates for seven layouts, pre-marked answers (blank and double marks included) read back
  exactly, set bubble, cut-line zone clean.
- `exam-sheets-it.mjs` — 104 checks on the local stack with real sign-ins: template save rules and
  refusals, checksum equality, issuing (two rooms, odd class, chosen students, sets, reprint,
  version change, reissue), ten refusals, no read for another teacher / student / signed-out, no
  direct writes even for the owner, no score/notification side effect, audit rows; the PDF built
  from issued codes read back to the right student through the database; then the designer and the
  library in a browser (downloads captured and inspected), phone layout, six widths, no console
  errors.

Results of the run before the 11.2 commit: unit 3894 passed / 59 skipped; exam-sheets-it 104/104;
exam-studio-it 57/57; student-portal-it 38/38; learning-it 104/104; media-it 96/96;
media-teacher-accept-it 31/31; portal-qa-it 89/89; typecheck clean; lint unchanged at 108 warnings,
0 errors; build OK.

Portal QA password-reset check: it failed once during 11.1 (88/89) on a test stack that had been
running through many suites, and failed identically on the deployed commit without Exam Studio. On
a freshly started stack it passes (89/89) with this phase's code. It is a test-stack condition, not
a regression; the exact cause inside the stack was not established. The test was not changed.

## 7. Physical testing still required (NOT TESTED)

1. Print the sample PDFs at "Actual size / 100%" (never "Fit to page") on the school printer and
   measure: sheet width 210 mm, corner-mark centres 193 mm apart horizontally and 131 mm vertically,
   bubble diameter 4.4 mm.
2. Check whether the printer's unprintable margin clips the corner marks (they sit 6 mm from the edge).
3. Cut an A4 in half and confirm both halves keep four marks and the QR.
4. Scan the QR with a phone from a printed sheet, flat and slightly tilted.
5. Fill bubbles with a 2B pencil and photograph under classroom light — input for Phase 11.5.
6. Photocopied sheets: confirm marks and QR survive one generation of copying.

## 8. Known issues

- A blank sheet has no bubble grid for the student code; identification of blank sheets is by the
  teacher at review time (planned for 11.6).
- The print button opens the PDF in a new tab for the browser's own print dialog; the scale setting
  there is the user's responsibility (the page shows the advice).
- Template thumbnails in the library are rendered on demand ("ดูตัวอย่าง"), not stored.
- Safari and real phones were not tested; the phone layout was tested in Chromium emulation.
- Generating several hundred sheets runs in the browser; time on low-end devices was not measured.

## 9. ตัวอย่างการฝน (marking guide) — เพิ่ม 13 ธ.ค. 2569

กล่องเล็ก "ตัวอย่างการฝน" พิมพ์ลงในที่ว่างของกระดาษคำตอบปรนัย เป็นกราฟิกคำแนะนำเท่านั้น **ไม่ใช่ส่วนของตารางวง OMR**

| เรื่อง | รายละเอียด |
|---|---|
| เนื้อหา | 4 แถว: ถูกวิธี (ระบายดำ #000000 เต็มวง + ลูกศร) · ผิดวิธี ครึ่งวง · ผิดวิธี กากบาท · ผิดวิธี เครื่องหมายถูก |
| คำชี้แจงใหม่ (ค่าเริ่มต้น) | "ใช้ดินสอ 2B ฝนวงกลมให้เต็มวงและทึบ เลือกเพียง 1 คำตอบ" — คำว่า "เต็มวงและทึบ" เป็นตัวหนา |
| ขนาด | แบบเต็ม 42 × 28.6 มม. (20% ของความกว้าง 210 มม.) · แบบย่อ 26.5 มม. · แบบใต้ตาราง 38 × 17 มม. |
| ตำแหน่ง | ขวาของตารางวง ใต้แถบ QR → ซ้ายของตาราง → แบบย่อ → แบบใต้ตาราง → ถ้าไม่มีที่ว่างจะไม่พิมพ์ และหน้าออกแบบแจ้ง "ไม่มีพื้นที่ว่างพอ" |
| ห้ามทับ | เครื่องหมายมุมทั้ง 4 + quiet zone, แถบทิศทาง, QR + quiet zone, รหัสกระดาษ, หัวกระดาษ, กล่องข้อมูลนักเรียน, วงคำตอบ (+3.5 มม.), เลขข้อ, หัวคอลัมน์, วงชุดข้อสอบ, เส้นท้ายกระดาษ, ขอบพิมพ์ |
| วิธีวาด | Vector ทั้งหมด (วง, เส้น, ครึ่งวงเป็น SVG path) ฟอนต์ Sarabun ฝังใน PDF |
| ไฟล์ | `omr/marking-guide.ts` (คำนวณตำแหน่ง ใช้ร่วมกันทั้ง PDF และตัวอย่างบนจอ), `sheet-pdf.ts`, `sheet-preview.tsx`, `exam-sheets-page.tsx` (ช่องติ๊ก "ตัวอย่างการฝน") |

**สิ่งที่ไม่เปลี่ยน:** geometry (`classn-omr/1`), ตำแหน่ง/ขนาดวง, ระยะแถว, เครื่องหมายมุม, พิกัด QR, ขนาดกระดาษ, OMR Engine, สูตรคะแนน, ฐานข้อมูล (ไม่มี migration)

**รุ่นแม่แบบ:** `show.markingGuide` เป็นค่าใน spec — รุ่นที่บันทึกไว้ก่อนหน้านี้ไม่มีค่านี้จึงถูกอ่านเป็น "ปิด" และพิมพ์ซ้ำได้เหมือนเดิมทุกจุด
การเปิดใช้กับแม่แบบเดิมจะบันทึกเป็น **เวอร์ชันใหม่** ตามระบบเวอร์ชันเดิม (ไม่แก้เวอร์ชันที่เผยแพร่แล้ว) แม่แบบที่สร้างใหม่เปิดไว้เป็นค่าเริ่มต้น

**ทดสอบ (`marking-guide.test.ts`):** วางกล่องบนกระดาษ ~1,000 แบบ (2–5 ตัวเลือก, 1–120 ข้อ, 0/2/4 ชุด) ไม่ชนอะไรเลย ·
geometry ที่บันทึกเหมือนกันทุกไบต์ทั้งเปิดและปิดกล่อง · แปลง PDF เป็นภาพ 200 dpi (20/30/40 ข้อ) แล้วเทียบ:
พิกเซลนอกกล่องไม่เปลี่ยนเลย, Engine หา 4 มุมได้ตรงเดิม (< 1 px), อ่าน QR ได้รหัสเดิม, อ่านวงที่ฝนได้ตรงทุกข้อ

**NOT TESTED:** พิมพ์ลงกระดาษจริงแล้วถ่าย/สแกน (ไม่มีเครื่องพิมพ์ที่นี่)
