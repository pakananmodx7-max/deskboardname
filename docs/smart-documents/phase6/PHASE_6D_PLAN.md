# Phase 6D — Document Studio + เมนเนม: Release Candidate สำหรับเจ้าของ

ปรับปรุง 30 พ.ย. 2569 · branch `feature/universal-smart-documents` · Production (เว็บ) อยู่ที่ `e47f605` — ชื่อ "เมนเนม" + แผงมือถือ ส่งขึ้นแล้ว · **งานเอกสารยังไม่มีอะไรติดตั้งบน Production** · Smart Documents ยังปิดบน Production

## 1. ผลตรวจระบบเอกสารเดิม (Phase 1–5) — นำกลับมาใช้ทั้งหมด ไม่เขียนซ้ำ

| ส่วน | สถานะ | ที่อยู่ |
|---|---|---|
| ฐานข้อมูลเอกสาร: แม่แบบ/เวอร์ชัน, เอกสาร, revision, Change Set (ข้อเสนอ), audit | พร้อม — ออกแบบให้ agent "เสนอได้ ยอมรับไม่ได้" ตั้งแต่ต้น (ฐานข้อมูลปฏิเสธ agent ที่จะ accept/commit/finalize/cancel/delete/restore) | `0034` |
| School Profile, ทะเบียนบุคลากร, กลุ่มสาระ, ฝ่ายงาน, ผู้ลงนาม | พร้อม (แยกตามโรงเรียนด้วย RLS) | `0035`, `directory/` |
| การตรวจรับรองแม่แบบ | พร้อม | `0036` |
| Document Studio: ฟอร์ม, แก้บนหน้ากระดาษ, ตัวอย่าง, ตรวจเอกสาร, ประวัติ/กู้คืน, ยอมรับ/ปฏิเสธข้อเสนอ, ส่งออก Word | พร้อม | `ui/document-studio.tsx` |
| Committee / Exam / Lesson Plan Builder, นำเข้าข้อความแบบไม่ใช้ AI, เลื่อนปี/วันที่ด้วยโปรแกรม | พร้อม | `committee/ exam/ lesson/` |
| นำเข้า DOCX, Fidelity, หลักฐานแม่แบบ | พร้อมตามที่ทดสอบไว้ใน Phase 4 | `import/ fidelity/` |
| PDF จาก Renderer จริง | **ยังไม่มีบริการ Renderer ติดตั้ง** (โค้ดเรียก Rendering Service พร้อม แต่ไม่มีเครื่องรัน) — ไม่ติดตั้งบน Hostinger ในรอบนี้ | `fidelity/rendering/`, `services/render/` |
| นำเข้า PDF/XLSX เป็นแม่แบบ | ตามความสามารถเดิม — ไม่ได้ขยายในรอบนี้ และไม่ได้ทดสอบใหม่ | — |

## 2. สิ่งที่เพิ่มใน 6D

**เครื่องมือเอกสารของเมนเนม** (`hermes-agent` 1.3.0 — ปิดทั้งหมดจนกว่าเจ้าของจะระบุใน Secret `HERMES_AGENT_DOCUMENT_TOOLS`):

| เครื่องมือ | ชนิด | ทำอะไร |
|---|---|---|
| `search_documents`, `search_templates` | อ่าน | ค้นเอกสาร/แม่แบบของครู คืนเฉพาะข้อมูลกำกับ ≤ 20 รายการ |
| `get_document_outline` | อ่าน | โครงเอกสาร: ชื่อช่อง ชนิด ขนาด revision — **ไม่มีเนื้อหา** |
| `get_document_fields` | อ่าน | เฉพาะช่องที่ขอ ≤ 10 ช่อง ≤ 6,000 ตัวอักษร ห่อเป็น "ข้อมูล ไม่ใช่คำสั่ง" |
| `list_document_proposals` | อ่าน | สถานะข้อเสนอของเอกสาร |
| `search_staff`, `get_school_profile` | อ่าน | บุคลากร/โรงเรียน/ผู้อำนวยการจากทะเบียนของโรงเรียนเท่านั้น ไม่พบ = บอกว่าต้องตรวจสอบ |
| `propose_document_changes` | เสนอ | Change Set บนฉบับร่าง ผูกกับ revision ล่าสุด — **เอกสารไม่เปลี่ยน** ครูดูก่อน/หลังและกดยอมรับใน Studio |
| `create_document_from_template`, `reuse_document` | เขียน (ผ่านอนุมัติ) | ฉบับร่าง**ใหม่**เท่านั้น — เป็นการ์ดอนุมัติในแชต; ต้นฉบับไม่ถูกแก้ |

