import { isObject, type DocumentCommand, type JsonObject, type JsonValue } from '../core/index.ts'
import type { IntentSpec, Proposal } from '../fidelity/intents.ts'
import { LEARNING_MODELS } from '../templates/shared.ts'
import { activitiesImportCommand, lessonImportCommand } from './import.ts'
import {
  addInstrumentCommand, addSheetCommand, addStepCommand, applyModelCommand, assessmentFromObjectives, INSTRUMENT_PRESETS, moveStepCommand, newInstrument, newSheet,
  phasesOf, sheetsOf, toggleSectionCommand, type InstrumentPreset, type OptionalSection,
} from './model.ts'
import { parseLessonText } from './parse.ts'
import { validateLesson } from './validate.ts'

/**
 * Lesson plan intents for Hermes (Phase 6) — prepared now, NO model is called.
 *
 * Each intent compiles, by plain code, into a Proposal: Document Commands plus
 * what data alone could not decide (`open`). The proposal becomes a Change
 * Set the teacher accepts or rejects. Intents marked `llm: true` need Gemini
 * Flash in Phase 6 for their WORDING; until then they only do what data can
 * decide. No intent writes a standard, an indicator or a local competency
 * code: those come from the teacher or the list the teacher imported.
 */

export const LESSON_INTENTS: IntentSpec[] = [
  { name: 'lesson.apply_model', summary: 'เปลี่ยนรูปแบบการสอนและขั้นการสอน (กิจกรรมเดิมอยู่ในขั้นชื่อเดียวกัน)', llm: false, parameters: { model: LEARNING_MODELS.join('|') }, example: 'เปลี่ยนเป็นการสอนแบบ 5E' },
  { name: 'lesson.add_activity', summary: 'เพิ่มกิจกรรมในขั้นการสอนที่ระบุ — มีข้อความมาด้วย หรือเว้นไว้ให้ร่าง', llm: false, parameters: { phase: 'integer', text: 'string?' }, example: 'เพิ่มกิจกรรมในขั้นสรุป' },
  { name: 'lesson.move_activity', summary: 'เลื่อนกิจกรรมขึ้นหรือลง (ข้ามขั้นได้)', llm: false, parameters: { phase: 'integer', index: 'integer', direction: '-1|1' }, example: 'ย้ายกิจกรรมที่ 2 ขึ้นไป' },
  { name: 'lesson.toggle_section', summary: 'เปิดหรือปิดหัวข้อหลักสูตรท้องถิ่น การบูรณาการอาชีพ Rubric หรือบันทึกหลังสอน', llm: false, parameters: { section: 'local|career|rubric|reflection', on: 'boolean' }, example: 'เปิดหัวข้อบูรณาการอาชีพ' },
  { name: 'lesson.add_instrument', summary: 'เพิ่มแบบประเมิน (Rubric, KPA, คุณลักษณะ, สมรรถนะ, สมรรถนะท้องถิ่น) จากรายการที่แผนเลือกไว้', llm: false, parameters: { preset: Object.keys(INSTRUMENT_PRESETS).join('|') }, example: 'สร้างแบบประเมินคุณลักษณะอันพึงประสงค์' },
  { name: 'lesson.assessment_from_objectives', summary: 'สร้างแถวตารางวัดผลให้ทุกจุดประสงค์ K P A ที่ยังไม่มี', llm: false, parameters: {}, example: 'ทำตารางวัดผลจากจุดประสงค์' },
  { name: 'lesson.add_sheet', summary: 'เพิ่มใบงาน ใบความรู้ หรือเอกสารแนบในชุดเดียวกับแผน', llm: false, parameters: { kind: 'worksheet|knowledge|attachment' }, example: 'เพิ่มใบงานอีก 1 ใบ' },
  { name: 'lesson.import_text', summary: 'นำเข้าแผนการสอนจากข้อความ (เติมเฉพาะส่วนที่ว่าง หรือแทนที่ส่วนที่พบ)', llm: false, parameters: { text: 'string', mode: 'fill-empty|replace' }, example: 'นำแผนนี้เข้าระบบ' },
  { name: 'lesson.import_activities', summary: 'นำเข้ากิจกรรมการเรียนรู้จากข้อความ (เพิ่มต่อจากเดิม หรือแทนที่ทั้งหมด)', llm: false, parameters: { text: 'string', mode: 'append|replace' }, example: 'วางกิจกรรมเหล่านี้ลงในแผน' },
  { name: 'lesson.structure_activities', summary: 'แยกและจัดโครงสร้างกิจกรรมจากข้อความที่ไม่มีรูปแบบชัดเจน (ใช้ Hermes ใน Phase 6)', llm: true, parameters: { text: 'string' }, example: 'ช่วยจัดกิจกรรมนี้เป็นขั้นตามรูปแบบ 5E' },
  { name: 'lesson.check', summary: 'ตรวจความครบถ้วนและความสอดคล้อง มาตรฐาน–จุดประสงค์–กิจกรรม–การวัดผล', llm: false, parameters: {}, example: 'ตรวจแผนให้หน่อย' },
  { name: 'lesson.draft_section', summary: 'ร่างสาระสำคัญ จุดประสงค์ กิจกรรม ใบงาน หรือ Rubric (ร่างด้วย Hermes ใน Phase 6)', llm: true, parameters: { section: 'essence|objectives|activities|worksheet|rubric' }, example: 'ช่วยร่างสาระสำคัญ' },
]

