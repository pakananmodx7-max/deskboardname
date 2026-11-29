import { getSupabaseClient, isSupabaseConfigured } from '@/lib/supabase'

/**
 * Browser-side client of the Hermes Gateway (Phase 6B, ADR-0029).
 *
 * The teacher's own session is the only credential: reading goes through
 * RLS (a teacher sees only their own requests and jobs), deciding goes
 * through the hermes-gateway Edge Function, which runs the approval as the
 * signed-in teacher. Nothing here can approve for someone else, and nothing
 * here holds a key.
 *
 * Until migration 0038 and the function are installed every call answers
 * "not available" — the page then shows nothing new.
 */

const FUNCTION_NAME = 'hermes-gateway'

export interface GatewayFailure {
  ok: false
  code: string
  message: string
}
export type GatewayReply<T> = ({ ok: true } & T) | GatewayFailure

export interface HermesGatewayStatus {
  available: boolean
  enabled: boolean
  webJobsEnabled: boolean
  workerOnline: boolean
  writeTools: string[]
}

export interface PendingActionItem {
  key: string
  label: string
  before: Record<string, unknown> | null
  after: Record<string, unknown>
  problem?: string
}

export interface PendingAction {
  id: string
  toolName: string
  summary: string
  title: string
  items: PendingActionItem[]
  itemCount: number
  problemCount: number
  truncated: boolean
  channel: string
  createdAt: string
  expiresAt: string
}

const OFF: HermesGatewayStatus = { available: false, enabled: false, webJobsEnabled: false, workerOnline: false, writeTools: [] }
const GENERIC = 'ไม่สามารถดำเนินการได้ กรุณาลองใหม่อีกครั้ง'

type Loose = Record<string, unknown>
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown): string => (typeof v === 'string' ? v : '')

/** hermes_status() → what the page may show; anything unexpected is "not available". */
export function parseStatus(value: unknown): HermesGatewayStatus {
  if (!isObject(value)) return OFF
  return {
    available: true,
    enabled: value.enabled === true,
    webJobsEnabled: value.web_jobs_enabled === true,
    workerOnline: value.worker_online === true,
    writeTools: Array.isArray(value.write_tools) ? value.write_tools.filter((t): t is string => typeof t === 'string') : [],
  }
}

/** One agent_action_requests row → what the approval card renders. The preview was written by the server, but is still treated as data. */
export function parsePendingAction(row: unknown): PendingAction | null {
  if (!isObject(row) || !text(row.id)) return null
  const preview = isObject(row.preview) ? row.preview : {}
  const items = (Array.isArray(preview.items) ? preview.items : []).filter(isObject).map((item) => ({
    key: text(item.key),
    label: text(item.label).slice(0, 200),
    before: isObject(item.before) ? item.before : null,
    after: isObject(item.after) ? item.after : {},
    ...(text(item.problem) ? { problem: text(item.problem).slice(0, 200) } : {}),
  }))
  return {
    id: text(row.id),
    toolName: text(row.tool_name),
    summary: text(row.summary),
    title: text(preview.title) || text(row.summary),
    items,
    itemCount: typeof preview.itemCount === 'number' ? preview.itemCount : items.length,
    problemCount: typeof preview.problemCount === 'number' ? preview.problemCount : items.filter((i) => i.problem).length,
    truncated: preview.truncated === true,
    channel: text(row.channel),
    createdAt: text(row.created_at),
    expiresAt: text(row.expires_at),
  }
}

/** A value of a before/after cell, for people: scores as numbers, statuses in Thai. */
const LABELS: Record<string, string> = {
  not_submitted: 'ยังไม่ส่ง',
  submitted: 'ส่งแล้ว',
  late: 'ส่งช้า / มาสาย',
  missing: 'ขาดส่ง',
  present: 'มา',
  leave: 'ลา',
  absent: 'ขาด',
}
export function describeValue(value: Record<string, unknown> | null): string {
  if (!value) return '—'
  const parts: string[] = []
  if (typeof value.title === 'string') parts.push(value.title)
  if (typeof value.score === 'number') parts.push(typeof value.maxScore === 'number' ? `${value.score}/${value.maxScore}` : String(value.score))
  else if (value.score === null && 'score' in value) parts.push('ยังไม่มีคะแนน')
  if (typeof value.status === 'string') parts.push(LABELS[value.status] ?? value.status)
  if (typeof value.maxScore === 'number' && typeof value.score !== 'number' && typeof value.title === 'string') parts.push(`เต็ม ${value.maxScore}`)
  if (typeof value.dueDate === 'string' && value.dueDate) parts.push(`ส่งภายใน ${value.dueDate}`)
  return parts.length > 0 ? parts.join(' · ') : '—'
}

