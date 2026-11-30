/**
 * Hermes gateway policy (Phase 6B.1, ADR-0030) — who is calling, and what a
 * call may do. Pure: no Deno API, no network, no database. The Edge
 * Functions and the tests import the same file.
 *
 * WHO IS CALLING is decided by the CREDENTIAL a request presents, verified
 * on the server against a stored hash or by the Auth server. It is never
 * decided by a header any HTTP client can set: Origin, Referer, User-Agent
 * and the like are not read anywhere in the gateway.
 *
 *   user   a teacher's own session (verified by the Auth server). The
 *          teacher is acting: a write runs directly, exactly as before
 *          Phase 6B (the bulk grading bar and the submission matrix).
 *   agent  an agent connection token (x-agent-token, stored as SHA-256 in
 *          agent_connections, bound to one teacher). A read runs under an
 *          agent session of that teacher; a write becomes a pending request.
 *   job    the tool token of one running job (x-hermes-job-token). Same
 *          rights as agent, limited to that job's tools and lifetime.
 *
 * A request that carries an agent or job token is an AGENT request even if
 * it also carries a user session: an agent credential can only ever narrow.
 *
 * What this cannot do: tell a teacher from someone who holds that teacher's
 * password. An agent must therefore never be given the password — it gets
 * its own token (ADR-0030 §4, the bridge transition).
 */

export const READ_TOOLS = [
  'list_classrooms',
  'list_assignments',
  'get_missing_submissions',
  'get_classroom_summary',
  'get_student_summary',
  'get_classroom_submission_summary',
] as const

export const WRITE_TOOLS = [
  'create_assignment',
  'copy_assignment_to_classrooms',
  'mark_attendance_bulk',
  'mark_submission_status',
  'mark_submission_status_bulk',
  'set_assignment_scores_bulk',
] as const

export type ToolAccess = 'read' | 'write'
export type Channel = 'user' | 'agent' | 'job'

/** A tool that is in neither list is treated as a write: unknown never means "safe". */
export function toolAccess(name: string): ToolAccess {
  return (READ_TOOLS as readonly string[]).includes(name) ? 'read' : 'write'
}

export type PresentedCredential =
  | { kind: 'job'; token: string }
  | { kind: 'agent'; token: string; telegramUserId: string }
  | { kind: 'user'; token: string }
  | { kind: 'none' }
  | { kind: 'invalid'; reason: string }

const TOKEN = /^[0-9a-f]{64}$/

/**
 * Which credential does this request present? Only the three headers that
 * carry a secret are looked at. Agent credentials win over a user session,
 * and a malformed agent credential is an error — it never falls back to
 * "treat as the teacher".
 */
export function presentedCredential(header: (name: string) => string | null): PresentedCredential {
  const job = header('x-hermes-job-token')
  const agent = header('x-agent-token')
  if (job !== null && agent !== null) return { kind: 'invalid', reason: 'two agent credentials' }
  if (job !== null) return TOKEN.test(job) ? { kind: 'job', token: job } : { kind: 'invalid', reason: 'malformed job token' }
  if (agent !== null) {
    const telegram = header('x-agent-telegram-id') ?? ''
    if (!TOKEN.test(agent)) return { kind: 'invalid', reason: 'malformed agent token' }
    if (!/^[1-9][0-9]{0,12}$/.test(telegram)) return { kind: 'invalid', reason: 'missing telegram id' }
    return { kind: 'agent', token: agent, telegramUserId: telegram }
  }
  const bearer = (header('authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  // three dot-separated parts = a session token; the project's public key alone is not an identity
  return bearer.split('.').length === 3 ? { kind: 'user', token: bearer } : { kind: 'none' }
}

/** agent calls per connection per minute (agent_authenticate counts them) */
export const AGENT_CALLS_PER_MINUTE = 60

/**
 * What a queued job of each kind may call. The gateway computes this — a
 * request body never names its own tools. Write tools in a job only ever
 * PROPOSE. Tools the owner has switched off are dropped again in SQL.
 */
export const JOB_KINDS: Record<string, readonly string[]> = {
  /** a question about the teacher's own classes; nothing can change */
  chat: READ_TOOLS,
  /** classroom work: may also propose attendance, assignments, statuses and scores */
  classroom: [...READ_TOOLS, ...WRITE_TOOLS],
  /**
   * the floating web assistant (Phase 6C): the job is answered by the teacher's own Hermes runtime, which
   * uses ITS OWN linked Class N tools (hermes-agent, the same as on Telegram) — so the gateway hands this
   * job no tool of its own, and the database hands it only to a worker bound to that teacher (0040)
   */
  assistant: [],
}

export function toolsForJobKind(kind: string): readonly string[] | null {
  return Object.prototype.hasOwnProperty.call(JOB_KINDS, kind) ? JOB_KINDS[kind] : null
}

export const GATEWAY_LIMITS = {
  promptChars: 8000,
  contextBytes: 8192,
  /** lifetime of an agent session signed by the gateway itself (shared-secret mode only) */
  agentJwtSeconds: 60,
  /** what a tool result may weigh before it is refused (keeps the model's context small) */
  toolResultBytes: 200_000,
} as const

/** Claims of an ALREADY VERIFIED JWT (never use this to decide whether a token is valid). */
export function readJwtClaims(token: string): Record<string, unknown> {
  const part = token.split('.')[1]
  if (!part) return {}
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const bytes = Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0))
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes))
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** HTTP status for a refusal code coming back from the database functions. */
export function statusForCode(code: string): number {
  switch (code) {
    case 'unauthorized':
      return 401
    case 'forbidden':
    case 'agent_forbidden':
    case 'job_scope':
    case 'connection_scope':
    case 'connection_revoked':
    case 'tool_not_allowed':
    case 'assistant_not_offered':
      return 403
    case 'not_found':
      return 404
    case 'invalid_arguments':
    case 'invalid_idempotency_key':
    case 'invalid_channel':
    case 'unknown_tool':
    case 'too_large':
      return 400
    case 'rate_limited':
    case 'too_many_pending':
    case 'too_many_active':
    case 'tool_budget_exceeded':
      return 429
    case 'hermes_disabled':
    case 'tool_disabled':
    case 'approval_unavailable':
    case 'agent_session_unavailable':
      return 503
    default:
      return 409
  }
}

