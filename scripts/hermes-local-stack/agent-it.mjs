#!/usr/bin/env node
/**
 * Real integration test of hermes-agent — the Edge Function the Hermes
 * runtime on the VPS calls. DEV ONLY, synthetic data, no model.
 *
 * The function runs on Deno exactly as committed, against real Supabase
 * Auth and PostgREST/RLS (scripts/hermes-local-stack/up.sh). Every check is
 * an HTTP request shaped like the VPS bridge's (Authorization: Bearer cna_…,
 * X-Telegram-User-Id) or like the Class N web app's (the teacher's session).
 *
 *   scripts/hermes-local-stack/up.sh hs256
 *   node scripts/hermes-local-stack/agent-it.mjs
 */
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const env = Object.fromEntries(
  readFileSync(`${STATE}/stack.env`, 'utf8')
    .trim()
    .split('\n')
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]),
)
const API = env.STACK_API_URL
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
const head = (t) => console.log(`\n── ${t}`)

// ── fixtures ─────────────────────────────────────────────────────────
const run = Date.now()
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
async function teacher(name) {
  const email = `agent.${name}.${run}@example.com`
  const password = `local-${randomBytes(8).toString('hex')}`
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  const client = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
  const { data } = await client.auth.signInWithPassword({ email, password })
  return { id: created.data.user.id, client, session: data.session }
}
const A = await teacher('a')
const B = await teacher('b')
const id = () => crypto.randomUUID()
const f = { classroom: id(), subject: id(), assignment: id(), s1: id(), s2: id(), s3: id(), task: id() }
sql(
  `insert into public.classrooms (id, teacher_id, name) values (:'c', :'a', 'AGENT: ห้องทดสอบ');
   insert into public.students (id, first_name, last_name) values (:'s1', 'AGENT', 'หนึ่ง'), (:'s2', 'AGENT', 'สอง'), (:'s3', 'AGENT', 'สาม');
   insert into public.classroom_students (classroom_id, student_id) values (:'c', :'s1'), (:'c', :'s2'), (:'c', :'s3');
   insert into public.subjects (id, teacher_id, name) values (:'sub', :'a', 'AGENT: วิชา');
   insert into public.subject_classrooms (subject_id, classroom_id) values (:'sub', :'c');
   insert into public.assignments (id, subject_id, classroom_id, title, max_score, created_by) values (:'as', :'sub', :'c', 'AGENT: งาน', 10, :'a');
   insert into public.assignment_submissions (assignment_id, student_id, status, score) values (:'as', :'s1', 'submitted', 4);
   insert into public.workspace_tasks (id, owner_id, title, status) values (:'t', :'a', 'AGENT: เตรียมสอบ', 'todo')`,
  { c: f.classroom, a: A.id, s1: f.s1, s2: f.s2, s3: f.s3, sub: f.subject, as: f.assignment, t: f.task },
)
const score = (s = f.s1) => sql(`select coalesce(score::text, 'none') from public.assignment_submissions where assignment_id = :'a' and student_id = :'s'`, { a: f.assignment, s }) || 'no row'
const taskStatus = () => sql(`select status from public.workspace_tasks where id = :'t'`, { t: f.task })

async function post(body, headers) {
  const res = await fetch(`${API}/functions/v1/hermes-agent`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: env.STACK_ANON_KEY, ...headers }, body: JSON.stringify(body) })
  const json = await res.json().catch(() => null)
  return { status: res.status, json, code: json?.error?.code ?? null }
}
// exactly the web app's path (src/services/hermes-gateway-client.ts → approveAgentRequest)
async function approveAsWeb(who, requestId) {
  const { data: row } = await who.client.from('agent_action_requests').select('args_hash').eq('id', requestId).maybeSingle()
  const { data, error } = await who.client.functions.invoke('hermes-agent', { body: { action: 'approve', requestId, argsHash: row?.args_hash ?? '0'.repeat(64) } })
  if (!error) return { ok: true, json: data }
  const json = error.context ? await error.context.json().catch(() => null) : null
  return { ok: false, code: json?.error?.code ?? 'network_error' }
}

// ── link the bridge, the way the VPS bridge was linked ───────────────
head('connection token (cna_…) and Telegram binding')
const telegram = 9000000 + (run % 900000)
const code = (await A.client.rpc('agent_create_link_code', { p_telegram_user_id: telegram, p_label: 'AGENT IT' })).data[0].code
let r = await post({ action: 'redeem_link_code', code, telegramUserId: telegram }, {})
const token = r.json?.token
check(r.status === 200 && /^cna_[A-Za-z0-9_-]{43}$/.test(token ?? ''), 'the bridge redeems a link code for a cna_ token, shown once')
const agent = (extra = {}) => ({ Authorization: `Bearer ${token}`, 'X-Telegram-User-Id': String(telegram), ...extra })
const call = (tool, args, headers = agent()) => post({ action: 'call', tool, args }, headers)

