import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, Crop, RefreshCcw, SwitchCamera, Undo2, Zap, ZapOff } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { ScanContext } from '@/services/exam-scan-service'
import { loadCv, type Pt, type RgbaImage } from '../engine'
import type { ScanProfile } from '../profiles'
import { enhanceForDisplay } from './enhance'
import { warpQuad } from './manual'
import { useDocScanner } from './use-doc-scanner'

/**
 * Smart Document Scanner: live camera with the real reader probing the preview — the paper is
 * outlined as soon as the engine can read it, concrete advice is shown while it cannot, and a
 * good, still frame is captured by itself (with a visible countdown; the shutter button always
 * works too). When auto detection cannot find the sheet, the teacher can take the photo anyway
 * and drag the four corners herself — that straightened image still goes through every reader
 * validation. Nothing leaves the device here.
 */
export function ScannerDialog({ open, onOpenChange, onShot, context, profile }: {
  open: boolean; onOpenChange: (o: boolean) => void; onShot: (file: File) => void
  context: ScanContext | null; profile: ScanProfile
}) {
  const [manual, setManual] = useState<{ image: RgbaImage; url: string } | null>(null)
  const { video, state, shoot, setAuto, toggleTorch, switchCamera, scalePoints } = useDocScanner(open && !manual, context, profile, onShot)
  const box = useRef<HTMLDivElement>(null)
  const [drawn, setDrawn] = useState({ w: 0, h: 0 })

  useEffect(() => {
    if (!open || !box.current) return
    const ob = new ResizeObserver(() => { const b = box.current; if (b) setDrawn({ w: b.clientWidth, h: b.clientHeight }) })
    ob.observe(box.current)
    return () => ob.disconnect()
  }, [open, manual])
  useEffect(() => () => { if (manual) URL.revokeObjectURL(manual.url) }, [manual])

  const toManual = useCallback(async () => {
    const v = video.current
    if (!v || !v.videoWidth) return
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(v, 0, 0)
    const d = ctx.getImageData(0, 0, c.width, c.height)
    const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/jpeg', 0.92))
    c.width = 0; c.height = 0
    if (blob) setManual({ image: { data: d.data, width: d.width, height: d.height }, url: URL.createObjectURL(blob) })
  }, [video])

  const v = state.verdict
  const statusText = manual ? 'ลากมุมทั้งสี่ให้ตรงกับมุมกระดาษ'
    : !state.ready ? 'กำลังเปิดกล้อง…'
    : state.engine === 'loading' ? 'กำลังเตรียมตัวอ่าน…'
    : state.engine === 'failed' ? 'ตัวอ่านแบบไลฟ์ใช้ไม่ได้ ยังถ่ายเองได้ตามปกติ'
    : !v ? 'กำลังมองหากระดาษ…'
    : state.countdownLeft !== null ? `ถ่ายอัตโนมัติใน ${Math.ceil(state.countdownLeft / 1000)} วิ ถือนิ่ง ๆ`
    : v.tips[0]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-2xl max-sm:left-0 max-sm:top-0 max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:flex max-sm:flex-col max-sm:gap-3 max-sm:rounded-none max-sm:border-0 max-sm:p-3 max-sm:pt-4" data-testid="scan-camera">
        <DialogHeader>
          <DialogTitle>ถ่ายภาพกระดาษคำตอบ</DialogTitle>
          <DialogDescription className="max-sm:sr-only">
            {manual ? 'ระบบจะยืดภาพตามกรอบที่เลือก แล้วตรวจสี่เหลี่ยมมุมกระดาษและ QR ตามปกติอีกครั้ง' : 'เล็งให้เห็นทั้งแผ่น ระบบจะจับขอบกระดาษ แนะนำการจัดวาง และถ่ายให้เองเมื่อภาพพร้อม'}
          </DialogDescription>
        </DialogHeader>

        {state.cameraError ? (
          <p className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" role="alert" data-testid="scan-camera-error">{state.cameraError}</p>
        ) : manual ? (
          <CornerEditor still={manual} onUse={(f) => { setManual(null); onShot(f) }} onBack={() => setManual(null)} />
        ) : (
          <div ref={box} className="relative overflow-hidden rounded-xl bg-black">
            <video ref={video} playsInline muted className="block max-h-[60dvh] w-full object-contain max-sm:max-h-[58dvh]" />
            {v && drawn.w > 0 ? (
              <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${drawn.w} ${drawn.h}`} data-testid="sds-overlay" data-status={v.status}>
                {v.outlines.map((o, i) => (
                  <polygon key={i} points={scalePoints(o, drawn.w, drawn.h).map((p) => `${p.x},${p.y}`).join(' ')}
                    fill={v.status === 'ready' ? 'rgba(34,197,94,0.12)' : 'rgba(250,204,21,0.10)'}
                    stroke={v.status === 'ready' ? '#22c55e' : '#facc15'} strokeWidth={3} strokeLinejoin="round" />
                ))}
                {v.status === 'searching' ? scalePoints(v.marks, drawn.w, drawn.h).map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={5} fill="none" stroke="#facc15" strokeWidth={2} />) : null}
              </svg>
            ) : null}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-3">
              <p className="text-sm font-medium text-white" aria-live="polite" data-testid="sds-status">{statusText}</p>
              {v && state.countdownLeft === null && v.tips.length > 1 ? <p className="text-xs text-white/80">{v.tips.slice(1).join(' · ')}</p> : null}
            </div>
          </div>
        )}

        {!state.cameraError && !manual ? (
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center" role="toolbar" aria-label="ตัวเลือกกล้อง">
            <Button variant={state.auto ? 'default' : 'outline'} size="sm" className="max-sm:h-10" onClick={() => setAuto(!state.auto)} aria-pressed={state.auto} data-testid="sds-auto">
              ถ่ายอัตโนมัติ{state.auto ? ': เปิด' : ': ปิด'}
            </Button>
            {state.torch !== 'unsupported' ? (
              <Button variant="outline" size="sm" className="max-sm:h-10" onClick={() => void toggleTorch()} data-testid="sds-torch">
                {state.torch === 'on' ? <ZapOff className="size-4" /> : <Zap className="size-4" />}ไฟฉาย
              </Button>
            ) : null}
            {state.cameras > 1 ? (
              <Button variant="outline" size="sm" className="max-sm:h-10" onClick={switchCamera} data-testid="sds-switch"><SwitchCamera className="size-4" />สลับกล้อง</Button>
            ) : null}
            <Button variant="outline" size="sm" className="max-sm:h-10" onClick={() => void toManual()} disabled={!state.ready} data-testid="sds-manual-frame">
              <Crop className="size-4" />ถ่ายแล้วปรับกรอบเอง
            </Button>
          </div>
        ) : null}

        <DialogFooter className="gap-2 max-sm:sticky max-sm:bottom-0 max-sm:-mx-3 max-sm:mt-auto max-sm:flex-col max-sm:border-t max-sm:border-border max-sm:bg-card max-sm:px-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:pt-2 sm:items-center sm:justify-between">
          <span className="text-sm text-muted-foreground max-sm:text-center max-sm:text-xs" aria-live="polite">
            {state.shots > 0 ? `ถ่ายแล้ว ${state.shots} ภาพ ระบบกำลังอ่านอยู่เบื้องหลัง` : 'ถ่ายได้ต่อเนื่องหลายใบ'}
          </span>
          <span className="flex gap-2 max-sm:w-full">
            <Button variant="outline" className="max-sm:h-12 max-sm:flex-1" onClick={() => onOpenChange(false)}>เสร็จ</Button>
            {!manual ? (
              <Button className="max-sm:h-12 max-sm:flex-[2] max-sm:text-base" onClick={() => void shoot()} disabled={!state.ready || !!state.cameraError} data-testid="scan-camera-shoot"><Camera className="size-4" />ถ่ายภาพ</Button>
            ) : null}
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** the four-corner editor over a captured still; confirming warps and hands the page on */
function CornerEditor({ still, onUse, onBack }: { still: { image: RgbaImage; url: string }; onUse: (file: File) => void; onBack: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const start = useCallback((): Pt[] => [
    { x: 0.08, y: 0.08 }, { x: 0.92, y: 0.08 }, { x: 0.92, y: 0.92 }, { x: 0.08, y: 0.92 },
  ], [])
  const [corners, setCorners] = useState<Pt[]>(start) // as shares of the image, 0–1
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [enhanced, setEnhanced] = useState<string | null>(null)
  const drag = useRef<number | null>(null)

  const move = useCallback((e: React.PointerEvent) => {
    if (drag.current === null || !box.current) return
    const r = box.current.getBoundingClientRect()
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
    const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))
    const i = drag.current
    setCorners((c) => c.map((p, n) => (n === i ? { x, y } : p)))
  }, [])

  const use = useCallback(async () => {
    setBusy(true); setError(null)
    try {
      const cv = await loadCv()
      const pts = corners.map((p) => ({ x: p.x * still.image.width, y: p.y * still.image.height }))
      const out = warpQuad(cv, still.image, pts)
      const c = document.createElement('canvas'); c.width = out.width; c.height = out.height
      c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(out.data), out.width, out.height), 0, 0)
      const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/jpeg', 0.92))
      c.width = 0; c.height = 0
      if (!blob) throw new Error('แปลงภาพไม่สำเร็จ')
      onUse(new File([blob], `ภาพถ่าย ปรับกรอบเอง ${Date.now().toString(36)}.jpg`, { type: 'image/jpeg' }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ยืดภาพไม่สำเร็จ ลองลากมุมใหม่')
      setBusy(false)
    }
  }, [corners, onUse, still])

  const compare = useCallback(async () => {
    if (enhanced) { URL.revokeObjectURL(enhanced); setEnhanced(null); return }
    const out = enhanceForDisplay(still.image)
    const c = document.createElement('canvas'); c.width = out.width; c.height = out.height
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(out.data), out.width, out.height), 0, 0)
    const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/jpeg', 0.9))
    c.width = 0; c.height = 0
    if (blob) setEnhanced(URL.createObjectURL(blob))
  }, [enhanced, still])
  useEffect(() => () => { if (enhanced) URL.revokeObjectURL(enhanced) }, [enhanced])

  return (
    <div className="space-y-2" data-testid="sds-corner-editor">
      <div ref={box} className="relative touch-none select-none overflow-hidden rounded-xl bg-black"
        onPointerMove={move} onPointerUp={() => { drag.current = null }} onPointerLeave={() => { drag.current = null }}>
        <img src={enhanced ?? still.url} alt="ภาพที่ถ่าย" className="block max-h-[56dvh] w-full object-contain" draggable={false} />
        <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
          <polygon points={corners.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')} fill="rgba(59,130,246,0.10)" stroke="#3b82f6" strokeWidth={0.6} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {corners.map((p, i) => (
          <button key={i} type="button" aria-label={`มุมที่ ${i + 1}`} data-testid={`sds-corner-${i}`}
            className="absolute size-7 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full border-2 border-white bg-primary/80 shadow"
            style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
            onPointerDown={(e) => { drag.current = i; (e.target as HTMLElement).setPointerCapture(e.pointerId) }} />
        ))}
      </div>
      {error ? <p className="rounded-lg border border-warning/40 bg-warning/10 p-2 text-sm" role="alert">{error}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={onBack}><Undo2 className="size-4" />ถ่ายใหม่</Button>
        <Button variant="outline" size="sm" onClick={() => setCorners(start())}><RefreshCcw className="size-4" />รีเซ็ตมุม</Button>
        <Button variant="outline" size="sm" onClick={() => void compare()} aria-pressed={!!enhanced}>{enhanced ? 'ดูภาพต้นฉบับ' : 'ดูแบบปรับแสง (เฉพาะดู)'}</Button>
        <Button size="sm" onClick={() => void use()} disabled={busy} data-testid="sds-use-crop"><Crop className="size-4" />{busy ? 'กำลังยืดภาพ…' : 'ใช้กรอบนี้'}</Button>
      </div>
      <p className="text-xs text-muted-foreground">ภาพที่ยืดแล้วยังต้องผ่านการตรวจสี่เหลี่ยมมุมกระดาษ QR และแม่แบบตามปกติ ระบบไม่เดาคำตอบจากภาพที่อ่านไม่ได้</p>
    </div>
  )
}