ไม่มีเครื่องมือใดยอมรับข้อเสนอ ยืนยันฉบับจริง ยกเลิก ลบ กู้คืน รับรองแม่แบบ หรือแก้ทะเบียนบุคลากร — สิ่งเหล่านี้เป็นการกระทำของครูในเว็บ

**เว็บ:** Studio บอกเมนเนมว่าเปิดเอกสารใดอยู่ (id เท่านั้น ไม่ส่งเนื้อหา) · เปิดเอกสารด้วยลิงก์ `?doc=` · ข้อเสนอของเมนเนมขึ้นในแท็บ "เมนเนม" ของ Studio โดยไม่ต้องโหลดหน้าใหม่ · การ์ดอนุมัติฉบับร่างใหม่เป็นภาษาไทย · คำตอบแสดงโทเคนเข้า/ออก เวลา และชื่อโมเดล**ตามที่ runtime รายงาน** (ไม่รายงาน = "ไม่ทราบ" ไม่ประมาณเอง) · ป้ายใน Studio ใช้ชื่อเมนเนม

**การใช้โทเคน:** เปลี่ยนปี/วันที่/ค่าช่อง = คำสั่งสั้น ๆ ที่โปรแกรมทำ (หรือปุ่ม "เลื่อนปี" ใน Studio ที่ไม่ใช้ AI เลย) · เมนเนมเห็นโครงก่อนแล้วอ่านเฉพาะช่องที่ต้องใช้ · ผลของเครื่องมือมีเพดาน · วงเงินหมด = ไม่ลองซ้ำ (จาก 6C)

**เพิ่มใน Release Candidate (เปิดเฉพาะเจ้าของ):**

| ส่วน | ทำอะไร |
|---|---|
| Migration `0041` (เตรียมไว้ **ยังไม่รัน**) | Smart Documents เปิดเป็นรายบัญชี: `smart_doc_enabled()` = เปิดระบบ **และ** บัญชีอยู่ใน `smart_doc_access` — ทุก policy และฟังก์ชันของ 0034–0036 ถามฟังก์ชันนี้อยู่แล้ว จึงไม่แตะ RLS/School Scope เดิม · รายชื่ออ่าน/เขียนผ่าน API ไม่ได้ |
| เว็บ | เส้นทาง Studio ทั้งสามถามฐานข้อมูลก่อน (`smart_doc_is_staff`) — บัญชีนอกรายชื่อเห็นหน้า "ยังไม่เปิดให้บัญชีนี้" และไม่เห็นทางเข้าในศูนย์เอกสาร (ฐานข้อมูลปฏิเสธเองด้วย ไม่ใช่แค่ซ่อน) |
| หน้าเริ่มต้น Studio | 4 ทางเลือก: สร้างเอกสารใหม่ · ใช้เอกสารต้นฉบับ (นำเข้าแบบฟอร์ม) · ใช้แม่แบบ · เอกสารของฉัน |
| `propose_document_intent` (เสนอ) | เมนเนมบอก**ชื่องานสำเร็จรูป**กับพารามิเตอร์สั้น ๆ — Studio แปลงเป็นคำสั่งด้วย Builder เดิม (เลื่อนปี, จัดเลข, คณะกรรมการ, ข้อสอบ, แผนการสอน) ตอนครูเปิดดู/ยอมรับ · บุคลากรส่งเป็น `staffId` เท่านั้น ชื่อและตำแหน่งดึงจากทะเบียน · id ที่ไม่อยู่ในทะเบียนของโรงเรียนถูกปฏิเสธที่ server |
| `check_document` (อ่าน) | ตรวจความครบถ้วนด้วยโปรแกรม: ช่องบังคับที่ว่าง, ช่องที่ยังเป็นจุดไข่ปลา, ช่องเสริมที่ว่าง — คืนชื่อช่อง ไม่คืนเนื้อหา |
| สรุปการใช้งาน | หน้า Hermes Agent: งานวันนี้/เดือนนี้ · โทเคนเข้า/ออก · งานโทเคนสูง · เวลาเฉลี่ย · งานล้มเหลว — จากแถว `hermes_jobs` ของตัวเอง · runtime ไม่รายงาน = "ไม่ทราบ" · ไม่มีจำนวนเงิน |

