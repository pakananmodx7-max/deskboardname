import { Bot, Loader2, Minus, RotateCcw, Send, Square, SquarePen } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { MAX_PROMPT, type AssistantController, type ChatMessage, type Phase } from './assistant-controller'
import { BUTTON_SIZE, type ButtonPosition } from './button-position'
import { PAGE_LABELS, suggestionsFor, type AssistantPageContext } from './page-context'
import { RequestCard } from './request-card'
import { SafeMarkdown } from './safe-markdown'

const PHASE_TEXT: Record<Phase, string> = {
  sending: 'กำลังส่งถึง Hermes…',
  queued: 'รอ Hermes รับงาน…',
  working: 'Hermes กำลังคิดและทำงาน…',
  cancelling: 'กำลังยกเลิก…',
}

/** The part of the window that is really visible (a phone keyboard shrinks it). */
function useVisibleViewport(active: boolean): { top: number; height: number } | null {
  const [box, setBox] = useState<{ top: number; height: number } | null>(null)
  useEffect(() => {
    const vv = window.visualViewport
    if (!active || !vv) return
    const update = () => setBox({ top: vv.offsetTop, height: vv.height })
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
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

function Bubble({ message, onRetry, canRetry }: { message: ChatMessage; onRetry: () => void; canRetry: boolean }) {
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
        {message.role === 'error' && message.retry && (
          <Button size="sm" variant="outline" className="mt-2" disabled={!canRetry} onClick={onRetry} data-testid="hermes-retry">
            <RotateCcw className="size-3.5" aria-hidden /> ลองใหม่
          </Button>
        )}
      </div>
    </div>
  )
}

export function ChatPanel({ controller, context, anchor, onClose }: { controller: AssistantController; context: AssistantPageContext; anchor: ButtonPosition; onClose: () => void }) {
  const { status, messages, requests, phase, notice } = controller
  const [draft, setDraft] = useState('')
  const phone = useIsPhone()
  const visible = useVisibleViewport(phone)
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const busy = phase !== null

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
  }, [timeline.length, phase, notice])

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
  const style: CSSProperties = phone
    ? visible
      ? { top: visible.top, height: visible.height }
      : { top: 0, height: '100dvh' }
    : {
        bottom: `calc(env(safe-area-inset-bottom, 0px) + ${anchor.bottom + BUTTON_SIZE + 12}px)`,
        maxHeight: `calc(100dvh - ${anchor.bottom + BUTTON_SIZE + 28}px)`,
        ...(anchor.side === 'left' ? { left: 14 } : { right: 14 }),
      }

  return (
    <div
      role="dialog"
      aria-label="ผู้ช่วย Hermes"
      data-testid="hermes-panel"
      style={style}
      className={cn(
        'fixed z-50 flex flex-col overflow-hidden border bg-background shadow-2xl',
        phone ? 'inset-x-0 w-full pt-[env(safe-area-inset-top)]' : 'h-[600px] min-h-[320px] w-[392px] rounded-2xl',
      )}
    >
      <header className="flex items-center gap-2 border-b px-3 py-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-sky-500 via-indigo-500 to-violet-600 text-white">
          <Bot className="size-4.5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">Hermes</p>
          <p className="truncate text-xs text-muted-foreground" data-testid="hermes-context-label">
            {status?.demo ? 'โหมดตัวอย่าง · ' : ''}กำลังดู: {PAGE_LABELS[context.pageType]}
          </p>
        </div>
        <Button size="icon" variant="ghost" onClick={controller.newChat} disabled={busy || messages.length === 0} aria-label="เริ่มบทสนทนาใหม่" title="เริ่มบทสนทนาใหม่">
          <SquarePen className="size-4" aria-hidden />
        </Button>
        <Button size="icon" variant="ghost" onClick={onClose} aria-label="ย่อแผงสนทนา" title="ย่อ" data-testid="hermes-panel-close">
          <Minus className="size-4" aria-hidden />
        </Button>
      </header>

      {offline && (
        <p className="border-b bg-amber-500/10 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-200" role="status" data-testid="hermes-offline">
          {!status.ready ? 'ผู้ช่วย Hermes ยังปิดอยู่ จึงยังส่งข้อความไม่ได้' : 'Hermes ออฟไลน์อยู่ — ข้อความที่ส่งจะรอจนกว่า Hermes กลับมา (ไม่เกิน 10 นาที)'}
        </p>
      )}

      <div ref={scroller} className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3" aria-live="polite">
        {timeline.length === 0 && (
          <div className="space-y-3 pt-2">
            <p className="text-sm text-muted-foreground">ถามเกี่ยวกับห้องเรียน งาน ปฏิทิน หรือให้ Hermes เตรียมการเปลี่ยนแปลงให้ — ทุกการเปลี่ยนแปลงต้องให้คุณอนุมัติก่อนเสมอ</p>
            <div className="flex flex-wrap gap-2" data-testid="hermes-suggestions">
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
                  className="rounded-full border bg-card px-3 py-1.5 text-xs transition-colors hover:bg-accent disabled:opacity-50"
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {timeline.map((entry) =>
          entry.kind === 'message' ? (
            <Bubble key={entry.message.id} message={entry.message} canRetry={!busy} onRetry={() => controller.retry(entry.message, context)} />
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

        {notice && (
          <p role="status" className={cn('text-xs', notice.tone === 'ok' ? 'text-success' : 'text-destructive')} data-testid="hermes-notice">
            {notice.text}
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
        className="flex items-end gap-2 border-t p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <label htmlFor="hermes-input" className="sr-only">
          ข้อความถึง Hermes
        </label>
        <textarea
          id="hermes-input"
          ref={input}
          data-testid="hermes-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value.slice(0, MAX_PROMPT))}
          onKeyDown={onKeyDown}
          rows={1}
          placeholder="พิมพ์ข้อความถึง Hermes…"
          enterKeyHint="send"
          className="max-h-28 min-h-10 flex-1 resize-none rounded-xl border bg-background px-3 py-2 text-base leading-snug outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
        />
        <Button type="submit" size="icon" className="size-10 shrink-0 rounded-full" disabled={busy || !draft.trim()} aria-label="ส่งข้อความ" data-testid="hermes-send">
          <Send className="size-4" aria-hidden />
        </Button>
      </form>
    </div>
  )
}
