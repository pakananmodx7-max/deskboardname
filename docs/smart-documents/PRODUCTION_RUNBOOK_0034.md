# Migration 0034 — ชุด SQL พร้อมใช้บน Supabase Production (Phase 1.1)

สถานะ: **พร้อมให้เจ้าของตรวจและอนุมัติ — ยังไม่เคยรันบน Production**
branch `feature/universal-smart-documents` · ทดสอบบน PostgreSQL 16 + shim ของ Supabase (ในเครื่องและ CI)

> ผู้ใช้ระบบตอนนี้มีเจ้าของคนเดียว → ใช้ feature flag ส่วนกลาง (ไม่มี allowlist) · Supabase เดิม (ไม่มี staging)

## 1. ไฟล์ที่ใช้ (ตามลำดับ)

| # | ไฟล์ | ชนิด | บรรทัด | SHA-256 |
|---|---|---|---|---|
| 1 | `supabase/checks/0034_precheck.sql` | Preflight (อ่านอย่างเดียว) | 53 | `8238cc39e2ab01b3d5acb5f85a187c9971cfe6752b3fa8aded5c9531093ca3ac` |
| 2 | `supabase/migrations/0034_smart_documents_core.sql` | Migration (`begin … commit`) | 1593 | `1d9550e434386e0ac81a9e9ae4a08c5a89cb5c64bf8e9944ca57ae8faa67f203` |
| 3 | `supabase/checks/0034_postcheck.sql` | Post-migration verification (อ่านอย่างเดียว) | 98 | `1bb38909d85537ebbdded5eb1376d0f7d9002de06d43e684facc1dc4d4ab92dc` |
| R | `supabase/checks/0034_rollback.sql` | Rollback (ใช้เมื่อจำเป็นเท่านั้น) | 92 | `314dc15f5b6dfb8e7edec275739011fb662c6bfbd8631bd495d464e20711fa46` |

เปิดไฟล์จาก GitHub branch `feature/universal-smart-documents` → ปุ่ม **Raw** → คัดลอกทั้งหมด
(ตรวจ SHA-256 ในเครื่องได้ด้วย `sha256sum <ไฟล์>` ถ้าดาวน์โหลดมา)

## 2. ขั้นตอน (Supabase Dashboard → SQL Editor ของโปรเจกต์ Class N)

**ก่อนเริ่ม**

- [ ] Database → Backups: มี backup ล่าสุด หรือ (แผนฟรี) สำรองด้วย `pg_dump` ก่อน
- [ ] ตรวจว่าเปิดโปรเจกต์ถูกตัว (ชื่อมุมซ้ายบน)

| ขั้น | ทำ | ผลที่ต้องได้ | ถ้าไม่ได้ |
|---|---|---|---|
| 1 | New query → วาง **ไฟล์ 1 (precheck)** → Run | แถว H1–H7, H9 คอลัมน์ `ok` = `true` ทุกแถว; **คัดลอกแถว H8 เก็บไว้** | หยุด ส่งผลมาให้ทีม |
| 2 | New query → วาง **ไฟล์ 2 (migration)** → Run | "Success. No rows returned" | error = ทั้งไฟล์ถูกยกเลิก (อยู่ใน transaction เดียว) → หยุด ส่ง error มา |
| 3 | New query → วาง **ไฟล์ 3 (postcheck)** → Run | P1–P10, P12–P16 = `true`; P11 เท่ากับ H8 ยกเว้น `app_settings` +1 และ `storage_buckets` +1 | ส่งผลมาให้ทีมก่อนตัดสินใจ rollback |
| 4 | เปิด krunameclass.com ใช้งานตามปกติ (login, ห้องเรียน, ระบบเอกสาร) | เหมือนเดิมทุกอย่าง | แจ้งทีม |

หลังขั้น 4: Smart Documents ยัง **ปิด** (DB flag `false`, UI flag ไม่ได้ตั้งใน Production) — ไม่มีอะไรเปลี่ยนสำหรับผู้ใช้

### ตัวอย่างผลที่ถูกต้อง

```
H8  baseline …  profiles=N students=N classrooms=N assignments=N submissions=N app_settings=A storage_buckets=B public_policies=P
P11 baseline …  profiles=N students=N classrooms=N assignments=N submissions=N app_settings=A+1 storage_buckets=B+1 public_policies=P
```

## 3. Rollback Plan

