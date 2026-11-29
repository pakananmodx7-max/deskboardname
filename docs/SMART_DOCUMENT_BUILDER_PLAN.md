# Class N — Universal Smart Document Studio

แผนแม่บท (ฉบับปรับปรุงครั้งที่ 2) · โรงเรียนสักงามวิทยา · 28 พ.ย. 2569

> **สถานะ:** Phase 0A อนุมัติในหลักการ · Phase 0B ปรับแล้ว (ใช้ Supabase เดิม ไม่มี Staging — ADR-0011) · **Phase 1 เขียนเสร็จบน branch** — migration 0034 เตรียมไว้ **ยังไม่รันบน Production**, feature flag ปิด, ไม่ deploy Production
> Branch ทำงาน: `feature/universal-smart-documents`
> ห้าม push/merge เข้า Production branch `claude/classroom-management-ui-prototype-m8jk44`

เอกสารประกอบ:

| เอกสาร | เนื้อหา |
|---|---|
| [smart-documents/adr/](smart-documents/adr/README.md) | Architecture Decision Records (ADR-0001 … 0018) |
| [smart-documents/COMPONENT_REGISTRY.md](smart-documents/COMPONENT_REGISTRY.md) | Document Components: Committee, Exam, **Lesson Plan** (+ Package, Local Curriculum Registry) |
| [smart-documents/ERD.md](smart-documents/ERD.md) | Database ERD เบื้องต้น |
| [smart-documents/ENVIRONMENT_PLAN.md](smart-documents/ENVIRONMENT_PLAN.md) | สภาพแวดล้อมพัฒนา (ไม่มี Staging) และ runbook รัน migration 0034 |
| [smart-documents/ACCEPTANCE_CRITERIA.md](smart-documents/ACCEPTANCE_CRITERIA.md) | เกณฑ์ตรวจรับของแต่ละ Phase |
| [smart-documents/REQUIRED_INPUTS.md](smart-documents/REQUIRED_INPUTS.md) | ข้อมูลและไฟล์ต้นฉบับที่ต้องใช้เพิ่ม |
| [smart-documents/PHASE_0B_REPORT.md](smart-documents/PHASE_0B_REPORT.md) | ผล Phase 0B (รวมฉบับปรับ) |
| [smart-documents/PHASE_1_REPORT.md](smart-documents/PHASE_1_REPORT.md) | ผล Phase 1 — schema, migration, tests, preview, blockers |
| [smart-documents/PRODUCTION_RUNBOOK_0034.md](smart-documents/PRODUCTION_RUNBOOK_0034.md) | Phase 1.1 — ชุด SQL Production ของ 0034 (ติดตั้งแล้ว) |
| [smart-documents/PHASE_2_REPORT.md](smart-documents/PHASE_2_REPORT.md) | ผล Phase 2 — ทะเบียนบุคลากร ข้อมูลโรงเรียน โครงสร้างฝ่าย นำเข้า Excel และ Data Source Registry |
| [smart-documents/PRODUCTION_RUNBOOK_0035.md](smart-documents/PRODUCTION_RUNBOOK_0035.md) | Phase 2 — ชุด SQL Production ของ 0035 (ติดตั้งแล้ว) |
| [smart-documents/phase3/PHASE_3_REPORT.md](smart-documents/phase3/PHASE_3_REPORT.md) | **ผล Phase 3 — Template Fidelity Engine (PoC): สถานะ, ผลประเมิน 6 ด้าน, สิ่งที่ยังไม่ผ่าน** |
| [smart-documents/phase3/TECHNOLOGY_COMPARISON.md](smart-documents/phase3/TECHNOLOGY_COMPARISON.md) | เปรียบเทียบไลบรารี/แนวทาง DOCX, XLSX, PDF, Rendering |
| [smart-documents/phase3/FIDELITY_TEST_SUITE.md](smart-documents/phase3/FIDELITY_TEST_SUITE.md) | ชุดทดสอบ Fidelity และกรณีทดสอบ T1–T18 |
| [smart-documents/phase3/CAPABILITIES_AND_LIMITATIONS.md](smart-documents/phase3/CAPABILITIES_AND_LIMITATIONS.md) | ขีดความสามารถที่รองรับและข้อจำกัดที่ทราบ |
| [smart-documents/phase3/REAL_DOCUMENT_ANALYSIS.md](smart-documents/phase3/REAL_DOCUMENT_ANALYSIS.md) | ผลวิเคราะห์เอกสารจริง (ไม่มีข้อมูลบุคคล) |
| [smart-documents/phase3/RENDERING_ARCHITECTURE.md](smart-documents/phase3/RENDERING_ARCHITECTURE.md) | สถาปัตยกรรมบริการแปลงไฟล์ ฟอนต์ ความปลอดภัย (ข้อเสนอ) |
| [smart-documents/phase3/IMPLEMENTATION_PLAN.md](smart-documents/phase3/IMPLEMENTATION_PLAN.md) | แผนดำเนินงานที่เสนอหลัง PoC |
| [smart-documents/phase3/PHASE_4_INTERFACE_CONTRACT.md](smart-documents/phase3/PHASE_4_INTERFACE_CONTRACT.md) | **สัญญาอินเทอร์เฟซของ Phase 4 (10 ส่วน) และกติกาการส่งออก** |
| [smart-documents/phase3/TEMPLATE_VERIFICATION_STATUS.md](smart-documents/phase3/TEMPLATE_VERIFICATION_STATUS.md) | ทะเบียนสถานะการตรวจสอบแม่แบบ และรายการ Pending Verification |
| [smart-documents/phase3/FONT_PROVENANCE.md](smart-documents/phase3/FONT_PROVENANCE.md) | แหล่งที่มา รุ่น checksum และสัญญาอนุญาตของฟอนต์ (ไฟล์ฟอนต์ไม่อยู่ใน repo) |
| [smart-documents/phase3/PDF_THAI_TEXT_COMPARISON.md](smart-documents/phase3/PDF_THAI_TEXT_COMPARISON.md) | คุณภาพข้อความไทยใน PDF: engine เดิม / HarfBuzz / LibreOffice |

