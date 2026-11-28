# Phase 4 Interface Contract

28 พ.ย. 2569 · โค้ด: `src/features/smart-documents/fidelity/contracts/phase4.ts` (types ที่ compile ผ่านจริง) · การตัดสินใจ: [ADR-0018](../adr/0018-phase3-hardening.md)

สัญญานี้คือสิ่งที่หน้าจอ Dynamic Document Workspace เรียกใช้ ฟังก์ชันที่ทำงานจริงมีอยู่แล้วใน `fidelity/` และ `core/` (ระบุไว้ในตาราง)
หน้าจอขึ้นกับสัญญา ไม่ขึ้นกับประเภทเอกสาร — เพิ่มแบบฟอร์มใหม่ไม่ต้องแก้สัญญาหรือ Core Engine

**กฎร่วมทุกบริการ**
1. ไฟล์ต้นฉบับไม่ถูกแก้ — การเขียนทุกครั้งเป็น Document Command หรือ Template Version ใหม่
2. สิ่งที่กฎหรือ Hermes เสนอ มาในรูป Proposal / Change Set ที่ผู้ใช้ยอมรับหรือปฏิเสธ
3. ไม่สร้างข้อมูลเอง: ค่าที่ฐานข้อมูลไม่มี = `null` พร้อมสถานะ `input`
4. ไม่มีการแก้รูปแบบอัตโนมัติ (ฟอนต์ กระดาษ ขนาดอักษร) โดยผู้ใช้ไม่ได้เลือก

| # | สัญญา | หน้าที่ | ฟังก์ชันที่มีแล้ว | สิ่งที่ Phase 4 ต้องสร้าง |
|---|---|---|---|---|
| 1 | `TemplateImportService` | วิเคราะห์ไฟล์ที่อัปโหลด (ประเภท โปรไฟล์ ย่อหน้า รูป ความต่างจากมาตรฐาน ฟอนต์ โรงเรียนต้นทาง โหมดที่แนะนำ ข้อมูลที่สกัดได้) → Import Options ตามที่เลือก → ติดจุดยึดในสำเนา → บันทึกเป็นแม่แบบ `draft` | `inspectDocx/Pdf/Xlsx`, `detectDocumentProfile`, `detectFormatDeviations`, `applyImportOptions`, `evaluateFontPolicy`, `listDocxImages`, `detectSourceSchool`, `analyzeOrderRows`, `analyzeExamParagraphs`, `instrumentDocx` | หน้าจออัปโหลด + หน้าจอติดจุดยึด (เลือกข้อความ → ช่อง/บล็อก/ตัวนับ); เรียก RPC ของ 0034 เพื่อเก็บไฟล์และ mapping |
| 2 | `FieldEditorService` | ฟอร์มสร้างจาก field schema; ทุกการแก้เป็น Document Command; ค่าจาก Data Source Registry | `ui/dynamic-form.tsx`, `validateData`, `createDocumentApi`, `createAppDataSources` | ชนิดช่องเพิ่ม: เลือกจาก registry, ติ๊กหลายรายการ, `SectionToggle` (เปิด/ปิดหัวข้อ), ข้อความยาวจัดรูปแบบ, รูป/ไฟล์แนบ |
| 3 | `RepeatableBlockService` | โครงบล็อก (ซ้อน/ตัวนับ), เพิ่ม-ลบ-ย้าย-โอน, เลขที่แสดงในฟอร์มคำนวณเสมอ | `manifestFor`, `renderDataFor`, `assignStarts`, คำสั่ง `*_block_item` | ตัวแก้ไขรายการแบบลากวาง; แสดงเลขที่คำนวณ |
| 4 | `PreviewService` | สร้างไฟล์จากต้นฉบับ; ตัวอย่างเร็ว (ประมาณ); ตัวอย่างจริงจาก renderer ถ้ามี; ต้นฉบับสำหรับเทียบ | `fillDocx`, `patchXlsx`, `fillPdfForm`, `overlayPdf`, `rendering/contract.ts` | ตัวแสดง DOCX เป็น HTML (ติดป้าย "ตัวอย่างโดยประมาณ"); ปุ่มดาวน์โหลด; ช่องเสียบ renderer |
| 5 | `RepairService` | ชุดตรวจตามโปรไฟล์; ข้อเสนอแก้แบบ deterministic; รายการที่รอ Hermes | `checkCommitteeDocument`, `checkExamDocument`, `applyFixes`, `renumber` | หน้าจอรายการข้อค้นพบ + ปุ่ม "แก้ที่แก้ได้แน่นอน" |
| 6 | `SchoolAdaptationService` | บริบทโรงเรียนจาก Phase 2; แผนแทนที่ + slot บุคลากรตามบทบาท; การตัดสินใจรายรูป; ประตูส่งออก | `planSchoolAdaptation`, `listDocxImages`, `removeDocxImages`, `replaceDocxImage`, `checkAdaptationExport`, `findResidualSchoolData` | ตัวอ่าน `SchoolContext` จาก registry; หน้าจอเลือกบุคลากรต่อ slot; หน้าจอตัดสินรูป |
| 7 | `ChangeSetService` | เสนอ/ดู/ยอมรับ/ปฏิเสธ; ดูก่อน-หลังโดยไม่บันทึก — รูปเดียวกันทั้งจากกฎและจาก Hermes | change sets ของ 0034, `intents.ts`, `applyCommand`, `diffData` | แผงตรวจทาน Before/After แยก 4 กลุ่มการเปลี่ยนแปลง |
| 8 | `ValidationService` → `ValidationReportView` | รวม: เนื้อหา (ชุดตรวจ), schema, layout (preflight + หลัง render), ฟอนต์, ประตู Mode C, จำนวนการเปลี่ยนแปลง 4 กลุ่ม, รายการที่**บล็อก**การส่งออก | `summarize`, `validateData`, `preflightDocxLayout`, `render-checks`, `evaluateFontPolicy`, `compareDocx` | หน้า Validation Report; ตัววัดฟอนต์ในเบราว์เซอร์ |
| 9 | `TemplateVerificationService` | สถานะรายความสามารถ; รันกรณี Fidelity บนไฟล์ของแม่แบบ; บันทึกการยืนยันของคน; รายการ Pending | `buildCapabilityRegistry`, `deriveCapabilities`, กรณีใน `lab/real-docx-lab` (ย้ายตรรกะมาเรียกในเบราว์เซอร์) | ที่เก็บหลักฐาน (ดูข้างล่าง); หน้าจอสถานะแม่แบบ + ปุ่มยืนยัน |
| 10 | `ExportService` | ตัดสินว่าส่งออกได้หรือไม่พร้อมเหตุผล/ป้ายกำกับ; DOCX/XLSX ส่งออกได้เสมอ; PDF ตาม renderer และนโยบายฟอนต์; finalize | `chooseRenderer`, `evaluateFontPolicy`, RPC finalize ของ 0034 | ปุ่มส่งออก + ป้าย ("ตัวอย่าง", "มีการแทนฟอนต์", สถานะแม่แบบ) |

