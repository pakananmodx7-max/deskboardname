# Migration 0034 — ชุด SQL พร้อมใช้บน Supabase Production

ฉบับปรับ 28 พ.ย. 2569 (หลังตรวจ schema Production: **ไม่มี `public.app_settings`**)
สถานะ: **ติดตั้งบน Production แล้ว (28 พ.ย. 2569) — ไฟล์ 0034 ห้ามแก้ไขอีก** · การเปลี่ยนแปลงต่อไปต้องเป็น migration ใหม่ (0035+)
branch `feature/universal-smart-documents`

## 0. สิ่งที่เปลี่ยนจากฉบับก่อน

| ปัญหา | การแก้ |
|---|---|
| Production ไม่มี `public.app_settings` (migration 0028 ไม่เคยถูกรัน) แต่ 0034 เดิมเขียน flag ลงตารางนั้น | 0034 มีตารางตั้งค่าของตัวเอง **`public.smart_doc_settings`** และไม่แตะ `app_settings` อีกเลย |
| precheck เดิมอ้าง `app_settings` ตรง ๆ → error "relation does not exist" | precheck/postcheck ใหม่ตรวจทุก relation ด้วย `to_regclass()` ก่อน — **ไม่ error แม้ตารางหายไป** และรายงานสิ่งที่ขาดเป็นรายการ |
| ไม่รู้ว่า Production ขาดอะไรอีก | preflight มีแถว `I1` (ตารางของ repo ที่ไม่มีใน DB), `I2` (ตารางที่ไม่ได้มาจาก repo เช่น `agent_*`), `I3` (สถานะ 0028) |
| ถ้า dependency ขาด migration จะล้มกลางทาง | 0034 ตรวจ dependency ก่อนเริ่ม และหยุดพร้อมบอกชื่อสิ่งที่ขาด โดยไม่เปลี่ยนอะไร |

### ทำไมไม่ซ่อม `app_settings` (ไม่รัน 0028)

- `app_settings` ใช้โดย 0028 และ 0034 เท่านั้น — **ไม่มีโค้ดเว็บ, Edge Function หรือ bridge ใดอ่านตารางนี้** (ตรวจทั้ง repo)
- 0028 ไม่ได้แค่สร้างตาราง แต่ **แทนที่ `handle_new_user()`** (trigger ตอนสมัครสมาชิก) ให้ปิดการสมัครครูในระดับฐานข้อมูล
  → รัน 0028 = เปลี่ยนพฤติกรรมระบบ Authentication ซึ่งไม่ใช่ขอบเขตของงานนี้
- สร้าง `app_settings` เปล่า ๆ ก็ไม่แก้อะไร และทำให้ประวัติ migration สับสน (เหมือนรัน 0028 ครึ่งเดียว)
- ตารางของโมดูลเอง: ไม่กระทบระบบเดิมเลย, rollback ลบทิ้งได้ทั้งตาราง

### ข้อสังเกตที่ควรตัดสินใจแยก (ไม่อยู่ในงานนี้)

- เพราะ 0028 ไม่ได้ถูกรัน **ฐานข้อมูล Production ยังไม่ปิดการสมัครครูด้วยตัวเอง** — หน้าเว็บซ่อนปุ่มสมัคร (flag ฝั่งเว็บปิด) แต่ผู้ที่เรียก Supabase Auth API ตรงยังสร้างบัญชีครูได้
  ทางเลือก: ปิด "Allow new users to sign up" ใน Dashboard → Authentication → Sign In / Providers (ถ้าไม่ต้องการให้ใครสมัคร) หรืออนุมัติรัน 0028 แยกต่างหาก
- ตาราง `agent_action_requests`, `agent_activity_log`, `agent_connections`, `agent_link_codes` ไม่ได้มาจาก repo นี้ (ตรวจทุก branch) — 0034 ไม่แตะตารางเหล่านี้
- Production มี 33 ตาราง; repo 0001–0033 สร้าง 32 ตาราง → นอกจาก `app_settings` อาจขาดอีก 2 ตาราง — preflight แถว `I1` จะบอกชื่อ (0034 ไม่ขึ้นกับตารางเหล่านั้น)

## 0.0 ผลการติดตั้งบน Production (เจ้าของรัน 28 พ.ย. 2569)

| ขั้น | ผล |
|---|---|
| Preflight | ✅ required 10/10 |
| Migration | ✅ "Success. No rows returned" |
| Postcheck | ✅ required 15/15 |
| P11 | `profiles=37 students=372 classrooms=12 assignments=7 submissions=99 workspace_tasks=1 storage_buckets=4 public_tables=33 public_policies=102` — ตรงกับ B1 ทุกค่า ยกเว้น `storage_buckets` +1 ตามที่คาด |
| Feature flag | `smart_doc_settings.enabled = false` (ยังปิด) |

