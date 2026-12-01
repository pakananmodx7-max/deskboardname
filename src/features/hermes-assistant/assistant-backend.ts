/**
 * What the floating assistant needs from a backend — and the two backends.
 *
 *   live  the teacher's own session only: jobs go through the hermes-gateway
 *         Edge Function into the queue (migration 0038/0040); job state and
 *         requests are read back under the teacher's Row Level Security;
 *         approving runs on the server as the signed-in teacher.
 *   demo  no Supabase at all (local demo and every Vercel Preview, ADR-0011):
 *         canned answers held in memory so the interface can be looked at.
 *         Nothing leaves the browser.
 *
 * Nothing here holds a key, calls a model, or decides who may do what.
 */
import { getSupabaseClient, isSupabaseConfigured } from '@/lib/supabase'
import { ASSISTANT_NAME } from '@/features/hermes-assistant/assistant-identity'
import { ENABLE_SMART_DOCUMENTS } from '@/lib/feature-flags'
import { draftFollowUp, type FollowUp } from './draft-follow-up'
import { fastAnswer, matchFastPath } from './fast-path'
import { answerNavigation, matchNavigation } from './navigation'
import type { ActivityEvent } from './progress'
import type { UiAction } from './ui-actions'
import { approveAction, approveAgentRequest, cancelHermesJob, getHermesGatewayStatus, rejectAction, rejectAgentRequest, submitHermesJob } from '@/services/hermes-gateway-client'
import { STALE_MESSAGE, viewRequest, type RequestView } from '@/services/hermes-request-view'

import type { AssistantPageContext } from './page-context'

export interface AssistantStatus {
  /** show the assistant at all */
  offered: boolean
  /** jobs can be queued right now */
  ready: boolean
  workerOnline: boolean
  demo: boolean
}

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'expired'
/** only what the runtime reported about one job — nothing here is ever estimated */
export interface JobUsage {
  model: string | null
  inputTokens: number | null
  outputTokens: number | null
  durationMs: number | null
}

export interface JobState {
  id: string
  status: JobStatus
  text: string | null
  errorCode: string | null
  usage?: JobUsage
}

/** "1,240 + 96 โทเคน · 3.6 วินาที" — or says plainly that the runtime did not report tokens */
export function usageLabel(usage: JobUsage | undefined): string {
  if (!usage) return ''
  const seconds = usage.durationMs !== null ? `${(usage.durationMs / 1000).toFixed(1)} วินาที` : null
  const tokens =
    usage.inputTokens !== null && usage.outputTokens !== null
      ? `${usage.inputTokens.toLocaleString('th-TH')} + ${usage.outputTokens.toLocaleString('th-TH')} โทเคน (เข้า + ออก)`
      : 'ไม่ทราบจำนวนโทเคน (ระบบ AI ไม่ได้รายงาน)'
  return [tokens, seconds, usage.model].filter(Boolean).join(' · ')
}

/** a reply made without a model call: text, and UI Actions when the request was to open something */
export type FastReply = string | { text: string; actions: UiAction[]; offerOnly?: boolean }

export type Outcome = { ok: true; follow?: FollowUp } | { ok: false; code: string; message: string }

export interface AssistantBackend {
  status(): Promise<AssistantStatus>
  submit(input: { prompt: string; context: AssistantPageContext; idempotencyKey: string; conversationId: string | null }): Promise<({ ok: true; jobId: string; conversationId: string }) | { ok: false; code: string; message: string }>
  job(jobId: string): Promise<JobState | null>
  /** a read-only question answered from the database with no model call; null = ask เมนเนม */
  fast?(prompt: string, context: AssistantPageContext): Promise<FastReply | null>
  /** the latest tool call the runtime made for this teacher since `sinceIso` (a recorded event, not an estimate); null = none */
  activity?(sinceIso: string): Promise<ActivityEvent | null>
  cancel(jobId: string): Promise<void>
  /** requests proposed since the conversation began, newest last */
  requests(sinceIso: string): Promise<RequestView[]>
  approve(request: RequestView): Promise<Outcome>
  reject(request: RequestView): Promise<Outcome>
}

const JOB_STATUSES: JobStatus[] = ['queued', 'running', 'succeeded', 'failed', 'cancelled', 'expired']

