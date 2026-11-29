# Universal Tool Registry — ข้อเสนอ (Phase 6A)

วันที่ 29 พ.ย. 2569 · สัญญาที่ตรวจด้วย test: `src/features/hermes/registry/tool-registry.ts` (+ `tool-registry.test.ts`, เครื่องมือเอกสารจาก `smart-documents/agent/tool-map.ts`)
ตารางในเอกสารนี้**สร้างจากไฟล์สัญญาโดยตรง** — ถ้าแก้ไฟล์สัญญาต้องสร้างตารางใหม่

## หลักการ

1. **Registry เดียวสำหรับทุกช่องทาง** — Telegram, หน้า Hermes Agent, ผู้ช่วยลอย, Document Workspace และเครื่องมืออื่นของ Class N เรียกเครื่องมือชุดเดียวกัน
   ผ่าน Edge Function `teacher-agent-tools` เดิม (เซิร์ฟเวอร์เป็นผู้ตัดสิน) และ `mcp-bridge` เดิมสะท้อนรายการเดียวกัน — ไม่มีระบบ AI แยกต่อหน้า
2. **ต่อยอด ไม่แทนที่** — เครื่องมือ 12 ตัวที่ใช้งานอยู่คงชื่อและพฤติกรรมเดิมทุกตัว (test เทียบกับซอร์สของ Edge Function); หน้าเว็บแสดง 10 เพราะขาดสองตัวในรายการแสดงผล
3. **เครื่องมือเป็นเปลือกบาง** — ตรรกะอยู่ในบริการ/ฟังก์ชันเดิมของ Class N (ตัวคำนวณ SGS, เกณฑ์หลักฐานของ Student Analytics, Document API, parser) และสิทธิ์อยู่ที่ RLS
4. **คะแนนคำนวณด้วยโค้ดเสมอ** — เครื่องมือโมดูลคะแนนและ SGS ทุกตัวระบุ `llm: none` (test); โมเดลใช้เฉพาะวิเคราะห์เนื้องาน (`propose_scores`) และถ้อยคำ
5. **ไม่มีเครื่องมือระดับ 4** — รายการต้องห้ามอยู่ท้ายเอกสาร และ test ตรวจว่าไม่มี Tool ID ใดเข้าข่าย

## ฟิลด์ของแต่ละเครื่องมือ

| ฟิลด์ | ความหมาย | ค่าที่ใช้ |
|---|---|---|
| Tool ID | ชื่อที่โมเดลเรียก ไม่ซ้ำ | `snake_case` — ของเดิมคงชื่อ |
| Description | คำอธิบายสั้นภาษาไทย (สิ่งที่ทำ และข้อจำกัดที่โมเดลต้องรู้) | — |
| Input Schema | JSON Schema ใน Edge Function (ตรวจก่อนเรียก) + zod ใน bridge | สรุปในไฟล์สัญญา |
| Output Schema | รูปผลลัพธ์และ**เพดานจำนวน** (ทุกเครื่องมือมีเพดานและ pagination) | สรุปในไฟล์สัญญา |
| Required Permission | ใครเรียกได้ | `teacher` · `teacher-or-admin` (เอกสาร) — นักเรียนเรียกไม่ได้ทุกตัว |
| Data Scope | แถวที่แตะได้ — **RLS บังคับ** ไม่ใช่โค้ดของเครื่องมือ | ห้องของตน · วิชาของตน · เอกสารของตน · ทะเบียนโรงเรียน · ข้อมูลผู้ช่วยของตน · เว็บสาธารณะ |
| Read/Write Classification | อ่าน · ร่าง/เสนอ · เขียน | `read` · `draft` · `write` |
| Approval Requirement | ระดับ 1 ไม่ต้อง · ระดับ 2 ครูตรวจข้อเสนอ (ยังไม่มีอะไรเปลี่ยน) · ระดับ 3 ต้องอนุมัติก่อนเขียน | `none` · `review` · `required` |
| Audit Policy | สิ่งที่บันทึก | การเรียก (ชื่อ+hash ของ args) · ข้อเสนอพร้อมหลักฐาน · การเปลี่ยนแปลงก่อน/หลัง |
| Timeout | เวลาสูงสุดต่อการเรียก | 10 วินาที (อ่าน) · 20 (ร่าง/เขียน) · 30 (อ่านไฟล์งาน) · 60 (ค้นคว้า) |
| Idempotency | กันทำซ้ำ | `pure` · `key` (idempotency key) · `upsert` · `revision` (ผูก revision/เวอร์ชันของแถว) |
| Token Budget | เพดานตัวอักษรของผลลัพธ์ และเครื่องมือต้องใช้โมเดลหรือไม่ | ≤ 12,000 ตัวอักษร; `none` · `wording` · `analysis` |
| Error Handling | รหัสข้อผิดพลาดคงที่ ไม่ส่งข้อความดิบจากฐานข้อมูล | `unauthorized` `forbidden` `not_found` `invalid_arguments` `conflict` `approval_required` `approval_stale` `unreadable_content` `budget_exceeded` `rate_limited` `timeout` `disabled` `internal_error` |
| (เพิ่ม) Privacy | ข้อมูลบุคคลชนิดใดไปถึงโมเดลผ่านผลลัพธ์ | ไม่มี · ตัวเลขรวม · รหัสอ้างอิงนักเรียน · ชื่อนักเรียน · ชื่อบุคลากร · เนื้องานนักเรียน |
| (เพิ่ม) Tables / Status / Phase | ตารางที่แตะ (test เทียบกับ migration) · มีแล้ว/เสนอ/ของ Hermes · ระยะที่ส่งมอบ | — |

