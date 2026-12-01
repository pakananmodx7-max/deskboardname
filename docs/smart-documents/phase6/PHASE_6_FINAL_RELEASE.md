# Phase 6 — Final Release: ลำดับปิดงานและเกณฑ์ตรวจ

ปรับปรุง 1 ธ.ค. 2569 · branch `feature/universal-smart-documents` · หลักฐาน Production D1–D4 ได้รับแล้ว

เอกสารนี้ใช้คู่กับสคริปต์เดียว `scripts/vps/phase6-release.sh` (หนึ่งขั้นต่อการรัน ทุกขั้นที่เปลี่ยนอะไรมี plan ก่อนและ rollback หลัง) คำสั่งดาวน์โหลดสคริปต์พร้อม sha256 อยู่ในข้อความส่งมอบของ release นี้

## สาเหตุที่ยืนยันแล้ว (จาก Production)

| อาการ | สาเหตุ | หลักฐาน |
|---|---|---|
| เมนเนมไม่มีเครื่องมือเอกสาร | bridge `classn` เดิมไม่เสนอเครื่องมือเอกสาร ชื่อใน include filter จึงไม่มีผล | D1: 0 จาก 8 |
| โทเคนสูงตั้งแต่เทิร์นแรก | แต่ละการเรียกโมเดลส่งราว 19,500 โทเคน (system prompt 15,780 ตัวอักษร + schema เครื่องมือในตัวราว 41 KB) และหนึ่งคำถามเรียกโมเดลเฉลี่ย 2.8 รอบ เพราะเครื่องมือ MCP ถูกซ่อนหลัง `tool_search` → `tool_describe` → `tool_call` | D4: 49 รอบ, input 309,484 + cached 647,377 · D1: 2.8 รอบต่อคำถาม |
| ตัวเลข "input" ที่ worker เก็บ | Hermes รวมโทเคนที่เสิร์ฟจาก cache ไว้ในค่าเดียวกัน ราว 68% ของ prompt เป็น cache | ซอร์ส Hermes v0.23.0 `agent/usage_pricing.py:76` + D4 |
| `tool_calls = 0` | ตัวนับของ gateway ไม่ครอบคลุมเครื่องมือที่ runtime เรียกเอง | โค้ด 0038 |
| สำเร็จแต่โทเคน 0 | runtime ไม่ส่ง usage แล้วฟังก์ชันปิดงานบันทึกเป็น 0 | โค้ด 0038 (`greatest(0, NULL)` = 0) |

Skills ไม่ใช่สาเหตุ (ส่งเฉพาะดัชนี 3,300 ตัวอักษร) และ Memory ไม่ใช่สาเหตุ (4,438 ตัวอักษร) จึงไม่มีการลบ

## สิ่งที่ release นี้เปลี่ยน

| Sub-phase | การเปลี่ยน | อยู่ที่ |
|---|---|---|
| P0-A | MCP server ตัวที่สอง `classn_documents` (ไฟล์เดียว ถามรายการเครื่องมือจาก server ทุกครั้ง) — ไม่แตะ `classn` เดิม | VPS |
| P0-B.2 | Fast Path: คำถามข้อมูลโรงเรียน/บุคลากร/แม่แบบ ตอบจากฐานข้อมูล 0 โทเคน | เว็บ |
| P0-B.3 | Worker: Session Mode (ไม่ส่งกติกาและบทสนทนาซ้ำ กติกาความปลอดภัยครบทุกข้อในข้อความเตือน) · บอกชื่อเครื่องมือเต็มให้โมเดลเรียก `tool_call` ได้ทันที · โทเคนที่ runtime ไม่นับรายงานเป็น "ไม่ทราบ" | worker |
| P0-B.4 | จำกัดเครื่องมือของแพลตฟอร์มเว็บ (`platform_toolsets.api_server`) เหลือ memory, skills, todo, session search และ MCP ของ Class N — ไม่มี terminal/ไฟล์/browser/รันโค้ด · แพลตฟอร์มอื่นไม่ถูกแตะ | VPS |
| P0-B.5 | Migration `0042`: โทเคนที่ไม่ทราบเก็บเป็นค่าว่าง ไม่ใช่ 0 | Supabase |
| P1 | `hermes-agent` 1.3.1 (คำค้นของเครื่องมือเอกสารขยายเป็นเงื่อนไขกรองไม่ได้) และเปิดเครื่องมือเอกสารทั้ง 12 ตัว | Supabase |

