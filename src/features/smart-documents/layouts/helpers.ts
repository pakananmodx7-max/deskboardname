import { formatValue, getAt, withNumerals, type FieldSchema, type JsonObject, type JsonValue, type NumeralStyle } from '../core/index.ts'
import { parseRichText } from '../ui/rich-text.ts'
import type { Align, ImageBlock, LayoutDocument, LayoutStyle, ParagraphBlock, Run, TableBlock, TableCell, TableRow } from './model.ts'

/**
 * What a layout function receives. Everything outside the document's own
 * data comes from the Data Source Registry (the school profile) — a layout
 * never invents a name, a position or a date.
 */
export interface SchoolInfo {
  name: string | null
  address?: string | null
  affiliation?: string | null
  areaOffice?: string | null
  phone?: string | null
  email?: string | null
  website?: string | null
  /** data URL of the school's logo, when one is stored in the School Profile */
  logo?: string | null
}

export interface LayoutContext {
  data: JsonObject
  schema: FieldSchema
  formatters: Record<string, string>
  numeralStyle: NumeralStyle
  school: SchoolInfo
  status: 'draft' | 'final' | 'cancelled'
  /** typography and page settings: the document type's defaults with the template's "x-style" on top */
  style: LayoutStyle
  /** an exam printed as another set (ชุด B, C …): its label, and for each question its number in ชุด A */
  variant?: { label: string; original: number[] } | null
  /** a lesson plan printed in part: the plan, its assessment forms, its sheets (all, or one) — default the whole package */
  lessonPart?: { part: 'package' | 'plan' | 'forms' | 'sheets'; sheet?: number } | null
}

/** collects the labels of the blanks a layout had to draw */
export class Blanks {
  readonly labels: string[] = []
  note(label: string): void {
    if (!this.labels.includes(label)) this.labels.push(label)
  }
}

export const DOTS = (n: number) => '.'.repeat(n)

export const t = (text: string, o: Omit<Run, 'text'> = {}): Run => ({ text, ...o })
export const b = (text: string, o: Omit<Run, 'text'> = {}): Run => ({ text, bold: true, ...o })
/** the text of a data field shown as it is stored: editable on the page, and tied to the form by its path */
export const f = (path: string, text: string, o: Omit<Run, 'text' | 'field'> = {}): Run => ({ text, field: path, ...o })
/** true when a rich-text value is one plain line: only then is the page text the stored text */
export const isPlainLine = (value: string): boolean => value.trim() !== '' && !/[\n*_]/.test(value) && !/^\s*(-|\d+[.)])\s/.test(value)
/** a dotted gap for a value the user has not given yet */
export const gap = (n = 24): Run => ({ text: DOTS(n), blank: true })

export function p(content: string | Run | Run[], o: Omit<ParagraphBlock, 'kind' | 'runs'> = {}): ParagraphBlock {
  const runs = typeof content === 'string' ? [t(content)] : Array.isArray(content) ? content : [content]
  return { kind: 'paragraph', runs, ...o }
}

/** เนื้อความ: the body style (justified, first line indented) */
export const body = (content: string | Run | Run[], o: Omit<ParagraphBlock, 'kind' | 'runs' | 'role'> = {}): ParagraphBlock => p(content, { role: 'body', ...o })
export const center = (content: string | Run | Run[], o: Omit<ParagraphBlock, 'kind' | 'runs' | 'role'> = {}): ParagraphBlock => p(content, { role: 'center', ...o })
export const heading = (content: string | Run | Run[], o: Omit<ParagraphBlock, 'kind' | 'runs' | 'role'> = {}): ParagraphBlock => p(content, { role: 'heading', ...o })

/** the parts of a LayoutDocument every layout fills the same way */
export function pageOf(ctx: LayoutContext): Pick<LayoutDocument, 'page' | 'font' | 'style' | 'watermark'> {
  return {
    page: { size: 'A4', marginsCm: ctx.style.marginsCm },
    font: { family: ctx.style.fontFamily, sizePt: ctx.style.fontSizePt },
    style: ctx.style,
    watermark: ctx.status === 'draft' ? 'ฉบับร่าง' : ctx.status === 'cancelled' ? 'ยกเลิก' : null,
  }
}

export const image = (asset: ImageBlock['asset'], heightCm: number, align: Align = 'center', afterPt?: number): ImageBlock => ({ kind: 'image', asset, heightCm, align, afterPt })

export const cell = (content: TableCell['blocks'] | ParagraphBlock | ImageBlock | string, o: Omit<TableCell, 'blocks'> = {}): TableCell => ({
  blocks: typeof content === 'string' ? [p(content)] : Array.isArray(content) ? content : [content],
  ...o,
})
export const row = (cells: (TableCell | string)[], o: Omit<TableRow, 'cells'> = {}): TableRow => ({ cells: cells.map((c) => (typeof c === 'string' ? cell(c) : c)), ...o })
export const table = (widthsCm: number[], rows: TableRow[], border: TableBlock['border'] = 'none', o: Partial<Pick<TableBlock, 'leftCm' | 'afterPt'>> = {}): TableBlock => ({ kind: 'table', widthsCm, rows, border, ...o })

export const isEmpty = (v: JsonValue | undefined): boolean => v === undefined || v === null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0)

