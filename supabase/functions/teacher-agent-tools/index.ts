// Teacher Agent Tool Layer — the one endpoint a tool call arrives at.
//
// It never executes caller-supplied SQL and never lets a caller name an
// arbitrary table/column — every operation is one of the fixed handlers in
// registry.ts, each of which queries Postgres through an RLS-scoped client
// of the user the call is made for (see _shared/agent-context.ts).
//
// Phase 6B.1 — who is calling is decided by the CREDENTIAL presented
// (see _shared/hermes/policy.ts), never by a header such as Origin:
//   • a teacher's own session  → the handler runs, as it always has
//     (the web app's bulk grading and submission matrix use this);
//   • an agent connection token (x-agent-token) → a READ runs under an
//     agent session of the teacher the token is bound to; a WRITE writes
//     NOTHING: it becomes a pending request the teacher approves in the
//     web app.
// The service-role client is used only to verify the credential, to open
// and register the agent session, to store that pending request and to
// write the audit log — never to read or write class data.
//
// Request shape:  POST { "tool": "<name>", "args": { ... } }
// Response shape: { "ok": true,  "tool": "<name>", "data": ... }
//              or  { "ok": false, "tool": "<name>" | null, "error": { "code", "message" } }
// A write that became a request answers ok: true with
//   data: { status: "pending_approval", written: false, requestId, summary, expiresAt, ... }
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts'
import { ForbiddenError, NotFoundError, requireTeacherContext, UnauthorizedError, ValidationError } from '../_shared/agent-context.ts'
import { createAdminClient } from '../_shared/supabase-admin.ts'
import { validateArgs } from '../_shared/tool-schema.ts'
import { agentSessionDeps } from '../_shared/hermes-runtime.ts'
import { AgentSessionError, openAgentSession } from '../_shared/hermes/agent-session.ts'
import { sha256Hex } from '../_shared/hermes/canonical.ts'
import { planWrite } from '../_shared/hermes/plan.ts'
import { supabasePlanDb } from '../_shared/hermes/plan-db.ts'
import { AGENT_CALLS_PER_MINUTE, messageForCode, presentedCredential } from '../_shared/hermes/policy.ts'
import { authenticateAgent, logToolEvent, proposeAction } from '../_shared/hermes/store.ts'
import { runToolCall } from '../_shared/hermes/tool-call.ts'
import { findTool } from './registry.ts'

interface AgentToolRequestBody {
  tool?: unknown
  args?: unknown
}

function errorResponse(tool: string | null, status: number, code: string, message: string): Response {
  return jsonResponse({ ok: false, tool, error: { code, message } }, status)
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req)
  if (preflight) return preflight

  if (req.method !== 'POST') {
    return errorResponse(null, 405, 'method_not_allowed', 'ใช้ได้เฉพาะ POST เท่านั้น')
  }

  let body: AgentToolRequestBody
  try {
    body = await req.json()
  } catch {
    return errorResponse(null, 400, 'invalid_json', 'รูปแบบคำขอไม่ถูกต้อง (ต้องเป็น JSON)')
  }

  const toolName = body.tool
  if (typeof toolName !== 'string' || toolName.trim() === '') {
    return errorResponse(null, 400, 'missing_tool', 'กรุณาระบุชื่อ tool')
  }

  const tool = findTool(toolName)
  if (!tool) {
    return errorResponse(toolName, 400, 'unknown_tool', `ไม่รู้จัก tool ชื่อ "${toolName}"`)
  }

  const rawArgs = body.args ?? {}
  const { ok: argsOk, errors: argErrors } = validateArgs(tool.inputSchema, rawArgs)
  if (!argsOk) {
    return errorResponse(toolName, 400, 'invalid_arguments', argErrors.join('; '))
  }

  try {
    const credential = presentedCredential((name) => req.headers.get(name))

    // ── an agent: its own token, never the teacher's session ─────────
    if (credential.kind === 'agent') {
      const admin = createAdminClient()
      const agent = await authenticateAgent(admin, await sha256Hex(credential.token), credential.telegramUserId)
      if (!agent) return errorResponse(toolName, 401, 'unauthorized', messageForCode('unauthorized'))
      if (agent.recentEvents >= AGENT_CALLS_PER_MINUTE) {
        await logToolEvent(admin, agent.teacherId, { event: 'rate_limited', tool: toolName, ok: false, errorCode: 'rate_limited' }, {}, agent.connectionId).catch(() => undefined)
        return errorResponse(toolName, 429, 'rate_limited', messageForCode('rate_limited'))
      }
      const session = await openAgentSession(agentSessionDeps(admin), { userId: agent.teacherId, jobId: null, connectionId: agent.connectionId })
      try {
        const ctx = { teacherId: agent.teacherId, client: session.client }
        const outcome = await runToolCall(
          {
            ctx,
            plan: (name, args) => planWrite(supabasePlanDb(session.client), name, args),
            propose: (input) => proposeAction(admin, input),
            log: (entry) => logToolEvent(admin, agent.teacherId, entry, { channel: 'agent' }, agent.connectionId),
          },
          { tool, args: rawArgs, channel: 'agent', teacherId: agent.teacherId, connectionId: agent.connectionId, jobId: null },
        )
        return jsonResponse(outcome.body, outcome.status)
      } finally {
        await session.close()
      }
    }
    // a job token belongs to hermes-gateway; a malformed agent credential is never "the teacher"
    if (credential.kind === 'job' || credential.kind === 'invalid') {
      return errorResponse(toolName, 401, 'unauthorized', messageForCode('unauthorized'))
    }

    // ── the teacher's own session ────────────────────────────────────
    const ctx = await requireTeacherContext(req)
    const outcome = await runToolCall(
      {
        ctx,
        // never reached for a teacher's own session: runToolCall runs the handler directly
        plan: (name, args) => planWrite(supabasePlanDb(ctx.client), name, args),
        propose: () => Promise.resolve({ ok: false, code: 'invalid_channel' }),
        log: () => Promise.resolve(),
      },
      { tool, args: rawArgs, channel: 'user', teacherId: ctx.teacherId, connectionId: null, jobId: null },
    )
    return jsonResponse(outcome.body, outcome.status)
  } catch (err) {
    if (err instanceof UnauthorizedError) return errorResponse(toolName, 401, 'unauthorized', err.message)
    if (err instanceof ForbiddenError) return errorResponse(toolName, 403, 'forbidden', err.message)
    if (err instanceof NotFoundError) return errorResponse(toolName, 404, 'not_found', err.message)
    if (err instanceof ValidationError) return errorResponse(toolName, 400, 'invalid_arguments', err.message)
    if (err instanceof AgentSessionError) return errorResponse(toolName, 503, 'agent_session_unavailable', messageForCode('agent_session_unavailable'))
    console.error(`[teacher-agent-tools] tool="${toolName}"`, err instanceof Error ? err.message : err)
    return errorResponse(toolName, 500, 'internal_error', 'เกิดข้อผิดพลาดในการประมวลผลคำขอ')
  }
})
