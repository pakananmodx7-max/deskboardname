import type { DocumentCommand, FieldSchema, JsonObject, JsonValue } from '../core/index.ts'
import { justifies, type Align, type Block, type LayoutDocument, type LayoutStyle, type ParagraphBlock, type Run } from '../layouts/model.ts'

/**
 * Page format of ONE document (Phase 4.3, ADR-0022): what the user changed
 * on the page itself — font, size, line spacing, indent, margins, and the
 * bold / italic / underline / alignment of a mapped field.
 *
 * It is ordinary document DATA, stored under the hidden field `pageFormat`
 * that a template declares. So it is saved by the same `set_field` command
 * as everything else, has revisions, undo and conflict detection, and never
 * touches the template or anybody else's document.
 *
 * A template that does not declare `pageFormat` (an imported Word file, a
 * custom form) cannot be formatted here: its look belongs to its own file,
 * and the editor says so instead of pretending.
 */

export const PAGE_FORMAT_KEY = 'pageFormat'

export interface FieldMark {
  path: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  align?: Align
}

export interface PageFormat {
  style: Partial<Omit<LayoutStyle, 'marginsCm' | 'memberColumns'>> & { marginsCm?: Partial<LayoutStyle['marginsCm']> }
  marks: FieldMark[]
}

/** fonts the editor offers: the Thai government fonts the school's documents are written in */
export const EDITOR_FONTS = ['TH SarabunPSK', 'TH Sarabun New', 'TH Niramit AS'] as const
export const EDITOR_FONT_SIZES = [14, 15, 16, 18, 20] as const
export const EDITOR_LINE_SPACINGS = [1, 1.15, 1.5, 2] as const

const number = (title: string): FieldSchema => ({ type: 'number', title })
const flag = (title: string): FieldSchema => ({ type: 'boolean', title })

/** the hidden field a template adds to its schema to allow page formatting */
export const PAGE_FORMAT_SCHEMA: FieldSchema = {
  type: 'object', title: 'รูปแบบหน้ากระดาษของเอกสารนี้', 'x-hidden': true, 'x-order': 9000,
  properties: {
    fontFamily: { type: 'string', title: 'แบบอักษร' },
    fontSizePt: number('ขนาดอักษร'),
    lineSpacing: number('ระยะบรรทัด'),
    paragraphBeforePt: number('ระยะก่อนย่อหน้า'),
    paragraphAfterPt: number('ระยะหลังย่อหน้า'),
    firstLineCm: number('ย่อหน้าบรรทัดแรก'),
    justify: { type: 'string', title: 'การจัดเนื้อความ' },
    marginsCm: { type: 'object', title: 'ขอบกระดาษ', properties: { top: number('บน'), right: number('ขวา'), bottom: number('ล่าง'), left: number('ซ้าย') } },
    marks: {
      type: 'array', title: 'รูปแบบของข้อความ',
      items: { type: 'object', title: 'ข้อความ', properties: { path: { type: 'string', title: 'ช่อง' }, bold: flag('หนา'), italic: flag('เอียง'), underline: flag('ขีดเส้นใต้'), align: { type: 'string', title: 'การจัดแนว' } } },
    },
  },
}

export const supportsPageFormat = (schema: FieldSchema): boolean => schema.properties?.[PAGE_FORMAT_KEY]?.type === 'object'

const isObject = (v: JsonValue | undefined): v is JsonObject => !!v && typeof v === 'object' && !Array.isArray(v)
const ALIGNS: Align[] = ['left', 'center', 'right', 'justify']

/** the raw value stored in the document — what `resolveStyle` takes as the override */
export const pageFormatValue = (data: JsonObject): JsonObject | undefined => (isObject(data[PAGE_FORMAT_KEY]) ? (data[PAGE_FORMAT_KEY] as JsonObject) : undefined)

export function readMarks(data: JsonObject): FieldMark[] {
  const raw = pageFormatValue(data)?.marks
  if (!Array.isArray(raw)) return []
  return raw.filter(isObject).filter((m) => typeof m.path === 'string' && m.path !== '').map((m) => ({
    path: m.path as string,
    bold: m.bold === true ? true : undefined,
    italic: m.italic === true ? true : undefined,
    underline: m.underline === true ? true : undefined,
    align: ALIGNS.includes(m.align as Align) ? (m.align as Align) : undefined,
  }))
}

export const markOf = (data: JsonObject, path: string): FieldMark => readMarks(data).find((m) => m.path === path) ?? { path }

const clean = (o: Record<string, JsonValue | undefined>): JsonObject => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== false)) as JsonObject

const command = (next: JsonObject): DocumentCommand =>
  Object.keys(next).length === 0 ? { type: 'clear_field', path: [PAGE_FORMAT_KEY] } : { type: 'set_field', path: [PAGE_FORMAT_KEY], value: next }