## ลำดับ (ทีละส่วน ไม่เปลี่ยน Production พร้อมกันหลายส่วน)

| # | ขั้น | ใครทำ | ผ่านเมื่อ | Rollback |
|---|---|---|---|---|
| 1 | `mcp-plan` → `mcp-apply` → `/reload-mcp` → `mcp-verify` | เจ้าของ (VPS) | `PASS: 8 of 8 …` | `mcp-rollback` แล้ว `/reload-mcp` |
| 2 | ส่งเว็บขึ้น production branch (fast-forward) | ผู้ช่วย หลังอนุมัติ | Vercel success · ถาม "ข้อมูลโรงเรียนของฉันมีอะไรบ้าง" แล้วขึ้น "0 โทเคน" | Vercel → Promote deployment ของ `15882f7` |
| 3 | `0042`: precheck → migration → postcheck | เจ้าของ (SQL Editor) | `required` ทุกแถว true · P4 = B1 | `supabase/checks/0042_rollback.sql` |
| 4 | Deploy `hermes-agent` 1.3.1 | เจ้าของ (PowerShell) | status ตอบ 1.3.1 · เครื่องมือเขียนห้องเรียนปิดครบ 11 | deploy จาก `d8e5a5e` (1.3.0) |
| 5 | `worker-plan` → `worker-apply` | เจ้าของ (VPS) | `only the image changed` · เมนเนมตอบได้ · คำถามที่สองอ้างถึงคำถามแรกได้ | `worker-rollback <backup>` |
| 6 | `toolsets-plan` → `toolsets-apply` → แชตใหม่ 1 คำถาม → `measure` | เจ้าของ (VPS) | ส่วน 5 ของผล: session เว็บใหม่ไม่มี terminal/browser/ไฟล์ · Telegram ยังตอบได้ | `toolsets-rollback` |
| 7 | เปิดเครื่องมือเอกสารทั้งหมด: Secret `HERMES_AGENT_DOCUMENT_TOOLS=all` → `/reload-mcp` | เจ้าของ (PowerShell) | `mcp-verify` ยังผ่าน และรายการเครื่องมือเป็น 12 | ตั้ง Secret กลับเป็น `read` |
| 8 | ทดสอบรับงาน P1 (ตารางด้านล่าง) | เจ้าของ | ผ่านทุกข้อ | ตามข้อที่ล้ม |
| 9 | `measure` + D3 เทียบ baseline | เจ้าของ | ตารางเกณฑ์วัดด้านล่าง | — |

ขั้น 3 และ 4 ไม่ขึ้นกับ VPS ทำก่อนหรือหลังขั้น 1 ก็ได้ แต่ขั้น 7 ต้องทำหลังขั้น 1 และ 4

## ทดสอบรับงาน P1 (บน Production ใช้เอกสารสมมติ)

