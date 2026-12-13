#!/usr/bin/env node
// Smart Exam Studio — Phase 11.2 (objective answer sheets). DEV ONLY, invented data only.
//
//   STACK_STORAGE=1 bash scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/exam-sheets-it.mjs [screenshot-dir]
//
// Database and API, with real sign-ins: templates are saved only through save_exam_sheet_template
// (the geometry must match the counts; a version that issued sheets is never changed), sheets get
// their codes only through issue_exam_sheets (rooms and students must belong to the exam; a reprint
// keeps its code; a replaced sheet is voided, not deleted), and nobody but the owner reads anything.
// PDF: the file made from the issued codes is rasterised and its QR codes are read back and looked
// up in the database. Browser, desktop and phone: the designer, downloads, versions, the library.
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
const SHOTS = process.argv[2] ?? `${STATE}/exam-sheet-shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54985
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

// the app's own geometry and PDF code, bundled for node (the same source the browser runs)
const root = new URL('../../', import.meta.url).pathname
const cache = join(root, 'node_modules/.cache/omr-it')
mkdirSync(cache, { recursive: true })
const entry = join(cache, 'entry.ts')
const src = join(root, 'src/features/exam-studio/omr')
writeFileSync(entry, ['geometry', 'sheet-code', 'sheet-pdf', 'units'].map((m) => `export * from '${src}/${m}.ts'`).join('\n'))
const bundle = join(cache, 'omr.mjs')
{
  const { rolldown } = requireApp('rolldown')
  const built = await rolldown({ input: entry, external: ['@cantoo/pdf-lib', 'fontkit', 'qrcode'], platform: 'node', logLevel: 'silent' })
  await built.write({ file: bundle, format: 'esm' })
}
const omr = await import(pathToFileURL(bundle).href)
const fontkitModule = await import(pathToFileURL(requireApp.resolve('fontkit')).href)
const fonts = { fontkit: fontkitModule.default ?? fontkitModule, regular: new Uint8Array(readFileSync(join(root, 'src/assets/fonts/sarabun/Sarabun-Regular.ttf'))), bold: new Uint8Array(readFileSync(join(root, 'src/assets/fonts/sarabun/Sarabun-Bold.ttf'))) }
const RASTER = spawnSync('pdftoppm', ['-v']).error === undefined
const DPI = 200
const pdfInfo = (file) => {
  const out = execFileSync('pdfinfo', [file]).toString()
  return { pages: Number(/Pages:\s+(\d+)/.exec(out)?.[1]), size: /Page size:\s+([\d.]+) x ([\d.]+)/.exec(out)?.slice(1).map(Number) }
}
const rasterise = (file, page) => {
  const dir = mkdtempSync(join(tmpdir(), 'omr-it-'))
  execFileSync('pdftoppm', ['-r', String(DPI), '-gray', '-f', String(page), '-l', String(page), '-singlefile', file, join(dir, 'p')])
  const buf = readFileSync(join(dir, 'p.pgm'))
  const h = /^P5\s+(\d+)\s+(\d+)\s+(\d+)\s/.exec(buf.subarray(0, 40).toString('latin1'))
  return { width: Number(h[1]), height: Number(h[2]), data: new Uint8Array(buf.subarray(h[0].length)) }
}
const readQr = (img, paper, slot, g) => {
  const s = omr.PAPERS[paper].slots[slot]
  const q = omr.qrQuietRect(g)
  const x0 = Math.round(omr.mmToPx(s.x + q.x, DPI)); const y0 = Math.round(omr.mmToPx(s.y + q.y, DPI))
  const w = Math.round(omr.mmToPx(q.w, DPI)); const hh = Math.round(omr.mmToPx(q.h, DPI))
  const rgba = new Uint8ClampedArray(w * hh * 4)
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { const v = img.data[(y0 + y) * img.width + x0 + x]; rgba.set([v, v, v, 255], (y * w + x) * 4) }
  const hit = jsQR(rgba, w, hh)
  return hit ? omr.parseSheetQrPayload(hit.data) : null
}
const inkIn = (img, paper, slot, box) => {
  const s = omr.PAPERS[paper].slots[slot]
  let dark = 0
  for (let y = Math.floor(omr.mmToPx(s.y + box.y, DPI)); y < omr.mmToPx(s.y + box.y + box.h, DPI); y++) for (let x = Math.floor(omr.mmToPx(s.x + box.x, DPI)); x < omr.mmToPx(s.x + box.x + box.w, DPI); x++) if (img.data[y * img.width + x] < 128) dark++
  return dark
}

// ── fixtures (invented) ──────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const mkUser = async (email, meta) => (await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })).data.user.id
const email = (k) => `sh.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ กระดาษคำตอบ' })
const T2 = await mkUser(email('t2'), { display_name: 'ครูทดสอบ อีกคน' })
const U1 = await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนทดสอบกระดาษ' })
const f = { roomA: id(), roomB: id(), roomC: id(), roomX: id(), soc: id(), other: id(), t2sub: id() }
const A = Array.from({ length: 5 }, id) // an odd class
const B = Array.from({ length: 4 }, id)
const X = [id()]
const names = ['ทดลอง', 'สมมติ', 'ตัวอย่าง', 'จำลอง', 'ทดสอบ']
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'roomA', :'t1', 'ม.6/1 ทดสอบ', 'ม.6', '1', '2569', '2'), (:'roomB', :'t1', 'ม.6/2 ทดสอบ', 'ม.6', '2', '2569', '2'),
    (:'roomC', :'t1', 'ม.6/3 ทดสอบ', 'ม.6', '3', '2569', '2'), (:'roomX', :'t2', 'ม.5/9 ทดสอบ', 'ม.5', '9', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'soc', :'t1', 'สังคมศึกษาห้องทดสอบ', 'ส33901', '2569', '2'), (:'other', :'t1', 'ประวัติศาสตร์ห้องทดสอบ', 'ส33902', '2569', '2'),
    (:'t2sub', :'t2', 'วิชาของครูอีกคน', 'ท33901', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'soc', :'roomA'), (:'soc', :'roomB'), (:'other', :'roomC'), (:'t2sub', :'roomX');
  ${A.map((s, i) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '61${String(i + 1).padStart(3, '0')}', ${i + 1}, '${names[i]}ก', 'กระดาษคำตอบหนึ่ง'); insert into public.classroom_students (classroom_id, student_id) values (:'roomA', '${s}');`).join('\n')}
  ${B.map((s, i) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '62${String(i + 1).padStart(3, '0')}', ${i + 1}, '${names[i]}ข', 'กระดาษคำตอบสอง'); insert into public.classroom_students (classroom_id, student_id) values (:'roomB', '${s}');`).join('\n')}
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
const TABLES = ['exam_sheet_templates', 'exam_sheet_template_versions', 'exam_sheets']
const sideEffects = () => sql(`select (select count(*) from public.sgs_scores) || '/' || (select count(*) from public.assignment_submissions) || '/' || (select count(*) from public.notifications)`)
const mkExam = async (c, over = {}) => {
  const r = await c.rpc('save_exam_session', { p_exam: {
    subject_id: f.soc, title: 'สอบกลางภาค (ทดสอบกระดาษคำตอบ)', exam_type: 'midterm', format: 'mixed', academic_year: '2569', semester: '2', exam_date: '2026-12-20', max_score: 30, set_labels: ['A', 'B'], note: '',
    sections: [{ kind: 'objective', question_count: 40, max_score: 20, choice_count: 4, choice_style: 'thai' }, { kind: 'written', question_count: 2, max_score: 10 }],
    classrooms: [{ classroom_id: f.roomA, sgs_column_id: null }, { classroom_id: f.roomB, sgs_column_id: null }], ...over,
  } })
  if (r.error) throw new Error(`exam: ${r.error.message}`)
  return r.data
}
const E1 = await mkExam(t1)
const E2 = await mkExam(t1, { title: 'แบบทดสอบ 30 ข้อ (ทดสอบ)', exam_type: 'quiz', format: 'objective', max_score: 15, set_labels: [], sections: [{ kind: 'objective', question_count: 30, max_score: 15, choice_count: 4, choice_style: 'thai' }], classrooms: [{ classroom_id: f.roomA, sgs_column_id: null }] })
const EW = await mkExam(t1, { title: 'ข้อเขียนล้วน (ทดสอบ)', format: 'written', max_score: 10, set_labels: [], sections: [{ kind: 'written', question_count: 2, max_score: 10 }] })
await mkExam(t1, { title: 'ข้อสอบ 100 ข้อ (ทดสอบ)', format: 'objective', max_score: 100, set_labels: [], sections: [{ kind: 'objective', question_count: 100, max_score: 100, choice_count: 5, choice_style: 'latin' }], classrooms: [{ classroom_id: f.roomA, sgs_column_id: null }] })
const EX = await mkExam(t2, { subject_id: f.t2sub, classrooms: [{ classroom_id: f.roomX, sgs_column_id: null }] })