export const JOB_ERRORS: Record<string, string> = {
  timeout: `${ASSISTANT_NAME} ใช้เวลานานเกินไป จึงหยุดงานนี้ ลองถามให้สั้นลงหรือลองใหม่อีกครั้ง`,
  cancelled: 'ยกเลิกแล้ว',
  expired: `${ASSISTANT_NAME} ไม่ได้รับงานนี้ (ผู้ช่วยอาจออฟไลน์อยู่) ลองใหม่อีกครั้ง`,
  runtime_unreachable: `ติดต่อ${ASSISTANT_NAME}ไม่ได้ในขณะนี้ ลองใหม่อีกครั้ง`,
  runtime_busy: `${ASSISTANT_NAME} กำลังยุ่งอยู่ ลองใหม่อีกครั้งในอีกสักครู่`,
  provider_quota: 'โควตาหรือวงเงินของบริการ AI ที่ Hermes ใช้เต็มแล้ว จึงยังตอบไม่ได้ — ต้องให้ผู้ดูแลระบบตรวจวงเงินก่อน (ลองใหม่ตอนนี้จะไม่ช่วย)',
  provider_rate_limited: 'บริการ AI ถูกเรียกใช้ถี่เกินไปชั่วคราว รอสักครู่แล้วลองใหม่',
  provider_unavailable: 'บริการ AI ไม่พร้อมใช้งานชั่วคราว ลองใหม่อีกครั้งในอีกสักครู่',
  provider_auth: `${ASSISTANT_NAME} เชื่อมต่อบริการ AI ไม่ได้ (การยืนยันตัวตนถูกปฏิเสธ) — ต้องให้ผู้ดูแลระบบตรวจการตั้งค่า`,
  provider_error: 'บริการ AI ตอบกลับด้วยข้อผิดพลาด ลองใหม่อีกครั้ง หากยังไม่ได้ให้แจ้งผู้ดูแลระบบ',
  hermes_disabled: `ผู้ช่วย${ASSISTANT_NAME}ยังปิดอยู่`,
  assistant_not_offered: `ผู้ช่วย${ASSISTANT_NAME}ยังไม่เปิดให้บัญชีนี้ใช้งาน`,
  rate_limited: 'ใช้งานผู้ช่วยครบจำนวนต่อชั่วโมงแล้ว กรุณาลองใหม่ภายหลัง',
  too_many_active: 'มีงานของผู้ช่วยค้างอยู่ กรุณารอให้เสร็จก่อน',
  unauthorized: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่',
  network_error: 'เชื่อมต่อไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่',
}
/** trying again right away cannot help (and could only cost money): no retry button */
export const NO_RETRY_CODES = new Set(['provider_quota', 'provider_auth', 'hermes_disabled', 'assistant_not_offered', 'unauthorized'])
export const jobErrorMessage = (code: string | null): string => JOB_ERRORS[code ?? ''] ?? `${ASSISTANT_NAME} ทำงานนี้ไม่สำเร็จ ลองใหม่อีกครั้ง`

/**
 * "เปิดคำสั่งวันพ่อ" · "พาไปหน้าทะเบียนบุคลากร": a UI Action from program logic and the teacher's own document
 * list (read under Row Level Security) — no job, no model call. null = not navigation: ask เมนเนม.
 */
async function navigationReply(prompt: string, context: AssistantPageContext, client: ReturnType<typeof getSupabaseClient> | null): Promise<FastReply | null> {
  if (!ENABLE_SMART_DOCUMENTS) return null
  const intent = matchNavigation(prompt, Boolean(context.documentId))
  if (!intent) return null
  if (intent.kind !== 'document') return answerNavigation(intent, [])
  const { getStudioServices } = await import('@/features/smart-documents/studio-services')
  const documents = await getStudioServices(client).api.listDocuments()
  return answerNavigation(intent, documents.map((d) => ({ id: d.id, title: d.title, categoryKey: d.categoryKey, status: d.status, updatedAt: d.updatedAt })))
}

