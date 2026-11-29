import { DOCUMENT_TOOLS } from '../../smart-documents/agent/tool-map.ts'

/**
 * Universal Tool Registry — PROPOSAL (Phase 6A, docs/smart-documents/phase6/
 * TOOL_REGISTRY.md). One list of every tool Hermes may use in Class N,
 * whatever the channel: Telegram, the Hermes Agent page, the floating
 * assistant, the Document Workspace.
 *
 * Nothing imports this at runtime yet: it is the contract Phases 6B–6H
 * implement in the existing `teacher-agent-tools` Edge Function registry
 * (the server stays the authority) and mirror in `mcp-bridge`. Tests check
 * it against what exists today — the 12 deployed tools, the tables of the
 * repository's migrations, the document tool map — so the proposal cannot
 * drift from the code it describes.
 *
 * `status: 'existing'` tools keep their names and behaviour; nothing here
 * removes or narrows one of them.
 */

export type Module = 'classroom' | 'student' | 'attendance' | 'assignment' | 'grading' | 'scores' | 'sgs' | 'documents' | 'research' | 'memory'

/** Level 1 read · Level 2 draft · Level 3 execute with approval. Level 4 is the restricted list below: no tool exists for it. */
export type Level = 1 | 2 | 3

export type ErrorCode =
  | 'unauthorized' | 'forbidden' | 'not_found' | 'invalid_arguments' | 'conflict' | 'approval_required' | 'approval_stale'
  | 'unreadable_content' | 'budget_exceeded' | 'rate_limited' | 'timeout' | 'disabled' | 'internal_error'

export interface ToolSpec {
  /** Tool ID — the name the model calls; existing tools keep theirs */
  id: string
  module: Module
  description: string
  /** Input Schema, summarised: parameter → type and bound (the implementation holds the JSON Schema) */
  input: Record<string, string>
  /** Output Schema, summarised, with its bound */
  output: string
  /** Required Permission: who may call it */
  permission: 'teacher' | 'teacher-or-admin'
  /** Data Scope: which rows it can ever touch — enforced by RLS, not by the tool */
  scope: 'own-classrooms' | 'own-subjects' | 'own-documents' | 'school-directory' | 'own-assistant-data' | 'public-web'
  /** Read/Write Classification */
  access: 'read' | 'draft' | 'write'
  level: Level
  /** Approval Requirement: none · the user reviews a proposal (nothing official changed) · the user must approve before the write runs */
  approval: 'none' | 'review' | 'required'
  /** Audit Policy: the call is logged · the proposal is stored with its evidence · the change is logged with before/after */
  audit: 'access' | 'proposal' | 'change'
  timeoutMs: number
  /** Idempotency: no effect · an idempotency key · an upsert · bound to a revision / row version */
  idempotency: 'pure' | 'key' | 'upsert' | 'revision'
  /** Token Budget: the most the result may return, and whether a model is needed for the tool's own work */
  tokenBudget: { resultChars: number; llm: 'none' | 'wording' | 'analysis' }
  /** what of a person reaches the model through this tool's result */
  privacy: 'none' | 'aggregates' | 'student-refs' | 'student-names' | 'staff-names' | 'student-work'
  /** Error Handling: the codes it can return (never a raw database error) */
  errors: ErrorCode[]
  /** tables it reads or writes */
  tables: string[]
  status: 'existing' | 'proposed' | 'runtime'
  /** the phase that delivers it */
  phase: 'deployed' | '6D' | '6E' | '6F' | '6G' | '6H'
}

const COMMON: ErrorCode[] = ['unauthorized', 'forbidden', 'not_found', 'invalid_arguments', 'rate_limited', 'timeout', 'disabled', 'internal_error']

type Base = Pick<ToolSpec, 'id' | 'module' | 'description' | 'input' | 'output' | 'tables' | 'phase'> & Partial<ToolSpec>

const read = (t: Base): ToolSpec => ({
  permission: 'teacher', scope: 'own-classrooms', access: 'read', level: 1, approval: 'none', audit: 'access', timeoutMs: 10_000, idempotency: 'pure',
  tokenBudget: { resultChars: 6000, llm: 'none' }, privacy: 'student-refs', errors: COMMON, status: 'proposed', ...t,
})
const draft = (t: Base): ToolSpec => ({
  permission: 'teacher', scope: 'own-classrooms', access: 'draft', level: 2, approval: 'review', audit: 'proposal', timeoutMs: 20_000, idempotency: 'key',
  tokenBudget: { resultChars: 3000, llm: 'none' }, privacy: 'student-refs', errors: [...COMMON, 'conflict', 'budget_exceeded'], status: 'proposed', ...t,
})
const write = (t: Base): ToolSpec => ({
  permission: 'teacher', scope: 'own-classrooms', access: 'write', level: 3, approval: 'required', audit: 'change', timeoutMs: 20_000, idempotency: 'upsert',
  tokenBudget: { resultChars: 2000, llm: 'none' }, privacy: 'aggregates', errors: [...COMMON, 'conflict', 'approval_required', 'approval_stale'], status: 'proposed', ...t,
})