const spec40 = (over = {}) => ({ ...omr.defaultSpec({ questionCount: 40, choiceCount: 4, choiceStyle: 'thai', setLabels: ['A', 'B'] }), ...over })
const geoText = (s) => omr.serializeGeometry(omr.buildGeometry({ questionCount: s.questionCount, choiceCount: s.choiceCount, choiceStyle: s.choiceStyle, setLabels: s.setLabels, columns: s.columns }))
const saveT = (c, tid, name, s, g = geoText(s)) => c.rpc('save_exam_sheet_template', { p_template_id: tid, p_name: name, p_spec: s, p_geometry: g })
const issue = (c, a) => c.rpc('issue_exam_sheets', { p_exam_id: a.exam, p_version_id: a.version, p_kind: a.kind ?? 'personalized', p_classroom_ids: a.rooms ?? null, p_student_ids: a.students ?? null, p_set_mode: a.set ?? 'none', p_reissue: a.reissue ?? false })

// ── database and API ─────────────────────────────────────────────────
head('database: templates and immutable versions')
const before = sideEffects()
const made = await saveT(t1, null, 'แม่แบบทดสอบ 40 ข้อ', spec40())
check(!made.error && made.data?.version === 1 && made.data.new_version === true, 'the owner saves a new template → version 1', made.error?.message)
const TPL = made.data.template_id
const V1 = made.data.version_id
check(made.data.checksum === await omr.geometryChecksum(geoText(spec40())), 'the checksum computed by the database equals the one computed by the web app (SHA-256 of the same text)')
{
  const same = await saveT(t1, TPL, 'แม่แบบทดสอบ 40 ข้อ', spec40())
  check(!same.error && same.data.version === 1 && same.data.new_version === false && same.data.version_id === V1, 'saving the same thing again changes nothing')
  const edit = await saveT(t1, TPL, 'แม่แบบทดสอบ 40 ข้อ', spec40({ instructions: 'คำชี้แจงแก้ไขก่อนพิมพ์' }))
  check(!edit.error && edit.data.version === 1 && edit.data.version_id === V1, 'a version nobody printed from yet is corrected in place (still version 1)', edit.error?.message)
}
const refusedT = async (label, c, args, contains) => {
  const r = await saveT(c, ...args)
  check(Boolean(r.error) && (!contains || r.error.message.includes(contains)), `refused: ${label}`, r.error?.message ?? 'was accepted')
}
await refusedT('a geometry drawn for 30 questions under a 40-question spec', t1, [null, 'ผิด', spec40(), geoText({ ...spec40(), questionCount: 30 })], 'ไม่ตรง')
await refusedT('a geometry whose bubbles were made smaller', t1, [null, 'ผิด', spec40(), geoText(spec40()).replace('"bubbleRadius":2.2', '"bubbleRadius":1.4')], 'ไม่ตรง')
await refusedT('a geometry with set bubbles removed while the spec has two sets', t1, [null, 'ผิด', spec40(), geoText(spec40({ setLabels: [] }))], 'ไม่ตรง')
await refusedT('six choices', t1, [null, 'ผิด', { ...spec40(), choiceCount: 6 }, geoText(spec40())], '2–5')
await refusedT('an empty name', t1, [null, '   ', spec40()], 'ชื่อ')
await refusedT('text that is not a geometry', t1, [null, 'ผิด', spec40(), '{"hello":"world"}'.padEnd(120, ' ')], '')
await refusedT('another teacher saving onto this template', t2, [TPL, 'ยึด', spec40()], 'ไม่พบ')
await refusedT('a student creating a template', s1, [null, 'นักเรียน', spec40()], 'ครู')
check(Boolean((await saveT(anon, null, 'ไม่ล็อกอิน', spec40())).error), 'refused: a signed-out caller')
check(sql(`select count(*) from public.exam_sheet_templates where owner_id in (:'a', :'b')`, { a: T1, b: T2 }) === '1' && sql(`select count(*) from public.exam_sheet_template_versions where template_id = :'t'`, { t: TPL }) === '1', 'refused saves left nothing behind (one template, one version)')