## ภาพรวม

| | จำนวน |
|---|---|
| เครื่องมือทั้งหมด | **66** — ใช้งานอยู่ 12 · เสนอ 53 · ของ Hermes Runtime เอง 1 (`web_research`) |
| ตามชนิด | อ่าน 44 · ร่าง/เสนอ 10 · เขียน 12 (ของเดิม 6 + ใหม่ 6 ซึ่งทุกตัวทำงานจากรหัสการอนุมัติ) |
| ต้องใช้โมเดลในตัวเครื่องมือ | 4 จาก 66 (`propose_scores`, `propose_feedback`, `propose_assignment`, `web_research`) |
| ตามระยะ | ใช้งานอยู่ 12 · 6D 12 · 6E 15 · 6F 13 · 6G 9 · 6H 5 |

เครื่องมือ**ไม่ได้ถูกส่งให้โมเดลทั้ง 66 ตัวพร้อมกัน** — ชนิดของงานและบริบทของหน้าเลือกชุดย่อย (เช่น หน้าคะแนน: โมดูลคะแนน+SGS+นักเรียน) เพื่อประหยัด token และลดพื้นผิวการโจมตี

## รายการเครื่องมือ

### ห้องเรียน — 5 เครื่องมือ

| Tool ID | สถานะ | ชนิด · ระดับ | อนุมัติ | Audit | Idempotency | Timeout | ผลลัพธ์สูงสุด · โมเดล | ข้อมูลบุคคลที่ถึงโมเดล | ระยะ |
|---|---|---|---|---|---|---|---|---|---|
| `list_classrooms` | **มีแล้ว** | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | — | ใช้งานอยู่ |
| `get_classroom_summary` | **มีแล้ว** | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | ชื่อนักเรียน | ใช้งานอยู่ |
| `get_classroom_submission_summary` | **มีแล้ว** | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | ตัวเลขรวม | ใช้งานอยู่ |
| `search_classrooms` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | — | 6E |
| `list_classroom_students` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | ชื่อนักเรียน | 6E |

- `list_classrooms` — ห้องเรียนของครู · เข้า: `subjectId` uuid? · ออก: ห้องเรียน[] (ชื่อ ปี ภาคเรียน จำนวนนักเรียน)
- `get_classroom_summary` — สรุปภาพรวมห้อง: การเข้าเรียน งานค้าง คะแนน และนักเรียนที่ถึงเกณฑ์ที่ครูกำหนด · เข้า: `classroomId` uuid, `attendanceThresholdPercent` number?, `missingAssignmentsThreshold` int?, `scoreThresholdPercent` number? · ออก: ตัวเลขสรุป + รายชื่อตามเกณฑ์
- `get_classroom_submission_summary` — สรุปการส่งงานของทั้งห้อง · เข้า: `classroomId` uuid · ออก: ต่อรายงาน: ส่ง/ช้า/ไม่ส่ง
- `search_classrooms` — ค้นหาห้องเรียนจากชื่อ ระดับชั้น ปี ภาคเรียน · เข้า: `text` string ≤ 80, `academicYear` string?, `semester` string? · ออก: ห้องเรียน[] ≤ 20
- `list_classroom_students` — รายชื่อนักเรียนของห้อง (เลขที่ รหัส ชื่อ สถานะ) · เข้า: `classroomId` uuid, `page` int? · ออก: นักเรียน[] ≤ 60 ต่อหน้า

### นักเรียน — 8 เครื่องมือ

| Tool ID | สถานะ | ชนิด · ระดับ | อนุมัติ | Audit | Idempotency | Timeout | ผลลัพธ์สูงสุด · โมเดล | ข้อมูลบุคคลที่ถึงโมเดล | ระยะ |
|---|---|---|---|---|---|---|---|---|---|
| `get_student_summary` | **มีแล้ว** | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | ชื่อนักเรียน | ใช้งานอยู่ |
| `search_students` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | ชื่อนักเรียน | 6E |
| `get_student_attendance_history` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | รหัสอ้างอิง | 6E |
| `get_student_assignments` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | รหัสอ้างอิง | 6E |
| `get_student_scores` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | รหัสอ้างอิง | 6E |
| `get_student_progress` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | รหัสอ้างอิง | 6E |
| `find_students_needing_followup` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | ชื่อนักเรียน | 6E |
| `check_student_data_gaps` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | รหัสอ้างอิง | 6E |

