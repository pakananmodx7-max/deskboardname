import { useEffect, useMemo, useState } from 'react'
import { Undo2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { learningErrorMessage } from '@/features/learning/errors'
import { Chips, Pill, type Tone } from '@/features/student-portal-v2/ui'
import { cn } from '@/lib/utils'
import { correctAnswers, type CorrectionOutcome } from '@/services/exam-review-service'
import { formatScore } from '../model'
import { ANSWER_REASONS, BLANK, changedCorrections, markLabel, QUESTION_STATUS_LABEL, VOID_DROP, VOID_FULL, type QuestionRow, type QuestionStatus } from './model'

const STATUS_TONE: Record<QuestionStatus, Tone> = {
  correct: 'secondary', incorrect: 'error', blank: 'muted', multiple: 'warning', partial: 'warning', ambiguous: 'warning', unreadable: 'error', corrected: 'blue', cancelled: 'muted', read: 'primary',
}
type Show = 'all' | 'open' | 'corrected'
const OTHER = '__other__'

/** the row of bubbles of one question, cut from the stored picture (shown, never altered) */
function BubbleCrop({ url, natural, region }: { url: string | null; natural: { w: number; h: number } | null; region: QuestionRow['region'] }) {
  if (!url || !natural || !region) return <span className="text-xs text-muted-foreground">ไม่มีภาพ</span>
  const k = natural.w / 1680 // regions are measured on the 1680 px wide straightened sheet
  const [x, y, w, h] = region.map((v) => v * k)
  const s = 30 / h
  return <span role="img" aria-label="ภาพวงคำตอบของข้อนี้" className="block shrink-0 rounded border border-border bg-white" data-testid="question-crop"
    style={{ width: Math.round(w * s), height: 30, backgroundImage: `url("${url}")`, backgroundRepeat: 'no-repeat', backgroundSize: `${natural.w * s}px ${natural.h * s}px`, backgroundPosition: `${-x * s}px ${-y * s}px` }} />
}

/**
 * Per-question review of one sheet. The teacher's choices are staged here, the server says what the
 * score would become, and only "บันทึกการแก้ไข" stores them — beside the machine's reading, which
 * stays as it was read.
 */
export function QuestionTable({ resultId, rows, letters, image, natural, editable, lockedNote, cancelPolicy, hasKey, focus, onFocus, onSaved }: {
  resultId: string
  rows: QuestionRow[]
  letters: string[]
  image: string | null
  natural: { w: number; h: number } | null
  editable: boolean
  /** why the answers cannot be changed right now */
  lockedNote: string | null
  cancelPolicy: 'full_marks' | 'drop' | null
  hasKey: boolean
  focus: number | null
  onFocus: (q: number | null) => void
  onSaved: () => void
}) {
  const { toast } = useToast()
  const [staged, setStaged] = useState<Record<number, number | null>>({})
  const [show, setShow] = useState<Show>(() => (rows.some((r) => r.open) ? 'open' : 'all'))
  // the server's answer for one exact set of changes; an answer for an older set is never shown
  const [previewed, setPreviewed] = useState<{ key: string; outcome: CorrectionOutcome | null; error: string | null } | null>(null)
  const [preset, setPreset] = useState(ANSWER_REASONS[0])
  const [other, setOther] = useState('')
  const [saving, setSaving] = useState(false)

  const changes = useMemo(() => changedCorrections(staged, rows), [staged, rows])
  const changeCount = Object.keys(changes).length
  const changeKey = JSON.stringify(changes)

  // the server works out what the score would become; nothing is stored by this call
  useEffect(() => {
    if (!changeCount) return
    let gone = false
    const t = setTimeout(() => {
      correctAnswers(resultId, JSON.parse(changeKey) as Record<string, number | null>, null, false)
        .then((p) => { if (!gone) setPreviewed({ key: changeKey, outcome: p, error: null }) })
        .catch((e) => { if (!gone) setPreviewed({ key: changeKey, outcome: null, error: learningErrorMessage(e, 'คำนวณคะแนนตัวอย่างไม่สำเร็จ') }) })
    }, 250)
    return () => { gone = true; clearTimeout(t) }
  }, [resultId, changeKey, changeCount])
  const current = changeCount && previewed?.key === changeKey ? previewed : null
  const preview = current?.outcome ?? null
  const previewError = current?.error ?? null

  const openCount = rows.filter((r) => r.open).length
  const correctedCount = rows.filter((r) => r.corrected !== null).length
  const shown = rows.filter((r) => (show === 'open' ? r.open || r.q in staged : show === 'corrected' ? r.corrected !== null || r.q in staged : true))
  const reason = preset === OTHER ? other.trim() : preset

  const choose = (row: QuestionRow, value: number | null) => {
    setStaged((s) => {
      const next = { ...s }
      const stored = row.corrected
      // back to what is stored: no longer a staged change
      if (value === stored || (value !== null && stored === null && row.read !== null && row.read >= 1 && value === row.read)) delete next[row.q]
      else next[row.q] = value
      return next
    })
    onFocus(row.q)
  }

  const save = async () => {
    if (!changeCount || saving) return
    if (reason.length < 3) { toast('ระบุเหตุผลของการแก้ไข (อย่างน้อย 3 ตัวอักษร)', 'error'); return }
    setSaving(true)
    try {
      const out = await correctAnswers(resultId, changes, reason, true)
      toast(out.newScore !== null ? `บันทึกการแก้ไข ${out.changed.length} ข้อแล้ว คะแนน ${out.previousScore !== null ? formatScore(out.previousScore) : '–'} → ${formatScore(out.newScore)}` : `บันทึกการแก้ไข ${out.changed.length} ข้อแล้ว`, 'success')
      setStaged({}); onSaved()
    } catch (e) {
      toast(learningErrorMessage(e, 'บันทึกการแก้ไขไม่สำเร็จ'), 'error')
    } finally { setSaving(false) }
  }

  return (
    <section className="@container space-y-3" aria-label="ตารางตรวจรายข้อ" data-testid="question-table">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">ตรวจรายข้อ</h3>
        <Chips label="เลือกข้อที่แสดง" value={show} onChange={setShow} options={[{ key: 'open', label: 'ต้องตัดสิน', count: openCount }, { key: 'corrected', label: 'ครูแก้ไข', count: correctedCount }, { key: 'all', label: 'ทุกข้อ', count: rows.length }]} />
      </div>
      {!editable && lockedNote && <p className="rounded-xl border border-border bg-muted/50 p-2.5 text-sm text-muted-foreground" data-testid="question-locked">{lockedNote}</p>}
      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground" data-testid="question-none">{show === 'open' ? 'ไม่มีข้อที่ต้องตัดสินจากภาพ' : show === 'corrected' ? 'ยังไม่มีข้อที่ครูแก้ไข' : 'กระดาษใบนี้ไม่มีคำตอบที่อ่านได้'}</p>
      ) : (
        <ol className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
          <li className="hidden grid-cols-[3rem_minmax(8rem,11rem)_5.5rem_3.5rem_6.5rem_3.5rem_1fr] gap-2 bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground @4xl:grid" aria-hidden>
            <span>ข้อ</span><span>ภาพวงคำตอบ</span><span>เครื่องอ่าน</span><span>เฉลย</span><span>ผล</span><span>มั่นใจ</span><span>คำตอบที่ใช้ตรวจ</span>
          </li>
          {shown.map((row) => {
            const isStaged = row.q in staged
            const value = isStaged ? staged[row.q] : row.corrected
            const inForce = value ?? (row.read !== null && row.read >= 1 ? row.read : null)
            const active = focus === row.q
            const showButtons = editable && (row.open || active || isStaged || row.corrected !== null)
            const status: QuestionStatus = isStaged && value !== null ? 'corrected' : row.status
            return (
              <li key={row.q} data-testid="question-row" data-q={row.q} data-status={row.status} data-open={row.open ? 'yes' : 'no'} data-staged={isStaged ? 'yes' : 'no'}
                className={cn('grid scroll-mb-56 grid-cols-[2.5rem_1fr] items-center gap-x-2 gap-y-1.5 px-3 py-2 text-sm md:scroll-mb-40 @4xl:grid-cols-[3rem_minmax(8rem,11rem)_5.5rem_3.5rem_6.5rem_3.5rem_1fr]', active && 'bg-primary/5', row.open && !isStaged && 'bg-warning/5')}>
                <button type="button" onClick={() => onFocus(active ? null : row.q)} aria-pressed={active} title="แสดงข้อนี้บนภาพ" data-testid="question-focus"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-background font-semibold tabular-nums hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">{row.q}</button>
                <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 @4xl:contents">
                  <BubbleCrop url={image} natural={natural} region={row.region} />
                  <span className="shrink-0" data-testid="question-read"><span className="text-xs text-muted-foreground @4xl:hidden">เครื่องอ่าน </span>{markLabel(row.read, letters)}</span>
                  <span className="shrink-0" data-testid="question-key"><span className="text-xs text-muted-foreground @4xl:hidden">เฉลย </span>{hasKey ? (row.outcome === 'cancelled' ? 'ยกเลิก' : markLabel(row.key, letters)) : '–'}</span>
                  <span className="shrink-0"><Pill tone={STATUS_TONE[status]}>{QUESTION_STATUS_LABEL[status]}</Pill></span>
                  <span className="shrink-0 tabular-nums text-muted-foreground" title="ความมั่นใจของเครื่องในการอ่านข้อนี้" data-testid="question-conf">{row.conf !== null ? `${Math.round(row.conf * 100)}%` : '–'}</span>
                </div>
                <div className="col-span-2 flex flex-wrap items-center gap-1 @4xl:col-span-1">
                  {showButtons ? (
                    <>
                      {letters.map((l, i) => (
                        <button key={l} type="button" onClick={() => choose(row, i + 1)} aria-pressed={inForce === i + 1} data-testid={`answer-${i + 1}`}
                          className={cn('h-10 min-w-10 rounded-lg border px-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50', inForce === i + 1 ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-accent')}>{l}</button>
                      ))}
                      <button type="button" onClick={() => choose(row, BLANK)} aria-pressed={value === BLANK} data-testid="answer-blank"
                        className={cn('h-10 rounded-lg border px-2.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50', value === BLANK ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-accent')}>เว้นว่าง</button>
                      {hasKey && row.outcome !== 'cancelled' && cancelPolicy !== 'drop' && (
                        <button type="button" onClick={() => choose(row, VOID_FULL)} aria-pressed={value === VOID_FULL} title="ยกเลิกข้อนี้เฉพาะกระดาษใบนี้ โดยให้คะแนนเต็มข้อ" data-testid="answer-void-full"
                          className={cn('h-10 rounded-lg border px-2.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50', value === VOID_FULL ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-accent')}>ยกเลิกข้อ: ให้เต็ม</button>
                      )}
                      {hasKey && row.outcome !== 'cancelled' && cancelPolicy !== 'full_marks' && (
                        <button type="button" onClick={() => choose(row, VOID_DROP)} aria-pressed={value === VOID_DROP} title="ยกเลิกข้อนี้เฉพาะกระดาษใบนี้ โดยไม่นับข้อนี้ในคะแนน" data-testid="answer-void-drop"
                          className={cn('h-10 rounded-lg border px-2.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50', value === VOID_DROP ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-accent')}>ยกเลิกข้อ: ไม่นับ</button>
                      )}
                      {(isStaged || row.corrected !== null) && (
                        <button type="button" onClick={() => choose(row, isStaged ? row.corrected : null)} title={isStaged ? 'ยกเลิกสิ่งที่เลือกไว้' : 'กลับไปใช้ผลที่เครื่องอ่าน'} data-testid="answer-undo"
                          className="inline-flex h-10 items-center gap-1 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"><Undo2 className="size-3.5" aria-hidden />{isStaged ? 'ยกเลิก' : 'คืนค่าเครื่อง'}</button>
                      )}
                    </>
                  ) : (
                    <span className="text-sm" data-testid="question-inforce">
                      {row.corrected !== null ? <>ครูแก้เป็น <strong>{markLabel(row.corrected, letters)}</strong></> : <span className="text-muted-foreground">{row.read !== null && row.read >= 1 ? `ใช้ ${markLabel(row.read, letters)} ตามที่เครื่องอ่าน` : row.open ? 'รอครูตัดสิน' : 'ตามที่เครื่องอ่าน'}</span>}
                      {editable && <button type="button" onClick={() => onFocus(row.q)} className="ml-2 text-xs font-medium text-primary underline-offset-2 hover:underline" data-testid="question-edit">แก้ไข</button>}
                    </span>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      )}

      {changeCount > 0 && (
        <div className="sticky bottom-20 z-10 space-y-2 rounded-xl border border-primary/40 bg-card p-2.5 shadow-elevated sm:p-3 md:bottom-3" data-testid="correction-bar">
          <p className="text-sm" data-testid="correction-preview">
            แก้ไข <strong>{changeCount}</strong> ข้อ ·{' '}
            {previewError ? <span className="text-destructive">{previewError}</span>
              : !preview ? <span className="text-muted-foreground">กำลังคำนวณคะแนน…</span>
              : preview.newScore === null ? <span className="text-muted-foreground">ยังไม่มีเฉลยที่ใช้ตรวจ จึงยังไม่มีคะแนน</span>
              : <>คะแนน <span className="tabular-nums" data-testid="score-before">{preview.previousScore !== null ? formatScore(preview.previousScore) : '–'}</span> → <strong className="tabular-nums" data-testid="score-after">{formatScore(preview.newScore)}</strong>{preview.open ? <span className="text-muted-foreground"> · ยังเหลือ {preview.open} ข้อที่ต้องตัดสิน</span> : null}</>}
          </p>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <NativeSelect value={preset} onChange={(e) => setPreset(e.target.value)} aria-label="เหตุผลของการแก้ไข" className="col-span-2 h-10 min-w-0 sm:h-9 sm:flex-1" data-testid="correction-reason">
              {ANSWER_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
              <option value={OTHER}>เหตุผลอื่น (พิมพ์เอง)</option>
            </NativeSelect>
            {preset === OTHER && <Input value={other} onChange={(e) => setOther(e.target.value)} maxLength={300} placeholder="เหตุผล" aria-label="เหตุผลอื่น" className="col-span-2 min-w-0 sm:flex-1" data-testid="correction-reason-other" />}
            <Button variant="outline" className="max-sm:h-10" onClick={() => setStaged({})} disabled={saving} data-testid="correction-cancel">ยกเลิก</Button>
            <Button className="max-sm:h-10" onClick={save} disabled={saving || !!previewError} data-testid="correction-save">{saving ? 'กำลังบันทึก…' : 'บันทึกการแก้ไข'}</Button>
          </div>
          <p className="text-[11px] leading-snug text-muted-foreground sm:text-xs">ผลที่เครื่องอ่านไว้ไม่ถูกแก้ไข ระบบเก็บคำตอบของครูแยกไว้ พร้อมเหตุผล ผู้แก้ และเวลา</p>
        </div>
      )}
    </section>
  )
}