/** supabase.functions.invoke's { data, error } → one reply shape; never throws, never shows a token. */
export async function parseInvoke<T>(result: { data: unknown; error: unknown }): Promise<GatewayReply<T>> {
  const scrub = (s: string) => s.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[redacted]')
  let body: unknown = result.data
  if (result.error) {
    const context = (result.error as { context?: Response }).context
    body = context ? await context.json().catch(() => null) : null
  }
  if (isObject(body) && body.ok === true) return body as { ok: true } & T
  const error = isObject(body) && isObject(body.error) ? body.error : {}
  return { ok: false, code: text(error.code) || 'network_error', message: scrub(text(error.message)) || GENERIC }
}

async function invoke<T>(body: Record<string, unknown>): Promise<GatewayReply<T>> {
  if (!isSupabaseConfigured) return { ok: false, code: 'not_available', message: GENERIC }
  try {
    return await parseInvoke<T>(await getSupabaseClient().functions.invoke(FUNCTION_NAME, { body }))
  } catch {
    return { ok: false, code: 'network_error', message: GENERIC }
  }
}

export async function getHermesGatewayStatus(): Promise<HermesGatewayStatus> {
  if (!isSupabaseConfigured) return OFF
  try {
    const { data, error } = await getSupabaseClient().rpc('hermes_status')
    return error ? OFF : parseStatus(data)
  } catch {
    return OFF
  }
}

export async function listPendingActions(): Promise<PendingAction[]> {
  if (!isSupabaseConfigured) return []
  try {
    const { data, error } = await getSupabaseClient()
      .from('agent_action_requests')
      .select('id, tool_name, summary, preview, channel, created_at, expires_at')
      .eq('status', 'pending')
      .neq('channel', 'legacy')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(20)
    if (error) return []
    return ((data ?? []) as unknown[]).map(parsePendingAction).filter((a): a is PendingAction => a !== null)
  } catch {
    return []
  }
}

export const approveAction = (requestId: string) => invoke<{ requestId: string; tool: string; status: string; data: unknown }>({ action: 'approve_action', requestId })
export const rejectAction = (requestId: string) => invoke<{ status: string }>({ action: 'reject_action', requestId })

/**
 * Asks the gateway to prove, with the signed-in teacher's own account, that an
 * agent session can be opened on this project, is seen as an agent's by the
 * database and cannot write a score. It changes nothing.
 */
export const runAgentSelfTest = () => invoke<{ mode: string; agentSession: boolean; scoreWriteBlocked: boolean }>({ action: 'agent_selftest' })

/** Phase 6C will call these from the floating assistant; the gateway already serves them. */
export const submitHermesJob = (input: { kind: 'chat' | 'classroom'; prompt: string; context: unknown; idempotencyKey: string; conversationId?: string }) =>
  invoke<{ duplicate: boolean; job: { id: string; status: string; conversation_id: string } }>({ action: 'submit_job', ...input })
export const cancelHermesJob = (jobId: string) => invoke<{ status: string }>({ action: 'cancel_job', jobId })

// ── Agent connections (Phase 6B.2) ───────────────────────────────────
// These use only what Production already has (agent_connections with its
// own RLS, agent_create_link_code, agent_revoke_connection) — no 0038 needed.

export interface AgentConnection {
  id: string
  label: string
  status: 'active' | 'revoked'
  telegramSuffix: string
  createdAt: string
  lastUsedAt: string | null
  lastHeartbeatAt: string | null
  bridgeVersion: string | null
  expiresAt: string
}

export function parseConnection(row: unknown): AgentConnection | null {
  if (!isObject(row) || !text(row.id)) return null
  return {
    id: text(row.id),
    label: text(row.label).slice(0, 60),
    status: row.status === 'active' ? 'active' : 'revoked',
    // the full Telegram id is not shown; the last three digits are enough to tell accounts apart
    telegramSuffix: String(row.telegram_user_id ?? '').slice(-3),
    createdAt: text(row.created_at),
    lastUsedAt: text(row.last_used_at) || null,
    lastHeartbeatAt: text(row.last_heartbeat_at) || null,
    bridgeVersion: text(row.bridge_version) || null,
    expiresAt: text(row.expires_at),
  }
}

export async function listAgentConnections(): Promise<AgentConnection[] | null> {
  if (!isSupabaseConfigured) return null
  try {
    const { data, error } = await getSupabaseClient()
      .from('agent_connections')
      .select('id, label, status, telegram_user_id, created_at, last_used_at, last_heartbeat_at, bridge_version, expires_at')
      .order('created_at', { ascending: false })
      .limit(10)
    if (error) return null
    return ((data ?? []) as unknown[]).map(parseConnection).filter((c): c is AgentConnection => c !== null)
  } catch {
    return null
  }
}

