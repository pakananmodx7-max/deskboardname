# Phase 0B — Staging & Development Isolation: รายงานผล

> **ฉบับปรับ 28 พ.ย. 2569 (ADR-0011):** เจ้าของตัดสินใจใช้ Supabase Project เดิม ไม่สร้าง Staging
> - ขั้น S3–S12 (สร้าง/ตั้งค่า staging) **ยกเลิก**; สคริปต์ staging ถูกลบ
> - Preview ทำงาน Demo Mode เสมอ — build guard หยุด Preview ที่มี Supabase key
> - การทดสอบฐานข้อมูลใช้ PostgreSQL ในเครื่อง/CI; ขั้นตอนรัน migration บน Production อยู่ใน [ENVIRONMENT_PLAN.md](ENVIRONMENT_PLAN.md)
> - เนื้อหาด้านล่างคือรายงานฉบับเดิม เก็บไว้เป็นประวัติ

วันที่ 28 พ.ย. 2569 · branch `feature/universal-smart-documents` · commit งานหลัก `be1dbb2`
สถานะ: **ฝั่ง repo เสร็จและตรวจแล้ว — รอเจ้าของสร้าง Supabase Staging และตั้งค่า Vercel (ขั้น S3–S13)**

ขั้นตอนละเอียดสำหรับเจ้าของ: [STAGING_PLAN.md](STAGING_PLAN.md)

---

## 1. Staging setup checklist

| # | ขั้นตอน | ผู้ทำ | สถานะ |
|---|---|---|---|
| S1 | Migration 0001–0033 สร้างฐานข้อมูลจากศูนย์ได้ | ทีม | ✅ ผ่าน (PostgreSQL 16 ในเครื่อง + CI) |
| S2 | ตัวกันพลาดใน repo (guard, flag, banner, identity check, seed, CI) | ทีม | ✅ เสร็จ |
| S3 | สร้าง Supabase project `classn-staging` | เจ้าของ | ⏳ |
| S4 | ตั้งค่า Authentication (URL, Redirect) | เจ้าของ | ⏳ |
| S5 | รัน migration 0001–0033 บน staging | เจ้าของ | ⏳ |
| S6 | Mark staging + postcheck + ตรวจ 4 buckets | เจ้าของ | ⏳ |
| S7 | บัญชีทดสอบ 2 บัญชี | เจ้าของ | ⏳ |
| S8 | ข้อมูลสังเคราะห์ | เจ้าของ | ⏳ |
| S9 | Edge Functions + secrets ของ staging | เจ้าของ | ⏸ เมื่อทดสอบ Drive/Hermes |
| S10 | ตัวแปร Preview เฉพาะ branch ใน Vercel | เจ้าของ | ⏳ |
| S11 | Redeploy + ตรวจ build log | เจ้าของ + ทีม | ⏳ |
| S12 | ทดสอบ login บน Preview | เจ้าของ | ⏳ |
| S13 | Branch protection ของ Production branch | เจ้าของ | ⏳ |

## 2. สิ่งที่ดำเนินการสำเร็จ

| งาน | ไฟล์ | ผลตรวจ |
|---|---|---|
| Build guard ตรวจตัวตนของ environment ก่อน build ทุกครั้ง | `scripts/check-deploy-env.mjs` (+ `prebuild` ใน `package.json`) | 15 unit tests ผ่าน; รันจริงบน Vercel Preview แล้วผ่าน |
| Feature flag `ENABLE_SMART_DOCUMENTS` ค่าเริ่มต้นปิด | `src/lib/feature-flags.ts` | test ยืนยันค่าเริ่มต้น `false`; ยังไม่มีโค้ดใดอ่านค่า |
| แบนเนอร์ STAGING | `src/features/environment/`, `src/lib/app-environment.ts`, 2 บรรทัดใน `src/App.tsx` | test: Production ไม่แสดงอะไร; build แบบ staging จำลองแสดงแถบพร้อม project ref |
| Staging marker ที่ปฏิเสธฐานข้อมูลที่มีข้อมูล | `supabase/staging/01_mark_as_staging.sql` | ทดสอบในเครื่อง: ปฏิเสธเมื่อมีข้อมูล, ผ่านเมื่อว่าง |
| Identity check ก่อนรัน SQL | `supabase/checks/assert_staging.sql` | ทดสอบ: ฐานที่ไม่ถูก mark (แทน Production) หยุดทันที |
| ข้อมูลสังเคราะห์ | `supabase/staging/02_seed_synthetic.sql` | ทดสอบ: ปฏิเสธบนฐานที่ไม่ใช่ staging; รัน 2 ครั้งได้ 40 นักเรียนเท่าเดิม |
| Migration replay | `scripts/verify-migrations-local.sh`, `supabase/tests/00_shim.sql` | 32 ไฟล์ผ่าน; postcheck 0030–0033 เป็น true ทั้ง 35 ข้อ |
| CI (ไม่มี secret ไม่ deploy) | `.github/workflows/ci.yml` | run แรกผ่านทั้ง 2 jobs ใน 48 วินาที |
| แผน staging ละเอียด | `docs/smart-documents/STAGING_PLAN.md` | — |
| ADR-0005 ข้อเสนอ Oracle VPS | `docs/smart-documents/adr/0005-hermes-integration.md` ส่วนที่ 5 | — |
| `.env.example` | ชื่อตัวแปรใหม่และคำอธิบาย (ไม่มีค่า) | — |

