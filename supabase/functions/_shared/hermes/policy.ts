/**
 * Hermes gateway policy (Phase 6B, ADR-0029) — who is calling, and what a
 * call may do. Pure: no Deno API, no network, no database. The Edge
 * Functions and the tests import the same file.
 *
 * Three channels reach the tool layer:
 *
 *   web     the teacher, in the Class N web app, using their own session.
 *           Clicking "save" IS the decision, so a write runs directly —
 *           exactly as before Phase 6B (the bulk grading bar and the
 *           submission matrix call these tools).
 *   bridge  an agent holding a teacher login (the MCP bridge behind
 *           Telegram). A read runs; a write becomes a pending request.
 *   job     an agent working on a queued web job, holding only that job's
 *           tool token. A read runs under a short-lived agent-scoped
 *           session; a write becomes a pending request.
 *
 * When the caller cannot be shown to be the web app, it is treated as an
 * agent: the uncertain case costs an approval, never an unapproved write.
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
export type Channel = 'web' | 'bridge' | 'job'

/** A tool that is in neither list is treated as a write: unknown never means "safe". */
export function toolAccess(name: string): ToolAccess {
  return (READ_TOOLS as readonly string[]).includes(name) ? 'read' : 'write'
}

/** ALLOWED_ORIGIN may hold one origin or several, comma-separated. '*' and blanks are not origins. */
export function parseAllowedOrigins(value: string | undefined | null): string[] {
  return (value ?? '')
    .split(',')
    .map((v) => v.trim().replace(/\/+$/, ''))
    .filter((v) => /^https?:\/\/[^\s/*]+$/.test(v))
}

export interface ChannelInput {
  /** the request's Origin header (browsers send it on every cross-origin call; the bridge's fetch does not) */
  origin: string | null
  /** parseAllowedOrigins(ALLOWED_ORIGIN) */
  allowedOrigins: string[]
  /** the verified JWT carries hermes_actor = 'agent' */
  agentClaim: boolean
  /** the request authenticated with a job tool token, not a user session */
  jobToken: boolean
}

/**
 * web only when a real browser origin is present AND, where the project
 * configured its origin, it is that origin. Everything else is an agent.
 *
 * What this is and is not: it separates the AGENT from the WEB APP — the
 * model can choose a tool and its arguments, never a request header. It is
 * not a defence against someone who holds the teacher's password; to the
 * system that person is the teacher. Taking the password off the agent's
 * machine is the transition plan in ADR-0029 §6.
 */
export function classifyChannel(input: ChannelInput): Channel {
  if (input.jobToken || input.agentClaim) return 'job'
  const origin = (input.origin ?? '').trim().replace(/\/+$/, '')
  if (!/^https?:\/\/[^\s/]+$/.test(origin)) return 'bridge'
  if (input.allowedOrigins.length > 0) return input.allowedOrigins.includes(origin) ? 'web' : 'bridge'
  // no origin configured for the project: any browser origin counts (the bridge sends none)
  return 'web'
}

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
}

export function toolsForJobKind(kind: string): readonly string[] | null {
  return Object.prototype.hasOwnProperty.call(JOB_KINDS, kind) ? JOB_KINDS[kind] : null
}

export const GATEWAY_LIMITS = {
  promptChars: 8000,
  contextBytes: 8192,
  /** lifetime of the agent-scoped session minted for one tool call */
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
    case 'same_session':
    case 'job_scope':
    case 'tool_not_allowed':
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
  same_session: 'คำขอนี้ต้องอนุมัติจากหน้าเว็บ Class N ไม่ใช่จากช่องทางที่เสนอ',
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