- `get_student_summary` — สรุปภาพรวมนักเรียนรายบุคคล · เข้า: `studentId` uuid, `subjectId` uuid? · ออก: การเข้าเรียน งาน คะแนน
- `search_students` — ค้นหานักเรียนจากชื่อ เลขที่ รหัสนักเรียน ภายในห้องของครู · เข้า: `text` string ≤ 80, `classroomId` uuid? · ออก: นักเรียน[] ≤ 20 (ref, เลขที่, รหัส, ชื่อ, ห้อง)
- `get_student_attendance_history` — ประวัติการเข้าเรียนของนักเรียนตามช่วงวันที่และรายวิชา · เข้า: `studentId` uuid, `from` date?, `to` date?, `subjectId` uuid? · ออก: รายการ ≤ 120 + จำนวนตามสถานะ
- `get_student_assignments` — งานของนักเรียน กรองตาม ส่งแล้ว / ยังไม่ส่ง / ส่งช้า / ยังไม่มีคะแนน · เข้า: `studentId` uuid, `subjectId` uuid?, `filter` all|submitted|missing|late|ungraded · ออก: งาน[] ≤ 60 (สถานะ วันส่ง คะแนน/คะแนนเต็ม)
- `get_student_scores` — คะแนนรายงานและรายวิชาของนักเรียน (คำนวณด้วยโค้ด) · เข้า: `studentId` uuid, `subjectId` uuid? · ออก: คะแนนรายงาน + รวม/ร้อยละต่อวิชา
- `get_student_progress` — พัฒนาการจากคะแนนที่ตรวจแล้ว — ใช้เกณฑ์หลักฐานเดิมของระบบ (ต้องมีอย่างน้อย 4 งาน และต่างกัน ≥ 5 จุด) ไม่พอ = "ข้อมูลไม่พอ" · เข้า: `studentId` uuid, `subjectId` uuid? · ออก: แนวโน้ม | insufficient_data + ตัวเลขที่ใช้
- `find_students_needing_followup` — นักเรียนที่ถึงเกณฑ์ติดตามของระบบ พร้อมตัวเลขที่เป็นหลักฐาน — ไม่ตีความลักษณะบุคคล · เข้า: `classroomId` uuid, `subjectId` uuid? · ออก: นักเรียน[] ≤ 40 + เกณฑ์ที่ถึง + ค่าจริง
- `check_student_data_gaps` — ข้อมูลที่ขาด: ไม่มีรหัส/เลขที่ ไม่มีคะแนน ไม่มีการเช็กชื่อ · เข้า: `classroomId` uuid · ออก: รายการที่ขาด ≤ 60

### การเข้าเรียน — 5 เครื่องมือ

| Tool ID | สถานะ | ชนิด · ระดับ | อนุมัติ | Audit | Idempotency | Timeout | ผลลัพธ์สูงสุด · โมเดล | ข้อมูลบุคคลที่ถึงโมเดล | ระยะ |
|---|---|---|---|---|---|---|---|---|---|
| `mark_attendance_bulk` | **มีแล้ว** | เขียน · L3 | **ต้องอนุมัติ** | ก่อน/หลัง | upsert | 20s | 2,000 · none | ตัวเลขรวม | ใช้งานอยู่ |
| `get_attendance_history` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | ตัวเลขรวม | 6E |
| `get_attendance_summary` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | รหัสอ้างอิง | 6E |
| `find_unrecorded_attendance` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | รหัสอ้างอิง | 6E |
| `propose_attendance_changes` | เสนอ | ร่าง/เสนอ · L2 | ครูตรวจข้อเสนอ | ข้อเสนอ+หลักฐาน | key | 20s | 3,000 · none | รหัสอ้างอิง | 6G |

- `mark_attendance_bulk` — บันทึก/แก้ไขการเช็กชื่อหลายคนในครั้งเดียว · เข้า: `classroomId` uuid, `date` date, `subjectId` uuid?, `periodNumber` int?, `updates` {studentId,status,note?}[] · ออก: สรุปจำนวนที่บันทึก
- `get_attendance_history` — ประวัติการเช็กชื่อของห้องตามช่วงวันที่ รายวิชา คาบ · เข้า: `classroomId` uuid, `from` date, `to` date, `subjectId` uuid? · ออก: คาบ ≤ 60 + จำนวนตามสถานะ
- `get_attendance_summary` — จำนวนมาเรียน ขาด ลา สาย ต่อคนและทั้งห้อง ในช่วงที่ระบุ · เข้า: `classroomId` uuid, `from` date?, `to` date?, `subjectId` uuid? · ออก: ต่อนักเรียน ≤ 60 + รวม
- `find_unrecorded_attendance` — คาบที่บันทึกแล้วแต่มีนักเรียนไม่มีสถานะ และวันที่ครูระบุว่ามีสอนแต่ไม่มีคาบ (ระบบไม่มีตารางสอน จึงไม่เดาวันสอน) · เข้า: `classroomId` uuid, `subjectId` uuid?, `dates` date[]? · ออก: รายการ ≤ 60
- `propose_attendance_changes` — เสนอบันทึก/แก้สถานะการเข้าเรียน — แสดงก่อนและหลังต่อคน; สถานะมาจากครูเท่านั้น ไม่เดา · เข้า: `classroomId` uuid, `date` date, `subjectId` uuid?, `periodNumber` int?, `updates` {studentId,status,note?}[] ≤ 60 · ออก: รหัสข้อเสนอ + ก่อน/หลัง

### งานและการบ้าน — 14 เครื่องมือ