---

## 1. ขอบเขต (ปรับใหม่)

ระบบนี้ **ไม่ใช่ Smart Order Builder** แต่เป็น **Universal Document Platform** ของ Class N
สำหรับเอกสารทุกประเภท:

- คำสั่งราชการ, บันทึกข้อความ, หนังสือราชการ
- แบบฟอร์มข้อสอบ, กระดาษคำตอบ, ใบงาน
- แผนการจัดการเรียนรู้, แบบประเมิน, รายงาน
- แบบฟอร์มใหม่ในอนาคต (เพิ่มได้โดยไม่แก้ Core)

หลักการที่ผูกมัดการออกแบบ:

1. **Core ไม่รู้จักประเภทเอกสาร** — Document Engine รู้จักแค่ template, schema, field, repeatable block, data source และ command
   Committee Builder และ Exam Builder เป็น **Document Components** ที่เสียบเข้ากับ Engine ([ADR-0001](smart-documents/adr/0001-universal-document-core.md))
2. **รักษารูปแบบต้นฉบับเป็นอันดับหนึ่ง** — ไฟล์ต้นฉบับ (DOCX/XLSX/PDF) คือ Source Artifact
   ระบบแก้เฉพาะตำแหน่งที่ map ไว้ ไม่สร้างหน้ากระดาษใหม่จาก JSON ([ADR-0002](smart-documents/adr/0002-hybrid-template-fidelity.md))
3. **Hermes และ Manual Editor ใช้ทางเดียวกัน** — API, Document State และ Validation ชุดเดียว ([ADR-0004](smart-documents/adr/0004-document-command-api.md))
4. **งานที่คำนวณได้แน่นอนไม่เรียก LLM** — เปลี่ยนปี, เปลี่ยนวันที่, โยกย้ายรายชื่อ, ส่งออก เป็นคำสั่งธรรมดาของ Engine
5. **ไม่กระทบระบบเดิม** — ไม่แก้ `profiles`, RLS เดิม, ระบบห้องเรียน, Authentication, ระบบนักเรียน และ Hermes เดิม เว้นแต่จำเป็นและได้รับอนุมัติ

---

## 2. สรุปผลสำรวจระบบเดิม (ณ commit `da0a35b`)

| หัวข้อ | สิ่งที่พบ |
|---|---|
| Production | Vercel build จาก `claude/classroom-management-ui-prototype-m8jk44` → `krunameclass.com`; push = ขึ้น Production ทันที |
| Preview | ไม่มี `VITE_SUPABASE_PUBLISHABLE_KEY` → รัน demo mode; ไม่มีฐานข้อมูล staging |
| Stack | React 19, Vite 8, TypeScript 6, Tailwind 4, Radix, Supabase (Postgres+RLS, Auth, Storage, Edge Functions/Deno), PWA |
| คุณภาพ | Vitest 170 ไฟล์ / 2,994 tests ผ่าน; build ผ่าน; bundle หลัก 2.4 MB (route ยังไม่ lazy); ไม่มี CI |
| Export เดิม | `src/lib/export/thai-docx.ts` (docx), `thai-pdf.ts` (pdfmake + Sarabun) — **สร้างเอกสารใหม่** ไม่ได้รักษารูปแบบต้นฉบับ |
| บุคลากร | `profiles` มีแค่ `display_name, email, role`; ไม่มีคำนำหน้า ตำแหน่ง วิทยฐานะ คศ. ฝ่าย กลุ่มสาระ; ครูมองไม่เห็นครูคนอื่น; ไม่มีตารางโรงเรียน |
| สิทธิ์ | role `teacher/admin/student` กำหนดฝั่ง server; RLS แบบเจ้าของข้อมูลทั้งระบบ; ไม่มีสิทธิ์ระดับโรงเรียน |
| เอกสาร | Storage 4 buckets; Google Drive ต่อครู (`drive.file`); Document Center มีการ์ดแม่แบบแต่เป็น UI เท่านั้น |
| ทะเบียนคำสั่ง / ภาระงาน | ไม่มี |
| Hermes | เป็น agent ภายนอกที่รันบนเครื่องครู คุยผ่าน Telegram และเรียก Class N ผ่าน `mcp-bridge` → Edge Function `teacher-agent-tools` (12 tools); **เว็บแอปไม่มีแชตและไม่มี LLM backend** หน้า `/teacher/hermes` เป็นหน้าอธิบายความสามารถเท่านั้น |

