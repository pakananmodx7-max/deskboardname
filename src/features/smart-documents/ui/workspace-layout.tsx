import { Columns3, FileText, Maximize2, PanelLeftClose, PanelLeftOpen, PencilLine, Users } from 'lucide-react'
import { useCallback, useRef, useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * Workspace shell. Desktop: form (left) · checks and history (centre, closed
 * until asked for) · preview (right), with a drag handle between the columns
 * and a full-screen preview. The assistant (เมนเนม) is not here: it is the one
 * chat panel of the whole app, which knows which document is open. Mobile: one pane at a time through tabs — no
 * drag and drop is ever required to fill a document in.
 *
 * Three ways to work on the SAME document (Phase 4.3) — switching never
 * creates another document or loses anything, because all three write
 * through Document Commands:
 *
 *   form     Smart Form: the columns above
 *   page     edit on the page: a large sheet under a toolbar; the form
 *            becomes a drawer that can be opened beside it
 *   builder  a builder of the document type (the Committee Builder of an
 *            order) beside the page it produces — only when one is given
 */

export type WorkspaceMode = 'form' | 'builder' | 'page' | 'hermes'

/** [mode, label, short label for a phone, icon] */
const MODES: [WorkspaceMode, string, string, typeof FileText][] = [['form', 'กรอกแบบฟอร์ม', 'ฟอร์ม', FileText], ['builder', 'จัดคณะกรรมการ', 'จัดกรรมการ', Users], ['page', 'แก้ไขบนหน้ากระดาษ', 'หน้ากระดาษ', PencilLine]]


export type WorkspacePane = 'form' | 'assistant' | 'preview'

export interface WorkspaceLayoutProps {
  form: ReactNode
  assistant: ReactNode
  preview: ReactNode
  header: ReactNode
  /** labels of the mobile tabs */
  labels?: Record<WorkspacePane, string>
  mode?: WorkspaceMode
  onModeChange?: (mode: WorkspaceMode) => void
  /** shown above the sheet in the page and hermes modes */
  toolbar?: ReactNode
  /** the builder of this document type; its mode is offered only when given */
  builder?: { label: string; short?: string; content: ReactNode }
}

const DEFAULT_LABELS: Record<WorkspacePane, string> = { form: 'กรอกข้อมูล', assistant: 'ตรวจ · ประวัติ', preview: 'ตัวอย่าง' }

export function WorkspaceLayout({ form, assistant, preview, header, labels = DEFAULT_LABELS, mode = 'form', onModeChange, toolbar, builder }: WorkspaceLayoutProps) {
  const [pane, setPane] = useState<WorkspacePane>('form')
  /** the form drawer of the page / hermes modes */
  const [formOpen, setFormOpen] = useState(false)
  const onPage = mode === 'page' || mode === 'hermes'
  const onBuilder = mode === 'builder' && !!builder
  const changeMode = (next: WorkspaceMode) => {
    onModeChange?.(next)
    setPane(next === 'form' || next === 'builder' ? 'form' : next === 'page' ? 'preview' : 'assistant')
  }
  // the checks-and-history column starts closed: the form and the page get the width (the header shows what needs fixing)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [fullPreview, setFullPreview] = useState(false)
  /** share of the width taken by the form column (the preview takes the rest) */
  const [split, setSplit] = useState(0.42)
  const row = useRef<HTMLDivElement>(null)

  const startDrag = useCallback((event: React.PointerEvent) => {
    event.preventDefault()
    const element = row.current
    if (!element) return
    const move = (e: PointerEvent) => {
      const box = element.getBoundingClientRect()
      setSplit(Math.min(0.72, Math.max(0.24, (e.clientX - box.left) / box.width)))
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }, [])

  const keyResize = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowLeft') setSplit((s) => Math.max(0.24, +(s - 0.04).toFixed(2)))
    else if (event.key === 'ArrowRight') setSplit((s) => Math.min(0.72, +(s + 0.04).toFixed(2)))
    else return
    event.preventDefault()
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3" data-testid="workspace">
      <div className="flex flex-wrap items-center gap-2">
        {header}
        {onModeChange && (
          <div role="radiogroup" aria-label="วิธีทำงานกับเอกสาร" data-testid="workspace-mode" className="order-last flex w-full gap-1 rounded-full bg-muted p-1 sm:order-none sm:ml-auto sm:w-auto">
            {MODES.filter(([key]) => key !== 'builder' || builder).map(([key, label, short, Icon]) => (
              <button key={key} type="button" role="radio" aria-checked={mode === key} aria-label={key === 'builder' && builder ? builder.label : label} onClick={() => changeMode(key)}
                className={cn('inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1.5 text-xs font-medium sm:px-3 transition-colors sm:flex-none [&_svg]:size-3.5', mode === key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                <Icon className="hidden sm:block" />
                <span className="sm:hidden">{key === 'builder' && builder?.short ? builder.short : short}</span>
                <span className="hidden sm:inline">{key === 'builder' && builder ? builder.label : label}</span>
              </button>
            ))}
          </div>
        )}
        <div className={cn('hidden items-center gap-1 lg:flex', !onModeChange && 'ml-auto')}>
              {onBuilder ? null : onPage ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setFormOpen((v) => !v)} aria-pressed={formOpen} disabled={fullPreview}>
              {formOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
              {formOpen ? 'ซ่อนแบบฟอร์ม' : 'แสดงแบบฟอร์ม'}
            </Button>
          ) : (
            <Button type="button" variant="ghost" size="sm" onClick={() => setAssistantOpen((v) => !v)} aria-pressed={!assistantOpen}>
              {assistantOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
              {assistantOpen ? 'ซ่อนผลตรวจและประวัติ' : 'ผลตรวจและประวัติ'}
            </Button>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={() => setFullPreview((v) => !v)} aria-pressed={fullPreview}>
            {fullPreview ? <Columns3 /> : <Maximize2 />}
            {onBuilder ? (fullPreview ? 'แสดงหน้ากระดาษ' : 'ซ่อนหน้ากระดาษ') : fullPreview ? 'กลับมุมมองปกติ' : onPage ? 'เต็มจอ' : 'ตัวอย่างเต็มจอ'}
          </Button>
        </div>
      </div>

      {/* mobile: tabs */}
      <div role="tablist" aria-label="ส่วนของพื้นที่ทำงาน" className="grid grid-cols-3 gap-1 rounded-full bg-muted p-1 lg:hidden">
        {(Object.keys(DEFAULT_LABELS) as WorkspacePane[]).map((key) => (
          <button key={key} type="button" role="tab" aria-selected={pane === key} onClick={() => setPane(key)}
            className={cn('rounded-full px-2 py-1.5 text-xs font-medium transition-colors', pane === key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
            {labels[key]}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto lg:hidden">
        {pane === 'form' && (onBuilder ? builder!.content : form)}
        {pane === 'assistant' && assistant}
        {pane === 'preview' && <div className="space-y-2">{onPage && toolbar}{preview}</div>}
      </div>

      {/* desktop: resizable columns */}
      {onBuilder ? (
        <div className="hidden min-h-0 flex-1 gap-3 lg:flex" data-testid="builder-mode">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">{builder!.content}</div>
          {!fullPreview && <div className="flex w-[34%] min-w-[18rem] shrink-0 flex-col overflow-y-auto rounded-2xl bg-muted/50 p-3" data-testid="builder-preview">{preview}</div>}
        </div>
      ) : onPage ? (
        <div className="hidden min-h-0 flex-1 gap-3 lg:flex" data-testid="page-mode">
          {formOpen && !fullPreview && <div className="flex w-[24rem] min-w-[18rem] shrink-0 flex-col overflow-y-auto pr-1" data-testid="form-drawer">{form}</div>}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            {toolbar}
            <div className="min-h-0 flex-1 overflow-y-auto rounded-2xl bg-muted/50 p-3">{preview}</div>
          </div>
          {mode === 'hermes' && !fullPreview && <div className="flex w-[22rem] min-w-[16rem] shrink-0 flex-col overflow-y-auto pl-1" data-testid="assistant-side">{assistant}</div>}
        </div>
      ) : fullPreview ? (
        <div className="hidden min-h-0 flex-1 lg:block">{preview}</div>
      ) : (
        <div ref={row} className="hidden min-h-0 flex-1 gap-0 lg:flex">
          <div className="flex min-w-0 flex-col overflow-y-auto pr-2" style={{ width: `${split * 100}%` }}>{form}</div>
          <div
            role="separator" aria-orientation="vertical" aria-label="ปรับความกว้างพื้นที่กรอกข้อมูล" tabIndex={0}
            aria-valuenow={Math.round(split * 100)} aria-valuemin={24} aria-valuemax={72}
            onPointerDown={startDrag} onKeyDown={keyResize}
            className="group relative w-2 shrink-0 cursor-col-resize rounded-full focus-visible:outline-none"
          >
            <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary" />
          </div>
          {assistantOpen && <div className="flex w-[19rem] min-w-[15rem] shrink-0 flex-col overflow-y-auto px-2" data-testid="checks-side">{assistant}</div>}
          <div className="flex min-w-0 flex-1 flex-col overflow-y-auto pl-2">{preview}</div>
        </div>
      )}
    </div>
  )
}

