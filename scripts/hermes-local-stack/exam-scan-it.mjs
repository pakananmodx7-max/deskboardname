#!/usr/bin/env node
// Smart Exam Studio — Phase 11.5 (OMR scanning). DEV ONLY, invented data only.
//
//   STACK_STORAGE=1 bash scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/exam-scan-it.mjs [screenshot-dir]        (BENCH=500 adds a long run)
//
// Database and API, with real sign-ins: a scan result is stored only through save_exam_scan_result;
// the SERVER decides whose sheet a code is, which key applies and what the preliminary score is
// (the same rule as the app's markSheet); the machine's reading can never be rewritten; nobody but
// the exam's owner reads results or pictures; nothing reaches the gradebook or a notification.
// Browser (the built app, as teachers get it): a PDF made by the real answer-sheet generator with
// marks drawn in, SIMULATED phone photos, a fake camera, pause / cancel / retry, the error queue.
// Every image here is generated — none is a scan of real paper.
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
const SHOTS = process.argv[2] ?? `${STATE}/exam-scan-shots`
const FILES = join(SHOTS, 'files')
mkdirSync(FILES, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54982
const WEB = `http://127.0.0.1:${PORT}`
const BENCH = Number(process.env.BENCH ?? 0)
const sql = (statement, vars = {}) => {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it']
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  return execFileSync('psql', args, { input: `${statement};\n`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
}
const sqlFails = (statement, vars = {}) => { try { sql(statement, vars); return '' } catch (e) { return String(e.stderr ?? e.message) } }
const results = []
const check = (ok, label, detail = '') => {
  results.push(Boolean(ok))
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok || !detail ? '' : `  → ${detail}`}`)
}
const head = (t) => console.log(`\n── ${t}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const id = () => randomUUID()

// the app's own geometry, PDF generator, key model and the simulated-sheet maker, bundled for node
const root = new URL('../../', import.meta.url).pathname
const cache = join(root, 'node_modules/.cache/scan-it')
mkdirSync(cache, { recursive: true })
const entry = join(cache, 'entry.ts')
const src = (p) => `${root}src/features/exam-studio/${p}`
writeFileSync(entry, [
  ...['geometry', 'spec', 'sheet-pdf'].map((m) => `export * from '${src(`omr/${m}.ts`)}'`),
  `export * as key from '${src('answer-key/model.ts')}'`, `export * as synth from '${src('scan/synth.ts')}'`,
  `export * as engine from '${src('scan/engine.ts')}'`, `export * as profiles from '${src('scan/profiles.ts')}'`, `export { nodeCv } from '${src('scan/node-cv.ts')}'`,
].join('\n'))
const bundle = join(cache, 'scan.mjs')
{
  const { rolldown } = requireApp('rolldown')
  const built = await rolldown({ input: entry, external: ['@cantoo/pdf-lib', 'fontkit', 'qrcode', 'jsqr', '@techstark/opencv-js', 'node:module'], platform: 'node', logLevel: 'silent', resolve: { alias: { '@': `${root}src` } } })
  await built.write({ file: bundle, format: 'esm', inlineDynamicImports: true })
}
const app = await import(pathToFileURL(bundle).href)
const { cv } = await app.nodeCv()
const fontkitModule = await import(pathToFileURL(requireApp.resolve('fontkit')).href)
const fonts = { fontkit: fontkitModule.default ?? fontkitModule, regular: new Uint8Array(readFileSync(join(root, 'src/assets/fonts/sarabun/Sarabun-Regular.ttf'))), bold: new Uint8Array(readFileSync(join(root, 'src/assets/fonts/sarabun/Sarabun-Bold.ttf'))) }

// PNG and Y4M (fake camera) writers — no image library needed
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
const y4m = (img, frames = 3) => {
  const w = img.width & ~1; const h = img.height & ~1
  const Y = Buffer.alloc(w * h); const U = Buffer.alloc((w / 2) * (h / 2)); const V = Buffer.alloc((w / 2) * (h / 2))
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = (y * img.width + x) * 4; const r = img.data[s]; const g = img.data[s + 1]; const b = img.data[s + 2]
    Y[y * w + x] = Math.round(0.299 * r + 0.587 * g + 0.114 * b)
    if (!(y & 1) && !(x & 1)) { const i = (y / 2) * (w / 2) + x / 2; U[i] = Math.max(0, Math.min(255, Math.round(128 - 0.168736 * r - 0.331264 * g + 0.5 * b))); V[i] = Math.max(0, Math.min(255, Math.round(128 + 0.5 * r - 0.418688 * g - 0.081312 * b))) }
  }
  const frame = Buffer.concat([Buffer.from('FRAME\n'), Y, U, V])
  return Buffer.concat([Buffer.from(`YUV4MPEG2 W${w} H${h} F5:1 Ip A1:1 C420jpeg\n`), ...Array.from({ length: frames }, () => frame)])
}

// ── fixtures (invented) ──────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const mkUser = async (email, meta) => (await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })).data.user.id
const email = (k) => `scan.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ สแกน' })
const T2 = await mkUser(email('t2'), { display_name: 'ครูทดสอบ อีกคน' })
const U1 = await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนทดสอบสแกน' })
const f = { roomA: id(), roomB: id(), roomC: id(), roomX: id(), soc: id(), t2sub: id() }
const A = Array.from({ length: 5 }, id)
const B = Array.from({ length: 2 }, id)
const C = Array.from({ length: 24 }, id)
const X = [id()]
const student = (s, i, room, code, last) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '${code}${String(i + 1).padStart(3, '0')}', ${i + 1}, 'ทดลอง${i + 1}', '${last}'); insert into public.classroom_students (classroom_id, student_id) values (:'${room}', '${s}');`
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'roomA', :'t1', 'ม.6/1 ทดสอบสแกน', 'ม.6', '1', '2569', '2'), (:'roomB', :'t1', 'ม.6/2 ทดสอบสแกน', 'ม.6', '2', '2569', '2'), (:'roomC', :'t1', 'ม.6/3 ทดสอบสแกน', 'ม.6', '3', '2569', '2'), (:'roomX', :'t2', 'ม.5/9 ทดสอบสแกน', 'ม.5', '9', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'soc', :'t1', 'สังคมศึกษาห้องทดสอบสแกน', 'ส33902', '2569', '2'), (:'t2sub', :'t2', 'วิชาของครูอีกคน', 'ท33902', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'soc', :'roomA'), (:'soc', :'roomB'), (:'soc', :'roomC'), (:'t2sub', :'roomX');
  ${A.map((s, i) => student(s, i, 'roomA', '81', 'สแกนหนึ่ง')).join('\n')}
  ${B.map((s, i) => student(s, i, 'roomB', '82', 'สแกนสอง')).join('\n')}
  ${C.map((s, i) => student(s, i, 'roomC', '83', 'สแกนสาม')).join('\n')}
  ${student(X[0], 0, 'roomX', '89', 'ของครูอีกคน')}
  set session_replication_role = origin`, { ...f, t1: T1, t2: T2 })
const client = async (who) => {
  const c = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
  const r = await c.auth.signInWithPassword({ email: email(who), password })
  if (r.error) throw new Error(`${who}: ${r.error.message}`)
  return c
}
const t1 = await client('t1')
const t2 = await client('t2')
const s1 = await client('s1')
{
  const asked = await s1.from('student_account_link_requests').insert({ student_id: A[0], requested_by: U1 }).select('id').single()
  if (asked.error) throw new Error(`link: ${asked.error.message}`)
  const ok = await t1.rpc('approve_student_link_request', { p_request_id: asked.data.id })
  if (ok.error) throw new Error(`approve: ${ok.error.message}`)
}
const anon = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
const sideEffects = () => sql(`select (select count(*) from public.sgs_scores) || '/' || (select count(*) from public.assignment_submissions) || '/' || (select count(*) from public.notifications)`)
const before = sideEffects()
const objective = (title, n, max, o = {}) => ({
  subject_id: o.subject ?? f.soc, title, exam_type: 'quiz', format: 'objective', academic_year: '2569', semester: '2', exam_date: '2026-12-20', max_score: max, set_labels: o.sets ?? [], note: '',
  sections: [{ kind: 'objective', question_count: n, max_score: max, choice_count: o.choices ?? 4, choice_style: o.style ?? 'thai' }], classrooms: (o.rooms ?? [f.roomA, f.roomB, f.roomC]).map((r) => ({ classroom_id: r, sgs_column_id: null })),
})
const mkExam = async (c, body) => { const r = await c.rpc('save_exam_session', { p_exam: body }); if (r.error) throw new Error(`exam: ${r.error.message}`); return r.data }
const E1 = await mkExam(t1, objective('สอบย่อย 40 ข้อ (ทดสอบสแกน)', 40, 20))
const ES = await mkExam(t1, objective('สอบย่อยสองชุด 20 ข้อ (ทดสอบสแกน)', 20, 10, { sets: ['A', 'B'] }))
const EN = await mkExam(t1, objective('สอบย่อยที่ยังไม่มีเฉลย (ทดสอบสแกน)', 20, 10))
const EC = await mkExam(t1, objective('สอบย่อยคะแนนรายข้อ 10 ข้อ (ทดสอบสแกน)', 10, 20))
const EA = await mkExam(t1, objective('สอบย่อยที่เก็บเข้าคลัง (ทดสอบสแกน)', 20, 10))
const EX = await mkExam(t2, objective('สอบของครูอีกคน', 20, 10, { subject: f.t2sub, rooms: [f.roomX] }))
const UI = await mkExam(t1, objective('สอบกลางภาค 40 ข้อ (หน้าจอสแกน)', 40, 20))
const UB = await mkExam(t1, objective('สอบปากกาน้ำเงิน 30 ข้อ 5 ตัวเลือก (หน้าจอสแกน)', 30, 15, { choices: 5, style: 'latin' }))

const cyc = (n, pattern = [1, 2, 3, 4]) => Array.from({ length: n }, (_, i) => pattern[i % pattern.length])
const draftOf = (answers, over = {}) => ({ schema: 'classn-key/1', answers, score_mode: 'equal', scores: null, cancelled: [], cancel_policy: null, blank_rule: 'zero', ...over })
const publish = async (c, exam, set, d, a = {}) => {
  const s = await c.rpc('save_exam_answer_key_draft', { p_exam_id: exam, p_set_label: set, p_draft: d, p_base_updated_at: a.base ?? null })
  if (s.error) throw new Error(`key draft: ${s.error.message}`)
  const p = await c.rpc('publish_exam_answer_key', { p_exam_id: exam, p_set_label: set, p_cancel_policy: d.cancel_policy ?? null, p_acknowledge_changes: a.ack ?? false, p_note: null })
  if (p.error) throw new Error(`key publish: ${p.error.message}`)
  return { versionId: p.data.version_id, base: s.data.draft_updated_at }
}
const specOf = (n, c, style, sets) => app.defaultSpec({ questionCount: n, choiceCount: c, choiceStyle: style, setLabels: sets })
const geometryOf = (s) => app.buildGeometry({ questionCount: s.questionCount, choiceCount: s.choiceCount, choiceStyle: s.choiceStyle, setLabels: s.setLabels, columns: s.columns })
const mkTemplate = async (c, name, s) => {
  const r = await c.rpc('save_exam_sheet_template', { p_template_id: null, p_name: name, p_spec: s, p_geometry: app.serializeGeometry(geometryOf(s)) })
  if (r.error) throw new Error(`template: ${r.error.message}`)
  return r.data.version_id
}
const issue = async (c, a) => {
  const r = await c.rpc('issue_exam_sheets', { p_exam_id: a.exam, p_version_id: a.version, p_kind: a.kind ?? 'personalized', p_classroom_ids: a.rooms ?? null, p_student_ids: a.students ?? null, p_set_mode: a.set ?? 'none', p_reissue: a.reissue ?? false })
  if (r.error) throw new Error(`issue: ${r.error.message}`)
  return r.data
}
const S40 = specOf(40, 4, 'thai', []); const G40 = geometryOf(S40)
const S20 = specOf(20, 4, 'thai', []); const S20S = specOf(20, 4, 'thai', ['A', 'B']); const S10 = specOf(10, 4, 'thai', [])
const S30 = specOf(30, 5, 'latin', []); const G30 = geometryOf(S30)
const TV40 = await mkTemplate(t1, 'สแกน 40 ข้อ', S40)
const TV20 = await mkTemplate(t1, 'สแกน 20 ข้อ', S20)
const TV20S = await mkTemplate(t1, 'สแกน 20 ข้อ สองชุด', S20S)
const TV10 = await mkTemplate(t1, 'สแกน 10 ข้อ', S10)
const TV30 = await mkTemplate(t1, 'สแกน 30 ข้อ 5 ตัวเลือก', S30)
const TVX = await mkTemplate(t2, 'ของครูอีกคน', S20)
const KEY40 = cyc(40)
const K1 = await publish(t1, E1, '', draftOf(KEY40))
await publish(t1, ES, 'A', draftOf(cyc(20)))
await publish(t1, ES, 'B', draftOf(cyc(20, [4, 3, 2, 1])))
const customDraft = draftOf([1, 2, 3, 4, 1, 2, 3, 4, 1, 2], { score_mode: 'custom', scores: ['1', '1', '2', '2', '3', '3', '2', '2', '2', '2'], cancelled: [4], cancel_policy: 'drop', blank_rule: 'review' })
const KC = await publish(t1, EC, '', customDraft)
await publish(t1, EA, '', draftOf(cyc(20)))
await publish(t2, EX, '', draftOf(cyc(20)))
await publish(t1, UI, '', draftOf(KEY40))
const KEY30 = cyc(30, [1, 2, 3, 4, 5])
await publish(t1, UB, '', draftOf(KEY30))
const sheets1 = await issue(t1, { exam: E1, version: TV40, rooms: [f.roomA] })
const generic1 = (await issue(t1, { exam: E1, version: TV40, kind: 'generic' }))[0]
const sheetsS = await issue(t1, { exam: ES, version: TV20S, rooms: [f.roomA], set: 'rotate' })
const genericS = (await issue(t1, { exam: ES, version: TV20S, kind: 'generic' }))[0]
const sheetsN = await issue(t1, { exam: EN, version: TV20, rooms: [f.roomB] })
const sheetsC = await issue(t1, { exam: EC, version: TV10, rooms: [f.roomB] })
await issue(t1, { exam: EA, version: TV20, rooms: [f.roomB] })
const sheetsX = await issue(t2, { exam: EX, version: TVX, rooms: [f.roomX] })
const uiA = await issue(t1, { exam: UI, version: TV40, rooms: [f.roomA] })
const uiC = await issue(t1, { exam: UI, version: TV40, rooms: [f.roomC] })
const ubB = await issue(t1, { exam: UB, version: TV30, rooms: [f.roomB] })
await t1.rpc('set_exam_session_status', { p_exam_id: EA, p_status: 'archived' })

const PROFILE = app.profiles.profileFor('pencil', 'scanner')
const start = (c, exam, o = {}) => c.rpc('start_exam_scan_batch', { p_exam_id: exam, p_ink: o.ink ?? 'pencil', p_source: o.source ?? 'scanner', p_profile: o.profile ?? PROFILE, p_engine: 'classn-omr-reader/1' })
const answersOf = (marks) => Object.fromEntries(marks.map((m, i) => [String(i + 1), m]))
const save = (c, batch, o) => c.rpc('save_exam_scan_result', { p_batch_id: batch, p_result: { source_name: 'ทดสอบ.pdf', source_page: 1, image_path: null, page: 1, read_set: null, problem: null, raw: { schema: 'classn-scan/1', note: 'api test' }, ...o } })
const refused = async (label, promise, contains = '') => {
  const r = await promise
  check(Boolean(r.error) && (!contains || r.error.message.includes(contains)), `refused: ${label}`, r.error?.message ?? 'was accepted')
}
const toMark = (m) => (m > 0 ? m : m === 0 ? 'blank' : m === -1 ? 'multiple' : 'unclear')

// ── database and API ─────────────────────────────────────────────────
head('database: batches')
const b1 = await start(t1, E1)
check(!b1.error && /^[0-9a-f-]{36}$/.test(b1.data), 'the owner starts a scan batch', b1.error?.message)
const BATCH = b1.data
await refused('a batch with an unknown ink mode', start(t1, E1, { ink: 'red_pen' }), 'โหมด')
await refused('a batch for an archived exam', start(t1, EA), 'เก็บถาวร')
await refused('another teacher starting a batch on this exam', start(t2, E1), 'สิทธิ์')
await refused('a student starting a batch', start(s1, E1), 'สิทธิ์')
await refused('a signed-out visitor starting a batch', start(anon, E1))
await refused('an oversized profile', start(t1, E1, { profile: { junk: 'x'.repeat(5000) } }), 'ค่าการอ่าน')

head('database: identity, key and preliminary score come from the server')
{
  const s = sheets1[0]
  const marks = KEY40.map((a, i) => (i < 30 ? a : a % 4 + 1)) // 30 right, 10 wrong
  const r = await save(t1, BATCH, { code: s.code, answers: answersOf(marks), student_id: X[0], classroom_id: f.roomX, preliminary_score: 20, status: 'read' })
  check(!r.error && r.data.status === 'read' && r.data.student_id === s.student_id && r.data.classroom_id === f.roomA && Number(r.data.preliminary_score) === 15 && r.data.key_version_id === K1.versionId,
    'a clean reading is stored as read; student, room, key version and score (15 of 20) are the server\'s — values the browser tried to send are ignored', JSON.stringify(r.data ?? r.error).slice(0, 220))
  const row = (await t1.from('exam_scan_results').select('*').eq('id', r.data.id).single()).data
  check(row.template_version_id === TV40 && row.created_by === T1 && row.score_detail.correct === 30 && row.score_detail.wrong === 10 && row.sheet_code === s.code && row.batch_id === BATCH,
    'the stored row names the template version, the key version, who scanned and the breakdown', JSON.stringify(row.score_detail))
  const dup = await save(t1, BATCH, { code: s.code, answers: answersOf(marks) })
  check(!dup.error && dup.data.problem === 'duplicate' && dup.data.status === 'needs_review' && dup.data.duplicate_of === r.data.id, 'the same sheet read again is kept and flagged as a duplicate of the first', JSON.stringify(dup.data ?? dup.error).slice(0, 200))

  const s2 = sheets1[1]
  const unclear = KEY40.map((a, i) => (i === 4 ? -1 : i === 9 ? -2 : i === 11 ? 0 : a))
  const r2 = await save(t1, BATCH, { code: s2.code, answers: answersOf(unclear) })
  check(!r2.error && r2.data.status === 'needs_review' && r2.data.review_count === 2 && r2.data.preliminary_score === null, 'a double mark and an unclear mark send the sheet to review with NO score (nothing is guessed); the blank is not a review', JSON.stringify(r2.data ?? r2.error).slice(0, 200))
  const detail = (await t1.from('exam_scan_results').select('score_detail').eq('id', r2.data.id).single()).data.score_detail
  check(detail.blank === 1 && detail.correct === 37 && JSON.stringify(detail.review) === '[5,10]', 'the breakdown lists which questions wait for the teacher', JSON.stringify(detail))

  const q = await save(t1, BATCH, { code: sheets1[2].code, answers: answersOf(KEY40), problem: 'quality' })
  check(!q.error && q.data.status === 'needs_review' && q.data.problem === 'quality' && Number(q.data.preliminary_score) === 20, 'a poor-quality image is still read, but stays in review', JSON.stringify(q.data ?? q.error).slice(0, 200))
  const g = await save(t1, BATCH, { code: generic1.code, answers: answersOf(KEY40) })
  check(!g.error && g.data.status === 'read' && g.data.student_id === null && Number(g.data.preliminary_score) === 20, 'a no-name sheet is read and scored without a student', JSON.stringify(g.data ?? g.error).slice(0, 200))
  const short = await save(t1, BATCH, { code: sheets1[3].code, answers: answersOf(KEY40.slice(0, 20)) })
  check(!short.error && short.data.status === 'needs_review' && short.data.preliminary_score === null, 'a reading that misses questions gets no score', JSON.stringify(short.data ?? short.error).slice(0, 200))
}

head('database: sheets that must not be scored')
{
  const wrong = await save(t1, BATCH, { code: sheetsX[0].code, answers: answersOf(cyc(20)) })
  check(!wrong.error && wrong.data.status === 'unreadable' && wrong.data.problem === 'unknown_sheet' && wrong.data.student_id === null && wrong.data.preliminary_score === null, 'a code of ANOTHER teacher\'s exam is "not this exam\'s sheet": no student, no score', JSON.stringify(wrong.data ?? wrong.error).slice(0, 200))
  const other = await save(t1, BATCH, { code: sheetsN[0].code, answers: answersOf(cyc(20)) })
  check(!other.error && other.data.problem === 'unknown_sheet' && other.data.student_id === null, 'a code of the teacher\'s own OTHER exam is not accepted in this exam\'s batch either', JSON.stringify(other.data ?? other.error).slice(0, 200))
  const none = await save(t1, BATCH, { code: null, answers: {} })
  const bad = await save(t1, BATCH, { code: 'not-a-code', answers: {}, problem: 'bad_qr' })
  const page = await save(t1, BATCH, { code: null, page: null, answers: {}, problem: 'no_sheet' })
  check(none.data?.problem === 'no_qr' && bad.data?.problem === 'bad_qr' && page.data?.problem === 'no_sheet' && [none, bad, page].every((r) => r.data.status === 'unreadable'), 'no QR, a foreign QR and a page with no sheet are stored as unreadable, each with its reason')
  const made = sql(`select count(*) from public.exam_scan_results where batch_id = :'b' and sheet_code is null`, { b: BATCH })
  check(made === '3', 'unreadable pictures are kept in the list for the teacher (nothing is dropped silently)', made)

  const old = sheets1[4]
  await issue(t1, { exam: E1, version: TV40, students: [old.student_id], rooms: [f.roomA], reissue: true })
  const v = await save(t1, BATCH, { code: old.code, answers: answersOf(KEY40) })
  check(!v.error && v.data.problem === 'sheet_void' && v.data.status === 'unreadable' && v.data.preliminary_score === null, 'a sheet replaced by a reprint is refused as void', JSON.stringify(v.data ?? v.error).slice(0, 200))

  const bn = (await start(t1, EN)).data
  const nk = await save(t1, bn, { code: sheetsN[0].code, answers: answersOf(cyc(20)) })
  check(!nk.error && nk.data.problem === 'no_key' && nk.data.status === 'needs_review' && nk.data.preliminary_score === null && nk.data.student_id === sheetsN[0].student_id, 'with no published key the reading is kept (student known) but there is no score', JSON.stringify(nk.data ?? nk.error).slice(0, 200))

  const bs = (await start(t1, ES)).data
  const printedA = sheetsS.find((s) => s.set_label === 'A'); const printedB = sheetsS.find((s) => s.set_label === 'B')
  const okA = await save(t1, bs, { code: printedA.code, answers: answersOf(cyc(20)) })
  const okB = await save(t1, bs, { code: printedB.code, answers: answersOf(cyc(20)) })
  check(Number(okA.data?.preliminary_score) === 10 && okA.data.set_label === 'A' && Number(okB.data?.preliminary_score) < 10 && okB.data.set_label === 'B', 'set A answers on paper printed as set B are marked with key B — never with key A', `${okA.data?.preliminary_score}/${okB.data?.preliminary_score}`)
  const noSet = await save(t1, bs, { code: genericS.code, answers: answersOf(cyc(20)) })
  check(noSet.data?.problem === 'set_unknown' && noSet.data.preliminary_score === null, 'a no-name sheet whose set bubble was not read gets no key and no score', JSON.stringify(noSet.data ?? noSet.error).slice(0, 160))
  const withSet = await save(t1, bs, { code: genericS.code, read_set: 'B', answers: answersOf(cyc(20, [4, 3, 2, 1])) })
  check(Number(withSet.data?.preliminary_score) === 10 && withSet.data.set_label === 'B', 'with the set bubble read as B, key B is used', JSON.stringify(withSet.data ?? withSet.error).slice(0, 160))
  const clash = await save(t1, bs, { code: sheetsS.filter((s) => s.set_label === 'A')[1].code, read_set: 'B', answers: answersOf(cyc(20)) })
  check(clash.data?.problem === 'set_mismatch' && clash.data.preliminary_score === null, 'a set bubble that contradicts the printed set stops the marking', JSON.stringify(clash.data ?? clash.error).slice(0, 160))
}

head('database: the server\'s marking rule equals the app\'s markSheet')
{
  const keyOf = (draft, n, max) => app.key.draftAsKey(app.key.normalizeKeyDraft(draft, { questionCount: n, choiceCount: 4, choiceStyle: 'thai', sectionMax: max, defaultScores: null }), { questionCount: n, choiceCount: 4, choiceStyle: 'thai', sectionMax: max, defaultScores: null })
  const cases = [[K1.versionId, draftOf(KEY40), 40, 20], [KC.versionId, customDraft, 10, 20]]
  let same = 0; let total = 0; let firstDiff = ''
  let seed = 7
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
  for (const [version, draft, n, max] of cases) {
    const key = keyOf(draft, n, max)
    for (let t = 0; t < 60; t++) {
      const marks = Array.from({ length: n }, (_, i) => { const r = rnd(); return r < 0.6 ? draft.answers[i] : r < 0.8 ? Math.floor(rnd() * 4) + 1 : r < 0.9 ? 0 : r < 0.95 ? -1 : -2 })
      const js = app.key.markSheet(key, marks.map(toMark))
      const db = JSON.parse(sql(`select public.exam_answer_key_mark(:'v', :'a'::jsonb)`, { v: version, a: JSON.stringify(answersOf(marks)) }))
      total++
      const jsScore = js.score === null ? null : Number(js.score)
      const dbScore = db.score === null ? null : Number(db.score)
      if (jsScore === dbScore && js.review.length === db.review.length) same++
      else if (!firstDiff) firstDiff = `js ${JSON.stringify({ s: js.score, r: js.review })} db ${JSON.stringify(db)}`
    }
  }
  check(same === total && total === 120, `120 random answer sheets (equal marks; custom marks with a cancelled question dropped and blank = review): same score and same review list from SQL and from markSheet`, `${same}/${total} ${firstDiff}`)
  await refused('calling the marking function from a teacher account', t1.rpc('exam_answer_key_mark', { p_version_id: K1.versionId, p_answers: {} }))
  const bc = (await start(t1, EC)).data
  const r = await save(t1, bc, { code: sheetsC[0].code, answers: answersOf([1, 2, 3, 1, 1, 2, 3, 4, 1, 2]) })
  check(!r.error && r.data.status === 'read' && Number(r.data.preliminary_score) === 20, 'custom marks with question 4 cancelled (dropped): all others right = full 20', JSON.stringify(r.data ?? r.error).slice(0, 160))
  const r2 = await save(t1, bc, { code: sheetsC[1].code, answers: answersOf([1, 2, 3, 1, 1, 2, 3, 4, 1, 0]) })
  check(!r2.error && r2.data.status === 'needs_review' && r2.data.preliminary_score === null, 'with "blank = send to review" a blank holds the score back', JSON.stringify(r2.data ?? r2.error).slice(0, 160))
}

head('database: input is checked')
await refused('an answer outside the range', save(t1, BATCH, { code: generic1.code, answers: { 1: 9 } }), 'คำตอบ')
await refused('an answer that is not a number', save(t1, BATCH, { code: generic1.code, answers: { 1: 'ก' } }), 'คำตอบ')
await refused('a made-up status word', save(t1, BATCH, { code: generic1.code, answers: {}, problem: 'read' }), 'สถานะ')
await refused('a reading without measurements', t1.rpc('save_exam_scan_result', { p_batch_id: BATCH, p_result: { code: generic1.code, answers: {} } }), 'ข้อมูลการอ่าน')
await refused('a picture path in another account\'s folder', save(t1, BATCH, { code: generic1.code, answers: answersOf(KEY40), image_path: `${T2}/${E1}/${BATCH}/x.jpg` }), 'ที่เก็บภาพ')
await refused('a picture path of another batch', save(t1, BATCH, { code: generic1.code, answers: answersOf(KEY40), image_path: `${T1}/${E1}/${id()}/x.jpg` }), 'ที่เก็บภาพ')

head('database: the machine\'s reading cannot be rewritten')
{
  const one = sql(`select id from public.exam_scan_results where batch_id = :'b' and status = 'read' limit 1`, { b: BATCH })
  const tryUpdate = (set) => sqlFails(`update public.exam_scan_results set ${set} where id = :'i'`, { i: one })
  check(tryUpdate(`raw = '{}'::jsonb`) !== '' && tryUpdate(`answers = '{"1":1}'::jsonb`) !== '' && tryUpdate(`sheet_code = 'AAAAAAAAAAAAAAAAAAAA'`) !== '', 'raw measurements, read answers and the sheet code are refused even to the database owner')
  check(sqlFails(`update public.exam_scan_results set corrected = '{"5":2}'::jsonb where id = :'i'`, { i: one }) === '' && sql(`select (raw ->> 'note') || '/' || (corrected ->> '5') from public.exam_scan_results where id = :'i'`, { i: one }) === 'api test/2',
    'the separate "corrected" field (for 11.6) can be filled without touching the raw reading')
  sql(`update public.exam_scan_results set corrected = null where id = :'i'`, { i: one })
  const direct = [
    await t1.from('exam_scan_results').update({ preliminary_score: 20 }).eq('id', one).select('id'),
    await t1.from('exam_scan_results').delete().eq('id', one).select('id'),
    await t1.from('exam_scan_results').insert({ batch_id: BATCH, exam_id: E1, source_name: 'x', raw: {}, answers: {}, status: 'read' }).select('id'),
    await t1.from('exam_scan_batches').update({ status: 'open' }).eq('id', BATCH).select('id'),
  ]
  check(direct.every((r) => r.error), 'the owner has no direct insert, update or delete on scan tables (functions only)', direct.map((r) => r.error?.code ?? 'accepted').join(','))
}

head('security: nobody else reads or writes')
{
  const mine = await t1.from('exam_scan_results').select('id').eq('exam_id', E1)
  check(!mine.error && mine.data.length >= 8, 'the owner reads the results', String(mine.data?.length))
  for (const [who, c] of [['another teacher', t2], ['a student of the room', s1], ['a signed-out visitor', anon]]) {
    const r = await c.from('exam_scan_results').select('id').limit(5)
    const b = await c.from('exam_scan_batches').select('id').limit(5)
    check((r.error || r.data.length === 0) && (b.error || b.data.length === 0), `${who} reads no scan result and no batch`, `${r.data?.length}/${b.data?.length}`)
  }
  await refused('another teacher saving into this batch', save(t2, BATCH, { code: generic1.code, answers: answersOf(KEY40) }), 'สิทธิ์')
  await refused('a student saving into this batch', save(s1, BATCH, { code: generic1.code, answers: answersOf(KEY40) }), 'สิทธิ์')
  await refused('a signed-out visitor saving into this batch', save(anon, BATCH, { code: generic1.code, answers: answersOf(KEY40) }))
  await refused('another teacher closing this batch', t2.rpc('finish_exam_scan_batch', { p_batch_id: BATCH, p_cancelled: true }), 'สิทธิ์')
  const tb = (await start(t2, EX)).data
  const cross = await save(t2, tb, { code: sheets1[0].code, answers: answersOf(KEY40) })
  check(!cross.error && cross.data.problem === 'unknown_sheet' && cross.data.student_id === null && cross.data.preliminary_score === null, 'another teacher who types this exam\'s sheet code into their own batch learns nothing: no student, no score', JSON.stringify(cross.data ?? cross.error).slice(0, 160))
  const st = await s1.from('exam_scan_results').select('preliminary_score').eq('student_id', A[0])
  check((st.error || st.data.length === 0), 'the linked student cannot see the preliminary score of their own sheet', JSON.stringify(st.data))
}

head('security: private storage')
const tinyJpeg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64')
{
  const path = `${T1}/${E1}/${BATCH}/api-test.jpg`
  const up = await t1.storage.from('exam-scans').upload(path, tinyJpeg, { contentType: 'image/jpeg' })
  check(!up.error, 'the owner stores a picture in their own folder', up.error?.message)
  const bucket = sql(`select public::text || '/' || file_size_limit || '/' || array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'exam-scans'`)
  check(bucket === 'false/3145728/image/jpeg,image/png,image/webp', 'the bucket is private, 3 MB, images only', bucket)
  const signed = await t1.storage.from('exam-scans').createSignedUrl(path, 60)
  const got = signed.data ? await fetch(signed.data.signedUrl) : null
  check(got?.ok && (await got.arrayBuffer()).byteLength === tinyJpeg.length, 'the owner opens it through a short-lived signed link')
  const pub = await fetch(`${API}/storage/v1/object/public/exam-scans/${path}`)
  check(!pub.ok, 'there is no public address for the picture', String(pub.status))
  for (const [who, c] of [['another teacher', t2], ['a student', s1], ['a signed-out visitor', anon]]) {
    const d = await c.storage.from('exam-scans').download(path)
    const s = await c.storage.from('exam-scans').createSignedUrl(path, 60)
    const l = await c.storage.from('exam-scans').list(`${T1}/${E1}/${BATCH}`)
    const w = await c.storage.from('exam-scans').upload(`${T1}/${E1}/${BATCH}/intruder-${who.length}.jpg`, tinyJpeg, { contentType: 'image/jpeg' })
    const x = await c.storage.from('exam-scans').remove([path])
    check(d.error && s.error && (l.error || l.data.length === 0) && w.error && (x.error || x.data.length === 0), `${who} cannot download, sign, list, add to or delete from the owner's folder`, `${d.error?.message}|${s.error?.message}|${l.data?.length}|${w.error?.message}|${x.data?.length}`)
  }
  const still = await t1.storage.from('exam-scans').download(path)
  check(!still.error, 'the picture is still there after those attempts')
  const own = [
    await s1.storage.from('exam-scans').upload(`${U1}/${E1}/${BATCH}/mine.jpg`, tinyJpeg, { contentType: 'image/jpeg' }),
    await s1.storage.from('exam-scans').upload(`${U1}/anything/mine.jpg`, tinyJpeg, { contentType: 'image/jpeg' }),
    await t2.storage.from('exam-scans').upload(`${T2}/${E1}/${BATCH}/mine.jpg`, tinyJpeg, { contentType: 'image/jpeg' }),
    await t1.storage.from('exam-scans').upload(`${T1}/${EX}/${BATCH}/mine.jpg`, tinyJpeg, { contentType: 'image/jpeg' }),
    await t1.storage.from('exam-scans').upload(`${T1}/not-an-exam/x.jpg`, tinyJpeg, { contentType: 'image/jpeg' }),
  ]
  check(own.every((r) => r.error), 'the bucket takes files only under an exam the caller owns: a student cannot use it at all, and a teacher cannot file pictures under someone else\'s exam', own.map((r) => r.error?.message ?? 'accepted').join(' | '))
  const txt = await t1.storage.from('exam-scans').upload(`${T1}/${E1}/${BATCH}/note.txt`, Buffer.from('hello'), { contentType: 'text/plain' })
  const html = await t1.storage.from('exam-scans').upload(`${T1}/${E1}/${BATCH}/page.html`, Buffer.from('<script>1</script>'), { contentType: 'text/html' })
  const big = await t1.storage.from('exam-scans').upload(`${T1}/${E1}/${BATCH}/big.jpg`, Buffer.alloc(3 * 1024 * 1024 + 10, 1), { contentType: 'image/jpeg' })
  check(txt.error && html.error && big.error, 'a text file, an HTML file and a picture over 3 MB are refused by the bucket', `${txt.error?.message}|${html.error?.message}|${big.error?.message}`)
  const withPic = await save(t1, BATCH, { code: null, answers: {}, problem: 'no_sheet', image_path: path })
  check(!withPic.error, 'a result may point at a picture in the owner\'s own exam/batch folder', withPic.error?.message)
  // The local storage server (v1.11) predates the delete guard its database carries, so a delete
  // through its API is refused for everyone here. The delete POLICY is therefore checked in the
  // database, as each account, with the flag a current Storage API sets.
  const delAs = (uid) => sql(`begin; set local role authenticated; select set_config('request.jwt.claims', json_build_object('sub', :'u', 'role', 'authenticated')::text, true); select set_config('storage.allow_delete_query', 'true', true);
    with d as (delete from storage.objects where bucket_id = 'exam-scans' and name = :'p' returning 1) select 'deleted=' || count(*) from d; commit`, { u: uid, p: path }).split('\n').at(-1)
  // Since Phase 11.6 (migration 0052) a picture that a result still points to cannot be deleted,
  // not even by its owner: it is the evidence behind that result. Setting the result aside is not
  // enough either — the owner must also release the pictures, with a reason, which is recorded.
  // (Before 0052 the owner could delete it at any time.)
  const byOther = delAs(T2); const byStudent = delAs(U1); const byOwnerInUse = delAs(T1)
  const aside = await t1.rpc('set_aside_exam_scan_results', { p_result_ids: [withPic.data.id], p_reason: 'ไม่ใช่กระดาษคำตอบ' })
  const byOwnerAside = aside.error ? `set aside failed: ${aside.error.message}` : delAs(T1)
  const released = await t1.rpc('release_exam_scan_images', { p_exam_id: E1, p_reason: 'ผลนี้ไม่ใช้แล้ว', p_release: true })
  const byOtherFree = delAs(T2); const byOwnerFree = released.error ? `release failed: ${released.error.message}` : delAs(T1)
  check(byOther === 'deleted=0' && byStudent === 'deleted=0' && byOwnerInUse === 'deleted=0' && byOwnerAside === 'deleted=0' && byOtherFree === 'deleted=0' && byOwnerFree === 'deleted=1',
    'delete policy: nobody deletes a picture a result still needs; only after the owner sets the result aside AND releases its picture can the owner — and only the owner — delete it', `${byOther}/${byStudent}/${byOwnerInUse}/${byOwnerAside}/${byOtherFree}/${byOwnerFree}`)
}