head('database: issuing sheets')
const gen = await issue(t1, { exam: E1, version: V1, kind: 'generic' })
check(!gen.error && gen.data.length === 1 && /^[0-9A-F]{20}$/.test(gen.data[0].code) && gen.data[0].student_id === null && gen.data[0].reused === false, 'a blank sheet gets one opaque code and no student', gen.error?.message)
{
  const again = await issue(t1, { exam: E1, version: V1, kind: 'generic' })
  check(again.data?.[0]?.code === gen.data[0].code && again.data[0].reused === true, 'asking for the blank sheet again returns the same code')
}
const first = await issue(t1, { exam: E1, version: V1, rooms: [f.roomA, f.roomB], set: 'rotate' })
check(!first.error && first.data.length === 9 && new Set(first.data.map((r) => r.code)).size === 9, 'two rooms (5 + 4 students) → 9 sheets with 9 different codes', first.error?.message)
{
  const inA = A.map((s) => first.data.find((r) => r.student_id === s))
  const inB = B.map((s) => first.data.find((r) => r.student_id === s))
  check(inA.every((r) => r?.classroom_id === f.roomA) && inB.every((r) => r?.classroom_id === f.roomB), 'every sheet is tied to the student and to that student\'s room')
  check(inA.map((r) => r.set_label).join('') === 'ABABA' && inB.map((r) => r.set_label).join('') === 'ABAB', 'sets alternate by seat number inside each room', inA.map((r) => r.set_label).join(''))
  check(first.data.every((r) => /^[0-9A-F]{20}$/.test(r.code) && !A.concat(B).some((sid) => r.code.toLowerCase().includes(sid.slice(0, 8)))), 'codes are random hex — no student id, name or number inside')
  const again = await issue(t1, { exam: E1, version: V1, rooms: [f.roomA, f.roomB], set: 'rotate' })
  check(again.data.length === 9 && again.data.every((r) => r.reused && first.data.find((x) => x.student_id === r.student_id).code === r.code), 'issuing again (a reprint) returns the very same nine codes')
  const two = await issue(t1, { exam: E1, version: V1, rooms: [f.roomA], students: [A[1], A[4]], set: 'rotate' })
  check(two.data?.length === 2 && two.data.every((r) => r.reused) && two.data.find((r) => r.student_id === A[1]).set_label === 'B', 'printing only two chosen students keeps their codes and their sets', two.error?.message)
  check(sql(`select count(*) from public.exam_sheets where status = 'void' and exam_id = :'e'`, { e: E1 }) === '0', 'nothing was voided by reprinting')
}
head('database: a printed version is never changed')
const v2 = await saveT(t1, TPL, 'แม่แบบทดสอบ 40 ข้อ', spec40({ columns: 5, instructions: 'คำชี้แจงรุ่นใหม่' }))
check(!v2.error && v2.data.version === 2 && v2.data.new_version === true && v2.data.version_id !== V1, 'editing the template after sheets were issued makes version 2', v2.error?.message)
const V2 = v2.data.version_id
{
  const old = await t1.from('exam_sheet_template_versions').select('geometry, geometry_checksum, spec').eq('id', V1).single()
  check(old.data.geometry === geoText(spec40()) && old.data.geometry_checksum === made.data.checksum && old.data.spec.instructions === 'คำชี้แจงแก้ไขก่อนพิมพ์', 'version 1 still holds its own geometry, checksum and settings')
  const g1 = omr.parseGeometry(old.data.geometry)
  const g2 = omr.parseGeometry((await t1.from('exam_sheet_template_versions').select('geometry').eq('id', V2).single()).data.geometry)
  check(g1.pages[0].columns === 4 && g2.pages[0].columns === 5 && g1.pages[0].bubbles[60].x !== g2.pages[0].bubbles[60].x, 'the two versions have different bubble positions, each kept with its own version')
  const moved = await issue(t1, { exam: E1, version: V2, rooms: [f.roomA], set: 'rotate' })
  check(moved.data?.length === 5 && moved.data.every((r) => !r.reused), 'issuing room 1 from version 2 gives five new codes', moved.error?.message)
  check(sql(`select count(*) from public.exam_sheets where status = 'void' and void_reason = 'replaced' and template_version_id = :'v'`, { v: V1 }) === '5', 'the five version-1 sheets are voided as "replaced" — kept, still tied to version 1')
  check(sql(`select count(*) from (select student_id from public.exam_sheets where exam_id = :'e' and status = 'active' and kind = 'personalized' group by student_id having count(*) > 1) x`, { e: E1 }) === '0', 'no student has two sheets in force')
  const re = await issue(t1, { exam: E1, version: V2, rooms: [f.roomA], students: [A[0]], set: 'rotate', reissue: true })
  check(re.data?.length === 1 && !re.data[0].reused && re.data[0].code !== moved.data.find((r) => r.student_id === A[0]).code && sql(`select count(*) from public.exam_sheets where void_reason = 'reissued' and exam_id = :'e'`, { e: E1 }) === '1', '"ออกรหัสใหม่" for one student gives a new code and voids the old one')
  const direct = await t1.from('exam_sheet_template_versions').update({ geometry: 'x' }).eq('id', V1).select('id')
  check(Boolean(direct.error) || (direct.data ?? []).length === 0, 'the owner cannot rewrite a version directly')
}

head('database: refusals when issuing')
const refusedI = async (label, c, a, contains) => {
  const r = await issue(c, a)
  check(Boolean(r.error) && (!contains || r.error.message.includes(contains)), `refused: ${label}`, r.error?.message ?? 'was accepted')
}
await refusedI('a 40-question template on a 30-question exam', t1, { exam: E2, version: V2, rooms: [f.roomA] }, 'ไม่ตรง')
await refusedI('an exam with no objective part', t1, { exam: EW, version: V2, rooms: [f.roomA] }, 'ปรนัย')
await refusedI('a room that is not in the exam', t1, { exam: E1, version: V2, rooms: [f.roomC] }, 'ห้องเรียน')
await refusedI('a student who is not in the chosen room', t1, { exam: E1, version: V2, rooms: [f.roomA], students: [B[0]] }, 'นักเรียน')
await refusedI('a set the exam does not have', t1, { exam: E1, version: V2, rooms: [f.roomA], set: 'D' }, 'ชุด')
await refusedI('no room chosen', t1, { exam: E1, version: V2, rooms: [] }, 'ห้องเรียน')
await refusedI('another teacher issuing sheets for this exam', t2, { exam: E1, version: V2, rooms: [f.roomA] }, 'ไม่พบ')
await refusedI('another teacher using this template for their own exam', t2, { exam: EX, version: V2, rooms: [f.roomX] }, 'ไม่พบ')
await refusedI('a student', s1, { exam: E1, version: V2, rooms: [f.roomA] }, 'ไม่พบ')
check(Boolean((await issue(anon, { exam: E1, version: V2, rooms: [f.roomA] })).error), 'refused: a signed-out caller')
{
  await t1.rpc('set_exam_session_status', { p_exam_id: E2, p_status: 'archived' })
  const tpl30 = await saveT(t1, null, 'แม่แบบ 30 ข้อ', omr.defaultSpec({ questionCount: 30, choiceCount: 4, choiceStyle: 'thai', setLabels: [] }))
  await refusedI('an archived exam', t1, { exam: E2, version: tpl30.data.version_id, rooms: [f.roomA] }, 'เก็บถาวร')
  await t1.rpc('set_exam_session_status', { p_exam_id: E2, p_status: 'draft' })
  const arch = await t1.rpc('set_exam_sheet_template_status', { p_template_id: tpl30.data.template_id, p_status: 'archived' })
  const blocked = await saveT(t1, tpl30.data.template_id, 'แม่แบบ 30 ข้อ', omr.defaultSpec({ questionCount: 30, choiceCount: 4, choiceStyle: 'thai', setLabels: [] }))
  const other = await t2.rpc('set_exam_sheet_template_status', { p_template_id: tpl30.data.template_id, p_status: 'active' })
  check(!arch.error && Boolean(blocked.error) && blocked.error.message.includes('เก็บถาวร') && Boolean(other.error), 'an archived template refuses edits; another teacher cannot restore it')
  sql(`delete from public.exam_sheet_templates where id = :'t'`, { t: tpl30.data.template_id })
}

