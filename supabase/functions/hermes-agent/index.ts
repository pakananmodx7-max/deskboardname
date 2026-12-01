// deno-lint-ignore-file no-explicit-any
// hermes-agent — the single endpoint between Hermes (via the MCP bridge on
// the VPS) and Class N. Deploy with JWT verification OFF at the gateway
// (`supabase functions deploy hermes-agent --no-verify-jwt`): agent calls
// carry an opaque connection token, not a Supabase JWT, and this function
// authenticates every request itself.
//
//   Agent (Authorization: Bearer cna_…, X-Telegram-User-Id: <numeric id>)
//     action "call"       { tool, args }   read → data; write → approval request
//     action "heartbeat"  { bridgeVersion }
//     action "whoami" | "tools"
//   Bridge setup, no auth (rate limited, single-use code)
//     action "redeem_link_code" { code, telegramUserId } → token (shown once)
//     action "ping"
//   Class N web app (Authorization: Bearer <teacher's Supabase session>)
//     action "status"     → feature flag + whether agent reads can be served
//     action "approve"    { requestId, argsHash } → executes as THIS teacher
//
// Rules: the agent never writes. Reads run as the linked teacher through
// RLS (short-lived JWT minted here, never returned). Writes run only on
// approval, with the approving teacher's own session, exactly once.
import { createClient } from 'npm:@supabase/supabase-js@2'

import { ForbiddenError, NotFoundError, requireTeacherContext, UnauthorizedError, ValidationError } from '../_shared/agent-context.ts'
import { handleCorsPreflight, jsonResponse } from '../_shared/cors.ts'
import { catalogEntry, AGENT_CATALOG, defaultIdempotencyBasis, isRateLimited, isSecretaryTool, parseDisabledTools, redactArgs, SECRETARY_DESCRIPTIONS, splitIdempotencyKey } from '../_shared/hermes/catalog.ts'
import { generateConnectionToken, isConnectionToken, normalizeLinkCode, parseTelegramUserId, sha256Hex, signAgentJwt, tokenHint } from '../_shared/hermes/crypto.ts'
import { checkIdempotencyKey, SECRETARY_SCHEMAS, SecretaryInputError } from '../_shared/hermes/secretary.ts'
import { DOCUMENT_DESCRIPTIONS, DOCUMENT_SCHEMAS, DocumentInputError, isDocumentTool, parseDocumentTools } from '../_shared/hermes/documents.ts'
import { linkAllowed } from '../_shared/hermes/owner-scope.ts'
import { createAdminClient } from '../_shared/supabase-admin.ts'
import { toJsonSchema, validateArgs } from '../_shared/tool-schema.ts'
import { readTools } from '../teacher-agent-tools/tools/read-tools.ts'
import { writeTools } from '../teacher-agent-tools/tools/write-tools.ts'
import { applyBulk, applySingleRow, AtomicWriteError, BULK_RPC, SINGLE_ROW_TOOLS } from './atomic-writes.ts'
import { buildGuardedProposal, GUARDED_TOOLS, revisionFingerprint } from './proposals.ts'
import { buildDocumentProposal, proposeDocumentChanges, proposeDocumentIntent, runDocumentRead, runDocumentWrite } from './document-tools.ts'
import { runSecretaryRead, runSecretaryWrite } from './secretary-tools.ts'

const VERSION = '1.3.3' // 1.3.3: originals the teacher imported are found and usable (own draft version) · 1.3.2: outline can return the template form, proposals are checked against it, people come from the directory · 1.3.1: search text cannot extend a filter · 1.1.0: revision guard on approval; repeats merge only with a pending request
const teacherTools = new Map([...readTools, ...writeTools].map((t) => [t.name, t]))

class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message)
  }
}