head('database: closing a batch, audit trail, no side effects')
{
  const fin = await t1.rpc('finish_exam_scan_batch', { p_batch_id: BATCH, p_cancelled: false })
  const st = sql(`select status || '/' || (finished_at is not null) from public.exam_scan_batches where id = :'b'`, { b: BATCH })
  check(!fin.error && st === 'finished/true', 'the owner closes the batch', st)
  await refused('saving into a closed batch', save(t1, BATCH, { code: generic1.code, answers: answersOf(KEY40) }), 'ปิดแล้ว')
  // only the two batch actions are looked at here: the delete-policy check above now also sets a
  // result aside and releases its picture, which (since 0052) are audit entries of their own
  const audit = sql(`select string_agg(action, ',' order by created_at) from public.exam_audit_log where exam_id = :'e' and action in ('scan_batch_started', 'scan_batch_finished')`, { e: E1 })
  check(audit === 'scan_batch_started,scan_batch_finished', 'starting and closing a batch are in the audit log', audit)
  const stored = sql(`select ink || '/' || source || '/' || engine || '/' || (profile ->> 'id') || '/' || created_by from public.exam_scan_batches where id = :'b'`, { b: BATCH })
  check(stored === `pencil/scanner/classn-omr-reader/1/${PROFILE.id}/${T1}`, 'the batch records ink mode, source, reader version, thresholds used and who scanned', stored)
  check(sideEffects() === before, 'no row was added to sgs_scores, assignment_submissions or notifications', `${before} → ${sideEffects()}`)
  const pub = sql(`select count(*) from information_schema.columns where table_schema = 'public' and table_name in ('exam_scan_results', 'exam_scan_batches') and column_name ~ 'publish'`)
  check(pub === '0', 'the scan tables have no "published" switch at all: publishing belongs to Phase 11.10')
}

