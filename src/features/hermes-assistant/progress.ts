/**
 * What เมนเนม is doing right now, said from REAL events only: each Class N tool the runtime calls is
 * recorded by hermes-agent (agent_activity_log: tool name and time, readable by the teacher under Row
 * Level Security). The latest record since the job began is turned into plain words here, by a fixed
 * table — no model, no guess, no percentage. Between tool calls the model is thinking and writing:
 * there is no event for that, so the panel keeps the last real step and never invents a new one.
 */

const STEPS: Record<string, string> = {
  get_school_profile: 'กำลังอ่านข้อมูลโรงเรียน',
  search_staff: 'กำลังค้นทะเบียนบุคลากร',
  search_templates: 'กำลังหาแม่แบบเอกสาร',
  search_documents: 'กำลังค้นเอกสารของคุณ',
  get_document_outline: 'กำลังอ่านแม่แบบและโครงเอกสาร',
  get_document_fields: 'กำลังอ่านเนื้อหาส่วนที่เกี่ยวข้อง',
  check_document: 'กำลังตรวจสอบความครบถ้วน',
  list_document_proposals: 'กำลังดูข้อเสนอที่มีอยู่',
  create_document_from_template: 'เสนอสร้างฉบับร่างแล้ว — รอคุณอนุมัติ',
  reuse_document: 'เสนอสร้างฉบับร่างจากเอกสารเดิมแล้ว — รอคุณอนุมัติ',
  propose_document_changes: 'ใส่เนื้อหาเป็นข้อเสนอแล้ว — พร้อมให้ตรวจสอบและอนุมัติ',
  propose_document_intent: 'จัดทำข้อเสนอแล้ว — พร้อมให้ตรวจสอบและอนุมัติ',
  list_classrooms: 'กำลังอ่านรายการห้องเรียน',
  get_classroom_summary: 'กำลังอ่านข้อมูลห้องเรียน',
  list_assignments: 'กำลังอ่านรายการงาน',
  get_student_summary: 'กำลังอ่านข้อมูลนักเรียน',
  list_my_tasks: 'กำลังอ่านงานของคุณ',
  list_kanban_cards: 'กำลังอ่านกระดานงาน',
}

export interface ActivityEvent { tool: string | null; event: string; ok: boolean; at: string }

/** Plain words for the latest recorded step, or null when there is nothing real to say. */
export function progressText(latest: ActivityEvent | null): string | null {
  if (!latest || !latest.tool) return null
  if (!latest.ok) return 'เครื่องมือปฏิเสธคำขอ — เมนเนมกำลังแก้ไขและลองใหม่'
  return STEPS[latest.tool] ?? (latest.event === 'propose' ? 'จัดทำข้อเสนอแล้ว — รอคุณอนุมัติ' : 'กำลังอ่านข้อมูลจาก Class N')
}
