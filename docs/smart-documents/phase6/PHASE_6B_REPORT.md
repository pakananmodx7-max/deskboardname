# Phase 6B — Secure Universal Hermes Gateway: รายงาน

วันที่ 29 พ.ย. 2569 · branch `feature/universal-smart-documents` · การตัดสินใจทางสถาปัตยกรรม: [ADR-0029](../adr/0029-secure-hermes-gateway-and-server-side-approval.md) · ขั้นตอนของเจ้าของ: [PHASE_6B_RUNBOOK.md](PHASE_6B_RUNBOOK.md)

**สถานะโดยรวม:** เขียนและทดสอบในเครื่องแล้ว **ยังไม่ติดตั้งที่ใด** — ไม่มี migration บน Production, ไม่มี Edge Function ที่ deploy, ไม่มี worker บนเครื่องจริง, ไม่เรียกโมเดล, ไม่แตะ branch Production ทุกอย่างส่งมอบในสถานะ**ปิด** (kill switch ปิด เครื่องมือเขียนปิด)

สิ่งที่**ยังไม่ได้พิสูจน์**ระบุไว้ในข้อ 11 — โดยเฉพาะ: Edge Function ไม่เคยถูกรันจริง (ที่นี่ไม่มี Deno/Supabase) และยังเชื่อมกับ Hermes Runtime จริงไม่ได้

---

## 1. ผลวิเคราะห์ SQL Inventory

### 1.1 `phase6_schema_inventory.sql` (22 ตาราง, 12 ฟังก์ชัน, 4 trigger, 3 bucket)

| หัวข้อ | ผล |
|---|---|
| ตารางที่ Phase 6 ใช้ | มีครบ 22 ตาราง คอลัมน์ตรงกับ migration ใน repo **ยกเว้น 1 จุด** |
| Drift ที่พบ | `students.avatar_path` ไม่มีใน Production — มาจาก migration 0012 ซึ่งทราบอยู่แล้วว่าไม่ได้ติดตั้ง (ไม่กระทบ Phase 6: ไม่มีเครื่องมือใดอ่านคอลัมน์นี้) |
| RLS | เปิดทุกตาราง policy ตรงกับ repo; `smart_doc_settings` ไม่มี policy (ตั้งใจ — อ่านผ่านฟังก์ชัน) |
| ฟังก์ชัน/trigger ของคะแนน | ครบ: `notify_on_submission_change` (INSERT/UPDATE บน `assignment_submissions`), `notify_on_assignment_published`, `check_submission_score_within_max`, `set_sgs_score_cell`, `recalculate_sgs_score_column`, `save_attendance_session` ฯลฯ → ยืนยันว่า**การเขียนคะแนนแจ้งนักเรียนทันที** จึงต้องเก็บคะแนนที่เสนอแยกไว้จนอนุมัติ |
| Storage | 3 bucket ไม่ public (assignment-files 10 MB, lesson-files 20 MB, submission-files 25 MB) |
| Realtime | เฉพาะ `notifications` |
| ตารางที่ repo ไม่รู้จัก | `agent_*` สี่ตารางเท่านั้น |
| Extension | ไม่มี `pg_cron` / `pg_net` (มีเพียง `supabase_vault`) → ไม่มีงานตั้งเวลาระดับฐานข้อมูล |

**Migration 0036 ติดตั้งแล้วหรือไม่ — ตอบจากรายงานนี้ไม่ได้** รายงานแสดงเฉพาะตารางที่ Phase 6 ใช้ และตารางของ 0036 (`smart_doc_template_verifications`) อยู่ในรายชื่อ "ตารางที่รู้จัก" จึงไม่ปรากฏไม่ว่าจะมีหรือไม่ ข้อมูลล่าสุดที่มี (28 พ.ย.) คือ "เตรียมไว้ ยังไม่ติดตั้ง" → `supabase/diagnostics/phase6b_followup.sql` แถว **M0036** ตอบได้ในคำสั่งเดียว

### 1.2 `agent_tables_inventory.sql` (138 แถว)

ตาราง `agent_*` เป็นระบบที่ออกแบบครบ ไม่ใช่ตารางทดลอง:

| ตาราง | หน้าที่ (อ่านจากคอลัมน์และฟังก์ชัน) |
|---|---|
| `agent_link_codes` | รหัสเชื่อมแบบ `CN-XXXXX-XXXXX` อายุ 10 นาที ผูกกับ Telegram user id, เก็บเป็น hash, ลองผิดได้ 5 ครั้ง |
| `agent_connections` | การเชื่อมต่อของครู 1 คน ↔ Telegram 1 บัญชี: `token_hash`, อายุ 180 วัน, heartbeat, `bridge_version`, เพิกถอนได้ (ประมาณ 1 แถว) |
| `agent_action_requests` | **คำขอรออนุมัติ**: `args` (ตรึงด้วย trigger), `args_hash`, `summary`, `preview`, `idempotency_key`, `expires_at`, สถานะ pending → executing → succeeded/failed/rejected/expired |
| `agent_activity_log` | บันทึกเหตุการณ์ read/propose/approve/reject/execute/link/revoke/heartbeat/denied/rate_limited |

- RLS: ครูอ่านได้เฉพาะแถวของตน; **ไม่มี policy เขียน** — เขียนได้ผ่านฟังก์ชัน SECURITY DEFINER 11 ตัวเท่านั้น (`agent_authenticate`, `agent_create_request`, `agent_begin_execution`, `agent_finish_execution`, `agent_reject_request`, `agent_revoke_connection` ฯลฯ)
- สิทธิ์ตาราง: `authenticated` SELECT, `service_role` ทั้งหมด, `anon` ไม่มี
- **ไม่มี branch ใดใน repo (ตรวจครบ 6 branch) ที่สร้างหรือเรียกตาราง/ฟังก์ชันเหล่านี้** — ระบบนี้ถูกสร้างบน Production จากนอก repo และ Edge Function ใน repo ใช้อีกวิธีหนึ่ง (session ของครู)
- สิ่งที่รายงานไม่ได้บอก (3 ข้อ): `args_hash` เป็น generated column หรือไม่ · `agent_activity_log.id` เป็น identity หรือไม่ · ใครมีสิทธิ์ EXECUTE ฟังก์ชัน → อนุมานไว้ใน baseline และถามซ้ำใน `phase6b_followup.sql` (X1–X3)
- จำนวนแถวโดยประมาณ (`-1` = ยังไม่เคยถูก analyze) บ่งว่าตารางคำขอและ log **แทบไม่มีการใช้งาน** — เป็นข้ออนุมาน ไม่ใช่ข้อเท็จจริง; `phase6b_followup.sql` หมวด U ให้จำนวนจริงและเวลาล่าสุด (ไม่อ่านเนื้อหาแถว)

### 1.3 Baseline (migration 0037)

`supabase/migrations/0037_agent_tables_baseline.sql` **สร้างด้วยสคริปต์จากผลรายงานของเจ้าของโดยตรง** (ไม่พิมพ์ซ้ำด้วยมือ) ตัวฟังก์ชันทั้ง 13 ตัวคือข้อความที่ Production ส่งมา ต่างเพียง line ending

- รัน `agent_tables_inventory.sql` กับฐานข้อมูลในเครื่องหลังติดตั้ง baseline แล้วเทียบกับผลของ Production: **ตรงกัน 137 จาก 137 แถว** (ตาราง คอลัมน์ constraint policy ฟังก์ชัน trigger index สิทธิ์) — ตรวจซ้ำทุกครั้งใน CI ด้วย `scripts/compare-agent-inventory.py`
- **บน Production ไม่ต้องรัน** — ถ้ารัน guard จะหยุดด้วย exception และไม่เปลี่ยนอะไร (ทดสอบแล้วในสถานการณ์ prod)

---

## 2. สาเหตุที่ Runtime พบเพียง 5 Tools

**ข้อเท็จจริงที่ตรวจได้จาก repo**

1. เครื่องมือ 5 ตัวที่ runtime พบ (`list_classrooms`, `list_assignments`, `get_missing_submissions`, `get_classroom_summary`, `get_student_summary`) คือ **5 ตัวแรก ตามลำดับเดียวกัน** ใน `mcp-bridge/src/tool-schemas.ts` ซึ่งมีคอมเมนต์กำกับว่า "READ TOOLS — unchanged from the initial bridge"
2. bridge ใน repo **ไม่มี feature flag หรือ environment variable ใดที่ซ่อนเครื่องมือ** — `createServer` ลงทะเบียนทุกรายการใน `toolSchemas` แบบไม่มีเงื่อนไข และ `config.ts` อ่านเพียง URL, anon key และ credential ของครู ดังนั้น build ปัจจุบันของ repo จะให้ **12** เสมอ ไม่มีทางให้ 5
3. สิทธิ์ของบัญชีไม่มีผลต่อจำนวนเครื่องมือที่ค้นพบ — รายการเครื่องมือเป็นค่าคงที่ของ bridge สิทธิ์ (RLS) มีผลตอนเรียกเท่านั้น
4. Edge Function ก็ไม่มีผลต่อรายการ — bridge ไม่ได้ถามรายการจากเซิร์ฟเวอร์
5. ประวัติ git ของ bridge ถูก squash เหลือ commit เดียว จึงยืนยันรุ่น 5 เครื่องมือจากประวัติไม่ได้

