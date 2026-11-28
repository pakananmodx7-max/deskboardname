import { ArrowDown, ArrowUp, Plus, Trash2, Users } from 'lucide-react'
import { useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import { personField, itemsFromPeople } from './people-items'
import {
  emptyDataFor,
  fieldKind,
  isObject,
  orderedProperties,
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
 */

/** Opens the staff picker; `apply` receives the chosen people (Data Source Registry records). */
export type PickPeople = (apply: (people: DataSourceRecord[]) => void) => void

export interface DynamicFormProps {
  schema: FieldSchema
  data: JsonObject
  disabled?: boolean
  issues?: ValidationIssue[]
  onCommand: (command: DocumentCommand) => void
  /** When given, lists of people get "เพิ่มจากทะเบียนบุคลากร". */
  onPickPeople?: PickPeople
}

export function DynamicForm({ schema, data, disabled, issues = [], onCommand, onPickPeople }: DynamicFormProps) {
  return (
    <div className="space-y-4" data-testid="dynamic-form">
      {orderedProperties(schema).map(([key, child]) => (
        <FieldEditor key={key} name={key} schema={child} value={data[key]} path={[key]} disabled={disabled} issues={issues} onCommand={onCommand} required={schema.required?.includes(key)} onPickPeople={onPickPeople} />
      ))}
    </div>
  )
}

interface FieldEditorProps {
  name: string
  schema: FieldSchema
  value: JsonValue | undefined
  path: DataPath
  disabled?: boolean
  required?: boolean
  issues: ValidationIssue[]
  onCommand: (command: DocumentCommand) => void
  onPickPeople?: PickPeople
}

const samePath = (a: DataPath, b: DataPath) => a.length === b.length && a.every((p, i) => p === b[i])

function FieldEditor({ name, schema, value, path, disabled, required, issues, onCommand, onPickPeople }: FieldEditorProps) {
  const id = useId()
  const kind = fieldKind(schema)
  const label = schema.title ?? name
  const issue = issues.find((i) => samePath(i.path, path))

  if (kind === 'group') {
    const obj = isObject(value) ? value : {}
    return (
      <fieldset className="space-y-3 rounded-xl border border-border p-3">
        <legend className="px-1 text-sm font-semibold text-foreground">{label}</legend>
        {orderedProperties(schema).map(([key, child]) => (
          <FieldEditor key={key} name={key} schema={child} value={obj[key]} path={[...path, key]} disabled={disabled} issues={issues} onCommand={onCommand} required={schema.required?.includes(key)} onPickPeople={onPickPeople} />
        ))}
      </fieldset>
    )
  }

  if (kind === 'list') {
    return <ListEditor label={label} schema={schema} value={Array.isArray(value) ? value : []} path={path} disabled={disabled} issues={issues} onCommand={onCommand} onPickPeople={onPickPeople} />
  }

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
        {required && <span className="ml-0.5 text-destructive" aria-hidden="true">*</span>}
      </label>
      <ScalarInput key={value === undefined || value === null ? '' : String(value)} id={id} schema={schema} value={value} disabled={disabled} invalid={!!issue} onCommit={(next) => onCommand(next === undefined ? { type: 'clear_field', path } : { type: 'set_field', path, value: next })} />
      {issue && <p className="text-xs text-destructive">{issue.message}</p>}
    </div>
  )
}

function ScalarInput({
  id,
  schema,
  value,
  disabled,
  invalid,
  onCommit,
}: {
  id: string
  schema: FieldSchema
  value: JsonValue | undefined
  disabled?: boolean
  invalid?: boolean
  onCommit: (value: JsonValue | undefined) => void
}) {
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
          <option key={String(option)} value={String(option)}>
            {String(option)}
          </option>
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

function ListEditor({
  label,
  schema,
  value,
  path,
  disabled,
  issues,
  onCommand,
  onPickPeople,
}: {
  label: string
  schema: FieldSchema
  value: JsonValue[]
  path: DataPath
  disabled?: boolean
  issues: ValidationIssue[]
  onCommand: (command: DocumentCommand) => void
  onPickPeople?: PickPeople
}) {
  const item = schema.items ?? { type: 'string' }
  const itemLabel = item.title ?? 'รายการ'
  const newItem: JsonValue = item.type === 'object' ? emptyDataFor(item) : item.type === 'array' ? [] : ''
  const issue = issues.find((i) => samePath(i.path, path))
  const atMax = schema.maxItems !== undefined && value.length >= schema.maxItems

  return (
    <section className="space-y-2" aria-label={label}>
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-foreground">
          {label} <span className="font-normal text-muted-foreground">({value.length})</span>
        </h4>
        {!disabled && (
          <div className="flex flex-wrap gap-1.5">
            {onPickPeople && personField(item) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={atMax}
                onClick={() =>
                  onPickPeople((people) => {
                    const items = itemsFromPeople(item, people)
                    if (items.length) onCommand({ type: 'batch', commands: items.map((it) => ({ type: 'add_block_item', path, item: it })) })
                  })
                }
              >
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
      {issue && <p className="text-xs text-destructive">{issue.message}</p>}
      {value.length === 0 && <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">ยังไม่มี{itemLabel}</p>}
      <ol className="space-y-2">
        {value.map((entry, index) => (
          <li key={index} className="rounded-xl border border-border bg-card p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-primary">
                {itemLabel} {index + 1}
              </span>
              {!disabled && (
                <div className="flex items-center gap-1">
                  <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`เลื่อน${itemLabel} ${index + 1} ขึ้น`} disabled={index === 0}
                    onClick={() => onCommand({ type: 'move_block_item', path, from: index, to: index - 1 })}>
                    <ArrowUp />
                  </Button>
                  <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`เลื่อน${itemLabel} ${index + 1} ลง`} disabled={index === value.length - 1}
                    onClick={() => onCommand({ type: 'move_block_item', path, from: index, to: index + 1 })}>
                    <ArrowDown />
                  </Button>
                  <Button type="button" variant="ghost" size="icon" className="size-7 text-destructive" aria-label={`ลบ${itemLabel} ${index + 1}`}
                    onClick={() => onCommand({ type: 'remove_block_item', path, index })}>
                    <Trash2 />
                  </Button>
                </div>
              )}
            </div>
            <FieldEditor name={itemLabel} schema={{ ...item, title: item.type === 'object' ? undefined : itemLabel }} value={entry} path={[...path, index]} disabled={disabled} issues={issues} onCommand={onCommand} onPickPeople={onPickPeople} />
          </li>
        ))}
      </ol>
    </section>
  )
}
