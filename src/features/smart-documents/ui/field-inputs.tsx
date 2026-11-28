import { Bold, Image as ImageIcon, Italic, List, Underline, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import type { JsonValue } from '../core/index.ts'
import { isDocumentImage, type DocumentImage } from './field-values.ts'
import { applyMark, parseRichText, type RichMark } from './rich-text.ts'

/** Inputs for the field kinds the Dynamic Form added in Phase 4. */

// ── rich text ────────────────────────────────────────────────────────

export function RichTextInput({ id, value, disabled, invalid, rows = 4, placeholder, onCommit }: { id: string; value: string; disabled?: boolean; invalid?: boolean; rows?: number; placeholder?: string; onCommit: (value: string) => void }) {
  const [text, setText] = useState(value)
  const area = useRef<HTMLTextAreaElement>(null)
  const mark = (kind: RichMark) => {
    const el = area.current
    if (!el) return
    const next = applyMark(text, el.selectionStart, el.selectionEnd, kind)
    setText(next.value)
    onCommit(next.value)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(next.start, next.end)
    })
  }
  const buttons: [RichMark, string, typeof Bold][] = [
    ['bold', 'ตัวหนา', Bold],
    ['italic', 'ตัวเอียง', Italic],
    ['underline', 'ขีดเส้นใต้', Underline],
    ['bullet', 'รายการหัวข้อย่อย', List],
  ]
  return (
    <div className={cn('rounded-xl border border-border', invalid && 'border-destructive')}>
      <div className="flex flex-wrap items-center gap-1 border-b border-border px-1.5 py-1" role="toolbar" aria-label="จัดรูปแบบข้อความ">
        {buttons.map(([kind, label, Icon]) => (
          <Button key={kind} type="button" variant="ghost" size="icon" className="size-7" aria-label={label} title={label} disabled={disabled} onClick={() => mark(kind)}>
            <Icon />
          </Button>
        ))}
        <span className="ml-auto pr-1 text-[11px] text-muted-foreground">**หนา** *เอียง* __ขีดเส้นใต้__ · ขึ้นต้น "- " เป็นหัวข้อย่อย</span>
      </div>
      <Textarea
        ref={area} id={id} rows={rows} value={text} disabled={disabled} placeholder={placeholder} aria-invalid={invalid || undefined}
        className="rounded-none border-0 focus-visible:ring-0"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text !== value && onCommit(text)}
      />
    </div>
  )
}

/** Read-only rendering of a rich-text value (preview and review panels). */
export function RichText({ value, className }: { value: string; className?: string }) {
  const lines = parseRichText(value)
  return (
    <div className={className}>
      {lines.map((line, i) => {
        const spans = line.spans.map((s, k) => (
          <span key={k} className={cn(s.bold && 'font-semibold', s.italic && 'italic', s.underline && 'underline')}>
            {s.text}
          </span>
        ))
        return line.kind === 'paragraph' ? <p key={i}>{spans.length === 1 && line.spans[0].text === '' ? ' ' : spans}</p> : <p key={i} className="pl-4 -indent-4">{line.kind === 'bullet' ? '• ' : ''}{spans}</p>
      })}
    </div>
  )
}

// ── multi-select ─────────────────────────────────────────────────────

export function MultiSelectInput({ options, value, disabled, onChange, label }: { options: { value: string; label: string }[]; value: string[]; disabled?: boolean; onChange: (next: string[]) => void; label: string }) {
  const name = useId()
  const toggle = (option: string) => onChange(value.includes(option) ? value.filter((v) => v !== option) : [...value, option])
  return (
    <ul className="grid gap-1.5 sm:grid-cols-2" role="group" aria-label={label}>
      {options.map((option) => {
        const checked = value.includes(option.value)
        return (
          <li key={option.value}>
            <label className={cn('flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm transition-colors', checked ? 'border-primary/40 bg-primary/5' : 'border-border hover:bg-muted/60', disabled && 'cursor-not-allowed opacity-60')}>
              <input type="checkbox" name={name} className="size-4 accent-[var(--primary)]" checked={checked} disabled={disabled} onChange={() => toggle(option.value)} />
              <span>{option.label}</span>
            </label>
          </li>
        )
      })}
    </ul>
  )
}

// ── image ────────────────────────────────────────────────────────────

const MAX_IMAGE_BYTES = 2 * 1024 * 1024

export function ImageInput({ value, disabled, onChange, onError }: { value: JsonValue | undefined; disabled?: boolean; onChange: (next: DocumentImage | undefined) => void; onError: (message: string) => void }) {
  const id = useId()
  const image = isDocumentImage(value) ? value : null
  return (
    <div className="flex flex-wrap items-center gap-3">
      {image ? (
        <figure className="flex items-center gap-2 rounded-xl border border-border p-1.5">
          <img src={`data:${image.mime};base64,${image.data}`} alt={image.name} className="h-16 w-16 rounded-lg object-contain" />
          <figcaption className="max-w-[12rem] truncate text-xs text-muted-foreground">{image.name}</figcaption>
          {!disabled && (
            <Button type="button" variant="ghost" size="icon" className="size-7 text-destructive" aria-label="ลบรูป" onClick={() => onChange(undefined)}>
              <X />
            </Button>
          )}
        </figure>
      ) : (
        <span className="flex h-16 w-16 items-center justify-center rounded-xl border border-dashed border-border text-muted-foreground"><ImageIcon /></span>
      )}
      {!disabled && (
        <label htmlFor={id} className="cursor-pointer rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted">
          {image ? 'เปลี่ยนรูป' : 'เลือกรูป'}
          <input
            id={id} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              if (file.size > MAX_IMAGE_BYTES) return onError('ไฟล์รูปต้องไม่เกิน 2 MB')
              const buffer = new Uint8Array(await file.arrayBuffer())
              let binary = ''
              for (const byte of buffer) binary += String.fromCharCode(byte)
              onChange({ name: file.name, mime: file.type, data: btoa(binary) })
            }}
          />
        </label>
      )}
    </div>
  )
}
