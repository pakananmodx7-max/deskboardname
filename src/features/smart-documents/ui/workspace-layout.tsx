import { Columns3, Maximize2, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useCallback, useRef, useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * Workspace shell. Desktop: form (left) · assistant (centre) · preview
 * (right), with a drag handle between the columns, a collapsible assistant
 * and a full-screen preview. Mobile: one pane at a time through tabs — no
 * drag and drop is ever required to fill a document in.
 */

export type WorkspacePane = 'form' | 'assistant' | 'preview'

export interface WorkspaceLayoutProps {
  form: ReactNode
  assistant: ReactNode
  preview: ReactNode
  header: ReactNode
  /** labels of the mobile tabs */
  labels?: Record<WorkspacePane, string>
}

const DEFAULT_LABELS: Record<WorkspacePane, string> = { form: 'กรอกข้อมูล', assistant: 'ผู้ช่วย', preview: 'ตัวอย่าง' }

export function WorkspaceLayout({ form, assistant, preview, header, labels = DEFAULT_LABELS }: WorkspaceLayoutProps) {
  const [pane, setPane] = useState<WorkspacePane>('form')
  const [assistantOpen, setAssistantOpen] = useState(true)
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
        <div className="ml-auto hidden items-center gap-1 lg:flex">
          <Button type="button" variant="ghost" size="sm" onClick={() => setAssistantOpen((v) => !v)} aria-pressed={!assistantOpen}>
            {assistantOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
            {assistantOpen ? 'ยุบผู้ช่วย' : 'แสดงผู้ช่วย'}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setFullPreview((v) => !v)} aria-pressed={fullPreview}>
            {fullPreview ? <Columns3 /> : <Maximize2 />}
            {fullPreview ? 'กลับมุมมองปกติ' : 'ตัวอย่างเต็มจอ'}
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
        {pane === 'form' && form}
        {pane === 'assistant' && assistant}
        {pane === 'preview' && preview}
      </div>

      {/* desktop: resizable columns */}
      {fullPreview ? (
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
          {assistantOpen && <div className="flex w-[22rem] min-w-[16rem] shrink-0 flex-col overflow-y-auto px-2">{assistant}</div>}
          <div className="flex min-w-0 flex-1 flex-col overflow-y-auto pl-2">{preview}</div>
        </div>
      )}
    </div>
  )
}

