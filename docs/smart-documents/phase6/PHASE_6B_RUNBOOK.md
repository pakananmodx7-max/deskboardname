# Phase 6B / 6B.1 — Runbook สำหรับเจ้าของ

ปรับปรุง 29 พ.ย. 2569 (6B.1) · คู่กับ [PHASE_6B1_REPORT.md](PHASE_6B1_REPORT.md), [ADR-0029](../adr/0029-secure-hermes-gateway-and-server-side-approval.md) และ [ADR-0030](../adr/0030-agent-identity-by-credential.md)

ข้อ 0–2 เป็นสิ่งที่ทำได้เลยและไม่แก้ระบบ (ยกเว้นการเปลี่ยนรหัสผ่านในข้อ 0) ข้อ 3–5 **ยังไม่ได้รับอนุมัติ** เขียนไว้ให้ตรวจล่วงหน้า

ห้ามทำในทุกขั้น: ปิด Scheduled Task `Hermes_Gateway` · สร้าง cron/งานตั้งเวลา · กู้งานแจ้งเตือนที่ลบไปแล้ว · อัปเดต Hermes หรือเปลี่ยนโมเดลเพื่อการนี้ · build bridge เดิมใหม่ · วาง token, รหัสผ่าน หรือ key ลับลงในแชต เอกสาร หรือ GitHub

---

## 0. เปลี่ยนรหัสผ่านบัญชีครูที่อยู่ใน `config.yaml`

รหัสผ่านใน `mcp_servers.teacher-agent-tools.env.SUPABASE_TEACHER_PASSWORD` ถูกส่งเข้ามาในบทสนทนาแล้ว

1. เปลี่ยนรหัสผ่านของบัญชีนั้นในเว็บ Class N (หรือ Supabase Dashboard → Authentication → Users)
2. แก้ค่าเดียวกันใน `config.yaml` แล้วเริ่ม Gateway ใหม่ตามวิธีปกติ — มิฉะนั้น Telegram จะอ่านข้อมูลไม่ได้
3. เวลาส่ง `config.yaml` ให้ใครตรวจครั้งต่อไป ให้ลบค่าของ `…PASSWORD` ออกก่อน (ชื่อตัวแปรพอ)

นี่เป็นการแก้เฉพาะหน้า การแก้จริงคือให้ bridge เลิกถือรหัสผ่านครู (ข้อ 5)

## 1. ตรวจบนเครื่อง Windows (อ่านอย่างเดียว)

### 1.1 ยืนยันว่า `dist/` ของ bridge เป็น build เก่า

```powershell
cd "$env:USERPROFILE\Desktop\deskboardname\mcp-bridge"
Select-String -Path dist\tool-schemas.js -Pattern 'set_assignment_scores_bulk' -Quiet
(Get-Item dist\index.js).LastWriteTime
git log -1 --format="%h %ad %s" --date=short
```

บรรทัดแรกตอบ `False` = build เก่า (เครื่องมืออ่าน 5 ตัว) ตามที่วิเคราะห์ไว้ — **ไม่ต้อง build ใหม่**

### 1.2 Hermes

```powershell
hermes --version
hermes --help
```

ส่งผลทั้งสองกลับ (ไม่มีข้อมูลลับ) — ใช้ตัดสินว่าจะรับงานจากเว็บผ่าน CLI หรือ Local API

### 1.3 ระบบ agent ชุดที่สอง (`hermes-agent` / `bridge-0.2.0`)

ฐานข้อมูลบอกว่ามี bridge รุ่น `bridge-0.2.0` ส่ง heartbeat ถึงวันนี้ผ่าน Edge Function `hermes-agent` ซึ่งไม่มีใน repo และไม่ได้อยู่ใน `config.yaml` ที่ส่งมา

```bash
supabase functions download hermes-agent
supabase functions download teacher-agent-tools
```

- เก็บสองโฟลเดอร์นี้ไว้เป็นสำเนาสำรอง และส่งซอร์สของ `hermes-agent` มาให้ตรวจ (ลบค่า secret ถ้ามีในไฟล์)
- บอกว่า `bridge-0.2.0` คือโปรแกรมใด รันบนเครื่องใด หรือ profile ใดของ Hermes และใครสร้าง

## 2. ตรวจบน Supabase (ดูอย่างเดียว)

