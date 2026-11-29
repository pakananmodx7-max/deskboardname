# Phase 6A — Universal Architecture Audit (Universal Hermes AI Secretary)

วันที่ 29 พ.ย. 2569 · branch `feature/universal-smart-documents` · การตัดสินใจ: [ADR-0028](../adr/0028-hermes-class-n-integration-architecture.md)

Phase 6A เป็นการสำรวจและออกแบบ: ไม่ติดตั้งบริการ ไม่เรียก Gemini Flash ไม่มี migration ไม่แตะ Production ไม่เปิด flag ไม่แก้ Document Engine หรือ Builder
สิ่งที่เพิ่มนอกจากเอกสารคือ**สัญญาที่ตรวจด้วย test** (ไม่ถูกเรียกใช้ในแอป) และ SQL อ่านอย่างเดียวสองไฟล์

ระดับความเชื่อมั่น: **✅ ตรวจแล้ว** = อ่านจากโค้ด/migration ใน repo หรือรัน test · **📄 เอกสารสาธารณะ** = ผลค้นเอกสาร Hermes Agent (อ่านหน้าทางการจาก sandbox ไม่ได้) ยังไม่ยืนยันกับเครื่องจริง ·
**❓ ต้องขอข้อมูล** = ไม่มีใน repo · สิ่งที่ตรวจจาก repo เป็น "สิ่งที่ repo คาดหวัง" — **Production ต้องยืนยันด้วย SQL ตรวจ** เพราะเคยมี schema drift

## เอกสารของ Phase 6A

| # | สิ่งที่ขอ (ข้อ 18) | เอกสาร |
|---|---|---|
| 1–5 | สำรวจโค้ด เครื่องมือเดิม runtime ระบบคะแนน/SGS วิธีเชื่อมจากเว็บ | เอกสารนี้ §1–§4 |
| 6 | Tool Registry Proposal ทุกโมดูล | [TOOL_REGISTRY](TOOL_REGISTRY.md) + `src/features/hermes/registry/tool-registry.ts` |
| 7 | Permission Matrix | [PERMISSION_MATRIX](PERMISSION_MATRIX.md) |
| 8 | Architecture Diagram | [ARCHITECTURE](ARCHITECTURE.md) |
| 9 | Data Flow ตรวจงานและให้คะแนน | [GRADING_DATA_FLOW](GRADING_DATA_FLOW.md) |
| 10 | UI Wireframe: Floating Hermes, Score Review | [UI_WIREFRAMES](UI_WIREFRAMES.md) |
| 11 | Security Threat Model | [THREAT_MODEL](THREAT_MODEL.md) |
| 12 | Acceptance Criteria 6B–6H | [ACCEPTANCE_6B_6H](ACCEPTANCE_6B_6H.md) |
| 13–15 | Migration ที่จำเป็น · สิ่งที่เจ้าของต้องทำ · ค่าใช้จ่ายและข้อจำกัด · blocker และวิธีตรวจ | [MIGRATIONS_OWNER_COSTS](MIGRATIONS_OWNER_COSTS.md) |

---

## 1. Hermes Runtime, MCP Bridge และการยืนยันตัวตน

