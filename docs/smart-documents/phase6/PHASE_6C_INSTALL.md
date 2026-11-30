# Phase 6C — ผู้ช่วย Hermes แบบลอยในทุกหน้า: สิ่งที่มี, Release Gates และแผนติดตั้ง

> **สถานะ 30 พ.ย. 2569 (ยืนยันโดยเจ้าของบน Production):** 0038/0039/0040 ติดตั้งแล้ว · `hermes-agent` 1.2.2 และ `hermes-gateway` (เฉพาะเจ้าของ) deploy จาก `7b46cd6` · worker บน Hostinger ทำงาน (0.5 vCPU / 256 MB, ผูกกับบัญชีเจ้าของ) · API ภายใน `127.0.0.1:8642` บังคับ Bearer (401/200) · Telegram และ Gemini Flash เดิมทำงาน · เครื่องมือเขียน 11 ตัวปิด · Session isolation ผ่าน (บทสนทนาเดิมจำได้, บทสนทนาใหม่และ Telegram ไม่ทราบ) · Long-term Memory ของ Hermes คงไว้ตามที่เจ้าของต้องการ (สั่ง "จำ" = ใช้ได้ทุกบทสนทนา)
>
> **Release แรก = อ่านอย่างเดียว เฉพาะบัญชีเจ้าของ** — ดูหัวข้อ 7 · ส่วนที่เหลือของเอกสารนี้คือบันทึกการเตรียมการก่อนติดตั้ง

ปรับปรุง 30 พ.ย. 2569 · ทั้งหมดอยู่ใน branch `feature/universal-smart-documents` · **ยังไม่มีอะไรติดตั้งบน Production** (ไม่ deploy, ไม่ migration, ไม่แก้ Secret, ไม่แตะ VPS)

## 1. เส้นทางการทำงาน (ใช้ของเดิมทั้งหมด)

```
เว็บ Class N (ปุ่มลอย + แผงสนทนา, session ของครู)
  → hermes-gateway (Edge Function เดิมจาก 6B)  → คิวงานใน Postgres (0038 + 0040)
  → hermes-worker (container แยกบน VPS; ดึงงานออกไปเองทาง HTTPS; ไม่เปิดพอร์ต; ไม่มี service role)
  → Hermes เดิม (API ภายในเครื่อง/เครือข่าย Docker ภายใน) → Gemini Flash เดิม
  → เครื่องมือ classn เดิมของ Hermes (bridge + token cna_ เดิม → hermes-agent)
  → คำตอบกลับเข้าคิว → เว็บ · การเปลี่ยนแปลง = "คำขอ" ใน agent_action_requests → การ์ดอนุมัติในแผงสนทนา
```

- **ไม่มี bridge ใหม่ ไม่มี token ใหม่**: งานจากเว็บถูกตอบโดย Hermes ตัวเดียวกับ Telegram ด้วยเครื่องมือชุดเดียวกัน จึงอ่าน/เสนอในนาม**ครูที่ผูก connection ไว้**เสมอ
- เพราะเหตุนั้น **worker ต้องผูกกับครูคนเดียว** (migration 0040): ฐานข้อมูลส่งงานให้ worker เฉพาะงานของครูคนนั้น · ครูคนอื่นไม่เห็นปุ่มผู้ช่วย และถ้าเรียก gateway ตรง ๆ งานจะไม่ถูกส่งให้ Hermes ของเจ้าของ (ทดสอบแล้ว)
- การอนุมัติ: คำขอที่มาจาก Hermes (ช่อง `legacy`) อนุมัติผ่าน `hermes-agent` (ตรวจเจ้าของ, args_hash, หมดอายุ, connection, kill switch, รายการปิด, ครั้งเดียว, revision + เขียนแบบมีเงื่อนไข) — UI เป็นเพียงปุ่ม
- Telegram ใช้ได้พร้อมกัน: คนละ session ของ Hermes (เว็บใช้ session key ทึบต่อบทสนทนา) — **พฤติกรรม session ของ API จริงยังต้องยืนยันบน VPS** (ข้อ 4)

## 2. สิ่งที่พัฒนาแล้ว