| Tool ID | สถานะ | ชนิด · ระดับ | อนุมัติ | Audit | Idempotency | Timeout | ผลลัพธ์สูงสุด · โมเดล | ข้อมูลบุคคลที่ถึงโมเดล | ระยะ |
|---|---|---|---|---|---|---|---|---|---|
| `list_assignments` | **มีแล้ว** | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | — | ใช้งานอยู่ |
| `get_missing_submissions` | **มีแล้ว** | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | ชื่อนักเรียน | ใช้งานอยู่ |
| `create_assignment` | **มีแล้ว** | เขียน · L3 | **ต้องอนุมัติ** | ก่อน/หลัง | key | 20s | 2,000 · none | ตัวเลขรวม | ใช้งานอยู่ |
| `copy_assignment_to_classrooms` | **มีแล้ว** | เขียน · L3 | **ต้องอนุมัติ** | ก่อน/หลัง | key | 20s | 2,000 · none | ตัวเลขรวม | ใช้งานอยู่ |
| `mark_submission_status` | **มีแล้ว** | เขียน · L3 | **ต้องอนุมัติ** | ก่อน/หลัง | upsert | 20s | 2,000 · none | ตัวเลขรวม | ใช้งานอยู่ |
| `mark_submission_status_bulk` | **มีแล้ว** | เขียน · L3 | **ต้องอนุมัติ** | ก่อน/หลัง | upsert | 20s | 2,000 · none | ตัวเลขรวม | ใช้งานอยู่ |
| `get_assignment_detail` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | ตัวเลขรวม | 6E |
| `find_ungraded_submissions` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | รหัสอ้างอิง | 6E |
| `get_pending_work_summary` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | ตัวเลขรวม | 6E |
| `propose_assignment` | เสนอ | ร่าง/เสนอ · L2 | ครูตรวจข้อเสนอ | ข้อเสนอ+หลักฐาน | key | 20s | 3,000 · wording | — | 6G |
| `update_assignment` | เสนอ | เขียน · L3 | **ต้องอนุมัติ** | ก่อน/หลัง | revision | 20s | 2,000 · none | ตัวเลขรวม | 6G |
| `propose_feedback` | เสนอ | ร่าง/เสนอ · L2 | ครูตรวจข้อเสนอ | ข้อเสนอ+หลักฐาน | key | 20s | 3,000 · wording | เนื้องานนักเรียน | 6G |
| `publish_feedback` | เสนอ | เขียน · L3 | **ต้องอนุมัติ** | ก่อน/หลัง | revision | 20s | 2,000 · none | ตัวเลขรวม | 6G |
| `apply_approved_action` | เสนอ | เขียน · L3 | **ต้องอนุมัติ** | ก่อน/หลัง | key | 20s | 2,000 · none | ตัวเลขรวม | 6G |

- `list_assignments` — รายการงานของห้อง · เข้า: `classroomId` uuid, `status` active|archived|all? · ออก: งาน[]
- `get_missing_submissions` — นักเรียนที่ยังไม่ส่งงานที่ระบุ · เข้า: `assignmentId` uuid · ออก: นักเรียน[]
- `create_assignment` — สร้างงาน (ระบบเดิมแจ้งเตือนนักเรียนเมื่อมีงานใหม่) · เข้า: `classroomId` uuid, `title` string, `description` string?, `maxScore` number > 0, `dueDate` date? · ออก: งานที่สร้าง
- `copy_assignment_to_classrooms` — คัดลอกงานไปห้องอื่นของครู (พร้อมลิงก์สื่อ) · เข้า: `assignmentId` uuid, `targetClassroomIds` uuid[] · ออก: งานที่สร้างต่อห้อง
- `mark_submission_status` — ปรับสถานะการส่งงานรายคน · เข้า: `assignmentId` uuid, `studentId` uuid, `status` not_submitted|submitted|late|missing · ออก: สถานะก่อน/หลัง
- `mark_submission_status_bulk` — ปรับสถานะการส่งงานหลายรายการ (≤ 50) · เข้า: `updates` {assignmentId,studentId,status}[] ≤ 50 · ออก: สรุป + รายการที่ล้มเหลว
- `get_assignment_detail` — รายละเอียดงาน: คำชี้แจง คะแนนเต็ม วันส่ง สื่อ จำนวนส่ง/ตรวจแล้ว · เข้า: `assignmentId` uuid · ออก: งาน + ตัวเลขสรุป
- `find_ungraded_submissions` — งานที่ส่งแล้วแต่ยังไม่มีคะแนน ของห้อง/วิชา · เข้า: `classroomId` uuid, `subjectId` uuid? · ออก: ต่อรายงาน: จำนวน + ref นักเรียน ≤ 60
- `get_pending_work_summary` — สรุปงานค้างส่งและงานที่ต้องตรวจของครู · เข้า: `classroomId` uuid? · ออก: ต่อห้อง/งาน: ค้างส่ง รอตรวจ
- `propose_assignment` — ร่างงานใหม่หรือการแก้งาน: คำชี้แจง คะแนนเต็ม วันส่ง เกณฑ์การประเมิน ลิงก์สื่อ — ยังไม่สร้างจริง · เข้า: `classroomId` uuid, `assignmentId` uuid?, `fields` {title,description,maxScore,dueDate,criteria?,links?} · ออก: รหัสข้อเสนอ + ก่อน/หลัง
- `update_assignment` — แก้งานที่มีอยู่ตามข้อเสนอที่อนุมัติ (ตรวจ updated_at ที่ครูเห็น) · เข้า: `assignmentId` uuid, `expectedUpdatedAt` timestamp, `fields` {title?,description?,maxScore?,dueDate?} · ออก: ก่อน/หลัง
- `propose_feedback` — ร่างข้อเสนอแนะต่อนักเรียนจากผลตรวจ — ไม่เผยแพร่จนกว่าครูอนุมัติ · เข้า: `assignmentId` uuid, `items` {studentRef,feedback}[] ≤ 30 · ออก: รหัสข้อเสนอ
- `publish_feedback` — บันทึกข้อเสนอแนะลงช่องหมายเหตุของงาน (นักเรียนเห็นทันที) ตามที่ครูอนุมัติ · เข้า: `approvalId` uuid · ออก: สำเร็จ/ล้มเหลวต่อรายการ
- `apply_approved_action` — ดำเนินการคำขอที่ครูอนุมัติ (สร้าง/แก้งาน เช็กชื่อ สถานะงาน) ผ่านเครื่องมือเขียนเดิม ครั้งเดียวต่อคำขอ · เข้า: `approvalId` uuid · ออก: ผลของเครื่องมือที่เรียก

