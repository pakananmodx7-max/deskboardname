#!/usr/bin/env node
// Smart Exam Studio — Phase 11.6 (scan review). DEV ONLY, invented data only.
//
//   STACK_STORAGE=1 bash scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/exam-review-it.mjs [screenshot-dir]        (DB_ONLY=1 skips the browser)
//
// Database and API, with real sign-ins: every review decision goes through a server function that
// checks ownership, records who decided what and why, and marks the sheet again; the machine's
// record of a sheet is never changed; nobody but the exam's owner reads results, history or
// pictures; a picture a result still needs cannot be deleted; nothing reaches the gradebook or a
// notification. Browser (the built app): generated answer sheets are scanned, then reviewed in the
// split-screen workspace. Every image here is generated — none is a scan of real paper.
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
const SHOTS = process.argv[2] ?? `${STATE}/exam-review-shots`
const FILES = join(SHOTS, 'files')
mkdirSync(FILES, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54981
const WEB = `http://127.0.0.1:${PORT}`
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
const cache = join(root, 'node_modules/.cache/review-it')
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

// ── fixtures (invented) ──────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const mkUser = async (email, meta) => (await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })).data.user.id
const email = (k) => `review.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ ตรวจทาน' })
const T2 = await mkUser(email('t2'), { display_name: 'ครูทดสอบ อีกคน' })
const U1 = await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนทดสอบตรวจทาน' })
const f = { roomA: id(), roomB: id(), roomX: id(), soc: id(), t2sub: id() }
const A = Array.from({ length: 6 }, id)
const B = Array.from({ length: 3 }, id)
const X = [id()]
const student = (s, i, room, code, last) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '${code}${String(i + 1).padStart(3, '0')}', ${i + 1}, 'ทดลอง${i + 1}', '${last}'); insert into public.classroom_students (classroom_id, student_id) values (:'${room}', '${s}');`
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'roomA', :'t1', 'ม.4/1 ทดสอบตรวจทาน', 'ม.4', '1', '2569', '2'), (:'roomB', :'t1', 'ม.4/2 ทดสอบตรวจทาน', 'ม.4', '2', '2569', '2'), (:'roomX', :'t2', 'ม.5/8 ทดสอบตรวจทาน', 'ม.5', '8', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'soc', :'t1', 'สังคมศึกษาห้องทดสอบตรวจทาน', 'ส31902', '2569', '2'), (:'t2sub', :'t2', 'วิชาของครูอีกคน', 'ท31902', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'soc', :'roomA'), (:'soc', :'roomB'), (:'t2sub', :'roomX');
  ${A.map((s, i) => student(s, i, 'roomA', '71', 'ตรวจทานหนึ่ง')).join('\n')}
  ${B.map((s, i) => student(s, i, 'roomB', '72', 'ตรวจทานสอง')).join('\n')}
  ${student(X[0], 0, 'roomX', '79', 'ของครูอีกคน')}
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
  sections: [{ kind: 'objective', question_count: n, max_score: max, choice_count: 4, choice_style: 'thai' }], classrooms: (o.rooms ?? [f.roomA, f.roomB]).map((r) => ({ classroom_id: r, sgs_column_id: null })),
})
const mkExam = async (c, body) => { const r = await c.rpc('save_exam_session', { p_exam: body }); if (r.error) throw new Error(`exam: ${r.error.message}`); return r.data }
const E1 = await mkExam(t1, objective('สอบย่อย 20 ข้อ (ทดสอบตรวจทาน)', 20, 10))
const ES = await mkExam(t1, objective('สอบย่อยสองชุด (ทดสอบตรวจทาน)', 20, 10, { sets: ['A', 'B'], rooms: [f.roomA] }))
const EK = await mkExam(t1, objective('สอบที่สแกนก่อนมีเฉลย (ทดสอบตรวจทาน)', 20, 10, { rooms: [f.roomB] }))
const EP = await mkExam(t1, objective('สอบคะแนนรายข้อ (ทดสอบตรวจทาน)', 10, 20, { rooms: [f.roomB] }))
const EA = await mkExam(t1, objective('สอบที่เก็บเข้าคลัง (ทดสอบตรวจทาน)', 20, 10, { rooms: [f.roomB] }))
const EX = await mkExam(t2, objective('สอบของครูอีกคน', 20, 10, { subject: f.t2sub, rooms: [f.roomX] }))
const UI = await mkExam(t1, objective('สอบกลางภาค 40 ข้อ (หน้าจอตรวจทาน)', 40, 20))

const cyc = (n, pattern = [1, 2, 3, 4]) => Array.from({ length: n }, (_, i) => pattern[i % pattern.length])
const draftOf = (answers, over = {}) => ({ schema: 'classn-key/1', answers, score_mode: 'equal', scores: null, cancelled: [], cancel_policy: null, blank_rule: 'zero', ...over })
const publish = async (c, exam, set, d, a = {}) => {
  const s = await c.rpc('save_exam_answer_key_draft', { p_exam_id: exam, p_set_label: set, p_draft: d, p_base_updated_at: a.base ?? null })
  if (s.error) throw new Error(`key draft: ${s.error.message}`)
  const p = await c.rpc('publish_exam_answer_key', { p_exam_id: exam, p_set_label: set, p_cancel_policy: d.cancel_policy ?? null, p_acknowledge_changes: a.ack ?? false, p_note: null })
  if (p.error) throw new Error(`key publish: ${p.error.message}`)
  return { versionId: p.data.version_id, base: s.data.draft_updated_at }
}
const specOf = (n, sets) => app.defaultSpec({ questionCount: n, choiceCount: 4, choiceStyle: 'thai', setLabels: sets })
const geometryOf = (s) => app.buildGeometry({ questionCount: s.questionCount, choiceCount: s.choiceCount, choiceStyle: s.choiceStyle, setLabels: s.setLabels, columns: s.columns })
const mkTemplate = async (c, name, s) => {
  const r = await c.rpc('save_exam_sheet_template', { p_template_id: null, p_name: name, p_spec: s, p_geometry: app.serializeGeometry(geometryOf(s)) })
  if (r.error) throw new Error(`template: ${r.error.message}`)
  return r.data.version_id
}
const issue = async (c, a) => {
  const r = await c.rpc('issue_exam_sheets', { p_exam_id: a.exam, p_version_id: a.version, p_kind: a.kind ?? 'personalized', p_classroom_ids: a.rooms ?? null, p_student_ids: a.students ?? null, p_set_mode: a.set ?? 'none', p_reissue: false })
  if (r.error) throw new Error(`issue: ${r.error.message}`)
  return r.data
}
const S40 = specOf(40, []); const G40 = geometryOf(S40)
const S20 = specOf(20, []); const S20S = specOf(20, ['A', 'B']); const S10 = specOf(10, [])
const TV40 = await mkTemplate(t1, 'ตรวจทาน 40 ข้อ', S40)
const TV20 = await mkTemplate(t1, 'ตรวจทาน 20 ข้อ', S20)
const TV20S = await mkTemplate(t1, 'ตรวจทาน 20 ข้อ สองชุด', S20S)
const TV10 = await mkTemplate(t1, 'ตรวจทาน 10 ข้อ', S10)
const TVX = await mkTemplate(t2, 'ของครูอีกคน', S20)
const KEY20 = cyc(20); const KEY40 = cyc(40)
const K1 = await publish(t1, E1, '', draftOf(KEY20))
const KA = await publish(t1, ES, 'A', draftOf(KEY20))
const KB = await publish(t1, ES, 'B', draftOf(cyc(20, [4, 3, 2, 1])))
const customDraft = draftOf([1, 2, 3, 4, 1, 2, 3, 4, 1, 2], { score_mode: 'custom', scores: ['1', '1', '2', '2', '3', '3', '2', '2', '2', '2'], cancelled: [4], cancel_policy: 'drop', blank_rule: 'review' })
const KP = await publish(t1, EP, '', customDraft)
await publish(t1, EA, '', draftOf(KEY20))
await publish(t2, EX, '', draftOf(KEY20))
await publish(t1, UI, '', draftOf(KEY40))
const byStudent = (list, ids) => ids.map((s) => list.find((x) => x.student_id === s))
const sheets1 = byStudent(await issue(t1, { exam: E1, version: TV20, rooms: [f.roomA] }), A)
const generic1 = (await issue(t1, { exam: E1, version: TV20, kind: 'generic' }))[0]
const sheetsS = await issue(t1, { exam: ES, version: TV20S, rooms: [f.roomA], set: 'rotate' })
const genericS = (await issue(t1, { exam: ES, version: TV20S, kind: 'generic' }))[0]
const sheetsK = byStudent(await issue(t1, { exam: EK, version: TV20, rooms: [f.roomB] }), B)
const sheetsP = byStudent(await issue(t1, { exam: EP, version: TV10, rooms: [f.roomB] }), B)
const sheetsA = byStudent(await issue(t1, { exam: EA, version: TV20, rooms: [f.roomB] }), B)
const sheetsX = await issue(t2, { exam: EX, version: TVX, rooms: [f.roomX] })
const uiA = byStudent(await issue(t1, { exam: UI, version: TV40, rooms: [f.roomA] }), A)

const PROFILE = app.profiles.profileFor('pencil', 'scanner')
const start = async (c, exam) => { const r = await c.rpc('start_exam_scan_batch', { p_exam_id: exam, p_ink: 'pencil', p_source: 'scanner', p_profile: PROFILE, p_engine: 'classn-omr-reader/1' }); if (r.error) throw new Error(`batch: ${r.error.message}`); return r.data }
const answersOf = (marks) => Object.fromEntries(marks.map((m, i) => [String(i + 1), m]))
const rawOf = (marks) => ({ schema: 'classn-scan/1', note: 'api test', questions: marks.map((m, i) => ({ q: i + 1, fill: [0.02, 0.02, 0.02, 0.02].map((v, c) => (m === c + 1 ? 0.93 : m === -1 && c < 2 ? 0.9 : m === -2 && c === 0 ? 0.5 : v)), cls: m > 0 ? 'single' : m === 0 ? 'blank' : m === -1 ? 'multiple' : 'partial', detected: m > 0 ? m : null, conf: m > 0 ? 0.97 : 0.3, level: m > 0 ? 'high' : 'low', region: [100, 400 + i * 30, 300, 36] })) })
const save = async (c, batch, o) => c.rpc('save_exam_scan_result', { p_batch_id: batch, p_result: { source_name: 'ทดสอบ.pdf', source_page: 1, image_path: null, page: 1, read_set: null, problem: null, raw: rawOf(Object.values(o.answers ?? {})), ...o } })
const saved = async (c, batch, o) => { const r = await save(c, batch, o); if (r.error) throw new Error(`save: ${r.error.message}`); return r.data.id }
const refused = async (label, promise, contains = '') => {
  const r = await promise
  check(Boolean(r.error) && (!contains || r.error.message.includes(contains)), `refused: ${label}`, r.error?.message ?? 'was accepted')
}
const MACHINE = `md5(concat_ws('|', raw::text, answers::text, status, problem, preliminary_score, score_detail::text, sheet_id, sheet_code, sheet_page, student_id, classroom_id, set_label, read_set_label, template_version_id, key_version_id, review_count, source_name, source_page, image_path, created_by, created_at, batch_id, exam_id))`
const row = (i) => JSON.parse(sql(`select row_to_json(x) from (select review_state as state, issues, open_count as open, reviewed_score as score, preliminary_score as machine_score, corrected, resolved_student_id as student, resolved_classroom_id as room, resolved_set_label as set, resolved_key_version_id as key, manual_student_id as manual, manual_sheet_id as manual_sheet, reread_of, set_aside_reason as aside, exception_reason as exception, image_path as image, image_removed_at as image_removed, status, problem, ${MACHINE} as machine from public.exam_scan_results where id = :'i') x`, { i }))
const issues = (i) => row(i).issues.slice().sort().join(',')
const logOf = (i) => JSON.parse(sql(`select coalesce(json_agg(row_to_json(l) order by l.id), '[]') from public.exam_scan_review_log l where l.result_id = :'i'`, { i }))
const rpc = (c, fn, args) => c.rpc(fn, args)
const tinyJpeg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64')

