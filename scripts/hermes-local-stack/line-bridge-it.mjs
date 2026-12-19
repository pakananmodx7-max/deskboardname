#!/usr/bin/env node
// LINE student bridge (migration 0060 + line-webhook + line-notify) — END TO END, DEV ONLY, invented data.
//
//   node scripts/hermes-local-stack/line-bridge-it.mjs
//
// Self-contained: a disposable local Postgres database with every migration, the real PostgREST image,
// the real Edge Functions under Deno, a FAKE LINE Messaging API (records replies/pushes, de-duplicates
// X-Line-Retry-Key like LINE, can fail on demand) and a FAKE Hermes LINE adapter (verifies the forwarded
// signature). Sessions are HS256 JWTs signed with this run's own secret (no GoTrue needed).
// Never contacts LINE, Supabase or Hermes. What it proves and what it cannot: see the summary it prints.
//
// Needs: psql on a local socket (PGHOST), Docker (postgrest/postgrest:v12.2.3), deno (or npx).
import { execFileSync, spawn } from 'node:child_process'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const root = new URL('../../', import.meta.url).pathname
const DB = 'classn_line_it'
const PG = process.env.PGHOST ?? '/var/run/postgresql'
if (!/^(\/|localhost$|127\.0\.0\.1$)/.test(PG)) throw new Error(`refusing non-local PGHOST=${PG}`)
const P = { rest: 54971, hook: 54972, notify: 54973, line: 54974, hermes: 54975, api: 54976 }
const API = `http://127.0.0.1:${P.api}`
const results = []
const check = (ok, label, detail = '') => {
  results.push(Boolean(ok))
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok || !detail ? '' : `  → ${detail}`}`)
}
const head = (t) => console.log(`\n── ${t}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const id = () => randomUUID()
const psql = (db, input, vars = {}) => {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', db]
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  return execFileSync('psql', args, { input, encoding: 'utf8', env: { ...process.env, PGHOST: PG, PGOPTIONS: '-c client_min_messages=warning' }, maxBuffer: 64 << 20 }).trim()
}
const sql = (s, vars) => psql(DB, `${s};\n`, vars)

// ── keys of this run ────────────────────────────────────────────────
const secret = randomBytes(48).toString('base64url')
const dbPassword = randomBytes(18).toString('hex')
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url')
const jwt = (claims) => {
  const h = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: 'local', exp: Math.floor(Date.now() / 1000) + 3600, ...claims })}`
  return `${h}.${createHmac('sha256', secret).update(h).digest('base64url')}`
}
const ANON = jwt({ role: 'anon' })
const SERVICE = jwt({ role: 'service_role' })
const CHANNEL_SECRET = randomBytes(16).toString('hex')
const NOTIFY_SECRET = randomBytes(24).toString('hex')
const sign = (body) => createHmac('sha256', CHANNEL_SECRET).update(body).digest('base64')

// ── database ─────────────────────────────────────────────────────────
head('stack')
try { execFileSync('docker', ['rm', '-f', 'classn-line-rest'], { stdio: 'ignore' }) } catch { /* none */ }
psql('postgres', `drop database if exists ${DB} with (force); create database ${DB};
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login noinherit; end if;
end $$;
alter role authenticator password '${dbPassword}';
grant anon, authenticated, service_role to authenticator;`)
try { psql(DB, execFileSync('cat', [`${root}supabase/tests/00_shim.sql`], { encoding: 'utf8' })) } catch { /* shim notices */ }
for (const f of execFileSync('ls', [`${root}supabase/migrations`], { encoding: 'utf8' }).trim().split('\n')) {
  psql(DB, execFileSync('cat', [`${root}supabase/migrations/${f}`], { encoding: 'utf8' }))
}
sql(`grant usage on schema auth to anon, authenticated, service_role`)
check(sql(`select count(*) from pg_proc where proname = 'line_link_student'`) === '1', 'every migration applied, 0060 included')

// ── processes ────────────────────────────────────────────────────────
const procs = []
const stopAll = async () => {
  for (const p of procs) try { p.kill('SIGTERM') } catch { /* gone */ }
  try { execFileSync('docker', ['rm', '-f', 'classn-line-rest'], { stdio: 'ignore' }) } catch { /* gone */ }
}
process.on('exit', () => {
  for (const p of procs) try { p.kill('SIGKILL') } catch { /* gone */ }
  try { execFileSync('docker', ['rm', '-f', 'classn-line-rest'], { stdio: 'ignore' }) } catch { /* gone */ }
})
execFileSync('docker', ['rm', '-f', 'classn-line-rest'], { stdio: 'ignore' })
execFileSync('docker', ['run', '-d', '--name', 'classn-line-rest', '--network', 'host',
  '-e', `PGRST_DB_URI=postgres://authenticator:${dbPassword}@127.0.0.1:5432/${DB}`, '-e', 'PGRST_DB_SCHEMAS=public', '-e', 'PGRST_DB_ANON_ROLE=anon',
  '-e', `PGRST_JWT_SECRET=${secret}`, '-e', 'PGRST_SERVER_HOST=127.0.0.1', '-e', `PGRST_SERVER_PORT=${P.rest}`,
  'postgrest/postgrest:v12.2.3'], { stdio: 'ignore' })