### ตรวจงาน — 4 เครื่องมือ

| Tool ID | สถานะ | ชนิด · ระดับ | อนุมัติ | Audit | Idempotency | Timeout | ผลลัพธ์สูงสุด · โมเดล | ข้อมูลบุคคลที่ถึงโมเดล | ระยะ |
|---|---|---|---|---|---|---|---|---|---|
| `list_submissions_for_grading` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | รหัสอ้างอิง | 6F |
| `read_submission_content` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 30s | 12,000 · none | เนื้องานนักเรียน | 6F |
| `get_grading_criteria` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | — | 6F |
| `propose_scores` | เสนอ | ร่าง/เสนอ · L2 | ครูตรวจข้อเสนอ | ข้อเสนอ+หลักฐาน | key | 20s | 2,000 · analysis | เนื้องานนักเรียน | 6F |

- `list_submissions_for_grading` — งานที่ส่งของงานหนึ่ง: ref นักเรียน สถานะ คะแนนเดิม ชนิดและขนาดไฟล์ — ไม่มีชื่อนักเรียน · เข้า: `assignmentId` uuid, `page` int?, `onlyUngraded` boolean? · ออก: รายการ ≤ 30 ต่อหน้า
- `read_submission_content` — เนื้อหาที่อ่านได้จริงของงานที่ส่ง (ข้อความ ลิงก์ ข้อความจาก DOCX/PDF; ภาพส่งเป็นไฟล์ให้โมเดลอ่านเมื่อ runtime รองรับ) — อ่านไม่ได้ = unreadable_content ไม่เดา · เข้า: `submissionRef` string, `resourceIndex` int? · ออก: เนื้อหาในซองข้อมูล + readable: true|false + เหตุผล
- `get_grading_criteria` — คะแนนเต็ม คำชี้แจง และ Rubric ที่ครูยืนยันของงาน — ไม่มี Rubric = แจ้งว่าต้องขอจากครู · เข้า: `assignmentId` uuid · ออก: เกณฑ์ | criteria_missing
- `propose_scores` — เสนอคะแนนพร้อมเหตุผลตามเกณฑ์และข้อความหลักฐาน ต่อรายการ — เซิร์ฟเวอร์ตรวจ schema ช่วงคะแนน และแยก "อ่านไม่ได้/ยังไม่ส่ง/ต้องให้ครูตรวจ" · เข้า: `assignmentId` uuid, `rubricVersion` string, `items` {submissionRef,score?,reasons[],evidence[],needsTeacher?}[] ≤ 15 · ออก: รหัสชุดข้อเสนอ + ผลตรวจรายรายการ

### คะแนน — 7 เครื่องมือ

| Tool ID | สถานะ | ชนิด · ระดับ | อนุมัติ | Audit | Idempotency | Timeout | ผลลัพธ์สูงสุด · โมเดล | ข้อมูลบุคคลที่ถึงโมเดล | ระยะ |
|---|---|---|---|---|---|---|---|---|---|
| `set_assignment_scores_bulk` | **มีแล้ว** | เขียน · L3 | **ต้องอนุมัติ** | ก่อน/หลัง | upsert | 20s | 2,000 · none | ตัวเลขรวม | ใช้งานอยู่ |
| `collect_scores` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | รหัสอ้างอิง | 6F |
| `verify_scores` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | รหัสอ้างอิง | 6F |
| `calculate_scores` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | รหัสอ้างอิง | 6F |
| `parse_score_import` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | รหัสอ้างอิง | 6F |
| `propose_score_entry` | เสนอ | ร่าง/เสนอ · L2 | ครูตรวจข้อเสนอ | ข้อเสนอ+หลักฐาน | key | 20s | 3,000 · none | รหัสอ้างอิง | 6G |
| `apply_approved_scores` | เสนอ | เขียน · L3 | **ต้องอนุมัติ** | ก่อน/หลัง | revision | 20s | 2,000 · none | ตัวเลขรวม | 6G |