## 0.1 ผล Preflight บน Production (เจ้าของรัน 28 พ.ย. 2569)

| แถว | ผล |
|---|---|
| R1–R5, A1–A5 | ✅ true ทั้ง 10 แถว |
| I1 | ขาด `student_calendar_entries`, `teacher_student_notifications` (0012), `app_settings` (0028) |
| I2 | `agent_action_requests`, `agent_activity_log`, `agent_connections`, `agent_link_codes` (นอก repo) |
| I3 | app_settings=missing, is_teacher_registration_enabled()=missing, handle_new_user gated=no |
| I4 | 33 tables, 33 with RLS, 102 policies |
| B1 | `profiles=37 students=372 classrooms=12 assignments=7 submissions=99 workspace_tasks=1 storage_buckets=3 public_tables=33 public_policies=102` |

**P11 ที่ต้องได้หลัง migration:**
`profiles=37 students=372 classrooms=12 assignments=7 submissions=99 workspace_tasks=1 storage_buckets=4 public_tables=33 public_policies=102`

ทดสอบซ้ำในเครื่องด้วย DB ที่ปรับให้มีรูปร่างเดียวกับผลนี้ (`supabase/tests/fixtures/production_shape_2026_11_28.sql`) — ผ่านทุกขั้น

## 1. ไฟล์ (ตามลำดับ)

| # | ไฟล์ | ชนิด | บรรทัด | SHA-256 |
|---|---|---|---|---|
| 1 | `supabase/checks/0034_precheck.sql` | Preflight — อ่านอย่างเดียว | 130 | `71fe23af70d8499dcbdf20e61e7060d308efcbbaacf30830482cf5cc412581d9` |
| 2 | `supabase/migrations/0034_smart_documents_core.sql` | Migration (`begin … commit`) | 1627 | `7589b97ba3d731f60f4a79eab8c4cd9b040d80250a68e712906824f8c398733e` |
| 3 | `supabase/checks/0034_postcheck.sql` | Post-migration verification — อ่านอย่างเดียว | 124 | `04d6826bf36a975acba02abf426e50e2e1f21e9e8c20eb7b14c5d6479684968c` |
| R | `supabase/checks/0034_rollback.sql` | Rollback (ใช้เมื่อจำเป็น) | 95 | `4db9da8328de145396325f8c0acfb08945d1a873884d39b3d4239f5d8289e576` |

เปิดไฟล์บน GitHub (branch `feature/universal-smart-documents`) → **Raw** → คัดลอกทั้งหมด → SQL Editor → New query → วาง → Run

## 2. ลำดับการรัน

**ก่อนเริ่ม:** Database → Backups มี backup ล่าสุด (หรือ `pg_dump` เองถ้าแผนฟรี) · ตรวจชื่อโปรเจกต์มุมซ้ายบน

### ขั้น 1 — Preflight (ไฟล์ 1)

ผลมี 5 คอลัมน์: `step | kind | ok | check_name | detail`

| ต้องได้ | ความหมาย |
|---|---|
| ทุกแถว `kind = required` (R1–R5, A1–A5) → `ok = true` | dependency ครบ และ 0034 ยังไม่เคยถูกติดตั้ง |
| แถว `info` (I1–I4) | ข้อมูลประกอบ ไม่ใช่เงื่อนไข — **ส่งผล I1–I3 มาด้วย** |
| แถว `B1` | **คัดลอกเก็บไว้** ใช้เทียบหลัง migration |

ถ้ามีแถว required เป็น `false` → **หยุด** ส่งผลทั้งหมดมา

### ขั้น 2 — Migration (ไฟล์ 2)

ต้องได้ "Success. No rows returned"
ถ้า error → ทั้งไฟล์ถูกยกเลิก (transaction เดียว) ไม่มีอะไรเปลี่ยน → ส่งข้อความ error มา

### ขั้น 3 — Post-check (ไฟล์ 3)

| ต้องได้ |
|---|
| ทุกแถว `required` (P1–P10, P12–P16) → `ok = true` |
| `P11` เท่ากับ `B1` ทุกค่า **ยกเว้น `storage_buckets` +1** (bucket `smart-doc-sources`) |

### ขั้น 4 — ใช้งานเว็บตามปกติ

login, ห้องเรียน, ระบบเอกสาร ต้องเหมือนเดิม — Smart Documents ยัง **ปิด** (`smart_doc_settings.enabled = false`, flag ฝั่งเว็บไม่ได้ตั้งใน Production)

### ตัวอย่างผลที่ถูกต้อง