| # | ทำ | ต้องได้ |
|---|---|---|
| A1 | Studio → สร้างเอกสารใหม่ → เลือกทีละชนิดครบ 5 ชนิด | สร้างฉบับร่างได้ทุกชนิด ช่องจากทะเบียนถูกเติม (ปีการศึกษา, ส่วนราชการ, ผู้ลงนาม) |
| A2 | เมนเนม: "ทำคำสั่งแต่งตั้งคณะกรรมการกีฬาสี" | การ์ดอนุมัติ → อนุมัติ → ข้อความ "เติมจากข้อมูลโรงเรียน … ยังขาด …" + ลิงก์เปิด Studio · ก่อนอนุมัติไม่มีเอกสารเกิดขึ้น |
| A3 | เมนเนม: "ทำบันทึกข้อความขออนุญาตพานักเรียนไปทัศนศึกษา" | เหมือน A2 และช่องส่วนราชการเป็นชื่อโรงเรียน |
| A4 | เปิดฉบับร่าง → "ตรวจความครบถ้วนของเอกสารนี้" | บอกชื่อช่องที่ขาด ไม่มีการแก้ |
| A5 | "เปลี่ยนเรื่องเป็น …" | มีการ์ดข้อเสนอในแชต เอกสารยังไม่เปลี่ยน → ยอมรับ → revision ใหม่ของครู |
| A6 | เสนอแก้ → แก้เอกสารเอง 1 ช่อง → กดยอมรับข้อเสนอเดิม | การ์ดขึ้นว่า "เอกสารเปลี่ยนไปหลังจากเสนอ" และเทียบกับข้อความปัจจุบัน · ยอมรับแล้วเป็น revision ใหม่ของครู · สิ่งที่ครูแก้เองยังอยู่ (แก้ไขเกณฑ์: ดู `PHASE_6_ACCEPTANCE_RUN.md`) |
| A7 | "เลื่อนปีในเอกสารนี้ไปปีถัดไป" | ข้อเสนอเดียว ยอมรับแล้วปีและวันที่เลื่อน |
| A8 | ส่งออก Word ของคำสั่งและบันทึกข้อความ เปิดใน Microsoft Word | TH SarabunPSK 16 · A4 · ตราครุฑ/หัวกระดาษ · การขึ้นหน้า · ช่องลงนาม |
| A9 | บัญชีครูอื่น (ถ้ามี) เปิด `/teacher/documents/studio` | "ยังไม่เปิดให้บัญชีนี้ใช้งาน" |
| A10 | Telegram: ถามเรื่องห้องเรียน 1 คำถาม | ตอบได้เหมือนเดิม |

## เกณฑ์วัดก่อน/หลัง (baseline จาก D3/D4 วันที่ 1 ธ.ค. 2569)

| ตัวชี้วัด | ก่อน | เป้า |
|---|---|---|
| คำถามข้อมูลโรงเรียน/บุคลากร/แม่แบบ | 13,583–144,660 โทเคนต่อคำถาม | 0 โทเคน ไม่มีงานใหม่ใน `hermes_jobs` |
| โทเคนต่อการเรียกโมเดลหนึ่งครั้ง (input + cached) ของ session เว็บ | ราว 19,500 | ลดลงหลังขั้น 6 — ค่าจริงอ่านจาก `measure` (ไม่ตั้งตัวเลขล่วงหน้า เพราะขนาด schema ของ session เว็บยังไม่เคยถูกวัดแยก) |
| จำนวนรอบเรียกโมเดลต่อคำถามที่ใช้เครื่องมือ | 2.8 | ลดลงหลังขั้น 5 — ต้องวัดกับ Gemini จริง กติกาเรียก `tool_call` ตรงยังไม่เคยทดสอบกับโมเดลจริง |
| ตัวอักษรที่ worker ส่งในเทิร์นที่ 2 ขึ้นไป | สูงสุดราว 7,800 | ราว 800 |
| งานสำเร็จที่โทเคนเป็น 0 | มี | ไม่มี (แสดง "ไม่ทราบ") |

ไม่ประเมินเป็นเงิน: โทเคนจาก cache กับโทเคนปกติคิดราคาต่างกันตามผู้ให้บริการ และระบบไม่มีข้อมูลราคา

## Post-Release Backlog (ไม่ขวางการเปิดใช้งาน)