head('security: who can read and write')
for (const [who, c] of [['another teacher', t2], ['an approved student (who has a sheet of their own)', s1], ['a signed-out visitor', anon]]) {
  const counts = await Promise.all(TABLES.map(async (t) => (await c.from(t).select('id')).data?.length ?? 0))
  check(counts.every((n) => n === 0), `${who} reads no template, version or sheet`, counts.join('/'))
}
{
  const tries = [
    await t1.from('exam_sheets').insert({ exam_id: E1, template_version_id: V2, kind: 'generic', code: 'ABCDEF0123456789ABCD' }).select('id'),
    await t1.from('exam_sheets').update({ status: 'void' }).eq('exam_id', E1).select('id'),
    await t1.from('exam_sheets').delete().eq('exam_id', E1).select('id'),
    await t1.from('exam_sheet_templates').delete().eq('id', TPL).select('id'),
    await t1.from('exam_sheet_templates').insert({ owner_id: T1, name: 'ตรง' }).select('id'),
  ]
  check(tries.every((r) => Boolean(r.error) || (r.data ?? []).length === 0), 'even the owner cannot insert, change or delete rows directly — only through the checked functions')
  check(Boolean((await t1.rpc('new_exam_sheet_code')).error), 'the code generator cannot be called from outside')
  check(sideEffects() === before, 'saving templates and issuing sheets wrote no gradebook score, no assignment score and no notification', `${before} → ${sideEffects()}`)
  const audit = sql(`select count(*) from public.exam_audit_log where exam_id = :'e' and action = 'sheets_issued'`, { e: E1 })
  check(Number(audit) >= 4, 'every issue is written to the exam\'s audit log', audit)
}

head('PDF from the issued codes: read back from the pixels')
const pdfDir = mkdtempSync(join(tmpdir(), 'omr-it-pdf-'))
{
  const rows = (await t1.from('exam_sheets').select('code, student_id, classroom_id, set_label, template_version_id').eq('exam_id', E1).eq('status', 'active').eq('kind', 'personalized')).data
  const ver = (await t1.from('exam_sheet_template_versions').select('geometry, spec').eq('id', V2).single()).data
  const g = omr.parseGeometry(ver.geometry)
  const roomA = A.map((sid, i) => { const r = rows.find((x) => x.student_id === sid); return { code: r.code, kind: 'personalized', studentName: `${names[i]}ก กระดาษคำตอบหนึ่ง`, studentCode: `61${String(i + 1).padStart(3, '0')}`, classroomName: 'ม.6/1 ทดสอบ', number: i + 1, setLabel: r.set_label } })
  const text = { school: 'โรงเรียนสักงามวิทยา', examTitle: 'สอบกลางภาค (ทดสอบกระดาษคำตอบ)', subject: 'สังคมศึกษาห้องทดสอบ (ส33901)', term: 'ภาคเรียนที่ 2 ปีการศึกษา 2569', score: 'ปรนัย 40 ข้อ 20 คะแนน' }
  const out = await omr.renderSheetsPdf({ geometry: g, spec: ver.spec, text, sheets: roomA, paper: 'a4x2', fonts, qrCreate: QRCode.create })
  const file = join(pdfDir, 'roomA.pdf')
  writeFileSync(file, out.bytes)
  const info = pdfInfo(file)
  check(out.sheetsDrawn === 5 && info.pages === 3 && Math.abs(info.size[0] - 595.276) < 0.01 && Math.abs(info.size[1] - 841.89) < 0.01, 'five students → five sheets on three A4 pages (210 × 297 mm)', JSON.stringify(info))
  if (RASTER) {
    const p1 = rasterise(file, 1)
    const p3 = rasterise(file, 3)
    const found = [readQr(p1, 'a4x2', 0, g), readQr(p1, 'a4x2', 1, g), readQr(p3, 'a4x2', 0, g)]
    const owner = (code) => sql(`select student_id || '/' || classroom_id || '/' || template_version_id from public.exam_sheets where code = :'c' and status = 'active'`, { c: code })
    check(found.every(Boolean) && owner(found[0].code) === `${A[0]}/${f.roomA}/${V2}` && owner(found[1].code) === `${A[1]}/${f.roomA}/${V2}` && owner(found[2].code) === `${A[4]}/${f.roomA}/${V2}`, 'the QR read from the rasterised page leads, through the database, to the right student, room and template version (seats 1, 2 and 5)', JSON.stringify(found))
    check(inkIn(p3, 'a4x2', 1, { x: 5, y: 5, w: 200, h: 138 }) === 0, 'odd class: the last half page is empty — no sheet for an invented student')
  } else check(false, 'pdftoppm is not installed: the rasterised PDF could not be checked')
}

