#!/usr/bin/env node
// Smart Exam Studio — Phase 11.3 (Written Exam Designer). DEV ONLY, invented data only.
//
//   STACK_STORAGE=1 bash scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/exam-written-it.mjs [screenshot-dir] [pdf-dir]
//
// Database and API, with real sign-ins: a written document is saved only through
// save_exam_written_doc, frozen into versions only through publish_exam_written_doc (questions and
// marks must agree with the exam), and papers get their codes only through
// issue_exam_written_sheets; a version that issued papers is never changed; nobody but the owner
// reads anything; pictures live in a private folder per teacher. PDF: the file made from the issued
// codes is rasterised and the QR of every page is read back and looked up in the database.
// Browser, desktop and phone: the designer (toolbox, drag, resize, undo/redo, properties, page
// setup, pictures), autosave and recovery, versions, downloads, the library and templates.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium } = createRequire(import.meta.url)('playwright')
const jsQR = requireApp('jsqr')
const QRCode = requireApp('qrcode')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/exam-written-shots`
const pdfDir = process.argv[3] ?? mkdtempSync(join(tmpdir(), 'written-it-pdf-'))
mkdirSync(SHOTS, { recursive: true })
mkdirSync(pdfDir, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54984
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

// the app's own document model, layout and PDF code, bundled for node (the same source the browser runs)
const root = new URL('../../', import.meta.url).pathname
const cache = join(root, 'node_modules/.cache/written-it')
mkdirSync(cache, { recursive: true })
const entry = join(cache, 'entry.ts')
const src = join(root, 'src/features/exam-studio/written')
writeFileSync(entry, ['model', 'layout', 'fonts', 'render-pdf', 'sheet-code'].map((m) => `export * from '${src}/${m}.ts'`).join('\n'))
const bundle = join(cache, 'written.mjs')
{
  const { rolldown } = requireApp('rolldown')
  const built = await rolldown({ input: entry, external: ['@cantoo/pdf-lib', 'fontkit', 'qrcode'], platform: 'node', logLevel: 'silent' })
  await built.write({ file: bundle, format: 'esm' })
}
const W = await import(pathToFileURL(bundle).href)
const fontkitModule = await import(pathToFileURL(requireApp.resolve('fontkit')).href)
const fontkit = fontkitModule.default ?? fontkitModule
const FONT_FILE = { 'sarabun-regular': 'sarabun/Sarabun-Regular.ttf', 'sarabun-bold': 'sarabun/Sarabun-Bold.ttf', 'sarabun-italic': 'sarabun/Sarabun-Italic.ttf', 'sarabun-bolditalic': 'sarabun/Sarabun-BoldItalic.ttf', 'noto-regular': 'noto-sans-thai/NotoSansThai-Regular.ttf', 'noto-bold': 'noto-sans-thai/NotoSansThai-Bold.ttf' }
const fontSet = W.makeFontSet(fontkit, Object.fromEntries(Object.entries(FONT_FILE).map(([k, p]) => [k, new Uint8Array(readFileSync(join(root, 'src/assets/fonts', p)))])))
const RASTER = spawnSync('pdftoppm', ['-v']).error === undefined
const DPI = 200
const px = (mm) => (mm / 25.4) * DPI
const pdfInfo = (file) => {
  const out = execFileSync('pdfinfo', [file]).toString()
  return { pages: Number(/Pages:\s+(\d+)/.exec(out)?.[1]), size: /Page size:\s+([\d.]+) x ([\d.]+)/.exec(out)?.slice(1).map(Number) }
}
const pdfText = (file, first = 1, last = 1) => execFileSync('pdftotext', ['-f', String(first), '-l', String(last), '-layout', file, '-']).toString()
const pdfFonts = (file) => execFileSync('pdffonts', [file]).toString().split('\n').slice(2).filter(Boolean)
const rasterise = (file, page) => {
  const dir = mkdtempSync(join(tmpdir(), 'written-it-'))
  execFileSync('pdftoppm', ['-r', String(DPI), '-gray', '-f', String(page), '-l', String(page), '-singlefile', file, join(dir, 'p')])
  const buf = readFileSync(join(dir, 'p.pgm'))
  const h = /^P5\s+(\d+)\s+(\d+)\s+(\d+)\s/.exec(buf.subarray(0, 40).toString('latin1'))
  return { width: Number(h[1]), height: Number(h[2]), data: new Uint8Array(buf.subarray(h[0].length)) }
}
/** reads the QR printed at the place the layout says it is */
const readQr = (img, layoutPage) => {
  const q = layoutPage.furniture.find((p) => p.t === 'qr')
  if (!q) return null
  const x0 = Math.round(px(q.x - 2)); const y0 = Math.round(px(q.y - 2)); const w = Math.round(px(q.size + 4))
  const rgba = new Uint8ClampedArray(w * w * 4)
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const v = img.data[(y0 + y) * img.width + x0 + x]; rgba.set([v, v, v, 255], (y * w + x) * 4) }
  const hit = jsQR(rgba, w, w)
  return hit ? W.parseWrittenQrPayload(hit.data) : null
}

// ── fixtures (invented) ──────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const mkUser = async (email, meta) => (await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })).data.user.id
const email = (k) => `wr.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ ข้อเขียน' })
const T2 = await mkUser(email('t2'), { display_name: 'ครูทดสอบ อีกคน' })
const U1 = await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนทดสอบข้อเขียน' })
const f = { roomA: id(), roomB: id(), roomC: id(), roomX: id(), soc: id(), t2sub: id() }
const A = Array.from({ length: 5 }, id)
const B = Array.from({ length: 3 }, id)
const X = [id()]
const names = ['ทดลอง', 'สมมติ', 'ตัวอย่าง', 'จำลอง', 'ทดสอบ']
const LONG = 'ทดลองชื่อยาวมากเป็นพิเศษเพื่อทดสอบการย่อ'
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'roomA', :'t1', 'ม.4/1 ทดสอบ', 'ม.4', '1', '2569', '2'), (:'roomB', :'t1', 'ม.4/2 ทดสอบ', 'ม.4', '2', '2569', '2'),
    (:'roomC', :'t1', 'ม.4/3 ทดสอบ', 'ม.4', '3', '2569', '2'), (:'roomX', :'t2', 'ม.5/9 ทดสอบ', 'ม.5', '9', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'soc', :'t1', 'พระพุทธศาสนาห้องทดสอบ', 'ส31901', '2569', '2'), (:'t2sub', :'t2', 'วิชาของครูอีกคน', 'ท32901', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'soc', :'roomA'), (:'soc', :'roomB'), (:'soc', :'roomC'), (:'t2sub', :'roomX');
  ${A.map((s, i) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '41${String(i + 1).padStart(3, '0')}', ${i + 1}, '${i === 4 ? LONG : `${names[i]}ก`}', 'ข้อเขียนห้องหนึ่ง'); insert into public.classroom_students (classroom_id, student_id) values (:'roomA', '${s}');`).join('\n')}
  ${B.map((s, i) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '42${String(i + 1).padStart(3, '0')}', ${i + 1}, '${names[i]}ข', 'ข้อเขียนห้องสอง'); insert into public.classroom_students (classroom_id, student_id) values (:'roomB', '${s}');`).join('\n')}
  insert into public.students (id, student_code, number, first_name, last_name) values ('${X[0]}', '59001', 1, 'ห้องอื่น', 'ของครูอีกคน');
  insert into public.classroom_students (classroom_id, student_id) values (:'roomX', '${X[0]}'), (:'roomC', '${X[0]}');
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
const TABLES = ['exam_written_docs', 'exam_written_doc_versions', 'exam_written_sheets']
const sideEffects = () => sql(`select (select count(*) from public.sgs_scores) || '/' || (select count(*) from public.assignment_submissions) || '/' || (select count(*) from public.notifications)`)
const mkExam = async (c, over = {}) => {
  const r = await c.rpc('save_exam_session', { p_exam: {
    subject_id: f.soc, title: 'สอบกลางภาค ข้อเขียน (ทดสอบ)', exam_type: 'midterm', format: 'written', academic_year: '2569', semester: '2', exam_date: '2026-12-22', max_score: 20, set_labels: [], note: null,
    sections: [{ kind: 'written', question_count: 3, max_score: 20, question_scores: [5, 5, 10] }],
    classrooms: [{ classroom_id: f.roomA, sgs_column_id: null }, { classroom_id: f.roomB, sgs_column_id: null }], ...over,
  } })
  if (r.error) throw new Error(`exam: ${r.error.message}`)
  return r.data
}
const EW = await mkExam(t1)
const EM = await mkExam(t1, { title: 'สอบปลายภาค ผสม (ทดสอบ)', exam_type: 'final', format: 'mixed', max_score: 30, sections: [{ kind: 'objective', question_count: 40, max_score: 20, choice_count: 4, choice_style: 'thai' }, { kind: 'written', question_count: 2, max_score: 10 }] })
await mkExam(t1, { title: 'ปรนัยล้วน (ทดสอบ)', format: 'objective', max_score: 20, sections: [{ kind: 'objective', question_count: 40, max_score: 20, choice_count: 4, choice_style: 'thai' }] })
const EX = await mkExam(t2, { subject_id: f.t2sub, classrooms: [{ classroom_id: f.roomX, sgs_column_id: null }] })

