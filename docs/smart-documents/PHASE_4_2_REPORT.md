# Phase 4.2 — Native Document Layout & Real Preview: Results Report

29 Nov 2569 · branch `feature/universal-smart-documents`

**Status:** Production untouched — no merge, no migration run or added, both flags as before. No real document, staff data or font file in the repository. Phase 5 not started.

Decisions: **[ADR-0020](adr/0020-native-layouts-and-real-preview.md)**.

## 1. The problem that was reported, and what changed

| Reported | Now |
|---|---|
| The preview listed field names and values | Each document type is drawn as itself: an order looks like an order, a memo like a memo |
| The Word export was a generic listing with field titles as headings | The Word file is written from the same layout as the preview. Field titles never reach the page unless that document type really carries them (tested for all five types) |
| The page only looked right when the form was full | The page is complete from the first keystroke; what is missing is a dotted gap in its proper place, and the workspace lists the gaps |
| Staff details were typed by hand | Picking a person fills prefix, name, position, คศ., วิทยฐานะ, unit and learning area; the user only chooses the committee role. The default signer, the school name and the academic year are filled when the document is created |
| "ผลลัพธ์จริง" had nothing to show | The tab renders the **same .docx** through a Rendering Service to PDF and shows the pages — when a service is configured. Without one it still says so and offers the Word download |

## 2. Native layouts

| Type | What the page carries |
|---|---|
| คำสั่งราชการ | ครุฑ 3 ซม. กึ่งกลาง · คำสั่ง{โรงเรียน} · ที่ …/… · เรื่อง · เส้นประ · ย่อหน้าหลักการและวัตถุประสงค์ (เรียบเรียงจากช่องกิจกรรม หรือใช้ย่อหน้าที่ครูเขียนเอง) · ฝ่าย/ฝ่ายย่อยเรียงเลข n / n.n · รายชื่อ 4 คอลัมน์ (เลข+ชื่อ · นามสกุล · ตำแหน่ง+วิทยฐานะ/คศ. · บทบาท) · มีหน้าที่ · ข้อความปิดท้าย · สั่ง ณ วันที่ · ส่วนลงนาม |
| บันทึกข้อความ | ครุฑ 1.5 ซม. มุมซ้าย + "บันทึกข้อความ" · ส่วนราชการ · ที่ / วันที่ · เรื่อง (เส้นคั่น) · เรียน · เนื้อความ · รายการแนบท้ายสองคอลัมน์ · ลงชื่อผู้เสนอ · สายการลงนามเป็นกรอบต่อกัน |
| หนังสือราชการ (ใหม่) | ครุฑระหว่าง "ที่" กับที่อยู่ส่วนราชการ · วันที่ · เรื่อง / เรียน / อ้างถึง / สิ่งที่ส่งมาด้วย (tab stop) · เนื้อความ · คำลงท้าย · ลงนาม · ส่วนราชการเจ้าของเรื่อง |
| ข้อสอบ | หัวกระดาษกึ่งกลาง · เส้นคั่น · คำชี้แจง · ข้อสอบเรียงเลขต่อเนื่องข้ามตอน · ตัวเลือก ก ข ค ง สองคอลัมน์ (ยาว = บรรทัดละข้อ) · อัตนัยพร้อมบรรทัดตอบ · เฉลยไม่ถูกพิมพ์ |
| แผนการจัดการเรียนรู้ | หัวแผน · ตารางข้อมูลทั่วไป · หัวข้อเรียงเลขอัตโนมัติ (ปิดหัวข้อแล้วเลขเลื่อน) · รายการติ๊ก · ขั้นการสอน · ตารางวัดผล / Rubric · ลงชื่อผู้สอน · ไม่มีรหัสตัวชี้วัดที่ระบบคิดขึ้น |

A template with no layout of its own (the worksheet, any custom form) still exports as a field listing — and the workspace now labels it "ยังไม่มีรูปแบบหน้ากระดาษของตนเอง" instead of presenting it as a document.

**Imported Word templates** are filled into a copy of the original file at their anchors; the emblem, logo, tables, header and footer stay byte-for-byte. If the original cannot be read, the export refuses rather than rebuilding the page from data.

## 3. Typography (Default Style of official documents)

TH SarabunPSK 16 pt · line spacing 1.0 · 0 pt before/after ordinary paragraphs · first line 2.5 cm · A4, margins left 3 / right 2 / top 1.5 / bottom 2 cm.

- The Word file uses **named paragraph styles** (ปกติ / เนื้อความ / กึ่งกลาง / หัวข้อ); a paragraph only carries what differs from its style.
- Positions are made with indents, tab stops and borderless tables. There is no run of spaces and no empty paragraph anywhere; the room for a signature is paragraph spacing (checked in the XML by tests).
- A short last word is never left alone on a line: the tail of a paragraph is tied to the word before it with invisible no-break marks, starting at a word boundary.
- A template changes line spacing, paragraph spacing, the indent and the margins in **its own data** (`"x-style"` in the schema) — no code change. Values are clamped to what prints on A4.
- Imported documents keep the formatting of their own file unless the user picks an Import Option.

There is not yet a screen for editing `x-style`; today it is set in the template's schema.

## 4. Test results (changed parts and their direct integration)