const env = (k: string) => Deno.env.get(k) ?? ''
const enabled = () => env('HERMES_AGENT_ENABLED') === 'true'
const disabledTools = () => parseDisabledTools(env('HERMES_AGENT_DISABLED_TOOLS'))
/** document tools are opt-in: none exists for the agent until the owner names it here */
const documentTools = () => parseDocumentTools(env('HERMES_AGENT_DOCUMENT_TOOLS'))
const toolOff = (name: string) => disabledTools().has(name) || (isDocumentTool(name) && !documentTools().has(name))
const approvalTtl = () => {
  const n = Number(env('HERMES_AGENT_APPROVAL_TTL_MINUTES') || 30)
  return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), 5), 1440) : 30
}

function ok(body: Record<string, unknown>, status = 200) {
  return jsonResponse({ ok: true, ...body }, status)
}
function fail(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
  return jsonResponse({ ok: false, error: { code, message }, ...extra }, status)
}

function schemaFor(name: string) {
  if (isDocumentTool(name)) return DOCUMENT_SCHEMAS[name] as any
  return isSecretaryTool(name) ? SECRETARY_SCHEMAS[name] : name === 'get_action_request_status' ? { type: 'object' as const, properties: { requestId: { type: 'string' as const, format: 'uuid' as const } }, required: ['requestId'] } : teacherTools.get(name)?.inputSchema
}

// ---------------------------------------------------------------- agent auth

interface AgentSession {
  connectionId: string
  teacherId: string
  telegramUserId: number
  label: string
  recentEvents: number
}

async function authenticateAgent(req: Request, admin: any): Promise<AgentSession> {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const telegramUserId = parseTelegramUserId(req.headers.get('X-Telegram-User-Id'))
  if (!isConnectionToken(token) || telegramUserId === null) throw new HttpError(401, 'unauthorized', 'การเชื่อมต่อ Hermes ไม่ถูกต้องหรือถูกยกเลิกแล้ว')
  const { data, error } = await admin.rpc('agent_authenticate', { p_token_hash: await sha256Hex(token), p_telegram_user_id: telegramUserId })
  if (error) throw error
  const row = (data ?? [])[0]
  if (!row) throw new HttpError(401, 'unauthorized', 'การเชื่อมต่อ Hermes ไม่ถูกต้องหรือถูกยกเลิกแล้ว')
  return { connectionId: row.connection_id, teacherId: row.teacher_id, telegramUserId, label: row.label, recentEvents: row.recent_events }
}

/** A client that queries PostgREST AS the linked teacher (RLS applies). */
async function teacherClientFor(teacherId: string, connectionId: string) {
  const secret = env('HERMES_AGENT_JWT_SECRET')
  if (!secret) throw new HttpError(503, 'read_identity_not_configured', 'ระบบยังไม่ได้ตั้งค่าให้ Hermes อ่านข้อมูล (HERMES_AGENT_JWT_SECRET)')
  const jwt = await signAgentJwt({ sub: teacherId, connectionId }, secret)
  return createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  })
}

async function log(admin: any, s: { teacherId?: string | null; connectionId?: string | null }, event: string, tool: string | null, okFlag: boolean, errorCode: string | null = null, detail: Record<string, unknown> = {}, requestId: string | null = null) {
  const { error } = await admin.rpc('agent_log', {
    p_teacher_id: s.teacherId ?? null,
    p_connection_id: s.connectionId ?? null,
    p_request_id: requestId,
    p_event: event,
    p_tool: tool,
    p_ok: okFlag,
    p_error_code: errorCode,
    p_detail: detail,
  })
  if (error) console.error('[hermes-agent] activity log failed', error.code)
}