| หัวข้อ | สิ่งที่พบ | ระดับ |
|---|---|---|
| **Hermes Agent Runtime** | โปรแกรมภายนอก ไม่อยู่ใน repo; README ของ bridge อ้าง "Hermes v0.21.2" และ `config.yaml` ที่มี `mcp_servers` (ตัวอย่าง path เป็น Windows) และระบุเองว่า**ยังไม่ได้ตรวจกับ schema จริง** — **เข้าถึง runtime จริงจากที่นี่ไม่ได้ (blocker B1)** | ✅ ข้อความใน repo · ❓ ที่เหลือ |
| **MCP Bridge** | `mcp-bridge/` — MCP **stdio** server (Node ≥ 18.17) ที่ Hermes รันเป็น process ลูก; ลงทะเบียนเครื่องมือ 12 ตัว; ไม่มี logic ธุรกิจ — ส่งต่อ `POST /functions/v1/teacher-agent-tools`; มีชุดทดสอบของแพ็กเกจเอง 124 กรณี (นับจากไฟล์ — ไม่ได้รันในรอบนี้เพราะ bridge ไม่ถูกแก้) | ✅ |
| **ตัวตนของ bridge** | เข้าสู่ระบบ Supabase Auth เป็น**ครูหนึ่งบัญชี** (อีเมล+รหัสผ่าน หรือ refresh token ใน env ของ Hermes); ต่ออายุเอง; ไม่อ่าน service role; ลบสิ่งที่คล้าย JWT ออกจาก log | ✅ |
| **Edge Function** | `requireTeacherContext`: ตรวจ JWT (service role ใช้**เฉพาะตรวจ token**) → `profiles.role = 'teacher'` → เครื่องมือใช้ client ของผู้เรียก จึงอยู่ใต้ RLS เดียวกับเว็บ; registry ตายตัว; ตรวจ args ก่อนเรียก; รหัสข้อผิดพลาดคงที่ | ✅ |
| **Tool permissions** | ไม่มีเครื่องมือลบ ไม่มี SQL/ตารางตามใจ ไม่มี Storage; **ยังไม่มี**สิทธิ์ต่อเครื่องมือรายผู้ใช้/รายงาน | ✅ |
| **การยืนยันก่อนเขียน** | หน้าเว็บบอกว่าเครื่องมือเขียน "ถูกทำเครื่องหมายให้ต้องยืนยัน" — ในโค้ดคือ **MCP annotation + คำนำ `[WRITE …]`** ให้ client ถามเอง; **Edge Function เขียนทันที** ไม่มีการตรวจการอนุมัติฝั่งเซิร์ฟเวอร์ใน repo | ✅ (ช่องว่าง — แก้ใน 6G) · ❓ พฤติกรรมจริงของ Hermes/Telegram |
| **`agent_connections`, `agent_link_codes`, `agent_action_requests`, `agent_activity_log`** | มีใน Production (พบโดย `0034_precheck` 28 พ.ย. 2569, เปิด RLS) — **ไม่ได้สร้างจาก repo นี้ทุก branch**; ไม่มีโค้ดใดใน repo อ้างถึง | ✅ ว่ามีอยู่ · ❓ โครงสร้าง ผู้ใช้งาน |
| **Hermes Runtime API** | API server แบบ OpenAI-compatible (`API_SERVER_ENABLED`, `API_SERVER_KEY`, พอร์ต 8642 ผูก 127.0.0.1, `/v1/chat/completions`, `/v1/models`, `/health`, `/api/sessions/*`), SSE พร้อมเหตุการณ์ `hermes.tool.progress` | 📄 · ❓ รุ่นที่ติดตั้งมีและเปิดหรือไม่ |
| **ช่องทางรับคำสั่ง** | ใน repo: Telegram เท่านั้น และไม่มีชื่อบอต/ลิงก์ในโค้ด | ✅ · ❓ แพลตฟอร์มที่เปิดจริง |
| **Gemini Flash** | ตั้งค่าในฝั่ง Hermes ทั้งหมด; **Class N ไม่มี API key ของโมเดลและไม่มีโค้ดเรียกโมเดล** | ✅ ฝั่ง Class N · ❓ รุ่น โควตา |
| **Session / Streaming / Memory** | Class N: เครื่องมือไร้สถานะ ไม่มีสตรีม ไม่มีความจำของ agent. Hermes: มี session และความจำในเครื่องของตน | ✅ / 📄 · ❓ ความจำแยกต่อผู้ใช้หรือไม่ |
| **เว็บ ↔ Hermes** | ไม่มีการเชื่อมต่อ: หน้า `/teacher/hermes` เป็นข้อมูลคงที่และระบุว่าตรวจสถานะไม่ได้; แผง Hermes ใน Document Workspace แสดง "ยังไม่เชื่อมต่อ" | ✅ |
| **Vercel** | static SPA ล้วน ไม่มี serverless function — งานฝั่งเซิร์ฟเวอร์อยู่ที่ Supabase Edge Functions | ✅ |

## 2. เครื่องมือ Hermes เดิม

หน้า Hermes Agent แสดง **10** รายการ (อ่าน 5 เขียน 5) — registry ของ Edge Function และ bridge มี **12** (อ่าน 6 เขียน 6): หน้าเว็บขาด `get_classroom_submission_summary` และ `set_assignment_scores_bulk` (✅ test `tool-registry.test.ts` อ่านซอร์สของ Edge Function โดยตรง)

