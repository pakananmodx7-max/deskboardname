# ADR-0005: การเชื่อม Hermes เป็นผู้ช่วยกลางของเอกสาร

สถานะ: **Proposed** — ส่วนที่ 1–3 พร้อมใช้เป็นข้อกำหนด; ส่วนที่ 4–5 (ช่องทางในหน้าเว็บ / Oracle VPS) รอตรวจ Hermes runtime จริง
· 28 พ.ย. 2569 · ปรับครั้งที่ 2 (Phase 0B): เพิ่มส่วนที่ 5 · **ปรับครั้งที่ 3 (Phase 3): เพิ่มส่วนที่ 0 — ข้อเท็จจริงของ Hermes ปัจจุบัน**

> **Phase 6A (29 พ.ย. 2569) — ขอบเขตขยายเป็น Universal Hermes AI Secretary:** Hermes เป็นผู้ช่วยของงานครูทั้งระบบ (นักเรียน การเข้าเรียน งาน ตรวจงาน คะแนน SGS เอกสาร ค้นคว้า ความจำ) ไม่ใช่เฉพาะเอกสาร
> ผลสำรวจ runtime, สถาปัตยกรรมสำหรับ §4–§5, Universal Tool Registry, Permission Matrix, Threat Model และเกณฑ์ 6B–6H อยู่ใน [ADR-0028](0028-hermes-class-n-integration-architecture.md) และ [docs/smart-documents/phase6/](../phase6/PHASE_6A_REPORT.md); Gateway และการอนุมัติฝั่งเซิร์ฟเวอร์ที่สร้างจริงใน Phase 6B อยู่ใน [ADR-0029](0029-secure-hermes-gateway-and-server-side-approval.md)
> ข้อค้นพบที่แก้ข้อความด้านล่าง: (1) เครื่องมือจริงมี 12 (หน้าเว็บแสดง 10) (2) การ "ยืนยันก่อนเขียน" ปัจจุบันเป็น MCP annotation ไม่ได้บังคับฝั่งเซิร์ฟเวอร์ (3) Production มีตาราง `agent_*` นอก repo ที่ต้องดูโครงสร้างก่อนออกแบบคิว/การอนุมัติ
> (4) §3 "Class N ไม่เรียก LLM และไม่เก็บ API key ของโมเดล" ยังคงเป็นข้อกำหนด

## 0. ข้อเท็จจริงของ Hermes ณ ปัจจุบัน (ยืนยันโดยเจ้าของ 28 พ.ย. 2569)

| มีอยู่แล้ว | ยัง**ไม่มี** (เป้าหมายของ Phase 6) |
|---|---|
| Hermes Agent Runtime | ความสามารถจัดทำหนังสือ/เอกสาร |
| LLM: **Gemini Flash** (ตั้งค่าและเครดิตพร้อม) | การเติมเนื้อหา ร่างหน้าที่ ปรับภาษา |
| MCP Bridge เดิมสำหรับ Class N (`mcp-bridge/` → Edge Function `teacher-agent-tools`) | การวิเคราะห์แม่แบบเอกสาร |
| | การค้นคว้าข้อมูลเพื่อจัดทำเอกสาร |
| | การประสานงานกับ LLM อื่นสำหรับงานเอกสาร |
| | ช่องทางรับบริบทจากหน้าต่าง ๆ ของ Class N |

แนวทางที่ยึด:

1. **ใช้ Hermes Agent Runtime เดิม** — ไม่สร้าง agent runtime ซ้ำ
2. **Gemini Flash เป็น LLM หลักในเบื้องต้น** และออกแบบให้เปลี่ยน/เพิ่ม provider ได้:
   Class N ไม่ผูกกับโมเดลใด — ฝั่ง Class N มีแต่ tool ที่รับ/คืนข้อมูลมีโครงสร้าง (intent, change set); การเรียกโมเดลอยู่ฝั่ง Hermes ทั้งหมด