| ส่วน | ไฟล์หลัก |
|---|---|
| ปุ่มลอย (ไล่สีฟ้า–ม่วง, ลากได้, จำตำแหน่ง, ไม่หลุดจอ, safe area, วงแหวนตอนทำงาน, reduced motion, คีย์บอร์ด) | `src/features/hermes-assistant/floating-button.tsx`, `button-position.ts` |
| แผงสนทนา (desktop: แผงลอย · มือถือ: เต็มความสูง ตามคีย์บอร์ด) ข้อความ, คำแนะนำตามหน้า, ยกเลิก, ลองใหม่, ออฟไลน์, Markdown แบบปลอดภัย | `chat-panel.tsx`, `safe-markdown.tsx`, `markdown-model.ts` |
| การ์ดอนุมัติภาษาไทย (ประเภท, รายละเอียด, เดิม → ใหม่, จำนวนรายการ, สถานะ, เวลาหมดอายุ) — ใช้กับการ์ดในหน้า Hermes เดิมด้วย (ไม่มี `items[1].scoreBefore` แล้ว) | `request-card.tsx`, `src/services/hermes-request-view.ts` |
| บริบทของหน้า (ชนิดหน้า + id เท่านั้น; ไม่มีชื่อ/คะแนน/ข้อความ; id ผิดรูปแบบถูกทิ้ง) | `page-context.ts`, `page-selection.ts` |
| สถานะสนทนา: ส่ง → รอคิว → ทำงาน → ผล, polling แบบถอยห่าง, retry ด้วยคีย์เดิม (ไม่เรียกโมเดลซ้ำ) | `assistant-controller.ts`, `assistant-backend.ts` |
| โหมดตัวอย่าง (Vercel Preview / ไม่มี Supabase): คำตอบสำเร็จรูปในเบราว์เซอร์ ไม่มีข้อมูลออกนอกเครื่อง | `assistant-backend.ts` (`createDemoBackend`) |
| คิว: worker ผูกกับครู, ประวัติ 4 รอบล่าสุดของบทสนทนา, สถานะต่อผู้ใช้ | `supabase/migrations/0040_hermes_web_assistant.sql` (+ `checks/0040_rollback.sql`, `tests/0040_…sql`) |
| Worker: ไม่รับงานถ้ายังไม่ถูกผูก, prompt มีวันที่ไทย (Asia/Bangkok, พ.ศ.) ที่คำนวณเอง, บริบทและประวัติอยู่ในกรอบข้อมูล (กัน prompt injection), ต่อ Hermes ผ่านชื่อ container บนเครือข่ายภายในได้เมื่อเปิดใช้ | `hermes-worker/src/{worker,prompt,config}.ts` |
| แก้ Idempotency (`hermes-agent` 1.2.1): รวมเฉพาะคำขอที่ยังเปิดอยู่; เสนอซ้ำกี่ครั้งก็ได้; เสนอพร้อมกันได้คำขอเดียว; explicit key เหมือนเดิม | `supabase/functions/hermes-agent/index.ts` |

แสดงปุ่มเมื่อ: โหมดตัวอย่าง **หรือ** (0038+0040 ติดตั้งแล้ว และ `web_jobs_enabled` และมี worker ที่ผูกกับครูคนนั้น) — ก่อนติดตั้ง หน้าเว็บเหมือนเดิมทุกประการ

## 3. ผลทดสอบ (ในเครื่อง, ข้อมูลสมมติ, ไม่เรียกโมเดล)

| ชุด | ผล |
|---|---|
| `assistant-it.mjs` — เว็บจริงใน Chromium → gateway → คิว → worker → runtime จำลอง → hermes-agent → อนุมัติ → DB | **48/48** |
| `agent-it.mjs` (รวม idempotency 6 ข้อ) | 42/42 ทั้ง HS256, ES256 |
| gateway `it.mjs` / bridge / `ui-it.mjs` | 71/71 · 23/23 (สองโหมด) · 9/9 |
| migration verifier: 0040 apply → rollback (ฟังก์ชันกลับเป็นของ 0038 ตรงทุกตัวอักษร) → apply → ครั้งที่สองถูกปฏิเสธ + 18 SQL assertions | ผ่านทั้งสองรูปแบบฐานข้อมูล |
| unit tests เว็บ / worker · tsc · build | 3604 ผ่าน / 59 ผ่าน · ผ่าน · ผ่าน |

`assistant-it` ครอบคลุม: ปุ่มบน 11 หน้า · สนทนา · บริบท ("ห้องเรียนนี้") · เปลี่ยนหน้าแล้วแผงยังอยู่ · ปฏิทิน/งาน/โน้ต/Kanban (เสนอ → การ์ด → อนุมัติ/ปฏิเสธ → DB → หน้ารีเฟรชเอง) · stale · หมดอายุ · อนุมัติซ้ำ · ยกเลิก · งานล้มเหลว + ลองใหม่ · gateway ล่ม · worker ออฟไลน์แล้วกลับมา · ลากออกนอกจอ · คีย์บอร์ด · iPhone 13 / Android / 320×480 / หมุนจอ · ครูอื่น / นักเรียน / ไม่มี session / token ของ runtime · id ของครูอื่นในบริบทอ่านไม่ได้ · token `cna_` เดิมยังอ่านได้และเครื่องมือยังครบ 22

