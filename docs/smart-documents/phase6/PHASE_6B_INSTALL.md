# Phase 6B — ผลตรวจซอร์สและแผนติดตั้งสุดท้าย

29 พ.ย. 2569 · Runtime: Hermes v0.23.0 ใน Docker บน Hostinger VPS · MCP `classn` 11 เครื่องมือ → Edge Function `hermes-agent` · Gemini 3.6 Flash · Cron 0

ตรวจจาก: `hermes-agent/index.ts` และ `teacher-agent-tools/index.ts` ที่ deploy อยู่จริง — **ยังไม่ใช่ซอร์สทั้งหมด** (ข้อ 2) จึงยังไม่สรุปว่าปลอดภัยทั้งระบบ

## 1. ข้อค้นพบหลัก — แผนเปลี่ยนไปเป็นแบบง่ายลง

`hermes-agent` มีสิ่งที่ Phase 6B สร้างไว้อยู่แล้วสำหรับ Telegram: ตรวจ connection token + Telegram id, อ่านข้อมูลด้วย JWT ของครูผ่าน RLS, เครื่องมือเขียนกลายเป็นคำขอรออนุมัติ, อนุมัติด้วย session ของครูและ `args_hash` ของคำขอ, ทำครั้งเดียว, หมดอายุ, log, rate limit, kill switch

ดังนั้นเพื่อ**ปิด 6B**:

- **ใช้การอนุมัติของ `hermes-agent` เดิม** — ไม่เพิ่ม `classn-proposals` และ**ไม่ deploy `teacher-agent-tools` ทับ** (ตัวที่ deploy อยู่ตรงกับ repo ก่อน 6B ทุกบรรทัด และหน้าให้คะแนนของเว็บใช้อยู่)
- สิ่งเดียวที่ขาดคือ**หน้าเว็บสำหรับอนุมัติคำขอของ `hermes-agent`** — เพิ่มแล้วในรอบนี้ (การ์ด "คำขอจาก Hermes ทาง Telegram" ในหน้า Hermes: อ่านคำขอของตัวเองผ่าน RLS, อนุมัติด้วย `approve` + `args_hash`, ปฏิเสธด้วย `agent_reject_request`) — ใช้ของที่ Production มีอยู่แล้ว **ไม่ต้องใช้ migration**
- **Migration 0038 และ `hermes-gateway` ย้ายไปเป็นงานของ 6C** (คิวงานของผู้ช่วยลอยในเว็บ + worker) — `hermes-agent` ไม่มีคิวงาน

**แก้ข้อความที่เคยรายงาน:** รอบก่อนผมบอกว่า `classn-proposals` ใช้ token เดิมได้ (23/23) — **ไม่ถูกต้องกับ token จริง** token ของ `hermes-agent` เป็นรูปแบบ `cna_…` แต่ bridge/gateway ของ repo รับเฉพาะ hex 64 ตัว การทดสอบใช้ token แบบ hex จึงไม่ได้พิสูจน์กรณีจริง เมื่อไม่ใช้ `classn-proposals` แล้วข้อนี้ไม่มีผล แต่ไม่ควรใช้ bridge/gateway ของ repo กับ token เดิมโดยไม่แก้

## 2. ไฟล์ที่ยังขาด (ต้องได้ก่อนเปิดเครื่องมือเขียนใด ๆ)

| ไฟล์ | ทำไมต้องดู |
|---|---|
| `supabase/functions/_shared/hermes/crypto.ts` | `signAgentJwt`: claim (`role`, `aud`), อายุ, และ token ที่ไม่ใช่ hex ถูกตรวจอย่างไร (`isConnectionToken`) |
| `supabase/functions/hermes-agent/proposals.ts` | `buildProposal` ได้ client ที่มีสิทธิ์ครู — ต้องยืนยันว่า**อ่านอย่างเดียว** และเก็บค่าก่อนเปลี่ยนไว้ให้ครูเห็นหรือไม่ |
| `supabase/functions/hermes-agent/secretary-tools.ts` | อ่าน/เขียนโน้ต งาน ปฏิทิน Kanban — ต้องยืนยันว่าไม่สร้าง admin client เอง |
| `supabase/functions/_shared/hermes/catalog.ts` | เครื่องมือใดเป็น `write`, การจำกัดความถี่, `redactArgs` |
| `supabase/functions/_shared/hermes/secretary.ts` | schema และการตรวจ idempotency key ของเครื่องมือเลขา |
| สำเนาที่ deploy ของ `_shared/agent-context.ts`, `_shared/supabase-admin.ts`, `_shared/tool-schema.ts`, `_shared/cors.ts`, `teacher-agent-tools/tools/*.ts` | ยืนยันว่าตรงกับ repo (`hermes-agent` นำ handler เขียนคะแนนของ `teacher-agent-tools` มาใช้ตอนอนุมัติ) |

ทั้งหมดอยู่ในโฟลเดอร์ที่ได้จาก `supabase functions download hermes-agent` (หรือปุ่มดาวน์โหลดใน Dashboard) — ส่งทั้งโฟลเดอร์ หลังตรวจด้วยคำสั่งในข้อ 5 ขั้น 1 ว่าไม่มี key

