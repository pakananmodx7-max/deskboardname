# Phase 3 — Universal Template Fidelity Engine: รายงานผล

28 พ.ย. 2569 · branch `feature/universal-smart-documents`

> **สรุปสถานะ: Proof of Concept เสร็จ — Phase 3 ยัง "ไม่ผ่านทั้งหมด"**
>
> - ✅ engine ทำงานตามหลักการ Hybrid (เก็บต้นฉบับ แก้เฉพาะจุดที่ map) และผ่านชุดทดสอบทั้งเชิงโครงสร้างและภาพ**กับเอกสารจำลอง** ด้วยฟอนต์ TH SarabunPSK จริง
> - ✅ กับ**เอกสารจริง 4 ฉบับ** (PDF): เปลี่ยนเฉพาะปีได้โดยส่วนอื่นไม่เปลี่ยนแม้แต่พิกเซลเดียว และตัวตรวจพบข้อผิดพลาดจริงในต้นฉบับ
> - ⛔ ไฟล์จริงที่ได้รับเป็น PDF ไม่ใช่ .docx → การเปลี่ยนชื่อ เพิ่ม/ลด/ย้ายบุคลากร และการจัดหน้าใหม่ **ยังไม่ได้พิสูจน์กับเอกสารจริง**
> - ⛔ ยังไม่ได้เปิดผลลัพธ์ใน Microsoft Word จริง และยังไม่มีการตรวจด้วยคนของโรงเรียน
>
> ไม่มีการแก้ Production, ไม่มี migration ใหม่, feature flag ปิด, ไม่ merge · **ยังไม่เริ่ม Phase 4**

## 1. สิ่งที่ส่งมอบ

| Deliverable | อยู่ที่ |
|---|---|
| Technology Comparison | [TECHNOLOGY_COMPARISON.md](TECHNOLOGY_COMPARISON.md) |
| Proof of Concept | `src/features/smart-documents/fidelity/` (ดูข้อ 2) |
| Fidelity Test Suite | [FIDELITY_TEST_SUITE.md](FIDELITY_TEST_SUITE.md) + ไฟล์ `*.test.ts` และ `lab/` |
| Rendering Architecture | [RENDERING_ARCHITECTURE.md](RENDERING_ARCHITECTURE.md) |
| Supported Capabilities / Known Limitations | [CAPABILITIES_AND_LIMITATIONS.md](CAPABILITIES_AND_LIMITATIONS.md) |
| ผลวิเคราะห์เอกสารจริง (ไม่มีข้อมูลบุคคล) | [REAL_DOCUMENT_ANALYSIS.md](REAL_DOCUMENT_ANALYSIS.md) |
| Updated ADRs | 0002, 0003, 0005 (ปรับ) · 0014, 0015, 0016 (ใหม่) |
| Proposed implementation plan | [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) |
| Master Plan / Acceptance Criteria | ปรับแล้ว |
| ภาพ Original / Rendered / Difference ของเอกสารจริง | ส่งให้เจ้าของโดยตรง (ไม่อยู่ใน repo) |

## 2. โครงสร้างโค้ด (ยังไม่ถูกโหลดจากหน้าใดของแอป)

```
src/features/smart-documents/fidelity/
  xml/lossless.ts            XML model ที่ serialize กลับได้เหมือนเดิมทุกไบต์
  package.ts                 เปิด/บันทึก OOXML package, SHA-256
  docx/paragraph.ts          ข้อความของย่อหน้าข้าม run, แบ่ง run, แทนข้อความคงรูปแบบ
  docx/anchors.ts            จุดยึด: bookmark / content control, ช่วงของ block
  docx/instrument.ts         ต้นฉบับ → สำเนาที่ติดจุดยึด (ต้นฉบับไม่ถูกแก้)
  docx/fill.ts               สำเนาที่ติดจุดยึด + ค่า → เอกสาร (block ซ้อน, รายงานการเปลี่ยน)
  docx/inspect.ts, compare.ts  ตรวจโครงสร้าง / เปรียบเทียบ รูปแบบ-เนื้อหา-โครงสร้าง
  xlsx/patch.ts, inspect.ts  เขียนค่าลงเซลล์ รักษาสูตร/รูปแบบ; เปรียบเทียบ
  pdf/inspect.ts, fill.ts    จัดประเภท PDF; เติมฟอร์ม; วางทับพื้นที่คงที่
  binding.ts                 ข้อมูลเอกสาร + mapping (ตาราง 0034) → ค่าของ engine; เลขลำดับคำนวณ
  analysis/order-outline.ts  วิเคราะห์โครงสร้างคำสั่งจากตำแหน่งข้อความ
  checks/                    ตัวตรวจ deterministic: เลขลำดับ, คำสั่งแต่งตั้ง, ข้อสอบ, ตัวช่วยภาษาไทย
  adaptation.ts              School Adaptation, Smart Staff Mapping, ตรวจข้อมูลตกค้าง
  modes.ts                   โหมด A–E และการแนะนำโหมด
  intents.ts                 Intent ของ Hermes/Manual Editor → Change Set (คำสั่งเดิมของ ADR-0004)
  learning.ts                สิ่งที่ยืนยันแล้ว → Template Version
  testing/                   ตัวสร้างเอกสารจำลอง (ข้อมูลสมมติ) และแม่แบบของมัน
  lab/                       ห้องทดลอง render (LibreOffice/poppler) — รันมือ, อ่าน/เขียนนอก repo
```

