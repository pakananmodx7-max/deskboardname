# แผน Staging Environment และการแยกการพัฒนา (Phase 0B)

สถานะ: แผน · **ยังไม่ได้ดำเนินการ** · การตัดสินใจหลักอยู่ใน [ADR-0008](adr/0008-development-isolation.md)

## 1. สภาพปัจจุบัน

| ส่วน | Production | Preview |
|---|---|---|
| Git branch | `claude/classroom-management-ui-prototype-m8jk44` | branch อื่นทุก branch |
| Domain | `krunameclass.com`, `www.krunameclass.com`, `deskboardname.vercel.app` | URL ต่อ deployment ของ Vercel |
| `VITE_SUPABASE_URL` | มี | มี (ตัวแปรเดียวกับ Production) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | มี | **ไม่มี** → แอปรัน demo mode |
| ฐานข้อมูล | Supabase โปรเจกต์เดียว | — |

## 2. สภาพเป้าหมาย

```
feature/universal-smart-documents ──push──▶ Vercel Preview ──▶ Supabase STAGING
                                                              (ข้อมูลสังเคราะห์, flag เปิด)

claude/classroom-management-ui-prototype-m8jk44 ─▶ Vercel Production ─▶ Supabase PRODUCTION
        (ไม่มีการ push จากงานนี้จนถึง Phase 8)                         (flag ปิด, ไม่มี migration ใหม่)
```

## 3. ขั้นตอน

ผู้ทำ: **เจ้าของ** = ต้องใช้สิทธิ์บัญชี Supabase/Vercel/GitHub · **ทีมพัฒนา** = ทำใน repo

### 3.1 สร้าง Supabase Staging — เจ้าของ

1. สร้างโปรเจกต์ใหม่ชื่อสื่อความหมาย เช่น `classn-staging` ใน region เดียวกับ Production
2. ตั้งรหัสผ่านฐานข้อมูลใหม่ ไม่ใช้ซ้ำกับ Production
3. รัน migration `0001` → `0033` ตามลำดับใน SQL editor (ลำดับเดียวกับที่ Production เคยรัน; ไม่มีไฟล์ `0017`)
4. รันไฟล์ใน `supabase/checks/*_postcheck.sql` ที่มี เพื่อยืนยันผล
5. บันทึกข้อผิดพลาดที่พบระหว่างรัน — ถ้า migration สร้างจากศูนย์ไม่ผ่าน ให้หยุดและรายงาน ไม่แก้ migration เดิม
6. Auth:
   - เพิ่ม Redirect URL ของ Preview (`https://deskboardname-*-pakananmodx7-max.vercel.app/**`)
   - เปิดรับสมัครครูเฉพาะ staging (`app_settings.enable_teacher_registration = true`) เพื่อสร้างบัญชีทดสอบ
7. Storage: bucket ถูกสร้างโดย migration; ตรวจว่าครบ 4 bucket
8. Edge Functions: deploy ชุดเดิมไป staging ด้วย secrets ของ staging
   Google OAuth ใน staging ให้ใช้ OAuth client แยก หรือปิดไว้ถ้าไม่ทดสอบ Drive

### 3.2 ข้อมูลทดสอบ — ทีมพัฒนา

- สคริปต์ seed ข้อมูล **สังเคราะห์** เท่านั้น: ครู 3–5 บัญชี, ห้องเรียน, นักเรียน, รายวิชา
- **ไม่คัดลอกข้อมูล Production** (ข้อมูลนักเรียนและบุคลากรจริง)
- รายชื่อบุคลากรสำหรับทดสอบ Phase 2 ใช้ชุดสมมติที่มีรูปร่างเหมือนไฟล์จริง

### 3.3 Vercel env — เจ้าของ (หรือทีมพัฒนาเมื่อได้รับอนุมัติเป็นรายครั้ง)

| ตัวแปร | Production | Preview |
|---|---|---|
| `VITE_SUPABASE_URL` | ค่าเดิม (จำกัด scope เป็น Production) | URL ของ staging |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | ค่าเดิม | publishable key ของ staging |
| `VITE_ENABLE_SMART_DOCUMENTS` | ไม่ตั้ง (= ปิด) | `true` |
| `VITE_APP_ENV` | ไม่ตั้ง | `staging` |

ข้อควรระวัง:

- ปัจจุบัน `VITE_SUPABASE_URL` เป็นตัวแปรเดียวที่ใช้ทั้งสอง scope ต้อง **แยกเป็นสองค่า** ก่อนเพิ่ม key ของ staging
  มิฉะนั้น Preview จะได้ URL ของ Production คู่กับ key ของ staging หรือกลับกัน
- เปลี่ยน env ของ Production scope ไม่มีผลจนกว่าจะ deploy ใหม่ แต่ต้องตรวจค่าก่อนบันทึก
- ไม่ใส่ service role key ใน Vercel ทุกกรณี (ตัวแปร `VITE_*` ถูกฝังในไฟล์ที่ส่งถึงเบราว์เซอร์)
- Google API key ของ Preview ควรแยก หรือเว้นว่าง

### 3.4 ตัวกันพลาดใน repo — ทีมพัฒนา (Phase 0B)

1. **แบนเนอร์ STAGING** เมื่อ `VITE_APP_ENV = staging`
2. **ตรวจตอน build:** ถ้า `VERCEL_ENV = preview` และ `VITE_SUPABASE_URL` ตรงกับโปรเจกต์ Production ให้ build ล้มเหลว
3. **Feature flag:** `VITE_ENABLE_SMART_DOCUMENTS` ค่าเริ่มต้น `false`; route และเมนูของโมดูลไม่ถูกสร้างเมื่อปิด
4. **Flag ฝั่งฐานข้อมูล:** `app_settings.enable_smart_documents` ค่าเริ่มต้น `false`; RPC/Edge Function ของโมดูลปฏิเสธเมื่อปิด
5. **CI:** GitHub Actions รัน `npm run lint`, `npm test`, `npm run build` บน pull request

### 3.5 GitHub — เจ้าของ

- เปิด branch protection ให้ Production branch: บังคับ pull request, ห้าม force push
- (แนะนำภายหลัง) ตั้ง `main` เป็น Production branch แทนชื่อ `claude/...`

## 4. กระบวนการ migration ของโมดูลนี้

1. เขียน `00NN_*.sql` พร้อม `00NN_precheck.sql`, `00NN_postcheck.sql`, `00NN_rollback.sql`
2. รันบน **staging**: precheck → migration → postcheck
3. ทดสอบ rollback บน staging แล้วรันซ้ำ
4. ทดสอบผ่าน Preview
5. Production: **ไม่รันจนถึง Phase 8** และรันโดยเจ้าของเท่านั้น ตามเอกสารขั้นตอนที่ส่งมอบใน Phase 8

## 5. ค่าใช้จ่ายและข้อจำกัด

- Supabase แผนฟรีหยุดโปรเจกต์ที่ไม่มีการใช้งานช่วงหนึ่ง ต้องปลุกก่อนทดสอบ และจำกัดจำนวนโปรเจกต์ต่อองค์กร
- ถ้า Production อยู่บนแผนฟรีอยู่แล้ว ต้องตรวจว่ายังสร้างโปรเจกต์เพิ่มได้
- บริการแปลง PDF (ถ้าเลือกใน Phase 3) จะมี staging ของตัวเองและค่าใช้จ่ายแยก

## 6. เกณฑ์ว่า Phase 0B เสร็จ

ดู [ACCEPTANCE_CRITERIA.md](ACCEPTANCE_CRITERIA.md#phase-0b--staging--development-isolation)
