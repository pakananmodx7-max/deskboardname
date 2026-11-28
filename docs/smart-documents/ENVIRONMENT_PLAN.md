# แผนสภาพแวดล้อมพัฒนาและการรัน Migration (ฉบับปรับ: ไม่มี Staging)

สถานะ: ใช้แทน STAGING_PLAN เดิม · ตาม [ADR-0011](adr/0011-single-supabase-project.md) · 28 พ.ย. 2569

> **ห้ามส่ง password, key, token หรือ secret ใด ๆ ในแชต** ทุกค่าใส่ใน Dashboard โดยตรง

## 1. ภาพรวม

```
feature/universal-smart-documents ─push─▶ Vercel Preview ─▶ Demo Mode (ข้อมูลจำลองใน memory)
                                          ไม่มี Supabase key — build guard ห้าม

claude/classroom-management-ui-prototype-m8jk44 ─▶ Vercel Production ─▶ Supabase เดิม (Production)
        (ไม่มีการ push/merge จากงานนี้)                               0034 ยังไม่ถูกรัน

ทดสอบฐานข้อมูล: PostgreSQL 16 ในเครื่อง/CI + supabase/tests/00_shim.sql
               scripts/verify-migrations-local.sh (replay 0001–0034, pre/post-check, rollback, tests)
```

## 2. สภาพแวดล้อม

| สภาพแวดล้อม | ฐานข้อมูล | Smart Documents | ใครใช้ |
|---|---|---|---|
| Production (`krunameclass.com`) | Supabase เดิม | ปิด (ทั้ง UI flag และ DB flag) | ผู้ใช้จริงทั้งหมด — **ไม่เปลี่ยน** |
| Preview ของ `feature/universal-smart-documents` | ไม่มี (demo) | เปิด (ตัวแปรเฉพาะ branch) | ทีม/เจ้าของ ตรวจ UI ด้วยข้อมูลจำลอง |
| Preview ของ branch อื่น | ไม่มี (demo) | ปิด | — |
| Local / CI | PostgreSQL 16 ชั่วคราว | ทดสอบ SQL + TS | ทีมพัฒนา |

### ตัวแปร Vercel (ชื่อและ scope — ไม่แสดงค่า)

| ตัวแปร | Production | Preview ทั่วไป | Preview `feature/universal-smart-documents` |
|---|---|---|---|
| `VITE_SUPABASE_URL` | ค่าเดิม | ค่าเดิม (ไม่มีผลเพราะไม่มี key) | ไม่ตั้งเพิ่ม |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | ค่าเดิม | **ต้องไม่มี** (guard ห้าม) | **ต้องไม่มี** |
| `VITE_GOOGLE_API_KEY`, `VITE_GOOGLE_APP_ID` | ค่าเดิม | ค่าเดิม | — |
| `VITE_ENABLE_SMART_DOCUMENTS` | **ห้ามตั้ง** (guard ห้าม) | ไม่ตั้ง | `true` |
| `VITE_APP_ENV` | ไม่ตั้ง | ไม่ตั้ง | `preview` |
| `ALLOW_SMART_DOCUMENTS_IN_PRODUCTION` | ไม่ตั้ง (ตั้งเฉพาะเมื่ออนุมัติเปิดใช้จริง) | — | — |

## 3. ตัวกันพลาด

| ตัวกัน | ไฟล์ | กันอะไร |
|---|---|---|
| Build guard (`prebuild`) | `scripts/check-deploy-env.mjs` | Preview ที่มี Supabase key (จะอ่านข้อมูลจริง), Production ที่เปิด Smart Documents หรือประกาศตัวเป็น preview |
| UI flag | `ENABLE_SMART_DOCUMENTS` | route `/teacher/documents/studio` และการ์ดทางเข้าไม่ถูกสร้างเมื่อปิด |
| DB flag | `app_settings.enable_smart_documents` (0034) | ทุก policy/RPC ของ `smart_doc_*` ปิดเมื่อเป็น false |
| แบนเนอร์ | `EnvironmentBanner` | สับสนระหว่าง Preview กับระบบจริง |
| Migration checks | `supabase/checks/0034_{precheck,postcheck,rollback}.sql` | รันผิดลำดับ/ผิดฐานข้อมูล, ผลไม่ครบ, ถอยกลับไม่ได้ |
| CI | `.github/workflows/ci.yml` | lint/test/build/migration พัง |

## 4. Runbook: รัน migration 0034 บน Production (เมื่อเจ้าของอนุมัติเท่านั้น)

