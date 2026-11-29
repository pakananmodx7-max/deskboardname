import type { DocumentCommand, JsonObject, JsonValue } from '../core/index.ts'
import { newId } from '../exam/model.ts'
import { list, text } from './model.ts'
import type { ParsedLesson } from './parse.ts'

/**
 * What a pasted lesson plan does to the document — ONE Document Command, so
 * a single Undo takes the whole import back:
 *
 *   fill-empty   only what the plan does not have yet is filled; lists are
 *                added to (forms and sheets appended)
 *   replace      every section found in the text replaces that section of
 *                the plan (the screen asks for confirmation first)
 *
 * Sections the text does not have are never touched.
 */

export type LessonImportMode = 'fill-empty' | 'replace'

const blank = (v: JsonValue | undefined) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0)

export interface LessonImport { command: DocumentCommand | null; applied: string[]; kept: string[] }

export function lessonImportCommand(data: JsonObject, parsed: ParsedLesson, mode: LessonImportMode, random: () => number = Math.random): LessonImport {
  const commands: DocumentCommand[] = []
  const applied: string[] = []
  const kept: string[] = []
  const put = (key: string, value: JsonValue, label: string, additive = false) => {
    if (blank(value) && !(key === 'reflection' && value === '')) return
    const current = data[key]
    if (mode === 'fill-empty' && !blank(current)) {
      if (additive && Array.isArray(current) && Array.isArray(value)) {
        commands.push({ type: 'set_field', path: [key], value: [...current, ...value] })
        applied.push(`${label} (เพิ่มต่อท้าย)`)
      } else kept.push(label)
      return
    }
    commands.push({ type: 'set_field', path: [key], value })
    applied.push(label)
  }

  const labels: Record<string, string> = {
    planNo: 'ลำดับแผน', unitName: 'หน่วยการเรียนรู้', topic: 'เรื่อง', subject: 'รายวิชา', subjectCode: 'รหัสวิชา', learningArea: 'กลุ่มสาระฯ', classroom: 'ระดับชั้น',
    academicYear: 'ปีการศึกษา', semester: 'ภาคเรียน', teacher: 'ผู้สอน', teachDate: 'วันที่สอน', minutes: 'เวลา',
    essence: 'สาระสำคัญ', content: 'สาระการเรียนรู้', objectiveK: 'จุดประสงค์ด้านความรู้ (K)', objectiveP: 'จุดประสงค์ด้านทักษะ (P)', objectiveA: 'จุดประสงค์ด้านคุณลักษณะ (A)', reflection: 'บันทึกหลังการสอน',
  }
  for (const [key, value] of Object.entries(parsed.fields)) if (labels[key]) put(key, value as JsonValue, labels[key])

  put('standards', parsed.standards.map((s) => ({ ...s, origin: 'imported-text' })) as unknown as JsonValue, 'มาตรฐานการเรียนรู้')
  put('indicators', parsed.indicators.map((s) => ({ ...s, origin: 'imported-text' })) as unknown as JsonValue, 'ตัวชี้วัด')
  if (parsed.characteristics) put('characteristics', parsed.characteristics, 'คุณลักษณะอันพึงประสงค์')
  if (parsed.competencies) put('competencies', parsed.competencies, 'สมรรถนะสำคัญ')
  if (parsed.local) {
    const local = { topic: parsed.local.topic, competenciesOn: true, behaviorsOn: true, competencies: parsed.local.competencies.map((c) => ({ name: c.name, behaviors: c.behaviors })), resources: [], draft: true }
    put('local', local as unknown as JsonValue, 'หลักสูตรท้องถิ่น')
  }
  if (parsed.career) put('career', { ...parsed.career, draft: true }, 'การบูรณาการอาชีพ')
  if (parsed.phases.length) {
    if (mode === 'replace' || blank(data.phases) || list(data.phases).every((p) => list(p.steps).length === 0)) {
      if (parsed.model) commands.push({ type: 'set_field', path: ['model'], value: parsed.model })
      if (parsed.modelName) commands.push({ type: 'set_field', path: ['modelName'], value: parsed.modelName })
      commands.push({ type: 'set_field', path: ['phases'], value: parsed.phases.map((p) => ({ name: p.name, numbered: p.numbered, ...(p.activity ? { activity: p.activity } : {}), steps: p.steps.map((s) => ({ text: s.text, ...(s.note ? { note: s.note } : {}) })) })) as unknown as JsonValue })
      applied.push('กระบวนการจัดการเรียนรู้')
    } else kept.push('กระบวนการจัดการเรียนรู้')
  }
  put('media', parsed.media, 'สื่อและแหล่งเรียนรู้')
  put('assessment', parsed.assessment as unknown as JsonValue, 'การวัดและประเมินผล')
  if (parsed.instruments.length) {
    const fresh = parsed.instruments.map((x) => ({ id: newId('ins', random), kind: x.kind, title: x.title, scale: x.kind === 'checklist' ? 3 : 4, criteria: [], bands: x.bands, pass: x.pass, roster: 'students', blankRows: 10, perStudent: false }))
    put('instruments', fresh as unknown as JsonValue, 'แบบประเมิน', true)
  }
  if (parsed.sheets.length) {
    const fresh = parsed.sheets.map((s) => ({ id: newId('sht', random), kind: s.kind, title: s.title, instructions: s.instructions, content: s.content, questions: s.questions, memberLines: 0 }))
    put('sheets', fresh as unknown as JsonValue, 'ใบงาน / ใบความรู้', true)
  }
  const command: DocumentCommand | null = commands.length === 0 ? null : commands.length === 1 ? commands[0] : { type: 'batch', commands }
  return { command, applied, kept }
}

/** the header facts the text gives that differ from what the plan already says (shown before a replace) */
export function headerConflicts(data: JsonObject, parsed: ParsedLesson): string[] {
  return ['subject', 'subjectCode', 'classroom', 'teacher', 'topic'].filter((k) => parsed.fields[k] !== undefined && text(data[k]) && text(data[k]) !== text(parsed.fields[k] as JsonValue))
}
