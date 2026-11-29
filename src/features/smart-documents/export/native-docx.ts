import { xmlSafeData, xmlSafeText } from './xml-safe.ts'
import { fieldKind, formatValue, isObject, orderedProperties, type FieldSchema, type JsonObject, type JsonValue, type NumeralStyle } from '../core/index.ts'
import { parseRichText } from '../ui/rich-text.ts'

/**
 * Export of a `native` template (one born in the Studio, with no original
 * file) as a Word document: A4, TH SarabunPSK 16 pt, numbered headings,
 * nested lists and tables. ADR-0002 allows building a page from data ONLY
 * for this strategy — a template imported from a real file keeps its own
 * layout and is produced by the fill engine instead.
 *
 * The `docx` library is imported lazily so it never enters the main bundle.
 */

export interface NativeExportOptions {
  title: string
  schema: FieldSchema
  data: JsonObject
  formatters: Record<string, string>
  numeralStyle: NumeralStyle
  /** school standard; the user may change it per template later */
  fontFamily?: string
  fontSizePt?: number
  watermarkNote?: string | null
}

const key = (keys: string[]) => keys.join('.')

export async function exportNativeDocx(options: NativeExportOptions): Promise<Uint8Array> {
  // a character Word cannot open never reaches the file (export/xml-safe.ts)
  options = { ...options, title: xmlSafeText(options.title), data: xmlSafeData(options.data), schema: xmlSafeData(options.schema as unknown as JsonObject) as unknown as FieldSchema, watermarkNote: options.watermarkNote ? xmlSafeText(options.watermarkNote) : options.watermarkNote }
  const { AlignmentType, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } = await import('docx')
  const family = options.fontFamily ?? 'TH SarabunPSK'
  const half = Math.round((options.fontSizePt ?? 16) * 2)
  const style = options.numeralStyle

  const runs = (text: string, bold = false) => [new TextRun({ text, bold, font: family, size: half })]
  const line = (text: string, o: { bold?: boolean; indent?: number; align?: 'center'; spacing?: number } = {}) =>
    new Paragraph({
      alignment: o.align === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT,
      indent: o.indent ? { left: o.indent * 360 } : undefined,
      spacing: { after: o.spacing ?? 60 },
      children: runs(text, o.bold),
    })

  const richLines = (value: string, indent: number) =>
    parseRichText(value).map((l) =>
      new Paragraph({
        indent: { left: (indent + (l.kind === 'paragraph' ? 0 : 1)) * 360 },
        spacing: { after: 40 },
        children: [
          ...(l.kind === 'bullet' ? [new TextRun({ text: '• ', font: family, size: half })] : []),
          ...l.spans.map((s) => new TextRun({ text: s.text, bold: s.bold, italics: s.italic, underline: s.underline ? {} : undefined, font: family, size: half })),
        ],
      }),
    )

  const body: InstanceType<typeof Paragraph | typeof Table>[] = [
    new Paragraph({ alignment: AlignmentType.CENTER, heading: HeadingLevel.HEADING_1, spacing: { after: 200 }, children: runs(options.title, true) }),
  ]
  if (options.watermarkNote) body.push(line(`[${options.watermarkNote}]`, { align: 'center', spacing: 160 }))

  const write = (schema: FieldSchema, value: JsonValue | undefined, keys: string[], depth: number, label: string, numberLabel?: string) => {
    const kind = fieldKind(schema)
    const title = numberLabel ? `${numberLabel} ${label}` : label
    const empty = value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0)

    if (schema.type === 'object' && kind === 'group') {
      if (empty) return
      body.push(line(title, { bold: true, indent: depth }))
      const obj = isObject(value) ? value : {}
      for (const [k, child] of orderedProperties(schema)) write(child, obj[k], [...keys, k], depth + 1, child.title ?? k)
      return
    }
    if (kind === 'table' && Array.isArray(value) && schema.items?.type === 'object') {
      body.push(line(title, { bold: true, indent: depth }))
      const columns = orderedProperties(schema.items)
      body.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({ children: columns.map(([k, child]) => new TableCell({ children: [line(child.title ?? k, { bold: true })] })) }),
          ...value.map((entry) => new TableRow({
            children: columns.map(([k, child]) => new TableCell({ children: [line(formatValue(isObject(entry) ? entry[k] : undefined, options.formatters[key([...keys, k])] ?? (child.format === 'date' ? 'date-long' : undefined), style))] })),
          })),
        ],
      }))
      return
    }
    if (kind === 'multi-select') {
      if (empty) return
      body.push(line(`${title}: ${(value as JsonValue[]).map(String).join(' · ')}`, { indent: depth }))
      return
    }
    if (schema.type === 'array') {
      if (empty) return
      body.push(line(title, { bold: true, indent: depth }))
      const item = schema.items ?? { type: 'string' }
      ;(value as JsonValue[]).forEach((entry, i) => {
        const number = formatValue(i + 1, 'number', style)
        if (item.type === 'object') {
          const first = orderedProperties(item)[0]
          const head = first ? formatValue(isObject(entry) ? entry[first[0]] : undefined, options.formatters[key([...keys, first[0]])], style) : ''
          body.push(line(`${number}. ${head}`, { indent: depth + 1 }))
          for (const [k, child] of orderedProperties(item).slice(1)) write(child, isObject(entry) ? entry[k] : undefined, [...keys, k], depth + 2, child.title ?? k)
        } else {
          body.push(line(`${number}. ${formatValue(entry, options.formatters[key(keys)], style)}`, { indent: depth + 1 }))
        }
      })
      return
    }
    if (kind === 'rich-text') {
      if (empty) return
      body.push(line(title, { bold: true, indent: depth }))
      body.push(...richLines(String(value), depth + 1))
      return
    }
    if (kind === 'image') return // images of a native template are shown in the app, not written here
    if (empty) return
    const formatter = options.formatters[key(keys)] ?? (schema['x-kind'] === 'year' ? 'buddhist-year' : schema.format === 'date' ? 'date-long' : undefined)
    body.push(line(`${title}  ${formatValue(value, formatter, style)}`, { indent: depth }))
  }

  for (const [k, child] of orderedProperties(options.schema)) write(child, options.data[k], [k], 0, child.title ?? k)

  const doc = new Document({
    styles: { default: { document: { run: { font: family, size: half } } } },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, right: 1134, bottom: 1134, left: 1701 } } }, children: body }],
  })
  const blob = await Packer.toBlob(doc)
  return new Uint8Array(await blob.arrayBuffer())
}

export function downloadFile(bytes: Uint8Array, fileName: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
