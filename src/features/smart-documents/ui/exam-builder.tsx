import { ArrowDown, ArrowUp, BookOpen, ClipboardPaste, Copy, FileUp, FileDown, FileKey, ListChecks, Plus, RefreshCw, Shuffle, Sparkles, Trash2 } from 'lucide-react'
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { cn } from '@/lib/utils'

import type { DataSourceRegistry, DocumentCommand, JsonObject, JsonValue } from '../core/index.ts'
import { headerFromClassN, readHeaderSources, subjectCommands, type HeaderSources } from '../exam/header.ts'
import {
  addItemCommand, addPartCommand, addPassageCommand, changeKindCommand, duplicateItemCommand, examItems, examTotals, linkPassageCommand, moveItemCommand,
  movePartCommand, newId, partsOf, removeItemCommand, removePartCommand, removePassageCommand, setItemCommand, type ExamItem,
} from '../exam/model.ts'
import { validateExam, type ExamFinding } from '../exam/validate.ts'
import { addVariantCommand, choicesMayMove, readVariants, removeVariantCommand, updateVariantCommand, variantData } from '../exam/variants.ts'
import { DIFFICULTIES, EXAM_TYPES, ITEM_KIND_LABELS, ITEM_KINDS, NUMBERING_MODES, type ItemKind } from '../templates/exam-template.ts'
import { ExamImportDialog } from './exam-import-dialog'
import { ExamLayoutOptions } from './exam-layout-options'
import { ImageInput } from './field-inputs'

/**
 * Smart Exam Builder (Phase 5B). Three tabs on the same exam document:
 *
 *   ข้อสอบ        parts, passages and questions of every kind, with scores
 *   หัวกระดาษ     the header, filled from Class N where it knows the answer
 *   ชุดและเฉลย    sets B, C … and the Word files: paper and answer key
 *
 * Every action is a function of the latest document data returning a
 * Document Command (undo, history and Hermes change sets as usual). Every
 * move has a non-drag control, so a phone does everything a mouse does.
 */

export type ExamBuild = (data: JsonObject) => DocumentCommand | null

export interface ExamBuilderProps {
  data: JsonObject
  disabled: boolean
  registry: DataSourceRegistry | null
  onCommand: (build: ExamBuild, success?: string) => void
  onNotice: (message: string) => void
  onExport: (set: string, output: 'paper' | 'key') => void
}

type Tab = 'questions' | 'header' | 'sets'
const THAI_LETTERS = ['ก', 'ข', 'ค', 'ง', 'จ', 'ฉ']
const text = (v: JsonValue | undefined) => (v === undefined || v === null ? '' : String(v))
const list = (v: JsonValue | undefined): JsonObject[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) as JsonObject[]) : [])
const trimNumber = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''))

