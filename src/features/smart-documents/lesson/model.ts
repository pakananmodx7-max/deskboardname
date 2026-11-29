import { isObject, type DataPath, type DocumentCommand, type JsonObject, type JsonValue } from '../core/index.ts'
import { newId } from '../exam/model.ts'
import { LEARNING_MODELS } from '../templates/shared.ts'
import type { InstrumentKind, SheetKind } from '../templates/lesson-template.ts'

/**
 * Smart Lesson Plan Builder (Phase 5C, ADR-0026) — reading a lesson plan and
 * the Document Commands that change it. Every function returns a command
 * built from the latest data, so the studio's queued save, Undo, Autosave
 * and Revision History work as for any other edit. Nothing here invents a
 * standard, an indicator or a local competency: lists are filled from what
 * the teacher typed, picked or imported.
 */

export const text = (v: JsonValue | undefined) => (v === undefined || v === null ? '' : String(v).trim())
export const list = (v: JsonValue | undefined): JsonObject[] => (Array.isArray(v) ? v.filter(isObject) : [])
export const strings = (v: JsonValue | undefined): string[] => (Array.isArray(v) ? v.map((x) => text(x)).filter(Boolean) : [])

// ── learning models ─────────────────────────────────────────────────

export interface Stage { name: string; numbered: boolean }

const open = (name: string): Stage => ({ name, numbered: false })
const step = (name: string): Stage => ({ name, numbered: true })

/**
 * The stages a model starts with — a starting point the teacher edits, not
 * a rule. "Numbered" stages print as "ขั้นที่ 1 …" under "ขั้นสอน", between
 * an opening and a summary that are not numbered (the school's PBL plans).
 */
export const MODEL_STAGES: Record<string, Stage[]> = {
  [LEARNING_MODELS[0]]: [open('ขั้นนำเข้าสู่บทเรียน'), step('การกำหนดประเด็นปัญหา'), step('ทำความเข้าใจกับปัญหา'), step('ดำเนินการศึกษาค้นคว้า'), step('สังเคราะห์ความรู้'), step('นำเสนอและประเมินผลงาน'), open('ขั้นสรุป')],
  [LEARNING_MODELS[1]]: [open('ขั้นนำเข้าสู่บทเรียน'), step('นำเสนอสถานการณ์และตั้งคำถาม'), step('วางแผนโครงงาน'), step('ลงมือปฏิบัติ'), step('นำเสนอผลงาน'), step('ประเมินและสะท้อนผล'), open('ขั้นสรุป')],
  [LEARNING_MODELS[2]]: [step('สร้างความสนใจ (Engage)'), step('สำรวจและค้นหา (Explore)'), step('อธิบายและลงข้อสรุป (Explain)'), step('ขยายความรู้ (Elaborate)'), step('ประเมิน (Evaluate)')],
  [LEARNING_MODELS[3]]: [open('ขั้นนำ'), step('ลงมือทำกิจกรรม'), step('แลกเปลี่ยนเรียนรู้'), step('สะท้อนคิด'), open('ขั้นสรุป')],
  [LEARNING_MODELS[4]]: [open('ขั้นนำเข้าสู่เกม'), step('อธิบายกติกาและเป้าหมาย'), step('เล่นเกม'), step('ถอดบทเรียนจากเกม'), open('ขั้นสรุป')],
  [LEARNING_MODELS[5]]: [open('ขั้นนำ'), step('แบ่งกลุ่มและมอบหมายงาน'), step('ทำงานกลุ่ม'), step('นำเสนอ'), open('ขั้นสรุปและประเมิน')],
  [LEARNING_MODELS[6]]: [open('ขั้นนำ'), open('ขั้นสอน'), open('ขั้นสรุป')],
}

export const CUSTOM_MODEL = LEARNING_MODELS[6]

/** the model's name as the plan prints it — a custom model prints the teacher's own name for it */
export function modelLabel(data: JsonObject): string {
  const model = text(data.model)
  if (model === CUSTOM_MODEL) return text(data.modelName)
  return model
}