// ── database and API ─────────────────────────────────────────────────
head('database: what a result needs before it can be confirmed (worked out by the server)')
const B1 = await start(t1, E1)
const up = async (name) => { const p = `${T1}/${E1}/${B1}/${name}`; const r = await t1.storage.from('exam-scans').upload(p, tinyJpeg, { contentType: 'image/jpeg' }); if (r.error) throw new Error(`upload: ${r.error.message}`); return p }
const P_NOQR = await up('no-qr.jpg'); const P_PAGE = await up('blank-page.jpg'); const P_LOOSE = await up('never-attached.jpg')
const open20 = KEY20.map((a, i) => (i === 4 ? -1 : i === 9 ? -2 : i === 11 ? 0 : a))
const R = {
  ok: await saved(t1, B1, { code: sheets1[0].code, answers: answersOf(KEY20) }),
  open: await saved(t1, B1, { code: sheets1[1].code, answers: answersOf(open20) }),
  qual: await saved(t1, B1, { code: sheets1[2].code, answers: answersOf(KEY20), problem: 'quality' }),
  short: await saved(t1, B1, { code: sheets1[3].code, answers: answersOf(KEY20.slice(0, 10)) }),
  gen: await saved(t1, B1, { code: generic1.code, answers: answersOf(KEY20) }),
  gen2: await saved(t1, B1, { code: generic1.code, answers: answersOf(KEY20.map((a, i) => (i < 2 ? a % 4 + 1 : a))) }),
  noqr: await saved(t1, B1, { code: null, answers: {}, raw: { schema: 'classn-scan/1', note: 'no qr' }, image_path: P_NOQR }),
  noqrNoPic: await saved(t1, B1, { code: null, answers: {}, raw: { schema: 'classn-scan/1', note: 'no qr, no picture' } }),
  other: await saved(t1, B1, { code: sheetsX[0].code, answers: answersOf(KEY20) }),
  page: await saved(t1, B1, { code: null, page: null, answers: {}, raw: { schema: 'classn-scan/1', note: 'blank page' }, problem: 'no_sheet', image_path: P_PAGE }),
  dup: await saved(t1, B1, { code: sheets1[0].code, answers: answersOf(KEY20.map((a, i) => (i < 5 ? a % 4 + 1 : a))) }),
}
const machine0 = Object.fromEntries(Object.entries(R).map(([k, i]) => [k, row(i).machine]))
const count0 = sql(`select count(*) from public.exam_scan_results where exam_id = :'e'`, { e: E1 })
{
  const s = Object.fromEntries(Object.entries(R).map(([k, i]) => [k, row(i)]))
  check(issues(R.ok) === 'duplicate' && issues(R.dup) === 'duplicate' && Number(s.ok.score) === 10 && Number(s.dup.score) === 7.5, 'the same paper scanned twice: BOTH results are kept, both are flagged, and neither can be confirmed yet', `${issues(R.ok)} / ${issues(R.dup)}`)
  check(issues(R.open) === 'answers' && s.open.open === 2 && s.open.score === null, 'a double mark and a half-filled mark: 2 questions wait for the teacher and there is NO score (the blank is counted, not guessed)', JSON.stringify(s.open).slice(0, 200))
  check(issues(R.qual) === 'quality' && Number(s.qual.score) === 10, 'a poor picture is a remark the teacher has to accept, not a blocker', issues(R.qual))
  check(issues(R.short) === 'missing' && s.short.score === null, 'a reading that misses questions has no score', issues(R.short))
  check(issues(R.gen) === 'student' && Number(s.gen.score) === 10 && s.gen.student === null, 'a no-name sheet is marked but has no student yet', issues(R.gen))
  check(issues(R.noqr) === 'identity' && issues(R.noqrNoPic) === 'identity', 'a sheet whose QR could not be read needs its student named', issues(R.noqr))
  check(issues(R.other) === 'unreadable' && issues(R.page) === 'unreadable' && s.other.student === null && s.other.score === null, 'a QR of ANOTHER exam and a page with no sheet are unreadable: no student, no score', `${issues(R.other)} / ${issues(R.page)}`)
  check(Object.values(s).every((x) => x.state === 'pending' && x.corrected === null), 'every new result starts as "pending", with no teacher correction')
}

head('score recalculation: the review marking equals the scan marking and the app\'s markSheet')
{
  const ctxOf = (n, max) => ({ questionCount: n, choiceCount: 4, choiceStyle: 'thai', sectionMax: max, defaultScores: null })
  const keyOf = (draft, n, max) => app.key.draftAsKey(app.key.normalizeKeyDraft(draft, ctxOf(n, max)), ctxOf(n, max))
  const toMark = (m) => (m > 0 ? m : m === 0 ? 'blank' : m === -1 ? 'multiple' : 'unclear')
  let seed = 11; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
  let same = 0; let total = 0; let diff = ''
  for (const [version, draft, n, max] of [[K1.versionId, draftOf(KEY20), 20, 10], [KP.versionId, customDraft, 10, 20]]) {
    const key = keyOf(draft, n, max)
    for (let t = 0; t < 60; t++) {
      const marks = Array.from({ length: n }, (_, i) => { const r = rnd(); return r < 0.6 ? draft.answers[i] : r < 0.8 ? Math.floor(rnd() * 4) + 1 : r < 0.9 ? 0 : r < 0.95 ? -1 : -2 })
      const a = JSON.stringify(answersOf(marks))
      const [review, scan] = sql(`select public.exam_scan_mark(:'v', :'a'::jsonb, '{}'::jsonb) - 'questions'; select public.exam_answer_key_mark(:'v', :'a'::jsonb)`, { v: version, a }).split('\n').map((x) => JSON.parse(x))
      const js = app.key.markSheet(key, marks.map(toMark))
      const n3 = (v) => (v === null || v === undefined ? null : Number(v))
      total++
      if (n3(review.score) === n3(scan.score) && n3(review.score) === n3(js.score) && JSON.stringify(review.review) === JSON.stringify(scan.review) && review.review.length === js.review.length) same++
      else if (!diff) diff = `review ${JSON.stringify(review)} scan ${JSON.stringify(scan)} js ${js.score}`
    }
  }
  check(same === total && total === 120, '120 random sheets (equal marks; custom marks with a cancelled question and "blank = review"): the review marking, the scan marking and markSheet give the same score and the same open questions', `${same}/${total} ${diff}`)
  await refused('calling the review marking function from a teacher account', t1.rpc('exam_scan_mark', { p_version_id: K1.versionId, p_answers: {}, p_corrected: {} }))
  await refused('calling the internal refresh from a teacher account', t1.rpc('exam_scan_refresh', { p_id: R.ok }))
}

head('manual correction: the teacher\'s answer is stored beside the reading, with a reason')
{
  const pre = await rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.open, p_changes: { 5: 1, 10: 2 }, p_reason: null, p_apply: false })
  const after = row(R.open)
  check(!pre.error && pre.data.applied === false && pre.data.previous_score === null && Number(pre.data.new_score) === 9.5 && after.corrected === null && logOf(R.open).length === 0,
    'a preview says the score would become 9.5 and stores nothing (no correction, no history)', JSON.stringify(pre.data ?? pre.error).slice(0, 200))
  await refused('saving a correction without a reason', rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.open, p_changes: { 5: 1 }, p_reason: ' ' }), 'เหตุผล')
  const one = await rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.open, p_changes: { 5: 1 }, p_reason: 'ดูจากภาพแล้วตั้งใจตอบข้อนี้' })
  const mid = row(R.open)
  check(!one.error && one.data.applied && mid.open === 1 && mid.score === null && issues(R.open) === 'answers', 'after deciding one of the two questions the other is STILL open and there is still no score — an unsure mark never becomes an answer by itself', JSON.stringify(mid).slice(0, 160))
  const wrong = await rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.open, p_changes: { 10: 3 }, p_reason: 'ฝนไม่เต็มวง' })
  check(!wrong.error && Number(wrong.data.new_score) === 9 && Number(row(R.open).score) === 9 && issues(R.open) === '', 'deciding the second question (a wrong answer) gives 9 of 10 and clears the issue', JSON.stringify(wrong.data ?? wrong.error).slice(0, 160))
  const fix = await rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.open, p_changes: { 10: 2 }, p_reason: 'เครื่องอ่านผิด' })
  check(!fix.error && Number(fix.data.previous_score) === 9 && Number(fix.data.new_score) === 9.5, 'changing that decision moves the score from 9 to 9.5, and the answer reports both', JSON.stringify(fix.data ?? fix.error).slice(0, 160))
  const log = logOf(R.open)
  const last = log.at(-1)
  check(log.length === 3 && log.every((l) => l.action === 'answer' && l.actor_id === T1 && l.reason && l.created_at) && last.question_index === 10 && last.original.mark === -2 && last.original.reading.cls === 'partial' && last.previous === 3 && last.value === 2 && Number(last.previous_score) === 9 && Number(last.new_score) === 9.5,
    'each correction is one history row: question, the ORIGINAL detection (mark and measurements), the previous value, the new value, reason, who, when, score before and after', JSON.stringify(last).slice(0, 300))
  check(row(R.open).machine === machine0.open && JSON.stringify(row(R.open).corrected) === '{"5":1,"10":2}', 'the machine\'s record of that sheet is byte-for-byte what it was; the corrections live in their own field')
  const same = await rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.open, p_changes: { 1: KEY20[0] }, p_reason: 'ทดสอบ' })
  check(!same.error && same.data.applied === false && same.data.changed.length === 0 && logOf(R.open).length === 3, 'choosing the answer the machine already read clearly is not a correction: nothing is stored')
  await refused('a choice that is not on the sheet (5 of 4)', rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.open, p_changes: { 3: 5 }, p_reason: 'ทดสอบ' }), 'ตัวเลือก')
  await refused('a question that is not on the sheet', rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.open, p_changes: { 21: 1 }, p_reason: 'ทดสอบ' }), 'ไม่มีข้อ')
  await refused('a machine code (-1) sent as a correction', rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.open, p_changes: { 3: -1 }, p_reason: 'ทดสอบ' }), 'ตัวเลือก')
  await refused('a letter instead of a number', rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.open, p_changes: { 3: 'ก' }, p_reason: 'ทดสอบ' }), 'ไม่ถูกต้อง')
  await refused('correcting a sheet that could not be read', rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.other, p_changes: { 1: 1 }, p_reason: 'ทดสอบ' }), 'อ่านไม่ได้')
  // leaving a question out of this sheet, by the teacher's explicit choice
  const drop = await rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.open, p_changes: { 10: 3, 12: -4 }, p_reason: 'ข้อนี้พิมพ์ไม่ชัดในกระดาษใบนี้' })
  check(!drop.error && Number(drop.data.new_score) === 9.47, 'question 12 left out of this sheet (not counted): 18 right of 19 = 9.47', JSON.stringify(drop.data ?? drop.error).slice(0, 160))
  const full = await rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.open, p_changes: { 12: -3 }, p_reason: 'ข้อนี้พิมพ์ไม่ชัดในกระดาษใบนี้' })
  check(!full.error && Number(full.data.new_score) === 9.5, 'the same question given full marks instead: 19 of 20 = 9.5', JSON.stringify(full.data ?? full.error).slice(0, 160))
  const back = await rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.open, p_changes: { 5: null, 12: null, 10: 2 }, p_reason: 'คืนค่าเพื่อพิจารณาใหม่' })
  check(!back.error && row(R.open).open === 1 && row(R.open).score === null && issues(R.open) === 'answers', 'taking a correction back reopens the question: the score disappears again')
  await rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.open, p_changes: { 5: 1 }, p_reason: 'ดูจากภาพแล้วตั้งใจตอบข้อนี้' })

  // a key with its own rule for cancelled questions, and "blank = review"
  const BP = await start(t1, EP)
  const rp = await saved(t1, BP, { code: sheetsP[0].code, answers: answersOf([1, 2, 3, 1, 1, 2, 3, 4, 1, 0]) })
  check(issues(rp) === 'answers' && row(rp).open === 1 && row(rp).score === null, 'with "blank = send to review" an empty question waits for the teacher')
  await refused('full marks for a question when the key says cancelled questions are dropped', rpc(t1, 'correct_exam_scan_answers', { p_result_id: rp, p_changes: { 10: -3 }, p_reason: 'ทดสอบ' }), 'ตัดข้อที่ยกเลิก')
  const blank = await rpc(t1, 'correct_exam_scan_answers', { p_result_id: rp, p_changes: { 10: 0 }, p_reason: 'ไม่ได้ตอบจริง' })
  check(!blank.error && Number(blank.data.new_score) === 17.78 && issues(rp) === '', 'the teacher states it really is blank: 16 marks of 18 (question 4 is cancelled and dropped) scaled to 20 = 17.78', JSON.stringify(blank.data ?? blank.error).slice(0, 160))
}

