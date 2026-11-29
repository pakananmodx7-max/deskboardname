import type { DocumentCommand, JsonObject, JsonValue } from '../core/index.ts'
import { list, strings, text } from './model.ts'
import { arabic } from './parse.ts'

/**
 * The curriculum entries a plan can PICK from (ADR-0026 §3). Until the Local
 * Curriculum Registry has its tables (ADR-0017 — a migration that waits for
 * the owner's approval), the list lives inside the plan as a snapshot:
 *
 *   imported   the teacher pastes the school's list (standards, indicators,
 *              local competencies, behaviours, careers) — codes are read only
 *              when written; nothing is generated
 *   previous   entries the teacher already used in their other lesson plans
 *
 * Picking copies the entry's code and text into the plan (the text as it was
 * on that day — a later change to the list does not alter this plan).
 */

export type CurriculumKind = 'standard' | 'indicator' | 'local-competency' | 'behavior' | 'career' | 'local-topic'
export const CURRICULUM_KIND_LABELS: Record<CurriculumKind, string> = {
  standard: 'มาตรฐาน', indicator: 'ตัวชี้วัด', 'local-competency': 'สมรรถนะท้องถิ่น', behavior: 'พฤติกรรมบ่งชี้', career: 'อาชีพ', 'local-topic': 'สาระท้องถิ่น',
}

export interface CurriculumEntry { kind: CurriculumKind; code: string; text: string; source: string }

const STANDARD = /^(?:มาตรฐาน(?:การเรียนรู้)?\s*)?([ก-ฮ]{1,2}\s?\d+(?:\.\d+)+)\s+(.+)$/
const INDICATOR = /^((?:[ก-ฮ]{1,2}\s?\d+(?:\.\d+)+\s*)?[มป]\.\s?\d+(?:\s?[–-]\s?\d+)?\/\d+(?:\s?,\s?\d+)*)\s+(.+)$/
const HEADINGS: [RegExp, CurriculumKind][] = [
  [/^มาตรฐาน(?:การเรียนรู้)?\s*:?$/, 'standard'],
  [/^(?:ตัวชี้วัด|ผลการเรียนรู้)\s*:?$/, 'indicator'],
  [/^สมรรถนะท้องถิ่น\s*:?$/, 'local-competency'],
  [/^พฤติกรรมบ่งชี้\s*:?$/, 'behavior'],
  [/^(?:อาชีพ|การบูรณาการอาชีพ)\s*:?$/, 'career'],
  [/^(?:สาระ(?:การเรียนรู้)?ท้องถิ่น|หัวข้อท้องถิ่น)\s*:?$/, 'local-topic'],
]

/** one entry per line; a heading line ("ตัวชี้วัด") says what the lines under it are */
export function parseCurriculumList(input: string, source = 'นำเข้า'): { entries: CurriculumEntry[]; skipped: string[] } {
  const entries: CurriculumEntry[] = []
  const skipped: string[] = []
  let kind: CurriculumKind | null = null
  for (const raw of input.replace(/\r\n?/g, '\n').split('\n')) {
    const line = arabic(raw).replace(/[\u00A0\t]/g, ' ').replace(/\u200B|\u200C|\u200D|\u2060|\uFEFF/g, '').replace(/^\s*[-•·▪◦*]\s*/, '').replace(/\s{2,}/g, ' ').trim()
    if (!line) continue
    const heading = HEADINGS.find(([re]) => re.test(line))
    if (heading) {
      kind = heading[1]
      continue
    }
    const indicator = INDICATOR.exec(line)
    const standard = STANDARD.exec(line)
    if (indicator) entries.push({ kind: 'indicator', code: indicator[1].replace(/\s+/g, ' ').trim(), text: indicator[2].trim(), source })
    else if (standard && kind !== 'indicator') entries.push({ kind: 'standard', code: standard[1].replace(/\s+/g, ' ').trim(), text: standard[2].trim(), source })
    else if (kind) entries.push({ kind, code: '', text: line, source })
    else skipped.push(line)
  }
  return { entries, skipped }
}

const keyOf = (e: Pick<CurriculumEntry, 'kind' | 'code' | 'text'>) => `${e.kind}|${e.code}|${e.text.replace(/\s+/g, '')}`

export function curriculumOf(data: JsonObject): CurriculumEntry[] {
  return list(data.curriculumList).map((x) => ({ kind: (text(x.kind) || 'standard') as CurriculumKind, code: text(x.code), text: text(x.text), source: text(x.source) })).filter((x) => x.text)
}