## 3. สิ่งที่เจ้าของต้องตั้งค่าเอง

ทำตาม [STAGING_PLAN.md](STAGING_PLAN.md) ขั้น S3–S13 สรุป:

1. **Supabase:** สร้าง `classn-staging` (region เดียวกับ Production, รหัสผ่านใหม่) → ตั้ง URL Configuration → รัน migration 0001–0033 → `01_mark_as_staging.sql` → postcheck → เปิดรับสมัครครู **เฉพาะ staging** → สร้างบัญชีทดสอบ 2 บัญชี → `02_seed_synthetic.sql`
2. **Vercel:** เพิ่ม 5 ตัวแปร scope **Preview + branch `feature/universal-smart-documents` เท่านั้น** → Redeploy → แจ้งทีม
   **ไม่แก้ตัวแปรเดิมตัวใด**
3. **GitHub:** branch protection ของ `claude/classroom-management-ui-prototype-m8jk44`

ทีมพัฒนาไม่ต้องรู้ค่า key หรือ password ใด ๆ: ตรวจผลจาก build log ผ่าน Vercel API ซึ่งแสดงแค่ project ref และ set/unset

## 4. Environment variable names และ scopes (ไม่แสดงค่า)

### ตัวแปรเดิม — ไม่แก้ไข

| ตัวแปร | Production | Preview (ทุก branch) |
|---|---|---|
| `VITE_SUPABASE_URL` | ✓ | ✓ (ค่าเดียวกับ Production) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | ✓ | — |
| `VITE_GOOGLE_API_KEY` | ✓ | ✓ |
| `VITE_GOOGLE_APP_ID` | ✓ | — |

### ตัวแปรใหม่ — Preview, branch `feature/universal-smart-documents` เท่านั้น

| ตัวแปร | ความหมาย | ถึงเบราว์เซอร์? | Sensitive |
|---|---|---|---|
| `VITE_SUPABASE_URL` | URL ของ staging (ทับค่า Preview ทั่วไปเฉพาะ branch นี้) | ใช่ (ไม่ลับ) | — |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | publishable key ของ staging | ใช่ (ออกแบบให้เปิดเผยได้) | ✓ |
| `STAGING_SUPABASE_PROJECT_REF` | project ref ของ staging ให้ guard เทียบ | **ไม่** (ไม่มี `VITE_`) | — |
| `VITE_APP_ENV` | `staging` | ใช่ | — |
| `VITE_ENABLE_SMART_DOCUMENTS` | `true` | ใช่ | — |

### ตัวแปรที่ห้ามมีใน Vercel

`SUPABASE_SERVICE_ROLE_KEY`, secret key ของ Supabase, รหัสผ่านฐานข้อมูล, Google client secret — อยู่ใน Supabase Edge Function secrets เท่านั้น

### ตัวแปรสำรองสำหรับ Phase 8

`ALLOW_SMART_DOCUMENTS_IN_PRODUCTION` — ต้องตั้งโดยตั้งใจเพื่อให้ guard ยอมเปิดโมดูลใน Production

## 5. Preview deployment status