3. **พัฒนา Document Tools** ตาม `INTENT_CATALOG` ([ADR-0016](0016-document-modes-repair-adaptation.md) §5, `src/features/smart-documents/fidelity/intents.ts`)
4. **ช่องทางรับบริบทจากหน้าของ Class N** (เอกสารที่เปิดอยู่, ส่วนที่เลือก, ผลตรวจ) — ออกแบบใน Phase 6 หลังสำรวจ runtime
5. รองรับการค้นคว้า ร่างเนื้อหา เติมหน้าที่ ตรวจเอกสาร และทำงานร่วมกับ Manual Editor
6. **Hermes เสนอ Change Set ก่อนแก้เอกสารจริงเสมอ**
7. **งานพื้นฐานไม่ใช้ AI** — ทำด้วยฟังก์ชัน deterministic เพื่อประหยัดเครดิต
   (เปลี่ยนปี/วันที่, แทนที่บุคคล, เพิ่ม/ลบ/ย้าย, จัดเลข, แทนข้อมูลจากฐานข้อมูล, ตรวจตกค้าง, ตรวจความสมบูรณ์ — ทำแล้วใน Phase 3)

**ต้องสำรวจก่อนออกแบบ integration ขั้นสุดท้าย (งานแรกของ Phase 6):**

- [ ] รายการ tool ที่ Hermes/MCP Bridge มีจริงในเครื่องที่ใช้งาน (ใน repo: registry ของ `teacher-agent-tools`; หน้า `/teacher/hermes` แสดง 10 ขณะที่ `mcp-bridge/README.md` ระบุ 12 — ต้องปรับให้ตรง)
- [ ] Hermes รันที่ใด (เครื่องครู / VPS) และรับงานจากช่องทางอื่นนอกจาก Telegram ได้หรือไม่
- [ ] วิธีตั้งค่า provider/โมเดลใน Hermes และขีดจำกัดเครดิต/ขนาด context ของ Gemini Flash
- [ ] Hermes รับไฟล์แนบ/ผลการค้นคว้าได้อย่างไร และเก็บความจำไว้ที่ใด
- [ ] การยืนยันตัวตนระหว่าง Hermes กับ Class N ที่ใช้อยู่จริง

ข้อความในส่วนที่ 1–5 ด้านล่างที่กล่าวถึงความสามารถด้านเอกสารของ Hermes ให้อ่านเป็น **เป้าหมายที่จะพัฒนา** ไม่ใช่สิ่งที่มีอยู่

## บริบท

ข้อกำหนด: ใช้ Hermes Agent ที่มีอยู่ ห้ามสร้าง agent ซ้ำโดยไม่จำเป็น
และหน้า Document Workspace ต้องมี Hermes อยู่แผงกลาง

สิ่งที่มีอยู่จริงใน repo:

- Hermes เป็น **agent ภายนอก** รันเป็น process บนเครื่องของครู ช่องทางสนทนาหลักคือ Telegram
- Hermes เรียก Class N ผ่าน `mcp-bridge/` (MCP stdio server บนเครื่องครู) → Edge Function `teacher-agent-tools`
- `teacher-agent-tools` มี registry ของ tool แบบกำหนดตายตัว; ทุก tool ทำงานด้วย Supabase client ของผู้เรียก
  จึงอยู่ใต้ RLS เดียวกับเว็บแอป; ไม่มี tool ลบข้อมูล
- **เว็บแอปไม่มีแชต ไม่มี LLM backend และไม่มีช่องทางถาม Hermes จากเบราว์เซอร์**
  หน้า `/teacher/hermes` ระบุไว้ชัดว่าไม่สร้าง chatbot และตรวจสถานะ Hermes จากหน้าเว็บไม่ได้
- ข้อสังเกต: `src/features/hermes/hermes-status.ts` แสดง 10 tools ขณะที่ `mcp-bridge/README.md` ระบุ 12
  ควรปรับให้ตรงกันเมื่อเพิ่ม document tools

## การตัดสินใจ

### 1. ไม่สร้าง agent ใหม่

เพิ่ม **กลุ่ม document tools** เข้า registry เดิมของ `teacher-agent-tools` และสะท้อนใน `mcp-bridge`
ตามรูปแบบเดิมทุกประการ (schema ตายตัว, ตรวจ args, client ของผู้เรียก, แยก read/write)

### 2. Tool ทุกตัวเป็นเปลือกของ Document Command API

ไม่มี logic เอกสารใน tool handler นอกจากเรียก command ตาม [ADR-0004](0004-document-command-api.md)