ผลต่อระบบเดิม: **ไม่มี** — ไม่มีไฟล์เดิมของแอปถูกแก้, ไม่มี route ใหม่, bundle หลักไม่เปลี่ยน, ไม่มี migration
devDependencies ใหม่ (ชุดทดสอบ/ห้องทดลองเท่านั้น): `@cantoo/pdf-lib`, `fontkit`, `pngjs`, `@types/pngjs`, `@expo-google-fonts/sarabun`

## 3. ผลทดสอบ

| ชุด | ผล |
|---|---|
| Structural (CI) — lossless XML, instrument, identity, ปี, วันที่, บุคคล, เพิ่ม/ลด/ย้าย, ข้อสอบ, ตาราง, content control, XLSX, PDF, binding, ตัวตรวจ, adaptation, intents, modes, learning, analyzer | ✅ 67 tests / 6 ไฟล์ |
| Visual Lab — เอกสารจำลอง, TH SarabunPSK 16 pt, LibreOffice 24.2 | ✅ 9 กรณี (ตารางล่าง) |
| เอกสารจริง — เปลี่ยนปีบน PDF | ✅ 4/4 ฉบับ: 0 พิกเซลนอกช่องปี |
| เอกสารจริง — วิเคราะห์โครงสร้าง + ตัวตรวจ | ✅ รันครบ 4 ฉบับ (ผลใน REAL_DOCUMENT_ANALYSIS) |
| Typecheck / Lint / Build | ✅ |

### Visual Lab (เอกสารจำลอง)

| กรณี | หน้า ก่อน→หลัง | พิกเซลที่ต่าง (หน้า 1) | บรรทัดเดิมที่ตรงตำแหน่งเดิม | บรรทัดเดิมที่เลื่อนอย่างเดียว | บรรทัดที่**รูปแบบ**เปลี่ยน |
|---|---|---|---|---|---|
| คำสั่ง: identity | 1→1 | **0** | 33/33 | 0 | 0 |
| คำสั่ง: เปลี่ยนปี | 1→1 | 0.02% | 29/29 | 0 | 0 |
| คำสั่ง: เปลี่ยนวันที่ | 1→1 | 0.11% | 32/32 | 0 | 0 |
| คำสั่ง: เปลี่ยนบุคคล | 1→1 | 0.17% | 32/32 | 0 | 0 |
| คำสั่ง: เพิ่ม 12 คน | 1→1 | 5.1% | 15/32 | 17 | 0 |
| คำสั่ง: เพิ่ม 40 คน | 1→2 | 4.2% | 26/33 | 7 | 0 |
| ข้อสอบ: identity | 1→1 | **0** | 26/26 | 0 | 0 |
| ข้อสอบ: เพิ่ม 7 ข้อ / เหลือ 1 ข้อ / แก้เซลล์ตาราง | 1→1 | 1.1% / 0.4% / 0.1% | ทั้งหมด | 0 | 0 |
| คุณภาพการจัดวาง: ชื่อพอดีคอลัมน์ / เกินคอลัมน์ | — | — | แถวที่บทบาทหลุดแนว: **0 / 1 (ตรวจพบ)** | | |
| แบ่งหน้า 10–60 รายชื่อ | 1→3 | — | ชื่อ–ตำแหน่งผู้ลงนามอยู่หน้าเดียวกันทุกกรณี; แถวหลุดแนว 0 | | |
| Excel: แก้ 3 เซลล์ | 1→1 | — | สูตรคำนวณใหม่ถูก (43→50, 86%→100%), รูปแบบเดิม | | 0 |
| ฟอร์ม PDF ภาษาไทย | — | — | ข้อความเป็นไทย ฝัง THSarabunPSK; ⚠️ วรรณยุกต์ลอย | | |

## 4. ผลประเมิน 6 ด้าน

| ด้าน | ผล | เหตุผลสั้น ๆ |
|---|---|---|
| Structural Fidelity | ✅ จำลอง · ⛔ จริง | ต้องมี .docx จริง |
| Visual Fidelity | ✅ จำลอง · ✅ จริงเฉพาะ "เปลี่ยนปีบน PDF" | กรณีอื่นบนเอกสารจริงยังไม่ได้ทดสอบ |
| Thai Font Fidelity | ✅ ผ่าน LibreOffice · ⚠️ ข้อความที่วาดลง PDF โดยตรง | pdf-lib ไม่ทำ shaping เต็ม → วรรณยุกต์ลอย; ตัวเลข/วันที่ไม่มีปัญหา |
| Layout Quality | ✅ เมื่อข้อมูลพอดีคอลัมน์ · ⚠️ ชื่อยาวเกินคอลัมน์ทำให้แถวเสีย | ตรวจพบได้แล้ว ยังไม่เตือนล่วงหน้า (L-1) |
| Content Completeness | ✅ ตัวตรวจ deterministic · ⛔ การเติมเนื้อหา | รอ Hermes (Phase 6) |
| Export Quality | ✅ DOCX/XLSX/PDF เปิดและอ่านกลับได้ ฝังฟอนต์จริง · ⛔ ยังไม่ได้ทดสอบใน Microsoft Word | ต้องให้ผู้ใช้ของโรงเรียนเปิด/พิมพ์ |