**ข้อสรุป:** จำนวน 5 เกิดได้จากสามทางเท่านั้น และ**ยังยืนยันไม่ได้ว่าทางใด**เพราะต้องดูบนเครื่อง Windows

| สมมติฐาน | น้ำหนัก | วิธียืนยัน (อ่านอย่างเดียว) |
|---|---|---|
| ก. เครื่องรัน **build เก่าของ bridge** (รุ่นแรกที่มีเครื่องมืออ่าน 5 ตัว) — โฟลเดอร์ `dist/` ไม่เคย build ใหม่หลังเพิ่มเครื่องมือ | มากที่สุด: ตรงกับข้อ 1 ทุกประการ | ดู log ตอนเริ่มของ bridge บรรทัด `registered N tools: …` · ค้นคำ `set_assignment_scores_bulk` ใน `dist/tool-schemas.js` |
| ข. Hermes กรองเครื่องมือของ MCP server นี้ในค่าตั้งของตัวเอง | เป็นไปได้ | ดู `mcp_servers.teacher-agent-tools` ใน `config.yaml` ว่ามีรายการ include/exclude หรือไม่ |
| ค. เครื่องรัน **โปรแกรม bridge คนละตัว** กับใน repo (เช่น ตัวที่ใช้ระบบ token ของ `agent_*`) | เป็นไปได้: ระบบ `agent_*` มีอยู่จริงแต่ไม่มีโค้ดใน repo | ดู `command`/`args` ของ MCP server ว่าชี้ไปโฟลเดอร์ใด และ `package.json` ของโฟลเดอร์นั้น |

รายการตรวจทั้งหมด (รุ่น, flag, environment variable เฉพาะ**ชื่อ**, การลงทะเบียนเครื่องมือ, bridge ในเครื่อง, สิทธิ์บัญชี) อยู่ใน [Runbook ข้อ 1](PHASE_6B_RUNBOOK.md)

**คำแนะนำ: อย่าเพิ่ง build bridge ใหม่เพื่อให้ได้ 12 เครื่องมือ** — 7 ตัวที่เพิ่มมีเครื่องมือเขียน 6 ตัว และ Edge Function ที่ deploy อยู่ตอนนี้ (ก่อน 6B) จะเขียนทันทีเมื่อถูกเรียก ลำดับที่ปลอดภัยคือ: ติดตั้ง 0038 → deploy ฟังก์ชันของ 6B → ตรวจการอนุมัติบน staging → แล้วจึงอัปเดต bridge

---

## 3. Architecture Decision

[ADR-0029](../adr/0029-secure-hermes-gateway-and-server-side-approval.md) สรุปสั้น:

- **ต่อยอดตาราง `agent_*` เดิม** สำหรับคำขอรออนุมัติและ audit log — ไม่สร้างซ้ำ และไม่แก้ฟังก์ชัน `agent_*` เดิม
- **สามช่องทาง** (`web` / `bridge` / `job`) ตัดสินที่เซิร์ฟเวอร์: ครูที่หน้าเว็บเขียนได้ตามเดิม, agent ทุกช่องทาง**เขียนไม่ได้ ได้แต่เสนอ**
- **คิว Supabase + worker** (D1): worker ออก HTTPS ขาออกหา Edge Function เท่านั้น ไม่เปิดพอร์ต Hermes ไม่ถือ service role ไม่เข้าฐานข้อมูล
- **ตัวตนของงาน** = JWT อายุ 1 นาทีของผู้ใช้เจ้าของงาน มี claim `agent` → RLS ทำงานตามปกติ + ฐานข้อมูลทำให้เป็นแบบอ่านอย่างเดียว
- **Runtime เดียว แยกผู้ใช้** (D7): ทีละหนึ่งงาน, tool token ต่องาน, worker ไม่รู้ user id
- **ไม่ผูกกับโมเดล**: adapter ไม่มีชื่อโมเดลใด รายงานตามที่ runtime บอก
- **ไม่มี agent runtime ใหม่, ไม่มี LLM backend ใหม่, ไม่มี cron, ไม่มี extension ใหม่, ไม่มี D1/R2**

