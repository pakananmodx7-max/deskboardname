import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Camera, CheckCircle2, ClipboardCheck, Copy, FileWarning, Loader2, QrCode, RotateCcw, SearchCheck, SkipForward, Undo2, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { cn } from '@/lib/utils'
import { formatScore } from '@/features/exam-studio/model'
import { buildGeometry } from '@/features/exam-studio/omr/geometry'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { learningErrorMessage } from '@/features/learning/errors'
import { correctAnswers, downloadScanImage, getReviewDetail, listReviewResults, type ReviewDetail } from '@/services/exam-review-service'
import { BLANK, lettersFor, markLabel, questionRows, type QuestionRow, type ReviewRow } from './model'
import {
  batchSummary, countsOf, nextOpen, OTHER_REASON, positionInSheet, QUICK_REASONS, quickQueue, stopKey, stopsOf, uncertainQuestions, UNDO_REASON, whyUncertain,
  type BatchSummary, type Stop,
} from './quick-model'

/** the scan results a pass covers: some batches of an exam, or every batch (null) */
export interface QuickScope { examId: string; batchIds: string[] | null }

async function rowsOf(scope: QuickScope): Promise<ReviewRow[]> {
  const rows = await listReviewResults({ examId: scope.examId, batchId: scope.batchIds?.length === 1 ? scope.batchIds[0] : undefined })
  return scope.batchIds ? rows.filter((r) => scope.batchIds!.includes(r.batchId)) : rows
}

const FRAME = buildGeometry({ questionCount: 10, choiceCount: 4, choiceStyle: 'thai', setLabels: [], columns: 'auto' })
function sheetSizeOf(d: ReviewDetail | undefined): { width: number; height: number } {
  try { const g = d?.template ? (JSON.parse(d.template.geometry) as { sheet?: { width: number; height: number } }) : null; if (g?.sheet?.width) return g.sheet } catch { /* fall back */ }
  return FRAME.sheet
}
const questionRowsOf = (d: ReviewDetail) => questionRows(d.raw.questions, d.answers, d.corrected, d.marked)
const geoOffOf = (d: ReviewDetail) => new Set(d.raw.questions.filter((q) => q.geo?.off).map((q) => q.q))

// ---------------------------------------------------------------------------------------------
// After a batch is read: what came out, and the choice to review now or later
// ---------------------------------------------------------------------------------------------