head('authorization: only the owner, and only through the server functions')
{
  const calls = (i) => [
    ['correct answers', 'correct_exam_scan_answers', { p_result_id: i, p_changes: { 1: 2 }, p_reason: 'ทดสอบ' }],
    ['preview a correction', 'correct_exam_scan_answers', { p_result_id: i, p_changes: { 1: 2 }, p_reason: null, p_apply: false }],
    ['name the student', 'identify_exam_scan_result', { p_result_id: i, p_student_id: A[5], p_classroom_id: f.roomA }],
    ['store a re-read', 'save_exam_scan_reread', { p_result_id: i, p_read: { raw: {}, answers: { 1: 1 }, read_set: null, quality: false } }],
    ['choose the set', 'set_exam_scan_result_set', { p_result_id: i, p_set_label: 'A', p_reason: 'ทดสอบ' }],
    ['re-mark with the newest key', 'rekey_exam_scan_results', { p_result_ids: [i], p_apply: false }],
    ['pick this duplicate', 'use_exam_scan_result', { p_result_id: i, p_reason: 'ทดสอบ' }],
    ['set aside', 'set_aside_exam_scan_results', { p_result_ids: [i], p_reason: 'ทดสอบ' }],
    ['restore', 'restore_exam_scan_result', { p_result_id: i }],
    ['confirm', 'confirm_exam_scan_result', { p_result_id: i, p_exception_reason: 'ทดสอบ' }],
    ['confirm a batch', 'confirm_exam_scan_batch', { p_batch_id: B1 }],
    ['reopen', 'reopen_exam_scan_result', { p_result_id: i, p_reason: 'ทดสอบ' }],
    ['read the storage summary', 'exam_scan_storage_summary', { p_exam_id: E1 }],
    ['release pictures', 'release_exam_scan_images', { p_exam_id: E1, p_reason: 'ทดสอบ', p_release: true }],
  ]
  for (const [who, c] of [['another teacher', t2], ['a student of the room', s1], ['a signed-out visitor', anon]]) {
    const out = []
    for (const [label, fn, args] of calls(R.ok)) { const r = await c.rpc(fn, args); if (!r.error) out.push(label) }
    check(out.length === 0, `${who} is refused by all 14 review functions`, out.join(', '))
    const tables = await Promise.all([c.from('exam_scan_results').select('id, reviewed_score').limit(3), c.from('exam_scan_review_log').select('id').limit(3), c.from('exam_scan_retention').select('*').limit(3)])
    check(tables.every((t) => t.error || t.data.length === 0), `${who} reads no result, no review history and no retention setting`, tables.map((t) => t.data?.length ?? t.error.code).join('/'))
  }
  check(row(R.ok).machine === machine0.ok && row(R.ok).state === 'pending' && logOf(R.ok).length === 0, 'after those attempts the result is untouched and nothing was written to its history')
  const direct = [
    await t1.from('exam_scan_results').update({ corrected: { 1: 2 } }).eq('id', R.ok).select('id'),
    await t1.from('exam_scan_results').update({ review_state: 'confirmed' }).eq('id', R.ok).select('id'),
    await t1.from('exam_scan_results').update({ reviewed_score: 10, manual_student_id: A[5] }).eq('id', R.gen).select('id'),
    await t1.from('exam_scan_results').delete().eq('id', R.page).select('id'),
    await t1.from('exam_scan_review_log').insert({ exam_id: E1, result_id: R.ok, action: 'confirm' }).select('id'),
    await t1.from('exam_scan_review_log').update({ reason: 'x' }).eq('result_id', R.open).select('id'),
    await t1.from('exam_scan_review_log').delete().eq('result_id', R.open).select('id'),
    await t1.from('exam_scan_retention').update({ auto_delete: true }).neq('id', 0).select('id'),
  ]
  check(direct.every((r) => r.error || r.data.length === 0), 'the owner has no direct write on results, history or the retention setting: a correction, a confirmation or a deletion can only go through a function', direct.map((r) => r.error?.code ?? `rows:${r.data.length}`).join(','))
  const mineLog = await t1.from('exam_scan_review_log').select('id').eq('result_id', R.open)
  check(!mineLog.error && mineLog.data.length >= 3, 'the owner reads the history of their own exam')
  const st = await s1.from('exam_scan_results').select('reviewed_score').eq('resolved_student_id', A[0])
  check(st.error || st.data.length === 0, 'the linked student cannot see the reviewed score of their own sheet')
}

head('raw detection and history cannot be rewritten — not even by the database owner')
{
  const tryUpdate = (set, i = R.ok) => sqlFails(`update public.exam_scan_results set ${set} where id = :'i'`, { i })
  const fields = [`raw = '{}'::jsonb`, `answers = '{"1":1}'::jsonb`, `status = 'read'`, `problem = null`, `preliminary_score = 3.5`, `score_detail = '{}'::jsonb`, `sheet_code = 'AAAAAAAAAAAAAAAAAAAA'`, `student_id = '${A[5]}'`, `classroom_id = '${f.roomB}'`, `key_version_id = '${KA.versionId}'`, `template_version_id = '${TV40}'`, `image_path = 'x/y/z.jpg'`, `source_name = 'x'`, `created_by = '${T2}'`, `review_count = 7`, `read_set_label = 'B'`]
  const kept = fields.filter((s) => tryUpdate(s, s.startsWith('status') || s.startsWith('problem') ? R.other : R.ok) === '')
  check(kept.length === 0, `all ${fields.length} parts of the machine record (measurements, answers, status, problem, score, identity, key, template, picture, source) are refused to the database owner`, kept.join(' ; '))
  check(sqlFails(`update public.exam_scan_review_log set reason = 'changed' where result_id = :'i'`, { i: R.open }) !== '' && sqlFails(`delete from public.exam_scan_review_log where result_id = :'i'`, { i: R.open }) !== '' && logOf(R.open).length >= 3,
    'a history row can be neither changed nor deleted by the database owner')
  check(sqlFails(`truncate public.exam_scan_review_log`) !== '' && logOf(R.open).length >= 3, 'emptying the history table is refused too, and the history is still there')
}

head('confirming: nothing unresolved is confirmed; a remark needs a reason')
{
  await refused('confirming a sheet that has a duplicate', rpc(t1, 'confirm_exam_scan_result', { p_result_id: R.ok }), 'ปัญหาที่ค้าง')
  await refused('confirming a sheet with questions still open', rpc(t1, 'confirm_exam_scan_result', { p_result_id: R.short }), 'ปัญหาที่ค้าง')
  await refused('confirming an unreadable sheet', rpc(t1, 'confirm_exam_scan_result', { p_result_id: R.other, p_exception_reason: 'ยอมรับ' }), 'ปัญหาที่ค้าง')
  await refused('confirming a sheet with no student', rpc(t1, 'confirm_exam_scan_result', { p_result_id: R.gen, p_exception_reason: 'ยอมรับ' }), 'ปัญหาที่ค้าง')
  await refused('confirming a poor picture without a reason', rpc(t1, 'confirm_exam_scan_result', { p_result_id: R.qual }), 'ข้อสังเกต')
  const ok = await rpc(t1, 'confirm_exam_scan_result', { p_result_id: R.qual, p_exception_reason: 'ตรวจจากภาพแล้ว อ่านได้ถูกต้อง' })
  const q = row(R.qual); const l = logOf(R.qual).at(-1)
  check(!ok.error && q.state === 'confirmed' && q.exception === 'ตรวจจากภาพแล้ว อ่านได้ถูกต้อง' && l.action === 'confirm' && l.reason === q.exception && l.value.accepted.join() === 'quality' && l.actor_id === T1,
    'with a reason the remark is accepted: the sheet is confirmed and the reason is kept on the sheet and in the history', JSON.stringify(l).slice(0, 220))
  await refused('correcting a confirmed sheet', rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.qual, p_changes: { 1: 2 }, p_reason: 'ทดสอบ' }), 'ยืนยันแล้ว')
  await refused('setting a confirmed sheet aside', rpc(t1, 'set_aside_exam_scan_results', { p_result_ids: [R.qual], p_reason: 'ทดสอบ' }), 'ยืนยันแล้ว')
  await refused('reopening without a reason', rpc(t1, 'reopen_exam_scan_result', { p_result_id: R.qual, p_reason: '' }), 'เหตุผล')
  const re = await rpc(t1, 'reopen_exam_scan_result', { p_result_id: R.qual, p_reason: 'ขอตรวจข้อ 3 อีกครั้ง' })
  check(!re.error && row(R.qual).state === 'pending' && row(R.qual).exception === null && logOf(R.qual).at(-1).action === 'reopen', 'reopening with a reason puts it back to pending, and is recorded')
  const c2 = await rpc(t1, 'confirm_exam_scan_result', { p_result_id: R.open })
  check(!c2.error && row(R.open).state === 'confirmed' && Number(row(R.open).score) === 9.5, 'the corrected sheet, with nothing left open, is confirmed with its reviewed score 9.5', c2.error?.message)
}

head('duplicates: every scan is kept, one is used, no score is counted twice')
{
  await refused('picking a duplicate without a reason', rpc(t1, 'use_exam_scan_result', { p_result_id: R.ok, p_reason: '' }), 'เหตุผล')
  const use = await rpc(t1, 'use_exam_scan_result', { p_result_id: R.ok, p_reason: 'สแกนซ้ำ ใช้ใบที่ชัดกว่า' })
  const d = row(R.dup)
  check(!use.error && use.data === 1 && d.state === 'set_aside' && d.aside && issues(R.ok) === '' && d.machine === machine0.dup, 'choosing one puts the other aside (kept, unchanged) and clears the flag', JSON.stringify(use.data ?? use.error))
  check(sql(`select count(*) from public.exam_scan_results where exam_id = :'e'`, { e: E1 }) === count0, 'no scan was deleted: the exam still has every result')
  const c = await rpc(t1, 'confirm_exam_scan_result', { p_result_id: R.ok })
  check(!c.error && row(R.ok).state === 'confirmed', 'the chosen result can now be confirmed', c.error?.message)
  const back = await rpc(t1, 'restore_exam_scan_result', { p_result_id: R.dup })
  check(!back.error && row(R.dup).state === 'pending' && issues(R.dup) === 'duplicate', 'the other scan can be brought back; it is flagged again', issues(R.dup))
  await refused('confirming a second result for the same student', rpc(t1, 'confirm_exam_scan_result', { p_result_id: R.dup }), 'ปัญหาที่ค้าง')
  const forced = sqlFails(`update public.exam_scan_results set review_state = 'confirmed', reviewed_by = :'t', reviewed_at = now() where id = :'i'`, { i: R.dup, t: T1 })
  check(forced.includes('exam_scan_results_one_confirmed'), 'even a direct database update cannot make two confirmed results for one student (unique index)', forced.slice(0, 160))
  await rpc(t1, 'set_aside_exam_scan_results', { p_result_ids: [R.dup], p_reason: 'สแกนซ้ำ' })
  const l = logOf(R.dup).map((x) => x.action).join()
  check(l === 'set_aside,restore,set_aside', 'the history of the unused scan shows it was set aside, restored and set aside', l)
}

