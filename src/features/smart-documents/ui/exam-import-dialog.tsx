import { AlertTriangle, ClipboardPaste, FileUp, Info } from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { NativeSelect } from '@/components/ui/select'
import { cn } from '@/lib/utils'

import type { DocumentCommand, JsonObject } from '../core/index.ts'
import { importCommand, suggestedChoiceCount, type ImportMode } from '../exam/import.ts'
import { examTextFromFile } from '../exam/import-file.ts'
import { partsOf } from '../exam/model.ts'
import { parseExamText, type ParsedExam } from '../exam/parse.ts'
import { ITEM_KIND_LABELS } from '../templates/exam-template.ts'

/**
 * "วางข้อสอบหลายข้อ" / "นำเข้าไฟล์ข้อสอบ" (Phase 5B.1). The text is parsed in
 * the browser by the deterministic parser — no model, nothing uploaded — and
 * shown as a preview with every problem found BEFORE anything changes. The
 * import itself is one Document Command: one Undo takes it all back.
 */

const THAI_LETTERS = ['ก', 'ข', 'ค', 'ง', 'จ', 'ฉ']
const SAMPLE = `ตอนที่ 1 ปรนัย
1. ข้อใดเป็นหน่วยของแรง
ก. นิวตัน
ข. จูล
ค. วัตต์
ง. ปาสคาล
เฉลย: ก

2. คำถามข้อต่อไป ก. … ข. … ค. … ง. …`