/** the command that changes page-wide settings; `undefined` removes one (back to the template's value) */
export function styleCommand(data: JsonObject, change: PageFormat['style']): DocumentCommand {
  const current = pageFormatValue(data) ?? {}
  const { marginsCm, ...rest } = change
  const next: Record<string, JsonValue | undefined> = { ...current, ...(rest as Record<string, JsonValue | undefined>) }
  if (marginsCm) {
    const margins = clean({ ...(isObject(current.marginsCm) ? current.marginsCm : {}), ...marginsCm })
    next.marginsCm = Object.keys(margins).length ? margins : undefined
  }
  return command(clean(next))
}

/** the command that changes how one mapped field looks; a mark with nothing set is dropped */
export function markCommand(data: JsonObject, path: string, change: Partial<Omit<FieldMark, 'path'>>): DocumentCommand {
  const current = pageFormatValue(data) ?? {}
  const merged = clean({ ...markOf(data, path), ...change, path })
  const others = readMarks(data).filter((m) => m.path !== path).map((m) => clean({ ...m }))
  const marks = Object.keys(merged).length > 1 ? [...others, merged] : others
  return command(clean({ ...current, marks: marks.length ? marks : undefined }))
}

/** back to the template's own format: every page change of this document is removed (the text is not) */
export const resetCommand = (): DocumentCommand => ({ type: 'clear_field', path: [PAGE_FORMAT_KEY] })

const paragraphs = (blocks: Block[]): ParagraphBlock[] =>
  blocks.flatMap((b) => (b.kind === 'paragraph' ? [b] : b.kind === 'table' ? b.rows.flatMap((r) => r.cells.flatMap((c) => c.blocks.filter((x): x is ParagraphBlock => x.kind === 'paragraph'))) : []))

/** applies the marks to the runs of their fields; a mark whose field is no longer on the page changes nothing */
export function applyMarks(doc: LayoutDocument, marks: FieldMark[]): LayoutDocument {
  if (marks.length === 0) return doc
  const byPath = new Map(marks.map((m) => [m.path, m]))
  for (const block of paragraphs(doc.blocks)) {
    let align: Align | undefined
    block.runs = block.runs.map((run): Run => {
      const mark = run.field ? byPath.get(run.field) : undefined
      if (!mark) return run
      align = mark.align ?? align
      return { ...run, bold: mark.bold ?? run.bold, italic: mark.italic ?? run.italic, underline: mark.underline ?? run.underline }
    })
    // Justify on a line that cannot be justified safely (a heading, a short line) keeps the template's own alignment
    if (align === 'justify' && !justifies({ ...block, align }, doc.style)) align = undefined
    if (align) {
      block.align = align
      // an alignment chosen by the user is the whole line's: a first-line indent would push centred text off centre
      if (align !== 'justify' && align !== 'left') block.firstLineCm = 0
    }
  }
  return doc
}

/** every data path that has editable text on the page, in page order */
export const editableFields = (doc: LayoutDocument): string[] => [...new Set(paragraphs(doc.blocks).flatMap((b) => b.runs.map((r) => r.field).filter((x): x is string => !!x)))]

/** marks whose field is not on the page any more (the item was removed or its text became a list) */
export const orphanMarks = (doc: LayoutDocument, marks: FieldMark[]): FieldMark[] => {
  const on = new Set(editableFields(doc))
  return marks.filter((m) => !on.has(m.path))
}

/** the template style that results from saving this document's format as a new template */
export function templateStyleFrom(schema: FieldSchema, data: JsonObject): JsonObject {
  const own = { ...(pageFormatValue(data) ?? {}) }
  delete own.marks
  const base = isObject(schema['x-style']) ? schema['x-style'] : {}
  const margins = { ...(isObject(base.marginsCm) ? base.marginsCm : {}), ...(isObject(own.marginsCm) ? own.marginsCm : {}) }
  return clean({ ...base, ...own, marginsCm: Object.keys(margins).length ? margins : undefined })
}

/** "คณะกรรมการ › ชื่อฝ่าย" — how the form names the field at a dotted path */
export function fieldTitle(schema: FieldSchema, path: string): string {
  const titles: string[] = []
  let node: FieldSchema | undefined = schema
  for (const segment of path.split('.')) {
    if (!node) break
    if (/^\d+$/.test(segment)) node = node.items
    else {
      node = node.properties?.[segment]
      if (node?.title) titles.push(node.title)
    }
  }
  return titles.slice(-2).join(' › ') || path
}

/** a dotted path of the page as a Document Command path */
export const commandPath = (path: string): (string | number)[] => path.split('.').map((s) => (/^\d+$/.test(s) ? Number(s) : s))

/** what a contenteditable hands back, as one clean line of text (no invisible characters, no line breaks) */
export const committedText = (raw: string): string => raw.replace(/\u200B|\u200D|\u2060|\uFEFF/g, '').replace(/\u00A0/g, ' ').replace(/\s*\n\s*/g, ' ').trim()
