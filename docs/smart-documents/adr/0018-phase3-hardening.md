# ADR-0018: Phase 3 Final Hardening — Numbering, Overflow, Font Policy, Capability Registry, Renderer

สถานะ: **Accepted** · 28 พ.ย. 2569 · ต่อจาก ADR-0014 / 0015 / 0016
เจ้าของอนุมัติแนวทาง Hybrid Document Engine และการรักษาไฟล์ต้นฉบับโดยตรงแล้ว (ผลทดสอบกับ DOCX จริง)

## การตัดสินใจ

### 1. Global Numbering Engine (`fidelity/numbering.ts`)

- เลขลำดับไม่ถูกเก็บในข้อมูล — คำนวณจาก**ตัวนับที่มีชื่อ**ทุกครั้งที่สร้างไฟล์
- บล็อกหลายบล็อกใช้ตัวนับเดียวกันได้ (`counter`) → ข้อสอบที่อยู่คนละเซลล์/คนละตาราง/คนละบล็อก ได้เลขต่อเนื่องไม่ซ้ำ
- `restart`: `parent` (ค่าเริ่มต้น — เริ่มใหม่ในแต่ละรายการแม่ เช่น รายชื่อในแต่ละฝ่าย, ตัวเลือกในแต่ละข้อ), `document` (ไม่เริ่มใหม่), หรือชื่อบล็อกแม่ (เริ่มใหม่ในแต่ละตอน)
- `order`: ลำดับการอ่านของบล็อกที่ใช้ตัวนับร่วม — จำเป็นเมื่อเอกสารจัดเป็นคอลัมน์ด้วยตารางและลำดับในไฟล์ไม่ใช่ลำดับเลข
- `start`, `style` (`decimal`, `thai-letter` ก ข ค ง, `lower-alpha`, `upper-alpha`); ตัวเลขไทย/อารบิกตามรูปแบบตัวเลขของเอกสารหรือของช่อง
- `seq` = เลขของรายการ, `seq-path` = เลขของรายการแม่ทุกชั้น + ของตัวเอง (2 → 2.1 → 2.1.3)
- เก็บใน `template_versions.repeatable_blocks[].numbering` (คอลัมน์ jsonb เดิมของ 0034 — ไม่ต้องมี migration)

### 2. Layout Overflow Detection — แจ้งเตือนเท่านั้น

| ชั้น | ตรวจอะไร | ที่ไหน |
|---|---|---|
| Preflight (ไม่ต้อง render) | ชื่อ/ข้อความกว้างเกินคอลัมน์ tab, แถวยาวเกินบรรทัด (ช่องสุดท้ายจะตกบรรทัด), ตารางกว้างเกินหน้า | `layout/preflight.ts` — วัดด้วย metrics ของฟอนต์จริงผ่าน HarfBuzz |
| หลัง render | ส่วนลงนามแยกหน้า/ขึ้นหน้าใหม่โดยไม่มีเนื้อความ, เนื้อหาล้นขอบกระดาษ, คอลัมน์สุดท้ายหลุดแนว, จำนวนหน้าเปลี่ยน/เกินที่กำหนด | `layout/render-checks.ts` — ใช้บรรทัดที่ renderer รายงาน |
| PDF | ข้อความเกินพื้นที่ที่กำหนด | `overlayOverflowFindings` |

**ไม่มีการแก้เอง:** ไม่ย่อข้อความ ไม่ขยับ tab และ**ไม่ลดขนาดฟอนต์**โดยไม่ได้รับอนุญาต — ทุกข้อค้นพบมีรายการทางเลือกให้ผู้ใช้ตัดสิน (`allow_smaller_font` เป็นทางเลือกที่ต้องกดอนุญาต)
ฟอนต์ที่ระบบไม่มี = "ตรวจความกว้างไม่ได้" ไม่ประมาณด้วยฟอนต์อื่น

### 3. Font Policy (`fidelity/fonts/policy.ts`, [FONT_PROVENANCE](../phase3/FONT_PROVENANCE.md))

- มาตรฐานโรงเรียน: TH SarabunPSK 16 pt, A4
- ฟอนต์ที่เอกสารระบุแต่ไม่มีใน Rendering Environment (Times New Roman, Angsana New, Cordia New ฯลฯ): **แจ้งเตือน** และเสนอ
  (ก) คงต้นฉบับ — ส่งออก DOCX ให้ Microsoft Word ของผู้ใช้เป็นผู้ render (ข) เปลี่ยนเป็น TH SarabunPSK (ค) เจ้าของติดตั้งสำเนาที่มีสิทธิ์
