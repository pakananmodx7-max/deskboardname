import { formatValue, isObject, orderedProperties, type FieldSchema, type JsonObject, type JsonValue, type NumeralStyle } from '../core/index.ts'

/**
 * Live A4 preview for `native` templates: a structural rendering of the
 * data, driven by the schema, the template's formatters and the numeral
 * style. It is NOT the fidelity renderer — preserving an original
 * DOCX/XLSX/PDF layout is Phase 3 (ADR-0002/0003); this view says so.
 */

export interface DocumentPreviewProps {
  heading: string
  schema: FieldSchema
  data: JsonObject
  formatters: Record<string, string>
  numeralStyle: NumeralStyle
  watermark?: string | null
}

/** "groups[].members" style key for formatter lookup (indexes dropped). */
const formatterKey = (keys: string[]) => keys.join('.')

export function DocumentPreview({ heading, schema, data, formatters, numeralStyle, watermark }: DocumentPreviewProps) {
  return (
    <div className="overflow-x-auto rounded-xl bg-muted/60 p-3 sm:p-5" data-testid="document-preview">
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
      <p className="mx-auto mt-2 max-w-[640px] text-center text-[11px] text-muted-foreground">
        ตัวอย่างแบบโครงสร้าง — การจัดหน้าตามไฟล์ต้นฉบับ (ครุฑ ระยะขอบ ฟอนต์) จะมาใน Phase 3
      </p>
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

  const formatter = formatters[formatterKey(keys)] ?? (schema['x-kind'] === 'year' ? 'buddhist-year' : schema.format === 'date' ? 'date-long' : undefined)
  return (
    <p className="break-words">
      <span className="text-neutral-600">{label}</span> <span className={empty ? 'text-neutral-400' : ''}>{empty ? '……………' : formatValue(value, formatter, style)}</span>
    </p>
  )
}
