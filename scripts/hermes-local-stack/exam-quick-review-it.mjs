#!/usr/bin/env node
// Smart Exam Studio — Quick Review Queue (inline review of uncertain OMR answers). DEV ONLY, invented data only.
//
//   STACK_STORAGE=1 bash scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/exam-quick-review-it.mjs [screenshot-dir]
//
// Batch of 30: thirty generated sheet pictures are scanned in the browser (the real reader, in its
// worker); when the batch is finished the summary opens by itself and the teacher reviews ONLY the
// uncertain answers, one question at a time, without leaving the scan page — including a save that
// fails, a lost connection, a double click, undo, skip, a blank chosen on purpose, keyboard use and a
// correction made in another tab. Batch of 100: one hundred sheets read by the same reader in node and
// stored through the same server function, then reviewed by keyboard; tablet and phone layouts.
// Every check on the database: the machine's reading never changes, AUTO_READ sheets are untouched,
// every correction is logged (who, when, why, old and new value, score before and after), the score
// is the server's, nothing is confirmed, synced to the gradebook, published or notified.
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
// long image work in this process can outlast a kept-alive connection to the local API: a request that
// fails before any answer arrives (connection closed) is sent again; an answer, even an error, is never retried
const plainFetch = globalThis.fetch
globalThis.fetch = async (...a) => { for (let i = 0; ; i++) { try { return await plainFetch(...a) } catch (e) { if (i >= 3) throw e; await new Promise((r) => setTimeout(r, 300 * (i + 1))) } } }

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/exam-quick-review-shots`
const FILES = join(SHOTS, 'files')
mkdirSync(FILES, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54979
const WEB = `http://127.0.0.1:${PORT}`
const sql = (statement, vars = {}) => {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it']
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  return execFileSync('psql', args, { input: `${statement};\n`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).trim()
}
const results = []
const check = (ok, label, detail = '') => {
  results.push(Boolean(ok))
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok || !detail ? '' : `  → ${detail}`}`)
}
const head = (t) => console.log(`\n── ${t}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const id = () => randomUUID()

// the app's own geometry, key model, reader and simulated-sheet maker, bundled for node
const root = new URL('../../', import.meta.url).pathname
const cache = join(root, 'node_modules/.cache/quick-review-it')
mkdirSync(cache, { recursive: true })
const entry = join(cache, 'entry.ts')
const src = (p) => `${root}src/features/exam-studio/${p}`
writeFileSync(entry, [
  ...['geometry', 'spec'].map((m) => `export * from '${src(`omr/${m}.ts`)}'`),
  `export * as synth from '${src('scan/synth.ts')}'`, `export * as engine from '${src('scan/engine.ts')}'`,
  `export * as profiles from '${src('scan/profiles.ts')}'`, `export { nodeCv } from '${src('scan/node-cv.ts')}'`,
  `export * as quick from '${src('review/quick-model.ts')}'`,
].join('\n'))
const bundle = join(cache, 'scan.mjs')
{
  const { rolldown } = requireApp('rolldown')
  const built = await rolldown({ input: entry, external: ['qrcode', 'jsqr', '@techstark/opencv-js', 'node:module'], platform: 'node', logLevel: 'silent', resolve: { alias: { '@': `${root}src` } } })
  await built.write({ file: bundle, format: 'esm', inlineDynamicImports: true })
}
const app = await import(pathToFileURL(bundle).href)
const { cv } = await app.nodeCv()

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

// ── fixtures (invented) ──────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const mkUser = async (email, meta) => (await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })).data.user.id
const email = (k) => `quick.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ ตรวจทานด่วน' })
const f = { r30: id(), r100: id(), soc: id() }
const S30 = Array.from({ length: 28 }, id)
const S100 = Array.from({ length: 100 }, id)
const student = (s, i, room, code, last) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '${code}${String(i + 1).padStart(3, '0')}', ${i + 1}, 'ทดลอง${i + 1}', '${last}'); insert into public.classroom_students (classroom_id, student_id) values (:'${room}', '${s}');`
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'r30', :'t1', 'ม.3/1 ทดสอบตรวจทานด่วน', 'ม.3', '1', '2569', '2'), (:'r100', :'t1', 'ม.3 รวม ทดสอบตรวจทานด่วน', 'ม.3', '9', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values (:'soc', :'t1', 'วิทยาศาสตร์ทดสอบตรวจทานด่วน', 'ว23101', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'soc', :'r30'), (:'soc', :'r100');
  ${S30.map((s, i) => student(s, i, 'r30', '61', 'ตรวจด่วนสามสิบ')).join('\n')}
  ${S100.map((s, i) => student(s, i, 'r100', '62', 'ตรวจด่วนร้อย')).join('\n')}
  set session_replication_role = origin`, { ...f, t1: T1 })
const t1c = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
{ const r = await t1c.auth.signInWithPassword({ email: email('t1'), password }); if (r.error) throw new Error(r.error.message) }
const t1 = t1c
const sideEffects = () => sql(`select (select count(*) from public.sgs_scores) || '/' || (select count(*) from public.assignment_submissions) || '/' || (select count(*) from public.notifications) || '/' || (select count(*) from public.exam_score_publications) || '/' || (select count(*) from public.exam_gradebook_batches)`)
const before = sideEffects()
const objective = (title, room) => ({
  subject_id: f.soc, title, exam_type: 'quiz', format: 'objective', academic_year: '2569', semester: '2', exam_date: '2026-12-20', max_score: 20, set_labels: [], note: '',
  sections: [{ kind: 'objective', question_count: 20, max_score: 20, choice_count: 4, choice_style: 'thai' }], classrooms: [{ classroom_id: room, sgs_column_id: null }],
})
const mkExam = async (body) => { const r = await t1.rpc('save_exam_session', { p_exam: body }); if (r.error) throw new Error(`exam: ${r.error.message}`); return r.data }
const E30 = await mkExam(objective('สอบย่อยบทที่ 3 (ทดสอบตรวจทานด่วน 30 แผ่น)', f.r30))
const E100 = await mkExam(objective('สอบย่อยบทที่ 4 (ทดสอบตรวจทานด่วน 100 แผ่น)', f.r100))
const KEY = Array.from({ length: 20 }, (_, i) => [1, 2, 3, 4][(i * 3) % 4])
const draft = { schema: 'classn-key/1', answers: KEY, score_mode: 'equal', scores: null, cancelled: [], cancel_policy: null, blank_rule: 'zero' }
const keyVersion = {}
for (const e of [E30, E100]) {
  const s = await t1.rpc('save_exam_answer_key_draft', { p_exam_id: e, p_set_label: '', p_draft: draft, p_base_updated_at: null }); if (s.error) throw new Error(s.error.message)
  const p = await t1.rpc('publish_exam_answer_key', { p_exam_id: e, p_set_label: '', p_cancel_policy: null, p_acknowledge_changes: false, p_note: null }); if (p.error) throw new Error(p.error.message)
  keyVersion[e] = p.data.version_id
}
const spec = app.defaultSpec({ questionCount: 20, choiceCount: 4, choiceStyle: 'thai', setLabels: [] })
const G = app.buildGeometry({ questionCount: 20, choiceCount: 4, choiceStyle: 'thai', setLabels: [], columns: spec.columns })
const tv = await t1.rpc('save_exam_sheet_template', { p_template_id: null, p_name: 'ตรวจทานด่วน 20 ข้อ', p_spec: spec, p_geometry: app.serializeGeometry(G) })
if (tv.error) throw new Error(tv.error.message)
const issue = async (exam, room, ids) => {
  const r = await t1.rpc('issue_exam_sheets', { p_exam_id: exam, p_version_id: tv.data.version_id, p_kind: 'personalized', p_classroom_ids: [room], p_student_ids: null, p_set_mode: 'none', p_reissue: false })
  if (r.error) throw new Error(`issue: ${r.error.message}`)
  return ids.map((s) => r.data.find((x) => x.student_id === s))
}
const sheets30 = await issue(E30, f.r30, S30)
const sheets100 = await issue(E100, f.r100, S100)

// what each student marked: the key, with a few deterministic wrong answers; `odd` holds the marks the reader should be unsure about
const answersFor = (i) => KEY.map((a, q) => ((q * 7 + i * 3) % 11 === 0 ? (a % 4) + 1 : a))
const fillsOf = (marks, odd = {}) => Object.fromEntries(marks.map((m, q) => [q + 1, odd[q + 1] ?? [{ c: m - 1, kind: 'full' }]]))
const twoMarks = (q, i) => { const a = answersFor(i)[q - 1]; return [{ c: a - 1, kind: 'full' }, { c: a % 4, kind: 'full' }] }
const half = (q, i) => [{ c: answersFor(i)[q - 1] - 1, kind: 'half' }]
const picture = (code, fills, seed, coverQr = false) => {
  const mat = app.synth.drawSheet(cv, { geometry: G, code, page: 1, ink: 'pencil', fills }, QRCode.create)
  try {
    if (coverQr) { const q = app.qrQuietRect(G); const S = mat.cols / G.sheet.width; cv.rectangle(mat, new cv.Point(Math.round(q.x * S), Math.round(q.y * S)), new cv.Point(Math.round((q.x + q.w) * S), Math.round((q.y + q.h) * S)), new cv.Scalar(255, 255, 255, 255), -1) }
    return app.synth.capture(cv, [mat], { layout: 'a5', rotate: 0, skewDeg: (seed % 3) - 1, perspective: 0, blur: 0.3, light: 'normal', noise: 0, pxPerMm: 8.6, desk: false, seed })
  } finally { mat.delete() }
}
const blankPage = () => ({ width: 1240, height: 1754, data: new Uint8ClampedArray(1240 * 1754 * 4).fill(250) })
const PROFILE = app.profiles.profileFor('pencil', 'scanner')
const lookupOf = (list) => { const codes = new Set(list.map((s) => s.code)); return (code) => (codes.has(code) ? G : null) }
const uncertainOf = (sheet) => sheet.questions.filter((q) => typeof app.engine.markOf(q) !== 'number' || app.engine.markOf(q) < 0).map((q) => q.q)

// ── batch of 30 (the files the teacher will scan in the browser) ─────
head('batch 30: thirty generated pictures (5 sheets with marks the reader should not decide alone)')
const ODD30 = { 0: { 3: twoMarks(3, 0) }, 1: { 5: half(5, 1) }, 2: { 18: half(18, 2), 19: half(19, 2), 20: half(20, 2) }, 3: { 7: twoMarks(7, 3), 11: half(11, 3) }, 4: { 15: half(15, 4) } }
// order of the files in the scan: uncertain sheets are spread through the batch
const ORDER30 = [5, 6, 0, 7, 8, 9, 10, 1, 11, 12, 13, 14, 2, 15, 16, 17, 18, 3, 19, 20, 21, 22, 23, 24, 25, 4, 26]
const files30 = []
const expect30 = {}
{
  const lookup = lookupOf(sheets30)
  let n = 0
  const write = (name, img) => { const p = join(FILES, `${String(++n).padStart(2, '0')}-${name}.png`); writeFileSync(p, png(img)); files30.push(p); return img }
  for (const i of ORDER30) {
    const img = write(`student-${i + 1}`, picture(sheets30[i].code, fillsOf(answersFor(i), ODD30[i] ?? {}), 11 + i))
    if (ODD30[i]) { const read = app.engine.readPage(cv, img, lookup, PROFILE); expect30[i] = uncertainOf(read.sheets[0]) }
    if (n === 10) write('student-11-again', picture(sheets30[10].code, fillsOf(answersFor(10)), 99))
    if (n === 20) write('qr-covered', picture(sheets30[27].code, fillsOf(answersFor(27)), 77, true))
  }
  write('blank-page', blankPage())
  const want = Object.fromEntries(Object.entries(ODD30).map(([i, o]) => [i, Object.keys(o).map(Number)]))
  check(files30.length === 30, 'thirty files: 27 students, one of them scanned twice, one with the QR covered, one blank page', String(files30.length))
  check(JSON.stringify(expect30) === JSON.stringify(want), 'the reader (in node) is unsure of exactly the marks drawn to be unclear: two marks or a half-filled bubble', `${JSON.stringify(expect30)} vs ${JSON.stringify(want)}`)
}

// ── batch of 100 (read in node, stored through the same server function as the browser) ──
head('batch 100: one hundred sheets read by the same reader, stored through save_exam_scan_result')
const ODD100 = {}
for (let i = 0; i < 12; i++) {
  const qs = [[2], [4, 9], [13], [6, 16, 17], [8], [1, 20], [10], [12, 14], [19], [3], [5, 11, 15], [18]][i]
  ODD100[i] = Object.fromEntries(qs.map((q, k) => [q, (i + k) % 2 ? half(q, i) : twoMarks(q, i)]))
}
const MACHINE = `md5(concat_ws('|', raw::text, answers::text, status, problem, preliminary_score, score_detail::text, sheet_id, sheet_code, sheet_page, student_id, classroom_id, set_label, read_set_label, template_version_id, key_version_id, review_count, source_name, source_page, image_path, created_by, created_at, batch_id, exam_id))`
const rowsOf = (exam) => JSON.parse(sql(`select coalesce(json_agg(row_to_json(x) order by x.created_at, x.id), '[]') from (select id, student_id as student, status, problem, issues, open_count as open, review_state as state, reviewed_score as score, corrected, image_path as image, raw->'geometry'->>'verdict' as verdict, key_version_id as key, answers, created_at, ${MACHINE} as machine from public.exam_scan_results where exam_id = :'e') x`, { e: exam }))
const logOf = (exam) => JSON.parse(sql(`select coalesce(json_agg(row_to_json(l) order by l.id), '[]') from public.exam_scan_review_log l where l.exam_id = :'e'`, { e: exam }))
let B100
const t100 = { read: 0, save: 0 }
{
  const round3 = (n) => Math.round(n * 1000) / 1000
  const MARK = { blank: 0, multiple: -1, unclear: -2 }
  const payloadOf = (sheet, name) => ({
    source_name: name, source_page: 1, code: sheet.code, page: sheet.page, read_set: null, problem: sheet.problem ?? (sheet.quality.warnings.length ? 'quality' : null),
    raw: { schema: 'classn-scan/1', profile: PROFILE.id, ms: 0, quality: sheet.quality, corners: sheet.corners.map((p) => [Math.round(p.x), Math.round(p.y)]), set: sheet.set,
      geometry: sheet.geometry ? { ...sheet.geometry, offsets: sheet.geometry.offsets.map((o) => [o.q, o.c, o.dx, o.dy]) } : null,
      questions: sheet.questions.map((q) => ({ q: q.q, fill: q.bubbles.map((b) => round3(b.fill)), dark: q.bubbles.map((b) => round3(b.dark)), spread: q.bubbles.map((b) => b.spread), cls: q.cls, detected: q.detected, conf: q.conf, level: q.level, region: [q.region.x, q.region.y, q.region.w, q.region.h], ...(q.geo ? { geo: q.geo } : {}) })) },
    answers: Object.fromEntries(sheet.questions.map((q) => { const m = app.engine.markOf(q); return [String(q.q), typeof m === 'number' ? m : MARK[m]] })),
  })
  const b = await t1.rpc('start_exam_scan_batch', { p_exam_id: E100, p_ink: 'pencil', p_source: 'scanner', p_profile: PROFILE, p_engine: 'classn-omr-reader/1' })
  if (b.error) throw new Error(b.error.message)
  B100 = b.data
  const lookup = lookupOf(sheets100)
  const store = async (name, img, over = {}) => {
    let t = Date.now()
    const read = app.engine.readPage(cv, img, lookup, PROFILE); t100.read += Date.now() - t
    const sheet = read.sheets[0]
    const path = `${T1}/${E100}/${B100}/${name}.png`
    t = Date.now()
    const up = await t1.storage.from('exam-scans').upload(path, png(sheet ? sheet.image : img), { contentType: 'image/png' })
    if (up.error) throw new Error(`upload: ${up.error.message}`)
    const payload = sheet ? { ...payloadOf(sheet, `${name}.png`), image_path: path } : { source_name: `${name}.png`, source_page: 1, image_path: path, code: null, page: null, read_set: null, problem: 'no_sheet', raw: { schema: 'classn-scan/1', no_sheet_stage: read.noSheet }, answers: {} }
    const s = await t1.rpc('save_exam_scan_result', { p_batch_id: B100, p_result: { ...payload, ...over(payload) } })
    t100.save += Date.now() - t
    if (s.error) throw new Error(`save ${name}: ${s.error.message}`)
    return { id: s.data.id, sheet }
  }
  const over0 = () => ({})
  const expect = {}
  for (let i = 0; i < 96; i++) {
    const got = await store(`room-sheet-${i + 1}`, picture(sheets100[i].code, fillsOf(answersFor(i), ODD100[i] ?? {}), 200 + i), over0)
    if (ODD100[i]) expect[i] = uncertainOf(got.sheet)
    if (i === 40) await store('room-sheet-21-again', picture(sheets100[20].code, fillsOf(answersFor(20)), 640), over0)
  }
  await store('qr-covered', picture(sheets100[96].code, fillsOf(answersFor(96)), 696, true), over0)
  // the sheet the geometry check sent back to be photographed again (stored as the reader stores a 'frame' problem)
  await store('bent-sheet', picture(sheets100[97].code, fillsOf(answersFor(97)), 697), (p) => ({ problem: 'frame', raw: { ...p.raw, geometry: { ...(p.raw.geometry ?? {}), verdict: 'retake' } } }))
  await store('blank-page', blankPage(), over0)
  const fin = await t1.rpc('finish_exam_scan_batch', { p_batch_id: B100, p_cancelled: false })
  check(!fin.error, 'the batch of 100 is finished like a browser batch', fin.error?.message)
  const want = Object.fromEntries(Object.entries(ODD100).map(([i, o]) => [i, Object.keys(o).map(Number)]))
  check(JSON.stringify(expect) === JSON.stringify(want), 'the reader is unsure of exactly the 19 marks drawn to be unclear on 12 sheets (1 to 3 per sheet)', `${JSON.stringify(expect)}`)
  console.log(`     (reading ${(t100.read / 100).toFixed(0)} ms per page in node, upload + save ${(t100.save / 100).toFixed(0)} ms per result)`)
}
{
  const rows = rowsOf(E100)
  const c = app.quick.countsOf(rows.map((r) => ({ id: r.id, status: r.status, problem: r.problem, issues: r.issues, openCount: r.open, reviewState: r.state, geometryVerdict: r.verdict, createdAt: r.created_at, sourceName: '', page: 1 })))
  check(rows.length === 100 && c.answer_uncertain === 12 && c.questions === 19 && c.auto_read === 83 && c.duplicate_scan === 2 && c.qr_unresolved === 1 && c.geometry_failed === 1 && c.unreadable === 1,
    'batch 100 classified: 83 read automatically, 12 with uncertain answers (19 questions), 2 duplicates, 1 QR not read, 1 to photograph again, 1 unreadable', JSON.stringify(c))
}
const machine100 = Object.fromEntries(rowsOf(E100).map((r) => [r.id, r.machine]))

// ── browser ──────────────────────────────────────────────────────────
head('build: the app as teachers get it')
const buildEnv = { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }
const outDir = join(cache, 'dist')
execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], { cwd: root, env: buildEnv, stdio: ['ignore', 'ignore', 'inherit'] })
check(true, 'the app builds')
const vite = spawn('npx', ['vite', 'preview', '--outDir', outDir, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, env: buildEnv, stdio: 'ignore', detached: true })
const errors = []
const watch = (page, label) => {
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message.slice(0, 200)}`))
  // the last two are the failures this suite injects on purpose (a 500 from the server, then the connection dropped)
  const expected = /realtime\/v1\/websocket|google-oauth-status|Failed to load resource|ERR_INTERNET_DISCONNECTED|net::ERR_FAILED|จำลองเซิร์ฟเวอร์ขัดข้อง|TypeError: Failed to fetch/
  page.on('console', (m) => { if (m.type() === 'error' && !expected.test(m.text())) errors.push(`${label}: ${m.text().slice(0, 200)}`) })
  return page
}
const loginAt = async (page, path) => {
  await page.goto(`${WEB}${path}`)
  await page.waitForLoadState('networkidle').catch(() => undefined)
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.locator('input[type="email"]').fill(email('t1'))
    await page.locator('input[type="password"]').fill(password)
    await page.locator('form button[type="submit"]').click()
    if (await page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 20000 }).then(() => true, () => false)) return
    await sleep(5000)
  }
}
const tid = (page, t) => page.getByTestId(t)
const num = async (page, t) => Number((await tid(page, t).innerText()).trim())
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
const shot = async (page, name) => { await sleep(250); await page.screenshot({ path: join(SHOTS, name) }) }
const where = async (page) => ({ sheet: await num(page, 'quick-sheet-pos'), q: Number((await tid(page, 'quick-question').innerText()).replace(/\D+/g, '')) })
const waitQuestion = async (page, sheet, q, ms = 20000) => {
  const end = Date.now() + ms
  for (;;) {
    const w = await where(page).catch(() => null)
    if (w && w.sheet === sheet && w.q === q && await tid(page, 'quick-choice').first().isVisible().catch(() => false)) return
    if (Date.now() > end) throw new Error(`timed out waiting for sheet ${sheet} question ${q}; at ${JSON.stringify(w)}`)
    await sleep(150)
  }
}
const choiceState = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="quick-choice"], [data-testid="quick-choice-blank"]')].map((b) => b.getAttribute('aria-checked')).join(','))