let deno = process.env.DENO_BIN
if (!deno) {
  try { deno = execFileSync('sh', ['-c', 'command -v deno'], { encoding: 'utf8' }).trim() } catch { deno = '' }
  if (!deno) deno = execFileSync('npx', ['--yes', 'deno@2.9.6', 'eval', 'console.log(Deno.execPath())'], { encoding: 'utf8' }).trim().split('\n').pop()
}
const fnEnv = (extra) => ({
  ...process.env, NO_COLOR: '1', SUPABASE_URL: API, SUPABASE_SERVICE_ROLE_KEY: SERVICE, SUPABASE_ANON_KEY: ANON,
  LINE_CHANNEL_SECRET: CHANNEL_SECRET, LINE_CHANNEL_ACCESS_TOKEN: 'local-fake-token', LINE_API_BASE: `http://127.0.0.1:${P.line}`,
  LINE_BRIDGE_ENABLED: 'true', LINE_NOTIFY_SECRET: NOTIFY_SECRET, HERMES_LINE_FORWARD_URL: `http://127.0.0.1:${P.hermes}/line/webhook`,
  LINE_ALLOW_HTTP_FORWARD: 'true', ...extra,
})
const fnLogs = { hook: [], notify: [] }
const startFn = (name, port, extra = {}) => {
  const p = spawn(deno, ['run', '--allow-net', '--allow-env', '--allow-read', `${root}supabase/functions/${name}/index.ts`], {
    env: { ...fnEnv(extra), DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${port}` }, stdio: ['ignore', 'pipe', 'pipe'],
  })
  const key = name === 'line-webhook' ? 'hook' : 'notify'
  p.stdout.on('data', (d) => fnLogs[key].push(String(d)))
  p.stderr.on('data', (d) => fnLogs[key].push(String(d)))
  procs.push(p)
  return p
}
let hookProc = startFn('line-webhook', P.hook)
startFn('line-notify', P.notify)

// fake LINE Messaging API
const line = { replies: [], pushes: [], acceptedKeys: new Set(), failNext: new Set(), auth: new Set() }
createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    line.auth.add(req.headers.authorization)
    const data = body ? JSON.parse(body) : {}
    if (req.url === '/v2/bot/message/reply') {
      line.replies.push({ token: data.replyToken, texts: data.messages.map((m) => m.text) })
      res.writeHead(200).end('{}')
    } else if (req.url === '/v2/bot/message/push') {
      const key = req.headers['x-line-retry-key']
      if (line.failNext.has(data.to)) { line.failNext.delete(data.to); res.writeHead(500).end('{}'); return }
      if (line.acceptedKeys.has(key)) { res.writeHead(409).end('{}'); return }
      line.acceptedKeys.add(key)
      line.pushes.push({ to: data.to, key, texts: data.messages.map((m) => m.text) })
      res.writeHead(200).end('{}')
    } else res.writeHead(404).end()
  })
}).listen(P.line, '127.0.0.1')

// fake Hermes LINE adapter: accepts only bodies signed with the channel secret
const hermes = { received: [], rejected: 0 }
createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    if (req.headers['x-line-signature'] !== sign(body)) { hermes.rejected += 1; res.writeHead(401).end(); return }
    hermes.received.push(JSON.parse(body))
    res.writeHead(200).end('{}')
  })
}).listen(P.hermes, '127.0.0.1')

// one URL like Supabase: /rest/v1 → PostgREST, /functions/v1/<name> → Deno
createServer((req, res) => {
  const u = new URL(req.url, API)
  let target
  if (u.pathname.startsWith('/rest/v1/')) target = `http://127.0.0.1:${P.rest}${u.pathname.slice(8)}${u.search}`
  else if (u.pathname === '/functions/v1/line-webhook') target = `http://127.0.0.1:${P.hook}/`
  else if (u.pathname === '/functions/v1/line-notify') target = `http://127.0.0.1:${P.notify}/`
  else { res.writeHead(404).end(); return }
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', async () => {
    try {
      const headers = { ...req.headers }
      delete headers.host
      delete headers['content-length']
      const r = await fetch(target, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) })
      const buf = Buffer.from(await r.arrayBuffer())
      const out = {}
      r.headers.forEach((v, k) => { if (!['content-encoding', 'transfer-encoding', 'content-length'].includes(k)) out[k] = v })
      res.writeHead(r.status, out).end(buf)
    } catch { res.writeHead(502).end() }
  })
}).listen(P.api, '127.0.0.1')

