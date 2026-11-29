# Phase 6B — Runbook สำหรับเจ้าของ

วันที่ 29 พ.ย. 2569 · คู่กับ [PHASE_6B_REPORT.md](PHASE_6B_REPORT.md) และ [ADR-0029](../adr/0029-secure-hermes-gateway-and-server-side-approval.md)

**ไม่มีขั้นตอนใดในข้อ 1–2 ที่แก้ไขระบบ** ข้อ 3–5 เป็นการติดตั้ง ซึ่ง**ยังไม่ได้รับอนุมัติ** เขียนไว้เพื่อให้ตรวจล่วงหน้า และให้ทำบน **staging ก่อนเสมอ**

ห้ามทำในทุกขั้น: ปิด Scheduled Task `Hermes_Gateway` · สร้าง cron/งานตั้งเวลา · กู้งานแจ้งเตือนที่ลบไปแล้ว · อัปเดต Hermes หรือเปลี่ยนโมเดลเพื่อการนี้ · วาง token, รหัสผ่าน หรือ key ใด ๆ ลงในแชต/เอกสาร/GitHub

---

## 1. ตรวจบนเครื่อง Windows ที่รัน Hermes (อ่านอย่างเดียว)

ส่งกลับเฉพาะ**ชื่อ รุ่น จำนวน และข้อความ log** — ไม่ต้องส่งค่า token หรือรหัสผ่าน

### 1.1 bridge ตัวไหน รุ่นไหน

เปิด `config.yaml` ของ Hermes ดูหัวข้อ `mcp_servers` → `teacher-agent-tools`:

- `command` และ `args` ชี้ไปที่ไฟล์/โฟลเดอร์ใด
- มีรายการกรองเครื่องมือ (เช่น include / exclude / enabled tools) หรือไม่
- **ชื่อ**ของ environment variable ที่ตั้งให้ (เช่น `SUPABASE_URL`, `SUPABASE_TEACHER_EMAIL` …) — ไม่ต้องบอกค่า; ถ้ามีชื่ออื่นนอกจากที่ `mcp-bridge/README.md` ระบุ แปลว่าเป็น bridge คนละตัวกับใน repo

ในโฟลเดอร์ที่ `args` ชี้ไป (PowerShell):

```powershell
Get-Content package.json | Select-String '"name"|"version"'
git log -1 --oneline          # ถ้าเป็น git checkout
Select-String -Path dist\tool-schemas.js -Pattern 'set_assignment_scores_bulk','get_classroom_submission_summary' -Quiet
(Get-Item dist\index.js).LastWriteTime
```

- บรรทัดที่สามตอบ `False` = เป็น **build เก่า** (สมมติฐาน ก ในรายงานข้อ 2) — **ยังไม่ต้อง build ใหม่**

### 1.2 bridge ลงทะเบียนเครื่องมือกี่ตัว

bridge ใน repo เขียนลง stderr ตอนเริ่มว่า `connected over stdio — registered N tools: …` ค้นบรรทัดนี้ใน log ของ Hermes Gateway แล้วส่งบรรทัดนั้นกลับ (ไม่มีข้อมูลลับ)

### 1.3 Edge Function ที่ deploy อยู่

```bash
supabase functions list
```

ส่งรายชื่อ รุ่น และวันที่อัปเดตกลับ ถ้ามีฟังก์ชันที่ไม่อยู่ใน `supabase/functions/` ของ repo (นอกจาก `teacher-agent-tools` และ `google-*`) ให้ดาวน์โหลดซอร์สมาเก็บไว้ก่อน:

```bash
supabase functions download <ชื่อฟังก์ชัน>
```

และบอกว่าใคร/เครื่องมือใดสร้างตาราง `agent_*` (รหัสเชื่อม `CN-XXXXX-XXXXX`, การผูก Telegram) — ระบบนี้ไม่มีใน repo

### 1.4 Hermes กับงานจากเว็บ (สำหรับ 6C)

- `hermes --version` และ `hermes --help` (ต้องการรู้คำสั่งถามครั้งเดียวจบ และตัวเลือก profile/session)
- Hermes เปิด API server ในเครื่องได้หรือไม่ และเปิดอย่างไร (ปัจจุบัน `127.0.0.1:8642` เชื่อมต่อไม่ได้ — **ไม่ต้องเปิดตอนนี้**)
- กำหนด MCP server ต่อ profile แยกกันได้หรือไม่ (งานจากเว็บต้องใช้ bridge คนละตัวตนกับ Telegram)
- profile ที่ตั้ง Gemini Flash ไว้อยู่ที่ใด เป็น runtime เดียวกับเครื่องนี้หรือไม่

---

## 2. ตรวจบน Supabase Production (อ่านอย่างเดียว)

### 2.1 SQL

Dashboard → SQL Editor → วาง `supabase/diagnostics/phase6b_followup.sql` → Run → Download CSV → ส่งกลับ

ตอบ: 0036 ติดตั้งหรือยัง (แถว `M0036`) · `args_hash` เป็น generated column หรือไม่ (X1) · สิทธิ์ของฟังก์ชัน `agent_*` (X3) · ตาราง `agent_*` ถูกใช้จริงแค่ไหน (U — จำนวนและเวลาล่าสุดเท่านั้น ไม่อ่านเนื้อหา)