export const liveBackend: AssistantBackend = {
  async fast(prompt, context) {
    if (!ENABLE_SMART_DOCUMENTS) return null
    const navigating = matchNavigation(prompt, Boolean(context.documentId)) !== null
    const kind = navigating ? null : matchFastPath(prompt)
    if (!navigating && !kind) return null
    const [{ fetchSmartDocumentsAccess }, { getStudioServices }] = await Promise.all([
      import('@/features/smart-documents/access'),
      import('@/features/smart-documents/studio-services'),
    ])
    // the same owner-only rule as the Studio: an account that may not use it is answered by เมนเนม as before
    if ((await fetchSmartDocumentsAccess()) !== 'allowed') return null
    if (navigating) return navigationReply(prompt, context, getSupabaseClient())
    if (!kind) return null
    const { api, registry } = getStudioServices(getSupabaseClient())
    const templates = async () => {
      const names = new Map((await api.listCategories()).map((c) => [c.key, c.name]))
      const out: { name: string; category: string }[] = []
      for (const t of await api.listTemplates()) if (await api.latestVerifiedVersion(t.id)) out.push({ name: t.name, category: names.get(t.categoryKey) ?? t.categoryKey })
      return out
    }
    return fastAnswer(kind, { registry, templates })
  },
  async activity(sinceIso) {
    // the teacher's own log rows (policy: teacher_id = auth.uid()); only tool calls of the runtime
    const { data, error } = await getSupabaseClient()
      .from('agent_activity_log')
      .select('tool_name, event, ok, created_at')
      .in('event', ['read', 'propose', 'denied'])
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(1)
    if (error || !data || data.length === 0) return null
    const row = data[0] as { tool_name: string | null; event: string; ok: boolean; created_at: string }
    return { tool: row.tool_name, event: row.event, ok: row.ok, at: row.created_at }
  },
  async status() {
    const s = await getHermesGatewayStatus()
    return { offered: s.available && s.webJobsEnabled && s.workerRegistered, ready: s.available && s.webJobsEnabled, workerOnline: s.workerOnline, demo: false }
  },
  async submit({ prompt, context, idempotencyKey, conversationId }) {
    const reply = await submitHermesJob({ kind: 'assistant', prompt, context, idempotencyKey, ...(conversationId ? { conversationId } : {}) })
    if (!reply.ok) return { ok: false, code: reply.code, message: JOB_ERRORS[reply.code] ?? reply.message }
    return { ok: true, jobId: reply.job.id, conversationId: reply.job.conversation_id }
  },
  async job(jobId) {
    try {
      const { data, error } = await getSupabaseClient().from('hermes_jobs').select('id, status, result, error_code, model, input_tokens, output_tokens, duration_ms').eq('id', jobId).maybeSingle()
      if (error || !data) return null
      const row = data as { id: string; status: string; result: { text?: unknown } | null; error_code: string | null; model: string | null; input_tokens: number | null; output_tokens: number | null; duration_ms: number | null }
      const status = JOB_STATUSES.find((s) => s === row.status)
      if (!status) return null
      const usage: JobUsage = { model: row.model, inputTokens: row.input_tokens, outputTokens: row.output_tokens, durationMs: row.duration_ms }
      return { id: row.id, status, text: typeof row.result?.text === 'string' ? row.result.text : null, errorCode: row.error_code, ...(status === 'succeeded' ? { usage } : {}) }
    } catch {
      return null
    }
  },
  async cancel(jobId) {
    await cancelHermesJob(jobId)
  },
  async requests(sinceIso) {
    try {
      const { data, error } = await getSupabaseClient()
        .from('agent_action_requests')
        .select('id, tool_name, summary, preview, args_hash, channel, status, created_at, expires_at, error_code, error_message')
        .gte('created_at', sinceIso)
        .order('created_at', { ascending: true })
        .limit(30)
      if (error) return []
      return ((data ?? []) as unknown[]).map((row) => viewRequest(row)).filter((r): r is RequestView => r !== null)
    } catch {
      return []
    }
  },
  async approve(request) {
    // a request made through the runtime's own tools (hermes-agent) is approved there, bound to the
    // exact arguments shown; one made through the gateway's job tools is approved by the gateway
    const reply = request.channel === 'legacy' ? await approveAgentRequest({ id: request.id, argsHash: request.argsHash }) : await approveAction(request.id)
    if (reply.ok) {
      // a new draft: fill what the school registry knows and say what is still missing
      const follow = await draftFollowUp(request.toolName, 'result' in reply ? reply.result : undefined)
      return follow ? { ok: true, follow } : { ok: true }
    }
    return { ok: false, code: reply.code, message: reply.code === 'stale_revision' ? STALE_MESSAGE : reply.message }
  },
  async reject(request) {
    if (request.channel === 'legacy') return (await rejectAgentRequest(request.id)) ? { ok: true } : { ok: false, code: 'failed', message: 'ปฏิเสธไม่สำเร็จ ลองใหม่อีกครั้ง' }
    const reply = await rejectAction(request.id)
    return reply.ok ? { ok: true } : { ok: false, code: reply.code, message: reply.message }
  },
}