| ความสามารถที่ต้องการ | Tool (ร่าง) | ชนิด |
|---|---|---|
| ค้นหาเอกสารและแม่แบบ | `search_documents`, `search_templates` | read |
| นำเอกสารปีที่แล้วกลับมาใช้ | `clone_document` (+ `shift_year`) | write (สร้างร่างใหม่) |
| เปลี่ยนเฉพาะปี วันที่ และข้อมูลที่ระบุ | `propose_document_changes` | write (change set) |
| ดึงข้อมูลครู นักเรียน รายวิชา ภาคเรียน | `query_data_source` | read |
| จัดวางบุคลากรและหน้าที่ | `propose_document_changes` (block commands) | write (change set) |
| ร่างข้อสอบ วัตถุประสงค์ เนื้อหา | `propose_document_changes` (ข้อความที่โมเดลของ Hermes ร่าง) | write (change set) |
| ตรวจสอบการเปลี่ยนแปลง | `get_document`, `get_document_diff` | read |
| สร้างและแก้ไขฉบับร่าง | `create_document_from_template`, `propose_document_changes` | write |
| วิเคราะห์แบบฟอร์มใหม่ | `get_template_outline` (โครงสร้างที่สกัดแบบกำหนดผลได้), `propose_template_manifest` | read / write (ร่าง) |
| จดจำแบบฟอร์มที่ตรวจแล้ว | `search_templates` (เฉพาะสถานะ `verified`) | read |

### 3. ขอบเขตความปลอดภัยของ agent

- การแก้เอกสารของ agent เป็น **change set ที่รอผู้ใช้ยอมรับ** เสมอ
- agent **ทำไม่ได้:** finalize, ยกเลิกเอกสาร, ออกเลขที่เอกสาร, ลบ, เปลี่ยนสถานะแม่แบบเป็น `verified`, แก้ทะเบียนบุคลากร
- การทำงานของโมเดลภาษา (ร่างข้อความ วิเคราะห์แบบฟอร์ม) เกิดในฝั่ง Hermes เอง
  Class N ไม่เรียก LLM และไม่เก็บ API key ของโมเดล
- ทุก revision บันทึก `actor_type = agent` เมื่อมาจาก `teacher-agent-tools`
  ทำให้หน้าเอกสารแสดงได้ตามจริงว่าอะไรมาจาก Hermes

### 4. ช่องทาง Hermes ในแผงกลางของ Workspace — ยังไม่ตัดสิน

| ทางเลือก | ลักษณะ | สิ่งที่ต้องมีเพิ่ม |
|---|---|---|
| **A. กระจกกิจกรรม** | สนทนาใน Telegram ตามเดิม แผงกลางแสดงข้อเสนอของ Hermes ต่อเอกสารนี้แบบ real-time พร้อมปุ่มยอมรับ/ปฏิเสธ | ไม่มี (ใช้ Supabase Realtime กับ change set) |
| **B. กล่องคำขอ** | พิมพ์คำสั่งในแผงกลาง → บันทึกเป็นคำขอ → Hermes มาดึงผ่าน tool แล้วตอบกลับเป็นข้อความ/ข้อเสนอ | Hermes ต้องดึงคำขอเป็นระยะหรือถูกปลุกได้ |
| **C. Gateway** | Edge Function ส่งข้อความถึง Hermes โดยตรง ได้แชตในหน้าเว็บเต็มรูปแบบ | Hermes ต้องรันบน server ที่เข้าถึงได้ + การยืนยันตัวตนระหว่างระบบ |
| D. เรียก LLM จาก Edge Function | แชตในหน้าเว็บโดยไม่พึ่ง Hermes | เท่ากับสร้าง agent ใหม่ — **ไม่เลือก** เว้นแต่ A–C ใช้ไม่ได้และได้รับอนุมัติ |

แนวทาง: Phase 6 ส่งมอบ A เป็นขั้นต่ำ (ทำได้แน่นอนบนสถาปัตยกรรมปัจจุบัน) และทำ spike ของ B/C
แผงกลางมี **แถบคำสั่งที่ไม่ใช้ LLM** เสมอ (เช่น "ใช้ฉบับปีที่แล้ว", "เปลี่ยนปีเป็น…") เพื่อให้ใช้งานได้แม้ Hermes ไม่ออนไลน์

## 5. ข้อเสนอ (Phase 0B): Hermes บน Oracle VPS ผ่าน Authenticated Document Job Queue