export interface Phase { index: number; name: string; numbered: boolean; activity: string; minutes: number | null; steps: JsonObject[]; item: JsonObject }

export function phasesOf(data: JsonObject): Phase[] {
  return list(data.phases).map((item, index) => ({ index, item, name: text(item.name), numbered: item.numbered === true, activity: text(item.activity), minutes: typeof item.minutes === 'number' ? item.minutes : null, steps: list(item.steps) }))
}

/** "ขั้นที่ n" of each numbered stage (n counts the numbered stages only) */
export function stageNumbers(phases: Phase[]): (number | null)[] {
  let n = 0
  return phases.map((p) => (p.numbered ? ++n : null))
}

/**
 * Switch the model: the stages become the model's own, and the activities a
 * stage of the same name already had stay in it. Stages with activities the
 * new model has no stage for are kept at the end — nothing typed is lost.
 */
export function applyModelCommand(data: JsonObject, model: string): DocumentCommand {
  const stages = MODEL_STAGES[model] ?? MODEL_STAGES[CUSTOM_MODEL]
  const old = phasesOf(data)
  const key = (s: string) => s.replace(/^ขั้น(ที่\s*\d+)?\s*/, '').replace(/\s+/g, '')
  const used = new Set<number>()
  const phases: JsonObject[] = stages.map((s) => {
    const match = old.find((p) => !used.has(p.index) && key(p.name) === key(s.name))
    if (match) used.add(match.index)
    return { name: s.name, numbered: s.numbered, ...(match?.activity ? { activity: match.activity } : {}), steps: match ? match.steps : [] }
  })
  for (const p of old) if (!used.has(p.index) && p.steps.length) phases.push(p.item)
  return { type: 'batch', commands: [{ type: 'set_field', path: ['model'], value: model }, { type: 'set_field', path: ['phases'], value: phases as unknown as JsonValue }] }
}

const phasePath = (phase: number): DataPath => ['phases', phase]
const stepsPath = (phase: number): DataPath => ['phases', phase, 'steps']
const move = (path: DataPath, from: number, to: number, count: number): DocumentCommand | null => (to < 0 || to >= count || to === from ? null : { type: 'move_block_item', path, from, to })

export const addPhaseCommand = (name: string, numbered: boolean, at?: number): DocumentCommand => ({ type: 'add_block_item', path: ['phases'], item: { name, numbered, steps: [] }, ...(at === undefined ? {} : { index: at }) })
export const removePhaseCommand = (phase: number): DocumentCommand => ({ type: 'remove_block_item', path: ['phases'], index: phase })
export const movePhaseCommand = (data: JsonObject, phase: number, to: number) => move(['phases'], phase, to, phasesOf(data).length)
export const setPhaseCommand = (phase: number, key: 'name' | 'numbered' | 'activity' | 'minutes', value: JsonValue): DocumentCommand =>
  value === '' || value === null ? { type: 'clear_field', path: [...phasePath(phase), key] } : { type: 'set_field', path: [...phasePath(phase), key], value }

export const addStepCommand = (phase: number, textValue = '', at?: number): DocumentCommand => ({ type: 'add_block_item', path: stepsPath(phase), item: { text: textValue }, ...(at === undefined ? {} : { index: at }) })
export const removeStepCommand = (phase: number, index: number): DocumentCommand => ({ type: 'remove_block_item', path: stepsPath(phase), index })
export const setStepCommand = (phase: number, index: number, key: 'text' | 'note' | 'question' | 'media' | 'image', value: JsonValue): DocumentCommand =>
  value === '' || value === null ? { type: 'clear_field', path: [...stepsPath(phase), index, key] } : { type: 'set_field', path: [...stepsPath(phase), index, key], value }

