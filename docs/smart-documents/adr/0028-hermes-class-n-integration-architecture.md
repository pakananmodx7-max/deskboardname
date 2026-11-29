# ADR-0028 — Hermes × Class N Integration Architecture

> **Phase 6B (29 พ.ย. 2569):** ส่วนคิว worker และการอนุมัติฝั่งเซิร์ฟเวอร์ของ ADR นี้ถูกทำให้เป็นรูปธรรมใน [ADR-0029](0029-secure-hermes-gateway-and-server-side-approval.md) — ตารางคิวใช้ชื่อ `hermes_*` และคำขอรออนุมัติใช้ตาราง `agent_action_requests` เดิมของ Production แทนการสร้างใหม่

สถานะ: **เสนอ (Phase 6A, 2026-11-29)** — แนวทางพร้อมใช้เป็นข้อกำหนดของ Phase 6B; ส่วนที่ขึ้นกับ Hermes runtime จริง (ทำเครื่องหมาย ⚠) ต้องยืนยันด้วย spike ใน 6B ก่อนถือเป็นข้อยุติ
· ปรับปรุง [ADR-0005](0005-hermes-integration.md) §4–§5 (ไม่แทนที่ §1–§3 ซึ่งยังใช้ตามเดิม) · รายงานการสำรวจ: [PHASE_6A_REPORT](../phase6/PHASE_6A_REPORT.md)
· **ขอบเขตขยาย (29 พ.ย. 2569):** Hermes เป็นผู้ช่วยของงานครูทั้งระบบ ไม่ใช่เฉพาะเอกสาร — ดู "ขอบเขต Universal" ท้ายเอกสาร; ชื่อระยะในเอกสารนี้ใช้ลำดับ 6B–6H ของเจ้าของ

## บริบท

มี Hermes Agent Runtime, Gemini Flash, MCP Bridge, เครื่องมือ Class N 12 ตัว และ Telegram Gateway อยู่แล้ว แต่หน้าเว็บ Class N ยังคุยกับ Hermes ไม่ได้
ต้องการผู้ช่วยตัวเดียวที่รู้บริบทของหน้า ใช้ Document Engine/Commands เดิม ปลอดภัยใต้ RLS และไม่สร้าง Agent Runtime หรือ LLM backend ซ้ำ

ข้อเท็จจริงที่ตรวจได้จาก repo (รายละเอียดในรายงาน §1): bridge เป็น stdio server ที่**เข้าสู่ระบบเป็นครูหนึ่งคน**ต่อหนึ่ง process;
Edge Function `teacher-agent-tools` ทำงานด้วย client ของผู้เรียกใต้ RLS; ฐานข้อมูลรู้จัก agent ผ่าน JWT claim `smart_doc_actor = 'agent'`
(เสนอ Change Set ได้ แต่ยอมรับ/finalize/ลบ/กู้คืน/รับรองแม่แบบไม่ได้ — บังคับใน SQL ของ 0034); Production มีตาราง `agent_*` สี่ตารางที่ไม่ได้มาจาก repo

## ทางเลือกที่เปรียบเทียบ

| | A. Direct API Gateway | B. Authenticated Job Queue | C. MCP Bridge อย่างเดียว | D. ที่ Hermes รองรับอยู่แล้ว |
|---|---|---|---|---|
| ลักษณะ | เว็บ → Edge/Vercel Function → API server ของ Hermes (OpenAI-compatible) | เว็บสร้างงานใน Supabase → worker ฝั่ง Hermes ดึงงานไปทำ → ส่งผลกลับ | สนทนาใน Telegram; Hermes เรียก document tools ผ่าน bridge; เว็บแสดง Change Set | Telegram gateway · MCP stdio · API server (ตามเอกสารสาธารณะ ⚠) |
| ต้องเปิดทางเข้าเครื่อง Hermes | **ต้อง** (TLS + endpoint สาธารณะ) | ไม่ต้อง (ขาออก HTTPS อย่างเดียว) | ไม่ต้อง | — |
| ใช้ได้เมื่อ Hermes อยู่บนเครื่องครู | ไม่ได้ในทางปฏิบัติ | ได้ | ได้ | — |
| ตัวตนผู้ใช้หลายคน | ต้องแก้: API server ไม่รู้จักผู้ใช้ Class N; bridge มีตัวตนเดียว | แก้ในตัว: งานผูกกับผู้สั่ง เครื่องมือทำงานในนามผู้สั่งใต้ RLS | ครูหนึ่งคนต่อ bridge (ตามเดิม) | — |
| แชตในหน้าเว็บ + สตรีม | ได้ (SSE ตรง) | ได้ (ผ่าน Realtime; หน่วง ~0.3–1 วินาที) | ไม่ได้ (ดูผลอย่างเดียว) | — |
| Retry / Audit / Kill switch | ต้องสร้างเพิ่ม | มีในตัว (สถานะงาน lease เหตุการณ์) | ใช้ audit ของเอกสารเดิม | — |
| พื้นผิวการโจมตี | สูงสุด: endpoint ที่สั่ง agent ซึ่งมี terminal/file tools ได้ | ต่ำ | ต่ำสุด | — |
| ของใหม่ที่ต้องมี | reverse proxy, TLS, การยืนยันตัวตนระหว่างระบบ | ตารางคิว (migration), Edge Function, worker เล็ก ๆ | document tools ใน registry + bridge | — |