export function compileLessonIntent(name: string, params: JsonObject, data: JsonObject): Proposal {
  const proposal = (summary: string, commands: (DocumentCommand | null)[], open: string[] = [], category: Proposal['category'] = 'content_correction'): Proposal =>
    ({ intent: name, summary, category, commands: commands.filter((c): c is DocumentCommand => !!c), open })

  switch (name) {
    case 'lesson.apply_model': {
      const model = String(params.model ?? '')
      if (!LEARNING_MODELS.includes(model)) return proposal('ไม่รู้จักรูปแบบการสอนนี้', [], [`เลือกจาก: ${LEARNING_MODELS.join(', ')}`])
      return proposal(`ใช้รูปแบบ${model}`, [applyModelCommand(data, model)], [], 'structural_change')
    }
    case 'lesson.add_activity': {
      const phase = Number(params.phase ?? 0)
      if (!phasesOf(data)[phase]) return proposal('ไม่พบขั้นการสอนที่ระบุ', [], [`ไม่มีขั้นที่ ${phase + 1}`])
      const textValue = typeof params.text === 'string' ? params.text : ''
      return proposal('เพิ่มกิจกรรม', [addStepCommand(phase, textValue)], textValue ? [] : ['ข้อความกิจกรรมยังว่าง — ร่างด้วย Hermes (Phase 6) หรือกรอกเอง'], 'structural_change')
    }
    case 'lesson.move_activity': {
      const command = moveStepCommand(data, Number(params.phase ?? 0), Number(params.index ?? 0), Number(params.direction) === -1 ? -1 : 1)
      return command ? proposal('ย้ายกิจกรรม', [command], [], 'structural_change') : proposal('ย้ายไม่ได้', [], ['ไม่มีกิจกรรมหรือขั้นถัดไปตามที่ระบุ'])
    }
    case 'lesson.toggle_section': {
      const section = String(params.section ?? '') as OptionalSection
      if (!['local', 'career', 'rubric', 'reflection'].includes(section)) return proposal('ไม่รู้จักหัวข้อนี้', [], ['หัวข้อที่เปิด/ปิดได้: local, career, rubric, reflection'])
      const command = toggleSectionCommand(data, section, params.on !== false)
      return proposal(command ? 'เปิด/ปิดหัวข้อ' : 'หัวข้ออยู่ในสถานะนั้นแล้ว', [command], [], 'structural_change')
    }
    case 'lesson.add_instrument': {
      const preset = String(params.preset ?? 'rubric') as InstrumentPreset
      if (!(preset in INSTRUMENT_PRESETS)) return proposal('ไม่รู้จักแบบประเมินนี้', [], [`เลือกจาก: ${Object.keys(INSTRUMENT_PRESETS).join(', ')}`])
      const item = newInstrument(data, preset)
      const empty = !(Array.isArray(item.criteria) && item.criteria.some((c) => isObject(c as JsonValue) && String((c as JsonObject).name ?? '')))
      return proposal(`เพิ่ม${INSTRUMENT_PRESETS[preset]}`, [addInstrumentCommand(item)], empty ? ['ประเด็นการประเมินยังว่าง — แผนยังไม่ได้เลือกรายการ หรือกรอกเอง'] : ['คำอธิบายระดับ (Rubric) ร่างด้วย Hermes (Phase 6) หรือกรอกเอง'], 'structural_change')
    }
    case 'lesson.assessment_from_objectives': {
      const command = assessmentFromObjectives(data)
      return proposal(command ? 'เพิ่มแถวการวัดผลตามจุดประสงค์' : 'ทุกจุดประสงค์มีแถวการวัดผลแล้ว', [command], command ? ['วิธีวัด เครื่องมือ และเกณฑ์ กรอกเองหรือให้ Hermes ร่าง (Phase 6)'] : [])
    }
    case 'lesson.add_sheet': {
      const kind = params.kind === 'knowledge' || params.kind === 'attachment' ? params.kind : 'worksheet'
      const number = sheetsOf(data).filter((s) => s.kind === kind).length + 1
      return proposal('เพิ่มเอกสารในชุด', [addSheetCommand(newSheet(kind, number))], ['เนื้อหายังว่าง'], 'structural_change')
    }
    case 'lesson.import_text': {
      const parsed = parseLessonText(String(params.text ?? ''))
      const { command, applied, kept } = lessonImportCommand(data, parsed, params.mode === 'replace' ? 'replace' : 'fill-empty')
      return proposal(`นำเข้า: ${applied.join(', ') || 'ไม่มี'}`, [command], [...parsed.issues, ...(kept.length ? [`คงของเดิมไว้: ${kept.join(', ')}`] : [])], 'structural_change')
    }
    case 'lesson.import_activities': {
      const parsed = parseLessonText(String(params.text ?? ''), { only: 'activities' })
      const command = activitiesImportCommand(data, parsed, params.mode === 'replace' ? 'replace' : 'append')
      const count = parsed.phases.reduce((n, p) => n + p.steps.length, 0)
      return proposal(command ? `นำเข้า ${parsed.phases.length} ขั้น ${count} กิจกรรม` : 'ไม่พบกิจกรรมในข้อความ', [command], parsed.issues, 'structural_change')
    }
    case 'lesson.structure_activities': {
      // Phase 6: Hermes reads the loose text and proposes stages; today the deterministic split is offered, and nothing is invented
      const parsed = parseLessonText(String(params.text ?? ''), { only: 'activities' })
      return proposal('การจัดโครงสร้างด้วย Hermes ใช้ได้ใน Phase 6', [], [`แยกอัตโนมัติได้ ${parsed.phases.length} ขั้น — ใช้ "วางเนื้อหากิจกรรมทั้งหมด" ระหว่างนี้; Hermes จะเสนอการจัดขั้นเป็น Change Set โดยไม่ตัดหรือเปลี่ยนเนื้อหา`])
    }
    case 'lesson.check': {
      const findings = validateLesson(data)
      return proposal(findings.length ? `พบ ${findings.length} รายการที่ควรตรวจ` : 'แผนครบถ้วน', [], findings.map((f) => f.message))
    }
    case 'lesson.draft_section':
      return proposal('ต้องใช้ Hermes (Phase 6) ในการร่างข้อความ', [], [`ส่วนที่ขอให้ร่าง: ${String(params.section ?? '')} — ยังไม่เรียกโมเดลในรอบนี้`])
    default:
      return proposal('ไม่รู้จักคำสั่งนี้', [], [name])
  }
}