const up = async (url, okStatus) => {
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(url, { method: 'POST', body: '{}' }); if (okStatus.includes(r.status)) return true } catch { /* not yet */ }
    await sleep(500)
  }
  return false
}
check(await up(`http://127.0.0.1:${P.rest}/rpc/line_record_event`, [401, 400, 404, 200, 403]), 'PostgREST answers')
check(await up(`${API}/functions/v1/line-webhook`, [401]), 'line-webhook answers (401 without a signature)')
check(await up(`${API}/functions/v1/line-notify`, [401]), 'line-notify answers (401 without its secret)')

// ── fixtures (invented) ──────────────────────────────────────────────
head('fixtures')
const T1 = id(), T2 = id()
const f = { room: id(), roomB: id(), sub: id() }
const S = Array.from({ length: 4 }, id) // S0, S1 linked by LINE; S2 never linked; S3 other room
const CODE = ['69092068', '69092069', '69092070', '69092071']
const LINE_U = ['U' + randomBytes(16).toString('hex'), 'U' + randomBytes(16).toString('hex'), 'U' + randomBytes(16).toString('hex')]
sql(`insert into auth.users (id, email, raw_app_meta_data) values (:'t1', 'line.t1@example.com', '{"krunameclass_allow_teacher":"true"}'), (:'t2', 'line.t2@example.com', '{"krunameclass_allow_teacher":"true"}');
  insert into public.profiles (id, email, display_name, role) values (:'t1', 'line.t1@example.com', 'ครูทดสอบ LINE', 'teacher'), (:'t2', 'line.t2@example.com', 'ครูอีกคน', 'teacher') on conflict (id) do update set role = 'teacher';
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values (:'room', :'t1', 'ม.5/1 ทดสอบ LINE', 'ม.5', '1', '2569', '2'), (:'roomB', :'t2', 'ม.5/9 ห้องครูอีกคน', 'ม.5', '9', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values (:'sub', :'t1', 'สังคมศึกษา', 'ส32102', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'sub', :'room');
  insert into public.students (id, student_code, number, first_name, last_name) values
    (:'s0', '${CODE[0]}', 1, 'สมชาย', 'ใจดี'), (:'s1', '${CODE[1]}', 2, 'สมหญิง', 'ใจงาม'), (:'s2', '${CODE[2]}', 3, 'สมศรี', 'ไม่ผูก'), (:'s3', '${CODE[3]}', 1, 'สมปอง', 'ห้องอื่น');
  insert into public.classroom_students (classroom_id, student_id) values (:'room', :'s0'), (:'room', :'s1'), (:'room', :'s2'), (:'roomB', :'s3');
  insert into public.assignments (id, subject_id, classroom_id, title, max_score, due_date) values
    (:'a1', :'sub', :'room', 'ใบงานเศรษฐศาสตร์', 10, current_date - 2), (:'a2', :'sub', :'room', 'แบบฝึกหัดภูมิศาสตร์', 10, current_date + 4), (:'a3', :'sub', :'room', 'รายงานกลุ่ม', 20, current_date - 1);
  insert into public.assignment_submissions (assignment_id, student_id, status, score) values (:'a3', :'s0', 'submitted', null), (:'a1', :'s1', 'submitted', 9);
  insert into public.course_announcements (subject_id, classroom_id, title, body, status, published_at) values (:'sub', null, 'สอบกลางภาคสัปดาห์หน้า', 'เตรียมตัวด้วยนะครับ', 'published', now())`,
{ t1: T1, t2: T2, ...f, s0: S[0], s1: S[1], s2: S[2], s3: S[3], a1: id(), a2: id(), a3: id() })
const colId = id()
sql(`insert into public.sgs_score_columns (id, subject_id, classroom_id, label, max_score, position, created_by) values (:'c', :'s', :'r', 'สอบกลางภาค', 10, 1, :'o')`, { c: colId, s: f.sub, r: f.room, o: T1 })
const teacher = createClient(API, ANON, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${jwt({ sub: T1, role: 'authenticated', aud: 'authenticated' })}` } } })
check(true, 'teacher, rooms, 4 students, assignments, an announcement (invented)')

// ── LINE helpers ─────────────────────────────────────────────────────
let seq = 0
const event = (userId, o) => ({ type: 'message', mode: 'active', timestamp: Date.now(), webhookEventId: `01LINEIT${String(++seq).padStart(6, '0')}`, replyToken: `rt-${seq}`, source: { type: 'user', userId }, deliveryContext: { isRedelivery: false }, ...o })
const textEv = (userId, text) => event(userId, { message: { type: 'text', id: String(seq), text } })
const deliver = async (events, o = {}) => {
  const body = JSON.stringify({ destination: 'Ubot', events })
  return fetch(`${API}/functions/v1/line-webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Line-Signature': o.signature ?? sign(body) }, body })
}
const lastReply = () => line.replies[line.replies.length - 1]
const say = async (userId, text) => {
  const before = line.replies.length
  const r = await deliver([textEv(userId, text)])
  return { status: r.status, reply: line.replies.length > before ? lastReply().texts.join('\n') : null }
}
const runNotify = async (auth = NOTIFY_SECRET) => {
  const r = await fetch(`${API}/functions/v1/line-notify`, { method: 'POST', headers: { Authorization: `Bearer ${auth}` } })
  return { status: r.status, body: await r.json() }
}

