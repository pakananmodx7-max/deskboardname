import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, CheckCircle2, ImagePlus, RefreshCcw, ScanLine, SwitchCamera, X, Zap, ZapOff } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import type { ScanContext } from '@/services/exam-scan-service'
import type { RgbaImage } from '../engine'
import { pagesOf } from '../input'
import type { ScanProfile } from '../profiles'
import { SentLedger, type CaptureNote } from './capture-check'
import { ReviewPanel, type Capture } from './review-panel'
import { useDocScanner, type Shot } from './use-doc-scanner'
import { countdownNumber } from './verdict'

/** what the scan page already knows about this exam's scans, shown while scanning sheet after sheet */
export interface ScanCounts { waiting: number; read: number; review: number; unreadable: number }

const FRAME_COLOUR = { ready: '#16A34A', adjust: '#D97706', searching: '#DC2626' } as const
const FRAME_NAME = { ready: 'พร้อมถ่าย', adjust: 'ปรับอีกนิด', searching: 'ยังไม่พร้อม' } as const
/**
 * Overlay colours, one meaning each (the legend under the view says the same):
 * white = camera guide only · green = paper edge that passed its checks · cyan = OMR marks matched to
 * the template · orange = a group not yet confirmed · red = a group checked and refused
 */
const OV = { guide: '#E2E8F0', paper: '#16A34A', marks: '#06B6D4', pending: '#F59E0B', rejected: '#DC2626' } as const

/**
 * Smart OMR Scanner 2.0 — three states in one full-screen surface:
 *   A · live camera   the real reader probes the preview; the paper is framed green / amber / red
 *   B · review        the capture is read in full, shown straightened, and must pass the gate
 *   C · sent          the confirmed picture is in the ordinary scan queue; take the next sheet
 * Nothing is read into the results, and nothing leaves the device, before the teacher confirms.
 */