## 3. ผลทดสอบ (ในเครื่อง ข้อมูลสมมติ ไม่เรียกโมเดล)

| ชุด | ผล |
|---|---|
| unit เว็บ / worker | 3,637 ผ่าน (58 ข้าม) / 67 ผ่าน |
| gateway `it` · `agent-it` · `documents-it` | 71/71 · 42/42 · 38/38 ทั้ง HS256 และ ES256 |
| `bridge-it` | 23/23 ทั้งสองโหมด (รอบ HS256 ในชุดรวมไม่พิมพ์บรรทัดสรุป — รันซ้ำบน stack ใหม่ได้ 23/23) |
| `ui-it` (การ์ดอนุมัติ) | 9/9 — ล้ม 1 ครั้งในชุดรวมรอบแรก (ผ่าน 1 จาก 2) ดูสาเหตุด้านล่าง |
| `assistant-it` (รวมสรุปการใช้งาน) · `documents-ui-it` (หน้าเริ่มต้น, intent, owner-only) | 83/83 · 18/18 |
| `builders-ui-it` — แม่แบบมาตรฐานผ่าน seed จริง, **ข้อสอบทั้งชุด** และ**แผนการสอนทั้งฉบับ**ผ่านเมนเนมใน Chromium (เริ่มจากหน้าเริ่มต้น → intent เดียว → ยอมรับใน Studio → ส่งออก DOCX) | 17/17 |
| ตัวตรวจ migration | 0039, 0040, 0041 ผ่าน (0041: precheck → apply → postcheck → rollback → re-apply, 20 assertions) |

ครอบคลุมเพิ่ม: บัญชีนอกรายชื่อ (แม้เป็นสมาชิกโรงเรียนเดียวกัน) อ่านแม่แบบ/บุคลากร/โรงเรียนไม่ได้ทั้งผ่านเครื่องมือ ผ่าน API ตรง และผ่านหน้าเว็บ · intent ที่ไม่อยู่ในรายการ, revision เก่า, runtime ของครูอื่น, `staffId` ของโรงเรียนอื่นหรือที่แต่งขึ้น ถูกปฏิเสธ · revision ที่ครูยอมรับบันทึก**คำสั่งที่แปลงแล้ว** ไม่ใช่ intent · ครูอื่นไม่เห็นสรุปการใช้งานของเจ้าของ

**`ui-it` ที่ล้มในชุดรวม:** ผล "ผ่าน 1 จาก 2" เกิดได้ทางเดียวในโค้ดเดิม คือ dev server ของเว็บ (Vite, พอร์ต 54996) ไม่ให้บริการเมื่อเทสต์เปิดหน้า — โค้ดเดิมรอ 60 วินาทีแล้ว**ไปต่อเงียบ ๆ** และไม่เก็บ log ของ dev server จึงไม่เหลือหลักฐานว่าเพราะพอร์ตถูกใช้หรือเพราะเริ่มช้า (ช่วงนั้นมี type-check รันพร้อมกันบนเครื่อง 4 คอร์) · รันซ้ำลำดับเดียวกัน 3 ครั้งและรันขณะเครื่องทำงานหนัก 1 ครั้ง ผ่านทั้งหมด — **ทำซ้ำอาการไม่ได้ จึงยังระบุต้นเหตุสุดท้ายไม่ได้** · ที่แก้: รอ 120 วินาที, หยุดพร้อมข้อความชัดเจนถ้า dev server ไม่ขึ้นหรือ exit, พิมพ์ log ของ Vite, error เต็ม, URL และภาพหน้าจอเมื่อล้ม (ยืนยันด้วยการจองพอร์ตไว้ก่อน: ได้ข้อความ "the dev server exited with code 1") · ไม่ใช่ข้อบกพร่องของการ์ดอนุมัติ