function mapToolError(err: unknown): HttpError {
  if (err instanceof HttpError) return err
  if (err instanceof AtomicWriteError) return new HttpError(err.status, err.code, err.message)
  if (err instanceof UnauthorizedError) return new HttpError(401, 'unauthorized', err.message)
  if (err instanceof ForbiddenError) return new HttpError(403, 'forbidden', err.message)
  if (err instanceof NotFoundError) return new HttpError(404, 'not_found', err.message)
  if (err instanceof ValidationError || err instanceof SecretaryInputError || err instanceof DocumentInputError) return new HttpError(400, 'invalid_arguments', err.message)
  const code = (err as { code?: string })?.code
  if (code === '42501') return new HttpError(403, 'forbidden', 'ไม่มีสิทธิ์ดำเนินการนี้')
  // Table/function missing (e.g. migration 0033 not installed on this project): say so instead of a bare 500.
  if (code === '42P01' || code === '42883' || code === 'PGRST205' || code === 'PGRST202') {
    return new HttpError(503, 'feature_not_installed', 'ฐานข้อมูลของ Class N ยังไม่มีส่วนที่ tool นี้ต้องใช้ (ตรวจสอบว่าติดตั้ง migration 0033 และ 0034 แล้ว) — ไม่มีข้อมูลใดถูกเปลี่ยน')
  }
  if (code === '54000') return new HttpError(429, 'too_many_pending', 'มีคำขอรออนุมัติมากเกินไป กรุณาอนุมัติหรือปฏิเสธคำขอเดิมก่อน')
  if (code === '23505') return new HttpError(409, 'idempotency_conflict', 'คีย์ป้องกันคำขอซ้ำนี้ถูกใช้กับข้อมูลอื่นแล้ว')
  console.error('[hermes-agent] unexpected error', code ?? (err as Error)?.name)
  return new HttpError(500, 'internal_error', 'เกิดข้อผิดพลาดในการประมวลผลคำขอ')
}

// ---------------------------------------------------------------- agent actions

/** identical proposals in a row that are followed past closed requests before giving up (10-minute window) */
const MAX_REPEAT_HOPS = 30
const isOpenRequest = (r: { status: string; expires_at: string }) => r.status === 'pending' && Date.parse(r.expires_at) > Date.now()