**ที่การทดสอบนี้ไม่ได้พิสูจน์:** `fake-hermes.mjs` แทน "Hermes + Gemini" ด้วยรูปแบบคำตายตัว — ความเข้าใจภาษาไทย การแยกหลายนัดหมาย การตีความวันเวลาโดยโมเดลจริง และรูปแบบ API จริงของ Hermes v0.23.0 **ยังไม่ได้ทดสอบ** · การทดสอบ browser (`assistant-it`, `ui-it`) รันในเครื่อง ไม่อยู่ใน CI

## 4. Release Gates — ต้องผ่านก่อนเปิดใช้จริง

| # | Gate | สถานะ |
|---|---|---|
| G1 | 6B: Stale Revision บน Production (ทดสอบซ้ำตามลำดับ: เสนอ → ดูคำขอ → โหลดหน้าใหม่ → แก้เอง → โหลดใหม่ยืนยัน → อนุมัติ ต้องได้ `stale_revision`) | **ยังไม่มีหลักฐาน** |
| G2 | 6B: Expiration บน Production | **ยังไม่มีหลักฐาน** |
| G3 | Secret `HERMES_AGENT_DISABLED_TOOLS` กลับเป็น 11 ตัว และ include list ของ `classn` ใน `/opt/data/config.yaml` กลับเป็น 11 ตัวอ่าน | เจ้าของยืนยัน Secret แล้ว · include list **รอยืนยัน** (ตรวจด้วย snippet `status` และถาม Hermes "ใช้เครื่องมือ classn อะไรได้บ้าง") |
| G4 | Deploy `hermes-agent` 1.2.1 (แก้ idempotency) | ต้องอนุมัติ |
| G5 | ผลจริงของ `hermes_vps_readiness.py` บน VPS: พอร์ต/endpoint ของ API, การยืนยันตัวตน, streaming, session, เครือข่าย Docker, ขีดจำกัด CPU/RAM | **รอเจ้าของรัน** (ข้อ 5) — จนกว่าจะมีผล adapter `api` ถือว่า**ยังไม่ยืนยันกับ runtime จริง** |
| G6 | Migration 0038 → 0039 → 0040 พร้อม precheck ใหม่ในวันติดตั้ง | ต้องอนุมัติ |
| G7 | ทดสอบจริงกับ Gemini (เรียกโมเดลจริง) | ต้องอนุมัติ |
| G8 | เปิดเครื่องมือเขียนทีละตัว (ลำดับแนะนำ: `create_calendar_event` → `create_personal_task` → `create_note` → `update_task_status` → `move_kanban_card`) — แต่ละตัวต้องแก้ทั้ง Secret และ include list | ต้องอนุมัติทีละตัว · **เครื่องมือเขียนคะแนน/เช็กชื่อ/สถานะงานนักเรียนไม่อยู่ในรอบนี้** |

ห้ามรายงานว่า 6B ผ่าน Production Acceptance ครบจนกว่า G1–G3 มีหลักฐาน

## 5. สิ่งที่เจ้าของต้องทำ (เรียงลำดับ; แต่ละขั้นต้องอนุมัติแยก)

**ขั้น 0 — อ่านอย่างเดียว ทำได้เลย (G5):** ที่ Hostinger Terminal (ไม่คัดลอกอะไรเข้า container, ไม่เขียนอะไร)

```bash
docker ps --format '{{.Names}}  {{.Networks}}  {{.Ports}}'
```
```bash
curl -fsSL https://raw.githubusercontent.com/pakananmodx7-max/deskboardname/feature/universal-smart-documents/supabase/diagnostics/hermes_vps_readiness.py -o /tmp/hermes_vps_readiness.py
```
```bash
docker exec -i <ชื่อ container ของ Hermes> python3 - < /tmp/hermes_vps_readiness.py
```
(ถ้า repo เป็น private ให้เปิดไฟล์ใน GitHub แล้ววางเนื้อหาเป็น `/tmp/hermes_vps_readiness.py` แทนคำสั่ง curl) · ส่งผลทั้งหมดกลับมา — สคริปต์พิมพ์เฉพาะพอร์ต ชื่อ process ชื่อ key สถานะ HTTP และขีดจำกัด ไม่พิมพ์ค่า secret