ใช้เมื่อ postcheck ไม่ผ่านหรือพบปัญหา — ข้อมูลเดิมไม่ถูกแตะ จึงไม่ต้องกู้ backup ในกรณีปกติ

1. ถ้าเคยเปิด flag: `update public.app_settings set value = 'false' where key = 'enable_smart_documents';`
2. ถ้ามีไฟล์ใน bucket `smart-doc-sources`: ลบผ่าน Dashboard → Storage
3. รัน **ไฟล์ R (rollback)** → ลบตาราง/ฟังก์ชัน/policy ของ 0034 และแถว flag (ใน transaction เดียว)
4. Dashboard → Storage → bucket `smart-doc-sources` → ⋯ → **Delete bucket**
   (Supabase ไม่ให้ลบแถวใน `storage.*` ด้วย SQL จึงเป็นขั้นตอนใน Dashboard)
5. รัน **ไฟล์ 1 (precheck)** อีกครั้ง → H3–H7, H9 = `true` และ H8 ตรงกับครั้งแรก

ทดสอบแล้วในเครื่อง: rollback + ลบ bucket → H8 ตรงกับก่อน migration ทุกค่า

## 4. ผลการตรวจ Migration 0034 (Phase 1.1)

| หัวข้อ | ผล | หลักฐาน |
|---|---|---|
| RLS ทุกตาราง | ✅ 11/11 ตาราง, 27 policy สำหรับ `authenticated` เท่านั้น | postcheck P1, P4, P5 |
| RPC permissions | ✅ anon เรียกฟังก์ชันใดไม่ได้; ฟังก์ชันภายใน (log, trigger, validator) authenticated เรียกไม่ได้; เขียนเอกสาร/revision/change set/สถานะเวอร์ชันผ่าน RPC เท่านั้น | P6, P7, P8, P12 |
| SECURITY DEFINER + search_path | ✅ ทุกฟังก์ชัน definer ตั้ง `search_path = public, pg_temp`; อ้าง `auth.*`/`storage.*` แบบระบุ schema | P13 |
| Storage policies | ✅ เฉพาะ bucket `smart-doc-sources` (private, 20 MB, docx/xlsx/pdf); อัปโหลดในโฟลเดอร์ตนเอง; อ่านของตนหรือที่แบบฟอร์มอนุญาต; ไม่มี UPDATE; ลบไม่ได้ขณะลงทะเบียน; ไม่กระทบ bucket อื่น | P9, P15, SQL test §9 |
| Cross-user access | ✅ ครู B มองไม่เห็น/แก้/clone ของครู A; ใช้ไฟล์ต้นฉบับของคนอื่นไม่ได้; นักเรียน/anon ไม่มีสิทธิ์ใด | SQL test §2, §4, §6, §9, §9b |
| Server-side validation | ✅ create/commit/clone ตรวจกับ schema; finalize ต้องครบ; schema ต้องถูกต้องก่อนออกจาก draft; 31 กรณีให้ผลตรงกับ TypeScript | P14, SQL test §9b |
| ผลกระทบต่อระบบเดิม | ✅ ไม่มี ALTER/DROP/UPDATE/DELETE กับ object หรือแถวเดิม; เพิ่มเพียงแถว flag 1 แถว, bucket 1 ตัว, policy 3 ตัวบน `storage.objects` (จำกัด bucket ตัวเอง); จำนวนแถวตารางเดิมไม่เปลี่ยน; postcheck 0030–0033 ยังผ่าน | P11, P15, verify script |
| Rollback safety | ✅ อยู่ใน transaction; ปฏิเสธเมื่อ flag เปิด/มีไฟล์; ไม่ลบแถว storage ด้วย SQL; round-trip คืนค่า baseline ตรงทุกตัว | verify script |
| Feature flag ปิด | ✅ `enable_smart_documents = false`; ทุก policy/RPC ปิดเมื่อ flag ปิด; UI flag ไม่ได้ตั้งใน Production และ build guard ห้าม | P2, P3, SQL test §1 |
| Migration history | ✅ 0034 มีเฉพาะใน branch นี้ (ตรวจทุก branch แล้ว, เลขล่าสุดใน Production คือ 0033); ไม่เคยรันที่ใดนอกจาก DB ทดสอบ จึงแก้ไฟล์เดิมได้; โครงการรัน migration ด้วย SQL Editor (ไม่มีตาราง CLI) — precheck H9 ตรวจตาราง CLI ถ้ามี; migration มี guard ปฏิเสธถ้าเคยรันแล้ว | H3–H7, H9, guard ทดสอบแล้ว |
| All-or-nothing | ✅ error กลางไฟล์ → ไม่เหลือตาราง/flag/bucket | ทดสอบโดยใส่ error ใกล้ท้ายไฟล์ |

