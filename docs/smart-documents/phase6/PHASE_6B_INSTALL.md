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
| 4 | Revision conflict | **พบช่องโหว่ — แก้แล้วใน repo (ยังไม่ deploy)** ข้อ 3 · รอบตรวจก่อน deploy พบช่องว่าง TOCTOU ระหว่างการตรวจกับการเขียน — ปิดแล้วในรุ่น 1.2.0 (ข้อ 3 ข้อ 5) |
| 5 | Idempotency | ผ่าน และ**แก้ข้อบกพร่องหนึ่งจุด** (ข้อ 3) — คีย์เริ่มต้นมีหน้าต่าง 10 นาที (แก้ข้อความรอบก่อนที่บอกว่าถาวร) |
| 6 | 0038 กับระบบเดิม | เข้ากันได้ (SQL test) — และ 0038 ย้ายไป 6C |
| 7 | token เดิมกับ `classn-proposals` | ไม่เข้ากัน (`cna_…` vs hex) — ไม่ใช้ `classn-proposals` |

## 3. สิ่งที่แก้ใน `hermes-agent` (รุ่น 1.2.0 — ยังไม่ deploy)

1. **Revision guard:** ตอนเสนอ อ่านสถานะปัจจุบันของทุกแถวที่จะถูกเปลี่ยน (คะแนน/สถานะ/`updated_at`/คะแนนเต็ม, บันทึกการเข้าเรียนของคาบนั้น, สถานะงานใน Kanban) แล้วเก็บลายนิ้วมือไว้ใน `preview._guard` · ตอนอนุมัติ อ่านใหม่ด้วย session ของครูผู้อนุมัติ — **ไม่ตรง = ไม่เขียน** ปิดคำขอเป็น `stale_revision` · คำขอแบบเก่าที่ไม่มี guard ถูกปฏิเสธ (ปัจจุบันมี 0 รายการ) · การสร้างใหม่ (งาน โน้ต ปฏิทิน) ไม่มีอะไรให้ทับจึงไม่มี guard
2. **ครูเห็นค่าเดิม:** preview ของคะแนน/สถานะ/การเข้าเรียนมี `scoreBefore` / `statusBefore` — AI ไม่ได้รับค่าเหล่านี้
3. **เสนอซ้ำหลังถูกตัดสิน:** คีย์ซ้ำจะรวมกับคำขอที่ยัง **pending** เท่านั้น — เดิมหลังคำขอ stale/ปฏิเสธ การเสนอเดิมภายใน 10 นาทีจะได้คำขอที่ปิดแล้วคืนมา
4. `VERSION` = `1.2.0` (ดูได้จาก `ping`)
5. **การเขียนแบบ Atomic (ปิด TOCTOU):** ใน 1.1.0 การตรวจกับการเขียนเป็นคนละคำสั่ง — ข้อมูลที่ถูกแก้ระหว่างนั้น (ไม่กี่สิบมิลลิวินาที) ยังถูกทับได้ · 1.2.0 เก็บรุ่นของแต่ละแถว (`updated_at`) ไว้ใน `preview._rev` ตอนเสนอ แล้วเขียนแบบมีเงื่อนไข
   - **แถวเดียว** (`mark_submission_status`, `update_task_status`, `move_kanban_card`): `UPDATE … WHERE updated_at = <รุ่นตอนเสนอ>` ในคำสั่งเดียว · แถวที่ตอนเสนอยังไม่มี → `INSERT` เท่านั้น (ถ้ามีคนสร้างพร้อมกัน → ชน unique key) · ไม่ตรง = `stale_revision` ไม่เขียน · ไม่ต้องใช้ migration
   - **ทั้งชุด** (`mark_submission_status_bulk`, `set_assignment_scores_bulk`, `mark_attendance_bulk`): ฟังก์ชันฐานข้อมูลใน **migration 0039 (งาน 6C — ยังไม่รันบน Production)** ทำใน transaction เดียว ล็อกทุกแถว ตรวจรุ่นทุกแถว แถวใดไม่ผ่าน = ไม่เปลี่ยนเลยสักแถว · อ่าน args และรุ่นจากคำขอที่ครูอนุมัติแล้ว (`executing`) เท่านั้น บันทึกได้ครั้งเดียว (`applied_at`) · **ก่อนรัน 0039 เครื่องมือทั้งชุดถูกปฏิเสธ (`atomic_write_unavailable`) — ไม่มีการเขียนทีละแถวแทน**