const FACTS = { title: 'สอบกลางภาค ข้อเขียน (ทดสอบ)', subject: 'พระพุทธศาสนาห้องทดสอบ (ส31901)', term: 'ภาคเรียนที่ 2 ปีการศึกษา 2569', questionCount: 3, maxScore: 20, questionScores: [5, 5, 10] }
const QTEXT = ['อธิบายหลักอริยสัจ 4', 'วิเคราะห์กรณีศึกษา', 'ยกตัวอย่างการประยุกต์หลักธรรม']
const mkDoc = (kind = 'exam', facts = FACTS) => {
  const d = W.starterDoc(kind, facts)
  let n = 0
  d.blocks.forEach((b) => { if (b.type === 'question') b.text = QTEXT[n++] ?? b.text })
  return d
}
const save = (c, a) => c.rpc('save_exam_written_doc', { p_doc_id: a.doc ?? null, p_exam_id: a.exam ?? null, p_name: a.name ?? 'ข้อเขียน (ทดสอบ)', p_is_template: a.template ?? false, p_content: typeof a.content === 'string' ? a.content : W.serializeDoc(a.content), p_base_updated_at: a.base ?? null })
const publish = (c, docId, d, over = {}) => {
  const lay = W.layoutDoc(d, fontSet.measurer)
  return c.rpc('publish_exam_written_doc', { p_doc_id: docId, p_question_map: over.map ?? W.questionMap(d), p_layout_map: over.regions ?? lay.regions, p_page_count: over.pages ?? lay.pages.length })
}
const issue = (c, a) => c.rpc('issue_exam_written_sheets', { p_exam_id: a.exam, p_version_id: a.version, p_kind: a.kind ?? 'personalized', p_classroom_ids: a.rooms ?? null, p_student_ids: a.students ?? null, p_reissue: a.reissue ?? false })
const msg = (r) => r.error?.message ?? ''
const before = sideEffects()

// ── database and API ─────────────────────────────────────────────────
head('database: saving a draft')
let doc1 = mkDoc()
const s0 = await save(t1, { exam: EW, content: doc1, name: 'ข้อสอบข้อเขียนกลางภาค (ทดสอบ)' })
check(!s0.error && s0.data?.created === true && /^[0-9a-f]{64}$/.test(s0.data?.checksum ?? ''), 'a teacher saves a written document for their own exam (draft, with a checksum)', msg(s0))
const D1 = s0.data.doc_id
{
  const row = (await t1.from('exam_written_docs').select('draft, doc_kind, is_template, exam_id, status').eq('id', D1).single()).data
  check(row.draft === W.serializeDoc(doc1) && row.doc_kind === 'exam' && row.is_template === false && row.exam_id === EW && row.status === 'active', 'the draft is stored exactly as the editor sent it')
  check(Boolean((await save(s1, { exam: EW, content: doc1 })).error), 'a student cannot save a document')
  check(Boolean((await save(anon, { exam: EW, content: doc1 })).error), 'a signed-out visitor cannot save a document')
  check(Boolean((await save(t2, { exam: EW, content: doc1 })).error), "another teacher cannot attach a document to someone else's exam")
  check(Boolean((await save(t2, { doc: D1, exam: EW, content: doc1 })).error), "another teacher cannot overwrite someone else's document")
  check(Boolean((await save(t1, { exam: EW, content: JSON.stringify({ ...doc1, schema: 'something/else' }) })).error), 'a document of another schema is refused')
  check(Boolean((await save(t1, { exam: EW, content: 'not json' })).error), 'content that is not JSON is refused')
  const many = { ...doc1, blocks: Array.from({ length: 301 }, () => ({ ...W.newBlock('divider'), id: `b_${randomBytes(6).toString('hex')}` })) }
  check(Boolean((await save(t1, { exam: EW, content: JSON.stringify(many) })).error), 'more than 300 blocks is refused')
  check(Boolean((await save(t1, { exam: EW, content: JSON.stringify({ ...doc1, pad: 'x'.repeat(610000) }) })).error), 'an oversized document is refused')
  check(Boolean((await save(t1, { exam: EW, content: doc1, name: '   ' })).error), 'a document needs a name')
  const foreign = W.cloneDoc(doc1); const img = W.newBlock('image'); img.path = `${T2}/${id()}/${id()}.png`; foreign.blocks.push(img)
  check(/รูปภาพ/.test(msg(await save(t1, { exam: EW, content: JSON.stringify(foreign) }))), "a document that points at a picture in another teacher's folder is refused")
  check(Boolean((await save(t1, { exam: EW, template: true, content: doc1 })).error), 'a template cannot be tied to an exam')
  const stale = await save(t1, { doc: D1, exam: EW, content: doc1, base: '2020-01-01T00:00:00Z' })
  check(stale.error?.code === 'P0002', 'saving from a stale copy (another window saved since) is refused, not merged silently', `${stale.error?.code} ${msg(stale)}`)
  const again = await save(t1, { doc: D1, exam: EW, content: doc1, base: s0.data.draft_updated_at })
  check(!again.error && again.data.created === false, 'saving with the current base works', msg(again))
}

head('database: versions — questions and marks must agree with the exam')
let V1
{
  const noScore = W.cloneDoc(doc1); noScore.blocks.find((b) => b.type === 'question').score = null
  await save(t1, { doc: D1, exam: EW, content: noScore })
  check(/คะแนน/.test(msg(await publish(t1, D1, noScore))), 'a question without marks cannot be published')
  const wrongTotal = W.cloneDoc(doc1); wrongTotal.blocks.find((b) => b.type === 'question').score = 9
  await save(t1, { doc: D1, exam: EW, content: wrongTotal })
  check(/คะแนนรวม/.test(msg(await publish(t1, D1, wrongTotal))), "a total that differs from the exam's written full marks cannot be published")
  const fewer = W.cloneDoc(doc1); fewer.blocks = fewer.blocks.filter((b, i) => b.type !== 'question' || i !== fewer.blocks.findIndex((x) => x.type === 'question'))
  await save(t1, { doc: D1, exam: EW, content: fewer })
  check(/ข้อ/.test(msg(await publish(t1, D1, fewer))), 'a different number of questions than the exam cannot be published')
  await save(t1, { doc: D1, exam: EW, content: doc1 })
  check(Boolean((await publish(t1, D1, doc1, { map: W.questionMap(doc1).slice(1) })).error), 'a question list that does not match the saved draft is refused')
  check(Boolean((await publish(t1, D1, doc1, { pages: 0 })).error), 'a page count of zero is refused')
  check(Boolean((await publish(t2, D1, doc1)).error) && Boolean((await publish(s1, D1, doc1)).error), 'another teacher or a student cannot publish it')
  const p1 = await publish(t1, D1, doc1)
  check(!p1.error && p1.data.version === 1 && p1.data.new_version === true, 'the 5 + 5 + 10 = 20 document is published as version 1', msg(p1))
  V1 = p1.data.version_id
  const p1b = await publish(t1, D1, doc1)
  check(!p1b.error && p1b.data.version_id === V1 && p1b.data.new_version === false, 'publishing the same content again makes no new version')
  const map = (await t1.from('exam_written_doc_versions').select('question_map, layout_map, page_count, content').eq('id', V1).single()).data
  const qids = doc1.blocks.filter((b) => b.type === 'question').map((b) => b.qid)
  check(map.question_map.map((q) => q.qid).join() === qids.join() && map.question_map.map((q) => q.maxScore).join() === '5,5,10' && map.layout_map.filter((r) => r.role === 'answer').length === 3 && map.layout_map.filter((r) => r.role === 'score').length === 3,
    'the version stores the question ids with their full marks, and where each answer and mark box is on the page')
  // moving things around keeps the identity of every question
  const moved = JSON.parse(JSON.stringify(doc1)); const qs = moved.blocks.filter((b) => b.type === 'question'); qs[0].x = 10; qs[0].answerHeight = 70; moved.page.margin.left = 20
  await save(t1, { doc: D1, exam: EW, content: moved })
  const p1c = await publish(t1, D1, moved)
  const map2 = (await t1.from('exam_written_doc_versions').select('question_map, checksum').eq('id', V1).single()).data
  check(!p1c.error && p1c.data.version === 1 && p1c.data.version_id === V1 && map2.question_map.map((q) => q.qid).join() === qids.join(), 'before any paper is printed, a re-publish updates version 1 in place; a layout change keeps every question id', msg(p1c))
  doc1 = moved
}