r = await call('list_classrooms', {})
const listed = JSON.stringify(r.json?.data ?? {})
check(r.status === 200 && listed.includes('AGENT: ห้องทดสอบ'), 'a read returns the linked teacher\'s classroom (RLS as the teacher)', JSON.stringify(r.json).slice(0, 160))
r = await call('list_classrooms', {}, agent({ 'X-Telegram-User-Id': String(telegram + 1) }))
check(r.status === 401, 'the right token with another Telegram id is refused')
r = await call('list_classrooms', {}, { Authorization: `Bearer cna_${'A'.repeat(43)}`, 'X-Telegram-User-Id': String(telegram) })
check(r.status === 401, 'an unknown token is refused')
r = await call('list_classrooms', {}, { Authorization: `Bearer ${B.session.access_token}`, 'X-Telegram-User-Id': String(telegram) })
check(r.status === 401, 'a teacher session is not an agent credential')

// ── proposals and the revision guard ─────────────────────────────────
head('a score proposal: pending, before-value shown, nothing written')
r = await call('set_assignment_scores_bulk', { updates: [{ assignmentId: f.assignment, studentId: f.s1, score: 9 }] })
const p1 = r.json?.requestId
check(r.status === 200 && r.json?.status === 'pending_approval' && score() === '4', 'the write is a pending request and the score is still 4', JSON.stringify(r.json).slice(0, 200))
const preview1 = JSON.parse(sql(`select preview::text from public.agent_action_requests where id = :'r'`, { r: p1 }))
check(preview1.items?.[0]?.scoreBefore === 4 && /^[0-9a-f]{64}$/.test(preview1._guard ?? ''), 'the stored preview shows the value it would replace (4) and carries a revision guard')
check(!JSON.stringify(r.json).includes('_guard') && !JSON.stringify(r.json).includes('scoreBefore'), 'the agent is told neither the guard nor the old value')

head('approval bypass and cross-user')
r = await post({ action: 'approve', requestId: p1, argsHash: '0'.repeat(64) }, agent())
check(r.status === 401 && score() === '4', 'the agent cannot approve (its token is not a teacher session)')
let a = await approveAsWeb(B, p1)
check(!a.ok && score() === '4', `another teacher cannot approve it (${a.code})`)
const wrongHash = await A.client.functions.invoke('hermes-agent', { body: { action: 'approve', requestId: p1, argsHash: 'f'.repeat(64) } })
const wrongCode = wrongHash.error?.context ? (await wrongHash.error.context.json()).error?.code : null
check(wrongCode === 'args_mismatch' && score() === '4', 'an approval for other arguments than the stored ones is refused (args_mismatch)')

head('revision conflict: the teacher edits the score before approving')
await A.client.from('assignment_submissions').update({ score: 6 }).eq('assignment_id', f.assignment).eq('student_id', f.s1)
// the failed args_mismatch attempt left the request pending; approve it now
a = await approveAsWeb(A, p1)
check(!a.ok && a.code === 'stale_revision' && score() === '6', `approving after the teacher's own edit writes nothing (${a.code}); the teacher's 6 stays`)
check(sql(`select status || ':' || coalesce(error_code, '') from public.agent_action_requests where id = :'r'`, { r: p1 }) === 'failed:stale_revision', 'the request is closed as failed: stale_revision')

head('a fresh proposal is approved once')
r = await call('set_assignment_scores_bulk', { updates: [{ assignmentId: f.assignment, studentId: f.s1, score: 8 }] })
const p2 = r.json?.requestId
r = await call('set_assignment_scores_bulk', { updates: [{ assignmentId: f.assignment, studentId: f.s1, score: 8 }] })
check(r.json?.requestId === p2, 'the same proposal again while it is pending returns the same request (no duplicates)')
a = await approveAsWeb(A, p2)
check(a.ok && score() === '8', 'the teacher approves in the web app and only then is the score written')
a = await approveAsWeb(A, p2)
check(!a.ok && a.code === 'not_pending' && score() === '8', 'replay: a second approval does nothing')
r = await call('set_assignment_scores_bulk', { updates: [{ assignmentId: f.assignment, studentId: f.s1, score: 7 }] })
const p2b = r.json?.requestId
await A.client.rpc('agent_reject_request', { p_request_id: p2b })
r = await call('set_assignment_scores_bulk', { updates: [{ assignmentId: f.assignment, studentId: f.s1, score: 7 }] })
check(r.json?.status === 'pending_approval' && r.json?.requestId !== p2b, 'after a rejection, the same proposal is a NEW pending request (not the rejected one)')
await A.client.rpc('agent_reject_request', { p_request_id: r.json?.requestId })

