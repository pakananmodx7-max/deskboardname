# ADR-0005: การเชื่อม Hermes เป็นผู้ช่วยกลางของเอกสาร

สถานะ: **Proposed** — ส่วนที่ 1–3 พร้อมใช้เป็นข้อกำหนด; ส่วนที่ 4 (ช่องทางในหน้าเว็บ) มี blocker · 28 พ.ย. 2569

## บริบท

ข้อกำหนด: ใช้ Hermes Agent ที่มีอยู่ ห้ามสร้าง agent ซ้ำโดยไม่จำเป็น
และหน้า Document Workspace ต้องมี Hermes อยู่แผงกลาง

สิ่งที่มีอยู่จริงใน repo:

- Hermes เป็น **agent ภายนอก** รันเป็น process บนเครื่องของครู ช่องทางสนทนาหลักคือ Telegram
- Hermes เรียก Class N ผ่าน `mcp-bridge/` (MCP stdio server บนเครื่องครู) → Edge Function `teacher-agent-tools`
- `teacher-agent-tools` มี registry ของ tool แบบกำหนดตายตัว; ทุก tool ทำงานด้วย Supabase client ของผู้เรียก
  จึงอยู่ใต้ RLS เดียวกับเว็บแอป; ไม่มี tool ลบข้อมูล
- **เว็บแอปไม่มีแชต ไม่มี LLM backend และไม่มีช่องทางถาม Hermes จากเบราว์เซอร์**
  หน้า `/teacher/hermes` ระบุไว้ชัดว่าไม่สร้าง chatbot และตรวจสถานะ Hermes จากหน้าเว็บไม่ได้
- ข้อสังเกต: `src/features/hermes/hermes-status.ts` แสดง 10 tools ขณะที่ `mcp-bridge/README.md` ระบุ 12
  ควรปรับให้ตรงกันเมื่อเพิ่ม document tools

## การตัดสินใจ

### 1. ไม่สร้าง agent ใหม่

เพิ่ม **กลุ่ม document tools** เข้า registry เดิมของ `teacher-agent-tools` และสะท้อนใน `mcp-bridge`
ตามรูปแบบเดิมทุกประการ (schema ตายตัว, ตรวจ args, client ของผู้เรียก, แยก read/write)

### 2. Tool ทุกตัวเป็นเปลือกของ Document Command API

ไม่มี logic เอกสารใน tool handler นอกจากเรียก command ตาม [ADR-0004](0004-document-command-api.md)

| ความสามารถที่ต้องการ | Tool (ร่าง) | ชนิด |
|---|---|---|
| ค้นหาเอกสารและแม่แบบ | `search_documents`, `search_templates` | read |
| นำเอกสารปีที่แล้วกลับมาใช้ | `clone_document` (+ `shift_year`) | write (สร้างร่างใหม่) |
| เปลี่ยนเฉพาะปี วันที่ และข้อมูลที่ระบุ | `propose_document_changes` | write (change set) |
| ดึงข้อมูลครู นักเรียน รายวิชา ภาคเรียน | `query_data_source` | read |
| จัดวางบุคลากรและหน้าที่ | `propose_document_changes` (block commands) | write (change set) |
| ร่างข้อสอบ วัตถุประสงค์ เนื้อหา | `propose_document_changes` (ข้อความที่โมเดลของ Hermes ร่าง) | write (change set) |
| ตรวจสอบการเปลี่ยนแปลง | `get_document`, `get_document_diff` | read |
| สร้างและแก้ไขฉบับร่าง | `create_document_from_template`, `propose_document_changes` | write |
| วิเคราะห์แบบฟอร์มใหม่ | `get_template_outline` (โครงสร้างที่สกัดแบบกำหนดผลได้), `propose_template_manifest` | read / write (ร่าง) |
| จดจำแบบฟอร์มที่ตรวจแล้ว | `search_templates` (เฉพาะสถานะ `verified`) | read |

