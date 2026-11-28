# ADR-0017: Smart Lesson Plan เป็น Document Component และ Local Curriculum Registry

สถานะ: **Accepted (ข้อกำหนดและแนวทาง)** · โครงสร้างฐานข้อมูล: **Proposed — ยังไม่มี migration** · 28 พ.ย. 2569

## บริบท

เจ้าของต้องการระบบจัดทำแผนการจัดการเรียนรู้ใน Universal Document Studio โดยใช้ไฟล์แผนฯ ที่แนบ (PDF 19 หน้า) เป็นตัวอย่างโครงสร้าง
แต่ต้องไม่จำกัดระบบไว้ที่แผนฉบับนั้น, ไม่รื้อ Document Core, ไม่สร้างระบบ AI แยก และยังไม่เริ่ม Production Migration

สิ่งที่ไฟล์ตัวอย่างบอก: หัวข้อเลขลำดับ 1–9 พร้อมเลขย่อย, รายการติ๊ก (คุณลักษณะ/สมรรถนะ), กระบวนการสอนเป็นขั้นตามรูปแบบการสอน (PBL) มีรายการย่อยและรูป,
ตารางวัดผลและแบบประเมินหลายหน้า, เอกสารแนบ, กระดาษ Letter, ฟอนต์ TH SarabunPSK ปนกับฟอนต์อื่นหลายตัว

## การตัดสินใจ

1. **แผนการจัดการเรียนรู้คือ Document Component ตัวที่สาม** ต่อจาก Committee Builder และ Exam Builder ([COMPONENT_REGISTRY](../COMPONENT_REGISTRY.md))
   ใช้ Document Engine กลาง (Phase 3) ทั้งหมด — แม่แบบแผนฯ คือ "ไฟล์ต้นฉบับ + จุดยึด + บล็อก + ตัวนับ" เหมือนเอกสารอื่น
2. **หัวข้อของแผนเป็นบล็อกที่มี 0 หรือ 1 รายการ** ใช้ตัวนับร่วม `section` ทั้งเอกสาร → เปิด/ปิดหัวข้อแล้วเลขหัวข้อและเลขย่อย (4.1 → 3.1) จัดใหม่เอง
   พิสูจน์แล้วใน `fidelity/lesson-plan.test.ts` (ข้อมูลสมมติ) โดย**ไม่ได้แก้ core engine**
3. **Learning Model เป็นข้อมูล:** ชุดขั้นตอนตั้งต้น (PBL, Project-Based, 5E, Active, Game-Based, Cooperative, กำหนดเอง) เก็บเป็นค่า default ของบล็อก `phases → steps` ที่แก้ได้
   ไม่บังคับโครงเดียวกันทุกแผน
4. **Dynamic Lesson Plan Form (Phase 4)** สร้างจาก field schema ของแม่แบบด้วย Dynamic Form เดิม เพิ่มชนิดช่อง: เลือกจาก registry (dropdown มาตรฐาน/ตัวชี้วัด),
   ติ๊กหลายรายการ, เปิด/ปิดหัวข้อ, ข้อความยาวจัดรูปแบบ, ตาราง (repeatable rows), รูป/เอกสารแนบ — ข้อมูลรายวิชา ห้องเรียน ผู้สอน ภาคเรียน มาจาก Data Source Registry เดิม
5. **Local Curriculum Registry** เป็นแหล่งข้อมูลใหม่ใน Data Source Registry (`curriculum`, `standards`, `indicators`, `local_topics`, `local_competencies`, `behavior_indicators`, `career_links`, `community_resources`)
   - ข้อมูลเพิ่ม/แก้ผ่าน UI โดยผู้มีสิทธิ์ของโรงเรียน (สิทธิ์แบบเดียวกับทะเบียนบุคลากร: `smart_doc_school_role`)
   - รองรับหลายปีและหลายเวอร์ชันของหลักสูตร; แผนฯ อ้างรายการด้วย id + เวอร์ชัน และเก็บ**ข้อความ ณ วันที่ใช้** ไว้ในเอกสาร (เอกสารเก่าไม่เปลี่ยนเมื่อหลักสูตรถูกแก้)
   - **ห้าม hardcode** รายการสมรรถนะท้องถิ่น/ตัวชี้วัดเสมือนเป็นหลักสูตรทางการ — ตารางเริ่มว่างจนกว่าโรงเรียนจะนำเข้า