/** a text field that saves when it loses focus (one revision per edit, not per key) */
function Field({ label, value, onCommit, disabled, multiline, placeholder, className, type = 'text' }: {
  label: string; value: JsonValue | undefined; onCommit: (value: string) => void; disabled: boolean; multiline?: boolean; placeholder?: string; className?: string; type?: string
}) {
  const current = text(value)
  const common = {
    'aria-label': label, placeholder, disabled, defaultValue: current,
    onBlur: (e: { target: { value: string } }) => e.target.value !== current && onCommit(e.target.value),
  }
  // keyed by the stored value: a change made elsewhere (undo, another tab) replaces what is shown
  return multiline
    ? <textarea key={current} {...common} rows={2} className={cn('min-h-[2.25rem] w-full resize-y rounded-lg border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:border-primary disabled:opacity-60', className)} />
    : <Input key={current} {...common} type={type} className={cn('h-8 text-sm', className)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
}

function Icon({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: ReactNode }) {
  return <Button type="button" variant="ghost" size="icon" className={cn('size-7 [&_svg]:size-3.5', danger && 'text-destructive')} aria-label={label} title={label} disabled={disabled} onClick={onClick}>{children}</Button>
}

export function ExamBuilder({ data, disabled, registry, onCommand, onNotice, onExport }: ExamBuilderProps) {
  const [tab, setTab] = useState<Tab>('questions')
  const totals = useMemo(() => examTotals(data), [data])
  const findings = useMemo(() => validateExam(data), [data])
  const errors = findings.filter((f) => f.severity === 'error').length
  const [showFindings, setShowFindings] = useState(false)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3" data-testid="exam-builder">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card px-3 py-2">
        <div role="tablist" aria-label="ส่วนของตัวจัดข้อสอบ" className="flex gap-1 rounded-full bg-muted p-1">
          {([['questions', 'ข้อสอบ'], ['header', 'หัวกระดาษ'], ['sets', 'ชุดและเฉลย']] as const).map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
              className={cn('rounded-full px-3 py-1 text-xs font-medium transition-colors', tab === key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>{label}</button>
          ))}
        </div>
        <span className="text-sm tabular-nums" data-testid="exam-totals"><b>{totals.questions}</b> ข้อ · คะแนนเต็ม <b>{trimNumber(totals.fullScore)}</b>{totals.parts.length > 1 ? ` · ${totals.parts.length} ตอน` : ''}</span>
        <button type="button" onClick={() => setShowFindings((v) => !v)} aria-expanded={showFindings} data-testid="exam-check"
          className={cn('ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium', errors ? 'bg-amber-100 text-amber-900' : findings.length ? 'bg-muted text-muted-foreground' : 'bg-emerald-100 text-emerald-800')}>
          <ListChecks className="size-3.5" />{errors ? `ต้องแก้ ${errors}` : findings.length ? `ควรตรวจ ${findings.length}` : 'ตรวจแล้ว ครบถ้วน'}
        </button>
      </div>
      {showFindings && findings.length > 0 && (
        <ul className="max-h-40 space-y-0.5 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-testid="exam-findings">
          {findings.map((f, i) => <li key={`${f.rule}-${i}`}>{f.severity === 'error' ? '●' : '○'} {f.message}</li>)}
        </ul>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {tab === 'questions' && <QuestionsTab data={data} findings={findings} disabled={disabled} onCommand={onCommand} onNotice={onNotice} />}
        {tab === 'header' && <HeaderTab data={data} disabled={disabled} registry={registry} onCommand={onCommand} onNotice={onNotice} />}
        {tab === 'sets' && <SetsTab data={data} disabled={disabled} errors={errors} onCommand={onCommand} onExport={onExport} />}
      </div>
    </div>
  )
}

// ── questions ────────────────────────────────────────────────────────

function QuestionsTab({ data, findings, disabled, onCommand, onNotice }: { data: JsonObject; findings: ExamFinding[]; disabled: boolean; onCommand: ExamBuilderProps['onCommand']; onNotice: (m: string) => void }) {
  const parts = partsOf(data)
  const items = examItems(data)
  const choiceCount = typeof data.choiceCount === 'number' ? data.choiceCount : 4
  const [importing, setImporting] = useState<'paste' | 'file' | null>(null)
  return (
    <div className="space-y-3" data-testid="exam-parts">
      {/* three ways in: one question, many pasted at once, or a file */}
      <div className="flex flex-wrap gap-1.5" data-testid="exam-add-ways">
        <Button type="button" size="sm" variant="outline" disabled={disabled || !parts.length} onClick={() => onCommand(() => addItemCommand(parts.length - 1, 'choice', choiceCount), 'เพิ่มข้อสอบแล้ว')}><Plus />เพิ่มข้อสอบทีละข้อ</Button>
        <Button type="button" size="sm" disabled={disabled} onClick={() => setImporting('paste')} data-testid="open-paste"><ClipboardPaste />วางข้อสอบหลายข้อ</Button>
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => setImporting('file')} data-testid="open-file"><FileUp />นำเข้าไฟล์ข้อสอบ</Button>
      </div>
      {importing && (
        <ExamImportDialog data={data} source={importing} onClose={() => setImporting(null)}
          onImport={(command, summary) => {
            setImporting(null)
            onCommand(() => command, summary)
          }} />
      )}
      {parts.map((part) => (
        <section key={part.index} aria-label={part.title || `ตอนที่ ${part.index + 1}`} className="rounded-2xl border border-border bg-card p-3" data-testid="exam-part">
          <header className="flex flex-wrap items-center gap-1.5">
            <Field label={`ชื่อตอนที่ ${part.index + 1}`} value={part.title} disabled={disabled} placeholder={`ตอนที่ ${part.index + 1}`} className="min-w-[10rem] flex-1 font-semibold"
              onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['parts', part.index, 'title'], value: v }))} />
            <span className="text-xs tabular-nums text-muted-foreground">{part.items.length} ข้อ</span>
            <Icon label="เลื่อนตอนขึ้น" disabled={disabled || part.index === 0} onClick={() => onCommand(() => movePartCommand(part.index, part.index - 1, parts.length))}><ArrowUp /></Icon>
            <Icon label="เลื่อนตอนลง" disabled={disabled || part.index === parts.length - 1} onClick={() => onCommand(() => movePartCommand(part.index, part.index + 1, parts.length))}><ArrowDown /></Icon>
            <Icon label="ลบตอน" danger disabled={disabled || parts.length === 1} onClick={() => (part.items.length ? onNotice('ย้ายหรือลบข้อสอบในตอนนี้ก่อน แล้วจึงลบตอน') : onCommand(() => removePartCommand(part.index), 'ลบตอนแล้ว'))}><Trash2 /></Icon>
          </header>
          <Field label={`คำชี้แจงของตอนที่ ${part.index + 1}`} value={part.instructions} disabled={disabled} multiline placeholder="คำชี้แจงของตอนนี้ (ถ้ามี)" className="mt-1.5"
            onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['parts', part.index, 'instructions'], value: v }))} />

          {part.passages.map((passage, pi) => (
            <div key={text(passage.id) || pi} className="mt-2 rounded-xl border border-dashed border-primary/40 bg-primary/5 p-2.5" data-testid="exam-passage">
              <div className="flex items-center gap-1.5">
                <BookOpen className="size-3.5 text-primary" />
                <Field label={`หัวเรื่องบทอ่านที่ ${pi + 1}`} value={passage.title} disabled={disabled} className="flex-1"
                  onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['parts', part.index, 'passages', pi, 'title'], value: v }))} />
                <span className="text-[11px] text-muted-foreground">{part.items.filter((x) => x.passage === passage.id).length} ข้อใช้บทอ่านนี้</span>
                <Icon label="ลบบทอ่าน" danger disabled={disabled} onClick={() => onCommand((d) => removePassageCommand(d, part.index, pi), 'ลบบทอ่านแล้ว — ข้อสอบยังอยู่')}><Trash2 /></Icon>
              </div>
              <Field label={`ข้อความบทอ่านที่ ${pi + 1}`} value={passage.text} disabled={disabled} multiline placeholder="ข้อความ บทความ หรือสถานการณ์" className="mt-1.5"
                onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['parts', part.index, 'passages', pi, 'text'], value: v }))} />
              <Extras value={passage} path={['parts', part.index, 'passages', pi]} disabled={disabled} onCommand={onCommand} onNotice={onNotice} />
            </div>
          ))}

          <ol className="mt-2 space-y-2">
            {part.items.map((_, index) => {
              const q = items.find((x) => x.part === part.index && x.index === index)!
              return (
                <QuestionCard key={`${part.index}-${index}-${q.kind}`} q={q} part={part.index} parts={parts.map((p) => p.title || `ตอนที่ ${p.index + 1}`)} count={part.items.length}
                  passages={part.passages} choiceCount={choiceCount} disabled={disabled}
                  findings={findings.filter((f) => f.number === q.number && f.path[1] === part.index && f.path[3] === index)}
                  onCommand={onCommand} onNotice={onNotice} />
              )
            })}
          </ol>

          <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-border pt-2" data-testid="add-question">
            <span className="text-xs text-muted-foreground">เพิ่ม</span>
            {ITEM_KINDS.map((kind) => (
              <Button key={kind} type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" disabled={disabled}
                onClick={() => onCommand(() => addItemCommand(part.index, kind, choiceCount))}><Plus />{ITEM_KIND_LABELS[kind]}</Button>
            ))}
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2.5 text-xs" disabled={disabled} onClick={() => onCommand(() => addPassageCommand(part.index, newId('p')), 'เพิ่มบทอ่านแล้ว — เลือกบทอ่านในข้อที่ใช้')}><BookOpen />บทอ่าน/สถานการณ์</Button>
          </div>
        </section>
      ))}
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => onCommand(() => addPartCommand(`ตอนที่ ${parts.length + 1}`), 'เพิ่มตอนแล้ว')}><Plus />เพิ่มตอน</Button>
    </div>
  )
}

