#!/usr/bin/env node
/**
 * Real integration test of the Hermes gateway — DEV ONLY, synthetic data.
 *
 * Runs against the local stack of up.sh: the REAL Edge Functions (Deno),
 * REAL Supabase Auth, REAL PostgREST and Row Level Security, and migrations
 * 0001–0038 on a disposable PostgreSQL. No Supabase project is contacted,
 * no model is called, and nothing here is a unit test or a mock of the
 * gateway: every check is an HTTP request an outside client could send.
 *
 *   scripts/hermes-local-stack/up.sh hs256     # or es256
 *   node scripts/hermes-local-stack/it.mjs
 *
 * What it does NOT prove: anything about the real Hermes runtime (none is
 * involved), the Supabase platform's own function gateway, or Production.
 */
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = require('@supabase/supabase-js')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const env = Object.fromEntries(
  readFileSync(`${STATE}/stack.env`, 'utf8')
    .trim()
    .split('\n')
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]),
)
const API = env.STACK_API_URL
const DB = 'classn_hermes_it'
const sha256 = (t) => createHash('sha256').update(t).digest('hex')
const token = () => randomBytes(32).toString('hex')

/** superuser SQL on the disposable database — fixtures and inspection only */
function sql(statement, vars = {}) {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', DB]
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  return execFileSync('psql', args, { input: `${statement};\n`, encoding: 'utf8' }).trim()
}

const results = []
let section = ''
const check = (ok, label, detail = '') => {
  results.push({ ok: Boolean(ok), section, label })
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok || !detail ? '' : `  → ${detail}`}`)
}
const head = (title) => {
  section = title
  console.log(`\n── ${title}`)
}

async function call(fn, body, headers = {}) {
  const res = await fetch(`${API}/functions/v1/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: env.STACK_ANON_KEY, ...headers }, body: JSON.stringify(body) })
  let json = null
  try {
    json = await res.json()
  } catch {
    /* not JSON */
  }
  return { status: res.status, json, code: json?.error?.code ?? null }
}
const tools = (tool, args, headers) => call('teacher-agent-tools', { tool, args }, headers)
const gateway = (action, body, headers) => call('hermes-gateway', { action, ...body }, headers)
const asUser = (session) => ({ Authorization: `Bearer ${session.access_token}` })
const anonBearer = { Authorization: `Bearer ${env.STACK_ANON_KEY}` }
const asAgent = (agent, extra = {}) => ({ ...anonBearer, 'x-agent-token': agent.token, 'x-agent-telegram-id': String(agent.telegram), ...extra })

// ── fixtures ─────────────────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
async function teacher(name) {
  const email = `it.${name}.${run}@example.com`
  const password = `local-${token().slice(0, 16)}`
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (created.error) throw new Error(`createUser: ${created.error.message}`)
  const client = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  const login = await client.auth.signInWithPassword({ email, password })
  if (login.error) throw new Error(`signIn: ${login.error.message}`)
  return { id: created.data.user.id, client, session: login.data.session }
}
const A = await teacher('a')
const B = await teacher('b')
console.log(`sessions are signed with ${JSON.parse(Buffer.from(A.session.access_token.split('.')[0], 'base64url')).alg} (stack mode ${env.STACK_MODE})`)
const ids = { classA: crypto.randomUUID(), classB: crypto.randomUUID(), subject: crypto.randomUUID(), assignment: crypto.randomUUID(), assignmentB: crypto.randomUUID(), subjectB: crypto.randomUUID(), s1: crypto.randomUUID(), s2: crypto.randomUUID() }
sql(
  `insert into public.classrooms (id, teacher_id, name) values (:'ca', :'a', 'IT: ห้อง ก'), (:'cb', :'b', 'IT: ห้อง ข');
   insert into public.students (id, first_name, last_name, student_code) values (:'s1', 'IT: นักเรียน', 'หนึ่ง', 'IT-1'), (:'s2', 'IT: นักเรียน', 'สอง', 'IT-2');
   insert into public.classroom_students (classroom_id, student_id) values (:'ca', :'s1'), (:'ca', :'s2');
   insert into public.subjects (id, teacher_id, name) values (:'sub', :'a', 'IT: วิชา ก'), (:'subb', :'b', 'IT: วิชา ข');
   insert into public.subject_classrooms (subject_id, classroom_id) values (:'sub', :'ca'), (:'subb', :'cb');
   insert into public.assignments (id, subject_id, classroom_id, title, max_score, created_by) values (:'asg', :'sub', :'ca', 'IT: งานที่ 1', 10, :'a'), (:'asgb', :'subb', :'cb', 'IT: งานของครู ข', 10, :'b');
   update public.hermes_settings set enabled = true, web_jobs_enabled = true;
   update public.hermes_tools set enabled = true`,
  { a: A.id, b: B.id, ca: ids.classA, cb: ids.classB, sub: ids.subject, subb: ids.subjectB, asg: ids.assignment, asgb: ids.assignmentB, s1: ids.s1, s2: ids.s2 },
)
const score = (student = ids.s1) => sql(`select coalesce(score::text, 'none') from public.assignment_submissions where assignment_id = :'a' and student_id = :'s'`, { a: ids.assignment, s: student }) || 'no row'
const scoreArgs = (value, student = ids.s1) => ({ updates: [{ assignmentId: ids.assignment, studentId: student, score: value }] })
const notifications = () => sql('select count(*) from public.notifications')
const pendingOf = (teacherId) => sql(`select count(*) from public.agent_action_requests where teacher_id = :'t' and status = 'pending'`, { t: teacherId })