| # | เครื่องมือ | ชนิด | implementation ที่ตรวจ |
|---|---|---|---|
| 1 | `list_classrooms` | อ่าน | ห้องของครู (+ กรองตามวิชา) |
| 2 | `list_assignments` | อ่าน | ตามห้อง; active / archived / all |
| 3 | `get_missing_submissions` | อ่าน | นักเรียนที่ยังไม่ส่งงานที่ระบุ |
| 4 | `get_classroom_summary` | อ่าน | การเข้าเรียน งานค้าง คะแนน ตามเกณฑ์ที่ส่งมา (ค่าเริ่มต้น 80 % / 2 งาน / 50 %) |
| 5 | `get_student_summary` | อ่าน | รายบุคคล (+ จำกัดวิชา) |
| 6 | `get_classroom_submission_summary` | อ่าน | สรุปการส่งงานทั้งห้อง — **ไม่แสดงในหน้าเว็บ** |
| 7 | `create_assignment` | เขียน | insert `assignments` ใต้ RLS; ไม่ idempotent; trigger แจ้งนักเรียน |
| 8 | `copy_assignment_to_classrooms` | เขียน | คัดลอกงาน + ลิงก์สื่อ; ไม่คัดลอกงานที่ส่ง |
| 9 | `mark_attendance_bulk` | เขียน | RPC `save_attendance_session` (upsert) |
| 10 | `mark_submission_status` | เขียน | upsert สถานะ; ตรวจว่านักเรียนอยู่ในห้องของงาน |
| 11 | `mark_submission_status_bulk` | เขียน | ≤ 50 รายการ; ล้มเหลวรายรายการไม่ล้มทั้งชุด; คืนสรุปย่อ |
| 12 | `set_assignment_scores_bulk` | เขียน | ≤ 50 รายการ; 0 เป็นคะแนนจริง; เส้นทางเดียวกับหน้าให้คะแนน — **ไม่แสดงในหน้าเว็บ** |

ทั้ง 12 ตัวคงอยู่ใน registry ที่เสนอด้วยชื่อและพฤติกรรมเดิม (test) — ไม่มีการลบหรือลดความสามารถ

## 3. ระบบคะแนน งานที่ส่ง การเข้าเรียน และ SGS (จาก migration และบริการใน repo)

