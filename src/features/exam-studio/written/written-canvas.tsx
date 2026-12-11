import { useMemo, useRef, useState, type DragEvent as ReactDragEvent, type PointerEvent as ReactPointerEvent } from 'react'

import { cn } from '@/lib/utils'

import { qrMatrix } from '../omr/sheet-code'
import { faceFor, SLANT } from './fonts'
import { insertIndexAt, PT_MM, type DocLayout, type PageLayout, type PlacedBlock, type Prim } from './layout'
import { BLOCK_LABELS, findBlock, type Block, type BlockType, type WrittenDoc } from './model'
import { PREVIEW_SHEET_CODE, writtenQrPayload } from './sheet-code'
import { DND_TYPE, resizeHeightPatch } from './canvas-util'
import { CSS_FAMILY, type WrittenKit } from './written-assets'

/**
 * The paper on screen. Every page is an SVG whose user units are millimetres, drawn from the same
 * primitives as the PDF. On top of each block lies a transparent hit area for selecting, dragging
 * (up/down = reorder, sideways = indent) and resizing by the handles.
 */
const SKEW = -(Math.atan(SLANT) * 180) / Math.PI
const SNAP = 1.5
const SOUTH: BlockType[] = ['box', 'drawing', 'image', 'map', 'question', 'lines', 'table']
const round1 = (n: number) => Math.round(n * 10) / 10

const SAMPLE: Record<string, string> = { name: '', room: '', number: '', studentCode: '', sheetCode: 'ตัวอย่าง — ห้ามใช้สอบ' }

function PrimView({ p, page, kit, images }: { p: Prim; page: number; kit: WrittenKit; images: Record<string, string> }) {
  switch (p.t) {
    case 'text':
    case 'field': {
      const s = p.t === 'text' ? p.text : SAMPLE[p.field]
      if (!s) return null
      const { slant } = faceFor(p.family, p.style)
      const bold = p.style === 'bold' || p.style === 'bolditalic'
      const italic = !slant && (p.style === 'italic' || p.style === 'bolditalic')
      const size = p.size * PT_MM
      const color = p.t === 'text' ? p.color : '#555555'
      return (
        <text x={p.x} y={p.y} fontSize={size} fontFamily={`'${CSS_FAMILY[p.family]}'`} fontWeight={bold ? 700 : 400} fontStyle={italic ? 'italic' : 'normal'} fill={color}
          textAnchor={p.align === 'left' ? 'start' : p.align === 'center' ? 'middle' : 'end'} textDecoration={p.t === 'text' && p.underline ? 'underline' : undefined}
          transform={slant ? `translate(${p.x} ${p.y}) skewX(${SKEW}) translate(${-p.x} ${-p.y})` : undefined} style={{ whiteSpace: 'pre' }}>{s}</text>
      )
    }
    case 'line': { const g = Math.round(p.gray * 255); return <line x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} stroke={`rgb(${g},${g},${g})`} strokeWidth={p.width} strokeDasharray={p.dash ? p.dash.join(' ') : undefined} /> }
    case 'rect': { const g = Math.round(p.gray * 255); return <rect x={p.x} y={p.y} width={p.w} height={p.h} fill="none" stroke={`rgb(${g},${g},${g})`} strokeWidth={p.width} /> }
    case 'mark': return <rect x={p.x} y={p.y} width={p.size} height={p.size} fill="#000" />
    case 'image': return images[p.path]
      ? <image href={images[p.path]} x={p.x} y={p.y} width={p.w} height={p.h} preserveAspectRatio="none" />
      : <g><rect x={p.x} y={p.y} width={p.w} height={p.h} fill="#f1f5f9" stroke="#94a3b8" strokeWidth={0.3} strokeDasharray="2 1.5" /><text x={p.x + p.w / 2} y={p.y + p.h / 2 + 1.2} fontSize={3.6} textAnchor="middle" fill="#64748b" fontFamily={`'${CSS_FAMILY.sarabun}'`}>{p.path ? 'กำลังโหลดรูปภาพ…' : 'ยังไม่ได้เลือกรูปภาพ'}</text></g>
    case 'qr': return <QrView x={p.x} y={p.y} size={p.size} page={page} kit={kit} />
  }
}

function QrView({ x, y, size, page, kit }: { x: number; y: number; size: number; page: number; kit: WrittenKit }) {
  const path = useMemo(() => {
    const m = qrMatrix(kit.qrCreate, writtenQrPayload(PREVIEW_SHEET_CODE, page + 1))
    const cell = size / m.length
    let d = ''
    m.forEach((row, r) => row.forEach((on, c) => { if (on) d += `M${round4(x + c * cell)} ${round4(y + r * cell)}h${round4(cell)}v${round4(cell)}h${round4(-cell)}z` }))
    return d
  }, [kit, page, size, x, y])
  return <path d={path} fill="#000" data-testid="written-qr" />
}
const round4 = (n: number) => Math.round(n * 10000) / 10000

