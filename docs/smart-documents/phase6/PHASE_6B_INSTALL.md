# Phase 6B — ผลตรวจซอร์สและแผนปิด Phase 6B

ปรับปรุง 29 พ.ย. 2569 · Runtime: Hermes v0.23.0 ใน Docker บน Hostinger VPS · MCP `classn` 11 เครื่องมือ → Edge Function `hermes-agent` · Gemini 3.6 Flash · Cron 0 · Connection token เดิม

แผน: **ใช้ `hermes-agent` เดิม** (ไม่เพิ่ม `classn-proposals`, ไม่ deploy `teacher-agent-tools` ทับ, ไม่สร้าง connection ใหม่) · **Migration 0038 และ `hermes-gateway` เป็นงานของ Phase 6C** — ไม่รันในการปิด 6B

## 1. บันทึกผล Precheck 0038 บน Production (29 พ.ย. 2569, อ่านอย่างเดียว)

| รายการ | ผล |
|---|---|
| R1–R6 (ตารางและฟังก์ชันที่ 0038 ต้องใช้) | **true ทั้งหมด** |
| A1–A4 (ยังไม่มีวัตถุ `hermes_*` / คอลัมน์ที่ 0038 เพิ่ม) | **true ทั้งหมด** |
| I1 `args_hash` เป็น generated column | true |
| I2 คำขอที่ pending / executing | 0 |
| I4 `pg_cron` / `pg_net` | none |
| **B1 baseline** | `agent_action_requests=0 agent_activity_log=33 agent_connections=1 assignment_submissions=99 assignments=7 attendance_records=1157 classrooms=12 notifications=61 profiles=37 sgs_scores=0 students=372` |

เมื่อรัน 0038 ในอนาคต (6C) postcheck แถว `P9` ต้องเท่ากับบรรทัด B1 ของ **precheck ที่รันใหม่ในวันนั้น** (จำนวนแถวจะเปลี่ยนไปตามการใช้งานจริง) — บรรทัดข้างบนเป็นหลักฐานของวันนี้เท่านั้น

## 2. ผลตรวจซอร์ส `hermes-agent` ครบทุกไฟล์

ได้รับครบ: `index.ts`, `proposals.ts`, `secretary-tools.ts`, `_shared/hermes/{catalog,crypto,secretary}.ts` และไฟล์ที่ใช้ร่วม — **ไฟล์ใช้ร่วมทั้ง 8 ไฟล์ตรงกับ repo ทุกบรรทัด** · ไม่มี secret ในไฟล์ · นำเข้า repo แบบไม่แก้แล้ว (commit `7c79208`) เพราะก่อนหน้านี้ซอร์สนี้ไม่อยู่ใน branch ใดเลย

| # | ประเด็น | ผล |
|---|---|---|
| 1 | Service role และ data scope | **ผ่าน** — service role ถูกใช้เฉพาะใน `index.ts`: ตรวจ token, ฟังก์ชัน `agent_*`, log และอ่านสถานะคำขอที่กรอง `teacher_id` ของครูที่ยืนยันแล้ว · ไม่มีไฟล์อื่นสร้าง admin client · การอ่านข้อมูลทั้งหมดผ่าน JWT ของครู → RLS |
| 2 | `signAgentJwt` | JWT `role: authenticated` ของครูเจ้าของ connection, อายุ **60 วินาที**, HS256, claim `classn_agent_connection`, ไม่ถูกส่งออกจากฟังก์ชัน · ฐานข้อมูลแยกไม่ออกว่าเป็น agent จึงขึ้นกับโค้ด — ตรวจแล้ว: **ไม่มีการเขียนด้วย client นี้เลย** (`proposals.ts` และ secretary reads อ่านอย่างเดียว; `secretary.ts` ไม่มี client/เครือข่าย) |
| 3 | Approval bypass | **ผ่าน** — การเขียนทุกจุดอยู่ในเส้นทางอนุมัติเท่านั้น และใช้ session ของครูผู้อนุมัติ · agent อนุมัติไม่ได้ (token `cna_…` ไม่ใช่ session) · ผูกกับ `args_hash` · ทำครั้งเดียว · kill switch |
| 4 | Revision conflict | **พบช่องโหว่ — แก้แล้วใน repo (ยังไม่ deploy)** ข้อ 3 |
| 5 | Idempotency | ผ่าน และ**แก้ข้อบกพร่องหนึ่งจุด** (ข้อ 3) — คีย์เริ่มต้นมีหน้าต่าง 10 นาที (แก้ข้อความรอบก่อนที่บอกว่าถาวร) |
| 6 | 0038 กับระบบเดิม | เข้ากันได้ (SQL test) — และ 0038 ย้ายไป 6C |
| 7 | token เดิมกับ `classn-proposals` | ไม่เข้ากัน (`cna_…` vs hex) — ไม่ใช้ `classn-proposals` |