/** up/down within a stage; past its first or last activity it goes on into the stage before or after */
export function moveStepCommand(data: JsonObject, phase: number, index: number, direction: -1 | 1): DocumentCommand | null {
  const phases = phasesOf(data)
  const here = phases[phase]
  if (!here?.steps[index]) return null
  const to = index + direction
  if (to >= 0 && to < here.steps.length) return { type: 'move_block_item', path: stepsPath(phase), from: index, to }
  const other = phases[phase + direction]
  if (!other) return null
  return { type: 'transfer_block_item', from: { path: stepsPath(phase), index }, to: { path: stepsPath(phase + direction), index: direction === 1 ? 0 : other.steps.length } }
}

/** to the end of another stage */
export const transferStepCommand = (data: JsonObject, phase: number, index: number, target: number): DocumentCommand | null =>
  target === phase || !phasesOf(data)[target] || !phasesOf(data)[phase]?.steps[index] ? null : { type: 'transfer_block_item', from: { path: stepsPath(phase), index }, to: { path: stepsPath(target) } }

// ── optional sections ───────────────────────────────────────────────

export type OptionalSection = 'local' | 'career' | 'rubric' | 'reflection'

export function sectionOn(data: JsonObject, key: OptionalSection): boolean {
  const value = data[key]
  if (key === 'rubric') return Array.isArray(value)
  if (key === 'reflection') return typeof value === 'string'
  return isObject(value as JsonValue)
}

export function toggleSectionCommand(data: JsonObject, key: OptionalSection, on: boolean): DocumentCommand | null {
  if (sectionOn(data, key) === on) return null
  if (!on) return { type: 'set_field', path: [key], value: null }
  const fresh: Record<OptionalSection, JsonValue> = {
    local: { topic: '', competenciesOn: true, behaviorsOn: true, competencies: [], resources: [], draft: true },
    career: { name: '', activity: '', draft: true },
    rubric: [],
    reflection: '',
  }
  return { type: 'set_field', path: [key], value: fresh[key] }
}

// ── assessment instruments ──────────────────────────────────────────

export const DEFAULT_LEVEL_NOTES: Record<number, string[]> = {
  3: ['แสดงพฤติกรรมได้ชัดเจนและสม่ำเสมอ', 'แสดงพฤติกรรมได้เป็นส่วนใหญ่', 'เริ่มแสดงพฤติกรรม แต่ยังต้องได้รับการส่งเสริม'],
  4: ['ดีมาก', 'ดี', 'พอใช้', 'ควรพัฒนา'],
}
const QUALITY = ['ดีมาก', 'ดี', 'พอใช้', 'ควรพัฒนา']

/**
 * Score bands from the number of criteria and levels: the highest possible
 * total down to the lowest (every criterion at level 1), in four steps —
 * 3 criteria × 4 levels gives 10–12 ดีมาก, 8–9 ดี, 6–7 พอใช้, 3–5 ควรพัฒนา.
 * A starting point: the teacher edits the bands.
 */
export function defaultBands(criteria: number, scale: number): { range: string; quality: string }[] {
  const max = criteria * scale
  const min = criteria
  if (criteria < 1 || max - min < 3) return []
  const cuts = [Math.round(max * 0.8), Math.round(max * 0.65), Math.round(max * 0.5)].map((n) => Math.max(min + 1, n))
  const bounds = [[cuts[0], max], [cuts[1], cuts[0] - 1], [cuts[2], cuts[1] - 1], [min, cuts[2] - 1]]
  return bounds.filter(([lo, hi]) => hi >= lo).map(([lo, hi], i) => ({ range: lo === hi ? `${lo} คะแนน` : `${lo}–${hi} คะแนน`, quality: QUALITY[i] }))
}

export interface Instrument {
  index: number; id: string; kind: InstrumentKind; title: string; scale: number
  criteria: { name: string; levels: string[] }[]; levelNotes: string[]; bands: { range: string; quality: string }[]
  pass: string; roster: 'students' | 'blank'; blankRows: number; perStudent: boolean
}

