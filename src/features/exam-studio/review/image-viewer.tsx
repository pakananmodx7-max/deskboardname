import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Download, Eye, EyeOff, Maximize, MoveHorizontal, RotateCw, ZoomIn, ZoomOut } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { buildGeometry, type SheetGeometry } from '../omr/geometry'
import type { QuestionRow, ViewerLayers } from './model'

// the parts every sheet shares (corner marks, orientation bar, QR): from the designer's geometry
const FRAME = buildGeometry({ questionCount: 10, choiceCount: 4, choiceStyle: 'thai', setLabels: [], columns: 'auto' })


interface View { scale: number; x: number; y: number; rot: number }

const OUTCOME_COLOUR: Record<string, string> = { correct: '#16a34a', wrong: '#dc2626', blank: '#64748b', open: '#d97706', void_full: '#7c3aed', void_drop: '#7c3aed' }

/**
 * The stored picture of a sheet, for looking only: zoom, pan, turn and overlays change the view,
 * never the picture and never the reading. When the picture is a straightened sheet the overlay is
 * drawn in the sheet's own millimetres, from the geometry of the template it was read with.
 */
export function SheetImageViewer({ url, sheetImage, geometry, page, rows, focus, layers, onLayers, onDownload, className }: {
  url: string | null
  /** true when the picture is a straightened answer sheet (overlays apply); false for a whole page */
  sheetImage: boolean
  geometry: SheetGeometry | null
  page: number
  rows: QuestionRow[]
  /** question to bring into view */
  focus: number | null
  layers: ViewerLayers
  onLayers: (l: ViewerLayers) => void
  onDownload?: () => void
  className?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  // what the teacher set by hand; while a fit is chosen the view is worked out from the pane instead
  const [manual, setManual] = useState<View>({ scale: 1, x: 0, y: 0, rot: 0 })
  const [fit, setFit] = useState<'page' | 'width' | null>('page')
  const drag = useRef<{ id: number; x: number; y: number; vx: number; vy: number } | null>(null)
  const sheet = geometry?.sheet ?? FRAME.sheet

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure); ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const fitted = useCallback((mode: 'page' | 'width', rot: number): View => {
    if (!natural || !size.w || !size.h) return { scale: 1, x: 0, y: 0, rot }
    const turned = rot % 180 !== 0
    const w = turned ? natural.h : natural.w; const h = turned ? natural.w : natural.h
    const scale = mode === 'width' ? size.w / w : Math.min(size.w / w, size.h / h)
    // fit-to-width starts at the top of the sheet
    return { scale, x: 0, y: mode === 'width' ? Math.max(0, (h * scale - size.h) / 2) : 0, rot }
  }, [natural, size.w, size.h])

  // the chosen fit holds while the pane is resized or the picture changes
  const view = useMemo(() => (fit ? fitted(fit, manual.rot) : manual), [fit, fitted, manual])

  const zoomAt = useCallback((factor: number, cx = size.w / 2, cy = size.h / 2) => {
    const scale = Math.max(0.05, Math.min(8, view.scale * factor))
    const k = scale / view.scale
    setFit(null)
    // keep the point under the cursor where it is
    setManual({ ...view, scale, x: (cx - size.w / 2) * (1 - k) + view.x * k, y: (cy - size.h / 2) * (1 - k) + view.y * k })
  }, [size.w, size.h, view])

  useEffect(() => {
    const el = box.current
    if (!el) return
    const wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top) }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [zoomAt])

  // bring a question's row to the middle, large enough to judge the marks
  const region = useMemo(() => rows.find((r) => r.q === focus)?.region ?? null, [rows, focus])
  const focusNow = focus && region && natural && sheetImage && size.w ? focus : null
  const [focusShown, setFocusShown] = useState<number | null>(null)
  if (focusNow !== focusShown) {
    setFocusShown(focusNow)
    if (focusNow && region && natural) {
      const k = natural.w / (sheet.width * 8) // stored pictures are 8 px per mm unless they were made smaller
      const cx = (region[0] + region[2] / 2) * k - natural.w / 2; const cy = (region[1] + region[3] / 2) * k - natural.h / 2
      const scale = Math.max(view.scale, Math.min(3, (size.w * 0.8) / (region[2] * k)))
      const a = (view.rot * Math.PI) / 180
      const rx = cx * Math.cos(a) - cy * Math.sin(a); const ry = cx * Math.sin(a) + cy * Math.cos(a)
      setFit(null)
      setManual({ ...view, scale, x: -rx * scale, y: -ry * scale })
    }
  }

  const key = (e: React.KeyboardEvent) => {
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomAt(1.25) }
    else if (e.key === '-') { e.preventDefault(); zoomAt(0.8) }
    else if (e.key === '0') { e.preventDefault(); setFit('page') }
    else if (e.key.startsWith('Arrow')) {
      e.preventDefault(); setFit(null)
      const d = 60
      setManual({ ...view, x: view.x + (e.key === 'ArrowLeft' ? d : e.key === 'ArrowRight' ? -d : 0), y: view.y + (e.key === 'ArrowUp' ? d : e.key === 'ArrowDown' ? -d : 0) })
    }
  }

  const tool = 'h-9 px-2.5'
  const bubbles = useMemo(() => (geometry?.pages.find((p) => p.page === page) ?? geometry?.pages[0])?.bubbles ?? [], [geometry, page])
  const byQ = useMemo(() => new Map(rows.map((r) => [r.q, r])), [rows])
  const m = FRAME.marks

  return (
    <div className={cn('flex min-h-0 flex-col rounded-2xl border border-border bg-card shadow-soft', className)} data-testid="review-viewer">
      <div className="flex flex-wrap items-center gap-1 border-b border-border p-2" role="toolbar" aria-label="เครื่องมือดูภาพ">
        <Button size="sm" variant="outline" className={tool} onClick={() => zoomAt(1.25)} aria-label="ขยาย" title="ขยาย (+)" data-testid="viewer-zoom-in"><ZoomIn className="size-4" /></Button>
        <Button size="sm" variant="outline" className={tool} onClick={() => zoomAt(0.8)} aria-label="ย่อ" title="ย่อ (-)" data-testid="viewer-zoom-out"><ZoomOut className="size-4" /></Button>
        <Button size="sm" variant={fit === 'width' ? 'default' : 'outline'} className={tool} onClick={() => setFit('width')} aria-pressed={fit === 'width'} title="พอดีความกว้าง" data-testid="viewer-fit-width"><MoveHorizontal className="size-4" /><span className="hidden xl:inline">พอดีกว้าง</span></Button>
        <Button size="sm" variant={fit === 'page' ? 'default' : 'outline'} className={tool} onClick={() => setFit('page')} aria-pressed={fit === 'page'} title="พอดีหน้า (0)" data-testid="viewer-fit-page"><Maximize className="size-4" /><span className="hidden xl:inline">พอดีหน้า</span></Button>
        <Button size="sm" variant="outline" className={tool} onClick={() => { const rot = (view.rot + 90) % 360; setManual(fit ? fitted(fit, rot) : { ...view, rot, x: 0, y: 0 }) }} aria-label="หมุนภาพ 90 องศา" title="หมุนภาพ (เฉพาะการดู)" data-testid="viewer-rotate"><RotateCw className="size-4" /></Button>
        <span className="mx-1 text-xs tabular-nums text-muted-foreground" data-testid="viewer-zoom">{natural ? `${Math.round(view.scale * 100)}%` : ''}</span>
        {sheetImage && (
          <div className="flex flex-wrap items-center gap-1">
            <Button size="sm" variant={layers.answers ? 'default' : 'outline'} className={tool} aria-pressed={layers.answers} onClick={() => onLayers({ ...layers, answers: !layers.answers })} title="แสดงหรือซ่อนผลที่ตรวจพบ" data-testid="viewer-layer-answers">{layers.answers ? <Eye className="size-4" /> : <EyeOff className="size-4" />}ผลอ่าน</Button>
            <Button size="sm" variant={layers.bubbles ? 'default' : 'outline'} className={tool} aria-pressed={layers.bubbles} onClick={() => onLayers({ ...layers, bubbles: !layers.bubbles })} data-testid="viewer-layer-bubbles">ตำแหน่งวง</Button>
            <Button size="sm" variant={layers.marks ? 'default' : 'outline'} className={tool} aria-pressed={layers.marks} onClick={() => onLayers({ ...layers, marks: !layers.marks })} data-testid="viewer-layer-marks">เครื่องหมายมุม</Button>
            <Button size="sm" variant={layers.qr ? 'default' : 'outline'} className={tool} aria-pressed={layers.qr} onClick={() => onLayers({ ...layers, qr: !layers.qr })} data-testid="viewer-layer-qr">QR</Button>
          </div>
        )}
        {onDownload && <Button size="sm" variant="ghost" className={cn(tool, 'ml-auto')} onClick={onDownload} title="ดาวน์โหลดภาพต้นฉบับที่เก็บไว้" data-testid="viewer-download"><Download className="size-4" /><span className="hidden sm:inline">ดาวน์โหลด</span></Button>}
      </div>
      <div
        ref={box} tabIndex={0} onKeyDown={key} role="application" aria-label="ภาพกระดาษคำตอบ ลากเพื่อเลื่อน ใช้ล้อเมาส์หรือปุ่ม + − เพื่อย่อขยาย"
        className="relative min-h-0 flex-1 cursor-grab touch-none select-none overflow-hidden rounded-b-2xl bg-muted/60 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 active:cursor-grabbing"
        onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, vx: view.x, vy: view.y } }}
        onPointerMove={(e) => { const d = drag.current; if (!d || d.id !== e.pointerId) return; setFit(null); setManual({ ...view, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y }) }}
        onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
        data-testid="viewer-stage" data-rot={view.rot}
      >
        {!url ? <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">ไม่มีภาพของกระดาษใบนี้เก็บไว้</p> : (
          <div className="absolute left-1/2 top-1/2" style={{ width: natural?.w ?? 0, height: natural?.h ?? 0, transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) rotate(${view.rot}deg) scale(${view.scale})`, transformOrigin: 'center', visibility: natural ? 'visible' : 'hidden' }}>
            <img src={url} alt="ภาพกระดาษคำตอบที่สแกน" draggable={false} className="block max-w-none" style={{ width: natural?.w, height: natural?.h }}
              onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} data-testid="viewer-image" />
            {sheetImage && natural && (
              <svg viewBox={`0 0 ${sheet.width} ${sheet.height}`} className="pointer-events-none absolute inset-0 size-full" aria-hidden data-testid="viewer-overlay">
                {layers.marks && (
                  <g fill="none" stroke="#2563eb" strokeWidth={0.5} data-testid="overlay-marks">
                    {[m.tl, m.tr, m.br, m.bl].map((c, i) => <rect key={i} x={c.x - m.size / 2 - 0.6} y={c.y - m.size / 2 - 0.6} width={m.size + 1.2} height={m.size + 1.2} />)}
                    <rect x={m.orientation.x - 0.6} y={m.orientation.y - 0.6} width={m.orientation.w + 1.2} height={m.orientation.h + 1.2} strokeDasharray="1.2 0.8" />
                  </g>
                )}
                {layers.qr && <rect x={FRAME.qr.x - FRAME.qr.quiet} y={FRAME.qr.y - FRAME.qr.quiet} width={FRAME.qr.size + FRAME.qr.quiet * 2} height={FRAME.qr.size + FRAME.qr.quiet * 2} fill="none" stroke="#9333ea" strokeWidth={0.5} data-testid="overlay-qr" />}
                {layers.bubbles && geometry && (
                  <g fill="none" stroke="#0ea5e9" strokeWidth={0.25} data-testid="overlay-bubbles">
                    {bubbles.map((b) => <circle key={`${b.q}-${b.c}`} cx={b.x} cy={b.y} r={geometry.bubbleRadius + 0.35} />)}
                  </g>
                )}
                {layers.answers && geometry && (
                  <g data-testid="overlay-answers">
                    {bubbles.map((b) => {
                      const row = byQ.get(b.q)
                      if (!row) return null
                      const answer = row.corrected ?? (row.read !== null && row.read > 0 ? row.read : null)
                      const colour = row.open ? OUTCOME_COLOUR.open : OUTCOME_COLOUR[row.outcome ?? ''] ?? '#2563eb'
                      // the answer in force gets a solid ring; what the machine pointed to on an open question a dashed one
                      if (answer !== null && answer > 0 && b.c === answer - 1) return <circle key={`${b.q}-${b.c}`} cx={b.x} cy={b.y} r={geometry.bubbleRadius + 0.7} fill="none" stroke={colour} strokeWidth={0.6} />
                      if (row.open && row.fill[b.c] !== undefined && row.fill[b.c] > 0.15) return <circle key={`${b.q}-${b.c}`} cx={b.x} cy={b.y} r={geometry.bubbleRadius + 0.7} fill="none" stroke={colour} strokeWidth={0.5} strokeDasharray="1 0.7" />
                      return null
                    })}
                    {rows.filter((r) => r.open && r.region).map((r) => <rect key={r.q} x={r.region![0] / 8} y={r.region![1] / 8} width={r.region![2] / 8} height={r.region![3] / 8} rx={1} fill="#f59e0b" fillOpacity={0.12} stroke="#d97706" strokeWidth={0.3} />)}
                  </g>
                )}
                {focus !== null && region && <rect x={region[0] / 8 - 0.6} y={region[1] / 8 - 0.6} width={region[2] / 8 + 1.2} height={region[3] / 8 + 1.2} rx={1.2} fill="none" stroke="#2563eb" strokeWidth={0.7} data-testid="overlay-focus" />}
              </svg>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