## 3. สิ่งที่แก้ใน `hermes-agent` (รุ่น 1.1.0 — ยังไม่ deploy)

1. **Revision guard:** ตอนเสนอ อ่านสถานะปัจจุบันของทุกแถวที่จะถูกเปลี่ยน (คะแนน/สถานะ/`updated_at`/คะแนนเต็ม, บันทึกการเข้าเรียนของคาบนั้น, สถานะงานใน Kanban) แล้วเก็บลายนิ้วมือไว้ใน `preview._guard` · ตอนอนุมัติ อ่านใหม่ด้วย session ของครูผู้อนุมัติ — **ไม่ตรง = ไม่เขียน** ปิดคำขอเป็น `stale_revision` · คำขอแบบเก่าที่ไม่มี guard ถูกปฏิเสธ (ปัจจุบันมี 0 รายการ) · การสร้างใหม่ (งาน โน้ต ปฏิทิน) ไม่มีอะไรให้ทับจึงไม่มี guard
2. **ครูเห็นค่าเดิม:** preview ของคะแนน/สถานะ/การเข้าเรียนมี `scoreBefore` / `statusBefore` — AI ไม่ได้รับค่าเหล่านี้
3. **เสนอซ้ำหลังถูกตัดสิน:** คีย์ซ้ำจะรวมกับคำขอที่ยัง **pending** เท่านั้น — เดิมหลังคำขอ stale/ปฏิเสธ การเสนอเดิมภายใน 10 นาทีจะได้คำขอที่ปิดแล้วคืนมา
4. `VERSION` = `1.1.0` (ดูได้จาก `ping`)

**ทดสอบ:** รัน `hermes-agent` จริงบน Deno กับ Supabase Auth/PostgREST จริงในเครื่อง (`scripts/hermes-local-stack/agent-it.mjs`) ด้วยคำขอแบบเดียวกับ bridge บน VPS — **25/25 ทั้ง HS256 และ ES256** ครอบคลุม: token `cna_` + Telegram binding · agent อนุมัติไม่ได้ · ครูคนอื่นอนุมัติไม่ได้ · `args_mismatch` · revision conflict ของคะแนน สถานะ การเข้าเรียน และ Kanban · อนุมัติซ้ำไม่มีผล · คำขอแบบเก่าถูกปฏิเสธ · query ของการ์ดในเว็บใต้ RLS · ชุดเดิม (gateway 71/71, bridge 23/23) ยังผ่าน

## 4. ขั้นตอนที่เหลือเพื่อปิด 6B — หยุดทันทีเมื่อเงื่อนไขหยุดเกิด

