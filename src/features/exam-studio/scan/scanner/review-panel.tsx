import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, Columns2, Crop, Download, Minus, Plus, RefreshCcw, RotateCw, ScanLine, SlidersHorizontal, Undo2, XCircle } from 'lucide-react'

import { Button } from '@/components/ui/button'
import type { Pt, RgbaImage } from '../engine'
import { toJpeg } from '../input'
import { disagreements, mergeDiffers, startCorners, STATUS_LABEL, type CaptureNote, type CaptureStatus, type SheetSummary } from './capture-check'
import { NO_ADJUST, renderMode, rotateQuarter, shrink, VIEW_MODES, type Adjust, type ViewMode } from './modes'
import type { Inspection, StillSource } from './use-doc-scanner'

/** one captured picture waiting for the teacher's decision; `image` is never modified */
export interface Capture {
  id: string; image: RgbaImage; via: 'camera' | 'gallery'; auto: boolean; name: string
  /** how the still was taken (camera only) */
  source?: StillSource
  /** what the live view said just before the shot (camera only) */
  live?: { code: string; status: string; paper: boolean; marks: boolean } | null
}

const TONE: Record<CaptureStatus, { box: string; icon: typeof CheckCircle2 }> = {
  ready: { box: 'border-success/40 bg-success/10', icon: CheckCircle2 },
  review: { box: 'border-primary/40 bg-primary/5', icon: ScanLine },
  retake: { box: 'border-warning/50 bg-warning/10', icon: AlertTriangle },
  adjust: { box: 'border-warning/50 bg-warning/10', icon: Crop },
  unreadable: { box: 'border-destructive/40 bg-destructive/10', icon: XCircle },
}
const PREVIEW_SIDE = 1500

function paint(canvas: HTMLCanvasElement | null, image: RgbaImage, outlines: Pt[][] = [], scale = 1) {
  if (!canvas) return
  canvas.width = image.width; canvas.height = image.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
  ctx.lineWidth = Math.max(3, image.width / 300); ctx.strokeStyle = '#16A34A'; ctx.lineJoin = 'round'
  for (const o of outlines) {
    ctx.beginPath()
    o.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x * scale, p.y * scale) : ctx.lineTo(p.x * scale, p.y * scale)))
    ctx.closePath(); ctx.stroke()
  }
}

/**
 * State B — document review. The capture is read in full by the real reader (the same read the
 * scan queue will do), shown straightened, and the teacher confirms it, re-frames it or takes it
 * again. Picture modes and sliders only change what is DISPLAYED: the reader is always given the
 * captured pixels (or, after re-framing / turning, those pixels straightened once).
 */