async function agentCall(admin: any, session: AgentSession, body: any): Promise<Response> {
  const tool = typeof body.tool === 'string' ? body.tool : ''
  const entry = catalogEntry(tool)
  if (!entry) throw new HttpError(400, 'unknown_tool', `ไม่รู้จัก tool ชื่อ "${tool}"`)
  if (toolOff(tool)) throw new HttpError(403, 'tool_disabled', `tool "${tool}" ถูกปิดใช้งานโดยผู้ดูแลระบบ`)
  if (isRateLimited(session.recentEvents)) {
    await log(admin, session, 'rate_limited', tool, false, 'rate_limited')
    throw new HttpError(429, 'rate_limited', 'เรียกใช้งานถี่เกินไป กรุณารอสักครู่')
  }

  const raw = body.args && typeof body.args === 'object' && !Array.isArray(body.args) ? body.args : {}
  const { args, idempotencyKey } = splitIdempotencyKey(raw)
  const schema = schemaFor(tool)!
  const forValidation = isSecretaryTool(tool) && idempotencyKey !== undefined ? { ...args, idempotencyKey } : args
  const check = validateArgs(schema, forValidation)
  if (!check.ok) throw new HttpError(400, 'invalid_arguments', check.errors.join('; '))

  if (tool === 'get_action_request_status') {
    const { data, error } = await admin
      .from('agent_action_requests')
      .select('id, tool_name, status, summary, expires_at, finished_at, result, error_code, error_message')
      .eq('id', args.requestId)
      .eq('teacher_id', session.teacherId)
      .maybeSingle()
    if (error) throw error
    if (!data) throw new HttpError(404, 'not_found', 'ไม่พบคำขอนี้')
    const status = data.status === 'pending' && Date.parse(data.expires_at) <= Date.now() ? 'expired' : data.status
    await log(admin, session, 'read', tool, true)
    return ok({ tool, kind: 'read', data: { requestId: data.id, tool: data.tool_name, status, summary: data.summary, expiresAt: data.expires_at, finishedAt: data.finished_at, result: data.result, errorCode: data.error_code, errorMessage: data.error_message } })
  }

  const client = await teacherClientFor(session.teacherId, session.connectionId)
  const ctx = { teacherId: session.teacherId, client }

  if (entry.kind === 'read') {
    try {
      const data = isDocumentTool(tool) ? await runDocumentRead(client, tool, args) : isSecretaryTool(tool) ? await runSecretaryRead(client, tool, args) : await teacherTools.get(tool)!.handler(ctx, args)
      await log(admin, session, 'read', tool, true, null, redactArgs(args))
      return ok({ tool, kind: 'read', data })
    } catch (err) {
      const e = mapToolError(err)
      await log(admin, session, 'read', tool, false, e.code, redactArgs(args))
      throw e
    }
  }

  // A document Change Set: a proposal row bound to the document's current revision. It changes nothing;
  // the teacher reviews before/after in the Document Studio and accepts there (the database refuses an
  // agent session that tries to accept or commit).
  if (entry.kind === 'propose') {
    try {
      const data = tool === 'propose_document_intent' ? await proposeDocumentIntent(client, args) : await proposeDocumentChanges(client, args)
      await log(admin, session, 'propose', tool, true, null, redactArgs(args))
      return ok({ tool, kind: 'propose', ...data })
    } catch (err) {
      const e = mapToolError(err)
      await log(admin, session, 'propose', tool, false, e.code, redactArgs(args))
      throw e
    }
  }

  // Write tool → approval request (never executed here).
  try {
    const explicitKey = checkIdempotencyKey(idempotencyKey)
    const basis = defaultIdempotencyBasis(session.connectionId, tool, args)
    const proposal = isDocumentTool(tool) ? await buildDocumentProposal(client, tool, args) : await buildGuardedProposal(client, tool, args)
    const create = async (key: string) => {
      const { data, error } = await admin.rpc('agent_create_request', {
        p_teacher_id: session.teacherId,
        p_connection_id: session.connectionId,
        p_tool: tool,
        p_args: proposal.args,
        p_summary: proposal.summary.slice(0, 2000),
        p_preview: proposal.preview,
        p_idempotency_key: key,
        p_ttl_minutes: approvalTtl(),
      })
      if (error) throw error
      return (data ?? [])[0]
    }
    // Two identical proposals arriving at the same moment: one inserts, the other hits the unique key —
    // asking again then finds the row the first one made.
    const createOnce = async (key: string) => {
      try {
        return await create(key)
      } catch (err) {
        if ((err as { code?: string })?.code === '23505' && !String((err as { message?: string })?.message ?? '').includes('reused with different')) return await create(key)
        throw err
      }
    }
    let req = await createOnce(explicitKey ?? (await sha256Hex(basis)).slice(0, 40))
    // The default key merges a repeat only with a request that is still OPEN (pending and not past its
    // expiry). Past a decided or expired one the same proposal is a new request: each closed request
    // leads to the next key, so any number of repeats works and simultaneous repeats end on the same row.
    // An explicit key keeps its exact meaning: the same key always returns the same request.
    if (!explicitKey) {
      for (let hop = 0; hop < MAX_REPEAT_HOPS && req && !isOpenRequest(req); hop++) {
        req = await createOnce((await sha256Hex(`${basis}|after:${req.id}`)).slice(0, 40))
      }
    }
    if (!req) throw new HttpError(500, 'internal_error', 'สร้างคำขอไม่สำเร็จ')
    const open = isOpenRequest(req)
    const status = req.status === 'pending' && !open ? 'expired' : req.status
    await log(admin, session, 'propose', tool, true, null, redactArgs(args), req.id)
    return ok({
      tool,
      kind: 'write',
      status: open ? 'pending_approval' : status,
      requestId: req.id,
      summary: req.summary,
      expiresAt: req.expires_at,
      message: open ? 'สร้างคำขอแล้ว ยังไม่มีการเปลี่ยนแปลงข้อมูลจนกว่าครูจะกดอนุมัติใน Class N (เมนู Hermes Agent → รออนุมัติ)' : `คำขอนี้มีอยู่แล้ว สถานะ: ${status}`,
    })
  } catch (err) {
    const e = mapToolError(err)
    await log(admin, session, 'propose', tool, false, e.code, redactArgs(args))
    throw e
  }
}

const redeemAttempts = new Map<string, { count: number; since: number }>()