// ── 1. webhook security ──────────────────────────────────────────────
head('1. webhook: signature, duplicates')
{
  const body = JSON.stringify({ destination: 'Ubot', events: [textEv(LINE_U[0], CODE[0])] })
  const bad = await fetch(`${API}/functions/v1/line-webhook`, { method: 'POST', headers: { 'X-Line-Signature': sign(body + 'x') }, body })
  check(bad.status === 401, 'a wrong signature → 401', String(bad.status))
  const none = await fetch(`${API}/functions/v1/line-webhook`, { method: 'POST', body })
  check(none.status === 401, 'no signature → 401')
  check(sql(`select count(*) from public.line_webhook_events`) === '0' && sql(`select count(*) from public.line_link_attempts`) === '0', 'nothing was read or written for unsigned requests')
  const verify = await deliver([])
  check(verify.status === 200, 'LINE console "Verify" (no events) → 200')
}

// ── 2. linking ───────────────────────────────────────────────────────
head('2. linking with the student code (once)')
{
  const before = line.replies.length
  await deliver([event(LINE_U[0], { type: 'follow' })])
  check(line.replies.length === before + 1 && lastReply().texts[0].includes('กรุณากรอกรหัสนักเรียน'), 'follow → welcome asks for the student code')
  const wrong = await say(LINE_U[0], '00000001')
  check(wrong.reply?.includes('ไม่สามารถเชื่อมต่อบัญชีด้วยรหัสนี้ได้'), 'a wrong code → the generic answer', wrong.reply)
  const notCode = await say(LINE_U[0], 'สวัสดีครับ')
  check(notCode.reply?.includes('กรุณากรอกรหัสนักเรียน'), 'unlinked chat text → asks for the code again')
  const ok = await say(LINE_U[0], CODE[0])
  check(ok.reply?.includes('เชื่อมต่อบัญชีสำเร็จแล้วครับ 🎉'), 'the right code → "เชื่อมต่อบัญชีสำเร็จแล้วครับ 🎉"', ok.reply)
  const again = await say(LINE_U[0], 'งานค้างของฉัน')
  check(again.reply?.startsWith('ตรวจสอบงานค้างให้แล้วครับ'), 'the next message is answered without asking the code again', again.reply)
  const thief = await say(LINE_U[2], CODE[0])
  check(thief.reply?.includes('ไม่สามารถเชื่อมต่อบัญชีด้วยรหัสนี้ได้'), 'another LINE account cannot take an already linked student (same generic answer)')
  await say(LINE_U[1], CODE[1])
  check(sql(`select count(*) from public.line_student_links where status = 'active'`) === '2', 'two students linked, one LINE account each')
  const dup = textEv(LINE_U[0], 'ประกาศล่าสุด')
  const n = line.replies.length
  await deliver([dup]); await deliver([{ ...dup, deliveryContext: { isRedelivery: true } }])
  check(line.replies.length === n + 1, 'the same webhook event delivered twice is answered once')
}

