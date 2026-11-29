import { FileDown, Image as ImageIcon, Loader2, Minus, Plus, SplitSquareHorizontal } from 'lucide-react'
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
 * "rendered" is only ever a picture of the real .docx: with a Rendering
 * Service configured the file is converted to PDF on request and its pages
 * are shown, with the renderer and any font substitution named; without
 * one, the tab says so and offers the DOCX download instead of showing
 * something that merely looks like a render.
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
  /** a Rendering Service is configured: the real .docx can be turned into page images */
  canRender?: boolean
  rendering?: boolean
  onRender?: () => void
  /** the rendered pages were made from an older revision of the document */
  renderStale?: boolean
  /** fonts the renderer used that the document did not ask for */
  renderFontFallback?: string[]
  onDownloadPdf?: () => void
  /** what the structure tab shows: a page laid out like the document, or only a listing of the fields */
  structureKind?: 'layout' | 'fields'
}

const MODES: [PreviewMode, string][] = [
  ['structure', 'ตัวอย่างโครงสร้าง'],
  ['original', 'ต้นฉบับ'],
  ['rendered', 'ผลลัพธ์จริง (PDF)'],
]

export function PreviewFrame({
  mode, onModeChange, children, originalPages = [], renderedPages = [], rendererName, onExportDocx, canExportDocx, exportNote,
  canRender, rendering, onRender, renderStale, renderFontFallback = [], onDownloadPdf, structureKind = 'fields',
}: PreviewFrameProps) {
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
            <p className="mx-auto mt-2 max-w-[640px] text-center text-[11px] text-muted-foreground" data-testid="structure-note">
              {structureKind === 'layout'
                ? <>ตัวอย่างโครงสร้างตามแม่แบบของเอกสารประเภทนี้ วาดโดยเบราว์เซอร์ — การตัดบรรทัดและการแบ่งหน้า<strong>ไม่เท่ากับ</strong> Microsoft Word ดู “ผลลัพธ์จริง (PDF)” หรือส่งออกไฟล์ Word เพื่อดูหน้าจริง</>
                : <>แม่แบบนี้ยังไม่มีรูปแบบหน้ากระดาษของตนเอง จึงแสดงเพียงรายการข้อมูลจากฟอร์ม — <strong>ไม่ใช่</strong>การจัดหน้าจริงของไฟล์</>}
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
            canRender ? (
              <Empty
                icon={SplitSquareHorizontal}
                title={rendering ? 'กำลังสร้างหน้าจริงจากไฟล์ Word…' : 'ยังไม่ได้สร้างหน้าจริง'}
                detail="ระบบจะสร้างไฟล์ Word ฉบับเดียวกับที่ส่งออก ส่งให้บริการแปลงไฟล์ทำเป็น PDF แล้วแสดงภาพหน้ากระดาษที่นี่ — เป็นผลจากไฟล์จริง ไม่ใช่จาก HTML"
                action={(
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button type="button" size="sm" disabled={rendering} onClick={onRender} data-testid="render-now">{rendering ? <Loader2 className="animate-spin" /> : <SplitSquareHorizontal />}สร้างหน้าจริง</Button>
                    {onExportDocx && <Button type="button" variant="outline" size="sm" disabled={!canExportDocx} onClick={onExportDocx}><FileDown />ส่งออกไฟล์ Word</Button>}
                  </div>
                )}
              />
            ) : (
              <Empty
                icon={SplitSquareHorizontal}
                title="ยังไม่มีบริการแปลงไฟล์ในระบบ"
                detail="ระบบยังไม่ได้เชื่อมกับตัวแปลงเอกสารเป็นหน้ากระดาษ (Rendering Service) จึงไม่แสดงภาพหน้าจริง — ส่งออกไฟล์ Word แล้วเปิดด้วย Microsoft Word ของท่าน ซึ่งเป็นผลลัพธ์ที่ตรงต้นฉบับที่สุด"
                action={onExportDocx && (
                  <div className="space-y-2">
                    <Button type="button" variant="outline" size="sm" disabled={!canExportDocx} onClick={onExportDocx}><FileDown />ส่งออกไฟล์ Word</Button>
                    {exportNote && <p className="text-xs text-muted-foreground">{exportNote}</p>}
                  </div>
                )}
              />
            )
          ) : (
            <>
              <div className="mb-2 space-y-1.5 text-center text-[11px] text-muted-foreground" data-testid="render-info">
                <p>
                  ภาพหน้ากระดาษจากไฟล์ Word ที่ระบบสร้าง{rendererName ? ` · แปลงเป็น PDF โดย ${rendererName}` : ''} — ใกล้เคียงหน้าจริง
                  แต่ผลที่ถือเป็นที่สุดคือไฟล์ที่เปิดใน Microsoft Word
                </p>
                {renderFontFallback.length > 0 && (
                  <p className="mx-auto max-w-md rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-amber-800 dark:bg-amber-950/30" data-testid="render-font-fallback">
                    ตัวแปลงไฟล์ใช้ฟอนต์อื่นแทน: {renderFontFallback.join(', ')} — หน้านี้จึงไม่ตรงกับฟอนต์ของเอกสาร
                  </p>
                )}
                {renderStale && <p className="font-medium text-amber-700" data-testid="render-stale">เอกสารถูกแก้ไขหลังสร้างภาพนี้ — กด “สร้างใหม่” เพื่อดูฉบับล่าสุด</p>}
                <div className="flex flex-wrap justify-center gap-2">
                  {onRender && <Button type="button" variant="outline" size="sm" disabled={rendering} onClick={onRender}>{rendering ? <Loader2 className="animate-spin" /> : <SplitSquareHorizontal />}สร้างใหม่</Button>}
                  {onDownloadPdf && <Button type="button" variant="outline" size="sm" onClick={onDownloadPdf}><FileDown />ดาวน์โหลด PDF</Button>}
                  {onExportDocx && <Button type="button" variant="outline" size="sm" disabled={!canExportDocx} onClick={onExportDocx}><FileDown />ส่งออกไฟล์ Word</Button>}
                </div>
              </div>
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