head('manual student identification')
{
  await refused('a student who is not in a room of this exam', rpc(t1, 'identify_exam_scan_result', { p_result_id: R.gen, p_student_id: X[0], p_classroom_id: f.roomX }), 'ไม่ได้อยู่ในห้องเรียน')
  await refused('a student named with a room they are not in', rpc(t1, 'identify_exam_scan_result', { p_result_id: R.gen, p_student_id: A[4], p_classroom_id: f.roomB }), 'ไม่ได้อยู่ในห้องเรียน')
  await refused('no student at all', rpc(t1, 'identify_exam_scan_result', { p_result_id: R.gen, p_student_id: null, p_classroom_id: f.roomA }), 'ชัดเจน')
  const ok = await rpc(t1, 'identify_exam_scan_result', { p_result_id: R.gen, p_student_id: A[4], p_classroom_id: f.roomA, p_reason: 'อ่านชื่อจากหัวกระดาษ' })
  const g = row(R.gen); const l = logOf(R.gen).at(-1)
  check(!ok.error && ok.data.status === 'ok' && ok.data.needs_reread === false && g.student === A[4] && g.room === f.roomA && issues(R.gen) === '' && g.machine === machine0.gen && l.action === 'identify' && l.actor_id === T1 && l.value.student_id === A[4],
    'a no-name sheet is matched to a student of the exam\'s room; the match is in the history with who and when; the machine record is unchanged', JSON.stringify(ok.data ?? ok.error).slice(0, 200))
  const clash = await rpc(t1, 'identify_exam_scan_result', { p_result_id: R.gen2, p_student_id: A[4], p_classroom_id: f.roomA })
  check(!clash.error && clash.data.status === 'conflict' && clash.data.existing.some((x) => x.id === R.gen) && row(R.gen2).manual === null && logOf(R.gen2).length === 0,
    'a student who already has a result is NOT matched a second time: the server stops and lists the existing result', JSON.stringify(clash.data ?? clash.error).slice(0, 200))
  await refused('replacing the existing result without a reason', rpc(t1, 'identify_exam_scan_result', { p_result_id: R.gen2, p_student_id: A[4], p_classroom_id: f.roomA, p_on_conflict: 'replace' }), 'เหตุผล')
  const rep = await rpc(t1, 'identify_exam_scan_result', { p_result_id: R.gen2, p_student_id: A[4], p_classroom_id: f.roomA, p_on_conflict: 'replace', p_reason: 'นักเรียนทำใหม่ ใช้ใบล่าสุด' })
  check(!rep.error && rep.data.status === 'ok' && row(R.gen).state === 'set_aside' && row(R.gen2).student === A[4] && issues(R.gen2) === '', 'only an explicit choice with a reason replaces it; the earlier result is kept as history', JSON.stringify(rep.data ?? rep.error).slice(0, 160))
  await refused('naming the student of a sheet with another exam\'s QR', rpc(t1, 'identify_exam_scan_result', { p_result_id: R.other, p_student_id: A[5], p_classroom_id: f.roomA }), 'อ่านไม่ได้')
  await refused('naming the student of an unreadable-QR sheet that has no stored picture', rpc(t1, 'identify_exam_scan_result', { p_result_id: R.noqrNoPic, p_student_id: A[5], p_classroom_id: f.roomA }), 'ไม่มีภาพ')

  const idn = await rpc(t1, 'identify_exam_scan_result', { p_result_id: R.noqr, p_student_id: A[5], p_classroom_id: f.roomA, p_reason: 'อ่านชื่อจากหัวกระดาษ' })
  check(!idn.error && idn.data.status === 'ok' && idn.data.needs_reread === true && idn.data.sheet_id === sheets1[5].sheet_id && issues(R.noqr) === 'reread' && row(R.noqr).score === null,
    'an unreadable-QR sheet matched to a student takes that student\'s own printed sheet as its template and waits for a re-read — still no answers, no score', JSON.stringify(idn.data ?? idn.error).slice(0, 200))
  await refused('confirming before the re-read', rpc(t1, 'confirm_exam_scan_result', { p_result_id: R.noqr }), 'ปัญหาที่ค้าง')
  await refused('a re-read with an answer out of range', rpc(t1, 'save_exam_scan_reread', { p_result_id: R.noqr, p_read: { raw: rawOf(KEY20), answers: { 1: 9 }, read_set: null, quality: false } }), 'คำตอบ')
  await refused('a re-read for a sheet whose QR was read', rpc(t1, 'save_exam_scan_reread', { p_result_id: R.short, p_read: { raw: rawOf(KEY20), answers: answersOf(KEY20), read_set: null, quality: false } }), 'อ่าน QR ไม่ได้')
  const marks = KEY20.map((a, i) => (i === 0 ? a % 4 + 1 : i === 7 ? -1 : a))
  const rr = await rpc(t1, 'save_exam_scan_reread', { p_result_id: R.noqr, p_read: { raw: rawOf(marks), answers: answersOf(marks), read_set: null, quality: false } })
  const fresh = rr.data ? row(rr.data.id) : null
  check(!rr.error && fresh.reread_of === R.noqr && fresh.student === A[5] && fresh.image === P_NOQR && fresh.open === 1 && fresh.score === null && row(R.noqr).state === 'set_aside' && row(R.noqr).machine === machine0.noqr,
    'the re-read is stored as a NEW result (same picture, linked to the first); the first one is set aside unchanged; the double mark in it waits for the teacher like any other', JSON.stringify(rr.data ?? rr.error).slice(0, 200))
  R.reread = rr.data?.id
  await refused('a second re-read of the same first result', rpc(t1, 'save_exam_scan_reread', { p_result_id: R.noqr, p_read: { raw: rawOf(marks), answers: answersOf(marks), read_set: null, quality: false } }))
  await refused('restoring the first result once a re-read replaced it', rpc(t1, 'restore_exam_scan_result', { p_result_id: R.noqr }), 'อ่านภาพใหม่')
  const fixed = await rpc(t1, 'correct_exam_scan_answers', { p_result_id: R.reread, p_changes: { 8: KEY20[7] }, p_reason: 'รอยลบไม่สะอาด' })
  check(!fixed.error && Number(fixed.data.new_score) === 9.5, 'the re-read sheet is corrected and marked like any other: 19 of 20 = 9.5', JSON.stringify(fixed.data ?? fixed.error).slice(0, 120))
}

head('paper sets: the teacher chooses when the set is unknown or contradicted')
{
  const BS = await start(t1, ES)
  const printedA = sheetsS.find((s) => s.set_label === 'A')
  const gs = await saved(t1, BS, { code: genericS.code, answers: answersOf(cyc(20, [4, 3, 2, 1])) })
  const mm = await saved(t1, BS, { code: printedA.code, read_set: 'B', answers: answersOf(KEY20) })
  check(issues(gs) === 'set,student' && row(gs).score === null && issues(mm) === 'set' && row(mm).score === null, 'no set bubble, or a set bubble against the printed set: no key is chosen and there is no score', `${issues(gs)} / ${issues(mm)}`)
  await refused('a set the exam does not have', rpc(t1, 'set_exam_scan_result_set', { p_result_id: gs, p_set_label: 'C', p_reason: 'ทดสอบ' }), 'ไม่มีในรายการสอบ')
  await refused('choosing a set without a reason', rpc(t1, 'set_exam_scan_result_set', { p_result_id: gs, p_set_label: 'B', p_reason: '' }), 'เหตุผล')
  const b = await rpc(t1, 'set_exam_scan_result_set', { p_result_id: gs, p_set_label: 'B', p_reason: 'ดูจากหัวกระดาษ' })
  check(!b.error && row(gs).set === 'B' && row(gs).key === KB.versionId && Number(row(gs).score) === 10 && issues(gs) === 'student' && logOf(gs).at(-1).action === 'set', 'set B chosen by the teacher: key B is used (10 of 10), and the choice is recorded', b.error?.message)
  const a = await rpc(t1, 'set_exam_scan_result_set', { p_result_id: mm, p_set_label: 'A', p_reason: 'นักเรียนฝนชุดผิด กระดาษพิมพ์ชุด A' })
  check(!a.error && row(mm).set === 'A' && row(mm).key === KA.versionId && Number(row(mm).score) === 10 && issues(mm) === '', 'the contradicted sheet is marked with key A once the teacher says so')
  await refused('choosing a set in an exam with one set', rpc(t1, 'set_exam_scan_result_set', { p_result_id: R.short, p_set_label: 'A', p_reason: 'ทดสอบ' }), 'ชุดเดียว')
}

