import { addPeopleCommand, addUnitCommand, autoRolesCommand, committeeUnits, directoryIndex, memberItemSchema, refreshPositions, sortMembersCommand, SORT_MODES, type CommitteeUnit, type SortMode } from '../committee/model.ts'
import type { DataSource, DocumentCommand, FieldSchema, JsonObject } from '../core/index.ts'
import { importCommand } from '../exam/import.ts'
import { compileExamIntent } from '../exam/hermes.ts'
import { parseExamText } from '../exam/parse.ts'
import { changeYear, renumber } from '../fidelity/intents.ts'
import { compileLessonIntent } from '../lesson/hermes.ts'

/**
 * A proposal from the assistant may be an INTENT instead of a list of
 * Document Commands: { type: 'intent', name, params }. It is turned into
 * commands HERE, in the teacher's own browser, by the same builders the
 * screens use (Committee, Exam, Lesson Plan) — when the proposal is shown
 * and again when it is accepted, against the document as it is then.
 *
 * So the model writes one small request ("put these staff ids in unit 2",
 * "import this exam text"), spends no tokens on sub-commands, and can
 * invent nothing structural: people are resolved from the school's own
 * directory by id; a unit, part or phase that does not exist is an error
 * the teacher sees, not a guess.
 *
 * The names here must match what the server accepts
 * (supabase/functions/_shared/hermes/documents.ts — checked by a test).
 */

export const INTENT_COMMAND = 'intent'

export interface IntentDeps {
  /** the school's staff directory (the same data source the Committee Builder uses) */
  staff?: DataSource
  /** the date positions are read as of; the order's own date when it has one */
  asOf: string
}

export const EXPANDABLE_INTENTS = [
  'change_year',
  'renumber',
  'committee.add_members',
  'committee.add_unit',
  'committee.auto_roles',
  'committee.sort_members',
  'committee.refresh_positions',
  'exam.import_text',
  'exam.create',
  'exam.add_question',
  'exam.edit_question',
  'exam.create_variant',
  'lesson.import_text',
  'lesson.import_activities',
  'lesson.apply_model',
  'lesson.add_activity',
  'lesson.toggle_section',
  'lesson.add_instrument',
  'lesson.assessment_from_objectives',
  'lesson.add_sheet',
] as const

export class IntentError extends Error {}

const isObject = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v)
const keep = (commands: (DocumentCommand | null | undefined)[]): DocumentCommand[] => commands.filter((c): c is DocumentCommand => !!c)

function unitOf(data: JsonObject, ref: unknown): CommitteeUnit {
  const label = String(ref ?? '').trim()
  const units = committeeUnits(data)
  const unit = units.find((u) => u.label === label) ?? units.find((u) => u.name && u.name === label)
  if (!unit) throw new IntentError(`ไม่พบฝ่าย "${label}" ในคำสั่งนี้ (มี: ${units.map((u) => `${u.label} ${u.name}`).join(', ') || 'ยังไม่มีฝ่าย'})`)
  return unit
}