// ── 3. reading real data ─────────────────────────────────────────────
head('3. assignments, announcements — the student\'s own data only')
{
  const pending = await say(LINE_U[0], 'งานค้างของฉัน')
  check(pending.reply.includes('ใบงานเศรษฐศาสตร์') && pending.reply.includes('แบบฝึกหัดภูมิศาสตร์') && !pending.reply.includes('รายงานกลุ่ม (') && pending.reply.includes('มีงานค้างทั้งหมด 2 รายการ'),
    'งานค้าง: two real unsent tasks (the submitted one is not pending)', pending.reply)
  check(pending.reply.includes('เกินกำหนด'), 'overdue work is marked เกินกำหนด')
  const status = await say(LINE_U[0], 'สถานะงาน')
  check(status.reply.includes('รายงานกลุ่ม — ส่งแล้ว รอตรวจ'), 'สถานะงาน: submitted without a score = ส่งแล้ว รอตรวจ', status.reply)
  const scoresA = await say(LINE_U[0], `คะแนนของ ${CODE[1]}`)
  check(!scoresA.reply.includes('9/'), 'asking for another student\'s scores (by code) returns only one\'s own', scoresA.reply)
  const scoresB = await say(LINE_U[1], 'คะแนนของฉัน')
  check(scoresB.reply.includes('9/10'), 'student B sees B\'s own reviewed score', scoresB.reply)
  const ann = await say(LINE_U[0], 'ประกาศล่าสุด')
  check(ann.reply.includes('สอบกลางภาคสัปดาห์หน้า'), 'ประกาศล่าสุด: the published announcement')
  const due = await say(LINE_U[0], 'กำหนดส่งงาน')
  check(due.reply.includes('แบบฝึกหัดภูมิศาสตร์'), 'กำหนดส่งงาน lists the upcoming task')
}