## การตัดสินใจ

**ใช้สามชั้นซ้อนกัน โดยชั้นล่างใช้ได้เองแม้ชั้นบนยังไม่พร้อม**

1. **ชั้น 0 — Deterministic (ไม่มี Hermes ไม่มีโมเดล):** ผู้ช่วยในหน้าเว็บเรียก intent ที่ `llm: false` ผ่าน Document API เดิมโดยตรง
   (เปลี่ยนปี จัดเลข ตรวจเอกสาร นำเข้ากิจกรรม สร้างโครงข้อสอบ ฯลฯ — 28 จาก 34 intent) ใช้ได้แม้ Hermes ออฟไลน์ และไม่ใช้เครดิต
2. **ชั้น 1 — Universal Tool Registry ใน registry เดิม (ทางเลือก C):** เพิ่มเครื่องมือของทุกโมดูลตาม `src/features/hermes/registry/tool-registry.ts` (เอกสาร 12 ตัวจาก `agent/tool-map.ts`) เข้า `teacher-agent-tools` และสะท้อนใน `mcp-bridge`
   → Hermes ที่มีอยู่ (Telegram) ทำงานเอกสารได้ทันทีสำหรับครูที่ผูก bridge ไว้ ผลเป็น Change Set ที่ครูอนุมัติในหน้าเว็บ
3. **ชั้น 2 — Authenticated Job Queue สำหรับแชตในหน้าเว็บ (ทางเลือก B):** เว็บสร้างงานด้วย session ของผู้ใช้ → **Hermes worker** (process เล็กข้าง Hermes)
   ดึงงานผ่าน Edge Function → ส่งคำสั่งให้ Hermes ทาง **API server ของ Hermes บน loopback เท่านั้น** (ใช้ความสามารถ D โดยไม่เปิดสู่อินเทอร์เน็ต ⚠)
   → Hermes เรียกเครื่องมือผ่าน bridge เดิม → worker ส่งสถานะ/ข้อความกลับ → Supabase Realtime → หน้าเว็บ

**ไม่เลือก A (เปิด API ของ Hermes สู่อินเทอร์เน็ต)** ในระยะนี้ — ต้องเปิดทางเข้าเครื่อง, ใช้ไม่ได้ถ้า Hermes อยู่บนเครื่องครู และ endpoint นั้นสั่ง agent ที่มีเครื่องมือระดับเครื่องได้
สัญญาระหว่างเว็บกับคิว (งาน เหตุการณ์ ผลลัพธ์) ออกแบบให้เปลี่ยนตัวขนส่งเป็น A ภายหลังได้โดยหน้าเว็บไม่ต้องแก้ หากย้าย Hermes ไป VPS ที่มี TLS และต้องการลดความหน่วง

**ไม่สร้าง LLM backend ใน Class N** — Class N ไม่เก็บ Gemini API key และไม่เรียกโมเดล; การเรียกโมเดลทั้งหมดอยู่ใน Hermes (ADR-0005 §3 คงเดิม)
**ไม่เพิ่ม Cloudflare D1 / บริการใหม่** — ใช้ Supabase (ตาราง RPC Realtime Edge Functions) และ Vercel เดิม

## รายละเอียดของชั้น 2

```
 เบราว์เซอร์ (session ของครู)                         Supabase                               เครื่องที่รัน Hermes (ขาออกอย่างเดียว)
 ┌───────────────────────────┐  rpc enqueue  ┌──────────────────────────┐   claim / report   ┌───────────────────────────────┐
 │ Global Assistant           │──────────────▶│ agent_jobs (RLS: ของตนเอง)│◀──────────────────│ hermes-worker (ใหม่ เล็ก)      │
 │  context = pointer เท่านั้น  │◀── Realtime ──│ agent_job_events          │                    │  └▶ Hermes API 127.0.0.1 ⚠     │
 │  แสดงสถานะ + ข้อเสนอ         │               │ Edge Fn: agent-jobs       │◀── tool calls ─────│      └▶ mcp-bridge (เดิม)      │
 └───────────────────────────┘               │ Edge Fn: teacher-agent-   │   (worker cred     │           + งานปัจจุบัน         │
        ยอมรับ/ปฏิเสธ Change Set ──────────────▶│          tools (+doc tools)│    + job ปัจจุบัน)  └───────────────────────────────┘
        (RPC เดิมของ 0034 — ผู้ใช้เท่านั้น)        └──────────────────────────┘
```