const MESSAGES: Record<string, string> = {
  assistant_not_offered: 'ผู้ช่วย Hermes ยังไม่เปิดให้บัญชีนี้ใช้งาน',
  hermes_disabled: 'ผู้ช่วย Hermes ยังปิดอยู่ (ผู้ดูแลระบบยังไม่เปิดใช้งาน)',
  tool_disabled: 'เครื่องมือนี้ยังไม่เปิดให้ผู้ช่วยใช้',
  approval_unavailable: 'ระบบอนุมัติยังไม่พร้อม จึงยังไม่บันทึกข้อมูลใด ๆ',
  agent_session_unavailable: 'ระบบยังไม่พร้อมให้ผู้ช่วยอ่านข้อมูลจากหน้าเว็บ',
  too_many_pending: 'มีคำขอที่รออนุมัติมากเกินไป กรุณาอนุมัติหรือปฏิเสธคำขอเดิมก่อน',
  idempotency_conflict: 'คำขอนี้ซ้ำกับคำขอที่รออยู่แต่รายละเอียดไม่ตรงกัน',
  job_scope: 'งานนี้ไม่มีสิทธิ์เสนอการเปลี่ยนแปลงนี้',
  tool_not_allowed: 'งานนี้ไม่ได้รับอนุญาตให้ใช้เครื่องมือนี้',
  tool_budget_exceeded: 'งานนี้เรียกใช้เครื่องมือครบจำนวนที่กำหนดแล้ว',
  job_not_active: 'งานนี้สิ้นสุดหรือถูกยกเลิกแล้ว',
  not_found: 'ไม่พบรายการนี้ หรือคุณไม่มีสิทธิ์เข้าถึง',
  not_pending: 'คำขอนี้ถูกตัดสินไปแล้ว',
  expired: 'คำขอนี้หมดอายุแล้ว กรุณาให้ผู้ช่วยเสนอใหม่',
  connection_scope: 'การเชื่อมต่อของผู้ช่วยไม่ถูกต้องหรือถูกยกเลิกแล้ว',
  connection_revoked: 'การเชื่อมต่อที่เสนอคำขอนี้ถูกยกเลิกแล้ว จึงอนุมัติไม่ได้',
  agent_forbidden: 'ผู้ช่วยไม่มีสิทธิ์อนุมัติ ต้องเป็นครูเจ้าของข้อมูลเท่านั้น',
  stale_revision: 'ข้อมูลเปลี่ยนไปหลังจากที่ผู้ช่วยเสนอ จึงยังไม่บันทึก กรุณาให้ผู้ช่วยเสนอใหม่',
  not_supported: 'คำขอนี้มาจากระบบเดิมและอนุมัติจากที่นี่ไม่ได้',
  rate_limited: 'ใช้งานผู้ช่วยครบจำนวนต่อชั่วโมงแล้ว กรุณาลองใหม่ภายหลัง',
  too_many_active: 'มีงานของผู้ช่วยค้างอยู่หลายงาน กรุณารอให้เสร็จก่อน',
  unauthorized: 'ไม่ได้รับอนุญาต',
  forbidden: 'บัญชีนี้ไม่มีสิทธิ์ใช้งานส่วนนี้',
}

export function messageForCode(code: string): string {
  return MESSAGES[code] ?? 'ไม่สามารถดำเนินการได้'
}
