// Teacher Agent Tool Layer — the one endpoint a tool call arrives at.
//
// It never executes caller-supplied SQL and never lets a caller name an
// arbitrary table/column — every operation is one of the fixed handlers in
// registry.ts, each of which queries Postgres through the CALLER'S OWN
// RLS-scoped Supabase client (see _shared/agent-context.ts).
//
// Phase 6B — server-side approval. Who is calling decides what a WRITE tool
// does (see _shared/hermes/policy.ts):
//   • the teacher in the web app  → the handler runs, as it always has;
//   • an agent (the MCP bridge)   → NOTHING is written: the call becomes a
//     pending request the teacher approves in the web app.
// A read tool runs for both. The service-role client is used only to verify
// the session, to store that pending request through hermes_propose_action
// and to write the audit log — never to read or write class data.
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
import { planWrite } from '../_shared/hermes/plan.ts'
import { supabasePlanDb } from '../_shared/hermes/plan-db.ts'
import { classifyChannel, parseAllowedOrigins, readJwtClaims } from '../_shared/hermes/policy.ts'
import { logToolEvent, proposeAction } from '../_shared/hermes/store.ts'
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
    const ctx = await requireTeacherContext(req)
    // the token was verified by requireTeacherContext; its claims are only read here
    const claims = readJwtClaims((req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, ''))
    const channel = classifyChannel({
      origin: req.headers.get('Origin'),
      // HERMES_WEB_ORIGINS may list several origins (apex, www); ALLOWED_ORIGIN is the single one CORS already uses
      allowedOrigins: parseAllowedOrigins(Deno.env.get('HERMES_WEB_ORIGINS') ?? Deno.env.get('ALLOWED_ORIGIN')),
      agentClaim: claims.hermes_actor === 'agent',
      jobToken: false,
    })
    const admin = createAdminClient()
    const outcome = await runToolCall(
      {
        ctx,
        plan: (name, args) => planWrite(supabasePlanDb(ctx.client), name, args),
        propose: (input) => proposeAction(admin, input),
        log: (entry) => logToolEvent(admin, ctx.teacherId, entry, { channel }),
      },
      {
        tool,
        args: rawArgs,
        channel,
        teacherId: ctx.teacherId,
        sessionId: typeof claims.session_id === 'string' ? claims.session_id : null,
        jobId: null,
      },
    )
    return jsonResponse(outcome.body, outcome.status)
  } catch (err) {
    if (err instanceof UnauthorizedError) return errorResponse(toolName, 401, 'unauthorized', err.message)
    if (err instanceof ForbiddenError) return errorResponse(toolName, 403, 'forbidden', err.message)
    if (err instanceof NotFoundError) return errorResponse(toolName, 404, 'not_found', err.message)
    if (err instanceof ValidationError) return errorResponse(toolName, 400, 'invalid_arguments', err.message)
    console.error(`[teacher-agent-tools] tool="${toolName}"`, err)
    return errorResponse(toolName, 500, 'internal_error', 'เกิดข้อผิดพลาดในการประมวลผลคำขอ')
  }
})