## กติกาการส่งออก (`ExportService.canExport`)

| เงื่อนไข | DOCX / XLSX | PDF |
|---|---|---|
| มีข้อผิดพลาดระดับ `error` ของ schema หรือชุดตรวจ | เตือน ให้ยืนยันก่อน | เหมือนกัน |
| Mode C และประตูส่งออกยังไม่ผ่าน (ลายเซ็น/ตรา/ชื่อโรงเรียนเดิม) | **ห้ามส่งออก** | **ห้ามส่งออก** |
| เอกสารใช้ฟอนต์ที่ Rendering Environment ไม่มี | ส่งออกได้ (Word ของผู้ใช้ render) | ไม่มีผลที่รับรอง — แนะนำส่งออก DOCX; ถ้าผู้ใช้ยืนยัน PDF จะติดป้าย "มีการแทนฟอนต์" |
| ไม่มี renderer | ส่งออกได้ | ไม่มี — ให้ผู้ใช้บันทึกเป็น PDF จาก Word |
| แม่แบบยัง Unverified / Partially Verified / Limited Support | ส่งออกได้ พร้อมป้ายสถานะ | เหมือนกัน |
| ข้อค้นพบ layout (ชื่อล้นคอลัมน์ ฯลฯ) | เตือนพร้อมทางเลือก; ไม่แก้เอง | เหมือนกัน |

## สิ่งที่ต้องมี migration (ยังไม่เขียน — ขออนุมัติใน Phase 4)

| เรื่อง | ข้อเสนอ |
|---|---|
| หลักฐานการตรวจสอบแม่แบบ | ตาราง `smart_doc_template_evidence` (version_id, capability, kind, result, ref, created_by, created_at) — append-only, RLS ตามสิทธิ์แม่แบบ |
| ผลตรวจล่าสุดของเอกสาร | เก็บใน revision ล่าสุดเป็น jsonb (หรือคำนวณใหม่ทุกครั้ง — ไม่ต้องมีตาราง) |
| Local Curriculum Registry | ADR-0017 (ก่อน Phase 5) |

ไม่ต้องมี migration: จุดยึด, บล็อก, ตัวนับ (`repeatable_blocks[].numbering`), สิ่งที่เรียนรู้จากเอกสารที่ยืนยันแล้ว (`field_schema` default, `data_bindings`) — ใช้คอลัมน์ของ 0034

## ลำดับงานที่เสนอสำหรับ Phase 4

1. นำเข้า DOCX → วิเคราะห์ → Import Options → ติดจุดยึด → แม่แบบ `draft` (สัญญา 1, 9)
2. ฟอร์ม + บล็อก + เลขอัตโนมัติ → สร้างไฟล์จากต้นฉบับ → ดาวน์โหลด DOCX (สัญญา 2, 3, 4, 10)
3. Validation Report + preflight + หน้าตรวจทาน Change Set (สัญญา 5, 7, 8)
4. School Adaptation + ประตูส่งออก (สัญญา 6)
5. Dynamic Lesson Plan Form เป็นแม่แบบแรกที่ใช้ `SectionToggle` (ADR-0017)

ทุกข้อทำบน `feature/universal-smart-documents`, UI อยู่หลัง feature flag เดิม, Preview เป็น Demo Mode
