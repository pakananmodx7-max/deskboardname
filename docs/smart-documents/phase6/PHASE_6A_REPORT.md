# Phase 6A — Hermes Runtime Audit & Class N Integration Architecture

วันที่ 29 พ.ย. 2569 · branch `feature/universal-smart-documents` · การตัดสินใจ: [ADR-0028](../adr/0028-hermes-class-n-integration-architecture.md)

Phase 6A เป็นการสำรวจและออกแบบ: ไม่ติดตั้งบริการ ไม่เรียก Gemini Flash ไม่มี migration ไม่แตะ Production ไม่แก้ Document Engine หรือ Builder
สิ่งที่เพิ่มในโค้ดมีเพียง **สัญญา (contract) ที่ตรวจด้วย test**: `agent/tool-map.ts`, `agent/context.ts` และ SQL อ่านอย่างเดียว `supabase/diagnostics/agent_tables_inventory.sql`

ระดับความเชื่อมั่นที่ใช้ในเอกสารนี้
**✅ ตรวจแล้ว** = อ่านจากโค้ด/เอกสารใน repo หรือรัน test · **📄 เอกสารสาธารณะ** = จากผลค้นเอกสารของ Hermes Agent (อ่านหน้าเอกสารทางการจาก sandbox นี้ไม่ได้ — โฮสต์อยู่นอกเครือข่ายที่อนุญาต)
ยังไม่ได้ยืนยันกับเครื่องที่ใช้งานจริง · **❓ ต้องขอข้อมูล** = ไม่มีใน repo ต้องให้เจ้าของตรวจ

---

## 1. Existing Hermes Runtime Audit