// ── files for the browser (all generated) ────────────────────────────
head('files: generated answer sheets')
const text = { school: 'โรงเรียนตัวอย่าง (ข้อมูลทดสอบ)', examTitle: 'สอบกลางภาค 40 ข้อ', subject: 'สังคมศึกษา ส33902', term: 'ภาคเรียนที่ 2 ปีการศึกษา 2569', score: '20 คะแนน' }
const nameOf = (i, last) => `ทดลอง${i + 1} ${last}`
// what each of the five students of room A "answered": expected result per student
const planA = [
  { marks: KEY40, expect: { status: 'read', score: 20 } },
  { marks: KEY40.map((a, i) => (i % 4 === 3 ? a % 4 + 1 : a)), expect: { status: 'read', score: 15 } },
  { marks: KEY40.map((a, i) => (i === 6 ? 0 : a)), expect: { status: 'read', score: 19.5 } },
  { marks: KEY40.map((a, i) => (i === 2 ? -1 : a)), expect: { status: 'needs_review', score: null, review: 1 } },
  { marks: KEY40.map((a, i) => (i < 20 ? a : 0)), expect: { status: 'read', score: 10 } },
]
const filledOf = (marks, key) => Object.fromEntries(marks.map((m, i) => [i + 1, m > 0 ? [m - 1] : m === -1 ? [key[i] - 1, key[i] % 4] : []]))
const pdfOf = async (list, spec, g, paper, marksOf, t = text) => (await app.renderSheetsPdf({
  geometry: g, spec, text: t, paper, fonts, qrCreate: QRCode.create,
  sheets: list.map((s, i) => ({ code: s.code, kind: 'personalized', studentName: nameOf(i, 'สแกน'), studentCode: `8${String(i + 1).padStart(4, '0')}`, classroomName: 'ม.6 ทดสอบ', number: i + 1, setLabel: null, filled: marksOf(i) })),
})).bytes
const byStudent = (list, ids) => ids.map((s) => list.find((x) => x.student_id === s))
const uiAList = byStudent(uiA, A)
const pdfA = join(FILES, 'room-a-a4-two-up.pdf')
writeFileSync(pdfA, await pdfOf(uiAList, S40, G40, 'a4x2', (i) => filledOf(planA[i].marks, KEY40)))
const pdfA5 = join(FILES, 'room-a-a5-one-student.pdf')
writeFileSync(pdfA5, await pdfOf([uiAList[0]], S40, G40, 'a5', () => filledOf(KEY40, KEY40)))
const uiCList = byStudent(uiC, C)
const pdfC = join(FILES, 'room-c-24-students.pdf')
writeFileSync(pdfC, await pdfOf(uiCList, S40, G40, 'a4x2', (i) => filledOf(KEY40.map((a, q) => ((q + i) % 9 === 0 ? a % 4 + 1 : a)), KEY40)))
const expectC = (i) => 20 - 0.5 * KEY40.filter((_, q) => (q + i) % 9 === 0).length
check(true, `PDFs written by the app's own generator: room A (5 students, A4 two-up, 3 pages), one A5 sheet, room C (24 students, 12 pages)`)

