import { isObject, type DocumentCommand, type JsonObject, type JsonValue } from '../core/index.ts'
import { partsOf } from './model.ts'
import type { ParsedExam } from './parse.ts'

/**
 * What a bulk import does to the exam — ONE Document Command, so a single
 * Undo takes the whole import back:
 *
 *   append      the questions (and passages) go after those of the chosen part
 *   replace     they replace the questions and passages of the chosen part
 *               (the screen asks for confirmation first)
 *   new-parts   every part of the pasted text becomes a new part at the end
 *
 * Numbers are not taken from the text: the Global Numbering Engine numbers
 * the paper again from the data.
 */

export type ImportMode = 'append' | 'replace' | 'new-parts'

export interface ImportOptions {
  mode: ImportMode
  /** the part to append to or replace (append / replace) */
  part: number
  /** set the exam's choice count to this (when the pasted questions all have 5 choices, say) */
  choiceCount?: number
}

const list = (v: JsonValue | undefined): JsonObject[] => (Array.isArray(v) ? v.filter(isObject) : [])

export function importCommand(data: JsonObject, parsed: ParsedExam, options: ImportOptions): DocumentCommand | null {
  const items = parsed.parts.flatMap((p) => p.items)
  if (!items.length) return null
  const commands: DocumentCommand[] = []
  const existing = list(data.parts)

  if (options.mode === 'new-parts' || existing.length === 0) {
    const fresh = parsed.parts.map((p, i) => ({ title: p.title || `ตอนที่ ${existing.length + i + 1}`, instructions: '', passages: p.passages, items: p.items }))
    commands.push({ type: 'set_field', path: ['parts'], value: [...existing, ...fresh] as unknown as JsonValue })
  } else {
    const target = partsOf(data)[options.part]
    if (!target) return null
    const passages = parsed.parts.flatMap((p) => p.passages)
    const keep = options.mode === 'append'
    commands.push({ type: 'set_field', path: ['parts', options.part, 'items'], value: [...(keep ? target.items : []), ...items] as unknown as JsonValue })
    commands.push({ type: 'set_field', path: ['parts', options.part, 'passages'], value: [...(keep ? target.passages : []), ...passages] as unknown as JsonValue })
  }
  if (options.choiceCount && options.choiceCount !== data.choiceCount) commands.push({ type: 'set_field', path: ['choiceCount'], value: options.choiceCount })
  return commands.length === 1 ? commands[0] : { type: 'batch', commands }
}

/** the most common number of choices in the pasted questions, when the exam should follow it */
export function suggestedChoiceCount(parsed: ParsedExam, current: number): number | null {
  const counts = Object.entries(parsed.stats.choiceCounts).map(([n, c]) => [Number(n), c] as const).sort((a, b) => b[1] - a[1])
  const top = counts[0]
  if (!top || top[0] === current || top[0] < 4 || top[0] > 5) return null
  const total = counts.reduce((n, [, c]) => n + c, 0)
  return top[1] / total >= 0.8 ? top[0] : null
}