### 3. ขอบเขตความปลอดภัยของ agent

- การแก้เอกสารของ agent เป็น **change set ที่รอผู้ใช้ยอมรับ** เสมอ
- agent **ทำไม่ได้:** finalize, ยกเลิกเอกสาร, ออกเลขที่เอกสาร, ลบ, เปลี่ยนสถานะแม่แบบเป็น `verified`, แก้ทะเบียนบุคลากร
- การทำงานของโมเดลภาษา (ร่างข้อความ วิเคราะห์แบบฟอร์ม) เกิดในฝั่ง Hermes เอง
  Class N ไม่เรียก LLM และไม่เก็บ API key ของโมเดล
- ทุก revision บันทึก `actor_type = agent` เมื่อมาจาก `teacher-agent-tools`
  ทำให้หน้าเอกสารแสดงได้ตามจริงว่าอะไรมาจาก Hermes

### 4. ช่องทาง Hermes ในแผงกลางของ Workspace — ยังไม่ตัดสิน

| ทางเลือก | ลักษณะ | สิ่งที่ต้องมีเพิ่ม |
|---|---|---|
| **A. กระจกกิจกรรม** | สนทนาใน Telegram ตามเดิม แผงกลางแสดงข้อเสนอของ Hermes ต่อเอกสารนี้แบบ real-time พร้อมปุ่มยอมรับ/ปฏิเสธ | ไม่มี (ใช้ Supabase Realtime กับ change set) |
| **B. กล่องคำขอ** | พิมพ์คำสั่งในแผงกลาง → บันทึกเป็นคำขอ → Hermes มาดึงผ่าน tool แล้วตอบกลับเป็นข้อความ/ข้อเสนอ | Hermes ต้องดึงคำขอเป็นระยะหรือถูกปลุกได้ |
| **C. Gateway** | Edge Function ส่งข้อความถึง Hermes โดยตรง ได้แชตในหน้าเว็บเต็มรูปแบบ | Hermes ต้องรันบน server ที่เข้าถึงได้ + การยืนยันตัวตนระหว่างระบบ |
| D. เรียก LLM จาก Edge Function | แชตในหน้าเว็บโดยไม่พึ่ง Hermes | เท่ากับสร้าง agent ใหม่ — **ไม่เลือก** เว้นแต่ A–C ใช้ไม่ได้และได้รับอนุมัติ |

แนวทาง: Phase 6 ส่งมอบ A เป็นขั้นต่ำ (ทำได้แน่นอนบนสถาปัตยกรรมปัจจุบัน) และทำ spike ของ B/C
แผงกลางมี **แถบคำสั่งที่ไม่ใช้ LLM** เสมอ (เช่น "ใช้ฉบับปีที่แล้ว", "เปลี่ยนปีเป็น…") เพื่อให้ใช้งานได้แม้ Hermes ไม่ออนไลน์

## Blocker ที่ต้องได้คำตอบก่อน Phase 6

1. Hermes รันที่ใดในการใช้งานจริง (เครื่องครูแต่ละคน หรือ server กลาง)
2. Hermes รับงานจากช่องทางอื่นนอก Telegram ได้หรือไม่ (webhook, ตั้งเวลา, API)
3. ครูทุกคนมี Hermes ของตัวเอง หรือโรงเรียนใช้ตัวเดียวร่วมกัน
4. ยอมรับได้หรือไม่ถ้าระยะแรกสนทนาใน Telegram แล้วเห็นผลในหน้าเอกสาร (ทางเลือก A)

## ผลที่ตามมา

- Phase 1–5 ไม่ขึ้นกับ Hermes
- `mcp-bridge` ต้องออกเวอร์ชันใหม่เมื่อเพิ่ม tool (ครูต้องอัปเดตบนเครื่อง)
- จำนวน tool เพิ่มขึ้น ต้องคุมคำอธิบายให้สั้นและแยกกลุ่มชัด
