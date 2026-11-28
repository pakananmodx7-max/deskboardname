# ADR-0004: Document Command API, State และ Validation ชุดเดียว

สถานะ: Accepted · 28 พ.ย. 2569

## บริบท

Hermes และผู้ใช้ต้องทำงานในเอกสารฉบับเดียวกันได้ และต้องใช้ API, Document State และ Validation ชุดเดียวกัน
งานที่ผลลัพธ์แน่นอน (เปลี่ยนปี เปลี่ยนวันที่ โยกย้ายรายชื่อ ส่งออก) ต้องไม่ต้องเรียก LLM

## การตัดสินใจ

### 1. ทุกการเปลี่ยนแปลงเป็น Command

ไม่มีทางแก้ `documents.data` โดยตรง ทั้ง UI และ Hermes ส่ง command เดียวกัน:

| กลุ่ม | Command |
|---|---|
| Field | `set_field`, `clear_field` |
| Repeatable block | `add_block_item`, `update_block_item`, `move_block_item`, `remove_block_item` |
| Data source | `apply_source` (เติมข้อมูลจากแหล่งข้อมูล), `refresh_source` |
| ใช้ซ้ำ | `create_from_template`, `clone_from_document`, `shift_year`, `shift_dates` |
| ทบทวน | `propose_change_set`, `accept_change_set`, `reject_change_set` |
| วงจรชีวิต | `finalize`, `cancel`, `export` |

Component เพิ่ม command ของตัวเองไม่ได้ ต้องแสดงงานของตนด้วย command กลางข้างบน
(เช่น ย้ายบุคลากรระหว่างฝ่าย = `move_block_item`)

### 2. Reducer เดียว เป็น pure TypeScript

`apply(state, command) → state'` ไม่มี I/O
ใช้ทั้งในเบราว์เซอร์ (ตอบสนองทันที) และใน Edge Function (ผู้ตัดสินสุดท้าย)

โค้ดอยู่ในโมดูลร่วมที่ทั้ง Vite และ Deno import ได้ ตามรูปแบบที่ repo ใช้อยู่แล้วกับ
`supabase/functions/_shared/tool-schema.ts` (ถูก import จาก test ใน `src/`)

### 3. Validation เดียว

ลำดับ: JSON Schema ของ template version → กฎของ component → กฎของสถานะเอกสาร (เช่น ฉบับ `final` แก้ไม่ได้)
ฝั่ง server ตรวจซ้ำเสมอ ผลตรวจฝั่งเบราว์เซอร์เป็นเพียงความสะดวก

### 4. Revision log

ทุก command ที่ผ่านถูกบันทึกเป็น revision เรียงลำดับ:

- `seq`, command, ผู้กระทำ (`user` หรือ `agent`), เวลา
- ใช้ทำ undo, แสดงประวัติ, ตรวจสอบการเปลี่ยนแปลง และกันการแก้ทับ (ส่ง `base_seq` มากับ command)

### 5. Change Set สำหรับ agent

- command จาก Hermes เข้าเป็น **change set สถานะ pending** โดยค่าเริ่มต้น
- ผู้ใช้เห็นความต่างราย field และภาพก่อน/หลัง แล้วยอมรับหรือปฏิเสธ
- เมื่อยอมรับ command ใน change set จึงถูก apply เป็น revision ปกติ

### 6. งานที่ไม่ใช้ LLM

`shift_year`, `shift_dates`, `clone_from_document`, `move_block_item`, `apply_source`, `export`
เป็นฟังก์ชันกำหนดผลได้ทั้งหมด UI เรียกตรงจากปุ่ม
Hermes เรียกได้เช่นกัน แต่ตัว command ไม่เรียกโมเดลใด

- `shift_year` เปลี่ยนเฉพาะ field ที่ manifest ระบุชนิดเป็นปี (ปีการศึกษา, พ.ศ. ในวันที่, ปีในเลขที่เอกสาร)
  ไม่ใช้การค้นหาแทนที่ข้อความทั้งฉบับ
- ผลของ `shift_year` แสดงเป็นรายการความต่างให้ตรวจก่อนบันทึก

## ผลที่ตามมา

- ระบบใช้งานได้ครบโดยไม่มี Hermes
- การทดสอบส่วนใหญ่เป็น unit test ของ reducer และ validator
- UI ทุกส่วนต้องผ่าน command แม้การแก้เล็กน้อย

## ทางเลือกที่ไม่เลือก

- **ให้ Hermes เขียน JSON ของเอกสารตรง ๆ** — validation และประวัติแยกจากของผู้ใช้
- **CRDT/แก้ไขพร้อมกันแบบ real-time เต็มรูปแบบ** — เกินความจำเป็น; revision ลำดับเดียวกับ optimistic lock เพียงพอ
