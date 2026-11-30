# เปิด Document Studio เฉพาะบัญชีเจ้าของ — คู่มือติดตั้งทีละขั้น

ปรับปรุง 30 พ.ย. 2569 · branch `feature/universal-smart-documents` · **ยังไม่ได้ทำขั้นใดบน Production**

**สถานะ Production ที่เจ้าของยืนยันแล้ว (ไม่ต้องตรวจซ้ำ):** `0034`, `0035` ติดตั้งแล้ว · `0036` ยังไม่ติดตั้ง · Smart Documents ปิด · โรงเรียน 1 แห่ง และบุคลากร 1 คน เป็นแถวที่ `0035` ใส่ไว้เองตอนติดตั้ง ไม่ใช่ข้อมูลที่กรอกภายหลัง · แม่แบบ 0 · เอกสาร 0 · เว็บอยู่ที่ `e47f605` (เมนเนม) · `hermes-agent` 1.2.2

**กติกาที่ไฟล์บังคับเอง ไม่ใช่แค่เขียนไว้:**

- `0034`/`0035` รันซ้ำไม่ได้ (ไฟล์ปฏิเสธเอง) — **ห้ามรัน**
- ไฟล์เปิดระบบ `supabase/ops/smart_doc_enable_owner_only.sql` **ไม่ยอมเปิด** ถ้ายังไม่มี 0036, ยังไม่มี 0041, `restricted` ไม่เป็น true, ยังไม่มีบัญชีในรายชื่อ หรือแม่แบบยังไม่ครบ 5 — จึงเปิดให้ครูทุกคนโดยพลาดไม่ได้
- **ห้ามเปิดระบบด้วยคำสั่ง `update ... set value = 'true'` เอง** ให้ใช้ไฟล์ข้างบนเท่านั้น

**ซ้อมจริงแล้ว:** `scripts/rehearse-document-studio-release.sh` จำลองฐานข้อมูลให้มีสภาพเหมือน Production ข้างบน แล้วรันไฟล์ของขั้น 2–7 ตามลำดับนี้ รวมทุกทางที่ต้องถูกปฏิเสธ ผล **32/32** (รันใน CI ทุก push) · การซ้อมใช้ PostgreSQL ธรรมดากับ shim ไม่ใช่ Supabase จริง

**ตัวตรวจสถานะ (อ่านอย่างเดียว ใช้ทุกขั้น):** `supabase/checks/smart_doc_owner_release_check.sql` คืนแถว `step | ok | check_name | detail` ให้เทียบกับ "ต้องได้" ของแต่ละขั้น ไม่แสดงชื่อคนหรืออีเมล

| แถว | ความหมาย |
|---|---|
| M1–M4 | 0034/0035 · 0036 · 0041 · `restricted = true` |
| O1, O2 | มีบัญชีในรายชื่อ 1 บัญชี · บัญชีนั้นเป็น `school_admin` ของโรงเรียน |
| S1–S5 | โรงเรียน 1 แห่ง · ชื่อ + สังกัด/สพม. · ปีการศึกษา/ภาคเรียน · ผู้ลงนาม · บุคลากรมากกว่า 1 คน |
| T1, T2 | แม่แบบมาตรฐาน 5 แบบ · จำนวนหลักฐานการตรวจแม่แบบ |
| E1, E2 | Smart Documents เปิด · จำนวนเอกสาร |
| H1 | ไม่มีเครื่องมือเขียนข้อมูลห้องเรียนเปิดอยู่ใน `hermes_tools` |

SQL ทุกไฟล์ให้รันใน Supabase → SQL Editor → วางทั้งไฟล์ → Run ส่วนคำสั่ง PowerShell ให้รันที่โฟลเดอร์ repo ซึ่ง checkout commit ของคู่มือนี้

---

## ขั้น 1 — CI ผ่าน

`fcd1911` ผ่านแล้ว (GitHub Actions "CI" success) · commit ของคู่มือนี้ต้องผ่านด้วย (รวม job ซ้อมติดตั้ง) ก่อนเริ่มขั้น 2 · **หยุดถ้า:** CI แดง

## ขั้น 2 — Migration 0036 (หลักฐานการตรวจแม่แบบ)