---

## 4. Migration ที่จำเป็น

| ไฟล์ | ทำอะไร | Production |
|---|---|---|
| `0037_agent_tables_baseline.sql` | baseline ของ `agent_*` สำหรับฐานข้อมูลใหม่/staging/ในเครื่อง | **ไม่ต้องรัน** (guard ปฏิเสธ) |
| `0038_hermes_gateway.sql` | 6 ตาราง `hermes_*`, 23 ฟังก์ชัน, 4 คอลัมน์ + 1 trigger บน `agent_action_requests`, statement trigger บน 7 ตาราง | **เตรียมไว้ ยังไม่รัน** — รอเจ้าของอนุมัติ |
| `checks/0038_precheck.sql` · `0038_postcheck.sql` · `0038_rollback.sql` · `0037_rollback.sql` | ตรวจก่อน/หลัง และย้อนกลับ | — |
| `diagnostics/phase6b_followup.sql` | อ่านอย่างเดียว: migration ใดติดตั้งแล้ว (รวม 0036), รายละเอียด `agent_*` ที่ยังไม่รู้, การใช้งานจริง | รันได้เลย (ไม่แก้อะไร) |

`scripts/verify-migrations-local.sh` (CI) ทำครบทั้งสองสถานการณ์ — ฐานใหม่ และรูปแบบ Production: precheck → ติดตั้ง → postcheck (จำนวนแถวเดิมไม่เปลี่ยน, สวิตช์ปิด) → rollback (รายการ `agent_*` กลับมาตรงกับ Production 137/137) → ติดตั้งซ้ำ → รันครั้งที่สองถูกปฏิเสธ

สิ่งที่ 0038 เปลี่ยนในของเดิมมีเพียง: คอลัมน์ใหม่ 4 คอลัมน์บน `agent_action_requests` (แถวเดิมเป็น `legacy`) และ statement trigger บน 7 ตารางที่ทำงานเฉพาะกับ session แบบ agent

---

## 5. Secure Gateway Implementation

| ข้อกำหนด | ที่ทำ | ทดสอบ |
|---|---|---|
| Job Queue | `hermes_jobs` + `hermes_submit_job` / `hermes_claim_job` (`for update skip locked`) | SQL |
| User Authentication | สร้างงานผ่าน `hermes-gateway` ด้วย session ของครูจากหน้าเว็บ; บัญชีนักเรียนถูกปฏิเสธ | SQL + แกนกลาง |
| Context Awareness | บริบทของหน้า (pointer ≤ 8 KB จาก `buildAssistantContext` ของ 6A) เก็บกับงาน; worker ห่อเป็น**ข้อมูล** ไม่ใช่คำสั่ง | worker |
| Scoped Tool Permissions | เครื่องมือต่อชนิดงานกำหนดที่เซิร์ฟเวอร์; เครื่องมือที่ปิดถูกตัดออก; ทุกการเรียกตรวจกับรายการของงาน | SQL + แกนกลาง + ครบวงจร |
| Worker Authentication | ความลับ 256 บิตสร้างบนเครื่อง worker; ฐานข้อมูลเก็บ SHA-256; เพิกถอนได้ | SQL + worker |
| Worker Heartbeat | `hermes_worker_heartbeat` → `hermes_status()` ให้หน้าเว็บรู้ว่า worker ออนไลน์จริง | SQL |
| Job Lease | lease 60 วินาที ต่ออายุทุก ⅓; หมด → กลับคิวหรือ `worker_lost` | SQL + worker |
| Cancellation | `hermes_cancel_job`: คิว = ยกเลิกทันที, กำลังรัน = worker หยุดที่การต่ออายุถัดไป, tool token ใช้ไม่ได้ทันที, ถอนคำขอที่ยังไม่ตัดสิน | SQL + worker |
| Timeout | deadline 180 วินาทีต่อครั้ง → `timeout` | SQL + worker |
| Retry | ข้อผิดพลาดที่ลองใหม่ได้ → กลับคิวพร้อมหน่วงเวลา ไม่เกิน `max_attempts` (2) | SQL + worker |
| Idempotency | งาน: `(user_id, idempotency_key)`; คำขอ: กุญแจจาก ผู้ใช้+ช่องทาง+เครื่องมือ+อาร์กิวเมนต์ → คำขอซ้ำได้แถวเดิม | SQL + แกนกลาง |
| Result Delivery | ผลเก็บใน `hermes_jobs.result` (ครูอ่านของตนเองผ่าน RLS); รับครั้งเดียว | SQL + ครบวงจร |
| Usage Tracking | model / provider / tokens / duration / จำนวน tool call ต่อผลงาน **ตามที่ runtime รายงาน**; จำกัดงานต่อชั่วโมงต่อผู้ใช้ | SQL + worker |
| Audit Log | `agent_activity_log` (เครื่องมือ/คำขอ) + `hermes_job_events` (วงจรงาน) — append-only | SQL |
| Kill Switch | `hermes_settings.enabled` + `web_jobs_enabled` + `hermes_tools.enabled` รายเครื่องมือ; ปิดทั้งหมดเป็นค่าเริ่มต้น | SQL + worker |