**ขั้น 1 — Deploy `hermes-agent` 1.2.1 (G4):** PowerShell ชุดเดิมของ 6B (สำรอง → ตรวจ project ref → `supabase functions deploy hermes-agent --project-ref <project-ref ของ Production> --no-verify-jwt`) จาก commit ล่าสุดของ branch · ผ่านเมื่อ `status` ตอบ `1.2.1`, ปิด 11 ตัวเท่าเดิม, Telegram อ่านได้ · ย้อนกลับ: deploy จาก `f7349d8` (1.2.0)

**ขั้น 2 — Migration (G6):** SQL Editor ตามลำดับ และหยุดทันทีถ้าขั้นใดไม่ผ่าน
1. `supabase/checks/0038_precheck.sql` → R/A ทุกแถวต้อง `t` · **จดบรรทัด B1 ของวันนี้** (ไม่ใช้ตัวเลขวันที่ 29 พ.ย.)
2. `supabase/migrations/0038_hermes_gateway.sql` → `supabase/checks/0038_postcheck.sql` (P9 ต้องเท่ากับ B1 ที่จดไว้; ทุกสวิตช์ปิด)
3. `supabase/migrations/0039_agent_atomic_bulk_writes.sql`
4. `supabase/migrations/0040_hermes_web_assistant.sql`
5. ตรวจ Telegram อ่านได้เหมือนเดิม และ `status` ของ `hermes-agent` เหมือนเดิม
- ย้อนกลับ (ลำดับกลับกัน): `checks/0040_rollback.sql` → `checks/0039_rollback.sql` → `checks/0038_rollback.sql`
- หลังขั้นนี้ยังไม่มีอะไรเปลี่ยนสำหรับผู้ใช้: `hermes_settings.enabled = false`, ไม่มี worker, ปุ่มยังไม่แสดง

**ขั้น 3 — Deploy `hermes-gateway`:** `supabase functions deploy hermes-gateway --project-ref <project-ref ของ Production> --no-verify-jwt` (ฟังก์ชันใหม่ ไม่ทับของเดิม; ไม่ deploy `teacher-agent-tools`) · ย้อนกลับ: `supabase functions delete hermes-gateway`

**ขั้น 4 — Worker บน VPS:** รายละเอียดคำสั่ง (compose, เครือข่าย, ค่า `HERMES_API_BASE_URL`) จะกำหนดหลังได้ผลขั้น 0 — หลักการที่ตายตัว: container แยก, non-root, ไม่เปิดพอร์ต, secret ของ worker แยกจาก Hermes และ Hermes อ่านไม่ได้, ไม่มี service role, งานทีละ 1 · ลงทะเบียนใน SQL Editor ด้วย hash ที่ worker พิมพ์เอง:
```sql
select public.hermes_register_worker_for('hostinger-worker', '<hash ที่ worker พิมพ์>', '<user id ของเจ้าของ>');
```
ย้อนกลับ: `select public.hermes_revoke_worker('<worker id>');` แล้วหยุด container

**ขั้น 5 — เว็บ:** ปุ่มอยู่ใน branch นี้ซึ่งยังไม่ได้ merge เข้า Production (`da0a35b`) — การ merge ต้องอนุมัติแยก · Preview ของ branch แสดงผู้ช่วยใน**โหมดตัวอย่าง** (ADR-0011 เหมือนเดิม)

**ขั้น 6 — เปิดใช้:**
```sql
update public.hermes_settings set enabled = true, web_jobs_enabled = true;
```
ปิดทันทีได้ด้วย `update public.hermes_settings set enabled = false;` (ปุ่มหาย, งานใหม่ถูกปฏิเสธ, worker หยุดรับงาน) — Telegram ไม่ได้รับผลกระทบ (ใช้ `HERMES_AGENT_ENABLED` คนละตัว)

**ขั้น 7 — ทดสอบจริงกับ Gemini (G7) แล้วเปิดเครื่องมือเขียนทีละตัว (G8)**

## 6. ข้อจำกัดที่ทราบ