head('other guarded tools')
r = await call('mark_submission_status', { assignmentId: f.assignment, studentId: f.s2, status: 'late' })
const p3 = r.json?.requestId
await A.client.from('assignment_submissions').insert({ assignment_id: f.assignment, student_id: f.s2, status: 'submitted' })
a = await approveAsWeb(A, p3)
check(!a.ok && a.code === 'stale_revision', 'submission status: a row created by hand after the proposal makes it stale')
r = await call('mark_attendance_bulk', { classroomId: f.classroom, date: '2026-11-30', updates: [{ studentId: f.s1, status: 'late' }] })
const p4 = r.json?.requestId
await A.client.rpc('save_attendance_session', { p_classroom_id: f.classroom, p_attendance_date: '2026-11-30', p_records: [{ student_id: f.s1, status: 'present', note: null }], p_subject_id: null, p_period_number: null })
a = await approveAsWeb(A, p4)
check(!a.ok && a.code === 'stale_revision', 'attendance: someone took attendance after the proposal — stale')
r = await call('update_task_status', { taskId: f.task, status: 'done' })
const p5 = r.json?.requestId
await A.client.from('workspace_tasks').update({ status: 'in_progress' }).eq('id', f.task)
a = await approveAsWeb(A, p5)
check(!a.ok && a.code === 'stale_revision' && taskStatus() === 'in_progress', 'task status: the task was moved by hand — stale, the teacher\'s move stays')
r = await call('update_task_status', { taskId: f.task, status: 'done' })
a = await approveAsWeb(A, r.json?.requestId)
check(a.ok && taskStatus() === 'done', 'a fresh task proposal is approved and applied')
r = await call('create_note', { title: 'AGENT IT', body: 'บันทึกทดสอบ' })
a = await approveAsWeb(A, r.json?.requestId)
check(a.ok && sql(`select count(*) from public.workspace_notes where title = 'AGENT IT'`) === '1', 'creating a note (nothing to overwrite) is approved without a guard')

head('the web card\'s query and old-style requests')
const { data: listedRows, error: listError } = await A.client
  .from('agent_action_requests')
  .select('id, tool_name, summary, preview, args_hash, created_at, expires_at')
  .eq('status', 'pending')
  .eq('channel', 'legacy')
check(!listError && Array.isArray(listedRows), 'the card\'s query runs under the teacher\'s RLS', listError?.message)
const { data: bRows } = await B.client.from('agent_action_requests').select('id')
check((bRows ?? []).length === 0, 'teacher B sees none of A\'s requests')
// a guarded request created before the fix (no _guard) must not be approvable
const legacy = sql(
  `select (r).id from public.agent_create_request(:'t'::uuid, (select id from public.agent_connections where telegram_user_id = :'g'::bigint and status = 'active'), 'set_assignment_scores_bulk',
     jsonb_build_object('updates', jsonb_build_array(jsonb_build_object('assignmentId', :'as'::text, 'studentId', :'s'::text, 'score', 1))), 'old style', '{}'::jsonb, 'oldstyle-${run}', 30) r`,
  { t: A.id, g: String(telegram), as: f.assignment, s: f.s1 },
)
a = await approveAsWeb(A, legacy)
check(!a.ok && a.code === 'stale_revision' && score() === '8', 'a score request without a guard (made before the fix) is refused — fail closed')

// ── atomic writes: a concurrent edit INSIDE the approval cannot be overwritten ──
// Another database session holds an uncommitted edit (a row lock). The approval's guard reads the
// committed state (unchanged, so it passes) and its write then waits for that lock — when the edit
// commits, the conditional write finds a different revision and writes nothing.
function holdEdit(statement, vars = {}) {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it']
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  const p = spawn('psql', args, { stdio: ['pipe', 'ignore', 'inherit'] })
  p.stdin.write(`begin;\n${statement};\n`)
  return { commit: () => new Promise((resolve) => { p.on('close', resolve); p.stdin.end('commit;\n') }) }
}
async function whileWaiting(edit, approval) {
  for (let i = 0; i < 100; i++) {
    if (sql(`select count(*) from pg_stat_activity where datname = 'classn_hermes_it' and wait_event_type = 'Lock'`) !== '0') break
    await new Promise((r) => setTimeout(r, 100))
  }
  const waited = sql(`select count(*) from pg_stat_activity where datname = 'classn_hermes_it' and wait_event_type = 'Lock'`) !== '0'
  await edit.commit()
  return { waited, result: await approval }
}
const subRow = (s) => sql(`select status || '|' || coalesce(note, '') || '|' || coalesce(score::text, '-') from public.assignment_submissions where assignment_id = :'a' and student_id = :'s'`, { a: f.assignment, s }) || 'no row'