- **ไม่ดาวน์โหลดและไม่แจกจ่ายฟอนต์ที่ไม่มีสิทธิ์ใช้งาน**
- ฟอนต์ไม่ครบ 4 แบบ = `incomplete` (ไม่ถือว่าพร้อม) · PDF ที่มีการแทนฟอนต์ไม่ถือเป็นผลที่รับรอง · DOCX ส่งออกได้เสมอ
- ชุด TH SarabunPSK ปัจจุบัน: บันทึกแหล่งที่มา รุ่น checksum และหลักฐานสัญญาอนุญาตแล้ว; ไฟล์ฟอนต์ไม่อยู่ใน GitHub

### 4. Template Capability Registry (`fidelity/capabilities.ts`)

- ความสามารถรายแม่แบบ: เปลี่ยนข้อความ, เปลี่ยนวันที่, เปลี่ยนปี, แทนที่บุคลากร, เพิ่มและลดรายการ, แก้ไขตาราง, แก้ข้อสอบ, ปรับข้อมูลโรงเรียน, ส่งออก Word / PDF / Excel
- `support`: yes / limited / no — อนุมานจากรูปแบบไฟล์ จุดยึด บล็อก โปรไฟล์ และฟอนต์ที่ขาด
- สถานะการตรวจสอบ: **Unverified → Partially Verified → Verified**, และ **Limited Support**
  - ผลจากเอกสารจำลอง (`synthetic_test`) ไม่เปลี่ยนสถานะ
  - `real_file_test` ผ่าน → Partially Verified · เพิ่ม `human_review` ผ่าน → Verified · มีผลไม่ผ่าน → Unverified
- Fidelity Verification Status ของแม่แบบ = Verified ต่อเมื่อทุกความสามารถที่รองรับเป็น Verified; **ไม่มีการแสดงเป็นร้อยละ**

### 5. Rendering (`fidelity/rendering/contract.ts`)

- อนุมัติ: DOCX เป็นเส้นทางหลักของเอกสาร Word · HarfBuzz สำหรับข้อความไทยที่ระบบวาดลง PDF · flatten PDF เมื่อจำเป็น · LibreOffice เป็นตัวเลือกของ Rendering Service
- Renderer เป็นส่วนที่เปลี่ยนได้หลังอินเทอร์เฟซ `DocumentRenderer` (`user-word`, `pdf-direct`, `libreoffice-service`, …) — engine และ UI ไม่ขึ้นกับตัวใดตัวหนึ่ง
- ไม่มี renderer = ใช้ Word ของผู้ใช้ (ส่งออก DOCX) เสมอ ไม่ล้ม · ยังไม่ติดตั้งบน VPS

### 6. Progressive Template Verification

- ไม่รอไฟล์ต้นฉบับทุกประเภทก่อนพัฒนาหน้าจอ: แม่แบบถูกนำเข้า ตรวจ และรับรองเพิ่มทีละฉบับผ่าน Class N (Phase 4 และ 7)
- เอกสารจริงที่ยังไม่ได้รับ = **Pending Verification** ([TEMPLATE_VERIFICATION_STATUS](../phase3/TEMPLATE_VERIFICATION_STATUS.md))
- การเพิ่มแบบฟอร์ม = ข้อมูล (ไฟล์ + จุดยึด + บล็อก + ตัวนับ) ไม่ใช่โค้ด

### 7. Phase 4 Interface Contract

`fidelity/contracts/phase4.ts` — สัญญา 10 ส่วน (Template Import, Dynamic Field Editor, Repeatable Blocks, Document Preview, Repair & Complete, School Adaptation,
Hermes Change Sets, Validation Report, Template Verification, Export) อธิบายใน [PHASE_4_INTERFACE_CONTRACT](../phase3/PHASE_4_INTERFACE_CONTRACT.md)

## ผลที่ตามมา

- ที่เก็บหลักฐานการตรวจสอบแม่แบบ (evidence) ต้องมีตารางใหม่ → เสนอ migration ใน Phase 4 (ยังไม่เขียน; ต้องขออนุมัติ)
- Preflight ต้องมี metrics ของฟอนต์ในเบราว์เซอร์ → ต้องตัดสินวิธีส่งฟอนต์ให้เบราว์เซอร์ (จาก Rendering Environment/Storage ของโรงเรียน) — จนกว่าจะมี ระบบแจ้ง "ตรวจความกว้างไม่ได้"
