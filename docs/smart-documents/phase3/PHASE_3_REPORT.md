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

## 00. รอบที่ 3 — Final Hardening & Phase 4 Readiness (28 พ.ย. 2569)

เจ้าของอนุมัติแนวทาง Hybrid Document Engine และการรักษาไฟล์ต้นฉบับโดยตรงแล้ว รอบนี้เก็บงาน 7 ข้อก่อนเข้า Phase 4 และรับข้อกำหนด Smart Lesson Plan

### ส่วนที่ผ่าน

| ข้อ | ผล | หลักฐาน |
|---|---|---|
| 1. Global Numbering Engine | ✅ ตัวนับข้ามเซลล์/ตาราง/บล็อก, เริ่มใหม่ต่อตอน, ลำดับการอ่าน, เลขไทย/อารบิก/ก ข ค ง — ใช้กับข้อสอบ ตัวเลือก คณะกรรมการ ฝ่ายหลัก/ย่อย รายชื่อ หน้าที่ | CI 13 tests · **ไฟล์ Word จริง**: 20 ข้อใน 5 บล็อก 3 เซลล์ → เพิ่ม/ลดแล้วเลขไม่ซ้ำและต่อเนื่อง; เติมค่าเดิมยังเหมือนต้นฉบับทุกพิกเซล |
| 2. Layout Overflow Detection | ✅ ชื่อเกินคอลัมน์, บทบาทตกบรรทัด, ตารางกว้างเกินหน้า (ก่อน render); ส่วนลงนามแยกหน้า, เนื้อหาล้นขอบ, จำนวนหน้า (หลัง render); ข้อความ PDF เกินพื้นที่ · ไม่ลดขนาดฟอนต์เอง | CI 10 tests · ห้องทดลอง: ผลทำนายจาก metrics ฟอนต์จริงตรงกับ LibreOffice |
| 3. Font Policy | ✅ แจ้งเตือน + ทางเลือก 3 ทาง; ไม่ดาวน์โหลด/แจกจ่ายฟอนต์ที่ไม่มีสิทธิ์; บันทึกแหล่งที่มา/รุ่น/checksum/สัญญาอนุญาตของ TH SarabunPSK | [FONT_PROVENANCE](FONT_PROVENANCE.md) · ไฟล์ฟอนต์ไม่อยู่ใน GitHub |
| 4. Template Capability Registry | ✅ 11 ความสามารถ + Fidelity Verification Status; Unverified / Partially Verified / Verified / Limited Support; ไม่มีการระบุ 100% | CI 5 tests · [TEMPLATE_VERIFICATION_STATUS](TEMPLATE_VERIFICATION_STATUS.md) |
| 5. Rendering Architecture | ✅ สัญญา `DocumentRenderer` (เปลี่ยน renderer ได้); DOCX เส้นทางหลัก; HarfBuzz; flatten; LibreOffice เป็นตัวเลือก | `rendering/contract.ts` · ยังไม่ติดตั้ง VPS |
| 6. Progressive Verification | ✅ เอกสารที่ยังไม่ได้รับ = Pending Verification; ขั้นตอนรับรองทีละแม่แบบผ่าน Class N | ทะเบียนสถานะ |
| 7. Phase 4 Interface Contract | ✅ 10 สัญญา เป็น types ที่ compile ผ่าน + กติกาการส่งออก | [PHASE_4_INTERFACE_CONTRACT](PHASE_4_INTERFACE_CONTRACT.md) |
| Smart Lesson Plan (ข้อกำหนดเพิ่ม) | ✅ บันทึกใน Master Plan, [Component Registry](../COMPONENT_REGISTRY.md), [ADR-0017](../adr/0017-lesson-plan-and-local-curriculum.md), Acceptance Criteria · ✅ กรณีทดสอบความยืดหยุ่น: หัวข้อเปิด/ปิด เลขจัดใหม่เอง โดยไม่แก้ core | CI 6 tests · PDF จริง 19 หน้า: รู้จำโปรไฟล์, เปลี่ยนปี 0 พิกเซลนอกช่อง |

### ส่วนที่ยังต้องทดสอบ / ยังไม่ผ่าน

| เรื่อง | สถานะ | ต้องมี |
|---|---|---|
| คำสั่งแต่งตั้งบนไฟล์ Word จริง (รายชื่อแบบ tab, เพิ่ม/ลด/ย้ายกรรมการ) | Pending | ไฟล์ .docx |
| School Adaptation บนไฟล์ Word จริงของโรงเรียนอื่น (ลบลายเซ็น/ตรา, แทนตรา) | Pending — ผ่านกับไฟล์จำลอง | ไฟล์ .docx + ไฟล์ตราความละเอียดสูง |
| Excel | Pending Verification | ไฟล์ .xlsx จริง |
| แผนการจัดการเรียนรู้เป็นแม่แบบจริง | Limited Support (มีแต่ PDF) | ไฟล์ .docx |
| เทียบ LibreOffice กับ PDF ที่ Word สร้าง | ยังไม่ได้ทำ | .docx + PDF คู่กัน |
| ผู้ใช้ของโรงเรียนเปิดใน Word/พิมพ์ แล้วยืนยัน | ยังไม่มี → ไม่มีแม่แบบใดเป็น Verified | คน |
| "ข้อสอบยาวเกินพื้นที่" แบบตรวจล่วงหน้า | ตรวจได้หลัง render เท่านั้น | renderer |
| ตัววัดฟอนต์ในเบราว์เซอร์ (preflight ในแอป) | ยังไม่มี | ตัดสินวิธีส่งไฟล์ฟอนต์ให้เบราว์เซอร์ |
| ฟอนต์สัญลักษณ์ของช่องติ๊ก (Wingdings 2 / Segoe UI Symbol) | ไม่มีในเครื่อง render | ตัดสินตาม Font Policy |