/** entries the teacher used in their other lesson plans (newest first, no repeats) */
export function previousPlanEntries(documents: { id: string; title?: string; data: JsonObject; updatedAt?: string; status?: string }[], currentId: string): CurriculumEntry[] {
  const seen = new Set<string>()
  const out: CurriculumEntry[] = []
  const plans = documents
    .filter((d) => d.id !== currentId && d.status !== 'cancelled' && Array.isArray(d.data.phases) && ('objectiveK' in d.data || 'indicators' in d.data))
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
  const add = (e: CurriculumEntry) => {
    if (!e.text || seen.has(keyOf(e))) return
    seen.add(keyOf(e))
    out.push(e)
  }
  for (const d of plans) {
    const source = `แผนเดิม: ${d.title ?? text(d.data.topic)}`
    for (const s of list(d.data.standards)) add({ kind: 'standard', code: text(s.code), text: text(s.text), source })
    for (const s of list(d.data.indicators)) add({ kind: 'indicator', code: text(s.code), text: text(s.text), source })
    const local = d.data.local && typeof d.data.local === 'object' && !Array.isArray(d.data.local) ? (d.data.local as JsonObject) : null
    if (local) {
      if (text(local.topic)) add({ kind: 'local-topic', code: '', text: text(local.topic), source })
      for (const c of list(local.competencies)) {
        add({ kind: 'local-competency', code: text(c.code), text: text(c.name), source })
        for (const b of strings(c.behaviors)) add({ kind: 'behavior', code: '', text: b, source })
      }
    }
    const career = d.data.career && typeof d.data.career === 'object' && !Array.isArray(d.data.career) ? (d.data.career as JsonObject) : null
    if (career && text(career.name)) add({ kind: 'career', code: '', text: text(career.name), source })
  }
  return out
}

/** keep imported entries in the plan's list (no repeats) */
export function addToListCommand(data: JsonObject, entries: CurriculumEntry[]): DocumentCommand | null {
  const current = curriculumOf(data)
  const seen = new Set(current.map(keyOf))
  const fresh = entries.filter((e) => !seen.has(keyOf(e)) && (seen.add(keyOf(e)), true))
  return fresh.length ? { type: 'set_field', path: ['curriculumList'], value: [...current, ...fresh] as unknown as JsonValue } : null
}

/**
 * The picked entries copied into the plan where each kind belongs: standards,
 * indicators, local competencies (with behaviours), the local topic, the
 * career. An entry the plan already has is not added twice. Picking a local
 * entry switches the local section on.
 */
export function pickCommand(data: JsonObject, picked: CurriculumEntry[]): DocumentCommand | null {
  const commands: DocumentCommand[] = []
  const has = (items: JsonObject[], e: CurriculumEntry, field = 'text') => items.some((x) => text(x[field]).replace(/\s+/g, '') === e.text.replace(/\s+/g, '') && text(x.code) === e.code)
  for (const kind of ['standard', 'indicator'] as const) {
    const key = kind === 'standard' ? 'standards' : 'indicators'
    const current = list(data[key]).filter((x) => text(x.code) || text(x.text))
    const add = picked.filter((e) => e.kind === kind && !has(current, e)).map((e) => ({ code: e.code, text: e.text, origin: e.source }))
    if (add.length) commands.push({ type: 'set_field', path: [key], value: [...current, ...add] as unknown as JsonValue })
  }
  const localPicked = picked.filter((e) => e.kind === 'local-competency' || e.kind === 'behavior' || e.kind === 'local-topic')
  if (localPicked.length) {
    const local = data.local && typeof data.local === 'object' && !Array.isArray(data.local) ? (data.local as JsonObject) : { topic: '', competenciesOn: true, behaviorsOn: true, competencies: [], resources: [], draft: true }
    const competencies: (JsonObject & { behaviors: string[] })[] = list(local.competencies).map((c) => ({ ...c, behaviors: strings(c.behaviors) }))
    for (const e of localPicked.filter((x) => x.kind === 'local-competency')) if (!has(competencies, e, 'name')) competencies.push({ code: e.code, name: e.text, behaviors: [] })
    const behaviors = localPicked.filter((x) => x.kind === 'behavior').map((x) => x.text)
    if (behaviors.length) {
      if (!competencies.length) competencies.push({ code: '', name: '', behaviors: [] })
      const last = competencies[competencies.length - 1]
      last.behaviors = [...last.behaviors, ...behaviors.filter((b) => !last.behaviors.includes(b))]
    }
    const topic = localPicked.find((x) => x.kind === 'local-topic')?.text
    commands.push({ type: 'set_field', path: ['local'], value: { ...local, ...(topic && !text(local.topic) ? { topic } : {}), competencies } as unknown as JsonValue })
  }
  const career = picked.find((e) => e.kind === 'career')
  if (career) {
    const current = data.career && typeof data.career === 'object' && !Array.isArray(data.career) ? (data.career as JsonObject) : { name: '', activity: '', draft: true }
    if (!text(current.name)) commands.push({ type: 'set_field', path: ['career'], value: { ...current, name: career.text } })
  }
  return commands.length === 0 ? null : commands.length === 1 ? commands[0] : { type: 'batch', commands }
}
