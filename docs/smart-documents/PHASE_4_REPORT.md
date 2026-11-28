# Phase 4 — Universal Dynamic Document Workspace: Results Report

28 Nov 2569 · branch `feature/universal-smart-documents`

**Status:**
- Nothing was merged or deployed to Production. The Production branch is untouched.
- No migration was run on Production. **0036 is prepared only** ([RUNBOOK_0036](PRODUCTION_RUNBOOK_0036.md)).
- Both feature flags are still off (`VITE_ENABLE_SMART_DOCUMENTS`, `smart_doc_settings.enabled`).
- No real document, real staff data or font file entered the repository.

Decisions: **[ADR-0019](adr/0019-phase4-workspace.md)**. Criteria: [ACCEPTANCE_CRITERIA §Phase 4](ACCEPTANCE_CRITERIA.md).

## 1. What was delivered

| Requirement | Where |
|---|---|
| **Document Center:** new document, template library with verification status, import a form, my documents, recent, drafts, search, filter by type | `ui/document-center.tsx` → `/teacher/documents/studio` |
| **Workspace:** desktop = form / assistant + checks / preview, draggable and keyboard-resizable splitter, collapsible assistant, full-screen preview; mobile = one column with tabs, no forced drag & drop | `ui/workspace-layout.tsx`, `ui/document-studio.tsx` |
| **Dynamic Form** for every field kind: text, long text, rich text, number, date, dropdown, checkbox, multi-select, staff/course/classroom/signer pickers, image, table, repeatable lists, nested groups, optional sections | `ui/dynamic-form.tsx`, `ui/field-inputs.tsx`, `ui/rich-text.ts` |
| **Four document types, one engine:** official appointment order (divisions, sub-divisions, people, position, คศ., committee role, duties, dates, year, objectives), exam, lesson plan, memo — plus a worksheet template | `templates/built-in.ts`, `templates/shared.ts` |
| **Smart Lesson Plan form** per ADR-0017, with the local-curriculum and career sections switchable on and off; no invented indicator or competency codes | `templates/built-in.ts` (`lesson_plan`) |
| **Template Import:** original preview, file analysis, font detection, page-size detection, field mapping, Template Capability Report, Import Options, working modes A–E, save as a draft template | `ui/template-import.tsx`, `fidelity/analyze-import.ts`, `import/save-template.ts` → `/teacher/documents/import` |
| **Preview & Validation:** structure / original / rendered tabs, zoom 60–160 %, page navigation, missing fields, layout and font findings, "fix what can be fixed safely", revision history, undo | `ui/preview-frame.tsx`, `ui/validation-panel.tsx`, `validation/build-report.ts` |
| **Template verification:** per-capability status, evidence history, recording a test result and a reviewer's sign-off | `ui/verification-dialog.tsx`, migration 0036 |
| **DOCX export** from the schema (A4, TH SarabunPSK 16 pt, tables, rich-text runs) | `export/native-docx.ts` |
| **Browser font check:** measured, never assumed; layout numbers marked approximate when a font is missing | `fidelity/fonts/browser.ts`, `fidelity/fonts/installed.ts` |

**Hermes:** the panel reviews and decides Change Sets through the existing Document Command API. It calls **no model** and shows no simulated connection. The runtime is Phase 6 (ADR-0005).

## 2. What the screens will not claim

