// deno-lint-ignore-file no-explicit-any
/**
 * The gateway's calls into the database (Phase 6B). `admin` is the Edge
 * Function's service-role client and is used for exactly two kinds of
 * thing: (1) the server-only hermes_* functions, which carry their own
 * checks, and (2) the audit log. It is never used to read or write class
 * data — that always goes through the caller's own RLS-scoped client.
 */
import type { ScoreChange } from './plan.ts'
import type { ProposeInput, ProposeResult } from './tool-call.ts'

async function rpc(client: any, name: string, params: Record<string, unknown>): Promise<any> {
  const { data, error } = await client.rpc(name, params)
  if (error) throw new Error(`${name}: ${error.message ?? 'failed'}`)
  return data
}

export async function proposeAction(admin: any, input: ProposeInput): Promise<ProposeResult> {
  return (await rpc(admin, 'hermes_propose_action', {
    p_teacher_id: input.teacherId,
    p_tool: input.tool,
    p_args: input.args,
    p_summary: input.summary,
    p_preview: input.preview,
    p_guard: input.guard,
    p_idempotency_key: input.idempotencyKey,
    p_channel: input.channel,
    p_job_id: input.jobId,
    p_connection_id: input.connectionId,
  })) as ProposeResult
}

/** `agent_log` is the audit function Production already has; reads on an agent channel are recorded with it. */
export async function logToolEvent(
  admin: any,
  teacherId: string,
  entry: { event: 'read' | 'denied' | 'rate_limited'; tool: string; ok: boolean; errorCode?: string },
  detail: Record<string, unknown> = {},
  connectionId: string | null = null,
): Promise<void> {
  await rpc(admin, 'agent_log', {
    p_teacher_id: teacherId,
    p_connection_id: connectionId,
    p_request_id: null,
    p_event: entry.event,
    p_tool: entry.tool,
    p_ok: entry.ok,
    p_error_code: entry.errorCode ?? null,
    p_detail: detail,
  })
}

/** Runs as the signed-in teacher: the database decides who is approving. */
export const approveBegin = (userClient: any, requestId: string) => rpc(userClient, 'hermes_approve_begin', { p_request_id: requestId })
export const rejectAction = (userClient: any, requestId: string) => rpc(userClient, 'hermes_reject_action', { p_request_id: requestId })
export const cancelJob = (userClient: any, jobId: string) => rpc(userClient, 'hermes_cancel_job', { p_job_id: jobId })
export const gatewayStatus = (userClient: any) => rpc(userClient, 'hermes_status', {})

export async function finishAction(
  admin: any,
  teacherId: string,
  input: { requestId: string; ok: boolean; result: unknown; errorCode?: string; errorMessage?: string; scoreChanges?: ScoreChange[] },
): Promise<void> {
  await rpc(admin, 'hermes_finish_action', {
    p_request_id: input.requestId,
    p_teacher_id: teacherId,
    p_ok: input.ok,
    p_result: input.result ?? null,
    p_error_code: input.errorCode ?? null,
    p_error_message: input.errorMessage ?? null,
    p_score_changes: input.scoreChanges && input.scoreChanges.length > 0 ? input.scoreChanges : null,
  })
}

export const submitJob = (admin: any, input: { userId: string; kind: string; prompt: string; context: unknown; tools: readonly string[]; idempotencyKey: string; conversationId: string | null }) =>
  rpc(admin, 'hermes_submit_job', {
    p_user_id: input.userId,
    p_kind: input.kind,
    p_prompt: input.prompt,
    p_context: input.context,
    p_allowed_tools: [...input.tools],
    p_idempotency_key: input.idempotencyKey,
    p_conversation_id: input.conversationId,
  })

export const workerHeartbeat = (admin: any, tokenHash: string, info: { platform: string; version: string; adapter: string }) =>
  rpc(admin, 'hermes_worker_heartbeat', { p_token_hash: tokenHash, p_platform: info.platform, p_version: info.version, p_adapter: info.adapter })