### ความพร้อมเริ่ม Phase 4

**พร้อมเริ่มได้โดยไม่ต้องรอเอกสารทุกประเภท** ด้วยเหตุผล:
1. Engine, ตัวนับ, ตัวตรวจ, ประตูส่งออก และสัญญาอินเทอร์เฟซครบ — Phase 4 เป็นงานหน้าจอบนสัญญาที่มีอยู่
2. แม่แบบรับรองแบบค่อยเป็นค่อยไป: นำเข้าแล้วใช้งานได้พร้อมป้ายสถานะ และยกระดับเมื่อมีไฟล์จริง/การยืนยันของคน
3. ทุกอย่างยังอยู่หลัง feature flag (ปิด) บน branch `feature/universal-smart-documents`

สิ่งที่ Phase 4 ต้องขออนุมัติแยก: migration เก็บหลักฐานการตรวจสอบแม่แบบ และ (ก่อน Phase 5) migration ของ Local Curriculum Registry — ยังไม่เขียนทั้งสองอย่าง

## 0. รอบที่ 2 — หลังได้รับไฟล์ Word จริงและข้อกำหนดยืนยัน (28 พ.ย. 2569)

> **สถานะยังเหมือนเดิม: Phase 3 ยังไม่ปิด** — มีหลักฐานจากไฟล์ Word จริง 1 ฉบับแล้ว แต่ยังขาดไฟล์ .docx ของคำสั่งแต่งตั้ง, ไฟล์ Excel จริง,
> การเทียบกับ PDF ที่ Word สร้าง และการตรวจด้วยคนของโรงเรียน · ยังไม่เริ่ม Phase 4

| เรื่อง | ผล |
|---|---|
| **ไฟล์ Word จริง (แบบทดสอบ 5 หน้า)** | เปิด-บันทึก: เหมือนเดิมทุกไบต์ · เติมค่าเดิมกลับ: **0 พิกเซลทั้ง 5 หน้า** · เปลี่ยนปี: ต่างเฉพาะตัวเลขปี ไม่มีบรรทัดขยับ · แก้โจทย์/เพิ่ม 4 ข้อ/ลดข้อในตาราง 2 คอลัมน์: 0 บรรทัดที่รูปแบบเปลี่ยน · จำนวนหน้าตรงกับที่ Word บันทึก (5) |
| ข้อบกพร่องของ engine ที่ไฟล์จริงเผย | 2 จุด แก้แล้วพร้อม regression test: ช่องว่างหายเมื่อแบ่ง run; ข้อความไทยปนอังกฤษไม่ถูกแบ่ง run แบบ Word |
| **วรรณยุกต์ลอยใน PDF** | หาสาเหตุได้และแก้แล้ว: เกิดกับช่องฟอร์มที่โปรแกรมอ่าน PDF วาดเอง → ระบบวาดด้วย **HarfBuzz** แล้ว flatten; ข้อความที่วาดทับด้วย TH SarabunPSK ตรงกับ LibreOffice ทุกบรรทัด ([เปรียบเทียบ](PDF_THAI_TEXT_COMPARISON.md)) |
| **Import Options** | รายงานความต่างจากมาตรฐาน (ฟอนต์/กระดาษ) และปรับเฉพาะที่ผู้ใช้เลือก — ไม่มีการแปลงอัตโนมัติ; ทดสอบ Letter → A4 กับไฟล์จริง |
| **School Adaptation Safety** | ลบลายเซ็น/ตราออกจากไฟล์จริง (รวมไบต์ของรูป) และประตูส่งออกที่อ่านไฟล์ผลลัพธ์ทั้งเนื้อความ/หัว/ท้าย/รูป — ผ่านกับเอกสารจำลอง; ยังไม่มี .docx จริงของโรงเรียนอื่น |
| **Font Management** | ฟอนต์อยู่บนเครื่อง render ไม่ commit; ตรวจชื่อ/รุ่น (v1.000 ทั้ง 4 แบบ)/สัญญาอนุญาตที่ฝังในไฟล์; **ตรวจพบ font fallback จริง** ในไฟล์ Word ของโรงเรียน (Times New Roman + ฟอนต์ธีม → Loma/Inter) และรายงาน |
| **Rendering Service** | ออกแบบ queue / timeout / resource limits / tmpfs / การลบไฟล์ และการแยกจาก Hermes บน Oracle VPS ([§6–7](RENDERING_ARCHITECTURE.md)) — ยังไม่ติดตั้ง |
| สถาปัตยกรรมไม่ผูกกับแบบฟอร์มที่แนบ | โปรไฟล์เอกสารเลือกชุดตรวจ; แบบทดสอบ (ตาราง) และบันทึกข้อความ (ประเภทใหม่) ผ่าน engine เดิมโดยไม่แก้ core |
| ผลแยก 7 ด้าน × DOCX / PDF / XLSX | [FIDELITY_TEST_SUITE §7.2](FIDELITY_TEST_SUITE.md) — XLSX ยัง**ไม่ได้ทดสอบกับไฟล์จริง** |

สิ่งที่ยังขาดเพื่อปิด Phase 3: (1) .docx ของคำสั่งแต่งตั้ง (รายชื่อแบบ tab) และของโรงเรียนอื่น (2) ไฟล์ Excel จริง (3) PDF ที่ Word สร้างจาก .docx เดียวกัน
(4) ผู้ใช้ของโรงเรียนเปิดผลลัพธ์ใน Word/พิมพ์ (5) การตัดสินเรื่องฟอนต์ที่ไม่มีสิทธิ์ติดตั้ง (6) ไฟล์ตราโรงเรียนความละเอียดสูง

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