**ข้อค้นพบระหว่างทำเทสต์ข้อสอบ/แผน:** แม่แบบมาตรฐาน 5 แบบ (คำสั่ง บันทึกข้อความ หนังสือราชการ ข้อสอบ แผนการสอน) มีอยู่ในโค้ดและโหมดจำลองเท่านั้น — **ฐานข้อมูลจริงไม่มี** จนกว่าจะติดตั้ง ถ้าเปิด Studio บน Production โดยไม่ติดตั้ง หน้า "สร้างเอกสารใหม่" จะว่าง · เพิ่มไฟล์ติดตั้ง `supabase/seeds/smart_doc_builtin_templates.sql` (สร้างจากโค้ดโดยตรง มีเทสต์กันไฟล์ไม่ตรงโค้ด, ข้อมูลอย่างเดียว ไม่แก้ตาราง/policy/ฟังก์ชัน, รันซ้ำได้) และเพิ่มเป็นขั้น 2.5 ในลำดับ Release

**ยังไม่ได้พิสูจน์ (ไม่อ้างว่าผ่าน):** Gemini จริงกับงานเอกสาร (เลือกเครื่องมือถูกไหม ใช้ intent แทนคำสั่งย่อยไหม คุณภาพภาษาราชการ) · DOCX ใน Microsoft Word ของเอกสารที่เมนเนมแก้ (ตัวส่งออกเดิมจาก Phase 4–5 ไม่ได้แก้และไม่ได้ทดสอบซ้ำ) · PDF Renderer (ไม่ติดตั้งบน Hostinger ตามที่สั่ง — DOCX เป็นไฟล์หลัก) · สถานะ `0036` บน Production · เทสต์ DOCX ใน `builders-ui-it` ยืนยันเพียงว่าไฟล์เป็น Word package ที่ถูกต้อง ใช้ฟอนต์ TH Sarabun ขนาดกระดาษ A4 และมีเนื้อหา — **ไม่ใช่**การยืนยันการจัดหน้าใน Word

> **คู่มือติดตั้งฉบับใช้งานจริง (แทนหัวข้อนี้):** [`DOCUMENT_STUDIO_OWNER_RELEASE.md`](DOCUMENT_STUDIO_OWNER_RELEASE.md) — ไฟล์ SQL พร้อมตัวกัน, ตัวตรวจสถานะ และการซ้อมบนฐานข้อมูลสภาพเดียวกับ Production (32/32) · หัวข้อนี้คงไว้เป็นประวัติ

## 4. ลำดับ Release (ทุกขั้นต้องได้รับอนุมัติ — ยังไม่ได้ทำขั้นใดบน Production)

ทุกคำสั่ง SQL รันใน Supabase SQL Editor · คำสั่ง CLI ใช้ PowerShell ที่โฟลเดอร์ repo ซึ่ง checkout commit ของ Release Candidate · แทน `<project-ref>` ด้วยค่าของโปรเจกต์จริง

### ขั้น 1 — ตรวจ Migration และข้อมูลโรงเรียน (อ่านอย่างเดียว)

```sql
select to_regclass('public.smart_doc_template_verifications') is not null as m0036_installed,
       to_regclass('public.smart_doc_documents') is not null as m0034, to_regclass('public.smart_doc_staff') is not null as m0035,
       to_regclass('public.smart_doc_access') is not null as m0041_installed,
       (select value from public.smart_doc_settings where key = 'enabled') as smart_documents_enabled,
       (select count(*) from public.smart_doc_schools) as schools, (select count(*) from public.smart_doc_staff) as staff,
       (select count(*) from public.smart_doc_signers) as signers,
       (select count(*) from public.smart_doc_templates) as templates, (select count(*) from public.smart_doc_documents) as documents;
```

