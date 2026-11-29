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
    p_session: input.session,
  })) as ProposeResult
}

/** `agent_log` is the audit function Production already has; reads on an agent channel are recorded with it. */
export async function logToolEvent(admin: any, teacherId: string, entry: { event: 'read' | 'denied'; tool: string; ok: boolean; errorCode?: string }, detail: Record<string, unknown> = {}): Promise<void> {
  await rpc(admin, 'agent_log', {
    p_teacher_id: teacherId,
    p_connection_id: null,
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