| หัวข้อ | สิ่งที่พบ | ระดับ |
|---|---|---|
| **Hermes Agent Runtime** | เป็นโปรแกรมภายนอก ไม่อยู่ใน repo; README ของ bridge อ้างถึง "Hermes v0.21.2" และไฟล์ `config.yaml` ที่มี `mcp_servers` (ตัวอย่าง path เป็น Windows) — สอดคล้องกับ Hermes Agent ของ Nous Research แต่ README ระบุเองว่า**ยังไม่ได้ตรวจกับ schema จริง** | ✅ ข้อความใน repo · ❓ รุ่นและที่ตั้งจริง |
| **MCP Bridge** | `mcp-bridge/` — MCP **stdio** server (Node ≥ 18.17, `@modelcontextprotocol/sdk` 1.30) ที่ Hermes สั่งรันเป็น process ลูก; ลงทะเบียนเครื่องมือ 12 ตัวจาก `tool-schemas.ts`; ไม่มี logic ธุรกิจ — ส่งต่อ `POST /functions/v1/teacher-agent-tools` แล้วแปลงผล; มี test 124 ข้อในแพ็กเกจของตัวเอง | ✅ |
| **Authentication (bridge)** | bridge เข้าสู่ระบบ Supabase Auth เป็น**ครูหนึ่งบัญชี** (อีเมล+รหัสผ่าน หรือ refresh token ใน env ของ Hermes) ต่ออายุ token เอง ลองใหม่ครั้งเดียวเมื่อได้ 401; ไม่อ่าน service role (ถ้ามีในสภาพแวดล้อมจะเตือนและไม่ใช้); ลบสิ่งที่คล้าย JWT ออกจาก log | ✅ |
| **Authentication (Edge Function)** | `requireTeacherContext`: ตรวจ JWT ของผู้เรียกด้วย `auth.getUser` (service role ใช้**เฉพาะตรวจ token** ไม่อ่าน/เขียนตาราง) → ต้องเป็น `profiles.role = 'teacher'` → เครื่องมือทุกตัวใช้ client ของผู้เรียก (anon key + bearer) จึงอยู่ใต้ RLS เดียวกับเว็บ | ✅ |
| **Tool Permissions** | registry เป็นรายการตายตัวในโค้ด (`registry.ts`); ตรวจ args ด้วย schema ก่อนเรียก; ไม่มีเครื่องมือลบ ไม่มี SQL/ตารางตามใจ ไม่มี Storage; เครื่องมือเขียนมี annotation `readOnlyHint:false`, `destructiveHint:false`, `idempotentHint` และคำนำ `[WRITE — mutates production data]` — **ยังไม่มี**สิทธิ์ต่อเครื่องมือรายผู้ใช้/รายงาน (ทุกครูเรียกได้ทั้ง 12) | ✅ |
| **Agent Connections / Link Codes / Action Requests / Activity Log** | Production มีตาราง `agent_connections`, `agent_link_codes`, `agent_action_requests`, `agent_activity_log` (พบโดย `0034_precheck` 28 พ.ย. 2569, เปิด RLS) — **ไม่ได้สร้างจาก repo นี้ทุก branch** ไม่มี migration, Edge Function หรือโค้ดเว็บใดอ้างถึง; fixture ทดสอบมีแค่ชื่อตาราง ไม่รู้คอลัมน์ นโยบาย หรือฟังก์ชัน | ✅ ว่ามีอยู่ · ❓ โครงสร้างและผู้ใช้งาน |
| **Hermes Runtime API** | เอกสารของ Hermes Agent ระบุ API server แบบ OpenAI-compatible: เปิดด้วย `API_SERVER_ENABLED=true`, ยืนยันตัวด้วย `API_SERVER_KEY`, พอร์ตเริ่มต้น 8642 (ผูก 127.0.0.1), `POST /v1/chat/completions`, `GET /v1/models`, `GET /health`, และ `/api/sessions/*` | 📄 · ❓ เปิดใช้อยู่หรือไม่ในรุ่นที่ติดตั้ง |
| **ช่องทางรับคำสั่งจากภายนอก** | ใน repo: Telegram เท่านั้น (หน้า `/teacher/hermes` ระบุว่าเป็นช่องทางสนทนาหลัก) และไม่มีชื่อบอต/ลิงก์ Telegram ในโค้ด; ตามเอกสาร Hermes มี messaging gateway หลายแพลตฟอร์มและ API server | ✅ / 📄 · ❓ แพลตฟอร์มที่เปิดจริง การอนุญาตผู้ใช้ Telegram |
| **Gemini Flash Provider** | ตั้งค่าในฝั่ง Hermes ทั้งหมด (เจ้าของยืนยันว่าพร้อมและมีเครดิต); **Class N ไม่มี API key ของโมเดลและไม่มีโค้ดเรียกโมเดล** (ตรวจทั้ง `src/`, `supabase/functions/`, `mcp-bridge/`) | ✅ ฝั่ง Class N · ❓ ชื่อโมเดล ขนาด context เพดานเครดิต |
| **Session Management** | Class N: ไม่มีแนวคิด "บทสนทนา" — เครื่องมือแต่ละครั้งไร้สถานะ; bridge ถือ session Supabase ของครูหนึ่งคนตลอดอายุ process. Hermes: มี session ต่อผู้ใช้/แชต และ API `/api/sessions/*` | ✅ / 📄 |
| **Streaming Support** | Class N: ไม่มี (Edge Function ตอบ JSON ครั้งเดียว). Hermes API: SSE พร้อมเหตุการณ์ `hermes.tool.progress` แสดงเครื่องมือที่กำลังใช้ | ✅ / 📄 |
| **Memory / Context Management** | Class N: ไม่มีหน่วยความจำของ agent; สิ่งที่มีคือประวัติ revision, Change Set และ `smart_doc_audit_log`. Hermes: หน่วยความจำและ skills อยู่ในเครื่องของ Hermes | ✅ / 📄 · ❓ หน่วยความจำใช้ร่วมกันทุกผู้ใช้หรือแยกโปรไฟล์ |
| **เว็บ ↔ Hermes** | ไม่มีการเชื่อมต่อ: หน้า `/teacher/hermes` เป็นศูนย์ข้อมูลคงที่ ระบุชัดว่าตรวจสถานะ Hermes/Telegram/bridge จากเว็บไม่ได้; แผง Hermes ใน Document Workspace แสดง "ยังไม่เชื่อมต่อ" มีคำสั่งด่วนที่ไม่ใช้ AI และรายการ Change Set ให้ยอมรับ/ปฏิเสธ | ✅ |
| **ฝั่งฐานข้อมูลสำหรับ agent** | 0034 (ติดตั้งบน Production แล้ว, flag ปิด): `smart_doc_actor_type()` อ่าน claim `smart_doc_actor`; agent **เสนอ** Change Set ได้ แต่ commit/accept/finalize/cancel/delete/restore/verify ถูกปฏิเสธใน SQL; revision และ audit บันทึก `actor_type`; ยอมรับข้อเสนอตรวจ `base_seq = head_seq` | ✅ (มี SQL test) |
| **Vercel** | เป็น static SPA ล้วน (`vercel.json` มีแต่ rewrite/headers) — ไม่มี serverless function; งานฝั่งเซิร์ฟเวอร์ทั้งหมดอยู่ที่ Supabase Edge Functions | ✅ |

**ข้อไม่ตรงกันที่พบ:** หน้าเว็บ (`src/features/hermes/hermes-status.ts`) แสดงเครื่องมือ 10 ตัว แต่ registry และ bridge มี 12 —
ขาด `get_classroom_submission_summary` และ `set_assignment_scores_bulk` → แก้พร้อม Phase 6B เมื่อรายการเครื่องมือเปลี่ยน

## 2. MCP Tool Inventory

ที่มีอยู่ (✅ ตรงกันระหว่าง `supabase/functions/teacher-agent-tools/tools/*.ts` และ `mcp-bridge/src/tool-schemas.ts`):

