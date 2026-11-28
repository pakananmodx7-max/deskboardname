# Staging Environment และการแยกการพัฒนา (Phase 0B)

สถานะ: **ฝั่ง repo พร้อมแล้ว · รอเจ้าของสร้าง Supabase Staging และตั้งค่า Vercel**
การตัดสินใจหลักอยู่ใน [ADR-0008](adr/0008-development-isolation.md) · ผลการตรวจอยู่ใน [PHASE_0B_REPORT](PHASE_0B_REPORT.md)

> **ห้ามส่ง password, key, token หรือ secret ใด ๆ ในแชต**
> ทุกค่าใส่ใน Supabase Dashboard หรือ Vercel Dashboard โดยตรง
> ทีมพัฒนาตรวจผลจาก build log ของ Vercel (แสดงแค่ project ref และ "set/unset" ของ key) จึงไม่ต้องรู้ค่าใด ๆ

---

## 1. ภาพรวม

```
feature/universal-smart-documents ─push─▶ Vercel Preview (ตัวแปรเฉพาะ branch นี้) ─▶ Supabase STAGING
                                           VITE_APP_ENV=staging                      ข้อมูลสังเคราะห์
                                           ตรวจ project ref ก่อน build               app_settings.environment=staging

claude/classroom-management-ui-prototype-m8jk44 ─▶ Vercel Production (ค่าเดิม ไม่แก้) ─▶ Supabase PRODUCTION (ไม่แตะ)

branch อื่น ─▶ Vercel Preview (ค่าเดิม: ไม่มี key) ─▶ demo mode
```

### สภาพปัจจุบัน (ตรวจผ่าน Vercel API 28 พ.ย. 2569, ดูเฉพาะชื่อและ scope ไม่ได้อ่านค่า)

| ตัวแปร | Production | Preview (ทุก branch) | หมายเหตุ |
|---|---|---|---|
| `VITE_SUPABASE_URL` | ✓ | ✓ | ตัวแปรเดียวใช้ร่วมกัน (ค่า Production) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | ✓ | — | Preview จึงรัน demo mode |
| `VITE_GOOGLE_API_KEY` | ✓ | ✓ | |
| `VITE_GOOGLE_APP_ID` | ✓ | — | |

Deployment Protection: เปิด (Vercel Authentication สำหรับทุก deployment ยกเว้น custom domain)
ทำให้ URL ของ Preview เปิดได้เฉพาะคนที่ login Vercel และอยู่ในทีม

---

## 2. Checklist

ผู้ทำ: **[คุณ]** = ทำใน Supabase/Vercel/GitHub Dashboard · **[ทีม]** = ทำใน repo/ตรวจผล

| # | ขั้นตอน | ผู้ทำ | สถานะ |
|---|---|---|---|
| S1 | ตรวจว่า migration 0001–0033 สร้างฐานข้อมูลจากศูนย์ได้ (PostgreSQL 16 ในเครื่อง) | [ทีม] | ✅ ผ่าน |
| S2 | Build guard, feature flag, แบนเนอร์ STAGING, identity check, seed, CI | [ทีม] | ✅ เสร็จ |
| S3 | สร้าง Supabase project ใหม่สำหรับ staging | [คุณ] | ⏳ |
| S4 | ตั้งค่า Authentication ของ staging | [คุณ] | ⏳ |
| S5 | รัน migration 0001–0033 บน staging | [คุณ] | ⏳ |
| S6 | Mark ฐานข้อมูลเป็น staging + รัน postcheck | [คุณ] | ⏳ |
| S7 | สร้างบัญชีทดสอบ | [คุณ] | ⏳ |
| S8 | ใส่ข้อมูลสังเคราะห์ | [คุณ] | ⏳ |
| S9 | Edge Functions + secrets ของ staging (ทำเมื่อต้องทดสอบ Drive/Hermes เท่านั้น) | [คุณ] | ⏸ ภายหลัง |
| S10 | เพิ่มตัวแปร Preview เฉพาะ branch ใน Vercel | [คุณ] | ⏳ |
| S11 | Redeploy Preview และตรวจ build log | [คุณ] + [ทีม] | ⏳ |
| S12 | ทดสอบ login บน Preview ด้วยบัญชีทดสอบ | [คุณ] | ⏳ |
| S13 | Branch protection ของ Production branch | [คุณ] | ⏳ |

---

## 3. ขั้นตอนใน Supabase Dashboard

### S3. สร้างโปรเจกต์ staging

1. เข้า supabase.com/dashboard → เลือก Organization เดียวกับ Production
2. ดู region ของ Production ก่อน: เปิดโปรเจกต์ Production → **Project Settings → General** → จดชื่อ region
   (อ่านอย่างเดียว ไม่แก้อะไร)
