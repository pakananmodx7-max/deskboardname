import { useCallback, useEffect, useRef, useState } from 'react'

import type { RequestView } from '@/services/hermes-request-view'

import { jobErrorMessage, NO_RETRY_CODES, type AssistantBackend, type AssistantStatus, type JobUsage } from './assistant-backend'
import { FILL_PROMPT } from './draft-follow-up'
import type { AssistantPageContext } from './page-context'
import { progressText } from './progress'
import { parseActions, type UiAction } from './ui-actions'

/**
 * The conversation with Hermes: sending, waiting, cancelling, retrying and
 * deciding on what Hermes proposed. It only ever talks to an
 * AssistantBackend — it has no idea how a job is answered.
 *
 * Waiting is polling with back-off (1 s for the first seconds, then 2.5 s):
 * one teacher, a job every now and then; a realtime channel would be more
 * moving parts for no gain. A network retry re-sends the SAME idempotency
 * key, so a retried request can never start a second model call.
 */

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'error' | 'info'
  text: string
  at: string
  /** what the runtime itself reported for this reply; absent = it reported nothing (never estimated) */
  usage?: JobUsage
  /** answered from Class N's own database with no model call (fast-path.ts) */
  source?: 'database'
  /** what the reply asks the interface to open (validated UI Actions — data, never code) */
  actions?: UiAction[]
  /** an error that can be tried again: the original prompt */
  retry?: { prompt: string; key: string | null }
}

export type Phase = 'sending' | 'queued' | 'working' | 'cancelling'

export interface AssistantController {
  status: AssistantStatus | null
  messages: ChatMessage[]
  requests: RequestView[]
  phase: Phase | null
  /** the latest REAL step of the running job in plain words (from recorded tool calls); null = nothing to say */
  progress: string | null
  busyRequestId: string | null
  notice: { tone: 'ok' | 'error'; text: string; href?: string } | null
  send(text: string, context: AssistantPageContext): void
  retry(message: ChatMessage, context: AssistantPageContext): void
  cancel(): void
  approve(request: RequestView): Promise<void>
  reject(request: RequestView): Promise<void>
  newChat(): void
  refresh(): void
  /** open what an action names (a button under a reply) */
  act(action: UiAction): void
}

interface Saved {
  messages: ChatMessage[]
  conversationId: string | null
  startedAt: string
}

const MAX_SAVED = 60
export const MAX_PROMPT = 2000
const WAIT_LIMIT_MS = 6 * 60_000
export const APPLIED_EVENT = 'classn:hermes-applied'
/** the assistant finished a job: pages that show what it may have proposed read their lists again */
export const JOB_DONE_EVENT = 'classn:hermes-job-done'

