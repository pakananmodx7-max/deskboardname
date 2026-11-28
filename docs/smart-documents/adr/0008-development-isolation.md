# ADR-0008: การแยกสภาพแวดล้อมพัฒนา

สถานะ: Accepted · 28 พ.ย. 2569 · **ข้อ 2 (Supabase Staging) และข้อ 3 (Preview → Staging) ถูกแทนที่โดย [ADR-0011](0011-single-supabase-project.md)** — ข้ออื่นยังใช้

## บริบท

- Production build จาก branch `claude/classroom-management-ui-prototype-m8jk44`; push = deploy ทันที
- Supabase มีโปรเจกต์เดียว; migration รันด้วยมือบน Production
- Preview deployment ไม่มี publishable key จึงรัน demo mode
- repo ไม่มี CI

## การตัดสินใจ

1. **Branch:** งานทั้งหมดอยู่บน `feature/universal-smart-documents`
   ห้าม push หรือ merge เข้า Production branch จนกว่าจะผ่าน Phase 8 และเจ้าของอนุมัติ
2. **ฐานข้อมูล:** สร้าง **Supabase project แยกสำหรับ staging**
   migration ของโมดูลนี้รันบน staging เท่านั้นจนถึง Phase 8
3. **Preview → Staging:** ตัวแปร env ของ Vercel แยกตาม scope
   Preview ใช้ URL และ publishable key ของ staging; Production คงค่าเดิม
4. **Feature flag สองชั้น ปิดเป็นค่าเริ่มต้น**
   - UI: `VITE_ENABLE_SMART_DOCUMENTS` (ค่าเริ่มต้น `false`; เปิดเฉพาะ Preview)
   - ฐานข้อมูล: `app_settings.enable_smart_documents` (ค่าเริ่มต้น `false`) ตรวจใน RPC/Edge Function
   ตามรูปแบบเดิมของ `ENABLE_TEACHER_REGISTRATION`
5. **การแยกโค้ด:**
   - UI อยู่ใน `src/features/smart-documents/`, โหลดแบบ lazy
   - ตารางใหม่ทั้งหมด ไม่ `alter` ตารางเดิม
   - Edge Function ใหม่แยกไฟล์; การเพิ่ม tool ใน `teacher-agent-tools` ทำใน Phase 6 เท่านั้น
6. **ไม่แก้ระบบเดิมโดยไม่จำเป็น:** ห้องเรียน, Authentication, นักเรียน, Hermes
   การแตะไฟล์นอกโมดูลจำกัดที่: router (เพิ่ม route), เมนูเอกสาร (เพิ่มทางเข้า), feature-flags
7. **Migration ทุกไฟล์** มาพร้อม precheck / postcheck / rollback ตามแบบ 0030–0033
8. **ข้อมูล staging:** ข้อมูลสังเคราะห์เท่านั้น ไม่คัดลอกข้อมูล Production
9. **CI:** เพิ่ม workflow ตรวจ test / lint / build บน pull request (Phase 0B)

## ผลที่ตามมา

- มีค่าใช้จ่ายและงานดูแลโปรเจกต์ staging
- การสร้าง staging จาก migration 0001–0033 เป็นการพิสูจน์ครั้งแรกว่า migration สร้างฐานข้อมูลจากศูนย์ได้
  อาจพบความต่างจาก Production (เช่น ไม่มีไฟล์ 0017)
- เจ้าของระบบต้องเป็นผู้ทำขั้นตอนที่ใช้สิทธิ์ (สร้างโปรเจกต์, ตั้ง env, branch protection)

## ทางเลือกที่ไม่เลือก

- **Supabase Branching** — ต้องใช้แผนเสียเงินและให้ Supabase รัน migration จาก repo อัตโนมัติ
  ซึ่งขัดกับวิธีรัน migration ด้วยมือที่ใช้อยู่; ทบทวนได้ภายหลัง
- **ทดสอบบน Production หลัง feature flag** — ขัดข้อกำหนด "ห้าม migration บน Production"
