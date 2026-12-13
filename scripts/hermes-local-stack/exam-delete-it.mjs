#!/usr/bin/env node
// Smart Exam Studio — permanent delete of an exam (migration 0057). DEV ONLY, invented data only.
//
//   STACK_STORAGE=1 bash scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/exam-delete-it.mjs [screenshot-dir]      (DB_ONLY=1 skips the browser)
//
// What is proved, on the local stack with real storage:
//   * the preview counts every kind of record and every stored file of the exam, and says what is kept
//   * a delete needs the owner and the exact title or the word DELETE; another teacher, a signed-out
//     visitor and a wrong confirmation change nothing
//   * a score publication or a score saved to the gradebook blocks the delete (the teacher cannot override)
//   * the delete removes every record of the exam, in one transaction (a forced failure halfway leaves
//     everything), and the browser then removes exactly the exam's files — another exam's files,
//     templates, students, classrooms, sgs_scores and assignment_submissions are untouched
//   * one minimal audit row is kept (no content, no scores, no student data), readable by its owner only,
//     never editable or deletable; a repeated or simultaneous request returns the first result
//   * files left behind (a failed storage call) are reported by the server and removed by a retry
//   * the page: buttons on the list and the archive, the preview, the typed confirmation, the result
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { deflateSync } from 'node:zlib'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/exam-delete-shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54967
const WEB = `http://127.0.0.1:${PORT}`
const sql = (statement, vars = {}) => {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it']
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  return execFileSync('psql', args, { input: `${statement};\n`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
}
const results = []
const check = (ok, label, detail = '') => {
  results.push(Boolean(ok))
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok || !detail ? '' : `  → ${detail}`}`)
}
const head = (t) => console.log(`\n── ${t}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const id = () => randomUUID()
const count = (t, where = 'true', vars = {}) => Number(sql(`select count(*) from ${t.includes('.') ? t : `public.${t}`} where ${where}`, vars))

// the app's own sheet geometry and written-document model, bundled for node
const root = new URL('../../', import.meta.url).pathname
const cache = join(root, 'node_modules/.cache/delete-it')
mkdirSync(cache, { recursive: true })
const bundle = join(cache, 'delete.mjs')
const wbundle = join(cache, 'written.mjs')
{
  const { rolldown } = requireApp('rolldown')
  const entry = join(cache, 'entry.ts')
  const wentry = join(cache, 'written.ts')
  writeFileSync(wentry, ['model', 'layout', 'fonts'].map((m) => `export * from '${root}src/features/exam-studio/written/${m}.ts'`).join('\n'))
  writeFileSync(entry, [
    ...['geometry', 'spec'].map((m) => `export * from '${root}src/features/exam-studio/omr/${m}.ts'`),
    `export * as profiles from '${root}src/features/exam-studio/scan/profiles.ts'`,
  ].join('\n'))
  const a = await rolldown({ input: wentry, external: ['@cantoo/pdf-lib', 'fontkit', 'qrcode'], platform: 'node', logLevel: 'silent' })
  await a.write({ file: wbundle, format: 'esm' })
  const b = await rolldown({ input: entry, external: ['@cantoo/pdf-lib', 'fontkit', 'qrcode', 'jsqr', '@techstark/opencv-js', 'node:module'], platform: 'node', logLevel: 'silent', resolve: { alias: { '@': `${root}src` } } })
  await b.write({ file: bundle, format: 'esm', codeSplitting: false })
}
const app = await import(pathToFileURL(bundle).href)
const W = await import(pathToFileURL(wbundle).href)
const fontkitModule = await import(pathToFileURL(requireApp.resolve('fontkit')).href)
const fontkit = fontkitModule.default ?? fontkitModule
const FONT_FILE = { 'sarabun-regular': 'sarabun/Sarabun-Regular.ttf', 'sarabun-bold': 'sarabun/Sarabun-Bold.ttf', 'sarabun-italic': 'sarabun/Sarabun-Italic.ttf', 'sarabun-bolditalic': 'sarabun/Sarabun-BoldItalic.ttf', 'noto-regular': 'noto-sans-thai/NotoSansThai-Regular.ttf', 'noto-bold': 'noto-sans-thai/NotoSansThai-Bold.ttf' }
const fontSet = W.makeFontSet(fontkit, Object.fromEntries(Object.entries(FONT_FILE).map(([k, p]) => [k, new Uint8Array(readFileSync(join(root, 'src/assets/fonts', p)))])))

// a tiny valid PNG (no image library needed)
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body)); return Buffer.concat([len, body, sum]) }
const png = (shade) => {
  const w = 16; const h = 16
  const raw = Buffer.alloc((w * 3 + 1) * h, shade)
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

// ── fixtures (invented) ──────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const mkUser = async (email, meta) => (await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })).data.user.id
const email = (k) => `del.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ ลบถาวร' })
const T2 = await mkUser(email('t2'), { display_name: 'ครูทดสอบ อีกคน' })
const f = { roomA: id(), roomX: id(), sub: id(), t2sub: id() }
const A = Array.from({ length: 3 }, id)
const X = [id()]
const student = (s, i, room, code, last) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '${code}${String(i + 1).padStart(3, '0')}', ${i + 1}, 'ทดลอง${i + 1}', '${last}'); insert into public.classroom_students (classroom_id, student_id) values (:'${room}', '${s}');`
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'roomA', :'t1', 'ม.3/1 TEST ลบถาวร', 'ม.3', '1', '2569', '2'), (:'roomX', :'t2', 'ม.3/9 ห้องของครูอีกคน', 'ม.3', '9', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'sub', :'t1', 'TEST วิชาลบถาวร', 'ส23101', '2569', '2'), (:'t2sub', :'t2', 'วิชาของครูอีกคน', 'ว23101', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'sub', :'roomA'), (:'t2sub', :'roomX');
  ${A.map((s, i) => student(s, i, 'roomA', '81', 'ลบถาวร')).join('\n')}
  ${student(X[0], 0, 'roomX', '89', 'ของครูอีกคน')}
  set session_replication_role = origin`, { ...f, t1: T1, t2: T2 })
const colOf = (label) => {
  const c = id()
  sql(`insert into public.sgs_score_columns (id, subject_id, classroom_id, label, max_score, position, created_by) values (:'c', :'s', :'r', :'l', 10, 1, :'o')`, { c, s: f.sub, r: f.roomA, l: label, o: T1 })
  return c
}

const client = async (who) => {
  const c = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
  const r = await c.auth.signInWithPassword({ email: email(who), password })
  if (r.error) throw new Error(`${who}: ${r.error.message}`)
  return c
}
const t1 = await client('t1')
const t2 = await client('t2')
const anon = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
const must = async (label, p) => { const r = await p; if (r.error) throw new Error(`${label}: ${r.error.message}`); return r.data }

const mixed = { format: 'mixed', max_score: 20, sections: [{ kind: 'objective', question_count: 10, max_score: 10, choice_count: 4, choice_style: 'thai' }, { kind: 'written', question_count: 2, max_score: 10, question_scores: [5, 5] }] }
const written = { format: 'written', max_score: 10, sections: [{ kind: 'written', question_count: 2, max_score: 10, question_scores: [5, 5] }] }
const exam = (title, shape, o = {}) => ({
  subject_id: o.subject ?? f.sub, title, exam_type: 'quiz', academic_year: '2569', semester: '2', exam_date: '2026-12-20', set_labels: [], note: '',
  ...shape, classrooms: (o.rooms ?? [f.roomA]).map((r) => ({ classroom_id: r, sgs_column_id: null })),
})
const mkExam = (c, body) => must('exam', c.rpc('save_exam_session', { p_exam: body }))

// answer-sheet template (owner level: never deleted with an exam)
const spec = app.defaultSpec({ questionCount: 10, choiceCount: 4, choiceStyle: 'thai', setLabels: [] })
const geometry = app.buildGeometry({ questionCount: spec.questionCount, choiceCount: spec.choiceCount, choiceStyle: spec.choiceStyle, setLabels: spec.setLabels, columns: spec.columns })
const tpl = await must('template', t1.rpc('save_exam_sheet_template', { p_template_id: null, p_name: `TEST ลบถาวร 10 ข้อ ${run}`, p_spec: spec, p_geometry: app.serializeGeometry(geometry) }))
const FACTS = { title: 'TEST ลบถาวร ข้อเขียน', subject: 'TEST วิชาลบถาวร (ส23101)', term: 'ภาคเรียนที่ 2 ปีการศึกษา 2569', questionCount: 2, maxScore: 10, questionScores: [5, 5] }
const saveDoc = (c, a) => c.rpc('save_exam_written_doc', { p_doc_id: null, p_exam_id: a.exam ?? null, p_name: a.name, p_is_template: a.template ?? false, p_content: W.serializeDoc(a.doc ?? W.starterDoc('exam', FACTS)), p_base_updated_at: null })
const PROFILE = app.profiles.profileFor('pencil', 'scanner')
const rawOf = (marks) => ({ schema: 'classn-scan/1', note: 'api test', questions: marks.map((m, i) => ({ q: i + 1, fill: [0.02, 0.02, 0.02, 0.02].map((v, c) => (m === c + 1 ? 0.93 : v)), cls: 'single', detected: m, conf: 0.97, level: 'high', region: [100, 400 + i * 30, 300, 36] })) })
const KEY = [1, 2, 3, 4, 1, 2, 3, 4, 1, 2]
const answersOf = (marks) => Object.fromEntries(marks.map((m, i) => [String(i + 1), m]))
const upload = async (c, bucket, path, shade = 200) => { const r = await c.storage.from(bucket).upload(path, png(shade), { contentType: 'image/png', upsert: false }); if (r.error) throw new Error(`upload ${path}: ${r.error.message}`); return path }

/** an exam with every kind of record: sheets, key, written document (+ picture), written sheets, scans (+ pictures), review history, written marks */
const fullExam = async (title) => {
  const E = await mkExam(t1, exam(title, mixed))
  await must('issue', t1.rpc('issue_exam_sheets', { p_exam_id: E, p_version_id: tpl.version_id, p_kind: 'personalized', p_classroom_ids: [f.roomA], p_student_ids: null, p_set_mode: 'none', p_reissue: false }))
  await must('key', t1.rpc('save_exam_answer_key_draft', { p_exam_id: E, p_set_label: '', p_draft: { schema: 'classn-key/1', answers: KEY, score_mode: 'equal', scores: null, cancelled: [], cancel_policy: null, blank_rule: 'zero' }, p_base_updated_at: null }))
  await must('publish key', t1.rpc('publish_exam_answer_key', { p_exam_id: E, p_set_label: '', p_cancel_policy: null, p_acknowledge_changes: false, p_note: null }))
  const d = W.starterDoc('exam', FACTS)
  const docId = (await must('doc', saveDoc(t1, { exam: E, name: `${title} (เอกสาร)`, doc: d }))).doc_id
  const lay = W.layoutDoc(d, fontSet.measurer)
  const pub = await must('publish doc', t1.rpc('publish_exam_written_doc', { p_doc_id: docId, p_question_map: W.questionMap(d), p_layout_map: lay.regions, p_page_count: lay.pages.length }))
  await must('issue written', t1.rpc('issue_exam_written_sheets', { p_exam_id: E, p_version_id: pub.version_id, p_kind: 'personalized', p_classroom_ids: [f.roomA], p_student_ids: null, p_reissue: false }))
  const pic = await upload(t1, 'exam-assets', `${T1}/${docId}/${id()}.png`, 120)
  const batch = await must('batch', t1.rpc('start_exam_scan_batch', { p_exam_id: E, p_ink: 'pencil', p_source: 'scanner', p_profile: PROFILE, p_engine: 'classn-omr-reader/1' }))
  const batchId = typeof batch === 'string' ? batch : (batch.batch_id ?? batch.id)
  const codes = sql(`select string_agg(code, ',' order by code) from public.exam_sheets where exam_id = :'e'`, { e: E }).split(',')
  const scans = []
  for (let i = 0; i < 2; i++) {
    const path = await upload(t1, 'exam-scans', `${T1}/${E}/${batchId}/${i + 1}.png`, 180 + i)
    scans.push(path)
    await must('scan', t1.rpc('save_exam_scan_result', { p_batch_id: batchId, p_result: { source_name: 'TEST.pdf', source_page: i + 1, image_path: path, code: codes[i], page: 1, read_set: null, problem: null, raw: rawOf(KEY), answers: answersOf(KEY) } }))
  }
  await t1.rpc('finish_exam_scan_batch', { p_batch_id: batchId })
  const firstResult = sql(`select id from public.exam_scan_results where exam_id = :'e' order by source_page limit 1`, { e: E })
  const conf = await t1.rpc('confirm_exam_scan_result', { p_result_id: firstResult, p_exception_reason: null })
  if (conf.error) await must('set aside', t1.rpc('set_aside_exam_scan_results', { p_result_ids: [firstResult], p_reason: 'TEST' }))
  await must('start written', t1.rpc('start_exam_written_grading', { p_exam_id: E, p_doc_version_id: null }))
  await must('marks', t1.rpc('save_exam_written_scores', { p_exam_id: E, p_rows: A.map((s, i) => ({ student_id: s, classroom_id: f.roomA, base_revision: null, changes: { w1: String(i + 1), w2: '2' } })) }))
  return { E, docId, pic, scans, batchId }
}

/** a written exam with confirmed totals (score reviews and their history) */
const confirmedExam = async (title) => {
  const E = await mkExam(t1, exam(title, written))
  await must('start', t1.rpc('start_exam_written_grading', { p_exam_id: E, p_doc_version_id: null }))
  await must('marks', t1.rpc('save_exam_written_scores', { p_exam_id: E, p_rows: A.map((s, i) => ({ student_id: s, classroom_id: f.roomA, base_revision: null, changes: { w1: String(i + 2), w2: '3' } })) }))
  const c = await must('center', t1.rpc('exam_score_center', { p_exam_id: E }))
  const items = c.students.filter((s) => s.status === 'READY_TO_REVIEW').map((s) => ({ student_id: s.student_id, fingerprint: s.fingerprint }))
  await must('review', t1.rpc('review_exam_scores', { p_exam_id: E, p_items: items }))
  return E
}
const syncAll = async (E, col) => {
  await must('column', t1.rpc('set_exam_gradebook_column', { p_exam_id: E, p_classroom_id: f.roomA, p_column_id: col }))
  const p = await must('preview', t1.rpc('exam_gradebook_preview', { p_exam_id: E }))
  const items = p.students.filter((s) => ['READY', 'CONFLICT'].includes(s.state)).map((s) => ({ student_id: s.student_id, fingerprint: s.fingerprint, action: 'overwrite', expected: s.cell_score === null ? null : Number(s.cell_score) }))
  await must('sync', t1.rpc('sync_exam_to_gradebook', { p_exam_id: E, p_request_key: id(), p_items: items }))
}

const E1 = await fullExam(`TEST ลบถาวร ครบทุกส่วน ${run}`)
const E2 = await fullExam(`TEST เก็บไว้ ห้ามหาย ${run}`)
const EW = await confirmedExam(`TEST ลบถาวร คะแนนยืนยันแล้ว ${run}`)
const EG = await confirmedExam(`TEST บันทึกลงสมุดคะแนนแล้ว ${run}`)
await syncAll(EG, colOf('TEST สมุดคะแนน G'))
const EP = await confirmedExam(`TEST เผยแพร่แล้ว ${run}`)
await syncAll(EP, colOf('TEST สมุดคะแนน P'))
{
  const d = await must('pub detail', t1.rpc('exam_publication_detail', { p_exam_id: EP }))
  const items = d.students.filter((s) => s.state === 'READY_TO_PUBLISH').map((s) => ({ student_id: s.student_id, fingerprint: s.fingerprint, score: Number(s.total), published_version: s.published_version }))
  await must('publish', t1.rpc('publish_exam_scores', { p_exam_id: EP, p_request_key: id(), p_scope: [f.roomA], p_items: items, p_partial_confirmed: false, p_notify: false }))
}
const EE = await mkExam(t1, exam(`TEST ลบด้วยคำว่า DELETE ${run}`, written))
const ERB = await mkExam(t1, exam(`TEST ล้มกลางทาง ${run}`, written))
const ECON = await mkExam(t1, exam(`TEST กดพร้อมกันสองครั้ง ${run}`, written))
const EX = await mkExam(t2, exam(`TEST ของครูอีกคน ${run}`, written, { subject: f.t2sub, rooms: [f.roomX] }))
const tplDocId = (await must('template doc', saveDoc(t1, { name: `TEST แม่แบบข้อเขียน ${run}`, template: true }))).doc_id
// browser exams: one archived, one live, one published (blocked)
const EBA = await mkExam(t1, exam(`TEST หน้าเว็บ เก็บถาวร ${run}`, written))
await must('archive', t1.rpc('set_exam_session_status', { p_exam_id: EBA, p_status: 'archived' }))
const EBL = await fullExam(`TEST หน้าเว็บ ลบจากรายการ ${run}`)

const protectedNow = () => ({
  students: count('students'), enrol: count('classroom_students'), rooms: count('classrooms'), subjects: count('subjects'),
  sgs: count('sgs_scores'), sgsSum: sql(`select coalesce(sum(score), 0)::text from public.sgs_scores`), columns: count('sgs_score_columns'),
  submissions: count('assignment_submissions'), templates: count('exam_sheet_templates'), tplVersions: count('exam_sheet_template_versions'),
  pubs: count('exam_score_publications'), pubItems: count('exam_score_publication_items'), pubHistory: count('exam_score_publication_history'),
  notifications: count('notifications'),
})
const before = protectedNow()
const examRows = (E) => ({
  exam: count('exam_sessions', `id = :'e'`, { e: E }), sheets: count('exam_sheets', `exam_id = :'e'`, { e: E }), keys: count('exam_answer_keys', `exam_id = :'e'`, { e: E }),
  docs: count('exam_written_docs', `exam_id = :'e'`, { e: E }), wsheets: count('exam_written_sheets', `exam_id = :'e'`, { e: E }), batches: count('exam_scan_batches', `exam_id = :'e'`, { e: E }),
  results: count('exam_scan_results', `exam_id = :'e'`, { e: E }), rlog: count('exam_scan_review_log', `exam_id = :'e'`, { e: E }), wscores: count('exam_written_scores', `exam_id = :'e'`, { e: E }),
  wlog: count('exam_written_score_log', `exam_id = :'e'`, { e: E }), reviews: count('exam_score_reviews', `exam_id = :'e'`, { e: E }), slog: count('exam_score_review_log', `exam_id = :'e'`, { e: E }),
  rooms: count('exam_classrooms', `exam_id = :'e'`, { e: E }), sections: count('exam_sections', `exam_id = :'e'`, { e: E }), audit: count('exam_audit_log', `exam_id = :'e'`, { e: E }),
})
const total = (o) => Object.values(o).reduce((a, b) => a + b, 0)
const objects = (bucket, prefix) => count('storage.objects', `bucket_id = :'b' and name like :'p'`, { b: bucket, p: `${prefix}%` })
const msg = (r) => r.error?.message ?? ''
const refused = async (label, promise, contains = '') => {
  const r = await promise
  check(Boolean(r.error) && (!contains || msg(r).includes(contains)), `refused: ${label}`, msg(r) || 'was accepted')
  return r
}

// ── preview ──────────────────────────────────────────────────────────
head('preview: what would go, what stays, what blocks')
const rows1 = examRows(E1.E)
check(Object.entries(rows1).every(([k, v]) => v > 0 || ['reviews', 'slog'].includes(k)), 'the full test exam has records of every kind (sheets, key, document, written sheets, scans, review history, marks, mark history, rooms, sections, audit; confirmed totals are in the next exam)', JSON.stringify(rows1))
const p1 = await must('preview', t1.rpc('exam_deletion_preview', { p_exam_id: E1.E }))
check(p1.can_delete === true && p1.blockers.length === 0, 'an exam never published and never saved to the gradebook may be deleted')
check(p1.counts.answer_sheets === rows1.sheets && p1.counts.scan_results === rows1.results && p1.counts.written_docs === 1 && p1.counts.written_sheets === rows1.wsheets && p1.counts.scan_review_log === rows1.rlog && p1.counts.written_scores === rows1.wscores,
  'the preview counts match the records in the database', JSON.stringify(p1.counts))
check(p1.files.scans === 2 && p1.files.assets === 1 && p1.files.scan_bytes > 0, 'the preview counts the exam\'s stored files (2 scan pictures, 1 document picture) and their size', JSON.stringify(p1.files))
check(!('doc_ids' in p1), 'the preview does not expose internal ids')
const pg = await must('preview G', t1.rpc('exam_deletion_preview', { p_exam_id: EG }))
check(pg.can_delete === false && pg.blockers.some((b) => b.code === 'gradebook'), 'an exam saved to the gradebook is blocked (gradebook)', JSON.stringify(pg.blockers))
check(pg.kept.gradebook_columns === 1, 'the preview says the linked gradebook column is kept')
const pp = await must('preview P', t1.rpc('exam_deletion_preview', { p_exam_id: EP }))
check(pp.can_delete === false && pp.blockers[0]?.code === 'published', 'a published exam is blocked, and publication is named first', JSON.stringify(pp.blockers.map((b) => b.code)))

// ── who may delete ───────────────────────────────────────────────────
head('who may delete')
const title1 = sql(`select title from public.exam_sessions where id = :'e'`, { e: E1.E })
await refused('another teacher previews it', t2.rpc('exam_deletion_preview', { p_exam_id: E1.E }), 'ไม่พบรายการสอบ')
await refused('another teacher deletes it (with the right title)', t2.rpc('delete_exam_permanently', { p_exam_id: E1.E, p_confirm: title1 }), 'ไม่พบรายการสอบ')
await refused('a signed-out visitor previews it', anon.rpc('exam_deletion_preview', { p_exam_id: E1.E }))
await refused('a signed-out visitor deletes it', anon.rpc('delete_exam_permanently', { p_exam_id: E1.E, p_confirm: 'DELETE' }))
await refused('the internal plan cannot be called directly', t1.rpc('exam_deletion_plan', { p_exam_id: E1.E, p_owner: T1 }))
await refused('a wrong confirmation', t1.rpc('delete_exam_permanently', { p_exam_id: E1.E, p_confirm: 'delete' }), 'พิมพ์ชื่อรายการสอบ')
await refused('an empty confirmation', t1.rpc('delete_exam_permanently', { p_exam_id: E1.E, p_confirm: '' }), 'พิมพ์ชื่อรายการสอบ')
await refused('part of the title', t1.rpc('delete_exam_permanently', { p_exam_id: E1.E, p_confirm: title1.slice(0, 10) }), 'พิมพ์ชื่อรายการสอบ')
check(total(examRows(E1.E)) === total(rows1) && objects('exam-scans', `${T1}/${E1.E}/`) === 2, 'after all refusals nothing of the exam changed')

// ── blocked: publication and gradebook ───────────────────────────────
head('blocked exams cannot be deleted by the teacher')
const titleG = sql(`select title from public.exam_sessions where id = :'e'`, { e: EG })
const titleP = sql(`select title from public.exam_sessions where id = :'e'`, { e: EP })
await refused('an exam saved to the gradebook', t1.rpc('delete_exam_permanently', { p_exam_id: EG, p_confirm: titleG }), 'สมุดคะแนน')
await refused('a published exam', t1.rpc('delete_exam_permanently', { p_exam_id: EP, p_confirm: 'DELETE' }), 'เผยแพร่')
check(count('exam_sessions', `id in (:'g', :'p')`, { g: EG, p: EP }) === 2 && count('exam_score_publication_items', `exam_id = :'p'`, { p: EP }) > 0 && count('exam_gradebook_items', `exam_id = :'g' and state = 'synced'`, { g: EG }) > 0,
  'both blocked exams, their publication and their gradebook history are intact')

// ── one transaction ──────────────────────────────────────────────────
head('a failure halfway leaves everything')
const rbBefore = examRows(ERB)
sql(`create or replace function public.zz_test_fail_delete() returns trigger language plpgsql as $f$ begin raise exception 'ทดสอบ: ล้มกลางทาง'; end; $f$;
     create trigger zz_test_fail_delete before delete on public.exam_sections for each row when (old.exam_id = '${ERB}') execute function public.zz_test_fail_delete()`)
const titleRB = sql(`select title from public.exam_sessions where id = :'e'`, { e: ERB })
const rb = await t1.rpc('delete_exam_permanently', { p_exam_id: ERB, p_confirm: titleRB })
check(Boolean(rb.error) && msg(rb).includes('ล้มกลางทาง'), 'a failure in the middle of the delete is reported', msg(rb))
check(JSON.stringify(examRows(ERB)) === JSON.stringify(rbBefore) && count('exam_deletion_log', `exam_id = :'e'`, { e: ERB }) === 0, 'nothing was removed and no audit row was written (rolled back)', JSON.stringify(examRows(ERB)))
sql(`drop trigger zz_test_fail_delete on public.exam_sections; drop function public.zz_test_fail_delete()`)
const rb2 = await t1.rpc('delete_exam_permanently', { p_exam_id: ERB, p_confirm: titleRB })
check(!rb2.error && count('exam_sessions', `id = :'e'`, { e: ERB }) === 0, 'once the cause is gone the same delete succeeds', msg(rb2))

// ── the real delete ──────────────────────────────────────────────────
head('delete the full test exam (typed title)')
const e2Before = examRows(E2.E)
const e2Files = objects('exam-scans', `${T1}/${E2.E}/`) + objects('exam-assets', `${T1}/${E2.docId}/`)
const del = await must('delete', t1.rpc('delete_exam_permanently', { p_exam_id: E1.E, p_confirm: `  ${title1}  ` }))
check(del.repeated === false && del.files.scans.length === 2 && del.files.assets.length === 1, 'the delete returns the exam\'s own files only', JSON.stringify(del.files))
check(del.files.scans.every((p) => p.startsWith(`${T1}/${E1.E}/`)) && del.files.assets.every((p) => p.startsWith(`${T1}/${E1.docId}/`)), 'every listed file is inside this exam\'s folders')
check(total(examRows(E1.E)) === 0, 'no record of the exam is left in any table', JSON.stringify(examRows(E1.E)))
check(count('exam_written_docs', `id = :'d'`, { d: E1.docId }) === 0 && count('exam_written_doc_versions', `doc_id = :'d'`, { d: E1.docId }) === 0, 'the exam\'s written document and its versions are gone')
check(count('exam_written_docs', `id = :'d'`, { d: tplDocId }) === 1, 'the teacher\'s written-document template is kept')
check(count('exam_sheet_template_versions', `id = :'v'`, { v: tpl.version_id }) === 1, 'the answer-sheet template is kept')
const log = sql(`select row_to_json(l)::text from public.exam_deletion_log l where exam_id = :'e'`, { e: E1.E })
const L = JSON.parse(log || '{}')
check(L.title === title1 && L.owner_id === T1 && L.files_expected === 3 && L.counts?.scan_results === 2, 'one audit row: title, owner, numbers, expected files', log.slice(0, 200))
check(!/answers|raw|score"\s*:\s*\d|first_name|last_name|student_code/.test(log) && !Object.keys(L).some((k) => /content|answer|student/.test(k)), 'the audit row holds no exam content, answers, scores or student data')
// the browser part: remove the listed files, then the server counts
for (const [bucket, list] of [['exam-scans', del.files.scans], ['exam-assets', del.files.assets]]) await t1.storage.from(bucket).remove(list)
const after1 = await must('check files', t1.rpc('exam_deletion_check_files', { p_deletion_id: del.deletion_id }))
check(after1.expected === 3 && after1.removed === 3 && after1.left.length === 0, 'the server confirms all 3 files are gone and records it', JSON.stringify(after1))
check(objects('exam-scans', `${T1}/${E1.E}/`) === 0 && objects('exam-assets', `${T1}/${E1.docId}/`) === 0, 'storage holds nothing of the deleted exam')
check(JSON.stringify(examRows(E2.E)) === JSON.stringify(e2Before) && objects('exam-scans', `${T1}/${E2.E}/`) + objects('exam-assets', `${T1}/${E2.docId}/`) === e2Files, 'the other exam of the same teacher — records and files — is untouched')
check(JSON.stringify(protectedNow()) === JSON.stringify({ ...before }), 'students, enrolments, classrooms, subjects, sgs_scores, gradebook columns, submissions, templates, publications and notifications are unchanged', JSON.stringify(protectedNow()))

head('repeats, simultaneous requests and the word DELETE')
const again = await must('again', t1.rpc('delete_exam_permanently', { p_exam_id: E1.E, p_confirm: 'whatever' }))
check(again.repeated === true && again.deletion_id === del.deletion_id && again.files.scans.length === 0, 'repeating the request returns the first result (and lists no files left)')
const titleE = sql(`select title from public.exam_sessions where id = :'e'`, { e: EE })
const viaWord = await t1.rpc('delete_exam_permanently', { p_exam_id: EE, p_confirm: 'DELETE' })
check(!viaWord.error && count('exam_sessions', `id = :'e'`, { e: EE }) === 0 && titleE.length > 0, 'typing DELETE works as the confirmation', msg(viaWord))
const titleC = sql(`select title from public.exam_sessions where id = :'e'`, { e: ECON })
const [c1, c2] = await Promise.all([t1.rpc('delete_exam_permanently', { p_exam_id: ECON, p_confirm: titleC }), t1.rpc('delete_exam_permanently', { p_exam_id: ECON, p_confirm: titleC })])
check(!c1.error && !c2.error && c1.data.deletion_id === c2.data.deletion_id && [c1.data.repeated, c2.data.repeated].filter(Boolean).length === 1 && count('exam_deletion_log', `exam_id = :'e'`, { e: ECON }) === 1,
  'two simultaneous deletes: one deletes, the other returns the same result; one audit row', `${msg(c1)} ${msg(c2)}`)

head('the confirmed-scores exam (score reviews and their history)')
const ewRows = examRows(EW)
check(ewRows.reviews === 3 && ewRows.slog > 0 && ewRows.wlog > 0, 'it has confirmed totals and both histories', JSON.stringify(ewRows))
const titleW = sql(`select title from public.exam_sessions where id = :'e'`, { e: EW })
const dw = await t1.rpc('delete_exam_permanently', { p_exam_id: EW, p_confirm: titleW })
check(!dw.error && total(examRows(EW)) === 0, 'deleting it removes the confirmed (never published) totals and their history', msg(dw))

head('audit rows: owner only, never changed')
check((await t1.from('exam_deletion_log').select('id')).data?.length >= 4, 'the owner reads their own audit rows')
check((await t2.from('exam_deletion_log').select('id')).data?.length === 0, 'another teacher reads none of them')
check(((await anon.from('exam_deletion_log').select('id')).data?.length ?? 0) === 0, 'a signed-out visitor reads none')
await t1.from('exam_deletion_log').delete().eq('id', del.deletion_id)
await t1.from('exam_deletion_log').update({ title: 'x' }).eq('id', del.deletion_id)
check(sql(`select title from public.exam_deletion_log where id = :'d'`, { d: del.deletion_id }) === title1, 'the owner cannot edit or delete an audit row through the API')
let direct = ''
try { sql(`delete from public.exam_deletion_log where id = :'d'`, { d: del.deletion_id }) } catch (e) { direct = String(e.stderr ?? e) }
check(direct.includes('ลบไม่ได้'), 'even a direct database delete of an audit row is refused')
try { direct = ''; sql(`update public.exam_deletion_log set counts = '{}' where id = :'d'`, { d: del.deletion_id }) } catch (e) { direct = String(e.stderr ?? e) }
check(direct.includes('แก้ไขไม่ได้'), 'and a direct edit of its numbers is refused')

head('files left behind are reported and removed by a retry')
const EF = await fullExam(`TEST ไฟล์ค้าง ${run}`)
const titleF = sql(`select title from public.exam_sessions where id = :'e'`, { e: EF.E })
const df = await must('delete F', t1.rpc('delete_exam_permanently', { p_exam_id: EF.E, p_confirm: titleF }))
await t1.storage.from('exam-scans').remove([df.files.scans[0]])   // only one of three: the other calls "failed"
const partial = await must('check F', t1.rpc('exam_deletion_check_files', { p_deletion_id: df.deletion_id }))
check(partial.left.length === 2 && partial.removed === 1 && partial.left.every((x) => ['exam-scans', 'exam-assets'].includes(x.bucket)), 'the server reports the 2 files still stored, with their bucket', JSON.stringify(partial.left))
const stolen = await t2.storage.from('exam-scans').remove([df.files.scans[1]])
check(objects('exam-scans', `${T1}/${EF.E}/`) === 1, 'another teacher cannot delete those leftover files', JSON.stringify(stolen.data ?? stolen.error))
check(sql(`select files_failed from public.exam_deletion_log where id = :'d'`, { d: df.deletion_id }) === '2', 'the audit row records the 2 files that are left')
for (const b of ['exam-scans', 'exam-assets']) await t1.storage.from(b).remove(partial.left.filter((x) => x.bucket === b).map((x) => x.name))
const done = await must('check F2', t1.rpc('exam_deletion_check_files', { p_deletion_id: df.deletion_id }))
check(done.left.length === 0 && done.removed === 3, 'after the retry nothing is left and the audit row says 3 removed')
await refused('another teacher checks someone else\'s delete', t2.rpc('exam_deletion_check_files', { p_deletion_id: df.deletion_id }), 'ไม่พบ')
check(JSON.stringify(protectedNow()) === JSON.stringify(before), 'protected data still unchanged after every delete')
check(count('exam_sessions', `id = :'x'`, { x: EX }) === 1, 'the other teacher\'s exam is untouched')

// ── browser ──────────────────────────────────────────────────────────
if (process.env.DB_ONLY !== '1') {
  head('build: the app as teachers get it')
  const bcache = join(root, 'node_modules/.cache/delete-it')
  const buildEnv = { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }
  const outDir = join(bcache, 'dist')
  execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], { cwd: root, env: buildEnv, stdio: ['ignore', 'ignore', 'inherit'] })
  check(true, 'the app builds')
  const vite = spawn('npx', ['vite', 'preview', '--outDir', outDir, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, env: buildEnv, stdio: 'ignore', detached: true })
  const errors = []
  const watch = (page, label) => {
    page.on('pageerror', (e) => errors.push(`${label}: ${e.message.slice(0, 200)}`))
    const stackGap = /realtime\/v1\/websocket|google-oauth-status|Failed to load resource/
    page.on('console', (m) => { if (m.type() === 'error' && !stackGap.test(m.text())) errors.push(`${label}: ${m.text().slice(0, 200)}`) })
    return page
  }
  const loginAt = async (page) => {
    await page.goto(`${WEB}/login`)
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
  const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  const shot = (page, name) => page.screenshot({ path: join(SHOTS, name) })
  const card = (page, title) => page.getByTestId('exam-card').filter({ hasText: title })
  let browser
  try {
    for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
    browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
    const page = watch(await ctx.newPage(), 'teacher')
    await loginAt(page)
    await page.waitForURL(/teacher\/dashboard/, { timeout: 30000 })

    head('browser: delete from the exam list (live exam with every kind of record)')
    await page.goto(`${WEB}/teacher/exams/list`)
    const titleL = sql(`select title from public.exam_sessions where id = :'e'`, { e: EBL.E })
    await card(page, titleL).waitFor({ timeout: 30000 })
    check(await card(page, titleL).getByTestId('exam-delete').isVisible(), 'a live exam card has a "ลบถาวร" button')
    await card(page, titleL).getByTestId('exam-delete').click()
    await tid(page, 'exam-delete-counts').waitFor({ timeout: 20000 })
    const counts = await tid(page, 'exam-delete-counts').innerText()
    check(/กระดาษคำตอบปรนัยที่ออกแล้ว\s*3/.test(counts) && /ผลการสแกน\s*2/.test(counts) && /ไฟล์ภาพที่เก็บไว้/.test(counts), 'the dialog lists what will be deleted, with numbers and files', counts.replace(/\s+/g, ' ').slice(0, 300))
    check((await tid(page, 'exam-delete-title').innerText()).trim() === titleL && await tid(page, 'exam-delete-kept').isVisible(), 'it shows the exam\'s name and what is kept')
    check(await tid(page, 'exam-delete-confirm').isDisabled(), 'the delete button is disabled before typing')
    await shot(page, '01-preview-desktop.png')
    await tid(page, 'exam-delete-confirm-input').fill('delete')
    check(await tid(page, 'exam-delete-confirm').isDisabled(), 'a wrong word keeps it disabled')
    await tid(page, 'exam-delete-confirm-input').fill(titleL)
    check(await tid(page, 'exam-delete-confirm').isEnabled(), 'the exact title enables it')
    await shot(page, '02-typed-desktop.png')
    await tid(page, 'exam-delete-confirm').click()
    await page.getByText(`ลบ "${titleL}" ถาวรแล้ว`).waitFor({ timeout: 30000 })
    check(await card(page, titleL).count() === 0, 'after the delete a success message shows and the card is gone')
    await shot(page, '03-done-desktop.png')
    check(total(examRows(EBL.E)) === 0 && objects('exam-scans', `${T1}/${EBL.E}/`) === 0 && objects('exam-assets', `${T1}/${EBL.docId}/`) === 0, 'the page removed the records and the files')
    check(sql(`select files_removed || '/' || files_expected from public.exam_deletion_log where exam_id = :'e'`, { e: EBL.E }) === '3/3', 'the audit row says 3 of 3 files removed')

    head('browser: a blocked exam')
    await card(page, titleP).getByTestId('exam-delete').click()
    await tid(page, 'exam-delete-blocker-published').waitFor({ timeout: 20000 })
    check(await tid(page, 'exam-delete-confirm').isDisabled() && await tid(page, 'exam-delete-confirm-input').count() === 0, 'a published exam shows why it cannot be deleted, with no way to confirm')
    await shot(page, '04-blocked-desktop.png')
    await page.keyboard.press('Escape')

    head('browser: delete from the archive (typed DELETE), on a phone')
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
    const mp = watch(await m.newPage(), 'phone')
    await loginAt(mp)
    await mp.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
    await mp.goto(`${WEB}/teacher/exams/list`)
    await mp.getByRole('button', { name: /เก็บถาวร/ }).filter({ hasText: /^เก็บถาวร/ }).first().waitFor({ timeout: 30000 }).catch(() => undefined)
    await mp.getByRole('radio', { name: /เก็บถาวร/ }).or(mp.getByRole('button', { name: /^เก็บถาวร\s*\d/ })).first().click()
    const titleA = sql(`select title from public.exam_sessions where id = :'e'`, { e: EBA })
    await card(mp, titleA).waitFor({ timeout: 20000 })
    check(await card(mp, titleA).getByTestId('exam-restore').isVisible() && await card(mp, titleA).getByTestId('exam-delete').isVisible(), 'an archived exam has both "นำกลับมาใช้" and "ลบถาวร"')
    await card(mp, titleA).getByTestId('exam-delete').click()
    await tid(mp, 'exam-delete-confirm-input').waitFor({ timeout: 20000 })
    await tid(mp, 'exam-delete-confirm-input').fill('DELETE')
    check(!(await sideways(mp)), 'the dialog fits the phone screen (no sideways scrolling)')
    await shot(mp, '05-archive-phone.png')
    await tid(mp, 'exam-delete-confirm').click()
    await mp.getByText(`ลบ "${titleA}" ถาวรแล้ว`).waitFor({ timeout: 30000 })
    check(count('exam_sessions', `id = :'e'`, { e: EBA }) === 0, 'the archived exam is deleted from the phone')
    await shot(mp, '06-archive-done-phone.png')
    check(errors.length === 0, 'no script errors in the browser', errors.join(' | ').slice(0, 600))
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
