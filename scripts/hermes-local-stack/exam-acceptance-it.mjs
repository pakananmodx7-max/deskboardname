#!/usr/bin/env node
// Smart Exam Studio — Phase 11.12 (final acceptance, end to end). DEV ONLY, invented data only.
//
//   STACK_STORAGE=1 bash scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/exam-acceptance-it.mjs [screenshot-dir]
//
// ONE exam, THREE rooms, the whole path in the built app, in order:
//   teacher creates the exam on the page (three rooms) → answer sheets are issued and drawn by the
//   app's own PDF generator → answer key → sheets are "filled" → scanned in the browser by the real
//   reader → reviewed → written marks typed/pasted → totals confirmed in the score centre → saved to
//   the gradebook (twice: no duplicates) → privacy checked → the teacher publishes two rooms →
//   students open their results.
// Every question of every sheet is compared with what was drawn (ground truth).
//
// What this is NOT: the filled sheets are drawn by software (PDF fills and SIMULATED phone photos).
// Nothing here is evidence about real paper, real pencils or a real camera — see
// docs/smart-exam-studio/PHYSICAL_TEST_PROTOCOL.md for that.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { deflateSync } from 'node:zlib'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const QRCode = requireApp('qrcode')
const { chromium } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/exam-acceptance-shots`
const FILES = join(SHOTS, 'files')
mkdirSync(FILES, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54968
const WEB = `http://127.0.0.1:${PORT}`
const sql = (statement, vars = {}) => {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it']
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  return execFileSync('psql', args, { input: `${statement};\n`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).trim()
}
const results = []
const failed = []
const check = (ok, label, detail = '') => {
  results.push(Boolean(ok))
  if (!ok) failed.push(label)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok || !detail ? '' : `  → ${detail}`}`)
}
const head = (t) => console.log(`\n── ${t}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const id = () => randomUUID()
const count = (t, where = 'true', vars = {}) => Number(sql(`select count(*) from public.${t} where ${where}`, vars))

// the app's own geometry, PDF generator and the simulated-sheet maker, bundled for node
const root = new URL('../../', import.meta.url).pathname
const cache = join(root, 'node_modules/.cache/acceptance-it')
mkdirSync(cache, { recursive: true })
const entry = join(cache, 'entry.ts')
const src = (p) => `${root}src/features/exam-studio/${p}`
writeFileSync(entry, [
  ...['geometry', 'spec', 'sheet-pdf'].map((m) => `export * from '${src(`omr/${m}.ts`)}'`),
  `export * as synth from '${src('scan/synth.ts')}'`, `export { nodeCv } from '${src('scan/node-cv.ts')}'`,
].join('\n'))
const bundle = join(cache, 'acceptance.mjs')
{
  const { rolldown } = requireApp('rolldown')
  const built = await rolldown({ input: entry, external: ['@cantoo/pdf-lib', 'fontkit', 'qrcode', 'jsqr', '@techstark/opencv-js', 'node:module'], platform: 'node', logLevel: 'silent', resolve: { alias: { '@': `${root}src` } } })
  await built.write({ file: bundle, format: 'esm', inlineDynamicImports: true })
}
const app = await import(pathToFileURL(bundle).href)
const { cv } = await app.nodeCv()
const fontkitModule = await import(pathToFileURL(requireApp.resolve('fontkit')).href)
const fonts = { fontkit: fontkitModule.default ?? fontkitModule, regular: new Uint8Array(readFileSync(join(root, 'src/assets/fonts/sarabun/Sarabun-Regular.ttf'))), bold: new Uint8Array(readFileSync(join(root, 'src/assets/fonts/sarabun/Sarabun-Bold.ttf'))) }

// PNG writer — no image library needed
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body)); return Buffer.concat([len, body, sum]) }
const png = (img) => {
  const { width: w, height: h, data } = img
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const s = (y * w + x) * 4; const d = y * (w * 3 + 1) + 1 + x * 3; raw[d] = data[s]; raw[d + 1] = data[s + 1]; raw[d + 2] = data[s + 2] } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))])
}