| เรื่อง | สิ่งที่พบ | ผลต่อการออกแบบ |
|---|---|---|
| งาน | `assignments` มีคำชี้แจง คะแนนเต็ม วันส่ง `submission_deadline` `late_policy` — **ไม่มี Rubric ไม่มีประเภทงาน** | Rubric ต้องเก็บใหม่ (migration 6F); กลางภาค/ปลายภาคแยกได้ผ่านช่อง SGS หรือกลุ่มของสูตรเท่านั้น |
| คะแนนงาน | `assignment_submissions.score` numeric ≥ 0 ว่างได้; trigger กันเกินคะแนนเต็ม (0007) | "ยังไม่มีคะแนน" (ว่าง) แยกจาก 0 ได้จริง |
| **ผลข้างเคียงของการบันทึกคะแนน** | trigger 0029: นักเรียนที่ผูกบัญชี**ได้รับแจ้งคะแนนทันที**; `note` นักเรียนอ่านได้; สร้างงาน = แจ้งนักเรียน; **ไม่มีสถานะคะแนนร่าง** | ข้อเสนอคะแนนต้องอยู่นอกตารางจริงจนกว่าจะอนุมัติ; หน้ายืนยันต้องบอกผลข้างเคียง |
| ประวัติ | `assignment_submission_events` บันทึกการเปลี่ยน**สถานะ**; **ไม่มีบันทึกการเปลี่ยนคะแนน** | audit ของคะแนนต้องสร้าง (6G) |
| งานที่ส่ง | ข้อความ · ลิงก์ https · ไฟล์ใน bucket ส่วนตัว `submission-files` (≤ 25 MiB; PDF DOCX PPTX XLSX JPEG PNG WebP ZIP) เปิดด้วย signed URL ใต้ RLS | อ่านได้จริงตามชนิด — ดู [GRADING_DATA_FLOW §3](GRADING_DATA_FLOW.md); ระบบ**ยังไม่มีตัวสกัดข้อความ PDF** |
| การเข้าเรียน | `attendance_sessions` (ห้อง วิชา วันที่ คาบ) + `attendance_records` (present late leave absent); RPC `save_attendance_session` | **ไม่มีตารางสอน** → "ยังไม่ได้เช็กชื่อ" บอกได้เฉพาะที่ข้อมูลยืนยัน ไม่เดาวันสอน |
| การวิเคราะห์นักเรียน | `student-analytics-service.ts` มีเกณฑ์หลักฐานตายตัว (ต่างจากค่าเฉลี่ย ≥ 5 จุด, ขาด ≥ 3 ครั้ง, แนวโน้มต้องมี ≥ 4 งาน) และไม่ติดป้ายเมื่อไม่ถึงเกณฑ์ | เครื่องมือ "ควรติดตาม/พัฒนาการ" ใช้เกณฑ์เดิมและแสดงตัวเลข — ไม่ตีความบุคคล |
| ช่องคะแนน SGS ใน Class N | `sgs_score_columns` (ชื่อ คะแนนเต็ม ลำดับ `calculation_formula`) · `sgs_scores` (`score` `calculated_score` `override_score`) · RPC 3 ตัว | เครื่องมือ SGS อ่าน/ตรวจ/เตรียมการจับคู่บนตารางเดิม |
| ตัวคำนวณ | `sgs-score-calculation-service.ts` (ฟังก์ชันล้วน): สัดส่วน ถ่วงน้ำหนักกลุ่ม/รายงาน นโยบายคะแนนขาด ปัดเศษ ตรวจผลหลังบันทึก | ใช้เป็นตัวคำนวณของ `calculate_scores` — โมเดลไม่คำนวณ |
| เกณฑ์ตัดเกรด/สัดส่วนรายวิชา | **ไม่พบการเก็บในระบบ** | ต้องถามครู (หรือจำเมื่อครูยืนยัน) — ไม่สมมติ |
| ส่งออก | ไลบรารี `xlsx` และตัวสร้างตาราง SGS (CSV/ตารางส่งออก) มีอยู่ | ส่งออก Excel ทำในเบราว์เซอร์ของครูด้วยของเดิม |
| เว็บไซต์ SGS | `sgs-bridge/` = ส่วนขยาย Chrome ต้นแบบ **dry-run** ใช้ในแท็บ SGS ของครูเอง ไม่มีการเขียนอัตโนมัติ | **Hermes ไม่มีและต้องไม่อ้างการเชื่อมต่อเว็บไซต์ SGS** |
| Drift ที่รู้แล้ว | Production ไม่มีตารางของ 0012 และ `app_settings` (0028); 0036 ยังไม่ติดตั้ง; มี `agent_*` นอก repo | ทุกระยะเริ่มด้วย `phase6_schema_inventory.sql`; registry ไม่อ้างตารางที่ขาด (test) |

## 4. วิธีเชื่อม Hermes จากหน้าเว็บ

เปรียบเทียบ Direct API Gateway / Authenticated Job Queue / MCP Bridge ใน [ARCHITECTURE §6](ARCHITECTURE.md) และ ADR-0028 — สรุป:

- **ชั้น 0** คำสั่ง deterministic ในเว็บ (ไม่มี Hermes ไม่มีโมเดล) · **ชั้น 1** Universal Tool Registry ใน Edge Function เดิม + bridge เดิม (Telegram ใช้ได้ทันที) ·
  **ชั้น 2** คิวงานที่ยืนยันตัวตน + `hermes-worker` ที่คุยกับ Hermes ทาง loopback · **ชั้น 3** การอนุมัติและการดำเนินการ
- ไม่เปิด API ของ Hermes สู่อินเทอร์เน็ตในระยะนี้ (ใช้ได้แม้ Hermes อยู่บนเครื่องครู; ไม่มีพอร์ตขาเข้า); ตัวขนส่งสุดท้ายเลือกใน 6B "ตามความสามารถจริงของ Runtime" หลังได้ข้อมูลจากเจ้าของ
- ใช้ Supabase/Vercel เดิม · ไม่เพิ่ม D1/R2 · ไม่สร้าง LLM backend หรือ Agent Runtime ใหม่ · ไม่ปิด Telegram Gateway หรือ MCP Bridge เดิม