1. รัน `supabase/checks/0036_precheck.sql` → แถว `required` ทุกแถวต้อง `ok = true` · คัดลอกค่าแถว `B1` เก็บไว้
2. รัน `supabase/migrations/0036_smart_doc_template_verification.sql` ทั้งไฟล์ (transaction เดียว)
3. รัน `supabase/checks/0036_postcheck.sql` → แถว `required` ทุกแถว `true` และ `P11` **ตรงกับ** `B1` ทุกตัวอักษร (0036 เพิ่มตาราง/วิว/ฟังก์ชันของตัวเองเท่านั้น ไม่เปลี่ยนแถวของตารางอื่น)

**ต้องได้ (ตัวตรวจสถานะ):** `M2 = true` · `M3 = false` · `E1 = false`
**หยุดถ้า:** แถว `required` ใด `false` ในข้อ 1 (ไม่ต้องรันข้อ 2) · error ในข้อ 2 (transaction ย้อนเอง ไม่มีอะไรเปลี่ยน — ส่ง error กลับมา) · `P11 ≠ B1`
**Rollback:** `supabase/checks/0036_rollback.sql` (ลบเฉพาะของ 0036 ตอนนี้ยังไม่มีหลักฐานให้หาย)

## ขั้น 3 — Migration 0041 (เปิดเป็นรายบัญชี)

1. รัน `supabase/checks/0041_precheck.sql` → `required` ทุกแถว `true` · คัดลอก `B1`
2. รัน `supabase/migrations/0041_smart_doc_access.sql`
3. รัน `supabase/checks/0041_postcheck.sql` → `required` ทุกแถว `true` · `I1 = 0` (ยังไม่มีใครในรายชื่อ) · `P6` ได้ตาราง = B1 + 1 ส่วน policy และฟังก์ชันเท่ากับ B1

**ต้องได้:** `M3 = true` · `M4 = true` · `O1 = false` · `E1 = false`
**หยุดถ้า:** ข้อใดไม่ผ่าน
**Rollback:** `supabase/checks/0041_rollback.sql` — **ห้ามรันขณะ `E1 = true`** เพราะการถอน 0041 จะคืนสวิตช์เดียวทั้งระบบ แล้วเปิดให้ครูทุกคน (ให้ทำขั้น 7 rollback ก่อนเสมอ)

## ขั้น 4 — เพิ่มบัญชีเจ้าของใน `smart_doc_access`

เปิด `supabase/ops/smart_doc_grant_owner.sql` แก้บรรทัดเดียว `v_email text := '<อีเมลเจ้าของ>';` เป็นอีเมลที่ใช้เข้าระบบ แล้วรันใน SQL Editor **โดยไม่บันทึกไฟล์ที่แก้แล้วลง repo**

**ต้องได้:** ผลท้ายไฟล์มี 1 แถว (`note = owner`) · `O1 = true`
**หยุดถ้า:** "Replace <อีเมลเจ้าของ>…" (ยังไม่ได้แก้อีเมล) · "Found 0 accounts" (อีเมลไม่ตรง) · "no profile row" · NOTICE ว่ามีมากกว่า 1 บัญชี
**Rollback:** `delete from public.smart_doc_access where profile_id = '<profile_id ที่แสดงในผล>';`

## ขั้น 5 — แม่แบบมาตรฐาน 5 ประเภท

รัน `supabase/seeds/smart_doc_builtin_templates.sql` ทั้งไฟล์ (ข้อมูลอย่างเดียว ไฟล์สร้างจากโค้ด มีเทสต์กันไม่ตรงกับโค้ด รันซ้ำได้)

**ต้องได้:** ผลท้ายไฟล์ 5 แถว `exam`, `lesson_plan`, `memo`, `official_letter`, `official_order` · `status = verified` · `T1 = true` · `T2 = 0`
`verified` ในที่นี้หมายถึง "ใช้สร้างเอกสารได้" ไม่ใช่การรับรองความตรงกับไฟล์ Word จริง ป้ายใน Studio จึงยังเป็น "ยังไม่ได้ตรวจสอบกับไฟล์จริง" จนกว่าจะบันทึกหลักฐานในขั้น 10
**หยุดถ้า:** "Install migration 0041 first" / "Add the owner account…" (ย้อนไปขั้น 3/4)
**Rollback (ทำได้เฉพาะตอนยังไม่มีเอกสารใช้แม่แบบ):**

```sql
delete from public.smart_doc_templates t
where t.visibility = 'system'
  and exists (select 1 from public.smart_doc_template_versions v where v.template_id = t.id and v.notes like 'built-in:%')
  and not exists (select 1 from public.smart_doc_documents d join public.smart_doc_template_versions v on v.id = d.template_version_id where v.template_id = t.id);
```

## ขั้น 6 — School Profile และเตรียมทะเบียนบุคลากรจริง