นอกจากนี้: ค่า (ไม่ใช่ secret) ของ `HERMES_AGENT_ENABLED`, `HERMES_AGENT_DISABLED_TOOLS`, `HERMES_AGENT_APPROVAL_TTL_MINUTES` และบอกว่ามี `HERMES_AGENT_JWT_SECRET` ตั้งอยู่หรือไม่ (ห้ามส่งค่า)

## 3. ผลตรวจ 7 ประเด็น

| # | ประเด็น | ยืนยันได้จาก entry point | ยังยืนยันไม่ได้ (ต้องใช้ไฟล์ข้อ 2) |
|---|---|---|---|
| 1 | Service role และ data scope | service role ใช้เฉพาะ: ตรวจ token (`agent_authenticate`), ฟังก์ชัน `agent_*` และ log, และอ่านสถานะคำขอโดย**กรอง `teacher_id` ของครูที่ยืนยันแล้ว**; การอ่านข้อมูลชั้นเรียนไปทาง client ที่ใช้ JWT ของครู → RLS ทำงาน | `proposals.ts`, `secretary-tools.ts` ไม่ได้สร้าง admin client เอง |
| 2 | `signAgentJwt` | JWT ของครูเจ้าของ connection, ลงนามด้วย `HERMES_AGENT_JWT_SECRET`, สร้างในฟังก์ชันและ**ไม่ถูกส่งออก**; การที่ Hermes อ่านข้อมูลได้แปลว่าโปรเจกต์รับลายเซ็น HS256 นี้ | อายุ, claim และว่ามีอะไรบอกฐานข้อมูลว่าเป็น agent หรือไม่ — JWT ที่เป็น `authenticated` ของครูมีสิทธิ์**เขียน**ทุกอย่างที่ครูเขียนได้ในช่วงอายุของมัน ความปลอดภัยจึงขึ้นกับว่าโค้ดไม่เขียนด้วย client นี้ (ข้อ 1) |
| 3 | Approval bypass | agent ถือเฉพาะ token `cna_…` ซึ่ง `requireTeacherContext` ไม่รับ จึงเรียก `approve` ไม่ได้; การอนุมัติผูกกับ `args_hash` และทำครั้งเดียว (`agent_begin_execution` ล็อกแถว); kill switch กันการอนุมัติ | — · **ข้อควรระวังนอกระบบนี้:** `teacher-agent-tools` ยังเขียนตรงสำหรับใครก็ตามที่ถือ session ของครู → bridge บน Windows ที่ถือรหัสผ่านครูต้องปลดออก และ**เปลี่ยนรหัสผ่านครู** |
| 4 | Revision conflict | ตอนอนุมัติ**ไม่มีการตรวจว่าข้อมูลเปลี่ยนไปหลังเสนอ** มีแค่ตรวจว่า args ไม่เปลี่ยน → ถ้าครูแก้คะแนนเองหลัง Hermes เสนอ การอนุมัติจะเขียนทับ | `buildProposal` เก็บค่าเดิมไว้ใน preview หรือไม่ · **แนะนำ: เพิ่มการตรวจนี้ใน `hermes-agent` ก่อนเปิดเครื่องมือเขียนคะแนน** (ใช้วิธีเดียวกับ `plan.ts` ของ repo) |
| 5 | Idempotency / เขียนซ้ำ | key = ที่ส่งมา หรือ hash(connection, tool, args); `agent_create_request` คืนคำขอเดิมเมื่อซ้ำ และปฏิเสธ key เดิมที่ args ต่าง; อนุมัติซ้ำ → `not_pending`; การเขียนคะแนนเป็น upsert | ข้อสังเกต: key ถาวร → ข้อเสนอเดิมทุกประการหลังถูกตัดสินแล้วจะได้แถวเดิมกลับ เสนอใหม่ไม่ได้ (ไม่อันตราย แต่ควรรู้) |
| 6 | 0038 กับระบบเดิม | เข้ากันได้: คอลัมน์ใหม่มีค่าเริ่มต้น (`legacy`), trigger ใหม่ไม่แตะแถว `legacy`, ฟังก์ชัน `agent_*` ไม่ถูกแก้, `hermes-agent` อ่านเฉพาะ `id/status/summary/expires_at` ของผล (SQL test 131 ข้อ) | — (และ 0038 ย้ายไป 6C แล้ว) |
| 7 | token เดิมกับ `classn-proposals` | **ไม่เข้ากัน** (รูปแบบ `cna_…` vs hex) — ไม่ใช้ `classn-proposals` แล้ว | — |

## 4. ทดสอบในรอบนี้

- การ์ดอนุมัติคำขอของ `hermes-agent`: unit test (ต้องมี `args_hash` จึงแสดง, รายละเอียดถูกจำกัดจำนวน) และ Chromium บน iPhone 13 ด้วยข้อมูลจำลอง — ไม่มีการเลื่อนแนวนอน
- **ยังไม่ได้ทดสอบกับ `hermes-agent` จริง** (ไม่มีซอร์สครบให้รันในเครื่อง) — ขั้น 5–6 ในข้อ 5 คือการทดสอบจริง