async function expandOne(name: string, params: JsonObject, data: JsonObject, schema: FieldSchema, deps: IntentDeps): Promise<DocumentCommand[]> {
  if (name === 'change_year') {
    const delta = Number(params.delta)
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 10) throw new IntentError('delta ต้องเป็นจำนวนเต็ม −10 ถึง 10 (ไม่ใช่ 0)')
    return changeYear(delta).commands
  }
  if (name === 'renumber') return renumber(data).commands

  if (name.startsWith('committee.')) {
    const item = memberItemSchema(schema)
    if (!item) throw new IntentError('เอกสารนี้ไม่ใช่คำสั่งที่มีรายชื่อคณะกรรมการ')
    if (name === 'committee.add_unit') {
      const unitName = String(params.name ?? '').trim()
      if (!unitName) throw new IntentError('ระบุชื่อฝ่าย')
      return [addUnitCommand(params.parentUnit === undefined ? null : unitOf(data, params.parentUnit), unitName)]
    }
    if (name === 'committee.refresh_positions') {
      if (!deps.staff) throw new IntentError('ยังไม่ได้เชื่อมทะเบียนบุคลากร')
      const directory = directoryIndex(await deps.staff.search({ filters: { asOf: deps.asOf, status: 'all' }, limit: 2000 }))
      return keep([refreshPositions(data, item, directory, deps.asOf).command])
    }
    const unit = unitOf(data, params.unit)
    if (name === 'committee.auto_roles') return keep([autoRolesCommand(unit)])
    if (name === 'committee.sort_members') {
      const mode = (SORT_MODES.find((m) => m.key === params.mode)?.key ?? 'position') as SortMode
      return keep([sortMembersCommand(unit, mode)])
    }
    if (name === 'committee.add_members') {
      if (!deps.staff) throw new IntentError('ยังไม่ได้เชื่อมทะเบียนบุคลากร')
      const ids = Array.isArray(params.staffIds) ? params.staffIds.filter((v): v is string => typeof v === 'string') : []
      if (ids.length === 0) throw new IntentError('ระบุ staffIds จากทะเบียนบุคลากรอย่างน้อยหนึ่งคน')
      // the directory decides who these people are and what their position line says — never the model
      const records = await deps.staff.resolve(ids, { asOf: deps.asOf })
      if (records.length !== ids.length) throw new IntentError(`พบในทะเบียนบุคลากร ${records.length} จาก ${ids.length} คน — ไม่เพิ่มคนที่ไม่อยู่ในทะเบียน`)
      const { command, skipped } = addPeopleCommand(unit, item, records, deps.asOf)
      if (!command) throw new IntentError(`ทุกคนอยู่ในฝ่ายนี้แล้ว: ${skipped.join(', ')}`)
      return [command]
    }
  }

  if (name === 'exam.import_text') {
    const text = String(params.text ?? '')
    if (!text.trim()) throw new IntentError('ไม่มีข้อความข้อสอบ')
    const parsed = parseExamText(text, typeof data.choiceCount === 'number' ? { choiceCount: data.choiceCount } : {})
    const mode = params.mode === 'replace' || params.mode === 'new-parts' ? params.mode : 'append'
    const command = importCommand(data, parsed, { mode, part: Number.isInteger(params.part) ? Number(params.part) : 0 })
    if (!command) throw new IntentError('แยกข้อสอบจากข้อความไม่ได้ (ไม่พบข้อ) — ตรวจรูปแบบเลขข้อและตัวเลือก')
    return [command]
  }
  if (name.startsWith('exam.')) {
    const proposal = compileExamIntent(name, params, data)
    if (proposal.commands.length === 0) throw new IntentError(proposal.open.join(' · ') || proposal.summary)
    return proposal.commands
  }
  if (name.startsWith('lesson.')) {
    const proposal = compileLessonIntent(name, params, data)
    if (proposal.commands.length === 0) throw new IntentError(proposal.open.join(' · ') || proposal.summary)
    return proposal.commands
  }
  throw new IntentError(`ไม่รู้จักคำสั่งสำเร็จรูป "${name}"`)
}

export const hasIntent = (commands: readonly unknown[]): boolean => commands.some((c) => isObject(c) && c.type === INTENT_COMMAND)

/** Document Commands for a proposal: intents compiled against `data`, ordinary commands passed through in place. */
export async function expandCommands(commands: readonly unknown[], data: JsonObject, schema: FieldSchema, deps: IntentDeps): Promise<DocumentCommand[]> {
  const out: DocumentCommand[] = []
  for (const command of commands) {
    if (isObject(command) && command.type === INTENT_COMMAND) {
      const name = String(command.name ?? '')
      if (!(EXPANDABLE_INTENTS as readonly string[]).includes(name)) throw new IntentError(`ไม่รู้จักคำสั่งสำเร็จรูป "${name}"`)
      out.push(...(await expandOne(name, isObject(command.params) ? command.params : {}, data, schema, deps)))
    } else out.push(command as DocumentCommand)
  }
  return out
}