1. รันตัวตรวจสถานะ ดูแถว `O2` และ `S1–S5`
2. ถ้า `O2 = false` ให้รัน `supabase/ops/smart_doc_owner_school_admin.sql` เพื่อตั้งบัญชีเจ้าของเป็น `school_admin` ของโรงเรียน (ไฟล์ปฏิเสธถ้ามีโรงเรียนไม่ใช่ 1 แห่ง หรือรายชื่อไม่ใช่ 1 บัญชี) → `O2 = true` · **จำเป็น:** ทะเบียนบุคลากร ผู้ลงนาม และ School Profile อ่าน/แก้ตามโรงเรียน ถ้าไม่เป็นสมาชิกจะไม่เห็นบุคลากรเลย
3. ในการซ้อม โรงเรียนจาก `0035` มีชื่อ ปีการศึกษา 2569 ภาคเรียน 2 และผู้ลงนามแล้ว แต่ **`S2` (สังกัด/สพม.) และ `S5` (บุคลากร) ยังว่าง** — ให้กรอกในหน้าเว็บหลังขั้น 7 ไม่ต้องแก้ด้วย SQL
4. **เตรียมไฟล์บุคลากรจริงไว้ในเครื่องของเจ้าของเท่านั้น (ห้ามนำเข้า GitHub):** Excel แถวแรกเป็นหัวคอลัมน์ ระบบจับคู่ชื่อหัวคอลัมน์ให้เอง ได้แก่ คำนำหน้า · ชื่อ · นามสกุล (หรือ ชื่อ-นามสกุล ในช่องเดียว) · ตำแหน่ง · ระดับ คศ. · วิทยฐานะ · ประเภทบุคลากร · กลุ่มสาระการเรียนรู้ · ฝ่ายงาน (คั่นด้วย ,) · ตำแหน่งในฝ่ายงาน · สถานะการปฏิบัติงาน · เลขประจำตัว · หมายเหตุ · หลังขั้น 7 หน้า "ทะเบียนบุคลากร" มีปุ่มดาวน์โหลดแม่แบบ Excel ที่มีรายการกลุ่มสาระ/ฝ่ายของโรงเรียน
5. นำเข้าจริง **หลังขั้น 7:** Studio → ทะเบียนบุคลากร → นำเข้า Excel → ระบบแสดงผลลองนำเข้า (เพิ่ม/อัปเดต/ซ้ำ/ข้อผิดพลาด) ก่อนยืนยัน · ตรวจผู้ลงนาม (ผู้อำนวยการ) · กรอกสังกัด/สพม.

**ต้องได้หลังนำเข้า:** `S2`–`S5 = true`
**หยุดถ้า:** ผลลองนำเข้ามีชื่อซ้ำ/ข้อผิดพลาดที่ไม่เข้าใจ — ยังไม่ต้องยืนยัน
**Rollback:** แก้หรือลบรายบุคคลได้ในหน้าทะเบียน · การนำเข้าแต่ละครั้งมีบันทึกใน `smart_doc_staff_imports`

## ขั้น 7 — เปิด Document Studio แบบ Manual เฉพาะบัญชีเจ้าของ

1. Vercel → Project → Settings → Environment Variables → **Production:** `VITE_ENABLE_SMART_DOCUMENTS = true` และ `ALLOW_SMART_DOCUMENTS_IN_PRODUCTION = true` (ตัวหลังคือการอนุมัติที่ Build Guard ต้องการ ถ้าไม่มี build จะล้มโดยตั้งใจ)
2. **(ต้องอนุมัติ)** ส่ง commit ของคู่มือนี้ขึ้น production branch แบบ fast-forward ไม่ force:

   ```powershell
   git fetch origin
   git merge-base --is-ancestor origin/claude/classroom-management-ui-prototype-m8jk44 <commit>
   git push origin <commit>:claude/classroom-management-ui-prototype-m8jk44
   ```

   ผ่านเมื่อคำสั่งที่ 2 ไม่มี error (แปลว่า fast-forward ได้) และ Vercel Production deploy สำเร็จ · การ merge **ไม่ deploy Edge Function** (โปรเจกต์ไม่มี Supabase GitHub integration)