async function redeem(req: Request, admin: any, body: any): Promise<Response> {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  const now = Date.now()
  const slot = redeemAttempts.get(ip)
  if (slot && now - slot.since < 600_000 && slot.count >= 10) throw new HttpError(429, 'rate_limited', 'ลองผูกบัญชีหลายครั้งเกินไป กรุณารอ 10 นาที')
  redeemAttempts.set(ip, slot && now - slot.since < 600_000 ? { count: slot.count + 1, since: slot.since } : { count: 1, since: now })

  const code = normalizeLinkCode(body.code)
  const telegramUserId = parseTelegramUserId(body.telegramUserId)
  if (!code || telegramUserId === null) throw new HttpError(400, 'invalid_arguments', 'กรุณาระบุรหัสเชื่อมต่อ (CN-XXXXX-XXXXX) และ Telegram user id ที่เป็นตัวเลข')
  // owner-only mode (owner-scope.ts): the code is left unused and no connection is made
  if (!(await linkAllowed(admin, await sha256Hex(code)))) throw new HttpError(403, 'not_offered', 'การเชื่อมต่อ Hermes ยังไม่เปิดให้บัญชีนี้ใช้งาน')
  const token = generateConnectionToken()
  const { data, error } = await admin.rpc('agent_redeem_link_code', {
    p_code_hash: await sha256Hex(code),
    p_telegram_user_id: telegramUserId,
    p_token_hash: await sha256Hex(token),
    p_token_hint: tokenHint(token),
  })
  if (error) throw error
  const row = (data ?? [])[0]
  const messages: Record<string, string> = {
    invalid_code: 'รหัสเชื่อมต่อไม่ถูกต้อง',
    code_used: 'รหัสนี้ถูกใช้ไปแล้ว กรุณาสร้างรหัสใหม่ใน Class N',
    code_expired: 'รหัสหมดอายุแล้ว กรุณาสร้างรหัสใหม่ใน Class N',
    code_locked: 'รหัสนี้ถูกล็อกเพราะลองผิดหลายครั้ง กรุณาสร้างรหัสใหม่',
    telegram_mismatch: 'Telegram user id ไม่ตรงกับที่ระบุตอนสร้างรหัส',
    telegram_taken: 'บัญชี Telegram นี้ผูกกับบัญชี Class N อื่นอยู่แล้ว',
    not_teacher: 'บัญชีนี้ไม่ใช่บัญชีครู',
  }
  if (!row || row.outcome !== 'linked') throw new HttpError(row?.outcome === 'telegram_taken' ? 409 : 400, row?.outcome ?? 'invalid_code', messages[row?.outcome] ?? 'ผูกบัญชีไม่สำเร็จ')
  // The plaintext token exists only in this response.
  return ok({ token, connectionId: row.connection_id, label: row.teacher_label, telegramUserId })
}

// ---------------------------------------------------------------- web actions

async function webStatus(req: Request): Promise<Response> {
  const ctx = await requireTeacherContext(req)
  let readIdentity: 'ok' | 'not_configured' | 'failed' = 'not_configured'
  if (env('HERMES_AGENT_JWT_SECRET')) {
    try {
      const client = await teacherClientFor(ctx.teacherId, '00000000-0000-0000-0000-000000000000')
      const { data, error } = await client.from('profiles').select('id').eq('id', ctx.teacherId).maybeSingle()
      readIdentity = !error && data?.id === ctx.teacherId ? 'ok' : 'failed'
    } catch {
      readIdentity = 'failed'
    }
  }
  return ok({ version: VERSION, enabled: enabled(), readIdentity, approvalTtlMinutes: approvalTtl(), disabledTools: [...disabledTools()], tools: AGENT_CATALOG.filter((t) => t.group !== 'document').map((t) => t.name), documentTools: [...documentTools()] })
}