export function createReader(ctx: LayoutContext, blanks: Blanks) {
  const digits = (text: string) => withNumerals(text, ctx.numeralStyle)
  const raw = (path: string): JsonValue | undefined => getAt(ctx.data, path.split('.'))
  /** formatted text of a field, or '' */
  const text = (path: string, formatter?: string): string => {
    const value = raw(path)
    if (isEmpty(value)) return ''
    return formatValue(value as JsonValue, formatter ?? ctx.formatters[path] ?? null, ctx.numeralStyle)
  }
  /** the path when the page shows the field's text exactly as stored — only then may it be edited on the page */
  const editable = (path: string): string | undefined => {
    const value = raw(path)
    return typeof value === 'string' && value.trim() !== '' && text(path) === value ? path : undefined
  }
  /** the field's text as a run that is mapped (and so editable) whenever `editable` allows */
  const field = (path: string, o: Omit<Run, 'text' | 'field'> = {}): Run => {
    const value = text(path)
    return editable(path) ? f(path, value, o) : t(value, o)
  }
  /** the value as a run, or a dotted gap that is remembered under `label` */
  const run = (path: string, label: string, o: { gap?: number; formatter?: string; bold?: boolean } = {}): Run => {
    const value = text(path, o.formatter)
    if (value) return !o.formatter && editable(path) ? f(path, value, { bold: o.bold }) : t(value, { bold: o.bold })
    blanks.note(label)
    return gap(o.gap)
  }
  return { digits, raw, text, run, editable, field }
}

export const str = (v: JsonValue | undefined): string => (v === undefined || v === null ? '' : String(v).trim())
export const list = (v: JsonValue | undefined): JsonObject[] => (Array.isArray(v) ? v.filter((x): x is JsonObject => !!x && typeof x === 'object' && !Array.isArray(x)) : [])
export const strings = (v: JsonValue | undefined): string[] => (Array.isArray(v) ? v.map((x) => String(x ?? '').trim()).filter(Boolean) : [])

/** first-line indent assumed for list items inside body text when the caller did not give one */
const BODY_INDENT = 2.5

/** Rich text ("**bold**", "- bullet") as paragraphs of the page. */
export function richParagraphs(value: string, o: Omit<ParagraphBlock, 'kind' | 'runs'> & { bullet?: (index: number) => string; /** data path of the value, when it is that field's own text */ field?: string } = {}): ParagraphBlock[] {
  const { bullet, field, ...style } = o
  if (field && isPlainLine(value)) return [p(f(field, value.trim() === value ? value : value.trim()), style)]
  let n = 0
  return parseRichText(value)
    .filter((line) => line.spans.some((s) => s.text.trim() !== ''))
    .map((line) => {
      const runs: Run[] = line.spans.map((s) => ({ text: s.text, bold: s.bold, italic: s.italic, underline: s.underline }))
      if (line.kind === 'bullet' || line.kind === 'number') {
        n += 1
        const mark = bullet ? bullet(n) : '-'
        // a list item starts where a first line would, and wraps under its own text
        return p([t(`${mark} `), ...runs], { ...style, role: undefined, align: style.align ?? (style.role === 'body' ? 'justify' : undefined), firstLineCm: undefined, leftCm: (style.leftCm ?? 0) + (style.firstLineCm ?? (style.role === 'body' ? BODY_INDENT : 0)) + 0.75, hangingCm: 0.75 })
      }
      return p(runs, style)
    })
}

/** lines of a rich-text value that are bullets, as plain strings (for "ดังนี้" lists) */
export function richLines(value: string): { text: string; bullet: boolean }[] {
  return parseRichText(value)
    .map((line) => ({ text: line.spans.map((s) => s.text).join('').trim(), bullet: line.kind !== 'paragraph' }))
    .filter((l) => l.text !== '')
}

/** "ครูชำนาญการพิเศษ" / "ครู คศ.2" / "รองผู้อำนวยการโรงเรียน" from a person item of a document */
export function personPositionLine(person: JsonObject): string {
  const position = str(person.position)
  const standing = str(person.standing)
  const grade = str(person.grade)
  const title = standing.replace(/^วิทยฐานะ/, '').replace(/^ครู/, '')
  // only the standing was asked for (the position column is switched off)
  if (!position) return title || grade
  // "ครูชำนาญการพิเศษ" is how a teacher's standing is written in the school's orders
  if (title && position === 'ครู') return `ครู${title}`
  // other positions: "รองผู้อำนวยการโรงเรียน ชำนาญการพิเศษ" — short enough for a name-list column
  const tail = title || (grade && !position.includes(grade) ? grade : '')
  return [position, tail].filter(Boolean).join(' ')
}

const TIGHT_PREFIXES = ['นางสาว', 'นาย', 'นาง', 'ดร.', 'เด็กชาย', 'เด็กหญิง']

/** [prefix + first name, last name] — from the stored parts when present, else split from the full name */
export function personNameParts(person: JsonObject): [string, string] {
  const first = str(person.firstName)
  const last = str(person.lastName)
  if (first || last) {
    const prefix = str(person.prefix)
    const joiner = !prefix || TIGHT_PREFIXES.includes(prefix) ? '' : ' '
    return [`${prefix}${joiner}${first}`.trim(), last]
  }
  const name = str(person.name)
  const at = name.indexOf(' ')
  if (at < 0) return [name, '']
  // "ว่าที่ ร.ต. สมมติ ใจดี": keep everything but the last word with the first name
  const lastSpace = name.lastIndexOf(' ')
  return [name.slice(0, lastSpace).trim(), name.slice(lastSpace + 1).trim()]
}
