import { Bot, ChevronDown, ExternalLink, Loader2, Maximize2, Minimize2, RotateCcw, Send, Square, SquarePen } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { usageLabel } from './assistant-backend'
import { MAX_PROMPT, type AssistantController, type ChatMessage, type Phase } from './assistant-controller'
import { ASSISTANT_NAME, ASSISTANT_WELCOME, ASSISTANT_WELCOME_HINT } from './assistant-identity'
import { BUTTON_SIZE, type ButtonPosition } from './button-position'
import { DocumentProposalCard, useDocumentProposals } from './document-proposals'
import { PAGE_LABELS, suggestionsFor, type AssistantPageContext } from './page-context'
import {
  desktopWindow,
  fractionAfterDrag,
  phoneSheet,
  PHONE_MAX_FRACTION,
  PHONE_SIDE_PERCENT,
  readFraction,
  writeFraction,
} from './panel-size'
import { RequestCard } from './request-card'
import { SafeMarkdown } from './safe-markdown'
import { TARGET_LABELS, type UiAction } from './ui-actions'

const PHASE_TEXT: Record<Phase, string> = {
  sending: `กำลังส่งถึง${ASSISTANT_NAME}…`,
  queued: `รอ${ASSISTANT_NAME}รับงาน…`,
  working: `${ASSISTANT_NAME}กำลังคิด…`,
  cancelling: 'กำลังยกเลิก…',
}

/** The part of the window the browser really shows, and how much of it the keyboard takes. */
function useVisibleViewport(active: boolean): { height: number; keyboardInset: number } | null {
  const [box, setBox] = useState<{ height: number; keyboardInset: number } | null>(null)
  useEffect(() => {
    if (!active) return
    const vv = window.visualViewport
    const update = () => {
      if (!vv) return setBox({ height: window.innerHeight, keyboardInset: 0 })
      setBox({ height: vv.height, keyboardInset: Math.max(0, window.innerHeight - (vv.offsetTop + vv.height)) })
    }
    update()
    vv?.addEventListener('resize', update)
    vv?.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    return () => {
      vv?.removeEventListener('resize', update)
      vv?.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
    }
  }, [active])
  return active ? box : null
}

function useIsPhone(): boolean {
  const query = '(max-width: 639px)'
  const [phone, setPhone] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const media = window.matchMedia(query)
    const update = () => setPhone(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return phone
}

function useViewport(): { width: number; height: number } {
  const [size, setSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }))
  useEffect(() => {
    const update = () => setSize({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
    }
  }, [])
  return size
}

function Bubble({ message, onRetry, canRetry, onAct }: { message: ChatMessage; onRetry: () => void; canRetry: boolean; onAct: (action: UiAction) => void }) {
  if (message.role === 'info') return <p className="text-center text-xs text-muted-foreground">{message.text}</p>
  const mine = message.role === 'user'
  return (
    <div className={cn('flex', mine ? 'justify-end' : 'justify-start')} data-testid={`hermes-message-${message.role}`}>
      <div
        className={cn(
          'max-w-[88%] rounded-2xl px-3 py-2 text-sm leading-relaxed',
          mine ? 'rounded-br-md bg-primary text-primary-foreground' : message.role === 'error' ? 'rounded-bl-md border border-destructive/30 bg-destructive/5 text-foreground' : 'rounded-bl-md bg-muted text-foreground',
        )}
      >
        {mine ? <p className="whitespace-pre-wrap break-words">{message.text}</p> : <SafeMarkdown text={message.text} />}
        {message.actions && message.actions.length > 0 && (
          <div className="mt-2 flex flex-col items-start gap-1.5" data-testid="hermes-actions">
            {message.actions.map((action, i) => (
              <Button key={i} size="sm" variant="outline" className="h-auto max-w-full whitespace-normal py-1.5 text-left" onClick={() => onAct(action)} data-testid="hermes-action">
                <ExternalLink className="size-3.5 shrink-0" aria-hidden />
                {action.label ?? `เปิด${TARGET_LABELS[action.target]}`}
              </Button>
            ))}
          </div>
        )}
        {message.source === 'database' && (
          <p className="mt-1.5 border-t border-border/60 pt-1 text-[11px] text-muted-foreground" data-testid="hermes-direct">
            ตอบจากฐานข้อมูล Class N โดยตรง · ไม่ใช้ AI · 0 โทเคน
          </p>
        )}
        {message.usage && (
          <p className="mt-1.5 border-t border-border/60 pt-1 text-[11px] text-muted-foreground" data-testid="hermes-usage">
            {usageLabel(message.usage)}
          </p>
        )}
        {message.role === 'error' && message.retry && (
          <Button size="sm" variant="outline" className="mt-2" disabled={!canRetry} onClick={onRetry} data-testid="hermes-retry">
            <RotateCcw className="size-3.5" aria-hidden /> ลองใหม่
          </Button>
        )}
      </div>
    </div>
  )
}