3. กลับหน้า Organization → **New project**
   - Name: `classn-staging`
   - Database Password: กด **Generate a password** แล้วเก็บในตัวจัดการรหัสผ่านของคุณ **ห้ามใช้ซ้ำกับ Production และห้ามส่งในแชต**
   - Region: เดียวกับ Production
   - Plan/Compute: เล็กที่สุดที่มี
4. รอสร้างเสร็จ แล้วเปิด **Project Settings → General** จด **Project ID** (คือ project ref, 20 ตัวอักษร)
   project ref ไม่ใช่ความลับ (อยู่ใน URL ที่เบราว์เซอร์เรียกทุกครั้ง) แต่ไม่จำเป็นต้องส่งให้ทีม เพราะทีมเห็นจาก build log ได้
5. ถ้าแผนฟรีสร้างโปรเจกต์เพิ่มไม่ได้ ให้หยุดและแจ้งทีม

### S4. Authentication

1. **Authentication → Sign In / Providers** → Email: เปิด; **Confirm email** จะเปิดหรือปิดก็ได้ (บัญชีทดสอบสร้างแบบ Auto Confirm)
2. **Authentication → URL Configuration**
   - Site URL: `https://deskboardname-git-feature-universal-sma-5d15f7-pakananmodx7-max.vercel.app`
     (URL ประจำ branch นี้ที่ Vercel สร้างให้ — ตรวจผ่าน Vercel API แล้ว 28 พ.ย. 2569)
   - Redirect URLs: เพิ่ม `https://deskboardname-*-pakananmodx7-max.vercel.app/**`
   - **ห้ามใส่** `krunameclass.com` ในโปรเจกต์ staging
3. ไม่ต้องตั้ง SMTP; อีเมลของ staging ใช้ของ Supabase (มีจำกัดจำนวนต่อชั่วโมง ซึ่งพอสำหรับทดสอบ)

### S5. รัน migration

ทำใน **SQL Editor** ของ **staging** เท่านั้น — ก่อนกด Run ทุกครั้ง ตรวจชื่อโปรเจกต์ที่มุมซ้ายบนว่าเป็น `classn-staging`

1. เปิดไฟล์ `supabase/migrations/0001_init.sql` ใน GitHub (branch `feature/universal-smart-documents`) → คัดลอกทั้งไฟล์ → วางใน SQL Editor → **Run**
2. ทำซ้ำตามลำดับเลขจนถึง `0033_teacher_workspace.sql` (ไม่มีไฟล์ `0017`; รวม 32 ไฟล์)
3. ถ้าไฟล์ใดขึ้น error: **หยุด** จดชื่อไฟล์และข้อความ error แล้วแจ้งทีม ห้ามแก้ migration เอง
   (ทีมทดสอบลำดับนี้บน PostgreSQL 16 แล้วผ่านครบ แต่ Supabase จริงอาจต่างใน schema `auth`/`storage`)

ทางเลือกที่เร็วกว่า (ถ้าคุณใช้ Supabase CLI อยู่แล้ว): `supabase link --project-ref <staging ref>` แล้ว `supabase db push`
ต้องตรวจให้แน่ว่า link กับ **staging** และเก็บ password ในเครื่องของคุณเท่านั้น

### S6. Mark เป็น staging และตรวจผล

1. รัน `supabase/staging/01_mark_as_staging.sql` → ต้องเห็นแถว `environment | {"name": "staging", …}`
   - สคริปต์นี้ **ปฏิเสธ** ถ้าฐานข้อมูลมีข้อมูลอยู่แล้ว (นักเรียน/ห้องเรียน/รายวิชา/งานส่ง หรือบัญชีเกิน 5) จึงใช้กับ Production ไม่ได้
2. รัน `supabase/checks/assert_staging.sql` → ต้องเห็น `Environment check passed: STAGING`
3. รัน `supabase/checks/0030_postcheck.sql` ถึง `0033_postcheck.sql` → คอลัมน์ `ok` ต้องเป็น `true` ทุกแถว
4. **Storage** → ต้องเห็น 4 bucket: `assignment-files`, `avatars` (public), `lesson-files`, `submission-files`
   (สร้างโดย migration ไม่ต้องสร้างเอง)

### S7. บัญชีทดสอบ

1. เปิดรับสมัครครู **เฉพาะ staging**: ใน SQL Editor ของ staging รัน
   ```sql
   -- วางบล็อกใน supabase/checks/assert_staging.sql ไว้ก่อนบรรทัดนี้
   update public.app_settings set value = 'true' where key = 'enable_teacher_registration';
   ```
