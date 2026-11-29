import { readdirSync, readFileSync } from 'node:fs'

import { describe, expect, it, vi } from 'vitest'

import { mintAgentJwt, verifyAgentJwt } from '../../../../supabase/functions/_shared/hermes/agent-jwt.ts'
import { AgentSessionError, openAgentSession, type AgentSessionDeps } from '../../../../supabase/functions/_shared/hermes/agent-session.ts'
import { runApproval, type ApprovalPorts, type BeginResult } from '../../../../supabase/functions/_shared/hermes/approval.ts'
import { canonicalJson, proposalKey, randomToken, sha256Hex } from '../../../../supabase/functions/_shared/hermes/canonical.ts'
import {
  PLANNED_TOOLS,
  PlanError,
  planWrite,
  scoreChangesOf,
  type PlanAssignment,
  type PlanAttendance,
  type PlanDb,
  type PlanSubmission,
} from '../../../../supabase/functions/_shared/hermes/plan.ts'
import {
  JOB_KINDS,
  presentedCredential,
  READ_TOOLS,
  readJwtClaims,
  statusForCode,
  toolAccess,
  toolsForJobKind,
  WRITE_TOOLS,
} from '../../../../supabase/functions/_shared/hermes/policy.ts'
import { runToolCall, type ProposeInput, type ProposeResult, type ToolCallPorts } from '../../../../supabase/functions/_shared/hermes/tool-call.ts'
import { TOOL_REGISTRY } from '../registry/tool-registry'

// ==================================================
// Phase 6B — Secure Universal Hermes Gateway: the Deno-independent core.
// Everything here is synthetic. No network, no database, no model.
// The database half of the same rules (leases, one-time execution, RLS,
// the agent write block) is tested in supabase/tests/0038_hermes_gateway.sql.
// ==================================================

const root = new URL('../../../../', import.meta.url)
const read = (path: string): string => readFileSync(new URL(path, root), 'utf-8')

const T = 'aaaaaaaa-0000-4000-8000-000000000001'
const A1 = 'bbbbbbbb-0000-4000-8000-000000000001'
const A2 = 'bbbbbbbb-0000-4000-8000-000000000002'
const S1 = 'cccccccc-0000-4000-8000-000000000001'
const S2 = 'cccccccc-0000-4000-8000-000000000002'
const S9 = 'cccccccc-0000-4000-8000-000000000009'
const C1 = 'dddddddd-0000-4000-8000-000000000001'

interface MemoryState {
  assignments: PlanAssignment[]
  classrooms: { id: string; name: string }[]
  names: Record<string, string>
  submissions: PlanSubmission[]
  members: Record<string, string[]>
  attendance: PlanAttendance[]
}

const memory = (): MemoryState => ({
  assignments: [
    { id: A1, title: 'งานที่ 1', max_score: 10, classroom_id: C1, due_date: null },
    { id: A2, title: 'งานที่ 2', max_score: 20, classroom_id: C1, due_date: '2026-12-01' },
  ],
  classrooms: [{ id: C1, name: 'ห้องทดสอบ' }],
  names: { [S1]: 'นักเรียน หนึ่ง', [S2]: 'นักเรียน สอง' },
  submissions: [{ assignment_id: A1, student_id: S1, status: 'submitted', score: 6, updated_at: '2026-11-01T00:00:00Z' }],
  members: { [C1]: [S1, S2] },
  attendance: [{ student_id: S1, status: 'present', updated_at: '2026-11-01T00:00:00Z' }],
})

const planDb = (state: MemoryState): PlanDb => ({
  assignment: (id) => Promise.resolve(state.assignments.find((a) => a.id === id) ?? null),
  classroom: (id) => Promise.resolve(state.classrooms.find((c) => c.id === id) ?? null),
  studentNames: (ids) => Promise.resolve(Object.fromEntries(ids.filter((id) => state.names[id]).map((id) => [id, state.names[id]]))),
  submissions: (assignmentIds, studentIds) =>
    Promise.resolve(state.submissions.filter((s) => assignmentIds.includes(s.assignment_id) && studentIds.includes(s.student_id))),
  members: (classroomId, studentIds) => Promise.resolve((state.members[classroomId] ?? []).filter((id) => studentIds.includes(id))),
  attendance: () => Promise.resolve(state.attendance),
})