head('repeat proposals (idempotency)')
const same = { assignmentId: f.assignment, studentId: f.s2, status: 'missing' }
const seen = new Set()
let repeatsOk = true
for (let i = 0; i < 6; i++) {
  r = await call('mark_submission_status', same)
  if (r.json?.status !== 'pending_approval' || seen.has(r.json?.requestId)) repeatsOk = false
  seen.add(r.json?.requestId)
  const again = await call('mark_submission_status', same)
  if (again.json?.requestId !== r.json?.requestId) repeatsOk = false
  await A.client.rpc('agent_reject_request', { p_request_id: r.json?.requestId })
}
check(repeatsOk && seen.size === 6, `the same proposal 6 times in a row, each rejected: every time a NEW pending request, and a repeat while pending merges (${seen.size} distinct)`)
r = await call('mark_submission_status', same)
sql(`update public.agent_action_requests set expires_at = now() - interval '1 minute' where id = :'r'`, { r: r.json?.requestId })
const afterExpiry = await call('mark_submission_status', same)
check(afterExpiry.json?.status === 'pending_approval' && afterExpiry.json?.requestId !== r.json?.requestId, 'a pending request past its expiry is not merged with: the repeat is a new request')
await A.client.rpc('agent_reject_request', { p_request_id: afterExpiry.json?.requestId })
const burst = await Promise.all(Array.from({ length: 5 }, () => call('mark_submission_status', same)))
const burstIds = new Set(burst.map((x) => x.json?.requestId))
check(burst.every((x) => x.status === 200 && x.json?.status === 'pending_approval') && burstIds.size === 1, `5 identical proposals at the same moment end on one request (${burstIds.size}; ${burst.map((x) => x.status).join(',')})`)
check(sql(`select count(*) from public.agent_action_requests where tool_name = 'mark_submission_status' and status = 'pending' and expires_at > now() and args->>'studentId' = :'s' and args->>'status' = 'missing'`, { s: f.s2 }) === '1', 'exactly one open request exists for it in the database')
const k1 = await post({ action: 'call', tool: 'create_note', args: { body: 'idem', idempotencyKey: `explicit-${run}` } }, agent())
await A.client.rpc('agent_reject_request', { p_request_id: k1.json?.requestId })
const k2 = await post({ action: 'call', tool: 'create_note', args: { body: 'idem', idempotencyKey: `explicit-${run}` } }, agent())
check(k2.json?.requestId === k1.json?.requestId && k2.json?.status === 'rejected', 'an explicit idempotency key keeps its contract: the same key returns the same (rejected) request')
const k3 = await post({ action: 'call', tool: 'create_note', args: { body: 'other text', idempotencyKey: `explicit-${run}` } }, agent())
check(k3.status === 409, `an explicit key reused with different arguments is refused (${k3.status})`)
await A.client.rpc('agent_reject_request', { p_request_id: [...burstIds][0] })

head('atomic single-row writes')
r = await call('mark_submission_status', { assignmentId: f.assignment, studentId: f.s1, status: 'missing' })
let edit = holdEdit(`update public.assignment_submissions set note = 'แก้เอง' where assignment_id = :'a' and student_id = :'s'`, { a: f.assignment, s: f.s1 })
let raced = await whileWaiting(edit, approveAsWeb(A, r.json?.requestId))
check(raced.waited && !raced.result.ok && raced.result.code === 'stale_revision' && subRow(f.s1) === 'submitted|แก้เอง|8', `submission status: an edit committed during the approval → stale_revision, the edit stays (${raced.result.code}, ${subRow(f.s1)})`)
r = await call('mark_submission_status', { assignmentId: f.assignment, studentId: f.s3, status: 'late' })
edit = holdEdit(`insert into public.assignment_submissions (assignment_id, student_id, status) values (:'a', :'s', 'submitted')`, { a: f.assignment, s: f.s3 })
raced = await whileWaiting(edit, approveAsWeb(A, r.json?.requestId))
check(raced.waited && !raced.result.ok && raced.result.code === 'stale_revision' && subRow(f.s3) === 'submitted||-', `submission status, no row yet: a row created during the approval → stale_revision, not overwritten (${raced.result.code})`)
r = await call('move_kanban_card', { taskId: f.task, toStatus: 'todo' })
edit = holdEdit(`update public.workspace_tasks set title = 'AGENT: แก้ชื่อเอง' where id = :'t'`, { t: f.task })
raced = await whileWaiting(edit, approveAsWeb(A, r.json?.requestId))
check(raced.waited && !raced.result.ok && raced.result.code === 'stale_revision' && taskStatus() === 'done', `kanban: an edit committed during the approval → stale_revision, the card stays done (${raced.result.code})`)
r = await call('mark_submission_status', { assignmentId: f.assignment, studentId: f.s1, status: 'late' })
a = await approveAsWeb(A, r.json?.requestId)
check(a.ok && subRow(f.s1) === 'late|แก้เอง|8', 'a fresh single-row proposal is written (only the status; the note stays)')