head('database: issuing papers')
let codesA
{
  const r = await issue(t1, { exam: EW, version: V1, rooms: [f.roomA] })
  codesA = new Map((r.data ?? []).map((x) => [x.student_id, x.code]))
  check(!r.error && r.data.length === 5 && r.data.every((x) => /^[0-9A-F]{20}$/.test(x.code) && !x.reused) && new Set(r.data.map((x) => x.code)).size === 5, 'room A: five students get five different opaque codes', msg(r))
  const again = await issue(t1, { exam: EW, version: V1, rooms: [f.roomA] })
  check(!again.error && again.data.every((x) => x.reused && codesA.get(x.student_id) === x.code), 'printing the same room again keeps every code')
  const one = await issue(t1, { exam: EW, version: V1, rooms: [f.roomB], students: [B[1]] })
  check(!one.error && one.data.length === 1 && one.data[0].student_id === B[1], 'a single student can be printed')
  const re = await issue(t1, { exam: EW, version: V1, rooms: [f.roomB], students: [B[1]], reissue: true })
  check(!re.error && re.data[0].code !== one.data[0].code && sql(`select status || '/' || void_reason from public.exam_written_sheets where code = :'c'`, { c: one.data[0].code }) === 'void/reissued', 'a deliberate re-issue gives a new code and cancels (does not delete) the old one')
  const g = await issue(t1, { exam: EW, version: V1, kind: 'generic' })
  const g2 = await issue(t1, { exam: EW, version: V1, kind: 'generic' })
  check(!g.error && g.data.length === 1 && g.data[0].student_id === null && g2.data[0].code === g.data[0].code, 'the blank paper has one code per version, kept on reprint')
  check(Boolean((await issue(t1, { exam: EW, version: V1, rooms: [f.roomC] })).error), 'a room that is not in the exam is refused')
  check(Boolean((await issue(t1, { exam: EW, version: V1, rooms: [f.roomA], students: [X[0]] })).error), 'a student who is not in the chosen rooms is refused')
  check(Boolean((await issue(t1, { exam: EM, version: V1, rooms: [f.roomA] })).error), 'a document cannot issue papers for a different exam')
  check(Boolean((await issue(t2, { exam: EW, version: V1, rooms: [f.roomA] })).error) && Boolean((await issue(s1, { exam: EW, version: V1, rooms: [f.roomA] })).error) && Boolean((await issue(anon, { exam: EW, version: V1, kind: 'generic' })).error), 'another teacher, a student and a visitor cannot issue papers')
  check(Boolean((await issue(t1, { exam: EW, version: V1, kind: 'nothing' })).error), 'an unknown kind of paper is refused')
  check(Boolean((await save(t1, { doc: D1, exam: EM, content: doc1 })).error), 'once papers exist, the document cannot be moved to another exam')
}

head('database: a printed version is never changed')
let V2
{
  const frozen = (await t1.from('exam_written_doc_versions').select('content, checksum').eq('id', V1).single()).data
  const next = JSON.parse(JSON.stringify(doc1)); next.blocks.find((b) => b.type === 'question').text = 'โจทย์ที่แก้ไขหลังพิมพ์แล้ว'
  await save(t1, { doc: D1, exam: EW, content: next })
  const p2 = await publish(t1, D1, next)
  V2 = p2.data?.version_id
  const after = (await t1.from('exam_written_doc_versions').select('content, checksum').eq('id', V1).single()).data
  check(!p2.error && p2.data.version === 2 && p2.data.new_version === true && V2 !== V1 && after.content === frozen.content && after.checksum === frozen.checksum, 'editing after printing makes version 2; version 1 stays byte for byte', msg(p2))
  const r = await issue(t1, { exam: EW, version: V2, rooms: [f.roomA], students: [A[0], A[1]] })
  const st = sql(`select string_agg(status || ':' || coalesce(void_reason, '-'), ',' order by issued_at) from public.exam_written_sheets where doc_id = :'d' and student_id = :'s'`, { d: D1, s: A[0] })
  check(!r.error && r.data.every((x) => !x.reused && x.code !== codesA.get(x.student_id)) && st === 'void:replaced,active:-', 'a student printed from the new version gets a new code; the old paper is cancelled, not deleted', `${msg(r)} ${st}`)
  check(sql(`select count(*) from public.exam_written_sheets where doc_id = :'d' and student_id = :'s' and status = 'active'`, { d: D1, s: A[2] }) === '1' && sql(`select count(*) from (select student_id from public.exam_written_sheets where doc_id = :'d' and status = 'active' and kind = 'personalized' group by student_id having count(*) > 1) x`, { d: D1 }) === '0', 'never two valid papers of one document for the same student')
  r.data.forEach((x) => codesA.set(x.student_id, x.code))
  doc1 = next
  const del = sql(`do $$ begin begin delete from public.exam_written_doc_versions where id = '${V1}'; raise exception 'deleted'; exception when foreign_key_violation then null; end; end $$; select 'kept'`)
  check(del === 'kept', 'a version with papers cannot be deleted even by the database owner (restrict)')
}

head('database: templates and status')
let TPL
{
  const tdoc = mkDoc('answer', null)
  const t = await save(t1, { template: true, content: tdoc, name: 'แม่แบบกระดาษคำตอบ 2 ข้อ (ทดสอบ)' })
  TPL = t.data?.doc_id
  check(!t.error && Boolean(TPL), 'a template is saved without an exam', msg(t))
  const pt = await publish(t1, TPL, tdoc)
  check(!pt.error, 'a template can be frozen for preview without exam checks', msg(pt))
  check(/แม่แบบ|รายการสอบนี้/.test(msg(await issue(t1, { exam: EW, version: pt.data?.version_id, kind: 'generic' }))), 'a template cannot issue papers — it must be copied into an exam first')
  const arch = await t1.rpc('set_exam_written_doc_status', { p_doc_id: TPL, p_status: 'archived' })
  check(!arch.error && Boolean((await save(t1, { doc: TPL, template: true, content: tdoc })).error), 'an archived document cannot be edited', msg(arch))
  check(Boolean((await t2.rpc('set_exam_written_doc_status', { p_doc_id: TPL, p_status: 'active' })).error) && Boolean((await t1.rpc('set_exam_written_doc_status', { p_doc_id: TPL, p_status: 'gone' })).error), "nobody else can change its status, and only 'active' or 'archived' exist")
  await t1.rpc('set_exam_written_doc_status', { p_doc_id: TPL, p_status: 'active' })
  const dx = await save(t2, { exam: EX, content: mkDoc('exam', { ...FACTS, questionCount: 3 }) })
  check(!dx.error, 'the other teacher has a document of their own')
}

head('security: who can read and write')
for (const [who, c] of [['another teacher', t2], ['an approved student (who has a paper of their own)', s1], ['a signed-out visitor', anon]]) {
  const counts = await Promise.all(TABLES.map(async (t) => (await c.from(t).select('id').in(t === 'exam_written_docs' ? 'id' : 'doc_id', [D1, TPL])).data?.length ?? 0))
  check(counts.every((n) => n === 0), `${who} reads no document, version or paper of this teacher`, counts.join('/'))
}
{
  const tries = [
    await t1.from('exam_written_docs').insert({ owner_id: T1, name: 'ตรง', draft: '{}', draft_checksum: 'x' }).select('id'),
    await t1.from('exam_written_docs').update({ name: 'แก้ตรง' }).eq('id', D1).select('id'),
    await t1.from('exam_written_docs').delete().eq('id', D1).select('id'),
    await t1.from('exam_written_doc_versions').update({ content: '{}' }).eq('id', V1).select('id'),
    await t1.from('exam_written_doc_versions').delete().eq('id', V1).select('id'),
    await t1.from('exam_written_sheets').insert({ exam_id: EW, doc_id: D1, doc_version_id: V1, kind: 'generic', code: 'ABCDEF0123456789ABCD', page_count: 1 }).select('id'),
    await t1.from('exam_written_sheets').update({ status: 'void' }).eq('doc_id', D1).select('id'),
    await t1.from('exam_written_sheets').delete().eq('doc_id', D1).select('id'),
  ]
  check(tries.every((r) => Boolean(r.error) || (r.data ?? []).length === 0), 'even the owner cannot insert, change or delete rows directly — only through the checked functions')
  check(Boolean((await t1.rpc('new_exam_written_sheet_code')).error), 'the code generator cannot be called from outside')
  check(sideEffects() === before, 'saving, publishing and issuing wrote no gradebook score, no assignment score and no notification', `${before} → ${sideEffects()}`)
  const audit = sql(`select string_agg(distinct action, ',' order by action) from public.exam_audit_log where exam_id = :'e'`, { e: EW })
  check(/written_doc_published/.test(audit) && /written_sheets_issued/.test(audit), "publishing and issuing are written to the exam's audit log", audit)
  const codes = sql(`select string_agg(code, ',') from public.exam_written_sheets where doc_id = :'d'`, { d: D1 }).split(',')
  check(codes.every((c) => /^[0-9A-F]{20}$/.test(c)) && W.writtenQrPayload(codes[0], 1) === `SEW1:${codes[0]}01`, 'what the QR holds is only the opaque code and the page number — no name, no student code')
}