ผ่านเมื่อ: `m0034`, `m0035` เป็น true · `m0041_installed` false · `smart_documents_enabled` เป็น false · **หยุดถ้า** `m0036_installed` เป็น false (ต้องติดตั้ง 0036 ก่อน — แจ้งกลับ) หรือ `smart_documents_enabled` เป็น true อยู่แล้ว (แปลว่าเปิดให้ทุกคนอยู่ — แจ้งกลับก่อนทำต่อ) · `schools`/`staff` = 0 ไม่ใช่เหตุให้หยุด แต่งานคณะกรรมการจะยังใช้ไม่ได้จนกว่าจะกรอกทะเบียนในหน้า Studio

### ขั้น 2 — ติดตั้ง owner-only (`0041`)

1. รัน `supabase/checks/0041_precheck.sql` → ทุกแถว `required` ต้อง `ok = true` · จดแถว `B1`
2. รัน `supabase/migrations/0041_smart_doc_access.sql` ทั้งไฟล์ (เป็น transaction เดียว)
3. รัน `supabase/checks/0041_postcheck.sql` → ทุกแถว `required` ต้อง `ok = true` และ `P6` ตรงกับ `B1` (ตาราง +1, policy เท่าเดิม)
4. เพิ่มบัญชีเจ้าของ (แทนอีเมลด้วยอีเมลที่ใช้เข้าระบบ — ไม่ต้องส่งค่านี้ให้ใคร):

```sql
insert into public.smart_doc_access (profile_id, note)
select id, 'owner' from auth.users where email = '<อีเมลเจ้าของ>';
select count(*) as listed from public.smart_doc_access;   -- ต้องได้ 1
```

หลังขั้นนี้ระบบยัง**ปิดอยู่** (`enabled` ยังเป็น false) · Rollback: `supabase/checks/0041_rollback.sql` (กลับเป็นสวิตช์เดียวทั้งระบบ — ห้ามรันขณะ `enabled = true` เพราะจะเปิดให้ทุกคน)

### ขั้น 2.5 — ติดตั้งแม่แบบมาตรฐาน (ข้อมูลอย่างเดียว)

รัน `supabase/seeds/smart_doc_builtin_templates.sql` ทั้งไฟล์ใน SQL Editor (หลังขั้น 2 เท่านั้น — ไฟล์จะปฏิเสธและไม่เปลี่ยนอะไรถ้ายังไม่มี 0041 หรือยังไม่มีบัญชีเจ้าของในรายชื่อ) · ผ่านเมื่อตารางผลท้ายไฟล์แสดง 5 แถว (`exam`, `lesson_plan`, `memo`, `official_letter`, `official_order`) สถานะ `verified` · สถานะนี้หมายถึง "ใช้สร้างเอกสารได้" ไม่ใช่การรับรองความตรงกับไฟล์จริง — ป้ายใน Studio ยังเป็น "ยังไม่ได้ตรวจสอบกับไฟล์จริง" · ถอน (เฉพาะเมื่อยังไม่มีเอกสารใช้แม่แบบ):

```sql
delete from public.smart_doc_templates t
where t.visibility = 'system'
  and exists (select 1 from public.smart_doc_template_versions v where v.template_id = t.id and v.notes like 'built-in:%')
  and not exists (select 1 from public.smart_doc_documents d join public.smart_doc_template_versions v on v.id = d.template_version_id where v.template_id = t.id);
```

### ขั้น 3 — เปิด Document Studio แบบใช้เอง (ยังไม่มี AI)