export function ExamImportDialog({ data, source, onClose, onImport }: {
  data: JsonObject
  source: 'paste' | 'file'
  onClose: () => void
  onImport: (command: DocumentCommand, summary: string) => void
}) {
  const parts = partsOf(data)
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState<string | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [mode, setMode] = useState<ImportMode>('append')
  /** the part the user picked; until then the part the pasted text names, else the last one */
  const [chosenPart, setChosenPart] = useState<number | null>(null)
  const [confirmReplace, setConfirmReplace] = useState(false)
  const [useSuggested, setUseSuggested] = useState(true)
  const deferred = useDeferredValue(text)
  const currentCount = typeof data.choiceCount === 'number' ? data.choiceCount : 4
  const parsed: ParsedExam | null = useMemo(() => (deferred.trim() ? parseExamText(deferred, { choiceCount: currentCount }) : null), [deferred, currentCount])
  const suggested = parsed ? suggestedChoiceCount(parsed, currentCount) : null
  const key = (title: string) => title.replace(/[\s.:：]/g, '').replace(/[๐-๙]/g, (d) => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(d)))
  const named = parsed?.parts[0]?.title ? parts.find((p) => p.title && key(p.title) === key(parsed.parts[0].title)) : undefined
  const part = chosenPart ?? named?.index ?? Math.max(0, parts.length - 1)
  const hasParts = !!parsed && parsed.parts.some((p) => p.title)
  const effectiveMode: ImportMode = parts.length === 0 ? 'new-parts' : mode
  const replacing = effectiveMode === 'replace' ? parts[part]?.items.length ?? 0 : 0
  const errors = parsed?.issues.filter((i) => i.severity === 'error').length ?? 0
  const canImport = !!parsed && parsed.stats.questions > 0 && (effectiveMode !== 'replace' || replacing === 0 || confirmReplace)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl" data-testid="exam-import">
        <DialogHeader>
          <DialogTitle>{source === 'paste' ? 'วางข้อสอบหลายข้อ' : 'นำเข้าไฟล์ข้อสอบ'}</DialogTitle>
          <DialogDescription>
            วางข้อสอบจาก Microsoft Word, ChatGPT, Gemini หรือ เมนเนม ได้ครั้งละหลายสิบข้อ ระบบแยกเลขข้อ คำถาม ตัวเลือก (ก–จ หรือ A–E) เฉลยและคะแนนที่ระบุไว้ บทอ่าน และตอน
            โดยไม่ใช้ AI และไม่ส่งข้อความออกนอกเครื่อง — ไม่มีเฉลยในข้อความ ระบบจะไม่ใส่เฉลยให้
          </DialogDescription>
        </DialogHeader>

        {source === 'file' && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted">
              <FileUp className="size-4" />เลือกไฟล์ (.docx .txt)
              <input type="file" accept=".docx,.txt,.md,text/plain" className="sr-only" data-testid="exam-import-file"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (!file) return
                  setFileError(null)
                  try {
                    setText(await examTextFromFile(file))
                    setFileName(file.name)
                  } catch (err) {
                    setFileError((err as Error).message)
                  }
                }} />
            </label>
            {fileName && <span className="text-xs text-muted-foreground">{fileName} — ข้อความด้านล่างแก้ไขได้ก่อนนำเข้า</span>}
            {fileError && <span className="text-xs text-destructive">{fileError}</span>}
          </div>
        )}
        <textarea aria-label="ข้อความข้อสอบ" value={text} onChange={(e) => setText(e.target.value)} rows={source === 'paste' ? 10 : 6} placeholder={SAMPLE}
          className="w-full resize-y rounded-xl border border-input bg-background p-3 font-mono text-xs leading-relaxed outline-none focus-visible:border-primary" data-testid="exam-import-text" />

        {parsed && (
          <section className="space-y-2" data-testid="exam-import-preview">
            <div className="flex flex-wrap gap-1.5 text-xs" data-testid="exam-import-stats">
              <Stat label="ข้อสอบ" value={parsed.stats.questions} />
              <Stat label="ตอน" value={parsed.stats.parts} />
              <Stat label="บทอ่าน" value={parsed.stats.passages} />
              <Stat label="มีเฉลย" value={`${parsed.stats.withAnswer}/${parsed.stats.questions}`} warn={parsed.stats.withAnswer < parsed.stats.questions} />
              <Stat label="ระบุคะแนน" value={parsed.stats.withScore} />
              {errors > 0 && <Stat label="แยกข้อมูลไม่ได้" value={errors} warn />}
            </div>
            {parsed.issues.length > 0 && (
              <ul className="max-h-36 space-y-0.5 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-testid="exam-import-issues">
                {parsed.issues.map((issue, i) => (
                  <li key={i} className="flex gap-1.5">
                    {issue.severity === 'info' ? <Info className="mt-0.5 size-3 shrink-0" /> : <AlertTriangle className={cn('mt-0.5 size-3 shrink-0', issue.severity === 'error' && 'text-destructive')} />}
                    {issue.message}
                  </li>
                ))}
              </ul>
            )}
            <ol className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border border-border p-2" data-testid="exam-import-items">
              {parsed.parts.map((p, pi) => (
                <li key={pi}>
                  {p.title && <p className="text-xs font-semibold">{p.title}</p>}
                  {p.passages.map((ps) => <p key={String(ps.id)} className="ml-2 text-[11px] text-primary">บทอ่าน: {String(ps.title).slice(0, 60)}</p>)}
                  <ol className="space-y-1">
                    {p.items.map((item, i) => (
                      <li key={i} className="rounded-lg bg-muted/50 px-2 py-1 text-xs">
                        <span className="font-medium">{String(item.text).split('\n')[0].slice(0, 90) || '(ไม่มีโจทย์)'}</span>
                        <span className="ml-1 text-muted-foreground">· {ITEM_KIND_LABELS[item.kind]}{item.passage ? ' · ใช้บทอ่าน' : ''}{typeof item.score === 'number' ? ` · ${item.score} คะแนน` : ''}</span>
                        {Array.isArray(item.choices) && item.choices.length > 0 && (
                          <span className="mt-0.5 block text-muted-foreground">
                            {(item.choices as JsonObject[]).map((c, ci) => (
                              <span key={ci} className={cn('mr-2', item.answer === ci + 1 && 'font-semibold text-emerald-700 dark:text-emerald-400')}>{THAI_LETTERS[ci]}. {String(c.text).slice(0, 28)}</span>
                            ))}
                            {item.answer === undefined && <span className="text-amber-700">· ไม่มีเฉลย</span>}
                          </span>
                        )}
                        {item.kind === 'true-false' && <span className="ml-1 text-muted-foreground">{item.answer === 1 ? '· เฉลย ถูก' : item.answer === 2 ? '· เฉลย ผิด' : '· ไม่มีเฉลย'}</span>}
                      </li>
                    ))}
                  </ol>
                </li>
              ))}
            </ol>

            <div className="space-y-2 rounded-xl border border-border p-3" data-testid="exam-import-target">
              {parts.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <NativeSelect aria-label="วิธีนำเข้า" className="h-8 w-auto text-sm" value={mode} onChange={(e) => { setMode(e.target.value as ImportMode); setConfirmReplace(false) }}>
                    <option value="append">ต่อท้ายข้อสอบเดิมใน</option>
                    <option value="replace">แทนที่ข้อสอบทั้งหมดใน</option>
                    <option value="new-parts">{hasParts ? 'สร้างเป็นตอนใหม่ตามข้อความ' : 'สร้างเป็นตอนใหม่'}</option>
                  </NativeSelect>
                  {mode !== 'new-parts' && (
                    <NativeSelect aria-label="ตอนที่นำเข้า" className="h-8 w-auto text-sm" value={part} onChange={(e) => { setChosenPart(Number(e.target.value)); setConfirmReplace(false) }}>
                      {parts.map((p) => <option key={p.index} value={p.index}>{p.title || `ตอนที่ ${p.index + 1}`} ({p.items.length} ข้อ)</option>)}
                    </NativeSelect>
                  )}
                </div>
              )}
              {effectiveMode === 'replace' && replacing > 0 && (
                <label className="flex items-start gap-2 rounded-lg bg-destructive/10 px-2.5 py-2 text-xs text-destructive">
                  <input type="checkbox" checked={confirmReplace} onChange={(e) => setConfirmReplace(e.target.checked)} className="mt-0.5" data-testid="confirm-replace" />
                  ยืนยันแทนที่ข้อสอบ {replacing} ข้อในตอนนี้ (ย้อนกลับได้ด้วยปุ่มเลิกทำ)
                </label>
              )}
              {suggested && (
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={useSuggested} onChange={(e) => setUseSuggested(e.target.checked)} />
                  ข้อสอบที่วางส่วนใหญ่มี {suggested} ตัวเลือก — เปลี่ยนข้อสอบนี้เป็น {suggested} ตัวเลือก (ปัจจุบัน {currentCount})
                </label>
              )}
              <p className="text-[11px] text-muted-foreground">เลขข้อจัดใหม่อัตโนมัติด้วย Global Numbering Engine · การนำเข้าทั้งชุดเป็นการแก้ไขครั้งเดียว ย้อนกลับได้ด้วยปุ่มเลิกทำ</p>
            </div>
          </section>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>ยกเลิก</Button>
          <Button type="button" disabled={!canImport} data-testid="exam-import-confirm"
            onClick={() => {
              if (!parsed) return
              const command = importCommand(data, parsed, { mode: effectiveMode, part, choiceCount: suggested && useSuggested ? suggested : undefined })
              if (!command) return
              onImport(command, `นำเข้าข้อสอบ ${parsed.stats.questions} ข้อแล้ว${errors ? ` — มี ${errors} ข้อที่ต้องตรวจ` : ''}`)
            }}>
            {source === 'paste' ? <ClipboardPaste /> : <FileUp />}นำเข้า {parsed?.stats.questions ?? 0} ข้อ
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Stat({ label, value, warn }: { label: string; value: number | string; warn?: boolean }) {
  return <span className={cn('rounded-full px-2.5 py-1', warn ? 'bg-amber-100 text-amber-900' : 'bg-muted')}>{label} <b className="tabular-nums">{value}</b></span>
}
