# Phase 1 — Universal Document Core: รายงานผล (รวม Phase 0B ฉบับปรับ)

วันที่ 28 พ.ย. 2569 · branch `feature/universal-smart-documents` · commit งานหลัก `2cb505e`
สถานะ: **Migration 0034 ติดตั้งบน Production แล้ว (28 พ.ย. 2569; postcheck ผ่าน 15/15, P11 ตรง B1) · feature flag ปิด · ไม่ได้ merge/deploy Production** — รายละเอียด: [PRODUCTION_RUNBOOK_0034.md §0.0](PRODUCTION_RUNBOOK_0034.md)

## 1. Commit

| Commit | เนื้อหา |
|---|---|
| `5d7ad50` | Phase 0A — แผนและ ADR |
| `be1dbb2`, `1591fab` | Phase 0B เดิม (staging) |
| `2cb505e` | Phase 0B ฉบับปรับ + Phase 1 Document Core |
| (commit นี้) | รายงาน Phase 1 |

Production branch `claude/classroom-management-ui-prototype-m8jk44` ยังอยู่ที่ `da0a35b`

## 2. ไฟล์ที่เปลี่ยนแปลง

### ใหม่

| กลุ่ม | ไฟล์ |
|---|---|
| Migration | `supabase/migrations/0034_smart_documents_core.sql` |
| Checks | `supabase/checks/0034_precheck.sql`, `0034_postcheck.sql`, `0034_rollback.sql` |
| SQL test | `supabase/tests/0034_smart_documents_core.sql` |
| Core (TS, ใช้ได้ใน Deno) | `src/features/smart-documents/core/` — `types`, `json-path`, `schema`, `reducer`, `numerals`, `diff`, `data-sources`, `command-catalog`, `index` |
| API | `src/features/smart-documents/api/` — `document-api`, `store`, `supabase-store`, `memory-store`, `app-data-sources` |
| Demo | `src/features/smart-documents/demo/` — `demo-templates`, `demo-store` |
| UI | `src/features/smart-documents/ui/` — `document-studio`, `studio-panels`, `dynamic-form`, `document-preview`, `import-source-dialog`, `studio-entry-card`, `studio-labels` |
| Page | `src/pages/teacher/documents/document-studio-page.tsx` (lazy) |
| Tests | `core/core.test.ts`, `api/document-api.test.ts`, `ui/studio-ui.test.ts` |
| Docs | `adr/0011-single-supabase-project.md`, `adr/0012-phase1-data-model.md`, `ENVIRONMENT_PLAN.md`, รายงานนี้ |

### ไฟล์เดิมที่แก้ (เพิ่มบรรทัดเท่านั้น ยกเว้น import 1 บรรทัดใน router)

| ไฟล์ | การเปลี่ยนแปลง |
|---|---|
| `src/app/router.tsx` | route `documents/studio` แบบ lazy เฉพาะเมื่อ `ENABLE_SMART_DOCUMENTS` |
| `src/features/document-center/document-center-view.tsx` | prop `studioEntry` (optional) แสดงใต้ header |
| `src/pages/teacher/documents/document-center-page.tsx` | ส่ง `StudioEntryCard` เมื่อ flag เปิด |
| `src/lib/feature-flags.ts`, `src/vite-env.d.ts`, `.env.example` | flag/ตัวแปร (Phase 0B) |
| `src/App.tsx`, `package.json` | banner และ `prebuild` guard (Phase 0B) |

### ลบ (ไม่เคยถูกรันที่ใด)

`supabase/staging/01_mark_as_staging.sql`, `supabase/staging/02_seed_synthetic.sql`, `supabase/checks/assert_staging.sql`

ไม่มีการแก้: `supabase/migrations/0001–0033`, `profiles`/`students`/`classrooms`/`assignments`, Authentication, ระบบนักเรียน, Hermes (`supabase/functions/`, `mcp-bridge/`, `src/features/hermes/`)

## 3. Database Schema

รายละเอียด: [ERD.md](ERD.md) · [ADR-0012](adr/0012-phase1-data-model.md)

| ความสามารถที่ขอ | ที่อยู่ใน schema |
|---|---|
| Document Categories | `smart_doc_categories` (10 หมวด: คำสั่ง บันทึกข้อความ หนังสือราชการ ข้อสอบ กระดาษคำตอบ ใบงาน แผนการสอน แบบประเมิน รายงาน อื่น ๆ) |
| Original Source Files | `smart_doc_source_files` + bucket `smart-doc-sources` (DOCX/XLSX/PDF, SHA-256, แก้ไม่ได้) |
| Document Templates | `smart_doc_templates` (private/shared/system) |
| Template Versions | `smart_doc_template_versions` (draft → in_review → verified → retired; เนื้อหาล็อกเมื่อพ้น draft) |
| Dynamic Field Schema | `smart_doc_template_versions.field_schema` (+ `repeatable_blocks`, `formatters`, `data_bindings`) |
| Field Mapping | `smart_doc_field_mappings` (content control, bookmark, cell, defined name, AcroForm, พิกัด PDF, native slot) |
| Document Drafts | `smart_doc_documents` (draft/final/cancelled, `head_seq`) |
| Revision History | `smart_doc_revisions` (append-only, `data_after` ทุกฉบับ) + `smart_doc_change_sets` |
| Data Source Registry | สัญญาใน `core/data-sources.ts` + แหล่งข้อมูล `semester`/`classrooms`/`subjects`/`students` ผ่าน service เดิม (RLS เดิม) |
| Document Permissions | RLS + `smart_doc_template_shares`/`smart_doc_document_shares` + RPC |
| Audit Logs | `smart_doc_audit_log` (append-only, trigger/definer เท่านั้น) |