Edge Function: `supabase/functions/hermes-gateway/index.ts` (ใหม่) และ `supabase/functions/teacher-agent-tools/index.ts` (แก้ให้ผ่านตัวบังคับอนุมัติ) — ทั้งสองบาง ตรรกะอยู่ใน `supabase/functions/_shared/hermes/` ซึ่งไม่ขึ้นกับ Deno จึงทดสอบได้ด้วย Vitest

ฝั่งเว็บ (ขั้นต่ำ): `src/services/hermes-gateway-client.ts` และแผง "คำขอที่รออนุมัติ" ในหน้า Hermes — แสดงเฉพาะเมื่อ gateway ติดตั้งแล้ว หน้าเดิมไม่เปลี่ยนเมื่อยังไม่ติดตั้ง ผู้ช่วยลอยยังไม่ได้ทำ (6C)

---

## 6. Server-side Approval Enforcement

**ช่องโหว่เดิม:** เครื่องมือเขียน 6 ตัวเขียนข้อมูลจริงทันทีเมื่อถูกเรียก การยืนยันเป็นเพียง MCP annotation ที่หวังให้โมเดลถามผู้ใช้เอง

**หลัง 6B:** บนช่องทางของ agent handler ของเครื่องมือเขียน**ไม่ถูกเรียกเลย** — มี test ที่เรียกเครื่องมือเขียนทั้ง 6 ตัวและยืนยันว่า handler ไม่ทำงาน รวมถึงเมื่อส่ง `confirmed: true`, `approved: true`, `force`, `skipApproval`, `channel: "web"` มาในอาร์กิวเมนต์

รายละเอียดการไหลและตารางจับคู่ข้อกำหนด (Pending Action · Preview · ผูกกับผู้ใช้ · Expiration · One-time · Revision · Audit · Rejection · Cancellation · กัน API ตรง) อยู่ใน ADR-0029 §2.2

**Telegram:** อ่านเหมือนเดิม; คำสั่งเขียนจะได้คำตอบ "ยังไม่ได้บันทึก — รอครูอนุมัติในเว็บ Class N" พร้อมรหัสคำขอ ปัจจุบัน runtime เปิดแต่เครื่องมืออ่าน จึงไม่มีความสามารถใดหาย และแผนเปลี่ยนผ่าน T0→T3 อยู่ใน ADR-0029 §6

**ข้อจำกัดที่ต้องรู้:** การแยก "หน้าเว็บ" กับ "agent" อาศัย Origin ของคำขอ ซึ่งโมเดลกำหนดไม่ได้ แต่ผู้ที่ถือรหัสผ่านของครูปลอมได้ — สำหรับระบบ ผู้นั้นคือครูอยู่แล้ว การแก้ที่ต้นเหตุคือขั้น T2 (bridge ไม่ถือรหัสผ่านครู)

---

## 7. Hermes Worker Prototype

`hermes-worker/` — แพ็กเกจ Node แยก ไม่มี dependency ตอนรัน (ไม่มี driver ฐานข้อมูล ไม่มี Supabase SDK)