export function BatchDonePrompt({ scope, onStart, onLater, onAllRead }: { scope: QuickScope | null; onStart: () => void; onLater: () => void; onAllRead?: (sheets: number) => void }) {
  const [rows, setRows] = useState<ReviewRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [shown, setShown] = useState<QuickScope | null>(null)
  if (scope !== shown) { setShown(scope); setRows(null); setError(null) }
  useEffect(() => {
    if (!scope) return
    let gone = false
    rowsOf(scope).then((r) => { if (!gone) setRows(r) }).catch((e) => { if (!gone) setError(learningErrorMessage(e, 'โหลดผลสแกนไม่สำเร็จ')) })
    return () => { gone = true }
  }, [scope])
  const c = rows ? countsOf(rows) : null
  // nothing for the teacher to look at: no window in the way, only a short note
  // (a batch where nothing was stored, e.g. every upload failed, has nothing to summarise either)
  const allRead = !!c && c.auto_read === rows!.length
  useEffect(() => { if (scope && allRead) { if (rows!.length > 0) onAllRead?.(rows!.length); onLater() } }, [scope, allRead, rows, onAllRead, onLater])
  return (
    <Dialog open={!!scope && (!!error || (!!c && !allRead))} onOpenChange={(o) => { if (!o) onLater() }}>
      <DialogContent data-testid="quick-prompt">
        <DialogHeader>
          <DialogTitle>อ่านกระดาษชุดนี้เสร็จแล้ว</DialogTitle>
          <DialogDescription>ระบบอ่านทุกแผ่นก่อน แล้วจึงให้คุณครูตรวจเฉพาะข้อที่ไม่มั่นใจ ผลยังเป็นผลเบื้องต้น ยังไม่ยืนยัน ไม่บันทึกลงสมุดคะแนน และนักเรียนมองไม่เห็น</DialogDescription>
        </DialogHeader>
        {error ? <Notice tone="danger" alert>{error}</Notice> : !c ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />กำลังสรุปผล…</p> : (
          <ul className="grid grid-cols-2 gap-2 text-sm" data-testid="quick-prompt-counts">
            <Count label="ทั้งหมด" value={rows!.length} testId="quick-prompt-total" />
            <Count label="อ่านอัตโนมัติสำเร็จ" value={c.auto_read} tone="success" testId="quick-prompt-auto" />
            <Count label={`ต้องตรวจ (${c.questions} ข้อ)`} value={c.answer_uncertain} tone="warning" testId="quick-prompt-uncertain" />
            <Count label="ต้องถ่ายใหม่" value={c.geometry_failed} tone="error" testId="quick-prompt-retake" />
            <Count label="QR ไม่ผ่าน" value={c.qr_unresolved} tone="warning" testId="quick-prompt-qr" />
            <Count label="กระดาษซ้ำ" value={c.duplicate_scan} tone="warning" testId="quick-prompt-duplicate" />
            <Count label="อ่านไม่ได้" value={c.unreadable} tone="error" testId="quick-prompt-unreadable" />
            {c.other > 0 && <Count label="ปัญหาอื่น" value={c.other} tone="warning" testId="quick-prompt-other" />}
          </ul>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onLater} data-testid="quick-later">ตรวจภายหลัง</Button>
          <Button onClick={onStart} disabled={!c} data-testid="quick-start">{c && c.answer_uncertain === 0 ? 'ดูสรุปชุดนี้' : 'เริ่มตรวจทันที'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Count({ label, value, tone, testId }: { label: string; value: number; tone?: 'success' | 'warning' | 'error'; testId?: string }) {
  return (
    <li className={cn('rounded-lg border border-border bg-card px-3 py-2', value > 0 && tone === 'success' && 'border-success/40', value > 0 && tone === 'warning' && 'border-warning/50 bg-warning/5', value > 0 && tone === 'error' && 'border-destructive/40 bg-destructive/5')} data-testid={testId}>
      <span className="block text-xs text-muted-foreground">{label}</span>
      <span className="text-lg font-semibold tabular-nums" data-testid={testId ? `${testId}-value` : undefined}>{value}</span>
    </li>
  )
}

// ---------------------------------------------------------------------------------------------
// The bubble crop: the stored picture as it is, and a contrast-stretched copy for looking only
// ---------------------------------------------------------------------------------------------

function BubbleCrop({ src, region, sheetWidthMm, enhanced, testId }: { src: string | null; region: [number, number, number, number]; sheetWidthMm: number; enhanced: boolean; testId: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [x, y, w, h] = region
  useEffect(() => {
    const canvas = ref.current
    if (!src || !canvas) return
    let gone = false
    const img = new Image()
    img.onload = () => {
      if (gone) return
      const k = img.naturalWidth / (sheetWidthMm * 8) // stored pictures are 8 px per mm unless made smaller
      const padX = 3 * 8; const padY = 2 * 8
      const sx = Math.max(0, (x - padX) * k); const sy = Math.max(0, (y - padY) * k)
      const sw = Math.min(img.naturalWidth - sx, (w + 2 * padX) * k); const sh = Math.min(img.naturalHeight - sy, (h + 2 * padY) * k)
      if (sw <= 0 || sh <= 0) return
      const scale = Math.min(6, 720 / sw)
      canvas.width = Math.round(sw * scale); canvas.height = Math.round(sh * scale)
      const ctx = canvas.getContext('2d', { willReadFrequently: enhanced })!
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
      if (enhanced) {
        // display only: grey, then stretch the 2nd–98th percentile to full range so faint marks stand out
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const px = data.data; const hist = new Uint32Array(256); const n = px.length / 4
        for (let i = 0; i < px.length; i += 4) { const g = Math.round(px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114); px[i] = g; hist[g]++ }
        let lo = 0; let hi = 255; let acc = 0
        for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n * 0.02) { lo = v; break } }
        acc = 0
        for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= n * 0.02) { hi = v; break } }
        const span = Math.max(1, hi - lo)
        for (let i = 0; i < px.length; i += 4) { const g = Math.max(0, Math.min(255, ((px[i] - lo) * 255) / span)); px[i] = px[i + 1] = px[i + 2] = g }
        ctx.putImageData(data, 0, 0)
      }
    }
    img.src = src
    return () => { gone = true }
  }, [src, x, y, w, h, sheetWidthMm, enhanced])
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 text-xs font-medium text-muted-foreground">{enhanced ? 'ภาพขยาย ปรับความต่างสี (เพื่อดูเท่านั้น)' : 'ภาพต้นฉบับ'}</figcaption>
      {src ? <canvas ref={ref} className="block w-full rounded-md border border-border bg-white" data-testid={testId} aria-label={enhanced ? 'ภาพขยายของวงคำตอบ' : 'ภาพต้นฉบับของวงคำตอบ'} role="img" />
        : <div className="flex h-16 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground"><Loader2 className="mr-1 size-3.5 animate-spin" />กำลังโหลดภาพ</div>}
    </figure>
  )
}

// ---------------------------------------------------------------------------------------------
// The overlay
// ---------------------------------------------------------------------------------------------

interface UndoEntry { sheet: number; q: number; resultId: string; previous: number | null; value: number }
type Phase = 'loading' | 'review' | 'summary'

/**
 * Quick Review: a full-screen layer inside the scan page (the route does not change). It walks the
 * sheets whose QR and geometry passed but some questions were not decided, one question at a time.
 * Every answer is the teacher's explicit choice, saved through `correct_exam_scan_answers` — the
 * server checks it, keeps the machine's reading and the picture untouched, recomputes the score
 * and logs who, when and why. Nothing is confirmed, saved to the gradebook, published or notified.
 */