export function ReviewPanel({ capture, examTitle, inspect, engine, restartEngine, onRetake, onConfirm }: {
  capture: Capture; examTitle: string
  inspect: (image: RgbaImage, corners?: Pt[]) => Promise<Inspection>
  engine: 'loading' | 'ready' | 'failed'; restartEngine: () => void
  onRetake: () => void; onConfirm: (file: File, note: CaptureNote) => void
}) {
  const [working, setWorking] = useState<RgbaImage>(capture.image)
  const [changes, setChanges] = useState({ rotated: 0, framed: false })
  const [insp, setInsp] = useState<Inspection | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<string | null>(null)
  /** the reading of the picture exactly as captured — what a re-framed or turned picture is compared with */
  const [first, setFirst] = useState<SheetSummary[] | null>(null)
  const [mode, setMode] = useState<ViewMode>('omr_safe')
  const [adjust, setAdjust] = useState<Adjust>(NO_ADJUST)
  const [tools, setTools] = useState(false)
  const [compare, setCompare] = useState(false)
  const [page, setPage] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [cropping, setCropping] = useState(false)
  const [sending, setSending] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const run = useRef(0)

  const read = useCallback(async (image: RgbaImage, corners?: Pt[]) => {
    const mine = ++run.current
    setBusy(true); setError(null)
    try {
      const got = await inspect(image, corners)
      if (mine !== run.current) return
      if (corners && got.framed) setWorking(got.framed)
      setFirst((f) => f ?? got.check.sheets)
      setInsp(got); setPage(0)
    } catch (e) {
      if (mine === run.current) { setInsp(null); setError(e instanceof Error ? e.message : 'ตรวจภาพไม่สำเร็จ') }
    } finally { if (mine === run.current) setBusy(false) }
  }, [inspect])

  // read the capture once, as soon as the reader is up
  const started = useRef(false)
  useEffect(() => {
    if (started.current || engine !== 'ready') return
    started.current = true
    void read(capture.image)
  }, [capture.image, engine, read])

  const check = insp?.check ?? null
  const sheets = insp?.sheets ?? []
  const small = useMemo(() => shrink(working, PREVIEW_SIDE), [working])
  // what the big preview shows: the straightened sheet when the reader found one, else the picture itself
  const base = !compare && sheets.length > 0 ? sheets[Math.min(page, sheets.length - 1)] : small
  useEffect(() => {
    if (cropping) return
    if (compare) paint(canvas.current, small, check?.sheets.map((s) => s.corners) ?? [], small.width / working.width)
    else paint(canvas.current, renderMode(base, mode, adjust).pixels)
  }, [adjust, base, check, compare, cropping, mode, small, working.width])

  const turn = () => { const next = rotateQuarter(working, 1); setWorking(next); setChanges((c) => ({ ...c, rotated: (c.rotated + 1) % 4 })); void read(next) }
  const reset = () => { setWorking(capture.image); setChanges({ rotated: 0, framed: false }); setAdjust(NO_ADJUST); setZoom(1); setCompare(false); void read(capture.image) }
  const applyCrop = (corners: Pt[]) => { setCropping(false); setChanges((c) => ({ ...c, framed: true })); void read(working, corners) }

  const send = async () => {
    if (!check?.canConfirm || busy || sending) return
    setSending(true)
    try {
      // what the reader gets: the captured pixels themselves (or, after turning / re-framing, those pixels) — never a display mode
      const blob = await toJpeg(working, 3600, 0.92)
      const adjusted = changes.framed || changes.rotated !== 0
      const note: CaptureNote = {
        via: capture.via, auto: capture.auto, rotated: changes.rotated, framed: changes.framed, gate: check.status,
        differs: mergeDiffers(adjusted && first ? disagreements(first, check.sheets) : [], check.cross?.differs ?? []),
        ...(check.cross ? { lit: { onlyLit: check.cross.onlyLit, onlyRaw: check.cross.onlyRaw, compared: check.cross.compared } } : {}),
      }
      onConfirm(new File([blob], capture.name.replace(/\.(png|jpe?g)$/i, '') + '.jpg', { type: 'image/jpeg' }), note)
    } catch { setError('เตรียมภาพเพื่อส่งไม่สำเร็จ ลองอีกครั้ง'); setSending(false) }
  }

  /**
   * For testing with real paper: saves the picture exactly as captured (full size) and what the
   * reader found, to THIS device. Nothing is uploaded; the files are the teacher's to keep or share.
   */
  const saveOriginal = async () => {
    try {
      const stem = capture.name.replace(/\.(png|jpe?g)$/i, '')
      const give = (blob: Blob, name: string) => { const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000) }
      give(await toJpeg(capture.image, Math.max(capture.image.width, capture.image.height), 0.95), `${stem}-original.jpg`)
      const report = { schema: 'classn-capture-report/2', savedAt: new Date().toISOString(), via: capture.via, auto: capture.auto, width: capture.image.width, height: capture.image.height, still: capture.source ?? null, live: capture.live ?? null, device: { userAgent: navigator.userAgent, screen: { width: screen.width, height: screen.height, dpr: devicePixelRatio } }, rotated: changes.rotated, framed: changes.framed, status: check?.status ?? null, reasons: check?.reasons ?? [], gate: check?.gate ?? [], cross: check?.cross ?? null, sheets: (check?.sheets ?? []).map((x) => ({ problem: x.problem, pxPerMm: x.pxPerMm, warnings: x.warnings, geometry: x.geometry, questions: x.questions, reviewQuestions: x.reviewQuestions, answers: x.answers })) }
      give(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }), `${stem}-report.json`)
    } catch { setError('บันทึกภาพต้นฉบับไม่สำเร็จ ลองอีกครั้ง') }
  }

  const status = check?.status ?? null
  const Tone = status ? TONE[status] : null
  const differs = (changes.framed || changes.rotated !== 0) && first && check ? disagreements(first, check.sheets) : []
  const slider = (key: keyof Adjust, label: string, min: number) => (
    <label className="flex items-center gap-2 text-xs">
      <span className="w-20 shrink-0 text-muted-foreground">{label}</span>
      <input type="range" min={min} max={1} step={0.05} value={adjust[key]} onChange={(e) => setAdjust((a) => ({ ...a, [key]: Number(e.target.value) }))} className="h-6 flex-1 accent-primary" aria-label={label} data-testid={`sds-adjust-${key}`} />
    </label>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background" data-testid="sds-review" data-status={status ?? (busy ? 'checking' : 'error')}>
      {/* top bar */}
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <Button variant="ghost" size="sm" onClick={onRetake} aria-label="กลับไปถ่ายใหม่"><ArrowLeft className="size-4" /></Button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{examTitle}</p>
          <p className="truncate text-xs text-muted-foreground">{capture.name}{capture.auto ? ' · ถ่ายอัตโนมัติ' : ''}{sheets.length > 1 && !compare ? ` · ชุดที่ ${page + 1}/${sheets.length}` : ''}</p>
        </div>
        <Button size="sm" className="max-lg:hidden" onClick={() => void send()} disabled={!check?.canConfirm || busy || sending} data-testid="sds-confirm-top"><Check className="size-4" />ยืนยันภาพ</Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* main preview */}
        <div className="relative flex min-h-0 flex-1 flex-col bg-muted/50">
          {cropping ? (
            <CornerEditor image={small} start={check ? startCorners(check.sheets, working.width, working.height) : null} onCancel={() => setCropping(false)}
              onApply={(shares) => applyCrop(shares.map((p) => ({ x: p.x * working.width, y: p.y * working.height })))} />
          ) : (
            <div className="relative flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 overflow-auto p-2" data-testid="sds-preview-scroll">
                <canvas ref={canvas} className="mx-auto block h-auto rounded border border-border bg-white" style={{ width: `${zoom * 100}%`, maxWidth: zoom === 1 ? '100%' : 'none' }} data-testid="sds-preview" data-mode={compare ? 'compare' : mode} />
              </div>
              {sheets.length > 1 && !compare ? (
                <div className="absolute left-3 top-3 flex gap-1 rounded-lg border border-border bg-card/95 p-1 text-xs">
                  {sheets.map((_, i) => <button key={i} type="button" onClick={() => setPage(i)} aria-pressed={page === i} className={`rounded px-2 py-1 ${page === i ? 'bg-primary text-primary-foreground' : 'hover:bg-accent'}`} data-testid={`sds-sheet-${i}`}>ชุดที่ {i + 1}</button>)}
                </div>
              ) : null}
              {busy ? <p className="absolute inset-x-0 top-2 mx-auto w-fit rounded-full bg-foreground/85 px-3 py-1 text-xs text-background" role="status">กำลังตรวจภาพด้วยตัวอ่านจริง…</p> : null}
            </div>
          )}
          {/* mode toolbar */}
          {!cropping ? (
            <div className="flex items-center gap-2 border-t border-border bg-card px-2 py-2">
            <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto" role="toolbar" aria-label="โหมดภาพ (เฉพาะการแสดงผล)">
              {VIEW_MODES.map((m) => (
                <button key={m.key} type="button" onClick={() => { setMode(m.key); setCompare(false) }} aria-pressed={!compare && mode === m.key} title={m.note}
                  className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${!compare && mode === m.key ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-accent'}`} data-testid={`sds-mode-${m.key}`}>{m.label}</button>
              ))}
            </div>
            <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-border">
                <button type="button" className="grid size-8 place-items-center rounded hover:bg-accent disabled:opacity-40" onClick={() => setZoom((z) => Math.max(1, z - 0.5))} disabled={zoom <= 1} aria-label="ย่อ"><Minus className="size-4" /></button>
                <span className="w-10 text-center text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
                <button type="button" className="grid size-8 place-items-center rounded hover:bg-accent disabled:opacity-40" onClick={() => setZoom((z) => Math.min(4, z + 0.5))} disabled={zoom >= 4} aria-label="ขยาย" data-testid="sds-zoom-in"><Plus className="size-4" /></button>
              </div>
            </div>
          ) : null}
        </div>

        {/* gate + tools */}
        {!cropping ? (
          <aside className="max-h-[38dvh] space-y-3 overflow-y-auto border-t border-border p-3 lg:max-h-none lg:w-80 lg:border-l lg:border-t-0" aria-label="ผลตรวจคุณภาพภาพ">
            {error ? (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm" role="alert" data-testid="sds-review-error">
                <p>{error}</p>
                <Button size="sm" variant="outline" className="mt-2" onClick={() => { restartEngine(); started.current = false }}><RefreshCcw className="size-4" />เริ่มตัวอ่านใหม่แล้วตรวจอีกครั้ง</Button>
              </div>
            ) : check && Tone ? (
              <div className={`rounded-lg border p-3 ${Tone.box}`} data-testid="sds-gate">
                <p className="flex items-center gap-2 text-sm font-semibold"><Tone.icon className="size-4 shrink-0" aria-hidden /><span data-testid="sds-gate-status">{STATUS_LABEL[check.status]}</span></p>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs">{check.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                {differs.length > 0 ? <p className="mt-2 rounded border border-warning/50 bg-warning/10 p-2 text-xs" data-testid="sds-differs">ภาพที่ปรับแล้วอ่านคำตอบต่างจากภาพที่ถ่าย {differs.reduce((n, d) => n + d.questions.length, 0)} ข้อ ถ้าส่งต่อ กระดาษนี้จะเข้าตรวจทานโดยครู ระบบไม่เลือกคำตอบเอง</p> : null}
              </div>
            ) : <p className="rounded-lg border border-border p-3 text-sm text-muted-foreground" role="status">{engine === 'loading' ? 'กำลังเตรียมตัวอ่าน…' : 'กำลังตรวจภาพ…'}</p>}

            {check ? (
              <ul className="space-y-1 text-xs" data-testid="sds-gate-lines">
                {check.gate.map((g) => (
                  <li key={g.key} className="flex items-start justify-between gap-2 border-b border-border/60 pb-1">
                    <span className="flex items-center gap-1.5">{g.ok === null ? <span className="size-3.5 rounded-full border border-muted-foreground/50" aria-label="ข้อมูล" /> : g.ok ? <CheckCircle2 className="size-3.5 text-success" aria-label="ผ่าน" /> : <XCircle className="size-3.5 text-destructive" aria-label="ไม่ผ่าน" />}{g.label}</span>
                    <span className="text-right text-muted-foreground">{g.detail}</span>
                  </li>
                ))}
              </ul>
            ) : null}

            <div>
              <button type="button" className="flex w-full items-center justify-between rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-accent" onClick={() => setTools((t) => !t)} aria-expanded={tools} data-testid="sds-tools">
                <span className="flex items-center gap-1.5"><SlidersHorizontal className="size-4" />ปรับภาพที่แสดง</span><span className="text-muted-foreground">{tools ? 'ซ่อน' : 'แสดง'}</span>
              </button>
              {tools ? (
                <div className="mt-2 space-y-1.5">
                  {slider('brightness', 'ความสว่าง', -1)}{slider('contrast', 'คอนทราสต์', -1)}{slider('sharpness', 'ความคม', -1)}{slider('shadow', 'ลดเงา', 0)}
                  <p className="text-[11px] leading-relaxed text-muted-foreground">การปรับนี้เปลี่ยนเฉพาะภาพที่ครูเห็น ตัวอ่านคำตอบใช้ภาพที่ถ่ายจริงเสมอ</p>
                </div>
              ) : null}
            </div>
          </aside>
        ) : null}
      </div>

      {/* bottom action bar */}
      {!cropping ? (
        <div className="flex flex-col gap-2 border-t border-border bg-card px-2 pb-[max(0.6rem,env(safe-area-inset-bottom))] pt-2 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto">
          <Button variant="outline" size="sm" className="h-11 shrink-0" onClick={onRetake} data-testid="sds-retake"><Undo2 className="size-4" />ถ่ายใหม่</Button>
          <Button variant="outline" size="sm" className="h-11 shrink-0" onClick={turn} disabled={busy} data-testid="sds-rotate"><RotateCw className="size-4" />หมุน</Button>
          <Button variant="outline" size="sm" className="h-11 shrink-0" onClick={() => setCropping(true)} disabled={busy} data-testid="sds-crop"><Crop className="size-4" />ครอป</Button>
          <Button variant={compare ? 'default' : 'outline'} size="sm" className="h-11 shrink-0" onClick={() => setCompare((c) => !c)} aria-pressed={compare} data-testid="sds-compare"><Columns2 className="size-4" />เปรียบเทียบ</Button>
          <Button variant="outline" size="sm" className="h-11 shrink-0" onClick={() => void saveOriginal()} disabled={busy} title="บันทึกภาพที่ถ่ายและผลตรวจภาพลงเครื่องนี้ สำหรับทดสอบกับกระดาษจริง (ไม่อัปโหลด)" data-testid="sds-save-original"><Download className="size-4" />บันทึกต้นฉบับ</Button>
          {changes.framed || changes.rotated !== 0 ? <Button variant="ghost" size="sm" className="h-11 shrink-0" onClick={reset} disabled={busy} data-testid="sds-reset"><RefreshCcw className="size-4" />คืนค่า</Button> : null}
          </div>
          <Button className="h-12 w-full shrink-0 px-4 text-base sm:ml-auto sm:h-11 sm:w-auto sm:text-sm" onClick={() => void send()} disabled={!check?.canConfirm || busy || sending} data-testid="sds-confirm">
            <Check className="size-4" />{sending ? 'กำลังส่ง…' : status === 'retake' ? 'ส่งทั้งที่ภาพไม่ดี (เข้าตรวจทาน)' : 'ยืนยันภาพและตรวจ OMR'}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/** the four-corner editor over the picture; corners are shares (0–1) of the picture */
function CornerEditor({ image, start, onApply, onCancel }: { image: RgbaImage; start: Pt[] | null; onApply: (corners: Pt[]) => void; onCancel: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const initial = useCallback((): Pt[] => start ?? [{ x: 0.06, y: 0.06 }, { x: 0.94, y: 0.06 }, { x: 0.94, y: 0.94 }, { x: 0.06, y: 0.94 }], [start])
  const [corners, setCorners] = useState<Pt[]>(initial)
  const drag = useRef<number | null>(null)
  useEffect(() => { paint(canvas.current, image) }, [image])

  const move = (e: React.PointerEvent) => {
    if (drag.current === null || !box.current) return
    const r = box.current.getBoundingClientRect()
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))
    const i = drag.current
    setCorners((c) => c.map((p, n) => (n === i ? { x, y } : p)))
  }
  const nudge = (i: number, e: React.KeyboardEvent) => {
    const d = { ArrowLeft: [-0.005, 0], ArrowRight: [0.005, 0], ArrowUp: [0, -0.005], ArrowDown: [0, 0.005] }[e.key]
    if (!d) return
    e.preventDefault()
    setCorners((c) => c.map((p, n) => (n === i ? { x: Math.max(0, Math.min(1, p.x + d[0])), y: Math.max(0, Math.min(1, p.y + d[1])) } : p)))
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="sds-corner-editor">
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">
        <div ref={box} className="relative max-h-full touch-none select-none" onPointerMove={move} onPointerUp={() => { drag.current = null }} onPointerLeave={() => { drag.current = null }}>
          <canvas ref={canvas} className="block max-h-[62dvh] max-w-full rounded border border-border" />
          <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
            <polygon points={corners.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')} fill="rgba(22,163,74,0.10)" stroke="#16A34A" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {corners.map((p, i) => (
            <button key={i} type="button" aria-label={`มุมที่ ${i + 1} (ใช้ลูกศรขยับได้)`} data-testid={`sds-corner-${i}`}
              className="absolute size-9 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full border-2 border-white bg-[#16A34A]/85 focus:outline-none focus-visible:ring-4 focus-visible:ring-primary/60"
              style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }} onKeyDown={(e) => nudge(i, e)}
              onPointerDown={(e) => { drag.current = i; (e.target as HTMLElement).setPointerCapture(e.pointerId) }} />
          ))}
        </div>
      </div>
      <p className="px-3 text-center text-xs text-muted-foreground">ลากจุดทั้งสี่ให้ตรงมุมกระดาษ ให้สี่เหลี่ยมดำที่มุมและ QR อยู่ในกรอบ ภาพที่จัดแล้วยังต้องผ่านการตรวจมุม QR และแม่แบบตามปกติ</p>
      <div className="flex items-center gap-2 border-t border-border bg-card px-3 pb-[max(0.6rem,env(safe-area-inset-bottom))] pt-2">
        <Button variant="outline" size="sm" className="h-11" onClick={onCancel}>ยกเลิก</Button>
        <Button variant="outline" size="sm" className="h-11" onClick={() => setCorners(initial())} data-testid="sds-crop-reset"><RefreshCcw className="size-4" />รีเซ็ตกรอบ</Button>
        <Button className="ml-auto h-11" onClick={() => onApply(corners)} data-testid="sds-use-crop"><Crop className="size-4" />ใช้กรอบนี้</Button>
      </div>
    </div>
  )
}
