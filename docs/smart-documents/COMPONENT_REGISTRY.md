# Document Component Registry

28 พ.ย. 2569 · ตาม [ADR-0001](adr/0001-universal-document-core.md): Core ไม่รู้จักประเภทเอกสาร — ความสามารถเฉพาะทางเป็น **Document Component** ที่ลงทะเบียนเพิ่มได้

Component = ชุดของ (1) โปรไฟล์เอกสาร (2) schema/บล็อกตั้งต้นของแม่แบบ (3) ชุดตรวจแบบ deterministic (4) ตัวแก้ไขเฉพาะทางในหน้าจอ (5) intent ของ Hermes
ทุก component ใช้ Document Engine, Command API, Numbering Engine, Data Source Registry และ Change Set ชุดเดียวกัน — **ไม่มี component ใดมี engine หรือ AI ของตัวเอง**

| Component | โปรไฟล์ | สถานะ | Phase | แหล่งข้อมูลที่ใช้ | ชุดตรวจ |
|---|---|---|---|---|---|
| **Committee Builder** | `appointment_order` | **ใช้งานได้ (Phase 5A, ADR-0023)**: โหมด "จัดคณะกรรมการ" ของ Workspace — `committee/model.ts`, `committee/reuse.ts`, `ui/committee-builder.tsx` | 5A | staff, org_units, learning_areas, เอกสารเดิมของผู้ใช้ | `checks/committee.ts` (ทุกฝ่ายและฝ่ายย่อย) |
| **Exam Builder** | `exam` | **ใช้งานได้ (Phase 5B, ADR-0024)**: โหมด "จัดข้อสอบ" — `exam/*.ts`, `ui/exam-builder.tsx`; ชุด A/B และเฉลยแยก | 5B | subjects, classrooms, learning_areas, profile, school | `exam/validate.ts` (แม่แบบในระบบ) · `checks/exam.ts` (ข้อสอบที่นำเข้า) |
| **Lesson Plan Builder** | `lesson_plan` | **ใช้งานได้ (Phase 5C, ADR-0026)**: โหมด "จัดแผนการสอน" — `lesson/*.ts`, `ui/lesson-builder.tsx`; แผน + แบบประเมิน + ใบงาน ส่งออกรวม/แยก | 5C | subjects, classrooms, students, learning_areas, profile, school; รายการหลักสูตรเป็น snapshot ในแผนจนกว่า Local Curriculum Registry จะได้รับอนุมัติ | `lesson/validate.ts` (หัวแผน K P A ความสอดคล้องจุดประสงค์–การวัด แบบประเมิน) |
| Memo / Official Letter | `memo`, `official_letter` | รู้จำโปรไฟล์ได้; ยังไม่มีชุดตรวจ | 5+ | staff, signers, school | (จะเพิ่ม) |
| Roster / Signature / Table blocks | — | ใช้ repeatable block ของ engine | 4 | ตามแม่แบบ | — |

## Lesson Plan Builder (ADR-0017)

**ส่วนของแผน** (ทุกส่วนเป็นบล็อกของแม่แบบ: เปิด/ปิดได้ และเลขหัวข้อจัดใหม่อัตโนมัติด้วยตัวนับ `section`):
ข้อมูลทั่วไป · รายวิชา/รหัสวิชา · หน่วยการเรียนรู้ · แผนที่ · ระดับชั้น · ปีการศึกษา/ภาคเรียน · ผู้สอน · วันที่/เวลา · มาตรฐานและตัวชี้วัด · สาระสำคัญ · สาระการเรียนรู้ ·
จุดประสงค์ KPA · คุณลักษณะอันพึงประสงค์ · สมรรถนะสำคัญ · การบูรณาการหลักสูตรท้องถิ่น · สมรรถนะท้องถิ่นและพฤติกรรมบ่งชี้ · การบูรณาการอาชีพ ·
กระบวนการจัดการเรียนรู้ · สื่อและแหล่งเรียนรู้ · การวัดและประเมินผล · Rubric · บันทึกหลังการสอน · เอกสารแนบ

**Learning Models** เป็น "ชุดขั้นตอนตั้งต้นที่แก้ไขได้" (ข้อมูล ไม่ใช่โค้ด): PBL (ปัญหาเป็นฐาน), Project-Based, 5E, Active Learning, Game-Based, Cooperative, และแบบที่ครูกำหนดเอง —
แม่แบบมีบล็อก `phases → steps` ที่รับจำนวนขั้นและจำนวนกิจกรรมเท่าใดก็ได้ (ทดสอบแล้ว: PBL 2 ขั้น ↔ 5E 5 ขั้น บนแม่แบบเดียวกัน)

**Lesson Plan Package:** แผนฯ + ใบงาน + ใบความรู้ + แบบประเมิน KPA / สมรรถนะสำคัญ / สมรรถนะท้องถิ่น / คุณลักษณะฯ + Rubric + แบบทดสอบก่อน-หลังเรียน + บันทึกหลังการสอน
= เอกสารหลายฉบับที่ผูกกันด้วย `sourceDocumentId`/ชุดเอกสาร ใช้ข้อมูลร่วม (รายวิชา ชั้น จุดประสงค์) ส่งออกแยกฉบับหรือรวมชุด — ข้อสอบในชุดใช้ Exam Builder เดิม

**Local Curriculum Registry:** หลักสูตรสถานศึกษา (หลายปี/หลายเวอร์ชัน) · มาตรฐานและตัวชี้วัด · สาระท้องถิ่น · สมรรถนะท้องถิ่น · พฤติกรรมบ่งชี้ · การบูรณาการอาชีพ · แหล่งเรียนรู้ในชุมชน · ความเชื่อมโยงกับรายวิชา/ระดับชั้น
— แก้ไขผ่าน UI, เข้าถึงผ่าน Data Source Registry; **ไม่มีรายการสมรรถนะท้องถิ่นหรือรหัสตัวชี้วัดใดถูกเขียนตายในระบบ** จนกว่าโรงเรียนจะให้ข้อมูลจริง

**Hermes Lesson Plan Assistant (Phase 6):** ร่างสาระสำคัญ/จุดประสงค์ KPA/กิจกรรม, ค้นคว้าพร้อมอ้างอิง, เชื่อมหลักสูตรท้องถิ่น, เสนอสมรรถนะท้องถิ่น/กิจกรรมอาชีพ, สร้างใบงาน-ใบความรู้-เครื่องมือประเมิน-Rubric,
ตรวจความสอดคล้อง — ทั้งหมดเป็น Change Set ที่แก้ไขเองได้; **ห้ามสร้างรหัสตัวชี้วัด/สมรรถนะทางการ**: ถ้าไม่มีในฐานข้อมูลให้แจ้งผู้ใช้หรือทำเครื่องหมาย "ข้อเสนอฉบับร่าง"
