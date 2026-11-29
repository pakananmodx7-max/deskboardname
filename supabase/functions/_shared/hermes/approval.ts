/**
 * Executing an approved request (Phase 6B, ADR-0029 §3).
 *
 *   1. begin()  — the database moves the request pending → executing as the
 *                 signed-in teacher. It refuses an agent session, another
 *                 teacher, the proposing session, an expired or already
 *                 decided request, and a second approval.
 *   2. the plan is made again; if the "before" state no longer matches the
 *      guard taken at proposal time the request is STALE: nothing is
 *      written and it is closed as failed.
 *   3. the tool's own handler runs once, under the teacher's own RLS, with
 *      the arguments the database froze — not with anything the approval
 *      request sent.
 *   4. finish() records the outcome and, for scores, the before/after of
 *      every value that was written.
 *
 * Pure orchestration over ports.
 */
import { PlanError, scoreChangesOf, type ScoreChange, type WritePlan } from './plan.ts'
import { messageForCode, statusForCode } from './policy.ts'
import type { ToolLike } from './tool-call.ts'

export type BeginResult =
  | { ok: true; request_id: string; tool_name: string; args: unknown; guard: { fingerprint?: string } | null }
  | { ok: false; code: string; status?: string }

export interface ApprovalPorts {
  ctx: unknown
  begin(requestId: string): Promise<BeginResult>
  findTool(name: string): ToolLike | undefined
  validate(tool: ToolLike, args: unknown): { ok: boolean; errors: string[] }
  plan(tool: string, args: unknown): Promise<WritePlan>
  finish(input: { requestId: string; ok: boolean; result: unknown; errorCode?: string; errorMessage?: string; scoreChanges?: ScoreChange[] }): Promise<void>
}

export type ApprovalOutcome =
  | { status: 200; body: { ok: true; requestId: string; tool: string; status: 'succeeded'; data: unknown } }
  | { status: number; body: { ok: false; requestId: string; error: { code: string; message: string } } }

const refuse = (requestId: string, code: string, message = messageForCode(code)): ApprovalOutcome => ({
  status: statusForCode(code),
  body: { ok: false, requestId, error: { code, message } },
})

export async function runApproval(ports: ApprovalPorts, requestId: string): Promise<ApprovalOutcome> {
  const begun = await ports.begin(requestId)
  if (!begun.ok) return refuse(requestId, begun.code)

  // from here the request is "executing": every path must report an outcome
  const fail = async (code: string, message = messageForCode(code)): Promise<ApprovalOutcome> => {
    await ports.finish({ requestId, ok: false, result: null, errorCode: code, errorMessage: message })
    return refuse(requestId, code, message)
  }

  const tool = ports.findTool(begun.tool_name)
  if (!tool) return fail('unknown_tool', 'เครื่องมือนี้ไม่มีอยู่ในระบบแล้ว')
  const checked = ports.validate(tool, begun.args)
  if (!checked.ok) return fail('invalid_arguments', checked.errors.join('; ').slice(0, 400))

  let plan: WritePlan
  try {
    plan = await ports.plan(tool.name, begun.args)
  } catch (err) {
    if (err instanceof PlanError) return fail(err.code, err.message)
    return fail('internal_error', 'ตรวจสอบข้อมูลก่อนบันทึกไม่สำเร็จ')
  }
  const expected = begun.guard?.fingerprint ?? ''
  if (!expected || plan.guard.fingerprint !== expected) return fail('stale_revision')

  let data: unknown
  try {
    data = await tool.handler(ports.ctx, begun.args)
  } catch (err) {
    return fail('execution_failed', err instanceof Error ? err.message.slice(0, 400) : 'บันทึกไม่สำเร็จ')
  }

  await ports.finish({ requestId, ok: true, result: data, scoreChanges: scoreChangesOf(plan, data) })
  return { status: 200, body: { ok: true, requestId, tool: tool.name, status: 'succeeded', data } }
}