export function instrumentsOf(data: JsonObject): Instrument[] {
  return list(data.instruments).map((item, index) => {
    const kind: InstrumentKind = item.kind === 'checklist' ? 'checklist' : 'score-sheet'
    const scale = typeof item.scale === 'number' && item.scale >= 2 && item.scale <= 5 ? item.scale : kind === 'checklist' ? 3 : 4
    const criteria = list(item.criteria).map((c) => ({ name: text(c.name), levels: Array.isArray(c.levels) ? c.levels.map((l) => text(l)) : [] }))
    const bands = list(item.bands).map((b) => ({ range: text(b.range), quality: text(b.quality) })).filter((b) => b.range || b.quality)
    return {
      index, id: text(item.id), kind, title: text(item.title), scale, criteria,
      levelNotes: Array.isArray(item.levelNotes) ? item.levelNotes.map((l) => text(l)) : [],
      bands: bands.length ? bands : defaultBands(criteria.length, scale),
      pass: text(item.pass), roster: item.roster === 'blank' ? 'blank' : 'students',
      blankRows: typeof item.blankRows === 'number' ? item.blankRows : 10, perStudent: item.perStudent === true,
    }
  })
}

export type InstrumentPreset = 'rubric' | 'characteristics' | 'competencies' | 'local' | 'objectives'

export const INSTRUMENT_PRESETS: Record<InstrumentPreset, string> = {
  rubric: 'แบบประเมินผลงาน / ใบงาน (Rubric 4 ระดับ)',
  objectives: 'แบบประเมินตามจุดประสงค์ K P A',
  characteristics: 'แบบประเมินคุณลักษณะอันพึงประสงค์',
  competencies: 'แบบประเมินสมรรถนะสำคัญของผู้เรียน',
  local: 'แบบประเมินสมรรถนะท้องถิ่น',
}

/**
 * A new instrument. The items of a characteristics, competency or local form
 * are the ones THIS plan selected (or the teacher's own local competencies) —
 * nothing is added that the plan does not have.
 */
export function newInstrument(data: JsonObject, preset: InstrumentPreset, random: () => number = Math.random): JsonObject {
  const id = newId('ins', random)
  const criterion = (name: string, scale: number) => ({ name, levels: Array.from({ length: scale }, () => '') })
  switch (preset) {
    case 'characteristics':
    case 'competencies': {
      // only what this plan selected; nothing selected = an empty form for the teacher to fill
      const items = strings(data[preset])
      return { id, kind: 'checklist', title: INSTRUMENT_PRESETS[preset], scale: 3, criteria: items.map((n) => criterion(n, 3)), levelNotes: DEFAULT_LEVEL_NOTES[3], pass: `ได้รวม ${Math.max(1, Math.ceil(items.length * 3 * 0.55))} คะแนนขึ้นไป`, roster: 'students', blankRows: 0, perStudent: false }
    }
    case 'local': {
      const local = isObject(data.local as JsonValue) ? (data.local as JsonObject) : {}
      const rows = list(local.competencies).flatMap((c) => {
        const behaviors = strings(c.behaviors)
        return behaviors.length ? behaviors.map((b) => criterion(b, 3)) : text(c.name) ? [criterion(text(c.name), 3)] : []
      })
      return { id, kind: 'checklist', title: INSTRUMENT_PRESETS.local, scale: 3, criteria: rows, levelNotes: DEFAULT_LEVEL_NOTES[3], pass: 'ระดับ 2 ขึ้นไปทุกรายการ', roster: 'students', blankRows: 0, perStudent: false }
    }
    case 'objectives': {
      const rows = (['objectiveK', 'objectiveP', 'objectiveA'] as const).filter((k) => text(data[k])).map((k) => criterion(text(data[k]).split('\n')[0].replace(/^[-*\d.)\s]+/, ''), 4))
      return { id, kind: 'score-sheet', title: INSTRUMENT_PRESETS.objectives, scale: 4, criteria: rows, levelNotes: DEFAULT_LEVEL_NOTES[4], pass: 'ระดับ ดี ขึ้นไป', roster: 'students', blankRows: 10, perStudent: false }
    }
    default:
      return { id, kind: 'score-sheet', title: 'แบบประเมินผลงาน', scale: 4, criteria: [criterion('', 4), criterion('', 4), criterion('', 4)], levelNotes: DEFAULT_LEVEL_NOTES[4], pass: 'ระดับ ดี ขึ้นไป', roster: 'students', blankRows: 10, perStudent: false }
  }
}