| # | ทำ | ผ่านเมื่อ | หยุดเมื่อ | ย้อนกลับ |
|---|---|---|---|---|
| 1 Backup | ✅ ซอร์ส `hermes-agent` (ไฟล์ zip ที่ส่งมา) · เพิ่ม: สำรอง `teacher-agent-tools` จาก Dashboard และ bridge บน VPS: `docker exec <hermes> tar --exclude=node_modules --exclude='.env*' -czf - -C /opt/data classn-bridge > ~/classn-bridge-backup.tgz` | ไฟล์ครบ | — | — |
| 2 Precheck 0038 | ✅ ผ่าน (ข้อ 1) | — | — | — |
| 3 Deploy `hermes-agent` 1.1.0 **(ต้องอนุมัติ)** | บนเครื่องที่มี repo (branch นี้): `supabase functions deploy hermes-agent --no-verify-jwt` | `ping` ตอบ `"version":"1.1.0"` · Telegram ถาม "ฉันมีห้องเรียนกี่ห้อง" ตอบได้ | Telegram อ่านไม่ได้ / error ใด ๆ | `git checkout 7c79208 -- supabase/functions/hermes-agent supabase/functions/_shared/hermes` แล้ว deploy คำสั่งเดิม (= โค้ดที่ deploy อยู่วันนี้ทุกบรรทัด) |
| 4 หน้าอนุมัติในเว็บ | เปิด Vercel Preview ของ branch นี้ที่ใช้ Supabase จริง → หน้า Hermes → การ์ด "คำขอจาก Hermes ทาง Telegram" | การ์ดแสดง (0 คำขอ) | ไม่มี Preview → หยุด (ต้อง merge ซึ่งยังไม่อนุมัติ) | — |
| 5 ทดสอบการอนุมัติด้วยข้อมูลทดสอบ | ในเว็บ: ห้อง "ทดสอบ Hermes" + นักเรียนสมมติ 1 คน (ไม่ผูกบัญชีนักเรียน → ไม่มีการแจ้งเตือน) + งาน 1 ชิ้น · Dashboard → Edge Functions → Secrets: เอา `mark_submission_status` ออกจาก `HERMES_AGENT_DISABLED_TOOLS` · Telegram: "ทำเครื่องหมายว่านักเรียนสมมติส่งงานทดสอบแล้ว" | ตอบ**รออนุมัติ** · เว็บยังไม่เปลี่ยน · การ์ดแสดง "ก่อน → หลัง" · อนุมัติ → เปลี่ยน · เสนอใหม่ แก้เองในเว็บ แล้วอนุมัติ → **ไม่เปลี่ยน (ข้อมูลเปลี่ยนไปแล้ว)** · เสนอใหม่ → ปฏิเสธ → ไม่เปลี่ยน | Hermes บอก "บันทึกแล้ว" ก่อนอนุมัติ หรือข้อมูลเปลี่ยนก่อนอนุมัติ → ตั้ง `HERMES_AGENT_ENABLED=false` ทันที | ใส่ `mark_submission_status` กลับใน `HERMES_AGENT_DISABLED_TOOLS` |
| 6 Regression ของ Telegram | ถามห้องเรียน · งานค้างส่ง · โน้ต · ปฏิทิน · งาน · Kanban | ครบ 11 เครื่องมือเหมือนเดิม | เครื่องมือใดหาย/ผิด | ย้อนขั้น 3 |

**ปิด Phase 6B เมื่อขั้น 3–6 ผ่าน**

เครื่องมือเขียนคะแนน (`set_assignment_scores_bulk`): revision conflict แก้แล้วในรุ่น 1.1.0 — เปิดได้**หลังขั้น 3 deploy แล้ว** และทดสอบด้วยข้อมูลทดสอบแบบขั้น 5 (รวมกรณีแก้คะแนนเองก่อนอนุมัติ) ก่อนใช้กับห้องจริง เปิดทีละเครื่องมือ

แผนนี้ไม่แตะ: `classn`, connection token, Gemini Flash, Hermes เวอร์ชัน, `teacher-agent-tools` · ไม่รัน migration · ไม่ใช้ `--replace-existing-connection` · ไม่สร้าง cron · ไม่เพิ่ม VPS

## 5. Phase 6C

เริ่มหลังปิด 6B · ขออนุมัติแยก: migration 0038 (precheck ใหม่ในวันนั้น) + `hermes-gateway` (คิวงานของผู้ช่วยลอย) + worker ข้าง container Hermes · ต้องมีผลจริงของ `supabase/diagnostics/hermes_vps_readiness.py` (API server: พอร์ต, endpoint, การยืนยันตัวตน)