### สิ่งที่แก้ใน Phase 1.1 (จากการตรวจซ้ำ)

1. **Server-side validation** — เพิ่ม `smart_doc_validate_data`/`smart_doc_validate_schema` และบังคับใช้ใน RPC (ปิด blocker ก่อนให้ Hermes เขียนข้อมูล)
2. **ช่องโหว่ข้ามผู้ใช้:** ผู้แก้แบบฟอร์มเคยใส่ `source_file_id` ของคนอื่นแล้วอ่านไฟล์นั้นได้ → trigger ตรวจว่าต้องอ่านไฟล์นั้นได้อยู่แล้ว
3. **การอ้างว่าเป็น agent:** revision จากการยอมรับข้อเสนอเคยบันทึกเป็น `agent` ทั้งที่ client ส่งข้อมูลเอง → บันทึกเป็นผู้กดยอมรับ + อ้าง `change_set_id`
4. **agent commit ตรงได้** → ปฏิเสธ: agent เสนอ change set ได้อย่างเดียว (และแก้ meta ไม่ได้)
5. **สิทธิ์ที่ Supabase ให้โดยอัตโนมัติ:** ถอน EXECUTE ของ trigger/log/validator จาก `authenticated` และ USAGE ของ sequence audit
6. **Rollback บน Supabase จริงจะล้ม** เพราะ `delete from storage.buckets` ถูกห้าม → ย้ายการลบ bucket ไป Dashboard; shim จำลองข้อห้ามนี้แล้ว
7. ขนาดคำสั่ง/ข้อเสนอจำกัด 1 MB; migration อยู่ใน transaction และมี guard กันรันซ้ำ; precheck ตรวจประวัติ CLI

## 5. ผลทดสอบ (เฉพาะส่วนที่แก้ + integration ที่เกี่ยวข้อง)

| ชุด | ผล |
|---|---|
| `scripts/verify-migrations-local.sh` (replay 0001–0034, precheck, postcheck, rollback round-trip, postcheck 0030–0033) | ✅ |
| SQL regression `0034_smart_documents_core.sql` | ✅ 60 assertions (เพิ่ม validation, file guard, agent, parity 31 กรณี) |
| Precheck H9 กับตาราง CLI (ไม่มี 0034 → true, มี 0034 → false) | ✅ |
| Migration รันซ้ำ → ถูกปฏิเสธ; error กลางไฟล์ → ไม่เหลืออะไร | ✅ |
| Vitest เฉพาะ `src/features/smart-documents` + `scripts` | ✅ 4 ไฟล์ / 88 tests (รวม parity 31 กรณีฝั่ง TS) |
| Typecheck, lint ไฟล์ที่แก้, build (guard OK) | ✅ |

ข้อจำกัด: shim ไม่ใช่ Supabase จริง (GoTrue/PostgREST/Storage API ไม่ได้ทดสอบ) — postcheck บน Production ตรวจ grant/policy/flag จริงหลังรัน

## 6. หลัง Migration ผ่าน → เตรียม Phase 2 (Staff Directory & Data Source Registry)

เมื่อแจ้งผล postcheck แล้ว ทีมจะเริ่ม Phase 2 บน branch เดียวกัน:

- migration `0035_smart_doc_staff_directory.sql` (ตารางใหม่ prefix `smart_doc_`: `schools`, `staff_members`, `staff_position_history`, `org_units`, `staff_org_assignments`, `learning_areas`, `staff_import_batches`) + pre/post/rollback แบบเดียวกับ 0034
- ไม่มี allowlist/สิทธิ์ระดับโรงเรียนซับซ้อน (ผู้ใช้คนเดียว) — ใช้ owner + flag เดิม และเผื่อ `school_id` ในโครงสร้าง
- นำเข้า Excel (ใช้ `xlsx` ที่มีอยู่สำหรับ "อ่าน"), แหล่งข้อมูล `staff`/`org_units`/`school` ใน Data Source Registry
- **ต้องการจากเจ้าของ:** ไฟล์ Excel รายชื่อบุคลากร (หรือตัวอย่างคอลัมน์), โครงสร้างฝ่าย, ชื่อโรงเรียน/ผู้อำนวยการตามหัวหนังสือ