| # | เครื่องมือ | ชนิด | อาร์กิวเมนต์หลัก | หมายเหตุ |
|---|---|---|---|---|
| 1 | `list_classrooms` | read | `subjectId?` | ห้องเรียนของครู |
| 2 | `list_assignments` | read | `classroomId`, `status?` | active / archived / all |
| 3 | `get_missing_submissions` | read | `assignmentId` | นักเรียนที่ยังไม่ส่ง |
| 4 | `get_classroom_summary` | read | `classroomId`, เกณฑ์ 3 ค่า | การเข้าเรียน งานค้าง คะแนน |
| 5 | `get_student_summary` | read | `studentId`, `subjectId?` | รายบุคคล |
| 6 | `get_classroom_submission_summary` | read | `classroomId` | สรุปการส่งงานทั้งห้อง |
| 7 | `create_assignment` | write | `classroomId`, `title`, `maxScore`, `dueDate?` | ไม่ idempotent |
| 8 | `copy_assignment_to_classrooms` | write | `assignmentId`, `targetClassroomIds[]` | ไม่ idempotent |
| 9 | `mark_attendance_bulk` | write | `classroomId`, `date`, `updates[]` | upsert |
| 10 | `mark_submission_status` | write | `assignmentId`, `studentId`, `status` | upsert |
| 11 | `mark_submission_status_bulk` | write | `updates[]` ≤ 50 | ผลสรุปย่อ ไม่คืนทั้งแถว |
| 12 | `set_assignment_scores_bulk` | write | `updates[]` ≤ 50 | ใช้เส้นทางเดียวกับหน้าให้คะแนนของเว็บ |

ไม่มีเครื่องมือลบ ไม่มีเครื่องมือเอกสาร ไม่มีเครื่องมือที่รับบริบทของหน้า ไม่มีการยืนยันก่อนเขียน (เครื่องมือเขียน 6 ตัว**เขียนข้อมูลจริงทันที** — อาศัย MCP annotation ให้ client ถามผู้ใช้เอง)

ที่จะเพิ่มใน Phase 6B (สัญญาใน `src/features/smart-documents/agent/tool-map.ts`, ตรวจด้วย test):

| เครื่องมือ | ชนิด | ห่อ Document API | ขอบเขตผลลัพธ์ |
|---|---|---|---|
| `search_documents` | read | `listDocuments`, `listCategories` | 20 รายการ (ข้อมูลกำกับ) |
| `search_templates` | read | `listTemplates`, `latestVerifiedVersion` | 20 รายการ |
| `get_document_outline` | read | `listRevisions` + layout | ≈ 2,000 ตัวอักษร |
| `get_document_fields` | read | — (อ่านค่าตาม path) | 10 path · 6,000 ตัวอักษร |
| `query_data_source` | read | Data Source Registry | 50 รายการ |
| `validate_document` | read | ตัวตรวจเดิม (คำสั่ง/ข้อสอบ/แผน) | 50 รายการ |
| `parse_text` | read | parser เดิม (ข้อสอบ/แผน/กิจกรรม/หลักสูตร) | ข้อความเข้า 60,000 ตัวอักษร |
| `list_change_sets` | read | `listChangeSets` | 20 รายการ |
| `create_document_from_template` | draft | `createDocument` | 1 เอกสารใหม่ |
| `reuse_document` | draft | `reuseDocument` | 1 เอกสารใหม่ (ต้นฉบับไม่ถูกแก้) |
| `propose_intent` | propose | `proposeChangeSet` | 1 Change Set · 200 คำสั่ง |
| `propose_commands` | propose | `proposeChangeSet` | 1 Change Set · 200 คำสั่ง |

## 3. Recommended Integration Architecture

รายละเอียดและตารางเปรียบเทียบอยู่ใน [ADR-0028](../adr/0028-hermes-class-n-integration-architecture.md) สรุป:

| ชั้น | สิ่งที่ได้ | ต้องมี Hermes | ต้องมี migration |
|---|---|---|---|
| **0 Deterministic** | ผู้ช่วยในเว็บทำงานพื้นฐาน 28 intent ด้วยโค้ดเดิม ไม่ใช้เครดิต | ไม่ | ไม่ |
| **1 Document Tools ใน registry เดิม** (MCP Bridge) | Hermes/Telegram ทำงานเอกสารได้ ผลเป็น Change Set ในหน้าเว็บ | ใช่ (ที่มีอยู่) | ไม่ (ใช้ตาราง 0034) |
| **2 Authenticated Job Queue + worker** | แชตในหน้าเว็บ รู้บริบทหน้า หลายผู้ใช้ สตรีมสถานะ | ใช่ + API server บน loopback | **ใช่ — รออนุมัติ** |