// ── 1. the teacher's own session: grading as before ──────────────────
head('Regression: the teacher grades through the web app path')
let r = await tools('set_assignment_scores_bulk', scoreArgs(5), asUser(A.session))
check(r.status === 200 && r.json?.data?.changedCount === 1 && score() === '5', 'a teacher session writes a score directly (bulk grading)', JSON.stringify(r.json))
r = await tools('set_assignment_scores_bulk', scoreArgs(6), { ...asUser(A.session), Origin: 'https://anything.example' })
check(r.status === 200 && score() === '6', 'whatever Origin the request carries makes no difference to the teacher')
r = await tools('mark_submission_status', { assignmentId: ids.assignment, studentId: ids.s2, status: 'late' }, asUser(A.session))
check(r.status === 200 && r.json?.data?.status === 'late', 'the submission matrix path still writes directly')
r = await tools('set_assignment_scores_bulk', { updates: [{ assignmentId: ids.assignmentB, studentId: ids.s1, score: 1 }] }, asUser(A.session))
check(r.json?.data?.failedCount === 1 && r.json?.data?.changedCount === 0, 'cross-user: teacher A cannot grade teacher B\'s assignment (RLS)')
r = await tools('list_classrooms', {}, {})
check(r.status === 401, 'no credential at all is refused')
r = await tools('list_classrooms', {}, anonBearer)
check(r.status === 401, 'the public project key alone is not an identity')

// ── 2. an agent gets its own credential ──────────────────────────────
head('Scoped agent credential: link code → connection token')
const agentA = { token: token(), telegram: 7000000 + (run % 900000) } // unique per run, so the test can be repeated on one database
const code = await A.client.rpc('agent_create_link_code', { p_telegram_user_id: agentA.telegram, p_label: 'IT bridge' })
const linkCode = code.data?.[0]?.code ?? ''
check(/^CN-[A-Z0-9]{5}-[A-Z0-9]{5}$/.test(linkCode), 'the teacher creates a one-time link code in their own session', code.error?.message)
r = await gateway('agent_link', { code: linkCode }, asAgent({ token: agentA.token, telegram: 7999999 }))
check(r.status === 401, 'agent impersonation: the code cannot be redeemed for a different Telegram account')
r = await gateway('agent_link', { code: 'CN-AAAAA-BBBBB' }, asAgent(agentA))
check(r.status === 401, 'a wrong link code is refused')
r = await gateway('agent_link', { code: linkCode }, asAgent(agentA))
check(r.status === 200 && r.json?.ok === true, 'the agent trades the code for a connection; only the hash of its token is stored', JSON.stringify(r.json))
check(sql(`select count(*) from public.agent_connections where token_hash = :'h' and teacher_id = :'t' and status = 'active'`, { h: sha256(agentA.token), t: A.id }) === '1' && sql(`select count(*) from public.agent_connections where token_hash = :'x'`, { x: agentA.token }) === '0', 'the database holds the SHA-256, never the token')
r = await gateway('agent_link', { code: linkCode }, asAgent({ token: token(), telegram: agentA.telegram }))
check(r.status === 401, 'replay: a link code works once')