let browser
try {
  for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
  browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  const page = watch(await ctx.newPage(), 'teacher')
  await loginAt(page, '/login')
  await page.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
  const signedIn = await ctx.storageState()

  head('browser, batch 30: scan, and the summary opens only when the batch is finished')
  await page.goto(`${WEB}/teacher/exams/scan?exam=${E30}`)
  await tid(page, 'scan-page').waitFor({ timeout: 30000 })
  check(await tid(page, 'quick-pending').count() === 0, 'before any scan there is nothing waiting for review on the page')
  await tid(page, 'scan-file-input').setInputFiles(files30)
  let promptDuring = -1
  const t0 = Date.now()
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="scan-queue-item"][data-state="done"]').length >= 5, null, { timeout: 240000 })
  promptDuring = await tid(page, 'quick-prompt').count()
  check(promptDuring === 0, 'while the batch is still being read, the review window does NOT interrupt the teacher', String(promptDuring))
  await tid(page, 'quick-prompt').waitFor({ timeout: 400000 })
  const scanMs = Date.now() - t0
  check(true, `the batch of 30 was read in the browser in ${(scanMs / 1000).toFixed(0)} s, then the summary opened by itself`)
  const rows30 = rowsOf(E30)
  const machine30 = Object.fromEntries(rows30.map((r) => [r.id, r.machine]))
  const uncertain30 = rows30.filter((r) => r.issues.length === 1 && r.issues[0] === 'answers' && r.open > 0)
  check(rows30.length === 30 && uncertain30.length === 5 && uncertain30.reduce((a, r) => a + r.open, 0) === 8, '30 results stored; 5 sheets hold 8 uncertain answers', `${rows30.length} / ${uncertain30.length}`)
  const p = {}
  await tid(page, 'quick-prompt-total-value').waitFor({ timeout: 15000 })
  for (const k of ['total', 'auto', 'uncertain', 'retake', 'qr', 'duplicate', 'unreadable', 'other']) p[k] = await tid(page, `quick-prompt-${k}-value`).count() ? await num(page, `quick-prompt-${k}-value`) : 0
  check(p.total === 30 && p.auto === 21 && p.uncertain === 5 && p.qr === 1 && p.duplicate === 2 && p.unreadable === 1 && p.retake === 0 && p.other === 0, 'the summary: 30 sheets — 21 read automatically, 5 to review, 2 duplicates, 1 QR not read, 1 unreadable', JSON.stringify(p))
  await shot(page, '01-desktop-batch-done-prompt.png')

  head('browser, batch 30: the review window — one uncertain answer at a time')
  await tid(page, 'quick-start').click()
  await tid(page, 'quick-overlay').waitFor({ timeout: 15000 })
  const url0 = page.url()
  await waitQuestion(page, 1, 3)
  // another tab corrects sheet 5's question while this window is open (sheet 5 is not loaded yet)
  const u = Object.fromEntries(uncertain30.map((r, k) => [k, r]))
  const other = await t1.rpc('correct_exam_scan_answers', { p_result_id: u[4].id, p_changes: { 15: answersFor(4)[14] }, p_reason: 'ตรวจจากอีกแท็บหนึ่ง' })
  check(!other.error, 'meanwhile, another tab of the same teacher decides sheet 5, question 15', other.error?.message)
  check(page.url() === url0 && await tid(page, 'scan-page').count() === 1, 'the window opens over the scan page: the address does not change')
  check(await tid(page, 'quick-sheet-pos').innerText() === '1' && (await tid(page, 'quick-progress').innerText()).includes('จาก 5'), 'the header shows sheet 1 of 5 to review', await tid(page, 'quick-progress').innerText())
  await page.waitForFunction(() => { const i = document.querySelector('[data-testid="quick-sheet-img"]'); return i && i.complete && i.naturalWidth > 800 }, null, { timeout: 20000 })
  check(await tid(page, 'quick-sheet-focus').count() === 1 && await tid(page, 'quick-crop-original').count() === 1 && await tid(page, 'quick-crop-enhanced').count() === 1, 'the stored picture of the sheet is shown with the question outlined, plus the original and an enhanced close-up of that row')
  const reading = (await tid(page, 'quick-reading').innerText()).replace(/\s+/g, ' ')
  const why = (await tid(page, 'quick-why').innerText()).replace(/\s+/g, ' ')
  check(reading.length > 0 && why.length > 0 && await tid(page, 'quick-fill').locator('li').count() === 4, 'the machine reading, its confidence, the ink of each bubble and the reason it is unsure are shown', `${reading} | ${why}`)
  check(await choiceState(page) === 'false,false,false,false,false' && await tid(page, 'quick-save').isDisabled(), 'NO answer is chosen for the teacher (not even blank): confirm is disabled until the teacher picks one')
  await shot(page, '02-desktop-quick-review.png')

  head('browser, batch 30: saving goes through the existing correction service')
  await page.keyboard.press('1')
  check((await choiceState(page)).startsWith('true,') && await tid(page, 'quick-need-reason').isVisible(), 'pressing 1 picks ก; a reason is asked for before confirming')
  await page.keyboard.press('Enter')
  await sleep(600)
  check(logOf(E30).filter((l) => l.result_id === u[0].id).length === 0 && (await where(page)).q === 3, 'Enter without a reason saves nothing and does not move on')
  await tid(page, 'quick-reason').first().click()
  await page.keyboard.press('Enter')
  await waitQuestion(page, 2, 5)
  {
    const l = logOf(E30).filter((x) => x.result_id === u[0].id)
    check(l.length === 1 && l[0].question_index === 3 && l[0].value === 1 && l[0].reason === 'ตรวจจากภาพต้นฉบับ' && l[0].actor_id === T1 && l[0].original?.reading?.cls && l[0].created_at, 'Enter with a reason saves ข้อ 3 = ก: one history row with question, original reading, value, reason, who and when — and the window moves to the next uncertain answer', JSON.stringify(l[0] ?? null).slice(0, 220))
    check((await tid(page, 'quick-flash').innerText()).includes('ข้อ 3'), 'a short confirmation names the question saved', await tid(page, 'quick-flash').innerText())
  }

  head('browser, batch 30: a save that fails keeps the choice and does not move on')
  await page.route('**/rest/v1/rpc/correct_exam_scan_answers', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'XX000', message: 'จำลองเซิร์ฟเวอร์ขัดข้อง' }) }))
  await tid(page, 'quick-choice').nth(1).click()
  await tid(page, 'quick-save').click()
  await tid(page, 'quick-error').waitFor({ timeout: 10000 })
  check((await where(page)).q === 5 && (await choiceState(page)).startsWith('false,true,') && logOf(E30).filter((l) => l.result_id === u[1].id).length === 0, 'the error is shown, the window stays on ข้อ 5 with ข still selected, and nothing was stored')
  await shot(page, '03-desktop-save-failed.png')
  await page.unroute('**/rest/v1/rpc/correct_exam_scan_answers')
  await tid(page, 'quick-retry').click()
  await waitQuestion(page, 3, 18)
  check(logOf(E30).filter((l) => l.result_id === u[1].id).length === 1, '"ลองใหม่" saves it once and moves on')

  head('browser, batch 30: a double click saves once')
  await tid(page, 'quick-choice').nth(2).click()
  await tid(page, 'quick-save').dblclick()
  await waitQuestion(page, 3, 19)
  await sleep(800)
  check(logOf(E30).filter((l) => l.result_id === u[2].id && l.question_index === 18).length === 1 && (await where(page)).q === 19, 'a double click on confirm stores ONE correction and moves on ONE question')

  head('browser, batch 30: the connection drops while saving')
  await ctx.setOffline(true)
  await page.keyboard.press('4')
  await page.keyboard.press('Enter')
  await tid(page, 'quick-error').waitFor({ timeout: 15000 })
  check((await where(page)).q === 19 && (await choiceState(page)).split(',')[3] === 'true', 'offline: an error, still on ข้อ 19, ง still selected')
  await ctx.setOffline(false)
  await sleep(500)
  await page.keyboard.press('Enter')
  await waitQuestion(page, 3, 20)
  check(logOf(E30).filter((l) => l.result_id === u[2].id && l.question_index === 19).length === 1, 'back online, Enter saves it')

  head('browser, batch 30: blank only as an explicit choice; undo')
  await page.keyboard.press('0')
  check(await tid(page, 'quick-blank-warning').isVisible() && (await tid(page, 'quick-save').innerText()).includes('เว้นว่าง'), '0 selects "blank" and asks the teacher to confirm that the student did not answer')
  await page.keyboard.press('Enter')
  await waitQuestion(page, 4, 7)
  const blankRow = rowsOf(E30).find((r) => r.id === u[2].id)
  check(blankRow.corrected?.['20'] === 0 && blankRow.open === 0, 'blank is stored as the teacher\'s decision (0) for ข้อ 20', JSON.stringify(blankRow.corrected))
  await page.keyboard.press('u')
  await waitQuestion(page, 3, 20)
  {
    const r = rowsOf(E30).find((x) => x.id === u[2].id)
    const last = logOf(E30).filter((l) => l.result_id === u[2].id).at(-1)
    check(r.open === 1 && !('20' in (r.corrected ?? {})) && last.reason.includes('Undo') && last.previous === 0, 'U takes the last decision back through the same service (logged as an undo): ข้อ 20 is open again and the window returns to it', JSON.stringify({ c: r.corrected, open: r.open }))
  }
  await page.keyboard.press('0')
  await page.keyboard.press('Enter')
  await waitQuestion(page, 4, 7)

  head('browser, batch 30: keys do nothing while typing; a correction made in another tab meanwhile')
  await tid(page, 'quick-reason').last().click()
  await tid(page, 'quick-reason-other').fill('')
  await tid(page, 'quick-reason-other').pressSequentially('1 ดูภาพขยายแล้ว')
  check(await choiceState(page) === 'false,false,false,false,false', 'typing "1" in the reason box does not choose ก')
  const meanwhile = await t1.rpc('correct_exam_scan_answers', { p_result_id: u[3].id, p_changes: { 7: 3 }, p_reason: 'ตรวจจากอีกแท็บหนึ่ง' })
  await tid(page, 'quick-choice').nth(1).click()
  await tid(page, 'quick-save').click()
  await waitQuestion(page, 4, 11)
  {
    const r = rowsOf(E30).find((x) => x.id === u[3].id)
    const l = logOf(E30).filter((x) => x.result_id === u[3].id && x.question_index === 7)
    check(!meanwhile.error && r.corrected['7'] === 2 && l.length === 2 && l[0].value === 3 && l[1].value === 2 && l[1].previous === 3 && l[1].reason === '1 ดูภาพขยายแล้ว', 'two tabs decide the same question: the later save wins and BOTH decisions are in the history (3, then 2 with previous 3)', JSON.stringify(l.map((x) => [x.value, x.previous, x.reason])))
  }

  head('browser, batch 30: skip, the summary, back to the skipped answer')
  await tid(page, 'quick-reason').first().click()
  await tid(page, 'quick-skip').click()
  await tid(page, 'quick-summary').waitFor({ timeout: 15000 })
  {
    const s = {}
    for (const k of ['total', 'auto', 'hand', 'open', 'retake', 'qr', 'duplicate', 'unreadable']) s[k] = await num(page, `quick-sum-${k}-value`)
    check(await tid(page, 'quick-summary-status').getAttribute('data-complete') === 'false' && s.open === 1 && s.hand === 4, 'after skipping ข้อ 11 (sheet 5 was already decided in the other tab, so it is passed over): the summary says the review is NOT complete — 1 sheet still open', JSON.stringify(s))
    check(rowsOf(E30).find((r) => r.id === u[3].id).open === 1, 'a skipped answer is not a pass: it is still open on the server')
  }
  await shot(page, '04-desktop-summary-skipped.png')
  await tid(page, 'quick-return-skipped').click()
  await waitQuestion(page, 4, 11)
  await page.keyboard.press('3')
  await page.keyboard.press('Enter')
  await tid(page, 'quick-summary').waitFor({ timeout: 15000 })
  await page.waitForFunction(() => document.querySelector('[data-testid="quick-summary-status"]')?.getAttribute('data-complete') === 'true', null, { timeout: 15000 })
  {
    const s = {}
    for (const k of ['total', 'auto', 'hand', 'open', 'retake', 'qr', 'duplicate', 'unreadable']) s[k] = await num(page, `quick-sum-${k}-value`)
    check(s.total === 30 && s.auto === 21 && s.hand === 5 && s.open === 0 && s.qr === 1 && s.duplicate === 2 && s.unreadable === 1 && (await tid(page, 'quick-summary-status').innerText()).includes('WAITING FOR RESULT CONFIRMATION'),
      'the batch summary: 30 sheets — 21 automatic, 5 reviewed by hand, 0 open, 2 duplicates, 1 QR, 1 unreadable — "REVIEW COMPLETED — WAITING FOR RESULT CONFIRMATION"', JSON.stringify(s))
  }
  await shot(page, '05-desktop-summary-complete.png')
  await tid(page, 'quick-done').click()
  await tid(page, 'quick-overlay').waitFor({ state: 'hidden', timeout: 10000 })
  await sleep(1500)
  check(await tid(page, 'quick-pending').count() === 0, 'closed: nothing is waiting any more on the scan page')

  head('database after batch 30')
  {
    const rows = rowsOf(E30)
    const changed = rows.filter((r) => r.machine !== machine30[r.id])
    check(changed.length === 0, 'RAW DETECTION PRESERVED: the machine record of all 30 results is identical', changed.map((r) => r.id).join())
    const untouched = rows.filter((r) => !uncertain30.some((x) => x.id === r.id))
    check(untouched.every((r) => r.corrected === null) && logOf(E30).every((l) => uncertain30.some((x) => x.id === l.result_id)), 'AUTO_READ and every other non-uncertain sheet: no correction, no history row')
    check(rows.every((r) => r.state === 'pending'), 'nothing was confirmed: every result is still pending the teacher\'s confirmation')
    const mismatch = uncertain30.map((x) => rows.find((r) => r.id === x.id)).filter((r) => {
      const server = JSON.parse(sql(`select public.exam_scan_mark(:'v', :'a'::jsonb, :'c'::jsonb) ->> 'score'`, { v: r.key, a: JSON.stringify(r.answers), c: JSON.stringify(r.corrected ?? {}) }) || 'null')
      return r.score === null || Number(r.score) !== Number(server)
    })
    check(mismatch.length === 0, 'each reviewed score is the server\'s own marking of the reading plus the teacher\'s corrections', mismatch.map((r) => r.id).join())
    const log = logOf(E30)
    check(log.length === 11 && log.every((l) => l.actor_id === T1 && l.reason && l.created_at && 'previous' in l && 'value' in l && 'new_score' in l && l.original), `the history holds all 11 decisions (8 answers + 1 undo + 1 re-decision + 1 from the other tab), each with who, when, why, old and new value, score`, String(log.length))
  }
  check(sideEffects() === before, 'nothing reached sgs_scores, assignment_submissions, notifications, publications or gradebook syncs', `${before} → ${sideEffects()}`)

  head('browser, batch 100: the pending card, keyboard review of 19 answers')
  await page.goto(`${WEB}/teacher/exams/scan?exam=${E100}`)
  await tid(page, 'quick-pending').waitFor({ timeout: 30000 })
  check(await num(page, 'quick-pending-sheets') === 12 && await num(page, 'quick-pending-questions') === 19 && await tid(page, 'quick-prompt').count() === 0, 'the scan page says 12 sheets with 19 uncertain answers wait — and does not pop up by itself for a batch scanned earlier')
  await shot(page, '06-desktop-pending-card.png')
  await tid(page, 'quick-pending-open').click()
  await tid(page, 'quick-overlay').waitFor({ timeout: 15000 })
  const order = Object.keys(ODD100).map(Number).flatMap((i) => Object.keys(ODD100[i]).map((q) => ({ i, q: Number(q) })).sort((a, b) => a.q - b.q))
  await waitQuestion(page, 1, order[0].q)
  await tid(page, 'quick-reason').nth(3).click()
  let n = 0; const tSave = []
  for (const s of order) {
    const sheetNo = Object.keys(ODD100).map(Number).indexOf(s.i) + 1
    await waitQuestion(page, sheetNo, s.q)
    await page.keyboard.press(String(answersFor(s.i)[s.q - 1]))
    const t = Date.now()
    await page.keyboard.press('Enter')
    n++
    if (n < order.length) { const nx = order[n]; await waitQuestion(page, Object.keys(ODD100).map(Number).indexOf(nx.i) + 1, nx.q) } else await tid(page, 'quick-summary').waitFor({ timeout: 20000 })
    tSave.push(Date.now() - t)
  }
  await page.waitForFunction(() => document.querySelector('[data-testid="quick-summary-status"]')?.getAttribute('data-complete') === 'true', null, { timeout: 15000 })
  {
    const s = {}
    for (const k of ['total', 'auto', 'hand', 'open', 'retake', 'qr', 'duplicate', 'unreadable']) s[k] = await num(page, `quick-sum-${k}-value`)
    tSave.sort((a, b) => a - b)
    check(s.total === 100 && s.auto === 83 && s.hand === 12 && s.open === 0 && s.retake === 1 && s.qr === 1 && s.duplicate === 2 && s.unreadable === 1, `19 answers on 12 sheets reviewed by keyboard alone (median ${tSave[Math.floor(tSave.length / 2)]} ms from Enter to the next question); summary 100 = 83 + 12 + 1 + 1 + 2 + 1`, JSON.stringify(s))
    check(await tid(page, 'quick-retake').count() === 1 && await tid(page, 'quick-to-qr').count() === 1 && await tid(page, 'quick-to-duplicate').count() === 1, 'the summary leads on to the other workflows: photograph again, name the student of the QR, choose between duplicates')
  }
  await shot(page, '07-desktop-batch100-summary.png')
  {
    const rows = rowsOf(E100)
    check(rows.every((r) => r.machine === machine100[r.id]), 'RAW DETECTION PRESERVED for all 100 results')
    const fixed = rows.filter((r) => r.corrected !== null)
    check(fixed.length === 12 && rows.filter((r) => r.issues.length === 0 && r.corrected === null).length === 83, 'exactly the 12 uncertain sheets carry corrections; the 83 automatic ones are untouched')
    check(fixed.every((r) => Number(r.score) === 20 || r.score !== null) && rows.every((r) => r.state === 'pending'), 'the 12 sheets now have a server score; nothing is confirmed')
    check(logOf(E100).length === 19, 'one history row per decided answer (19)', String(logOf(E100).length))
  }
  await tid(page, 'quick-done').click()

  head('browser: tablet and phone layouts')
  for (const [name, vp, mobile] of [['tablet', { width: 820, height: 1180 }, true], ['phone', { width: 390, height: 844 }, true]]) {
    // a fresh sheet to look at: undo-able corrections are not needed, so one sheet of batch 100 is reopened by the teacher's own correction service
    const c = await browser.newContext({ storageState: signedIn, viewport: vp, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2 })
    const pg = watch(await c.newPage(), name)
    const target = rowsOf(E100).find((r) => r.corrected && Object.keys(r.corrected).length >= 2)
    const q = Object.keys(target.corrected)[0]
    const back = await t1.rpc('correct_exam_scan_answers', { p_result_id: target.id, p_changes: { [q]: null }, p_reason: `เปิดข้อ ${q} ใหม่เพื่อดูหน้าจอ ${name}` })
    if (back.error) throw new Error(back.error.message)
    await pg.goto(`${WEB}/teacher/exams/scan?exam=${E100}`)
    await tid(pg, 'quick-pending-open').click()
    await tid(pg, 'quick-overlay').waitFor({ timeout: 15000 })
    await tid(pg, 'quick-choice').first().waitFor({ timeout: 20000 })
    await pg.waitForFunction(() => { const i = document.querySelector('[data-testid="quick-sheet-img"]'); return i && i.complete && i.naturalWidth > 800 }, null, { timeout: 20000 })
    const box = await tid(pg, 'quick-save').boundingBox()
    const order2 = await pg.evaluate(() => ['quick-sheet', 'quick-crop-original', 'quick-choice'].map((t) => document.querySelector(`[data-testid="${t}"]`)?.getBoundingClientRect().top ?? -1))
    check(!(await sideways(pg)) && box && box.y + box.height <= vp.height + 1 && box.height >= 44, `${name} (${vp.width} px): no sideways scrolling; the confirm button is on screen and at least 44 px tall`, JSON.stringify(box))
    if (name === 'phone') check(order2[0] < order2[1] && order2[1] < order2[2], 'phone: the sheet on top, the close-up in the middle, the choices below', JSON.stringify(order2))
    await shot(pg, name === 'tablet' ? '08-tablet-quick-review.png' : '09-phone-quick-review.png')
    await tid(pg, 'quick-choice').nth(Number(target.corrected[q]) - 1).tap().catch(() => tid(pg, 'quick-choice').nth(Number(target.corrected[q]) - 1).click())
    await tid(pg, 'quick-reason').first().tap().catch(() => tid(pg, 'quick-reason').first().click())
    await tid(pg, 'quick-save').tap().catch(() => tid(pg, 'quick-save').click())
    await tid(pg, 'quick-summary').waitFor({ timeout: 20000 })
    if (name === 'phone') await shot(pg, '10-phone-summary.png')
    await c.close()
  }

  head('browser: after everything')
  check(errors.length === 0, 'no page errors and no unexpected console errors', errors.slice(0, 5).join(' | '))
} catch (e) {
  check(false, 'the browser part ran to the end', String(e?.stack ?? e).slice(0, 900))
} finally {
  await browser?.close().catch(() => undefined)
  try { process.kill(-vite.pid) } catch { /* already gone */ }
}
check(sideEffects() === before, 'at the very end: still nothing in sgs_scores, assignment_submissions, notifications, publications or gradebook syncs', `${before} → ${sideEffects()}`)

const failed = results.filter((r) => !r).length
console.log(`\n${results.length - failed}/${results.length} passed${failed ? ` — ${failed} FAILED` : ''}`)
process.exit(failed ? 1 : 0)