export interface CanvasProps {
  doc: WrittenDoc
  layout: DocLayout
  kit: WrittenKit
  /** screen pixels per millimetre */
  zoom: number
  selection: string[]
  images: Record<string, string>
  grid: boolean
  margins: boolean
  readOnly?: boolean
  onSelect: (ids: string[]) => void
  onMove: (ids: string[], index: number) => void
  onPatch: (id: string, patch: Partial<Block>) => void
  onInsert: (type: BlockType, index: number) => void
  pageRef?: (index: number, el: HTMLDivElement | null) => void
}

type DragKind = 'move' | 'e' | 's'
interface DragState { kind: DragKind; id: string; page: number; x0: number; y0: number; dx: number; dy: number; active: boolean; overPage: number; overY: number }

export function WrittenCanvas(props: CanvasProps) {
  const { doc, layout, kit, zoom, selection, images, grid, margins, readOnly } = props
  const [drag, setDrag] = useState<DragState | null>(null)
  const [dropAt, setDropAt] = useState<{ page: number; y: number } | null>(null)
  const svgs = useRef(new Map<number, SVGSVGElement>())

  const toMm = (page: number, clientX: number, clientY: number) => {
    const r = svgs.current.get(page)?.getBoundingClientRect()
    return r ? { x: (clientX - r.left) / zoom, y: (clientY - r.top) / zoom } : { x: 0, y: 0 }
  }
  const pageUnder = (clientX: number, clientY: number, fallback: number) => {
    for (const [i, el] of svgs.current) {
      const r = el.getBoundingClientRect()
      if (clientY >= r.top && clientY <= r.bottom && clientX >= r.left - 40 && clientX <= r.right + 40) return i
    }
    return fallback
  }
  /** y (mm) of the line that shows where an insertion at (page, y) lands */
  const insertLineY = (page: PageLayout, y: number) => {
    let line = page.content.y
    for (const b of page.blocks) if (b.y + b.h / 2 < y) line = Math.max(line, b.y + b.h + 1)
    return Math.min(line, page.content.y + page.content.h)
  }

  const begin = (kind: DragKind, b: PlacedBlock, e: ReactPointerEvent) => {
    if (readOnly || e.button !== 0) return
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    if (kind === 'move') {
      if (e.shiftKey || e.metaKey || e.ctrlKey) props.onSelect(selection.includes(b.id) ? selection.filter((i) => i !== b.id) : [...selection, b.id])
      else if (!selection.includes(b.id)) props.onSelect([b.id])
    }
    const p = toMm(b.page, e.clientX, e.clientY)
    setDrag({ kind, id: b.id, page: b.page, x0: p.x, y0: p.y, dx: 0, dy: 0, active: kind !== 'move', overPage: b.page, overY: p.y })
  }
  const track = (e: ReactPointerEvent) => {
    if (!drag) return
    const p = toMm(drag.page, e.clientX, e.clientY)
    const dx = p.x - drag.x0
    const dy = p.y - drag.y0
    const overPage = pageUnder(e.clientX, e.clientY, drag.page)
    const over = toMm(overPage, e.clientX, e.clientY)
    setDrag({ ...drag, dx, dy, active: drag.active || Math.hypot(dx, dy) * zoom > 4, overPage, overY: over.y })
  }

  /** what the drag would do if released now */
  const outcome = (d: DragState) => {
    const page = layout.pages[d.page]
    const placed = page?.blocks.find((b) => b.id === d.id && !b.continued) ?? page?.blocks.find((b) => b.id === d.id)
    const block = findBlock(doc, d.id)
    if (!page || !placed || !block) return null
    const c = page.content
    if (d.kind === 'e') {
      let w = Math.round(placed.w + d.dx)
      w = Math.max(20, Math.min(w, c.x + c.w - placed.x))
      const full = c.x + c.w - (placed.x + w) < SNAP
      return { type: 'resize' as const, placed, patch: { w: full ? 0 : w } as Partial<Block>, box: { x: placed.x, y: placed.y, w: full ? c.x + c.w - placed.x : w, h: placed.h }, guide: full ? c.x + c.w : null }
    }
    if (d.kind === 's') {
      const patch = resizeHeightPatch(block, placed.h, d.dy)
      return patch ? { type: 'resize' as const, placed, patch, box: { x: placed.x, y: placed.y, w: placed.w, h: Math.max(4, placed.h + d.dy) }, guide: null } : null
    }
    const outside = d.overPage !== d.page || d.overY < placed.y - 1 || d.overY > placed.y + placed.h + 1
    if (outside) return { type: 'reorder' as const, placed, page: d.overPage, y: d.overY }
    // sideways: indent, snapping to the margins, the centre and the left edges of the other blocks
    let x = placed.x - c.x + d.dx
    let guide: number | null = null
    const candidates: [number, number][] = [[0, c.x], [(c.w - placed.w) / 2, c.x + c.w / 2], [c.w - placed.w, c.x + c.w]]
    for (const o of page.blocks) if (o.id !== d.id) candidates.push([o.x - c.x, o.x])
    for (const [cx, gx] of candidates) if (Math.abs(x - cx) < SNAP) { x = cx; guide = gx; break }
    if (guide === null) x = Math.round(x)
    x = Math.max(0, Math.min(round1(x), c.w - 20))
    return { type: 'indent' as const, placed, patch: { x } as Partial<Block>, box: { x: c.x + x, y: placed.y, w: Math.min(placed.w, c.w - x), h: placed.h }, guide }
  }

  const finish = () => {
    if (!drag) return
    const d = drag
    setDrag(null)
    if (!d.active) return
    const o = outcome(d)
    if (!o) return
    if (o.type === 'reorder') {
      const ids = selection.includes(d.id) ? selection : [d.id]
      props.onMove(ids, insertIndexAt(doc, layout, o.page, o.y))
    } else if (o.type === 'indent') {
      if (Math.abs((o.patch as { x: number }).x - (findBlock(doc, d.id)?.x ?? 0)) >= 0.5) props.onPatch(d.id, o.patch)
    } else props.onPatch(d.id, o.patch)
  }

  const live = drag?.active ? outcome(drag) : null

  const onDragOver = (page: PageLayout, e: ReactDragEvent) => {
    if (readOnly || !e.dataTransfer.types.includes(DND_TYPE)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    setDropAt({ page: page.index, y: toMm(page.index, e.clientX, e.clientY).y })
  }
  const onDrop = (page: PageLayout, e: ReactDragEvent) => {
    const type = e.dataTransfer.getData(DND_TYPE) as BlockType
    setDropAt(null)
    if (readOnly || !type || !(type in BLOCK_LABELS)) return
    e.preventDefault()
    props.onInsert(type, insertIndexAt(doc, layout, page.index, toMm(page.index, e.clientX, e.clientY).y))
  }

  return (
    <div className="flex flex-col items-center gap-6" data-testid="written-canvas">
      {layout.pages.map((page) => {
        const c = page.content
        const lineAt = live?.type === 'reorder' && live.page === page.index ? insertLineY(page, live.y) : dropAt?.page === page.index ? insertLineY(page, dropAt.y) : null
        return (
          <div key={page.index} ref={(el) => props.pageRef?.(page.index, el)} data-testid="written-page" data-page={page.index} className="relative shrink-0 bg-white shadow-elevated ring-1 ring-black/10"
            style={{ width: page.w * zoom, height: page.h * zoom }} onDragOver={(e) => onDragOver(page, e)} onDragLeave={() => setDropAt(null)} onDrop={(e) => onDrop(page, e)}>
            <svg ref={(el) => { if (el) svgs.current.set(page.index, el); else svgs.current.delete(page.index) }} viewBox={`0 0 ${page.w} ${page.h}`} width={page.w * zoom} height={page.h * zoom}
              className="block select-none" role="img" aria-label={`หน้า ${page.index + 1} จาก ${layout.pages.length}`} onPointerDown={() => { if (!readOnly) props.onSelect([]) }}>
              {grid && (
                <g data-testid="written-grid" stroke="#bfdbfe" strokeWidth={0.1}>
                  {Array.from({ length: Math.floor(c.w / 5) + 1 }, (_, i) => <line key={`v${i}`} x1={c.x + i * 5} y1={c.y} x2={c.x + i * 5} y2={c.y + c.h} />)}
                  {Array.from({ length: Math.floor(c.h / 5) + 1 }, (_, i) => <line key={`h${i}`} x1={c.x} y1={c.y + i * 5} x2={c.x + c.w} y2={c.y + i * 5} />)}
                </g>
              )}
              {margins && <rect data-testid="written-margins" x={c.x} y={c.y} width={c.w} height={c.h} fill="none" stroke="#60a5fa" strokeWidth={0.2} strokeDasharray="1.5 1.5" />}
              <g>{page.furniture.map((p, i) => <PrimView key={i} p={p} page={page.index} kit={kit} images={images} />)}</g>
              {page.blocks.map((b, bi) => {
                const selected = selection.includes(b.id)
                const block = findBlock(doc, b.id)
                return (
                  <g key={`${b.id}-${bi}`} data-block={b.id} data-type={b.type}>
                    {b.prims.map((p, i) => <PrimView key={i} p={p} page={page.index} kit={kit} images={images} />)}
                    {b.type === 'break' && !readOnly && <g><line x1={c.x} y1={b.y + b.h / 2} x2={c.x + c.w} y2={b.y + b.h / 2} stroke="#2563eb" strokeWidth={0.25} strokeDasharray="2 1.5" /><text x={c.x + c.w / 2} y={b.y + b.h / 2 - 0.8} fontSize={3} textAnchor="middle" fill="#2563eb" fontFamily={`'${CSS_FAMILY.sarabun}'`}>ขึ้นหน้าใหม่</text></g>}
                    {!readOnly && (
                      <rect data-testid="written-block" data-block-id={b.id} data-selected={selected || undefined} x={b.x - 0.8} y={b.y - 0.8} width={b.w + 1.6} height={Math.max(b.h, 3) + 1.6} rx={0.8}
                        fill={selected ? 'rgba(37,99,235,0.06)' : 'transparent'} stroke={selected ? '#2563eb' : 'transparent'} strokeWidth={0.35}
                        className={cn('cursor-grab', !selected && 'hover:stroke-[#93c5fd]')} style={{ touchAction: selected ? 'none' : 'auto' }}
                        onPointerDown={(e) => begin('move', b, e)} onPointerMove={track} onPointerUp={finish} onPointerCancel={() => setDrag(null)}>
                        <title>{BLOCK_LABELS[b.type]}</title>
                      </rect>
                    )}
                    {!readOnly && selected && selection.length === 1 && !b.continued && b.type !== 'break' && (
                      <>
                        <rect data-testid="written-handle-e" x={b.x + b.w - 0.4} y={b.y + Math.max(b.h, 3) / 2 - 2.5} width={2.4} height={5} rx={0.6} fill="#2563eb" className="cursor-ew-resize" style={{ touchAction: 'none' }}
                          onPointerDown={(e) => begin('e', b, e)} onPointerMove={track} onPointerUp={finish} onPointerCancel={() => setDrag(null)}><title>ปรับความกว้าง</title></rect>
                        {block && SOUTH.includes(b.type) && !(block.type === 'question' && block.answer === 'none') && (
                          <rect data-testid="written-handle-s" x={b.x + b.w / 2 - 2.5} y={b.y + b.h - 0.4} width={5} height={2.4} rx={0.6} fill="#2563eb" className="cursor-ns-resize" style={{ touchAction: 'none' }}
                            onPointerDown={(e) => begin('s', b, e)} onPointerMove={track} onPointerUp={finish} onPointerCancel={() => setDrag(null)}><title>ปรับความสูง</title></rect>
                        )}
                      </>
                    )}
                  </g>
                )
              })}
              {live && live.type !== 'reorder' && live.placed.page === page.index && (
                <g pointerEvents="none">
                  <rect x={live.box.x} y={live.box.y} width={live.box.w} height={live.box.h} fill="rgba(37,99,235,0.08)" stroke="#2563eb" strokeWidth={0.3} strokeDasharray="1.5 1" />
                  {live.guide !== null && <line data-testid="written-guide" x1={live.guide} y1={c.y} x2={live.guide} y2={c.y + c.h} stroke="#f43f5e" strokeWidth={0.25} strokeDasharray="2 1" />}
                  <text x={live.box.x + 1} y={live.box.y - 1.2} fontSize={3} fill="#1d4ed8" fontFamily={`'${CSS_FAMILY.sarabun}'`}>
                    {live.type === 'indent' ? `ห่างขอบซ้าย ${round1(live.box.x - c.x)} มม.` : `${round1(live.box.w)} × ${round1(live.box.h)} มม.`}
                  </text>
                </g>
              )}
              {lineAt !== null && <line data-testid="written-insert-line" x1={c.x} y1={lineAt} x2={c.x + c.w} y2={lineAt} stroke="#2563eb" strokeWidth={0.6} pointerEvents="none" />}
            </svg>
            <span className="pointer-events-none absolute -top-5 left-0 text-xs text-muted-foreground">หน้า {page.index + 1}/{layout.pages.length}</span>
          </div>
        )
      })}
    </div>
  )
}
