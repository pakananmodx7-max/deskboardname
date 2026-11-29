import { AlertTriangle, ClipboardPaste, FileUp } from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

import type { DocumentCommand, JsonObject } from '../core/index.ts'
import { examTextFromFile } from '../exam/import-file.ts'
import { headerConflicts, lessonImportCommand, type LessonImportMode } from '../lesson/import.ts'
import { parseLessonText } from '../lesson/parse.ts'

/**
 * "วางแผนการสอน" / "นำเข้าไฟล์แผน" (Phase 5C). The whole plan pasted at once,
 * split into its sections by the deterministic parser (no model, nothing
 * uploaded) and shown section by section — with everything that could not
 * be read — BEFORE anything changes. One Document Command: one Undo.
 */

const SAMPLE = `แผนการจัดการเรียนรู้ที่ 1
รายวิชา … รหัสวิชา …   ชั้น …
เรื่อง …   เวลา 50 นาที
1. มาตรฐานการเรียนรู้และตัวชี้วัด
2. สาระสำคัญ
…
7. กระบวนการจัดการเรียนรู้ (PBL)
ขั้นนำเข้าสู่บทเรียน
1. …
ขั้นที่ 1 …`

export function LessonImportDialog({ data, source, onClose, onImport }: {
  data: JsonObject
  source: 'paste' | 'file'
  onClose: () => void
  onImport: (command: DocumentCommand, summary: string) => void
}) {
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState<string | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [mode, setMode] = useState<LessonImportMode>('fill-empty')
  const [confirmReplace, setConfirmReplace] = useState(false)
  const deferred = useDeferredValue(text)
  const parsed = useMemo(() => (deferred.trim() ? parseLessonText(deferred) : null), [deferred])
  const result = useMemo(() => (parsed ? lessonImportCommand(data, parsed, mode) : null), [data, parsed, mode])
  const conflicts = parsed ? headerConflicts(data, parsed) : []
  const canImport = !!result?.command && (mode !== 'replace' || confirmReplace)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl" data-testid="lesson-import">
        <DialogHeader>
          <DialogTitle>{source === 'paste' ? 'วางแผนการสอน' : 'นำเข้าไฟล์แผนการสอน'}</DialogTitle>
          <DialogDescription>
            วางแผนทั้งฉบับจาก Word, PDF, ChatGPT, Gemini หรือ Hermes ระบบแยกหัวแผน มาตรฐาน ตัวชี้วัด สาระสำคัญ จุดประสงค์ K P A คุณลักษณะ สมรรถนะ หลักสูตรท้องถิ่น
            ขั้นการสอนและกิจกรรม สื่อ การวัดผล แบบประเมิน และใบงาน ตามหัวข้อที่พบ — โดยไม่ใช้ AI ไม่ส่งข้อความออกนอกเครื่อง และไม่สร้างรหัสตัวชี้วัดให้
          </DialogDescription>
        </DialogHeader>

        {source === 'file' && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted">
              <FileUp className="size-4" />เลือกไฟล์ (.docx .txt .md)
              <input type="file" accept=".docx,.txt,.md,text/plain" className="sr-only" data-testid="lesson-import-file"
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
            {fileName && <span className="text-xs text-muted-foreground">{fileName} — แก้ข้อความด้านล่างได้ก่อนนำเข้า</span>}
            {fileError && <span className="text-xs text-destructive">{fileError}</span>}
          </div>
        )}
        <textarea aria-label="ข้อความแผนการสอน" value={text} onChange={(e) => setText(e.target.value)} rows={source === 'paste' ? 10 : 6} placeholder={SAMPLE}
          className="w-full resize-y rounded-xl border border-input bg-background p-3 font-mono text-xs leading-relaxed outline-none focus-visible:border-primary" data-testid="lesson-import-text" />

        {parsed && (
          <section className="space-y-2" data-testid="lesson-import-preview">
            <ul className="flex flex-wrap gap-1.5 text-xs" data-testid="lesson-import-sections">
              {parsed.sections.map((s) => (
                <li key={s.key} className={cn('rounded-full px-2.5 py-1', s.count ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200' : 'bg-amber-100 text-amber-900')}>
                  {s.label} <b className="tabular-nums">{s.count}</b>
                </li>
              ))}
              {parsed.sections.length === 0 && <li className="text-muted-foreground">ยังไม่พบหัวข้อของแผนการสอนในข้อความ</li>}
            </ul>
            {parsed.phases.length > 0 && (
              <ol className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-border p-2 text-xs" data-testid="lesson-import-phases">
                {parsed.phases.map((p, i) => (
                  <li key={i}>
                    <b>{p.numbered ? `ขั้นที่ ${parsed.phases.slice(0, i + 1).filter((x) => x.numbered).length} ` : ''}{p.name}</b>
                    {p.activity && <span className="ml-1 text-primary">{p.activity}</span>}
                    <span className="ml-1 text-muted-foreground">· {p.steps.length} กิจกรรม{p.steps.some((s) => s.note) ? ' · มีตัวอย่างคำตอบ' : ''}</span>
                  </li>
                ))}
              </ol>
            )}
            {(parsed.issues.length > 0 || parsed.unread.length > 0) && (
              <ul className="max-h-36 space-y-0.5 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-testid="lesson-import-issues">
                {parsed.issues.map((issue, i) => <li key={i} className="flex gap-1.5"><AlertTriangle className="mt-0.5 size-3 shrink-0" />{issue}</li>)}
                {parsed.unread.length > 0 && <li className="flex gap-1.5"><AlertTriangle className="mt-0.5 size-3 shrink-0" />{parsed.unread.length} บรรทัดก่อนหัวข้อแรกไม่ได้นำเข้า: {parsed.unread.slice(0, 2).join(' · ').slice(0, 120)}</li>}
              </ul>
            )}
            <div className="space-y-2 rounded-xl border border-border p-3 text-sm" data-testid="lesson-import-mode">
              <div role="radiogroup" aria-label="วิธีนำเข้า" className="flex flex-wrap gap-3">
                {([['fill-empty', 'เติมเฉพาะส่วนที่ยังว่าง'], ['replace', 'แทนที่ส่วนที่พบในข้อความ']] as const).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-1.5">
                    <input type="radio" name="lesson-import-mode" checked={mode === key} onChange={() => { setMode(key); setConfirmReplace(false) }} />{label}
                  </label>
                ))}
              </div>
              {result && (
                <p className="text-xs text-muted-foreground" data-testid="lesson-import-summary">
                  จะนำเข้า: {result.applied.join(', ') || '—'}{result.kept.length ? ` · คงของเดิม: ${result.kept.join(', ')}` : ''}
                </p>
              )}
              {mode === 'replace' && (
                <label className="flex items-start gap-2 rounded-lg bg-destructive/10 px-2.5 py-2 text-xs text-destructive">
                  <input type="checkbox" checked={confirmReplace} onChange={(e) => setConfirmReplace(e.target.checked)} className="mt-0.5" data-testid="lesson-confirm-replace" />
                  ยืนยันแทนที่ส่วนที่พบในข้อความ{conflicts.length ? ` (รวมหัวแผนที่ต่างจากเดิม: ${conflicts.length} ช่อง)` : ''} — ย้อนกลับได้ด้วยปุ่มเลิกทำ
                </label>
              )}
              <p className="text-[11px] text-muted-foreground">การนำเข้าทั้งหมดเป็นการแก้ไขครั้งเดียว ย้อนกลับได้ด้วยปุ่มเลิกทำ และอยู่ในประวัติการแก้ไข</p>
            </div>
          </section>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>ยกเลิก</Button>
          <Button type="button" disabled={!canImport} data-testid="lesson-import-confirm"
            onClick={() => result?.command && onImport(result.command, `นำเข้าแผนการสอนแล้ว: ${result.applied.length} ส่วน${parsed?.issues.length ? ` — มี ${parsed.issues.length} รายการที่ควรตรวจ` : ''}`)}>
            {source === 'paste' ? <ClipboardPaste /> : <FileUp />}นำเข้า
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