เหตุผลหลัก: ไม่ต้องเปิดทางเข้าเครื่อง Hermes (ใช้ได้ทั้งบนเครื่องครูและ VPS), แก้ปัญหา "bridge มีตัวตนเดียว" โดยให้งานผูกกับผู้สั่ง,
ใช้ Supabase/Vercel เดิม ไม่เพิ่ม D1 ไม่สร้าง LLM backend และแต่ละชั้นส่งมอบคุณค่าได้เองถ้าชั้นถัดไปติดขัด
Direct API Gateway ไม่เลือกในระยะนี้ แต่สัญญาของคิวออกแบบให้สลับตัวขนส่งได้ภายหลัง

## 4. Authentication and Security Model

| ข้อกำหนด | กลไก | สถานะ |
|---|---|---|
| ตรวจสิทธิ์ผู้ใช้ทุกคำสั่ง | สร้างงานด้วย session ของผู้ใช้ (RPC + RLS); เครื่องมือทุกครั้งผ่าน Edge Function ที่ทำงานในนามผู้สั่งใต้ RLS | มีแล้วสำหรับ 12 เครื่องมือ · ออกแบบสำหรับคิว |
| ไม่เปิดเผย Gemini API key ใน Browser | key อยู่ใน Hermes เท่านั้น; Class N ไม่มี key ไม่มีโค้ดเรียกโมเดล; เบราว์เซอร์คุยกับ Supabase อย่างเดียว | ✅ เป็นจริงวันนี้ และคงไว้ |
| ไม่ใช้ Service Role ข้าม RLS | service role ใช้ตรวจ token และ (ใหม่) ตรวจ credential ของ worker/สถานะงานเท่านั้น; ข้อมูลแอปอ่านเขียนด้วยตัวตนของผู้สั่ง + claim `agent` | ✅ หลักเดิม · ⚠ วิธีออกตัวตนของผู้สั่งต้องพิสูจน์ใน 6B |
| Scoped tool permissions | `toolsFor(kind)` — งานแชตทั่วไปไม่มีเครื่องมือเอกสาร; งานเอกสารผูกเอกสารเดียว; เครื่องมือเขียน 6 ตัวเดิมอยู่เฉพาะงาน `classroom.assist` | สัญญา + test แล้ว |
| ตรวจ revision ก่อนใช้ Change Set | ข้อเสนอผูก `base_seq`; ยอมรับได้เมื่อ `base_seq = head_seq`; หน้าเว็บแสดง "ล้าสมัย" และความต่างเทียบฉบับปัจจุบัน | ✅ มีใน 0034 และหน้าเว็บ |
| ป้องกัน prompt injection จากเอกสารนำเข้า | (1) โครงสร้าง: เครื่องมือทำได้แค่เสนอ งานผูกเอกสารเดียว ตัวตน/งานไม่ผ่านมือโมเดล ไม่มีเครื่องมือลบ/ยอมรับ (2) เนื้อหาเอกสารห่อด้วย `wrapUntrusted` และเครื่องหมายปลอมถูกทำให้เป็นกลาง (3) ผู้ใช้เห็นความต่างก่อนยอมรับเสมอ (4) ชุดทดสอบเอกสารประสงค์ร้ายใน 6E | (2) มีโค้ด + test · ที่เหลือออกแบบแล้ว |
| เอกสารต้นฉบับไม่กลายเป็นคำสั่ง | บริบทเป็น pointer (`buildAssistantContext` ทิ้งทุกอย่างที่ไม่รู้จัก); ข้อความเอกสารเข้าโมเดลได้ทางผลของเครื่องมืออ่านเท่านั้น และอยู่ในซองข้อมูล | โค้ด + test แล้ว |
| ยืนยันก่อนแก้ข้อมูลจริง | เอกสาร: Change Set ต้องกดยอมรับ. ข้อมูลห้องเรียน (เครื่องมือเขียน 6 ตัวเดิม): เมื่อสั่งจากเว็บ ให้เป็น "คำขอดำเนินการ" ที่ผู้ใช้ยืนยันก่อน (เข้ากับชื่อ `agent_action_requests` ที่มีใน Production — ต้องดูโครงสร้าง) | เอกสาร ✅ · ห้องเรียน ❓ |
| Audit Log | `smart_doc_audit_log` + `actor_type` ใน revision (มีแล้ว); เพิ่มเหตุการณ์ของงาน (สร้าง/claim/เครื่องมือที่เรียก+hash ของ args/ผล/อนุมัติ) — ไม่เก็บเนื้อหาเอกสารซ้ำ | บางส่วน ✅ |
| Kill Switch | สามระดับ: flag ทั้งระบบ (แบบเดียวกับ `smart_doc_settings`, ปิดเป็นค่าเริ่มต้น) · เพิกถอน worker · ปิดรายผู้ใช้; ปิดแล้วชั้น 0 ยังใช้ได้ | ออกแบบ (ต้อง migration) |
| ไม่มี Scheduled Jobs/แจ้งเตือนอัตโนมัติ | งานเกิดจากการกดของผู้ใช้เท่านั้น; ไม่ใช้ `pg_cron`/`pg_net`; ปิด cron ของ Hermes ในโปรไฟล์ Class N; SQL ตรวจมีส่วน J แสดง extension ที่มีอยู่ | ออกแบบ |
| ขอบเขตของ agent ที่มีเครื่องมือระดับเครื่อง | API ของ Hermes ผูก loopback + `API_SERVER_KEY`; โปรไฟล์ Class N ปิด terminal/file/browser tools ถ้ารุ่นที่ใช้รองรับ | ❓ ต้องตรวจกับรุ่นจริง |