export function ChatPanel({
  controller,
  context,
  anchor,
  storageKey,
  onClose,
}: {
  controller: AssistantController
  context: AssistantPageContext
  anchor: ButtonPosition
  storageKey: string
  onClose: () => void
}) {
  const { status, messages, requests, phase, notice } = controller
  // proposals on the document that is open (database rows: they outlive this panel and the conversation)
  const proposals = useDocumentProposals(context.documentId)
  const [draft, setDraft] = useState('')
  const phone = useIsPhone()
  const viewport = useViewport()
  const visible = useVisibleViewport(phone)
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const busy = phase !== null

  // phone only: how much of the screen the sheet takes, dragged by its handle and remembered
  const [fraction, setFraction] = useState(() => readFraction(storageKey))
  const [dragging, setDragging] = useState(false)
  const gesture = useRef<{ pointerId: number; startY: number; startFraction: number } | null>(null)
  const available = visible?.height ?? viewport.height

  const commitFraction = useCallback(
    (next: number) => {
      setFraction(next)
      writeFraction(storageKey, next)
    },
    [storageKey],
  )

  const onHandleDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    gesture.current = { pointerId: event.pointerId, startY: event.clientY, startFraction: fraction }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
  }
  const onHandleMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current
    if (!g || g.pointerId !== event.pointerId) return
    setFraction(fractionAfterDrag(g.startFraction, event.clientY - g.startY, available))
  }
  const onHandleEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current
    if (!g || g.pointerId !== event.pointerId) return
    gesture.current = null
    setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    commitFraction(fraction)
  }
  const onHandleKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      commitFraction(fractionAfterDrag(fraction, event.key === 'ArrowUp' ? -40 : 40, available))
    }
  }
  const full = fraction >= PHONE_MAX_FRACTION - 0.001
  const toggleFull = () => commitFraction(full ? 0.58 : PHONE_MAX_FRACTION)

  // one timeline: what was said and what was proposed, in the order it happened
  const timeline = useMemo(() => {
    const entries: ({ at: string; kind: 'message'; message: ChatMessage } | { at: string; kind: 'request'; request: (typeof requests)[number] })[] = [
      ...messages.map((message) => ({ at: message.at, kind: 'message' as const, message })),
      ...requests.map((request) => ({ at: request.createdAt, kind: 'request' as const, request })),
    ]
    return entries.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  }, [messages, requests])

  useLayoutEffect(() => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [timeline.length, phase, notice, fraction, proposals.items.length, proposals.message])

  useEffect(() => {
    input.current?.focus({ preventScroll: true })
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const submit = () => {
    if (busy || !draft.trim()) return
    controller.send(draft, context)
    setDraft('')
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends; Shift+Enter is a new line; never while a Thai (or any) input method is composing
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      submit()
    }
  }

  const offline = status && !status.demo && (!status.ready || !status.workerOnline)
  const sheet = phoneSheet(fraction, available, visible?.keyboardInset ?? 0)
  const windowed = desktopWindow(viewport, anchor.bottom + BUTTON_SIZE + 28)
  const style: CSSProperties = phone
    ? {
        left: `${PHONE_SIDE_PERCENT}%`,
        right: `${PHONE_SIDE_PERCENT}%`,
        bottom: `calc(env(safe-area-inset-bottom, 0px) + ${sheet.bottomPx}px)`,
        height: sheet.heightPx,
      }
    : {
        bottom: `calc(env(safe-area-inset-bottom, 0px) + ${anchor.bottom + BUTTON_SIZE + 12}px)`,
        width: windowed.widthPx,
        height: windowed.heightPx,
        ...(anchor.side === 'left' ? { left: 14 } : { right: 14 }),
      }

  return (
    <div
      role="dialog"
      aria-label={`ผู้ช่วย${ASSISTANT_NAME}`}
      data-testid="hermes-panel"
      data-phone={phone ? 'true' : 'false'}
      data-full={full ? 'true' : 'false'}
      style={style}
      className={cn(
        'fixed z-50 flex flex-col overflow-hidden rounded-[20px] border bg-background shadow-2xl',
        dragging ? 'select-none' : 'transition-[height] duration-150 motion-reduce:transition-none',
      )}
    >
      {phone && (
        <div
          role="slider"
          tabIndex={0}
          aria-label="ปรับความสูงของแผงสนทนา"
          aria-orientation="vertical"
          aria-valuemin={32}
          aria-valuemax={95}
          aria-valuenow={Math.round(fraction * 100)}
          data-testid="hermes-panel-handle"
          onPointerDown={onHandleDown}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleEnd}
          onPointerCancel={onHandleEnd}
          onKeyDown={onHandleKey}
          className="flex shrink-0 cursor-row-resize touch-none justify-center py-2 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span aria-hidden className="h-1 w-10 rounded-full bg-muted-foreground/30" />
        </div>
      )}

      <header className={cn('flex shrink-0 items-center gap-2 border-b px-3', phone ? 'pb-2' : 'py-2')}>
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-sky-500 via-indigo-500 to-violet-600 text-white">
          <Bot className="size-4.5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{ASSISTANT_NAME}</p>
          <p className="truncate text-xs text-muted-foreground" data-testid="hermes-context-label">
            {status?.demo ? 'โหมดตัวอย่าง · ' : ''}กำลังดู: {PAGE_LABELS[context.pageType]}
          </p>
        </div>
        <Button size="icon" variant="ghost" className="size-8" onClick={controller.newChat} disabled={busy || messages.length === 0} aria-label="เริ่มบทสนทนาใหม่" title="เริ่มบทสนทนาใหม่">
          <SquarePen className="size-4" aria-hidden />
        </Button>
        {phone && (
          <Button size="icon" variant="ghost" className="size-8" onClick={toggleFull} aria-label={full ? 'ย่อขนาดแผง' : 'ขยายเต็มจอ'} title={full ? 'ย่อขนาด' : 'ขยายเต็มจอ'} data-testid="hermes-panel-expand">
            {full ? <Minimize2 className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
          </Button>
        )}
        <Button size="icon" variant="ghost" className="size-8" onClick={onClose} aria-label="ย่อกลับเป็นไอคอนลอย" title="ย่อกลับเป็นไอคอน" data-testid="hermes-panel-close">
          <ChevronDown className="size-4" aria-hidden />
        </Button>
      </header>

      {offline && (
        <p className="shrink-0 border-b bg-amber-500/10 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-200" role="status" data-testid="hermes-offline">
          {!status.ready ? `ผู้ช่วย${ASSISTANT_NAME}ยังปิดอยู่ จึงยังส่งข้อความไม่ได้` : `${ASSISTANT_NAME}ออฟไลน์อยู่ — ข้อความที่ส่งจะรอจนกว่าจะกลับมา (ไม่เกิน 10 นาที)`}
        </p>
      )}

      <div ref={scroller} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-3 py-2.5" aria-live="polite">
        {timeline.length === 0 && (
          <div className="space-y-2.5">
            <div className="rounded-2xl rounded-bl-md bg-muted px-3 py-2 text-sm leading-relaxed" data-testid="hermes-welcome">
              <p>{ASSISTANT_WELCOME}</p>
              <p className="mt-1 text-xs text-muted-foreground">{ASSISTANT_WELCOME_HINT}</p>
            </div>
            <div className="flex flex-wrap gap-1.5" data-testid="hermes-suggestions">
              {suggestionsFor(context.pageType).map((s) => (
                <button
                  key={s.label}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (s.send) controller.send(s.text, context)
                    else {
                      setDraft(s.text)
                      input.current?.focus()
                    }
                  }}
                  className="rounded-full border bg-card px-2.5 py-1 text-xs transition-colors hover:bg-accent disabled:opacity-50"
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {timeline.map((entry) =>
          entry.kind === 'message' ? (
            <Bubble key={entry.message.id} message={entry.message} canRetry={!busy} onRetry={() => controller.retry(entry.message, context)} onAct={controller.act} />
          ) : (
            <RequestCard
              key={entry.request.id}
              request={entry.request}
              busy={controller.busyRequestId !== null}
              onApprove={() => void controller.approve(entry.request)}
              onReject={() => void controller.reject(entry.request)}
            />
          ),
        )}

        {proposals.items.map((item) => (
          <DocumentProposalCard key={item.id} item={item} editable={proposals.editable} busy={proposals.busyId !== null} onAccept={() => void proposals.accept(item)} onReject={() => void proposals.reject(item)} />
        ))}
        {proposals.message && (
          <p role="status" className={cn('text-xs', proposals.message.tone === 'ok' ? 'text-success' : 'text-destructive')} data-testid="hermes-doc-proposal-status">{proposals.message.text}</p>
        )}

        {notice && (
          <p role="status" className={cn('text-xs', notice.tone === 'ok' ? 'text-success' : 'text-destructive')} data-testid="hermes-notice">
            {notice.text}
            {notice.href && (
              <>
                {' '}
                <Link to={notice.href} className="font-medium underline underline-offset-2" data-testid="hermes-notice-link">เปิดใน Studio</Link>
              </>
            )}
          </p>
        )}

        {phase && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground" role="status" data-testid="hermes-thinking">
            <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden />
            <span>{PHASE_TEXT[phase]}</span>
            {phase !== 'cancelling' && (
              <Button size="sm" variant="ghost" className="ml-auto h-7" onClick={controller.cancel} data-testid="hermes-cancel">
                <Square className="size-3" aria-hidden /> ยกเลิก
              </Button>
            )}
          </div>
        )}
      </div>

      <form
        className="flex shrink-0 items-end gap-2 border-t p-2"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <label htmlFor="hermes-input" className="sr-only">
          ข้อความถึง{ASSISTANT_NAME}
        </label>
        <textarea
          id="hermes-input"
          ref={input}
          data-testid="hermes-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value.slice(0, MAX_PROMPT))}
          onKeyDown={onKeyDown}
          rows={1}
          placeholder={`พิมพ์ข้อความถึง${ASSISTANT_NAME}…`}
          enterKeyHint="send"
          className="max-h-24 min-h-9 flex-1 resize-none rounded-xl border bg-background px-3 py-2 text-base leading-snug outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
        />
        <Button type="submit" size="icon" className="size-9 shrink-0 rounded-full" disabled={busy || !draft.trim()} aria-label="ส่งข้อความ" data-testid="hermes-send">
          <Send className="size-4" aria-hidden />
        </Button>
      </form>
    </div>
  )
}