describe('policy — which tools exist and who is calling', () => {
  it('lists exactly the tools the Edge Function registers, the bridge exposes and 0038 seeds', () => {
    const all = [...READ_TOOLS, ...WRITE_TOOLS].sort()
    const registered = readdirSync(new URL('supabase/functions/teacher-agent-tools/tools/', root))
      .flatMap((file) => [...read(`supabase/functions/teacher-agent-tools/tools/${file}`).matchAll(/^\s{2}name: '([a-z_]+)',$/gm)].map((m) => m[1]))
      .sort()
    expect(registered).toEqual(all)

    const bridge = [...read('mcp-bridge/src/tool-schemas.ts').matchAll(/^ {2}([a-z_]+): \{$/gm)].map((m) => m[1]).sort()
    expect(bridge).toEqual(all)

    const migration = read('supabase/migrations/0038_hermes_gateway.sql')
    const seeded = [...migration.matchAll(/^\s+\('([a-z_]+)', '(read|write)', (true|false)\)[,;]$/gm)]
    expect(seeded.map((m) => m[1]).sort()).toEqual(all)
    for (const [, name, access, enabled] of seeded) {
      expect(access).toBe(toolAccess(name))
      // every write tool ships switched off
      expect(enabled).toBe(access === 'read' ? 'true' : 'false')
    }

    const existing = TOOL_REGISTRY.filter((t) => t.status === 'existing').map((t) => t.id).sort()
    expect(existing).toEqual(all)
    for (const tool of TOOL_REGISTRY.filter((t) => t.status === 'existing')) {
      expect(tool.access === 'read' ? 'read' : 'write').toBe(toolAccess(tool.id))
    }
  })

  it('treats a tool it does not know as a write (unknown never means safe)', () => {
    expect(toolAccess('list_classrooms')).toBe('read')
    expect(toolAccess('set_assignment_scores_bulk')).toBe('write')
    expect(toolAccess('something_new')).toBe('write')
  })

  it('has a planner for every write tool, so none can be proposed blind', () => {
    expect([...PLANNED_TOOLS].sort()).toEqual([...WRITE_TOOLS].sort())
  })

  const headers = (map: Record<string, string>) => (name: string) => map[name.toLowerCase()] ?? null
  const TOKEN_A = 'a'.repeat(64)
  const SESSION = 'eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln'

  it('identity comes from the credential presented — a teacher session, an agent token or a job token', () => {
    expect(presentedCredential(headers({ authorization: `Bearer ${SESSION}` }))).toEqual({ kind: 'user', token: SESSION })
    expect(presentedCredential(headers({ 'x-agent-token': TOKEN_A, 'x-agent-telegram-id': '7000001' }))).toEqual({ kind: 'agent', token: TOKEN_A, telegramUserId: '7000001' })
    expect(presentedCredential(headers({ 'x-hermes-job-token': TOKEN_A }))).toEqual({ kind: 'job', token: TOKEN_A })
    expect(presentedCredential(headers({}))).toEqual({ kind: 'none' })
    // the project's public key is not a session
    expect(presentedCredential(headers({ authorization: 'Bearer sb_publishable_abc' }))).toEqual({ kind: 'none' })
  })

  it('Origin spoofing: no header a client can make up changes who the caller is', () => {
    const spoof = { origin: 'https://krunameclass.com', referer: 'https://krunameclass.com/teacher', 'sec-fetch-site': 'same-origin', 'user-agent': 'Mozilla/5.0', 'x-forwarded-for': '127.0.0.1', 'x-classn-client': 'web' }
    expect(presentedCredential(headers({ ...spoof, 'x-agent-token': TOKEN_A, 'x-agent-telegram-id': '7000001' })).kind).toBe('agent')
    expect(presentedCredential(headers({ ...spoof, 'x-hermes-job-token': TOKEN_A })).kind).toBe('job')
    expect(presentedCredential(headers(spoof)).kind).toBe('none')
    const source = read('supabase/functions/_shared/hermes/policy.ts')
    expect(source).not.toMatch(/header\(['"](origin|referer|user-agent|sec-fetch[a-z-]*|x-forwarded[a-z-]*)['"]\)/i)
  })

  it('an agent credential can only narrow: with a user session next to it the caller is still an agent', () => {
    expect(presentedCredential(headers({ authorization: `Bearer ${SESSION}`, 'x-agent-token': TOKEN_A, 'x-agent-telegram-id': '7000001' })).kind).toBe('agent')
    expect(presentedCredential(headers({ authorization: `Bearer ${SESSION}`, 'x-hermes-job-token': TOKEN_A })).kind).toBe('job')
  })

  it('agent identity impersonation: a malformed or half-given agent credential is an error, never "the teacher"', () => {
    const malformed: Record<string, string>[] = [
      { 'x-agent-token': 'short', 'x-agent-telegram-id': '7000001' },
      { 'x-agent-token': TOKEN_A },
      { 'x-agent-token': TOKEN_A, 'x-agent-telegram-id': '0' },
      { 'x-agent-token': TOKEN_A, 'x-agent-telegram-id': '12 or 1=1' },
      { 'x-agent-token': TOKEN_A.toUpperCase(), 'x-agent-telegram-id': '7000001' },
      { 'x-hermes-job-token': 'nope' },
      { 'x-hermes-job-token': '' },
      { 'x-agent-token': TOKEN_A, 'x-agent-telegram-id': '7000001', 'x-hermes-job-token': TOKEN_A },
    ]
    for (const bad of malformed) {
      expect(presentedCredential(headers({ authorization: `Bearer ${SESSION}`, ...bad })).kind, JSON.stringify(bad)).toBe('invalid')
    }
  })

  it('gives a job only the tools of its kind, decided by the server', () => {
    expect(toolsForJobKind('chat')).toEqual(READ_TOOLS)
    expect(toolsForJobKind('chat')?.some((t) => toolAccess(t) === 'write')).toBe(false)
    expect(toolsForJobKind('classroom')).toEqual([...READ_TOOLS, ...WRITE_TOOLS])
    expect(toolsForJobKind('admin')).toBeNull()
    expect(toolsForJobKind('__proto__')).toBeNull()
    expect(toolsForJobKind('constructor')).toBeNull()
    for (const tools of Object.values(JOB_KINDS)) for (const t of tools) expect([...READ_TOOLS, ...WRITE_TOOLS]).toContain(t)
  })

  it('reads claims of a verified token and survives garbage', () => {
    const payload = btoa(JSON.stringify({ sub: T, session_id: 'sess-1', hermes_actor: 'agent' })).replace(/=+$/, '')
    expect(readJwtClaims(`x.${payload}.y`)).toMatchObject({ session_id: 'sess-1', hermes_actor: 'agent' })
    expect(readJwtClaims('')).toEqual({})
    expect(readJwtClaims('a.b.c')).toEqual({})
    expect(readJwtClaims(`x.${btoa('[1,2]')}.y`)).toEqual({})
  })

  it('maps refusals to HTTP statuses that never look like success', () => {
    for (const code of ['hermes_disabled', 'tool_disabled', 'approval_unavailable', 'connection_scope', 'connection_revoked', 'agent_session_unavailable', 'agent_forbidden', 'stale_revision', 'expired', 'not_pending', 'anything_else']) {
      expect(statusForCode(code)).toBeGreaterThanOrEqual(400)
    }
  })
})

describe('canonical — one text for one value', () => {
  it('does not depend on key order and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: [true, null, 'x'], c: undefined })).toBe('{"a":[true,null,"x"],"b":1}')
    expect(canonicalJson({ a: { y: 2, x: 1 } })).toBe(canonicalJson({ a: { x: 1, y: 2 } }))
  })

  it('hashes with SHA-256', async () => {
    expect(await sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  })

  it('gives a repeated proposal the same key and anything else a different one', async () => {
    const base = { teacherId: T, channel: 'agent', tool: 'set_assignment_scores_bulk', args: { updates: [{ assignmentId: A1, studentId: S1, score: 8 }] } }
    const key = await proposalKey(base)
    expect(key).toMatch(/^[a-f0-9]{40}$/)
    expect(await proposalKey({ ...base, args: { updates: [{ score: 8, studentId: S1, assignmentId: A1 }] } })).toBe(key)
    expect(await proposalKey({ ...base, args: { updates: [{ assignmentId: A1, studentId: S1, score: 9 }] } })).not.toBe(key)
    expect(await proposalKey({ ...base, teacherId: 'someone-else' })).not.toBe(key)
    expect(await proposalKey({ ...base, channel: 'job', scope: 'job-1' })).not.toBe(key)
  })

  it('makes 256-bit tokens', () => {
    const a = randomToken()
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(randomToken()).not.toBe(a)
  })
})

describe('agent session — a one-minute, read-only identity for one tool call', () => {
  const secret = 'synthetic-test-secret-that-is-long-enough-0123456789'
  const input = { secret, userId: T, jobId: 'eeeeeeee-0000-4000-8000-000000000001', now: 1_800_000_000, ttlSeconds: 60 }

  it('is signed, short-lived and marked as an agent for the user it is for', async () => {
    const jwt = await mintAgentJwt(input)
    expect(await verifyAgentJwt(jwt, secret)).toBe(true)
    expect(await verifyAgentJwt(jwt, `${secret}x`)).toBe(false)
    const claims = readJwtClaims(jwt)
    expect(claims).toMatchObject({ sub: T, role: 'authenticated', aud: 'authenticated', hermes_actor: 'agent', smart_doc_actor: 'agent', hermes_job: input.jobId })
    expect((claims.exp as number) - (claims.iat as number)).toBe(60)
    // no session id: the database's approval can never mistake it for a browser session
    expect(claims.session_id).toBeUndefined()
  })

  it('cannot be made long-lived, without a secret, or for nobody', async () => {
    expect(((readJwtClaims(await mintAgentJwt({ ...input, ttlSeconds: 86_400 })).exp as number) - input.now)).toBe(300)
    await expect(mintAgentJwt({ ...input, secret: '' })).rejects.toThrow()
    await expect(mintAgentJwt({ ...input, secret: 'short' })).rejects.toThrow()
    await expect(mintAgentJwt({ ...input, userId: '' })).rejects.toThrow()
  })
})

describe('agent session — opened by the Auth server, proved before use', () => {
  const USER = 'aaaaaaaa-0000-4000-8000-000000000001'
  const tokenWith = (claims: object) => `h.${btoa(JSON.stringify(claims)).replace(/=+$/, '')}.s`

  function setup(overrides: { actor?: string; sub?: string; noSessionId?: boolean; verifyError?: boolean; mode?: 'auth_admin' | 'hs256'; secret?: string } = {}) {
    const order: string[] = []
    const registered: unknown[] = []
    const signedOut: string[] = []
    const used: string[] = []
    const token = tokenWith({ sub: overrides.sub ?? USER, exp: 1_800_003_600, ...(overrides.noSessionId ? {} : { session_id: 'sess-123' }) })
    const deps: AgentSessionDeps = {
      mode: overrides.mode ?? 'auth_admin',
      hs256Secret: overrides.secret,
      now: () => 1_800_000_000_000,
      admin: {
        auth: {
          admin: {
            getUserById: () => Promise.resolve({ data: { user: { email: 'teacher@example.com' } }, error: null }),
            generateLink: () => Promise.resolve({ data: { properties: { hashed_token: 'hashed' } }, error: null }),
            signOut: (t: string) => {
              signedOut.push(t)
              return Promise.resolve({ error: null })
            },
          },
        },
      },
      anonClient: () => ({ auth: { verifyOtp: () => Promise.resolve(overrides.verifyError ? { data: { session: null }, error: { message: 'x' } } : { data: { session: { access_token: token } }, error: null }) } }),
      clientFor: (accessToken: string) => {
        order.push('client')
        used.push(accessToken)
        return { rpc: (name: string) => Promise.resolve({ data: name === 'hermes_actor' ? (overrides.actor ?? 'agent') : null, error: null }) }
      },
      register: (input) => {
        order.push('register')
        registered.push(input)
        return Promise.resolve()
      },
    }
    return { deps, order, registered, signedOut, used, token }
  }

  it('records the session as an agent session BEFORE its first use, then proves it', async () => {
    const { deps, order, registered, signedOut, token } = setup()
    const session = await openAgentSession(deps, { userId: USER, jobId: null, connectionId: 'conn-1' })
    expect(order).toEqual(['register', 'client'])
    expect(registered).toEqual([{ sessionId: 'sess-123', userId: USER, expiresAt: '2027-01-15T09:00:00.000Z', jobId: null, connectionId: 'conn-1' }])
    await session.close()
    expect(signedOut).toEqual([token])
  })

  it('fails closed when the database does not see the session as an agent session', async () => {
    const { deps, signedOut } = setup({ actor: 'user' })
    await expect(openAgentSession(deps, { userId: USER, jobId: 'job-1', connectionId: null })).rejects.toBeInstanceOf(AgentSessionError)
    // the session that could not be proved is ended, not left behind
    expect(signedOut).toHaveLength(1)
  })

  it('refuses a session that is not the expected user, has no id, or was not issued', async () => {
    await expect(openAgentSession(setup({ sub: 'someone-else' }).deps, { userId: USER, jobId: null, connectionId: 'c' })).rejects.toBeInstanceOf(AgentSessionError)
    await expect(openAgentSession(setup({ noSessionId: true }).deps, { userId: USER, jobId: null, connectionId: 'c' })).rejects.toBeInstanceOf(AgentSessionError)
    const failed = setup({ verifyError: true })
    await expect(openAgentSession(failed.deps, { userId: USER, jobId: null, connectionId: 'c' })).rejects.toBeInstanceOf(AgentSessionError)
    expect(failed.used).toHaveLength(0)
  })

  it('shared-secret mode is never assumed: without a secret it refuses, and it too must be proved', async () => {
    await expect(openAgentSession(setup({ mode: 'hs256' }).deps, { userId: USER, jobId: null, connectionId: 'c' })).rejects.toBeInstanceOf(AgentSessionError)
    const secret = 'synthetic-test-secret-that-is-long-enough-0123456789'
    const rejected = setup({ mode: 'hs256', secret, actor: 'user' })
    await expect(openAgentSession(rejected.deps, { userId: USER, jobId: 'eeeeeeee-0000-4000-8000-000000000001', connectionId: null })).rejects.toBeInstanceOf(AgentSessionError)
    const accepted = setup({ mode: 'hs256', secret })
    await openAgentSession(accepted.deps, { userId: USER, jobId: 'eeeeeeee-0000-4000-8000-000000000001', connectionId: null })
    expect(readJwtClaims(accepted.used[0])).toMatchObject({ sub: USER, hermes_actor: 'agent' })
    expect(accepted.registered).toHaveLength(0)
  })

  it('the default is the Auth server, not a signature of our own', () => {
    const runtime = read('supabase/functions/_shared/hermes-runtime.ts')
    expect(runtime).toContain("Deno.env.get('HERMES_AGENT_SESSION_MODE') === 'hs256' && secret.length >= 32 ? 'hs256' : 'auth_admin'")
  })
})

describe('write plans — what a write would do, before anything is written', () => {
  const scores = { updates: [{ assignmentId: A1, studentId: S1, score: 8 }, { assignmentId: A1, studentId: S2, score: 10 }] }

  it('shows before and after for every score and promotes an untouched row to submitted', async () => {
    const plan = await planWrite(planDb(memory()), 'set_assignment_scores_bulk', scores)
    expect(plan.summary).toBe('ให้คะแนน 2 รายการ ใน 1 งาน')
    expect(plan.preview.items[0]).toMatchObject({ label: 'นักเรียน หนึ่ง — งานที่ 1', before: { score: 6, status: 'submitted' }, after: { score: 8, status: 'submitted', maxScore: 10 } })
    expect(plan.preview.items[1]).toMatchObject({ before: null, after: { score: 10, status: 'submitted' } })
    expect(plan.counts).toEqual({ items: 2, problems: 0 })
    expect(plan.guard.fingerprint).toMatch(/^[a-f0-9]{64}$/)
  })

  it('flags what cannot be written and refuses a plan with nothing writable', async () => {
    const db = planDb(memory())
    const plan = await planWrite(db, 'set_assignment_scores_bulk', {
      updates: [{ assignmentId: A1, studentId: S1, score: 11 }, { assignmentId: A1, studentId: S9, score: 5 }, { assignmentId: A1, studentId: S2, score: 5 }],
    })
    expect(plan.preview.items.map((i) => i.problem)).toEqual(['คะแนนต้องไม่เกิน 10', 'ไม่พบนักเรียนคนนี้ในห้องเรียนของงานนี้', undefined])
    expect(plan.counts).toEqual({ items: 3, problems: 2 })
    expect(plan.summary).toContain('มี 2 รายการที่บันทึกไม่ได้')
    await expect(planWrite(db, 'set_assignment_scores_bulk', { updates: [{ assignmentId: A1, studentId: S1, score: -1 }] })).rejects.toBeInstanceOf(PlanError)
    await expect(planWrite(db, 'set_assignment_scores_bulk', { updates: [] })).rejects.toBeInstanceOf(PlanError)
    await expect(planWrite(db, 'set_assignment_scores_bulk', { updates: Array.from({ length: 51 }, () => ({ assignmentId: A1, studentId: S1, score: 1 })) })).rejects.toBeInstanceOf(PlanError)
  })

  it('an assignment the caller cannot see is "not found" — RLS decides, not the plan', async () => {
    const state = memory()
    state.assignments = []
    await expect(planWrite(planDb(state), 'set_assignment_scores_bulk', scores)).rejects.toMatchObject({ code: 'invalid_arguments' })
    await expect(planWrite(planDb(state), 'copy_assignment_to_classrooms', { assignmentId: A1, targetClassroomIds: [C1] })).rejects.toMatchObject({ code: 'not_found' })
  })

  it('stale revision: the guard changes when any row the plan read changes', async () => {
    const first = await planWrite(planDb(memory()), 'set_assignment_scores_bulk', scores)
    expect((await planWrite(planDb(memory()), 'set_assignment_scores_bulk', scores)).guard.fingerprint).toBe(first.guard.fingerprint)

    const rescored = memory()
    rescored.submissions[0] = { ...rescored.submissions[0], score: 7, updated_at: '2026-11-02T00:00:00Z' }
    expect((await planWrite(planDb(rescored), 'set_assignment_scores_bulk', scores)).guard.fingerprint).not.toBe(first.guard.fingerprint)

    const touched = memory()
    touched.submissions[0] = { ...touched.submissions[0], updated_at: '2026-11-03T00:00:00Z' }
    expect((await planWrite(planDb(touched), 'set_assignment_scores_bulk', scores)).guard.fingerprint).not.toBe(first.guard.fingerprint)

    const newMax = memory()
    newMax.assignments[0] = { ...newMax.assignments[0], max_score: 100 }
    expect((await planWrite(planDb(newMax), 'set_assignment_scores_bulk', scores)).guard.fingerprint).not.toBe(first.guard.fingerprint)

    const filled = memory()
    filled.submissions.push({ assignment_id: A1, student_id: S2, status: 'submitted', score: 3, updated_at: '2026-11-04T00:00:00Z' })
    expect((await planWrite(planDb(filled), 'set_assignment_scores_bulk', scores)).guard.fingerprint).not.toBe(first.guard.fingerprint)
  })

  it('plans statuses, single and bulk', async () => {
    const single = await planWrite(planDb(memory()), 'mark_submission_status', { assignmentId: A1, studentId: S1, status: 'late' })
    expect(single.preview.items[0]).toMatchObject({ before: { status: 'submitted' }, after: { status: 'late' } })
    const bulk = await planWrite(planDb(memory()), 'mark_submission_status_bulk', { updates: [{ assignmentId: A2, studentId: S2, status: 'missing' }, { assignmentId: A2, studentId: S1, status: 'nonsense' }] })
    expect(bulk.counts).toEqual({ items: 2, problems: 1 })
  })

  it('plans attendance against the whole session', async () => {
    const args = { classroomId: C1, date: '2026-11-29', updates: [{ studentId: S1, status: 'late' }, { studentId: S2, status: 'present' }, { studentId: S9, status: 'present' }] }
    const plan = await planWrite(planDb(memory()), 'mark_attendance_bulk', args)
    expect(plan.summary).toContain('เช็กชื่อ 3 คน ห้อง ห้องทดสอบ วันที่ 2026-11-29')
    expect(plan.preview.items[0]).toMatchObject({ before: { status: 'present' }, after: { status: 'late' } })
    expect(plan.preview.items[2].problem).toBe('นักเรียนคนนี้ไม่ได้อยู่ในห้องเรียนนี้')
    const other = memory()
    other.attendance.push({ student_id: S2, status: 'absent', updated_at: '2026-11-29T01:00:00Z' })
    expect((await planWrite(planDb(other), 'mark_attendance_bulk', args)).guard.fingerprint).not.toBe(plan.guard.fingerprint)
    await expect(planWrite(planDb(memory()), 'mark_attendance_bulk', { ...args, classroomId: 'nope' })).rejects.toMatchObject({ code: 'not_found' })
    await expect(planWrite(planDb(memory()), 'mark_attendance_bulk', { ...args, date: '29/11/2569' })).rejects.toMatchObject({ code: 'invalid_arguments' })
  })

  it('plans a new assignment and a copy', async () => {
    const created = await planWrite(planDb(memory()), 'create_assignment', { classroomId: C1, title: 'ใบงานที่ 3', maxScore: 15 })
    expect(created.summary).toBe('สร้างงาน "ใบงานที่ 3" (เต็ม 15) ในห้อง ห้องทดสอบ')
    await expect(planWrite(planDb(memory()), 'create_assignment', { classroomId: C1, title: ' ', maxScore: 15 })).rejects.toBeInstanceOf(PlanError)
    await expect(planWrite(planDb(memory()), 'create_assignment', { classroomId: C1, title: 'x', maxScore: 0 })).rejects.toBeInstanceOf(PlanError)
    const copy = await planWrite(planDb(memory()), 'copy_assignment_to_classrooms', { assignmentId: A2, targetClassroomIds: [C1, 'unknown'] })
    expect(copy.counts).toEqual({ items: 2, problems: 1 })
  })

  it('refuses a tool it has no planner for', async () => {
    await expect(planWrite(planDb(memory()), 'delete_everything', {})).rejects.toBeInstanceOf(PlanError)
    await expect(planWrite(planDb(memory()), 'list_classrooms', {})).rejects.toBeInstanceOf(PlanError)
  })

  it('score history: only values that were really written, with before and after', async () => {
    const plan = await planWrite(planDb(memory()), 'set_assignment_scores_bulk', {
      updates: [{ assignmentId: A1, studentId: S1, score: 8 }, { assignmentId: A1, studentId: S2, score: 10 }, { assignmentId: A2, studentId: S1, score: 30 }],
    })
    expect(scoreChangesOf(plan, { failures: [] })).toEqual([
      { assignmentId: A1, studentId: S1, oldScore: 6, newScore: 8, oldStatus: 'submitted', newStatus: 'submitted' },
      { assignmentId: A1, studentId: S2, oldScore: null, newScore: 10, oldStatus: 'not_submitted', newStatus: 'submitted' },
    ])
    expect(scoreChangesOf(plan, { failures: [{ assignmentId: A1, studentId: S2, code: 'internal_error' }] })).toHaveLength(1)
    const same = await planWrite(planDb(memory()), 'set_assignment_scores_bulk', { updates: [{ assignmentId: A1, studentId: S1, score: 6 }] })
    expect(scoreChangesOf(same, {})).toEqual([])
    const other = await planWrite(planDb(memory()), 'mark_submission_status', { assignmentId: A1, studentId: S1, status: 'late' })
    expect(scoreChangesOf(other, {})).toEqual([])
  })
})

describe('tool call — an agent never reaches a write handler', () => {
  const scoreArgs = { updates: [{ assignmentId: A1, studentId: S1, score: 8 }] }

  function setup(overrides: Partial<ToolCallPorts> = {}) {
    const handler = vi.fn(() => Promise.resolve({ changedCount: 1 }))
    const proposals: ProposeInput[] = []
    const logged: unknown[] = []
    const ports: ToolCallPorts = {
      ctx: { teacherId: T },
      plan: (tool, args) => planWrite(planDb(memory()), tool, args),
      propose: (input): Promise<ProposeResult> => {
        proposals.push(input)
        return Promise.resolve({ ok: true, duplicate: false, request: { id: 'req-1', status: 'pending', expires_at: '2026-11-29T10:30:00Z', summary: input.summary } })
      },
      log: (entry) => {
        logged.push(entry)
        return Promise.resolve()
      },
      ...overrides,
    }
    const call = (name: string, channel: 'user' | 'agent' | 'job', args: unknown = scoreArgs, extra: { connectionId?: string | null; jobId?: string | null } = {}) =>
      runToolCall(ports, { tool: { name, handler }, args, channel, teacherId: T, connectionId: extra.connectionId ?? null, jobId: extra.jobId ?? null })
    return { handler, proposals, logged, call }
  }

  it('a read runs on every channel and is logged for the agent', async () => {
    const { handler, proposals, logged, call } = setup()
    for (const channel of ['user', 'agent', 'job'] as const) {
      const outcome = await call('list_classrooms', channel, {})
      expect(outcome).toMatchObject({ status: 200, body: { ok: true, tool: 'list_classrooms', data: { changedCount: 1 } } })
    }
    expect(handler).toHaveBeenCalledTimes(3)
    expect(proposals).toHaveLength(0)
    expect(logged).toEqual([
      { event: 'read', tool: 'list_classrooms', ok: true },
      { event: 'read', tool: 'list_classrooms', ok: true },
    ])
  })

  it('regression: the teacher\'s own session still writes directly (bulk grading, submission matrix)', async () => {
    const { handler, proposals, call } = setup()
    const outcome = await call('set_assignment_scores_bulk', 'user')
    expect(handler).toHaveBeenCalledOnce()
    expect(handler).toHaveBeenCalledWith({ teacherId: T }, scoreArgs)
    expect(proposals).toHaveLength(0)
    expect(outcome.body).toEqual({ ok: true, tool: 'set_assignment_scores_bulk', data: { changedCount: 1 } })
  })

  it('approval bypass: every write tool called with an agent credential becomes a pending request and its handler never runs', async () => {
    const argsFor: Record<string, unknown> = {
      create_assignment: { classroomId: C1, title: 'ใบงาน', maxScore: 10 },
      copy_assignment_to_classrooms: { assignmentId: A1, targetClassroomIds: [C1] },
      mark_attendance_bulk: { classroomId: C1, date: '2026-11-29', updates: [{ studentId: S1, status: 'present' }] },
      mark_submission_status: { assignmentId: A1, studentId: S1, status: 'late' },
      mark_submission_status_bulk: { updates: [{ assignmentId: A1, studentId: S1, status: 'late' }] },
      set_assignment_scores_bulk: scoreArgs,
    }
    for (const name of WRITE_TOOLS) {
      const { handler, proposals, call } = setup()
      const outcome = await call(name, 'agent', argsFor[name], { connectionId: 'conn-1' })
      expect(handler, name).not.toHaveBeenCalled()
      expect(proposals, name).toHaveLength(1)
      expect(proposals[0]).toMatchObject({ teacherId: T, tool: name, args: argsFor[name], channel: 'agent', connectionId: 'conn-1', jobId: null })
      expect(outcome.status).toBe(200)
      expect(outcome.body).toMatchObject({ ok: true, tool: name, data: { status: 'pending_approval', written: false, requestId: 'req-1' } })
    }
  })

  it('nothing in the arguments can turn a proposal into a write', async () => {
    const { handler, proposals, call } = setup()
    for (const extra of [{ confirmed: true }, { approved: true }, { confirm: 'yes', force: true, skipApproval: true }, { channel: 'user' }]) {
      await call('set_assignment_scores_bulk', 'agent', { ...scoreArgs, ...extra })
      await call('set_assignment_scores_bulk', 'job', { ...scoreArgs, ...extra }, { jobId: 'job-1' })
    }
    expect(handler).not.toHaveBeenCalled()
    expect(proposals).toHaveLength(8)
  })

  it('a job proposes under its own job id', async () => {
    const { proposals, call } = setup()
    await call('set_assignment_scores_bulk', 'job', scoreArgs, { jobId: 'job-7' })
    expect(proposals[0]).toMatchObject({ channel: 'job', jobId: 'job-7', connectionId: null })
    expect(proposals[0].idempotencyKey).toMatch(/^[a-f0-9]{40}$/)
  })

  it('the agent is told it is NOT written and gets no names or old values back', async () => {
    const { call } = setup()
    const outcome = await call('set_assignment_scores_bulk', 'agent')
    const text = JSON.stringify(outcome.body)
    expect(text).toContain('ยังไม่ได้บันทึก')
    expect(text).not.toContain('นักเรียน หนึ่ง')
    expect(text).not.toContain('"before"')
    expect(outcome.body).toMatchObject({ data: { itemCount: 1, problemCount: 0, duplicate: false } })
  })

  it('what the teacher will see (the stored preview) does carry names, before and after', async () => {
    const { proposals, call } = setup()
    await call('set_assignment_scores_bulk', 'agent')
    expect(JSON.stringify(proposals[0].preview)).toContain('นักเรียน หนึ่ง')
    expect(proposals[0].guard).toMatchObject({ version: 1 })
  })

  it('fails closed when the approval store is missing or refuses', async () => {
    const missing = setup({ propose: () => Promise.reject(new Error('function hermes_propose_action does not exist')) })
    const a = await missing.call('set_assignment_scores_bulk', 'agent')
    expect(missing.handler).not.toHaveBeenCalled()
    expect(a).toMatchObject({ status: 503, body: { ok: false, error: { code: 'approval_unavailable' } } })

    for (const code of ['hermes_disabled', 'tool_disabled', 'too_many_pending', 'job_scope', 'idempotency_conflict']) {
      const refused = setup({ propose: () => Promise.resolve({ ok: false, code }) })
      const outcome = await refused.call('set_assignment_scores_bulk', 'job', scoreArgs, { jobId: 'job-1' })
      expect(refused.handler).not.toHaveBeenCalled()
      expect(outcome.status).toBeGreaterThanOrEqual(400)
      expect(outcome.body).toMatchObject({ ok: false, error: { code } })
    }
  })

  it('a plan that cannot be made is refused before anything is stored', async () => {
    const { handler, proposals, call } = setup()
    const outcome = await call('set_assignment_scores_bulk', 'agent', { updates: [{ assignmentId: A1, studentId: S1, score: 999 }] })
    expect(outcome).toMatchObject({ status: 400, body: { ok: false, error: { code: 'invalid_arguments' } } })
    expect(handler).not.toHaveBeenCalled()
    expect(proposals).toHaveLength(0)
  })

  it('a tool the policy does not know is never run for an agent', async () => {
    const { handler, call } = setup()
    const outcome = await call('brand_new_tool', 'agent', {})
    expect(handler).not.toHaveBeenCalled()
    expect(outcome.body.ok).toBe(false)
  })

  it('a failing audit write does not fail a read', async () => {
    const { call } = setup({ log: () => Promise.reject(new Error('log down')) })
    expect((await call('list_classrooms', 'agent', {})).status).toBe(200)
  })
})

describe('approval — the write happens once, with the frozen arguments, or not at all', () => {
  const frozen = { updates: [{ assignmentId: A1, studentId: S1, score: 8 }] }

  async function setup(overrides: Partial<ApprovalPorts> = {}, begin?: BeginResult) {
    const state = memory()
    const fingerprint = (await planWrite(planDb(state), 'set_assignment_scores_bulk', frozen)).guard.fingerprint
    const handler = vi.fn(() => Promise.resolve({ requestedCount: 1, changedCount: 1, failures: [] }))
    const finished: Parameters<ApprovalPorts['finish']>[0][] = []
    const ports: ApprovalPorts = {
      ctx: { teacherId: T },
      begin: () => Promise.resolve(begin ?? { ok: true, request_id: 'req-1', tool_name: 'set_assignment_scores_bulk', args: frozen, guard: { fingerprint } }),
      findTool: (name) => (name === 'set_assignment_scores_bulk' ? { name, handler } : undefined),
      validate: () => ({ ok: true, errors: [] }),
      plan: (tool, args) => planWrite(planDb(state), tool, args),
      finish: (input) => {
        finished.push(input)
        return Promise.resolve()
      },
      ...overrides,
    }
    return { state, handler, finished, run: () => runApproval(ports, 'req-1') }
  }

  it('runs the handler once with what the database froze and records the score history', async () => {
    const { handler, finished, run } = await setup()
    const outcome = await run()
    expect(handler).toHaveBeenCalledOnce()
    expect(handler).toHaveBeenCalledWith({ teacherId: T }, frozen)
    expect(outcome).toMatchObject({ status: 200, body: { ok: true, status: 'succeeded', tool: 'set_assignment_scores_bulk' } })
    expect(finished).toEqual([
      { requestId: 'req-1', ok: true, result: { requestedCount: 1, changedCount: 1, failures: [] }, scoreChanges: [{ assignmentId: A1, studentId: S1, oldScore: 6, newScore: 8, oldStatus: 'submitted', newStatus: 'submitted' }] },
    ])
  })

  it('every refusal of the database stops here: nothing runs, nothing is reported', async () => {
    for (const code of ['not_found', 'not_pending', 'expired', 'agent_forbidden', 'connection_revoked', 'hermes_disabled', 'tool_disabled', 'forbidden', 'unauthorized', 'not_supported']) {
      const { handler, finished, run } = await setup({}, { ok: false, code })
      const outcome = await run()
      expect(handler, code).not.toHaveBeenCalled()
      expect(finished, code).toHaveLength(0)
      expect(outcome.status, code).toBeGreaterThanOrEqual(400)
      expect(outcome.body).toMatchObject({ ok: false, error: { code } })
    }
  })

  it('stale revision: a score changed after the proposal — nothing is written and the request is closed', async () => {
    const { state, handler, finished, run } = await setup()
    state.submissions[0] = { ...state.submissions[0], score: 9, updated_at: '2026-11-29T09:00:00Z' }
    const outcome = await run()
    expect(handler).not.toHaveBeenCalled()
    expect(outcome).toMatchObject({ status: 409, body: { ok: false, error: { code: 'stale_revision' } } })
    expect(finished).toMatchObject([{ ok: false, errorCode: 'stale_revision' }])
  })

  it('a request without a guard is stale by definition', async () => {
    const { handler, run } = await setup({}, { ok: true, request_id: 'req-1', tool_name: 'set_assignment_scores_bulk', args: frozen, guard: {} })
    expect((await run()).body).toMatchObject({ ok: false, error: { code: 'stale_revision' } })
    expect(handler).not.toHaveBeenCalled()
  })

  it('closes the request as failed when the tool is gone, the arguments no longer validate or the handler throws', async () => {
    const gone = await setup({ findTool: () => undefined })
    expect((await gone.run()).body).toMatchObject({ ok: false, error: { code: 'unknown_tool' } })
    expect(gone.finished).toMatchObject([{ ok: false, errorCode: 'unknown_tool' }])

    const invalid = await setup({ validate: () => ({ ok: false, errors: ['updates: required'] }) })
    expect((await invalid.run()).body).toMatchObject({ ok: false, error: { code: 'invalid_arguments' } })
    expect(invalid.handler).not.toHaveBeenCalled()

    const boom = await setup()
    boom.handler.mockRejectedValueOnce(new Error('row level security'))
    expect((await boom.run()).body).toMatchObject({ ok: false, error: { code: 'execution_failed' } })
    expect(boom.finished).toMatchObject([{ ok: false, errorCode: 'execution_failed' }])
  })

  it('duplicate execution: a second approval is answered by the database and runs nothing', async () => {
    let calls = 0
    const { handler, run } = await setup({
      begin: () => Promise.resolve(++calls === 1 ? { ok: true, request_id: 'req-1', tool_name: 'set_assignment_scores_bulk', args: frozen, guard: {} } : { ok: false, code: 'not_pending' }),
    })
    await run()
    const second = await run()
    expect(second.body).toMatchObject({ ok: false, error: { code: 'not_pending' } })
    expect(handler).not.toHaveBeenCalled()
  })
})

describe('Edge Function sources — structure the integration test relies on', () => {
  // Behaviour is proved by scripts/hermes-local-stack/it.mjs against the real functions.
  // These guards only pin the structure that makes that behaviour hard to break by accident.
  const tools = read('supabase/functions/teacher-agent-tools/index.ts')
  const gateway = read('supabase/functions/hermes-gateway/index.ts')
  const store = read('supabase/functions/_shared/hermes/store.ts')
  const runtime = read('supabase/functions/_shared/hermes-runtime.ts')
  const sharedFiles = ['policy.ts', 'canonical.ts', 'agent-jwt.ts', 'agent-session.ts', 'plan.ts', 'plan-db.ts', 'tool-call.ts', 'approval.ts', 'store.ts']
  const shared = sharedFiles.map((f) => read(`supabase/functions/_shared/hermes/${f}`)).join('\n')
  const everything = [tools, gateway, runtime, shared].join('\n')

  it('neither entry point calls a tool handler itself', () => {
    expect(tools).not.toContain('.handler(')
    expect(gateway).not.toContain('.handler(')
    expect(tools.match(/await runToolCall\(/g)?.length).toBe(2)
    expect(gateway).toContain('await runToolCall(')
    expect(gateway).toContain('await runApproval(')
  })

  it('no request header that a client can make up is read anywhere', () => {
    expect(everything).not.toMatch(/headers\.get\(['"](origin|referer|user-agent|sec-fetch[a-z-]*|x-forwarded[a-z-]*|host)['"]\)/i)
    expect(everything).not.toMatch(/ALLOWED_ORIGIN|HERMES_WEB_ORIGINS|classifyChannel/)
    expect(tools).toContain('presentedCredential((name) => req.headers.get(name))')
    expect(gateway).toContain('presentedCredential((name) => req.headers.get(name))')
  })

  it('nothing in a request body decides identity, channel or approval', () => {
    expect(tools).not.toMatch(/body\.(channel|confirmed|approved|approve|teacherId|userId)/)
    expect(gateway).not.toMatch(/body\.(channel|confirmed|approved|teacherId|userId|user_id|tools|allowedTools|allowed_tools)/)
    expect(gateway).toContain('toolsForJobKind(')
  })

  it('the service-role client only calls the Auth admin API and functions — it never touches a table', () => {
    for (const source of [tools, gateway, store, runtime]) expect(source).not.toMatch(/admin\s*\.\s*from\(/)
    expect(store).not.toContain('.from(')
    expect(tools).toContain('planWrite(supabasePlanDb(session.client)')
    expect(gateway).toContain('planWrite(supabasePlanDb(session.client)')
    expect(gateway).toContain('planWrite(supabasePlanDb(ctx.client)')
  })

  it('a teacher action needs the teacher\'s own session and no agent credential next to it', () => {
    expect(gateway).toContain("if (credential.kind !== 'user' || req.headers.get('x-hermes-worker-token') !== null) {")
    const teacherSection = gateway.slice(gateway.indexOf('const ctx = await requireTeacher(req)'))
    for (const action of ['status', 'agent_selftest', 'submit_job', 'cancel_job', 'reject_action', 'approve_action']) expect(teacherSection).toContain(`case '${action}':`)
    expect(gateway).toContain('begin: (id) => approveBegin(ctx.client, id)')
    expect(gateway).toContain('finish: (input) => finishAction(admin, ctx.teacherId, input)')
  })

  it('an agent session is closed on every path and its token is never put in a response', () => {
    expect(tools.match(/await session\.close\(\)/g)?.length).toBe(1)
    expect(gateway.match(/await session\.close\(\)/g)?.length).toBe(2)
    expect(tools).toContain('} finally {')
    for (const source of [tools, gateway]) expect(source).not.toMatch(/access_token|accessToken/)
    expect(gateway).not.toMatch(/SERVICE_ROLE/)
  })

  it('the worker is given no identity, and tokens are compared only as hashes', () => {
    const claim = read('supabase/migrations/0038_hermes_gateway.sql')
    const payload = claim.slice(claim.indexOf("'job', jsonb_build_object(", claim.indexOf('create function public.hermes_claim_job')), claim.indexOf('create function public.hermes_renew_job'))
    expect(payload).toContain("'session_key'")
    expect(payload).not.toContain("'user_id'")
    expect(tools).toContain('await sha256Hex(credential.token)')
    expect(gateway).toContain('await sha256Hex(token)')
  })

  it('the shared core is Deno-free, so the same code is what these tests ran', () => {
    expect(shared).not.toMatch(/\bDeno\.[A-Za-z]/)
    expect(shared).not.toMatch(/from 'npm:/)
  })

  it('no model, provider or key is named anywhere in the gateway', () => {
    expect(everything).not.toMatch(/gemini|openai|anthropic|solar|GEMINI_API_KEY|api[_-]?key\s*[:=]\s*['"]/i)
  })
})