| Rule from the brief | How it is kept |
|---|---|
| ห้ามแสดง HTML Preview ว่าเป็นผล Render จริง | The structure tab says in words that it is **not** the real layout. The "ผลลัพธ์จริง" tab is deliberately empty: "ยังไม่มีบริการแปลงไฟล์ในระบบ" plus a Word export button. |
| ห้ามแสดงว่า PDF ทุกประเภทสามารถแก้ไขโครงสร้างได้ | The import screen lists the per-format limits before any editing. PDF: only the file's own form fields can be filled; adding or removing names/questions and re-laying out pages is impossible — ask for the Word original. Excel: cell values yes, inserting/deleting rows not yet. |
| การ Verified ต้องได้รับการยืนยันจากผู้มีสิทธิ์ | A synthetic test never raises a status. A real-file test alone gives "ตรวจสอบบางส่วน". "ตรวจสอบแล้ว" needs a human sign-off, and the RPC refuses one from anyone who is not a school `editor`/`school_admin` (or an admin). A later failing real test takes the status back down. |
| ฟอนต์: ห้ามใช้ฟอนต์ทดแทนโดยไม่แจ้ง / การวัดเป็นค่าประมาณหากฟอนต์ไม่พร้อม | Font presence is confirmed by measuring, not by `document.fonts.check`. A missing font is reported with the choices (keep the original and export DOCX / convert to the school standard / install a licensed copy). The validation panel carries the note that the measurement is approximate, and the import screen says the browser is not a certified rendering environment. |
| ยังไม่ต้องสร้าง Local Curriculum Registry / ห้ามสมมติรหัสตัวชี้วัด | The local-curriculum and career sections are optional sections the teacher fills in. No indicator or competency code is generated anywhere. |
| ห้ามสร้าง Document Engine ซ้ำ | Every edit is an existing Document Command; the form, the preview, the checks and the export all read the same Template Schema. No new command type was added. |

## 3. Database

**No migration was run.** Migration **0036** (prepared) adds one append-only evidence table, one view and three functions:

| Object | Purpose |
|---|---|
| `smart_doc_template_verifications` | version, capability, kind of test, result, renderer, the fonts actually used, the file tested, reviewer, date, evidence, note |
| `smart_doc_record_verification(...)` | the only write path; refuses a human sign-off from a non-reviewer |
| `smart_doc_verification_status(version)` | status per capability, computed from the evidence (the same rule as the TypeScript side) |
| `smart_doc_can_review_template(version)` | whether the signed-in user may sign off |
| `smart_doc_template_verification_summary` | one row per version and capability, for lists |

It stores **no status column**, seeds nothing, adds no bucket, and touches no existing table. Files, checksums and the run order are in [PRODUCTION_RUNBOOK_0036.md](PRODUCTION_RUNBOOK_0036.md).

Saving an imported template needs **no new migration**: it uses the insert policy on `smart_doc_templates`, `smart_doc_create_template_version()`, the draft-only update policy on versions and the mapping insert policy that 0034 already has. Version 1 stays `draft`, so an imported template cannot create documents until someone verifies it.

## 4. Test results (changed parts and their direct integration)