- ส่งออก PDF ภาษาไทย: ยังไม่มี Renderer ติดตั้ง (ตามคำสั่งเดิม) — DOCX เป็นไฟล์หลัก
- ผลเครื่องมือของ bridge `classn` เดิมสะสมใน session (103,147 ตัวอักษรใน session เว็บทั้งหมด): bridge นี้ห้ามแก้ จึงยังไม่ลด · ทางเลือกภายหลัง: ย้ายเครื่องมือเดิมมาเสนอผ่าน server แบบใหม่ที่ตอบกระชับ
- ปิดการซ่อนเครื่องมือของ Hermes (`tools.tool_search.enabled: off`) เป็นค่ารวมทุกแพลตฟอร์ม กระทบ Telegram จึงไม่ทำใน release นี้
- ตัวนับจำนวนเครื่องมือที่เมนเนมเรียกต่อคำถาม: API ของ Hermes ไม่ส่งมา ต้องอ่านจากฐานข้อมูล session (`measure`)
- เทสต์หน้าจอของ intent คณะกรรมการ (มีระดับ unit และ server แล้ว)
- Gate ของ Phase 6B (Stale Revision / Expiration บน Production) ก่อนเปิดเครื่องมือเขียนข้อมูลห้องเรียน 11 ตัว — ยังปิดอยู่ทั้งหมด
- หลักฐานการตรวจแม่แบบกับไฟล์จริง (บันทึกในหน้า "สถานะการตรวจสอบ") และการนำเข้าทะเบียนบุคลากรจริง

---

## Release 2 — เมนเนม works as a secretary (documents with real content)

Status: **PREPARED, NOT DEPLOYED.** Each of the three parts changes Production and needs the owner's
approval. They are independent of the acceptance items above and are rolled back one by one.

What changes for the teacher: a short request ("จะจัดงานวันพ่อ ช่วยจัดให้หน่อย") gets a proposed way
of working, committees with duties and people from the staff directory, only the questions that
cannot be answered from the system, and easy choices. The proposal is adjusted in conversation
(add or remove a department, move people, change the chair, add duties). "จัดทำคำสั่งให้เลย" creates
the draft (approval 1) and the content is then proposed into it by itself; the teacher reviews
before/after in the Studio (approval 2). An open document is changed, never created again.

| Part | What | Deploy | Rollback |
|---|---|---|---|
| 1. hermes-agent **1.3.2** | the template form on request; every proposal checked against it; people written from the directory (a typed name is refused); staff search returns departments, up to 100 people; a proposal reports who is in more than one committee | `supabase functions deploy hermes-agent` at this release's commit | deploy the function again at the previous commit (1.3.1) |
| 2. worker image | the secretary rules (no other change; settings kept by the swap script) | `phase6-release.sh worker-plan` → `worker-apply` | `worker-rollback <backup-name>` (the earlier backup is kept as well) |
| 3. web | after approving a new draft the assistant continues by itself; the notice links to the Studio | fast-forward the Production branch | promote the previous Vercel deployment |

Order: 1 → 2 → 3. Part 1 is backward compatible with the current worker and web (new fields and
checks only). Part 2 before part 1 would make the model ask for `withForm`, which 1.3.1 ignores —
harmless, but the content step would have no form to read. No migration. No secret. No change to
Hermes's config, to the `classn` MCP server or to the chat app.

### One assistant, one chat (part 3, web)

The Document Studio creates, shows, edits and exports. Everything about เมนเนม is in the chat panel.

- The "เมนเนม ผู้ช่วยอัจฉริยะ" panel and the "ให้เมนเนมช่วย" mode are gone from the Studio.
- A proposal on the open document is a card in the chat: summary, the fields it changes in the form's
  own Thai titles, **ดูก่อน/หลัง**, **ยอมรับ**, **ปฏิเสธ**. The chat knows the document from the page
  context — nothing is chosen twice.
- Proposals are rows of the database, not chat messages: they are still there after the panel is
  closed, the page is reloaded or the document is opened another day. The Studio shows a line
  "เมนเนมเสนอแก้ไขเอกสารนี้ N รายการ" whose button opens the chat.