- คำสั่ง: `init` (สร้างความลับ พิมพ์เฉพาะ hash และคำสั่ง SQL ลงทะเบียน) · `probe` (ตรวจว่าอะไรเชื่อมถึง — ไม่เรียกโมเดล) · `run`
- Windows ก่อน: Node ล้วน ไม่มี native module ไม่ใช้ shell; โค้ดเดียวกันรันบน Linux ARM64 ได้ (ทดสอบที่นี่บน Linux x64 — **ยังไม่ได้รันบน Windows หรือ ARM64 จริง**)
- HTTPS ขาออกเท่านั้น; ไม่เปิดพอร์ต; ปฏิเสธการเริ่มถ้า environment มี service-role key หรือ database URL; ปฏิเสธ URL ของ runtime ที่ไม่ใช่ loopback
- ทีละหนึ่งงาน; tool token ของงานอยู่บนดิสก์เฉพาะช่วงที่งานรัน (ไฟล์ handoff สิทธิ์ 0600) แล้วลบทิ้ง
- ไม่ตั้งเวลา ไม่แจ้งเตือน: ทำเฉพาะงานที่ครูสั่งจากหน้าเว็บ (มี test ตรวจซอร์ส)

รายละเอียดและวิธีทดสอบในเครื่อง: [`hermes-worker/README.md`](../../../hermes-worker/README.md)

---

## 8. Runtime Adapter

อินเทอร์เฟซเดียว (`probe`, `run`) สามตัว — `mock` (ทดสอบ), `api` (API ในเครื่องแบบ OpenAI-compatible), `cli` (command line ของ runtime) รายละเอียดใน ADR-0029 §2.6

- **ไม่มีชื่อโมเดลของผู้ให้บริการในโค้ด** — ไม่ hardcode Gemini Flash และไม่ hardcode โมเดลที่เครื่องใช้อยู่ตอนนี้; adapter `api` ถามชื่อ agent จาก runtime เอง และส่งกลับ model/tokens ตามที่ runtime รายงาน; adapter `cli` ไม่มีข้อมูลการใช้ จึง**ไม่แต่งขึ้น**
- `api` และ `cli` **ยังไม่ได้ทดสอบกับ Hermes จริง**: พอร์ต 8642 บนเครื่องเจ้าของปิดอยู่ และคำสั่ง CLI ที่ถูกต้องต้องยืนยันจาก `--help` ของ runtime — ทั้งสองทดสอบกับตัวจำลองเท่านั้น

---

## 9. Test Results

ทดสอบเฉพาะส่วนที่เพิ่มและส่วนที่เกี่ยวข้อง ใช้ข้อมูลจำลองทั้งหมด **ไม่เรียกโมเดล**

| ชุด | ผล | ครอบคลุม |
|---|---|---|
| SQL — `supabase/tests/0038_hermes_gateway.sql` บน PostgreSQL 16 จริง | **123 ข้อผ่าน** ทั้งฐานใหม่และรูปแบบ Production | ทุกหัวข้อด้านล่าง |
| Migration replay — `scripts/verify-migrations-local.sh` | ผ่านทั้งสองสถานการณ์ | precheck/postcheck/rollback ของ 0038, baseline 0037 เทียบ Production 137/137, 0034–0036 เดิมยังผ่าน (60 + 47 + 17 ข้อ) |
| แกนกลางของ gateway — `src/features/hermes/gateway/gateway-core.test.ts` | **52 ข้อผ่าน** | policy, แผนก่อนเขียน, ตัวบังคับอนุมัติ, ตัวดำเนินการ, ตรวจซอร์สของ Edge Function |
| ฝั่งเว็บ — `hermes-gateway-client.test.ts`, registry, guard ของ Edge Function เดิม | 5 + 13 + 80 ข้อผ่าน | |
| Worker — `hermes-worker/tests` | **52 ข้อผ่าน** | config, client, adapter, วงรอบงาน, ตรวจซอร์ส |
| ครบวงจรในเครื่อง — `hermes-worker/scripts/local-e2e.mjs` | **9 ข้อผ่าน** | worker จริง (dist) ↔ SQL จริงของ 0038 ผ่านตัวแทน gateway บน loopback |
| Regression ของ MCP เดิม — `mcp-bridge` (ไม่ได้แก้ซอร์ส) | **121 ข้อผ่าน** + typecheck + build จากการติดตั้งใหม่ทั้งหมด | เพิ่ม `@types/node` ใน devDependencies เท่านั้น: เดิม `npm run typecheck` / `npm run build` ของ bridge จบด้วยข้อผิดพลาดเมื่อติดตั้งใหม่โดยไม่มี node_modules ของโฟลเดอร์แม่ (พบจาก CI ของรอบนี้) — ไม่มีผลต่อโค้ดที่รัน |
| แผงอนุมัติในเบราว์เซอร์ (Chromium, ข้อมูลจำลอง, ไม่มี gateway จริง) | ผ่าน | จอคอมพิวเตอร์และ iPhone 13: แสดงก่อน/หลัง · อนุมัติ · ปฏิเสธ · ข้อความเมื่อข้อมูลเปลี่ยน · ปุ่มอนุมัติถูกปิดเมื่อระบบปิด · ไม่แสดงเมื่อ gateway ยังไม่ติดตั้ง · ไม่มีการเลื่อนแนวนอน |
| ทั้ง repo หลังแก้ (รันครั้งเดียว) | 3,583 ผ่าน · 58 ข้าม | lint และ `tsc -b` ผ่าน |

