import { ArrowDown, ArrowUp, History, Link2, Plus, Trash2, Users, X } from 'lucide-react'
import { useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import { ImageInput, MultiSelectInput, RichTextInput } from './field-inputs'
import { tableColumns } from './field-values'
import { applyPerson, boundKeys, itemsFromPeople, missingPersonFields, personField, personSummary } from './people-items'
import {
  emptyDataFor,
  fieldKind,
  formatValue,
  isObject,
  orderedProperties,
  sectionsOf,
  type DataPath,
  type DataSourceRecord,
  type DocumentCommand,
  type FieldSchema,
  type JsonObject,
  type JsonValue,
  type ValidationIssue,
} from '../core/index.ts'

/**
 * Dynamic Form: generated entirely from the template version's field
 * schema — no hand-written form per document type. Every change is sent
 * as a Document Command (the same vocabulary Hermes will use).
 * Text is committed on blur so typing does not create a revision per key.
 *
 * Phase 4 adds: sections with optional on/off, rich text, multi-select,
 * images, tables, and pickers that read the Data Source Registry.
 */

/** Opens the staff picker; `apply` receives the chosen people (Data Source Registry records). */
export type PickPeople = (apply: (people: DataSourceRecord[]) => void) => void

/** Opens a picker for any data source; `apply` receives the chosen records. */
export type PickSource = (request: { sourceKey: string; filters?: Record<string, string>; multiple?: boolean; apply: (records: DataSourceRecord[]) => void }) => void

/** Opens "เลือกจากเอกสารเดิม" for a text field; `apply` receives the chosen text. */
export type PickPrevious = (request: { path: DataPath; label: string; apply: (text: string) => void }) => void

export interface DynamicFormProps {
  schema: FieldSchema
  data: JsonObject
  disabled?: boolean
  issues?: ValidationIssue[]
  onCommand: (command: DocumentCommand) => void
  /** When given, lists of people get "เพิ่มจากทะเบียนบุคลากร". */
  onPickPeople?: PickPeople
  /** When given, fields with "x-source" get a picker. */
  onPickSource?: PickSource
  /** When given, fields with "x-reuse" get "เลือกจากเอกสารเดิม". */
  onPickPrevious?: PickPrevious
  onError?: (message: string) => void
  /** Only these top-level sections (by title); omit for all. */
  sections?: string[]
  /** top-level fields a proposal's preview changes: marked (the form is read-only while it shows a preview) */
  highlight?: ReadonlySet<string>
}

interface Shared {
  disabled?: boolean
  issues: ValidationIssue[]
  onCommand: (command: DocumentCommand) => void
  onPickPeople?: PickPeople
  onPickSource?: PickSource
  onPickPrevious?: PickPrevious
  onError?: (message: string) => void
}

export function DynamicForm({ schema, data, disabled, issues = [], onCommand, onPickPeople, onPickSource, onPickPrevious, onError, sections, highlight }: DynamicFormProps) {
  const shared: Shared = { disabled, issues, onCommand, onPickPeople, onPickSource, onPickPrevious, onError }
  const all = sectionsOf(schema)
  const shown = sections ? all.filter((s) => sections.includes(s.title)) : all
  return (
    <div className="space-y-4" data-testid="dynamic-form">
      {shown.map((section, index) => {
        const body = section.fields.map(([key, child]) => (
          highlight?.has(key)
            ? <div key={key} data-proposed-field={key} className="rounded-xl bg-yellow-100/70 p-1.5 ring-1 ring-yellow-400/70 dark:bg-yellow-500/10"><FieldEditor name={key} schema={child} value={data[key]} path={[key]} required={schema.required?.includes(key)} {...shared} /></div>
            : <FieldEditor key={key} name={key} schema={child} value={data[key]} path={[key]} required={schema.required?.includes(key)} {...shared} />
        ))
        if (!section.title) return <div key={`s${index}`} className="space-y-4">{body}</div>
        const off = section.optionalKey ? isSectionOff(data[section.optionalKey], schema.properties?.[section.optionalKey]) : false
        return (
          <section key={section.title} aria-label={section.title} className="space-y-3 rounded-xl border border-border p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">{section.title}</h3>
              {section.optionalKey && !disabled && (
                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                  <input
                    type="checkbox" className="size-4 accent-[var(--primary)]" checked={!off}
                    aria-label={`แสดงหัวข้อ ${section.title} ในเอกสาร`}
                    onChange={(e) => {
                      const key = section.optionalKey as string
                      const child = schema.properties?.[key]
                      const onValue: JsonValue = child?.type === 'array' ? [emptyDataFor(child.items ?? { type: 'object' })] : child?.type === 'object' || !child ? emptyDataFor(child ?? { type: 'object' }) : ''
                      onCommand(e.target.checked ? { type: 'set_field', path: [key], value: onValue } : { type: 'set_field', path: [key], value: child?.type === 'array' ? [] : null })
                    }}
                  />
                  ใส่ในเอกสาร
                </label>
              )}
            </div>
            {off ? <p className="text-xs text-muted-foreground">หัวข้อนี้ถูกปิด — จะไม่ปรากฏในเอกสารและเลขหัวข้อถัดไปจะเลื่อนขึ้นเอง</p> : body}
          </section>
        )
      })}
    </div>
  )
}

function isSectionOff(value: JsonValue | undefined, schema: FieldSchema | undefined): boolean {
  if (schema?.type === 'array') return !Array.isArray(value) || value.length === 0
  return value === null || value === undefined
}

interface FieldEditorProps extends Shared {
  name: string
  schema: FieldSchema
  value: JsonValue | undefined
  path: DataPath
  required?: boolean
}

const samePath = (a: DataPath, b: DataPath) => a.length === b.length && a.every((p, i) => p === b[i])

function FieldEditor({ name, schema, value, path, required, ...shared }: FieldEditorProps) {
  const { disabled, issues, onCommand, onPickSource, onError } = shared
  const id = useId()
  const kind = fieldKind(schema)
  const label = schema.title ?? name
  const issue = issues.find((i) => samePath(i.path, path))
  const help = schema['x-help']

  if (kind === 'group' && personField(schema)) return <PersonCard label={label} schema={schema} value={value} path={path} {...shared} />

  if (kind === 'group') {
    const obj = isObject(value) ? value : {}
    return (
      <fieldset className="space-y-3 rounded-xl border border-border p-3">
        <legend className="px-1 text-sm font-semibold text-foreground">{label}</legend>
        {help && <p className="text-xs text-muted-foreground">{help}</p>}
        {orderedProperties(schema).filter(([, child]) => !child['x-hidden']).map(([key, child]) => (
          <FieldEditor key={key} name={key} schema={child} value={obj[key]} path={[...path, key]} required={schema.required?.includes(key)} {...shared} />
        ))}
      </fieldset>
    )
  }

  if (kind === 'table') return <TableEditor label={label} help={help} schema={schema} value={Array.isArray(value) ? value : []} path={path} {...shared} />
  if (kind === 'list') return <ListEditor label={label} help={help} schema={schema} value={Array.isArray(value) ? value : []} path={path} {...shared} />

  const labelNode = (
    <label htmlFor={id} className="text-sm font-medium text-foreground">
      {label}
      {required && <span className="ml-0.5 text-destructive" aria-hidden="true">*</span>}
    </label>
  )
  const footer = (
    <>
      {help && !issue && <p className="text-xs text-muted-foreground">{help}</p>}
      {issue && <p className="text-xs text-destructive">{issue.message}</p>}
    </>
  )

  if (kind === 'multi-select') {
    const values = (Array.isArray(value) ? value : []).map(String)
    const options = (schema.items?.enum ?? []).map((o) => ({ value: String(o), label: String(o) }))
    return (
      <div className="space-y-1.5">
        {labelNode}
        {options.length > 0 ? (
          <MultiSelectInput label={label} options={options} value={values} disabled={disabled} onChange={(next) => onCommand({ type: 'set_field', path, value: next })} />
        ) : (
          <SourceChips label={label} values={values} path={path} schema={schema} {...shared} />
        )}
        {footer}
      </div>
    )
  }

  if (kind === 'image') {
    return (
      <div className="space-y-1.5">
        {labelNode}
        <ImageInput value={value} disabled={disabled} onError={(m) => onError?.(m)} onChange={(next) => onCommand(next ? { type: 'set_field', path, value: next } : { type: 'clear_field', path })} />
        {footer}
      </div>
    )
  }

  if (kind === 'rich-text') {
    return (
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {labelNode}
          {schema['x-reuse'] && shared.onPickPrevious && !disabled && (
            <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" data-testid="pick-previous"
              onClick={() => shared.onPickPrevious?.({ path, label, apply: (text) => onCommand({ type: 'set_field', path, value: text }) })}>
              <History />
              เลือกจากเอกสารเดิม
            </Button>
          )}
        </div>
        <RichTextInput key={String(value ?? '')} id={id} value={value === undefined || value === null ? '' : String(value)} disabled={disabled} invalid={!!issue} placeholder={schema['x-placeholder']}
          onCommit={(next) => onCommand(next.trim() === '' ? { type: 'clear_field', path } : { type: 'set_field', path, value: next })} />
        {footer}
      </div>
    )
  }

  const source = schema['x-source']
  if (source && onPickSource && !schema.enum) {
    const text = value === undefined || value === null ? '' : String(value)
    return (
      <div className="space-y-1.5">
        {labelNode}
        <div className="flex gap-2">
          <Input id={id} value={text} disabled={disabled} aria-invalid={!!issue || undefined} placeholder={schema['x-placeholder']} className={cn(issue && 'border-destructive')}
            onChange={(e) => onCommand(e.target.value === '' ? { type: 'clear_field', path } : { type: 'set_field', path, value: e.target.value })} />
          <Button type="button" variant="outline" size="sm" disabled={disabled} className="shrink-0"
            onClick={() => onPickSource({ sourceKey: source.key, filters: source.filters, apply: (records) => {
              const record = records[0]
              if (!record) return
              const picked = source.select ? record.value[source.select] : record.label
              onCommand({ type: 'apply_source', path, value: picked === undefined || picked === null ? record.label : picked, source: { key: source.key, id: record.id } })
            } })}>
            <Link2 />
            เลือกจากระบบ
          </Button>
        </div>
        {footer}
      </div>
    )
  }

  return (
    <div className="space-y-1.5">
      {labelNode}
      <ScalarInput key={value === undefined || value === null ? '' : String(value)} id={id} schema={schema} value={value} disabled={disabled} invalid={!!issue}
        onCommit={(next) => onCommand(next === undefined ? { type: 'clear_field', path } : { type: 'set_field', path, value: next })} />
      {footer}
    </div>
  )
}

/**
 * A person in a document (committee member, signer, author). Picking from
 * the directory fills name, position, คศ., วิทยฐานะ, unit and learning area
 * at once; the user only decides what the document needs from them (the
 * committee role). The filled-in values are this document's own copy:
 * "แก้เฉพาะเอกสารนี้" edits them here without touching the directory, and
 * it is also how a person who is not in the directory is entered.
 */
function PersonCard({ label, schema, value, path, ...shared }: Shared & { label: string; schema: FieldSchema; value: JsonValue | undefined; path: DataPath }) {
  const { disabled, onCommand, onPickSource } = shared
  const obj = isObject(value) ? value : {}
  const nameKey = personField(schema) as string
  const name = obj[nameKey] === undefined || obj[nameKey] === null ? '' : String(obj[nameKey])
  const source = schema.properties?.[nameKey]?.['x-source']
  const owned = new Set(boundKeys(schema))
  const entries = orderedProperties(schema).filter(([, child]) => !child['x-hidden'])
  const decisions = entries.filter(([key]) => !owned.has(key))
  const details = entries.filter(([key]) => owned.has(key))
  const missing = missingPersonFields(schema, value)
  const external = !!name && obj.personSource !== 'directory'
  // open the detail inputs when there is something the user has to type: nobody picked yet without a picker, or a gap the directory left
  const [editing, setEditing] = useState(false)
  const showDetails = editing || missing.length > 0 || (!name && !(source && onPickSource))
  const summary = personSummary(value)

  const pick = () => {
    if (!source || !onPickSource) return
    onPickSource({
      sourceKey: source.key,
      filters: source.filters,
      apply: (records) => {
        const record = records[0]
        if (!record) return
        onCommand({ type: 'apply_source', path, value: applyPerson(schema, value, record, new Date().toISOString().slice(0, 10)), source: { key: source.key, id: record.id } })
        setEditing(false)
      },
    })
  }

  return (
    <fieldset className="space-y-2 rounded-xl border border-border p-3" data-testid="person-card">
      <legend className="px-1 text-sm font-semibold text-foreground">{label}</legend>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={cn('truncate text-sm font-medium', !name && 'text-muted-foreground')} data-testid="person-name">{name || 'ยังไม่ได้เลือกบุคคล'}</p>
          {summary && <p className="truncate text-xs text-muted-foreground" data-testid="person-summary">{summary}</p>}
          {name && (
            <p className="text-[11px] text-muted-foreground">
              {external ? 'กรอกเอง (ไม่ได้ผูกกับทะเบียนบุคลากร)' : `จากทะเบียนบุคลากร${obj.asOf ? ` ณ ${formatValue(obj.asOf, 'date-short', 'arabic')}` : ''} — แก้ที่นี่ไม่กระทบทะเบียน`}
            </p>
          )}
        </div>
        {!disabled && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {source && onPickSource && (
              <Button type="button" variant="outline" size="sm" onClick={pick}>
                <Link2 />
                {name ? 'เปลี่ยนบุคคล' : 'เลือกจากทะเบียน'}
              </Button>
            )}
            <Button type="button" variant="ghost" size="sm" aria-expanded={showDetails} onClick={() => setEditing((v) => !v)}>
              {name ? 'แก้เฉพาะเอกสารนี้' : 'บุคคลภายนอก'}
            </Button>
          </div>
        )}
      </div>
      {missing.length > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:bg-amber-950/30" data-testid="person-missing">
          ทะเบียนบุคลากรยังไม่มี{missing.map((m) => m.label).join(' / ')}ของบุคคลนี้ — กรอกเพิ่มสำหรับเอกสารนี้ได้ด้านล่าง ระบบไม่เติมให้เอง
        </p>
      )}
      {showDetails && (
        <div className="grid gap-2 sm:grid-cols-2">
          {details.map(([key, child]) => (
            <FieldEditor
              key={key} name={key} path={[...path, key]} value={obj[key]} required={schema.required?.includes(key)} {...shared}
              // typed by hand here: a plain input, and the picker stays on the card
              schema={{ ...child, 'x-source': undefined, 'x-kind': child['x-kind'] === 'person' ? undefined : child['x-kind'] }}
              onCommand={(command) => {
                // a hand edit of the name makes this an external entry: it no longer claims to come from the directory
                if (key === nameKey && command.type === 'set_field') {
                  onCommand({ type: 'batch', commands: [command, { type: 'clear_field', path: [...path, 'staffId'] }, { type: 'set_field', path: [...path, 'personSource'], value: 'external' }] })
                } else onCommand(command)
              }}
            />
          ))}
        </div>
      )}
      {decisions.map(([key, child]) => (
        <FieldEditor key={key} name={key} schema={child} value={obj[key]} path={[...path, key]} required={schema.required?.includes(key)} {...shared} />
      ))}
    </fieldset>
  )
}