## 5. ข้อจำกัดที่มาจาก PDF Engine / Rendering Environment และทางเลือก

| ข้อจำกัด | สาเหตุ | ทางเลือก |
|---|---|---|
| เพิ่ม/ลดรายชื่อบนเอกสารจริงไม่ได้ | ไฟล์จริงเป็น PDF — PDF ไม่มีการไหลของข้อความ | **ขอไฟล์ .docx** (แนะนำ) · หรือโรงเรียนเปิด PDF ใน Word → บันทึก .docx → ตรวจเอง แล้วส่งมา |
| วรรณยุกต์ลอยเมื่อวาดข้อความไทยลง PDF | pdf-lib ใช้ตำแหน่ง glyph เริ่มต้น ไม่ใช้ตาราง GPOS ของฟอนต์ | เพิ่ม HarfBuzz (P-1) · หรือให้บริการ LibreOffice เป็นผู้ render ข้อความ · ระหว่างนี้จำกัด overlay ไว้ที่ตัวเลข/วันที่ |
| ฟอนต์ Angsana New / Cordia New ในเอกสารจริง | ลิขสิทธิ์ Microsoft — ติดตั้งในเครื่อง render ไม่ได้ | ปรับเป็น TH SarabunPSK ตอนนำเข้า (คำสั่ง L-2) · หรือคงไว้และใช้ Word ของผู้ใช้เป็นผู้สร้าง PDF |
| PDF จาก LibreOffice อาจแบ่งบรรทัดต่างจาก Word | คนละ layout engine | ส่งออก DOCX เป็นทางหลัก · เทียบกับ Word เมื่อได้ไฟล์คู่ (A-2) · Microsoft Graph เป็นทางเลือกถ้ามี M365 |
| ข้อความจาก PDF บางไฟล์สระอำเพี้ยน | ตาราง ToUnicode ของ PDF ที่ Word 2013 สร้าง | มีตัวซ่อมสำหรับการวิเคราะห์; ใช้ .docx เพื่อความแม่นยำ |
| ไฟล์ฟอนต์ TH SarabunPSK มาจาก mirror สาธารณะ | ไม่มีฟอนต์ในเครื่องทดลองตั้งแต่ต้น | เจ้าของยืนยัน/ส่งชุดฟอนต์ที่โรงเรียนใช้ |

## 6. ความปลอดภัยของข้อมูล

- เอกสารจริง 4 ฉบับ, ผลวิเคราะห์ที่มีชื่อบุคคล และภาพเปรียบเทียบ อยู่ในพื้นที่ทำงานส่วนตัวของเซสชัน **ไม่อยู่ใน repository**
- ก่อน commit ตรวจ diff ทั้งหมดเทียบกับรายชื่อ/นามสกุลที่ปรากฏในเอกสารจริง — ไม่พบ (ชื่อผู้อำนวยการที่เจ้าของให้ใส่เป็นค่าเริ่มต้นตั้งแต่ Phase 2 เป็นข้อยกเว้นเดิม และไม่ได้เพิ่มใน Phase 3)
- automated tests ใช้ชื่อสมมติทั้งหมด
- ยังไม่นำเข้าฐานข้อมูลบุคลากรจริง (ตามที่แจ้ง)

## 7. Remaining Blockers

| # | Blocker | ใครปลดล็อก |
|---|---|---|
| 1 | **ไฟล์ .docx ต้นฉบับ** ของคำสั่งที่ส่ง PDF มา (อย่างน้อย 2–3 ฉบับ) | โรงเรียน |
| 2 | ไฟล์ข้อสอบ (DOCX) และแบบฟอร์ม Excel จริง | โรงเรียน |
| 3 | ผู้ใช้ของโรงเรียนเปิดผลลัพธ์ใน Word และพิมพ์เทียบ | โรงเรียน |
| 4 | ยืนยันชุดฟอนต์ TH SarabunPSK และตัดสินที่เก็บฟอนต์; แนวทางสำหรับ Angsana/Cordia New | เจ้าของ |
| 5 | ตรวจภาพ Original / Rendered / Difference และคุณภาพการจัดวาง ก่อนอนุมัติให้เริ่ม Phase 4 | เจ้าของ |
| 6 | ตั้งตัวแปร Vercel Preview ของ branch (ค้างจาก Phase 1) เพื่อดู Studio/ทะเบียนบน Preview | เจ้าของ |
| 7 | Hermes: สำรวจ runtime/MCP Bridge จริง (งานแรกของ Phase 6) | เจ้าของ + ทีม |
| 8 | ค้างเดิม: ลบ Vercel token ที่เคยวางในแชต, branch protection, การปิดสมัครครูระดับฐานข้อมูล (0028) | เจ้าของ |