- adapter `api` ของ worker ใช้รูปแบบ chat API มาตรฐาน (`/v1/models`, `/v1/chat/completions`, ไม่ stream) — ยังไม่ยืนยันกับ Hermes v0.23.0 จริง; ถ้า API จริงต่างออกไปต้องแก้เฉพาะ adapter
- คำตอบมาเป็นก้อนเดียวเมื่อเสร็จ (ไม่ stream) · การรอใช้ polling 1–2.5 วินาที
- ยกเลิกงาน: worker หยุดรอและตัดการเชื่อมต่อกับ Hermes; Hermes จะหยุดคิดจริงหรือไม่ขึ้นกับ API ของมัน (รอผลขั้น 0)
- บริบท "การ์ด Kanban/โน้ตที่เลือก" ส่งได้เมื่อหน้าเปิดรายการนั้นผ่าน URL หรือกล่องแก้ไขงาน; การเลือกแบบอื่นยังไม่ถูกส่ง
- คำแนะนำในหน้าเอกสารยังเป็นชุดทั่วไป (ยังไม่มีเครื่องมือเอกสารให้ Hermes) — รองรับภายหลังได้โดยไม่เปลี่ยนเส้นทางข้างต้น
- ตัวชี้วัด: เวลาแต่ละงาน, attempt, tool calls, model/provider/tokens ที่ runtime รายงาน และเหตุการณ์คิว เก็บใน `hermes_jobs` / `hermes_job_events` อยู่แล้ว (ไม่มีข้อความสนทนาใน log ของ worker) · CPU/RAM ของ worker ดูจาก `docker stats`

## 7. Release แรกบน krunameclass.com (อ่านอย่างเดียว เฉพาะเจ้าของ)

**ใครใช้ได้ — บังคับที่ Server** (`supabase/functions/_shared/hermes/owner-scope.ts`): "เจ้าของ" คือบัญชีที่มี worker ลงทะเบียนให้ (ทำได้ใน SQL Editor เท่านั้น)
- ส่งงานถึง Hermes: `hermes-gateway` รับเฉพาะครูที่มี worker ของตัวเอง — บัญชีอื่นได้ 403 และไม่มีงานถูกสร้าง
- เชื่อม runtime ใหม่: `hermes-agent` 1.2.2 และ gateway ปฏิเสธการแลกรหัสเชื่อมของบัญชีอื่น (ไม่มี token, ไม่มี connection) · บัญชีอื่นยังสร้าง "รหัส" ได้ผ่านฟังก์ชันเดิมของฐานข้อมูล แต่รหัสนั้นแลกไม่ได้
- เว็บ: ปุ่มลอยและการ์ดในหน้า Hermes ไม่แสดงกับบัญชีที่ไม่มี worker

**สิ่งที่ merge นำเข้า Production** (`da0a35b` → branch นี้, fast-forward):
- ทำงานทันที: ปุ่มลอย + แผงสนทนา (เฉพาะเจ้าของ), การ์ดในหน้า Hermes (เฉพาะบัญชีที่เกี่ยวข้อง), หน้าพื้นที่ทำงานโหลดใหม่หลังอนุมัติคำขอ
- อยู่หลัง flag ที่ปิด: Smart Documents ทั้งหมด (`VITE_ENABLE_SMART_DOCUMENTS` ปิดเป็นค่าเริ่มต้นใน build จริง และ build guard ไม่ยอมให้เปิดใน Production)
- ไม่ถูกแตะ: หน้าห้องเรียน คะแนน เช็กชื่อ งาน รายงาน นักเรียน — ไม่มีไฟล์ใดของส่วนเหล่านี้เปลี่ยน
- ไม่ต้องมี migration เพิ่ม: โค้ดที่ทำงานจริงใช้เฉพาะตารางที่มีอยู่แล้ว (0038–0040) · 0034–0036 (Smart Documents) จำเป็นเมื่อเปิด flag เท่านั้น

**Release Gates สำหรับการเปิดเครื่องมือเขียนในอนาคต (ไม่ใช่ของ release นี้):**
- G1 ทดสอบ Stale Revision บน Production ให้ได้ `stale_revision` (ลำดับ: เสนอ → ดูคำขอ → โหลดหน้าใหม่ → แก้เอง → โหลดใหม่ยืนยัน → อนุมัติ)
- G2 ทดสอบ Expiration บน Production
- เปิดทีละเครื่องมือ: ต้องแก้ทั้ง Secret `HERMES_AGENT_DISABLED_TOOLS` และ include list ของ `classn` ใน `/opt/data/config.yaml`
- เครื่องมือเขียนข้อมูลนักเรียน (คะแนน เช็กชื่อ สถานะงาน) ยังไม่อยู่ในแผนเปิด

**ปิดผู้ช่วยทันที (ไม่ต้อง deploy):** `update public.hermes_settings set enabled = false;`