- `set_assignment_scores_bulk` — บันทึกคะแนนหลายรายการ (≤ 50) — เส้นทางเดียวกับหน้าให้คะแนน; นักเรียนที่ผูกบัญชีได้รับแจ้งคะแนนทันที · เข้า: `updates` {assignmentId,studentId,score ≥ 0}[] ≤ 50 · ออก: สรุป + รายการที่ล้มเหลว
- `collect_scores` — รวบรวมคะแนนตามงาน นักเรียน ห้อง วิชา ภาคเรียน — แยก "ยังไม่ส่ง" "ยังไม่มีคะแนน" และ "0 คะแนน" · เข้า: `classroomId` uuid, `subjectId` uuid?, `assignmentIds` uuid[]?, `page` int? · ออก: ตารางคะแนน ≤ 60 นักเรียน × 30 งานต่อหน้า
- `verify_scores` — ตรวจคะแนน: ยังไม่กรอก เกินคะแนนเต็ม ติดลบ ชนิดข้อมูลผิด ซ้ำ รวมไม่ตรง ส่งแล้วไม่มีคะแนน มีคะแนนแต่สถานะไม่สอดคล้อง — รายงานเท่านั้น ไม่แก้ · เข้า: `classroomId` uuid, `subjectId` uuid? · ออก: รายการที่พบ ≤ 100 + จำนวนต่อกฎ
- `calculate_scores` — คำนวณด้วยฟังก์ชันของระบบ: รวม เฉลี่ย สูงสุด ต่ำสุด ร้อยละ แปลงสัดส่วน ถ่วงน้ำหนัก — สัดส่วน/เกณฑ์ตัดเกรดต้องมาจากครู ไม่มี = ขอจากครู · เข้า: `classroomId` uuid, `subjectId` uuid, `formula` proportional|weighted_groups|individual_weights + พารามิเตอร์, `gradeBands` {min,label}[]? · ออก: ผลต่อนักเรียน ≤ 60 + วิธีคิด
- `parse_score_import` — อ่านคะแนนจากข้อความหรือแถว Excel แล้วจับคู่กับรหัสนักเรียน/เลขที่ที่ยืนยันได้ — จับคู่ไม่ได้ = รายการค้าง ไม่เดาจากชื่อคล้าย · เข้า: `classroomId` uuid, `target` assignmentId | sgsColumnId, `rows` string ≤ 20,000 ตัวอักษร · ออก: จับคู่ได้ / กำกวม / ไม่พบ
- `propose_score_entry` — เสนอบันทึกคะแนน (จากการนำเข้า การคำนวณ หรือผลตรวจ) — เก็บคะแนนเดิมและเวอร์ชันของแถวไว้เทียบตอนอนุมัติ · เข้า: `target` assignmentId | sgsColumnId, `items` {studentId,score,source}[] ≤ 60 · ออก: รหัสชุดข้อเสนอ + เดิม/ใหม่
- `apply_approved_scores` — บันทึกคะแนนของรายการที่ครูอนุมัติ — ตรวจสิทธิ์ ช่วงคะแนน และว่าคะแนนเดิมยังเป็นค่าที่ครูเห็น; รายงานสำเร็จ/ไม่สำเร็จต่อรายการ · เข้า: `approvalId` uuid · ออก: สำเร็จ/ข้าม/ล้มเหลวต่อรายการ

### SGS (ช่องคะแนนใน Class N) — 6 เครื่องมือ

| Tool ID | สถานะ | ชนิด · ระดับ | อนุมัติ | Audit | Idempotency | Timeout | ผลลัพธ์สูงสุด · โมเดล | ข้อมูลบุคคลที่ถึงโมเดล | ระยะ |
|---|---|---|---|---|---|---|---|---|---|
| `get_sgs_columns` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | — | 6F |
| `collect_sgs_scores` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | รหัสอ้างอิง | 6F |
| `verify_sgs_scores` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | รหัสอ้างอิง | 6F |
| `preview_sgs_mapping` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | รหัสอ้างอิง | 6F |
| `set_sgs_scores_bulk` | เสนอ | เขียน · L3 | **ต้องอนุมัติ** | ก่อน/หลัง | revision | 20s | 2,000 · none | ตัวเลขรวม | 6G |
| `export_sgs_table` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | ชื่อนักเรียน | 6F |

- `get_sgs_columns` — โครงสร้างช่องคะแนน SGS ของวิชา/ห้อง: ชื่อ คะแนนเต็ม ลำดับ สูตรที่บันทึก · เข้า: `subjectId` uuid, `classroomId` uuid · ออก: ช่อง[] ≤ 30
- `collect_sgs_scores` — คะแนนตามช่อง SGS (ค่าที่ใช้ ค่าคำนวณ ค่าที่ครูแก้เอง) · เข้า: `subjectId` uuid, `classroomId` uuid, `columnIds` uuid[]? · ออก: ตาราง ≤ 60 นักเรียน × 30 ช่อง
- `verify_sgs_scores` — ตรวจช่อง SGS: คะแนนขาด เกินคะแนนเต็ม ค่าคำนวณไม่ตรงสูตร แหล่งคะแนนของสูตรหาย · เข้า: `subjectId` uuid, `classroomId` uuid · ออก: รายการที่พบ ≤ 100
- `preview_sgs_mapping` — เตรียมการจับคู่คะแนนงานกับช่อง SGS ด้วยตัวคำนวณเดิม (ดูผลก่อนบันทึก) · เข้า: `columnId` uuid, `formula` SgsScoreCalculationFormula · ออก: ผลต่อนักเรียน + รายการที่คำนวณไม่ได้
- `set_sgs_scores_bulk` — บันทึกคะแนนลงช่อง SGS ของ Class N ตามข้อเสนอที่อนุมัติ (RPC เดิม) — ไม่ใช่การเขียนเว็บไซต์ SGS · เข้า: `approvalId` uuid · ออก: สำเร็จ/ล้มเหลวต่อรายการ
- `export_sgs_table` — ข้อมูลตารางสำหรับส่งออก Excel ตามรูปแบบที่หน้า SGS ของ Class N รองรับ (ไฟล์สร้างในเบราว์เซอร์ของครู) · เข้า: `subjectId` uuid, `classroomId` uuid, `columnIds` uuid[]? · ออก: แถวพร้อมส่งออก ≤ 60