async function webApprove(req: Request, admin: any, body: any): Promise<Response> {
  const ctx = await requireTeacherContext(req)
  if (!enabled()) throw new HttpError(503, 'agent_disabled', 'ระบบ Hermes ถูกปิดอยู่ จึงยังอนุมัติคำขอไม่ได้ (ปฏิเสธได้ตามปกติ)')
  const requestId = typeof body.requestId === 'string' ? body.requestId : ''
  const argsHash = typeof body.argsHash === 'string' ? body.argsHash : ''
  if (!/^[0-9a-f-]{36}$/i.test(requestId) || !/^[0-9a-f]{64}$/.test(argsHash)) throw new HttpError(400, 'invalid_arguments', 'คำขออนุมัติไม่ถูกต้อง')

  const { data: begun, error } = await admin.rpc('agent_begin_execution', { p_request_id: requestId, p_teacher_id: ctx.teacherId, p_args_hash: argsHash })
  if (error) throw error
  if (!begun?.ok) {
    const messages: Record<string, string> = {
      not_found: 'ไม่พบคำขอนี้',
      not_pending: 'คำขอนี้ถูกดำเนินการหรือปฏิเสธไปแล้ว',
      expired: 'คำขอนี้หมดอายุแล้ว ให้ Hermes เสนอใหม่',
      args_mismatch: 'ข้อมูลคำขอเปลี่ยนไปจากที่แสดง กรุณาโหลดหน้าใหม่',
      connection_revoked: 'การเชื่อมต่อ Hermes ที่เสนอคำขอนี้ถูกยกเลิกแล้ว',
    }
    return fail(409, begun?.code ?? 'not_pending', messages[begun?.code] ?? 'อนุมัติไม่สำเร็จ', { status: begun?.status ?? null })
  }

  const tool = begun.tool_name as string
  const args = begun.args as Record<string, unknown>
  let result: unknown = null
  let errorCode: string | null = null
  let errorMessage: string | null = null
  try {
    if (toolOff(tool)) throw new HttpError(403, 'tool_disabled', `tool "${tool}" ถูกปิดใช้งาน`)
    // Revision guard: the data this write changes must be exactly as it was when Hermes proposed it.
    // Read with the APPROVING teacher's own session; a guarded request without a guard is refused (fail closed).
    // The write itself is then conditioned on the same revisions (atomic-writes.ts), so nothing changed in
    // between can be overwritten either.
    let rev: Record<string, string | null> = {}
    if (GUARDED_TOOLS.has(tool)) {
      const { data: stored, error: storedError } = await admin.from('agent_action_requests').select('preview').eq('id', requestId).eq('teacher_id', ctx.teacherId).maybeSingle()
      if (storedError) throw storedError
      const expected = typeof stored?.preview?._guard === 'string' ? stored.preview._guard : ''
      const current = await revisionFingerprint(ctx.client, tool, args)
      const storedRev = stored?.preview?._rev
      if (!expected || current !== expected || !storedRev || typeof storedRev !== 'object' || Array.isArray(storedRev)) {
        throw new HttpError(409, 'stale_revision', 'ข้อมูลเปลี่ยนไปหลังจากที่ Hermes เสนอ จึงยังไม่บันทึก — ให้ Hermes เสนอใหม่จากข้อมูลล่าสุด')
      }
      rev = storedRev
    }
    if (SINGLE_ROW_TOOLS.has(tool) || BULK_RPC[tool]) {
      const handler = teacherTools.get(tool)
      const schema = handler?.inputSchema ?? (isSecretaryTool(tool) ? SECRETARY_SCHEMAS[tool as keyof typeof SECRETARY_SCHEMAS] : undefined)
      if (!schema) throw new HttpError(400, 'unknown_tool', 'ไม่รองรับ tool นี้')
      const check = validateArgs(schema, args)
      if (!check.ok) throw new HttpError(400, 'invalid_arguments', check.errors.join('; '))
      result = BULK_RPC[tool] ? await applyBulk(ctx.client, tool, requestId) : await applySingleRow(ctx.client, tool, args, rev)
    } else if (isDocumentTool(tool)) {
      // only a NEW draft is ever made here, with the approving teacher's own session
      if (catalogEntry(tool)?.kind !== 'write') throw new HttpError(400, 'unknown_tool', 'ไม่รองรับ tool นี้')
      const check = validateArgs(DOCUMENT_SCHEMAS[tool] as any, args)
      if (!check.ok) throw new HttpError(400, 'invalid_arguments', check.errors.join('; '))
      result = await runDocumentWrite(ctx.client, tool, args)
    } else if (isSecretaryTool(tool)) {
      result = await runSecretaryWrite(ctx.client, tool, args, requestId)
    } else {
      const handler = teacherTools.get(tool)
      if (!handler || catalogEntry(tool)?.kind !== 'write') throw new HttpError(400, 'unknown_tool', 'ไม่รองรับ tool นี้')
      const check = validateArgs(handler.inputSchema, args)
      if (!check.ok) throw new HttpError(400, 'invalid_arguments', check.errors.join('; '))
      result = await handler.handler(ctx, args)
    }
  } catch (err) {
    const e = mapToolError(err)
    errorCode = e.code
    errorMessage = e.message
  }
  const { error: finishError } = await admin.rpc('agent_finish_execution', {
    p_request_id: requestId,
    p_ok: errorCode === null,
    p_result: errorCode === null ? (result ?? {}) : null,
    p_error_code: errorCode,
    p_error_message: errorMessage,
  })
  if (finishError) console.error('[hermes-agent] could not record the outcome', finishError.code)
  return errorCode === null ? ok({ status: 'succeeded', result }) : fail(422, errorCode, errorMessage ?? 'ดำเนินการไม่สำเร็จ', { status: 'failed' })
}