| หัวข้อที่ขอ | ตัวอย่างสิ่งที่ทดสอบ |
|---|---|
| Authorization | บัญชีนักเรียน/anon ทำอะไรไม่ได้; ฟังก์ชัน server-only เรียกจาก session ผู้ใช้ไม่ได้ (42501) |
| RLS | ครูเห็นเฉพาะคำขอ งาน เหตุการณ์ และประวัติคะแนนของตน; อ่าน hash ของ tool token ไม่ได้ |
| Cross-user Isolation | ครู ข มองไม่เห็น/อนุมัติ/ปฏิเสธ/ยกเลิกของครู ก ไม่ได้; tool token ของงานครู ข ชี้ไปครู ข เท่านั้น; โควตาแยกรายผู้ใช้ |
| Approval Bypass | session แบบ agent อนุมัติไม่ได้; session ที่เสนออนุมัติเองไม่ได้; ธงใน body ไม่มีผล |
| Direct API Calls | propose/finish/submit/claim/tool-context/reap เรียกตรงไม่ได้; เขียนตารางคำขอ/งาน/สวิตช์ตรงไม่ได้ |
| Duplicate Execution | อนุมัติซ้ำ = `not_pending`; รายงานผลซ้ำถูกปฏิเสธ; worker ตัวที่สอง claim งานเดียวกันไม่ได้; ผลที่มาช้าถูกปฏิเสธ |
| Expired Approval | คำขอหมดอายุอนุมัติไม่ได้และถูกทำเครื่องหมาย `expired` |
| Worker Authentication | token ไม่รู้จัก/ถูกเพิกถอน = `unauthorized`; worker token ใช้แทน tool token ไม่ได้ |
| Stale Revision | คะแนน/เวลาแก้ไข/คะแนนเต็มเปลี่ยนหลังเสนอ → ไม่เขียน ปิดเป็น `stale_revision` |
| Cancellation | คิว/กำลังรัน/ผลมาหลังยกเลิก/ถอนคำขอของงาน |
| Score Protection | การเสนอไม่เขียน `assignment_submissions` และไม่สร้าง notification; session แบบ agent เขียน 7 ตารางไม่ได้ทั้งทางตารางและ RPC; session ปกติของครูยังเขียนได้ตามเดิม |
| Regression ของ MCP เดิม | test เดิมของ bridge ผ่านทั้งหมด; ฟังก์ชัน `agent_*` เดิมยังทำงานกับคำขอ `legacy` |

**ที่ไม่ได้ทดสอบ:** การรัน Edge Function จริง (Deno/PostgREST/GoTrue), การรันบน Windows/ARM64, adapter กับ Hermes จริง, แผงอนุมัติกับ gateway จริง (ทดสอบแล้วเฉพาะกับข้อมูลจำลอง)

---

## 10. Commit SHA

ดูในข้อความรายงานของรอบนี้ (commit เดียวบน `feature/universal-smart-documents` ต่อจาก `63e7e8d`) — branch Production ไม่ถูกแตะ

---

## 11. Remaining Blockers