// ── (optional) a project where the gateway cannot open agent sessions ──
// STACK_FUNCTION_EXTRA_ENV="HERMES_AGENT_SESSION_MODE=hs256 HERMES_JWT_SECRET=<a secret the project does not accept>"
if (process.env.EXPECT_AGENT_SESSION === 'unavailable') {
  head('Fail closed: the gateway signs with a secret the project does not accept')
  r = await tools('list_classrooms', {}, asAgent(agentA))
  check(r.status === 503 && r.code === 'agent_session_unavailable' && !JSON.stringify(r.json).includes('IT: ห้อง'), 'an agent read returns nothing — it does not fall back to the service role', JSON.stringify(r.json))
  r = await tools('set_assignment_scores_bulk', scoreArgs(9), asAgent(agentA))
  check(r.status === 503 && pendingOf(A.id) === '0' && score() === '6', 'an agent write neither writes nor proposes')
  r = await gateway('agent_selftest', {}, asUser(A.session))
  check(r.status === 503 && r.code === 'agent_session_unavailable', 'the self-test reports it instead of pretending')
  r = await tools('set_assignment_scores_bulk', scoreArgs(7), asUser(A.session))
  check(r.status === 200 && score() === '7', 'the teacher\'s own grading is unaffected')
  const bad = results.filter((x) => !x.ok)
  console.log(`\n${bad.length === 0 ? 'INTEGRATION PASSED' : 'INTEGRATION FAILED'} — ${results.length - bad.length} of ${results.length} checks (fail-closed scenario, signing mode ${env.STACK_MODE})`)
  process.exit(bad.length === 0 ? 0 : 1)
}

// ── 3. what an agent can do ──────────────────────────────────────────
head('Agent credential: reads as its teacher, writes nothing')
r = await tools('list_classrooms', {}, asAgent(agentA))
const names = JSON.stringify(r.json?.data ?? {})
check(r.status === 200 && names.includes('IT: ห้อง ก') && !names.includes('IT: ห้อง ข'), 'an agent reads its own teacher\'s classrooms and nobody else\'s', names.slice(0, 200))
const before = { score: score(), notifications: notifications() }
r = await tools('set_assignment_scores_bulk', scoreArgs(9), asAgent(agentA))
const req1 = r.json?.data?.requestId
if (!req1) {
  console.log(`FAIL the agent's write did not become a request — cannot continue: ${JSON.stringify(r.json)}`)
  process.exit(1)
}
check(r.status === 200 && r.json?.data?.status === 'pending_approval' && r.json?.data?.written === false && Boolean(req1), 'approval bypass: a write tool called by an agent becomes a pending request', JSON.stringify(r.json))
check(score() === before.score && notifications() === before.notifications, 'direct score mutation: the score is unchanged and no student was notified')
check(!JSON.stringify(r.json).includes('นักเรียน'), 'the agent gets no student name back')
check(sql(`select channel || ':' || (connection_id is not null) from public.agent_action_requests where id = :'r'`, { r: req1 }) === 'agent:true', 'the request is bound to the connection it came through')