export function QuickReviewOverlay({ scope, title, onClose, onRetake }: { scope: QuickScope; title: string; onClose: (changed: boolean) => void; onRetake: () => void }) {
  const [phase, setPhase] = useState<Phase>('loading')
  const [fatal, setFatal] = useState<string | null>(null)
  const [queue, setQueue] = useState<ReviewRow[]>([])
  const [details, setDetails] = useState<Record<string, ReviewDetail>>({})
  const [sheetQs, setSheetQs] = useState<(number[] | null)[]>([])
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  // where the teacher asked to go; a sheet still loading stands in as { q: -1 } until its questions are known
  const [target, setAt] = useState<Stop | null>(null)
  const [choice, setChoice] = useState<number | null>(null)
  const [reason, setReason] = useState<string>('')
  const [otherText, setOtherText] = useState('')
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const [undo, setUndo] = useState<UndoEntry[]>([])
  const [changed, setChanged] = useState(false)
  const [summary, setSummary] = useState<{ s: BatchSummary; rows: ReviewRow[] } | null>(null)
  const [images, setImages] = useState<Record<string, string>>({})
  const blobUrls = useRef<string[]>([])
  const loadingSheets = useRef(new Set<string>())

  // ---- loading -------------------------------------------------------------------------------
  const loadSummary = useCallback(async (snapshot: ReviewRow[]) => {
    try {
      const rows = await rowsOf(scope)
      setSummary({ s: batchSummary(rows, new Set(snapshot.map((r) => r.id))), rows })
    } catch (e) { setFatal(learningErrorMessage(e, 'โหลดสรุปผลไม่สำเร็จ')) }
  }, [scope])

  useEffect(() => {
    let gone = false
    rowsOf(scope).then((rows) => {
      if (gone) return
      const q = quickQueue(rows)
      setQueue(q); setSheetQs(q.map(() => null))
      if (q.length === 0) { setPhase('summary'); void loadSummary(q) } else { setAt({ sheet: 0, q: -1 }); setPhase('review') }
    }).catch((e) => { if (!gone) setFatal(learningErrorMessage(e, 'โหลดผลสแกนไม่สำเร็จ')) })
    return () => { gone = true }
  }, [scope, loadSummary])

  useEffect(() => () => { for (const u of blobUrls.current) URL.revokeObjectURL(u) }, [])
  useEffect(() => { const b = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = b } }, [])


  const stops = useMemo(() => stopsOf(sheetQs), [sheetQs])
  // a question is decided when the server no longer holds it open (saved here, or in another tab)
  const decided = useMemo(() => {
    const out = new Set<string>()
    sheetQs.forEach((qs, i) => {
      const d = queue[i] ? details[queue[i].id] : undefined
      if (!qs || !d) return
      const rows = questionRowsOf(d)
      for (const q of qs) { const row = rows.find((x) => x.q === q); if (row && !row.open) out.add(stopKey({ sheet: i, q })) }
    })
    return out
  }, [sheetQs, details, queue])

  // the stop shown: the target, or — for a sheet just loaded — its first open question; 'end' when nothing is left
  const resolved = useMemo<Stop | null | 'end'>(() => {
    if (!target) return null
    if (target.q !== -1 || sheetQs[target.sheet] === null || sheetQs[target.sheet] === undefined) return target
    const here = stops.find((s) => s.sheet === target.sheet && !decided.has(stopKey(s)) && !skipped.has(stopKey(s)))
    return here ?? nextOpen(stops, stops.filter((s) => s.sheet < target.sheet).at(-1) ?? null, decided, skipped) ?? 'end'
  }, [target, sheetQs, stops, decided, skipped])
  const at = resolved === 'end' ? null : resolved
  const showSummary = phase === 'summary' || (phase === 'review' && resolved === 'end')

  // load the current sheet, and the next one so it is ready before it is needed
  useEffect(() => {
    if (phase !== 'review' || !at) return
    for (const i of [at.sheet, at.sheet + 1]) {
      const r = queue[i]
      if (!r || details[r.id] || loadingSheets.current.has(r.id)) continue
      loadingSheets.current.add(r.id)
      getReviewDetail(r.id).then((d) => {
        if (!d) throw new Error('ไม่พบผลสแกนนี้แล้ว')
        setDetails((m) => ({ ...m, [r.id]: d }))
        setSheetQs((qs) => (qs[i] !== null ? qs : qs.map((v, j) => (j === i ? uncertainQuestions(questionRowsOf(d), geoOffOf(d)) : v))))
        if (d.row.imagePath) downloadScanImage(d.row.imagePath).then((blob) => { const u = URL.createObjectURL(blob); blobUrls.current.push(u); setImages((m) => ({ ...m, [r.id]: u })) }).catch(() => undefined)
      }).catch((e) => setError(learningErrorMessage(e, 'โหลดกระดาษใบนี้ไม่สำเร็จ'))).finally(() => loadingSheets.current.delete(r.id))
    }
  }, [phase, at, queue, details])
  const ending = phase === 'review' && resolved === 'end' && !summary
  useEffect(() => {
    if (!ending) return
    let gone = false
    rowsOf(scope).then((rows) => { if (!gone) setSummary({ s: batchSummary(rows, new Set(queue.map((r) => r.id))), rows }) }).catch((e) => { if (!gone) setFatal(learningErrorMessage(e, 'โหลดสรุปผลไม่สำเร็จ')) })
    return () => { gone = true }
  }, [ending, scope, queue])

  const go = useCallback((s: Stop | null) => {
    setChoice(null); setError(null)
    if (s) { setAt(s); return }
    setAt(null); setPhase('summary'); void loadSummary(queue)
  }, [loadSummary, queue])

  // ---- the current question ------------------------------------------------------------------
  const sheet = at ? queue[at.sheet] : undefined
  const detail = sheet ? details[sheet.id] : undefined
  const qrows = useMemo(() => (detail ? questionRowsOf(detail) : []), [detail])
  const current: QuestionRow | undefined = at && at.q >= 0 ? qrows.find((r) => r.q === at.q) : undefined
  const letters = useMemo(() => (detail?.template ? lettersFor(detail.template.choiceStyle, detail.template.choiceCount) : ['ก', 'ข', 'ค', 'ง']), [detail])
  const size = sheetSizeOf(detail)
  const reasonText = reason === OTHER_REASON ? otherText.trim() : reason
  const isDecided = at ? decided.has(stopKey(at)) : false

  const save = useCallback(async () => {
    if (!at || at.q < 0 || !sheet || choice === null || busy.current) return
    if (reasonText.length < 3) { setError('เลือกเหตุผลของการตัดสินก่อนบันทึก'); return }
    busy.current = true; setSaving(true); setError(null)
    const before = current?.corrected ?? null
    const here = at
    try {
      const out = await correctAnswers(sheet.id, { [String(here.q)]: choice }, reasonText, true)
      const fresh = await getReviewDetail(sheet.id)
      if (!fresh) throw new Error('ไม่พบผลสแกนนี้แล้ว')
      setDetails((m) => ({ ...m, [sheet.id]: fresh }))
      const now = questionRowsOf(fresh).find((r) => r.q === here.q)
      if (now?.open) throw new Error('บันทึกแล้วแต่ข้อนี้ยังรอตัดสิน กรุณาลองอีกครั้ง')
      setChanged(true)
      if (out.applied) setUndo((u) => [...u, { sheet: here.sheet, q: here.q, resultId: sheet.id, previous: before, value: choice }])
      setFlash(`บันทึกข้อ ${here.q}: ${markLabel(choice, letters)}${out.newScore !== null ? ` · คะแนน ${out.previousScore !== null ? formatScore(out.previousScore) : '–'} → ${formatScore(out.newScore)}` : ''}`)
      const done = new Set(decided).add(stopKey(here))
      go(nextOpen(stops, here, done, skipped))
    } catch (e) {
      // the choice stays selected; nothing moves on until the save goes through
      setError(learningErrorMessage(e, 'บันทึกไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'))
    } finally { busy.current = false; setSaving(false) }
  }, [at, sheet, choice, reasonText, current, letters, decided, stops, skipped, go])

  const undoLast = useCallback(async () => {
    const last = undo.at(-1)
    if (!last || busy.current) return
    busy.current = true; setSaving(true); setError(null)
    try {
      await correctAnswers(last.resultId, { [String(last.q)]: last.previous }, UNDO_REASON, true)
      const fresh = await getReviewDetail(last.resultId)
      if (fresh) setDetails((m) => ({ ...m, [last.resultId]: fresh }))
      setUndo((u) => u.slice(0, -1)); setChanged(true)
      setFlash(`ยกเลิกการแก้ไขข้อ ${last.q} แล้ว`)
      setPhase('review'); setSummary(null); setChoice(null); setAt({ sheet: last.sheet, q: last.q })
    } catch (e) {
      setError(learningErrorMessage(e, 'ยกเลิกการแก้ไขไม่สำเร็จ ลองใหม่'))
    } finally { busy.current = false; setSaving(false) }
  }, [undo])

  const skip = useCallback(() => {
    if (!at || busy.current) return
    const next = new Set(skipped).add(stopKey(at))
    setSkipped(next)
    go(nextOpen(stops, at, decided, next))
  }, [at, skipped, stops, decided, go])

  const step = useCallback((dir: 1 | -1) => {
    if (!at || busy.current) return
    const i = stops.findIndex((s) => stopKey(s) === stopKey(at))
    const s = stops[i + dir]
    if (s) { setChoice(null); setError(null); setAt(s) }
  }, [at, stops])

  const returnToSkipped = useCallback(() => {
    const s = nextOpen(stops, null, decided, skipped, true)
    if (!s) return
    setSkipped(new Set()); setSummary(null); setPhase('review'); setChoice(null); setAt(s)
  }, [stops, decided, skipped])

  // ---- keyboard (desktop): never while typing --------------------------------------------------
  useEffect(() => {
    if (phase !== 'review') return
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      const k = e.key
      if (/^[1-9]$/.test(k) && Number(k) <= letters.length && !isDecided) { e.preventDefault(); setChoice(Number(k)); setError(null) }
      else if (k === '0' && !isDecided) { e.preventDefault(); setChoice(BLANK); setError(null) }
      else if (k === 'Enter') { e.preventDefault(); void save() }
      else if (k === 'n' || k === 'N') { e.preventDefault(); step(1) }
      else if (k === 'u' || k === 'U') { e.preventDefault(); void undoLast() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [phase, letters.length, isDecided, save, step, undoLast])

  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 2600); return () => clearTimeout(t) }, [flash])

  // ---- progress --------------------------------------------------------------------------------
  const totalQuestions = queue.reduce((n, r, i) => n + (sheetQs[i]?.length ?? r.openCount), 0)
  const decidedCount = decided.size
  const skippedOpen = [...skipped].filter((k) => !decided.has(k)).length
  const pos = at && at.q >= 0 ? positionInSheet(stops, at) : null

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background text-foreground" role="dialog" aria-modal="true" aria-label={`ตรวจทานด่วน · ${title}`} data-testid="quick-overlay">
      <header className="flex items-center gap-3 border-b border-border bg-card px-3 py-2 pt-[max(env(safe-area-inset-top),0.5rem)] sm:px-5">
        <SearchCheck className="hidden size-5 shrink-0 text-primary sm:block" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold sm:text-base">ตรวจทานด่วน · {title}</h2>
          {phase === 'review' && !showSummary && queue.length > 0 && (
            <p className="text-xs text-muted-foreground" data-testid="quick-progress">
              แผ่นที่ <span data-testid="quick-sheet-pos">{(at?.sheet ?? 0) + 1}</span> จาก {queue.length} แผ่นที่ต้องตรวจ
              {pos && <> · ข้อที่ <span data-testid="quick-q-pos">{pos.index}</span> จาก {pos.count} ในแผ่นนี้</>}
              {' · '}แก้แล้ว <span data-testid="quick-decided">{decidedCount}</span> · ค้าง <span data-testid="quick-open">{Math.max(0, totalQuestions - decidedCount)}</span> ข้อ
              {skippedOpen > 0 && <> · ข้ามไว้ {skippedOpen}</>}
            </p>
          )}
        </div>
        <Button variant="ghost" size="sm" onClick={() => onClose(changed)} disabled={saving} data-testid="quick-close"><X className="size-4" /><span className="hidden sm:inline">ปิด</span></Button>
      </header>
      {phase === 'review' && !showSummary && queue.length > 0 && (
        <div className="h-1 bg-muted" role="progressbar" aria-label="ความคืบหน้าการตรวจทาน" aria-valuemin={0} aria-valuemax={totalQuestions} aria-valuenow={decidedCount}>
          <div className="h-full bg-primary transition-[width]" style={{ width: `${totalQuestions ? (decidedCount / totalQuestions) * 100 : 0}%` }} />
        </div>
      )}

      {fatal ? (
        <div className="m-4"><Notice tone="danger" alert testId="quick-fatal">{fatal}</Notice></div>
      ) : phase === 'loading' ? (
        <p className="m-6 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />กำลังเตรียมรายการที่ต้องตรวจ…</p>
      ) : showSummary ? (
        <SummaryView summary={summary} scope={scope} skippedOpen={skippedOpen} canUndo={undo.length > 0} saving={saving} error={error}
          onUndo={undoLast} onReturn={returnToSkipped} onRetake={onRetake} onClose={() => onClose(changed)} />
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto grid max-w-7xl gap-3 p-3 sm:p-4 lg:grid-cols-[minmax(0,1fr)_minmax(22rem,28rem)] lg:gap-5">
              {/* the sheet, with the question being asked about outlined */}
              <section aria-label="ภาพกระดาษคำตอบ" className="min-w-0 lg:sticky lg:top-0 lg:self-start">
                <SheetHeader row={sheet} />
                <div className="relative mt-2 overflow-hidden rounded-lg border border-border bg-white max-lg:max-h-[28vh] max-lg:overflow-y-auto" data-testid="quick-sheet">
                  {sheet && images[sheet.id] ? (
                    <div className="relative">
                      <img src={images[sheet.id]} alt="ภาพกระดาษคำตอบที่สแกน" className="block w-full select-none" draggable={false} data-testid="quick-sheet-img" />
                      {current?.region && (
                        <div className="pointer-events-none absolute rounded-sm border-2 border-primary bg-primary/10" data-testid="quick-sheet-focus"
                          style={{ left: `${(current.region[0] / (size.width * 8)) * 100}%`, top: `${(current.region[1] / (size.height * 8)) * 100}%`, width: `${(current.region[2] / (size.width * 8)) * 100}%`, height: `${(current.region[3] / (size.height * 8)) * 100}%` }} />
                      )}
                    </div>
                  ) : <div className="flex h-40 items-center justify-center text-sm text-muted-foreground"><Loader2 className="mr-2 size-4 animate-spin" />กำลังโหลดภาพ</div>}
                </div>
              </section>

              <section aria-label="ตัดสินคำตอบ" className="min-w-0 space-y-3">
                {!current || !detail ? (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="quick-question-loading"><Loader2 className="size-4 animate-spin" />กำลังโหลดกระดาษ…</p>
                ) : (
                  <>
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-2xl font-semibold tabular-nums" data-testid="quick-question">ข้อ {current.q}</h3>
                      {isDecided ? <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-xs font-medium text-success" data-testid="quick-decided-badge"><CheckCircle2 className="size-3.5" />ตัดสินแล้ว: {markLabel(current.corrected, letters)}</span>
                        : <span className="rounded-full bg-warning/15 px-2 py-0.5 text-xs font-medium">รอคุณครูตัดสิน</span>}
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                      <BubbleCrop src={sheet ? images[sheet.id] ?? null : null} region={current.region!} sheetWidthMm={size.width} enhanced={false} testId="quick-crop-original" />
                      <BubbleCrop src={sheet ? images[sheet.id] ?? null : null} region={current.region!} sheetWidthMm={size.width} enhanced testId="quick-crop-enhanced" />
                    </div>
                    <ReadingInfo row={current} letters={letters} />

                    <fieldset disabled={isDecided || saving} className="space-y-2">
                      <legend className="mb-1 text-sm font-medium">คำตอบของนักเรียน <span className="font-normal text-muted-foreground">(กด 1–{letters.length} หรือ 0)</span></legend>
                      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${letters.length}, minmax(0, 1fr))` }} role="radiogroup" aria-label="เลือกคำตอบ">
                        {letters.map((l, i) => (
                          <button key={l} type="button" role="radio" aria-checked={choice === i + 1} onClick={() => { setChoice(i + 1); setError(null) }}
                            className={cn('flex h-14 flex-col items-center justify-center rounded-xl border-2 text-xl font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50',
                              choice === i + 1 ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:border-primary/60')} data-testid="quick-choice" data-value={i + 1}>
                            {l}<span className={cn('text-[10px] font-normal', choice === i + 1 ? 'text-primary-foreground/80' : 'text-muted-foreground')}>{i + 1}</span>
                          </button>
                        ))}
                      </div>
                      <button type="button" role="radio" aria-checked={choice === BLANK} onClick={() => { setChoice(BLANK); setError(null) }}
                        className={cn('flex h-11 w-full items-center justify-center gap-2 rounded-xl border-2 text-sm font-medium transition-colors disabled:opacity-50',
                          choice === BLANK ? 'border-warning bg-warning/15' : 'border-dashed border-border bg-card hover:border-warning/70')} data-testid="quick-choice-blank">
                        เว้นว่าง (นักเรียนไม่ได้ตอบ) <span className="text-[10px] text-muted-foreground">0</span>
                      </button>
                      {choice === BLANK && <p className="rounded-lg border border-warning/50 bg-warning/10 p-2 text-xs" data-testid="quick-blank-warning">คุณครูกำลังตัดสินว่านักเรียน<strong>ไม่ได้ตอบ</strong>ข้อนี้ ตรวจจากภาพแล้วจึงกดยืนยัน</p>}
                    </fieldset>

                    <fieldset disabled={isDecided || saving}>
                      <legend className="mb-1 text-sm font-medium">เหตุผล <span className="font-normal text-muted-foreground">(เลือกครั้งเดียว ใช้ต่อกับข้อถัดไป)</span></legend>
                      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="เหตุผล">
                        {[...QUICK_REASONS, OTHER_REASON].map((r) => (
                          <button key={r} type="button" role="radio" aria-checked={reason === r} onClick={() => setReason(r)}
                            className={cn('rounded-full border px-3 py-1.5 text-xs font-medium sm:text-sm', reason === r ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-accent')} data-testid="quick-reason">{r}</button>
                        ))}
                      </div>
                      {reason === OTHER_REASON && <Input className="mt-2" value={otherText} onChange={(e) => setOtherText(e.target.value)} maxLength={300} placeholder="ระบุเหตุผล (อย่างน้อย 3 ตัวอักษร)" aria-label="เหตุผลอื่น" data-testid="quick-reason-other" />}
                    </fieldset>

                    <SheetQuestionList stops={stops.filter((s) => s.sheet === at!.sheet)} at={at!} rows={qrows} letters={letters} decided={decided} skipped={skipped} onPick={(s) => { setChoice(null); setError(null); setAt(s) }} />
                  </>
                )}
              </section>
            </div>
          </div>

          {/* the action bar stays at the bottom, clear of the picture, above the phone's home bar */}
          <footer className="border-t border-border bg-card px-3 pt-2 pb-[max(env(safe-area-inset-bottom),0.75rem)] sm:px-5">
            <div className="mx-auto max-w-7xl space-y-2">
              {error && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-2 text-sm" role="alert" data-testid="quick-error">
                  <span>{error}</span>
                  {choice !== null && reasonText.length >= 3 && <Button size="sm" variant="outline" onClick={() => void save()} disabled={saving} data-testid="quick-retry"><RotateCcw className="size-4" />ลองใหม่</Button>}
                </div>
              )}
              {flash && !error && <p className="rounded-lg bg-success/10 px-2 py-1 text-sm text-success" role="status" data-testid="quick-flash"><CheckCircle2 className="mr-1 inline size-4" />{flash}</p>}
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" className="max-sm:h-11 max-sm:px-3" onClick={() => step(-1)} disabled={saving || !at || stops.findIndex((s) => stopKey(s) === stopKey(at)) <= 0} aria-label="ข้อก่อนหน้า" data-testid="quick-prev"><ArrowLeft className="size-4" /><span className="hidden md:inline">ก่อนหน้า</span></Button>
                <Button variant="outline" size="sm" className="max-sm:h-11 max-sm:px-3" onClick={skip} disabled={saving || !at || isDecided} data-testid="quick-skip"><SkipForward className="size-4" /><span className="hidden sm:inline">ข้าม</span></Button>
                <Button variant="outline" size="sm" className="max-sm:h-11 max-sm:px-3" onClick={() => step(1)} disabled={saving || !at || stops.findIndex((s) => stopKey(s) === stopKey(at)) >= stops.length - 1} aria-label="ข้อถัดไป (N)" data-testid="quick-next"><ArrowRight className="size-4" /><span className="hidden md:inline">ถัดไป</span></Button>
                <Button variant="ghost" size="sm" className="max-sm:h-11 max-sm:px-3" onClick={() => void undoLast()} disabled={saving || undo.length === 0} aria-label="ยกเลิกการแก้ล่าสุด (U)" data-testid="quick-undo"><Undo2 className="size-4" /><span className="hidden md:inline">ยกเลิกล่าสุด</span></Button>
                <Button className="ml-auto h-11 min-w-[8.5rem] text-base" variant={choice === BLANK ? 'outline' : 'default'} onClick={() => void save()} disabled={saving || isDecided || choice === null || reasonText.length < 3} data-testid="quick-save">
                  {saving ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
                  {saving ? 'กำลังบันทึก…' : choice === BLANK ? 'ยืนยันเว้นว่าง' : 'ยืนยัน'}
                  <span className="hidden text-xs opacity-70 lg:inline">Enter</span>
                </Button>
              </div>
              {!isDecided && choice !== null && reasonText.length < 3 && <p className="text-right text-xs text-muted-foreground" data-testid="quick-need-reason">เลือกเหตุผลก่อนยืนยัน</p>}
            </div>
          </footer>
        </>
      )}
    </div>
  )
}

function SheetHeader({ row }: { row: ReviewRow | undefined }) {
  if (!row) return null
  return (
    <p className="text-sm" data-testid="quick-sheet-student">
      <span className="font-semibold">{row.studentName ?? 'ไม่ทราบชื่อ'}</span>
      {row.studentNumber !== null && <span className="text-muted-foreground"> · เลขที่ {row.studentNumber}</span>}
      {row.classroomName && <span className="text-muted-foreground"> · {row.classroomName}</span>}
      {row.setLabel ? <span className="text-muted-foreground"> · ชุด {row.setLabel}</span> : null}
      <span className="block truncate text-xs text-muted-foreground">{row.sourceName}{row.sourcePage > 1 ? ` (หน้า ${row.sourcePage})` : ''}</span>
    </p>
  )
}

function ReadingInfo({ row, letters }: { row: QuestionRow; letters: string[] }) {
  return (
    <div className="space-y-2 rounded-lg border border-border bg-card p-3 text-sm" data-testid="quick-reading">
      <p><span className="text-muted-foreground">ระบบอ่านได้: </span><strong>{markLabel(row.read, letters)}</strong>{row.detected !== null && row.read !== null && row.read < 0 && <span className="text-muted-foreground"> (รอยเข้มที่สุดอยู่ที่ {letters[row.detected - 1] ?? row.detected})</span>}</p>
      <p data-testid="quick-why"><span className="text-muted-foreground">เหตุที่ไม่มั่นใจ: </span>{whyUncertain(row)}</p>
      {row.fill.length > 0 && (
        <div>
          <p className="mb-1 text-xs text-muted-foreground">ความเข้มของรอยในแต่ละวง{row.conf !== null ? ` · ค่าความมั่นใจ ${Math.round(row.conf * 100)}% (ระยะห่างจากเกณฑ์ ไม่ใช่ความน่าจะเป็น)` : ''}</p>
          <ul className="grid gap-1" style={{ gridTemplateColumns: `repeat(${row.fill.length}, minmax(0, 1fr))` }} data-testid="quick-fill">
            {row.fill.map((f, i) => (
              <li key={i} className="text-center text-xs">
                <div className="mx-auto h-10 w-full max-w-10 overflow-hidden rounded bg-muted"><div className="w-full bg-foreground/70" style={{ height: `${Math.round(Math.max(0, Math.min(1, f)) * 100)}%`, marginTop: `${100 - Math.round(Math.max(0, Math.min(1, f)) * 100)}%` }} /></div>
                <span className="font-medium">{letters[i] ?? i + 1}</span> <span className="tabular-nums text-muted-foreground">{Math.round(f * 100)}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function SheetQuestionList({ stops, at, rows, letters, decided, skipped, onPick }: { stops: Stop[]; at: Stop; rows: QuestionRow[]; letters: string[]; decided: Set<string>; skipped: Set<string>; onPick: (s: Stop) => void }) {
  if (stops.length <= 1) return null
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-muted-foreground">ข้อที่ไม่มั่นใจในแผ่นนี้</p>
      <ul className="flex flex-wrap gap-1.5" data-testid="quick-sheet-list">
        {stops.map((s) => {
          const done = decided.has(stopKey(s)); const skip = !done && skipped.has(stopKey(s)); const row = rows.find((r) => r.q === s.q)
          return (
            <li key={s.q}>
              <button type="button" onClick={() => onPick(s)} aria-current={s.q === at.q ? 'step' : undefined}
                className={cn('rounded-lg border px-2.5 py-1 text-xs tabular-nums', s.q === at.q ? 'border-primary ring-2 ring-primary/30' : 'border-border', done ? 'bg-success/10 text-success' : skip ? 'bg-muted text-muted-foreground' : 'bg-warning/10')} data-testid="quick-sheet-list-item" data-state={done ? 'done' : skip ? 'skipped' : 'open'}>
                ข้อ {s.q}{done ? ` · ${markLabel(row?.corrected ?? null, letters)}` : skip ? ' · ข้าม' : ''}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function SummaryView({ summary, scope, skippedOpen, canUndo, saving, error, onUndo, onReturn, onRetake, onClose }: {
  summary: { s: BatchSummary; rows: ReviewRow[] } | null; scope: QuickScope; skippedOpen: number; canUndo: boolean; saving: boolean; error: string | null
  onUndo: () => void; onReturn: () => void; onRetake: () => void; onClose: () => void
}) {
  if (!summary) return <p className="m-6 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />กำลังสรุปผล…</p>
  const { s, rows } = summary
  const batch = scope.batchIds?.length === 1 ? scope.batchIds[0] : rows[0]?.batchId
  const reviewUrl = (mode?: string) => (batch ? `${STUDIO_BASE}/scan/${batch}/review${scope.batchIds?.length === 1 ? '' : '?scope=exam'}${mode ? `${scope.batchIds?.length === 1 ? '?' : '&'}mode=${mode}` : ''}` : `${STUDIO_BASE}/review?exam=${scope.examId}`)
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-[max(env(safe-area-inset-bottom),1rem)]" data-testid="quick-summary">
      <div className="mx-auto max-w-3xl space-y-4 p-4">
        <div className={cn('rounded-xl border p-4', s.reviewComplete && skippedOpen === 0 ? 'border-success/40 bg-success/5' : 'border-warning/50 bg-warning/5')} data-testid="quick-summary-status" data-complete={s.reviewComplete && skippedOpen === 0}>
          <p className="text-xs font-semibold tracking-wide text-muted-foreground">{s.reviewComplete && skippedOpen === 0 ? 'REVIEW COMPLETED — WAITING FOR RESULT CONFIRMATION' : 'REVIEW IN PROGRESS'}</p>
          <p className="mt-1 font-semibold">{s.reviewComplete && skippedOpen === 0 ? 'ตรวจข้อที่ไม่มั่นใจครบแล้ว — รอคุณครูยืนยันผล' : `ยังเหลือข้อที่ต้องตรวจ${skippedOpen > 0 ? ` (ข้ามไว้ ${skippedOpen} ข้อ)` : ''}`}</p>
          <p className="mt-1 text-sm text-muted-foreground">ผลยังไม่ถูกยืนยัน ไม่ถูกบันทึกลงสมุดคะแนน ไม่เผยแพร่ และไม่แจ้งเตือนนักเรียน คุณครูยืนยันผลได้ในหน้าตรวจทาน</p>
        </div>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="quick-summary-counts">
          <Count label="แผ่นทั้งหมด" value={s.total} testId="quick-sum-total" />
          <Count label="อ่านอัตโนมัติสำเร็จ" value={s.autoRead} tone="success" testId="quick-sum-auto" />
          <Count label="ตรวจทานด้วยมือแล้ว" value={s.reviewedByHand} tone="success" testId="quick-sum-hand" />
          <Count label="ยังไม่ตรวจ" value={s.stillOpen} tone="warning" testId="quick-sum-open" />
          <Count label="ต้องถ่ายใหม่" value={s.retake} tone="error" testId="quick-sum-retake" />
          <Count label="QR ไม่ผ่าน" value={s.qr} tone="warning" testId="quick-sum-qr" />
          <Count label="กระดาษซ้ำ" value={s.duplicate} tone="warning" testId="quick-sum-duplicate" />
          <Count label="อ่านไม่ได้" value={s.unreadable} tone="error" testId="quick-sum-unreadable" />
        </ul>
        {error && <Notice tone="danger" alert testId="quick-error">{error}</Notice>}
        <div className="space-y-2">
          {skippedOpen > 0 && <Button className="w-full sm:w-auto" onClick={onReturn} data-testid="quick-return-skipped"><SkipForward className="size-4" />กลับไปตรวจข้อที่ข้าม ({skippedOpen})</Button>}
          {s.retake > 0 && <ActionRow icon={Camera} text={`${s.retake} แผ่นต้องถ่ายใหม่ (ตำแหน่งกระดาษหรือวงคำตอบไม่ตรงแม่แบบ ระบบไม่ให้เลือกคำตอบจากภาพนี้)`}><Button size="sm" variant="outline" onClick={onRetake} data-testid="quick-retake"><Camera className="size-4" />ถ่ายใหม่</Button></ActionRow>}
          {s.qr > 0 && <ActionRow icon={QrCode} text={`${s.qr} แผ่นยังไม่รู้ว่าเป็นของนักเรียนคนใด`}><Button asChild size="sm" variant="outline"><Link to={reviewUrl('qr')} data-testid="quick-to-qr">ระบุตัวนักเรียน</Link></Button></ActionRow>}
          {s.duplicate > 0 && <ActionRow icon={Copy} text={`${s.duplicate} แผ่นเป็นกระดาษซ้ำ`}><Button asChild size="sm" variant="outline"><Link to={reviewUrl('duplicate')} data-testid="quick-to-duplicate">จัดการกระดาษซ้ำ</Link></Button></ActionRow>}
          {(s.unreadable > 0 || s.other > 0) && <ActionRow icon={FileWarning} text={`${s.unreadable + s.other} แผ่นอ่านไม่ได้หรือมีปัญหาอื่น`}><Button asChild size="sm" variant="outline"><Link to={reviewUrl()} data-testid="quick-to-other">ดูในหน้าตรวจทาน</Link></Button></ActionRow>}
        </div>
        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          <Button asChild><Link to={reviewUrl()} data-testid="quick-to-confirm"><ClipboardCheck className="size-4" />ไปยืนยันผลในหน้าตรวจทาน</Link></Button>
          {canUndo && <Button variant="ghost" onClick={onUndo} disabled={saving} data-testid="quick-undo"><Undo2 className="size-4" />ยกเลิกการแก้ล่าสุด</Button>}
          <Button variant="outline" onClick={onClose} data-testid="quick-done">กลับหน้าสแกน</Button>
        </div>
      </div>
    </div>
  )
}

function ActionRow({ icon: Icon, text, children }: { icon: typeof Camera; text: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3 text-sm">
      <span className="flex min-w-0 items-start gap-2"><Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />{text}</span>
      {children}
    </div>
  )
}