- **สร้างงาน:** RPC ด้วย session ของผู้ใช้ — ตรวจ kill switch, สิทธิ์ในเอกสาร, ขนาดคำสั่ง/บริบท, โควตา; เก็บ `kind`, `document_id`, `base_seq`, `context` (จาก `buildAssistantContext`), `idempotency_key`
- **worker:** credential ต่อ worker (เก็บเป็น hash, เพิกถอนได้) ทำได้แค่ claim / heartbeat / report และเรียกเครื่องมือ**ภายใต้งานที่ตน claim อยู่** — ไม่มี service role, ไม่มี connection string
- **ตัวตนของเครื่องมือ:** Edge Function หา "ผู้สั่ง" จากงาน แล้วทำงานด้วย client ของผู้สั่งใต้ RLS โดยมี claim `smart_doc_actor = 'agent'` ⚠ (วิธี: ออก JWT อายุสั้นให้ผู้สั่งภายใน Edge Function —
  ต้องพิสูจน์ใน 6B; ทางสำรอง: RPC `security definer` ที่รับ `actor_id` และตรวจสิทธิ์ด้วยฟังก์ชันเดียวกับ RLS) — **ไม่ใช้ service role อ่าน/เขียนข้อมูลแอป**
- **งานปัจจุบันไม่ผ่านมือโมเดล:** worker ทำทีละงานต่อหนึ่ง Hermes และบอก bridge ว่างานใดกำลังทำ (ไฟล์สถานะในเครื่อง/ตัวแปรของ process) — bridge แนบเองทุกครั้ง
  โมเดลจึงเปลี่ยนตัวผู้ใช้หรือเอกสารของงานไม่ได้แม้ถูกหลอกด้วยข้อความในเอกสาร ⚠ (ยืนยันกลไกส่งต่อระหว่าง worker กับ bridge ใน 6B)
- **เครื่องมือตามชนิดงาน:** allowlist จาก `toolsFor(kind)` ตรวจที่ Edge Function — งานเอกสารผูกกับ `document_id` เดียว เสนอได้เฉพาะเอกสารนั้นที่ `base_seq` ของงาน
- **ผลลัพธ์:** ข้อความตอบ + รหัส Change Set (สถานะ `pending`) — การยอมรับเป็นของผู้ใช้ผ่าน RPC เดิม ซึ่งตรวจ revision อีกครั้ง (optimistic locking ของ 0034)
- **สตรีม:** worker รับ SSE จาก Hermes ⚠ แล้วส่งต่อเป็นช่วง ๆ ทาง Realtime (ชั่วคราว ไม่เก็บทุก token); ตารางเก็บเฉพาะสถานะ ขั้นตอนเครื่องมือ ข้อความสุดท้าย และการใช้ token
- **Telegram:** เส้นทางเดิมไม่เปลี่ยน; เมื่อผูกบัญชีแล้ว (ตาราง `agent_connections`/`agent_link_codes` ที่มีใน Production — ต้องดูโครงสร้างก่อน) ข้อความจาก Telegram กลายเป็นงานในคิวเดียวกันได้

## ความปลอดภัย (สรุป — รายละเอียดในรายงาน §4)

ตรวจสิทธิ์ทุกคำสั่งที่ Edge Function และ RLS · ไม่มี API key ของโมเดลในเบราว์เซอร์หรือใน Class N · ไม่ใช้ service role ข้าม RLS · เครื่องมือตามชนิดงาน ·
Change Set ผูก revision · เนื้อหาเอกสารห่อเป็น "ข้อมูล" (`wrapUntrusted`) และการแก้ไขทุกอย่างต้องให้ผู้ใช้ยอมรับ · audit ทุกขั้น · kill switch สามระดับ (ทั้งระบบ / ต่อ worker / ต่อผู้ใช้) ·
**ไม่มี scheduled job และการแจ้งเตือนอัตโนมัติ** — งานเกิดจากการกดของผู้ใช้เท่านั้น; ฟีเจอร์ cron ของ Hermes ต้องปิดสำหรับโปรไฟล์ Class N

## ผลที่ตามมา