export function ScannerDialog({ open, onOpenChange, onConfirm, context, profile, counts, examTitle, sent }: {
  open: boolean; onOpenChange: (o: boolean) => void; onConfirm: (file: File, note: CaptureNote) => void
  context: ScanContext | null; profile: ScanProfile; counts: ScanCounts; examTitle: string
  /** what was already sent from this page (optional): survives closing the scanner */
  sent?: { current: SentLedger }
}) {
  const [stage, setStage] = useState<'live' | 'review' | 'sent'>('live')
  const [capture, setCapture] = useState<Capture | null>(null)
  const [shots, setShots] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  // kept by the page when it passes one, so closing and reopening the scanner does not forget what was sent
  const own = useRef(new SentLedger())
  const ledger = sent ?? own
  const gallery = useRef<HTMLInputElement>(null)

  /** what the live view said just before a shot (kept in the capture report) */
  const lastLive = useRef<{ code: string; status: string; paper: boolean; marks: boolean } | null>(null)
  const onShot = useCallback((shot: Shot) => {
    setShots((n) => { setCapture({ id: `shot-${n + 1}`, image: shot.image, via: 'camera', auto: shot.auto, name: `ภาพถ่าย ${n + 1}.jpg`, source: shot.source, live: lastLive.current }); return n + 1 })
    setNotice(null); setStage('review')
  }, [])
  const scanner = useDocScanner(open, stage === 'live', context, profile, onShot)
  useEffect(() => { const lv = scanner.state.verdict; lastLive.current = lv ? { code: lv.code, status: lv.status, paper: !!lv.paper?.valid, marks: lv.outlines.length > 0 } : null }, [scanner.state.verdict])
  const { video, state } = scanner
  const box = useRef<HTMLDivElement>(null)
  const [drawn, setDrawn] = useState({ w: 0, h: 0 })

  useEffect(() => {
    if (!open || stage !== 'live' || !box.current) return
    const el = box.current
    // the overlay is drawn over the video's own picture area (object-contain letterboxes it)
    const measure = () => { const v = video.current; setDrawn({ w: v?.clientWidth ?? el.clientWidth, h: v?.clientHeight ?? el.clientHeight }) }
    const ob = new ResizeObserver(measure)
    ob.observe(el); if (video.current) ob.observe(video.current)
    return () => ob.disconnect()
  }, [open, stage, video, state.ready])

  const fromGallery = useCallback(async (file: File | undefined) => {
    if (!file) return
    if (!/^image\/(jpeg|png)$/.test(file.type) && !/\.(jpe?g|png)$/i.test(file.name)) { setNotice('เลือกได้เฉพาะภาพ JPG หรือ PNG (ไฟล์ PDF ใช้ปุ่ม "เลือกไฟล์" ในหน้าสแกน)'); return }
    const key = SentLedger.keyOfFile(file)
    if (ledger.current.has(key)) { setNotice(`ภาพ "${file.name}" ส่งตรวจไปแล้วในรอบนี้ ไม่ส่งซ้ำ`); return }
    try {
      let image: RgbaImage | null = null
      for await (const page of pagesOf(file)) { image = page.image; break }
      if (!image) throw new Error('empty')
      setCapture({ id: key, image, via: 'gallery', auto: false, name: file.name }); setNotice(null); setStage('review')
    } catch { setNotice('เปิดภาพนี้ไม่ได้ ไฟล์อาจเสียหาย ลองเลือกภาพอื่น') }
  }, [ledger])

  const confirm = useCallback((file: File, note: CaptureNote) => {
    if (!capture || !ledger.current.mark(capture.id)) return // a second tap never sends the same picture twice
    onConfirm(file, note)
    setCapture(null); setStage('sent')
  }, [capture, ledger, onConfirm])

  const v = state.verdict
  const status = v?.status ?? 'searching'
  const colour = FRAME_COLOUR[status]
  const statusText = !state.ready ? 'กำลังเปิดกล้อง…'
    : state.engine === 'loading' ? 'กำลังเตรียมตัวอ่าน…'
    : state.engine === 'failed' ? 'ตัวตรวจจับแบบสดใช้ไม่ได้ ยังกดถ่ายเองได้ตามปกติ'
    : !v ? 'กำลังมองหากระดาษ…'
    : state.countdownLeft !== null ? 'ภาพพร้อม ถือนิ่ง ๆ กำลังถ่ายให้'
    : state.cancelled ? `หยุดนับถอยหลัง: ${state.cancelled}`
    : v.tips[0]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onInteractOutside={(e) => e.preventDefault()}
        className="left-0 top-0 flex h-[100dvh] max-h-[100dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 lg:left-1/2 lg:top-1/2 lg:h-[92dvh] lg:max-w-6xl lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-xl lg:border [&>button:last-child]:hidden"
        data-testid="scan-camera" data-stage={stage}>
        <DialogTitle className="sr-only">สแกนกระดาษคำตอบ</DialogTitle>
        <DialogDescription className="sr-only">เปิดกล้อง ระบบจับขอบกระดาษ ถ่ายภาพ ตรวจภาพ แล้วส่งเข้าตัวอ่านคำตอบ</DialogDescription>

        {stage === 'review' && capture ? (
          <ReviewPanel key={capture.id} capture={capture} examTitle={examTitle} inspect={scanner.inspect} engine={state.engine} restartEngine={scanner.restartEngine}
            onRetake={() => { setCapture(null); setStage('live') }} onConfirm={confirm} />
        ) : stage === 'sent' ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 p-6 text-center" data-testid="sds-sent">
            <CheckCircle2 className="size-12 text-success" aria-hidden />
            <div>
              <p className="text-lg font-semibold">ส่งภาพเข้าคิวอ่านแล้ว</p>
              <p className="mt-1 text-sm text-muted-foreground">ระบบกำลังอ่าน QR และวงคำตอบอยู่เบื้องหลัง ถ่ายแผ่นถัดไปได้เลย</p>
            </div>
            <Counts shots={shots} counts={counts} />
            <div className="flex w-full max-w-sm flex-col gap-2 sm:flex-row">
              <Button className="h-12 flex-[2] text-base" onClick={() => setStage('live')} data-testid="sds-next"><Camera className="size-4" />ถ่ายแผ่นถัดไป</Button>
              <Button variant="outline" className="h-12 flex-1" onClick={() => onOpenChange(false)}>เสร็จ</Button>
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col bg-[#111827] text-white lg:flex-row">
            <div className="relative flex min-h-0 flex-1 flex-col">
              {/* top bar */}
              <div className="flex items-center gap-2 px-3 py-2">
                <button type="button" onClick={() => onOpenChange(false)} className="grid size-10 place-items-center rounded-full bg-white/10 hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white" aria-label="ออกจากกล้อง" data-testid="sds-exit"><X className="size-5" /></button>
                <p className="min-w-0 flex-1 truncate text-sm font-medium">{examTitle}</p>
                {state.torch !== 'unsupported' ? (
                  <button type="button" onClick={() => void scanner.toggleTorch()} aria-pressed={state.torch === 'on'} aria-label="ไฟฉาย" className="grid size-10 place-items-center rounded-full bg-white/10 hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white" data-testid="sds-torch">
                    {state.torch === 'on' ? <Zap className="size-5 text-amber-300" /> : <ZapOff className="size-5" />}
                  </button>
                ) : state.ready ? <span className="text-[11px] text-white/60" data-testid="sds-torch-none">อุปกรณ์นี้ไม่มีไฟฉายให้เว็บใช้</span> : null}
                {state.canSwitch ? (
                  <button type="button" onClick={scanner.switchCamera} aria-label="สลับกล้อง" className="grid size-10 place-items-center rounded-full bg-white/10 hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white" data-testid="sds-switch"><SwitchCamera className="size-5" /></button>
                ) : null}
              </div>

              {/* camera */}
              <div ref={box} className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black">
                {state.cameraError ? (
                  <div className="max-w-md space-y-3 p-5 text-center" role="alert" data-testid="scan-camera-error">
                    <p className="text-sm">{state.cameraError}</p>
                    <div className="flex justify-center gap-2">
                      <Button variant="outline" size="sm" className="border-white/30 bg-transparent text-white hover:bg-white/10" onClick={scanner.retryCamera}><RefreshCcw className="size-4" />ลองเปิดกล้องอีกครั้ง</Button>
                      <Button size="sm" onClick={() => gallery.current?.click()}><ImagePlus className="size-4" />เลือกภาพ</Button>
                    </div>
                  </div>
                ) : (
                  <div className="relative max-h-full max-w-full">
                    <video ref={video} playsInline muted className="block max-h-[calc(100dvh-13.5rem)] max-w-full object-contain lg:max-h-[calc(92dvh-9rem)]" />
                    {state.ready && drawn.w > 0 ? (
                      <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${drawn.w} ${drawn.h}`} data-testid="sds-overlay" data-status={status}>
                        {v?.paper?.valid ? <polygon data-testid="sds-ov-paper" points={scanner.scalePoints(v.paper.corners, drawn.w, drawn.h).map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={OV.paper} strokeWidth={2.5} strokeLinejoin="round" /> : null}
                        {v && v.outlines.length > 0 ? v.outlines.map((o, i) => {
                          const pts = scanner.scalePoints(o, drawn.w, drawn.h)
                          return (
                            <g key={i} data-testid="sds-ov-marks">
                              <polygon points={pts.map((p) => `${p.x},${p.y}`).join(' ')} fill={`${OV.marks}1f`} stroke={OV.marks} strokeWidth={3} strokeLinejoin="round" />
                              {pts.map((p, n) => <rect key={n} x={p.x - 7} y={p.y - 7} width={14} height={14} fill={OV.marks} stroke="#fff" strokeWidth={2} />)}
                            </g>
                          )
                        }) : <CornerGuides w={drawn.w} h={drawn.h} colour={OV.guide} />}
                        {v ? v.rejected.map((q, i) => {
                          const pts = scanner.scalePoints(q, drawn.w, drawn.h)
                          return <polygon key={`r${i}`} data-testid="sds-ov-rejected" points={pts.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={OV.rejected} strokeWidth={2} strokeDasharray="6 5" />
                        }) : null}
                        {v ? scanner.scalePoints(v.marks, drawn.w, drawn.h).map((p, i) => <circle key={`m${i}`} data-testid="sds-ov-pending" cx={p.x} cy={p.y} r={6} fill="none" stroke={OV.pending} strokeWidth={2} />) : null}
                      </svg>
                    ) : null}
                    {state.countdownLeft !== null ? (
                      <div className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden>
                        <span className="grid size-24 place-items-center rounded-full bg-black/55 text-5xl font-bold tabular-nums" data-testid="sds-countdown">{countdownNumber(state.countdownLeft)}</span>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>

              {/* status + indicators */}
              {!state.cameraError ? (
                <div className="space-y-1.5 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]" data-testid="sds-indicators">
                    <Pill colour={colour} label={state.ready && v ? FRAME_NAME[status] : 'รอกล้อง'} strong testId="sds-frame-state" />
                    <Pill colour={!v ? '#64748B' : v.paper?.valid ? OV.paper : v.paper ? '#D97706' : '#64748B'} label={!v ? 'ขอบกระดาษ: รอ' : v.paper?.valid ? 'ขอบกระดาษ: พบ' : v.paper?.touches ? 'ขอบกระดาษ: ชิดขอบภาพ' : 'ขอบกระดาษ: ยังไม่พบ'} testId="sds-paper-state" />
                    <Pill colour={!v ? '#64748B' : v.outlines.length > 0 ? OV.marks : '#64748B'} label={!v ? 'เครื่องหมาย OMR: รอ' : v.outlines.length > 0 ? `เครื่องหมาย OMR: ครบ 4 จุด${v.sheets > 1 ? ` (${v.sheets} ชุด)` : ''}` : 'เครื่องหมาย OMR: ยังไม่ครบ'} testId="sds-marks-state" />
                    <Pill colour={state.still === null ? '#64748B' : state.still ? '#16A34A' : '#D97706'} label={state.still === null ? 'ความนิ่ง: รอ' : state.still ? 'กล้องนิ่ง' : 'กล้องขยับ'} />
                    <Pill colour={!v ? '#64748B' : v.light === 'ok' ? '#16A34A' : '#D97706'} label={!v ? 'แสง: รอ' : v.light === 'ok' ? 'แสงพอ' : v.light === 'dark' ? 'แสงน้อย' : 'แสงจ้า/สะท้อน'} />
                    <Pill colour={!v || v.sharp === null ? '#64748B' : v.sharp ? '#16A34A' : '#D97706'} label={!v || v.sharp === null ? 'โฟกัส: รอ' : v.sharp ? 'ภาพชัด' : 'ภาพไม่ชัด'} />
                  </div>
                  <p className="text-sm font-medium" aria-live="polite" data-testid="sds-status" data-code={v?.code ?? ''}>{statusText}</p>
                  {v && state.countdownLeft === null && v.tips.length > 1 ? <p className="text-xs text-white/70">{v.tips.slice(1).join(' · ')}</p> : null}
                  <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-white/60" data-testid="sds-legend">
                    <span><span className="mr-1 inline-block size-2 rounded-sm align-middle" style={{ background: OV.marks }} />เครื่องหมาย OMR ที่จับคู่แล้ว</span>
                    <span><span className="mr-1 inline-block size-2 rounded-sm align-middle" style={{ background: OV.paper }} />ขอบกระดาษ</span>
                    <span><span className="mr-1 inline-block size-2 rounded-full align-middle" style={{ background: OV.pending }} />ยังไม่ยืนยัน</span>
                    <span><span className="mr-1 inline-block size-2 rounded-sm align-middle" style={{ background: OV.rejected }} />ตรวจแล้วไม่ใช่</span>
                  </p>
                </div>
              ) : null}
              {notice ? <p className="mx-3 mb-2 rounded-lg border border-amber-400/50 bg-amber-400/10 p-2 text-xs" role="alert" data-testid="sds-notice">{notice}</p> : null}

              {/* controls */}
              <div className="grid grid-cols-3 items-center gap-2 px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-1">
                <button type="button" onClick={() => gallery.current?.click()} className="justify-self-start rounded-lg px-2 py-2 text-xs hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white" data-testid="sds-gallery">
                  <ImagePlus className="mx-auto mb-0.5 size-6" />เลือกภาพ
                </button>
                <button type="button" onClick={() => void scanner.shoot(false)} disabled={!state.ready || !!state.cameraError} aria-label="ถ่ายภาพ"
                  className="justify-self-center rounded-full border-4 border-white p-1 transition focus:outline-none focus-visible:ring-4 focus-visible:ring-[#2563EB] disabled:opacity-40 motion-safe:active:scale-95" data-testid="scan-camera-shoot">
                  <span className="block size-14 rounded-full" style={{ background: state.ready ? '#fff' : '#94A3B8' }} />
                </button>
                <button type="button" onClick={() => scanner.setAuto(!state.auto)} aria-pressed={state.auto} className="justify-self-end rounded-lg px-2 py-2 text-xs hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white" data-testid="sds-auto">
                  <ScanLine className={`mx-auto mb-0.5 size-6 ${state.auto ? 'text-[#16A34A]' : 'text-white/60'}`} />ถ่ายอัตโนมัติ: {state.auto ? 'เปิด' : 'ปิด'}
                </button>
              </div>
            </div>

            {/* side panel (desktop) / strip (mobile): this session's sheets */}
            <aside className="border-t border-white/10 px-3 py-2 lg:w-64 lg:border-l lg:border-t-0 lg:p-4" aria-label="สรุปการสแกนรอบนี้">
              <Counts shots={shots} counts={counts} dark />
              <p className="mt-3 hidden text-xs leading-relaxed text-white/60 lg:block">วางกระดาษบนพื้นเรียบสีตัดกับกระดาษ ให้เห็นสี่เหลี่ยมดำครบสี่มุม กรอบจะเป็นสีเขียวเมื่อภาพพร้อม ภาพที่ถ่ายยังไม่ถูกส่งตรวจจนกว่าครูจะยืนยัน</p>
            </aside>
          </div>
        )}
        <input ref={gallery} type="file" accept="image/jpeg,image/png" hidden data-testid="sds-gallery-input" onChange={(e) => { void fromGallery(e.target.files?.[0]); e.target.value = '' }} />
      </DialogContent>
    </Dialog>
  )
}

function Pill({ colour, label, strong, testId }: { colour: string; label: string; strong?: boolean; testId?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border border-white/15 px-2 py-0.5 ${strong ? 'font-semibold' : ''}`} data-testid={testId}>
      <span className="size-2 rounded-full" style={{ background: colour }} aria-hidden />{label}
    </span>
  )
}

/** the four corner brackets shown while no paper is outlined yet */
function CornerGuides({ w, h, colour }: { w: number; h: number; colour: string }) {
  const m = Math.min(w, h) * 0.07; const l = Math.min(w, h) * 0.12
  const corners: [number, number, number, number][] = [[m, m, 1, 1], [w - m, m, -1, 1], [w - m, h - m, -1, -1], [m, h - m, 1, -1]]
  return <>{corners.map(([x, y, sx, sy], i) => <path key={i} d={`M ${x + sx * l} ${y} L ${x} ${y} L ${x} ${y + sy * l}`} fill="none" stroke={colour} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />)}</>
}

function Counts({ shots, counts, dark }: { shots: number; counts: ScanCounts; dark?: boolean }) {
  const cell = (label: string, value: number, testId: string) => (
    <div className={`rounded-lg px-2 py-1.5 text-center ${dark ? 'bg-white/5' : 'border border-border bg-muted/40'}`}>
      <p className="text-base font-semibold tabular-nums leading-tight" data-testid={testId}>{value}</p>
      <p className={`text-[10px] leading-tight ${dark ? 'text-white/60' : 'text-muted-foreground'}`}>{label}</p>
    </div>
  )
  return (
    <div className="grid w-full max-w-md grid-cols-5 gap-1.5 lg:grid-cols-2" data-testid="sds-counts">
      {cell('ถ่ายแล้ว', shots, 'sds-count-shots')}{cell('รออ่าน', counts.waiting, 'sds-count-waiting')}{cell('อ่านได้', counts.read, 'sds-count-read')}
      {cell('ต้องตรวจทาน', counts.review, 'sds-count-review')}{cell('อ่านไม่ได้', counts.unreadable, 'sds-count-unreadable')}
    </div>
  )
}