const uid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`)

function load(storageKey: string): Saved {
  const fresh: Saved = { messages: [], conversationId: null, startedAt: new Date().toISOString() }
  try {
    const raw = sessionStorage.getItem(storageKey)
    if (!raw) return fresh
    const parsed = JSON.parse(raw) as Partial<Saved>
    if (!Array.isArray(parsed.messages) || typeof parsed.startedAt !== 'string') return fresh
    return { messages: parsed.messages.slice(-MAX_SAVED), conversationId: typeof parsed.conversationId === 'string' ? parsed.conversationId : null, startedAt: parsed.startedAt }
  } catch {
    return fresh
  }
}

export interface ControllerOptions {
  sleep?: (ms: number) => Promise<void>
  /**
   * Opens what a UI Action names (the shell checks access and uses the app's router). Resolves to an
   * error text when it could not be opened, else null. Without it, actions are only shown as buttons.
   */
  onAction?: (action: UiAction) => Promise<string | null>
}

export function useAssistantController(backend: AssistantBackend, storageKey: string, options: ControllerOptions = {}): AssistantController {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const [saved, setSaved] = useState<Saved>(() => load(storageKey))
  const [status, setStatus] = useState<AssistantStatus | null>(null)
  const [requests, setRequests] = useState<RequestView[]>([])
  const [phase, setPhase] = useState<Phase | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null)
  const [notice, setNotice] = useState<AssistantController['notice']>(null)
  const savedRef = useRef(saved)
  const running = useRef<{ jobId: string | null; cancelled: boolean } | null>(null)
  const alive = useRef(true)

  useEffect(() => {
    savedRef.current = saved
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ ...saved, messages: saved.messages.slice(-MAX_SAVED) }))
    } catch {
      // private mode or a full store: the conversation simply is not kept across reloads
    }
  }, [saved, storageKey])

  const refreshRequests = useCallback(async () => {
    const list = await backend.requests(savedRef.current.startedAt)
    if (alive.current) setRequests(list)
  }, [backend])

  const refresh = useCallback(() => {
    void backend.status().then((s) => alive.current && setStatus(s))
    void refreshRequests()
  }, [backend, refreshRequests])

  useEffect(() => {
    alive.current = true
    refresh()
    return () => {
      alive.current = false
    }
  }, [refresh])

  const onAction = useRef(options.onAction)
  onAction.current = options.onAction
  const act = useCallback((action: UiAction) => {
    void onAction.current?.(action).then((problem) => {
      if (problem && alive.current) setNotice({ tone: 'error', text: problem })
    })
  }, [])
  /** a reply that names exactly ONE thing to open is opened at once; several are a choice for the teacher */
  const arrive = (reply: { text: string; actions: UiAction[]; offerOnly?: boolean }, extra: Partial<ChatMessage> = {}) => {
    push({ role: 'assistant', text: reply.text || 'เสร็จแล้ว', ...(reply.actions.length ? { actions: reply.actions } : {}), ...extra })
    if (reply.actions.length === 1 && !reply.offerOnly) act(reply.actions[0])
  }

  const push = (message: Omit<ChatMessage, 'id' | 'at'>) => setSaved((s) => ({ ...s, messages: [...s.messages, { ...message, id: uid(), at: new Date().toISOString() }] }))

  const run = useCallback(
    async (prompt: string, context: AssistantPageContext, key: string) => {
      if (running.current) return
      const me = { jobId: null as string | null, cancelled: false }
      running.current = me
      setPhase('sending')
      setNotice(null)
      try {
        const submitted = await backend.submit({ prompt, context, idempotencyKey: key, conversationId: savedRef.current.conversationId })
        if (!alive.current) return
        if (!submitted.ok) {
          // the same key again after a network failure: the gateway returns the job it already has
          push({ role: 'error', text: submitted.message, retry: { prompt, key: submitted.code === 'network_error' ? key : null } })
          return
        }
        me.jobId = submitted.jobId
        setSaved((s) => ({ ...s, conversationId: submitted.conversationId }))
        if (me.cancelled) void backend.cancel(submitted.jobId)
        const started = Date.now()
        const since = new Date(started - 2000).toISOString()
        for (let round = 0; ; round++) {
          await sleep(round < 8 ? 1000 : 2500)
          if (!alive.current) return
          const job = await backend.job(submitted.jobId)
          if (job?.status === 'succeeded') {
            arrive(parseActions(job.text?.trim() ?? ''), job.usage ? { usage: job.usage } : {})
            if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(JOB_DONE_EVENT))
            break
          }
          if (job && job.status !== 'queued' && job.status !== 'running') {
            if (job.status === 'cancelled' || me.cancelled) push({ role: 'info', text: 'ยกเลิกแล้ว' })
            else {
              const code = job.status === 'expired' ? 'expired' : job.errorCode
              push({ role: 'error', text: jobErrorMessage(code), ...(NO_RETRY_CODES.has(code ?? '') ? {} : { retry: { prompt, key: null } }) })
            }
            break
          }
          if (Date.now() - started > WAIT_LIMIT_MS) {
            push({ role: 'error', text: jobErrorMessage('timeout'), retry: { prompt, key: null } })
            void backend.cancel(submitted.jobId)
            break
          }
          if (job) setPhase(me.cancelled ? 'cancelling' : job.status === 'queued' ? 'queued' : 'working')
          // what the runtime has really done so far (a recorded tool call) — asked every other round
          if (job?.status === 'running' && round % 2 === 1 && backend.activity) {
            void backend.activity(since).then((latest) => alive.current && running.current === me && setProgress(progressText(latest)), () => undefined)
          }
          if (round % 3 === 2) void refreshRequests()
        }
      } finally {
        running.current = null
        if (alive.current) {
          setPhase(null)
          setProgress(null)
          void refreshRequests()
        }
      }
    },
    // push / sleep are stable enough for this loop; backend decides everything else
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [backend, refreshRequests],
  )

  const send = useCallback(
    (text: string, context: AssistantPageContext) => {
      const prompt = text.trim().slice(0, MAX_PROMPT)
      if (!prompt || running.current) return
      push({ role: 'user', text: prompt })
      // a question that only reads stored data is answered directly: no job, no tokens
      const fast = backend.fast ? backend.fast(prompt, context).catch(() => null) : Promise.resolve(null)
      void fast.then((answer) => {
        if (!alive.current) return
        if (answer) arrive(typeof answer === 'string' ? { text: answer, actions: [] } : answer, { source: 'database' })
        else void run(prompt, context, uid())
      })
    },
    [run, backend],
  )

  const retry = useCallback(
    (message: ChatMessage, context: AssistantPageContext) => {
      if (!message.retry || running.current) return
      void run(message.retry.prompt, context, message.retry.key ?? uid())
    },
    [run],
  )

  const cancel = useCallback(() => {
    const current = running.current
    if (!current) return
    current.cancelled = true
    setPhase('cancelling')
    if (current.jobId) void backend.cancel(current.jobId)
  }, [backend])

  const decide = async (request: RequestView, approve: boolean) => {
    setBusyRequestId(request.id)
    setNotice(null)
    const outcome = approve ? await backend.approve(request) : await backend.reject(request)
    if (!alive.current) return
    setNotice(
      outcome.ok
        ? outcome.follow
          ? { tone: 'ok', text: outcome.follow.text, href: outcome.follow.href }
          : { tone: 'ok', text: approve ? `บันทึกแล้ว: ${request.summary}` : 'ปฏิเสธคำขอแล้ว ไม่มีการเปลี่ยนแปลงข้อมูล' }
        : { tone: 'error', text: outcome.message },
    )
    setBusyRequestId(null)
    await refreshRequests()
    // pages that show this data reload themselves (see workspace-page.tsx)
    if (outcome.ok && approve && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(APPLIED_EVENT, { detail: { tool: request.toolName } }))
    // a new draft from a template: the assistant goes on, in this conversation, to write the content
    // into it. What it writes is a proposal — the teacher reviews before/after in the Studio.
    const fill = outcome.ok && approve ? outcome.follow?.fill : undefined
    if (fill && outcome.ok && outcome.follow && savedRef.current.conversationId && !running.current) {
      const { text, href } = outcome.follow
      act({ type: 'open', target: 'document', documentId: fill.documentId })
      push({ role: 'info', text: `${text} — เมนเนมกำลังร่างเนื้อหาลงในเอกสาร…` })
      await run(FILL_PROMPT, { route: href, pageType: 'documents', documentId: fill.documentId }, uid())
      if (alive.current) setNotice({ tone: 'ok', text: `${text} · เปิดใน Studio เพื่อตรวจเนื้อหาที่เมนเนมเสนอ (ก่อน/หลัง) แล้วกดยอมรับ`, href })
    }
  }

  const newChat = useCallback(() => {
    if (running.current) return
    setSaved({ messages: [], conversationId: null, startedAt: new Date().toISOString() })
    setRequests([])
    setNotice(null)
  }, [])

  return {
    status,
    messages: saved.messages,
    requests,
    phase,
    progress,
    busyRequestId,
    notice,
    send,
    retry,
    cancel,
    approve: (r) => decide(r, true),
    reject: (r) => decide(r, false),
    newChat,
    refresh,
    act,
  }
}
