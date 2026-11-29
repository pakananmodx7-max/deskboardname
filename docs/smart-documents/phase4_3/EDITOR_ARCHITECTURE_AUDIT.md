# Phase 4.3 — Editor Architecture Audit และผล Proof of Concept

วันที่ทดลอง: 2026-11-28/29 · ทดลองในเครื่องทดลองชั่วคราวเท่านั้น (คอนเทนเนอร์ถูกลบแล้ว) ·
ไม่มีการติดตั้งบน VPS ไม่มีการซื้อ License ไม่มีการส่งเอกสารไปบริการภายนอก

**ข้อสรุป:** ใช้ตัวแก้ไขในระบบ (Lightweight, ADR-0022) เป็นทางหลัก และเก็บผลการทดลองนี้ไว้สำหรับวันที่ต้องการ
ตัวแก้ไขเต็มรูปแบบ ผลด้านล่างเป็นค่าที่วัดได้จริง ยกเว้นแถวที่ระบุว่า "จากเอกสารของผู้ผลิต"

## 1. ตัวเลือกที่ศึกษา

| เกณฑ์ | ONLYOFFICE Docs (Community) | Collabora Online (CODE) | Tiptap / ProseMirror | Engine เดิม + Lightweight Editor |
|---|---|---|---|---|
| แก้ DOCX เต็มรูปแบบ | ได้ | ได้ | ไม่ใช่ตัวแก้ DOCX (HTML/JSON) | เฉพาะช่องที่ผูกไว้ + รูปแบบหน้า |
| DOCX round-trip (วัด) | โครงสร้างคงอยู่ รักษา style id เดิม | โครงสร้างคงอยู่ แต่เปลี่ยนชื่อ style id และเพิ่มส่วน header/footer | นำเข้า/ส่งออก DOCX เป็นฟีเจอร์เสียเงิน และไม่ครบ (จากเอกสารของผู้ผลิต) | ไม่มี round-trip: ไฟล์สร้างจากข้อมูลทุกครั้ง |
| ตาราง รูป หัว/ท้ายกระดาษ ตราครุฑ (วัด) | คงอยู่ | คงอยู่ | — | มาจาก Layout เดิม |
| Anchor ของ Field Mapping (วัด) | bookmark และ content control รอดทั้งคู่ | รอดทั้งคู่ | — | ไม่ต้องใช้ (แก้ที่ข้อมูลโดยตรง) |
| ภาษาไทย (วัดจาก PDF) | **ตัดคำไทยกลางคำ** ช่องไฟ Justify กว้าง แบ่งหน้าต่างออกไป | เหมือน LibreOffice (เครื่องเดียวกับ Rendering Service) | ขึ้นกับเบราว์เซอร์ | หน้าจอ = เบราว์เซอร์, ไฟล์จริง = Word |
| TH SarabunPSK | ต้องติดตั้งฟอนต์ในเซิร์ฟเวอร์ ไม่ติดตั้ง = ใช้ฟอนต์แทน | เช่นเดียวกัน | ฟอนต์ของเครื่องผู้ใช้ | กำหนดในไฟล์ Word; หน้าจอเตือนเมื่อเครื่องไม่มีฟอนต์ |
| Excel | ได้ | ได้ | ไม่ได้ | ไม่ได้ |
| License | AGPLv3; ฉบับ Community ไม่มีฟีเจอร์บางอย่างของฉบับเสียเงิน (จากเอกสารของผู้ผลิต — ต้องตรวจซ้ำก่อนใช้จริง) | MPL; CODE "ไม่แนะนำสำหรับ production" รุ่น production ต้องมี license key | แกน MIT; Pages/DOCX เป็นแบบสมัครสมาชิก | ไม่มีค่าใช้จ่ายเพิ่ม |
| ARM64 (Oracle VPS) | มี image arm64 (จากเอกสารของผู้ผลิต) — **ยังไม่ได้ทดลองบน ARM64** | รองรับ arm64 (จากเอกสารของผู้ผลิต) — ยังไม่ได้ทดลอง | ไม่ต้องมีเซิร์ฟเวอร์ | ไม่ต้องมีเซิร์ฟเวอร์ |
| ขนาด image / RAM ขณะว่าง (วัดบน AMD64) | 3.14 GB / ≈ 460–670 MiB (ผู้ผลิตแนะนำ RAM 4 GB) | 1.88 GB / ≈ 546 MiB | — | 0 |
| ต้องมี Backend ใหม่ | ใช่: ออก JWT, callback รับไฟล์กลับ, ตรวจ revision ก่อนบันทึก, เชื่อม Supabase Storage | ใช่: WOPI host | ไม่ | ไม่ |
| Hermes | ผ่าน Plugin API / Document Builder — ยังไม่ได้ทดลองว่าฉบับ Community เพียงพอ | ผ่าน postMessage/UNO | ง่าย | ผ่าน Change Set เดิม (พร้อมแล้ว) |