**ทดสอบ:** รัน `hermes-agent` จริงบน Deno กับ Supabase Auth/PostgREST จริงในเครื่อง (`scripts/hermes-local-stack/agent-it.mjs`) ด้วยคำขอแบบเดียวกับ bridge บน VPS — **36/36 ทั้ง HS256 และ ES256** (รวม: แก้ข้อมูลพร้อมกันระหว่างอนุมัติด้วย session อื่นที่ถือ lock อยู่จริง · ทั้งชุด rollback · อนุมัติซ้ำพร้อมกันได้ผลครั้งเดียว · ครูอื่น/เรียกฟังก์ชันตรงไม่ได้ · ไม่มี 0039 = ไม่เขียน) · `supabase/tests/0039_atomic_bulk_concurrency.sh` 9/9 (session พร้อมกันจริงใน Postgres) · 0039 apply/rollback/apply ซ้ำผ่านบนรูปแบบ Production ครอบคลุม: token `cna_` + Telegram binding · agent อนุมัติไม่ได้ · ครูคนอื่นอนุมัติไม่ได้ · `args_mismatch` · revision conflict ของคะแนน สถานะ การเข้าเรียน และ Kanban · อนุมัติซ้ำไม่มีผล · คำขอแบบเก่าถูกปฏิเสธ · query ของการ์ดในเว็บใต้ RLS · ชุดเดิม (gateway 71/71, bridge 23/23) ยังผ่าน

## 4. ขั้นตอนที่เหลือเพื่อปิด 6B — หยุดทันทีเมื่อเงื่อนไขหยุดเกิด

| # | ทำ | ผ่านเมื่อ | หยุดเมื่อ | ย้อนกลับ |
|---|---|---|---|---|
| 1 Backup | ✅ ซอร์ส `hermes-agent` (ไฟล์ zip ที่ส่งมา) · เพิ่ม: สำรอง `teacher-agent-tools` จาก Dashboard และ bridge บน VPS: `docker exec <hermes> tar --exclude=node_modules --exclude='.env*' -czf - -C /opt/data classn-bridge > ~/classn-bridge-backup.tgz` | ไฟล์ครบ | — | — |
| 2 Precheck 0038 | ✅ ผ่าน (ข้อ 1) | — | — | — |
| 3 Deploy `hermes-agent` 1.2.0 **(ต้องอนุมัติ)** | บนเครื่องที่มี repo (branch นี้): `supabase functions deploy hermes-agent --no-verify-jwt` | `ping` ตอบ `"version":"1.2.0"` · Telegram ถาม "ฉันมีห้องเรียนกี่ห้อง" ตอบได้ | Telegram อ่านไม่ได้ / error ใด ๆ | `git checkout 7c79208 -- supabase/functions/hermes-agent supabase/functions/_shared/hermes` แล้ว deploy คำสั่งเดิม (= โค้ดที่ deploy อยู่วันนี้ทุกบรรทัด) |
| 4 หน้าอนุมัติ (UI) | **ไม่ใช้ Vercel Preview กับ Supabase จริง** — ADR-0011 และ `scripts/check-deploy-env.mjs` กำหนดให้ Preview เป็น Demo Mode เสมอ (การ์ดไม่แสดงใน Demo Mode) และเว็บ Production (`da0a35b`) ยังไม่มีการ์ดนี้ · UI ทดสอบด้วย `scripts/hermes-local-stack/ui-it.mjs`: เว็บ Class N จริงจาก branch นี้ใน Chromium กับ Auth/PostgREST/`hermes-agent` ในเครื่อง (ข้อมูลสมมติ) · Preview Demo: เปิดหน้า Hermes ได้ ไม่มี error | ui-it 9/9 (แสดงก่อน→หลัง, ไม่แสดง guard/hash, แก้เองก่อนอนุมัติ → ไม่ทับ, ปฏิเสธ → ไม่เปลี่ยน, อนุมัติ → เปลี่ยนตรงตามที่แสดง) | — | — |
| 5 ทดสอบการอนุมัติจริง — เฉพาะบัญชีเจ้าของ + ข้อมูลสมมติ **(ต้องอนุมัติ: แก้ Secret ชั่วคราว)** | ดู "การทดสอบอนุมัติจริงแบบจำกัดขอบเขต" ด้านล่าง | ครบทุกข้อในหัวข้อนั้น | Hermes บอก "บันทึกแล้ว" ก่อนอนุมัติ · ข้อมูลเปลี่ยนก่อนอนุมัติ · มี connection อื่นนอกจากของเจ้าของ → ตั้ง `HERMES_AGENT_ENABLED=false` ทันที | ใส่ `mark_submission_status` กลับใน `HERMES_AGENT_DISABLED_TOOLS` |
| 6 Regression ของ Telegram | ถามห้องเรียน · งานค้างส่ง · โน้ต · ปฏิทิน · งาน · Kanban | ครบ 11 เครื่องมือเหมือนเดิม | เครื่องมือใดหาย/ผิด | ย้อนขั้น 3 |