const ROSTER = ['classrooms', 'classroom_students', 'students']
const WORK = ['assignments', 'assignment_submissions']

export const TOOL_REGISTRY: ToolSpec[] = [
  // ── classroom ──
  read({ id: 'list_classrooms', module: 'classroom', status: 'existing', phase: 'deployed', description: 'ห้องเรียนของครู', input: { subjectId: 'uuid?' }, output: 'ห้องเรียน[] (ชื่อ ปี ภาคเรียน จำนวนนักเรียน)', tables: ['classrooms', 'subject_classrooms'], privacy: 'none' }),
  read({ id: 'get_classroom_summary', module: 'classroom', status: 'existing', phase: 'deployed', description: 'สรุปภาพรวมห้อง: การเข้าเรียน งานค้าง คะแนน และนักเรียนที่ถึงเกณฑ์ที่ครูกำหนด', input: { classroomId: 'uuid', attendanceThresholdPercent: 'number?', missingAssignmentsThreshold: 'int?', scoreThresholdPercent: 'number?' }, output: 'ตัวเลขสรุป + รายชื่อตามเกณฑ์', tables: [...ROSTER, ...WORK, 'attendance_sessions', 'attendance_records'], privacy: 'student-names' }),
  read({ id: 'get_classroom_submission_summary', module: 'classroom', status: 'existing', phase: 'deployed', description: 'สรุปการส่งงานของทั้งห้อง', input: { classroomId: 'uuid' }, output: 'ต่อรายงาน: ส่ง/ช้า/ไม่ส่ง', tables: [...ROSTER, ...WORK], privacy: 'aggregates' }),
  read({ id: 'search_classrooms', module: 'classroom', phase: '6E', description: 'ค้นหาห้องเรียนจากชื่อ ระดับชั้น ปี ภาคเรียน', input: { text: 'string ≤ 80', academicYear: 'string?', semester: 'string?' }, output: 'ห้องเรียน[] ≤ 20', tables: ['classrooms'], privacy: 'none' }),
  read({ id: 'list_classroom_students', module: 'classroom', phase: '6E', description: 'รายชื่อนักเรียนของห้อง (เลขที่ รหัส ชื่อ สถานะ)', input: { classroomId: 'uuid', page: 'int?' }, output: 'นักเรียน[] ≤ 60 ต่อหน้า', tables: ROSTER, privacy: 'student-names' }),

  // ── student ──
  read({ id: 'get_student_summary', module: 'student', status: 'existing', phase: 'deployed', description: 'สรุปภาพรวมนักเรียนรายบุคคล', input: { studentId: 'uuid', subjectId: 'uuid?' }, output: 'การเข้าเรียน งาน คะแนน', tables: [...ROSTER, ...WORK, 'attendance_sessions', 'attendance_records'], privacy: 'student-names' }),
  read({ id: 'search_students', module: 'student', phase: '6E', description: 'ค้นหานักเรียนจากชื่อ เลขที่ รหัสนักเรียน ภายในห้องของครู', input: { text: 'string ≤ 80', classroomId: 'uuid?' }, output: 'นักเรียน[] ≤ 20 (ref, เลขที่, รหัส, ชื่อ, ห้อง)', tables: ROSTER, privacy: 'student-names' }),
  read({ id: 'get_student_attendance_history', module: 'student', phase: '6E', description: 'ประวัติการเข้าเรียนของนักเรียนตามช่วงวันที่และรายวิชา', input: { studentId: 'uuid', from: 'date?', to: 'date?', subjectId: 'uuid?' }, output: 'รายการ ≤ 120 + จำนวนตามสถานะ', tables: ['attendance_sessions', 'attendance_records', 'students'] }),
  read({ id: 'get_student_assignments', module: 'student', phase: '6E', description: 'งานของนักเรียน กรองตาม ส่งแล้ว / ยังไม่ส่ง / ส่งช้า / ยังไม่มีคะแนน', input: { studentId: 'uuid', subjectId: 'uuid?', filter: 'all|submitted|missing|late|ungraded' }, output: 'งาน[] ≤ 60 (สถานะ วันส่ง คะแนน/คะแนนเต็ม)', tables: [...WORK, 'students'] }),
  read({ id: 'get_student_scores', module: 'student', phase: '6E', description: 'คะแนนรายงานและรายวิชาของนักเรียน (คำนวณด้วยโค้ด)', input: { studentId: 'uuid', subjectId: 'uuid?' }, output: 'คะแนนรายงาน + รวม/ร้อยละต่อวิชา', tables: [...WORK, 'students', 'subjects'] }),
  read({ id: 'get_student_progress', module: 'student', phase: '6E', description: 'พัฒนาการจากคะแนนที่ตรวจแล้ว — ใช้เกณฑ์หลักฐานเดิมของระบบ (ต้องมีอย่างน้อย 4 งาน และต่างกัน ≥ 5 จุด) ไม่พอ = "ข้อมูลไม่พอ"', input: { studentId: 'uuid', subjectId: 'uuid?' }, output: 'แนวโน้ม | insufficient_data + ตัวเลขที่ใช้', tables: [...WORK, 'students'] }),
  read({ id: 'find_students_needing_followup', module: 'student', phase: '6E', description: 'นักเรียนที่ถึงเกณฑ์ติดตามของระบบ พร้อมตัวเลขที่เป็นหลักฐาน — ไม่ตีความลักษณะบุคคล', input: { classroomId: 'uuid', subjectId: 'uuid?' }, output: 'นักเรียน[] ≤ 40 + เกณฑ์ที่ถึง + ค่าจริง', tables: [...ROSTER, ...WORK, 'attendance_sessions', 'attendance_records'], privacy: 'student-names' }),
  read({ id: 'check_student_data_gaps', module: 'student', phase: '6E', description: 'ข้อมูลที่ขาด: ไม่มีรหัส/เลขที่ ไม่มีคะแนน ไม่มีการเช็กชื่อ', input: { classroomId: 'uuid' }, output: 'รายการที่ขาด ≤ 60', tables: [...ROSTER, ...WORK, 'attendance_records'] }),

  // ── attendance ──
  write({ id: 'mark_attendance_bulk', module: 'attendance', status: 'existing', phase: 'deployed', description: 'บันทึก/แก้ไขการเช็กชื่อหลายคนในครั้งเดียว', input: { classroomId: 'uuid', date: 'date', subjectId: 'uuid?', periodNumber: 'int?', updates: '{studentId,status,note?}[]' }, output: 'สรุปจำนวนที่บันทึก', tables: ['attendance_sessions', 'attendance_records'] }),
  read({ id: 'get_attendance_history', module: 'attendance', phase: '6E', description: 'ประวัติการเช็กชื่อของห้องตามช่วงวันที่ รายวิชา คาบ', input: { classroomId: 'uuid', from: 'date', to: 'date', subjectId: 'uuid?' }, output: 'คาบ ≤ 60 + จำนวนตามสถานะ', tables: ['attendance_sessions', 'attendance_records'], privacy: 'aggregates' }),
  read({ id: 'get_attendance_summary', module: 'attendance', phase: '6E', description: 'จำนวนมาเรียน ขาด ลา สาย ต่อคนและทั้งห้อง ในช่วงที่ระบุ', input: { classroomId: 'uuid', from: 'date?', to: 'date?', subjectId: 'uuid?' }, output: 'ต่อนักเรียน ≤ 60 + รวม', tables: [...ROSTER, 'attendance_sessions', 'attendance_records'] }),
  read({ id: 'find_unrecorded_attendance', module: 'attendance', phase: '6E', description: 'คาบที่บันทึกแล้วแต่มีนักเรียนไม่มีสถานะ และวันที่ครูระบุว่ามีสอนแต่ไม่มีคาบ (ระบบไม่มีตารางสอน จึงไม่เดาวันสอน)', input: { classroomId: 'uuid', subjectId: 'uuid?', dates: 'date[]?' }, output: 'รายการ ≤ 60', tables: [...ROSTER, 'attendance_sessions', 'attendance_records'] }),
  draft({ id: 'propose_attendance_changes', module: 'attendance', phase: '6G', description: 'เสนอบันทึก/แก้สถานะการเข้าเรียน — แสดงก่อนและหลังต่อคน; สถานะมาจากครูเท่านั้น ไม่เดา', input: { classroomId: 'uuid', date: 'date', subjectId: 'uuid?', periodNumber: 'int?', updates: '{studentId,status,note?}[] ≤ 60' }, output: 'รหัสข้อเสนอ + ก่อน/หลัง', tables: ['attendance_sessions', 'attendance_records', 'agent_action_requests'] }),

  // ── assignment ──
  read({ id: 'list_assignments', module: 'assignment', status: 'existing', phase: 'deployed', description: 'รายการงานของห้อง', input: { classroomId: 'uuid', status: 'active|archived|all?' }, output: 'งาน[]', tables: ['assignments'], privacy: 'none' }),
  read({ id: 'get_missing_submissions', module: 'assignment', status: 'existing', phase: 'deployed', description: 'นักเรียนที่ยังไม่ส่งงานที่ระบุ', input: { assignmentId: 'uuid' }, output: 'นักเรียน[]', tables: [...ROSTER, ...WORK], privacy: 'student-names' }),
  write({ id: 'create_assignment', module: 'assignment', status: 'existing', phase: 'deployed', idempotency: 'key', description: 'สร้างงาน (ระบบเดิมแจ้งเตือนนักเรียนเมื่อมีงานใหม่)', input: { classroomId: 'uuid', title: 'string', description: 'string?', maxScore: 'number > 0', dueDate: 'date?' }, output: 'งานที่สร้าง', tables: ['assignments', 'subject_classrooms'] }),
  write({ id: 'copy_assignment_to_classrooms', module: 'assignment', status: 'existing', phase: 'deployed', idempotency: 'key', description: 'คัดลอกงานไปห้องอื่นของครู (พร้อมลิงก์สื่อ)', input: { assignmentId: 'uuid', targetClassroomIds: 'uuid[]' }, output: 'งานที่สร้างต่อห้อง', tables: ['assignments', 'assignment_resources', 'subject_classrooms'] }),
  write({ id: 'mark_submission_status', module: 'assignment', status: 'existing', phase: 'deployed', description: 'ปรับสถานะการส่งงานรายคน', input: { assignmentId: 'uuid', studentId: 'uuid', status: 'not_submitted|submitted|late|missing' }, output: 'สถานะก่อน/หลัง', tables: ['assignment_submissions', 'classroom_students', 'students'] }),
  write({ id: 'mark_submission_status_bulk', module: 'assignment', status: 'existing', phase: 'deployed', description: 'ปรับสถานะการส่งงานหลายรายการ (≤ 50)', input: { updates: '{assignmentId,studentId,status}[] ≤ 50' }, output: 'สรุป + รายการที่ล้มเหลว', tables: ['assignment_submissions', 'classroom_students', 'students'] }),
  read({ id: 'get_assignment_detail', module: 'assignment', phase: '6E', description: 'รายละเอียดงาน: คำชี้แจง คะแนนเต็ม วันส่ง สื่อ จำนวนส่ง/ตรวจแล้ว', input: { assignmentId: 'uuid' }, output: 'งาน + ตัวเลขสรุป', tables: ['assignments', 'assignment_resources', 'assignment_submissions'], privacy: 'aggregates' }),
  read({ id: 'find_ungraded_submissions', module: 'assignment', phase: '6E', description: 'งานที่ส่งแล้วแต่ยังไม่มีคะแนน ของห้อง/วิชา', input: { classroomId: 'uuid', subjectId: 'uuid?' }, output: 'ต่อรายงาน: จำนวน + ref นักเรียน ≤ 60', tables: WORK }),
  read({ id: 'get_pending_work_summary', module: 'assignment', phase: '6E', description: 'สรุปงานค้างส่งและงานที่ต้องตรวจของครู', input: { classroomId: 'uuid?' }, output: 'ต่อห้อง/งาน: ค้างส่ง รอตรวจ', tables: [...WORK, 'classrooms'], privacy: 'aggregates' }),
  draft({ id: 'propose_assignment', module: 'assignment', phase: '6G', tokenBudget: { resultChars: 3000, llm: 'wording' }, description: 'ร่างงานใหม่หรือการแก้งาน: คำชี้แจง คะแนนเต็ม วันส่ง เกณฑ์การประเมิน ลิงก์สื่อ — ยังไม่สร้างจริง', input: { classroomId: 'uuid', assignmentId: 'uuid?', fields: '{title,description,maxScore,dueDate,criteria?,links?}' }, output: 'รหัสข้อเสนอ + ก่อน/หลัง', tables: ['assignments', 'assignment_resources', 'agent_action_requests'], privacy: 'none' }),
  write({ id: 'update_assignment', module: 'assignment', phase: '6G', idempotency: 'revision', description: 'แก้งานที่มีอยู่ตามข้อเสนอที่อนุมัติ (ตรวจ updated_at ที่ครูเห็น)', input: { assignmentId: 'uuid', expectedUpdatedAt: 'timestamp', fields: '{title?,description?,maxScore?,dueDate?}' }, output: 'ก่อน/หลัง', tables: ['assignments'] }),
  draft({ id: 'propose_feedback', module: 'assignment', phase: '6G', tokenBudget: { resultChars: 3000, llm: 'wording' }, privacy: 'student-work', description: 'ร่างข้อเสนอแนะต่อนักเรียนจากผลตรวจ — ไม่เผยแพร่จนกว่าครูอนุมัติ', input: { assignmentId: 'uuid', items: '{studentRef,feedback}[] ≤ 30' }, output: 'รหัสข้อเสนอ', tables: ['assignment_submissions', 'agent_score_proposals'] }),
  write({ id: 'publish_feedback', module: 'assignment', phase: '6G', idempotency: 'revision', description: 'บันทึกข้อเสนอแนะลงช่องหมายเหตุของงาน (นักเรียนเห็นทันที) ตามที่ครูอนุมัติ', input: { approvalId: 'uuid' }, output: 'สำเร็จ/ล้มเหลวต่อรายการ', tables: ['assignment_submissions'] }),

  // ── grading ──
  read({ id: 'list_submissions_for_grading', module: 'grading', phase: '6F', description: 'งานที่ส่งของงานหนึ่ง: ref นักเรียน สถานะ คะแนนเดิม ชนิดและขนาดไฟล์ — ไม่มีชื่อนักเรียน', input: { assignmentId: 'uuid', page: 'int?', onlyUngraded: 'boolean?' }, output: 'รายการ ≤ 30 ต่อหน้า', tables: [...WORK, 'assignment_submission_resources'] }),
  read({ id: 'read_submission_content', module: 'grading', phase: '6F', timeoutMs: 30_000, tokenBudget: { resultChars: 12_000, llm: 'none' }, privacy: 'student-work', errors: [...COMMON, 'unreadable_content', 'budget_exceeded'], description: 'เนื้อหาที่อ่านได้จริงของงานที่ส่ง (ข้อความ ลิงก์ ข้อความจาก DOCX/PDF; ภาพส่งเป็นไฟล์ให้โมเดลอ่านเมื่อ runtime รองรับ) — อ่านไม่ได้ = unreadable_content ไม่เดา', input: { submissionRef: 'string', resourceIndex: 'int?' }, output: 'เนื้อหาในซองข้อมูล + readable: true|false + เหตุผล', tables: ['assignment_submissions', 'assignment_submission_resources'] }),
  read({ id: 'get_grading_criteria', module: 'grading', phase: '6F', description: 'คะแนนเต็ม คำชี้แจง และ Rubric ที่ครูยืนยันของงาน — ไม่มี Rubric = แจ้งว่าต้องขอจากครู', input: { assignmentId: 'uuid' }, output: 'เกณฑ์ | criteria_missing', tables: ['assignments', 'assignment_resources', 'agent_grading_rubrics'], privacy: 'none' }),
  draft({ id: 'propose_scores', module: 'grading', phase: '6F', tokenBudget: { resultChars: 2000, llm: 'analysis' }, privacy: 'student-work', description: 'เสนอคะแนนพร้อมเหตุผลตามเกณฑ์และข้อความหลักฐาน ต่อรายการ — เซิร์ฟเวอร์ตรวจ schema ช่วงคะแนน และแยก "อ่านไม่ได้/ยังไม่ส่ง/ต้องให้ครูตรวจ"', input: { assignmentId: 'uuid', rubricVersion: 'string', items: '{submissionRef,score?,reasons[],evidence[],needsTeacher?}[] ≤ 15' }, output: 'รหัสชุดข้อเสนอ + ผลตรวจรายรายการ', tables: ['assignment_submissions', 'agent_score_proposals'] }),

  // ── scores ──
  write({ id: 'set_assignment_scores_bulk', module: 'scores', status: 'existing', phase: 'deployed', description: 'บันทึกคะแนนหลายรายการ (≤ 50) — เส้นทางเดียวกับหน้าให้คะแนน; นักเรียนที่ผูกบัญชีได้รับแจ้งคะแนนทันที', input: { updates: '{assignmentId,studentId,score ≥ 0}[] ≤ 50' }, output: 'สรุป + รายการที่ล้มเหลว', tables: ['assignment_submissions', 'assignments', 'classroom_students', 'students'] }),
  read({ id: 'collect_scores', module: 'scores', phase: '6F', description: 'รวบรวมคะแนนตามงาน นักเรียน ห้อง วิชา ภาคเรียน — แยก "ยังไม่ส่ง" "ยังไม่มีคะแนน" และ "0 คะแนน"', input: { classroomId: 'uuid', subjectId: 'uuid?', assignmentIds: 'uuid[]?', page: 'int?' }, output: 'ตารางคะแนน ≤ 60 นักเรียน × 30 งานต่อหน้า', tables: [...ROSTER, ...WORK, 'subjects'] }),
  read({ id: 'verify_scores', module: 'scores', phase: '6F', description: 'ตรวจคะแนน: ยังไม่กรอก เกินคะแนนเต็ม ติดลบ ชนิดข้อมูลผิด ซ้ำ รวมไม่ตรง ส่งแล้วไม่มีคะแนน มีคะแนนแต่สถานะไม่สอดคล้อง — รายงานเท่านั้น ไม่แก้', input: { classroomId: 'uuid', subjectId: 'uuid?' }, output: 'รายการที่พบ ≤ 100 + จำนวนต่อกฎ', tables: [...ROSTER, ...WORK, 'sgs_score_columns', 'sgs_scores'] }),
  read({ id: 'calculate_scores', module: 'scores', phase: '6F', description: 'คำนวณด้วยฟังก์ชันของระบบ: รวม เฉลี่ย สูงสุด ต่ำสุด ร้อยละ แปลงสัดส่วน ถ่วงน้ำหนัก — สัดส่วน/เกณฑ์ตัดเกรดต้องมาจากครู ไม่มี = ขอจากครู', input: { classroomId: 'uuid', subjectId: 'uuid', formula: 'proportional|weighted_groups|individual_weights + พารามิเตอร์', gradeBands: '{min,label}[]?' }, output: 'ผลต่อนักเรียน ≤ 60 + วิธีคิด', tables: [...ROSTER, ...WORK, 'sgs_score_columns'] }),
  read({ id: 'parse_score_import', module: 'scores', phase: '6F', tokenBudget: { resultChars: 6000, llm: 'none' }, description: 'อ่านคะแนนจากข้อความหรือแถว Excel แล้วจับคู่กับรหัสนักเรียน/เลขที่ที่ยืนยันได้ — จับคู่ไม่ได้ = รายการค้าง ไม่เดาจากชื่อคล้าย', input: { classroomId: 'uuid', target: 'assignmentId | sgsColumnId', rows: 'string ≤ 20,000 ตัวอักษร' }, output: 'จับคู่ได้ / กำกวม / ไม่พบ', tables: [...ROSTER, 'assignments', 'sgs_score_columns'] }),
  draft({ id: 'propose_score_entry', module: 'scores', phase: '6G', description: 'เสนอบันทึกคะแนน (จากการนำเข้า การคำนวณ หรือผลตรวจ) — เก็บคะแนนเดิมและเวอร์ชันของแถวไว้เทียบตอนอนุมัติ', input: { target: 'assignmentId | sgsColumnId', items: '{studentId,score,source}[] ≤ 60' }, output: 'รหัสชุดข้อเสนอ + เดิม/ใหม่', tables: ['assignment_submissions', 'sgs_scores', 'agent_score_proposals'] }),

  // ── sgs ──
  read({ id: 'get_sgs_columns', module: 'sgs', phase: '6F', description: 'โครงสร้างช่องคะแนน SGS ของวิชา/ห้อง: ชื่อ คะแนนเต็ม ลำดับ สูตรที่บันทึก', input: { subjectId: 'uuid', classroomId: 'uuid' }, output: 'ช่อง[] ≤ 30', tables: ['sgs_score_columns'], privacy: 'none' }),
  read({ id: 'collect_sgs_scores', module: 'sgs', phase: '6F', description: 'คะแนนตามช่อง SGS (ค่าที่ใช้ ค่าคำนวณ ค่าที่ครูแก้เอง)', input: { subjectId: 'uuid', classroomId: 'uuid', columnIds: 'uuid[]?' }, output: 'ตาราง ≤ 60 นักเรียน × 30 ช่อง', tables: [...ROSTER, 'sgs_score_columns', 'sgs_scores'] }),
  read({ id: 'verify_sgs_scores', module: 'sgs', phase: '6F', description: 'ตรวจช่อง SGS: คะแนนขาด เกินคะแนนเต็ม ค่าคำนวณไม่ตรงสูตร แหล่งคะแนนของสูตรหาย', input: { subjectId: 'uuid', classroomId: 'uuid' }, output: 'รายการที่พบ ≤ 100', tables: [...ROSTER, 'sgs_score_columns', 'sgs_scores', 'assignments', 'assignment_submissions'] }),
  read({ id: 'preview_sgs_mapping', module: 'sgs', phase: '6F', description: 'เตรียมการจับคู่คะแนนงานกับช่อง SGS ด้วยตัวคำนวณเดิม (ดูผลก่อนบันทึก)', input: { columnId: 'uuid', formula: 'SgsScoreCalculationFormula' }, output: 'ผลต่อนักเรียน + รายการที่คำนวณไม่ได้', tables: [...ROSTER, 'sgs_score_columns', 'sgs_scores', 'assignments', 'assignment_submissions'] }),
  write({ id: 'set_sgs_scores_bulk', module: 'sgs', phase: '6G', idempotency: 'revision', description: 'บันทึกคะแนนลงช่อง SGS ของ Class N ตามข้อเสนอที่อนุมัติ (RPC เดิม) — ไม่ใช่การเขียนเว็บไซต์ SGS', input: { approvalId: 'uuid' }, output: 'สำเร็จ/ล้มเหลวต่อรายการ', tables: ['sgs_scores', 'sgs_score_columns'] }),
  read({ id: 'export_sgs_table', module: 'sgs', phase: '6F', description: 'ข้อมูลตารางสำหรับส่งออก Excel ตามรูปแบบที่หน้า SGS ของ Class N รองรับ (ไฟล์สร้างในเบราว์เซอร์ของครู)', input: { subjectId: 'uuid', classroomId: 'uuid', columnIds: 'uuid[]?' }, output: 'แถวพร้อมส่งออก ≤ 60', tables: [...ROSTER, 'sgs_score_columns', 'sgs_scores'], privacy: 'student-names' }),

  // ── approved execution (6G): the only path from a proposal to official data ──
  write({ id: 'apply_approved_scores', module: 'scores', phase: '6G', idempotency: 'revision', description: 'บันทึกคะแนนของรายการที่ครูอนุมัติ — ตรวจสิทธิ์ ช่วงคะแนน และว่าคะแนนเดิมยังเป็นค่าที่ครูเห็น; รายงานสำเร็จ/ไม่สำเร็จต่อรายการ', input: { approvalId: 'uuid' }, output: 'สำเร็จ/ข้าม/ล้มเหลวต่อรายการ', tables: ['assignment_submissions', 'agent_score_proposals', 'agent_action_requests'] }),
  write({ id: 'apply_approved_action', module: 'assignment', phase: '6G', idempotency: 'key', description: 'ดำเนินการคำขอที่ครูอนุมัติ (สร้าง/แก้งาน เช็กชื่อ สถานะงาน) ผ่านเครื่องมือเขียนเดิม ครั้งเดียวต่อคำขอ', input: { approvalId: 'uuid' }, output: 'ผลของเครื่องมือที่เรียก', tables: ['agent_action_requests', 'assignments', 'assignment_submissions', 'attendance_sessions', 'attendance_records'] }),

  // ── documents: the 12 tools of smart-documents/agent/tool-map.ts ──
  ...DOCUMENT_TOOLS.map((t): ToolSpec => ({
    id: t.name, module: 'documents', description: t.summary, input: { 'ดู tool-map.ts': t.limit }, output: t.limit,
    permission: 'teacher-or-admin', scope: t.name === 'query_data_source' ? 'school-directory' : 'own-documents',
    access: t.kind === 'read' ? 'read' : 'draft', level: t.kind === 'read' ? 1 : 2, approval: t.kind === 'read' ? 'none' : 'review', audit: t.kind === 'read' ? 'access' : 'proposal',
    timeoutMs: t.kind === 'read' ? 10_000 : 20_000, idempotency: t.kind === 'read' ? 'pure' : t.kind === 'propose' ? 'revision' : 'key',
    tokenBudget: { resultChars: 6000, llm: 'none' }, privacy: t.name === 'query_data_source' ? 'staff-names' : 'none',
    errors: t.kind === 'read' ? COMMON : [...COMMON, 'conflict'], tables: ['smart_doc_documents', 'smart_doc_change_sets'], status: 'proposed', phase: '6D',
  })),

  // ── research ──
  read({ id: 'search_knowledge', module: 'research', phase: '6H', scope: 'own-documents', privacy: 'none', description: 'ค้นในเอกสารของครูใน Class N: แผนการสอนเดิม ข้อสอบ แม่แบบ รายการหลักสูตรที่นำเข้า', input: { text: 'string ≤ 120', kinds: 'lesson_plan|exam|template|curriculum[]?' }, output: 'ผลลัพธ์ ≤ 10 + ข้อความตัดตอน ≤ 400 ตัวอักษร', tables: ['smart_doc_documents', 'smart_doc_templates'] }),
  { ...read({ id: 'web_research', module: 'research', phase: '6H', scope: 'public-web', privacy: 'none', timeoutMs: 60_000, tokenBudget: { resultChars: 8000, llm: 'analysis' }, description: 'ค้นคว้าภายนอกด้วยเครื่องมือของ Hermes Runtime เอง (ถ้ารุ่นที่ใช้มี) — คำค้นต้องไม่มีข้อมูลนักเรียนหรือข้อสอบ; ผลลัพธ์ต้องมีแหล่งอ้างอิง', input: { query: 'string ≤ 200' }, output: 'สรุป + แหล่งอ้างอิง', tables: [] }), status: 'runtime' },

  // ── memory ──
  read({ id: 'get_assistant_memory', module: 'memory', phase: '6H', scope: 'own-assistant-data', privacy: 'none', description: 'สิ่งที่ผู้ใช้ให้จำ: ความชอบส่วนตัว รูปแบบเอกสาร Rubric ที่ยืนยัน — ไม่ใช่ข้อมูลทางการ', input: { kinds: 'preference|document|rubric[]?' }, output: 'รายการ ≤ 30', tables: ['agent_memory'] }),
  draft({ id: 'propose_memory', module: 'memory', phase: '6H', scope: 'own-assistant-data', privacy: 'none', description: 'เสนอสิ่งที่จะจำ — ผู้ใช้เห็นและยืนยันก่อน; เซิร์ฟเวอร์ปฏิเสธข้อความที่มีข้อมูลนักเรียน', input: { kind: 'preference|document|rubric', text: 'string ≤ 500' }, output: 'รหัสข้อเสนอ', tables: ['agent_memory'] }),
  write({ id: 'forget_memory', module: 'memory', phase: '6H', scope: 'own-assistant-data', privacy: 'none', idempotency: 'key', description: 'ลบสิ่งที่จำไว้ตามที่ผู้ใช้สั่ง', input: { memoryId: 'uuid' }, output: 'ลบแล้ว', tables: ['agent_memory'] }),
]