// ── 4. publish scores (the real teacher path) → LINE ────────────────
head('4. teacher publishes exam scores → LINE notices')
const W = (w1, w2) => ({ w1: String(w1), w2: String(w2) })
const rpc = async (fn, args) => { const r = await teacher.rpc(fn, args); if (r.error) throw new Error(`${fn}: ${r.error.message}`); return r.data }
const mkExam = (title) => rpc('save_exam_session', { p_exam: {
  subject_id: f.sub, title, exam_type: 'midterm', format: 'written', academic_year: '2569', semester: '2', exam_date: '2026-12-15',
  max_score: 10, set_labels: [], note: '', sections: [{ kind: 'written', question_count: 2, max_score: 10, question_scores: [5, 5] }],
  classrooms: [{ classroom_id: f.room, sgs_column_id: null }] } })
const rev = (examId, s) => { const v = sql(`select coalesce((select revision::text from public.exam_written_scores where exam_id = :'e' and student_id = :'s'), '')`, { e: examId, s }); return v ? Number(v) : null }
const prepare = async (examId, marks, column) => {
  await rpc('start_exam_written_grading', { p_exam_id: examId, p_doc_version_id: null })
  await rpc('save_exam_written_scores', { p_exam_id: examId, p_rows: marks.map(([sid, changes]) => ({ student_id: sid, classroom_id: f.room, base_revision: rev(examId, sid), changes })) })
  const center = await rpc('exam_score_center', { p_exam_id: examId })
  const items = center.students.filter((s) => s.status === 'READY_TO_REVIEW').map((s) => ({ student_id: s.student_id, fingerprint: s.fingerprint }))
  await rpc('review_exam_scores', { p_exam_id: examId, p_items: items })
  await rpc('set_exam_gradebook_column', { p_exam_id: examId, p_classroom_id: f.room, p_column_id: column })
  const p = await rpc('exam_gradebook_preview', { p_exam_id: examId })
  const sync = p.students.filter((s) => ['READY', 'CONFLICT'].includes(s.state)).map((s) => ({ student_id: s.student_id, fingerprint: s.fingerprint, action: 'overwrite', expected: s.cell_score === null ? null : Number(s.cell_score) }))
  await rpc('sync_exam_to_gradebook', { p_exam_id: examId, p_request_key: id(), p_items: sync })
}
const publish = async (examId, notify, only = null, partial = Boolean(only)) => {
  const d = await rpc('exam_publication_detail', { p_exam_id: examId })
  const items = d.students.filter((s) => s.state === 'READY_TO_PUBLISH' && (!only || only.includes(s.student_id)))
    .map((s) => ({ student_id: s.student_id, fingerprint: s.fingerprint, score: Number(s.total), published_version: s.published_version }))
  return rpc('publish_exam_scores', { p_exam_id: examId, p_request_key: id(), p_scope: [f.room], p_items: items, p_partial_confirmed: partial, p_notify: notify })
}
let E1
{
  E1 = await mkExam('สอบกลางภาค LINE')
  await prepare(E1, [[S[0], W(4, 3.5)], [S[1], W(5, 4)], [S[2], W(2, 2)]], colId)
  const before = await say(LINE_U[0], 'คะแนนสอบ')
  check(before.reply.includes('ยังไม่พบข้อมูลในระบบ ClassN'), 'confirmed and saved to the gradebook but NOT published → LINE shows no exam score', before.reply)
  check(sql(`select count(*) from public.line_outbox`) === '0', 'nothing is queued before the teacher publishes')
  await publish(E1, true)
  check(sql(`select count(*) from public.exam_score_publication_items where exam_id = :'e' and ended_at is null`, { e: E1 }) === '3', 'the teacher published 3 scores (real publish_exam_scores)')
  check(sql(`select count(*) from public.line_outbox`) === '2', 'two LINE notices queued: the two linked students; the unlinked student gets none')
  const r1 = await runNotify()
  check(r1.status === 200 && r1.body.sent === 2, 'line-notify sends both', JSON.stringify(r1.body))
  const toA = line.pushes.find((p) => p.to === LINE_U[0]); const toB = line.pushes.find((p) => p.to === LINE_U[1])
  check(toA?.texts[0].includes('คะแนนของคุณ: 7.5 / 10') && toB?.texts[0].includes('คะแนนของคุณ: 9 / 10'), 'each LINE gets ITS OWN published score', JSON.stringify(line.pushes))
  check(!toA.texts[0].includes('9 /') && !line.pushes.some((p) => p.to === LINE_U[2]), 'no student receives another student\'s score; nothing to unlinked LINE accounts')
  const r2 = await runNotify()
  check(r2.body.claimed === 0 && line.pushes.length === 2, 'running line-notify again sends nothing twice')
  const after = await say(LINE_U[0], 'คะแนนสอบ')
  check(after.reply.includes('สอบกลางภาค LINE') && after.reply.includes('7.5/10'), 'คะแนนสอบ now shows the published score', after.reply)
  check(sql(`select count(*) from public.line_outbox where status = 'sent'`) === '2', 'delivery status recorded as sent')
}