**ยังไม่อนุญาตให้ทำ** — เอกสารนี้เตรียมไว้ให้ตรวจ

ก่อนเริ่ม:

1. ตรวจ `0034_smart_documents_core.sql` ทั้งไฟล์ (ADR-0012 สรุปสิ่งที่เพิ่ม)
2. Backup: Supabase Dashboard → **Database → Backups** ยืนยันว่ามี backup ล่าสุด (แผนเสียเงินมี daily backup / PITR; แผนฟรีให้ `pg_dump` เองก่อน)
3. เลือกช่วงเวลาที่ผู้ใช้น้อย

ขั้นตอนใน **SQL Editor** ของโปรเจกต์ Production:

| # | ทำ | ผลที่ต้องได้ | ถ้าไม่ได้ |
|---|---|---|---|
| 1 | รัน `supabase/checks/0034_precheck.sql` | H1–H7 = `true`; **คัดลอกแถว H8 เก็บไว้** | หยุด แจ้งทีม |
| 2 | รัน `supabase/migrations/0034_smart_documents_core.sql` | สำเร็จ ไม่มี error | error ระหว่างรัน = ทั้งไฟล์ถูกยกเลิก (คำขอเดียว) → หยุด แจ้งทีม |
| 3 | รัน `supabase/checks/0034_postcheck.sql` | P1–P10 = `true`; P11 เท่ากับ H8 ยกเว้น `app_settings` +1 และ `storage_buckets` +1 | รัน `0034_rollback.sql` แล้วแจ้งทีม |
| 4 | ทดสอบหน้าเว็บ Production ตามปกติ (login, ห้องเรียน, เอกสาร) | เหมือนเดิมทุกอย่าง | rollback |

หลังรัน: Smart Documents ยัง **ปิด** (ทั้งสอง flag) ผู้ใช้ไม่เห็นอะไรเปลี่ยน

Rollback (`supabase/checks/0034_rollback.sql`):

- ปฏิเสธถ้า flag เปิดอยู่ หรือ bucket `smart-doc-sources` ยังมีไฟล์ (ลบไฟล์ผ่าน Storage ก่อน)
- ลบเฉพาะ object ของ 0034 และแถว `enable_smart_documents`
- **ไม่ลบ bucket ด้วย SQL** (Supabase ห้าม DELETE ตาราง storage จาก SQL) — ลบ bucket ว่างใน Dashboard → Storage หลัง rollback
- ทดสอบแล้วในเครื่อง (shim จำลองข้อห้ามของ Supabase): หลัง rollback + ลบ bucket ค่า H8 กลับมาตรงกับก่อนรันทุกตัว

**ขั้นตอนฉบับพร้อมใช้: [PRODUCTION_RUNBOOK_0034.md](PRODUCTION_RUNBOOK_0034.md)**

## 5. ทดสอบในเครื่อง / CI

```bash
PGHOST=localhost PGPORT=5432 PGUSER=postgres scripts/verify-migrations-local.sh
```

ทำ: replay 0001–0033 → ใส่ข้อมูลสังเคราะห์ในตารางเดิม → precheck → 0034 → postcheck + เทียบ baseline → rollback → precheck (baseline ต้องเท่าเดิม) → apply ใหม่ → postcheck 0030–0033 → `supabase/tests/0034_smart_documents_core.sql`

ข้อจำกัด: shim ไม่ใช่ Supabase จริง (ไม่มี GoTrue/PostgREST/Storage API) — ดูตารางใน ADR-0011
ถ้า Docker พร้อมในอนาคต: `supabase start` แล้วรัน migration และไฟล์ test เดียวกันกับ Supabase Local ได้ทันที

## 6. การเปิดใช้จริง (อนาคต ต้องอนุมัติแยก)

1. รัน 0034 บน Production (ข้อ 4)
2. เปิด DB flag เฉพาะเมื่อพร้อม: `update public.app_settings set value = 'true' where key = 'enable_smart_documents';`
   (ทุกครูที่มี flag UI จะใช้ได้ — ยังไม่มีการเปิดเฉพาะบัญชี; ดู blocker ใน PHASE_1_REPORT)
3. ตั้ง `VITE_ENABLE_SMART_DOCUMENTS=true` + `ALLOW_SMART_DOCUMENTS_IN_PRODUCTION=true` ใน Production แล้ว redeploy
4. ปิดฉุกเฉิน: ตั้ง DB flag เป็น `false` — มีผลทันที ไม่ต้อง deploy