## 2. สิ่งที่วัดได้

- **Anchor รอด round-trip**: bookmark `sd_*` และ content control (tag `classn:<path>`) รอดการเปิด-บันทึกใน
  LibreOffice 24.2, การแก้ผ่าน UNO, Collabora `convert-to`, และ ONLYOFFICE ConvertService; ข้อความที่แก้ภายใน
  anchor อ่านกลับได้ → การซิงค์เอกสาร ↔ ฟอร์มผ่าน Document Server **ทำได้ในทางเทคนิค**
- **ภาพหลัง round-trip** (เรนเดอร์ด้วย LibreOffice ทั้งหมด): พิกเซลต่าง 0.00–0.04 % สำหรับคำสั่งสังเคราะห์
  ไฟล์ทดสอบหัว/ท้ายกระดาษ และไฟล์จริงของโรงเรียน 5 หน้า (ไฟล์จริงอยู่นอก Git รายงานเฉพาะตัวเลข)
- **ภาษาไทยใน ONLYOFFICE**: ในไฟล์ทดสอบพบการตัดบรรทัดกลางคำไทยและช่องไฟ Justify กว้าง
  ต่างจาก LibreOffice/Collabora — เป็นการทดลองชุดเล็ก ยังไม่ได้เทียบกับ Microsoft Word และยังไม่ได้ทดลองในตัวแก้ไขบนเบราว์เซอร์
  จึงเป็น **ความเสี่ยงที่ต้องทดสอบซ้ำก่อนเลือกใช้** ไม่ใช่ข้อสรุปสุดท้าย
- เครื่องมือที่ใช้ทดลอง: `scripts/lab/editor_roundtrip.py` (anchor / report / lo-edit)

## 3. สิ่งที่ยังไม่ได้ทดลอง (หยุดไว้เมื่อปรับขอบเขต)

Docs API ฝังในหน้าเว็บ · Callback Handler + JWT · Plugin API / Content Controls API ในฉบับ Community ·
ข้อจำกัด Mobile Editing ของฉบับ Community · การทำงานบน ARM64 จริง · การแก้ XLSX ·
การใช้ ONLYOFFICE แทน LibreOffice Rendering Service (จากผลข้อ 2 **ยังไม่ควรแทน**: PDF ภาษาไทยของ LibreOffice ดีกว่าในชุดทดสอบ)

## 4. ถ้าจะเชื่อม Document Server ในอนาคต

1. เพิ่ม adapter ตามสัญญา `editor/adapter.ts` — Document Engine, Smart Form, Field Mapping ไม่ต้องแก้
2. Backend (Edge Function หรือบริการข้าง Rendering Service) ออก config ที่ลงนาม JWT, ให้ signed URL ของ Supabase Storage,
   รับ callback แล้ว **ตรวจไฟล์และ revision ก่อนบันทึกเป็น revision ใหม่** (ไม่เขียนทับ) — Secret ไม่อยู่ใน Browser
3. ไฟล์ที่ส่งเข้า editor ใส่ content control ต่อช่อง; เมื่อบันทึกกลับ อ่านค่าใน control → เสนอเป็น Change Set ให้ผู้ใช้ยืนยัน
   control ที่หายไป = Field Mapping ขาด → เสนอ remap ไม่เดาเอง
4. ทดสอบภาษาไทยกับเอกสารจริงเทียบ Microsoft Word ก่อนตัดสินใจ และตรวจเงื่อนไข License ฉบับล่าสุดจากผู้ผลิต