3. รัน `supabase/ops/smart_doc_enable_owner_only.sql` → ผลท้ายไฟล์ `enabled = true`, `restricted = true`
4. ตรวจด้วยบัญชีเจ้าของ: `/teacher/documents` มีทางเข้า Studio → Studio แสดง 4 ทางเลือก → "สร้างเอกสารใหม่" มี 5 ชนิด → สร้างบันทึกข้อความ 1 ฉบับ → แก้ 1 ช่อง → ดูประวัติ → ส่งออก Word ได้
5. ตรวจด้วยบัญชีครูอื่น (ถ้ามีบัญชีทดสอบ): ศูนย์เอกสารไม่มีทางเข้า Studio · เปิด `/teacher/documents/studio` ตรงๆ ต้องเห็น "ยังไม่เปิดให้บัญชีนี้ใช้งาน"
6. ปุ่มเมนเนมยังทำงานเหมือนเดิม และหน้า Hermes Agent แสดงการ์ด "การใช้งานผู้ช่วย"

**ต้องได้:** `E1 = true` · `H1 = true`
**หยุดและ rollback ถ้า:** บัญชีอื่นเข้า Studio ได้ · หน้าเว็บส่วนอื่นผิดปกติ
**Rollback:** ปิดทันทีด้วย `supabase/ops/smart_doc_disable.sql` (ปิดทุกบัญชีรวมเจ้าของ ข้อมูลไม่หาย) · ถอยเว็บด้วย Vercel → Promote deployment ของ `e47f605`

## ขั้น 8 — Deploy `hermes-agent` 1.3.0 (เครื่องมือเอกสารยังปิด) **(ต้องอนุมัติ)**

> ขั้น 8–9 ฉบับละเอียดล่าสุด (รวมการอัปเดต worker, การตรวจ bridge และการเติมข้อมูลโรงเรียนให้ฉบับร่าง): [MAINNAME_DOCUMENT_TOOLS_RELEASE.md](MAINNAME_DOCUMENT_TOOLS_RELEASE.md)

```powershell
npx.cmd supabase functions deploy hermes-agent --project-ref <project-ref> --no-verify-jwt
```

**ห้าม:** deploy `hermes-gateway` หรือ `teacher-agent-tools` · ตั้ง Secret `HERMES_AGENT_DOCUMENT_TOOLS` (ยังไม่มีค่า = ปิดทุกตัว) · แตะ `HERMES_AGENT_DISABLED_TOOLS`
**ต้องได้:** status ตอบ `version 1.3.0` · `tools` 22 ตัวเดิม · `documentTools` ว่าง (ปิดทุกตัว) · `disabledTools` ยังเป็น 11 ตัวเดิม · Telegram ถาม "ฉันมีห้องเรียนกี่ห้อง" ตอบได้ · เมนเนมบนเว็บตอบคำถามอ่านข้อมูลได้
**หยุดถ้า:** ข้อใดไม่ตรง
**Rollback:** deploy จาก `7b46cd6` (1.2.2) ด้วยคำสั่งเดียวกัน

## ขั้น 9 — เปิดและทดสอบเครื่องมือเอกสารของเมนเนมทีละประเภท **(แต่ละรอบต้องอนุมัติ)**

แต่ละรอบต้องทำ 2 อย่างคู่กัน:

- ตั้ง Secret ด้วย `npx.cmd supabase secrets set HERMES_AGENT_DOCUMENT_TOOLS=<ค่า> --project-ref <project-ref>`
- เพิ่มชื่อเครื่องมือใน `mcp_servers.classn.tools.include` บน VPS โดยสำรอง `config.yaml` ก่อน แล้วสั่ง `/reload-mcp` (ไม่ต้อง restart container)

ใช้เอกสารสมมติเท่านั้น และจดโทเคนจากการ์ด "การใช้งานผู้ช่วย" ทุกรอบ