> **ยังไม่ใช่การตัดสินใจสุดท้าย** — เป็นแนวทางที่ต้องพิสูจน์กับ Hermes runtime จริงก่อน (ดู 5.10)
> ยังไม่มีโค้ด ตาราง หรือ Edge Function ใด ๆ ของส่วนนี้ใน Phase 0B

### 5.1 ภาพรวม

Hermes ทำงานตลอดเวลาบน Oracle VPS (แทนการรันบนเครื่องครูแต่ละคน) ใช้ MCP Bridge เดิม
และรับงานได้สองช่องทาง: Telegram (มีอยู่แล้ว) และหน้า Document Workspace ของ Class N (อนาคต)
ทั้งสองช่องทางกลายเป็น **งาน (job) ในคิวเดียวกัน** ที่ผูกกับผู้ใช้ที่สั่ง

```
 ครู (เว็บ Class N) ──enqueue (session ของครู)──┐
                                                ▼
 ครู (Telegram) ──▶ Hermes ──enqueue (ผูกบัญชีแล้ว)──▶ ┌──────────────────────────┐
                                                     │ agent_jobs (Supabase)     │
                                                     │ RLS: ครูเห็นงานของตนเอง     │
                                                     └────────────┬─────────────┘
                                                                  │ claim (lease)
 Oracle VPS ┌──────────────────────────────────────┐              │
            │ Hermes Worker ── MCP Bridge (เดิม) ───┼── HTTPS ─────▶ Edge Function
            │ ไม่มี service role key                 │               agent-job-tools
            │ มีแค่ worker credential (จำกัดสิทธิ์)     │               ├ ตรวจ worker + job + lease + scope
            └──────────────────────────────────────┘               ├ ทำงาน "ในนามครูผู้สั่ง" ใต้ RLS
                                                                    └ Document Command API → change set
 ผลลัพธ์: change set (รออนุมัติ) + สถานะงาน ──Realtime──▶ หน้าเว็บ  ·  ──Hermes──▶ Telegram
```

### 5.2 Authenticated Document Job Queue

| ส่วน | ข้อเสนอ |
|---|---|
| ตาราง | `agent_jobs`: `id`, `school_id`, `document_id`, `requested_by` (profile), `channel` (web/telegram), `kind`, `instruction`, `base_seq`, `status`, `idempotency_key`, `attempts`, `claimed_by`, `lease_expires_at`, `result`, `change_set_id`, `error`, timestamps |
| การสร้างงาน | ผ่าน RPC `enqueue_document_job()` ด้วย session ของครูเท่านั้น; ตรวจ flag, สิทธิ์แก้เอกสาร, ขนาดคำสั่ง, โควตาต่อผู้ใช้ |
| สิทธิ์อ่าน | ครูเห็นเฉพาะงานของตนเอง (RLS); worker ไม่อ่านตารางตรง |
| สถานะ | `queued → claimed → running → awaiting_approval → completed` / `failed` / `cancelled` / `expired` |
| อายุ | งานค้างเกินกำหนดเป็น `expired`; ผู้สั่งยกเลิกงานที่ยังไม่เสร็จได้ |

### 5.3 Hermes Worker

- process บน VPS ที่ **ดึงงาน** (polling/long-poll) ผ่าน Edge Function `agent-job-tools` เท่านั้น
- ไม่ต้องเปิด port ขาเข้าบน VPS (ขาออก HTTPS อย่างเดียว) → ลดพื้นผิวการโจมตี
- credential ของ worker: secret แยกต่อ worker, หมุนได้, เก็บใน secret store ของ VPS
  ทำได้เพียง claim / report / เรียก tool ภายใต้งานที่ตน claim อยู่
- **ไม่มี `service_role` key และไม่มี connection string ของฐานข้อมูลบน VPS**
- Telegram ใช้ worker เดียวกัน: ข้อความจาก Telegram ต้องผูกกับบัญชี Class N ก่อน (ขั้นตอน link บัญชีครั้งเดียว ทำในเว็บ)

### 5.4 Scoped Tool Permissions