head('atomic bulk writes (one transaction, migration 0039)')
r = await call('set_assignment_scores_bulk', { updates: [{ assignmentId: f.assignment, studentId: f.s1, score: 1 }, { assignmentId: f.assignment, studentId: f.s3, score: 2 }] })
edit = holdEdit(`update public.assignment_submissions set note = 'แก้เอง 2' where assignment_id = :'a' and student_id = :'s'`, { a: f.assignment, s: f.s3 })
raced = await whileWaiting(edit, approveAsWeb(A, r.json?.requestId))
check(raced.waited && !raced.result.ok && raced.result.code === 'stale_revision' && score(f.s1) === '8' && score(f.s3) === 'none', `one row edited during the approval → stale_revision and NEITHER score is written (${raced.result.code}, ${score(f.s1)}, ${score(f.s3)})`)
r = await call('set_assignment_scores_bulk', { updates: [{ assignmentId: f.assignment, studentId: f.s1, score: 1 }, { assignmentId: f.assignment, studentId: f.s3, score: 2 }] })
const both = await Promise.all([approveAsWeb(A, r.json?.requestId), approveAsWeb(A, r.json?.requestId)])
check(both.filter((x) => x.ok).length === 1 && score(f.s1) === '1' && score(f.s3) === '2', `two approvals at the same moment: exactly one applies (${both.map((x) => (x.ok ? 'ok' : x.code)).join(', ')})`)
const { error: directError } = await B.client.rpc('agent_apply_scores_bulk', { p_request_id: r.json?.requestId })
check(directError && score(f.s1) === '1', `another teacher calling the database function directly is refused (${directError?.code})`)
const { error: ownError } = await A.client.rpc('agent_apply_scores_bulk', { p_request_id: r.json?.requestId })
check(ownError && score(f.s1) === '1', `the teacher calling it again after it was applied is refused (${ownError?.code})`)
r = await call('mark_submission_status_bulk', { updates: [{ assignmentId: f.assignment, studentId: f.s1, status: 'submitted' }] })
const pendingId = r.json?.requestId
const { error: bypassError } = await A.client.rpc('agent_apply_submission_status_bulk', { p_request_id: pendingId })
check(bypassError && subRow(f.s1).startsWith('late|'), `a request that was not approved cannot be applied through the database function (${bypassError?.code})`)

head('fail closed without migration 0039')
execFileSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it', '-f', 'supabase/checks/0039_rollback.sql'], { encoding: 'utf8' })
// as on a project that never had 0039: PostgREST reloads its schema
sql(`notify pgrst, 'reload schema'`)
await new Promise((r) => setTimeout(r, 1500))
a = await approveAsWeb(A, pendingId)
check(!a.ok && a.code === 'atomic_write_unavailable' && subRow(f.s1).startsWith('late|'), `without 0039 a bulk approval writes nothing and never falls back to row by row (${a.code})`)
r = await call('update_task_status', { taskId: f.task, status: 'in_progress' })
a = await approveAsWeb(A, r.json?.requestId)
check(a.ok && taskStatus() === 'in_progress', 'single-row writes do not need 0039 (the conditional write is one statement)', `${r.status} ${r.code ?? ''} ${a.code ?? ''}`)

const failed = results.filter((x) => !x).length
console.log(`\n${failed === 0 ? 'HERMES-AGENT INTEGRATION PASSED' : 'HERMES-AGENT INTEGRATION FAILED'} — ${results.length - failed} of ${results.length} checks, signing mode ${env.STACK_MODE}`)
process.exit(failed === 0 ? 0 : 1)