| Suite | Result |
|---|---|
| Vitest: smart-documents + document-center | ✅ 20 files / **295 tests** (14 skipped — the manual fidelity lab) |
| New: `import/import.test.ts` (analysis, draft template, anchored copy, original untouched, Import Options) | ✅ 6 tests |
| New: `ui/workspace-ui.test.ts` (rich text, form field kinds, validation panel, preview honesty, layout, Document Center, import screen, native DOCX) | ✅ 16 tests |
| New: `api/document-api.test.ts` → verification rules + native capability reporting | ✅ 4 tests |
| Local migrations: scenarios `full` and `prod` — precheck → apply → postcheck → rollback → precheck → re-apply → second run refused, for 0034, 0035 **and 0036** | ✅ both scenarios |
| SQL `0036_template_verification.sql` | ✅ **17 assertions** (synthetic never verifies · real file alone is partial · a non-reviewer cannot sign off · a reviewer's sign-off verifies and records who · a later failure reverts · append-only even for a privileged role · constraints and whitelists · RLS for other teachers, students and anon · flag off closes everything · summary view and audit log) |
| SQL 0034 / 0035 (regression) | ✅ 60 / 47 assertions |
| Typecheck (`tsc -b`) · oxlint on the changed folders | ✅ clean |
| Build | ✅ see §5 |
| Chromium, Preview-style build with the flag on (demo data) | ✅ see §6 |

## 5. Bundle impact

| Chunk | Before (5bbdacf) | After | Loaded when |
|---|---|---|---|
| main `index.js` | 2,475.55 kB (gzip 677.56) | 2,480.33 kB (gzip 679.20) | always — **+4.78 kB (+1.64 kB gzip)** |
| `index.css` | 117.89 kB (gzip 20.18) | 120.97 kB (gzip 20.57) | always — +3.09 kB |
| `document-studio-page` | 69.70 kB (gzip 18.68) | 104.21 kB (gzip 27.91) | opening the Studio |
| `document-center` | — | 48.93 kB (gzip 12.44) | opening the Studio |
| `document-import-page` | — | 19.62 kB (gzip 5.71) | opening the import page |
| `analyze-import` (zip + PDF + fontkit) | — | 580.07 kB (gzip 252.97) | **only when the user picks a file to analyse** |

The heavy readers stay behind a lazy import inside the callbacks, so a teacher who opens the import page and leaves downloads nothing of it.

## 6. Browser check (Chromium, demo build like Preview)

Desktop 1440×900 and mobile 390×844. **No page error and no console error in any step; horizontal overflow on mobile = 0 px.**

1. Document Center: the four starters, the tabs (ล่าสุด / ฉบับร่าง / เอกสารของฉัน / คลังแม่แบบ), search, the type filter and the import link.
2. Template library: every template shows its verification status in words (never a percentage).
3. Verification dialog: 11 capabilities with their status, the evidence history and the recording form.
4. The status rule, live: synthetic test → "ยังไม่ได้ตรวจสอบกับไฟล์จริง" · real-file test → "ตรวจสอบบางส่วน" · reviewer's sign-off → "ตรวจสอบแล้ว".
5. Workspace: form, assistant (ตรวจเอกสาร / Hermes / ประวัติ), preview; the splitter, the collapse and the full-screen preview all work.
6. The "ผลลัพธ์จริง" tab shows the honest empty state and the Word export button.
7. Word export: the download is a valid .docx (zip) built from the schema.
8. Import, end to end with a **synthetic** .docx: analysis (profile `appointment_order`, A4, 21 paragraphs, fonts, SHA-256) → font policy with the browser caveat → capability report → Import Options → the five working modes → marking "๒๕๖๘" in paragraph 3 as the field "ปีการศึกษา" → saved as a draft template, with the message that it is "ยังไม่ได้ตรวจสอบกับไฟล์จริง".
9. Mobile: the Document Center, the workspace tabs and the import page all work in one column with no horizontal scrolling.

**Limitation:** this is the demo build, not real Supabase. GoTrue, PostgREST, Storage uploads and the 0036 RPCs were exercised only against the local shim and the in-memory store.

## 7. Known limitations

1. **No rendering service.** There is no picture of the real page inside Class N. The authoritative output is the exported DOCX opened in the user's Word (ADR-0016). Visual regression against real templates waits for a renderer.
2. **Imported PDFs stay limited.** Only existing form fields can be filled; structure cannot be changed. The screens say so before any editing.
3. **Excel import:** cell values only; inserting or deleting rows is not supported yet.
4. **Mode C export gate** (refuse to export while another school's signature or seal is still present) exists in the engine but is not yet wired to the export button in the workspace.
5. **No highlight of the just-changed spot** in the preview; differences are visible in the history panel and in a Change Set's diff.
6. **No offline queue.** Every command is saved to the server immediately; a dropped connection surfaces as an error, not as a local draft.
7. **Fonts.** The browser is not a certified rendering environment; font version and licence are reported as unknown, and no font file is in the repository.
8. **Verification evidence on Production** needs 0036 to be installed. Until then, recording works only in Demo Mode (in memory, per tab).

## 8. Remaining blockers

| # | Blocker | Who unblocks it |
|---|---|---|
| 1 | Set the Vercel Preview variables for this branch (`VITE_ENABLE_SMART_DOCUMENTS=true`, `VITE_APP_ENV=preview`) so the Studio and the import page appear on Preview | Owner |
| 2 | Decide whether to install migration 0036 (precheck → migration → postcheck are ready) | Owner |
| 3 | The school's real .docx/.xlsx templates, so fidelity and capability statuses can be proven on real files | School |
| 4 | A person with the right to confirm results (school `editor`/`school_admin`), so a template can reach "ตรวจสอบแล้ว" | Owner / school |
| 5 | Decide how TH SarabunPSK reaches the browser (licence check before serving it as a web font) | Owner |
| 6 | Rendering service (Oracle VPS or another host) for real-page images and visual regression | Owner |
| 7 | Revoke the Vercel token pasted into the chat earlier; branch protection on the Production branch | Owner |
| 8 | Hermes runtime and Local Curriculum Registry — Phase 5/6 | Owner / school |