6. **Lesson Plan Package** = ชุดเอกสารที่ผูกกัน (แผนฯ, ใบงาน, ใบความรู้, แบบประเมินต่าง ๆ, Rubric, แบบทดสอบก่อน-หลัง, บันทึกหลังสอน) ใช้ข้อมูลร่วมและส่งออกแยกหรือรวม
7. **Hermes Lesson Plan Assistant (Phase 6)** ใช้ Hermes เดิม (Gemini Flash) ผ่าน Document Tools/Change Set เดิม; ไม่สร้างรหัสตัวชี้วัดหรือสมรรถนะทางการ — ไม่มีในฐานข้อมูล = แจ้งผู้ใช้ หรือระบุ "ข้อเสนอฉบับร่าง"
8. **มาตรฐานรูปแบบ:** A4, TH SarabunPSK 16 pt, รักษารูปแบบต้นฉบับ, ตารางหลายหน้า, ภาพประกอบ, หัวข้อเพิ่ม/ลดได้, เลขลำดับอัตโนมัติ, ส่งออก DOCX และ PDF (ตามนโยบาย renderer/ฟอนต์ของ ADR-0015/0018)

## โครงสร้างฐานข้อมูลที่เสนอ (ยังไม่เขียน migration — ต้องขออนุมัติก่อน)

ตารางใหม่ทั้งหมด prefix `smart_doc_`, RLS ตามสมาชิกโรงเรียน, ไม่แตะตารางเดิม:

| ตาราง | สาระ |
|---|---|
| `smart_doc_curricula` | หลักสูตรสถานศึกษา: `school_id`, ชื่อ, ปีที่เริ่มใช้, `version`, สถานะ (ร่าง/ใช้งาน/เลิกใช้), หลักสูตรก่อนหน้า |
| `smart_doc_curriculum_standards` | มาตรฐาน: รหัส, ข้อความ, กลุ่มสาระ, แหล่งที่มา (แกนกลาง/สถานศึกษา) |
| `smart_doc_curriculum_indicators` | ตัวชี้วัด/ผลการเรียนรู้: รหัส, ข้อความ, ระดับชั้น, `standard_id` |
| `smart_doc_local_topics` | สาระการเรียนรู้ท้องถิ่น |
| `smart_doc_local_competencies` | สมรรถนะท้องถิ่น + `smart_doc_behavior_indicators` (พฤติกรรมบ่งชี้/ระดับ) |
| `smart_doc_career_links` | การบูรณาการอาชีพ |
| `smart_doc_community_resources` | แหล่งเรียนรู้ในชุมชน |
| `smart_doc_curriculum_links` | เชื่อมรายการข้างต้นกับรายวิชา/ระดับชั้น (อ้าง id ของระบบเดิมแบบอ่านอย่างเดียว) |

ทุกตารางมี `curriculum_id` (เวอร์ชัน) และ audit เหมือนทะเบียนบุคลากร

## ผลที่ตามมา

- Phase 3: ไฟล์แผนฯ เป็นกรณีทดสอบความยืดหยุ่น (ทำแล้ว); Phase 4: Dynamic Lesson Plan Form; Phase 5: Lesson Plan Builder; Phase 6: Hermes
- ต้องมี migration ของ Local Curriculum Registry ก่อน Phase 5 (เสนอแยก พร้อม precheck/postcheck/rollback ตามแนวทางเดิม)
- ไฟล์แผนฯ ที่ได้รับเป็น PDF → แม่แบบจริงต้องรอไฟล์ .docx (สถานะ Limited Support)

## ทางเลือกที่ไม่เลือก

สร้างโมดูลแผนการสอนแยกพร้อมตัวสร้างเอกสารของตัวเอง · ฝังรายการตัวชี้วัด/สมรรถนะไว้ในโค้ด · ให้ LLM สร้างแผนทั้งฉบับเป็นไฟล์