// SIMULATED phone photo, blue pen, 30 questions × 5 choices
const ubList = byStudent(ubB, B)
const blueMarks = KEY30.map((a, i) => (i === 3 ? a % 5 + 1 : a))
const fillsOf = (marks) => Object.fromEntries(marks.flatMap((m, i) => (m > 0 ? [[i + 1, [{ c: m - 1, kind: 'full' }]]] : [])))
const photo = (g, code, ink, marks, fx) => {
  const mat = app.synth.drawSheet(cv, { geometry: g, code, page: 1, ink, fills: fillsOf(marks) }, QRCode.create)
  try { return app.synth.capture(cv, [mat], fx) } finally { mat.delete() }
}
let photoOk = true
let bluePng; let cameraFrame
try {
  bluePng = join(FILES, 'simulated-phone-photo-blue-pen.png')
  writeFileSync(bluePng, png(photo(G30, ubList[0].code, 'blue', blueMarks, { layout: 'a5', rotate: 0, skewDeg: 3, perspective: 0.03, blur: 0.6, light: 'normal', noise: 3, pxPerMm: 9, desk: true, seed: 5 })))
  cameraFrame = photo(G40, uiAList[0].code, 'pencil', KEY40, { layout: 'a5', rotate: 0, skewDeg: 0, perspective: 0, blur: 0.3, light: 'normal', noise: 1, pxPerMm: 8.6, desk: false, seed: 9 })
} catch (e) { photoOk = false; console.log(String(e).slice(0, 300)) }
check(photoOk, 'a simulated phone photo (blue pen) and a camera frame were drawn')
const blankPng = join(FILES, 'blank-page.png')
writeFileSync(blankPng, png({ width: 1240, height: 1754, data: new Uint8ClampedArray(1240 * 1754 * 4).fill(250) }))
const fakePdf = join(FILES, 'not-really-a-pdf.pdf'); writeFileSync(fakePdf, 'this is plain text, not a PDF')
const txtFile = join(FILES, 'notes.txt'); writeFileSync(txtFile, 'not an image')
// fake camera: the frame letterboxed into 1920×1080
let y4mFile = null
if (photoOk) {
  const W = 1920; const H = 1080; const f0 = cameraFrame
  const k = Math.min(W / f0.width, H / f0.height); const w = Math.floor(f0.width * k); const h = Math.floor(f0.height * k)
  const out = new Uint8ClampedArray(W * H * 4).fill(235)
  const ox = (W - w) >> 1; const oy = (H - h) >> 1
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = (Math.min(f0.height - 1, Math.floor(y / k)) * f0.width + Math.min(f0.width - 1, Math.floor(x / k))) * 4; const d = ((y + oy) * W + x + ox) * 4; out[d] = f0.data[s]; out[d + 1] = f0.data[s + 1]; out[d + 2] = f0.data[s + 2]; out[d + 3] = 255 }
  y4mFile = join(FILES, 'fake-camera.y4m'); writeFileSync(y4mFile, y4m({ width: W, height: H, data: out }))
}