/** tables Phase 6 would add — each needs an approved migration (or the Production `agent_*` tables, once their shape is known) */
/** tables Phase 6B built (migration 0038, written — not yet run on Production) */
export const GATEWAY_TABLES = ['hermes_settings', 'hermes_tools', 'hermes_workers', 'hermes_jobs', 'hermes_job_events', 'hermes_score_change_log'] as const

/** tables still only proposed — each needs its own approved migration in the phase that uses it */
export const PROPOSED_TABLES = ['agent_score_proposals', 'agent_grading_rubrics', 'agent_memory'] as const

/**
 * tables Production had before any migration of this repository created them
 * (0034 precheck, 2026-11-28). Their shape is known since the owner's inventory
 * of 2026-11-29 and is reproduced by the baseline 0037 for fresh databases.
 */
export const PRODUCTION_ONLY_TABLES = ['agent_connections', 'agent_link_codes', 'agent_action_requests', 'agent_activity_log'] as const

/** Level 4 — Restricted: nothing in the registry may do these, in any phase */
export const RESTRICTED = [
  'เปลี่ยน role ของผู้ใช้', 'เปลี่ยนหรือปิด RLS', 'รัน SQL โดยตรง', 'ใช้ service role อ่าน/เขียนข้อมูลแอป', 'อ่าน secret หรือ API key',
  'ลบข้อมูลจำนวนมาก', 'เปลี่ยนคะแนนโดยไม่มีหลักฐานและการอนุมัติ', 'เปิดเผยข้อมูลนักเรียนข้ามบัญชี', 'เปิดเผยข้อสอบหรือเฉลยให้นักเรียน',
  'ยอมรับ Change Set / finalize / ยกเลิก / ลบเอกสาร', 'สร้างงานตั้งเวลาหรือส่งข้อความเชิงรุก', 'เขียนเว็บไซต์ SGS ภายนอก',
] as const

export const toolById = (id: string): ToolSpec | undefined => TOOL_REGISTRY.find((t) => t.id === id)