## 4. Migration

| รายการ | ค่า |
|---|---|
| ไฟล์ | `0034_smart_documents_core.sql` |
| สถานะ | **เตรียมไว้ ยังไม่รันบน Production** — รออนุมัติ |
| สิ่งที่เพิ่ม | 11 ตาราง, 27 policy (public) + 3 policy (storage), 1 bucket, ฟังก์ชัน `smart_doc_*`, แถว `smart_doc_settings.enabled = false` |
| สิ่งที่ไม่แตะ | ตาราง/แถว/policy/ฟังก์ชันเดิมทั้งหมด |
| Rollback | `0034_rollback.sql` — ปฏิเสธถ้า flag เปิดหรือ bucket มีไฟล์; ทดสอบแล้วว่าคืนสภาพเดิมตรงทุกตัวนับ |
| ขั้นตอนรัน | [ENVIRONMENT_PLAN.md §4](ENVIRONMENT_PLAN.md) |

## 5. Test Results

| ชุดทดสอบ | ผล |
|---|---|
| Migration replay 0001–0034 บน PostgreSQL 16 + shim | ✅ |
| 0034 precheck → apply → postcheck (P1–P10) + baseline ตารางเดิมไม่เปลี่ยน | ✅ |
| Rollback → precheck: baseline ตรงกับก่อน apply | ✅ |
| Postcheck 0030–0033 หลังมี 0034 | ✅ |
| SQL regression `0034_smart_documents_core.sql` | ✅ 55 assertions + การตรวจ error อีกหลายสิบจุด |
| Vitest ทั้งหมด | ✅ 175 ไฟล์ / 3,057 tests (Smart Documents 44 + guard/environment 19 เพิ่มจาก Production) |
| Lint | ✅ 0 error (warning 85 รายการมีอยู่เดิม ไม่มีในไฟล์ใหม่) |
| Typecheck + build | ✅ studio แยก chunk lazy 78 kB; bundle หลัก +3.8 kB (gzip +1.2 kB) |
| CI (GitHub Actions) บน `2cb505e` | ✅ ทั้ง 2 jobs |
| Browser (Chromium) build แบบ Preview + flag เปิด | ✅ ใช้ฉบับปีที่แล้ว → เลื่อนปี, แก้ผ่าน Dynamic Form, ประวัติ, ยอมรับข้อเสนอ Hermes, มือถือไม่มี horizontal scroll, ไม่มี page error |

ครอบคลุมตามที่ขอ:

| หัวข้อ | ทดสอบที่ใด |
|---|---|
| Database isolation | SQL §10 (ตารางเดิมนับเท่าเดิม, ไม่มี policy ใหม่บนตารางเดิม), baseline ใน verify script |
| RLS | SQL §2–§6, §8–§9: anon/นักเรียน/ครูอีกคน/admin/viewer/editor |
| Document permissions | SQL: share viewer/editor, เจ้าของเท่านั้น finalize/cancel/delete, agent จำกัดสิทธิ์ |
| Template versioning | SQL §3, §5: ล็อกเนื้อหา, กฎรับรอง, v2 คัดลอก mapping; Vitest: verified เท่านั้น |
| Draft lifecycle | SQL §6–§7, Vitest `document-api.test.ts`: conflict, finalize, cancel, delete, clone, restore |
| Feature flag | SQL §1 (DB flag ปิด = ปิดทุกอย่าง), Vitest (UI flag ปิด, route/entry gated) |
| Regression Document Center | Vitest: render ไม่เปลี่ยนเมื่อไม่มี entry + test เดิมของ Document Center ผ่านทั้งหมด |

**ข้อจำกัดของผลทดสอบ:** shim ไม่ใช่ Supabase จริง — ไม่ได้ทดสอบ GoTrue, PostgREST, Storage API, Realtime (ADR-0011)

### Bug ที่พบและแก้ระหว่างทดสอบ

1. การตรวจ `jsonb_typeof(x) <> 'string'` ให้ผล NULL เมื่อไม่มี key → คำสั่งที่ไม่มี `type` หลุดผ่าน; CHECK ของตารางก็ผ่านค่า NULL — แก้เป็นการเทียบแบบ NULL-safe
2. `INSERT … RETURNING` ถูก SELECT policy ปฏิเสธ เพราะฟังก์ชันสิทธิ์มองไม่เห็นแถวที่กำลังเพิ่ม — ตรวจ `owner_id` ก่อน
3. admin รับรองแบบฟอร์ม `shared` ไม่ได้ตามกฎที่ตั้งใจ — ให้ admin เป็น editor ของ shared/system
4. reducer สร้างรายการใน array ที่ไม่มีอยู่ได้ (ข้อเสนอที่ล้าสมัยจะเขียนลงตำแหน่งผิด) — บังคับให้ตำแหน่งกลางทางต้องมีอยู่จริง