// ── fixtures (invented): two teachers, three rooms of four, one room of another teacher ──
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const mkUser = async (email, meta) => (await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })).data.user.id
const email = (k) => `accept.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ ตรวจรับระบบ' })
const T2 = await mkUser(email('t2'), { display_name: 'ครูทดสอบ อีกคน' })
const U = { s1: await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนทดสอบตรวจรับหนึ่ง' }), s2: await mkUser(email('s2'), { intended_role: 'student', display_name: 'นักเรียนทดสอบตรวจรับสอง' }), s3: await mkUser(email('s3'), { intended_role: 'student', display_name: 'นักเรียนทดสอบตรวจรับสาม' }), s4: await mkUser(email('s4'), { intended_role: 'student', display_name: 'นักเรียนทดสอบตรวจรับสี่' }) }
const f = { roomA: id(), roomB: id(), roomC: id(), roomX: id(), sub: id(), t2sub: id(), colA: id(), colB: id(), colC: id() }
const A = Array.from({ length: 4 }, id)
const B = Array.from({ length: 4 }, id)
const C = Array.from({ length: 4 }, id)
const X = [id()]
const ROOM_OF = Object.fromEntries([...A.map((s) => [s, f.roomA]), ...B.map((s) => [s, f.roomB]), ...C.map((s) => [s, f.roomC])])
const codeOf = (prefix, i) => `${prefix}${String(i + 1).padStart(3, '0')}`
const CODE = Object.fromEntries([...A.map((s, i) => [s, codeOf('61', i)]), ...B.map((s, i) => [s, codeOf('62', i)]), ...C.map((s, i) => [s, codeOf('63', i)])])
const student = (s, i, room, code, last) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '${code}', ${i + 1}, 'ทดลอง${i + 1}', '${last}'); insert into public.classroom_students (classroom_id, student_id) values (:'${room}', '${s}');`
const TITLE = `สอบกลางภาค ตรวจรับระบบ ${run}`
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'roomA', :'t1', 'ม.5/1 ทดสอบตรวจรับ', 'ม.5', '1', '2569', '2'), (:'roomB', :'t1', 'ม.5/2 ทดสอบตรวจรับ', 'ม.5', '2', '2569', '2'),
    (:'roomC', :'t1', 'ม.5/3 ทดสอบตรวจรับ', 'ม.5', '3', '2569', '2'), (:'roomX', :'t2', 'ม.4/9 ห้องของครูอีกคน', 'ม.4', '9', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'sub', :'t1', 'สังคมศึกษาห้องทดสอบตรวจรับ', 'ส32102', '2569', '2'), (:'t2sub', :'t2', 'วิชาของครูอีกคน', 'ว31102', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'sub', :'roomA'), (:'sub', :'roomB'), (:'sub', :'roomC'), (:'t2sub', :'roomX');
  ${A.map((s, i) => student(s, i, 'roomA', CODE[s], 'ตรวจรับหนึ่ง')).join('\n')}
  ${B.map((s, i) => student(s, i, 'roomB', CODE[s], 'ตรวจรับสอง')).join('\n')}
  ${C.map((s, i) => student(s, i, 'roomC', CODE[s], 'ตรวจรับสาม')).join('\n')}
  ${student(X[0], 0, 'roomX', '69001', 'ของครูอีกคน')}
  insert into public.sgs_score_columns (id, subject_id, classroom_id, label, max_score, position, created_by) values
    (:'colA', :'sub', :'roomA', 'สอบกลางภาค (ตรวจรับ)', 30, 1, :'t1'), (:'colB', :'sub', :'roomB', 'สอบกลางภาค (ตรวจรับ)', 30, 1, :'t1'), (:'colC', :'sub', :'roomC', 'สอบกลางภาค (ตรวจรับ)', 30, 1, :'t1');
  set session_replication_role = origin`, { ...f, t1: T1, t2: T2 })
const client = async (who) => {
  const c = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
  const r = await c.auth.signInWithPassword({ email: email(who), password })
  if (r.error) throw new Error(`${who}: ${r.error.message}`)
  return c
}
const t1 = await client('t1')
const t2 = await client('t2')
const S = { s1: await client('s1'), s2: await client('s2'), s3: await client('s3'), s4: await client('s4') }
const anon = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
// who is who: s1 = room A no.1, s2 = room A no.2, s3 = room B no.3 (will score zero), s4 = room C no.2 (room never published)
const LINK = { s1: A[0], s2: A[1], s3: B[2], s4: C[1] }
for (const [who, sid] of Object.entries(LINK)) {
  const asked = await S[who].from('student_account_link_requests').insert({ student_id: sid, requested_by: U[who] }).select('id').single()
  if (asked.error) throw new Error(`link: ${asked.error.message}`)
  const ok = await t1.rpc('approve_student_link_request', { p_request_id: asked.data.id })
  if (ok.error) throw new Error(`approve: ${ok.error.message}`)
}
// counts that must never move because of an exam
const submissions = () => sql(`select count(*) || '/' || coalesce(sum(score), 0) from public.assignment_submissions`)
const otherSgs = () => sql(`select count(*) from public.sgs_scores where column_id not in ('${f.colA}', '${f.colB}', '${f.colC}')`)
const notices = (where = 'true') => count('notifications', where)
const subBefore = submissions()
const sgsOtherBefore = otherSgs()
const noticeBefore = notices()

// ── the plan: what every student "answered" and what the teacher gives for the written part ──
// key: 20 questions, 4 choices (1 mark each = 20) + 2 written questions (5 + 5 = 10) → 30
const KEY = Array.from({ length: 20 }, (_, i) => (i % 4) + 1)
const wrongAt = (qs) => KEY.map((a, i) => (qs.includes(i + 1) ? (a % 4) + 1 : a))
const PLAN = {
  // room A — A4, two sheets per page (PDF)
  [A[0]]: { marks: KEY, objective: 20, written: ['5', '4.5'], total: 29.5 },
  [A[1]]: { marks: wrongAt([4, 8, 12, 16, 20]), objective: 15, written: ['3', '2.25'], total: 20.25 },
  [A[2]]: { marks: KEY.map((a, i) => (i === 6 ? 0 : a)), objective: 19, written: ['0', '0'], total: 19 },
  // two marks on question 3: must wait for the teacher; the teacher decides choice 2 (wrong; the key is 3)
  [A[3]]: { marks: KEY.map((a, i) => (i === 2 ? -1 : a)), objective: 19, review: { 3: 2 }, written: ['4', '4'], total: 27 },
  // room B — A5, one sheet per page (PDF)
  [B[0]]: { marks: KEY.map((a, i) => (i < 10 ? a : 0)), objective: 10, written: ['2.5', '2.5'], total: 15 },
  [B[1]]: { marks: KEY, objective: 20, written: ['5', '5'], total: 30 },
  [B[2]]: { marks: KEY.map((a) => (a % 4) + 1), objective: 0, written: ['0', '0'], total: 0 },
  // written part only half marked: never ready, never published, never zero
  [B[3]]: { marks: wrongAt([1, 2]), objective: 18, written: ['1', ''], total: null },
  // room C — SIMULATED phone photos (first one in blue pen), one student absent
  [C[0]]: { marks: wrongAt([5]), objective: 19, written: ['4.5', '4'], total: 27.5, photo: 'blue' },
  [C[1]]: { marks: wrongAt([2, 9, 17]), objective: 17, written: ['4', '3.5'], total: 24.5, photo: 'pencil' },
  [C[2]]: { absent: true, total: null },
  [C[3]]: { marks: wrongAt([1, 6, 11, 16]), objective: 16, written: ['3', '3'], total: 22, photo: 'pencil' },
}
const ALL = [...A, ...B, ...C]
const SCANNED = ALL.filter((s) => PLAN[s].marks)
const READY = ALL.filter((s) => PLAN[s].total !== null) // 10 students end with a confirmed total

// ── the built app ────────────────────────────────────────────────────
head('build: the app as teachers get it')
const buildEnv = { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }
const outDir = join(cache, 'dist')
execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], { cwd: root, env: buildEnv, stdio: ['ignore', 'ignore', 'inherit'] })
const vite = spawn('npx', ['vite', 'preview', '--outDir', outDir, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, env: buildEnv, stdio: 'ignore', detached: true })
check(true, 'the production build was made and is served locally')
const errors = []
// A teacher who opens another teacher's exam must be refused; the browser reports each refusal
// (403 / 42501) on the console. Those are the expected outcome there and are counted apart —
// anything else in that session, and everything in every other session, still counts as an error.
const refusals = []
const isRefusal = (label, text) => label === 'other teacher' && /status of 403 \(Forbidden\)|code: 42501/.test(text)
const watch = (page, label) => {
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message.slice(0, 200)}`))
  const stackGap = /realtime\/v1\/websocket|google-oauth-status|Failed to load resource: net::ERR_FAILED/
  page.on('console', (m) => { if (m.type() !== 'error' || stackGap.test(m.text())) return; (isRefusal(label, m.text()) ? refusals : errors).push(`${label}: ${m.text().slice(0, 200)}`) })
  page.on('dialog', (d) => { void d.accept().catch(() => undefined) })
  // Quick Review: when a scan batch leaves answers for the teacher, the scan page asks "ตรวจทันที / ตรวจภายหลัง".
  // This suite tests the older flows, so it answers "ตรวจภายหลัง" as a teacher would (exam-quick-review-it tests the window).
  void page.addLocatorHandler(page.getByTestId('quick-prompt'), async () => { await page.getByTestId('quick-later').click() })
  return page
}
// waits for the page to settle before typing and tries twice (see exam-scan-it: the login page can
// re-render after its session check on a busy machine); the login itself is unchanged
const loginAt = async (page, path, who) => {
  await page.goto(`${WEB}${path}`)
  await page.waitForLoadState('networkidle').catch(() => undefined)
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.locator('input[type="email"]').fill(email(who))
    await page.locator('input[type="password"]').fill(password)
    await page.locator('form button[type="submit"]').click()
    const moved = await page.waitForURL((u) => !/\/(student\/)?login/.test(u.pathname), { timeout: 15000 }).then(() => true, () => false)
    if (moved) return
  }
}
const tid = (page, t) => page.getByTestId(t)
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
const shot = async (page, name, opts = {}) => {
  await page.locator('[data-sonner-toast]').first().waitFor({ state: 'detached', timeout: 6000 }).catch(() => undefined)
  await page.screenshot({ path: join(SHOTS, name), ...opts })
}
const queueDone = async (page, n, timeout = 240000) => {
  await page.waitForFunction((want) => { const items = [...document.querySelectorAll('[data-testid="scan-queue-item"]')]; return items.length >= want && items.every((i) => ['done', 'error', 'cancelled'].includes(i.getAttribute('data-state'))) && !document.querySelector('[data-testid="scan-cancel"]') }, n, { timeout })
  await sleep(1500)
}
const scanRows = (exam) => JSON.parse(sql(`select coalesce(json_agg(json_build_object('id', id, 'student', student_id, 'room', classroom_id, 'status', status, 'problem', problem, 'score', preliminary_score, 'review', review_count, 'answers', answers, 'image', image_path, 'source', source_name, 'state', review_state, 'issues', issues, 'machine', md5(raw::text || answers::text), 'reviewed', reviewed_score) order by created_at), '[]') from public.exam_scan_results where exam_id = :'e'`, { e: exam }))
// stored encoding (migration 0051): 1..5 choice, 0 blank, -1 more than one mark, -2 unclear
const toMark = (m) => (m > 0 ? `choice ${m}` : m === 0 ? 'blank' : m === -1 ? 'multiple' : 'unclear')
const n = (v) => (v === null || v === undefined ? null : Number(v))
const refused = async (label, promise) => { const r = await promise; check(Boolean(r.error), `refused: ${label}`, r.error ? '' : `was accepted: ${JSON.stringify(r.data).slice(0, 120)}`) }
const empty = async (label, promise) => { const r = await promise; check(Boolean(r.error) || (Array.isArray(r.data) && r.data.length === 0), `nothing to read: ${label}`, JSON.stringify(r.data ?? null).slice(0, 160)) }