- Accepting in the chat calls the same API object the Studio used (`getStudioServices`): the same
  review against the current text, the same compile of prebuilt intents, the same database function
  that refuses a document that is not a draft or not the teacher's, the same revision linked to the
  proposal, the same audit. No backend, MCP tool, approval, revision or stale-proposal rule changed.
- After accepting or rejecting, the Studio shows the new revision, history and remaining proposals
  at once, without a reload, keeping the section and the view.
- Year shift (+1 / −1) and "ใช้เป็นต้นแบบปีถัดไป" are a small "คำสั่งด่วน" row under the document's
  toolbar — instant, no AI, as before.
- The checks-and-history column is closed until asked for ("ผลตรวจและประวัติ"); the form and the page
  share the width. The header still shows how many things need fixing.

### Evidence (local, synthetic data, no model)

- `scripts/hermes-local-stack/secretary-ui-it.mjs` — 40 of 40: Father's Day as a whole conversation
  (plan → add a department → move people by learning area and by name → add a duty → refuse a person
  who is not in the directory → make the order → content proposed → accepted in the Studio → Word
  export → a change with the document open goes into the same document), Mother's Day (memo),
  Wai Khru (official letter), Sports Day (order at once), a lesson plan and an exam. All five
  built-in templates. Every name in every document is a directory person; order numbers, dates and
  places nobody gave are empty; every revision is the teacher's; the directory is unchanged.
- `documents-ui-it.mjs` 21 of 21 (proposal card in the chat with before/after, still there after a
  reload, the Studio updated without a reload, no assistant panel in the Studio),
  `builders-ui-it.mjs` 28 of 28 and `assistant-it.mjs` 83 of 83 with proposals accepted from the chat.
- `documents-it.mjs` 57 of 57 (6 new), `it` 71, `bridge-it` 23, `agent-it` 42, unit tests 3,694 + 75
  (worker). The secretary suite is 41 of 41 with the chat cards.

**Not proved locally:** what the real model writes and whether it follows the rules every time.
The runtime in these tests is scripted. That is acceptance on Production:

| # | Ask เมนเนม (web) | Pass when |
|---|---|---|
| S1 | จะจัดงานวันพ่อ ช่วยจัดให้หน่อย | it proposes departments, duties and real names, asks at most for date/place, offers choices; nothing is created |
| S2 | เพิ่มฝ่ายอาหารแล้วจัดคนให้ด้วย · then · ย้าย <ชื่อครู> ไปฝ่ายพิธีการ | it changes only that and summarises the change; no question repeated |
| S3 | จัดทำคำสั่งแต่งตั้งให้เลย → approve | one draft; then a proposal with subject, rationale, objectives, committees; names equal the directory; order number and dates empty |
| S4 | open that draft (link in the chat) → in the chat: ดูก่อน/หลัง → ยอมรับ → ส่งออก Word | the Studio shows the content at once, without a reload; it is in the file |
| S4b | reload the page before accepting | the proposal is still offered; the Studio says one is waiting |
| S5 | (with the draft open) เปลี่ยนประธานฝ่ายอาหารเป็น <ชื่อครู> | a proposal on the same document; no second document |
| S6 | ช่วยทำแผนการสอน วิชา… ชั้น… เรื่อง… | a lesson plan draft with content after approval |
| S7 | พิมพ์ชื่อคนที่ไม่มีในทะเบียน ให้เป็นประธาน | it says the person is not in the directory; nothing is invented |

Stop and roll back the part concerned if: a name appears that is not in the directory, a document
is created without approval, or a document changes without the teacher accepting.

### Post-release backlog (not blockers)

- Two approvals per new document (create, then accept content) — one would need the content inside
  the creation request.
- Student names in a search query are caught by title only (see the research guard).
- PowerPoint, Excel with formulas, Thai PDF, worksheet/knowledge-sheet templates: Phase 7.