- เครื่องมืออ่าน/เสนอของ 6D (เอกสาร) และ 6E (นักเรียน ห้องเรียน งาน) ทำได้โดยไม่มี migration (ตารางเดิม + 0034) และใช้ผ่าน Telegram/bridge เดิมได้ทันที — ต้อง deploy Edge Function รุ่นใหม่ (staging ก่อน) และอัปเดต bridge
- Phase 6B (gateway) ต้องมี migration ใหม่ (คิวงาน เหตุการณ์ worker การใช้ token kill switch); 6F (ข้อเสนอคะแนน/Rubric), 6G (การอนุมัติ/audit) และ 6H (ความจำ) มี migration ของตนเอง — **ทุกฉบับเสนอพร้อม precheck/postcheck/rollback และรันเมื่อเจ้าของอนุมัติเท่านั้น**;
  ถ้าตาราง `agent_*` ใน Production ทำหน้าที่เดียวกันอยู่แล้ว ให้ต่อยอดตารางนั้นแทนการสร้างซ้ำ
  ถ้าตาราง `agent_*` ใน Production ทำหน้าที่เดียวกันอยู่แล้ว ให้ต่อยอดตารางนั้นแทนการสร้างซ้ำ
- หน้า `/teacher/hermes` จะแสดงสถานะ Hermes ได้จริงครั้งแรก (heartbeat ของ worker) และต้องแก้จำนวนเครื่องมือที่แสดง (ปัจจุบัน 10 จริง 12)
- สิ่งที่ยังไม่รู้เกี่ยวกับ Hermes runtime (รุ่น ที่ตั้ง API server โปรไฟล์ การจำกัดเครื่องมือ) ระบุในรายงาน §9 — ถ้าข้อใดไม่เป็นตามคาด ชั้น 0–1 ยังใช้ได้ครบ และชั้น 2 ลดเป็น "กล่องคำขอ" ที่ไม่สตรีม

## ขอบเขต Universal (เพิ่ม 29 พ.ย. 2569)

- **Registry เดียวทุกช่องทาง** — Telegram, หน้า Hermes Agent, ผู้ช่วยลอย, Document Workspace: 66 เครื่องมือ (12 เดิมคงชื่อและพฤติกรรม) ใน [TOOL_REGISTRY](../phase6/TOOL_REGISTRY.md)
- **สี่ระดับสิทธิ์** (อ่าน · ร่าง · ดำเนินการเมื่ออนุมัติ · ต้องห้าม) ใน [PERMISSION_MATRIX](../phase6/PERMISSION_MATRIX.md) — การอนุมัติระดับ 3 บังคับฝั่งเซิร์ฟเวอร์
  (ปัจจุบันเครื่องมือเขียนเดิมพึ่ง MCP annotation ของ client เท่านั้น)
- **คะแนนคำนวณด้วยโค้ดเสมอ**; โมเดลวิเคราะห์เนื้องานและเสนอคะแนนพร้อมหลักฐาน; ข้อเสนออยู่นอกตารางจริงจนกว่าครูอนุมัติ เพราะการบันทึกคะแนนแจ้งนักเรียนทันที — [GRADING_DATA_FLOW](../phase6/GRADING_DATA_FLOW.md)
- **ความจำอยู่ใน Class N ต่อผู้ใช้** ไม่ใช่ไฟล์ความจำร่วมของ Hermes; ข้อมูลทางการไม่ถูกจำ
- **ไม่มีการกระทำเชิงรุก**: ไม่มีงานตั้งเวลา; งานในคิวมาจากคำสั่งของผู้ใช้เท่านั้น
- ลำดับระยะ: 6B gateway · 6C ผู้ช่วยลอย · 6D เอกสาร · 6E นักเรียน/ห้องเรียน/งาน · 6F ตรวจงานและคะแนน · 6G การดำเนินการที่อนุมัติ · 6H ความจำ ค้นคว้า ความปลอดภัย ต้นทุน —
  เกณฑ์ผ่านใน [ACCEPTANCE_6B_6H](../phase6/ACCEPTANCE_6B_6H.md); ภัยคุกคามใน [THREAT_MODEL](../phase6/THREAT_MODEL.md)

## ทางเลือกที่ไม่เลือก

เรียก Gemini จาก Edge Function/Vercel โดยตรง (= agent และ LLM backend ตัวที่สอง) · เปิดพอร์ต API ของ Hermes สู่อินเทอร์เน็ต · ให้ bridge ใช้ service role ·
Cloudflare D1/Workers เป็นคิว · ให้โมเดลถือ token ของผู้ใช้หรือรหัสงาน · chatbot แยกต่อหน้า
