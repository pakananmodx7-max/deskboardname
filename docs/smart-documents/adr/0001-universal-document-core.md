# ADR-0001: Universal Document Core และ Document Components

สถานะ: Accepted · 28 พ.ย. 2569

## บริบท

แผนฉบับแรกออกแบบรอบ "คำสั่งแต่งตั้งคณะกรรมการ": ตาราง `document_groups` / `document_members`
อยู่ในแกนของระบบ ทำให้เอกสารประเภทอื่น (ข้อสอบ ใบงาน แผนการสอน แบบประเมิน) ต้องดัดแปลงโครงสร้างที่ไม่ใช่ของตัวเอง

ขอบเขตใหม่คือแพลตฟอร์มเอกสารทุกประเภทของ Class N

## การตัดสินใจ

1. **Core รู้จักแนวคิดกลางเท่านั้น:**
   - Template และ Template Version
   - Schema (JSON Schema ของข้อมูลที่แก้ได้)
   - Field และ Repeatable Block
   - Data Source
   - Document, Revision, Change Set, Export
2. **Core ไม่มีตาราง คอลัมน์ หรือโค้ดที่อ้างถึงคณะกรรมการ ข้อสอบ หรือประเภทเอกสารใดโดยเฉพาะ**
   ข้อมูลของเอกสารเก็บเป็น `documents.data` (JSON) ที่ตรวจด้วย schema ของ template version นั้น
3. **ความสามารถเฉพาะทางเป็น Document Component** ลงทะเบียนใน component registry
   แต่ละ component ประกอบด้วย:
   - **schema fragment** — รูปร่างข้อมูล (เช่น `committee` = กลุ่มซ้อนกลุ่ม + สมาชิก + บทบาท + หน้าที่)
   - **editor widget** — UI แก้ไขเฉพาะทาง (เช่น ลากวางบุคลากร, ตัวจัดข้อสอบ)
   - **validation rules** — กฎเพิ่มจาก schema (เช่น ประธานมีได้คนเดียวต่อกลุ่ม)
   - **render adapter** — แปลงข้อมูลเป็น repeatable block ที่ engine เติมลงต้นฉบับ
   - **index declaration** (ถ้ามี) — บอกว่าข้อมูลส่วนใดควรทำดัชนี เช่น บุคคลกับหน้าที่ สำหรับภาระงาน
4. Component ชุดแรก (Phase 5): `committee`, `exam`
   Component พื้นฐานที่มากับ Core/Workspace: `text`, `date`, `number`, `choice`, `person`, `table`, `signature`
5. ประเภทเอกสาร (`document_types`) เป็นข้อมูลอ้างอิงสำหรับจัดหมวดและค้นหา ไม่ใช่ตัวกำหนดพฤติกรรมของ Core

## ผลที่ตามมา

- เพิ่มประเภทเอกสารใหม่ = เพิ่ม template (และ component ถ้าต้องมี UI เฉพาะ) โดยไม่มี migration
- ดัชนีเชิงสัมพันธ์ที่ต้องใช้ query (เช่น ใครอยู่ในคำสั่งใด) ต้องสร้างเป็นตารางอนุพันธ์จาก `data`
  ตามที่ component ประกาศ (ดู `document_people` ใน [ERD](../ERD.md))
- ต้องมี JSON Schema validator ที่รันได้ทั้งเบราว์เซอร์และ Edge Function

## ทางเลือกที่ไม่เลือก

- **ตารางเฉพาะต่อประเภทเอกสาร** — query ง่าย แต่ทุกประเภทใหม่ต้องมี migration และ Core ผูกกับประเภทเอกสาร
- **คงโครงสร้างคณะกรรมการไว้ใน Core แล้วเพิ่มประเภทอื่นทีหลัง** — ขัดกับข้อกำหนดของโครงการ