| # | เรื่อง | ทำไมยังปิดไม่ได้ | ใครปลดล็อก |
|---|---|---|---|
| B1 | **ที่มาของระบบ `agent_*` และโค้ดที่ deploy อยู่จริง** | ไม่มีใน repo; การ deploy `teacher-agent-tools` จาก branch นี้จะ**เขียนทับ**ของที่ deploy อยู่ ซึ่งยังไม่รู้ว่าตรงกับ repo หรือไม่ | เจ้าของ: `supabase functions list` + ดาวน์โหลดซอร์สที่ deploy (Runbook ข้อ 1.3) |
| B2 | **สาเหตุของ 5 เครื่องมือ** และรุ่นของ bridge บนเครื่อง | ต้องดูบนเครื่อง Windows | เจ้าของ (Runbook ข้อ 1.1–1.2) |
| B3 | **งานจากเว็บยังเรียกเครื่องมือผ่าน Hermes จริงไม่ได้** | ฝั่ง bridge ที่รับตัวตนของงาน ("job mode") ยังไม่สร้าง: ต้องรู้ว่า Hermes เลือก MCP server ต่อ session/profile อย่างไร และ API ในเครื่อง (8642) ปิดอยู่ | เจ้าของตรวจ (Runbook ข้อ 1.4) → งานของ 6C |
| B4 | **วิธีลงนาม JWT ของโปรเจกต์** | session แบบ agent ใช้ HS256 + JWT secret; ถ้าโปรเจกต์ใช้เฉพาะ key แบบอสมมาตรต้องเปลี่ยนวิธี | เจ้าของดูใน Dashboard (Runbook ข้อ 2.2) |
| B5 | **Edge Function ยังไม่เคยรัน** | ไม่มี Deno/Supabase ในสภาพแวดล้อมนี้ | รันบน staging หรือ `supabase functions serve` |
| B6 | ค่า `ALLOWED_ORIGIN` ของ Production | ถ้าไม่ครอบคลุมทุกโดเมนที่ใช้เปิดเว็บ การให้คะแนนแบบกลุ่มจากโดเมนนั้นจะกลายเป็นคำขอหลัง deploy | เจ้าของตรวจค่า (ไม่ต้องเปลี่ยน) |
| B7 | 0036 ติดตั้งหรือยัง; รายละเอียด `agent_*` 3 ข้อ; การใช้งานจริงของ `agent_*` | รายงานเดิมไม่ครอบคลุม | รัน `phase6b_followup.sql` |
| B8 | โมเดลที่ใช้จริง | เครื่องนี้ใช้โมเดลเริ่มต้นฟรี ไม่ใช่ Gemini Flash ตามที่เคยตั้ง; ยังไม่ยืนยันว่าเป็น profile เดียวกัน | เจ้าของตัดสิน — gateway ไม่ขึ้นกับคำตอบนี้ แต่คุณภาพการเรียกเครื่องมือและนโยบายข้อมูล (D3) ขึ้น |

ไม่มีข้อใดถูกสมมติคำตอบไว้ในโค้ด: ทุกจุดที่ขึ้นกับคำตอบจะ**ปฏิเสธแบบปิด** (fail closed) เมื่อยังไม่มีคำตอบ

---

## 12. ขั้นตอนที่เจ้าของต้องดำเนินการ

เรียงตามลำดับใน [PHASE_6B_RUNBOOK.md](PHASE_6B_RUNBOOK.md):

1. **ตรวจบนเครื่อง Hermes (อ่านอย่างเดียว)** — รุ่น bridge, log การลงทะเบียนเครื่องมือ, ค่าตั้ง MCP ใน `config.yaml`, วิธีที่ Hermes เลือก MCP server ต่อ session
2. **รัน `supabase/diagnostics/phase6b_followup.sql`** บน Production แล้วส่งผลกลับ
3. **แจ้งรายการ Edge Function ที่ deploy อยู่** และที่มาของระบบ `agent_*`
4. **ตรวจโค้ดและเอกสารของรอบนี้** แล้วตัดสิน:
   - อนุมัติให้ทดสอบบน **staging** (migration 0037+0038 และฟังก์ชันสองตัว) หรือไม่ — ยังไม่มีสิ่งใดขอให้รันบน Production
   - ยืนยันวิธีอนุมัติทาง Telegram: "ไปอนุมัติในเว็บ" (ที่ทำไว้) เพียงพอหรือไม่
   - โมเดลที่จะใช้กับงานจากเว็บ และข้อมูลที่ยอมให้ถึงผู้ให้บริการโมเดลนั้น (D3)
5. **ยังไม่ต้องทำ:** ติดตั้ง worker, เปิดสวิตช์ใด ๆ, อัปเดต bridge หรือ Hermes

Phase 6C (ผู้ช่วยลอย) จะไม่เริ่มจนกว่า Gateway และการอนุมัติจะผ่านการตรวจของเจ้าของ
