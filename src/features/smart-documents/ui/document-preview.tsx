import { fieldKind, formatValue, isObject, orderedProperties, type FieldSchema, type JsonObject, type JsonValue, type NumeralStyle } from '../core/index.ts'
import { RichText } from './field-inputs'
import { isDocumentImage } from './field-values'

/**
 * Live A4 preview for `native` templates: a structural rendering of the
 * data, driven by the schema, the template's formatters and the numeral
 * style.
 *
 * It is NOT a rendering of the final file. A template that came from a
 * DOCX/XLSX/PDF keeps its own layout, and only a renderer (the user's Word,
 * or a rendering service) produces the real pages — the frame around this
 * view says which of the two the user is looking at (preview-frame.tsx).
 */

export interface DocumentPreviewProps {
  heading: string
  schema: FieldSchema
  data: JsonObject
  formatters: Record<string, string>
  numeralStyle: NumeralStyle
  watermark?: string | null
  /** 1 = 100%; the frame around the preview owns the control */
  zoom?: number
}

/** "groups[].members" style key for formatter lookup (indexes dropped). */
const formatterKey = (keys: string[]) => keys.join('.')

export function DocumentPreview({ heading, schema, data, formatters, numeralStyle, watermark, zoom = 1 }: DocumentPreviewProps) {
  return (
    <div className="overflow-x-auto rounded-xl bg-muted/60 p-3 sm:p-5" data-testid="document-preview" style={zoom === 1 ? undefined : { fontSize: `${zoom * 100}%` }}>
      <article
        aria-label="ตัวอย่างเอกสาร"
        className="relative mx-auto min-h-[70vh] w-full max-w-[640px] overflow-hidden bg-white px-[9%] py-[8%] text-[13px] leading-relaxed text-neutral-900 shadow-md ring-1 ring-black/5"
        style={{ fontFamily: "'Sarabun', 'TH Sarabun New', sans-serif" }}
      >
        {watermark && (
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center text-5xl font-bold uppercase tracking-widest text-neutral-200/70 [transform:rotate(-24deg)]">
            {watermark}
          </span>
        )}
        <h2 className="mb-4 text-center text-base font-bold">{heading}</h2>
        <div className="relative space-y-1.5">
          {orderedProperties(schema).map(([key, child]) => (
            <PreviewNode key={key} name={key} schema={child} value={data[key]} keys={[key]} formatters={formatters} style={numeralStyle} depth={0} />
          ))}
        </div>
      </article>
    </div>
  )
}

function PreviewNode({
  name,
  schema,
  value,
  keys,
  formatters,
  style,
  depth,
}: {
  name: string
  schema: FieldSchema
  value: JsonValue | undefined
  keys: string[]
  formatters: Record<string, string>
  style: NumeralStyle
  depth: number
}) {
  const label = schema.title ?? name
  const empty = value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0)

  if (schema.type === 'object') {
    const obj = isObject(value) ? value : {}
    return (
      <div className={depth > 0 ? 'pl-4' : ''}>
        {depth === 0 && <p className="font-semibold">{label}</p>}
        <div className="pl-4">
          {orderedProperties(schema).map(([key, child]) => (
            <PreviewNode key={key} name={key} schema={child} value={obj[key]} keys={[...keys, key]} formatters={formatters} style={style} depth={depth + 1} />
          ))}
        </div>
      </div>
    )
  }

  if (schema.type === 'array') {
    const items = Array.isArray(value) ? value : []
    const item = schema.items ?? { type: 'string' }
    if (fieldKind(schema) === 'multi-select') {
      return (
        <p className="break-words">
          <span className="text-neutral-600">{label}</span>{' '}
          <span className={empty ? 'text-neutral-400' : ''}>{empty ? '……………' : items.map((v) => String(v)).join(' · ')}</span>
        </p>
      )
    }
    if (fieldKind(schema) === 'table' && item.type === 'object') {
      const columns = orderedProperties(item)
      return (
        <div className="break-words">
          <p className="font-semibold">{label}</p>
          {empty ? <p className="pl-4 text-neutral-400">—</p> : (
            <table className="mt-1 w-full border-collapse text-[12px]">
              <thead>
                <tr>{columns.map(([key, child]) => <th key={key} scope="col" className="border border-neutral-300 bg-neutral-100 px-1.5 py-1 text-left font-semibold">{child.title ?? key}</th>)}</tr>
              </thead>
              <tbody>
                {items.map((entry, i) => (
                  <tr key={i}>{columns.map(([key, child]) => <td key={key} className="border border-neutral-300 px-1.5 py-1 align-top">{formatValue(isObject(entry) ? entry[key] : undefined, formatters[formatterKey([...keys, key])] ?? (child.format === 'date' ? 'date-long' : undefined), style)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )
    }
    return (
      <div>
        <p className="font-semibold">{label}</p>
        {empty ? (
          <p className="pl-4 text-neutral-400">—</p>
        ) : (
          <ol className="list-none space-y-1 pl-4">
            {items.map((entry, i) => (
              <li key={i} className="flex gap-2">
                <span className="shrink-0 tabular-nums">{formatValue(i + 1, 'number', style)}.</span>
                <div className="min-w-0 flex-1">
                  {item.type === 'object' ? (
                    orderedProperties(item).map(([key, child]) => (
                      <PreviewNode key={key} name={key} schema={child} value={isObject(entry) ? entry[key] : undefined} keys={[...keys, key]} formatters={formatters} style={style} depth={depth + 2} />
                    ))
                  ) : (
                    <span>{formatValue(entry, formatters[formatterKey(keys)], style)}</span>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    )
  }

  const kind = fieldKind(schema)
  if (kind === 'rich-text') {
    return (
      <div className="break-words">
        <p className="text-neutral-600">{label}</p>
        {empty ? <p className="pl-4 text-neutral-400">……………</p> : <RichText value={String(value)} className="space-y-0.5 pl-4" />}
      </div>
    )
  }
  if (kind === 'image') {
    return (
      <div className="break-words">
        <p className="text-neutral-600">{label}</p>
        {isDocumentImage(value) ? <img src={`data:${value.mime};base64,${value.data}`} alt={String(value.name)} className="mt-1 max-h-40 rounded border border-neutral-200 object-contain" /> : <p className="pl-4 text-neutral-400">……………</p>}
      </div>
    )
  }
  const formatter = formatters[formatterKey(keys)] ?? (schema['x-kind'] === 'year' ? 'buddhist-year' : schema.format === 'date' ? 'date-long' : undefined)
  return (
    <p className="break-words">
      <span className="text-neutral-600">{label}</span> <span className={empty ? 'text-neutral-400' : ''}>{empty ? '……………' : formatValue(value, formatter, style)}</span>
    </p>
  )
}