## 5. Document Tool Mapping

ความสามารถที่ขอ → เครื่องมือ → intent (จาก `CAPABILITY_INTENTS`; **ตัวหนา** = ต้องใช้โมเดลสำหรับถ้อยคำ ที่เหลือคอมไพล์ด้วยโค้ดฝั่งเซิร์ฟเวอร์):

| ความสามารถ | เครื่องมือ | intent / โมดูล |
|---|---|---|
| ค้นหาแม่แบบและเอกสารเดิม | `search_documents`, `search_templates` | — |
| สร้างฉบับร่าง | `create_document_from_template`, `reuse_document` | — |
| เปลี่ยนปีและวันที่ | `reuse_document`, `propose_intent` | `change_year`, `set_field` |
| ดึงข้อมูลบุคลากร | `query_data_source` | staff, org_units, signers (ทะเบียน 0035) |
| จัดวางคณะกรรมการ | `query_data_source`, `propose_intent` | `add_member`, `remove_member`, `move_member`, `replace_person`, `arrange_staff_by_units`, `renumber`, **`suggest_staff`** |
| เติมหน้าที่ | `propose_intent`, `propose_commands` | **`propose_duties`** (+ ข้อเสนอจากคำสั่งเดิมแบบไม่ใช้โมเดล: `committee/reuse.ts`) |
| ร่างข้อสอบ | `parse_text`, `propose_intent`, `propose_commands` | `exam.create`, `exam.add_question`, `exam.edit_question`, `exam.create_variant`, **`exam.adjust_difficulty`** |
| ตรวจสอบเฉลย | `validate_document`, `propose_intent` | `exam.check_answers` |
| แยกกิจกรรมจากข้อความรวม | `parse_text`, `propose_intent` | `lesson.import_activities`, **`lesson.structure_activities`** |
| ร่างแผนการจัดการเรียนรู้ | `propose_intent`, `propose_commands` | `lesson.apply_model`, `lesson.add_activity`, `lesson.move_activity`, `lesson.toggle_section`, `lesson.import_text`, `lesson.assessment_from_objectives`, **`lesson.draft_section`** |
| สร้างใบงานและ Rubric | `propose_intent`, `propose_commands` | `lesson.add_sheet`, `lesson.add_instrument` |
| ตรวจสอบเอกสาร | `validate_document`, `propose_intent` | `validate`, `find_residual_school_data`, `lesson.check`, `apply_fixes` |
| เสนอ Change Sets | `propose_intent`, `propose_commands`, `list_change_sets` | **`improve_language`**, `adapt_to_school` |

- intent ทั้งหมด 34 (ทั่วไป 16 · ข้อสอบ 6 · แผน 12): **28 ไม่ใช้โมเดล**, 6 ใช้โมเดลเฉพาะถ้อยคำ; `save_as_template` เป็นการตัดสินใจของผู้ใช้เท่านั้น
- `propose_commands` รับเฉพาะคำสั่งที่ `COMMAND_CATALOG` ระบุ `agentAllowed` (ไม่รวม `restore_revision`) และผ่าน reducer + schema เดิม
- ห้ามห่อ: `acceptChangeSet`, `finalize`, `cancel`, `deleteDraft`, `restoreRevision`, `recordVerification`, `importSourceFile`, `createTemplateDraft`, `updateMeta`, `executeCommands`
- ช่องว่างที่ต้องทำใน 6B (`KNOWN_GAPS`): intent นำเข้าข้อสอบจากข้อความ, intent ของ Committee Builder (จัดบทบาท เรียงลำดับ ใช้คำสั่งเดิม), handler ฝั่ง Edge Function ของเครื่องมืออ่าน 4 ตัว

## 6. UI Integration Proposal

**ผู้ช่วยตัวเดียว (Global Context-Aware Assistant)** — สถานะบทสนทนาอยู่ใน provider เดียวที่ app shell; ทุกที่แสดงผ่าน component เดียวกัน