2. **Authentication → Users → Add user → Create new user**
   - `classn.staging.teacher1@example.com` · ตั้งรหัสผ่านทดสอบ · ✔ **Auto Confirm User**
   - `classn.staging.teacher2@example.com` · เหมือนกัน
   - รหัสผ่านทดสอบเก็บเอง ไม่ส่งในแชต
3. (ทางเลือก) บัญชีนักเรียนทดสอบ: สมัครผ่านหน้า `/student/signup` บน Preview ด้วยอีเมล `classn.staging.student1@example.com`

### S8. ข้อมูลสังเคราะห์

รัน `supabase/staging/02_seed_synthetic.sql`
→ ได้ครูทดสอบละ 1 ห้องเรียน 1 รายวิชา 20 นักเรียน (ชื่อสมมติทั้งหมด) · รันซ้ำได้ไม่เกิดข้อมูลซ้ำ
**ห้ามนำเข้าข้อมูลนักเรียนหรือบุคลากรจริง** เว้นแต่ได้รับอนุญาตเป็นลายลักษณ์อักษร

### S9. Edge Functions และ secrets (ภายหลัง)

ยังไม่จำเป็นใน Phase 0B–1 ทำเมื่อต้องทดสอบ Google Drive หรือ Hermes บน staging

| Secret | ที่มา | หมายเหตุ |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Supabase ใส่ให้อัตโนมัติ | ของ staging เอง |
| `ALLOWED_ORIGIN` | ตั้งเอง | `https://deskboardname-git-feature-universal-sma-5d15f7-pakananmodx7-max.vercel.app` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI` | Google Cloud | ใช้ OAuth client **แยก** จาก Production หรือไม่ตั้งเลยถ้าไม่ทดสอบ Drive |

ตั้งที่ **Edge Functions → Secrets** ของโปรเจกต์ staging · deploy ด้วย `supabase functions deploy <name> --project-ref <staging ref>`

---

## 4. ขั้นตอนใน Vercel Dashboard

### S10. ตัวแปรเฉพาะ branch (ไม่แตะตัวแปรเดิม)

**Project `deskboardname` → Settings → Environment Variables → Add New**
เพิ่มทีละตัว ทุกตัวตั้งดังนี้:

- Environments: ติ๊ก **Preview เท่านั้น** (เอา Production และ Development ออก)
- **Preview branch: เลือก/พิมพ์ `feature/universal-smart-documents`** (ไม่ใช่ "All Preview branches")
- ตัวแปรที่เป็น key ให้เปิด **Sensitive**

| Key | Value | Sensitive |
|---|---|---|
| `VITE_SUPABASE_URL` | `https://<staging ref>.supabase.co` (Project Settings → Data API → Project URL) | ไม่จำเป็น |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | publishable key ของ staging (Project Settings → API Keys → Publishable key) | ✓ |
| `STAGING_SUPABASE_PROJECT_REF` | Project ID ของ staging | ไม่จำเป็น |
| `VITE_APP_ENV` | `staging` | ไม่จำเป็น |
| `VITE_ENABLE_SMART_DOCUMENTS` | `true` | ไม่จำเป็น |

ข้อสำคัญ:

- **ห้ามแก้หรือลบ** `VITE_SUPABASE_URL` ตัวเดิม (Production + Preview) — ตัวแปรเฉพาะ branch ที่ชื่อซ้ำจะ **ทับค่า** ของ Preview ทั่วไปเฉพาะ branch นี้
  ถ้า Vercel แจ้งว่าชื่อซ้ำและไม่ยอมบันทึก ให้หยุดและแจ้งทีม **อย่าแก้ตัวแปรเดิม**
- **ห้ามใส่** `service_role` key หรือ secret key ของ Supabase ใน Vercel ทุกกรณี (ตัวแปร `VITE_*` ถูกส่งถึงเบราว์เซอร์)
- `VITE_GOOGLE_API_KEY` เดิมยังถูกใช้ใน Preview; ปล่อยไว้ได้ (เป็น key สาธารณะที่จำกัด referrer)

### S11. Redeploy และตรวจ

1. **Deployments** → เลือก deployment ล่าสุดของ `feature/universal-smart-documents` → **⋯ → Redeploy**
   (ตัวแปรใหม่มีผลเฉพาะ build ใหม่)
2. เปิด **Build Logs** หาบรรทัด `[check-deploy-env]` ต้องเป็น:
   ```
   vercel_env             preview
   git_branch             feature/universal-smart-documents
   app_env                staging
   data_mode              supabase
   supabase_project_ref   <staging ref>
   publishable_key        set
   staging_project_ref    <staging ref>
   smart_documents_flag   on
   [check-deploy-env] OK
   ```
   ถ้า build หยุดพร้อม `ERROR` แปลว่า guard กันไว้ — อ่านข้อความและแก้ตัวแปร **ของ Preview branch นี้**