- แต่ละ `kind` ของงานมี **allowlist ของ tool** (เช่น `shift_year` → `get_document`, `propose_document_changes` เฉพาะ field ชนิดปี/วันที่)
- Edge Function ตรวจทุกการเรียก: worker ถูกต้อง → งานเป็นของ worker นี้และ lease ยังไม่หมด → tool อยู่ใน allowlist ของงาน → เอกสารตรงกับงาน
- **การทำงานในนามผู้ใช้:** Edge Function ทำคำสั่งด้วยสิทธิ์ของ `requested_by` ภายใต้ RLS เดิม
  (วิธีที่ต้องพิสูจน์: ใช้ transaction ที่ `set local role authenticated` + ตั้ง `request.jwt.claims` เป็นของผู้สั่ง
  หรือ RPC แบบ security definer ที่รับ `actor_id` และตรวจสิทธิ์ด้วยฟังก์ชันเดียวกับ RLS)
  ไม่ใช้ service role อ่าน/เขียนข้อมูลแบบไม่ตรวจสิทธิ์ผู้ใช้
- tool ประเภท write ทุกตัวสร้างได้เพียง **change set** — finalize/ออกเลข/ลบ/ตั้งแม่แบบ verified อยู่นอก allowlist เสมอ

### 5.5 Document Revision Checking

- งานบันทึก `base_seq` ตอนสร้าง; change set ที่ Hermes เสนอผูกกับ `base_seq` นั้น
- ถ้าเอกสารมี revision ใหม่ระหว่างทำงาน: change set เป็น `superseded` หรือถูก rebase อัตโนมัติเฉพาะเมื่อไม่ชน field เดียวกัน แล้วแจ้งผู้ใช้
- ผู้ใช้เห็นความต่างเทียบกับ **ฉบับปัจจุบัน** เสมอก่อนยอมรับ

### 5.6 User Approval

- ผลของงานคือ change set สถานะ `pending` → ผู้ใช้ยอมรับ/ปฏิเสธในหน้าเอกสาร (หรือในอนาคตผ่าน Telegram ด้วยปุ่มที่ผูกบัญชี)
- งานแบบอ่านอย่างเดียว (ค้นหา, สรุป) ไม่ต้องอนุมัติ
- ไม่มีโหมด "อนุมัติอัตโนมัติ" ในระยะแรก

### 5.7 Job Status และ Result Delivery

| ช่องทาง | การส่งผล |
|---|---|
| เว็บ | Supabase Realtime บนแถวงานของผู้ใช้ → แผง Hermes แสดงสถานะและปุ่มเปิด change set |
| Telegram | Hermes ส่งข้อความสรุป + ลิงก์ไปหน้าเอกสาร (ไม่ส่งเนื้อหาเอกสารเต็มทาง Telegram) |
| ทั้งสอง | `result` เก็บสรุปสั้นและ id ของ change set; รายละเอียดอยู่ในเอกสาร |

### 5.8 Retry และ Idempotency

- `idempotency_key` (unique ต่อผู้ใช้) ตอน enqueue → กดซ้ำ/เน็ตกระตุกไม่เกิดงานซ้ำ
- claim ด้วย `for update skip locked` + `lease_expires_at`; worker ตายกลางทาง lease หมดแล้วงานกลับเข้าคิว
- จำกัด `attempts` (เช่น 3) แล้วเป็น `failed` พร้อมเหตุผล
- การเรียก tool ที่เขียนข้อมูลส่ง `(job_id, step_key)` → unique → retry ไม่สร้าง change set ซ้ำ

### 5.9 Audit Log

- `agent_job_events` แบบเพิ่มอย่างเดียว: enqueue, claim, เรียก tool (ชื่อ, hash ของ args, ผล), complete/fail, การอนุมัติ/ปฏิเสธ
- ระบุผู้กระทำ: ผู้ใช้ / worker id; revision ของเอกสารมี `actor_type = agent` และอ้าง `job_id`
- ไม่เก็บเนื้อหาเอกสารหรือข้อมูลนักเรียนซ้ำใน log เกินจำเป็น; กำหนดระยะเก็บรักษา

### 5.10 สิ่งที่ต้องตรวจกับ Hermes runtime จริงก่อนเลือก