## 6. Preview URL

`https://deskboardname-git-feature-universal-sma-5d15f7-pakananmodx7-max.vercel.app` (URL ประจำ branch, มี Vercel Authentication)

- Vercel build ของ `2cb505e`: **สำเร็จ** (ตรวจผ่านสถานะ commit บน GitHub)
- Preview ทำงาน **Demo Mode** (ไม่มี Supabase key)
- **ยังไม่เห็น Document Studio** จนกว่าจะเพิ่มตัวแปร Preview เฉพาะ branch นี้ 2 ตัว (ข้อ 7.1) แล้ว Redeploy
- Vercel API ใช้ไม่ได้แล้วจากเซสชันนี้ (403 ทุก endpoint) จึงตั้งตัวแปรและอ่าน build log แทนไม่ได้

## 7. Remaining Blockers

> **อัปเดต Phase 1.1:** blocker 2 (migration) → ชุด SQL พร้อมใน [PRODUCTION_RUNBOOK_0034.md](PRODUCTION_RUNBOOK_0034.md) รออนุมัติ ·
> blocker 3 (allowlist) → **ไม่ทำ** ตามที่เจ้าของตัดสิน (ผู้ใช้คนเดียว, ใช้ flag ส่วนกลาง) ·
> blocker 4 (server-side validation) → **ปิดแล้ว**

| # | Blocker | ใครปลดล็อก | ผลกระทบ |
|---|---|---|---|
| 1 | ตั้งตัวแปร Vercel: **Settings → Environment Variables → Add** · Environment: **Preview** · Branch: `feature/universal-smart-documents` · `VITE_ENABLE_SMART_DOCUMENTS=true` และ `VITE_APP_ENV=preview` → Redeploy | เจ้าของ | เห็น Studio บน Preview |
| 2 | อนุมัติและรัน migration 0034 บน Production ตาม runbook | เจ้าของ | ใช้กับข้อมูลจริงไม่ได้จนกว่าจะรัน |
| 3 | ไม่มีกลไกเปิด DB flag เฉพาะบัญชีทดสอบ (flag เป็นระดับระบบ) | ตัดสินใจ | ทดสอบกับข้อมูลจริงต้องเปิดให้ทุกครูที่มี UI flag หรือเพิ่ม allowlist ใน migration ถัดไป |
| 4 | ฝั่ง server ยังไม่ตรวจ `data` เทียบ schema (ADR-0012 §7) | Phase 4/6 | ต้องปิดก่อนเปิดให้ Hermes เขียน |
| 5 | Vercel token ของเซสชันใช้ไม่ได้ (403) และ token ที่เคยวางในแชตยังต้องลบ | เจ้าของ | ตรวจ build log/ตั้งตัวแปรผ่าน API ไม่ได้ |
| 6 | Branch protection ของ Production branch | เจ้าของ | push ผิด branch ยังทำได้ |
| 7 | ไฟล์ต้นฉบับจริง (Phase 3), รายชื่อบุคลากร (Phase 2), Hermes runtime R1–R8 (Phase 6) | โรงเรียน/เจ้าของ | Phase ถัดไป |
| 8 | Docker ไม่พร้อม → ยังไม่ได้ทดสอบกับ Supabase Local | ทีม | ข้อจำกัดใน ADR-0011 |

## 8. Acceptance (Phase 1)

| เกณฑ์ (ACCEPTANCE_CRITERIA.md) | ผล |
|---|---|
| migration + precheck/postcheck/rollback (ทดสอบ rollback) | ✅ ในเครื่อง/CI · ⏳ Production รออนุมัติ |
| Command API เป็นทางเดียวที่แก้ `data` | ✅ ไม่มี UPDATE grant; RPC เท่านั้น |
| reducer/validator ชุดเดียว ใช้ได้ทั้งเบราว์เซอร์และ Edge Function | ✅ ฝั่งเบราว์เซอร์ · ⏳ Edge Function (ข้อ 7.4) |
| ทุก command เป็น revision พร้อมผู้กระทำ; ย้อนสถานะได้ | ✅ |
| `base_seq` เก่าถูกปฏิเสธ | ✅ |
| change set เสนอ → ยอมรับ/ปฏิเสธ | ✅ |
| แม่แบบ ≥ 3 ประเภทโดยไม่มีโค้ดเฉพาะประเภทใน Core | ✅ 5 ประเภท (คำสั่ง, บันทึกข้อความ, ข้อสอบ, ใบงาน, แผนการสอน) |
| Core ไม่อ้างถึงคณะกรรมการ/ข้อสอบ | ✅ (ชื่อดังกล่าวอยู่เฉพาะใน demo templates) |
| RLS: คนอื่น/นักเรียนเข้าถึงไม่ได้ (มี test) | ✅ |
| demo mode ใช้งานได้ | ✅ |