// ── browser ──────────────────────────────────────────────────────────
const vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { env: { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }, stdio: 'ignore', detached: true })
const errors = []
const watch = (page, label) => {
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message.slice(0, 160)}`))
  const stackGap = /realtime\/v1\/websocket|google-oauth-status|Failed to load resource: net::ERR_FAILED/
  page.on('console', (m) => { if (m.type() === 'error' && !stackGap.test(m.text())) errors.push(`${label}: ${m.text().slice(0, 160)}`) })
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
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), action()])
  const file = join(pdfDir, name)
  await dl.saveAs(file)
  return { file, suggested: dl.suggestedFilename() }
}
const activeSheets = () => sql(`select count(*) filter (where status = 'active' and kind = 'personalized') || '/' || count(*) filter (where status = 'void') from public.exam_sheets where exam_id = :'e'`, { e: E1 })
let browser
try {
  for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
  // a UTF-8 locale, or headless Chromium names every Thai-named download "download"
  browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })

  head('browser: desktop — the designer')
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true })
  const page = watch(await ctx.newPage(), 'desktop')
  await loginAt(page, '/login', 't1')
  await page.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
  await page.goto(`${WEB}/teacher/exams/list`)
  const card = tid(page, 'exam-card').filter({ hasText: 'สอบกลางภาค (ทดสอบกระดาษคำตอบ)' })
  await card.getByTestId('exam-sheets').click()
  await tid(page, 'sheet-designer').waitFor({ timeout: 20000 })
  check(/\/teacher\/exams\/sheets\?exam=/.test(page.url()), 'an exam card opens "ออกแบบกระดาษคำตอบ" for that exam')
  const nav = await tid(page, 'exam-studio-nav').locator('a').allInnerTexts()
  check(!nav.find((t) => t.includes('ออกแบบกระดาษคำตอบ')).includes('เร็ว ๆ นี้') && !nav.find((t) => t.includes('คลังแม่แบบ')).includes('เร็ว ๆ นี้') && nav.every((t) => !t.includes('เร็ว ๆ นี้')), 'the two tools of this phase are open; since Phase 11.11 no Studio tool says "เร็ว ๆ นี้"')
  const facts = await tid(page, 'sheet-exam-facts').innerText()
  check(facts.includes('40 ข้อ') && facts.includes('4 ตัวเลือก') && facts.includes('20 คะแนน') && facts.includes('ชุด A, B'), 'counts, choices, marks and sets come from the exam — nothing to type again', facts.replace(/\n/g, ' '))
  check((await page.locator('[data-testid="sheet-settings"] input[inputmode="numeric"]').count()) === 0, 'the settings panel has no box for the number of questions or marks')
  const pv = tid(page, 'sheet-preview')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="sheet-qr"] rect').length > 200, null, { timeout: 15000 })
  check((await pv.getAttribute('data-bubbles')) === '160' && (await tid(page, 'sheet-mark').count()) === 8 && (await tid(page, 'sheet-orientation').count()) === 2 && (await tid(page, 'sheet-cut-line').count()) === 1 && (await tid(page, 'sheet-variant').count()) === 2, 'the preview shows an A4 with two sheets: 160 bubbles, 4 corner marks and an orientation bar each, set bubbles, a cut line')
  check((await pv.getAttribute('viewBox')) === '0 0 210 297', 'the preview is drawn in millimetres on a 210 × 297 page')
  check((await tid(page, 'sheet-checks').getAttribute('data-ok')) === 'true' && (await tid(page, 'sheet-check-ok').count()) === 4 && (await tid(page, 'sheet-problem').count()) === 0, 'the layout checks pass and are listed')
  check((await tid(page, 'sheet-print-advice').innerText()).includes('100%') && (await tid(page, 'sheet-print-advice').innerText()).includes('Fit to page'), 'printing advice: actual size 100%, never fit to page')
  await page.screenshot({ path: `${SHOTS}/11-designer-desktop.png`, fullPage: true })

  head('browser: the marking guide (ตัวอย่างการฝน) — instruction graphic only')
  {
    const guide = tid(page, 'sheet-marking-guide')
    const layouts = await guide.evaluateAll((gs) => gs.map((g) => g.getAttribute('data-layout')))
    const bold = await tid(page, 'sheet-instructions-text').first().locator('tspan[font-weight="700"]').evaluateAll((ts) => ts.map((t) => t.textContent))
    check(layouts.length === 2 && layouts.every((l) => ['full', 'compact', 'grid'].includes(l)) && (await guide.first().innerHTML()).includes('ตัวอย่างการฝน') && (await guide.first().innerHTML()).includes('ถูกวิธี'), 'a new template prints the marking guide on both sheets of the A4', layouts.join(','))
    check(bold.join('') === 'เต็มวงและทึบ' && (await tid(page, 'sheet-instructions-text').first().innerHTML()).includes('ใช้ดินสอ 2B'), 'the instruction line is the new default with "เต็มวงและทึบ" in bold', bold.join('|'))
    const geoWith = await pv.evaluate((el) => [...el.querySelectorAll('[data-testid="sheet-bubble"], [data-testid="sheet-mark"]')].map((c) => `${c.getAttribute('cx') ?? c.getAttribute('x')},${c.getAttribute('cy') ?? c.getAttribute('y')}`).join(';'))
    await guide.first().screenshot({ path: `${SHOTS}/11b-marking-guide-desktop.png` })
    await tid(page, 'sheet-show-markingGuide').uncheck()
    const off = await tid(page, 'sheet-marking-guide').count()
    const geoWithout = await pv.evaluate((el) => [...el.querySelectorAll('[data-testid="sheet-bubble"], [data-testid="sheet-mark"]')].map((c) => `${c.getAttribute('cx') ?? c.getAttribute('x')},${c.getAttribute('cy') ?? c.getAttribute('y')}`).join(';'))
    await tid(page, 'sheet-show-markingGuide').check()
    check(off === 0 && (await tid(page, 'sheet-marking-guide').count()) === 2, 'the guide can be switched off and on in the designer')
    check(geoWith.length > 0 && geoWith === geoWithout && (await pv.getAttribute('data-bubbles')) === '160' && (await tid(page, 'sheet-mark').count()) === 8, 'bubbles and corner marks sit in exactly the same places with and without the guide')
    await tid(page, 'sheet-columns').selectOption('5')
    const noRoom = await tid(page, 'sheet-guide-no-room').count()
    const at5 = await tid(page, 'sheet-marking-guide').count()
    await tid(page, 'sheet-columns').selectOption('auto')
    check((noRoom === 1 && at5 === 0) || (noRoom === 0 && at5 === 2), 'a layout with no free space says so instead of shrinking the bubbles', `note ${noRoom}, guides ${at5}`)
    for (const [w, h, name] of [[820, 1180, 'tablet'], [390, 844, 'phone']]) {
      const c = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 768, hasTouch: true, deviceScaleFactor: 2 })
      const p = watch(await c.newPage(), `guide-${name}`)
      await loginAt(p, '/login', 't1')
      await p.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
      await p.goto(`${WEB}/teacher/exams/sheets?exam=${E1}`)
      await tid(p, 'sheet-marking-guide').first().waitFor({ timeout: 20000 })
      await p.waitForTimeout(300)
      check(!(await sideways(p)) && (await tid(p, 'sheet-marking-guide').count()) === 2, `${name} ${w} px: the preview shows the guide without sideways scrolling`)
      await p.screenshot({ path: `${SHOTS}/11c-marking-guide-${name}.png`, fullPage: false })
      await c.close()
    }
  }

  await tid(page, 'sheet-columns').selectOption('5')
  check((await pv.getAttribute('data-columns')) === '5', 'choosing 5 columns re-lays the bubbles')
  await tid(page, 'sheet-columns').selectOption('auto')
  await tid(page, 'sheet-paper').selectOption('a5')
  check((await pv.getAttribute('viewBox')) === '0 0 210 148' && (await tid(page, 'sheet-cut-line').count()) === 0 && (await tid(page, 'sheet-slot').count()) === 1, 'A5 landscape: one sheet per page, 210 × 148 mm, no cut line')
  await page.screenshot({ path: `${SHOTS}/12-designer-a5-desktop.png`, fullPage: true })
  await tid(page, 'sheet-paper').selectOption('a4x2')
  await tid(page, 'sheet-zoom-in').click()
  const zoomed = await tid(page, 'sheet-zoom-label').innerText()
  await tid(page, 'sheet-zoom-fit').click()
  check(/%/.test(zoomed) && (await tid(page, 'sheet-zoom-label').innerText()) === 'พอดี', 'zoom in shows a percentage; "พอดีหน้ากระดาษ" returns to fit', zoomed)
  await tid(page, 'sheet-show-school').uncheck()
  const hidden = !(await pv.innerHTML()).includes('โรงเรียนสักงามวิทยา')
  await tid(page, 'sheet-show-school').check()
  await tid(page, 'sheet-header-style').selectOption('compact')
  await tid(page, 'sheet-header-style').selectOption('full')
  check(hidden && (await pv.innerHTML()).includes('โรงเรียนสักงามวิทยา') && (await tid(page, 'sheet-mark').count()) === 8, 'the school name can be hidden and shown; the scanning marks are not affected')
  await tid(page, 'sheet-target-generic').check()
  check((await pv.innerHTML()).includes('ชื่อ-สกุล') && (await tid(page, 'sheet-copies').isVisible()), 'a blank sheet shows writing lines for name, room, number and code')
  await tid(page, 'sheet-target-personalized').check()
  check((await pv.innerHTML()).includes('ทดลองก กระดาษคำตอบหนึ่ง') && (await tid(page, 'sheet-count').innerText()).includes('9'), 'a personalised sheet shows the first student of the roster; 9 students are counted from two rooms')

  head('browser: save, preview, download')
  await tid(page, 'sheet-name').fill('แม่แบบจากหน้าจอ')
  await tid(page, 'sheet-save').click()
  await page.waitForFunction(() => document.querySelector('[data-testid="sheet-version"]')?.textContent?.includes('บันทึกแล้ว'), null, { timeout: 15000 })
  check((await tid(page, 'sheet-version').innerText()).includes('เวอร์ชัน 1'), 'saving stores the template as version 1')
  {
    const popup = ctx.waitForEvent('page', { timeout: 20000 }).catch(() => null)
    const dl = page.waitForEvent('download', { timeout: 20000 }).catch(() => null)
    await tid(page, 'sheet-preview-pdf').click()
    const got = await Promise.race([popup, dl])
    check(Boolean(got), '"ดูตัวอย่าง PDF" produces the real file (opened in a new tab or downloaded)')
    for (const p of ctx.pages()) if (p !== page) await p.close().catch(() => {})
    check(sql(`select count(*) from public.exam_sheets where code = '00000000000000000000'`) === '0', 'a preview issues nothing')
  }
  // the students already hold sheets from another template (issued above), so the page must ask first
  await tid(page, 'sheet-download').click()
  const replaceBtn = page.getByRole('button', { name: 'ออกรหัสใหม่และสร้าง PDF' })
  await replaceBtn.waitFor({ timeout: 15000 })
  check((await page.getByText('นักเรียน 9 คนมีกระดาษคำตอบของรายการสอบนี้อยู่แล้ว').count()) === 1, 'students already hold sheets from another template: the page asks before replacing them (9 students named)')
  const all = await grab(page, () => replaceBtn.click(), 'all.pdf')
  {
    const info = pdfInfo(all.file)
    check(info.pages === 5 && Math.abs(info.size[0] - 595.276) < 0.01 && all.suggested.endsWith('.pdf'), 'download for two rooms: 9 sheets on 5 A4 pages', `${JSON.stringify(info)} ${all.suggested}`)
    const textOut = execFileSync('pdftotext', ['-layout', all.file, '-']).toString().normalize('NFC')
    check(textOut.includes('ทดลองก') && textOut.includes('ม.6/2') && textOut.includes('สังคมศึกษาห้องทดสอบ') && textOut.includes('61001'), 'the PDF carries the students\' names, rooms and codes as embedded Thai text')
    check(/Sarabun.*yes/.test(execFileSync('pdffonts', [all.file]).toString()), 'Sarabun is embedded in the downloaded file')
    const vid = sql(`select v.id from public.exam_sheet_template_versions v join public.exam_sheet_templates t on t.id = v.template_id where t.name = 'แม่แบบจากหน้าจอ' order by v.version desc limit 1`)
    const g = omr.parseGeometry(sql(`select geometry from public.exam_sheet_template_versions where id = :'v'`, { v: vid }))
    if (RASTER) {
      const p1 = rasterise(all.file, 1)
      const p5 = rasterise(all.file, 5)
      const q = [readQr(p1, 'a4x2', 0, g), readQr(p1, 'a4x2', 1, g), readQr(p5, 'a4x2', 0, g)]
      const who = (code) => sql(`select student_id from public.exam_sheets where code = :'c' and status = 'active' and exam_id = :'e'`, { c: code, e: E1 })
      check(q.every(Boolean) && who(q[0].code) === A[0] && who(q[1].code) === A[1] && who(q[2].code) === B[3], 'QR codes read from the downloaded file belong to seat 1, seat 2 and the last student of room 2', JSON.stringify(q))
      check(inkIn(p5, 'a4x2', 1, { x: 5, y: 5, w: 200, h: 138 }) === 0, 'nine sheets: the tenth half is empty')
    }
    await page.waitForFunction(() => document.querySelector('[data-testid="sheet-issued"]')?.textContent?.includes('รายบุคคล 9 ใบ'), null, { timeout: 15000 })
    check(true, 'the panel now says nine personal sheets were issued')
  }
  await page.screenshot({ path: `${SHOTS}/13-designer-after-download-desktop.png`, fullPage: true })
  {
    const mid = activeSheets()
    await grab(page, () => tid(page, 'sheet-download').click(), 'again.pdf')
    check(activeSheets() === mid, 'downloading again reprints the same sheets — no new code, nothing voided', `${mid} → ${activeSheets()}`)
    await tid(page, 'sheet-split').check()
    const got = []
    const onDl = (d) => got.push(d.suggestedFilename())
    page.on('download', onDl)
    await tid(page, 'sheet-download').click()
    for (let i = 0; i < 60 && got.length < 2; i++) await sleep(500)
    await sleep(1000)
    page.off('download', onDl)
    check(got.length === 2 && got[0] !== got[1], '"แยกไฟล์ PDF ตามห้อง" gives one file per room', got.join(' | '))
    await tid(page, 'sheet-split').uncheck()
    await tid(page, 'sheet-room').nth(1).getByTestId('sheet-room-check').uncheck()
    await tid(page, 'sheet-room').first().getByTestId('sheet-room-pick').click()
    await tid(page, 'sheet-room').first().getByRole('button', { name: 'ไม่เลือก' }).click()
    await tid(page, 'sheet-room').first().getByTestId('sheet-student-check').nth(2).check()
    check((await tid(page, 'sheet-count').innerText()).includes('1 คน'), 'one chosen student is counted')
    const one = await grab(page, () => tid(page, 'sheet-download').click(), 'one.pdf')
    check(pdfInfo(one.file).pages === 1 && execFileSync('pdftotext', [one.file, '-']).toString().normalize('NFC').includes('ตัวอย่างก') && activeSheets() === mid, 'the file for one chosen student has one page with that student, and their code is unchanged')
    await tid(page, 'sheet-target-generic').check()
    const blank = await grab(page, () => tid(page, 'sheet-download').click(), 'blank.pdf')
    const vid = sql(`select template_version_id from public.exam_sheets where exam_id = :'e' and kind = 'generic' and status = 'active' order by issued_at desc limit 1`, { e: E1 })
    const g = omr.parseGeometry(sql(`select geometry from public.exam_sheet_template_versions where id = :'v'`, { v: vid }))
    const p1 = RASTER ? rasterise(blank.file, 1) : null
    const qs = p1 ? [readQr(p1, 'a4x2', 0, g), readQr(p1, 'a4x2', 1, g)] : []
    check(pdfInfo(blank.file).pages === 1 && (!p1 || (qs[0]?.code === qs[1]?.code && sql(`select kind || '/' || coalesce(student_id::text, 'none') from public.exam_sheets where code = :'c'`, { c: qs[0].code }) === 'generic/none')), 'a blank sheet file: both halves carry the same code, which names no student')
    await tid(page, 'sheet-target-personalized').check()
    await tid(page, 'sheet-room').nth(1).getByTestId('sheet-room-check').check()
    const everyone = tid(page, 'sheet-room').first().getByRole('button', { name: 'ทุกคน' })
    if (!(await everyone.isVisible())) await tid(page, 'sheet-room').first().getByTestId('sheet-room-pick').click()
    await everyone.click()
    check((await tid(page, 'sheet-count').innerText()).includes('9'), 'back to every student of both rooms (9)')
  }

  head('browser: versions and the library')
  {
    const mid = activeSheets()
    await tid(page, 'sheet-instructions').fill('คำชี้แจงใหม่หลังพิมพ์ไปแล้ว')
    check((await tid(page, 'sheet-version').innerText()).includes('ยังไม่บันทึก'), 'an edit is marked as not saved yet')
    await tid(page, 'sheet-save').click()
    await page.waitForFunction(() => document.querySelector('[data-testid="sheet-version"]')?.textContent?.includes('เวอร์ชัน 2'), null, { timeout: 15000 })
    check(true, 'saving after sheets were printed makes version 2')
    await tid(page, 'sheet-download').click()
    const confirmBtn = page.getByRole('button', { name: 'ออกรหัสใหม่และสร้าง PDF' })
    await confirmBtn.waitFor({ timeout: 10000 })
    check(await page.getByText('มีกระดาษคำตอบที่ออกไปแล้ว').isVisible(), 'printing from the new version asks first: students already hold sheets')
    await grab(page, () => confirmBtn.click(), 'v2.pdf')
    const [act, voided] = activeSheets().split('/').map(Number)
    check(act === 9 && voided === Number(mid.split('/')[1]) + 9, 'after confirming, nine new sheets are in force and the nine old ones are voided (kept)', `${mid} → ${activeSheets()}`)
  }
  await page.goto(`${WEB}/teacher/exams/templates`)
  await tid(page, 'template-card').first().waitFor({ timeout: 20000 })
  {
    const mine = tid(page, 'template-card').filter({ hasText: 'แม่แบบจากหน้าจอ' })
    check((await tid(page, 'template-card').count()) === 2 && (await mine.getByTestId('template-version').innerText()).includes('เวอร์ชัน 2') && (await mine.innerText()).includes('40 ข้อ'), 'the library lists both templates with their counts and latest version')
    await mine.getByTestId('template-history').click()
    check((await mine.innerText()).includes('เวอร์ชัน 1') && (await mine.innerText()).includes('ออกกระดาษ 9 ใบ'), 'version history shows version 1 and how many sheets it issued')
    await page.screenshot({ path: `${SHOTS}/14-templates-desktop.png`, fullPage: true })
    await mine.getByTestId('template-rename').click()
    await tid(page, 'template-rename-input').fill('แม่แบบกลางภาค 40 ข้อ')
    await tid(page, 'template-rename-save').click()
    const renamed = tid(page, 'template-card').filter({ hasText: 'แม่แบบกลางภาค 40 ข้อ' })
    await renamed.first().waitFor({ timeout: 15000 })
    check((await renamed.getByTestId('template-version').innerText()).includes('เวอร์ชัน 2'), 'renaming keeps the version (no new version for a name)')
    await renamed.getByTestId('template-copy').click()
    await tid(page, 'template-card').filter({ hasText: '(สำเนา)' }).first().waitFor({ timeout: 15000 })
    const copy = tid(page, 'template-card').filter({ hasText: '(สำเนา)' })
    check((await copy.getByTestId('template-version').innerText()).includes('เวอร์ชัน 1') && (await copy.innerText()).includes('ออกกระดาษไปแล้ว 0 ใบ'), 'a copy starts as its own template at version 1 with no sheets')
    await copy.getByTestId('template-archive').click()
    await page.getByRole('button', { name: 'เก็บถาวร', exact: true }).last().click()
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="template-card"]').length === 2, null, { timeout: 15000 })
    await page.getByRole('radio', { name: /เก็บถาวร/ }).click()
    await tid(page, 'template-restore').first().waitFor({ timeout: 10000 })
    check((await tid(page, 'template-card').count()) === 1, 'archiving moves the copy to "เก็บถาวร", from where it can be restored')
    await tid(page, 'template-restore').first().click()
    await page.getByRole('radio', { name: /ใช้งานอยู่/ }).click()
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="template-card"]').length === 3, null, { timeout: 15000 })
    const reuse = tid(page, 'template-card').filter({ hasText: 'แม่แบบกลางภาค 40 ข้อ' }).filter({ hasNotText: '(สำเนา)' })
    check((await reuse.getByTestId('template-exam').locator('option').allInnerTexts()).join().includes('สอบกลางภาค (ทดสอบกระดาษคำตอบ)'), 'a template offers the exams it fits')
    await reuse.getByTestId('template-open').click()
    await tid(page, 'sheet-designer').waitFor({ timeout: 20000 })
    check((await tid(page, 'sheet-name').inputValue()) === 'แม่แบบกลางภาค 40 ข้อ' && (await tid(page, 'sheet-instructions').inputValue()) === 'คำชี้แจงใหม่หลังพิมพ์ไปแล้ว' && (await tid(page, 'sheet-version').innerText()).includes('เวอร์ชัน 2'), 'opening it loads the saved settings into the designer')
  }

  head('browser: picker, many questions, other accounts')
  await page.goto(`${WEB}/teacher/exams/sheets`)
  await tid(page, 'sheet-exam-picker').waitFor({ timeout: 20000 })
  {
    const options = await tid(page, 'sheet-exam-option').allInnerTexts()
    check(options.length === 3 && !options.join().includes('ข้อเขียนล้วน'), 'the picker lists exams that have an objective part (the written-only exam is not offered)', String(options.length))
    await page.screenshot({ path: `${SHOTS}/15-picker-desktop.png`, fullPage: true })
    await tid(page, 'sheet-exam-option').filter({ hasText: '100 ข้อ' }).click()
    await tid(page, 'sheet-designer').waitFor({ timeout: 20000 })
    const warn = await tid(page, 'sheet-warning').first().innerText()
    check(warn.includes('2 หน้า') && (await tid(page, 'sheet-pages').locator('button').count()) === 2 && (await tid(page, 'sheet-preview').getAttribute('data-bubbles')) === '250', '100 questions × 5 choices: a warning explains the split into two pages (bubbles are not shrunk)', warn)
    await page.screenshot({ path: `${SHOTS}/16-designer-two-pages-desktop.png`, fullPage: true })
    await page.goto(`${WEB}/teacher/exams/sheets?exam=${EW}`)
    await tid(page, 'sheet-exam-picker').waitFor({ timeout: 20000 })
    check(await page.getByText('ไม่พบรายการสอบนี้ หรือรายการสอบนี้ไม่มีส่วนปรนัย').isVisible(), 'a written-only exam typed into the address is refused with an explanation')
  }
  {
    const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const p2 = watch(await c2.newPage(), 't2')
    await loginAt(p2, '/login', 't2')
    await p2.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
    await p2.goto(`${WEB}/teacher/exams/templates`)
    await tid(p2, 'template-empty').waitFor({ timeout: 20000 })
    await p2.goto(`${WEB}/teacher/exams/sheets?exam=${E1}`)
    await tid(p2, 'sheet-exam-picker').waitFor({ timeout: 20000 })
    check((await tid(p2, 'sheet-designer').count()) === 0 && !(await p2.content()).includes('ทดสอบกระดาษคำตอบ)'.slice(0, 0) + 'แม่แบบกลางภาค'), 'another teacher sees none of these templates and cannot open the designer for this exam')
    await c2.close()
    const c3 = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })
    const p3 = watch(await c3.newPage(), 'student')
    await loginAt(p3, '/student/login', 's1')
    await p3.waitForURL(/student\//, { timeout: 30000 })
    await p3.goto(`${WEB}/teacher/exams/sheets?exam=${E1}`)
    await p3.waitForTimeout(2500)
    check(!/\/teacher\/exams/.test(p3.url()) && (await tid(p3, 'sheet-designer').count()) === 0, 'a student who types the designer address is sent away', p3.url())
    await c3.close()
  }

  head('browser: phone and six widths')
  const overflow = []
  for (const w of [360, 390, 768, 1024, 1440, 1920]) {
    const c = await browser.newContext({ viewport: { width: w, height: w < 800 ? 800 : 900 }, isMobile: w < 768, hasTouch: w < 768, deviceScaleFactor: w === 390 ? 2 : 1, acceptDownloads: true })
    const p = watch(await c.newPage(), `w${w}`)
    await loginAt(p, '/login', 't1')
    await p.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
    for (const [name, path, ready] of [['designer', `/teacher/exams/sheets?exam=${E1}`, 'sheet-preview'], ['templates', '/teacher/exams/templates', 'template-card'], ['picker', '/teacher/exams/sheets', 'sheet-exam-option']]) {
      await p.goto(`${WEB}${path}`)
      await tid(p, ready).first().waitFor({ timeout: 20000 })
      await p.waitForTimeout(400)
      if (await sideways(p)) overflow.push(`${name}@${w}`)
      if (w === 390) await p.screenshot({ path: `${SHOTS}/m-${name}-mobile.png`, fullPage: true })
    }
    if (w === 390) {
      await p.goto(`${WEB}/teacher/exams/sheets?exam=${E1}`)
      await tid(p, 'sheet-preview').waitFor({ timeout: 20000 })
      const box = await tid(p, 'sheet-preview').boundingBox()
      check(box.width <= 390 && box.width > 250 && (await tid(p, 'sheet-paper').isVisible()) && (await tid(p, 'sheet-download-mobile').isVisible()), 'on a phone: the paper preview fits the screen, basic settings and a download button are there')
      await tid(p, 'sheet-target-generic').check()
      const dl = await grab(p, () => tid(p, 'sheet-download-mobile').click(), 'phone.pdf')
      check(pdfInfo(dl.file).pages === 1, 'a PDF can be downloaded from the phone layout')
    }
    await c.close()
  }
  check(overflow.length === 0, 'no sideways overflow on the designer, library and picker at 360, 390, 768, 1024, 1440, 1920 px', overflow.join(', '))
  check(errors.length === 0, 'no console or page errors', errors.slice(0, 4).join(' | '))
  check(sideEffects() === before, 'after everything in the browser: still no gradebook score, assignment score or notification written', `${before} → ${sideEffects()}`)
} finally {
  await browser?.close()
  try { process.kill(-vite.pid) } catch { /* already gone */ }
}
const failed = results.filter((x) => !x).length
console.log(`\n${failed ? 'EXAM SHEETS: PROBLEMS' : 'EXAM SHEETS PASSED'} — ${results.length - failed} of ${results.length} checks · screenshots: ${SHOTS}`)
process.exit(failed ? 1 : 0)