| # | คำถาม | ผลต่อการออกแบบ |
|---|---|---|
| R1 | Hermes ทำงานเป็น process ตลอดเวลาบน VPS ได้หรือไม่ และรองรับงานพร้อมกันกี่งาน | จำนวน worker, lease |
| R2 | Hermes รับงานจากแหล่งอื่นนอก Telegram ได้หรือไม่ (poll HTTP, webhook, ตั้งเวลา) | ต้องเขียน worker ครอบ Hermes หรือไม่ |
| R3 | MCP Bridge ส่งบริบทต่อการเรียก (เช่น `job_id`) ได้หรือไม่ | รูปแบบ tool ที่รับ job |
| R4 | ปัจจุบัน bridge login เป็นครูคนเดียว — บน VPS ที่ให้บริการหลายครูต้องเปลี่ยนเป็น worker credential | ขอบเขตงานแก้ bridge |
| R5 | ใช้โมเดลใด ผู้ให้บริการใด ข้อมูลออกนอกประเทศหรือไม่ | นโยบายข้อมูลนักเรียน/ข้อสอบ |
| R6 | การจัดการ secret และการอัปเดตบน VPS | การหมุน credential |
| R7 | Telegram ผูกกับบัญชี Class N อย่างไร | ขั้นตอน link บัญชี |
| R8 | การ "ทำในนามผู้ใช้" ใต้ RLS (5.4) ทำได้จริงใน Supabase Edge Function | ถ้าไม่ได้ ต้องใช้ RPC ที่รับ actor_id |

### 5.11 เทียบกับทางเลือกเดิม

| | A กระจกกิจกรรม | **B' Job Queue + Worker บน VPS** | C Gateway ตรง |
|---|---|---|---|
| ต้องมี server | ไม่ | VPS (มีแล้ว) | ใช่ + endpoint ขาเข้า |
| ใช้จากหน้าเว็บ | ดูผลอย่างเดียว | สั่งงานได้ | แชตเต็มรูป |
| ความปลอดภัย | สูง | สูง (ไม่มี port ขาเข้า, สิทธิ์ตามงาน) | ต้องเปิด endpoint ขาเข้า |
| Retry/Audit | ไม่ต้อง | มีในตัว | ต้องทำเพิ่ม |
| ความเสี่ยงหลัก | ประสบการณ์ใช้งานจำกัด | ต้องพิสูจน์ R1–R8 | พื้นผิวการโจมตี |

แนวโน้ม: **B'** เป็นเป้าหมาย, **A** เป็นทางสำรองที่ทำได้แน่นอน — ตัดสินหลังตรวจ R1–R8

## 6. สิ่งที่ Phase 1 เตรียมไว้แล้ว (ยังไม่เชื่อม Hermes runtime)

- Document API กลาง (`src/features/smart-documents/api/document-api.ts`) — Manual Editor ใช้อยู่แล้ว; Edge Function ของ Hermes จะเรียกชุดเดียวกัน
- Command vocabulary + `COMMAND_CATALOG` (JSON-Schema-shaped, ระบุ `agentAllowed`) ใน `core/command-catalog.ts`
- reducer/validator เป็น TypeScript ล้วน import แบบ relative `.ts` (มี test ยืนยัน) จึงใช้ใน Deno ได้
- ฐานข้อมูลรู้จัก agent ผ่าน JWT claim `smart_doc_actor = 'agent'`: เสนอ change set ได้ แต่ยอมรับ/finalize/ลบ/รับรองแบบฟอร์มไม่ได้ (มี SQL test)

## Blocker ที่ต้องได้คำตอบก่อน Phase 6

1. Hermes รันที่ใดในการใช้งานจริง (เครื่องครูแต่ละคน หรือ server กลาง) — ข้อมูลล่าสุด: อาจเป็น Oracle VPS (ดูส่วนที่ 5)
2. Hermes รับงานจากช่องทางอื่นนอก Telegram ได้หรือไม่ (webhook, ตั้งเวลา, API)
3. ครูทุกคนมี Hermes ของตัวเอง หรือโรงเรียนใช้ตัวเดียวร่วมกัน
4. ยอมรับได้หรือไม่ถ้าระยะแรกสนทนาใน Telegram แล้วเห็นผลในหน้าเอกสาร (ทางเลือก A)

## ผลที่ตามมา

- Phase 1–5 ไม่ขึ้นกับ Hermes
- `mcp-bridge` ต้องออกเวอร์ชันใหม่เมื่อเพิ่ม tool (ครูต้องอัปเดตบนเครื่อง)
- จำนวน tool เพิ่มขึ้น ต้องคุมคำอธิบายให้สั้นและแยกกลุ่มชัด