| Suite | Result |
|---|---|
| Vitest, whole project | ✅ 192 files / **3,320 tests** (29 skipped = the two manual labs) |
| New `layouts/layouts.test.ts` | ✅ 35 tests — each type has a layout; order at 10 / 50 / 100 %; memo, letter, exam, lesson plan; no field title as a heading (all five); no spaces/empty paragraphs for positioning; Default Style; `x-style` overrides and clamping; orphan control; Word XML (A4, margins, one embedded emblem, named styles, real tab stops) |
| New `binding/binding.test.ts` | ✅ 13 tests — what a pick fills in; replacing a person; a missing value stays empty and is reported; signer title; the command and its source; a document edit cannot touch the directory; the form shows a card, not input boxes; external person; registry prefill; a final document keeps its people |
| New `fidelity/rendering/http-renderer.test.ts` | ✅ 5 tests — the same bytes are sent; PDF and pages come back; a font substitution is reported; error mapping; URL rules |
| `import/import.test.ts` (+2) | ✅ a document from an imported template keeps every picture, the header and the styles of the original; no fallback to a rebuilt page |
| Render lab (`npm run layout:lab`, manual, LibreOffice 24.2) | ✅ 15 files — 5 types × 10 / 50 / 100 % → .docx → PDF → PNG; every PDF embeds **only TH SarabunPSK** |
| Typecheck · oxlint on the changed folders | ✅ clean |
| Chromium, demo build with the Local Renderer | ✅ see §5 |

## 5. Created from the real web page

Preview-style demo build + `scripts/local-renderer.mjs`, desktop 1600×1000 and mobile 390×844. **No page error, no console error; no horizontal overflow on mobile.**

1. "คำสั่งแต่งตั้งคณะกรรมการ" → the new draft already shows the Garuda, "คำสั่งโรงเรียนสักงามวิทยา", the standing committee, and the default signer and title from the registry — nothing typed.
2. Order number, subject, activity and objectives typed → the header and the opening paragraph follow.
3. "เพิ่มจากทะเบียนบุคลากร" → a department is selected whole, then a second one (the selection survives the filter change) → the cards show name · position · วิทยฐานะ · unit; only the role is chosen.
4. "เปลี่ยนบุคคล" on a card → position and unit change with the person at once.
5. Duties and the date → "สั่ง ณ วันที่ ๓ สิงหาคม พ.ศ. ๒๕๖๙"; the workspace reports no gaps left.
6. "ส่งออก Word" → the .docx downloads.
7. "ผลลัพธ์จริง (PDF)" → "สร้างหน้าจริง" → the same .docx goes to the renderer, the page image appears with the renderer named, no font substitution; the PDF downloads; after an edit the tab says the picture is out of date.
8. Memo, official letter, exam and lesson plan each open with their own layout, on desktop and on mobile.

## 6. Compared with the school's real order

Checked side by side against page 1 of a real order (kept private, not in the repository):

| Same | Different, and why |
|---|---|
| Garuda centred; คำสั่ง / ที่ / เรื่อง centred; dotted rule; opening paragraph ending "จึงแต่งตั้งคณะกรรมการดำเนินงาน ดังต่อไปนี้"; bold numbered committee; names in aligned columns; bold "มีหน้าที่" with the duty text wrapping under the list | **Paper and margins:** the original is Letter with 1-inch margins; new documents are A4 with the สารบรรณ margins (the school standard set in Phase 3) |
| | **Indent:** the original indents about 0.75 cm; the Default Style uses 2.5 cm as instructed |
| | **Numerals:** the original mixes Thai digits in the header with Arabic "1.1" in the list; the layout uses the document's numeral style throughout |
| | **Position column:** the original lists name and role only; the layout adds position + วิทยฐานะ/คศ. (switchable off per document) |
| | **Justification:** the original is Thai-distributed; the rendered picture is not — a LibreOffice limitation, see §8 |

## 7. Bundle impact

| Chunk | Phase 4 | Phase 4.2 |
|---|---|---|
| main `index.js` | 2,480.33 kB (gzip 679.20) | 2,496.11 kB (gzip 683.11) — **+15.8 kB (+3.9 kB gzip)** |
| `document-studio-page` (lazy) | 104.21 kB (gzip 27.91) | 176.32 kB (gzip 61.34) — the five layouts and the emblem (17 kB PNG) |
| `layout-docx` (lazy, on export/render) | — | 6.50 kB (gzip 2.81) |
| `document-center` (lazy) | 48.93 kB | 53.30 kB |

## 8. Known limitations

1. **Microsoft Word has not been run.** Everything was rendered with LibreOffice 24.2. The owner should open the attached .docx files in Word; the line breaks, the page breaks and the orphan control need that confirmation.
2. **LibreOffice does not support Thai Distributed justification**, so the rendered pictures have a ragged right edge where Word will fill the line.
3. **No hosted Rendering Service yet.** On Vercel Preview the "ผลลัพธ์จริง (PDF)" tab offers the Word download only. The contract and a local renderer exist; hosting is the owner's decision (Oracle VPS or other).
4. **TH SarabunPSK in the browser.** The on-screen preview uses it only when the device has it, and warns otherwise. No font file is in the repository.
5. **Orphan control inserts invisible characters** at the end of long paragraphs; searching for a word there in Word may not find it. It can be switched off per template.
6. **No school logo in the demo data**, so layouts that could show one have not been seen with one.
7. **`x-style` has no editing screen**; it is template data.
8. **Imported templates** still need a verified version before documents can be created from them; the fill-into-original export is covered by tests, not yet by a browser walk-through.
9. Carried over from Phase 4: Mode C export gate not wired, no highlight of the last change, no offline queue.

## 9. Remaining blockers

| # | Blocker | Who |
|---|---|---|
| 1 | Open the attached Word files in Microsoft Word and confirm layout, line breaks and the orphan control | Owner |
| 2 | Decide where the Rendering Service runs, then set `VITE_RENDER_SERVICE_URL` | Owner |
| 3 | The school's logo, and its real Word templates for an order / memo / letter if it prefers its own files over the native layouts | School |
| 4 | Decide how TH SarabunPSK reaches teachers' browsers (licence check first) | Owner |
| 5 | Migration 0036 (prepared in Phase 4) — still not installed | Owner |