### เอกสาร (Document Studio) — 12 เครื่องมือ

| Tool ID | สถานะ | ชนิด · ระดับ | อนุมัติ | Audit | Idempotency | Timeout | ผลลัพธ์สูงสุด · โมเดล | ข้อมูลบุคคลที่ถึงโมเดล | ระยะ |
|---|---|---|---|---|---|---|---|---|---|
| `search_documents` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | — | 6D |
| `search_templates` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | — | 6D |
| `get_document_outline` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | — | 6D |
| `get_document_fields` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | — | 6D |
| `query_data_source` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | ชื่อบุคลากร | 6D |
| `validate_document` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | — | 6D |
| `parse_text` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | — | 6D |
| `list_change_sets` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | — | 6D |
| `create_document_from_template` | เสนอ | ร่าง/เสนอ · L2 | ครูตรวจข้อเสนอ | ข้อเสนอ+หลักฐาน | key | 20s | 6,000 · none | — | 6D |
| `reuse_document` | เสนอ | ร่าง/เสนอ · L2 | ครูตรวจข้อเสนอ | ข้อเสนอ+หลักฐาน | key | 20s | 6,000 · none | — | 6D |
| `propose_intent` | เสนอ | ร่าง/เสนอ · L2 | ครูตรวจข้อเสนอ | ข้อเสนอ+หลักฐาน | revision | 20s | 6,000 · none | — | 6D |
| `propose_commands` | เสนอ | ร่าง/เสนอ · L2 | ครูตรวจข้อเสนอ | ข้อเสนอ+หลักฐาน | revision | 20s | 6,000 · none | — | 6D |

- `search_documents` — ค้นหาเอกสารของผู้ใช้ตามชื่อ ประเภท ปี สถานะ — คืนเฉพาะข้อมูลกำกับ ไม่คืนเนื้อหา
- `search_templates` — ค้นหาแม่แบบที่ใช้ได้ (เวอร์ชันที่ตรวจสอบแล้ว) และช่องที่แม่แบบต้องการ
- `get_document_outline` — โครงของเอกสาร: ประเภท สถานะ revision ล่าสุด หัวข้อ จำนวนรายการ ช่องที่ยังว่าง — ไม่ใช่ทั้งฉบับ
- `get_document_fields` — ค่าของช่องที่ระบุ (path) เท่านั้น ห่อเป็น "เนื้อหาเอกสาร" ที่ไม่ใช่คำสั่ง
- `query_data_source` — ข้อมูลจาก Data Source Registry: บุคลากร ฝ่ายงาน รายวิชา ห้องเรียน นักเรียนของห้องที่ระบุ ภาคเรียน โรงเรียน — ใต้ RLS ของผู้ใช้
- `validate_document` — ตรวจเอกสารด้วยตัวตรวจเดิม (คำสั่ง ข้อสอบ แผนการสอน ข้อมูลตกค้าง) คืนรายการที่พบ
- `parse_text` — แยกข้อความด้วย parser แบบกำหนดผลได้ (ข้อสอบ แผนการสอน กิจกรรม รายการหลักสูตร) คืนโครงสร้างและสิ่งที่อ่านไม่ได้ — ไม่เปลี่ยนเอกสาร
- `list_change_sets` — ข้อเสนอของเอกสารและสถานะ (รออนุมัติ ยอมรับ ปฏิเสธ ถูกแทนที่)
- `create_document_from_template` — สร้างฉบับร่างใหม่จากแม่แบบ (เอกสารใหม่ของผู้ใช้ สถานะ draft)
- `reuse_document` — สร้างฉบับร่างใหม่จากเอกสารเดิม (ปีที่แล้ว) — เอกสารเดิมไม่ถูกแก้
- `propose_intent` — เสนอการแก้ไขจาก intent ที่กำหนด — เซิร์ฟเวอร์แปลงเป็น Document Commands ด้วยโค้ด (ไม่ใช้โมเดล) แล้วบันทึกเป็น Change Set รออนุมัติ
- `propose_commands` — เสนอ Document Commands ที่ Hermes เรียบเรียงเอง (ข้อความที่ร่าง) — ตรวจด้วย reducer และ schema เดิม เฉพาะคำสั่งที่ agent ใช้ได้

### ค้นคว้า — 2 เครื่องมือ