head('storage: pictures are private, per teacher')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAFklEQVR4nGP8z4AdMOEQH5UYlcACAFibAQtQy1/DAAAAAElFTkSuQmCC', 'base64')
let PIC
{
  PIC = `${T1}/${D1}/${id()}.png`
  const up = await t1.storage.from('exam-assets').upload(PIC, PNG, { contentType: 'image/png', upsert: false })
  check(!up.error, 'a teacher uploads a PNG into their own folder', up.error?.message)
  check(Boolean((await t1.storage.from('exam-assets').upload(`${T2}/${D1}/${id()}.png`, PNG, { contentType: 'image/png' })).error), "a teacher cannot upload into another teacher's folder")
  check(Boolean((await s1.storage.from('exam-assets').upload(`${U1}/${D1}/${id()}.png`, PNG, { contentType: 'image/png' })).error), 'a student cannot upload at all, even into a folder named after themselves')
  check(Boolean((await anon.storage.from('exam-assets').upload(`${T1}/${D1}/${id()}.png`, PNG, { contentType: 'image/png' })).error), 'a visitor cannot upload')
  check(Boolean((await t1.storage.from('exam-assets').upload(`${T1}/${D1}/${id()}.pdf`, Buffer.from('%PDF-1.4'), { contentType: 'application/pdf' })).error), 'a file that is not PNG or JPEG is refused by the bucket')
  check(Boolean((await t1.storage.from('exam-assets').upload(`${T1}/${D1}/${id()}.png`, Buffer.alloc(2 * 1024 * 1024 + 10), { contentType: 'image/png' })).error), 'a file over 2 MB is refused by the bucket')
  const mine = await t1.storage.from('exam-assets').download(PIC)
  check(!mine.error && (await mine.data.arrayBuffer()).byteLength === PNG.length, 'the owner reads the picture back')
  const others = await Promise.all([t2, s1, anon].map((c) => c.storage.from('exam-assets').download(PIC)))
  const signed = await Promise.all([t2, s1, anon].map((c) => c.storage.from('exam-assets').createSignedUrl(PIC, 60)))
  check(others.every((r) => r.error) && signed.every((r) => r.error || !r.data?.signedUrl), 'another teacher, a student and a visitor can neither download it nor get a signed link')
  const pub = await fetch(`${API}/storage/v1/object/public/exam-assets/${PIC}`)
  check(!pub.ok, 'there is no public address for it (the bucket is private)', String(pub.status))
  check(Boolean((await t2.storage.from('exam-assets').remove([PIC])).error) || (await t1.storage.from('exam-assets').download(PIC)).error === null, "another teacher cannot delete it")
  const withPic = JSON.parse(JSON.stringify(doc1)); const im = W.newBlock('image'); im.path = PIC; im.ratio = 8 / 6; im.caption = 'ภาพประกอบ (ทดสอบ)'; withPic.blocks.splice(2, 0, im)
  const sv = await save(t1, { doc: D1, exam: EW, content: withPic })
  check(!sv.error, 'the document may use a picture from the owner\'s own folder', msg(sv))
  doc1 = withPic
}

head('PDF from the issued codes: read back from the pixels')
{
  const p3 = await publish(t1, D1, doc1)
  const V3 = p3.data.version_id
  const content = W.normalizeDoc(JSON.parse((await t1.from('exam_written_doc_versions').select('content').eq('id', V3).single()).data.content))
  // make it a two-page paper so that "every page belongs to the same student" is really tested
  const lay = W.layoutDoc(content, fontSet.measurer)
  const issued = (await issue(t1, { exam: EW, version: V3, rooms: [f.roomA] })).data
  const order = A.map((sid) => issued.find((x) => x.student_id === sid))
  const sheets = order.map((x, i) => ({ code: x.code, studentName: `${i === 4 ? LONG : `${names[i]}ก`} ข้อเขียนห้องหนึ่ง`, studentCode: `41${String(i + 1).padStart(3, '0')}`, classroomName: 'ม.4/1 ทดสอบ', number: i + 1 }))
  const out = await W.renderWrittenPdf({ layout: lay, fonts: fontSet, fontkit, qrCreate: QRCode.create, sheets, images: { [PIC]: { bytes: new Uint8Array(PNG), type: 'png' } }, title: 'ทดสอบ' })
  const file = join(pdfDir, 'it-roomA.pdf')
  writeFileSync(file, out.bytes)
  const info = pdfInfo(file)
  const per = lay.pages.length
  check(per >= 2 && out.sheetsDrawn === 5 && info.pages === 5 * per && Math.abs(info.size[0] - 595.276) < 0.01 && Math.abs(info.size[1] - 841.89) < 0.01, `five students × ${per} pages on A4 (210 × 297 mm)`, JSON.stringify(info))
  check(out.shortened.includes('name'), 'a very long name is shortened to fit its field instead of running over the page')
  const fontsIn = pdfFonts(file)
  check(fontsIn.length >= 2 && fontsIn.every((l) => /\byes\b/.test(l)), 'every font in the PDF is embedded', fontsIn.join(' | '))
  const txt = pdfText(file, 1, per)
  check(/ม\.4\/1/.test(txt) && txt.includes('41001'), 'the student strip carries room and student code as real text')
  if (RASTER) {
    const owner = (code) => sql(`select student_id || '/' || classroom_id || '/' || doc_version_id || '/' || page_count from public.exam_written_sheets where code = :'c' and status = 'active'`, { c: code })
    let good = 0; let total = 0
    for (const s of [0, 2, 4]) for (let p = 0; p < per; p++) {
      total++
      const hit = readQr(rasterise(file, s * per + p + 1), lay.pages[p])
      if (hit && hit.page === p + 1 && !hit.preview && owner(hit.code) === `${A[s]}/${f.roomA}/${V3}/${per}`) good++
    }
    check(good === total, `the QR on every page (seats 1, 3, 5 × ${per} pages) is read from the pixels and leads to the right student, room, version and page`, `${good}/${total}`)
    const img = rasterise(file, 1)
    const dark = (x, y, w, h) => { let n = 0; for (let yy = Math.floor(px(y)); yy < px(y + h); yy++) for (let xx = Math.floor(px(x)); xx < px(x + w); xx++) if (img.data[yy * img.width + xx] < 110) n++; return n }
    const marks = lay.pages[0].furniture.filter((p) => p.t === 'mark')
    check(marks.length === 4 && marks.every((m) => dark(m.x, m.y, m.size, m.size) > px(m.size) * px(m.size) * 0.9), 'the four corner marks are solid at the positions the layout gives')
    const ans = lay.regions.find((r) => r.role === 'answer' && r.page === 0)
    check(Boolean(ans) && dark(ans.x + 2, ans.y + 1, ans.w - 4, Math.min(5, ans.h - 2)) < px(ans.w) * 3, 'the first answer area is clear for writing where the stored map says it is')
  } else check(false, 'pdftoppm is not installed: the rasterised PDF could not be checked')
  const blank = await W.renderWrittenPdf({ layout: lay, fonts: fontSet, fontkit, qrCreate: QRCode.create, sheets: [{ code: W.PREVIEW_SHEET_CODE }], images: { [PIC]: { bytes: new Uint8Array(PNG), type: 'png' } }, title: 'ตัวอย่าง' })
  const bfile = join(pdfDir, 'it-preview.pdf'); writeFileSync(bfile, blank.bytes)
  check(pdfText(bfile, 1, 1).includes('ตัวอย่าง') && !pdfText(bfile, 1, per).includes('41001'), 'a preview is marked as a sample and carries no student data')
}