function QuestionCard({ q, part, parts, count, passages, choiceCount, disabled, findings, onCommand, onNotice }: {
  q: ExamItem; part: number; parts: string[]; count: number; passages: JsonObject[]; choiceCount: number; disabled: boolean; findings: ExamFinding[]
  onCommand: ExamBuilderProps['onCommand']; onNotice: (m: string) => void
}) {
  const { item, kind, index } = q
  // the workspace may mount the builder twice (phone pane and desktop column): radio groups need their own name in each
  const group = useId()
  const set = (key: string, value: JsonValue) => onCommand(() => setItemCommand(part, index, key, value))
  const listSet = (key: string, values: JsonObject[]) => onCommand(() => ({ type: 'set_field', path: ['parts', part, 'items', index, key], value: values }))
  return (
    <li className="rounded-xl border border-border bg-background p-2.5" data-testid="exam-question" data-kind={kind}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="w-8 shrink-0 text-sm font-semibold tabular-nums">{q.number}.</span>
        <NativeSelect aria-label={`ประเภทของข้อ ${q.number}`} className="h-7 w-[8.5rem] px-2 text-xs" disabled={disabled} value={kind}
          onChange={(e) => onCommand(() => changeKindCommand(part, index, item, e.target.value as ItemKind, choiceCount))}>
          {ITEM_KINDS.map((k) => <option key={k} value={k}>{ITEM_KIND_LABELS[k]}</option>)}
        </NativeSelect>
        <NativeSelect aria-label={`ความยากของข้อ ${q.number}`} className="h-7 w-[6.5rem] px-2 text-xs" disabled={disabled} value={text(item.difficulty)} onChange={(e) => set('difficulty', e.target.value)}>
          <option value="">ความยาก…</option>
          {DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
        </NativeSelect>
        <label className="flex items-center gap-1 text-xs text-muted-foreground">
          คะแนน
          <Input aria-label={`คะแนนของข้อ ${q.number}`} type="number" min={0} step={0.5} className="h-7 w-14 px-1.5 text-xs" disabled={disabled}
            key={text(item.score)} defaultValue={text(item.score)} placeholder={kind === 'matching' ? String(list(item.pairs).length) : '1'}
            onBlur={(e) => e.target.value !== text(item.score) && set('score', e.target.value === '' ? null : Number(e.target.value))} />
        </label>
        {passages.length > 0 && (
          <NativeSelect aria-label={`บทอ่านของข้อ ${q.number}`} className="h-7 w-[9rem] px-2 text-xs" disabled={disabled} value={text(item.passage)}
            onChange={(e) => onCommand((d) => linkPassageCommand(d, part, index, e.target.value))}>
            <option value="">ไม่ใช้บทอ่าน</option>
            {passages.map((p, i) => <option key={text(p.id) || i} value={text(p.id)}>บทอ่าน {i + 1}: {text(p.title).slice(0, 24)}</option>)}
          </NativeSelect>
        )}
        <span className="ml-auto flex items-center">
          <NativeSelect aria-label={`ย้ายข้อ ${q.number}`} className="h-7 w-[5.5rem] px-2 text-xs" disabled={disabled} value=""
            onChange={(e) => {
              const v = e.target.value
              if (v === 'up' || v === 'down') onCommand((d) => moveItemCommand(d, { part, index }, { part, index: index + (v === 'up' ? -1 : 1) }))
              else if (v.startsWith('part:')) onCommand((d) => moveItemCommand(d, { part, index }, { part: Number(v.slice(5)) }), 'ย้ายไปตอนอื่นแล้ว')
            }}>
            <option value="">ย้าย…</option>
            <option value="up" disabled={index === 0}>เลื่อนขึ้น</option>
            <option value="down" disabled={index === count - 1}>เลื่อนลง</option>
            {parts.length > 1 && <optgroup label="ไปตอน">{parts.map((title, i) => (i === part ? null : <option key={i} value={`part:${i}`}>{title}</option>))}</optgroup>}
          </NativeSelect>
          <Icon label={`คัดลอกข้อ ${q.number}`} disabled={disabled} onClick={() => onCommand(() => duplicateItemCommand(part, index, item), 'คัดลอกข้อแล้ว')}><Copy /></Icon>
          <Icon label={`ลบข้อ ${q.number}`} danger disabled={disabled} onClick={() => onCommand(() => removeItemCommand(part, index), 'ลบข้อแล้ว — ย้อนกลับได้ด้วยเลิกทำ')}><Trash2 /></Icon>
        </span>
      </div>

      <Field label={`โจทย์ข้อ ${q.number}`} value={item.text} disabled={disabled} multiline className="mt-1.5"
        placeholder={kind === 'fill' ? 'โจทย์ — ใช้ ____ (ขีดล่าง 3 ตัวขึ้นไป) แทนช่องที่ให้เติม' : kind === 'true-false' ? 'ข้อความที่ให้พิจารณาว่าถูกหรือผิด' : 'โจทย์'}
        onCommit={(v) => set('text', v)} />

      {kind === 'choice' && (
        <div className="mt-1.5 space-y-1" role="radiogroup" aria-label={`ตัวเลือกและเฉลยของข้อ ${q.number}`}>
          {list(item.choices).map((c, ci) => (
            <div key={ci} className="flex items-center gap-1.5">
              <input type="radio" name={`answer-${group}`} aria-label={`เฉลยข้อ ${q.number} คือ ${THAI_LETTERS[ci]}`} checked={item.answer === ci + 1} disabled={disabled} onChange={() => set('answer', ci + 1)} />
              <span className="w-4 text-sm">{THAI_LETTERS[ci]}.</span>
              <Field label={`ตัวเลือก ${THAI_LETTERS[ci]} ของข้อ ${q.number}`} value={c.text} disabled={disabled} className="flex-1"
                onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['parts', part, 'items', index, 'choices', ci, 'text'], value: v }))} />
              <Icon label={`ลบตัวเลือก ${THAI_LETTERS[ci]}`} disabled={disabled || list(item.choices).length <= 2}
                onClick={() => {
                  const answer = typeof item.answer === 'number' ? item.answer : 0
                  onCommand(() => ({ type: 'batch', commands: [
                    { type: 'remove_block_item', path: ['parts', part, 'items', index, 'choices'], index: ci },
                    ...(answer === ci + 1 ? [{ type: 'clear_field', path: ['parts', part, 'items', index, 'answer'] } as DocumentCommand] : answer > ci + 1 ? [{ type: 'set_field', path: ['parts', part, 'items', index, 'answer'], value: answer - 1 } as DocumentCommand] : []),
                  ] }))
                }}><Trash2 /></Icon>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2 pl-6">
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={disabled || list(item.choices).length >= 6}
              onClick={() => onCommand(() => ({ type: 'add_block_item', path: ['parts', part, 'items', index, 'choices'], item: { text: '' } }))}><Plus />ตัวเลือก</Button>
            <label className="flex items-center gap-1 text-xs text-muted-foreground" title={choicesMayMove({ ...item, lockChoices: false }) ? '' : 'มีตัวเลือกที่อ้างถึงตัวเลือกอื่น เช่น "ถูกทุกข้อ" ระบบจะไม่สลับตัวเลือกของข้อนี้อยู่แล้ว'}>
              <input type="checkbox" checked={item.lockChoices === true} disabled={disabled} onChange={(e) => set('lockChoices', e.target.checked ? true : null)} />ไม่สลับตัวเลือกในชุดอื่น
            </label>
            {!choicesMayMove({ ...item, lockChoices: false }) && <span className="text-[11px] text-muted-foreground">(มีตัวเลือกอ้างถึงตัวเลือกอื่น — ไม่สลับอัตโนมัติ)</span>}
          </div>
        </div>
      )}
      {kind === 'true-false' && (
        <div className="mt-1.5 flex items-center gap-3 text-sm" role="radiogroup" aria-label={`เฉลยข้อ ${q.number}`}>
          <span className="text-xs text-muted-foreground">เฉลย</span>
          {[[1, 'ถูก'], [2, 'ผิด']].map(([v, label]) => (
            <label key={v} className="flex items-center gap-1"><input type="radio" name={`tf-${group}`} checked={item.answer === v} disabled={disabled} onChange={() => set('answer', v)} />{label}</label>
          ))}
        </div>
      )}
      {kind === 'matching' && (
        <div className="mt-1.5 space-y-1">
          {list(item.pairs).map((pair, pi) => (
            <div key={pi} className="flex items-center gap-1.5">
              <span className="w-5 text-xs tabular-nums text-muted-foreground">{pi + 1})</span>
              <Field label={`ข้อความทางซ้ายคู่ที่ ${pi + 1}`} value={pair.left} disabled={disabled} className="flex-1" onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['parts', part, 'items', index, 'pairs', pi, 'left'], value: v }))} />
              <span className="text-xs text-muted-foreground">↔</span>
              <Field label={`คำตอบทางขวาคู่ที่ ${pi + 1}`} value={pair.right} disabled={disabled} className="flex-1" onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['parts', part, 'items', index, 'pairs', pi, 'right'], value: v }))} />
              <Icon label={`ลบคู่ที่ ${pi + 1}`} disabled={disabled || list(item.pairs).length <= 2} onClick={() => onCommand(() => ({ type: 'remove_block_item', path: ['parts', part, 'items', index, 'pairs'], index: pi }))}><Trash2 /></Icon>
            </div>
          ))}
          <Button type="button" size="sm" variant="ghost" className="ml-6 h-7 px-2 text-xs" disabled={disabled} onClick={() => listSet('pairs', [...list(item.pairs), { left: '', right: '' }])}><Plus />คู่</Button>
          <p className="pl-6 text-[11px] text-muted-foreground">กรอกคู่ที่ถูกต้อง — ในกระดาษข้อสอบระบบสลับคำตอบทางขวาให้เอง และเฉลยตามลำดับที่พิมพ์</p>
        </div>
      )}
      {kind === 'fill' && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">คำตอบที่ยอมรับ</span>
          {list(item.accepted).map((a, ai) => (
            <span key={ai} className="flex items-center">
              <Field label={`คำตอบที่ยอมรับ ${ai + 1} ของข้อ ${q.number}`} value={a.text} disabled={disabled} className="w-36" onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['parts', part, 'items', index, 'accepted', ai, 'text'], value: v }))} />
              <Icon label={`ลบคำตอบ ${ai + 1}`} disabled={disabled || list(item.accepted).length <= 1} onClick={() => onCommand(() => ({ type: 'remove_block_item', path: ['parts', part, 'items', index, 'accepted'], index: ai }))}><Trash2 /></Icon>
            </span>
          ))}
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={disabled} onClick={() => listSet('accepted', [...list(item.accepted), { text: '' }])}><Plus />คำตอบ</Button>
        </div>
      )}
      {kind === 'essay' && (
        <div className="mt-1.5 space-y-1">
          <Field label={`แนวคำตอบข้อ ${q.number}`} value={item.guide} disabled={disabled} multiline placeholder="แนวคำตอบ / เกณฑ์การให้คะแนน (อยู่ในเฉลยเท่านั้น)" onCommit={(v) => set('guide', v)} />
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            บรรทัดสำหรับเขียนตอบ
            <Input aria-label={`จำนวนบรรทัดของข้อ ${q.number}`} type="number" min={0} max={30} className="h-7 w-14 px-1.5 text-xs" disabled={disabled} key={text(item.lines)} defaultValue={text(item.lines ?? 4)}
              onBlur={(e) => Number(e.target.value) !== item.lines && set('lines', Math.max(0, Math.min(30, Number(e.target.value) || 0)))} />
          </label>
        </div>
      )}
      <Extras value={item} path={['parts', part, 'items', index]} disabled={disabled} onCommand={onCommand} onNotice={onNotice} />
      {findings.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 text-[11px] text-amber-800 dark:text-amber-300" data-testid="question-findings">
          {findings.map((f, i) => <li key={i}>• {f.message.replace(/^ข้อ \d+(\s\([^)]*\))?\s*/, '')}</li>)}
        </ul>
      )}
    </li>
  )
}