**ปิด Phase 6B เมื่อขั้น 3–6 ผ่าน**

เครื่องมือเขียนคะแนนและเครื่องมือทั้งชุด (`set_assignment_scores_bulk`, `mark_submission_status_bulk`, `mark_attendance_bulk`): ต้องรอ migration 0039 (6C) — ก่อนนั้นถูกปฏิเสธเสมอแม้เอาออกจากรายการปิด · เครื่องมือแถวเดียวเปิดได้หลังขั้น 3 และทดสอบแบบขั้น 5 ก่อน เปิดทีละเครื่องมือ

แผนนี้ไม่แตะ: `classn`, connection token, Gemini Flash, Hermes เวอร์ชัน, `teacher-agent-tools` · ไม่รัน migration · ไม่ใช้ `--replace-existing-connection` · ไม่สร้าง cron · ไม่เพิ่ม VPS

### ตรวจ `status` จาก Browser Console (ไม่แสดง token)

เข้าสู่ระบบที่ **krunameclass.com (Production) ด้วยบัญชีครูเดิม** → F12 → Console → วางทั้งก้อน (Preview ใช้ไม่ได้: Demo Mode ไม่มี session ของ Supabase) · โค้ดนี้อ่าน session ของตัวเองเพื่อเรียก `status` อย่างเดียว ไม่พิมพ์ token ไม่เขียนข้อมูล และรันซ้ำได้