head('answer key published or corrected after the scan: flagged, never applied by itself')
let BK
{
  BK = await start(t1, EK)
  const marksB = KEY20.map((a, i) => (i === 0 ? 2 : a)) // question 1 answered ข
  const k1 = await saved(t1, BK, { code: sheetsK[0].code, answers: answersOf(KEY20) })
  const k2 = await saved(t1, BK, { code: sheetsK[1].code, answers: answersOf(marksB) })
  const k3 = await saved(t1, BK, { code: sheetsK[2].code, answers: answersOf(KEY20) })
  check([k1, k2, k3].every((i) => issues(i) === 'no_key' && row(i).score === null), 'scanned before any key was published: kept, no score')
  const v1 = await publish(t1, EK, '', draftOf(KEY20))
  check([k1, k2, k3].every((i) => issues(i) === 'no_key' && row(i).score === null && row(i).key === null), 'publishing a key does NOT mark the stored scans by itself')
  const pre = await rpc(t1, 'rekey_exam_scan_results', { p_result_ids: [k1, k2, k3], p_apply: false })
  check(!pre.error && pre.data.applied === false && pre.data.changed === 3 && pre.data.items.map((x) => Number(x.new_score)).join() === '10,9.5,10' && row(k1).key === null, 'the preview shows the score each sheet would get (10, 9.5, 10) and stores nothing', JSON.stringify(pre.data ?? pre.error).slice(0, 220))
  await refused('applying the new key without a reason', rpc(t1, 'rekey_exam_scan_results', { p_result_ids: [k1], p_apply: true }), 'เหตุผล')
  const ap = await rpc(t1, 'rekey_exam_scan_results', { p_result_ids: [k1, k2, k3], p_apply: true, p_reason: 'เผยแพร่เฉลยหลังสแกน' })
  check(!ap.error && ap.data.changed === 3 && row(k2).key === v1.versionId && Number(row(k2).score) === 9.5 && issues(k2) === '' && logOf(k2).at(-1).action === 'rekey' && Number(logOf(k2).at(-1).new_score) === 9.5, 'applied by the teacher: marked with that version, recorded with the score it produced')
  const conf = await rpc(t1, 'confirm_exam_scan_result', { p_result_id: k3 })
  check(!conf.error, 'one of them is confirmed', conf.error?.message)
  // the key is corrected: question 1 is ข, not ก
  const v2 = await publish(t1, EK, '', draftOf(KEY20.map((a, i) => (i === 0 ? 2 : a))), { base: v1.base, ack: true })
  check(v2.versionId !== v1.versionId && issues(k1) === 'key_outdated' && issues(k2) === 'key_outdated' && Number(row(k1).score) === 10 && Number(row(k2).score) === 9.5 && row(k1).key === v1.versionId,
    'after a corrected key is published the scans SAY they were marked with an older version; their key and scores are not changed', `${issues(k1)} ${row(k1).score} ${row(k2).score}`)
  check(row(k3).state === 'confirmed' && Number(row(k3).score) === 10 && row(k3).key === v1.versionId, 'the confirmed sheet keeps its score and its key version')
  await refused('confirming a sheet marked with an older key without a reason', rpc(t1, 'confirm_exam_scan_result', { p_result_id: k1 }), 'ข้อสังเกต')
  const ap2 = await rpc(t1, 'rekey_exam_scan_results', { p_result_ids: [k1, k2, k3], p_apply: true, p_reason: 'เฉลยถูกแก้ไขหลังสแกน' })
  const st = Object.fromEntries(ap2.data.items.map((x) => [x.id, x.status]))
  check(!ap2.error && ap2.data.changed === 2 && st[k3] === 'confirmed' && Number(row(k1).score) === 9.5 && Number(row(k2).score) === 10 && issues(k1) === '' && row(k1).key === v2.versionId && Number(row(k3).score) === 10,
    're-marking moves the two pending sheets to the new key (10 → 9.5 and 9.5 → 10) and skips the confirmed one', JSON.stringify(ap2.data ?? ap2.error).slice(0, 240))
  const n = await rpc(t1, 'confirm_exam_scan_batch', { p_batch_id: BK })
  check(!n.error && n.data === 2 && [k1, k2].every((i) => row(i).state === 'confirmed'), 'confirming every clean sheet of the batch confirms exactly the 2 that are clean', JSON.stringify(n.data ?? n.error))
  const n1 = await rpc(t1, 'confirm_exam_scan_batch', { p_batch_id: B1 })
  const left = sql(`select count(*) from public.exam_scan_results where batch_id = :'b' and review_state = 'pending' and cardinality(issues) > 0`, { b: B1 })
  check(!n1.error && Number(left) >= 3 && sql(`select count(*) from public.exam_scan_results where batch_id = :'b' and review_state = 'confirmed' and cardinality(array_remove(issues, 'key_outdated')) > 0`, { b: B1 }) === '0', 'in the first batch the bulk confirmation leaves every sheet with a problem or a remark unconfirmed', `confirmed ${n1.data}, still to do ${left}`)
}

head('archived exam: review is read-only')
{
  const BA = await start(t1, EA)
  const ra = await saved(t1, BA, { code: sheetsA[0].code, answers: answersOf(KEY20.map((a, i) => (i === 2 ? -1 : a))) })
  await t1.rpc('set_exam_session_status', { p_exam_id: EA, p_status: 'archived' })
  await refused('correcting a sheet of an archived exam', rpc(t1, 'correct_exam_scan_answers', { p_result_id: ra, p_changes: { 3: 3 }, p_reason: 'ทดสอบ' }), 'เก็บ')
  await refused('confirming a sheet of an archived exam', rpc(t1, 'confirm_exam_scan_result', { p_result_id: ra }), 'เก็บ')
  const pv = await rpc(t1, 'correct_exam_scan_answers', { p_result_id: ra, p_changes: { 3: 3 }, p_reason: null, p_apply: false })
  check(!pv.error && Number(pv.data.new_score) === 10, 'a preview (which stores nothing) still answers', pv.error?.message)
}

head('stored pictures: kept while a result needs them; no deletion by time')
{
  const sum0 = (await rpc(t1, 'exam_scan_storage_summary', { p_exam_id: E1 })).data
  check(sum0 && sum0.files === 3 && sum0.in_use.files === 2 && sum0.unattached.files === 1 && sum0.not_needed.files === 0 && sum0.missing === 0 && sum0.bytes === tinyJpeg.length * 3,
    'the summary counts 3 files: 2 that a result in use needs, 1 that no result points to', JSON.stringify(sum0).slice(0, 260))
  check(sum0.retention.auto_delete === false && sum0.retention.keep_days === null && sum0.retention.approved_at === null, 'the retention setting exists and says: no approved period, no automatic deletion', JSON.stringify(sum0.retention))
  const readers = sql(`select coalesce(string_agg(proname, ',' order by proname), '') from pg_proc where pronamespace = 'public'::regnamespace and prosrc ilike '%exam_scan_retention%'`)
  // the scheduler's table only exists where the scheduler is installed; it cannot be named in a query otherwise
  const jobs = sql(`select to_regclass('cron.job') is null`) === 't' ? '0' : sql(`select count(*)::text from cron.job where command ilike '%exam_scan%' or command ilike '%exam-scans%'`)
  check(readers === 'exam_scan_storage_summary' && jobs === '0', 'nothing acts on that setting: the only function that reads it is the summary, and no scheduled job touches scan pictures', `${readers} / jobs ${jobs}`)
  const asUser = (uid, body) => sql(`begin; set local role authenticated; select set_config('request.jwt.claims', json_build_object('sub', :'u', 'role', 'authenticated')::text, true); select set_config('storage.allow_delete_query', 'true', true); ${body}; commit`, { u: uid }).split('\n').at(-1)
  const del = (uid, p) => asUser(uid, `with d as (delete from storage.objects where bucket_id = 'exam-scans' and name = '${p}' returning 1) select 'deleted=' || count(*) from d`)
  const over = (uid, p) => asUser(uid, `with d as (update storage.objects set metadata = coalesce(metadata, '{}'::jsonb) || '{"x":1}'::jsonb where bucket_id = 'exam-scans' and name = '${p}' returning 1) select 'updated=' || count(*) from d`)
  check(del(T1, P_NOQR) === 'deleted=0' && del(T1, P_PAGE) === 'deleted=0' && over(T1, P_NOQR) === 'updated=0', 'storage policy: the owner can neither delete nor overwrite a picture that a result in use points to (it is needed for looking back)')
  const noAside = await rpc(t1, 'release_exam_scan_images', { p_exam_id: E1, p_reason: 'ทดสอบ', p_release: false })
  check(!noAside.error && noAside.data.released === 0 && JSON.stringify(noAside.data.paths) === JSON.stringify([P_LOOSE]), 'asked what may be deleted now, the server lists only the file no result points to', JSON.stringify(noAside.data ?? noAside.error))
  await rpc(t1, 'set_aside_exam_scan_results', { p_result_ids: [R.page], p_reason: 'ไม่ใช่กระดาษคำตอบ' })
  const sum1 = (await rpc(t1, 'exam_scan_storage_summary', { p_exam_id: E1 })).data
  check(sum1.in_use.files === 1 && sum1.not_needed.files === 1, 'once the blank page is set aside its picture is counted as not needed; the re-read sheet\'s picture is still needed (the set-aside first result shares it)', JSON.stringify(sum1).slice(0, 200))
  check(del(T1, P_PAGE) === 'deleted=0', 'a picture that is not needed is still protected until the teacher releases it')
  await refused('releasing pictures without a reason', rpc(t1, 'release_exam_scan_images', { p_exam_id: E1, p_reason: '', p_release: true }), 'เหตุผล')
  const rel = await rpc(t1, 'release_exam_scan_images', { p_exam_id: E1, p_reason: 'ผลเหล่านี้ไม่ใช้แล้ว', p_release: true })
  check(!rel.error && rel.data.released === 1 && rel.data.paths.slice().sort().join() === [P_PAGE, P_LOOSE].sort().join() && row(R.page).image_removed !== null && row(R.noqr).image_removed === null && logOf(R.page).at(-1).action === 'image_released',
    'releasing marks exactly that one picture (recorded in the history with the reason) and lists the two files that may now be deleted — not the one still in use', JSON.stringify(rel.data ?? rel.error))
  check(del(T2, P_PAGE) === 'deleted=0' && del(U1, P_LOOSE) === 'deleted=0' && del(T1, P_NOQR) === 'deleted=0', 'another teacher and a student still delete nothing; the picture in use is still protected')
  check(del(T1, P_PAGE) === 'deleted=1' && del(T1, P_LOOSE) === 'deleted=1', 'the owner deletes the two released files (policy checked in the database: the local storage server cannot run deletes)')
  const sum2 = (await rpc(t1, 'exam_scan_storage_summary', { p_exam_id: E1 })).data
  check(sum2.files === 1 && sum2.in_use.files === 1 && sum2.missing === 0, 'afterwards one file is left — the one a live result needs — and nothing is reported missing', JSON.stringify(sum2).slice(0, 200))
  for (const [who, c] of [['another teacher', t2], ['a student', s1], ['a signed-out visitor', anon]]) {
    const d = await c.storage.from('exam-scans').download(P_NOQR)
    const s = await c.storage.from('exam-scans').createSignedUrl(P_NOQR, 60)
    check(d.error && s.error, `${who} can neither download nor sign a link to a scan picture`)
  }
  const pub = await fetch(`${API}/storage/v1/object/public/exam-scans/${P_NOQR}`)
  const signed = await t1.storage.from('exam-scans').createSignedUrl(P_NOQR, 60)
  const got = signed.data ? await fetch(signed.data.signedUrl) : null
  check(!pub.ok && got?.ok, 'there is no public address; the owner opens the picture through a short-lived signed link')
}

head('audit trail and the machine record, after everything')
{
  const acts = sql(`select string_agg(distinct action, ',' order by action) from public.exam_audit_log where exam_id in (:'e', :'k', :'s')`, { e: E1, k: EK, s: ES })
  const want = ['scan_answers_corrected', 'scan_result_confirmed', 'scan_student_identified', 'scan_duplicate_resolved', 'scan_set_chosen', 'scan_results_confirmed', 'scan_result_reopened', 'scan_result_restored', 'scan_results_rekeyed', 'scan_results_set_aside', 'scan_sheet_reread', 'scan_images_released']
  check(want.every((w) => acts.includes(w)), 'the exam audit log has an entry for every kind of review decision (12 actions)', acts)
  const kinds = sql(`select string_agg(distinct action, ',' order by action) from public.exam_scan_review_log where exam_id in (:'e', :'k', :'s')`, { e: E1, k: EK, s: ES })
  check(['answer', 'confirm', 'identify', 'image_released', 'rekey', 'reopen', 'reread', 'restore', 'set', 'set_aside', 'use'].every((k) => kinds.split(',').includes(k)), 'the review history holds all eleven kinds of decision', kinds)
  const noActor = sql(`select count(*) from public.exam_scan_review_log where exam_id in (:'e', :'k', :'s') and (actor_id is null or created_at is null)`, { e: E1, k: EK, s: ES })
  check(noActor === '0', 'every history row names who did it and when')
  const changed = Object.entries(R).filter(([k, i]) => machine0[k] && row(i).machine !== machine0[k]).map(([k]) => k)
  check(changed.length === 0, `RAW DETECTION PRESERVED: the machine record of all ${Object.keys(machine0).length} original results is identical to what was stored at scan time, after ${sql(`select count(*) from public.exam_scan_review_log where exam_id = :'e'`, { e: E1 })} recorded decisions`, changed.join())
  check(sideEffects() === before, 'nothing was written to sgs_scores, assignment_submissions or notifications', `${before} → ${sideEffects()}`)
}

