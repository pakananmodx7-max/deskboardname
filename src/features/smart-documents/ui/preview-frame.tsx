import { FileDown, Image as ImageIcon, Minus, Plus, SplitSquareHorizontal } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * The frame around a document view. It makes clear WHICH of the three the
 * user is looking at, because only one of them is the real file:
 *
 *   structure  — a structural preview drawn from the data (fast, approximate)
 *   original   — the template's own source file, unchanged
 *   rendered   — pages from a renderer (the user's Word, or a service)
 *
 * No renderer is connected yet, so "rendered" explains that and offers the
 * DOCX download instead of showing something that only looks like a render.
 */

export type PreviewMode = 'structure' | 'original' | 'rendered'

export interface PreviewFrameProps {
  mode: PreviewMode
  onModeChange: (mode: PreviewMode) => void
  /** the structural preview */
  children: ReactNode
  /** page images of the template's source, when it has one */
  originalPages?: string[]
  /** result of a renderer; absent = not available */
  renderedPages?: string[]
  rendererName?: string | null
  onExportDocx?: () => void
  canExportDocx?: boolean
  exportNote?: string | null
}

const MODES: [PreviewMode, string][] = [
  ['structure', 'ตัวอย่างโครงสร้าง'],
  ['original', 'ต้นฉบับ'],
  ['rendered', 'ผลลัพธ์จริง'],
]

export function PreviewFrame({ mode, onModeChange, children, originalPages = [], renderedPages = [], rendererName, onExportDocx, canExportDocx, exportNote }: PreviewFrameProps) {
  const [zoom, setZoom] = useState(1)
  const [page, setPage] = useState(0)
  const pages = mode === 'original' ? originalPages : mode === 'rendered' ? renderedPages : []
  const available = (m: PreviewMode) => (m === 'structure' ? true : m === 'original' ? originalPages.length > 0 : renderedPages.length > 0)
  const current = Math.min(page, Math.max(0, pages.length - 1))

  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-testid="preview-frame">
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="มุมมองเอกสาร" className="flex rounded-full bg-muted p-1">
          {MODES.map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={mode === key} onClick={() => onModeChange(key)}
              className={cn('rounded-full px-2.5 py-1 text-xs font-medium transition-colors', mode === key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground', !available(key) && 'opacity-60')}>
              {label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="ย่อ-ขยาย">
          <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="ย่อ" disabled={zoom <= 0.6} onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.1).toFixed(2)))}><Minus /></Button>
          <span className="w-10 text-center text-xs tabular-nums text-muted-foreground">{Math.round(zoom * 100)}%</span>
          <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="ขยาย" disabled={zoom >= 1.6} onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)))}><Plus /></Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {mode === 'structure' && (
          <>
            <div style={zoom === 1 ? undefined : { zoom }}>{children}</div>
            <p className="mx-auto mt-2 max-w-[640px] text-center text-[11px] text-muted-foreground">
              ตัวอย่างแบบโครงสร้างจากข้อมูล — <strong>ไม่ใช่</strong>การจัดหน้าจริงของไฟล์ ดู “ผลลัพธ์จริง” หรือส่งออกไฟล์ Word เพื่อดูหน้าจริง
            </p>
          </>
        )}

        {mode === 'original' && (
          originalPages.length === 0 ? (
            <Empty icon={ImageIcon} title="แม่แบบนี้ไม่มีไฟล์ต้นฉบับ" detail="แม่แบบที่สร้างในระบบ (native) ไม่มีไฟล์ตั้งต้นให้เทียบ — แม่แบบที่นำเข้าจาก Word/Excel/PDF จะแสดงต้นฉบับที่นี่" />
          ) : (
            <PageView pages={originalPages} page={current} onPage={setPage} zoom={zoom} label="หน้าต้นฉบับ" />
          )
        )}

        {mode === 'rendered' && (
          renderedPages.length === 0 ? (
            <Empty
              icon={SplitSquareHorizontal}
              title="ยังไม่มีบริการแปลงไฟล์ในระบบ"
              detail="ระบบยังไม่ได้ติดตั้งตัวแปลงเอกสารเป็นหน้ากระดาษ (Rendering Service) จึงไม่แสดงภาพหน้าจริง — ส่งออกไฟล์ Word แล้วเปิดด้วย Microsoft Word ของท่าน ซึ่งเป็นผลลัพธ์ที่ตรงต้นฉบับที่สุด"
              action={onExportDocx && (
                <div className="space-y-2">
                  <Button type="button" variant="outline" size="sm" disabled={!canExportDocx} onClick={onExportDocx}><FileDown />ส่งออกไฟล์ Word</Button>
                  {exportNote && <p className="text-xs text-muted-foreground">{exportNote}</p>}
                </div>
              )}
            />
          ) : (
            <>
              {rendererName && <p className="mb-2 text-center text-[11px] text-muted-foreground">แสดงผลโดย {rendererName}</p>}
              <PageView pages={renderedPages} page={current} onPage={setPage} zoom={zoom} label="หน้าเอกสาร" />
            </>
          )
        )}
      </div>
    </div>
  )
}

function PageView({ pages, page, onPage, zoom, label }: { pages: string[]; page: number; onPage: (n: number) => void; zoom: number; label: string }) {
  return (
    <figure className="space-y-2">
      <img src={pages[page]} alt={`${label} ${page + 1}`} className="mx-auto w-full max-w-[640px] rounded-lg border border-border bg-white shadow-sm" style={{ width: `${zoom * 100}%`, maxWidth: `${640 * zoom}px` }} />
      {pages.length > 1 && (
        <figcaption className="flex items-center justify-center gap-2 text-xs" role="group" aria-label="เปลี่ยนหน้า">
          <Button type="button" variant="outline" size="sm" disabled={page === 0} onClick={() => onPage(page - 1)}>ก่อนหน้า</Button>
          <Badge variant="secondary">หน้า {page + 1} / {pages.length}</Badge>
          <Button type="button" variant="outline" size="sm" disabled={page >= pages.length - 1} onClick={() => onPage(page + 1)}>ถัดไป</Button>
        </figcaption>
      )}
    </figure>
  )
}

function Empty({ icon: Icon, title, detail, action }: { icon: typeof ImageIcon; title: string; detail: string; action?: ReactNode }) {
  return (
    <div className="flex h-full min-h-[14rem] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border p-6 text-center">
      <Icon className="size-6 text-muted-foreground" aria-hidden="true" />
      <p className="text-sm font-medium">{title}</p>
      <p className="max-w-md text-xs text-muted-foreground">{detail}</p>
      {action}
    </div>
  )
}