/** picture (map, graph) and table of a question or a passage — folded away until wanted */
function Extras({ value, path, disabled, onCommand, onNotice }: { value: JsonObject; path: (string | number)[]; disabled: boolean; onCommand: ExamBuilderProps['onCommand']; onNotice: (m: string) => void }) {
  const [open, setOpen] = useState(!!value.image || !!text(value.table))
  if (!open) return <Button type="button" size="sm" variant="ghost" className="mt-1 h-7 px-2 text-xs text-muted-foreground" disabled={disabled} onClick={() => setOpen(true)}><Plus />ภาพ แผนที่ กราฟ หรือตาราง</Button>
  return (
    <div className="mt-1.5 grid gap-1.5 rounded-lg bg-muted/50 p-2 sm:grid-cols-2">
      <div>
        <p className="mb-1 text-[11px] text-muted-foreground">ภาพประกอบ (PNG หรือ JPEG ไม่เกิน 2 MB)</p>
        <ImageInput value={value.image} disabled={disabled} onError={onNotice}
          onChange={(next) => onCommand(() => (next ? { type: 'set_field', path: [...path, 'image'], value: next } : { type: 'clear_field', path: [...path, 'image'] }))} />
      </div>
      <div>
        <p className="mb-1 text-[11px] text-muted-foreground">ตาราง — หนึ่งบรรทัดต่อแถว คั่นช่องด้วย |</p>
        <Field label="ตารางประกอบ" value={value.table} disabled={disabled} multiline placeholder={'เวลา | อุณหภูมิ\n0 | 25'} className="font-mono text-xs"
          onCommit={(v) => onCommand(() => (v.trim() ? { type: 'set_field', path: [...path, 'table'], value: v } : { type: 'clear_field', path: [...path, 'table'] }))} />
      </div>
    </div>
  )
}