export const claimJob = (admin: any, tokenHash: string, toolTokenHash: string) => rpc(admin, 'hermes_claim_job', { p_token_hash: tokenHash, p_tool_token_hash: toolTokenHash })
export const renewJob = (admin: any, tokenHash: string, jobId: string) => rpc(admin, 'hermes_renew_job', { p_token_hash: tokenHash, p_job_id: jobId })
export const completeJob = (admin: any, tokenHash: string, jobId: string, result: unknown, usage: unknown) =>
  rpc(admin, 'hermes_complete_job', { p_token_hash: tokenHash, p_job_id: jobId, p_result: result, p_usage: usage ?? null })
export const failJob = (admin: any, tokenHash: string, jobId: string, code: string, message: string, retryable: boolean) =>
  rpc(admin, 'hermes_fail_job', { p_token_hash: tokenHash, p_job_id: jobId, p_error_code: code, p_error_message: message, p_retryable: retryable })
export const jobToolContext = (admin: any, toolTokenHash: string, tool: string) => rpc(admin, 'hermes_job_tool_context', { p_tool_token_hash: toolTokenHash, p_tool: tool })

/**
 * An agent connection token → the teacher it is bound to. `agent_authenticate`
 * is the function Production already has: it checks the hash, the Telegram
 * account the connection was linked for, expiry, revocation and that the
 * owner is still a teacher, and counts the connection's calls of the last minute.
 */
export async function authenticateAgent(admin: any, tokenHash: string, telegramUserId: string): Promise<{ connectionId: string; teacherId: string; recentEvents: number } | null> {
  const rows = (await rpc(admin, 'agent_authenticate', { p_token_hash: tokenHash, p_telegram_user_id: Number(telegramUserId) })) as any[] | null
  const row = Array.isArray(rows) ? rows[0] : rows
  if (!row || !row.teacher_id || !row.connection_id) return null
  return { connectionId: row.connection_id as string, teacherId: row.teacher_id as string, recentEvents: Number(row.recent_events ?? 0) }
}

/** Trades a one-time link code (made by the teacher in the web app) for a connection; the agent keeps the token, the database its hash. */
export async function redeemLinkCode(admin: any, input: { codeHash: string; telegramUserId: string; tokenHash: string; tokenHint: string }): Promise<{ outcome: string; connectionId: string | null }> {
  const rows = (await rpc(admin, 'agent_redeem_link_code', {
    p_code_hash: input.codeHash,
    p_telegram_user_id: Number(input.telegramUserId),
    p_token_hash: input.tokenHash,
    p_token_hint: input.tokenHint,
  })) as any[] | null
  const row = Array.isArray(rows) ? rows[0] : rows
  return { outcome: String(row?.outcome ?? 'invalid_code'), connectionId: (row?.connection_id as string | null) ?? null }
}

export const registerAgentSession = (admin: any, input: { sessionId: string; userId: string; expiresAt: string; jobId: string | null; connectionId: string | null }) =>
  rpc(admin, 'hermes_register_agent_session', {
    p_session_id: input.sessionId,
    p_user_id: input.userId,
    p_expires_at: input.expiresAt,
    p_job_id: input.jobId,
    p_connection_id: input.connectionId,
  })

/** Records that an agent connection's bridge is running (Production's own agent_heartbeat), and whether Hermes is switched on. */
export async function agentHeartbeat(admin: any, connectionId: string, version: string): Promise<{ hermesEnabled: boolean | null }> {
  await rpc(admin, 'agent_heartbeat', { p_connection_id: connectionId, p_bridge_version: version.slice(0, 40) })
  try {
    return { hermesEnabled: Boolean(await rpc(admin, 'hermes_enabled', {})) }
  } catch {
    // migration 0038 not installed: the heartbeat still counts, the switch is simply unknown
    return { hermesEnabled: null }
  }
}