const insPath = (i: number): DataPath => ['instruments', i]
export const addInstrumentCommand = (item: JsonObject): DocumentCommand => ({ type: 'add_block_item', path: ['instruments'], item })
export const removeInstrumentCommand = (i: number): DocumentCommand => ({ type: 'remove_block_item', path: ['instruments'], index: i })
export const moveInstrumentCommand = (data: JsonObject, i: number, to: number) => move(['instruments'], i, to, list(data.instruments).length)
export const setInstrumentCommand = (i: number, key: string, value: JsonValue): DocumentCommand =>
  value === '' || value === null ? { type: 'clear_field', path: [...insPath(i), key] } : { type: 'set_field', path: [...insPath(i), key], value }

/** a new number of levels: every criterion gets that many descriptions (kept from the top) */
export function setScaleCommand(data: JsonObject, i: number, scale: number): DocumentCommand | null {
  const item = list(data.instruments)[i]
  if (!item) return null
  const criteria = list(item.criteria).map((c) => {
    const levels = Array.isArray(c.levels) ? c.levels.map((l) => text(l)) : []
    return { ...c, levels: Array.from({ length: scale }, (_, k) => levels[k] ?? '') }
  })
  const notes = DEFAULT_LEVEL_NOTES[scale] ?? Array.from({ length: scale }, () => '')
  return { type: 'set_field', path: insPath(i), value: { ...item, scale, criteria, levelNotes: notes, bands: [] } as unknown as JsonValue }
}

export const addCriterionCommand = (data: JsonObject, i: number): DocumentCommand => {
  const scale = instrumentsOf(data)[i]?.scale ?? 4
  return { type: 'add_block_item', path: [...insPath(i), 'criteria'], item: { name: '', levels: Array.from({ length: scale }, () => '') } }
}
export const removeCriterionCommand = (i: number, c: number): DocumentCommand => ({ type: 'remove_block_item', path: [...insPath(i), 'criteria'], index: c })
export const moveCriterionCommand = (data: JsonObject, i: number, c: number, to: number) => move([...insPath(i), 'criteria'], c, to, instrumentsOf(data)[i]?.criteria.length ?? 0)
export const setCriterionCommand = (i: number, c: number, name: string): DocumentCommand => ({ type: 'set_field', path: [...insPath(i), 'criteria', c, 'name'], value: name })
export function setLevelCommand(data: JsonObject, i: number, c: number, level: number, value: string): DocumentCommand | null {
  const ins = instrumentsOf(data)[i]
  const crit = ins?.criteria[c]
  if (!ins || !crit) return null
  const levels = Array.from({ length: ins.scale }, (_, k) => crit.levels[k] ?? '')
  levels[level] = value
  return { type: 'set_field', path: [...insPath(i), 'criteria', c, 'levels'], value: levels }
}
/** the bands written out (from the automatic ones) so the teacher can edit them */
export const setBandsCommand = (i: number, bands: { range: string; quality: string }[]): DocumentCommand => ({ type: 'set_field', path: [...insPath(i), 'bands'], value: bands as unknown as JsonValue })

// ── students ────────────────────────────────────────────────────────

export interface Student { number: number | null; name: string }

export function studentsOf(data: JsonObject): Student[] {
  return list(data.students).map((s) => ({ number: typeof s.number === 'number' ? s.number : null, name: text(s.name) })).filter((s) => s.name)
}

/** the class list read from Class N, as a snapshot in this plan (ordered by number) */
export function setStudentsCommand(records: { id: string; value: JsonObject }[], classroom: string): DocumentCommand {
  const students = records
    .map((r) => ({ number: typeof r.value.number === 'number' ? r.value.number : null, name: text(r.value.name), studentId: r.id }))
    .filter((s) => s.name)
    .sort((a, b) => (a.number ?? 9999) - (b.number ?? 9999))
  return { type: 'batch', commands: [{ type: 'set_field', path: ['students'], value: students as unknown as JsonValue }, { type: 'set_field', path: ['studentsFrom'], value: classroom }] }
}