### 2.2 ค่าตั้ง (ดูอย่างเดียว ไม่ต้องเปลี่ยน)

- Edge Functions → Secrets: `ALLOWED_ORIGIN` ตั้งไว้หรือไม่ และเป็นโดเมนใด (บอกค่าได้ — ไม่ใช่ความลับ) · เว็บถูกเปิดจากโดเมนใดบ้าง (เช่น มีทั้ง `krunameclass.com` และ `www.`)
- Project Settings → API / JWT: โปรเจกต์ยังใช้ **JWT secret (HS256)** อยู่หรือใช้ signing key แบบใหม่อย่างเดียว (บอกแค่ "แบบใด" — ห้ามส่งค่า secret)
- แผนของโปรเจกต์ (Free / Pro)

---

## 3. ทดสอบบน staging (ยังไม่อนุมัติ — เตรียมไว้ให้ตรวจ)

ลำดับสำคัญ: **migration ก่อน ฟังก์ชันทีหลัง** และทุกอย่างเริ่มในสถานะปิด

1. ถ้า staging ยังไม่มีตาราง `agent_*`: รัน `0037_agent_tables_baseline.sql`
2. `0038_precheck.sql` → ทุกแถว `required` ต้อง `true`; คัดลอกบรรทัด `B1`
3. `0038_hermes_gateway.sql`
4. `0038_postcheck.sql` → ทุกแถว `required` ต้อง `true`; `P9` ต้องเท่ากับ `B1`; `P5`/`P6` ยืนยันว่าสวิตช์ปิด
5. ตั้ง secret ของฟังก์ชัน: `HERMES_WEB_ORIGINS` (โดเมนของเว็บ staging คั่นด้วยจุลภาค) และ `HERMES_JWT_SECRET` (JWT secret ของโปรเจกต์ staging — ตั้งผ่าน `supabase secrets set` ไม่พิมพ์ลงที่อื่น)
6. deploy: `teacher-agent-tools` (ตามเดิม) และ `hermes-gateway` **แบบปิดการตรวจ JWT ของแพลตฟอร์ม** (`--no-verify-jwt`) เพราะฟังก์ชันยืนยันผู้เรียกเองทั้งสามแบบ
7. ตรวจว่าหน้าเว็บเดิมไม่เปลี่ยน: ให้คะแนนแบบกลุ่มและตารางตรวจงานยังบันทึกได้ทันที
8. เปิดเฉพาะที่จะทดสอบ:

```sql
update public.hermes_settings set enabled = true;                         -- สวิตช์หลัก
update public.hermes_tools set enabled = true where name = 'mark_submission_status';  -- ทีละเครื่องมือ
```

9. ผ่าน bridge: เรียกเครื่องมือเขียนที่เปิดไว้ → ต้องได้ `pending_approval`, ข้อมูลยังไม่เปลี่ยน, นักเรียนไม่ได้รับแจ้งเตือน → เปิดหน้า Hermes ในเว็บ → เห็นก่อน/หลัง → อนุมัติ → ข้อมูลเปลี่ยน, มีแถวใน `agent_activity_log`
10. ลองข้าม: อนุมัติซ้ำ, รอให้หมดอายุ, แก้ข้อมูลก่อนอนุมัติ (ต้องได้ `stale_revision`)

ปิดทันทีเมื่อใดก็ได้: `update public.hermes_settings set enabled = false;`
ย้อนกลับทั้งหมด: `0038_rollback.sql` (ส่งออก `hermes_score_change_log` ก่อนถ้าต้องการเก็บ)

---

## 4. worker (ยังไม่อนุมัติให้ติดตั้งบนเครื่องจริง — D8)

ในเครื่องพัฒนา: ดู [`hermes-worker/README.md`](../../../hermes-worker/README.md) — `npm test` และ `node scripts/local-e2e.mjs <ฐานข้อมูลในเครื่อง>` ไม่ต้องใช้ Hermes, โมเดล หรือ Supabase

เมื่อถึงเวลา (หลังข้อ 1.4 และ staging ผ่าน): `init` บนเครื่องนั้น → รัน**คำสั่ง SQL หนึ่งบรรทัด**ที่ `init` พิมพ์ → `probe` → `run` — worker ไม่ใช่งานตั้งเวลาที่ส่งข้อความเอง: มันรอเฉพาะงานที่ครูสั่งจากหน้าเว็บ

เพิกถอน worker: `select public.hermes_revoke_worker('<id>');`

---

## 5. Production

ยังไม่มีขั้นตอนใดของรอบนี้ที่ขอให้ทำบน Production นอกจากการตรวจแบบอ่านอย่างเดียวในข้อ 1–2 การติดตั้งจริงต้องรอ: ผลข้อ 1–2 · staging ผ่าน · เจ้าของอนุมัติเป็นลายลักษณ์ · และรู้แน่ว่าฟังก์ชันที่ deploy อยู่ตรงกับ repo (ข้อ 1.3) เพราะการ deploy จะเขียนทับ