ผลต่อแผน:

- ทะเบียนบุคลากรต้องสร้างใหม่ทั้งหมด ([ADR-0006](smart-documents/adr/0006-staff-directory.md))
- แผงกลาง "Hermes" ในหน้า Document Workspace ยังไม่มีช่องทางเชื่อมจากเบราว์เซอร์ถึง Hermes — เป็น blocker ของ Phase 6 ([ADR-0005](smart-documents/adr/0005-hermes-integration.md))
- ไลบรารี `xlsx` ที่มีอยู่ (SheetJS CE) เขียนไฟล์กลับโดยไม่รักษา style จึงใช้แก้ XLSX ต้นฉบับไม่ได้ ([ADR-0003](smart-documents/adr/0003-rendering-engine-selection.md))

---

## 3. สถาปัตยกรรมโดยรวม

```
┌────────────────────────── Document Workspace (UI) ──────────────────────────┐
│  คลังแม่แบบ/เอกสาร   │   Hermes panel          │  ตัวอย่างเอกสาร + เครื่องมือแก้ไข │
│                     │                         │  Dynamic Form ← Template Schema │
└──────────┬──────────┴───────────┬─────────────┴───────────────┬────────────────┘
           │                      │                             │
           ▼                      ▼                             ▼
   ┌──────────────────────────────────────────────────────────────────────┐
   │              Document Command API  (ทางเดียวของทุกการแก้ไข)             │
   │   set_field · add/move/remove_block_item · apply_source · shift_year  │
   │   clone_from · propose/accept/reject_change_set · export              │
   └───────────────┬──────────────────────────────────────┬────────────────┘
                   ▼                                      ▼
        ┌─────────────────────┐                ┌─────────────────────┐
        │  Document State      │                │  Validation          │
        │  data (JSON)         │◀──────────────▶│  JSON Schema + กฎของ │
        │  revisions (op log)  │                │  template/component  │
        └──────────┬──────────┘                └─────────────────────┘
                   ▼
   ┌──────────────────────────────── Document Engine ─────────────────────────┐
   │ Template Package = Source Artifact (ไฟล์ต้นฉบับ, hash) + Manifest          │
   │   Manifest = JSON Schema + Field Mapping + Repeatable Blocks + Formatters │
   │ Render strategies:  docx-patch │ xlsx-patch │ pdf-overlay │ native         │
   │ Components:  committee │ exam │ roster-table │ signature │ … (ลงทะเบียนเพิ่มได้) │
   │ Data Source Registry: staff │ students │ classrooms │ subjects │ semester │ school │ documents │
   └───────────────────────────────────────────────────────────────────────────┘

 Hermes (agent ภายนอกเดิม) ──MCP bridge──▶ teacher-agent-tools ──▶ Document Command API
```

รายละเอียดการตัดสินใจอยู่ใน ADR แต่ละฉบับ สรุปย่อ:

| ADR | การตัดสินใจ | สถานะ |
|---|---|---|
| 0001 | Core เป็นกลางต่อประเภทเอกสาร; ความสามารถเฉพาะทางเป็น Document Component | Accepted |
| 0002 | Hybrid: ไฟล์ต้นฉบับ + Manifest; แก้เฉพาะตำแหน่งที่ map; ห้าม regenerate ทั้งฉบับ | Accepted |
| 0003 | เลือก Rendering Engine | ตัดสินใน 0014/0015 (preview รอ Phase 4) |
| 0004 | Command API + Document State + Validation ชุดเดียวสำหรับ Hermes และ Manual Editor | Accepted |
| 0005 | ใช้ Hermes Agent Runtime เดิม (Gemini Flash + MCP Bridge เดิม) ไม่สร้าง runtime ซ้ำ; ความสามารถด้านเอกสารเป็นเป้าหมายของ Phase 6; ออกแบบให้เปลี่ยน LLM provider ได้ | Proposed (สำรวจ runtime ก่อนออกแบบขั้นสุดท้าย) |
| 0006 | Staff Directory เป็นตารางใหม่; ไม่แตะ `profiles`/RLS เดิม; โครงสร้างรองรับหลายโรงเรียน | Accepted |
| 0007 | Data Source Registry เป็นทางเดียวที่ template/Hermes ดึงข้อมูลระบบ | Accepted |
| 0008 | แยกการพัฒนา: branch ใหม่, Supabase Staging, feature flag ปิดเป็นค่าเริ่มต้น | Accepted |
| 0009 | Template Versioning + แม่แบบที่ "ตรวจสอบแล้ว" เก็บในฐานข้อมูล ไม่ใช่ในความจำของ agent | Accepted |
| 0010 | เลขไทย/อารบิกและวันที่เป็นชั้น formatter; ข้อมูลเก็บรูปแบบกลาง | Accepted |
| 0011 | ใช้ Supabase Project เดิมชุดเดียว; Preview เป็น Demo Mode เสมอ; ทดสอบ DB ด้วย PostgreSQL ในเครื่อง (แทนที่ข้อ 2–3 ของ 0008) | Accepted |
| 0012 | แบบข้อมูล Phase 1: ตาราง `smart_doc_*`, เขียนผ่าน RPC, สิทธิ์ owner/share/admin, agent จำกัดสิทธิ์ | Accepted (0034 ติดตั้งแล้ว) |
| 0013 | แบบข้อมูลทะเบียนบุคลากร/โรงเรียน/ฝ่ายงาน (Phase 2) | Accepted (0035 ติดตั้งแล้ว) |
| 0014 | Fidelity Engine: แก้ OOXML โดยตรง, จุดยึดแบบ bookmark/content control, block ซ้อน, เลขคำนวณ, PDF จัดประเภทก่อน, ชุดทดสอบสองชั้น | Accepted (แนวทาง) · Fidelity บนไฟล์จริงรอ .docx |
| 0015 | ส่งออก DOCX เป็นหลัก; Word→PDF ด้วย LibreOffice บน VPS (ข้อเสนอ); มาตรฐานฟอนต์ TH SarabunPSK 16 pt ไม่แทนฟอนต์อัตโนมัติ | Proposed / Accepted (ฟอนต์) |
| 0016 | โหมด A–E บน engine เดียว; ตัวตรวจ deterministic → Change Set; School Adaptation จากข้อมูล Phase 2 (รวมลบลายเซ็น/ตราจากไฟล์ + ประตูส่งออก); Template Learning ในฐานข้อมูล | Accepted |
| 0017 | แผนการจัดการเรียนรู้เป็น Document Component ตัวที่สาม; หัวข้อเปิด/ปิดได้ เลขจัดใหม่เอง; Learning Model เป็นข้อมูล; Local Curriculum Registry (ไม่ hardcode หลักสูตร); Lesson Plan Package | Accepted · ฐานข้อมูล Proposed |
| 0018 | Global Numbering Engine; Layout Overflow Detection (แจ้งเตือน ไม่ลดฟอนต์เอง); Font Policy; Template Capability Registry (Unverified / Partially / Verified / Limited); Renderer เปลี่ยนได้; Progressive Verification; Phase 4 Contract | Accepted |

---

## 4. UI/UX

- **ขยายเมนูเอกสารเดิม** (`/teacher/documents`) ไม่เพิ่มเมนูหลักใหม่: เพิ่มแท็บ/ทางเข้า "Document Studio"
  เส้นทางที่เสนอ: `/teacher/documents/studio` และ `/teacher/documents/studio/:documentId`
- **ใช้ Design System เดิมทั้งหมด**: `src/components/ui/*`, โทนสี, ไอคอน lucide, รูปแบบ dialog/sheet/toast เดิม
- โหลดแบบ lazy และซ่อนหลัง feature flag (ปิดเป็นค่าเริ่มต้น)

