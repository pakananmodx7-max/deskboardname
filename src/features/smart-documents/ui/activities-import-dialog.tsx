import { AlertTriangle, ClipboardPaste, Sparkles } from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

import type { DocumentCommand, JsonObject } from '../core/index.ts'
import { activitiesImportCommand, type ActivitiesImportMode } from '../lesson/import.ts'
import { phasesOf } from '../lesson/model.ts'
import { parseLessonText } from '../lesson/parse.ts'

/**
 * "วางเนื้อหากิจกรรมทั้งหมด" (Phase 5C.1) — straight from the activities of
 * the plan, without importing a whole plan. The text goes through the SAME
 * deterministic parser as the plan import (`parseLessonText`, activities
 * only): stages, "ขั้นสอน" and its numbered stages, activity titles, the
 * activities with all their lines, think questions, example answers, media,
 * times. Nothing is shortened or reworded; what could not be placed is
 * listed. One Document Command — one Undo.
 */

const SAMPLE = `ขั้นนำเข้าสู่บทเรียน (10 นาที)
1. ครูนำภาพมาให้นักเรียนสังเกต
คำถามกระตุ้นคิด: ภาพนี้บอกอะไรเกี่ยวกับอดีต
ตัวอย่างคำตอบ: …
ขั้นสอน
ขั้นที่ ๑ …
กิจกรรม “…”
1. …
สื่อ: ใบงานที่ 1
ขั้นสรุป
1. …`

export function ActivitiesImportDialog({ data, onClose, onImport, onHermes }: {
  data: JsonObject
  onClose: () => void
  onImport: (command: DocumentCommand, summary: string) => void
  onHermes: (text: string) => void
}) {
  const [text, setText] = useState('')
  const existing = phasesOf(data).reduce((n, p) => n + p.steps.length, 0)
  const [mode, setMode] = useState<ActivitiesImportMode>(existing ? 'append' : 'replace')
  const [confirm, setConfirm] = useState(false)
  const deferred = useDeferredValue(text)
  const parsed = useMemo(() => (deferred.trim() ? parseLessonText(deferred, { only: 'activities' }) : null), [deferred])
  const command = useMemo(() => (parsed ? activitiesImportCommand(data, parsed, mode) : null), [data, parsed, mode])
  const steps = parsed?.phases.reduce((n, p) => n + p.steps.length, 0) ?? 0
  const needsConfirm = mode === 'replace' && existing > 0
  let stage = 0

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl" data-testid="activities-import">
        <DialogHeader>
          <DialogTitle>วางเนื้อหากิจกรรมทั้งหมด</DialogTitle>
          <DialogDescription>
            วางกิจกรรมจาก Word, ChatGPT, Gemini หรือแผนเดิมได้ทั้งหมดในครั้งเดียว ระบบแยกขั้นนำ ขั้นสอน ขั้นย่อย ชื่อกิจกรรม รายละเอียด คำถามกระตุ้นคิด ตัวอย่างคำตอบ
            สื่อ ระยะเวลา และขั้นสรุปให้เอง — ข้อความเหมือนต้นฉบับทุกบรรทัด ไม่ใช้ AI และไม่ส่งข้อความออกนอกเครื่อง
          </DialogDescription>
        </DialogHeader>
        <textarea aria-label="เนื้อหากิจกรรม" value={text} onChange={(e) => setText(e.target.value)} rows={9} placeholder={SAMPLE} autoFocus
          className="w-full resize-y rounded-xl border border-input bg-background p-3 font-mono text-xs leading-relaxed outline-none focus-visible:border-primary" data-testid="activities-import-text" />

        {parsed && (
          <section className="space-y-2" data-testid="activities-import-preview">
            <p className="text-xs" data-testid="activities-import-stats"><b>{parsed.phases.length}</b> ขั้น · <b>{steps}</b> กิจกรรม{parsed.model ? ` · รูปแบบ: ${parsed.modelName ?? parsed.model}` : ''}</p>
            <ol className="max-h-72 space-y-1.5 overflow-y-auto rounded-xl border border-border p-2 text-xs" data-testid="activities-import-phases">
              {parsed.phases.map((p, i) => (
                <li key={i}>
                  <p className="font-semibold">{p.numbered ? `ขั้นที่ ${++stage} ` : ''}{p.name}{p.minutes ? ` (${p.minutes} นาที)` : ''}{p.activity && <span className="ml-1 font-normal text-primary">{p.activity}</span>}</p>
                  <ol className="ml-3 space-y-0.5">
                    {p.steps.map((s, k) => (
                      <li key={k} className="rounded bg-muted/50 px-1.5 py-0.5">
                        {k + 1}. {s.text.split('\n')[0].slice(0, 100) || '(ไม่มีข้อความกิจกรรม)'}{s.text.includes('\n') ? ` (+${s.text.split('\n').length - 1} บรรทัด)` : ''}
                        {(s.question || s.note || s.media) && <span className="ml-1 text-muted-foreground">· {[s.question && 'คำถาม', s.note && 'ตัวอย่างคำตอบ', s.media && 'สื่อ'].filter(Boolean).join(' · ')}</span>}
                      </li>
                    ))}
                  </ol>
                </li>
              ))}
            </ol>
            {parsed.issues.length > 0 && (
              <ul className="space-y-0.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-testid="activities-import-issues">
                {parsed.issues.map((issue, i) => <li key={i} className="flex gap-1.5"><AlertTriangle className="mt-0.5 size-3 shrink-0" />{issue}</li>)}
              </ul>
            )}
            <div className="space-y-2 rounded-xl border border-border p-3 text-sm">
              <div role="radiogroup" aria-label="วิธีนำเข้ากิจกรรม" className="flex flex-wrap gap-3">
                <label className="flex items-center gap-1.5"><input type="radio" name="activities-mode" checked={mode === 'append'} onChange={() => { setMode('append'); setConfirm(false) }} />เพิ่มต่อจากกิจกรรมเดิม (ขั้นชื่อเดียวกันรวมกัน)</label>
                <label className="flex items-center gap-1.5"><input type="radio" name="activities-mode" checked={mode === 'replace'} onChange={() => setMode('replace')} />แทนที่ทั้งหมด</label>
              </div>
              {needsConfirm && (
                <label className="flex items-start gap-2 rounded-lg bg-destructive/10 px-2.5 py-2 text-xs text-destructive">
                  <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-0.5" data-testid="activities-confirm-replace" />
                  ยืนยันแทนที่ขั้นการสอนและกิจกรรมเดิม {existing} รายการ (ย้อนกลับได้ด้วยปุ่มเลิกทำ)
                </label>
              )}
            </div>
          </section>
        )}

        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="ghost" size="sm" disabled={!text.trim()} onClick={() => onHermes(text)} data-testid="activities-hermes" title="ใช้ได้ใน Phase 6">
            <Sparkles />ให้ Hermes ช่วยแยกและจัดโครงสร้าง <span className="text-[10px] text-muted-foreground">(Phase 6)</span>
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>ยกเลิก</Button>
            <Button type="button" disabled={!command || (needsConfirm && !confirm)} data-testid="activities-import-confirm"
              onClick={() => command && onImport(command, `นำเข้า ${parsed!.phases.length} ขั้น ${steps} กิจกรรมแล้ว${parsed!.issues.length ? ` — มี ${parsed!.issues.length} รายการที่ควรตรวจ` : ''}`)}>
              <ClipboardPaste />นำเข้า {steps} กิจกรรม
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
