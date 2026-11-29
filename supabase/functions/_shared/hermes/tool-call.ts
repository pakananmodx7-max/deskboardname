/**
 * One tool call, on any channel (Phase 6B, ADR-0029 §3).
 *
 * THE RULE THIS FILE EXISTS FOR: on an agent channel a write tool's handler
 * is never invoked. The call is turned into a plan and stored as a pending
 * request; the handler runs later, once, when the teacher approves in the
 * web app (approval.ts). Nothing in a request body can change that — there
 * is no "confirmed" flag to send.
 *
 * Pure orchestration over ports, so the rule is unit-tested without Deno.
 */
import { proposalKey } from './canonical.ts'
import { PlanError, type WritePlan } from './plan.ts'
import { messageForCode, statusForCode, toolAccess, type Channel } from './policy.ts'

export interface ToolLike {
  name: string
  handler: (ctx: unknown, args: unknown) => Promise<unknown>
}

export interface ProposeInput {
  teacherId: string
  tool: string
  args: unknown
  summary: string
  preview: unknown
  guard: unknown
  idempotencyKey: string
  channel: 'bridge' | 'job'
  jobId: string | null
  session: string | null
}

export type ProposeResult =
  | { ok: true; duplicate: boolean; request: { id: string; status: string; expires_at: string; summary: string } }
  | { ok: false; code: string }

export interface ToolCallPorts {
  /** the caller's own, RLS-scoped context handed to a handler */
  ctx: unknown
  plan(tool: string, args: unknown): Promise<WritePlan>
  propose(input: ProposeInput): Promise<ProposeResult>
  /** best effort: a failed audit write never fails a read */
  log(entry: { event: 'read' | 'denied'; tool: string; ok: boolean; errorCode?: string }): Promise<void>
}

export interface ToolCallInput {
  tool: ToolLike
  args: unknown
  channel: Channel
  teacherId: string
  /** the proposing login's session id (bridge) — it can never approve its own proposal */
  sessionId: string | null
  jobId: string | null
}

export type ToolCallOutcome =
  | { status: 200; body: { ok: true; tool: string; data: unknown } }
  | { status: number; body: { ok: false; tool: string; error: { code: string; message: string } } }

const refuse = (tool: string, code: string, message = messageForCode(code)): ToolCallOutcome => ({
  status: statusForCode(code),
  body: { ok: false, tool, error: { code, message } },
})

export async function runToolCall(ports: ToolCallPorts, input: ToolCallInput): Promise<ToolCallOutcome> {
  const name = input.tool.name
  const access = toolAccess(name)

  // the teacher at the web app, or any read: the handler runs under the caller's own RLS
  if (access === 'read' || input.channel === 'web') {
    const data = await input.tool.handler(ports.ctx, input.args)
    if (input.channel !== 'web') await ports.log({ event: 'read', tool: name, ok: true }).catch(() => undefined)
    return { status: 200, body: { ok: true, tool: name, data } }
  }

  // an agent and a write: plan, store, stop
  let plan: WritePlan
  try {
    plan = await ports.plan(name, input.args)
  } catch (err) {
    if (err instanceof PlanError) return refuse(name, err.code, err.message)
    throw err
  }

  let result: ProposeResult
  try {
    result = await ports.propose({
      teacherId: input.teacherId,
      tool: name,
      args: input.args,
      summary: plan.summary,
      preview: plan.preview,
      guard: plan.guard,
      idempotencyKey: await proposalKey({ teacherId: input.teacherId, channel: input.channel, tool: name, args: input.args, scope: input.jobId }),
      channel: input.channel,
      jobId: input.jobId,
      session: input.sessionId,
    })
  } catch {
    // the approval store is not installed or not reachable: fail closed
    return refuse(name, 'approval_unavailable')
  }
  if (!result.ok) return refuse(name, result.code)

  return {
    status: 200,
    body: {
      ok: true,
      tool: name,
      data: {
        status: 'pending_approval',
        written: false,
        requestId: result.request.id,
        summary: result.request.summary,
        expiresAt: result.request.expires_at,
        itemCount: plan.counts.items,
        problemCount: plan.counts.problems,
        duplicate: result.duplicate,
        message:
          'ยังไม่ได้บันทึกข้อมูล — คำขอนี้รอให้ครูตรวจและอนุมัติในเว็บ Class N (เมนู Hermes › คำขอที่รออนุมัติ) จึงจะมีผล',
      },
    },
  }
}