head('5. retry, revoke before sending, notify off')
{
  const E2 = await mkExam('สอบย่อย LINE')
  const col2 = id()
  sql(`insert into public.sgs_score_columns (id, subject_id, classroom_id, label, max_score, position, created_by) values (:'c', :'s', :'r', 'สอบย่อย', 10, 2, :'o')`, { c: col2, s: f.sub, r: f.room, o: T1 })
  await prepare(E2, [[S[0], W(3, 3)], [S[1], W(4, 4)]], col2)
  line.failNext.add(LINE_U[0])
  await publish(E2, true, null, true)
  // the teacher withdraws B's score before the notice goes out
  await rpc('revoke_exam_scores', { p_exam_id: E2, p_request_key: id(), p_student_ids: [S[1]], p_reason: 'กรอกผิด' })
  const r = await runNotify()
  check(r.body.claimed === 1 && r.body.retry === 1 && r.body.sent === 0, 'LINE answers 500 → kept for retry; B\'s revoked score is cancelled, never sent', JSON.stringify(r.body))
  check(sql(`select status from public.line_outbox o join public.exam_score_publication_items it on it.id = o.publication_item_id where it.exam_id = :'e' and o.student_id = :'s'`, { e: E2, s: S[1] }) === 'cancelled', 'the revoked notice is marked cancelled')
  sql(`update public.line_outbox set next_attempt_at = now() where status = 'pending'`)
  const again = await runNotify()
  const pushA = line.pushes.filter((p) => p.texts[0].includes('สอบย่อย LINE'))
  check(again.body.sent === 1 && pushA.length === 1 && pushA[0].to === LINE_U[0], 'the retry delivers it once, with the same retry key', JSON.stringify(again.body))
  check(!line.pushes.some((p) => p.to === LINE_U[1] && p.texts[0].includes('สอบย่อย')), 'the revoked score never reached LINE')
  // notify off
  const E3 = await mkExam('สอบเก็บคะแนน LINE')
  const col3 = id()
  sql(`insert into public.sgs_score_columns (id, subject_id, classroom_id, label, max_score, position, created_by) values (:'c', :'s', :'r', 'สอบเก็บ', 10, 3, :'o')`, { c: col3, s: f.sub, r: f.room, o: T1 })
  await prepare(E3, [[S[0], W(1, 1)]], col3)
  await publish(E3, false, [S[0]])
  check((await runNotify()).body.claimed === 0, 'a publication without "notify" sends no LINE message')
  const shown = await say(LINE_U[0], 'คะแนนสอบ')
  check(shown.reply.includes('สอบเก็บคะแนน LINE'), '…but the published score is visible when the student asks')
}

