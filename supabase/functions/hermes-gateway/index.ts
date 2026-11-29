// deno-lint-ignore-file no-explicit-any
// Hermes Gateway — Phase 6B (ADR-0029). The one door between the Class N
// web app, the Hermes worker and the tool layer.
//
// Three kinds of caller, three credentials, and none can stand in for
// another:
//
//   the teacher (web app)  Authorization: Bearer <their session>
//       status · submit_job · cancel_job · approve_action · reject_action
//   the worker             x-hermes-worker-token: <secret made on its own machine>
//       worker_heartbeat · worker_claim · worker_renew · worker_complete · worker_fail
//   a running job          x-hermes-job-token: <secret made for that one claim>
//       tool
//
// The worker never receives a user id, a user session or any key of the
// project: it gets a prompt, a bounded page context, the names of the tools
// the job may call, and the job's own tool token. The service-role client
// below calls only the server-only hermes_* functions and the audit log;
// class data is always read through the caller's own RLS — the teacher's
// session, or for a job a one-minute agent-scoped session that the database
// keeps read-only (see _shared/hermes/agent-jwt.ts).
//
// Deploy with JWT verification off for this function: it authenticates
// every caller itself, and two of the three do not carry a user JWT.
//
// Request:  POST { "action": "<name>", ... }
// Response: { "ok": true, ... } or { "ok": false, "error": { "code", "message" } }
import { createClient } from 'npm:@supabase/supabase-js@2'

import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts'
import { ForbiddenError, NotFoundError, requireTeacherContext, UnauthorizedError, ValidationError } from '../_shared/agent-context.ts'
import { createAdminClient } from '../_shared/supabase-admin.ts'
import { validateArgs } from '../_shared/tool-schema.ts'
import { mintAgentJwt } from '../_shared/hermes/agent-jwt.ts'
import { runApproval } from '../_shared/hermes/approval.ts'
import { randomToken, sha256Hex } from '../_shared/hermes/canonical.ts'
import { planWrite } from '../_shared/hermes/plan.ts'
import { supabasePlanDb } from '../_shared/hermes/plan-db.ts'
import { classifyChannel, GATEWAY_LIMITS, messageForCode, parseAllowedOrigins, readJwtClaims, statusForCode, toolsForJobKind } from '../_shared/hermes/policy.ts'
import {
  approveBegin,
  cancelJob,
  claimJob,
  completeJob,
  failJob,
  finishAction,
  gatewayStatus,
  jobToolContext,
  proposeAction,
  rejectAction,
  renewJob,
  submitJob,
  workerHeartbeat,
} from '../_shared/hermes/store.ts'
import { runToolCall } from '../_shared/hermes/tool-call.ts'
import { findTool } from '../teacher-agent-tools/registry.ts'

const refuse = (code: string, message = messageForCode(code), status = statusForCode(code)): Response =>
  jsonResponse({ ok: false, error: { code, message } }, status)

/** A refusal from a hermes_* function ({ ok: false, code }) becomes an HTTP refusal; anything else passes through. */
const relay = (result: any): Response => (result && result.ok === false ? refuse(String(result.code ?? 'failed')) : jsonResponse(result ?? { ok: true }))

const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.slice(0, max) : '')
const uuid = (value: unknown): string | null => (typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value : null)

/** The teacher at the web app: a real session, not an agent's, from the app's own origin. */
async function requireWebTeacher(req: Request) {
  const ctx = await requireTeacherContext(req)
  const claims = readJwtClaims((req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, ''))
  const channel = classifyChannel({
    origin: req.headers.get('Origin'),
    // HERMES_WEB_ORIGINS may list several origins (apex, www); ALLOWED_ORIGIN is the single one CORS already uses
    allowedOrigins: parseAllowedOrigins(Deno.env.get('HERMES_WEB_ORIGINS') ?? Deno.env.get('ALLOWED_ORIGIN')),
    agentClaim: claims.hermes_actor === 'agent',
    jobToken: false,
  })
  if (channel !== 'web') throw new ForbiddenError('คำสั่งนี้ทำได้จากหน้าเว็บ Class N เท่านั้น')
  return ctx
}

async function workerHash(req: Request): Promise<string | null> {
  const token = req.headers.get('x-hermes-worker-token') ?? ''
  return /^[0-9a-f]{64}$/.test(token) ? await sha256Hex(token) : null
}