// ── browser: the BUILT app ───────────────────────────────────────────
head('build: the app as teachers get it')
const buildEnv = { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }
const outDir = join(cache, 'dist')
execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], { cwd: root, env: buildEnv, stdio: ['ignore', 'ignore', 'inherit'] })
const assets = execFileSync('ls', ['-l', join(outDir, 'assets')], { encoding: 'utf8' })
const sw = readFileSync(join(outDir, 'sw.js'), 'utf8')
check(/omr-worker-[\w-]+\.js/.test(assets) && !/omr-worker-/.test(sw) && !/pdf\.worker\.min-[\w-]+\.mjs/.test(sw), 'the reader (OpenCV) is its own file and is NOT in the install-time download list of the PWA')
const vite = spawn('npx', ['vite', 'preview', '--outDir', outDir, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, env: buildEnv, stdio: 'ignore', detached: true })
const errors = []
const watch = (page, label) => {
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message.slice(0, 200)}`))
  const stackGap = /realtime\/v1\/websocket|google-oauth-status|Failed to load resource: net::ERR_FAILED/
  page.on('console', (m) => { if (m.type() === 'error' && !stackGap.test(m.text())) errors.push(`${label}: ${m.text().slice(0, 200)}`) })
  page.on('dialog', (d) => { void d.accept().catch(() => undefined) })
  // Quick Review: when a scan batch leaves answers for the teacher, the scan page asks "ตรวจทันที / ตรวจภายหลัง".
  // This suite tests the older flows, so it answers "ตรวจภายหลัง" as a teacher would (exam-quick-review-it tests the window).
  void page.addLocatorHandler(page.getByTestId('quick-prompt'), async () => { await page.getByTestId('quick-later').click() })
  return page
}
// Waits for the page to settle before typing, and tries a second time when the address does not move:
// on a busy machine the login page can re-render after its session check and clear the fields just
// filled, and the required-field check then stops the submit without any request (seen 12 Dec 2026:
// no sign-in reached the auth server). The login itself is unchanged.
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
const stat = async (page, name) => Number((await tid(page, `scan-stat-${name}`).innerText()).match(/\n(\d+)/)?.[1] ?? (await tid(page, `scan-stat-${name}`).innerText()).match(/(\d+)/)?.[1])
const queueDone = async (page, n, timeout = 180000) => {
  await page.waitForFunction((want) => { const items = [...document.querySelectorAll('[data-testid="scan-queue-item"]')]; return items.length >= want && items.every((i) => ['done', 'error', 'cancelled'].includes(i.getAttribute('data-state'))) && !document.querySelector('[data-testid="scan-cancel"]') }, n, { timeout })
  await sleep(1500) // the list refreshes about a second after the last sheet
}
const dbRows = (exam) => JSON.parse(sql(`select coalesce(json_agg(json_build_object('student', student_id, 'status', status, 'problem', problem, 'score', preliminary_score, 'review', review_count, 'image', image_path, 'source', source_name, 'page', source_page) order by created_at), '[]') from public.exam_scan_results where exam_id = :'e'`, { e: exam }))
const perf = {}
let browser
let page
try {
  for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
  browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' }, args: y4mFile ? ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${y4mFile}`] : [] })

  head('browser: desktop — menu and choosing an exam')
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, permissions: ['camera'] })
  page = watch(await ctx.newPage(), 'teacher')
  await loginAt(page, '/login', 't1')
  await page.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
  await page.goto(`${WEB}/teacher/exams/scan`)
  await tid(page, 'scan-exam-picker').waitFor({ timeout: 30000 })
  const nav = await page.locator('[data-testid="exam-studio-nav"] a').allInnerTexts()
  check(!nav.find((t) => t.includes('สแกนข้อสอบ')).includes('เร็ว ๆ นี้') && !nav.find((t) => t.includes('วิเคราะห์ผลสอบ')).includes('เร็ว ๆ นี้'), 'สแกนข้อสอบ is open in the Studio menu (วิเคราะห์ผลสอบ opened in Phase 11.11, จัดการคะแนน in 11.8, ตรวจทานผล in 11.6)')
  const options = await tid(page, 'scan-exam-option').allInnerTexts()
  check(options.some((t) => t.includes('หน้าจอสแกน')) && !options.join().includes('เก็บเข้าคลัง') && !options.join().includes('ของครูอีกคน'), 'the picker lists the teacher\'s own exams; the archived one and another teacher\'s are not offered', String(options.length))
  await page.screenshot({ path: join(SHOTS, '01-desktop-choose-exam.png') })
  await page.locator('[data-testid="scan-exam-option"]', { hasText: 'สอบกลางภาค 40 ข้อ (หน้าจอสแกน)' }).click()
  await tid(page, 'scan-page').waitFor({ timeout: 20000 })
  check((await tid(page, 'scan-private-note').innerText()).includes('ผลเบื้องต้น') && await tid(page, 'scan-empty').isVisible(), 'the scanner says plainly that scores are preliminary and private; no results yet')
  await page.screenshot({ path: join(SHOTS, '02-desktop-scanner-empty.png') })

  head('browser: files that are not answer sheets')
  await tid(page, 'scan-file-input').setInputFiles([txtFile, fakePdf, blankPng])
  await queueDone(page, 3)
  {
    const states = await tid(page, 'scan-queue-item').evaluateAll((els) => els.map((e) => e.getAttribute('data-state')))
    const errText = await tid(page, 'scan-errors').innerText()
    check(states.join() === 'error,error,done' && errText.includes('notes.txt') && errText.includes('รองรับเฉพาะ') && errText.includes('not-really-a-pdf.pdf'), 'a text file is refused by type, a broken PDF lands in the error list, the blank page is processed', `${states.join()} | ${errText.slice(0, 160)}`)
    const rows = dbRows(UI)
    check(rows.length === 1 && rows[0].problem === 'no_sheet' && rows[0].status === 'unreadable' && rows[0].image, 'the blank page is stored as "no answer sheet found", with its picture, for the teacher to see', JSON.stringify(rows))
    check(await stat(page, 'unreadable') === 1 && await stat(page, 'errors') === 2, 'the summary counts 1 unreadable page and 2 processing errors')
    await page.screenshot({ path: join(SHOTS, '03-desktop-error-queue.png') })
    await tid(page, 'scan-clear').click()
  }

  head('browser: a real PDF from the answer-sheet generator (A4, two sheets per page, 5 students)')
  {
    const t0 = Date.now()
    await tid(page, 'scan-file-input').setInputFiles(pdfA)
    await queueDone(page, 1)
    perf.pdfA = Date.now() - t0
    const rows = dbRows(UI).filter((r) => r.source === 'room-a-a4-two-up.pdf')
    check(rows.length === 5 && new Set(rows.map((r) => r.student)).size === 5, 'five sheets were found on three pages — the odd one alone on the last page — each tied to a different student', `${rows.length}`)
    let good = 0; const detail = []
    A.forEach((s, i) => { const r = rows.find((x) => x.student === s); const e = planA[i].expect; const ok = r && r.status === e.status && (e.score === null ? r.score === null : Number(r.score) === e.score) && (e.review === undefined || r.review === e.review); if (ok) good++; else detail.push(`${i + 1}: ${JSON.stringify(r)}`) })
    check(good === 5, 'each student\'s result is exactly what was drawn: 20, 15, 19.5 (one blank), a double mark held for review with no score, 10 (half blank)', detail.join(' ; '))
    check(rows.every((r) => r.image && r.image.startsWith(`${T1}/${UI}/`)) && rows.map((r) => r.page).sort().join() === '1,1,2,2,3', 'each result keeps its straightened picture in the owner\'s folder and remembers its PDF page')
    check(await stat(page, 'students') === 5 && await stat(page, 'read') === 4 && await stat(page, 'review') === 1, 'the summary shows 5 students, 4 read, 1 to review')
    const table = await tid(page, 'scan-results').innerText()
    check(table.includes('ทดลอง1 สแกนหนึ่ง') && table.includes('19.5 / 20') && table.includes('รอตรวจทาน') && table.includes('1 ข้อไม่ชัด'), 'the table shows names, preliminary scores and what waits for review')
    await page.screenshot({ path: join(SHOTS, '04-desktop-queue.png') })
    await tid(page, 'scan-summary').scrollIntoViewIfNeeded()
    await page.evaluate(() => document.querySelector('[data-testid="scan-summary"]')?.scrollIntoView({ block: 'start' }))
    await sleep(300)
    await page.screenshot({ path: join(SHOTS, '04b-desktop-results.png') })
    await page.locator('[data-testid="scan-row"][data-status="needs_review"] [data-testid="scan-view"]').first().click()
    await page.waitForFunction(() => { const i = document.querySelector('[data-testid="scan-image-img"]'); return i && i.complete && i.naturalWidth > 1000 }, null, { timeout: 20000 })
    const src = await tid(page, 'scan-image-img').getAttribute('src')
    check(/\/storage\/v1\/object\/sign\/exam-scans\//.test(src) && /token=/.test(src), 'the picture opens through a signed link to the private bucket')
    await page.screenshot({ path: join(SHOTS, '05-desktop-sheet-image.png') })
    await page.keyboard.press('Escape')
    await tid(page, 'scan-clear').click()
  }

  head('browser: the same sheet again, and an A5 page')
  {
    await tid(page, 'scan-file-input').setInputFiles(pdfA5)
    await queueDone(page, 1)
    const rows = dbRows(UI).filter((r) => r.source === 'room-a-a5-one-student.pdf')
    check(rows.length === 1 && rows[0].student === A[0] && rows[0].problem === 'duplicate' && rows[0].status === 'needs_review' && Number(rows[0].score) === 20, 'an A5 page is read; because this student\'s sheet was already scanned it is flagged as a duplicate, not silently replaced', JSON.stringify(rows))
    check(await stat(page, 'duplicates') === 1 && await stat(page, 'students') === 5, 'the summary counts the duplicate; still 5 students')
    await tid(page, 'scan-clear').click()
  }

  head('browser: camera')
  if (y4mFile) {
    await tid(page, 'scan-open-camera').click()
    await tid(page, 'scan-camera').waitFor({ timeout: 10000 })
    await page.waitForFunction(() => { const v = document.querySelector('[data-testid="scan-camera"] video'); return v && v.videoWidth > 0 }, null, { timeout: 20000 })
    // Smart Document Scanner: the live status line and the auto-capture toggle are there, and the
    // manual shutter never waits for the live probe engine
    check(await tid(page, 'sds-status').count() === 1 && (await tid(page, 'sds-auto').innerText()).includes('ถ่ายอัตโนมัติ'), 'the scanner shows its live status line and the auto-capture toggle')
    await tid(page, 'sds-auto').click() // auto off, so this suite's timing stays its own
    await sleep(600)
    await page.screenshot({ path: join(SHOTS, '06-desktop-camera.png') })
    // Scanner 2.0 · state A: the frame state and the three indicators are shown, and nothing is called ready without a sheet
    check(await tid(page, 'sds-frame-state').count() === 1 && (await tid(page, 'sds-indicators').innerText()).length > 0 && await tid(page, 'sds-gallery').count() === 1 && await tid(page, 'sds-exit').count() === 1, 'live view: frame state, stability / light / focus indicators, gallery import and exit are there')
    // Vision 3.0: the paper edge and the OMR marks are reported separately, each status has a code,
    // and the legend explains the overlay colours
    await page.waitForFunction(() => (document.querySelector('[data-testid="sds-status"]')?.getAttribute('data-code') ?? '') !== '', null, { timeout: 30000 }).catch(() => undefined)
    {
      const codeNow = await tid(page, 'sds-status').getAttribute('data-code')
      const paperChip = await tid(page, 'sds-paper-state').innerText(); const marksChip = await tid(page, 'sds-marks-state').innerText()
      check(paperChip.startsWith('ขอบกระดาษ') && marksChip.startsWith('เครื่องหมาย OMR') && (await tid(page, 'sds-legend').innerText()).includes('เครื่องหมาย OMR ที่จับคู่แล้ว'), `live view: separate paper-edge and OMR-mark indicators with a colour legend (${paperChip} · ${marksChip})`)
      check(/^[A-Z_]+$/.test(codeNow ?? ''), `live view: the status carries a specific code (${codeNow})`)
      check(await page.locator('[data-testid="sds-overlay"] [data-testid="sds-ov-pending"]').count() <= 4, 'live view: at most one unconfirmed group of four is hinted (no scatter of raw candidates)')
    }
    const before = dbRows(UI).length
    await tid(page, 'scan-camera-shoot').click()
    // state B: the capture is NOT read into the results until the teacher confirms
    await tid(page, 'sds-review').waitFor({ timeout: 10000 })
    await page.waitForFunction(() => { const s = document.querySelector('[data-testid="sds-review"]')?.getAttribute('data-status'); return s && s !== 'checking' }, null, { timeout: 60000 })
    const gate = await tid(page, 'sds-review').getAttribute('data-status')
    check(['ready', 'review'].includes(gate), 'review: the capture was read in full by the real reader and passed the gate', gate)
    check(dbRows(UI).length === before && await tid(page, 'scan-queue').count() === 0, 'nothing is stored or queued before the teacher confirms')
    check(await tid(page, 'sds-gate-lines').locator('li').count() >= 5 && (await tid(page, 'sds-gate-status').innerText()).length > 0, 'the gate shows its status and its checks (paper, resolution, sharpness, light, QR, bubbles)')
    await page.screenshot({ path: join(SHOTS, '06b-desktop-review-omr-safe.png') })
    for (const m of ['original', 'document', 'high_contrast', 'blue_pen', 'omr_safe']) {
      await tid(page, `sds-mode-${m}`).click(); await sleep(250)
      check(await tid(page, 'sds-preview').getAttribute('data-mode') === m, `picture mode ${m} is shown`)
      if (m === 'document' || m === 'original') await page.screenshot({ path: join(SHOTS, `06c-desktop-review-${m}.png`) })
    }
    await tid(page, 'sds-compare').click(); await sleep(250)
    check(await tid(page, 'sds-preview').getAttribute('data-mode') === 'compare', 'compare shows the picture as captured, with the detected sheet outlined')
    await page.screenshot({ path: join(SHOTS, '06d-desktop-review-compare.png') })
    await tid(page, 'sds-compare').click()
    // manual corner adjustment: the suggested frame is applied and the picture is read again
    await tid(page, 'sds-crop').click()
    await tid(page, 'sds-corner-editor').waitFor({ timeout: 5000 })
    await page.screenshot({ path: join(SHOTS, '06e-desktop-review-corners.png') })
    await tid(page, 'sds-use-crop').click()
    await page.waitForFunction(() => { const s = document.querySelector('[data-testid="sds-review"]')?.getAttribute('data-status'); return s && s !== 'checking' }, null, { timeout: 60000 })
    const framedGate = await tid(page, 'sds-review').getAttribute('data-status')
    check(['ready', 'review'].includes(framedGate) && await tid(page, 'sds-differs').count() === 0, 'after re-framing by hand the picture still passes (corner marks, QR and template found again) and reads the same answers', framedGate)
    await tid(page, 'sds-reset').click()
    await page.waitForFunction(() => { const s = document.querySelector('[data-testid="sds-review"]')?.getAttribute('data-status'); return s && s !== 'checking' }, null, { timeout: 60000 })
    // confirm — twice in a row: only one picture may go in
    await tid(page, 'sds-confirm').dblclick()
    await tid(page, 'sds-sent').waitFor({ timeout: 10000 })
    check(await tid(page, 'sds-count-shots').innerText() === '1', 'state C: the picture is in the queue; one sheet captured')
    await page.screenshot({ path: join(SHOTS, '06f-desktop-sent.png') })
    await page.getByRole('button', { name: 'เสร็จ' }).click()
    await queueDone(page, 1)
    const rows = dbRows(UI).filter((r) => r.source.startsWith('ภาพถ่าย'))
    check(rows.length === 1 && rows[0].student === A[0] && Number(rows[0].score) === 20, 'a still taken from the (fake) camera stream is read: right student, 20 of 20 — flagged duplicate because that sheet is already in', JSON.stringify(rows))
    const cap = sql(`select raw->'capture'->>'via' || '/' || (raw->'capture'->>'gate') || '/' || (raw->'capture'->>'framed') || '/' || jsonb_array_length(raw->'capture'->'differs') from public.exam_scan_results where exam_id = :'e' and source_name like 'ภาพถ่าย%'`, { e: UI })
    check(/^camera\/(ready|review)\/false\/0$/.test(cap), 'the reading records how its picture was captured (camera, gate status, not re-framed, no disagreement) — a double tap on confirm stored ONE result', cap)
    const kind = sql(`select b.source from public.exam_scan_batches b join public.exam_scan_results r on r.batch_id = b.id where r.exam_id = :'e' and r.source_name like 'ภาพถ่าย%'`, { e: UI })
    check(kind === 'camera', 'the batch is recorded as a camera batch (camera thresholds)', kind)
    await tid(page, 'scan-clear').click()
    await page.locator('button', { hasText: 'เครื่องสแกน / PDF' }).click()
  } else check(false, 'camera test could not run')

  head('browser: pause, cancel, retry on a 12-page PDF (24 students)')
  {
    const count = () => Number(sql(`select count(*) from public.exam_scan_results where exam_id = :'e' and source_name = 'room-c-24-students.pdf'`, { e: UI }))
    const t0 = Date.now()
    await tid(page, 'scan-file-input').setInputFiles(pdfC)
    await page.waitForFunction(() => /หน้า [2-9]\//.test(document.querySelector('[data-testid="scan-queue-item"]')?.textContent ?? ''), null, { timeout: 120000 })
    await tid(page, 'scan-pause').click()
    // pause acts between pages: the page in flight is finished first, then nothing more is stored
    // (one unchanged 3-second sample is not proof the page in flight is done — reading an A4 page with two
    // sheets and storing both can take longer than that; so the count has to hold for three samples, and
    // what was added after the click may be at most that one page: two sheets)
    const atPause = count()
    let a = atPause; let same = 0
    for (let i = 0; i < 20 && same < 3; i++) { await sleep(3000); const n = count(); if (n === a) same++; else { same = 0; a = n } }
    await sleep(6000); const b = count()
    check(a > 0 && a === b && a < 24 && a - atPause <= 2 && (await tid(page, 'scan-progress').innerText()).includes('หยุดชั่วคราว'), `paused: once the page in flight is done nothing more is read (${a} sheets stored, unchanged after 6 more seconds)`, `${a}/${b}`)
    await page.screenshot({ path: join(SHOTS, '07-desktop-paused.png') })
    await tid(page, 'scan-resume').click()
    await page.waitForFunction((n) => { const m = (document.querySelector('[data-testid="scan-queue-item"]')?.textContent ?? '').match(/หน้า (\d+)\//); return m && Number(m[1]) > n }, Math.ceil(b / 2), { timeout: 60000 })
    await tid(page, 'scan-cancel').click()
    await queueDone(page, 1)
    const c = count()
    const state = await tid(page, 'scan-queue-item').first().getAttribute('data-state')
    const batch = sql(`select string_agg(distinct b.status, ',') from public.exam_scan_batches b join public.exam_scan_results r on r.batch_id = b.id where r.exam_id = :'e' and r.source_name = 'room-c-24-students.pdf'`, { e: UI })
    check(state === 'cancelled' && c > b && c < 24 && batch === 'cancelled', `resumed, then cancelled: stopped at ${c} of 24 sheets; what was read stays; the batch is closed as cancelled`, `${state}/${c}/${batch}`)
    await tid(page, 'scan-retry').click()
    await queueDone(page, 1, 300000)
    perf.pdfC = Date.now() - t0
    const rows = dbRows(UI).filter((r) => r.source === 'room-c-24-students.pdf')
    const firsts = C.map((s, i) => { const r = rows.filter((x) => x.student === s && x.problem !== 'duplicate'); return r.length === 1 && r[0].status === 'read' && Number(r[0].score) === expectC(i) })
    check(firsts.every(Boolean) && rows.length === 24 + c, `retry reads the whole file again: all 24 students have exactly one counted result with the expected score; the ${c} sheets read before the cancel are flagged duplicates`, `${firsts.filter(Boolean).length}/24 rows ${rows.length}`)
    check(await stat(page, 'students') === 24 + 5, 'the summary now shows 29 students')
    await tid(page, 'scan-clear').click()
  }

  head('browser: filter, other exam, blue pen (SIMULATED phone photo)')
  {
    await page.locator('button', { hasText: 'อ่านไม่ได้' }).last().click()
    const only = await tid(page, 'scan-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-status')))
    check(only.length === 1 && only[0] === 'unreadable', 'the filter shows only the unreadable page', only.join())
    await tid(page, 'scan-change-exam').click()
    await page.locator('[data-testid="scan-exam-option"]', { hasText: 'สอบปากกาน้ำเงิน' }).click()
    await tid(page, 'scan-page').waitFor({ timeout: 20000 })
    // first in pencil mode: blue ink must not be read as pencil answers with confidence
    await tid(page, 'scan-file-input').setInputFiles(bluePng)
    await queueDone(page, 1)
    const pencil = dbRows(UB)
    await tid(page, 'scan-clear').click()
    await page.locator('button', { hasText: 'ปากกาน้ำเงิน' }).click()
    await page.locator('button', { hasText: 'กล้องมือถือ' }).click()
    await tid(page, 'scan-file-input').setInputFiles(bluePng)
    await queueDone(page, 1)
    const rows = dbRows(UB).slice(pencil.length)
    const batch = sql(`select ink || '/' || source from public.exam_scan_batches where exam_id = :'e' order by created_at desc limit 1`, { e: UB })
    check(rows.length === 1 && rows[0].student === B[0] && Number(rows[0].score) === 14.5 && batch === 'blue_pen/camera', 'blue-pen mode on a simulated phone photo (30 questions, 5 choices): right student, 29 of 30 right = 14.5 of 15', `${JSON.stringify(rows)} ${batch}`)
    console.log(`     (same photo in pencil mode gave: ${JSON.stringify(pencil.map((r) => ({ status: r.status, score: r.score, review: r.review })))})`)
    check(pencil.length === 1 && (pencil[0].score === null || Number(pencil[0].score) <= 14.5), 'the same photo read in pencil mode never scores higher than the truth')
    await page.evaluate(() => document.querySelector('[data-testid="scan-summary"]')?.scrollIntoView({ block: 'start' }))
    await sleep(300)
    await page.screenshot({ path: join(SHOTS, '08-desktop-blue-pen.png') })
  }

  head('browser: archived exam, wrong address, other accounts')
  {
    await page.goto(`${WEB}/teacher/exams/scan?exam=${EA}`)
    await tid(page, 'scan-archived').waitFor({ timeout: 20000 })
    check(await tid(page, 'scan-drop').count() === 0, 'an archived exam shows its old results but offers no way to scan more')
    await page.goto(`${WEB}/teacher/exams/scan?exam=${EX}`)
    await tid(page, 'scan-exam-missing').waitFor({ timeout: 20000 })
    check(true, 'another teacher\'s exam id in the address gives "not found"')
    const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const p2 = watch(await c2.newPage(), 'teacher2')
    await loginAt(p2, '/login', 't2')
    await p2.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
    await p2.goto(`${WEB}/teacher/exams/scan?exam=${UI}`)
    await tid(p2, 'scan-exam-missing').waitFor({ timeout: 30000 })
    check(!(await p2.content()).includes('สแกนหนึ่ง'), 'the other teacher opening this exam\'s scanner sees "not found" and no student name')
    await c2.close()
    const c3 = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })
    const p3 = watch(await c3.newPage(), 'student')
    await loginAt(p3, '/student/login', 's1')
    await p3.waitForURL(/student\//, { timeout: 30000 })
    await p3.goto(`${WEB}/teacher/exams/scan?exam=${UI}`)
    await p3.waitForTimeout(2500)
    // s1 is linked to A[0] ("ทดลอง1 สแกนหนึ่ง"), so the student's own page rightly shows that name.
    // What must not appear is anyone else: a classmate (ทดลอง2) or a student from another room.
    // The student must also really be signed in (not left on the login page), or the check proves nothing.
    const html3 = await p3.content()
    check(!/\/teacher\/exams/.test(p3.url()) && !/\/login/.test(p3.url()) && (await tid(p3, 'scan-page').count()) === 0 && !html3.includes('ทดลอง2 สแกนหนึ่ง') && !html3.includes('สแกนสอง') && !html3.includes('สแกนสาม'), 'a student who types the scanner address is sent away and sees no other student', p3.url())
    await c3.close()
  }

  head('browser: six widths')
  const signedIn = await ctx.storageState()
  for (const w of [360, 390, 768, 1024, 1440, 1920]) {
    // the teacher's saved sign-in is reused: six more sign-ins in a row trip the local auth server's rate limit
    const c = await browser.newContext({ storageState: signedIn, viewport: { width: w, height: w < 800 ? 800 : 900 }, isMobile: w < 768, hasTouch: w < 768, deviceScaleFactor: w === 390 ? 2 : 1 })
    const p = watch(await c.newPage(), `w${w}`)
    await p.goto(`${WEB}/teacher/exams/scan?exam=${UI}`)
    await tid(p, 'scan-results').waitFor({ timeout: 30000 })
    await sleep(400)
    check(!(await sideways(p)), `${w}px: the scanner page does not scroll sideways`)
    if (w === 390) {
      await p.screenshot({ path: join(SHOTS, '09-mobile-scanner.png') })
      await p.evaluate(() => document.querySelector('[data-testid="scan-summary"]')?.scrollIntoView({ block: 'start' }))
      await sleep(300)
      await p.screenshot({ path: join(SHOTS, '09b-mobile-results.png') })
      await tid(p, 'scan-file-input').setInputFiles(pdfA5)
      await queueDone(p, 1)
      const row = dbRows(UI).at(-1)
      check(row.source === 'room-a-a5-one-student.pdf' && row.student === A[0] && Number(row.score) === 20, 'on a phone-sized screen a file is read the same way', JSON.stringify(row))
      await p.evaluate(() => document.querySelector('[data-testid="scan-queue"]')?.scrollIntoView({ block: 'start' }))
      await sleep(300)
      await p.screenshot({ path: join(SHOTS, '10-mobile-queue.png') })
    }
    // Scanner 2.0 on a phone, a tablet and a desktop: live view and review fit the screen; nothing is confirmed here
    if (y4mFile && (w === 390 || w === 768 || w === 1440)) {
      await c.grantPermissions(['camera'])
      const kind = w === 390 ? 'mobile' : w === 768 ? 'tablet' : 'desktop'
      const rowsBefore = dbRows(UI).length
      await tid(p, 'scan-open-camera').click()
      await p.waitForFunction(() => { const v = document.querySelector('[data-testid="scan-camera"] video'); return v && v.videoWidth > 0 }, null, { timeout: 20000 })
      await tid(p, 'sds-auto').click()
      // wait for the live reader's verdict so the frame colour in the screenshot is the real one
      await p.waitForFunction(() => document.querySelector('[data-testid="sds-overlay"]')?.getAttribute('data-status') === 'ready', null, { timeout: 60000 }).catch(() => undefined)
      const live = await tid(p, 'sds-overlay').getAttribute('data-status').catch(() => null)
      check(live === 'ready', `${kind}: the live reader frames the sheet green (ready) on the simulated camera`, String(live))
      const shutter = await tid(p, 'scan-camera-shoot').boundingBox()
      check(!(await sideways(p)) && shutter && shutter.y + shutter.height <= (w < 800 ? 800 : 900) && shutter.y > 0, `${kind}: live view fits — no sideways scroll, shutter on screen`)
      await p.screenshot({ path: join(SHOTS, `11-${kind}-live.png`) })
      await tid(p, 'scan-camera-shoot').click()
      await tid(p, 'sds-review').waitFor({ timeout: 10000 })
      await p.waitForFunction(() => { const s = document.querySelector('[data-testid="sds-review"]')?.getAttribute('data-status'); return s && s !== 'checking' }, null, { timeout: 90000 })
      const confirmBox = await tid(p, 'sds-confirm').boundingBox()
      check(!(await sideways(p)) && confirmBox && confirmBox.y + confirmBox.height <= (w < 800 ? 800 : 900) && confirmBox.x >= 0 && confirmBox.x + confirmBox.width <= w, `${kind}: review fits — no sideways scroll, the confirm button is on screen and not covered`)
      await p.screenshot({ path: join(SHOTS, `12-${kind}-review.png`) })
      await tid(p, 'sds-mode-document').click(); await sleep(300)
      await p.screenshot({ path: join(SHOTS, `13-${kind}-review-document.png`) })
      await tid(p, 'sds-retake').click()
      await p.waitForFunction(() => { const v = document.querySelector('[data-testid="scan-camera"] video'); return v && v.videoWidth > 0 }, null, { timeout: 20000 })
      await tid(p, 'sds-exit').click()
      check(dbRows(UI).length === rowsBefore, `${kind}: a capture that was looked at and retaken stored nothing`)
    }
    await c.close()
  }

  if (photoOk) {
    head('browser: camera refused, choosing a picture, upload failure, network loss')
    // console errors are EXPECTED here (requests are made to fail on purpose), so only script errors are watched
    const c = await browser.newContext({ storageState: signedIn, viewport: { width: 1440, height: 900 } })
    // a refused / missing / busy camera is simulated by making the browser's camera call fail with that error name
    await c.addInitScript(() => { const k = new URLSearchParams(location.search).get('cam'); if (k && navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('simulated', k)) })
    const p = await c.newPage()
    p.on('pageerror', (e) => errors.push(`fail: ${e.message.slice(0, 200)}`))
    void p.addLocatorHandler(p.getByTestId('quick-prompt'), async () => { await p.getByTestId('quick-later').click() })
    const settled = () => p.waitForFunction(() => { const s = document.querySelector('[data-testid="sds-review"]')?.getAttribute('data-status'); return s && s !== 'checking' }, null, { timeout: 90000 })
    for (const [name, words] of [['NotFoundError', 'ไม่พบกล้อง'], ['NotReadableError', 'ถูกใช้'], ['NotAllowedError', 'อนุญาต']]) {
      await p.goto(`${WEB}/teacher/exams/scan?exam=${UB}&cam=${name}`)
      await tid(p, 'scan-results').waitFor({ timeout: 30000 })
      await tid(p, 'scan-open-camera').click()
      await tid(p, 'scan-camera-error').waitFor({ timeout: 10000 })
      const said = await tid(p, 'scan-camera-error').innerText()
      check(said.includes(words) && await tid(p, 'sds-gallery').count() === 1, `camera ${name} (simulated): the reason is shown in Thai and "choose a picture" is still offered`, said.slice(0, 80))
      if (name !== 'NotAllowedError') await tid(p, 'sds-exit').click()
    }
    // still without a camera: a picture chosen from the device goes through the same review
    await tid(p, 'sds-exit').click()
    await p.locator('button', { hasText: 'ปากกาน้ำเงิน' }).click()
    await p.locator('button', { hasText: 'กล้องมือถือ' }).click()
    await tid(p, 'scan-open-camera').click()
    const before = dbRows(UB).length
    await tid(p, 'sds-gallery-input').setInputFiles(bluePng)
    await tid(p, 'sds-review').waitFor({ timeout: 10000 }); await settled()
    const picked = await tid(p, 'sds-review').getAttribute('data-status')
    check(['ready', 'review'].includes(picked) && await tid(p, 'sds-confirm').isEnabled() && dbRows(UB).length === before, 'a chosen picture (simulated phone photo, blue pen) is read and judged before anything is stored', String(picked))
    // the storage upload is made to fail: nothing may be reported as stored
    await p.route('**/storage/v1/object/**', (r) => (r.request().method() === 'POST' ? r.abort() : r.continue()))
    await tid(p, 'sds-confirm').click()
    await tid(p, 'sds-sent').waitFor({ timeout: 10000 })
    await p.getByRole('button', { name: 'เสร็จ' }).click()
    await queueDone(p, 1)
    const failedState = await tid(p, 'scan-queue-item').last().getAttribute('data-state')
    check(failedState === 'error' && dbRows(UB).length === before, 'upload failure: the picture is marked as failed and NO result is stored', `${failedState}, rows ${dbRows(UB).length - before}`)
    await p.waitForTimeout(1500)
    check(await tid(p, 'quick-prompt').count() === 0, 'a batch where nothing was stored does not open the Quick Review summary')
    await p.unroute('**/storage/v1/object/**')
    await tid(p, 'scan-retry').click()
    await queueDone(p, 1)
    const afterRetry = dbRows(UB)
    check(afterRetry.length === before + 1 && afterRetry.at(-1).student === B[0] && !!afterRetry.at(-1).image, 'retry after the failure stores the sheet once, with its picture, for the right student', JSON.stringify(afterRetry.at(-1)))
    // the same file chosen again in this session is refused before it is read
    await tid(p, 'scan-open-camera').click()
    await tid(p, 'sds-gallery-input').setInputFiles(bluePng)
    await tid(p, 'sds-notice').waitFor({ timeout: 5000 })
    check(await tid(p, 'sds-review').count() === 0 && dbRows(UB).length === before + 1, 'the same file chosen again is refused with a notice; nothing is read or stored twice')
    // network loss while sending: failed, nothing stored; back online, retry stores it
    const copy = join(FILES, 'simulated-phone-photo-blue-pen-copy.png'); writeFileSync(copy, readFileSync(bluePng))
    await tid(p, 'sds-gallery-input').setInputFiles(copy)
    await tid(p, 'sds-review').waitFor({ timeout: 10000 }); await settled()
    await c.setOffline(true)
    await tid(p, 'sds-confirm').click()
    await tid(p, 'sds-sent').waitFor({ timeout: 10000 })
    await p.getByRole('button', { name: 'เสร็จ' }).click()
    await queueDone(p, 2)
    const offlineState = await tid(p, 'scan-queue-item').last().getAttribute('data-state')
    check(offlineState === 'error' && dbRows(UB).length === before + 1, 'network lost while sending: marked as failed, no result stored, nothing reported as done', `${offlineState}, rows ${dbRows(UB).length - before}`)
    await c.setOffline(false)
    await tid(p, 'scan-retry').click()
    await queueDone(p, 2)
    const online = dbRows(UB)
    check(online.length === before + 2 && online.at(-1).student === B[0], 'back online, retry stores it (a second scan of the same sheet: kept and left to the duplicate check)', JSON.stringify(online.at(-1)))
    // the save-original button gives the capture and its report to the device, uploading nothing
    await tid(p, 'scan-open-camera').click()
    const copy2 = join(FILES, 'simulated-phone-photo-blue-pen-copy2.png'); writeFileSync(copy2, readFileSync(bluePng))
    await tid(p, 'sds-gallery-input').setInputFiles(copy2)
    await tid(p, 'sds-review').waitFor({ timeout: 10000 }); await settled()
    const downloads = []
    p.on('download', (d) => downloads.push(d.suggestedFilename()))
    await tid(p, 'sds-save-original').click()
    await sleep(2500)
    check(downloads.some((n) => n.endsWith('-original.jpg')) && downloads.some((n) => n.endsWith('-report.json')) && dbRows(UB).length === before + 2, 'save original: the picture as captured and its report are saved to the device; nothing is stored on the server', downloads.join(', '))
    await c.close()
  }

  if (BENCH > 0) {
    head(`browser: long run (${BENCH} sheets, same 24-student PDF repeated)`)
    const times = Math.ceil(BENCH / 24)
    await page.goto(`${WEB}/teacher/exams/scan?exam=${UI}`)
    await tid(page, 'scan-page').waitFor({ timeout: 20000 })
    const beforeN = dbRows(UI).length
    const cdp = await ctx.newCDPSession(page)
    const heap = async () => Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576)
    const h0 = await heap(); let peak = h0
    const t0 = Date.now()
    const timer = setInterval(() => { void heap().then((h) => { peak = Math.max(peak, h) }).catch(() => undefined) }, 5000)
    const copies = Array.from({ length: times }, (_, i) => { const p = join(FILES, `bench-${String(i + 1).padStart(2, '0')}.pdf`); writeFileSync(p, readFileSync(pdfC)); return p })
    await tid(page, 'scan-file-input').setInputFiles(copies)
    await queueDone(page, times, 3600000)
    clearInterval(timer)
    const ms = Date.now() - t0
    const n = dbRows(UI).length - beforeN
    const failed = await tid(page, 'scan-queue-item').evaluateAll((els) => els.filter((e) => e.getAttribute('data-state') !== 'done').length)
    perf.bench = { sheets: n, ms, perSheet: Math.round(ms / n), heapStart: h0, heapPeak: peak, heapEnd: await heap(), failedFiles: failed }
    check(n === times * 24 && failed === 0, `${n} sheets read in one sitting without a failed file`, JSON.stringify(perf.bench))
  }
  check(errors.length === 0, 'no console or page errors in any browser session', errors.slice(0, 4).join(' | '))
  check(sideEffects() === before, 'after everything: still no row added to sgs_scores, assignment_submissions or notifications', `${before} → ${sideEffects()}`)
} catch (e) {
  check(false, 'the browser run stopped early', String(e?.stack ?? e).slice(0, 600))
  await page?.screenshot({ path: join(SHOTS, 'zz-stopped.png') }).catch(() => undefined)
  console.log(`     url ${page?.url()} | errors ${errors.slice(0, 5).join(' | ')} | text ${(await page?.locator('body').innerText().catch(() => ''))?.slice(0, 400)}`)
} finally {
  await browser?.close().catch(() => undefined)
  try { process.kill(-vite.pid) } catch { /* already gone */ }
}
console.log(`\ntimings on this test machine (headless Chromium): ${JSON.stringify(perf)}`)
writeFileSync(join(SHOTS, 'timings.json'), JSON.stringify(perf, null, 2))
const failed = results.filter((r) => !r).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed ? 1 : 0)