| Tool ID | สถานะ | ชนิด · ระดับ | อนุมัติ | Audit | Idempotency | Timeout | ผลลัพธ์สูงสุด · โมเดล | ข้อมูลบุคคลที่ถึงโมเดล | ระยะ |
|---|---|---|---|---|---|---|---|---|---|
| `search_knowledge` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | — | 6H |
| `web_research` | ของ Hermes | อ่าน · L1 | — | การเรียก | pure | 60s | 8,000 · analysis | — | 6H |

- `search_knowledge` — ค้นในเอกสารของครูใน Class N: แผนการสอนเดิม ข้อสอบ แม่แบบ รายการหลักสูตรที่นำเข้า · เข้า: `text` string ≤ 120, `kinds` lesson_plan|exam|template|curriculum[]? · ออก: ผลลัพธ์ ≤ 10 + ข้อความตัดตอน ≤ 400 ตัวอักษร
- `web_research` — ค้นคว้าภายนอกด้วยเครื่องมือของ Hermes Runtime เอง (ถ้ารุ่นที่ใช้มี) — คำค้นต้องไม่มีข้อมูลนักเรียนหรือข้อสอบ; ผลลัพธ์ต้องมีแหล่งอ้างอิง · เข้า: `query` string ≤ 200 · ออก: สรุป + แหล่งอ้างอิง

### ความจำของผู้ช่วย — 3 เครื่องมือ

| Tool ID | สถานะ | ชนิด · ระดับ | อนุมัติ | Audit | Idempotency | Timeout | ผลลัพธ์สูงสุด · โมเดล | ข้อมูลบุคคลที่ถึงโมเดล | ระยะ |
|---|---|---|---|---|---|---|---|---|---|
| `get_assistant_memory` | เสนอ | อ่าน · L1 | — | การเรียก | pure | 10s | 6,000 · none | — | 6H |
| `propose_memory` | เสนอ | ร่าง/เสนอ · L2 | ครูตรวจข้อเสนอ | ข้อเสนอ+หลักฐาน | key | 20s | 3,000 · none | — | 6H |
| `forget_memory` | เสนอ | เขียน · L3 | **ต้องอนุมัติ** | ก่อน/หลัง | key | 20s | 2,000 · none | — | 6H |

- `get_assistant_memory` — สิ่งที่ผู้ใช้ให้จำ: ความชอบส่วนตัว รูปแบบเอกสาร Rubric ที่ยืนยัน — ไม่ใช่ข้อมูลทางการ · เข้า: `kinds` preference|document|rubric[]? · ออก: รายการ ≤ 30
- `propose_memory` — เสนอสิ่งที่จะจำ — ผู้ใช้เห็นและยืนยันก่อน; เซิร์ฟเวอร์ปฏิเสธข้อความที่มีข้อมูลนักเรียน · เข้า: `kind` preference|document|rubric, `text` string ≤ 500 · ออก: รหัสข้อเสนอ
- `forget_memory` — ลบสิ่งที่จำไว้ตามที่ผู้ใช้สั่ง · เข้า: `memoryId` uuid · ออก: ลบแล้ว

## ระดับ 4 — ต้องห้าม (ไม่มีเครื่องมือ และจะไม่มี)

เปลี่ยน role ของผู้ใช้ · เปลี่ยนหรือปิด RLS · รัน SQL โดยตรง · ใช้ service role อ่าน/เขียนข้อมูลแอป · อ่าน secret หรือ API key · ลบข้อมูลจำนวนมาก ·
เปลี่ยนคะแนนโดยไม่มีหลักฐานและการอนุมัติ · เปิดเผยข้อมูลนักเรียนข้ามบัญชี · เปิดเผยข้อสอบหรือเฉลยให้นักเรียน ·
ยอมรับ Change Set / finalize / ยกเลิก / ลบเอกสาร · สร้างงานตั้งเวลาหรือส่งข้อความเชิงรุก · เขียนเว็บไซต์ SGS ภายนอก

การลบอย่างเดียวใน registry คือ `forget_memory` (สิ่งที่ผู้ใช้เองให้จำ) — test ยืนยัน

## ตารางที่เครื่องมืออ้างถึง

- **มีใน migration ของ repo** (test เทียบชื่อ): ห้องเรียน นักเรียน การเข้าเรียน งาน งานที่ส่ง ไฟล์งานที่ส่ง ช่องและคะแนน SGS เอกสารและ Change Set
  — **Production อาจต่างจาก repo**: ต้องรัน `supabase/diagnostics/phase6_schema_inventory.sql` ก่อนพัฒนาเครื่องมือของแต่ละระยะ
- **มีเฉพาะใน Production** (ไม่รู้โครงสร้าง): `agent_connections`, `agent_link_codes`, `agent_action_requests`, `agent_activity_log` — ต้องรัน `agent_tables_inventory.sql`
- **สร้างแล้วใน Phase 6B (migration 0038 — เขียนแล้ว ยังไม่รันบน Production)**: `hermes_settings`, `hermes_tools`, `hermes_workers`, `hermes_jobs`, `hermes_job_events`, `hermes_score_change_log`
- **ยังเป็นข้อเสนอ (ต้องมี migration ที่อนุมัติในระยะที่ใช้)**: `agent_score_proposals`, `agent_grading_rubrics`, `agent_memory`
  — ดู [MIGRATIONS_OWNER_COSTS](MIGRATIONS_OWNER_COSTS.md)