/** A one-time code (10 minutes) that a bridge trades for its own token. Linking replaces this Telegram account's current connection. */
export async function createLinkCode(telegramUserId: string, label: string): Promise<GatewayReply<{ code: string; expiresAt: string }>> {
  if (!/^[1-9][0-9]{0,12}$/.test(telegramUserId.trim())) return { ok: false, code: 'invalid_arguments', message: 'Telegram user id ต้องเป็นตัวเลข' }
  if (!isSupabaseConfigured) return { ok: false, code: 'not_available', message: GENERIC }
  const { data, error } = await getSupabaseClient().rpc('agent_create_link_code', { p_telegram_user_id: Number(telegramUserId.trim()), p_label: label.trim() || 'Hermes bridge' })
  const row = Array.isArray(data) ? data[0] : null
  if (error || !isObject(row)) return { ok: false, code: 'failed', message: error?.message?.slice(0, 200) || GENERIC }
  return { ok: true, code: text(row.code), expiresAt: text(row.expires_at) }
}

export async function revokeAgentConnection(connectionId: string): Promise<boolean> {
  if (!isSupabaseConfigured) return false
  const { data, error } = await getSupabaseClient().rpc('agent_revoke_connection', { p_connection_id: connectionId })
  return !error && data === true
}

// ── Requests proposed through hermes-agent (the Telegram runtime) ─────
// hermes-agent (deployed, not in this repository) stores every write its
// agent proposes in agent_action_requests and executes it only when the
// teacher approves with their own session AND the exact args_hash of the
// request (so the approval is bound to what the teacher was shown). These
// helpers need nothing beyond what Production already has.

export interface AgentRequest {
  id: string
  toolName: string
  summary: string
  argsHash: string
  createdAt: string
  expiresAt: string
  /** what hermes-agent stored for the teacher to read — shown as data, never executed */
  details: { label: string; value: string }[]
}

const flatten = (value: unknown, prefix = '', out: { label: string; value: string }[] = []): { label: string; value: string }[] => {
  if (out.length >= 12) return out
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
    out.push({ label: prefix || 'ค่า', value: String(value).slice(0, 160) })
  } else if (Array.isArray(value)) {
    value.slice(0, 6).forEach((v, i) => flatten(v, `${prefix}[${i + 1}]`, out))
    if (value.length > 6) out.push({ label: prefix, value: `… อีก ${value.length - 6} รายการ` })
  } else if (isObject(value)) {
    // keys starting with _ are hermes-agent's own bookkeeping (e.g. the revision guard), not for display
    for (const [k, v] of Object.entries(value)) if (!k.startsWith('_')) flatten(v, prefix ? `${prefix}.${k}` : k, out)
  }
  return out
}

export function parseAgentRequest(row: unknown): AgentRequest | null {
  if (!isObject(row) || !text(row.id) || !/^[0-9a-f]{64}$/.test(text(row.args_hash))) return null
  return {
    id: text(row.id),
    toolName: text(row.tool_name),
    summary: text(row.summary).slice(0, 500),
    argsHash: text(row.args_hash),
    createdAt: text(row.created_at),
    expiresAt: text(row.expires_at),
    details: flatten(isObject(row.preview) ? row.preview : {}),
  }
}

/** Pending requests of the signed-in teacher made through hermes-agent (RLS: own rows only). */
export async function listAgentRequests(): Promise<AgentRequest[] | null> {
  if (!isSupabaseConfigured) return null
  const base = () =>
    getSupabaseClient()
      .from('agent_action_requests')
      .select('id, tool_name, summary, preview, args_hash, created_at, expires_at')
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(20)
  try {
    // once migration 0038 is installed, its own requests (channel <> 'legacy') are shown by PendingApprovals instead
    let result = await base().eq('channel', 'legacy')
    if (result.error) result = await base()
    if (result.error) return null
    return ((result.data ?? []) as unknown[]).map(parseAgentRequest).filter((r): r is AgentRequest => r !== null)
  } catch {
    return null
  }
}

/** Executes the request through hermes-agent as THIS teacher, once, bound to the args the teacher saw. */
export async function approveAgentRequest(request: Pick<AgentRequest, 'id' | 'argsHash'>): Promise<GatewayReply<{ status: string }>> {
  if (!isSupabaseConfigured) return { ok: false, code: 'not_available', message: GENERIC }
  try {
    return await parseInvoke<{ status: string }>(await getSupabaseClient().functions.invoke('hermes-agent', { body: { action: 'approve', requestId: request.id, argsHash: request.argsHash } }))
  } catch {
    return { ok: false, code: 'network_error', message: GENERIC }
  }
}

export async function rejectAgentRequest(requestId: string): Promise<boolean> {
  if (!isSupabaseConfigured) return false
  const { data, error } = await getSupabaseClient().rpc('agent_reject_request', { p_request_id: requestId })
  return !error && (data === 'rejected' || data === 'expired')
}