/** One tool call of a running job, under an agent-scoped session for the job's own user. */
async function jobTool(req: Request, admin: any, body: any): Promise<Response> {
  const token = req.headers.get('x-hermes-job-token') ?? ''
  if (!/^[0-9a-f]{64}$/.test(token)) return refuse('unauthorized')
  const toolName = text(body.tool, 60)
  const tool = findTool(toolName)
  if (!tool) return refuse('unknown_tool')
  const args = body.args ?? {}
  const checked = validateArgs(tool.inputSchema, args)
  if (!checked.ok) return refuse('invalid_arguments', checked.errors.join('; '))

  const scope = await jobToolContext(admin, await sha256Hex(token), toolName)
  if (!scope?.ok) return refuse(String(scope?.code ?? 'unauthorized'))

  const secret = Deno.env.get('HERMES_JWT_SECRET') ?? ''
  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  if (secret.length < 32 || !url || !anonKey) return refuse('agent_session_unavailable')
  const jwt = await mintAgentJwt({ secret, userId: scope.user_id, jobId: scope.job_id, now: Math.floor(Date.now() / 1000), ttlSeconds: GATEWAY_LIMITS.agentJwtSeconds })
  const client = createClient(url, anonKey, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${jwt}` } } })
  const ctx = { teacherId: scope.user_id as string, client }

  const outcome = await runToolCall(
    {
      ctx,
      plan: (name, a) => planWrite(supabasePlanDb(client), name, a),
      propose: (input) => proposeAction(admin, input),
      // hermes_job_tool_context already recorded this call in hermes_job_events
      log: () => Promise.resolve(),
    },
    { tool, args, channel: 'job', teacherId: ctx.teacherId, sessionId: null, jobId: scope.job_id },
  )
  if (JSON.stringify(outcome.body).length > GATEWAY_LIMITS.toolResultBytes) return refuse('too_large', 'ผลลัพธ์ของเครื่องมือใหญ่เกินไป กรุณาระบุขอบเขตให้แคบลง')
  return jsonResponse(outcome.body, outcome.status)
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req)
  if (preflight) return preflight
  if (req.method !== 'POST') return refuse('method_not_allowed', 'ใช้ได้เฉพาะ POST เท่านั้น', 405)

  let body: any
  try {
    body = await req.json()
  } catch {
    return refuse('invalid_json', 'รูปแบบคำขอไม่ถูกต้อง (ต้องเป็น JSON)', 400)
  }
  const action = text(body?.action, 40)

  try {
    const admin = createAdminClient()

    // ── a running job ────────────────────────────────────────────────
    if (action === 'tool') return await jobTool(req, admin, body)

    // ── the worker ───────────────────────────────────────────────────
    if (action.startsWith('worker_')) {
      const hash = await workerHash(req)
      if (!hash) return refuse('unauthorized')
      const jobId = uuid(body.jobId)
      switch (action) {
        case 'worker_heartbeat':
          return relay(await workerHeartbeat(admin, hash, { platform: text(body.platform, 40), version: text(body.version, 40), adapter: text(body.adapter, 40) }))
        case 'worker_claim': {
          const toolToken = randomToken()
          const claimed = await claimJob(admin, hash, await sha256Hex(toolToken))
          if (!claimed?.ok) return relay(claimed)
          // the token leaves the gateway once, and only together with the job it belongs to
          return jsonResponse(claimed.job ? { ...claimed, job: { ...claimed.job, tool_token: toolToken } } : claimed)
        }
        case 'worker_renew':
          return jobId ? relay(await renewJob(admin, hash, jobId)) : refuse('invalid_arguments')
        case 'worker_complete':
          return jobId ? relay(await completeJob(admin, hash, jobId, body.result ?? null, body.usage ?? null)) : refuse('invalid_arguments')
        case 'worker_fail':
          return jobId ? relay(await failJob(admin, hash, jobId, text(body.code, 60) || 'failed', text(body.message, 500), body.retryable === true)) : refuse('invalid_arguments')
        default:
          return refuse('unknown_action', 'ไม่รู้จักคำสั่งนี้', 400)
      }
    }

    // ── the teacher, in the web app ──────────────────────────────────
    const ctx = await requireWebTeacher(req)
    switch (action) {
      case 'status':
        return jsonResponse({ ok: true, status: await gatewayStatus(ctx.client) })
      case 'submit_job': {
        const tools = toolsForJobKind(text(body.kind, 40))
        const prompt = text(body.prompt, GATEWAY_LIMITS.promptChars + 1)
        const clientKey = text(body.idempotencyKey, 100)
        const context = typeof body.context === 'object' && body.context !== null && !Array.isArray(body.context) ? body.context : {}
        if (!tools || prompt.trim() === '' || prompt.length > GATEWAY_LIMITS.promptChars || clientKey.length < 8) return refuse('invalid_arguments')
        if (new TextEncoder().encode(JSON.stringify(context)).length > GATEWAY_LIMITS.contextBytes) return refuse('too_large')
        return relay(
          await submitJob(admin, {
            userId: ctx.teacherId,
            kind: text(body.kind, 40),
            prompt,
            context,
            tools,
            idempotencyKey: (await sha256Hex(`${ctx.teacherId}:${clientKey}`)).slice(0, 40),
            conversationId: uuid(body.conversationId),
          }),
        )
      }
      case 'cancel_job': {
        const jobId = uuid(body.jobId)
        return jobId ? relay(await cancelJob(ctx.client, jobId)) : refuse('invalid_arguments')
      }
      case 'reject_action': {
        const requestId = uuid(body.requestId)
        return requestId ? relay(await rejectAction(ctx.client, requestId)) : refuse('invalid_arguments')
      }
      case 'approve_action': {
        const requestId = uuid(body.requestId)
        if (!requestId) return refuse('invalid_arguments')
        const outcome = await runApproval(
          {
            ctx,
            begin: (id) => approveBegin(ctx.client, id),
            findTool,
            validate: (tool: any, args) => validateArgs(tool.inputSchema, args),
            plan: (name, args) => planWrite(supabasePlanDb(ctx.client), name, args),
            finish: (input) => finishAction(admin, ctx.teacherId, input),
          },
          requestId,
        )
        return jsonResponse(outcome.body, outcome.status)
      }
      default:
        return refuse('unknown_action', 'ไม่รู้จักคำสั่งนี้', 400)
    }
  } catch (err) {
    if (err instanceof UnauthorizedError) return refuse('unauthorized', err.message, 401)
    if (err instanceof ForbiddenError) return refuse('forbidden', err.message, 403)
    if (err instanceof NotFoundError) return refuse('not_found', err.message, 404)
    if (err instanceof ValidationError) return refuse('invalid_arguments', err.message, 400)
    console.error(`[hermes-gateway] action="${action}"`, err instanceof Error ? err.message : err)
    return refuse('internal_error', 'เกิดข้อผิดพลาดในการประมวลผลคำขอ', 500)
  }
})