```js
(async () => {
  const key = Object.keys(localStorage).find((k) => /^sb-[a-z0-9]+-auth-token$/.test(k))
  if (!key) return console.log('ไม่พบ session ของ Supabase — เข้าสู่ระบบในหน้านี้ก่อน')
  const ref = key.slice(3, -'-auth-token'.length)
  let raw = localStorage.getItem(key) ?? ''
  if (raw.startsWith('base64-')) raw = atob(raw.slice(7))
  const accessToken = JSON.parse(raw)?.access_token
  if (!accessToken) return console.log('session หมดอายุ — เข้าสู่ระบบใหม่')
  const res = await fetch(`https://${ref}.supabase.co/functions/v1/hermes-agent`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'status' }),
  }).catch((e) => ({ ok: false, status: 0, json: async () => ({ error: { code: String(e) } }) }))
  const body = await res.json().catch(() => ({}))
  const writes = ['mark_submission_status', 'mark_submission_status_bulk', 'set_assignment_scores_bulk', 'mark_attendance_bulk', 'update_task_status', 'move_kanban_card']
  const disabled = Array.isArray(body.disabledTools) ? body.disabledTools : []
  console.table({ project: ref, http: res.status, version: body.version ?? '-', enabled: body.enabled ?? '-', readIdentity: body.readIdentity ?? '-', catalogTools: Array.isArray(body.tools) ? body.tools.length : '-' })
  console.log('disabledTools:', disabled.join(', ') || '(ไม่มี)')
  console.log('เครื่องมือเขียนข้อมูลเดิมที่ยังไม่ถูกปิด:', writes.filter((t) => !disabled.includes(t)).join(', ') || '(ไม่มี — ปิดครบ)')
  if (!res.ok) console.log('error:', body.error?.code ?? 'เรียกไม่ได้ (http 0 = CORS/เครือข่าย)')
})()
```

ผ่านเมื่อ: `project` = Production · `http` 200 · `enabled` true · `readIdentity` ok · `catalogTools` 22 (รายการฝั่ง function; 11 เครื่องมือที่ Hermes เห็นอยู่ใน bridge บน VPS) · "ยังไม่ถูกปิด" = (ไม่มี) · `http` 0 = เว็บเรียก function ไม่ได้ (CORS/เครือข่าย) → หยุด

### การทดสอบอนุมัติจริงแบบจำกัดขอบเขต (ขั้น 5)

ทำไมกระทบเฉพาะเจ้าของ: `hermes-agent` ทำงานแทนครูที่ผูก connection ไว้เท่านั้น (Production มี connection เดียว) · คำขอผูกกับ `teacher_id` และอนุมัติได้เฉพาะครูคนนั้น · ทดสอบเฉพาะ `mark_submission_status` (เครื่องมือแถวเดียว; เครื่องมือทั้งชุดถูกปฏิเสธจนกว่าจะมี 0039) กับข้อมูลสมมติที่ไม่มีบัญชีนักเรียนผูก (ไม่มีการแจ้งเตือนถึงใคร)

1. **ก่อนเริ่ม — SQL Editor (อ่านอย่างเดียว):** ต้องได้ `1 | 1` และ `teacher_id` คือบัญชีเจ้าของ — ถ้ามากกว่านั้น หยุด
   ```sql
   select count(*) filter (where status = 'active') as active_connections, count(distinct teacher_id) filter (where status = 'active') as teachers, min(teacher_id::text) filter (where status = 'active') as teacher_id
   from public.agent_connections;
   ```
2. **ข้อมูลสมมติ (ในเว็บ krunameclass.com ด้วยบัญชีเจ้าของ):** ห้อง "ทดสอบ Hermes" · นักเรียนสมมติ 1 คน (ไม่สร้างรหัส/ไม่ผูกบัญชีนักเรียน) · งาน 1 ชิ้นในห้องนั้น
3. **เปิดเครื่องมือชั่วคราว (ต้องอนุมัติ):** Dashboard → Edge Functions → Secrets → **คัดลอกค่าเดิมของ `HERMES_AGENT_DISABLED_TOOLS` เก็บไว้ก่อน** → ตั้งค่าใหม่ = รายการเดิมโดยเอา `mark_submission_status` ออกเพียงตัวเดียว (เหลือ 10) · ตรวจด้วย snippet `status`: "ยังไม่ถูกปิด" ต้องเป็น `mark_submission_status` ตัวเดียว
   - **Hermes ต้องเห็นเครื่องมือนี้:** รายการเครื่องมือที่ bridge ได้รับมาจาก `hermes-agent` (22 − ที่ปิด = 11 → 12) · เริ่มบทสนทนาใหม่ใน Telegram แล้วถาม "ตอนนี้ใช้เครื่องมือ classn อะไรได้บ้าง" · ถ้ายังไม่เห็น `mark_submission_status` แปลว่า Hermes/bridge อ่านรายการครั้งเดียวตอนเริ่ม → **หยุด ไม่ Restart Container** ใส่ค่าเดิมกลับ แล้วแจ้งผล
4. **เสนอ:** Telegram "ทำเครื่องหมายว่านักเรียนสมมติส่งงานทดสอบช้า" → Hermes ต้องตอบว่า**รออนุมัติ** และในเว็บสถานะยังไม่เปลี่ยน
5. **ดูคำขอ — SQL Editor (อ่านอย่างเดียว):** จด `id` และ `args_hash` ของคำขอล่าสุด และดูว่า `before_after` ตรงกับที่เห็นในเว็บ
   ```sql
   select id, tool_name, summary, preview -> 'items' as before_after, args_hash, expires_at
   from public.agent_action_requests where status = 'pending' order by created_at desc limit 3;
   ```
6. **อนุมัติ — Console บน krunameclass.com** (คำสั่งเดียวกับที่การ์ดส่ง; ไม่พิมพ์ token): ใส่ `id` และ `args_hash` จากข้อ 5
   ```js
   (async () => {
     const requestId = 'ใส่ id'
     const argsHash = 'ใส่ args_hash'
     const key = Object.keys(localStorage).find((k) => /^sb-[a-z0-9]+-auth-token$/.test(k))
     if (!key) return console.log('ไม่พบ session ของ Supabase — เข้าสู่ระบบในหน้านี้ก่อน')
     let raw = localStorage.getItem(key) ?? ''
     if (raw.startsWith('base64-')) raw = atob(raw.slice(7))
     const accessToken = JSON.parse(raw)?.access_token
     const res = await fetch(`https://${key.slice(3, -'-auth-token'.length)}.supabase.co/functions/v1/hermes-agent`, {
       method: 'POST',
       headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
       body: JSON.stringify({ action: 'approve', requestId, argsHash }),
     })
     const body = await res.json().catch(() => ({}))
     console.log('http', res.status, body.status ?? '', body.error?.code ?? '', body.error?.message ?? '')
   })()
   ```
   ผ่านเมื่อ: `http 200 succeeded` และสถานะในเว็บเปลี่ยนเป็น "ส่งช้า" · รันซ้ำ → `not_pending` (ไม่เปลี่ยนซ้ำ)
7. **กรณีข้อมูลเปลี่ยน:** เสนอใหม่ ("…ส่งแล้ว") → **แก้สถานะเองในเว็บก่อน** → ทำข้อ 5–6 → ต้องได้ `stale_revision` และค่าที่แก้เองยังอยู่
8. **กรณีไม่อนุมัติ:** เสนอใหม่แล้วไม่ทำอะไร → หลังเวลา `expires_at` คำขอหมดอายุ ไม่มีอะไรเปลี่ยน (ปุ่มปฏิเสธทดสอบแล้วใน ui-it ในเครื่อง)
9. **ปิดกลับทันที:** ตั้ง `HERMES_AGENT_DISABLED_TOOLS` กลับเป็นค่าเดิมที่คัดลอกไว้ (11 ตัว) → ตรวจด้วย snippet `status` ว่า "ยังไม่ถูกปิด" = (ไม่มี) · ลบหรือเก็บถาวรห้อง "ทดสอบ Hermes"

## 5. Phase 6C

เริ่มหลังปิด 6B · ขออนุมัติแยก: migration 0038 (precheck ใหม่ในวันนั้น) + migration 0039 (การเขียนทั้งชุดแบบ atomic; ย้อนกลับ `supabase/checks/0039_rollback.sql`) + `hermes-gateway` (คิวงานของผู้ช่วยลอย) + worker ข้าง container Hermes · ต้องมีผลจริงของ `supabase/diagnostics/hermes_vps_readiness.py` (API server: พอร์ต, endpoint, การยืนยันตัวตน)