// ── the package: worksheets, knowledge sheets, attachments ──────────

export function newSheet(kind: SheetKind, number: number, random: () => number = Math.random): JsonObject {
  const id = newId('sht', random)
  switch (kind) {
    case 'knowledge':
      return { id, kind, title: `ใบความรู้ที่ ${number}`, content: '' }
    case 'attachment':
      return { id, kind, title: `เอกสารแนบ ${number}`, content: '' }
    default:
      return { id, kind, title: `ใบงานที่ ${number}`, instructions: '', questions: [{ text: '', lines: 4 }], memberLines: 0 }
  }
}

export interface Sheet { index: number; id: string; kind: SheetKind; title: string; item: JsonObject }
export function sheetsOf(data: JsonObject): Sheet[] {
  return list(data.sheets).map((item, index) => ({ index, item, id: text(item.id), kind: item.kind === 'knowledge' || item.kind === 'attachment' ? item.kind : 'worksheet', title: text(item.title) }))
}

export const addSheetCommand = (item: JsonObject): DocumentCommand => ({ type: 'add_block_item', path: ['sheets'], item })
export const removeSheetCommand = (i: number): DocumentCommand => ({ type: 'remove_block_item', path: ['sheets'], index: i })
export const moveSheetCommand = (data: JsonObject, i: number, to: number) => move(['sheets'], i, to, list(data.sheets).length)
export const setSheetCommand = (i: number, key: string, value: JsonValue): DocumentCommand =>
  value === '' || value === null ? { type: 'clear_field', path: ['sheets', i, key] } : { type: 'set_field', path: ['sheets', i, key], value }
export const addQuestionCommand = (i: number): DocumentCommand => ({ type: 'add_block_item', path: ['sheets', i, 'questions'], item: { text: '', lines: 4 } })
export const removeQuestionCommand = (i: number, q: number): DocumentCommand => ({ type: 'remove_block_item', path: ['sheets', i, 'questions'], index: q })
export const moveQuestionCommand = (data: JsonObject, i: number, q: number, to: number) => move(['sheets', i, 'questions'], q, to, list(list(data.sheets)[i]?.questions).length)
export const setQuestionCommand = (i: number, q: number, key: 'text' | 'lines', value: JsonValue): DocumentCommand => ({ type: 'set_field', path: ['sheets', i, 'questions', q, key], value })

// ── simple lists (assessment rows, media, standards, indicators) ────

export const addRowCommand = (path: DataPath, item: JsonValue): DocumentCommand => ({ type: 'add_block_item', path, item })
export const removeRowCommand = (path: DataPath, index: number): DocumentCommand => ({ type: 'remove_block_item', path, index })
export const moveRowCommand = (path: DataPath, from: number, to: number, count: number) => move(path, from, to, count)

/** one assessment row for every K/P/A objective that has none yet (matched on the objective's opening words) */
export function assessmentFromObjectives(data: JsonObject): DocumentCommand | null {
  const rows = list(data.assessment)
  const have = rows.map((r) => text(r.objective))
  const labels = { objectiveK: 'ด้านความรู้ (K)', objectiveP: 'ด้านทักษะและกระบวนการ (P)', objectiveA: 'ด้านคุณลักษณะและเจตคติ (A)' } as const
  const add: JsonObject[] = []
  for (const [key, label] of Object.entries(labels) as [keyof typeof labels, string][]) {
    const objective = text(data[key])
    if (!objective) continue
    const head = `${label} ${objective.split('\n')[0]}`.trim()
    if (have.some((h) => h.startsWith(label) || (h && head.includes(h.slice(0, 20))))) continue
    add.push({ objective: head, method: '', tool: '', criteria: '' })
  }
  return add.length ? { type: 'set_field', path: ['assessment'], value: [...rows, ...add] as unknown as JsonValue } : null
}