if (process.env.DB_ONLY === '1') {
  console.log('\n(DB_ONLY=1: the browser part was skipped)')
} else {
  // ── files for the browser: made by the app's own generator; none is a scan of real paper ─────
  head('files: generated answer sheets (no real paper is involved)')
  const text = { school: 'โรงเรียนตัวอย่าง (ข้อมูลทดสอบ)', examTitle: 'สอบกลางภาค 40 ข้อ', subject: 'สังคมศึกษา ส31902', term: 'ภาคเรียนที่ 2 ปีการศึกษา 2569', score: '20 คะแนน' }
  const filledOf = (marks) => Object.fromEntries(marks.map((m, i) => [i + 1, m > 0 ? [m - 1] : m === -1 ? [KEY40[i] - 1, KEY40[i] % 4] : []]))
  const sheetOf = (i, marks) => ({ code: uiA[i].code, kind: 'personalized', studentName: `ทดลอง${i + 1} ตรวจทานหนึ่ง`, studentCode: `71${String(i + 1).padStart(3, '0')}`, classroomName: 'ม.4/1 ทดสอบตรวจทาน', number: i + 1, setLabel: null, filled: filledOf(marks) })
  const pdf = async (sheets, paper) => (await app.renderSheetsPdf({ geometry: G40, spec: S40, text, paper, fonts, qrCreate: QRCode.create, sheets })).bytes
  const M = {
    s0: KEY40,                                               // all correct → 20
    s1: KEY40.map((a, i) => (i === 2 ? -1 : a)),             // question 3 has two marks → the teacher decides
    s2: KEY40.map((a, i) => (i === 4 ? a % 4 + 1 : a)),      // one wrong → 19.5 (the photo whose QR is unreadable)
    s3: KEY40.map((a, i) => (i % 10 === 9 ? a % 4 + 1 : a)), // four wrong → 18
    s3again: KEY40,                                          // the same student's sheet scanned again → 20
    s4: KEY40.map((a, i) => (i === 6 ? 0 : a)),              // question 7 left blank → 19.5
  }
  const pdfMain = join(FILES, 'room-a-four-students-a4-two-up.pdf')
  writeFileSync(pdfMain, await pdf([sheetOf(0, M.s0), sheetOf(1, M.s1), sheetOf(3, M.s3), sheetOf(4, M.s4)], 'a4x2'))
  const pdfDup = join(FILES, 'student-4-scanned-again-a5.pdf')
  writeFileSync(pdfDup, await pdf([sheetOf(3, M.s3again)], 'a5'))
  const photoNoQr = join(FILES, 'simulated-photo-qr-covered.png')
  {
    const mat = app.synth.drawSheet(cv, { geometry: G40, code: uiA[2].code, page: 1, ink: 'pencil', fills: Object.fromEntries(M.s2.map((m, i) => [i + 1, [{ c: m - 1, kind: 'full' }]])) }, QRCode.create)
    try {
      const q = app.qrQuietRect(G40); const S = mat.cols / G40.sheet.width
      cv.rectangle(mat, new cv.Point(Math.round(q.x * S), Math.round(q.y * S)), new cv.Point(Math.round((q.x + q.w) * S), Math.round((q.y + q.h) * S)), new cv.Scalar(255, 255, 255, 255), -1)
      writeFileSync(photoNoQr, png(app.synth.capture(cv, [mat], { layout: 'a5', rotate: 0, skewDeg: 1, perspective: 0, blur: 0.3, light: 'normal', noise: 1, pxPerMm: 8.6, desk: false, seed: 3 })))
    } finally { mat.delete() }
  }
  const blankPng = join(FILES, 'blank-page.png')
  writeFileSync(blankPng, png({ width: 1240, height: 1754, data: new Uint8ClampedArray(1240 * 1754 * 4).fill(250) }))
  check(true, 'written: a 2-page A4 PDF (4 students), an A5 PDF (one of them again), a SIMULATED photo with the QR covered, a blank page')

  head('build: the app as teachers get it')
  const buildEnv = { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }
  const outDir = join(cache, 'dist')
  execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], { cwd: root, env: buildEnv, stdio: ['ignore', 'ignore', 'inherit'] })
  check(true, 'the app builds')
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
  // waits for the page to settle first (a click before the app has started submits nothing) and tries
  // again if the sign-in did not move on — the same helper as the score-centre and gradebook suites
  const loginAt = async (page, path, who) => {
    await page.goto(`${WEB}${path}`)
    await page.waitForLoadState('networkidle').catch(() => undefined)
    for (let attempt = 0; attempt < 3; attempt++) {
      await page.locator('input[type="email"]').fill(email(who))
      await page.locator('input[type="password"]').fill(password)
      await page.locator('form button[type="submit"]').click()
      const moved = await page.waitForURL((u) => !/\/(student\/)?login/.test(u.pathname), { timeout: 20000 }).then(() => true, () => false)
      if (moved) return
      await sleep(5000)
    }
  }
  const tid = (page, t) => page.getByTestId(t)
  const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  const statText = async (page, name) => (await tid(page, `review-stat-${name}`).innerText()).replace(/\s+/g, ' ')
  const stat = async (page, name) => Number((await statText(page, name)).match(/(\d+(?:\.\d+)?)/)?.[1])
  const uiRows = () => JSON.parse(sql(`select coalesce(json_agg(row_to_json(x) order by x.created_at, x.id), '[]') from (select id, student_id as scanned_student, resolved_student_id as student, status, problem, issues, open_count as open, review_state as state, reviewed_score as score, preliminary_score as machine_score, corrected, source_name as source, reread_of, batch_id as batch, image_path as image, created_at, ${MACHINE} as machine from public.exam_scan_results where exam_id = :'e') x`, { e: UI }))
  const one = (i) => uiRows().find((r) => r.id === i)
  const waitRow = async (i, test, label, ms = 30000) => { const end = Date.now() + ms; for (;;) { const r = one(i); if (r && test(r)) return r; if (Date.now() > end) throw new Error(`timed out: ${label} — ${JSON.stringify(r).slice(0, 300)}`); await sleep(400) } }
  const workspace = async (page, resultId = null) => {
    await page.waitForFunction((want) => { const w = document.querySelector('[data-testid="review-workspace"]'); return w && (!want || w.getAttribute('data-result') === want) }, resultId, { timeout: 30000 })
  }
  const pictureShown = (page) => page.waitForFunction(() => { const i = document.querySelector('[data-testid="viewer-image"]'); return i && i.complete && i.naturalWidth > 1000 }, null, { timeout: 30000 })
  const giveReason = async (page, dialog, textReason = null) => {
    const d = tid(page, dialog)
    await d.waitFor({ timeout: 10000 })
    if (textReason) await d.getByTestId('reason-text').fill(textReason); else await d.getByTestId('reason-preset').first().click()
    await d.getByTestId('reason-confirm').click()
    await d.waitFor({ state: 'hidden', timeout: 20000 })
  }
  // the test works faster than a person: old confirmations are closed before a picture is taken
  const shot = async (page, name, opts = {}) => {
    // (a scripted click, not a pointer press: pressing outside an open dialog would close the dialog)
    await page.evaluate(() => document.querySelectorAll('[role="status"] button[aria-label="ปิด"]').forEach((b) => b.click()))
    await sleep(150)
    await page.screenshot({ path: join(SHOTS, name), ...opts })
  }
  let browser
  try {
    for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
    browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
    const page = watch(await ctx.newPage(), 'teacher')
    await loginAt(page, '/login', 't1')
    await page.waitForURL(/teacher\/dashboard/, { timeout: 30000 })

    head('browser: scanning the generated files, then going to review')
    await page.goto(`${WEB}/teacher/exams/scan?exam=${UI}`)
    await tid(page, 'scan-page').waitFor({ timeout: 30000 })
    await tid(page, 'scan-file-input').setInputFiles([pdfMain, pdfDup, photoNoQr, blankPng])
    await page.waitForFunction(() => { const items = [...document.querySelectorAll('[data-testid="scan-queue-item"]')]; return items.length >= 4 && items.every((i) => ['done', 'error', 'cancelled'].includes(i.getAttribute('data-state'))) && !document.querySelector('[data-testid="scan-cancel"]') }, null, { timeout: 240000 })
    await sleep(1500)
    const scanned = uiRows()
    const of = (s, n = 0) => scanned.filter((r) => r.scanned_student === s)[n]
    const R0 = of(A[0]); const R1 = of(A[1]); const R3 = of(A[3], 0); const R3b = of(A[3], 1); const R4 = of(A[4])
    const RQ = scanned.find((r) => r.problem === 'no_qr'); const RB = scanned.find((r) => r.problem === 'no_sheet')
    check(scanned.length === 7 && R0 && R1 && R3 && R3b && R4 && RQ && RB, 'seven results are stored: four sheets from the PDF, the sheet scanned again, the photo without a readable QR, and the blank page', scanned.map((r) => `${r.status}/${r.problem}`).join(' '))
    check(Number(R0.score) === 20 && R0.issues.length === 0 && Number(R3.score) === 18 && Number(R4.score) === 19.5 && R4.issues.length === 0, 'the sheets that were read completely carry their preliminary score and need nothing (20, 18, 19.5)', `${R0.score}/${R3.score}/${R4.score}`)
    check(R1.issues.join() === 'answers' && R1.open === 1 && R1.state === 'pending', 'the sheet with two marks on question 3 waits for the teacher: 1 open question', JSON.stringify(R1.issues))
    check(R3.issues.includes('duplicate') && R3b.issues.includes('duplicate'), 'both scans of the same student are flagged as duplicates; neither is chosen automatically', `${R3.issues} | ${R3b.issues}`)
    check(RQ.status === 'unreadable' && RQ.issues.includes('identity') && RQ.student === null && RQ.score === null, 'the photo whose QR cannot be read has no student and no score', JSON.stringify(RQ.issues))
    const BATCH = R0.batch
    const machine = Object.fromEntries(scanned.map((r) => [r.id, r.machine]))
    await tid(page, 'scan-to-review').click()
    await tid(page, 'review-hub').waitFor({ timeout: 20000 })
    check(await tid(page, 'hub-batch').count() === 1, 'the review page of the exam lists the scan batch')
    await shot(page, '01-desktop-review-hub.png')
    await tid(page, 'hub-open-batch').first().click()
    await tid(page, 'review-page').waitFor({ timeout: 20000 })
    await tid(page, 'review-list').waitFor({ timeout: 20000 })

    head('browser: the review dashboard')
    {
      const nav = await page.locator('[data-testid="exam-studio-nav"] a').allInnerTexts()
      check(!nav.find((t) => t.includes('ตรวจทานผล')).includes('เร็ว ๆ นี้') && !nav.find((t) => t.includes('วิเคราะห์ผลสอบ')).includes('เร็ว ๆ นี้'), 'ตรวจทานผล is open in the Studio menu (วิเคราะห์ผลสอบ opened in Phase 11.11, จัดการคะแนน in 11.8)')
      check(new URL(page.url()).pathname === `/teacher/exams/scan/${BATCH}/review`, 'the dashboard is at /teacher/exams/scan/:batchId/review', page.url())
      const s = { total: await stat(page, 'total'), qr: await stat(page, 'qr'), dup: await stat(page, 'duplicates'), unreadable: await stat(page, 'unreadable'), todo: await stat(page, 'todo') }
      check(s.total === 7 && s.qr === 1 && s.dup === 2 && s.unreadable === 2, 'the cards count 7 sheets, 1 with a QR problem, 2 duplicates, 2 unreadable', JSON.stringify(s))
      check((await statText(page, 'reviewed')).includes('0 / 7') && (await statText(page, 'score')).includes('19.38'), 'reviewed so far 0 / 7; the preliminary average is of the 4 sheets that have a score', `${await statText(page, 'reviewed')} | ${await statText(page, 'score')}`)
      check((await tid(page, 'review-page-note').innerText()).includes('ผลเบื้องต้น'), 'the page says the scores are preliminary and private')
      check(await tid(page, 'review-row').count() === 7, 'the list shows all seven sheets')
      await shot(page, '02-desktop-review-dashboard.png', { fullPage: true })
      await tid(page, 'review-list').scrollIntoViewIfNeeded()
      await shot(page, '02b-desktop-review-list.png')
      await tid(page, 'filter-text').fill('71002')
      check(await tid(page, 'review-row').count() === 1 && (await tid(page, 'review-row').first().getAttribute('data-id')) === R1.id, 'searching by student code narrows the list to that student')
      await tid(page, 'filter-text').fill('')
      await tid(page, 'filter-problems').selectOption('1')
      check(await tid(page, 'review-row').count() === 1, 'filtering by "at least 1 problem question" leaves the one sheet with an open question')
      await tid(page, 'filter-problems').selectOption('0')
      await tid(page, 'filter-room').selectOption(f.roomB)
      check(await tid(page, 'review-no-match').isVisible(), 'filtering by a room with no scanned sheet shows "no sheet matches"')
      await tid(page, 'filter-room').selectOption('')
    }

    head('browser: split screen — the picture tools change the view only')
    await tid(page, 'start-answers').click()
    await workspace(page, R1.id)
    await pictureShown(page)
    {
      check((await tid(page, 'review-student').innerText()).includes('ทดลอง2') && (await tid(page, 'review-code').innerText()).includes('71002') && (await tid(page, 'review-room').innerText()).includes('ม.4/1'), 'the right panel names the student, the code and the room read from the QR')
      check((await tid(page, 'review-position').innerText()).includes('ใบที่ 1 จาก 1'), 'the queue of sheets with open questions has one sheet', await tid(page, 'review-position').innerText())
      check((await tid(page, 'review-key').innerText()).includes('เวอร์ชัน') && (await tid(page, 'review-confidence').innerText()).includes('%'), 'key version and the reader\'s confidence are shown')
      const z0 = await tid(page, 'viewer-zoom').innerText()
      const pressed = (t) => tid(page, t).getAttribute('aria-pressed')
      const fitAtStart = await pressed('viewer-fit-page')
      await tid(page, 'viewer-zoom-in').click(); await tid(page, 'viewer-zoom-in').click()
      const z1 = await tid(page, 'viewer-zoom').innerText()
      const fitAfterZoom = await pressed('viewer-fit-page')
      await tid(page, 'viewer-zoom-out').click()
      const z2 = await tid(page, 'viewer-zoom').innerText()
      await tid(page, 'viewer-rotate').click()
      const rot = await tid(page, 'viewer-stage').getAttribute('data-rot')
      // turned on its side the sheet is taller than the pane: fitting the width shows it larger than fitting the page
      await tid(page, 'viewer-fit-width').click()
      const zw = await tid(page, 'viewer-zoom').innerText()
      await tid(page, 'viewer-fit-page').click()
      const zp = await tid(page, 'viewer-zoom').innerText()
      await tid(page, 'viewer-rotate').click(); await tid(page, 'viewer-rotate').click(); await tid(page, 'viewer-rotate').click()
      const rotBack = await tid(page, 'viewer-stage').getAttribute('data-rot')
      const zEnd = await tid(page, 'viewer-zoom').innerText()
      check(fitAtStart === 'true' && fitAfterZoom === 'false' && parseInt(z1) > parseInt(z0) && parseInt(z2) < parseInt(z1) && rot === '90' && rotBack === '0' && parseInt(zw) > parseInt(zp) && zEnd === z0,
        'zoom in and out, rotate 90° (and back), fit to width and fit to page all work', `${z0} → ${z1} → ${z2}, rot ${rot}/${rotBack}, turned: width ${zw} / page ${zp}, back ${zEnd}`)
      const has = async (t) => await tid(page, t).count() > 0
      const before = [await has('overlay-answers'), await has('overlay-bubbles'), await has('overlay-marks'), await has('overlay-qr')]
      await tid(page, 'viewer-layer-bubbles').click(); await tid(page, 'viewer-layer-marks').click(); await tid(page, 'viewer-layer-qr').click()
      const on = [await has('overlay-answers'), await has('overlay-bubbles'), await has('overlay-marks'), await has('overlay-qr')]
      check(before.join() === 'true,false,false,false' && on.join() === 'true,true,true,true', 'overlays: read answers are shown at first; bubble positions, corner marks and the QR area can be switched on', `${before} → ${on}`)
      await shot(page, '03-desktop-split-screen-overlays.png')
      await tid(page, 'viewer-layer-answers').click()
      check(!(await has('overlay-answers')), 'the detection overlay can be hidden')
      await tid(page, 'viewer-layer-answers').click(); await tid(page, 'viewer-layer-bubbles').click(); await tid(page, 'viewer-layer-qr').click(); await tid(page, 'viewer-layer-marks').click()
      const src = await tid(page, 'viewer-image').getAttribute('src')
      check(/\/storage\/v1\/object\/sign\/exam-scans\//.test(src) && /token=/.test(src), 'the picture comes from private storage through a signed link')
      check(await tid(page, 'viewer-download').isVisible(), 'the owner can download the picture')
      check(one(R1.id).machine === machine[R1.id] && logOf(R1.id).length === 0, 'after all of that the machine record is byte-for-byte the same and nothing was logged — viewing is not editing')
    }

    head('browser: correcting an answer by hand')
    {
      const open = page.locator('[data-testid="question-row"][data-open="yes"]')
      check(await open.count() === 1 && (await open.first().getAttribute('data-q')) === '3' && (await open.first().getByTestId('question-read').innerText()).includes('มากกว่าหนึ่ง'), 'the table shows question 3 as "more than one mark" — not turned into an answer by the system')
      check(await tid(page, 'review-confirm').isDisabled() && await tid(page, 'review-blocked').isVisible(), 'the sheet cannot be confirmed while a question is still open')
      const crop = await open.first().getByTestId('question-crop').count()
      check(crop === 1, 'the row shows the picture of that question\'s bubbles')
      await open.first().getByTestId('question-focus').click()
      check(await tid(page, 'overlay-focus').count() === 1, 'choosing the question highlights it on the sheet')
      await page.locator('[data-testid="question-row"][data-q="3"]').getByTestId('answer-3').click()
      await tid(page, 'score-after').waitFor({ timeout: 15000 })
      const before = await tid(page, 'score-before').innerText(); const after = await tid(page, 'score-after').innerText()
      check(after === '20' && one(R1.id).corrected === null && logOf(R1.id).length === 0, `the score preview comes from the server (${before} → ${after}) and stores nothing`, `${before} → ${after}`)
      await shot(page, '04-desktop-manual-correction.png')
      await tid(page, 'correction-save').click()
      const r = await waitRow(R1.id, (x) => x.corrected && x.corrected['3'] === 3, 'correction saved')
      const log = logOf(R1.id)
      check(Number(r.score) === 20 && r.issues.length === 0 && r.machine === machine[R1.id], 'saved: the reviewed score is 20, nothing is open, and the machine record is unchanged')
      check(log.length === 1 && log[0].action === 'answer' && log[0].question_index === 3 && log[0].original && log[0].actor_id === T1 && (log[0].reason ?? '').length >= 3 && Number(log[0].new_score) === 20, 'the history row keeps the original reading, the new answer, the reason, who and when, and the score before and after', JSON.stringify(log[0]).slice(0, 300))
      await page.waitForFunction(() => !document.querySelector('[data-testid="review-confirm"]')?.hasAttribute('disabled'), null, { timeout: 15000 })
      check((await tid(page, 'review-score').innerText()).includes('20') && (await tid(page, 'review-machine-score').innerText()).trim().startsWith('–'), 'the panel shows the machine\'s score (none) beside the score after review (20)', `${await tid(page, 'review-machine-score').innerText()} | ${await tid(page, 'review-score').innerText()}`)
      await tid(page, 'review-confirm').click()
      await page.locator('[data-testid="review-state"][data-state="confirmed"]').waitFor({ timeout: 15000 })
      check(one(R1.id).state === 'confirmed' && await tid(page, 'question-locked').isVisible() && await tid(page, 'answer-1').count() === 0, 'confirmed: the sheet is locked and offers no answer buttons')
      await tid(page, 'review-reopen').click()
      await giveReason(page, 'reopen-dialog', 'ตรวจข้อ 3 อีกครั้ง')
      await page.locator('[data-testid="review-state"][data-state="pending"]').waitFor({ timeout: 15000 })
      check(one(R1.id).state === 'pending' && logOf(R1.id).some((l) => l.action === 'reopen' && l.reason === 'ตรวจข้อ 3 อีกครั้ง'), 'reopening needs a reason and is recorded')
      await tid(page, 'review-confirm').click()
      await page.locator('[data-testid="review-state"][data-state="confirmed"]').waitFor({ timeout: 15000 })
      await page.locator('[data-testid="review-log"] summary').click()
      check(await tid(page, 'log-row').count() === 4, 'the sheet\'s history lists its four decisions (answer, confirm, reopen, confirm)', String(await tid(page, 'log-row').count()))
      await tid(page, 'review-back').click()
      await tid(page, 'review-page').waitFor({ timeout: 15000 })
    }

    head('browser: a sheet whose QR cannot be read — the teacher names the student')
    {
      await tid(page, 'start-qr').click()
      await workspace(page, RQ.id)
      await pictureShown(page)
      check((await tid(page, 'review-student').innerText()).includes('ยังไม่ระบุ') && await tid(page, 'review-no-answers').isVisible() && await tid(page, 'review-confirm').isDisabled(), 'no student, no answers, cannot be confirmed')
      await tid(page, 'issue-identify').click()
      await tid(page, 'identify-dialog').waitFor({ timeout: 10000 })
      await tid(page, 'identify-search').fill('ทดลอง')
      await tid(page, 'identify-count').waitFor({ timeout: 15000 })
      check(await tid(page, 'identify-option').count() === 9 && await tid(page, 'identify-preview').count() === 0, 'a name that fits nine students lists them and picks nobody: the teacher must choose', String(await tid(page, 'identify-option').count()))
      await tid(page, 'identify-search').fill('ของครูอีกคน')
      check(await tid(page, 'identify-none').isVisible(), 'a student of another teacher\'s room cannot be found here')
      await tid(page, 'identify-search').fill('71003')
      check(await tid(page, 'identify-option').count() === 1, 'the student code finds exactly one student')
      await tid(page, 'identify-option').first().click()
      const preview = await tid(page, 'identify-preview').innerText()
      check(preview.includes('ทดลอง3') && preview.includes('71003') && preview.includes('ม.4/1') && one(RQ.id).student === null, 'the identity is shown for confirmation first (name, code, room, number); nothing is stored yet', preview.replace(/\s+/g, ' '))
      await shot(page, '05-desktop-identify-student.png')
      await tid(page, 'identify-confirm').click()
      // the stored picture is read again in the browser; the answers arrive as a NEW result
      await page.waitForFunction((old) => { const w = document.querySelector('[data-testid="review-workspace"]'); return w && w.getAttribute('data-result') !== old }, RQ.id, { timeout: 120000 })
      const NEW = await tid(page, 'review-workspace').getAttribute('data-result')
      const n = await waitRow(NEW, (x) => x.score !== null, 're-read result marked')
      const o = one(RQ.id)
      check(n.reread_of === RQ.id && n.student === A[2] && Number(n.score) === 19.5 && n.open === 0, 'the picture was read again for that student: 19.5 (one wrong answer, as drawn) — stored as a new result', JSON.stringify({ s: n.score, i: n.issues }))
      check(o.state === 'set_aside' && o.machine === machine[RQ.id] && o.image === n.image, 'the first result is kept as history with its machine record untouched; both point to the same stored picture')
      const lg = logOf(RQ.id).map((l) => l.action).concat(logOf(NEW).map((l) => l.action))
      check(lg.includes('identify') && lg.includes('reread') && logOf(RQ.id).find((l) => l.action === 'identify').actor_id === T1, 'identifying by hand and the re-read are both in the history, with the teacher\'s name', lg.join())
      await pictureShown(page)
      check((await tid(page, 'review-student').innerText()).includes('ทดลอง3') && (await tid(page, 'review-score').innerText()).includes('19.5'), 'the workspace now shows the student and the score')
      await shot(page, '06-desktop-after-identify-and-reread.png')
      const soft = n.issues.length > 0
      await tid(page, 'review-confirm').click()
      if (soft) await giveReason(page, 'exception-dialog')
      await page.locator('[data-testid="review-state"][data-state="confirmed"]').waitFor({ timeout: 15000 })
      check(one(NEW).state === 'confirmed', `the re-read sheet is confirmed${soft ? ' (with a stated reason, because the picture had a remark)' : ''}`)
      await tid(page, 'review-back').click()
      await tid(page, 'review-page').waitFor({ timeout: 15000 })
    }

    head('browser: the same student scanned twice — the teacher chooses')
    {
      await tid(page, 'start-duplicate').click()
      await workspace(page)
      const here = await tid(page, 'review-workspace').getAttribute('data-result')
      const other = here === R3.id ? R3b.id : R3.id
      check([R3.id, R3b.id].includes(here) && await tid(page, 'duplicate-row').count() === 2 && await tid(page, 'review-confirm').isDisabled(), 'both scans are listed side by side, and neither can be confirmed before one is chosen')
      await pictureShown(page)
      await shot(page, '07-desktop-duplicate-sheets.png')
      await tid(page, 'duplicate-use').click()
      await giveReason(page, 'use-dialog')
      const kept = await waitRow(here, (x) => !x.issues.includes('duplicate'), 'duplicate resolved')
      const dropped = one(other)
      check(dropped.state === 'set_aside' && dropped.machine === machine[other] && uiRows().length === 8, 'the other scan is set aside, not deleted: all 8 results are still stored')
      check(kept.state === 'pending' && kept.issues.length === 0, 'the chosen sheet is ready to confirm; the student is counted once')
      await tid(page, 'review-back').click()
      await tid(page, 'review-page').waitFor({ timeout: 15000 })
      check(await stat(page, 'duplicates') === 0, 'the dashboard no longer counts a duplicate')
    }

    const signedIn = await ctx.storageState()
    head('browser: phone (390 px) — picture on top, answers below, a correction with one hand')
    {
      const c = await browser.newContext({ storageState: signedIn, viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
      const p = watch(await c.newPage(), 'phone')
      await p.goto(`${WEB}/teacher/exams/scan/${BATCH}/review?sheet=${R4.id}`)
      await workspace(p, R4.id)
      await pictureShown(p)
      check(await tid(p, 'review-viewer').isVisible() && !(await tid(p, 'review-info').isVisible()), 'the picture is shown first; the answers are one tap away')
      await shot(p, '08-mobile-picture.png')
      await p.getByRole('radio', { name: /คำตอบและการตัดสิน/ }).click()
      check(await tid(p, 'review-info').isVisible() && !(await tid(p, 'review-viewer').isVisible()), 'switching to the answers hides the picture')
      await p.getByRole('radio', { name: /ทุกข้อ/ }).click()
      const q7 = p.locator('[data-testid="question-row"][data-q="7"]')
      await q7.scrollIntoViewIfNeeded()
      await q7.getByTestId('question-edit').click()
      const box = await q7.getByTestId('answer-3').boundingBox()
      check(box && box.height >= 40 && box.width >= 40, 'the answer buttons are at least 40 px — large enough for a thumb', JSON.stringify(box))
      await q7.getByTestId('answer-3').click()
      await tid(p, 'score-after').waitFor({ timeout: 15000 })
      check((await tid(p, 'score-before').innerText()) === '19.5' && (await tid(p, 'score-after').innerText()) === '20', 'the preview shows 19.5 → 20 for the blank question the teacher now reads as ค')
      await shot(p, '09-mobile-correction.png')
      await tid(p, 'correction-reason').selectOption({ index: 1 })
      await tid(p, 'correction-save').click()
      const r = await waitRow(R4.id, (x) => x.corrected && x.corrected['7'] === 3, 'phone correction saved')
      check(Number(r.score) === 20 && Number(r.machine_score) === 19.5 && r.machine === machine[R4.id], 'saved from the phone: reviewed 20, the machine\'s 19.5 is still on record')
      check(!(await sideways(p)), 'no sideways scrolling on the phone')
      await p.getByRole('radio', { name: /ภาพกระดาษ/ }).click()
      check(await tid(p, 'review-viewer').isVisible(), 'and back to the picture')
      await c.close()
    }

    head('browser: six widths')
    for (const w of [360, 390, 768, 1024, 1440, 1920]) {
      const c = await browser.newContext({ storageState: signedIn, viewport: { width: w, height: w < 800 ? 800 : 900 }, isMobile: w < 768, hasTouch: w < 768 })
      const p = watch(await c.newPage(), `w${w}`)
      await p.goto(`${WEB}/teacher/exams/scan/${BATCH}/review`)
      await tid(p, 'review-list').waitFor({ timeout: 30000 })
      const dash = await sideways(p)
      if (w === 768) await shot(p, '10-tablet-768-dashboard.png', { fullPage: true })
      await p.goto(`${WEB}/teacher/exams/scan/${BATCH}/review?sheet=${R0.id}`)
      await workspace(p, R0.id)
      await pictureShown(p)
      const ws = await sideways(p)
      if (w === 1024) await shot(p, '11-desktop-1024-workspace.png')
      check(!dash && !ws, `${w} px: dashboard and workspace fit without sideways scrolling`)
      await c.close()
    }

    head('browser: finishing the batch')
    {
      await page.reload()
      await tid(page, 'review-list').waitFor({ timeout: 30000 })
      await tid(page, 'drop-pages').click()
      await giveReason(page, 'drop-dialog')
      await waitRow(RB.id, (x) => x.state === 'set_aside', 'blank page set aside')
      check(one(RB.id).machine === machine[RB.id], 'the page without an answer sheet is kept as history, not deleted')
      const clean = uiRows().filter((r) => r.state === 'pending' && r.issues.length === 0).length
      await page.waitForFunction((n) => (document.querySelector('[data-testid="confirm-clean"]')?.textContent ?? '').includes(`(${n})`), clean, { timeout: 15000 })
      await tid(page, 'confirm-clean').click()
      await page.getByRole('button', { name: 'ยืนยันทั้งหมด' }).click()
      await page.waitForFunction(() => (document.querySelector('[data-testid="review-stat-reviewed"]')?.textContent ?? '').replace(/\s+/g, ' ').includes('8 / 8'), null, { timeout: 20000 })
      const end = uiRows()
      check(clean === 3 && end.filter((r) => r.state === 'confirmed').length === 5 && end.filter((r) => r.state === 'set_aside').length === 3 && end.every((r) => r.state !== 'pending'), '"confirm every complete sheet" confirmed the 3 remaining clean sheets: 5 confirmed, 3 kept as history, none waiting', end.map((r) => r.state).join())
      const perStudent = sql(`select count(*) || '/' || count(distinct resolved_student_id) from public.exam_scan_results where exam_id = :'e' and review_state = 'confirmed'`, { e: UI })
      check(perStudent === '5/5', 'five students, five confirmed results: nobody is counted twice', perStudent)
      await shot(page, '12-desktop-review-finished.png', { fullPage: true })
      const changed = end.filter((r) => machine[r.id] && r.machine !== machine[r.id]).length
      check(changed === 0, 'RAW DETECTION PRESERVED in the browser run: all 7 scanned records are identical to what the scanner stored')
    }

    head('browser: stored pictures and the history page')
    {
      await page.goto(`${WEB}/teacher/exams/review?exam=${UI}`)
      await tid(page, 'hub-storage').waitFor({ timeout: 20000 })
      const st = { files: await tid(page, 'storage-files').innerText(), use: await tid(page, 'storage-in-use').innerText(), free: await tid(page, 'storage-not-needed').innerText(), keep: await tid(page, 'storage-retention').innerText() }
      check(/7/.test(st.files) && /5/.test(st.use) && /2/.test(st.free), 'the storage card counts 7 pictures: 5 that a result in use needs and 2 that no longer are needed', JSON.stringify(st).replace(/\s+/g, ' ').slice(0, 300))
      check(st.keep.includes('ยังไม่') && !/\d+\s*วัน/.test(st.keep), 'it says no retention period has been approved — nothing is deleted by time', st.keep.replace(/\s+/g, ' '))
      await tid(page, 'storage-delete').click()
      await tid(page, 'storage-dialog').waitFor({ timeout: 10000 })
      await shot(page, '13-desktop-storage-delete-dialog.png')
      check((await tid(page, 'storage-dialog').innerText()).includes('2') && await tid(page, 'storage-dialog').getByTestId('reason-confirm').isDisabled(), 'deleting asks for confirmation with a reason, and names how many files (2); it was NOT carried out here — the local storage server cannot delete')
      await page.keyboard.press('Escape')
      await tid(page, 'hub-history').click()
      await tid(page, 'history-page').waitFor({ timeout: 20000 })
      await tid(page, 'history-table').waitFor({ timeout: 20000 })
      const rowsShown = await tid(page, 'history-row').count()
      const inDb = Number(sql(`select count(*) from public.exam_scan_review_log where exam_id = :'e'`, { e: UI }))
      check(rowsShown === inDb && inDb >= 10 && (await tid(page, 'history-table').innerText()).includes('ครูทดสอบ ตรวจทาน'), `the history page lists every decision of this exam (${inDb}) with who made it`, `${rowsShown}/${inDb}`)
      await shot(page, '14-desktop-review-history.png', { fullPage: true })
    }

    head('browser: other people')
    {
      const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } })
      const p2 = watch(await c2.newPage(), 'other teacher')
      await loginAt(p2, '/login', 't2')
      await p2.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
      await p2.goto(`${WEB}/teacher/exams/scan/${BATCH}/review`)
      await tid(p2, 'review-batch-missing').waitFor({ timeout: 20000 })
      await p2.goto(`${WEB}/teacher/exams/scan/${BATCH}/review?sheet=${R0.id}`)
      await tid(p2, 'review-batch-missing').waitFor({ timeout: 20000 })
      await p2.goto(`${WEB}/teacher/exams/history?exam=${UI}`)
      await sleep(2500)
      check(await tid(p2, 'history-row').count() === 0 && !(await p2.content()).includes('ทดลอง2'), 'another teacher who types the address sees "no such batch" — no sheet, no student name, no history')
      await c2.close()
      const c3 = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })
      const p3 = watch(await c3.newPage(), 'student')
      await loginAt(p3, '/student/login', 's1')
      await p3.waitForURL(/student\//, { timeout: 30000 })
      await p3.goto(`${WEB}/teacher/exams/scan/${BATCH}/review?sheet=${R0.id}`)
      await sleep(2500)
      check(!new URL(p3.url()).pathname.startsWith('/teacher') && await tid(p3, 'review-workspace').count() === 0, 'a student who types the address is sent away from the teacher area', p3.url())
      await c3.close()
    }

    head('browser: after everything')
    check(errors.length === 0, 'no page error and no console error in any window', errors.slice(0, 4).join(' | '))
    check(sideEffects() === before, 'nothing was written to sgs_scores, assignment_submissions or notifications', `${before} → ${sideEffects()}`)
    await ctx.close()
  } catch (e) {
    check(false, 'the browser part ran to the end', String(e?.stack ?? e).slice(0, 900))
  } finally {
    await browser?.close().catch(() => undefined)
    try { process.kill(-vite.pid) } catch { /* already gone */ }
  }
  console.log(`\nscreenshots: ${SHOTS}`)
}
const failed = results.filter((r) => !r).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed ? 1 : 0)