## 5. ขั้นตอน — หยุดทันทีเมื่อเงื่อนไขหยุดเกิด

| # | ทำ | ผ่านเมื่อ | หยุดเมื่อ | ย้อนกลับ |
|---|---|---|---|---|
| 1 Backup **(อนุมัติแล้ว)** | Dashboard → Edge Functions → ดาวน์โหลด `hermes-agent` และ `teacher-agent-tools` · บน VPS: `docker exec <hermes> tar --exclude=node_modules --exclude='.env*' -czf - -C /opt/data classn-bridge > ~/classn-bridge-backup.tgz` · ตรวจว่าไม่มี key ก่อนส่ง: `grep -rnE 'sb_secret_|eyJhbGci|cna_[A-Za-z0-9]{8,}' hermes-agent/ \| head -3` | มีไฟล์ครบ และคำสั่งตรวจไม่พิมพ์อะไร | คำสั่งตรวจพิมพ์ผล → ลบค่านั้นก่อนส่ง | — |
| 2 Precheck 0038 **(อนุมัติแล้ว, อ่านอย่างเดียว)** | SQL Editor: วาง [`supabase/checks/0038_precheck.sql`](../../../supabase/checks/0038_precheck.sql) → Run → ส่งผลกลับ | ทุกแถว `required` = `true` | แถวใดเป็น `false` → ส่งผลให้ตรวจ | ไม่มีอะไรเปลี่ยน |
| 3 ตรวจซอร์สที่ขาด | ส่งโฟลเดอร์ `hermes-agent` ที่ดาวน์โหลด (ข้อ 2) | ผมยืนยันประเด็น 1, 2, 4 ได้ | พบการเขียนด้วย client ของ agent หรือ admin client ในเส้นทางของ agent → แก้ก่อน | — |
| 4 หน้าเว็บสำหรับอนุมัติ | เปิด Vercel Preview ของ branch นี้ (ต้องใช้ Supabase จริง) → หน้า Hermes → การ์ด "คำขอจาก Hermes ทาง Telegram" และ "การเชื่อมต่อ Hermes" | การ์ดแสดง (0 คำขอ) และเห็น connection เดิม 1 รายการ | ไม่มี Preview → หยุด (ต้อง merge ซึ่งยังไม่อนุมัติ) | ไม่มีอะไรเปลี่ยน |
| 5 ทดสอบการอนุมัติด้วยข้อมูลทดสอบ | เตรียมในเว็บ: ห้อง "ทดสอบ Hermes" + นักเรียนสมมติ 1 คน (ไม่ผูกบัญชีนักเรียน) + งาน 1 ชิ้น · เปิด**เครื่องมือเดียว** `mark_submission_status` โดยเอาออกจาก `HERMES_AGENT_DISABLED_TOOLS` (Dashboard → Edge Functions → Secrets) · Telegram: "ทำเครื่องหมายว่านักเรียนสมมติส่งงานทดสอบแล้ว" | Hermes ตอบ**รออนุมัติ** · เว็บยังไม่เปลี่ยน · การ์ดแสดงคำขอ → อนุมัติ → สถานะเปลี่ยน · ทำซ้ำแล้ว**ปฏิเสธ** → ไม่เปลี่ยน · ตั้ง `HERMES_AGENT_ENABLED=false` → คำสั่งถูกปฏิเสธ | Hermes บอก "บันทึกแล้ว" ก่อนอนุมัติ หรือข้อมูลเปลี่ยนก่อนอนุมัติ → ตั้ง `HERMES_AGENT_ENABLED=false` ทันที | ใส่ `mark_submission_status` กลับใน `HERMES_AGENT_DISABLED_TOOLS` |
| 6 Regression ของ Telegram | ถามห้องเรียน · งานค้างส่ง · โน้ต · ปฏิทิน/งาน/Kanban | ตอบได้เหมือนเดิมทั้ง 11 เครื่องมือ | เครื่องมือใดหาย/ผิด | ย้อนค่า secret ของขั้น 5 |

**ไม่เปิดเครื่องมือเขียนคะแนน** (`set_assignment_scores_bulk`) จนกว่าประเด็น 4 (revision conflict) จะได้รับการแก้ใน `hermes-agent`

แผนนี้ไม่แตะ: `classn`, connection token, `hermes-agent` (ยกเว้นค่า secret ในขั้น 5 ที่คุณเปลี่ยนเอง), Gemini Flash, Hermes เวอร์ชัน · ไม่รัน migration · ไม่ deploy ฟังก์ชัน · ไม่ใช้ `--replace-existing-connection` · ไม่สร้าง cron

## 6. เข้าสู่ Phase 6C

ปิด 6B เมื่อขั้น 1–6 ผ่าน จากนั้น 6C (ผู้ช่วยลอยในเว็บ) ต้องใช้: migration 0038 (คิวงาน) + `hermes-gateway` + worker ข้าง container Hermes + ผลตรวจ API server จริงจาก `hermes_vps_readiness.py` — ทุกข้อขออนุมัติแยกตอนเริ่ม 6C