```
B1   profiles=N students=N classrooms=N assignments=N submissions=N workspace_tasks=N storage_buckets=B public_tables=T public_policies=P
P11  profiles=N students=N classrooms=N assignments=N submissions=N workspace_tasks=N storage_buckets=B+1 public_tables=T public_policies=P
```

(`public_tables` และ `public_policies` นับเฉพาะของเดิม ไม่รวม `smart_doc_*`; ถ้าตารางใดไม่มีจะแสดง `missing` ทั้งสองครั้ง)

## 3. Rollback Plan

ข้อมูลเดิมไม่ถูกแตะ จึงไม่ต้องกู้ backup ในกรณีปกติ

1. ถ้าเคยเปิด flag: `update public.smart_doc_settings set value = 'false' where key = 'enabled';`
2. ถ้ามีไฟล์ใน bucket `smart-doc-sources`: ลบผ่าน Dashboard → Storage
3. รัน **ไฟล์ R** — ลบตาราง/ฟังก์ชัน/policy ของ 0034 ทั้งหมด (transaction เดียว)
4. Dashboard → Storage → `smart-doc-sources` → ⋯ → **Delete bucket**
   (Supabase ไม่อนุญาตให้ลบแถวใน `storage.*` ด้วย SQL)
5. รัน **ไฟล์ 1** อีกครั้ง → แถว required ต้อง `true` ทั้งหมด และ `B1` ตรงกับครั้งแรก

## 4. ผลการตรวจ

| หัวข้อ | ผล |
|---|---|
| Dependencies ของ 0034 | `public.profiles (id, role)`, `public.set_updated_at()` (0001), `auth.uid()`, `auth.jwt()`, `storage.buckets/objects/foldername()`, `gen_random_uuid()` — ตรวจใน preflight R1–R5 และใน migration ก่อนเริ่ม · **ไม่ขึ้นกับ 0028 หรือตารางอื่นของ repo** (ทดสอบ: ติดตั้งได้บน DB ที่มีแค่ 0001) |
| ผลกระทบต่อระบบเดิม | ไม่มี ALTER/DROP/INSERT/UPDATE/DELETE กับตารางเดิม; สิ่งเดียวนอก `smart_doc_*` คือ bucket ใหม่ 1 แถว และ policy 3 ตัวบน `storage.objects` ที่จำกัดเฉพาะ bucket นี้ |
| RLS / RPC / SECURITY DEFINER / storage / cross-user / validation | เหมือนฉบับ Phase 1.1 — ผ่านทั้งหมด (postcheck P4–P16) |
| Feature flag | `smart_doc_settings.enabled = false`; ตารางไม่มี policy → ผู้ใช้อ่าน/แก้ไม่ได้ (มี test) |
| Migration history | 0034 อยู่เฉพาะ branch นี้, ไม่มีบน Production; มี guard ปฏิเสธการรันซ้ำ; preflight A5 ตรวจตาราง CLI ถ้ามี · **ไม่มีการรัน migration เก่าซ้ำ** |
| Rollback | round-trip คืนค่า baseline ตรงทุกตัว (ทั้ง DB แบบเต็มและแบบ Production) |

## 5. ผลทดสอบ (เฉพาะส่วนที่เกี่ยวข้อง)

`scripts/verify-migrations-local.sh` — 2 scenario บน PostgreSQL 16 + shim

| Scenario | preflight | 0034 + postcheck + baseline | rollback round-trip | รันซ้ำถูกปฏิเสธ | postcheck 0030–0033 | SQL tests |
|---|---|---|---|---|---|---|
| A: ประวัติเต็ม 0001–0033 | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ 60 |
| **B: แบบ Production** (ไม่มี 0028 / `app_settings`, มีตาราง `agent_*`) | ✅ (I1 = `app_settings (0028)`, I2 = `agent_*`) | ✅ | ✅ | ✅ | ✅ | ✅ 60 |

เพิ่มเติม:

- preflight บน DB ที่มีแค่ 0001 และ DB ว่าง (ไม่มี `profiles`) → **ไม่มี SQL error**; รายงาน R1/R2 = false ถูกต้อง
- 0034 บน DB ที่ขาด dependency → หยุดด้วย "0034 cannot run: missing public.profiles, public.set_updated_at(). Nothing was changed." และไม่มีตารางใดถูกสร้าง
- ข้อจำกัด: shim ไม่ใช่ Supabase จริง (GoTrue/PostgREST/Storage API) — postcheck บน Production ยืนยัน grant/policy จริง

## 6. หลัง Migration ผ่าน

ส่งผล postcheck (และ I1–I3 จาก preflight) มา → เริ่ม Phase 2 (Staff Directory & Data Source Registry) ด้วย migration 0035 แบบเดียวกัน