let browser
let E = null
const ground = { sheets: 0, questions: 0, wrong: [] }
try {
  for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
  browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  const page = watch(await ctx.newPage(), 'teacher')

  // ── 1–2. the teacher signs in and creates the exam with three rooms, on the page ──
  head('step 1–2: sign in, Exam Studio, create the exam with three rooms (page)')
  await loginAt(page, '/login', 't1')
  await page.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
  check(true, 'the teacher signs in and lands on the teacher dashboard')
  await page.goto(`${WEB}/teacher/exams`)
  await tid(page, 'exam-studio-nav').waitFor({ timeout: 30000 })
  const labels = (await page.locator('[data-testid="exam-studio-nav"] a').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim())
  check(labels.length === 13 && !labels.some((t) => t.includes('เร็ว ๆ นี้')), 'the Studio menu has its 13 tools and none is marked "coming soon"', labels.join(' | '))
  await shot(page, '01-studio-overview.png')
  await page.goto(`${WEB}/teacher/exams/new`)
  await tid(page, 'exam-editor').waitFor({ timeout: 20000 })
  await tid(page, 'exam-title').fill(TITLE)
  await tid(page, 'exam-subject').selectOption(f.sub)
  await tid(page, 'exam-date').fill('2026-12-28')
  await tid(page, 'exam-max').fill('30')
  await tid(page, 'exam-objective-count').fill('20')
  await tid(page, 'exam-objective-max').fill('20')
  await tid(page, 'exam-written-count').fill('2')
  await tid(page, 'exam-written-max').fill('10')
  const rooms = tid(page, 'exam-room')
  check(await rooms.count() === 3, 'the three rooms that study this subject are offered (and no room of another teacher)', String(await rooms.count()))
  for (let i = 0; i < 3; i++) await rooms.nth(i).getByTestId('exam-room-check').check()
  check((await tid(page, 'exam-total-status').getAttribute('data-ok')) === 'true', 'objective 20 + written 10 = full marks 30')
  await shot(page, '02-exam-editor.png', { fullPage: true })
  await tid(page, 'exam-save-ready').click()
  await tid(page, 'exam-list-page').waitFor({ timeout: 20000 })
  E = sql(`select id from public.exam_sessions where owner_id = :'t' and title = :'n'`, { t: T1, n: TITLE })
  const sec = JSON.parse(sql(`select json_agg(json_build_object('kind', kind, 'n', question_count, 'max', max_score, 'choices', choice_count, 'style', choice_style, 'scores', question_scores) order by position) from public.exam_sections where exam_id = :'e'`, { e: E }))
  const obj = sec.find((s) => s.kind === 'objective')
  const wri = sec.find((s) => s.kind === 'written')
  check(Boolean(E) && count('exam_classrooms', `exam_id = :'e'`, { e: E }) === 3 && obj.n === 20 && n(obj.max) === 20 && wri.n === 2 && n(wri.max) === 10, 'saved from the page: one exam, three rooms, objective 20 questions / 20 marks, written 2 questions / 10 marks', JSON.stringify(sec))
  check(submissions() === subBefore && notices() === noticeBefore, 'creating the exam wrote no score and no notification')
  await shot(page, '03-exam-list.png')

  // ── 3. answer sheets: issued per student, drawn by the app's generator ──
  head('step 3: answer sheets for 12 students in three rooms (same calls as the page; PDF by the app\'s generator)')
  const spec = app.defaultSpec({ questionCount: obj.n, choiceCount: obj.choices ?? 4, choiceStyle: obj.style ?? 'thai', setLabels: [] })
  const geometry = app.buildGeometry({ questionCount: spec.questionCount, choiceCount: spec.choiceCount, choiceStyle: spec.choiceStyle, setLabels: spec.setLabels, columns: spec.columns })
  const tpl = await t1.rpc('save_exam_sheet_template', { p_template_id: null, p_name: `ตรวจรับ 20 ข้อ ${run}`, p_spec: spec, p_geometry: app.serializeGeometry(geometry) })
  if (tpl.error) throw new Error(`template: ${tpl.error.message}`)
  const issued = await t1.rpc('issue_exam_sheets', { p_exam_id: E, p_version_id: tpl.data.version_id, p_kind: 'personalized', p_classroom_ids: [f.roomA, f.roomB, f.roomC], p_student_ids: null, p_set_mode: 'none', p_reissue: false })
  if (issued.error) throw new Error(`issue: ${issued.error.message}`)
  const sheetOf = Object.fromEntries(issued.data.map((s) => [s.student_id, s]))
  check(issued.data.length === 12 && new Set(issued.data.map((s) => s.code)).size === 12 && ALL.every((s) => sheetOf[s]), '12 personal sheets, one per student, each with its own code', String(issued.data.length))
  check(issued.data.every((s) => !ALL.some((x) => s.code.includes(x)) && !Object.values(CODE).some((c) => s.code.includes(c))), 'the code printed in the QR holds no student id and no student number')
  const text = { school: 'โรงเรียนตัวอย่าง (ข้อมูลทดสอบ)', examTitle: 'สอบกลางภาค ตรวจรับระบบ', subject: 'สังคมศึกษา ส32102', term: 'ภาคเรียนที่ 2 ปีการศึกษา 2569', score: '20 คะแนน' }
  const filledOf = (marks) => Object.fromEntries(marks.map((m, i) => [i + 1, m > 0 ? [m - 1] : m === -1 ? [KEY[i] - 1, KEY[i] % 4] : []]))
  const pdfOf = async (ids, paper, blank = false) => (await app.renderSheetsPdf({
    geometry, spec, text, paper, fonts, qrCreate: QRCode.create,
    sheets: ids.map((s, i) => ({ code: sheetOf[s].code, kind: 'personalized', studentName: `ทดลอง${i + 1} ตรวจรับ`, studentCode: CODE[s], classroomName: 'ม.5 ทดสอบ', number: i + 1, setLabel: null, filled: blank ? {} : filledOf(PLAN[s].marks) })),
  })).bytes
  const pdfBlank = join(FILES, 'blank-sheets-room-a-a4-two-up.pdf'); writeFileSync(pdfBlank, await pdfOf(A, 'a4x2', true))
  const pdfA = join(FILES, 'filled-room-a-a4-two-up.pdf'); writeFileSync(pdfA, await pdfOf(A, 'a4x2'))
  const pdfB = join(FILES, 'filled-room-b-a5.pdf'); writeFileSync(pdfB, await pdfOf(B, 'a5'))
  const fillsOf = (marks) => Object.fromEntries(marks.flatMap((m, i) => (m > 0 ? [[i + 1, [{ c: m - 1, kind: 'full' }]]] : [])))
  const photo = (sid, ink, fx) => {
    const mat = app.synth.drawSheet(cv, { geometry, code: sheetOf[sid].code, page: 1, ink, fills: fillsOf(PLAN[sid].marks) }, QRCode.create)
    try { return png(app.synth.capture(cv, [mat], fx)) } finally { mat.delete() }
  }
  const photoBlue = join(FILES, 'simulated-photo-room-c-blue-pen.png')
  writeFileSync(photoBlue, photo(C[0], 'blue', { layout: 'a5', rotate: 0, skewDeg: 3, perspective: 0.03, blur: 0.6, light: 'normal', noise: 3, pxPerMm: 9, desk: true, seed: 5 }))
  const photosPencil = [C[1], C[3]].map((sid, i) => { const p = join(FILES, `simulated-photo-room-c-pencil-${i + 1}.png`); writeFileSync(p, photo(sid, 'pencil', { layout: 'a5', rotate: 0, skewDeg: i === 0 ? -4 : 2, perspective: 0.03, blur: 0.5, light: i === 0 ? 'shadow' : 'normal', noise: 3, pxPerMm: 9, desk: true, seed: 11 + i })); return p })
  check(true, 'files written: blank sheets (A4 two-up), filled room A (A4 two-up), filled room B (A5), three SIMULATED phone photos for room C')
  await page.goto(`${WEB}/teacher/exams/sheets?exam=${E}`)
  await page.waitForLoadState('networkidle').catch(() => undefined)
  await sleep(800)
  check(await tid(page, 'error-state').count() === 0 && (await page.content()).includes('ตรวจรับระบบ'), 'the answer-sheet page opens for this exam')
  await shot(page, '04-answer-sheets.png')

  // ── 4. answer key ──
  head('step 4: answer key (same calls as the page)')
  {
    const draft = { schema: 'classn-key/1', answers: KEY, score_mode: 'equal', scores: null, cancelled: [], cancel_policy: null, blank_rule: 'zero' }
    const s = await t1.rpc('save_exam_answer_key_draft', { p_exam_id: E, p_set_label: '', p_draft: draft, p_base_updated_at: null })
    if (s.error) throw new Error(`key draft: ${s.error.message}`)
    const p = await t1.rpc('publish_exam_answer_key', { p_exam_id: E, p_set_label: '', p_cancel_policy: null, p_acknowledge_changes: false, p_note: null })
    if (p.error) throw new Error(`key publish: ${p.error.message}`)
    check(Boolean(p.data.version_id), 'the key (20 answers, 1 mark each) is in use for this exam')
    await page.goto(`${WEB}/teacher/exams/key?exam=${E}`)
    await page.waitForLoadState('networkidle').catch(() => undefined)
    await sleep(800)
    check(await tid(page, 'error-state').count() === 0, 'the answer-key page opens for this exam')
    await shot(page, '05-answer-key.png')
    for (const [who, c] of [['a student', S.s1], ['the other teacher', t2], ['a signed-out visitor', anon]]) {
      await empty(`${who} reading the answer key versions`, c.from('exam_answer_key_versions').select('id').eq('exam_id', E))
      await empty(`${who} reading the answer key items`, c.from('exam_answer_key_items').select('question_no'))
    }
  }

  // ── 5–6. scanning in the browser, by the real reader ──
  head('step 5–6: the filled sheets are scanned in the browser (real reader)')
  await page.goto(`${WEB}/teacher/exams/scan?exam=${E}`)
  await tid(page, 'scan-page').waitFor({ timeout: 30000 })
  check((await tid(page, 'scan-private-note').innerText()).includes('ผลเบื้องต้น'), 'the scanner says the scores are preliminary and private')
  await tid(page, 'scan-file-input').setInputFiles([pdfA, pdfB])
  await queueDone(page, 2)
  await shot(page, '06-scan-rooms-a-b.png')
  await tid(page, 'scan-clear').click().catch(() => undefined)
  // room C: phone photos — pencil first, then blue pen in blue-pen mode
  await page.locator('button', { hasText: 'กล้องมือถือ' }).click()
  await tid(page, 'scan-file-input').setInputFiles(photosPencil)
  await queueDone(page, 2)
  await tid(page, 'scan-clear').click().catch(() => undefined)
  await page.locator('button', { hasText: 'ปากกาน้ำเงิน' }).click()
  await tid(page, 'scan-file-input').setInputFiles(photoBlue)
  await queueDone(page, 1)
  await page.evaluate(() => document.querySelector('[data-testid="scan-summary"]')?.scrollIntoView({ block: 'start' }))
  await sleep(300)
  await shot(page, '07-scan-all-results.png')
  {
    const rows = scanRows(E)
    check(rows.length === SCANNED.length && new Set(rows.map((r) => r.student)).size === SCANNED.length, `${SCANNED.length} sheets scanned, ${SCANNED.length} different students — nobody twice, nobody missing`, `${rows.length}`)
    const wrongStudent = rows.filter((r) => !SCANNED.includes(r.student))
    const wrongRoom = rows.filter((r) => r.room !== ROOM_OF[r.student])
    check(wrongStudent.length === 0 && wrongRoom.length === 0, 'QR: every sheet is tied to the student it was issued to, in that student\'s own room', JSON.stringify({ wrongStudent, wrongRoom }).slice(0, 200))
    // ground truth, question by question
    for (const sid of SCANNED) {
      const r = rows.find((x) => x.student === sid)
      if (!r) continue
      ground.sheets++
      PLAN[sid].marks.forEach((m, i) => { ground.questions++; const got = r.answers?.[String(i + 1)]; if (typeof got !== 'number' || got !== m) ground.wrong.push(`${CODE[sid]} ข้อ ${i + 1}: อ่านได้ ${JSON.stringify(got)} แต่ฝน ${m} (${toMark(m)})`) })
    }
    check(ground.wrong.length === 0, `ground truth (SIMULATED sheets): ${ground.questions} questions on ${ground.sheets} sheets were read exactly as drawn (answers, blanks and the double mark)`, ground.wrong.slice(0, 6).join(' ; '))
    let good = 0; const bad = []
    for (const sid of SCANNED) {
      const r = rows.find((x) => x.student === sid); const p = PLAN[sid]
      const ok = r && (p.review ? r.status === 'needs_review' && r.score === null && r.review === 1 : r.status === 'read' && n(r.score) === p.objective)
      if (ok) good++; else bad.push(`${CODE[sid]}: ${JSON.stringify({ status: r?.status, score: r?.score, review: r?.review })}`)
    }
    check(good === SCANNED.length, 'preliminary scores equal the plan for every sheet; the double mark is held for review with NO score', bad.join(' ; '))
    check(rows.every((r) => r.image && r.image.startsWith(`${T1}/${E}/`)), 'every picture is stored in the teacher\'s own private folder')
    const inks = sql(`select string_agg(ink || '/' || source, ',' order by created_at) from public.exam_scan_batches where exam_id = :'e'`, { e: E })
    check(inks.includes('pencil/scanner') && inks.includes('pencil/camera') && inks.includes('blue_pen/camera'), 'three batches: pencil from a scanner, pencil from a phone, blue pen from a phone', inks)
    check(submissions() === subBefore && count('sgs_scores', `column_id in ('${f.colA}', '${f.colB}', '${f.colC}')`) === 0 && notices() === noticeBefore, 'scanning wrote nothing to the gradebook, to assignments or to notifications')
  }

  // QR security: a sheet of another teacher's exam, and a sheet whose code was never issued
  head('security: foreign and forged answer sheets are not scored')
  {
    const ex = await t2.rpc('save_exam_session', { p_exam: { subject_id: f.t2sub, title: `สอบของครูอีกคน ${run}`, exam_type: 'quiz', format: 'objective', academic_year: '2569', semester: '2', exam_date: '2026-12-28', max_score: 20, set_labels: [], note: '', sections: [{ kind: 'objective', question_count: 20, max_score: 20, choice_count: 4, choice_style: 'thai' }], classrooms: [{ classroom_id: f.roomX, sgs_column_id: null }] } })
    if (ex.error) throw new Error(`t2 exam: ${ex.error.message}`)
    const tx = await t2.rpc('save_exam_sheet_template', { p_template_id: null, p_name: `ของครูอีกคน ${run}`, p_spec: spec, p_geometry: app.serializeGeometry(geometry) })
    const ix = await t2.rpc('issue_exam_sheets', { p_exam_id: ex.data, p_version_id: tx.data.version_id, p_kind: 'personalized', p_classroom_ids: [f.roomX], p_student_ids: null, p_set_mode: 'none', p_reissue: false })
    if (ix.error) throw new Error(`t2 issue: ${ix.error.message}`)
    const draw = async (code) => (await app.renderSheetsPdf({ geometry, spec, text, paper: 'a5', fonts, qrCreate: QRCode.create, sheets: [{ code, kind: 'personalized', studentName: 'ทดลอง ปลอม', studentCode: '69001', classroomName: 'ม.4 ทดสอบ', number: 1, setLabel: null, filled: filledOf(KEY) }] })).bytes
    const foreign = join(FILES, 'foreign-sheet-of-another-teacher.pdf'); writeFileSync(foreign, await draw(ix.data[0].code))
    const forgedCode = ix.data[0].code.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))
    const forged = join(FILES, 'forged-code.pdf'); writeFileSync(forged, await draw(forgedCode))
    const before = scanRows(E).length
    await tid(page, 'scan-clear').click().catch(() => undefined)
    await tid(page, 'scan-file-input').setInputFiles([foreign, forged])
    await queueDone(page, 2)
    const extra = scanRows(E).slice(before)
    check(extra.length === 2 && extra.every((r) => r.student === null && r.score === null && r.status !== 'read'), 'a sheet of another teacher\'s exam and a sheet with an unknown code: no student, no score, not counted as read', JSON.stringify(extra.map((r) => ({ status: r.status, problem: r.problem, student: r.student, score: r.score }))))
    await shot(page, '08-scan-foreign-sheets.png')
  }

  // ── 7. review ──
  head('step 7: review — the teacher decides the double mark, then confirms')
  const machineBefore = Object.fromEntries(scanRows(E).map((r) => [r.id, r.machine]))
  {
    const open = scanRows(E).find((r) => r.student === A[3])
    await refused('confirming the sheet while its question is still open', t1.rpc('confirm_exam_scan_result', { p_result_id: open.id, p_exception_reason: null }))
    const fix = await t1.rpc('correct_exam_scan_answers', { p_result_id: open.id, p_changes: PLAN[A[3]].review, p_reason: 'ดูจากภาพแล้วนักเรียนตั้งใจตอบข้อนี้', p_apply: true })
    check(!fix.error && n(fix.data.new_score) === 19, 'the teacher\'s decision on question 3 (a wrong choice) gives 19 of 20', JSON.stringify(fix.data ?? fix.error).slice(0, 160))
    await page.goto(`${WEB}/teacher/exams/review?exam=${E}`)
    await tid(page, 'review-hub').waitFor({ timeout: 20000 })
    check(await tid(page, 'hub-batch').count() >= 3, 'the review page lists the scan batches of this exam', String(await tid(page, 'hub-batch').count()))
    await shot(page, '09-review-hub.png')
    // confirm every complete sheet, batch by batch, on the page
    const batches = sql(`select string_agg(id::text, ',' order by created_at) from public.exam_scan_batches where exam_id = :'e'`, { e: E }).split(',')
    for (const b of batches) {
      const clean = Number(sql(`select count(*) from public.exam_scan_results where batch_id = :'b' and review_state = 'pending' and cardinality(issues) = 0 and status in ('read','needs_review')`, { b }))
      if (clean === 0) continue
      await page.goto(`${WEB}/teacher/exams/scan/${b}/review`)
      await tid(page, 'review-list').waitFor({ timeout: 30000 })
      await page.waitForFunction(() => /\(\d+\)/.test(document.querySelector('[data-testid="confirm-clean"]')?.textContent ?? ''), null, { timeout: 15000 })
      await tid(page, 'confirm-clean').click()
      await page.getByRole('button', { name: 'ยืนยันทั้งหมด' }).click()
      for (let i = 0; i < 40; i++) { if (Number(sql(`select count(*) from public.exam_scan_results where batch_id = :'b' and review_state = 'pending' and cardinality(issues) = 0 and status in ('read','needs_review')`, { b })) === 0) break; await sleep(500) }
    }
    await shot(page, '10-review-confirmed.png', { fullPage: true })
    const rows = scanRows(E)
    const confirmed = rows.filter((r) => r.state === 'confirmed')
    check(confirmed.length === SCANNED.length && new Set(confirmed.map((r) => r.student)).size === SCANNED.length, `${SCANNED.length} sheets confirmed on the page, one per student`, `${confirmed.length} — ${rows.map((r) => r.state).join(',')}`)
    check(rows.filter((r) => r.student === null).every((r) => r.state !== 'confirmed'), 'the foreign and forged sheets were not confirmed')
    check(rows.every((r) => machineBefore[r.id] === r.machine), 'the machine\'s original reading of every sheet is unchanged after review and correction')
    check(count('exam_scan_review_log', `result_id in (select id from public.exam_scan_results where exam_id = :'e')`, { e: E }) >= SCANNED.length, 'the review history has a row for every decision')
  }

  // ── 8. written marks ──
  head('step 8: written marks — pasted on the page; one student absent')
  {
    await page.goto(`${WEB}/teacher/exams/written?exam=${E}`)
    await tid(page, 'grading-setup').waitFor({ timeout: 20000 })
    await tid(page, 'grading-start').click()
    await tid(page, 'score-table').waitFor({ timeout: 20000 })
    check(await tid(page, 'score-row').count() === 12 && (await tid(page, 'written-private').innerText()).includes('นักเรียนมองไม่เห็น'), '12 students from the three rooms; the page says the marks are private')
    const tsv = ALL.filter((s) => PLAN[s].written).map((s) => `${CODE[s]}\tทดสอบ\t${PLAN[s].written[0]}\t${PLAN[s].written[1]}`).join('\n') + '\n'
    await tid(page, 'paste-open').click()
    await tid(page, 'paste-text').fill(tsv)
    await tid(page, 'paste-preview').waitFor({ timeout: 10000 })
    check(!(await tid(page, 'paste-apply').isDisabled()), 'the pasted block (11 students by student number) is accepted in the preview', (await tid(page, 'paste-summary').innerText()).replace(/\s+/g, ' '))
    await shot(page, '11-written-paste-preview.png')
    await tid(page, 'paste-apply').click()
    await page.waitForFunction(() => document.querySelector('[data-testid="save-status"]')?.getAttribute('data-state') === 'saved', null, { timeout: 30000 })
    for (let i = 0; i < 40; i++) { if (count('exam_written_scores', `exam_id = :'e'`, { e: E }) >= 11) break; await sleep(500) }
    const absent = await t1.rpc('save_exam_written_scores', { p_exam_id: E, p_rows: [{ student_id: C[2], classroom_id: f.roomC, base_revision: null, changes: {}, attendance: 'absent' }] })
    check(!absent.error, 'the absent student is marked absent (not zero)', absent.error?.message)
    const w = JSON.parse(sql(`select json_object_agg(student_id, json_build_object('total', total, 'state', state, 'attendance', attendance)) from public.exam_written_scores where exam_id = :'e'`, { e: E }))
    const wBad = ALL.filter((s) => PLAN[s].written && PLAN[s].total !== null && n(w[s]?.total) !== Number(PLAN[s].written[0]) + Number(PLAN[s].written[1]))
    check(wBad.length === 0 && w[B[3]]?.state === 'partial' && n(w[B[3]]?.total) === 1 && w[C[2]]?.attendance === 'absent' && w[C[2]]?.total === null, 'stored written totals equal the plan (decimals 2.25 and 4.5 kept); the half-marked student stays partial; the absent student has no total', JSON.stringify(wBad.map((s) => [CODE[s], w[s]])))
    await page.reload()
    await tid(page, 'score-table').waitFor({ timeout: 20000 })
    await shot(page, '12-written-scores.png', { fullPage: true })
  }

  // ── 9. score centre ──
  head('step 9: totals in the score centre, confirmed on the page')
  let centre
  {
    await page.goto(`${WEB}/teacher/exams/${E}/scores`)
    await tid(page, 'center-table').waitFor({ timeout: 20000 })
    const before = await t1.rpc('exam_score_center', { p_exam_id: E })
    const by0 = Object.fromEntries(before.data.students.map((s) => [s.student_id, s]))
    check(READY.every((s) => by0[s].status === 'READY_TO_REVIEW' && n(by0[s].total) === PLAN[s].total) && by0[B[3]].status === 'WRITTEN_INCOMPLETE' && by0[B[3]].total === null && by0[C[2]].total === null,
      'before confirming: 10 students ready with the planned totals; the half-marked student and the absent student have NO total (not 0)', JSON.stringify(ALL.map((s) => [CODE[s], by0[s].status, by0[s].total])))
    await tid(page, 'center-review-all').click()
    await tid(page, 'center-review-dialog').waitFor({ timeout: 10000 })
    await shot(page, '13-score-centre-confirm.png')
    await tid(page, 'center-review-confirm').click()
    for (let i = 0; i < 40; i++) { if (count('exam_score_reviews', `exam_id = :'e' and withdrawn_at is null`, { e: E }) >= READY.length) break; await sleep(500) }
    centre = (await t1.rpc('exam_score_center', { p_exam_id: E })).data
    const by = Object.fromEntries(centre.students.map((s) => [s.student_id, s]))
    const bad = READY.filter((s) => by[s].status !== 'REVIEWED' || n(by[s].objective) !== PLAN[s].objective || n(by[s].total) !== PLAN[s].total)
    check(bad.length === 0, 'confirmed on the page: objective + written = total for all 10 (29.5, 20.25, 19, 27, 15, 30, 0, 27.5, 24.5, 22)', JSON.stringify(bad.map((s) => [CODE[s], by[s].status, by[s].objective, by[s].written, by[s].total])))
    check(by[B[2]].status === 'REVIEWED' && n(by[B[2]].total) === 0, 'a real zero is a confirmed score of 0, kept apart from "no score"')
    check(centre.students.length === 12 && centre.students.every((s) => ROOM_OF[s.student_id] === s.classroom_id), 'the score centre shows exactly the 12 students of the three rooms, each in their own room')
    await page.reload()
    await tid(page, 'center-table').waitFor({ timeout: 20000 })
    check(await sideways(page) === false, 'no sideways scrolling at 1440 px')
    await shot(page, '14-score-centre.png', { fullPage: true })
    check(count('sgs_scores', `column_id in ('${f.colA}', '${f.colB}', '${f.colC}')`) === 0 && notices() === noticeBefore, 'confirming totals wrote nothing to the gradebook and sent no notification')
  }

  // ── 10. gradebook (private), twice ──
  head('step 10: save to the gradebook on the page — then again: no duplicates')
  const cells = () => JSON.parse(sql(`select coalesce(json_object_agg(student_id, score), '{}') from public.sgs_scores where column_id in ('${f.colA}', '${f.colB}', '${f.colC}')`))
  const cellStamp = () => sql(`select coalesce(string_agg(column_id::text || student_id::text || score::text || updated_at::text, ',' order by column_id, student_id), '') from public.sgs_scores where column_id in ('${f.colA}', '${f.colB}', '${f.colC}')`)
  {
    await page.goto(`${WEB}/teacher/exams/${E}/gradebook`)
    await tid(page, 'gb-private').waitFor({ timeout: 20000 })
    const card = (rid) => page.locator(`[data-testid="gb-room"][data-room="${rid}"]`)
    for (const [room, col] of [[f.roomA, f.colA], [f.roomB, f.colB], [f.roomC, f.colC]]) {
      await card(room).getByTestId('gb-room-column').selectOption(col)
      for (let i = 0; i < 30; i++) { if (count('exam_classrooms', `exam_id = :'e' and classroom_id = :'r' and sgs_column_id = :'c'`, { e: E, r: room, c: col }) === 1) break; await sleep(300) }
    }
    await page.waitForFunction((want) => document.querySelectorAll('[data-testid="gb-row"][data-state="READY"]').length === want, READY.length, { timeout: 20000 })
    check(await page.locator('[data-testid="gb-row"][data-state="READY"]').count() === READY.length, 'a column chosen for each of the three rooms: 10 students ready, the two without a total keep waiting')
    await shot(page, '15-gradebook-mapping.png', { fullPage: true })
    await tid(page, 'gb-choose-ready').click()
    await tid(page, 'gb-save').click()
    await tid(page, 'gb-confirm-dialog').waitFor({ timeout: 10000 })
    check(count('sgs_scores', `column_id in ('${f.colA}', '${f.colB}', '${f.colC}')`) === 0, 'nothing is saved before the teacher confirms')
    await shot(page, '16-gradebook-confirm.png')
    await tid(page, 'gb-confirm-save').click()
    await tid(page, 'gb-result').waitFor({ timeout: 20000 })
    const c1 = cells()
    check(Object.keys(c1).length === READY.length && READY.every((s) => n(c1[s]) === PLAN[s].total) && !(B[3] in c1) && !(C[2] in c1), 'saved: 10 values, each equal to the confirmed total; nothing for the half-marked and the absent student', JSON.stringify(c1))
    const inRoom = sql(`select count(*) from public.sgs_scores g join public.sgs_score_columns c on c.id = g.column_id join public.classroom_students cs on cs.student_id = g.student_id and cs.classroom_id = c.classroom_id where g.column_id in ('${f.colA}', '${f.colB}', '${f.colC}')`)
    check(Number(inRoom) === READY.length, 'every value sits in the column of the student\'s own room — no score crossed rooms', inRoom)
    await shot(page, '17-gradebook-result.png', { fullPage: true })
    // again, as a new request: nothing new, nothing changed
    const stamp = cellStamp()
    const p = await t1.rpc('exam_gradebook_preview', { p_exam_id: E })
    const states = p.data.students.map((s) => s.state)
    check(states.filter((s) => s === 'SYNCED').length === READY.length && !states.includes('READY'), 'after saving, the 10 show as saved and none is offered again', states.join(','))
    const again = p.data.students.filter((s) => s.state === 'SYNCED').map((s) => ({ student_id: s.student_id, fingerprint: s.fingerprint, action: 'overwrite', expected: n(s.cell_score) }))
    const key2 = id()
    const r2 = await t1.rpc('sync_exam_to_gradebook', { p_exam_id: E, p_request_key: key2, p_items: again })
    const r3 = await t1.rpc('sync_exam_to_gradebook', { p_exam_id: E, p_request_key: key2, p_items: again })
    const outcomes = (r) => (r.data?.rows ?? []).map((x) => x.outcome).sort().join(',')
    check(count('sgs_scores', `column_id in ('${f.colA}', '${f.colB}', '${f.colC}')`) === READY.length && cellStamp() === stamp, 'saving the same students again (new request, then the same request replayed) creates no second value and changes nothing', `${r2.error?.message ?? outcomes(r2)} | ${r3.error?.message ?? outcomes(r3)}`)
    check(Number(sql(`select count(*) from (select column_id, student_id from public.sgs_scores where column_id in ('${f.colA}', '${f.colB}', '${f.colC}') group by 1, 2 having count(*) > 1) d`)) === 0, 'no student has two values in a column')
    check(submissions() === subBefore && otherSgs() === sgsOtherBefore && notices() === noticeBefore, 'assignments, every other gradebook column and notifications are untouched')
  }

  // ── 11. privacy before publication ──
  head('step 11: before publication, students see nothing — by every door')
  const tablesClosed = ['exam_sessions', 'exam_sections', 'exam_sheets', 'exam_scan_batches', 'exam_scan_results', 'exam_scan_review_log', 'exam_written_scores', 'exam_written_score_log', 'exam_score_reviews', 'exam_gradebook_batches', 'exam_gradebook_items', 'exam_score_publications', 'exam_score_publication_items', 'exam_score_publication_history', 'exam_score_publication_outbox', 'exam_audit_log', 'sgs_scores', 'sgs_score_columns']
  {
    for (const who of ['s1', 's4']) {
      const mine = await S[who].rpc('my_exam_results')
      check(!mine.error && (mine.data ?? []).length === 0, `${who}: "my exam results" is empty before the teacher publishes`, JSON.stringify(mine.data ?? mine.error).slice(0, 120))
    }
    let leaks = []
    for (const t of tablesClosed) { const r = await S.s1.from(t).select('*').limit(5); if (!r.error && r.data.length > 0) leaks.push(t) }
    check(leaks.length === 0, `a signed-in student reads 0 rows from ${tablesClosed.length} exam and gradebook tables`, leaks.join(','))
    leaks = []
    for (const t of tablesClosed) { const r = await anon.from(t).select('*').limit(5); if (!r.error && r.data.length > 0) leaks.push(t) }
    check(leaks.length === 0, 'a signed-out visitor reads 0 rows from the same tables', leaks.join(','))
    for (const fn of ['exam_score_center', 'exam_gradebook_preview', 'exam_publication_detail']) await refused(`a student calling ${fn}`, S.s1.rpc(fn, { p_exam_id: E }))
    await refused('a signed-out visitor calling my_exam_results', anon.rpc('my_exam_results'))
    const img = scanRows(E).find((r) => r.student === A[0]).image
    for (const [who, c] of [['a student', S.s1], ['the other teacher', t2], ['a signed-out visitor', anon]]) {
      const signed = await c.storage.from('exam-scans').createSignedUrl(img, 60)
      const dl = await c.storage.from('exam-scans').download(img)
      check(Boolean(signed.error) && Boolean(dl.error), `${who} cannot open a scanned picture (no signed link, no download)`)
    }
    check(notices(`notification_type = 'exam_scores_published'`) === 0 || notices() === noticeBefore, 'no "scores published" notice exists yet')
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
    const mp = watch(await m.newPage(), 'student before')
    await loginAt(mp, '/student/login', 's1')
    await mp.goto(`${WEB}/student/grades/exams`)
    await tid(mp, 'student-exam-results').waitFor({ timeout: 20000 })
    const t = await tid(mp, 'student-exam-results').innerText()
    check(await tid(mp, 'examresults-item').count() === 0 && !t.includes('29.5') && !t.includes('ตรวจรับระบบ'), 'the student\'s results page shows no exam and no score before publication')
    await shot(mp, '18-student-before-publication.png')
    await mp.goto(`${WEB}/student/grades`)
    await sleep(2500)
    check(!(await mp.content()).includes('29.5'), 'the student\'s grades page does not show the gradebook value either')
    await m.close()
  }

  // ── 12. the teacher publishes rooms A and B; room C stays private ──
  head('step 12: the teacher publishes room A on the page, room B by the same call; room C is NOT published')
  {
    await page.goto(`${WEB}/teacher/exams/${E}/publication`)
    await tid(page, 'pub-private').waitFor({ timeout: 20000 })
    await tid(page, 'pub-row').first().waitFor({ timeout: 20000 })
    check(await page.locator('[data-testid="pub-row"][data-state="READY_TO_PUBLISH"]').count() === READY.length, '10 students are ready to publish; the other two are not offered', String(await page.locator('[data-testid="pub-row"][data-state="READY_TO_PUBLISH"]').count()))
    await tid(page, 'pub-room-filter').selectOption(f.roomA)
    await tid(page, 'pub-choose-ready').click()
    await tid(page, 'pub-publish').click()
    await tid(page, 'pub-confirm-dialog').waitFor({ timeout: 10000 })
    check(count('exam_score_publication_items', `exam_id = :'e'`, { e: E }) === 0, 'opening the confirmation published nothing')
    if (await tid(page, 'pub-confirm-partial-ok').count()) await tid(page, 'pub-confirm-partial-ok').check()
    await shot(page, '19-publication-confirm.png')
    await tid(page, 'pub-confirm-go').click()
    await tid(page, 'pub-result').waitFor({ timeout: 20000 })
    check(count('exam_score_publication_items', `exam_id = :'e' and ended_at is null`, { e: E }) === 4, 'room A: 4 snapshots published from the page')
    await shot(page, '20-publication-result.png', { fullPage: true })
    const d = await t1.rpc('exam_publication_detail', { p_exam_id: E })
    const items = d.data.students.filter((s) => s.classroom_id === f.roomB && READY.includes(s.student_id)).map((s) => ({ student_id: s.student_id, fingerprint: s.fingerprint, score: Number(s.total), published_version: s.published_version }))
    const keyB = id()
    const noConfirm = await t1.rpc('publish_exam_scores', { p_exam_id: E, p_request_key: id(), p_scope: [f.roomB], p_items: items, p_partial_confirmed: false, p_notify: true })
    check(Boolean(noConfirm.error) || noConfirm.data?.status !== 'published', 'room B has one student not ready: publishing the rest without the "partial" confirmation is refused', JSON.stringify(noConfirm.data ?? noConfirm.error?.message).slice(0, 160))
    const pb = await t1.rpc('publish_exam_scores', { p_exam_id: E, p_request_key: keyB, p_scope: [f.roomB], p_items: items, p_partial_confirmed: true, p_notify: true })
    const pb2 = await t1.rpc('publish_exam_scores', { p_exam_id: E, p_request_key: keyB, p_scope: [f.roomB], p_items: items, p_partial_confirmed: true, p_notify: true })
    const live = JSON.parse(sql(`select coalesce(json_object_agg(student_id, score), '{}') from public.exam_score_publication_items where exam_id = :'e' and ended_at is null`, { e: E }))
    const pubSet = [...A, B[0], B[1], B[2]]
    check(!pb.error && !pb2.error && Object.keys(live).length === 7 && pubSet.every((s) => n(live[s]) === PLAN[s].total), 'published: 7 snapshots (4 in room A, 3 in room B), each equal to the confirmed total; replaying the request adds nothing', `${pb.error?.message ?? ''} ${JSON.stringify(live)}`)
    check(!(B[3] in live) && C.every((s) => !(s in live)), 'the half-marked student and all of room C have no snapshot')
    check(n(live[B[2]]) === 0, 'the real zero is published as 0')
    await t1.rpc('deliver_exam_score_notices', { p_exam_id: E })
    await t1.rpc('deliver_exam_score_notices', { p_exam_id: E })
    const sent = JSON.parse(sql(`select coalesce(json_agg(json_build_object('user', recipient_user_id, 'title', title, 'body', body, 'data', metadata)), '[]') from public.notifications where notification_type = 'exam_scores_published' and recipient_user_id in ('${U.s1}', '${U.s2}', '${U.s3}', '${U.s4}')`))
    const per = (u) => sent.filter((x) => x.user === u).length
    check(per(U.s1) === 1 && per(U.s2) === 1 && per(U.s3) === 1 && per(U.s4) === 0, 'one notice each for the three linked students whose score was published; none for the room-C student; delivering twice sends nothing twice', JSON.stringify([per(U.s1), per(U.s2), per(U.s3), per(U.s4)]))
    check(sent.every((x) => !/29\.5|20\.25|\b0 ?\/ ?30|คะแนน \d/.test(JSON.stringify(x))), 'no notice contains a score')
    check(count('exam_score_publication_history', `exam_id = :'e'`, { e: E }) >= 7 && count('exam_audit_log', `exam_id = :'e'`, { e: E }) >= 3, 'publication history and the exam audit log recorded the steps')
    check(submissions() === subBefore && cellStamp() !== '' && otherSgs() === sgsOtherBefore, 'publishing changed no assignment and no other gradebook value')
  }

  // ── 13. students ──
  head('step 13: students open their results — own score only')
  {
    const mine = {}
    for (const who of ['s1', 's2', 's3', 's4']) { const r = await S[who].rpc('my_exam_results'); mine[who] = r.data ?? [] }
    const scoreOf = (rows) => rows.map((x) => Number(x.score ?? x.total))
    check(mine.s1.length === 1 && scoreOf(mine.s1)[0] === 29.5 && mine.s2.length === 1 && scoreOf(mine.s2)[0] === 20.25 && mine.s3.length === 1 && scoreOf(mine.s3)[0] === 0, 'each linked student gets exactly one result — their own: 29.5, 20.25 and 0', JSON.stringify(mine).slice(0, 300))
    check(mine.s4.length === 0, 'the room-C student (confirmed, saved to the gradebook, NOT published) still gets nothing')
    const leak = JSON.stringify(mine.s2)
    check(!leak.includes('29.5') && !leak.includes(A[0]) && !JSON.stringify(mine.s1).includes(A[1]), 'a student\'s answer carries no other student\'s id or score')
    let leaks = []
    for (const t of tablesClosed) { const r = await S.s2.from(t).select('*').limit(5); if (!r.error && r.data.length > 0) leaks.push(t) }
    check(leaks.length === 0, 'after publication a student still reads 0 rows from the exam and gradebook tables (results come only through their own door)', leaks.join(','))
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
    const mp = watch(await m.newPage(), 'student after')
    await loginAt(mp, '/student/login', 's1')
    await mp.goto(`${WEB}/student/dashboard`)
    await mp.waitForLoadState('networkidle').catch(() => undefined)
    check(new URL(mp.url()).pathname.startsWith('/student') && await sideways(mp) === false, 'the student dashboard opens on a phone with no sideways scrolling', mp.url())
    await shot(mp, '21-student-dashboard-mobile.png')
    await mp.goto(`${WEB}/student/subjects`)
    await mp.waitForLoadState('networkidle').catch(() => undefined)
    check((await mp.content()).includes('สังคมศึกษาห้องทดสอบตรวจรับ') && !(await mp.content()).includes('วิชาของครูอีกคน'), 'the student\'s courses show their own subject and not another teacher\'s')
    await mp.goto(`${WEB}/student/grades`)
    await tid(mp, 'grade-exams-link').waitFor({ timeout: 20000 })
    await tid(mp, 'grade-exams-link').click()
    await tid(mp, 'examresults-item').first().waitFor({ timeout: 20000 })
    const t = await tid(mp, 'student-exam-results').innerText()
    check(await tid(mp, 'examresults-item').count() === 1 && /29\.5 \/ 30/.test(t) && t.includes('ตรวจรับระบบ'), 'on the phone the student sees one result: 29.5 / 30', t.replace(/\s+/g, ' ').slice(0, 200))
    check(await sideways(mp) === false, 'no sideways scrolling at 390 px')
    await shot(mp, '22-student-results-mobile.png', { fullPage: true })
    for (const path of [`/teacher/exams/${E}/scores`, `/teacher/exams/${E}/publication`, `/teacher/exams/scan?exam=${E}`]) {
      await mp.goto(`${WEB}${path}`)
      await sleep(2000)
      check(!new URL(mp.url()).pathname.startsWith('/teacher'), `a signed-in student who types ${path.replace(E, '<exam>')} is sent away`, mp.url())
    }
    await m.close()
    const d = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
    const dp = watch(await d.newPage(), 'student room C')
    await loginAt(dp, '/student/login', 's4')
    await dp.goto(`${WEB}/student/grades/exams`)
    await tid(dp, 'student-exam-results').waitFor({ timeout: 20000 })
    check(await tid(dp, 'examresults-item').count() === 0 && !(await tid(dp, 'student-exam-results').innerText()).includes('24.5'), 'the room-C student\'s page shows no result (their room is not published)')
    await shot(dp, '23-student-room-c-desktop.png')
    await d.close()
  }

  // ── the other teacher ──
  head('security: the other teacher is kept out of everything')
  {
    for (const fn of ['exam_score_center', 'exam_gradebook_preview', 'exam_publication_detail', 'exam_publication_log']) await refused(`the other teacher calling ${fn}`, t2.rpc(fn, { p_exam_id: E }))
    const one = scanRows(E).find((r) => r.student === A[0])
    await refused('the other teacher correcting an answer', t2.rpc('correct_exam_scan_answers', { p_result_id: one.id, p_changes: { 1: 2 }, p_reason: 'ทดสอบ', p_apply: true }))
    await refused('the other teacher saving a written mark', t2.rpc('save_exam_written_scores', { p_exam_id: E, p_rows: [{ student_id: A[0], classroom_id: f.roomA, base_revision: 1, changes: { w1: '0' } }] }))
    await refused('the other teacher revoking a publication', t2.rpc('revoke_exam_scores', { p_exam_id: E, p_request_key: id(), p_student_ids: [A[0]], p_reason: 'ทดสอบ' }))
    let seen = []
    for (const t of tablesClosed.filter((x) => !x.startsWith('sgs_'))) { const r = await t2.from(t).select('*').eq(t === 'exam_sessions' ? 'id' : 'exam_id', E).limit(5); if (!r.error && r.data.length > 0) seen.push(t) }
    check(seen.length === 0, 'the other teacher reads 0 rows of this exam from every exam table', seen.join(','))
    const g = await t2.from('sgs_scores').select('*').in('column_id', [f.colA, f.colB, f.colC])
    check(Boolean(g.error) || g.data.length === 0, 'the other teacher reads none of this teacher\'s gradebook values')
    const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const p2 = watch(await c2.newPage(), 'other teacher')
    await loginAt(p2, '/login', 't2')
    await p2.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
    let shown = 0
    for (const path of [`/teacher/exams/${E}/scores`, `/teacher/exams/${E}/gradebook`, `/teacher/exams/${E}/publication`, `/teacher/exams/${E}/analytics`, `/teacher/exams/written?exam=${E}`, `/teacher/exams/scan?exam=${E}`]) {
      await p2.goto(`${WEB}${path}`)
      await p2.waitForLoadState('networkidle').catch(() => undefined)
      await sleep(1200)
      const html = await p2.content()
      if (html.includes('ตรวจรับหนึ่ง') || html.includes('ตรวจรับระบบ') || html.includes('29.5')) shown++
    }
    check(shown === 0, 'the other teacher who types the six addresses of this exam sees no student, no title and no score')
    await c2.close()
  }

  // ── analytics ──
  head('step 14: exam analytics')
  {
    await page.goto(`${WEB}/teacher/exams/${E}/analytics`)
    await tid(page, 'analytics-summary').waitFor({ timeout: 30000 })
    const nText = (await tid(page, 'stat-n').innerText()).replace(/\s+/g, ' ')
    const maxText = (await tid(page, 'stat-max').innerText()).replace(/\s+/g, ' ')
    const minText = (await tid(page, 'stat-min').innerText()).replace(/\s+/g, ' ')
    check(/\b10\b/.test(nText) && maxText.includes('30') && /\b0\b/.test(minText), 'analytics counts the 10 confirmed students, highest 30, lowest 0 (the two without a total are left out, not counted as 0)', `${nText} | ${maxText} | ${minText}`)
    check(await tid(page, 'item-row').count() === 20, 'item analysis lists the 20 questions', String(await tid(page, 'item-row').count()))
    await shot(page, '24-analytics.png', { fullPage: true })
  }

  // ── responsive ──
  head('responsive: teacher pages of this exam at 390, 768 and 1440 px')
  {
    const pages = [['studio', '/teacher/exams'], ['list', '/teacher/exams/list'], ['scan', `/teacher/exams/scan?exam=${E}`], ['review', `/teacher/exams/review?exam=${E}`], ['written', `/teacher/exams/written?exam=${E}`], ['scores', `/teacher/exams/${E}/scores`], ['gradebook', `/teacher/exams/${E}/gradebook`], ['publication', `/teacher/exams/${E}/publication`], ['publication-list', '/teacher/exams/publication'], ['analytics', `/teacher/exams/${E}/analytics`]]
    for (const [w, h, label] of [[390, 844, 'phone'], [768, 1024, 'tablet'], [1440, 900, 'desktop']]) {
      const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, ...(w < 500 ? { isMobile: true, hasTouch: true } : {}) })
      const p = watch(await c.newPage(), `teacher ${w}`)
      await loginAt(p, '/login', 't1')
      await p.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
      const wide = []; const broken = []
      for (const [name, path] of pages) {
        await p.goto(`${WEB}${path}`)
        await p.waitForLoadState('networkidle').catch(() => undefined)
        await sleep(900)
        if (await sideways(p)) wide.push(name)
        if (await tid(p, 'error-state').count()) broken.push(name)
        if (w !== 1440 && ['scan', 'scores', 'publication'].includes(name)) await p.screenshot({ path: join(SHOTS, `r-${label}-${name}.png`) })
      }
      check(wide.length === 0 && broken.length === 0, `${label} (${w} px): 10 teacher pages open with no sideways scrolling and no error panel`, `wide: ${wide.join(',')} broken: ${broken.join(',')}`)
      await c.close()
    }
  }

  head('after everything')
  check(errors.length === 0, `no page error and no unexpected console error in any browser session (the other teacher's ${refusals.length} refused requests are reported apart)`, errors.slice(0, 5).join(' | '))
  check(refusals.length > 0, 'the other teacher\'s browser shows the server refusing the requests (403 / 42501)', `${refusals.length}`)
  check(submissions() === subBefore && otherSgs() === sgsOtherBefore, 'assignment scores and every other gradebook column are exactly as before the run')
} catch (e) {
  check(false, 'the run stopped early', String(e?.stack ?? e).slice(0, 600))
} finally {
  await browser?.close().catch(() => undefined)
  try { process.kill(-vite.pid) } catch { /* already gone */ }
}

const pass = results.filter(Boolean).length
console.log(`\nground truth (simulated): ${ground.questions - ground.wrong.length} of ${ground.questions} questions on ${ground.sheets} sheets`)
if (failed.length) console.log(`\nfailed:\n${failed.map((x) => `  - ${x}`).join('\n')}`)
console.log(`\n${pass === results.length ? 'EXAM ACCEPTANCE PASSED' : 'EXAM ACCEPTANCE FAILED'} — ${pass} of ${results.length} checks · screenshots: ${SHOTS}`)
process.exit(pass === results.length ? 0 : 1)
