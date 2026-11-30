// deno-lint-ignore-file no-explicit-any
// Hermes Gateway — Phase 6B.1 (ADR-0029, ADR-0030). The one door between
// the Class N web app, agents, the Hermes worker and the tool layer.
//
// Four kinds of caller, four credentials, and none can stand in for
// another. Which one a request is, is decided by the credential it
// presents — never by Origin or any other header a client can make up:
//
//   the teacher            Authorization: Bearer <their own session>
//       status · submit_job · cancel_job · approve_action · reject_action · agent_selftest
//   an agent (bridge)      x-agent-token + x-agent-telegram-id
//       agent_link (once, with a link code the teacher made in the web app) · agent_heartbeat
//       — its tool calls go to teacher-agent-tools
//   the worker             x-hermes-worker-token
//       worker_heartbeat · worker_claim · worker_renew · worker_complete · worker_fail
//   a running job          x-hermes-job-token
//       tool
//
// A request carrying an agent, worker or job credential can never use a
// teacher action, whatever else it carries. The worker never receives a
// user id, a user session or any key of the project. The service-role
// client below calls only the Auth admin API (to open agent sessions), the
// server-only hermes_* / agent_* functions and the audit log; class data is
// always read through RLS — the teacher's session, or an agent session of
// the teacher that the database keeps read-only (_shared/hermes/agent-session.ts).
//
// Deploy with JWT verification off for this function: it authenticates
// every caller itself, and three of the four do not carry a user JWT.
//
// Request:  POST { "action": "<name>", ... }
// Response: { "ok": true, ... } or { "ok": false, "error": { "code", "message" } }
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts'
import { ForbiddenError, NotFoundError, requireTeacherContext, UnauthorizedError, ValidationError } from '../_shared/agent-context.ts'
import { createAdminClient } from '../_shared/supabase-admin.ts'
import { validateArgs } from '../_shared/tool-schema.ts'
import { agentSessionDeps } from '../_shared/hermes-runtime.ts'
import { AgentSessionError, openAgentSession } from '../_shared/hermes/agent-session.ts'
import { runApproval } from '../_shared/hermes/approval.ts'
import { activeWorkers, linkAllowed, mayQueueJob } from '../_shared/hermes/owner-scope.ts'
import { randomToken, sha256Hex } from '../_shared/hermes/canonical.ts'
import { planWrite } from '../_shared/hermes/plan.ts'
import { supabasePlanDb } from '../_shared/hermes/plan-db.ts'
import { GATEWAY_LIMITS, messageForCode, presentedCredential, statusForCode, toolsForJobKind } from '../_shared/hermes/policy.ts'
import {
  agentHeartbeat,
  approveBegin,
  authenticateAgent,
  cancelJob,
  claimJob,
  completeJob,
  failJob,
  finishAction,
  gatewayStatus,
  jobToolContext,
  proposeAction,
  redeemLinkCode,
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

/**
 * A teacher action needs the teacher's OWN session and nothing else: a
 * request that presents any agent credential is refused, and the database
 * refuses an agent session as an approver on top of that.
 */
async function requireTeacher(req: Request) {
  const credential = presentedCredential((name) => req.headers.get(name))
  if (credential.kind !== 'user' || req.headers.get('x-hermes-worker-token') !== null) {
    throw new ForbiddenError(messageForCode('agent_forbidden'))
  }
  return await requireTeacherContext(req)
}

async function workerHash(req: Request): Promise<string | null> {
  const token = req.headers.get('x-hermes-worker-token') ?? ''
  return /^[0-9a-f]{64}$/.test(token) ? await sha256Hex(token) : null
}

/** One tool call of a running job, under an agent-scoped session for the job's own user. */
async function jobTool(req: Request, admin: any, body: any): Promise<Response> {
  const credential = presentedCredential((name) => req.headers.get(name))
  if (credential.kind !== 'job') return refuse('unauthorized')
  const token = credential.token
  const toolName = text(body.tool, 60)
  const tool = findTool(toolName)
  if (!tool) return refuse('unknown_tool')
  const args = body.args ?? {}
  const checked = validateArgs(tool.inputSchema, args)
  if (!checked.ok) return refuse('invalid_arguments', checked.errors.join('; '))

  const scope = await jobToolContext(admin, await sha256Hex(token), toolName)
  if (!scope?.ok) return refuse(String(scope?.code ?? 'unauthorized'))

  const session = await openAgentSession(agentSessionDeps(admin), { userId: scope.user_id, jobId: scope.job_id, connectionId: null })
  let outcome
  try {
    const ctx = { teacherId: scope.user_id as string, client: session.client }
    outcome = await runToolCall(
      {
        ctx,
        plan: (name, a) => planWrite(supabasePlanDb(session.client), name, a),
        propose: (input) => proposeAction(admin, input),
        // hermes_job_tool_context already recorded this call in hermes_job_events
        log: () => Promise.resolve(),
      },
      { tool, args, channel: 'job', teacherId: ctx.teacherId, connectionId: null, jobId: scope.job_id },
    )
  } finally {
    await session.close()
  }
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

    // ── an agent trading a one-time link code for its own connection ──
    if (action === 'agent_link') {
      const credential = presentedCredential((name) => req.headers.get(name))
      const code = text(body.code, 40).trim().toUpperCase()
      if (credential.kind !== 'agent' || !/^CN-[A-Z0-9]{5}-[A-Z0-9]{5}$/.test(code)) return refuse('unauthorized')
      // owner-only mode: a code of a teacher without a worker of their own is never redeemed (and stays unused)
      if (!(await linkAllowed(admin, await sha256Hex(code)))) return refuse('unauthorized')
      const linked = await redeemLinkCode(admin, {
        codeHash: await sha256Hex(code),
        telegramUserId: credential.telegramUserId,
        tokenHash: await sha256Hex(credential.token),
        tokenHint: credential.token.slice(-4),
      })
      // one answer for every failure: a wrong code and a used code look the same from outside
      return linked.outcome === 'linked' ? jsonResponse({ ok: true, connectionId: linked.connectionId }) : refuse('unauthorized')
    }

    // ── an agent saying "I am running" (no data is read) ──────────────
    if (action === 'agent_heartbeat') {
      const credential = presentedCredential((name) => req.headers.get(name))
      if (credential.kind !== 'agent') return refuse('unauthorized')
      const agent = await authenticateAgent(admin, await sha256Hex(credential.token), credential.telegramUserId)
      if (!agent) return refuse('unauthorized')
      const beat = await agentHeartbeat(admin, agent.connectionId, text(body.version, 40) || 'unknown')
      return jsonResponse({ ok: true, hermesEnabled: beat.hermesEnabled })
    }

    // ── the teacher, with their own session ──────────────────────────
    const ctx = await requireTeacher(req)
    switch (action) {
      case 'status':
        return jsonResponse({ ok: true, status: await gatewayStatus(ctx.client) })
      case 'agent_selftest': {
        // Proves on THIS project, with the teacher's own account, that an agent session
        // can be opened, is seen as an agent's by the database, and cannot write a score.
        // Nothing is changed: the write it attempts matches no row and is refused first.
        const deps = agentSessionDeps(admin)
        const session = await openAgentSession(deps, { userId: ctx.teacherId, jobId: ctx.teacherId, connectionId: null })
        try {
          const attempt = await session.client.from('assignment_submissions').update({ note: null }).eq('id', '00000000-0000-0000-0000-000000000000')
          const blocked = Boolean(attempt.error) && String(attempt.error.message ?? '').includes('agent session cannot write')
          return jsonResponse({ ok: blocked, mode: deps.mode, agentSession: true, scoreWriteBlocked: blocked, ...(blocked ? {} : { error: { code: 'selftest_failed', message: 'agent session was able to attempt a write' } }) }, blocked ? 200 : 500)
        } finally {
          await session.close()
        }
      }
      case 'submit_job': {
        const tools = toolsForJobKind(text(body.kind, 40))
        const prompt = text(body.prompt, GATEWAY_LIMITS.promptChars + 1)
        const clientKey = text(body.idempotencyKey, 100)
        const context = typeof body.context === 'object' && body.context !== null && !Array.isArray(body.context) ? body.context : {}
        if (!tools || prompt.trim() === '' || prompt.length > GATEWAY_LIMITS.promptChars || clientKey.length < 8) return refuse('invalid_arguments')
        if (new TextEncoder().encode(JSON.stringify(context)).length > GATEWAY_LIMITS.contextBytes) return refuse('too_large')
        // a job is only ever answered by a Hermes worker of the teacher's own: without one, nothing is queued
        if (!mayQueueJob((await activeWorkers(admin)) ?? [], ctx.teacherId)) return refuse('assistant_not_offered')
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
    if (err instanceof AgentSessionError) return refuse('agent_session_unavailable')
    console.error(`[hermes-gateway] action="${action}"`, err instanceof Error ? err.message : err)
    return refuse('internal_error', 'เกิดข้อผิดพลาดในการประมวลผลคำขอ', 500)
  }
})