// ---------------------------------------------------------------- router

Deno.serve(async (req: Request) => {
  const preflight = handleCorsPreflight(req)
  if (preflight) return preflight
  if (req.method !== 'POST') return fail(405, 'method_not_allowed', 'ใช้ได้เฉพาะ POST เท่านั้น')

  let body: any
  try {
    body = await req.json()
  } catch {
    return fail(400, 'invalid_json', 'รูปแบบคำขอไม่ถูกต้อง (ต้องเป็น JSON)')
  }
  const action = typeof body?.action === 'string' ? body.action : ''

  try {
    if (action === 'ping') return ok({ version: VERSION, enabled: enabled() })
    if (action === 'status') return await webStatus(req)

    const admin = createAdminClient()
    if (action === 'approve') return await webApprove(req, admin, body)

    if (!enabled()) return fail(503, 'agent_disabled', 'ระบบ Hermes ใน Class N ถูกปิดอยู่')
    if (action === 'redeem_link_code') return await redeem(req, admin, body)

    const session = await authenticateAgent(req, admin)
    switch (action) {
      case 'call':
        return await agentCall(admin, session, body)
      case 'heartbeat': {
        const version = typeof body.bridgeVersion === 'string' ? body.bridgeVersion.slice(0, 40) : 'unknown'
        const { error } = await admin.rpc('agent_heartbeat', { p_connection_id: session.connectionId, p_bridge_version: version })
        if (error) throw error
        return ok({ at: new Date().toISOString() })
      }
      case 'whoami':
        return ok({ connectionId: session.connectionId, label: session.label, telegramUserId: session.telegramUserId, version: VERSION })
      case 'tools':
        return ok({
          tools: AGENT_CATALOG.filter((t) => !toolOff(t.name)).map((t) => ({
            name: t.name,
            kind: t.kind,
            group: t.group,
            description: isDocumentTool(t.name) ? DOCUMENT_DESCRIPTIONS[t.name] : isSecretaryTool(t.name) ? SECRETARY_DESCRIPTIONS[t.name] : teacherTools.get(t.name)?.description ?? 'สถานะคำขออนุมัติที่ Hermes เสนอ',
            inputSchema: toJsonSchema(schemaFor(t.name)!),
          })),
        })
    }
    return fail(400, 'unknown_action', 'ไม่รู้จัก action นี้')
  } catch (err) {
    const e = mapToolError(err)
    return fail(e.status, e.code, e.message)
  }
})