| Deployment | Commit | สถานะ | Guard |
|---|---|---|---|
| Preview `feature/universal-smart-documents` | `be1dbb2` | READY | `vercel_env preview · data_mode demo · publishable_key unset · app_env (unset)` → **OK** |
| Preview `feature/universal-smart-documents` | `5d7ad50` | READY | (ก่อนมี guard) |
| **Production** | `da0a35b` | READY · `krunameclass.com`, `www.krunameclass.com` | ไม่ถูกแตะ |

- Preview ตอนนี้รัน **demo mode**: URL ของ Preview ทั่วไปเป็นของ Production แต่ไม่มี key → เชื่อม Production ไม่ได้ และ guard ยืนยันจาก build log จริง
- URL ประจำ branch: `deskboardname-git-feature-universal-sma-5d15f7-pakananmodx7-max.vercel.app` (มี Vercel Authentication ป้องกัน)
- ทีมไม่สามารถเปิด URL ของ Preview จาก container ได้ (เครือข่ายถูกจำกัดและ Preview มี Vercel Authentication) จึงตรวจผ่าน API และ build log

## 6. Updated ADR-0005 proposal

[ADR-0005 ส่วนที่ 5](adr/0005-hermes-integration.md#5-ข้อเสนอ-phase-0b-hermes-บน-oracle-vps-ผ่าน-authenticated-document-job-queue): Hermes บน Oracle VPS ผ่าน Authenticated Document Job Queue — **ยังไม่ตัดสินใจ**

- **คิวงานที่ผูกกับผู้สั่ง:** `agent_jobs` สร้างผ่าน RPC ด้วย session ของครู มี RLS และ idempotency key
- **Worker บน VPS:** ดึงงานผ่าน HTTPS ขาออกอย่างเดียว ไม่มี service role key ไม่มี connection string ไม่ต้องเปิด port ขาเข้า
- **สิทธิ์ตามงาน:** allowlist ของ tool ต่อชนิดงาน และทำงานในนามผู้สั่งภายใต้ RLS เดิม
- **ตรวจ revision:** งานผูก `base_seq`; ถ้าเอกสารเปลี่ยนระหว่างทาง change set เป็น superseded หรือ rebase เมื่อไม่ชนกัน
- **ผู้ใช้อนุมัติ:** ผลเป็น change set ที่ต้องอนุมัติเสมอ
- **ส่งผล:** เว็บผ่าน Realtime, Telegram ผ่าน Hermes
- **Retry/Idempotency:** lease, `skip locked`, จำกัดจำนวนครั้ง, `(job_id, step_key)` unique
- **Audit log:** append-only
- **ต้องตรวจกับ Hermes runtime จริง 8 ข้อ (R1–R8)** ก่อนเลือก; ทางเลือก A (กระจกกิจกรรม) เป็นทางสำรอง

## 7. Remaining blockers

| # | Blocker | ผลกระทบ | ผู้ปลดล็อก |
|---|---|---|---|
| 1 | ยังไม่มี Supabase staging project | ปิด Phase 0B ไม่ได้; Phase 1 ไม่มีที่รัน migration | เจ้าของ (S3–S8) |
| 2 | ยังไม่ได้ตั้งตัวแปร Preview เฉพาะ branch | Preview ยังเป็น demo mode | เจ้าของ (S10–S11) |
| 3 | ยังไม่ได้ยืนยันว่า Vercel ยอมให้ตัวแปรเฉพาะ branch ชื่อซ้ำกับตัวแปร Preview ทั่วไป | ถ้าไม่ยอม ต้องวางแผนใหม่โดยไม่แตะตัวแปร Production | เจ้าของ (S10) — หยุดและแจ้งทีมถ้าบันทึกไม่ได้ |
| 4 | Branch protection ยังไม่เปิด | push เข้า Production branch โดยไม่ตั้งใจยังทำได้ | เจ้าของ (S13) |
| 5 | Supabase แผนฟรีอาจสร้างโปรเจกต์เพิ่มไม่ได้ | ต้องเลือกแผน | เจ้าของ |
| 6 | Hermes runtime (R1–R8) | เฉพาะ Phase 6 | เจ้าของ + ผู้ดูแล Hermes |
| 7 | เอกสารต้นฉบับและข้อมูลบุคลากร ([REQUIRED_INPUTS](REQUIRED_INPUTS.md)) | Phase 2–3 | โรงเรียน |
| 8 | Vercel token ที่เคยวางในแชต | ความเสี่ยงด้านความปลอดภัย | เจ้าของ (ลบใน Vercel) |

## 8. Phase 0B acceptance results

ตามเกณฑ์ใน [ACCEPTANCE_CRITERIA.md](ACCEPTANCE_CRITERIA.md#phase-0b--staging--development-isolation)

| เกณฑ์ | ผล | หลักฐาน |
|---|---|---|
| มี Supabase staging สร้างจาก migration 0001–0033 และผ่าน postcheck | ⏳ **รอเจ้าของ** — ส่วนที่ทำได้ล่วงหน้า ✅: 32 ไฟล์ replay ผ่านบน PostgreSQL 16 และ CI, postcheck 35/35 | `scripts/verify-migrations-local.sh`, CI run 46141649303 |
| Preview login และอ่าน/เขียนข้อมูล staging ได้ | ⏳ รอ S10–S12 | — |
| แบนเนอร์ STAGING; build ล้มเหลวถ้า Preview ชี้ project อื่น | ✅ | `environment.test.ts`, `check-deploy-env.test.ts` (กรณี Preview ชี้ Production ref ถูกปฏิเสธ), ภาพจาก build staging จำลอง |
| Production ยังใช้ค่า env เดิมและทำงานปกติ | ✅ | ตัวแปรเดิมไม่ถูกแก้ (ตรวจผ่าน API); Production `da0a35b` READY บน `krunameclass.com` |
| Feature flag ปิดเป็นค่าเริ่มต้น | ✅ UI · ⏳ DB | `ENABLE_SMART_DOCUMENTS = false`; flag ฝั่งฐานข้อมูลจะมากับ migration แรกของโมดูล (Phase 1, staging เท่านั้น) |
| staging มีเฉพาะข้อมูลสังเคราะห์ | ✅ เตรียมแล้ว | seed ใช้ชื่อสมมติทั้งหมด + guard |
| CI รัน lint/test/build บน pull request | ✅ | `.github/workflows/ci.yml`; run แรกผ่าน |
| Production branch มี branch protection | ⏳ รอ S13 | — |

### เกณฑ์ร่วม

| เกณฑ์ | ผล |
|---|---|
| ไม่มี commit เข้า Production branch และไม่มี migration บน Production | ✅ Production branch ยังเป็น `da0a35b`; ไม่มีการเชื่อมต่อ Supabase ใด ๆ |
| lint / test / build ผ่าน; tests เดิมยังผ่าน | ✅ lint 0 error (warning 85 รายการมีอยู่เดิม ไม่มีในไฟล์ใหม่), 172 ไฟล์ / 3,015 tests (เพิ่ม 21), build ผ่าน |
| ปิด flag แล้วแอปเหมือนเดิม | ✅ flag ยังไม่ถูกอ่าน; แบนเนอร์ไม่ render ใน Production |
| ไม่แก้ `profiles`, RLS เดิม, ห้องเรียน, Auth, นักเรียน, Hermes | ✅ ไม่มีไฟล์ใน `supabase/migrations/`, `src/services/`, `supabase/functions/`, `mcp-bridge/` ถูกแก้ |
| ไม่มี secret ใน repo / log / ตัวแปร `VITE_*` | ✅ guard ไม่พิมพ์ key (มี test); `.env.example` ไม่มีค่า |

### ไฟล์เดิมที่ถูกแก้ (เพิ่มบรรทัดเท่านั้น ไม่มีการลบ)

| ไฟล์ | การเปลี่ยนแปลง |
|---|---|
| `package.json` | `prebuild` เรียก guard |
| `src/App.tsx` | import + `<EnvironmentBanner />` (render `null` ใน Production) |
| `src/lib/feature-flags.ts` | เพิ่ม `ENABLE_SMART_DOCUMENTS` |
| `src/vite-env.d.ts` | type ของตัวแปรใหม่ 2 ตัว |
| `.env.example` | ชื่อตัวแปรใหม่ 3 ตัว |

**ผลรวม:** Phase 0B ส่วนของ repo **ผ่าน**; Phase 0B ทั้งหมด **ยังไม่ปิด** จนกว่า S3–S13 เสร็จ — ยังไม่เริ่ม Phase 1
