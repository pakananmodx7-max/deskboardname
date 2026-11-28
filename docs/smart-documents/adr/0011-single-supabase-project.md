# ADR-0011: ใช้ Supabase Project เดิมเพียงชุดเดียว (ไม่มี Staging)

สถานะ: Accepted · 28 พ.ย. 2569 · **แทนที่บางส่วนของ [ADR-0008](0008-development-isolation.md)** (ข้อ 2 และ 3: Supabase Staging และ Preview → Staging)

## บริบท

เจ้าของโครงการตัดสินใจใช้ Supabase Project เดิมของ Class N (Production) เป็นฐานข้อมูลเป้าหมาย
ไม่สร้าง Staging Project ใหม่ เพื่อลดภาระดูแลระบบ

ผลที่ต้องรับมือ:

- ไม่มีฐานข้อมูลกลางสำหรับทดสอบก่อน Production
- migration ของโมดูลใหม่จะรันครั้งแรกบน Production (เมื่ออนุมัติ)
- Preview ต้องไม่เชื่อมข้อมูล Production

## การตัดสินใจ

1. **ฐานข้อมูลเป้าหมาย:** Supabase Project เดิม — สร้างตารางใหม่ prefix `smart_doc_` เท่านั้น ([ADR-0012](0012-phase1-data-model.md))
2. **การทดสอบฐานข้อมูล:** PostgreSQL 16 ในเครื่อง/CI + shim ของ Supabase (`supabase/tests/00_shim.sql`) ผ่าน `scripts/verify-migrations-local.sh`
   - Docker ไม่พร้อมใน environment ที่ใช้พัฒนา จึงยังไม่ใช้ Supabase Local (`supabase start`) — ใช้ได้ภายหลังโดยไม่ต้องเปลี่ยนไฟล์ migration
3. **Preview = Demo Mode เสมอ:** build guard (`scripts/check-deploy-env.mjs`) หยุด Preview build ใดก็ตามที่มี `VITE_SUPABASE_PUBLISHABLE_KEY`
   Preview ของ branch นี้ใช้ข้อมูลจำลองใน memory (`createDemoStore`) เท่านั้น
4. **Feature flag สองชั้นยังคงเดิม:** UI `VITE_ENABLE_SMART_DOCUMENTS` (ปิด) + DB `app_settings.enable_smart_documents` (ปิด, มากับ 0034)
   guard ไม่ยอมให้ Production build เปิด flag UI จนกว่าจะตั้ง `ALLOW_SMART_DOCUMENTS_IN_PRODUCTION=true` โดยตั้งใจ
5. **Production migration:** รันโดยเจ้าของเท่านั้น หลังอนุมัติ ตามลำดับ precheck → migration → postcheck มี rollback ที่ทดสอบแล้ว
6. **ยกเลิก:** สคริปต์ staging (`supabase/staging/*`, `supabase/checks/assert_staging.sql`) และตัวแปร `STAGING_SUPABASE_PROJECT_REF`, `VITE_APP_ENV=staging`
   — ไม่เคยถูกรันที่ใด จึงลบได้โดยไม่มีผลข้างเคียง

## ข้อจำกัดของผลทดสอบ (ต้องรู้ก่อนอนุมัติ migration)

| ทดสอบได้ใน PostgreSQL + shim | ทดสอบไม่ได้จนกว่าจะรันบน Supabase จริง |
|---|---|
| SQL ถูกต้องและลำดับ migration 0001–0034 | พฤติกรรมของ GoTrue (การสร้าง JWT, claims จริง) |
| RLS, GRANT, ฟังก์ชัน SECURITY DEFINER | PostgREST (การเรียก RPC/select จริงจากเบราว์เซอร์) |
| trigger, constraint, append-only, rollback | Storage API (อัปโหลดจริง, การตรวจ MIME/ขนาดของ bucket) |
| สิทธิ์ตามบทบาท (ครู/admin/นักเรียน/anon) | Realtime, ค่า default privileges ที่ Supabase ตั้งจริง |

แนวทางลดความเสี่ยง: postcheck ตรวจ grant/policy จริงหลังรัน, flag DB ปิดอยู่จึงไม่มีผู้ใช้เข้าถึงจนกว่าจะเปิด, rollback ลบเฉพาะของใหม่

## ผลที่ตามมา

- ความเสี่ยงหลักย้ายไปที่ "วันรัน migration บน Production" — ต้องมี backup, ช่วงเวลาที่ผู้ใช้น้อย และขั้นตอนหยุดที่ชัดเจน
- การทดสอบกับข้อมูลจริงทำได้หลังเปิด flag DB ให้เฉพาะบัญชีทดสอบ (ไม่มีกลไกนี้ใน Phase 1 — ดู blocker ใน PHASE_1_REPORT)
- ถ้าภายหลังต้องการ Staging สามารถย้อนกลับไปใช้ ADR-0008 ได้โดยเพิ่ม project และตัวแปร Preview เฉพาะ branch

## ทางเลือกที่ไม่เลือก

- **Preview เชื่อม Production แบบอ่านอย่างเดียว** — ไม่มีวิธีบังคับ "อ่านอย่างเดียว" ด้วย publishable key; เสี่ยงข้อมูลนักเรียนรั่วผ่าน URL ของ Preview
- **ทดสอบบน Production ด้วยบัญชีทดสอบโดยไม่มี flag** — ขัดข้อกำหนด "ห้ามกระทบผู้ใช้งานเดิม"