- **ปุ่มลอยรูปหุ่นยนต์** ทุกหน้าของครู: ลากย้ายได้ (เมาส์ นิ้ว และแป้นลูกศร), จำตำแหน่งล่าสุดต่อผู้ใช้ใน `localStorage`, หนีบกลับเข้าจอเมื่อขนาดจอเปลี่ยน, เคารพ safe-area ของมือถือ, ไม่บังปุ่มหลักของหน้า (ค่าเริ่มต้นมุมล่างขวาเหนือแถบนำทาง)
- **แผงแชต** เปิด/ย่อโดยไม่เปลี่ยนหน้า: Desktop เป็นแผงลอย ~380 px ติดกับปุ่ม; Mobile เป็น bottom sheet เต็มความกว้าง; ปิดด้วย Esc; โฟกัสกลับที่ปุ่ม
- **ใน Document Workspace** โหมด "ให้ Hermes ช่วย" แสดงบทสนทนาเดียวกันในแผงข้างเอกสาร (แทน `HermesPanel` ปัจจุบัน) และปุ่มลอยย่อเป็นตัวบอกสถานะ — ไม่มีแชตสองชุด; `SelectionCard` เดิมกลายเป็นชิป "ข้อความที่เลือก" ของช่องพิมพ์
- **บริบทของหน้า**: แต่ละหน้าลงทะเบียนด้วย hook เดียว (`useAssistantContext`) → `buildAssistantContext` (route, feature, document id/revision/template version, ช่องที่แก้, ข้อความที่เลือก, classroom/subject, ปี/ภาคเรียน); ผู้ใช้เห็นชิปบริบทและลบออกได้ก่อนส่ง
- **สถานะ**: ออฟไลน์ (ใช้คำสั่งด่วนที่ไม่ใช้ AI ได้) · เข้าคิว · กำลังทำ (ชื่อขั้นตอนเป็นภาษาคน ไม่ใช่ชื่อเครื่องมือ) · มีข้อเสนอ · ผิดพลาด/หมดโควตา
- **ข้อเสนอการแก้ไข**: การ์ดสรุป + ปุ่ม "ดูความต่าง" เปิดหน้าตรวจ Change Set เดิม (ยอมรับ/ปฏิเสธ, ป้ายล้าสมัย) — ไม่มีปุ่มยอมรับอัตโนมัติ
- **คำสั่งด่วน (ชั้น 0)** เปลี่ยนตามหน้า: เอกสาร (เลื่อนปี ตรวจเอกสาร จัดเลข), แผนการสอน (วางกิจกรรม สร้างขั้นตามรูปแบบ), ข้อสอบ (ตรวจเฉลย สร้างชุด) — ทำทันทีด้วยโค้ดเดิม
- เปิดใช้ด้วย flag ฝั่งเว็บ + kill switch ฝั่งฐานข้อมูล; ปิดเป็นค่าเริ่มต้น; Demo Mode ใช้ตัวจำลองที่ตอบจากชั้น 0 เท่านั้น
- หน้า `/teacher/hermes` คงเป็นศูนย์ควบคุม (สถานะ worker จริง, รายการเครื่องมือ 12 + เอกสาร, ประวัติงานของตนเอง)

## 7. Token Optimization Plan

1. **Deterministic ก่อนเสมอ** — คำสั่งด่วนและ 28 intent ไม่เรียกโมเดล; เมื่อ Hermes เลือก `propose_intent` โมเดลใช้ token แค่การเลือก intent และพารามิเตอร์ การแปลงเป็นคำสั่งทำด้วยโค้ดฝั่งเซิร์ฟเวอร์
2. **บริบทเป็น pointer** — ≤ 8 KB ทั้งก้อน (ข้อความที่เลือก ≤ 2,000, ทั้งช่อง ≤ 4,000 ตัวอักษร); ไม่มีเอกสารทั้งฉบับในคำขอ
3. **อ่านเท่าที่ต้องใช้** — `get_document_outline` (≈ 2,000 ตัวอักษร) แล้ว `get_document_fields` เฉพาะ path; ทุกเครื่องมือมีเพดานผลลัพธ์ (ตาราง §2)
4. **ไม่ส่งซ้ำ** — ผลอ่านผูกกับ `document_id + revision`; ในบทสนทนาเดียวกันถ้า revision ไม่เปลี่ยน worker ส่งเฉพาะสิ่งที่ยังไม่เคยส่ง; การแก้ไขสื่อด้วยความต่างของ Change Set
5. **แยกชนิดงาน** — จัดการข้อมูล (ไม่ใช้โมเดล) · วิเคราะห์/ตรวจ (ตัวตรวจเดิม แล้วให้โมเดลอธิบายเฉพาะที่ผู้ใช้ถาม) · งานเขียน (โมเดล, จำกัดความยาวผลลัพธ์ตามช่อง)
6. **งบประมาณ** — ต่อคำขอ: เพดาน output token, จำนวนการเรียกเครื่องมือ (เริ่ม 8), เวลารวม; ต่อผู้ใช้ต่อวันและต่อโรงเรียนต่อเดือน; เกินงบ = หยุดและบอกผู้ใช้ ชั้น 0 ยังใช้ได้
7. **ติดตามการใช้** — worker รายงาน `usage` (input/output token, โมเดล, ผู้ให้บริการ) ต่องาน → ตารางการใช้ → หน้า `/teacher/hermes` และผู้ดูแล
8. **เผื่อผู้ให้บริการอื่น** — Class N เก็บแค่ป้ายชื่อโมเดล/ผู้ให้บริการในบันทึกการใช้; การเลือกโมเดลเป็นค่าตั้งของ Hermes (Gemini Flash เป็นหลัก) — ไม่ต้องซื้อ API เพิ่ม และเปลี่ยนได้โดยไม่แก้ Class N