head('Origin spoofing')
for (const spoof of [{ Origin: API }, { Origin: 'https://krunameclass.com', Referer: 'https://krunameclass.com/teacher', 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Mode': 'cors' }, { Origin: 'null' }]) {
  r = await tools('set_assignment_scores_bulk', scoreArgs(10), asAgent(agentA, spoof))
  check(r.json?.data?.status === 'pending_approval' && score() === before.score, `an agent sending ${JSON.stringify(Object.keys(spoof))} still cannot write`)
}
r = await tools('set_assignment_scores_bulk', { ...scoreArgs(10), confirmed: true, approved: true, channel: 'user' }, asAgent(agentA))
check(r.status === 400 || (r.json?.data?.status === 'pending_approval' && score() === before.score), 'no field in the body turns a proposal into a write')

head('Agent identity impersonation')
r = await tools('list_classrooms', {}, asAgent({ token: token(), telegram: agentA.telegram }))
check(r.status === 401, 'an unknown agent token is refused')
r = await tools('list_classrooms', {}, asAgent({ token: agentA.token, telegram: 7999999 }))
check(r.status === 401, 'the right token with another Telegram account is refused')
r = await tools('list_classrooms', {}, { ...anonBearer, 'x-agent-token': 'not-a-token', 'x-agent-telegram-id': String(agentA.telegram) })
check(r.status === 401, 'a malformed agent token is refused — it never falls back to "teacher"')
r = await tools('list_classrooms', {}, { ...asAgent(agentA), Authorization: `Bearer ${B.session.access_token}` })
const mixed = JSON.stringify(r.json?.data ?? {})
check(r.status === 200 && mixed.includes('IT: ห้อง ก') && !mixed.includes('IT: ห้อง ข'), 'an agent token plus ANOTHER teacher\'s session is still the agent of its own teacher')
r = await tools('set_assignment_scores_bulk', scoreArgs(10), { ...asAgent(agentA), Authorization: `Bearer ${A.session.access_token}` })
check(r.json?.data?.status === 'pending_approval' && score() === before.score, 'an agent token plus its OWN teacher\'s session is still an agent: nothing is written')
r = await tools('set_assignment_scores_bulk', { updates: [{ assignmentId: ids.assignmentB, studentId: ids.s1, score: 3 }] }, asAgent(agentA))
check(r.status >= 400 && pendingOf(B.id) === '0', 'cross-user: an agent cannot even propose a change to another teacher\'s assignment', JSON.stringify(r.json))
r = await tools('set_assignment_scores_bulk', { ...scoreArgs(10), teacherId: B.id, teacher_id: B.id }, asAgent(agentA))
check(pendingOf(B.id) === '0', 'a teacher id in the body is ignored')

head('Approval bypass through the gateway')
r = await gateway('approve_action', { requestId: req1 }, asAgent(agentA))
check(r.status === 403 && score() === before.score, 'an agent cannot approve its own proposal')
r = await gateway('approve_action', { requestId: req1 }, { ...asAgent(agentA), Authorization: `Bearer ${A.session.access_token}` })
check(r.status === 403 && score() === before.score, 'not even when the request also carries the teacher\'s session')
r = await gateway('approve_action', { requestId: req1 }, anonBearer)
check(r.status === 403 || r.status === 401, 'nor with the public key alone')
r = await gateway('approve_action', { requestId: req1 }, asUser(B.session))
check(r.status === 404 && score() === before.score, 'cross-user: teacher B cannot approve teacher A\'s request')
r = await gateway('reject_action', { requestId: req1 }, asUser(B.session))
check(r.status === 404, 'cross-user: nor reject it')
const direct = await fetch(`${API}/rest/v1/assignment_submissions?assignment_id=eq.${ids.assignment}`, { method: 'PATCH', headers: { apikey: env.STACK_ANON_KEY, Authorization: `Bearer ${agentA.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ score: 10 }) })
check(direct.status === 401 && score() === before.score, 'direct score mutation: the database API does not accept an agent token at all')
const directRpc = await fetch(`${API}/rest/v1/rpc/hermes_propose_action`, { method: 'POST', headers: { apikey: env.STACK_ANON_KEY, ...asUser(A.session), 'Content-Type': 'application/json' }, body: JSON.stringify({ p_teacher_id: A.id, p_tool: 'set_assignment_scores_bulk', p_args: {}, p_summary: 'x', p_preview: {}, p_guard: {}, p_idempotency_key: 'a'.repeat(16), p_channel: 'agent' }) })
check(directRpc.status === 401 || directRpc.status === 403 || directRpc.status === 404, 'direct API: the server-only functions cannot be called through the database API')

// ── 4. the teacher decides ───────────────────────────────────────────
head('The teacher approves: once, with the frozen arguments')
r = await gateway('approve_action', { requestId: req1 }, asUser(A.session))
check(r.status === 200 && r.json?.status === 'succeeded' && score() === '9', 'the teacher\'s own session approves and the score is written', JSON.stringify(r.json))
check(sql(`select old_score::text || '>' || new_score::text from public.hermes_score_change_log where request_id = :'r'`, { r: req1 }) === '6>9', 'the score history has before and after')
r = await gateway('approve_action', { requestId: req1 }, asUser(A.session))
check(r.status === 409 && r.code === 'not_pending' && score() === '9', 'replay: approving the same request again does nothing')
check(sql(`select string_agg(event, ',' order by id) from public.agent_activity_log where request_id = :'r'`, { r: req1 }) === 'propose,approve,execute', 'audit trail: propose, approve, execute')

head('Replay, stale revision, expiry')
const p1 = await tools('set_assignment_scores_bulk', scoreArgs(3), asAgent(agentA))
const p2 = await tools('set_assignment_scores_bulk', scoreArgs(3), asAgent(agentA))
check(p1.json?.data?.requestId && p1.json?.data?.requestId === p2.json?.data?.requestId && p2.json?.data?.duplicate === true, 'replay: the same proposal twice is one pending request')
await tools('set_assignment_scores_bulk', scoreArgs(7), asUser(A.session))
r = await gateway('approve_action', { requestId: p1.json.data.requestId }, asUser(A.session))
check(r.code === 'stale_revision' && score() === '7', 'stale revision: the teacher changed the score after the proposal — the approval writes nothing', JSON.stringify(r.json))
const p3 = await tools('set_assignment_scores_bulk', scoreArgs(4), asAgent(agentA))
sql(`set session_replication_role = replica; update public.agent_action_requests set expires_at = now() - interval '1 minute' where id = :'r'`, { r: p3.json.data.requestId })
r = await gateway('approve_action', { requestId: p3.json.data.requestId }, asUser(A.session))
check(r.code === 'expired' && score() === '7', 'an expired request cannot be approved')
const p4 = await tools('set_assignment_scores_bulk', scoreArgs(2), asAgent(agentA))
r = await gateway('reject_action', { requestId: p4.json.data.requestId }, asUser(A.session))
const afterReject = await gateway('approve_action', { requestId: p4.json.data.requestId }, asUser(A.session))
check(r.json?.status === 'rejected' && afterReject.code === 'not_pending' && score() === '7', 'a rejected request stays rejected')

head('Agent session: what the database sees')
r = await gateway('agent_selftest', {}, asUser(A.session))
check(r.status === 200 && r.json?.agentSession === true && r.json?.scoreWriteBlocked === true, `an agent session is opened (mode ${r.json?.mode}), is seen as an agent's and cannot write a score`, JSON.stringify(r.json))
check(sql('select count(*) from public.hermes_agent_sessions') !== '0' || r.json?.mode === 'hs256', 'every agent session opened by the Auth server is on record')
check(sql(`select count(*) from auth.sessions s join public.hermes_agent_sessions h on h.session_id = s.id::text`) === '0' || r.json?.mode === 'hs256', 'and is closed at the Auth server once the call is over')
const teacherStillIn = await A.client.from('classrooms').select('id')
check(!teacherStillIn.error && teacherStillIn.data.length === 1, 'the teacher\'s own session is untouched by agent sessions being opened and closed')

// ── 5. worker and job ────────────────────────────────────────────────
head('Worker authentication and job-bound identity')
const worker = token()
sql(`select public.hermes_register_worker('it-worker', :'h')`, { h: sha256(worker) })
const asWorker = (t = worker) => ({ ...anonBearer, 'x-hermes-worker-token': t })
r = await gateway('worker_heartbeat', { platform: 'it', version: '0', adapter: 'none' }, asWorker(token()))
check(r.status === 401, 'an unknown worker token is refused')
r = await gateway('worker_heartbeat', { platform: 'it', version: '0', adapter: 'none' }, asWorker())
check(r.status === 200 && r.json?.enabled === true, 'the registered worker is accepted')
r = await gateway('submit_job', { kind: 'classroom', prompt: 'งานทดสอบ', context: { route: '/teacher' }, idempotencyKey: `it-${run}-1` }, asAgent(agentA))
check(r.status === 403, 'an agent cannot queue a job')
r = await gateway('submit_job', { kind: 'classroom', prompt: 'งานทดสอบ', context: { route: '/teacher' }, idempotencyKey: `it-${run}-1`, tools: ['drop_everything'], userId: B.id }, asUser(A.session))
const jobId = r.json?.job?.id
check(r.status === 200 && Boolean(jobId), 'the teacher queues a job', JSON.stringify(r.json))
check(sql(`select user_id from public.hermes_jobs where id = :'j'`, { j: jobId }) === A.id, 'the job belongs to the session that queued it, whatever the body said')
r = await gateway('worker_claim', {}, asWorker())
const job = r.json?.job
check(job?.id === jobId && /^[0-9a-f]{64}$/.test(job?.tool_token ?? '') && !('user_id' in (job ?? {})), 'the worker claims it and gets a job token — and no user id')
const asJob = (t) => ({ ...anonBearer, 'x-hermes-job-token': t })
r = await gateway('tool', { tool: 'list_classrooms', args: {} }, asJob(job.tool_token))
const jobNames = JSON.stringify(r.json?.data ?? {})
check(r.status === 200 && jobNames.includes('IT: ห้อง ก') && !jobNames.includes('IT: ห้อง ข'), 'job-bound identity: the job reads its own teacher\'s data only', JSON.stringify(r.json).slice(0, 200))
r = await gateway('tool', { tool: 'set_assignment_scores_bulk', args: scoreArgs(1) }, asJob(job.tool_token))
check(r.json?.data?.status === 'pending_approval' && score() === '7', 'a job\'s write is a pending request too')
r = await gateway('tool', { tool: 'list_classrooms', args: {} }, asJob(worker))
check(r.status === 401, 'the worker token is not a job token')
r = await gateway('tool', { tool: 'list_classrooms', args: {} }, asJob(token()))
check(r.status === 401, 'an unknown job token is refused')
r = await gateway('approve_action', { requestId: req1 }, asJob(job.tool_token))
check(r.status === 403, 'a job token cannot approve')
r = await gateway('approve_action', { requestId: req1 }, { ...asUser(A.session), 'x-hermes-worker-token': worker })
check(r.status === 403, 'nor can a request that carries the worker token')
r = await gateway('worker_complete', { jobId, result: { text: 'เสร็จ' }, usage: { model: 'none' } }, asWorker(token()))
check(r.status === 401, 'another worker cannot report the result')
r = await gateway('worker_complete', { jobId, result: { text: 'เสร็จ' }, usage: { model: 'as-reported' } }, asWorker())
check(r.status === 200 && r.json?.status === 'succeeded', 'the worker reports the result')
r = await gateway('worker_complete', { jobId, result: { text: 'ซ้ำ' } }, asWorker())
check(r.code === 'lease_lost', 'replay: the result is accepted once')
r = await gateway('tool', { tool: 'list_classrooms', args: {} }, asJob(job.tool_token))
check(r.status === 401, 'expired credentials: the job token dies with the job')
const jobRead = await B.client.from('hermes_jobs').select('id')
check(!jobRead.error && jobRead.data.length === 0, 'cross-user: teacher B sees none of teacher A\'s jobs')

// ── 6. credentials that end ──────────────────────────────────────────
head('Expired and revoked credentials, kill switch')
sql(`update public.agent_connections set expires_at = now() - interval '1 second' where token_hash = :'h'`, { h: sha256(agentA.token) })
r = await tools('list_classrooms', {}, asAgent(agentA))
check(r.status === 401, 'an expired connection is refused')
sql(`update public.agent_connections set expires_at = now() + interval '1 day' where token_hash = :'h'`, { h: sha256(agentA.token) })
sql('update public.hermes_settings set enabled = false')
r = await tools('set_assignment_scores_bulk', scoreArgs(8), asAgent(agentA))
check(r.status === 503 && r.code === 'hermes_disabled', 'kill switch: an agent can propose nothing')
r = await tools('list_classrooms', {}, asAgent(agentA))
check(r.status === 200, 'kill switch: reading still works')
r = await tools('set_assignment_scores_bulk', scoreArgs(8), asUser(A.session))
check(r.status === 200 && score() === '8', 'kill switch: the teacher\'s own grading does not go through the switch')
sql('update public.hermes_settings set enabled = true')
const pendingBeforeRevoke = await tools('set_assignment_scores_bulk', scoreArgs(1, ids.s2), asAgent(agentA))
const connectionId = sql(`select id from public.agent_connections where token_hash = :'h'`, { h: sha256(agentA.token) })
const revoked = await A.client.rpc('agent_revoke_connection', { p_connection_id: connectionId })
check(revoked.data === true, 'the teacher revokes the connection from their own session', revoked.error?.message)
r = await tools('list_classrooms', {}, asAgent(agentA))
check(r.status === 401, 'a revoked connection is refused at once')
r = await gateway('approve_action', { requestId: pendingBeforeRevoke.json?.data?.requestId }, asUser(A.session))
check(r.status >= 400 && score(ids.s2) !== '1', 'and what it proposed before can no longer be approved', JSON.stringify(r.json))

const failed = results.filter((x) => !x.ok)
console.log(`\n${failed.length === 0 ? 'INTEGRATION PASSED' : 'INTEGRATION FAILED'} — ${results.length - failed.length} of ${results.length} checks, signing mode ${env.STACK_MODE}`)
for (const f of failed) console.log(`  FAILED [${f.section}] ${f.label}`)
process.exit(failed.length === 0 ? 0 : 1)