// ── browser ──────────────────────────────────────────────────────────
const vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { env: { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }, stdio: 'ignore', detached: true })
const errors = []
let offline = false // while the test cuts the connection on purpose, the browser's own network errors are expected
const watch = (page, label) => {
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message.slice(0, 160)}`))
  const stackGap = /realtime\/v1\/websocket|google-oauth-status|Failed to load resource: net::ERR_FAILED/
  page.on('console', (m) => { if (m.type() === 'error' && !offline && !stackGap.test(m.text())) errors.push(`${label}: ${m.text().slice(0, 160)}`) })
  return page
}
const loginAt = async (page, path, who) => {
  await page.goto(`${WEB}${path}`)
  await page.locator('input[type="email"]').fill(email(who))
  await page.locator('input[type="password"]').fill(password)
  await page.locator('form button[type="submit"]').click()
}
const tid = (page, t) => page.getByTestId(t)
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
const grab = async (page, action, name) => {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), action()])
  const file = join(pdfDir, name)
  await dl.saveAs(file)
  return { file, suggested: dl.suggestedFilename() }
}
const openExport = async (page) => { if (!(await tid(page, 'written-export').isVisible())) await tid(page, 'tb-download').click(); await tid(page, 'written-export').waitFor() }
const saved = (page) => page.locator('[data-testid="written-editor"][data-save-state="saved"]').waitFor({ timeout: 20000 })
const blocks = (page) => page.locator('[data-testid="written-block"]')
const order = (page) => page.evaluate(() => [...new Set([...document.querySelectorAll('[data-testid="written-block"]')].map((e) => e.getAttribute('data-block-id')))])
const types = (page) => page.evaluate(() => { const seen = new Set(); const out = []; for (const g of document.querySelectorAll('[data-block]')) { const i = g.getAttribute('data-block'); if (!seen.has(i)) { seen.add(i); out.push(g.getAttribute('data-type')) } } return out })
const paperText = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid="written-page"] svg text')].map((t) => t.textContent).join('\n'))
const blockOf = (page, type, nth = 0) => page.locator(`g[data-type="${type}"] [data-testid="written-block"]`).nth(nth)
const dragBy = async (page, locator, dx, dy) => {
  const b = await locator.boundingBox()
  const x = b.x + b.width / 2; const y = b.y + b.height / 2
  await page.mouse.move(x, y); await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8)
  await page.mouse.up()
}
const sheetCount = (d, where = `status = 'active' and kind = 'personalized'`) => Number(sql(`select count(*) from public.exam_written_sheets where doc_id = :'d' and ${where}`, { d }))
let browser
try {
  for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
  // a UTF-8 locale, or headless Chromium names every Thai-named download "download"
  browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })

  head('browser: desktop — library and a new document')
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true })
  const page = watch(await ctx.newPage(), 'desktop')
  await loginAt(page, '/login', 't1')
  await page.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
  await page.goto(`${WEB}/teacher/exams/sheets`)
  await tid(page, 'paper-tab-written').click()
  await tid(page, 'written-library').waitFor({ timeout: 20000 })
  check(/\/teacher\/exams\/paper$/.test(page.url()) && (await tid(page, 'written-doc-card').count()) >= 1, 'the written designer is reached from "ออกแบบกระดาษคำตอบ" and lists this teacher\'s documents')
  const options = await tid(page, 'new-target').locator('option').allTextContents()
  check(options.some((o) => o.includes('สอบกลางภาค ข้อเขียน')) && options.some((o) => o.includes('ผสม')) && !options.some((o) => o.includes('ปรนัยล้วน')) && !options.some((o) => o.includes('วิชาของครูอีกคน')), 'only this teacher\'s exams that have a written part are offered', options.join(' | '))
  await page.screenshot({ path: `${SHOTS}/d-01-library.png`, fullPage: true })
  await tid(page, 'new-target').selectOption(EW)
  await tid(page, 'new-name').fill('ข้อสอบอัตนัยกลางภาค พระพุทธศาสนา (ทดสอบ)')
  await tid(page, 'new-create').click()
  await tid(page, 'written-canvas').waitFor({ timeout: 30000 })
  const DOC = new URL(page.url()).searchParams.get('doc')
  await page.waitForFunction(() => document.fonts.check("14px 'ClassN Written Sarabun'"), null, { timeout: 15000 })
  const t0 = await types(page)
  check(Boolean(DOC) && t0.filter((t) => t === 'question').length === 3 && t0.includes('heading') && t0.includes('instructions') && t0.includes('score'), 'a new document starts from the exam: heading, instructions, three questions, score box', t0.join(','))
  check((await tid(page, 'written-checks-ok').isVisible()) && (await tid(page, 'written-page-size').textContent()).includes('210 × 297') && (await tid(page, 'written-qr').count()) >= 1, 'it already agrees with the exam (3 questions, 5 + 5 + 10 = 20), on a real A4 page with its QR')
  const pageBox = await tid(page, 'written-page').first().boundingBox()
  check(Math.abs(pageBox.height / pageBox.width - 297 / 210) < 0.005, 'the paper on screen has the true proportions of A4')

  head('browser: toolbox, properties, undo and redo')
  await blockOf(page, 'question', 0).click()
  await tid(page, 'prop-text').fill('อธิบายหลักอริยสัจ 4 พร้อมยกตัวอย่างการนำไปใช้ในชีวิตประจำวัน')
  await page.waitForTimeout(200)
  check((await paperText(page)).includes('อธิบายหลักอริยสัจ 4'), 'typing in the properties panel changes the paper at once')
  await tid(page, 'prop-score').fill('7')
  await page.locator('[data-testid="written-problem"][data-level="error"]').first().waitFor({ timeout: 5000 })
  const problems = (await tid(page, 'written-problem').allTextContents()).join(' | ')
  check(/22|20/.test(problems) && /คะแนน/.test(problems), 'changing one mark to 7 is reported: the total no longer equals the exam\'s 20', problems)
  await page.waitForTimeout(1300)
  await tid(page, 'tb-undo').click()
  check((await tid(page, 'written-checks-ok').isVisible()) && (await tid(page, 'prop-score').inputValue()) === '5', 'undo brings the mark back to 5 and the check passes again')
  await tid(page, 'tb-redo').click()
  check((await tid(page, 'prop-score').inputValue()) === '7', 'redo applies it again')
  await page.locator('body').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+z')
  check(await tid(page, 'written-checks-ok').isVisible(), 'Ctrl+Z works from the keyboard')
  await blockOf(page, 'question', 0).click()
  await tid(page, 'prop-add-sub').click(); await tid(page, 'prop-add-sub').click()
  check((await tid(page, 'prop-sub').count()) === 2, 'sub-questions can be added to a question')
  await page.keyboard.press('Escape')
  await tid(page, 'tb-undo').click(); await tid(page, 'tb-undo').click()

  const n0 = (await order(page)).length
  await tid(page, 'tool-box').click()
  check((await order(page)).length === n0 + 1 && (await tid(page, 'written-block-props').getAttribute('data-block-type')) === 'box', 'clicking a toolbox item adds it and selects it')
  await tid(page, 'tool-divider').dragTo(tid(page, 'written-page').first(), { targetPosition: { x: 300, y: 260 } })
  const t1types = await types(page)
  check(t1types.length === n0 + 2 && t1types.indexOf('divider') > 0 && t1types.indexOf('divider') < t1types.length - 1, 'dragging a toolbox item onto the paper inserts it where it is dropped', t1types.join(','))
  for (const t of ['text', 'lines', 'table', 'drawing', 'signature', 'map', 'image', 'break', 'heading', 'instructions', 'question', 'score']) await tid(page, `tool-${t}`).click()
  const all = new Set(await types(page))
  check(['text', 'heading', 'instructions', 'question', 'lines', 'box', 'table', 'image', 'map', 'drawing', 'score', 'signature', 'divider', 'break'].every((t) => all.has(t)), 'all fourteen kinds of element can be placed', [...all].join(','))
  for (let i = 0; i < 12; i++) await tid(page, 'tb-undo').click()
  check((await order(page)).length === n0 + 2, 'twelve undos take the twelve additions back one by one')

  head('browser: drag, resize, align, keyboard')
  {
    const before2 = await order(page)
    const types2 = await types(page)
    const iIns = types2.indexOf('instructions')
    const q2 = blockOf(page, 'question', 1); const bq = await q2.boundingBox(); const bi = await blockOf(page, 'instructions').boundingBox()
    await dragBy(page, blockOf(page, 'instructions'), 0, bq.y + bq.height / 2 + 12 - (bi.y + bi.height / 2))
    const after2 = await order(page)
    check(after2.length === before2.length && after2.indexOf(before2[iIns]) > iIns, 'dragging a block down the page moves it after the blocks it passed', `${iIns} → ${after2.indexOf(before2[iIns])}`)
    await tid(page, 'tb-undo').click()
    check((await order(page)).join() === before2.join(), 'and one undo puts it back')

    await blockOf(page, 'box').click()
    const h0 = Number(await tid(page, 'prop-h').inputValue())
    await dragBy(page, tid(page, 'written-handle-s'), 0, 60)
    const h1 = Number(await tid(page, 'prop-h').inputValue())
    check(h1 > h0 + 5, 'the bottom handle makes the answer box taller', `${h0} → ${h1} mm`)
    await dragBy(page, tid(page, 'written-handle-e'), -200, 0)
    const w1 = Number(await tid(page, 'prop-w').inputValue())
    check(w1 > 20 && w1 < 170, 'the side handle sets its width in millimetres', `${w1} mm`)
    await dragBy(page, blockOf(page, 'box'), 61, 3)
    const x1 = Number(await tid(page, 'prop-x').inputValue())
    check(x1 > 5 && Number.isInteger(x1 * 10), 'dragging sideways indents it, snapped to the grid', `${x1} mm`)
    await tid(page, 'tb-align').selectOption('center')
    const x2 = Number(await tid(page, 'prop-x').inputValue())
    check(Math.abs(x2 - (180 - w1) / 2) < 0.6, 'align centre puts it in the middle of the text area', `${x2} vs ${(180 - w1) / 2}`)
    await page.locator('body').click({ position: { x: 5, y: 5 } })
    await blockOf(page, 'box').click()
    await page.keyboard.press('Control+d')
    check((await types(page)).filter((t) => t === 'box').length === 2, 'Ctrl+D duplicates the selected block')
    await page.keyboard.press('Delete')
    check((await types(page)).filter((t) => t === 'box').length === 1, 'Delete removes it')
    await blockOf(page, 'question', 0).click()
    await blockOf(page, 'question', 1).click({ modifiers: ['Shift'] })
    check(await tid(page, 'written-multi').isVisible(), 'Shift+click selects several blocks')
    await page.keyboard.press('Escape')
    await tid(page, 'tb-grid').click(); await tid(page, 'tb-zoom-in').click()
    check((await tid(page, 'written-grid').count()) >= 1 && (await tid(page, 'written-margins').count()) >= 1 && /\d+%/.test(await tid(page, 'tb-zoom-value').textContent()), 'grid, page margins and zoom are available')
    await tid(page, 'tb-zoom-fit').click(); await tid(page, 'tb-grid').click()
  }
  await page.screenshot({ path: `${SHOTS}/d-02-designer.png` })
  await blockOf(page, 'question', 0).click()
  await page.screenshot({ path: `${SHOTS}/d-03-designer-question-selected.png` })
  await page.keyboard.press('Escape')

  head('browser: page setup, fonts, pictures')
  {
    await tid(page, 'page-size').selectOption('a5')
    check((await tid(page, 'written-page-size').textContent()).includes('148 × 210'), 'A5 portrait is 148 × 210 mm')
    await tid(page, 'page-orientation').selectOption('landscape')
    const b = await tid(page, 'written-page').first().boundingBox()
    check((await tid(page, 'written-page-size').textContent()).includes('210 × 148') && Math.abs(b.width / b.height - 210 / 148) < 0.005, 'A5 landscape is 210 × 148 mm, and the page turns')
    await tid(page, 'page-size').selectOption('a4')
    check((await tid(page, 'written-page-size').textContent()).includes('297 × 210'), 'A4 landscape is 297 × 210 mm')
    await tid(page, 'page-orientation').selectOption('portrait')
    await tid(page, 'page-font').selectOption('noto')
    await page.waitForTimeout(200)
    const fam = await page.evaluate(() => document.querySelector('[data-testid="written-page"] g[data-type="instructions"] text')?.getAttribute('font-family'))
    check(/Noto/.test(fam ?? '') && (await page.evaluate(() => document.fonts.check("14px 'ClassN Written Noto Thai'"))), 'Noto Sans Thai can be chosen and is drawn with the shipped font file', fam)
    await tid(page, 'page-font').selectOption('sarabun')
    await tid(page, 'page-header').fill('โรงเรียนทดสอบ — ข้อสอบกลางภาค')
    await tid(page, 'page-footer').fill('ห้ามนำข้อสอบออกจากห้องสอบ')
    await tid(page, 'page-margin-left').fill('20')
    await page.waitForTimeout(200)
    check((await paperText(page)).includes('โรงเรียนทดสอบ — ข้อสอบกลางภาค') && (await paperText(page)).includes('ห้ามนำข้อสอบออกจากห้องสอบ') && /หน้า 1\/\d/.test(await paperText(page)), 'header, footer and page numbers appear on the paper')
    const pages0 = await tid(page, 'written-page').count()
    await tid(page, 'tool-break').click()
    await tid(page, 'tool-text').click()
    check((await tid(page, 'written-page').count()) === pages0 + 1, 'a page break starts a new page')
    await tid(page, 'written-page-next').click()
    await page.waitForTimeout(600)
    check((await tid(page, 'written-page-indicator').textContent()).includes(`${Math.min(2, pages0 + 1)}/${pages0 + 1}`), 'page navigation moves to the next page')
    await tid(page, 'tb-undo').click(); await tid(page, 'tb-undo').click()

    await tid(page, 'tool-image').click()
    const shot = await page.screenshot({ clip: { x: 300, y: 300, width: 240, height: 160 } })
    await tid(page, 'prop-image-file').setInputFiles({ name: 'ภาพประกอบ.png', mimeType: 'image/png', buffer: shot })
    await page.locator('[data-testid="written-page"] svg image').first().waitFor({ timeout: 20000 })
    await saved(page)
    const stored = sql(`select count(*) from storage.objects where bucket_id = 'exam-assets' and name like :'p'`, { p: `${T1}/${DOC}/%` })
    check(stored === '1', "an uploaded picture is drawn on the paper and stored in the teacher's private folder for this document", stored)
    await tid(page, 'prop-image-file').setInputFiles({ name: 'เอกสาร.png', mimeType: 'image/png', buffer: Buffer.from('%PDF-1.4 not a picture') })
    await page.getByText('รองรับเฉพาะไฟล์รูปภาพ PNG หรือ JPG').first().waitFor({ timeout: 8000 })
    check(sql(`select count(*) from storage.objects where bucket_id = 'exam-assets' and name like :'p'`, { p: `${T1}/${DOC}/%` }) === '1', 'a file that only pretends to be a picture is refused before it is sent')
    await page.keyboard.press('Escape')
  }

  head('browser: autosave, reload, recovery')
  {
    await saved(page)
    const kept = await order(page)
    const draft = sql(`select draft from public.exam_written_docs where id = :'d'`, { d: DOC })
    check(draft.includes('อธิบายหลักอริยสัจ 4') && draft.includes('ห้ามนำข้อสอบออกจากห้องสอบ'), 'the draft is saved by itself, without pressing save')
    await page.reload()
    await tid(page, 'written-canvas').waitFor({ timeout: 30000 })
    check((await order(page)).join() === kept.join() && (await paperText(page)).includes('อธิบายหลักอริยสัจ 4') && (await tid(page, 'written-name').inputValue()).includes('พระพุทธศาสนา'), 'after a browser refresh the document is as it was left')
    // the connection drops: the edit stays in this browser and comes back after a refresh
    offline = true
    await page.route('**/rpc/save_exam_written_doc', (r) => r.abort())
    await tid(page, 'page-footer').fill('แก้ไขระหว่างเน็ตหลุด')
    await page.locator('[data-testid="written-editor"][data-save-state="error"]').waitFor({ timeout: 15000 })
    check((await tid(page, 'written-save-state').textContent()).includes('บันทึกไม่สำเร็จ'), 'when saving fails the editor says so')
    await page.unroute('**/rpc/save_exam_written_doc')
    offline = false
    page.once('dialog', (d) => { void d.accept() })
    await page.reload()
    await tid(page, 'written-canvas').waitFor({ timeout: 30000 })
    check((await tid(page, 'page-footer').inputValue()) === 'แก้ไขระหว่างเน็ตหลุด', 'the unsaved edit is recovered from this browser after the refresh')
    await saved(page)
    check(sql(`select draft from public.exam_written_docs where id = :'d'`, { d: DOC }).includes('แก้ไขระหว่างเน็ตหลุด'), 'and is then saved to the server')
    await tid(page, 'page-footer').fill('ห้ามนำข้อสอบออกจากห้องสอบ')
    await page.keyboard.press('Control+s')
    await saved(page)
  }

  head('browser: PDF — preview, per student, per room, versions')
  let perDoc
  {
    await openExport(page)
    await tid(page, 'written-export').waitFor()
    await tid(page, 'export-preview').check()
    const pv = await grab(page, () => tid(page, 'export-download').click(), 'b-preview.pdf')
    perDoc = pdfInfo(pv.file).pages
    check(perDoc >= 2 && pv.suggested.endsWith('.pdf') && pv.suggested.includes('ตัวอย่าง') && pdfText(pv.file).includes('ตัวอย่าง') && sheetCount(DOC, 'true') === 0, 'a preview PDF downloads with a Thai file name, is marked as a sample, and issues no code', `${perDoc} pages ${pv.suggested}`)
    const size = pdfInfo(pv.file).size
    check(Math.abs(size[0] - 595.276) < 0.01 && Math.abs(size[1] - 841.89) < 0.01 && pdfFonts(pv.file).every((l) => /\byes\b/.test(l)) && pdfText(pv.file, 1, perDoc).includes('อริยสัจ'), 'the PDF is a true A4 with embedded fonts and real Thai text')

    await tid(page, 'export-personalized').check()
    check((await tid(page, 'export-room').count()) === 2, 'the rooms of the exam are offered')
    const all8 = await grab(page, () => tid(page, 'export-download').click(), 'b-all.pdf')
    await page.getByText(/สร้างกระดาษ 8 ชุด/).first().waitFor({ timeout: 20000 })
    const info = pdfInfo(all8.file)
    check(info.pages === 8 * perDoc && sheetCount(DOC) === 8 && /v1\.pdf$/.test(all8.suggested), 'both rooms in one file: eight students, eight codes, version 1', `${info.pages} pages, ${sheetCount(DOC)} sheets, ${all8.suggested}`)
    const text = pdfText(all8.file, 1, info.pages)
    check(text.includes('41001') && text.includes('42003') && text.includes('ม.4/2') && text.includes('ทดลองก'), 'names, rooms and student codes of the roster are printed')
    if (RASTER) {
      const content = W.normalizeDoc(JSON.parse(sql(`select content from public.exam_written_doc_versions where doc_id = :'d' and version = 1`, { d: DOC })))
      const lay = W.layoutDoc(content, fontSet.measurer)
      const hits = [1, perDoc, perDoc * 5 + 1, info.pages].map((p) => ({ p, hit: readQr(rasterise(all8.file, p), lay.pages[(p - 1) % perDoc]) }))
      const who = (code) => sql(`select student_id from public.exam_written_sheets where code = :'c' and status = 'active'`, { c: code })
      check(lay.pages.length === perDoc && hits.every((h) => h.hit && h.hit.page === ((h.p - 1) % perDoc) + 1) && who(hits[0].hit.code) === A[0] && hits[1].hit.code === hits[0].hit.code && who(hits[2].hit.code) === B[0] && who(hits[3].hit.code) === B[2],
        'in the downloaded file the QR of the first and last page of a paper is the same student, and seats map to the right people', JSON.stringify(hits.map((h) => h.hit)))
    } else check(false, 'pdftoppm is not installed')

    await openExport(page)
    await tid(page, 'export-combine').uncheck()
    const got = []
    const onDl = (d) => got.push(d)
    page.on('download', onDl)
    await tid(page, 'export-download').click()
    for (let i = 0; i < 60 && got.length < 2; i++) await sleep(500)
    page.off('download', onDl)
    const roomFiles = await Promise.all(got.map(async (d, i) => { const file = join(pdfDir, `b-room-${i}.pdf`); await d.saveAs(file); return { file, name: d.suggestedFilename() } }))
    check(roomFiles.length === 2 && roomFiles.map((r) => pdfInfo(r.file).pages).sort((a, b) => a - b).join() === [3 * perDoc, 5 * perDoc].join() && sheetCount(DOC) === 8 && sheetCount(DOC, `status = 'void'`) === 0, 'per-room files: 5 and 3 students, the same eight codes kept', roomFiles.map((r) => r.name).join(' | '))
    await page.keyboard.press('Escape')

    await openExport(page)
    await tid(page, 'export-student').selectOption(A[2])
    const one = await grab(page, () => tid(page, 'export-download').click(), 'b-one.pdf')
    check(pdfInfo(one.file).pages === perDoc && pdfText(one.file).includes('41003'), 'one student alone can be printed')
    await tid(page, 'export-student').selectOption('')
    await tid(page, 'export-generic').check()
    const gen = await grab(page, () => tid(page, 'export-download').click(), 'b-generic.pdf')
    check(pdfInfo(gen.file).pages === perDoc && !pdfText(gen.file, 1, perDoc).includes('4100') && sheetCount(DOC, `kind = 'generic' and status = 'active'`) === 1, 'a blank paper without a name has its own code')
    await page.keyboard.press('Escape')
    await tid(page, 'written-version-note').waitFor({ timeout: 10000 })
    check((await tid(page, 'written-version-note').textContent()).includes('เวอร์ชัน 1'), 'the editor says that version 1 has been printed and will not change')

    // edit after printing → version 2, with a warning before codes are replaced
    const frozen = sql(`select md5(content) from public.exam_written_doc_versions where doc_id = :'d' and version = 1`, { d: DOC })
    await blockOf(page, 'question', 1).click()
    await tid(page, 'prop-text').fill('วิเคราะห์กรณีศึกษาที่กำหนดให้ (แก้ไขหลังพิมพ์)')
    await page.keyboard.press('Escape')
    await openExport(page)
    await tid(page, 'export-personalized').check()
    await tid(page, 'export-combine').check()
    await tid(page, 'export-download').click()
    await page.getByText('มีกระดาษฉบับก่อนหน้าที่ออกไปแล้ว').waitFor({ timeout: 20000 })
    check(sheetCount(DOC, `status = 'void'`) === 0, 'before replacing printed papers the teacher is warned, and nothing is cancelled yet')
    const v2 = await grab(page, () => page.getByRole('button', { name: 'ออกกระดาษชุดใหม่' }).click(), 'b-v2.pdf')
    await page.getByText(/สร้างกระดาษ 8 ชุด/).first().waitFor({ timeout: 20000 })
    check(/v2\.pdf$/.test(v2.suggested) && sheetCount(DOC) === 8 && sheetCount(DOC, `status = 'void' and void_reason = 'replaced'`) === 8 && sql(`select md5(content) from public.exam_written_doc_versions where doc_id = :'d' and version = 1`, { d: DOC }) === frozen && pdfText(v2.file, 1, perDoc).includes('แก้ไขหลังพิมพ์'),
      'after confirming: version 2 is printed, the eight old codes are cancelled, and version 1 is untouched', v2.suggested)
    await page.keyboard.press('Escape')

    // a document that disagrees with the exam cannot be printed for real
    await blockOf(page, 'question', 0).click()
    await tid(page, 'prop-score').fill('9')
    await page.keyboard.press('Escape')
    await openExport(page)
    await tid(page, 'export-blocked').waitFor({ timeout: 5000 })
    check((await tid(page, 'export-download').isDisabled()) && (await tid(page, 'export-open').isDisabled()), 'with a wrong total the real print is blocked (only the sample stays available)')
    await tid(page, 'export-preview').check()
    check(await tid(page, 'export-download').isEnabled(), 'the sample can still be made to look at the layout')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(1300)
    await tid(page, 'tb-undo').click()
    await tid(page, 'written-checks-ok').waitFor({ timeout: 5000 })
    await page.screenshot({ path: `${SHOTS}/d-04-designer-after-print.png` })
    await openExport(page)
    await tid(page, 'written-export').waitFor()
    await page.screenshot({ path: `${SHOTS}/d-05-export-dialog.png` })
    await page.keyboard.press('Escape')
  }

  head('browser: answer-only paper, templates, library')
  let COPY
  {
    await tid(page, 'page-kind').selectOption('answer')
    await page.waitForTimeout(300)
    const txt = await paperText(page)
    check(!txt.includes('อธิบายหลักอริยสัจ 4') && /ข้อ\s*1|1\./.test(txt), 'as an answer paper the same document shows numbers and writing space, not the question text')
    await page.screenshot({ path: `${SHOTS}/d-06-answer-paper.png` })
    await tid(page, 'page-kind').selectOption('exam')
    await saved(page)
    await tid(page, 'tb-as-template').click()
    await page.getByText('บันทึกเป็นแม่แบบแล้ว').first().waitFor({ timeout: 15000 })
    await tid(page, 'written-back').click()
    await tid(page, 'written-library').waitFor({ timeout: 20000 })
    await page.getByRole('radio', { name: /แม่แบบ/ }).click()
    const tplCard = page.locator('[data-testid="written-doc-card"]', { hasText: 'พระพุทธศาสนา (ทดสอบ) (แม่แบบ)' })
    check((await tplCard.count()) === 1, 'the document is saved as a template (a copy; the exam document stays as it is)')
    await page.screenshot({ path: `${SHOTS}/d-07-templates.png`, fullPage: true })
    const tplId = await tplCard.getAttribute('data-doc-id')
    const qidsDoc = JSON.parse(sql(`select draft from public.exam_written_docs where id = :'d'`, { d: DOC })).blocks.filter((b) => b.type === 'question').map((b) => b.qid)
    const tplDraft = JSON.parse(sql(`select draft from public.exam_written_docs where id = :'d'`, { d: tplId }))
    check(sql(`select is_template::text || '/' || coalesce(exam_id::text, 'none') from public.exam_written_docs where id = :'d'`, { d: tplId }) === 'true/none' && tplDraft.blocks.filter((b) => b.type === 'question').every((b) => !qidsDoc.includes(b.qid)), 'the template is not tied to an exam and its questions have identities of their own')
    await tplCard.getByTestId('doc-use').click()
    await tid(page, 'use-exam').selectOption(EM)
    await tid(page, 'use-confirm').click()
    await tid(page, 'written-canvas').waitFor({ timeout: 30000 })
    COPY = new URL(page.url()).searchParams.get('doc')
    const reuse = (await tid(page, 'written-problem').allTextContents()).join(' | ')
    check(COPY !== tplId && sql(`select exam_id from public.exam_written_docs where id = :'d'`, { d: COPY }) === EM && /2 ข้อ|3 ข้อ/.test(reuse), 'a template is reused with another exam as a copy, and the designer points out that this exam has 2 questions, not 3', reuse)
    await tid(page, 'written-back').click()
    await tid(page, 'written-library').waitFor({ timeout: 20000 })
    const card = page.locator(`[data-testid="written-doc-card"][data-doc-id="${COPY}"]`)
    const nDocs = Number(sql(`select count(*) from public.exam_written_docs where owner_id = :'t'`, { t: T1 }))
    await card.getByTestId('doc-duplicate').click()
    await page.getByText('ทำสำเนาแล้ว').first().waitFor({ timeout: 15000 })
    check(Number(sql(`select count(*) from public.exam_written_docs where owner_id = :'t'`, { t: T1 })) === nDocs + 1, 'a document can be duplicated')
    await page.locator(`[data-testid="written-doc-card"][data-doc-id="${COPY}"]`).getByTestId('doc-archive').click()
    await page.getByText('เก็บเอกสารแล้ว').first().waitFor({ timeout: 15000 })
    await page.getByRole('radio', { name: /เก็บถาวร/ }).click()
    const arch = page.locator(`[data-testid="written-doc-card"][data-doc-id="${COPY}"]`)
    check((await arch.count()) === 1, 'an archived document moves to its own group (nothing is deleted)')
    await arch.getByTestId('doc-open').click()
    await tid(page, 'written-canvas').waitFor({ timeout: 30000 })
    check((await tid(page, 'written-save-state').textContent()).includes('อ่านอย่างเดียว') && (await tid(page, 'tool-text').isDisabled()) && (await blocks(page).count()) === 0, 'an archived document opens read-only')
    await tid(page, 'written-back').click()
    await tid(page, 'written-library').waitFor({ timeout: 20000 })
    await page.getByRole('radio', { name: /เก็บถาวร/ }).click()
    await page.locator(`[data-testid="written-doc-card"][data-doc-id="${COPY}"]`).getByTestId('doc-restore').click()
    await page.getByText('กู้คืนเอกสารแล้ว').first().waitFor({ timeout: 15000 })
    check(sql(`select status from public.exam_written_docs where id = :'d'`, { d: COPY }) === 'active', 'and can be restored')
  }

  head('browser: other accounts')
  {
    const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const p2 = watch(await c2.newPage(), 'teacher2')
    await loginAt(p2, '/login', 't2')
    await p2.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
    await p2.goto(`${WEB}/teacher/exams/paper`)
    await tid(p2, 'written-library').waitFor({ timeout: 20000 })
    const body = await p2.locator('body').innerText()
    check(!body.includes('พระพุทธศาสนา') && (await tid(p2, 'written-doc-card').count()) === 1, "another teacher's library shows only their own document")
    await p2.goto(`${WEB}/teacher/exams/paper?doc=${DOC}`)
    await p2.getByText('ไม่พบเอกสารนี้').first().waitFor({ timeout: 20000 })
    check((await tid(p2, 'written-canvas').count()) === 0, "opening another teacher's document by its address shows nothing")
    await c2.close()
    const c3 = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })
    const p3 = watch(await c3.newPage(), 'student')
    await loginAt(p3, '/student/login', 's1')
    await p3.waitForURL(/\/student/, { timeout: 30000 })
    await p3.goto(`${WEB}/teacher/exams/paper?doc=${DOC}`)
    await p3.waitForTimeout(2500)
    check(!/teacher\/exams/.test(p3.url()) && (await tid(p3, 'written-canvas').count()) === 0 && !(await p3.locator('body').innerText()).includes('อริยสัจ'), 'a student who types the address of the draft is turned away and sees no question', p3.url())
    await c3.close()
  }

  head('browser: phone and six widths')
  const overflow = []
  for (const w of [360, 390, 768, 1024, 1440, 1920]) {
    const c = await browser.newContext({ viewport: { width: w, height: w < 800 ? 800 : 900 }, isMobile: w < 768, hasTouch: w < 768, deviceScaleFactor: w === 390 ? 2 : 1, acceptDownloads: true })
    const p = watch(await c.newPage(), `w${w}`)
    await loginAt(p, '/login', 't1')
    await p.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
    await p.goto(`${WEB}/teacher/exams/paper`)
    await tid(p, 'written-library').waitFor({ timeout: 20000 })
    await p.waitForTimeout(300)
    if (await sideways(p)) overflow.push(`library@${w}`)
    if (w === 390) await p.screenshot({ path: `${SHOTS}/m-01-library-mobile.png`, fullPage: true })
    await p.goto(`${WEB}/teacher/exams/paper?doc=${DOC}`)
    await tid(p, 'written-canvas').waitFor({ timeout: 30000 })
    await p.waitForTimeout(500)
    if (await sideways(p)) overflow.push(`designer@${w}`)
    const pb = await tid(p, 'written-page').first().boundingBox()
    if (pb.width > w) overflow.push(`paper wider than screen@${w}`)
    if (w === 390) {
      await p.screenshot({ path: `${SHOTS}/m-02-designer-mobile.png` })
      const n = (await order(p)).length
      await tid(p, 'tool-lines').tap()
      check((await order(p)).length === n + 1 && (await tid(p, 'written-block-props').isVisible()), 'on a phone: the paper fits the screen, a tap on the toolbox adds an element and its settings open')
      await tid(p, 'prop-lines').fill('4')
      await p.screenshot({ path: `${SHOTS}/m-03-designer-mobile-props.png`, fullPage: true })
      await tid(p, 'tb-undo').tap(); await tid(p, 'tb-undo').tap()
      await tid(p, 'tb-download').tap()
      await tid(p, 'export-preview').check()
      const dl = await grab(p, () => tid(p, 'export-download').tap(), 'phone.pdf')
      check(pdfInfo(dl.file).pages >= 2, 'a PDF can be downloaded from the phone layout')
    }
    if (w === 1920) await p.screenshot({ path: `${SHOTS}/d-08-designer-1920.png` })
    await c.close()
  }
  check(overflow.length === 0, 'no sideways overflow in the library and the designer at 360, 390, 768, 1024, 1440, 1920 px', overflow.join(', '))
  check(errors.length === 0, 'no console or page errors', errors.slice(0, 4).join(' | '))
  check(sideEffects() === before, 'after everything in the browser: still no gradebook score, assignment score or notification written', `${before} → ${sideEffects()}`)
} finally {
  await browser?.close()
  try { process.kill(-vite.pid) } catch { /* already gone */ }
}
const failed = results.filter((x) => !x).length
console.log(`\n${failed ? 'WRITTEN DESIGNER: PROBLEMS' : 'WRITTEN DESIGNER PASSED'} — ${results.length - failed} of ${results.length} checks · screenshots: ${SHOTS} · PDFs: ${pdfDir}`)
process.exit(failed ? 1 : 0)