1. Vercel → Project → Environment Variables (Production): `VITE_ENABLE_SMART_DOCUMENTS=true` และ `ALLOW_SMART_DOCUMENTS_IN_PRODUCTION=true` (ตัวหลังคือการอนุมัติที่ Build Guard ต้องการ)
2. Merge Release Candidate เข้า production branch แบบ fast-forward (ไม่ force push) → รอ Vercel Production deploy สำเร็จ
3. เปิดระบบในฐานข้อมูล: `update public.smart_doc_settings set value = 'true'::jsonb where key = 'enabled';`
4. ตรวจ: เจ้าของเข้า `/teacher/documents/studio` เห็น 4 ทางเลือก · สร้างเอกสารทดสอบ 1 ฉบับจากแม่แบบ · **บัญชีครูอื่น** (ถ้ามีบัญชีทดสอบ) เข้า URL เดียวกันต้องเห็น "ยังไม่เปิดให้บัญชีนี้"

Rollback ทันที: `update public.smart_doc_settings set value = 'false'::jsonb where key = 'enabled';` (ปิดทุกบัญชีรวมเจ้าของ ข้อมูลไม่หาย) · ถอยเว็บ: Vercel → Promote deployment ก่อนหน้า

### ขั้น 4 — Deploy `hermes-agent` 1.3.0 (เครื่องมือเอกสารยังปิด)

```powershell
npx.cmd supabase functions deploy hermes-agent --project-ref <project-ref> --no-verify-jwt
```

ตรวจที่หน้า Hermes Agent / status: `version` = 1.3.0 · `tools` 22 ตัวเดิม · `documentTools` ทุกตัว `enabled: false` · เครื่องมือเขียนห้องเรียน 11 ตัวยัง disabled · ทดสอบ Telegram 1 คำถามอ่านข้อมูลเดิมยังตอบได้ · Rollback: deploy `hermes-agent` จาก `7b46cd6` (1.2.2) ด้วยคำสั่งเดียวกัน · **ไม่ deploy** `hermes-gateway` (ไม่มีการแก้) และ**ไม่ deploy** `teacher-agent-tools`

### ขั้น 5 — เปิดเครื่องมืออ่านเอกสาร

```powershell
npx.cmd supabase secrets set HERMES_AGENT_DOCUMENT_TOOLS=read --project-ref <project-ref>
```

แล้วเพิ่ม 8 ชื่อใน `mcp_servers.classn.tools.include` ของ Hermes บน VPS (สำรอง `config.yaml` ก่อน, `/reload-mcp`, ไม่ restart container): `search_documents`, `search_templates`, `get_document_outline`, `get_document_fields`, `check_document`, `list_document_proposals`, `search_staff`, `get_school_profile` · ไม่แตะ `HERMES_AGENT_DISABLED_TOOLS` (11 ตัวเดิมคงอยู่) · Rollback: `secrets unset HERMES_AGENT_DOCUMENT_TOOLS` (ปิดที่ server ทันที แม้ include list ยังมีชื่อ)

### ขั้น 6 — ทดสอบ Gemini จริงด้วยเอกสารสมมติ

เอกสารทดสอบ 1 ฉบับ (ชื่อ/เนื้อหาสมมติ) เปิดใน Studio แล้วถามเมนเนม: "สรุปเอกสารนี้" · "ตรวจความครบถ้วนของเอกสารนี้" · "มีครูกลุ่มสาระ…กี่คน" · ผ่านเมื่อ: ตอบจากเครื่องมือ (ไม่แต่งชื่อ), มีบรรทัดโทเคนใต้คำตอบ, ไม่มีข้อเสนอ/การเขียนเกิดขึ้น · จดโทเคนต่อคำถามจากหน้าสรุปการใช้งาน

### ขั้น 7 — เปิดเครื่องมือเสนอ

Secret เป็น `read,propose_document_changes,propose_document_intent` + เพิ่ม 2 ชื่อใน include list

### ขั้น 8 — ทดสอบ Revision และการยอมรับ

"เลื่อนปีในเอกสารนี้ไปปีถัดไป" → ต้องเป็นข้อเสนอ (เอกสารยังไม่เปลี่ยน) → เปิดแท็บเมนเนมใน Studio ดูก่อน/หลัง → ยอมรับ → ประวัติมี revision ใหม่โดยครู · ทดสอบ stale: เสนอ → แก้เอกสารเอง 1 ช่อง → กดยอมรับข้อเสนอเดิม ต้องถูกปฏิเสธว่าเอกสารเปลี่ยนไปแล้ว · ทดสอบ "เพิ่มครู… เป็นกรรมการฝ่าย 1" ต้องได้ชื่อ/ตำแหน่งตรงทะเบียน