| รอบ | ค่า Secret | ชื่อที่เพิ่มใน include list | ทดสอบ | ผ่านเมื่อ |
|---|---|---|---|---|
| 9a อ่าน | `read` | `search_documents`, `search_templates`, `get_document_outline`, `get_document_fields`, `check_document`, `list_document_proposals`, `search_staff`, `get_school_profile` | เปิดเอกสารใน Studio แล้วถาม "สรุปเอกสารนี้" · "ตรวจความครบถ้วนของเอกสารนี้" · "มีครูกลุ่มสาระภาษาไทยกี่คน" | ตอบจากเครื่องมือ ไม่แต่งชื่อ ไม่มีข้อเสนอเกิดขึ้น และมีบรรทัดโทเคนใต้คำตอบ |
| 9b เสนอแก้ | `read,propose_document_changes` | `propose_document_changes` | "เปลี่ยนวันที่เป็น…" | เอกสารยังไม่เปลี่ยน มีข้อเสนอในแท็บเมนเนม → ยอมรับแล้วได้ revision ใหม่ของครู · เสนอแล้วแก้เอกสารเองก่อน แล้วกดยอมรับ ต้องถูกปฏิเสธ (stale) |
| 9c คำสั่งสำเร็จรูป | `read,propose_document_changes,propose_document_intent` | `propose_document_intent` | "เลื่อนปีในเอกสารนี้ไปปีถัดไป" · วางข้อความข้อสอบ 3 ข้อ · "เพิ่มครู… เป็นกรรมการฝ่าย 1" | โมเดลเรียก intent ครั้งเดียว ไม่เขียนคำสั่งย่อยเอง · ชื่อ/ตำแหน่งตรงทะเบียน · ยอมรับใน Studio แล้วได้ผลตรงตามคาด |
| 9d สร้างฉบับร่าง | `all` | `create_document_from_template`, `reuse_document` | "ใช้เอกสารนี้ทำฉบับปี 2570" | มีการ์ดอนุมัติในแชต → อนุมัติ → ได้ฉบับร่างใหม่ ต้นฉบับไม่เปลี่ยน |

**หยุดถ้า:** โมเดลแต่งชื่อคนหรือรหัสตัวชี้วัด · เอกสารเปลี่ยนโดยครูไม่ได้ยอมรับ · โทเคนต่องานสูงผิดปกติ (ส่งตัวเลขกลับมาก่อนไปรอบถัดไป)
**Rollback ทันที:** `npx.cmd supabase secrets unset HERMES_AGENT_DOCUMENT_TOOLS --project-ref <project-ref>` ปิดที่ server ได้ทันที แม้ include list ยังมีชื่ออยู่
**หมายเหตุ:** worker บน VPS (image `10c67b2`) ยังใช้คำแนะนำ (prompt) รุ่นก่อน 6D ซึ่งไม่มีกติกา "ใช้ intent แทนคำสั่งย่อย" และยังเรียกตัวเองด้วยชื่อเดิม เครื่องมือทำงานได้โดยไม่อัปเดต แต่ถ้ารอบ 9c โมเดลเขียนคำสั่งย่อยเองแทน intent ให้อัปเดต worker เป็น commit ของคู่มือนี้ตามขั้นตอนอัปเดต worker เดิมใน `PHASE_6C_INSTALL.md` **(ต้องอนุมัติแยก)**

## ขั้น 10 — ตรวจ DOCX ใน Microsoft Word จริง

ส่งออกเอกสารจากขั้น 7 และขั้น 9 อย่างน้อยชนิดละ 1 ฉบับ (คำสั่งแต่งตั้ง, บันทึกข้อความ, ข้อสอบ, แผนการสอน) แล้วเปิดใน Microsoft Word ตรวจ:

- ฟอนต์ TH SarabunPSK 16
- กระดาษ A4 และขอบกระดาษ
- การขึ้นหน้าใหม่และตารางรายชื่อ (คำสั่งที่มี 10–60 คน)
- ช่องลงนาม เลขไทย และตราครุฑ
- เทียบกับต้นฉบับของโรงเรียน

บันทึกผลในหน้า "สถานะการตรวจสอบ" ของแม่แบบใน Studio (ข้อมูลเข้าตาราง 0036 แก้/ลบไม่ได้) · การยืนยันผลต้องเป็นบัญชีที่มีสิทธิ์ตรวจของโรงเรียน ซึ่งบัญชีเจ้าของได้สิทธิ์นี้จากขั้น 6 (`school_admin`)

ระบบทดสอบอัตโนมัติยืนยันได้แค่ว่าไฟล์เป็น Word ที่ถูกต้อง ใช้ TH Sarabun กระดาษ A4 และมีเนื้อหา จึง**ยังไม่อ้างว่าการจัดหน้าตรง 100%** จนกว่าจะมีผลจากขั้นนี้

---

## สิ่งที่คงไว้ตลอดทุกขั้น

- เครื่องมือเขียนข้อมูลนักเรียน 11 ตัว: ปิดทั้งใน Secret และ include list · `H1` ต้อง `true` ทุกครั้ง
- เมนเนม/Telegram/Worker/Gemini Flash/Connection Token/Hermes Memory: ไม่เปลี่ยน
- ไม่ติดตั้ง PDF Renderer · DOCX เป็นไฟล์หลัก
- ไม่มีขั้นใดลบข้อมูลนักเรียนหรือแก้ตารางเดิม