/** In memory, for the demo build. It never talks to anything. */
export function createDemoBackend(now: () => number = Date.now): AssistantBackend {
  const jobs = new Map<string, { at: number; text: string; cancelled: boolean }>()
  const rows: Record<string, unknown>[] = []
  let n = 0
  const propose = (tool: string, summary: string, preview: Record<string, unknown>) => {
    rows.push({ id: `demo-${++n}`, tool_name: tool, summary, preview, args_hash: '0'.repeat(64), channel: 'demo', status: 'pending', created_at: new Date(now()).toISOString(), expires_at: new Date(now() + 30 * 60_000).toISOString() })
  }
  const answer = (prompt: string, context: AssistantPageContext): string => {
    if (/นัดหมาย|ประชุม/.test(prompt)) {
      propose('create_calendar_event', 'เพิ่มนัดหมาย “ประชุมฝ่ายวิชาการ”', { title: 'ประชุมฝ่ายวิชาการ', dueDate: new Date(now() + 86400_000 + 7 * 3600_000).toISOString().slice(0, 10), timeLabel: '09:00–10:00 น.' })
      return 'เสนอนัดหมาย **ประชุมฝ่ายวิชาการ** พรุ่งนี้ 09:00–10:00 แล้ว รอคุณอนุมัติด้านล่าง (ยังไม่ได้บันทึก)'
    }
    if (/เพิ่มงาน|สร้างงาน/.test(prompt)) {
      propose('create_personal_task', 'สร้างงาน “ตรวจข้อสอบ ม.6”', { title: 'ตรวจข้อสอบ ม.6', priority: 'high' })
      return 'เสนอสร้างงาน **ตรวจข้อสอบ ม.6** แล้ว รอคุณอนุมัติด้านล่าง'
    }
    if (/โน้ต/.test(prompt)) {
      propose('create_note', 'สร้างโน้ต', { title: `โน้ตจาก${ASSISTANT_NAME}`, body: prompt.slice(0, 200) })
      return 'เสนอสร้างโน้ตแล้ว รอคุณอนุมัติด้านล่าง'
    }
    return `นี่คือ**โหมดตัวอย่าง** — ยังไม่ได้เชื่อมกับผู้ช่วยจริง\n\n- หน้าที่เปิดอยู่: ${context.pageType}\n- คำถามของคุณ: ${prompt.slice(0, 120)}`
  }
  return {
    status: () => Promise.resolve({ offered: true, ready: true, workerOnline: true, demo: true }),
    // navigation works in the demo build too (its own in-memory documents), so the flow can be tried without a server
    fast: (prompt, context) => navigationReply(prompt, context, null),
    submit({ prompt, context }) {
      const id = `demo-job-${++n}`
      jobs.set(id, { at: now(), text: answer(prompt, context), cancelled: false })
      return Promise.resolve({ ok: true as const, jobId: id, conversationId: 'demo' })
    },
    job(jobId) {
      const j = jobs.get(jobId)
      if (!j) return Promise.resolve(null)
      if (j.cancelled) return Promise.resolve({ id: jobId, status: 'cancelled' as const, text: null, errorCode: 'cancelled' })
      const done = now() - j.at > 700 && !/\/slow/.test(j.text)
      return Promise.resolve({ id: jobId, status: done ? ('succeeded' as const) : ('running' as const), text: done ? j.text : null, errorCode: null })
    },
    cancel(jobId) {
      const j = jobs.get(jobId)
      if (j) j.cancelled = true
      return Promise.resolve()
    },
    requests: () => Promise.resolve(rows.map((r) => viewRequest(r, now())).filter((r): r is RequestView => r !== null)),
    approve(request) {
      const row = rows.find((r) => r.id === request.id)
      if (!row || row.status !== 'pending') return Promise.resolve({ ok: false as const, code: 'not_pending', message: 'คำขอนี้ถูกตัดสินไปแล้ว' })
      row.status = 'succeeded'
      return Promise.resolve({ ok: true as const })
    },
    reject(request) {
      const row = rows.find((r) => r.id === request.id)
      if (row && row.status === 'pending') row.status = 'rejected'
      return Promise.resolve({ ok: true as const })
    },
  }
}

export const defaultBackend = (): AssistantBackend => (isSupabaseConfigured ? liveBackend : createDemoBackend())