### 4.1 Document Workspace (desktop)

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│ ← เอกสาร   ชื่อเอกสาร  [ร่าง]                    [เลขไทย ▾] [ส่งออก ▾] [⤢ ขยาย]   │
├──────────────────┬───────────────────────────┬───────────────────────────────────┤
│ คลัง              │ Hermes ผู้ช่วย              │ ตัวอย่างเอกสาร      [ตัวอย่าง|แก้ไข]  │
│ [ค้นหา…]          │                           │ ┌───────────────────────────────┐ │
│ ▸ แม่แบบ           │  ข้อความ / ข้อเสนอการแก้ไข   │ │                               │ │
│   คำสั่ง · บันทึก   │  ┌──────────────────────┐ │ │   หน้ากระดาษตามต้นฉบับ         │ │
│   ข้อสอบ · ใบงาน   │  │ เปลี่ยน 3 จุด          │ │ │   (จุดที่แก้ไขถูกไฮไลต์)        │ │
│ ▸ เอกสารของฉัน     │  │ [ดูความต่าง] [ยอมรับ] │ │ │                               │ │
│ ▸ ปีที่แล้ว         │  └──────────────────────┘ │ └───────────────────────────────┘ │
│                  │                           │ Dynamic Form (จาก Template Schema) │
│                  │ [พิมพ์คำสั่ง…]             │ เรื่อง ____  วันที่ ____  ปี ____   │
└──────────────────┴───────────────────────────┴───────────────────────────────────┘
```

- สลับตำแหน่งแผงและขยายพื้นที่แก้ไขเอกสารเต็มจอได้ (แผงซ้าย/กลางพับได้)
- **Dynamic Form** สร้างจาก Template Schema โดยอัตโนมัติ ผู้ใช้ทั่วไปไม่ต้องออกแบบหน้ากระดาษ
- Component เฉพาะทาง (เช่น Committee Builder แบบลากวาง, Exam Builder) แสดงในพื้นที่แก้ไขเมื่อ schema ของแม่แบบประกาศใช้
- ทุกการแก้ไขของ Hermes มาเป็น "ข้อเสนอ" ให้ผู้ใช้ดูความต่างและยอมรับก่อน

### 4.2 มือถือ / แท็บเล็ต

- คอลัมน์เดียว สลับด้วยแท็บ `คลัง | ผู้ช่วย | เอกสาร`
- ไม่ใช้การลาก: ใช้ปุ่ม "เพิ่ม/ย้ายไป…" ผ่าน Sheet
- ตัวอย่างเอกสารย่อพอดีความกว้างจอ

---

## 5. Roadmap

เกณฑ์ตรวจรับแบบละเอียดอยู่ใน [ACCEPTANCE_CRITERIA.md](smart-documents/ACCEPTANCE_CRITERIA.md)

| Phase | ชื่อ | ผลลัพธ์หลัก |
|---|---|---|
| **0A** | Architecture Revision | แผนฉบับนี้, ADR, ERD, แผน staging, เกณฑ์ตรวจรับ (**อนุมัติในหลักการ**) |
| **0B** | Staging & Development Isolation | ~~Supabase staging~~ → ใช้ Supabase เดิม (ADR-0011); Preview = Demo Mode; feature flag; CI (**เสร็จ**) |
| **1** | Universal Document Core | ตาราง `smart_doc_*`, Command API, Document State, Validation, revisions, change sets, audit, Data Source Registry, โครง UI Document Studio (**เสร็จ · 0034 ติดตั้งแล้ว**) |
| **2** | Staff Directory & Data Source Registry | ทะเบียนบุคลากร + ประวัติตำแหน่ง + นำเข้า Excel; registry ของแหล่งข้อมูล (**เสร็จ · 0035 ติดตั้งแล้ว**) |
| **3** | Universal Template Fidelity Engine | Engine DOCX/XLSX/PDF, Field Mapping, Repeatable Blocks, Global Numbering, Overflow Detection, Font Policy, Capability Registry, Visual Regression, ตัวตรวจ deterministic, School Adaptation, โหมด A–E, Intent สำหรับ Hermes, Phase 4 Contract (**แนวทางได้รับอนุมัติ · ผ่านกับ DOCX จริง 1 ฉบับ + PDF จริง 6 ฉบับตามขอบเขตของแต่ละรูปแบบ · แม่แบบที่เหลือรับรองแบบค่อยเป็นค่อยไป — ดู TEMPLATE_VERIFICATION_STATUS**) |
| **4** | Dynamic Document Workspace | ตาม [Phase 4 Interface Contract](smart-documents/phase3/PHASE_4_INTERFACE_CONTRACT.md): นำเข้า+ติดจุดยึด, ฟอร์ม+บล็อก+เลขอัตโนมัติ, ตัวอย่าง, Validation Report, หน้าตรวจทาน Change Set, School Adaptation + ประตูส่งออก, สถานะการตรวจสอบแม่แบบ, **Dynamic Lesson Plan Form** (**พร้อมเริ่มเมื่อเจ้าของอนุมัติ — ไม่ต้องรอเอกสารทุกประเภท**) |
| **4.2** | Native Document Layout & Real Preview | แม่แบบในระบบ 5 ประเภท (คำสั่ง บันทึกข้อความ หนังสือราชการ ข้อสอบ แผนการสอน), ผูกข้อมูลบุคลากรอัตโนมัติ, Rendering Service (เตรียมไว้ ยังไม่ติดตั้งบน VPS) (**เสร็จ**) |
| **4.3** | Lightweight Document Editor | แก้ข้อความที่ผูกช่องบนหน้ากระดาษ, รูปแบบหน้าต่อเอกสาร, Template Settings, Undo/Redo, Autosave, Interactive Preview / Actual PDF Render — **ไม่มี Document Server** (ADR-0022) (**ยอมรับแล้ว 29 พ.ย. 2569**) |
| **5** | Committee Builder, Exam Builder & **Lesson Plan Builder** | สาม component บน Engine กลาง; Smart Staff Mapping; จัดรายชื่อตามฝ่ายงานปัจจุบัน; Learning Models; Lesson Plan Package; Local Curriculum Registry (ต้องมี migration — ขออนุมัติก่อน) · **5A Smart Committee Builder (ADR-0023), 5B Smart Exam Builder (ADR-0024) และ 5B.1 Bulk Exam Import & School Exam Layout (ADR-0025) และรอบปรับปรุงสุดท้าย (ความหนาแน่น กระชับ/มาตรฐาน/เว้นพื้นที่, เติมคอลัมน์ไม่เหลือที่ว่างเกินจำเป็น): อนุมัติแล้ว 29 พ.ย. 2569** · **5C Smart Lesson Plan Builder (ADR-0026) และ 5C.1 Bulk Learning Activity Import (ADR-0027): เสร็จ 29 พ.ย. 2569 รอเจ้าของตรวจใน Microsoft Word** · Local Curriculum Registry รอ migration · Phase 6 เริ่มหลังตรวจ 5C |
| **6A** | Universal Architecture Audit (Universal Hermes AI Secretary) | สำรวจ runtime/bridge/เครื่องมือเดิม 12 ตัว/ระบบคะแนน-SGS; Universal Tool Registry 66 เครื่องมือ (สัญญา+test); Permission Matrix; สถาปัตยกรรม (ADR-0028); Data Flow ตรวจงาน; Wireframe; Threat Model; เกณฑ์ 6B–6H; SQL ตรวจ Production — **เสร็จ 29 พ.ย. 2569 รอข้อมูลและการตัดสินของเจ้าของ** ([phase6/](smart-documents/phase6/PHASE_6A_REPORT.md)) |
| **6B** | Secure Universal Hermes Gateway | ผลตรวจ SQL ของ Production (drift เดียว: `students.avatar_path` จาก 0012; ตาราง `agent_*` มีระบบเสนอ→อนุมัติอยู่แล้ว) · baseline 0037 ตรง Production 137/137 แถว · migration 0038 (คิว, worker, kill switch, การอนุมัติบนตาราง `agent_*` เดิม, การป้องกันคะแนน, ประวัติคะแนน) พร้อม precheck/postcheck/rollback · Edge Function `hermes-gateway` + ตัวบังคับอนุมัติใน `teacher-agent-tools` (agent เขียนไม่ได้ ได้แต่เสนอ; หน้าเว็บเดิมเขียนได้ตามเดิม) · worker ต้นแบบ + Runtime Adapter (ไม่ผูกโมเดล) · [รายงาน](smart-documents/phase6/PHASE_6B_REPORT.md) · [ADR-0029](smart-documents/adr/0029-secure-hermes-gateway-and-server-side-approval.md) — **เขียนและทดสอบในเครื่องแล้ว · ยังไม่ติดตั้งที่ใด** · รอเจ้าของตรวจและผลตรวจ runtime/Production เพิ่ม ([Runbook](smart-documents/phase6/PHASE_6B_RUNBOOK.md)) · **6B.1 (Hardening):** ตัวตนของ agent ตัดสินจาก credential ไม่ใช่ Origin; agent session ที่ Auth server ออกเอง; ทดสอบกับ Edge Function/Auth/PostgREST ของจริงในเครื่อง 71 ข้อ ทั้ง HS256 และ ES256 ([รายงาน](smart-documents/phase6/PHASE_6B1_REPORT.md) · [ADR-0030](smart-documents/adr/0030-agent-identity-by-credential.md)) — การอนุมัติจะบังคับได้จริงเมื่อรหัสผ่านครูออกจากเครื่อง Hermes |
| **6C–6H** | ผู้ช่วยลอย · เอกสาร · นักเรียน/ห้องเรียน/งาน · ตรวจงานและคะแนน · การดำเนินการที่อนุมัติ · ความจำ/ค้นคว้า/ความปลอดภัย | ลำดับและเกณฑ์ผ่านใน [ACCEPTANCE_6B_6H](smart-documents/phase6/ACCEPTANCE_6B_6H.md) — ยังไม่เริ่ม — 6C รอ Gateway และการอนุมัติผ่านการตรวจของเจ้าของ |
| **6** | Hermes Document Integration | **พัฒนาความสามารถด้านเอกสารของ Hermes (ยังไม่มีในปัจจุบัน):** สำรวจ runtime/MCP Bridge จริง → Document Tools ตาม Intent Catalog → ช่องทางรับบริบทจากหน้า Class N → ค้นคว้า/ร่าง/เติมหน้าที่/ตรวจ ด้วย Gemini Flash (เปลี่ยน provider ได้) → Change Set เสมอ · **Hermes Lesson Plan Assistant** (ร่างสาระสำคัญ/KPA/กิจกรรม/Rubric, เชื่อมหลักสูตรท้องถิ่น, ตรวจความสอดคล้อง — ไม่สร้างรหัสตัวชี้วัด/สมรรถนะทางการ) |
| **7** | New Template Import & Intelligence | นำเข้าแบบฟอร์มใหม่ (รวมของโรงเรียนอื่น), วิเคราะห์โครงสร้าง, บันทึกสิ่งที่ยืนยันแล้ว (mapping, โครงสร้างฝ่าย, หน้าที่มาตรฐาน, กฎแทนที่, การจับคู่ตำแหน่ง) เป็น template version ใช้ซ้ำปีถัดไป |
| **8** | Document Registry, Workload & Production Readiness | ทะเบียนเลขที่เอกสาร, ภาระงาน, บริการแปลง PDF บน VPS, security review, แผน migration Production · **Storage Provider Adapter (Supabase Storage / Cloudflare R2) — ข้อเสนอ: [STORAGE_R2_PROPOSAL.md](smart-documents/phase8/STORAGE_R2_PROPOSAL.md)** |

**ข้อจำกัดที่ยอมรับแล้ว (29 พ.ย. 2569):** Interactive Preview ใช้แก้ไข · Actual PDF Render ใช้ตรวจหน้ากระดาษ · DOCX Export ใช้งานและแก้ต่อใน Microsoft Word
— การตัดคำภาษาไทยของเบราว์เซอร์ LibreOffice และ Word ต่างกัน จึงไม่ทำให้ Preview เหมือน Word ทุกพิกเซล ทุกช่องทางใช้ค่าการจัดหน้าชุดเดียว
(TH SarabunPSK 16 pt, ไม่แทรกอักขระที่มองไม่เห็น) · ไม่ติดตั้ง ONLYOFFICE · Rendering Service ยังไม่ติดตั้งบน VPS จนกว่าเจ้าของอนุมัติ
รายละเอียด: [ACCEPTANCE_CRITERIA.md § นโยบายผลลัพธ์เอกสาร](smart-documents/ACCEPTANCE_CRITERIA.md)

ลำดับขึ้นต่อกัน: migration ทุกไฟล์ผ่าน `scripts/verify-migrations-local.sh` ก่อน และรันบน Production เมื่อเจ้าของอนุมัติเท่านั้น · Phase 3 ต้องเสร็จก่อน Phase 4 (เพราะกำหนด engine) ·
Phase 6 เริ่มด้วยการสำรวจความสามารถจริงของ Hermes และ MCP Bridge (ADR-0005 §0) · **Phase 4 เริ่มได้โดยไม่ต้องรอเอกสารทุกประเภท** (แม่แบบที่ยังไม่มีไฟล์จริงมีสถานะ Pending/Unverified และรับรองเพิ่มผ่าน Class N) — รอคำอนุมัติเริ่มจากเจ้าของ

---

## 6. ความเสี่ยง

| # | ความเสี่ยง | ระดับ | แนวทางลด |
|---|---|---|---|
| 1 | push/merge เข้า Production branch โดยไม่ตั้งใจ | สูง | ทำงานบน `feature/universal-smart-documents` เท่านั้น; ขอเปิด branch protection ([ENVIRONMENT_PLAN](smart-documents/ENVIRONMENT_PLAN.md)) |
| 2 | Preview อ่าน/เขียนข้อมูล Production | สูง | build guard หยุด Preview ที่มี Supabase key; Preview ใช้ข้อมูลจำลองเท่านั้น; แบนเนอร์ PREVIEW |
| 3 | ไม่มี Staging: migration รันครั้งแรกบน Production | สูง | replay + RLS tests + rollback round-trip ในเครื่อง/CI; precheck/postcheck; backup ก่อนรัน; DB flag ปิดจนพร้อม; รันโดยเจ้าของหลังอนุมัติเท่านั้น |
| 4 | รูปแบบเอกสารเพี้ยนจากต้นฉบับ | สูง | Hybrid + Visual Regression กับเอกสารจริงก่อนเลือก engine |
| 5 | PDF ที่ตรงต้นฉบับต้องใช้ layout engine จริง (อาจต้องมีบริการแปลงไฟล์นอก Supabase) | สูง | ตัดสินใน Phase 3; ประเมินค่าใช้จ่าย ความเป็นส่วนตัว และทางเลือกที่ไม่ต้องมี server เพิ่ม |
| 6 | Hermes เข้าถึงจากเบราว์เซอร์ไม่ได้ | สูง | spike ใน Phase 6; ระบบต้องใช้งานได้ครบโดยไม่มี Hermes |
| 7 | ไม่มีข้อมูลบุคลากรเริ่มต้น | สูง | นำเข้า Excel + ตรวจซ้ำ/ไม่ครบ |
| 8 | ข้อมูลส่วนบุคคลของบุคลากรและนักเรียน (PDPA) | กลาง | เก็บเท่าที่จำเป็น; RLS ระดับโรงเรียน; staging ใช้ข้อมูลสังเคราะห์เท่านั้น |
| 9 | แก้ `profiles`/RLS เดิมแล้วกระทบ policy กว่า 30 จุด | สูง | ตารางใหม่ทั้งหมด; `school_members` แยก |
| 10 | แม่แบบที่ map ผิดทำให้ข้อมูลลงผิดตำแหน่ง | กลาง | สถานะ `verified` ต้องผ่านคนตรวจ + identity test ก่อนใช้ |
| 11 | ฟอนต์ไม่ตรง (TH Sarabun New/PSK ไม่มีในเครื่องหรือใน engine) | กลาง | ทดสอบฟอนต์ใน Phase 3; ฝังฟอนต์ใน PDF |
| 12 | Hermes แก้เอกสารผิดหรือเกินคำสั่ง | กลาง | ทุกการแก้ของ agent เป็น change set ที่ต้องยอมรับ; บันทึก actor ทุก revision |
| 13 | แก้เอกสารเดียวกันพร้อมกัน (ผู้ใช้กับ Hermes) | กลาง | revision ลำดับเดียว + optimistic lock |
| 14 | เลขที่เอกสารซ้ำ | กลาง | ออกเลขใน RPC + lock + unique constraint (Phase 8) |
| 15 | Bundle ใหญ่ขึ้น | กลาง | lazy route + dynamic import ของ engine |
| 16 | ผลทดสอบในเครื่องไม่ครอบคลุม GoTrue/PostgREST/Storage API | กลาง | ระบุใน ADR-0011; postcheck ตรวจ grant/policy จริงหลังรัน; ทดสอบผ่านเว็บหลังเปิด flag เฉพาะผู้ทดสอบ |
| 17 | Vercel token ที่เคยวางในแชต | สูง | เจ้าของลบ token นั้นใน Vercel |

---

## 7. Blockers ปัจจุบัน

1. **ไฟล์ Word (.docx) ต้นฉบับ** — ได้รับคำสั่ง 4 ฉบับเป็น **PDF** (28 พ.ย. 2569) ใช้วิเคราะห์โครงสร้างและทดสอบ "เปลี่ยนปี" ได้ แต่การเพิ่ม/ลดรายชื่อและการพิสูจน์ Fidelity เต็มรูปแบบต้องใช้ไฟล์ .docx; ยังไม่ได้รับไฟล์ข้อสอบและ Excel
2. ~~อนุมัติ migration 0034~~ — **ติดตั้งบน Production แล้ว 28 พ.ย. 2569** ([PRODUCTION_RUNBOOK_0034.md](smart-documents/PRODUCTION_RUNBOOK_0034.md))
3. **Hermes** — ยืนยันแล้ว: มี Hermes Agent Runtime + Gemini Flash + MCP Bridge เดิม; ความสามารถด้านเอกสารยังไม่มี (เป้าหมาย Phase 6); ยังต้องสำรวจ: รันที่ใด, รับงานนอก Telegram ได้หรือไม่, วิธีตั้ง provider
7. **ฟอนต์** — มาตรฐาน TH SarabunPSK 16 pt; เครื่องทดลองติดตั้งแล้วจาก mirror สาธารณะ — ต้องยืนยันชุดไฟล์ที่โรงเรียนใช้ และตัดสินว่าเก็บฟอนต์ไว้ที่ใด; ฟอนต์ Microsoft (Angsana/Cordia New) ที่ปนในเอกสารจริง render ในระบบไม่ได้
4. **รายชื่อบุคลากร** — ระบบนำเข้า Excel พร้อมแล้ว (Phase 2) แต่ยังต้องมีไฟล์จริงและผู้รับผิดชอบยืนยันข้อมูล
6. ~~อนุมัติ migration 0035~~ — **ติดตั้งบน Production แล้ว 28 พ.ย. 2569** และเพิ่มเจ้าของเป็น `school_admin` แล้ว [PRODUCTION_RUNBOOK_0035.md](smart-documents/PRODUCTION_RUNBOOK_0035.md)
5. **ผู้มีสิทธิ์** — ใครเป็นผู้ดูแลโรงเรียน ผู้จัดทำเอกสาร และผู้ลงนาม

รายการเต็มอยู่ใน [REQUIRED_INPUTS.md](smart-documents/REQUIRED_INPUTS.md)