head('6. AI routing, unlink, kill switch, logs')
{
  hermes.received.length = 0
  const before = line.replies.length
  await deliver([textEv(LINE_U[0], 'ช่วยอธิบายการสังเคราะห์แสงหน่อย')])
  check(hermes.received.length === 1 && hermes.rejected === 0 && line.replies.length === before, 'a general question goes to Hermes, re-signed with the channel secret; the bridge does not reply itself')
  const fwd = JSON.stringify(hermes.received[0])
  check(!fwd.includes(S[0]) && !fwd.includes(CODE[0]) && !fwd.includes('7.5'), 'what Hermes receives has no student id, code or score')
  await say(LINE_U[0], 'คะแนนของฉัน')
  check(hermes.received.length === 1, 'a score question is never sent to the AI')
  const otherCode = await say(LINE_U[0], CODE[1])
  check(hermes.received.length === 1 && otherCode.reply?.includes('เชื่อมต่อกับนักเรียนแล้ว'), 'a linked student typing another student\'s code: not sent to the AI, not linked', otherCode.reply)
  await say(LINE_U[2], 'ช่วยอธิบายการสังเคราะห์แสงหน่อย')
  check(hermes.received.length === 1, 'an unlinked LINE user never reaches the AI')
  const un = await say(LINE_U[1], 'ยกเลิกการเชื่อมต่อ')
  check(un.reply.includes('ยกเลิกการเชื่อมต่อบัญชีแล้ว'), 'ยกเลิกการเชื่อมต่อ unlinks')
  const afterUn = await say(LINE_U[1], 'คะแนนของฉัน')
  check(afterUn.reply.includes('กรุณากรอกรหัสนักเรียน'), 'after unlinking, data questions ask for the code again')
  await deliver([event(LINE_U[0], { type: 'unfollow', replyToken: undefined })])
  check(sql(`select count(*) from public.line_student_links where status = 'active'`) === '0', 'unfollow (blocking the OA) unlinks too')
  const bad = await runNotify('wrong-secret-'.padEnd(48, 'x'))
  check(bad.status === 401, 'line-notify refuses a wrong secret')
  hookProc.kill('SIGTERM'); await sleep(500)
  hookProc = startFn('line-webhook', P.hook, { LINE_BRIDGE_ENABLED: 'false' })
  await up(`${API}/functions/v1/line-webhook`, [401])
  const n = line.replies.length
  const off = await deliver([textEv(LINE_U[2], CODE[2])])
  check(off.status === 200 && line.replies.length === n && sql(`select count(*) from public.line_student_links where status = 'active'`) === '0', 'LINE_BRIDGE_ENABLED=false: accepted (200), nothing done')
  const logs = fnLogs.hook.join('') + fnLogs.notify.join('')
  check(!CODE.some((c) => logs.includes(c)) && !LINE_U.some((u) => logs.includes(u)) && !logs.includes('สังเคราะห์'), 'function logs contain no student code, LINE id or message text')
  check(sql(`select count(*) from public.line_bridge_audit where code ~ '^[0-9]{6,}$'`) === '0' && Number(sql(`select count(*) from public.line_bridge_audit where event = 'read'`)) > 0, 'audit records reads and links, never a code')
  check(sql(`select count(*) from public.sgs_scores where column_id = :'c'`, { c: colId }) === '3', 'the gradebook still holds the 3 saved scores (unchanged)')
}

await stopAll()
const failed = results.filter((r) => !r).length
console.log(`\n${results.length - failed}/${results.length} passed`)
console.log('Simulated: LINE Messaging API and the Hermes LINE adapter are local fakes. Not tested here: real LINE delivery, the Hermes runtime, Supabase hosted functions.')
process.exit(failed ? 1 : 0)