## 8. Deployment Requirements

**Phase 6A:** ไม่มี — ไม่มีบริการ ไม่มี secret ไม่มี migration

| ระยะ | Supabase | เครื่อง Hermes | Vercel |
|---|---|---|---|
| 6B | deploy `teacher-agent-tools` รุ่นที่มี document tools (staging ก่อน); secret สำหรับออกตัวตน agent (ถ้าใช้วิธี JWT) | อัปเดต `mcp-bridge` (build ใหม่) | ไม่มี |
| 6C | **migration ใหม่ (รออนุมัติ)**: คิวงาน เหตุการณ์ worker การใช้ token kill switch — พร้อม precheck/postcheck/rollback; Edge Function `agent-jobs`; เปิด Realtime สำหรับตารางงาน | ติดตั้ง `hermes-worker` (Node process ขาออกอย่างเดียว); เปิด API server ของ Hermes บน 127.0.0.1 พร้อม key; ปิด cron; โปรไฟล์ Class N จำกัดเครื่องมือ | ไม่มี |
| 6D | — | — | env flag ของผู้ช่วย (Preview ก่อน) |
| 6E | ตารางการใช้/งบประมาณเริ่มบังคับ | ตั้งเพดานในฝั่ง Hermes ถ้ารองรับ | — |
| 6F | เปิด flag บน Production เมื่อเจ้าของอนุมัติ | runbook การหมุน credential และการกู้คืน | — |

ไม่ใช้ Cloudflare D1 · ไม่เปิดพอร์ตขาเข้า · ไม่มี scheduled job · ทุกอย่างทดสอบบน staging/local ก่อน (`scripts/verify-migrations-local.sh`)

## 9. สิ่งที่ต้องให้เจ้าของดำเนินการ

ก่อนเริ่ม 6B (ไม่มีข้อใดแก้ไขระบบ):

1. **รัน `supabase/diagnostics/agent_tables_inventory.sql`** ใน SQL Editor ของ Production (อ่านอย่างเดียว เป็น query เดียว ไม่อ่านแถวข้อมูล) แล้วส่งผล —
   เพื่อรู้โครงสร้างของ `agent_connections`, `agent_link_codes`, `agent_action_requests`, `agent_activity_log` และตัดสินว่าจะต่อยอดหรือสร้างใหม่
2. **บอกที่มาของตาราง `agent_*`**: ใครสร้าง ใช้กับอะไร (ผูกบัญชี Telegram? ยืนยันการเขียน?) และมี Edge Function ใน Production ที่ไม่อยู่ใน repo หรือไม่ (`supabase functions list`)
3. **ข้อมูล Hermes runtime**: ผล `hermes --version`; รันที่ใด (เครื่องครู / VPS) และเปิดตลอดหรือไม่; ครูหนึ่งคนหรือหลายคนใช้ Hermes ตัวเดียวกัน; สำเนา `config.yaml` ที่**ลบ secret แล้ว**
   (ส่วน model/provider, `mcp_servers`, แพลตฟอร์ม gateway, toolsets, cron)
4. **Telegram**: บอตอนุญาตผู้ใช้ด้วยวิธีใด (allowlist / รหัสจับคู่) และผูกกับบัญชี Class N อย่างไร
5. **API server ของ Hermes**: รุ่นที่ใช้มีหรือไม่ เปิดอยู่หรือไม่ (`curl http://127.0.0.1:8642/health` บนเครื่อง Hermes) — ถ้าไม่มี ชั้น 2 จะใช้วิธีสั่งทีละคำสั่งและไม่สตรีม
6. **Gemini Flash**: ชื่อโมเดลที่ตั้งไว้ เพดานเครดิต/โควตาต่อวัน และยอมรับหรือไม่ที่ข้อความเอกสาร (ข้อสอบ แผนการสอน รายชื่อบุคลากร) ถูกส่งไปผู้ให้บริการโมเดล —
   ถ้าไม่ ให้ระบุประเภทข้อมูลที่ห้ามส่ง (ออกแบบให้ `query_data_source` ไม่คืนข้อมูลนักเรียนแก่งานที่ใช้โมเดลได้)
7. **ตัดสินใจ**: (ก) ยอมรับสถาปัตยกรรมสามชั้นของ ADR-0028 หรือไม่ (ข) อนุญาตให้เตรียม migration ของคิวงานใน 6C (ยังไม่รัน) หรือไม่
   (ค) เครื่องมือเขียนข้อมูลห้องเรียน 6 ตัวเดิม เมื่อสั่งจากเว็บต้องยืนยันก่อนทุกครั้งหรือไม่ (แนะนำ: ต้อง)