// ── header ───────────────────────────────────────────────────────────

function HeaderTab({ data, disabled, registry, onCommand, onNotice }: { data: JsonObject; disabled: boolean; registry: DataSourceRegistry | null; onCommand: ExamBuilderProps['onCommand']; onNotice: (m: string) => void }) {
  const [sources, setSources] = useState<HeaderSources | null>(null)
  useEffect(() => {
    let active = true
    readHeaderSources(registry).then((s) => active && setSources(s), () => active && setSources(null))
    return () => {
      active = false
    }
  }, [registry])
  const set = (key: string, value: JsonValue) => onCommand(() => (value === '' || value === null ? { type: 'clear_field', path: [key] } : { type: 'set_field', path: [key], value }))
  const row = (label: string, control: ReactNode) => <label className="grid items-center gap-1 text-sm sm:grid-cols-[9rem_1fr]"><span className="text-xs text-muted-foreground">{label}</span>{control}</label>
  const pick = (label: string, key: string, records: DataSourceRecordLike[], select = (r: DataSourceRecordLike) => text(r.value.name) || r.label) => (
    <div className="flex gap-1.5">
      <Field label={label} value={data[key]} disabled={disabled} className="flex-1" onCommit={(v) => set(key, v)} />
      {records.length > 0 && (
        <NativeSelect aria-label={`เลือก${label}จาก Class N`} className="h-8 w-40 text-xs" disabled={disabled} value=""
          onChange={(e) => {
            const r = records.find((x) => x.id === e.target.value)
            if (!r) return
            if (key === 'subject') onCommand(() => ({ type: 'batch', commands: subjectCommands(data, r as never) }), 'ใส่รายวิชาและรหัสวิชาแล้ว')
            else set(key, select(r))
          }}>
          <option value="">จาก Class N…</option>
          {records.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
        </NativeSelect>
      )}
    </div>
  )
  return (
    <div className="space-y-3 rounded-2xl border border-border bg-card p-3" data-testid="exam-header">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-xs text-muted-foreground">ข้อมูลที่ Class N มี (รายวิชา รหัสวิชา ระดับชั้น ครูผู้สอน ปีการศึกษา ภาคเรียน ตราโรงเรียน) ใส่ให้เอง — แก้ได้ทุกช่อง · จำนวนข้อและคะแนนเต็มคำนวณจากข้อสอบ</p>
        <Button type="button" size="sm" variant="outline" disabled={disabled || !sources} data-testid="header-from-classn"
          onClick={() => {
            if (!sources) return
            const { commands, filled } = headerFromClassN(data, sources)
            if (!commands.length) return onNotice('ข้อมูลจาก Class N ใส่ครบแล้ว หรือ Class N ยังไม่มีข้อมูลที่ช่องว่างต้องการ')
            onCommand(() => ({ type: 'batch', commands }), `ใส่จาก Class N แล้ว: ${filled.join(', ')}`)
          }}><RefreshCw />ดึงข้อมูลจาก Class N</Button>
      </div>
      {row('ชื่อแบบทดสอบ', <Field label="ชื่อแบบทดสอบ" value={data.examTitle} disabled={disabled} onCommit={(v) => set('examTitle', v)} />)}
      {row('ประเภทการสอบ', (
        <NativeSelect aria-label="ประเภทการสอบ" className="h-8 text-sm" disabled={disabled} value={text(data.examType)} onChange={(e) => set('examType', e.target.value)}>
          <option value="">— เลือก —</option>
          {EXAM_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </NativeSelect>
      ))}
      {row('รายวิชา', pick('รายวิชา', 'subject', sources?.subjects ?? []))}
      {row('รหัสวิชา', <Field label="รหัสวิชา" value={data.subjectCode} disabled={disabled} onCommit={(v) => set('subjectCode', v)} />)}
      {row('กลุ่มสาระการเรียนรู้', pick('กลุ่มสาระการเรียนรู้', 'learningArea', sources?.learningAreas ?? []))}
      {row('ระดับชั้น', pick('ระดับชั้น', 'classroom', sources?.classrooms ?? []))}
      {row('ครูผู้สอน', pick('ครูผู้สอน', 'teacher', sources?.profile ? [sources.profile] : []))}
      <div className="grid gap-3 sm:grid-cols-2">
        {row('ปีการศึกษา', <Field label="ปีการศึกษา" type="number" value={data.academicYear} disabled={disabled} onCommit={(v) => set('academicYear', v ? Number(v) : null)} />)}
        {row('ภาคเรียนที่', (
          <NativeSelect aria-label="ภาคเรียนที่" className="h-8 text-sm" disabled={disabled} value={text(data.semester)} onChange={(e) => set('semester', e.target.value)}>
            <option value="">—</option>{['1', '2', '3'].map((s) => <option key={s} value={s}>{s}</option>)}
          </NativeSelect>
        ))}
        {row('วันที่สอบ', <Field label="วันที่สอบ" type="date" value={data.examDate} disabled={disabled} onCommit={(v) => set('examDate', v)} />)}
        {row('เวลา (นาที)', <Field label="เวลา (นาที)" type="number" value={data.minutes} disabled={disabled} onCommit={(v) => set('minutes', v ? Number(v) : null)} />)}
      </div>
      {row('คำชี้แจง', <Field label="คำชี้แจง" value={data.instructions} disabled={disabled} multiline onCommit={(v) => set('instructions', v)} />)}
      <p className="text-[11px] text-muted-foreground">ใช้ {'{จำนวนข้อ}'} และ {'{คะแนนเต็ม}'} ในคำชี้แจง ระบบเติมตัวเลขจากข้อสอบให้ — ถ้าพิมพ์ตัวเลขเอง ระบบจะเตือนเมื่อไม่ตรงกับข้อสอบ</p>
      <div className="border-t border-border pt-3"><ExamLayoutOptions data={data} disabled={disabled} onSet={set} /></div>
      <div className="grid gap-3 sm:grid-cols-2">
        {row('ตัวเลือกต่อข้อ', (
          <NativeSelect aria-label="จำนวนตัวเลือกต่อข้อ" className="h-8 text-sm" disabled={disabled} value={text(data.choiceCount ?? 4)} onChange={(e) => set('choiceCount', Number(e.target.value))}>
            <option value="4">4 ตัวเลือก (ก–ง)</option><option value="5">5 ตัวเลือก (ก–จ)</option>
          </NativeSelect>
        ))}
        {row('ขนาดกระดาษ', (
          <NativeSelect aria-label="ขนาดกระดาษ" className="h-8 text-sm" disabled={disabled} value={text(data.paperSize ?? 'A4')} onChange={(e) => set('paperSize', e.target.value)}>
            <option value="A4">A4</option><option value="Letter">Letter</option>
          </NativeSelect>
        ))}
        {row('เลขข้อ', (
          <NativeSelect aria-label="เลขข้อ" className="h-8 text-sm" disabled={disabled} value={text(data.numbering ?? NUMBERING_MODES[0])} onChange={(e) => set('numbering', e.target.value)}>
            {NUMBERING_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
          </NativeSelect>
        ))}
      </div>
    </div>
  )
}

type DataSourceRecordLike = { id: string; label: string; value: JsonObject }

// ── sets and keys ────────────────────────────────────────────────────

function SetsTab({ data, disabled, errors, onCommand, onExport }: { data: JsonObject; disabled: boolean; errors: number; onCommand: ExamBuilderProps['onCommand']; onExport: ExamBuilderProps['onExport'] }) {
  const variants = readVariants(data)
  const raw = list(data.variants)
  const files = (set: string) => (
    <span className="flex flex-wrap gap-1.5">
      <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => onExport(set, 'paper')} data-testid={`export-${set}-paper`}><FileDown />ข้อสอบ (Word)</Button>
      <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => onExport(set, 'key')} data-testid={`export-${set}-key`}><FileKey />เฉลย (Word)</Button>
    </span>
  )
  return (
    <div className="space-y-3" data-testid="exam-sets">
      {errors > 0 && <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">ข้อสอบยังมี {errors} จุดที่ต้องแก้ (ดู "ต้องแก้" ด้านบน) — ส่งออกได้ แต่ควรแก้ก่อนใช้จริง</p>}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-3">
        <span className="text-sm font-semibold">ชุด A</span>
        <span className="text-xs text-muted-foreground">ข้อสอบตามที่เขียน</span>
        <span className="ml-auto">{files('A')}</span>
      </div>
      {variants.map((v, i) => {
        const { questions } = variantData(data, v)
        const moved = questions.filter((q) => q.number !== q.original).length
        return (
          <div key={`${v.label}-${raw[i]?.seed}`} className="space-y-2 rounded-2xl border border-border bg-card p-3" data-testid="exam-set">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">ชุด {v.label}</span>
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={v.shuffleQuestions} disabled={disabled} onChange={(e) => onCommand(() => updateVariantCommand(i, { shuffleQuestions: e.target.checked }))} />สลับลำดับข้อ</label>
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={v.shuffleChoices} disabled={disabled} onChange={(e) => onCommand(() => updateVariantCommand(i, { shuffleChoices: e.target.checked }))} />สลับตัวเลือก</label>
              <Icon label={`สุ่มลำดับชุด ${v.label} ใหม่`} disabled={disabled} onClick={() => onCommand(() => updateVariantCommand(i, { seed: Math.floor(Math.random() * 2 ** 31) + 1 }), `สุ่มชุด ${v.label} ใหม่แล้ว`)}><Shuffle /></Icon>
              <Icon label={`ลบชุด ${v.label}`} danger disabled={disabled} onClick={() => onCommand(() => removeVariantCommand(i), `ลบชุด ${v.label} แล้ว`)}><Trash2 /></Icon>
              <span className="ml-auto">{files(v.label)}</span>
            </div>
            <p className="text-[11px] text-muted-foreground" data-testid="set-map">
              ข้อที่ย้ายตำแหน่ง {moved} ข้อ · {questions.slice(0, 12).map((q) => `${v.label}${q.number}=A${q.original}`).join(' · ')}{questions.length > 12 ? ' …' : ''}
            </p>
          </div>
        )
      })}
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => onCommand((d) => addVariantCommand(d), 'สร้างชุดข้อสอบใหม่แล้ว')} data-testid="add-set"><Plus />สร้างชุดข้อสอบ</Button>
      <ul className="space-y-1 text-[11px] text-muted-foreground">
        <li>• สลับเฉพาะภายในตอนเดียวกัน ข้อที่ใช้บทอ่านเดียวกันย้ายไปด้วยกันและคงลำดับ</li>
        <li>• ไม่สลับตัวเลือกของข้อที่ล็อกไว้ หรือมีตัวเลือกอย่าง "ถูกทุกข้อ / ไม่มีข้อใดถูก / ทั้ง ก และ ข"</li>
        <li>• เฉลยของแต่ละชุดสร้างจากชุด A ทุกครั้งที่ส่งออก — แก้ข้อสอบที่เดียว ทุกชุดตามไปเอง</li>
        <li className="flex items-center gap-1"><Sparkles className="size-3" />Hermes จะช่วยสร้างข้อสอบ ปรับความยาก และตรวจเฉลยได้ใน Phase 6 (ยังไม่เชื่อมต่อ)</li>
      </ul>
    </div>
  )
}