3. แจ้งทีมว่า redeploy แล้ว ทีมตรวจ build log ผ่าน Vercel API ได้โดยไม่ต้องรู้ค่าใด ๆ

### S12. ทดสอบบน Preview

- เปิด URL ของ Preview (ต้อง login Vercel) → ต้องเห็นแถบ **STAGING · ระบบทดสอบ ข้อมูลจำลอง · <staging ref>** ด้านบน
- login ด้วย `classn.staging.teacher1@example.com` → ต้องเห็นห้องเรียน "ม.1/1 (ทดสอบ)" และนักเรียน 20 คน
- เปิด `krunameclass.com` → **ไม่มี** แถบ STAGING และข้อมูลเป็นของจริงตามเดิม

---

## 5. GitHub (S13)

**Settings → Branches → Add branch ruleset** (หรือ Branch protection rule)

- Target: `claude/classroom-management-ui-prototype-m8jk44`
- ✔ Require a pull request before merging
- ✔ Block force pushes · ✔ Restrict deletions
- (หลัง CI รันผ่านครั้งแรก) ✔ Require status checks: `Lint, test, build`, `Replay migrations on disposable Postgres`

---

## 6. ก่อนรัน migration ทุกครั้ง (environment identity)

1. ดูชื่อโปรเจกต์มุมซ้ายบนของ Supabase Dashboard ว่าเป็น `classn-staging`
2. **วางบล็อกจาก `supabase/checks/assert_staging.sql` ไว้บรรทัดแรก** แล้วตามด้วย SQL ที่จะรัน ในการกด Run ครั้งเดียว
   - บน staging: ผ่าน แล้วรันต่อ
   - บน Production: หยุดทันทีด้วย `STOP: this is not the staging database` และ **ไม่มีคำสั่งใดหลังจากนั้นถูกรัน**
     (SQL Editor ส่งทั้งข้อความเป็นคำขอเดียว error ในบล็อกแรกยกเลิกทั้งหมด)
3. Migration ของ Smart Documents ทุกไฟล์จะมาพร้อม precheck / postcheck / rollback และทดสอบบน PostgreSQL ในเครื่องและ CI ก่อน
4. **Production: ไม่รันจนถึง Phase 8** และรันโดยเจ้าของเท่านั้น

## 7. ตัวกันพลาดที่อยู่ใน repo

| ตัวกัน | ไฟล์ | กันอะไร |
|---|---|---|
| Build guard (`prebuild`) | `scripts/check-deploy-env.mjs` | Preview ที่ต่อ Supabase แต่ไม่ใช่ staging, staging ที่ชี้ project อื่น, Production ที่ตั้ง staging หรือเปิด Smart Documents |
| Feature flag | `src/lib/feature-flags.ts` (`ENABLE_SMART_DOCUMENTS`) | โมดูลใหม่ปิดเป็นค่าเริ่มต้น |
| แบนเนอร์ | `src/features/environment/environment-banner.tsx` | สับสนระหว่าง staging กับระบบจริง |
| Staging marker | `supabase/staging/01_mark_as_staging.sql` | mark ฐานข้อมูลที่มีข้อมูลจริง |
| Identity check | `supabase/checks/assert_staging.sql` | รัน SQL ผิดโปรเจกต์ |
| Seed guard | บล็อกแรกของ `supabase/staging/02_seed_synthetic.sql` | ใส่ข้อมูลทดสอบในฐานข้อมูลจริง |
| Migration replay | `scripts/verify-migrations-local.sh` + `supabase/tests/00_shim.sql` | migration ที่สร้างฐานข้อมูลจากศูนย์ไม่ได้ |
| CI | `.github/workflows/ci.yml` | lint/test/build/migration พังก่อน merge (ไม่มี secret ไม่ deploy) |

## 8. ค่าใช้จ่ายและข้อจำกัด

- Supabase แผนฟรีหยุดโปรเจกต์ที่ไม่มีการใช้งานราว 1 สัปดาห์ → กด **Restore** ก่อนทดสอบ และจำกัดจำนวนโปรเจกต์ฟรีต่อองค์กร
- Shim ในเครื่องไม่ใช่ Supabase จริง: การทดสอบที่ขึ้นกับ GoTrue/Storage API ต้องทำบน staging
- บริการแปลง PDF (ถ้าเลือกใน Phase 3) จะมี staging และค่าใช้จ่ายของตัวเอง