| ดูอะไร | ที่ไหน | ต้องการคำตอบ |
|---|---|---|
| วิธีลงนาม JWT | เปิด `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json` ในเบราว์เซอร์ | มี key ในรายการ หรือ `"keys": []` |
| หนึ่ง session ต่อผู้ใช้ | Dashboard → Authentication → Sessions | เปิด "single session per user" อยู่หรือไม่ |
| Rate limit ของ Auth | Dashboard → Authentication → Rate Limits | ค่าของ "token verifications" |
| แผนของโปรเจกต์ | Dashboard | Free / Pro |

`phase6b_followup.sql` รันแล้ว ไม่ต้องรันซ้ำ

## 3. ทดสอบในเครื่องพัฒนา (ไม่แตะโปรเจกต์ Supabase)

ต้องมี Docker, PostgreSQL 16 ในเครื่อง, Node:

```bash
scripts/hermes-local-stack/up.sh es256        # หรือ hs256
node scripts/hermes-local-stack/it.mjs        # 71 ข้อ: คำขอ HTTP จริงไปยัง Edge Function จริง
scripts/hermes-local-stack/down.sh
```

ชุดเดียวกันนี้รันใน CI ทุก push ทั้งสองโหมด

## 4. ติดตั้ง (ยังไม่อนุมัติ) — วิธีที่ง่ายที่สุด

ทำเมื่อ: ข้อ 0–2 เสร็จ · ซอร์สที่ deploy อยู่ถูกสำรองและเทียบกับ repo แล้ว · คุณอนุมัติเป็นลายลักษณ์

| # | ทำอะไร | ย้อนกลับ |
|---|---|---|
| 1 | สำรองฟังก์ชันที่ deploy อยู่ (ข้อ 1.3) | — |
| 2 | SQL Editor: `0038_precheck.sql` (ทุก `required` = true, จด `B1`) → `0038_hermes_gateway.sql` → `0038_postcheck.sql` (`P9` = `B1`, สวิตช์ปิด) — **ไม่ต้องรัน 0037** | `0038_rollback.sql` |
| 3 | `supabase functions deploy teacher-agent-tools` และ `supabase functions deploy hermes-gateway --no-verify-jwt` — **ไม่ต้องตั้ง secret เพิ่ม** | deploy โฟลเดอร์ที่สำรองไว้กลับ; `supabase functions delete hermes-gateway` |
| 4 | หน้า Hermes ในเว็บ → ปุ่ม **"ตรวจการจำกัดสิทธิ์ของผู้ช่วย"** ต้องขึ้น "ผ่าน"; ให้คะแนนในหน้าปกติ 1 ครั้งต้องบันทึกได้ตามเดิม; ถาม Hermes ทาง Telegram 1 คำถามต้องตอบได้ตามเดิม | — |
| 5 | เปิดสวิตช์หลักเมื่อพร้อม: `update public.hermes_settings set enabled = true;` (เครื่องมือเขียนยังปิด) | `update public.hermes_settings set enabled = false;` |

ถ้าปุ่มในข้อ 4 ขึ้น "ไม่ผ่าน": อย่าเปิดสวิตช์ ส่งข้อความที่ขึ้นมาให้ตรวจ (ระบบจะปฏิเสธแบบปิดเองอยู่แล้ว)

## 5. ทำให้การอนุมัติบังคับได้จริง (ยังไม่อนุมัติ)

ลำดับตาม ADR-0030 ข้อ 4 — ทำหลังข้อ 4 และหลังรู้คำตอบข้อ 1.3:

1. bridge เปลี่ยนเป็นโหมด token: ครูสร้างรหัสเชื่อมในเว็บ → bridge แลกเป็น connection token → `config.yaml` เหลือ URL, key สาธารณะ, token ของ bridge และ Telegram id — **ไม่มีอีเมล/รหัสผ่านครู**
2. เปลี่ยนรหัสผ่านครูอีกครั้ง (รหัสเดิมเคยอยู่บนเครื่อง agent)
3. ตรวจ: สั่งเขียนทาง Telegram ต้องได้ "รออนุมัติ" และข้อมูลไม่เปลี่ยนจนกว่าจะอนุมัติในเว็บ
4. จึงเปิดเครื่องมือเขียนทีละตัว: `update public.hermes_tools set enabled = true where name = '…';`

## 6. Worker (ยังไม่อนุมัติ — D8)

ดู [`hermes-worker/README.md`](../../../hermes-worker/README.md) เมื่อถึงเวลา worker ต้องรันใต้**บัญชี Windows แยกจาก Hermes** เพราะโมเดลมี terminal ของผู้ใช้เดียวกับ Hermes (ADR-0030 ข้อ 5) และไม่ใช่งานตั้งเวลาที่ส่งข้อความเอง: รอเฉพาะงานที่ครูสั่งจากหน้าเว็บ