8. (ไม่บังคับ) อนุญาตโฮสต์ `hermes-agent.nousresearch.com` ในสภาพแวดล้อมพัฒนา เพื่ออ่านเอกสารทางการของ Hermes โดยตรงแทนผลค้น

## 10. Phase 6B–6F Implementation Roadmap

| ระยะ | ส่งมอบ | เงื่อนไขผ่าน |
|---|---|---|
| **6B Document Tools** | เครื่องมือเอกสาร 12 ตัวใน `teacher-agent-tools` + `mcp-bridge` ตาม `tool-map.ts`; intent ที่ขาด (นำเข้าข้อสอบ, Committee Builder); spike ตัวตน agent ใต้ RLS (`smart_doc_actor`); แก้จำนวนเครื่องมือในหน้าเว็บ | test ของ registry/bridge; SQL test ว่า agent เสนอได้แต่ยอมรับไม่ได้; ทดลองผ่าน Telegram บน staging: "ใช้คำสั่งปีที่แล้ว เปลี่ยนเป็นปี 2570" ได้ Change Set ที่มีเฉพาะปี/วันที่ — ไม่ใช้ token สำหรับการแปลงคำสั่ง |
| **6C Job Queue & Worker** | migration คิวงาน (หรือการต่อยอด `agent_*`) + precheck/postcheck/rollback; Edge Function `agent-jobs`; `hermes-worker`; heartbeat; kill switch; audit ของงาน | รันบน local/staging; งานของผู้ใช้ ก เข้าถึงเอกสารของ ข ไม่ได้ (test); worker ตายแล้วงานกลับคิว; กดซ้ำไม่เกิดงานซ้ำ; ปิดสวิตช์แล้วงานใหม่ถูกปฏิเสธ |
| **6D Global Assistant UI** | ปุ่มลอยลากได้ + แผงแชต + บริบทของหน้า + รวมกับแผงใน Workspace + คำสั่งด่วนชั้น 0 + การ์ดข้อเสนอ; Demo Mode | Desktop/Mobile, คีย์บอร์ด, ไม่มี chatbot ซ้ำ, จำตำแหน่ง; ทำงานชั้น 0 ได้เมื่อ Hermes ออฟไลน์ |
| **6E LLM-backed intents** | เชื่อม 6 intent ที่ใช้โมเดล (เกลาภาษา ร่างหน้าที่ เสนอบุคลากร ปรับความยากข้อสอบ ร่างส่วนของแผน จัดโครงสร้างกิจกรรม) — **เรียก Gemini Flash จริงครั้งแรก**; งบ token และบันทึกการใช้; ชุดทดสอบ prompt injection | ผลเป็น Change Set เสมอ; เอกสารประสงค์ร้ายไม่ทำให้เกิดการกระทำนอกงาน; ไม่สร้างรหัสตัวชี้วัด/สมรรถนะ; ต้นทุนต่อคำสั่งอยู่ในงบ |
| **6F Hardening & Rollout** | โควตาและ rate limit, ระยะเก็บ log, การผูกบัญชี Telegram หลายครู, runbook, การเปิดบน Production ตามลำดับ | เจ้าของอนุมัติแต่ละขั้น; เปิด flag เฉพาะผู้ทดลองก่อน |

ลำดับนี้ทำให้ 6B ใช้ประโยชน์ได้ทันทีกับ Hermes/Telegram ที่มีอยู่โดยไม่มี migration และเลื่อนสิ่งที่ต้องอนุมัติ (migration, การเรียกโมเดลจริง, Production) ไปไว้ในขั้นที่แยกชัดเจน

---

### สิ่งที่ทำใน Phase 6A (ตรวจได้)

- `src/features/smart-documents/agent/tool-map.ts` — สัญญาเครื่องมือเอกสาร 12 ตัว, ชนิดงาน, intent ต่อความสามารถ, รายการห้ามห่อ, ช่องว่าง
- `src/features/smart-documents/agent/context.ts` — `AssistantContext`, `buildAssistantContext` (ขอบเขตขนาด, ทิ้งสิ่งที่ไม่รู้จัก), `wrapUntrusted`
- `src/features/smart-documents/agent/agent-contract.test.ts` — 14 ข้อ: เครื่องมือห่อเฉพาะ API ที่มีจริง; ไม่ห่อสิ่งต้องห้าม; ทุกความสามารถมีเครื่องมือ; ทุก intent ไปถึงได้; บริบทไม่รั่วข้อมูล/โทเคน; ซองข้อมูลปิดไม่ได้จากเนื้อหา
- `supabase/diagnostics/agent_tables_inventory.sql` — อ่านอย่างเดียว ทดลองกับ PostgreSQL 16 ในเครื่องแล้ว (ตารางจำลอง)
- [ADR-0028](../adr/0028-hermes-class-n-integration-architecture.md) และเอกสารนี้
