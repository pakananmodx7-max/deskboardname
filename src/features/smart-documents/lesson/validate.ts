import type { JsonObject } from '../core/index.ts'
import { CUSTOM_MODEL, instrumentsOf, list, phasesOf, sectionOn, sheetsOf, studentsOf, text } from './model.ts'

/**
 * Checks of a lesson plan (Phase 5C) — plain rules, no model. An `error` is
 * something the printed plan would be wrong or incomplete without; a
 * `warning` is worth a look. Codes are never suggested: a missing code is
 * reported for the teacher to fill from the school's curriculum.
 */

export interface LessonFinding { severity: 'error' | 'warning'; rule: string; message: string; tab: 'general' | 'curriculum' | 'activities' | 'assessment' | 'package' }

export function validateLesson(data: JsonObject): LessonFinding[] {
  const out: LessonFinding[] = []
  const add = (severity: LessonFinding['severity'], rule: string, message: string, tab: LessonFinding['tab']) => out.push({ severity, rule, message, tab })

  for (const [key, label] of [['topic', 'เรื่อง'], ['subject', 'รายวิชา'], ['classroom', 'ระดับชั้น'], ['teacher', 'ผู้สอน']] as const) if (!text(data[key])) add('error', 'header', `ยังไม่ได้กรอก${label}`, 'general')
  for (const [key, label] of [['subjectCode', 'รหัสวิชา'], ['academicYear', 'ปีการศึกษา'], ['semester', 'ภาคเรียน'], ['minutes', 'เวลา']] as const) if (!text(data[key])) add('warning', 'header', `ยังไม่ได้กรอก${label}`, 'general')

  const standards = list(data.standards).filter((s) => text(s.text) || text(s.code))
  const indicators = list(data.indicators).filter((s) => text(s.text) || text(s.code))
  if (!standards.length) add('error', 'standards', 'ยังไม่มีมาตรฐานการเรียนรู้ — กรอกหรือเลือกจากรายการหลักสูตร', 'curriculum')
  if (!indicators.length) add('error', 'indicators', 'ยังไม่มีตัวชี้วัด / ผลการเรียนรู้', 'curriculum')
  const uncoded = [...standards, ...indicators].filter((s) => !text(s.code)).length
  if (uncoded) add('warning', 'codes', `${uncoded} รายการยังไม่มีรหัส — ระบบไม่สร้างรหัสให้ กรอกจากหลักสูตรของโรงเรียน`, 'curriculum')
  if (!text(data.essence)) add('warning', 'essence', 'ยังไม่มีสาระสำคัญ', 'curriculum')
  if (!text(data.content)) add('warning', 'content', 'ยังไม่มีสาระการเรียนรู้', 'curriculum')
  const objectives = (['objectiveK', 'objectiveP', 'objectiveA'] as const).filter((k) => text(data[k]))
  for (const [key, label] of [['objectiveK', 'K'], ['objectiveP', 'P'], ['objectiveA', 'A']] as const) if (!text(data[key])) add('error', 'objectives', `ยังไม่มีจุดประสงค์ด้าน ${label}`, 'curriculum')
  if (!(Array.isArray(data.characteristics) && data.characteristics.length)) add('warning', 'characteristics', 'ยังไม่ได้เลือกคุณลักษณะอันพึงประสงค์', 'curriculum')
  if (!(Array.isArray(data.competencies) && data.competencies.length)) add('warning', 'competencies', 'ยังไม่ได้เลือกสมรรถนะสำคัญ', 'curriculum')
  if (sectionOn(data, 'local')) {
    const local = data.local as JsonObject
    if (!text(local.topic)) add('warning', 'local', 'เปิดหัวข้อหลักสูตรท้องถิ่นแล้ว แต่ยังไม่มีหัวข้อท้องถิ่น', 'curriculum')
    if (local.competenciesOn !== false && !list(local.competencies).some((c) => text(c.name))) add('warning', 'local', 'ยังไม่มีสมรรถนะท้องถิ่น — กรอกหรือเลือกจากรายการที่นำเข้า', 'curriculum')
    if (local.draft !== false) add('warning', 'local-draft', 'ข้อมูลหลักสูตรท้องถิ่นพิมพ์ว่า "ข้อมูลฉบับร่าง" จนกว่าจะยืนยันว่าตรงกับหลักสูตรสถานศึกษา', 'curriculum')
  }
  if (sectionOn(data, 'career') && !text((data.career as JsonObject).name)) add('warning', 'career', 'เปิดหัวข้อบูรณาการอาชีพแล้ว แต่ยังไม่ได้ระบุอาชีพ', 'curriculum')

  if (text(data.model) === CUSTOM_MODEL && !text(data.modelName)) add('warning', 'model', 'เลือกรูปแบบกำหนดเองแล้ว — ตั้งชื่อรูปแบบการสอน', 'activities')
  const phases = phasesOf(data)
  if (!phases.length) add('error', 'phases', 'ยังไม่มีขั้นการสอน', 'activities')
  for (const p of phases) {
    if (!p.name) add('error', 'phase-name', `ขั้นการสอนที่ ${p.index + 1} ยังไม่มีชื่อ`, 'activities')
    if (!p.steps.some((s) => text(s.text))) add('warning', 'phase-empty', `${p.name || `ขั้นที่ ${p.index + 1}`}: ยังไม่มีกิจกรรม`, 'activities')
  }

  const assessment = list(data.assessment).filter((r) => text(r.objective) || text(r.method))
  if (!assessment.length) add('error', 'assessment', 'ยังไม่มีตารางการวัดและประเมินผล — กด "สร้างจากจุดประสงค์" ได้', 'assessment')
  else {
    if (assessment.length < objectives.length) add('warning', 'alignment', `จุดประสงค์มี ${objectives.length} ด้าน แต่ตารางวัดผลมี ${assessment.length} แถว — ตรวจว่าทุกจุดประสงค์มีการวัด`, 'assessment')
    if (assessment.some((r) => !text(r.method) || !text(r.tool) || !text(r.criteria))) add('warning', 'assessment-cells', 'บางแถวของตารางวัดผลยังไม่มีวิธีวัด เครื่องมือ หรือเกณฑ์การผ่าน', 'assessment')
  }
  const students = studentsOf(data)
  for (const ins of instrumentsOf(data)) {
    const name = ins.title || `แบบประเมินที่ ${ins.index + 1}`
    if (!ins.criteria.some((c) => c.name)) add('error', 'instrument-criteria', `${name}: ยังไม่มีประเด็นการประเมิน`, 'assessment')
    if (ins.kind === 'score-sheet' && ins.criteria.some((c) => c.name && c.levels.filter(Boolean).length < ins.scale)) add('warning', 'instrument-levels', `${name}: คำอธิบายระดับ (Rubric) ยังไม่ครบทุกระดับ`, 'assessment')
    if (ins.roster === 'students' && !students.length) add('warning', 'roster', `${name}: ยังไม่มีรายชื่อนักเรียน — กด "ดึงรายชื่อจาก Class N"`, 'assessment')
    if (!ins.pass) add('warning', 'instrument-pass', `${name}: ยังไม่มีเกณฑ์การผ่าน`, 'assessment')
  }
  for (const s of sheetsOf(data)) {
    const item = s.item
    if (s.kind === 'worksheet' && !list(item.questions).some((q) => text(q.text))) add('warning', 'sheet-empty', `${s.title || 'ใบงาน'}: ยังไม่มีคำถาม`, 'package')
    if (s.kind !== 'worksheet' && !text(item.content) && !item.image) add('warning', 'sheet-empty', `${s.title || 'เอกสาร'}: ยังไม่มีเนื้อหา`, 'package')
  }
  return out
}
