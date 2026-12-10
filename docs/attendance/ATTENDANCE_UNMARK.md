# ยกเลิกการเช็คชื่อรายบุคคล (Migration 0046)

## ใช้งาน (ครู)
หน้ารายวิชา → แท็บ **เช็กชื่อ** → ปุ่ม ⋯ บนการ์ดนักเรียนที่เช็คแล้ว → **ยกเลิกการเช็คชื่อ**
นักเรียนคนนั้นกลับเป็น "ยังไม่เช็ค" ทันทีและบันทึกอัตโนมัติ (หมายเหตุของคนนั้นหายไปด้วย เพราะอยู่ในรายการเดียวกัน)
นักเรียนที่ยังไม่เช็คจะไม่มีเมนูนี้ เช็คใหม่ได้ตามปกติหลังยกเลิก

## ทำงานอย่างไร
- `attendance_records` ยังไม่มี DELETE policy เหมือนเดิม (ลบตรงจากตารางไม่ได้ ทุกบัญชี)
- เพิ่มฟังก์ชันเดียว `clear_attendance_records(classroom, date, student_ids[], subject, คาบ)` (SECURITY DEFINER)
  ตรวจสิทธิ์ชุดเดียวกับ `save_attendance_session`: ต้องล็อกอิน, เป็นครูประจำห้อง, สอนวิชานั้นและวิชาผูกกับห้อง, นักเรียนทุกคนอยู่ในห้อง
- ลบเฉพาะรายการของนักเรียนที่ระบุ ใน session เดียวตามวัน/วิชา/คาบ ไม่สร้าง session ใหม่ ไม่แตะ session อื่น (โฮมรูม วิชาอื่น คาบอื่น วันอื่น)
- anon เรียกไม่ได้; Hermes agent ถูก trigger ของ 0038 กันไว้
- ถ้ายังไม่ได้ติดตั้ง 0046 หน้าเว็บแจ้ง "ระบบยังไม่รองรับการยกเลิกการเช็คชื่อ…" ส่วนอื่นทำงานตามเดิม

## ติดตั้งบน Production (ต้องได้รับอนุมัติ)
1. สำรองข้อมูล
2. SQL Editor: `docs/attendance/sql/0046_check.sql` — แถว 1–3 ต้อง `true`, แถว 4 เป็น `false`
3. รัน `supabase/migrations/0046_attendance_clear_records.sql` (transaction เดียว, เพิ่มฟังก์ชันอย่างเดียว, รันซ้ำได้)
4. รัน `0046_check.sql` อีกครั้ง — ทุกแถวต้อง `true`

Rollback: `drop function public.clear_attendance_records(uuid, date, uuid[], uuid, integer);` (ไม่มีข้อมูลต้องคืน
— แต่รายการที่ครูยกเลิกไปแล้วจะไม่กลับมา)

## การทดสอบ
- Unit: autosave (ส่ง clear, ลำดับ, ล้มเหลวแล้วลองใหม่, ออกจากหน้า), service, เมนู
- SQL: `supabase/tests/0046_attendance_clear_records.sql` (10 ข้อ) — รันใน CI ผ่าน `scripts/verify-migrations-local.sh`
- Browser + API บน local stack: `scripts/hermes-local-stack/attendance-unmark-it.mjs` (19 ข้อ, desktop + มือถือ)