/** multi-select backed by a data source: chosen values are shown as chips */
function SourceChips({ label, values, path, schema, disabled, onCommand, onPickSource }: Shared & { label: string; values: string[]; path: DataPath; schema: FieldSchema }) {
  const source = schema['x-source']
  return (
    <div className="space-y-2">
      {values.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={`${label} ที่เลือก`}>
          {values.map((v, i) => (
            <li key={`${v}-${i}`} className="flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2.5 py-1 text-xs">
              {v}
              {!disabled && (
                <button type="button" aria-label={`ลบ ${v}`} className="text-muted-foreground hover:text-destructive" onClick={() => onCommand({ type: 'set_field', path, value: values.filter((_, k) => k !== i) })}>
                  <X className="size-3" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!disabled && (
        <div className="flex gap-2">
          <Input aria-label={`เพิ่ม${label}`} placeholder={schema['x-placeholder'] ?? 'พิมพ์แล้วกด Enter'}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              const text = e.currentTarget.value.trim()
              if (!text) return
              onCommand({ type: 'set_field', path, value: [...values, text] })
              e.currentTarget.value = ''
            }} />
          {source && onPickSource && (
            <Button type="button" variant="outline" size="sm" className="shrink-0"
              onClick={() => onPickSource({ sourceKey: source.key, filters: source.filters, multiple: true, apply: (records) => onCommand({ type: 'set_field', path, value: [...values, ...records.map((r) => String(source.select ? (r.value[source.select] ?? r.label) : r.label))] }) })}>
              <Link2 />
              เลือกจากระบบ
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

function ScalarInput({ id, schema, value, disabled, invalid, onCommit }: { id: string; schema: FieldSchema; value: JsonValue | undefined; disabled?: boolean; invalid?: boolean; onCommit: (value: JsonValue | undefined) => void }) {
  const kind = fieldKind(schema)
  const external = value === undefined || value === null ? '' : String(value)
  // Remounted (key) when the stored value changes from outside — undo,
  // an accepted Hermes proposal, a reload — so local text never goes stale.
  const [text, setText] = useState(external)

  const commit = (raw: string) => {
    if (raw === external) return
    if (raw.trim() === '') return onCommit(undefined)
    if (schema.type === 'integer' || schema.type === 'number') {
      const n = Number(raw)
      return onCommit(Number.isFinite(n) ? n : raw)
    }
    onCommit(raw)
  }
  const common = { id, disabled, 'aria-invalid': invalid || undefined, className: cn(invalid && 'border-destructive') }

  if (kind === 'boolean') {
    return <input id={id} type="checkbox" disabled={disabled} checked={value === true} onChange={(e) => onCommit(e.target.checked)} className="size-4 accent-[var(--primary)]" />
  }
  if (schema.enum) {
    return (
      <NativeSelect {...common} value={external} onChange={(e) => commit(e.target.value)} className={cn('w-full', invalid && 'border-destructive')}>
        <option value="">— เลือก —</option>
        {schema.enum.map((option) => (
          <option key={String(option)} value={String(option)}>{String(option)}</option>
        ))}
      </NativeSelect>
    )
  }
  if (kind === 'long-text') {
    return <Textarea {...common} rows={3} value={text} maxLength={schema.maxLength} placeholder={schema['x-placeholder']} onChange={(e) => setText(e.target.value)} onBlur={() => commit(text)} />
  }
  const type = kind === 'date' ? 'date' : schema.type === 'integer' || schema.type === 'number' ? 'number' : 'text'
  return (
    <Input
      {...common}
      type={type}
      inputMode={type === 'number' ? 'numeric' : undefined}
      value={text}
      min={schema.minimum}
      max={schema.maximum}
      maxLength={schema.maxLength}
      placeholder={schema['x-placeholder']}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => commit(text)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit(text)
      }}
    />
  )
}

/** buttons shared by the list and table editors */
function ListHeader({ label, help, count, atMax, disabled, item, path, onCommand, onPickPeople, extra }: Shared & { label: string; help?: string; count: number; atMax: boolean; item: FieldSchema; path: DataPath; extra?: React.ReactNode }) {
  const itemLabel = item.title ?? 'รายการ'
  const newItem: JsonValue = item.type === 'object' ? emptyDataFor(item) : item.type === 'array' ? [] : ''
  return (
    <div className="flex items-start justify-between gap-2">
      <div>
        <h4 className="text-sm font-semibold text-foreground">
          {label} <span className="font-normal text-muted-foreground">({count})</span>
        </h4>
        {help && <p className="text-xs text-muted-foreground">{help}</p>}
      </div>
      {!disabled && (
        <div className="flex flex-wrap justify-end gap-1.5">
          {extra}
          {onPickPeople && personField(item) && (
            <Button type="button" variant="outline" size="sm" disabled={atMax}
              onClick={() => onPickPeople((people) => {
                const items = itemsFromPeople(item, people)
                if (items.length) onCommand({ type: 'batch', commands: items.map((it) => ({ type: 'add_block_item', path, item: it })) })
              })}>
              <Users />
              เพิ่มจากทะเบียนบุคลากร
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" disabled={atMax} onClick={() => onCommand({ type: 'add_block_item', path, item: newItem })}>
            <Plus />
            เพิ่ม{itemLabel}
          </Button>
        </div>
      )}
    </div>
  )
}

function RowActions({ index, count, label, disabled, path, onCommand }: { index: number; count: number; label: string; disabled?: boolean; path: DataPath; onCommand: (c: DocumentCommand) => void }) {
  if (disabled) return null
  return (
    <div className="flex items-center gap-1">
      <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`เลื่อน${label} ${index + 1} ขึ้น`} disabled={index === 0} onClick={() => onCommand({ type: 'move_block_item', path, from: index, to: index - 1 })}>
        <ArrowUp />
      </Button>
      <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`เลื่อน${label} ${index + 1} ลง`} disabled={index === count - 1} onClick={() => onCommand({ type: 'move_block_item', path, from: index, to: index + 1 })}>
        <ArrowDown />
      </Button>
      <Button type="button" variant="ghost" size="icon" className="size-7 text-destructive" aria-label={`ลบ${label} ${index + 1}`} onClick={() => onCommand({ type: 'remove_block_item', path, index })}>
        <Trash2 />
      </Button>
    </div>
  )
}

function ListEditor({ label, help, schema, value, path, ...shared }: Shared & { label: string; help?: string; schema: FieldSchema; value: JsonValue[]; path: DataPath }) {
  const { disabled, issues, onCommand } = shared
  const item = schema.items ?? { type: 'string' }
  const itemLabel = item.title ?? 'รายการ'
  const issue = issues.find((i) => samePath(i.path, path))
  const atMax = schema.maxItems !== undefined && value.length >= schema.maxItems

  return (
    <section className="space-y-2" aria-label={label}>
      <ListHeader label={label} help={help} count={value.length} atMax={atMax} item={item} path={path} {...shared} />
      {issue && <p className="text-xs text-destructive">{issue.message}</p>}
      {value.length === 0 && <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">ยังไม่มี{itemLabel}</p>}
      <ol className="space-y-2">
        {value.map((entry, index) => (
          <li key={index} className="rounded-xl border border-border bg-card p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-primary">{itemLabel} {index + 1}</span>
              <RowActions index={index} count={value.length} label={itemLabel} disabled={disabled} path={path} onCommand={onCommand} />
            </div>
            <FieldEditor name={itemLabel} schema={{ ...item, title: item.type === 'object' ? undefined : itemLabel }} value={entry} path={[...path, index]} {...shared} />
          </li>
        ))}
      </ol>
    </section>
  )
}

function TableEditor({ label, help, schema, value, path, ...shared }: Shared & { label: string; help?: string; schema: FieldSchema; value: JsonValue[]; path: DataPath }) {
  const { disabled, issues, onCommand } = shared
  const item = schema.items ?? { type: 'object' }
  const itemLabel = item.title ?? 'แถว'
  const columns = tableColumns(item, schema['x-columns'])
  const issue = issues.find((i) => samePath(i.path, path))
  const atMax = schema.maxItems !== undefined && value.length >= schema.maxItems

  return (
    <section className="space-y-2" aria-label={label}>
      <ListHeader label={label} help={help} count={value.length} atMax={atMax} item={item} path={path} {...shared} />
      {issue && <p className="text-xs text-destructive">{issue.message}</p>}
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[32rem] text-sm">
          <thead className="bg-muted/60 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="w-8 px-2 py-1.5 text-center font-medium">#</th>
              {columns.map(([key, child]) => (
                <th key={key} scope="col" className="px-2 py-1.5 text-left font-medium">{child.title ?? key}</th>
              ))}
              {!disabled && <th scope="col" className="w-24 px-2 py-1.5 text-right font-medium">จัดการ</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {value.length === 0 && (
              <tr><td colSpan={columns.length + 2} className="px-3 py-3 text-center text-xs text-muted-foreground">ยังไม่มี{itemLabel}</td></tr>
            )}
            {value.map((entry, index) => {
              const row = isObject(entry) ? entry : {}
              return (
                <tr key={index} className="align-top">
                  <td className="px-2 py-1.5 text-center text-xs tabular-nums text-muted-foreground">{index + 1}</td>
                  {columns.map(([key, child]) => {
                    const cellPath = [...path, index, key]
                    const cellIssue = issues.find((i) => samePath(i.path, cellPath))
                    return (
                      <td key={key} className="px-1.5 py-1.5">
                        <ScalarInput key={String(row[key] ?? '')} id={`${path.join('.')}-${index}-${key}`} schema={child} value={row[key]} disabled={disabled} invalid={!!cellIssue}
                          onCommit={(next) => onCommand({ type: 'update_block_item', path, index, patch: { [key]: next === undefined ? null : next } })} />
                      </td>
                    )
                  })}
                  {!disabled && (
                    <td className="px-1.5 py-1.5 text-right">
                      <RowActions index={index} count={value.length} label={itemLabel} disabled={disabled} path={path} onCommand={onCommand} />
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