## 5. Tool Registry (สรุป)

66 เครื่องมือ: ใช้งานอยู่ 12 · เสนอ 53 · ของ Hermes Runtime 1 — อ่าน 44 · ร่าง/เสนอ 10 · เขียน 12 — **62 ตัวไม่ใช้โมเดล**
โมดูล: ห้องเรียน 5 · นักเรียน 8 · การเข้าเรียน 5 · งาน 14 · ตรวจงาน 4 · คะแนน 7 · SGS 6 · เอกสาร 12 · ค้นคว้า 2 · ความจำ 3
ทุกเครื่องมือระบุ Tool ID, Description, Input/Output Schema, Permission, Data Scope, Read/Write, Approval, Audit, Timeout, Idempotency, Token Budget, Error Handling — รายละเอียดใน [TOOL_REGISTRY](TOOL_REGISTRY.md)

## 6. ความจำ การแจ้งเตือน และต้นทุน (หลักการ)

- **ความจำ** สี่ชนิดแยกกัน: ความชอบส่วนตัว · ความจำเอกสาร/Rubric ที่ยืนยัน · บริบทของงาน (ชั่วคราว) · ข้อมูลทางการ (**ไม่จำ** ค้นจากฐานข้อมูลทุกครั้ง) —
  เก็บในตารางของ Class N ต่อผู้ใช้ (ตรวจ แก้ ลบได้) ไม่ใช่ไฟล์ความจำร่วมของ Hermes; ไม่เก็บข้อมูลนักเรียน
- **ไม่มีการแจ้งเตือนอัตโนมัติ**: ไม่มีเครื่องมือสร้างงานตั้งเวลา ไม่ใช้ `pg_cron`/`pg_net` ไม่กู้คืนงานที่ลบ; งานในคิวเกิดจากคำสั่งของผู้ใช้และตอบกลับที่งานนั้นเท่านั้น —
  แต่**ระบบเดิมมี trigger แจ้งนักเรียนเมื่อบันทึกคะแนน/สร้างงาน** ซึ่งจะเกิดเมื่อครูอนุมัติการเขียน (หน้ายืนยันต้องบอก)
- **ต้นทุน**: deterministic ก่อน · บริบทเป็น pointer ≤ 8 KB · เพดานผลลัพธ์และ pagination ทุกเครื่องมือ · ชุดตรวจงาน ≤ 15 · ไม่ตรวจซ้ำงานที่ไม่เปลี่ยน · ลองใหม่เฉพาะที่ล้มเหลว ·
  งบ token ต่องาน/ผู้ใช้/โรงเรียน · ยกเลิกได้ · ติดตามการใช้เมื่อ runtime รายงาน — ประมาณการใน [MIGRATIONS_OWNER_COSTS §4](MIGRATIONS_OWNER_COSTS.md)

## 7. Roadmap (ตามที่เจ้าของกำหนด) และสิ่งที่ 6A ชี้ให้เห็น

| ระยะ | ส่งมอบ | สิ่งที่ต้องมีก่อน |
|---|---|---|
| **6B Secure Integration Gateway** | คิวงาน + Edge Function + worker (หรือ Direct API ตามผลตรวจ runtime); ตัวตน agent ใต้ RLS; kill switch; heartbeat | ข้อมูล runtime และผล SQL จากเจ้าของ · **อนุญาตเขียน migration** · อนุมัติก่อนติดตั้ง worker |
| **6C Global Floating Hermes Assistant** | ปุ่มลอย แผงแชต session/สถานะเดียวกับ Document Workspace บริบทของหน้า | 6B (ชั้น 0 และ UI ทำได้ก่อนด้วย Demo Mode) |
| **6D Document Intelligence** | เครื่องมือเอกสาร 12 ตัว + Committee/Exam/Lesson Builder | ไม่มี migration |
| **6E Student, Classroom & Assignment** | เครื่องมืออ่าน 15 ตัว | ยืนยันคอลัมน์จริงของ Production |
| **6F AI Grading & Score Management** | อ่านงาน เสนอคะแนน รวบรวม/ตรวจ/คำนวณคะแนน SGS Score Review Workspace | migration ข้อเสนอคะแนน/Rubric · นโยบายข้อมูลที่ส่งโมเดล · ยืนยันการอ่านไฟล์/ภาพ · **เรียก Gemini Flash จริงครั้งแรกในระยะที่มีงานเขียน/วิเคราะห์ (6D/6F) เมื่อเจ้าของอนุญาต** |
| **6G Approved Data Execution** | การอนุมัติฝั่งเซิร์ฟเวอร์ รายรายการ/เป็นชุด ตรวจ revision audit | migration การอนุมัติ/audit (ต่อยอด `agent_*` ถ้าเหมาะ) |
| **6H Memory, Research, Security & Optimization** | ความจำ ค้นคว้า งบ token การทดสอบความปลอดภัยทั้งระบบ runbook | migration ความจำ |