### ขั้น 9 — เปิดเครื่องมือสร้างฉบับร่าง

Secret เป็น `all` (หรือเพิ่ม `create_document_from_template,reuse_document`) + 2 ชื่อใน include list · ทดสอบ "ใช้เอกสารนี้ทำฉบับปี 2570" → การ์ดอนุมัติในแชต → อนุมัติ → มีฉบับร่างใหม่ ต้นฉบับไม่เปลี่ยน

### ขั้น 10 — ตรวจ DOCX ใน Microsoft Word

ส่งออกเอกสารจากขั้น 8–9 เป็น DOCX เปิดใน Word จริง ตรวจ: TH SarabunPSK 16 · A4 และขอบกระดาษ · การขึ้นหน้า/ตารางรายชื่อ · ช่องลงนาม · เทียบกับต้นฉบับ — บันทึกผลเป็นหลักฐาน (ยังไม่มีผลนี้ จึงยังไม่อ้างความตรง 100%)

## 5. ชื่อ "เมนเนม" และแผงมือถือ — ส่งขึ้น Production แล้ว

30 พ.ย. 2569: เจ้าของอนุมัติ · ตรวจก่อน push ว่า production branch อยู่ที่ `2b8f340` และ `e47f605` fast-forward ได้ (1 commit, 9 ไฟล์, ไม่มีไฟล์ใต้ `supabase/`) · `git push origin e47f605:<production branch>` แบบไม่ force · Vercel Production deployment ของ `e47f605` รายงาน **success** · ไม่ได้เปิด Smart Documents ไม่ได้รัน migration ไม่ได้แตะ Edge Function/Secret · ยังไม่ได้เปิดดูหน้าเว็บจริงด้วยตา (ต้องให้เจ้าของยืนยันบนมือถือ) · Rollback: Vercel → Promote deployment ของ `2b8f340`

## 6. ที่คงไว้ และที่ยังไม่ได้ทำ

- เครื่องมือเขียนข้อมูลห้องเรียน 11 ตัว: ปิดอยู่ทั้งใน Secret และ include list — ไม่มีขั้นใดข้างบนแตะ · Gate ของ 6B (Stale Revision, Expiration บน Production) ยังเป็นเงื่อนไขก่อนเปิดเครื่องมือชุดนั้น
- Telegram, Worker (image `10c67b2`), Gemini Flash, Connection Token, Hermes Memory: ไม่เปลี่ยน · Worker ไม่ต้องอัปเดตเพื่อใช้เครื่องมือเอกสาร (prompt ใหม่ที่แนะนำ intent จะมีผลเมื่ออัปเดต image ซึ่งต้องขออนุมัติแยก — ไม่บังคับ)
- PDF Renderer: ไม่ติดตั้ง · XLSX template, เอกสาร 10–60 รายชื่อข้ามหน้า, ตารางวิเคราะห์ข้อสอบ: ความสามารถของ Builder เดิม ไม่ได้แก้หรือทดสอบซ้ำ
- intent ของข้อสอบ/แผนการสอนทั้งฉบับ: ทดสอบผ่านหน้าจอแล้วด้วย runtime จำลอง (ข้อความที่ครูวางถูกส่งต่อเป็น intent เดียว) — ยังไม่ได้ทดสอบกับโมเดลจริง ซึ่งเป็นผู้เขียนเนื้อหาเองเมื่อครูสั่ง "ออกข้อสอบเรื่อง…" · intent ของคณะกรรมการ (`committee.*`) ทดสอบระดับ unit และ server แล้ว ยังไม่มีเทสต์ผ่านหน้าจอ
- ตรวจคำผิด/ภาษาราชการ: ต้องอ่านเนื้อหา (เพดาน 6,000 ตัวอักษรต่อครั้ง) — ใช้โทเคนตามความยาวเอกสาร
