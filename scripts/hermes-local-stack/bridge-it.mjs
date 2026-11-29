#!/usr/bin/env node
/**
 * Real integration test of the MCP bridge in TOKEN mode — DEV ONLY, synthetic data.
 *
 * The built bridge (mcp-bridge/dist) is started exactly the way Hermes starts
 * it — a stdio MCP server — and driven by the MCP SDK's own client, against
 * the local stack of up.sh (real Edge Functions, real Supabase Auth, real
 * PostgREST/RLS). No model is involved: this is the part of a Hermes run that
 * happens AFTER the model has chosen a tool.
 *
 *   scripts/hermes-local-stack/up.sh es256
 *   (cd mcp-bridge && npm ci && npm run build)
 *   node scripts/hermes-local-stack/bridge-it.mjs
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = new URL('../../', import.meta.url).pathname
const requireApp = createRequire(join(root, 'package.json'))
const requireBridge = createRequire(join(root, 'mcp-bridge/package.json'))
const { createClient } = requireApp('@supabase/supabase-js')
const { Client } = requireBridge('@modelcontextprotocol/sdk/client/index.js')
const { StdioClientTransport } = requireBridge('@modelcontextprotocol/sdk/client/stdio.js')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const env = Object.fromEntries(
  readFileSync(`${STATE}/stack.env`, 'utf8')
    .trim()
    .split('\n')
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]),
)
const API = env.STACK_API_URL
const BRIDGE = join(root, 'mcp-bridge/dist/index.js')
const sql = (statement, vars = {}) => {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it']
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  return execFileSync('psql', args, { input: `${statement};\n`, encoding: 'utf8' }).trim()
}
const results = []
const check = (ok, label, detail = '') => {
  results.push(Boolean(ok))
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok || !detail ? '' : `  → ${detail}`}`)
}

// ── fixtures ─────────────────────────────────────────────────────────
const run = Date.now()
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const email = `bridge.${run}@example.com`
const password = `local-${randomBytes(8).toString('hex')}`
const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
const teacherId = created.data.user.id
const teacher = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
await teacher.auth.signInWithPassword({ email, password })
const classroom = crypto.randomUUID()
const subject = crypto.randomUUID()
const assignment = crypto.randomUUID()
const student = crypto.randomUUID()
sql(
  `insert into public.classrooms (id, teacher_id, name) values (:'c', :'t', 'BRIDGE: ห้องทดสอบ');
   insert into public.students (id, first_name, last_name) values (:'s', 'BRIDGE', 'นักเรียน');
   insert into public.classroom_students (classroom_id, student_id) values (:'c', :'s');
   insert into public.subjects (id, teacher_id, name) values (:'sub', :'t', 'BRIDGE: วิชา');
   insert into public.subject_classrooms (subject_id, classroom_id) values (:'sub', :'c');
   insert into public.assignments (id, subject_id, classroom_id, title, max_score, created_by) values (:'a', :'sub', :'c', 'BRIDGE: งาน', 10, :'t');
   insert into public.assignment_submissions (assignment_id, student_id, status, score) values (:'a', :'s', 'submitted', 4);
   update public.hermes_settings set enabled = true;
   update public.hermes_tools set enabled = true`,
  { c: classroom, t: teacherId, s: student, sub: subject, a: assignment },
)
const score = () => sql(`select score::text from public.assignment_submissions where assignment_id = :'a'`, { a: assignment })
const telegram = String(8000000 + (run % 900000))
const linkCode = async () => (await teacher.rpc('agent_create_link_code', { p_telegram_user_id: Number(telegram), p_label: 'bridge-it' })).data[0].code
const dir = mkdtempSync(join(tmpdir(), 'bridge-it-'))
const base = { PATH: process.env.PATH, SUPABASE_URL: API, SUPABASE_ANON_KEY: env.STACK_ANON_KEY, CLASSN_AGENT_TELEGRAM_ID: telegram }
const bridgeCmd = (args, extra = {}) => spawnSync(process.execPath, [BRIDGE, ...args], { env: { ...base, ...extra }, encoding: 'utf8', timeout: 60_000 })

// ── reuse: an EXISTING connection token (like the VPS bridge's) used as-is ──
console.log('\n── reuse an existing connection token — no link, nothing revoked')
const vpsTelegram = String(Number(telegram) + 1)
const vpsToken = randomBytes(32).toString('hex')
const vpsCode = (await teacher.rpc('agent_create_link_code', { p_telegram_user_id: Number(vpsTelegram), p_label: 'existing VPS bridge' })).data[0].code
await fetch(`${API}/functions/v1/hermes-gateway`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', apikey: env.STACK_ANON_KEY, Authorization: `Bearer ${env.STACK_ANON_KEY}`, 'x-agent-token': vpsToken, 'x-agent-telegram-id': vpsTelegram },
  body: JSON.stringify({ action: 'agent_link', code: vpsCode }),
})
const vpsFile = join(dir, 'existing-token')
writeFileSync(vpsFile, vpsToken, { mode: 0o600 })
{
  const client = new Client({ name: 'bridge-it', version: '0' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [BRIDGE], env: { ...base, CLASSN_AGENT_TELEGRAM_ID: vpsTelegram, CLASSN_AGENT_TOKEN_FILE: vpsFile, CLASSN_BRIDGE_TOOLS: 'proposals' }, stderr: 'ignore' }))
  const listed = (await client.listTools()).tools
  check(listed.length === 6 && listed.every((t) => t.description.startsWith('[PROPOSAL')), 'CLASSN_BRIDGE_TOOLS=proposals: only the six write tools, as proposals — no read tool duplicated')
  const proposed = await client.callTool({ name: 'set_assignment_scores_bulk', arguments: { updates: [{ assignmentId: assignment, studentId: student, score: 5 }] } })
  check(!proposed.isError && proposed.structuredContent?.status === 'pending_approval' && score() === '4', 'the existing token, reused as-is, proposes; the score is unchanged')
  await client.close()
}
check(sql(`select count(*) from public.agent_connections where telegram_user_id = :'g' and status = 'active'`, { g: vpsTelegram }) === '1', 'the existing connection is still active — reuse revoked nothing')
sql(`update public.agent_action_requests set status = 'rejected' where status = 'pending'`)

// ── an existing connection stands in for bridge-0.2.0 ────────────────
console.log('\n── link: the warning is real')
const oldToken = randomBytes(32).toString('hex')
const oldLink = await fetch(`${API}/functions/v1/hermes-gateway`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', apikey: env.STACK_ANON_KEY, Authorization: `Bearer ${env.STACK_ANON_KEY}`, 'x-agent-token': oldToken, 'x-agent-telegram-id': telegram },
  body: JSON.stringify({ action: 'agent_link', code: await linkCode() }),
})
check(oldLink.status === 200, 'an existing connection for this Telegram account (standing in for bridge-0.2.0)')
const tokenFile = join(dir, 'agent-token')
let r = bridgeCmd(['link', await linkCode()], { CLASSN_AGENT_TOKEN_FILE: tokenFile })
check(r.status !== 0 && r.stderr.includes('replace-existing-connection'), 'link refuses without --replace-existing-connection, and says why')
r = bridgeCmd(['link', 'CN-AAAAA-BBBBB', '--replace-existing-connection'], { CLASSN_AGENT_TOKEN_FILE: tokenFile })
check(r.status !== 0 && r.stderr.includes('not accepted'), 'a wrong code writes no token')
r = bridgeCmd(['link', await linkCode(), '--replace-existing-connection'], { CLASSN_AGENT_TOKEN_FILE: tokenFile })
check(r.status === 0 && /^[0-9a-f]{64}$/.test(readFileSync(tokenFile, 'utf8')), 'link writes this bridge\'s own token', r.stderr)
check(!r.stderr.includes(readFileSync(tokenFile, 'utf8')), 'the token is never printed')
const oldNow = await fetch(`${API}/functions/v1/teacher-agent-tools`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', apikey: env.STACK_ANON_KEY, Authorization: `Bearer ${env.STACK_ANON_KEY}`, 'x-agent-token': oldToken, 'x-agent-telegram-id': telegram },
  body: JSON.stringify({ tool: 'list_classrooms', args: {} }),
})
check(oldNow.status === 401, 'as warned: linking revoked the previous connection of the same Telegram account')

// ── the bridge as Hermes runs it ─────────────────────────────────────
async function mcp(extra) {
  const client = new Client({ name: 'bridge-it', version: '0' })
  const stderr = []
  const transport = new StdioClientTransport({ command: process.execPath, args: [BRIDGE], env: { ...base, CLASSN_AGENT_TOKEN_FILE: tokenFile, ...extra }, stderr: 'pipe' })
  transport.stderr?.on('data', (c) => stderr.push(String(c)))
  await client.connect(transport)
  return { client, stderr, close: () => client.close() }
}
const text = (res) => (res.content ?? []).map((c) => c.text ?? '').join('\n')

console.log('\n── token mode, default: read-only')
let b = await mcp({})
let tools = (await b.client.listTools()).tools
check(tools.length === 6 && tools.every((t) => t.annotations?.readOnlyHint === true), `six read tools only (${tools.map((t) => t.name).join(', ')})`)
let res = await b.client.callTool({ name: 'list_classrooms', arguments: {} })
check(!res.isError && text(res).includes('BRIDGE: ห้องทดสอบ'), 'a read returns the teacher\'s own classroom', text(res).slice(0, 160))
check(sql(`select bridge_version from public.agent_connections where telegram_user_id = :'g' and status = 'active'`, { g: telegram }) === 'repo-0.3.0', 'the bridge reported its heartbeat and version at start')
check(b.stderr.join('').includes('TOKEN mode') && !b.stderr.join('').includes(readFileSync(tokenFile, 'utf8')), 'its log says token mode and never shows the token')
await b.close()

console.log('\n── token mode with proposals: writes are requests')
b = await mcp({ CLASSN_BRIDGE_PROPOSALS: '1' })
tools = (await b.client.listTools()).tools
const write = tools.find((t) => t.name === 'set_assignment_scores_bulk')
check(tools.length === 12 && write?.description.startsWith('[PROPOSAL'), 'twelve tools; write tools are described as proposals')
res = await b.client.callTool({ name: 'set_assignment_scores_bulk', arguments: { updates: [{ assignmentId: assignment, studentId: student, score: 9 }] } })
const body = res.structuredContent ?? {}
check(!res.isError && body.status === 'pending_approval' && body.written === false && score() === '4', 'a score through the bridge is a pending request; the score is unchanged', text(res).slice(0, 200))
check(sql(`select count(*) from public.notifications`) === '0', 'no student was notified')
const requestId = body.requestId
const approved = await fetch(`${API}/functions/v1/hermes-gateway`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: env.STACK_ANON_KEY, Authorization: `Bearer ${(await teacher.auth.getSession()).data.session.access_token}` }, body: JSON.stringify({ action: 'approve_action', requestId }) })
check(approved.status === 200 && score() === '9', 'the teacher approves it in Class N and only then is the score written')

console.log('\n── kill switch and revocation')
sql('update public.hermes_settings set enabled = false')
res = await b.client.callTool({ name: 'set_assignment_scores_bulk', arguments: { updates: [{ assignmentId: assignment, studentId: student, score: 1 }] } })
check(res.isError && text(res).includes('hermes_disabled') && score() === '9', 'kill switch off: the bridge can propose nothing')
res = await b.client.callTool({ name: 'list_classrooms', arguments: {} })
check(!res.isError, 'kill switch off: reading still works')
sql('update public.hermes_settings set enabled = true')
const connectionId = sql(`select id from public.agent_connections where telegram_user_id = :'g' and status = 'active'`, { g: telegram })
await teacher.rpc('agent_revoke_connection', { p_connection_id: connectionId })
res = await b.client.callTool({ name: 'list_classrooms', arguments: {} })
check(res.isError && text(res).includes('revoked'), 'revoked in Class N: the running bridge is refused at the next call')
await b.close()
r = bridgeCmd([], { CLASSN_AGENT_TOKEN_FILE: tokenFile })
check(r.status !== 0 && r.stderr.includes('link'), 'a revoked bridge does not start, and says to link again')

console.log('\n── configuration that must not run')
r = bridgeCmd([], { CLASSN_AGENT_TOKEN_FILE: tokenFile, SUPABASE_TEACHER_EMAIL: email, SUPABASE_TEACHER_PASSWORD: password })
check(r.status !== 0 && r.stderr.includes('Remove SUPABASE_TEACHER_EMAIL, SUPABASE_TEACHER_PASSWORD'), 'token mode next to a teacher login refuses to start')

console.log('\n── regression: teacher-login mode (what Telegram uses today)')
b = await (async () => {
  const client = new Client({ name: 'bridge-it', version: '0' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [BRIDGE], env: { ...base, CLASSN_AGENT_TELEGRAM_ID: '', SUPABASE_TEACHER_EMAIL: email, SUPABASE_TEACHER_PASSWORD: password }, stderr: 'ignore' }))
  return { client, close: () => client.close() }
})()
tools = (await b.client.listTools()).tools
res = await b.client.callTool({ name: 'list_classrooms', arguments: {} })
check(tools.length === 12 && !res.isError && text(res).includes('BRIDGE: ห้องทดสอบ'), 'the existing login mode still starts and reads as before')
await b.close()

rmSync(dir, { recursive: true, force: true })
const failed = results.filter((x) => !x).length
console.log(`\n${failed === 0 ? 'BRIDGE INTEGRATION PASSED' : 'BRIDGE INTEGRATION FAILED'} — ${results.length - failed} of ${results.length} checks, signing mode ${env.STACK_MODE}`)
process.exit(failed === 0 ? 0 : 1)