ข้อสังเกตเรื่องลำดับ: เครื่องมืออ่านของ 6D/6E **ไม่ขึ้นกับ 6B** (ทำงานผ่าน bridge/Telegram เดิมได้ทันที) — ถ้า migration ของ 6B รออนุมัตินาน สามารถเริ่ม 6D/6E คู่ขนานโดยไม่เสียงาน
เกณฑ์ผ่านของแต่ละระยะ: [ACCEPTANCE_6B_6H](ACCEPTANCE_6B_6H.md)

## 8. สิ่งที่ทำใน Phase 6A (ตรวจได้)

| ไฟล์ | สาระ | การตรวจ |
|---|---|---|
| `src/features/hermes/registry/tool-registry.ts` | Universal Tool Registry 66 เครื่องมือ (ข้อเสนอ ไม่ถูกเรียกใช้ในแอป) | 10 test: ตรงกับเครื่องมือที่ deploy 12 ตัว; ฟิลด์ครบ; ระดับ↔การอนุมัติ; คะแนนไม่ใช้โมเดล; ตรวจงานไม่มีชื่อนักเรียน; ตารางมีจริงใน migration; ไม่มีเครื่องมือต้องห้าม |
| `src/features/smart-documents/agent/tool-map.ts` | สัญญาเครื่องมือเอกสาร 12 ตัว ชนิดงาน intent ต่อความสามารถ | 8 test กับ Document API, command catalog, intent catalog |
| `src/features/smart-documents/agent/context.ts` | บริบทของหน้า (pointer ≤ 8 KB: route, feature, ห้อง, วิชา, นักเรียน, งาน, ช่องคะแนน, เอกสาร+revision, ช่อง, ข้อความที่เลือก, ปี, ภาคเรียน) และซองข้อมูลกัน prompt injection | 7 test: ไม่รั่วข้อมูล/โทเคน; ขอบเขตขนาด; ซองปิดไม่ได้จากเนื้อหา |
| `supabase/diagnostics/agent_tables_inventory.sql` | โครงสร้างตาราง `agent_*` (อ่านอย่างเดียว query เดียว) | รันกับ PostgreSQL 16 ในเครื่อง |
| `supabase/diagnostics/phase6_schema_inventory.sql` | เทียบตาราง/คอลัมน์/ฟังก์ชัน/trigger/bucket ที่เครื่องมือพึ่งกับฐานจริง | replay เต็ม: ทุกแถว ok; ฐานรูปแบบ Production + คอลัมน์ที่ลบ: รายงาน drift ถูกต้อง |
| เอกสาร 8 ฉบับใน `docs/smart-documents/phase6/` + ADR-0028 | — | แผนภาพ Mermaid 6 ภาพ render ผ่าน |

## 9. ก่อนเริ่ม Phase 6B

1. เจ้าของรัน SQL ตรวจสองไฟล์และตรวจ Hermes runtime ตาม [MIGRATIONS_OWNER_COSTS §3](MIGRATIONS_OWNER_COSTS.md)
2. เจ้าของตัดสิน D1–D8 (สถาปัตยกรรม · อนุญาตเขียน migration · ข้อมูลที่ส่งโมเดล · Telegram · audit · Hermes ร่วม/แยก · ติดตั้ง worker)
3. จากผลข้อ 1: ยืนยันตัวขนส่งของ 6B, ตัดสินว่าจะต่อยอดตาราง `agent_*` เดิมหรือสร้างใหม่, และนำ DDL ของตารางนั้นเข้า repo เป็น baseline
