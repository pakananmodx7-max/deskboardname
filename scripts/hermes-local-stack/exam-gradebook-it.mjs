#!/usr/bin/env node
// Smart Exam Studio — Phase 11.9 (saving confirmed exam totals to the existing gradebook). DEV ONLY, invented data only.
//
//   bash scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/exam-gradebook-it.mjs [screenshot-dir]     (DB_ONLY=1 skips the browser)
//
// The totals the teacher confirmed in the score centre (11.8) go to the gradebook column the teacher picks for
// each room (sgs_scores, the existing gradebook: nothing new is built). Database and API, with real sign-ins:
// the 23 cases of the owner (one student, a room, several rooms, wrong subject, wrong room, a student who is
// not in the exam, not enrolled, an existing value, overwriting, pressing twice, a resent request, partial
// failure, retry, concurrent changes, incomplete, scan not confirmed, written blank, student and other teacher
// kept out, nothing in assignment_submissions, no notification, the student's accumulated score unchanged),
// plus the privacy audit of sgs_scores, the term check, archived exams, the history that cannot be edited and
// a failure inside one student's write. Browser (the built app): mapping, preview, conflict, confirm, result,
// history, 1024 px and phone widths, other teacher and student kept out.
//
// Scan results are written straight into the database (generated, not scanned): this suite tests where the
// confirmed totals go, not how sheets are read.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/exam-gradebook-shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54978
const WEB = `http://127.0.0.1:${PORT}`
const root = new URL('../../', import.meta.url).pathname
const sql = (statement, vars = {}) => {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it']
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  return execFileSync('psql', args, { input: `${statement};\n`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).trim()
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

// ── fixtures (invented) ──────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const mkUser = async (email, meta) => (await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })).data.user.id
const email = (k) => `gbsync.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ สมุดคะแนน' })
const T2 = await mkUser(email('t2'), { display_name: 'ครูทดสอบ อีกคน' })
const U1 = await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนทดสอบสมุดคะแนน' })
const f = { roomA: id(), roomB: id(), roomC: id(), roomD: id(), roomT: id(), roomZ: id(), roomX: id(), sub: id(), sub2: id(), t2sub: id() }
const PER_ROOM = 40
const A = Array.from({ length: PER_ROOM }, id)
const B = Array.from({ length: PER_ROOM }, id)
const C = Array.from({ length: PER_ROOM }, id)
const D = [id()]
const T = [id()]
const Z = [id()]
const X = [id()]
const student = (s, i, room, code, last) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '${code}${String(i + 1).padStart(3, '0')}', ${i + 1}, 'ทดลอง${i + 1}', '${last}'); insert into public.classroom_students (classroom_id, student_id) values (:'${room}', '${s}');`
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'roomA', :'t1', 'ม.5/1 ทดสอบสมุดคะแนน', 'ม.5', '1', '2569', '2'), (:'roomB', :'t1', 'ม.5/2 ทดสอบสมุดคะแนน', 'ม.5', '2', '2569', '2'),
    (:'roomC', :'t1', 'ม.5/3 ทดสอบสมุดคะแนน', 'ม.5', '3', '2569', '2'), (:'roomD', :'t2', 'ม.5/4 ห้องของครูอีกคน', 'ม.5', '4', '2569', '2'),
    (:'roomT', :'t1', 'ม.5/5 ห้องปีการศึกษาเก่า', 'ม.5', '5', '2568', '2'), (:'roomZ', :'t1', 'ม.5/9 ห้องที่ไม่ได้สอบ', 'ม.5', '9', '2569', '2'),
    (:'roomX', :'t2', 'ม.6/8 ทดสอบสมุดคะแนน', 'ม.6', '8', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'sub', :'t1', 'ภาษาไทยห้องทดสอบสมุดคะแนน', 'ท32102', '2569', '2'), (:'sub2', :'t1', 'วิชาอื่นของครูคนเดิม', 'ส32102', '2569', '2'),
    (:'t2sub', :'t2', 'วิชาของครูอีกคน', 'ว33103', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'sub', :'roomA'), (:'sub', :'roomB'), (:'sub', :'roomC'), (:'sub', :'roomD'),
    (:'sub', :'roomT'), (:'sub', :'roomZ'), (:'sub2', :'roomA'), (:'t2sub', :'roomX');
  ${A.map((s, i) => student(s, i, 'roomA', '81', 'สมุดคะแนนหนึ่ง')).join('\n')}
  ${B.map((s, i) => student(s, i, 'roomB', '82', 'สมุดคะแนนสอง')).join('\n')}
  ${C.map((s, i) => student(s, i, 'roomC', '83', 'สมุดคะแนนสาม')).join('\n')}
  ${student(D[0], 0, 'roomD', '84', 'ห้องครูอีกคน')}
  ${student(T[0], 0, 'roomT', '85', 'ปีเก่า')}
  ${student(Z[0], 0, 'roomZ', '89', 'ห้องอื่น')}
  ${student(X[0], 0, 'roomX', '88', 'ของครูอีกคน')}
  set session_replication_role = origin`, { ...f, t1: T1, t2: T2 })

// gradebook columns (the existing gradebook: sgs_score_columns)
const col = (subject, room, label, max, formula = null, owner = T1) => {
  const c = id()
  sql(`insert into public.sgs_score_columns (id, subject_id, classroom_id, label, max_score, position, created_by, calculation_formula)
       values (:'c', :'s', :'r', :'l', ${max}, 1, :'o', ${formula ? `'${JSON.stringify(formula)}'::jsonb` : 'null'})`, { c, s: subject, r: room, l: label, o: owner })
  return c
}
const colA = col(f.sub, f.roomA, 'สอบกลางภาค (ทดสอบ)', 10)
const colB = col(f.sub, f.roomB, 'สอบกลางภาค (ทดสอบ)', 10)
const colC = col(f.sub, f.roomC, 'สอบกลางภาค (ทดสอบ)', 10)
const colA20 = col(f.sub, f.roomA, 'เต็ม 20 (ทดสอบ)', 20)
const colAF = col(f.sub, f.roomA, 'คำนวณอัตโนมัติ (ทดสอบ)', 10, { kind: 'sum', columns: [] })
const colS2A = col(f.sub2, f.roomA, 'ของวิชาอื่น (ทดสอบ)', 10)
const colD = col(f.sub, f.roomD, 'ห้องครูอีกคน (ทดสอบ)', 10, null, T2)
const colT = col(f.sub, f.roomT, 'ปีเก่า (ทดสอบ)', 10)
const colEM = col(f.sub, f.roomA, 'สอบปลายภาค (ทดสอบ)', 30)
const colOther = col(f.sub, f.roomA, 'งานอื่นที่มีคะแนนอยู่แล้ว (ทดสอบ)', 10)
const colB2 = col(f.sub, f.roomB, 'สอบย่อย (ทดสอบ)', 10)
const colC2 = col(f.sub, f.roomC, 'สอบย่อย (ทดสอบ)', 10)
const colB20 = col(f.sub, f.roomB, 'สอบย่อย เต็ม 20 (ทดสอบ)', 20)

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
// a value already in another column of the same room (must never change)
await t1.rpc('set_sgs_score_cell', { p_column_id: colOther, p_student_id: A[0], p_action: 'override', p_value: 6 })
const elsewhere = () => sql(`select count(*) || ':' || coalesce(sum(score), 0) || ':' || coalesce(max(updated_at)::text, '') from public.sgs_scores where column_id not in ('${colA}', '${colB}', '${colC}', '${colEM}', '${colB2}', '${colC2}', '${colT}')`)
const sideEffects = () => sql(`select (select count(*) from public.assignment_submissions) || '/' || (select coalesce(sum(score), 0) from public.assignment_submissions) || '/' || (select count(*) from public.notifications)`)
const before = sideEffects()
const elsewhereBefore = elsewhere()

const exam = (title, sections, o = {}) => ({
  subject_id: o.subject ?? f.sub, title, exam_type: 'midterm', format: o.format ?? 'mixed', academic_year: '2569', semester: '2', exam_date: '2026-12-24',
  max_score: sections.reduce((n, s) => n + s.max_score, 0), set_labels: o.sets ?? [], note: '', sections,
  classrooms: (o.rooms ?? [f.roomA]).map((r) => ({ classroom_id: r, sgs_column_id: null })),
})
const mkExam = async (c, body) => { const r = await c.rpc('save_exam_session', { p_exam: body }); if (r.error) throw new Error(`exam: ${r.error.message}`); return r.data }
const O = (n, max) => ({ kind: 'objective', question_count: n, max_score: max, choice_count: 4, choice_style: 'thai' })
const W = (n, max, scores) => ({ kind: 'written', question_count: n, max_score: max, ...(scores ? { question_scores: scores } : {}) })
const EM = await mkExam(t1, exam('สอบปลายภาค ปรนัย 20 + อัตนัย 10 (สมุดคะแนน)', [O(20, 20), W(2, 10, [5, 5])]))
const EW = await mkExam(t1, exam('สอบกลางภาค อัตนัย 10 สามห้อง (สมุดคะแนน)', [W(2, 10, [5, 5])], { format: 'written', rooms: [f.roomA, f.roomB, f.roomC] }))
const EB = await mkExam(t1, exam('สอบย่อย อัตนัย 10 (สมุดคะแนน ทดสอบหน้าเว็บ)', [W(2, 10, [5, 5])], { format: 'written', rooms: [f.roomB, f.roomC] }))
const EP = await mkExam(t1, exam('ตรวจห้องที่บันทึกไม่ได้ (สมุดคะแนน)', [W(2, 10, [5, 5])], { format: 'written', rooms: [f.roomA] }))
const EA = await mkExam(t1, exam('เก็บเข้าคลัง (สมุดคะแนน)', [W(2, 10, [5, 5])], { format: 'written', rooms: [f.roomA] }))
const EX = await mkExam(t2, exam('ของครูอีกคน (สมุดคะแนน)', [W(2, 10, [5, 5])], { format: 'written', subject: f.t2sub, rooms: [f.roomX] }))
// rooms the exam form would not offer (another teacher's room, a room of last year), added directly to probe the checks
sql(`set session_replication_role = replica; insert into public.exam_classrooms (exam_id, classroom_id) values (:'e', :'d'), (:'e', :'t'); set session_replication_role = origin`, { e: EP, d: f.roomD, t: f.roomT })

// answer keys, template and a scan batch for the mixed exam
const keyOf = (examId, set, max) => {
  const k = id(); const v = id()
  sql(`set session_replication_role = replica;
    insert into public.exam_answer_keys (id, exam_id, set_label, draft, active_version_id) values (:'k', :'e', :'s', '{}', :'v');
    insert into public.exam_answer_key_versions (id, key_id, exam_id, set_label, version, question_count, choice_count, choice_style, section_max_score, score_mode, checksum)
      values (:'v', :'k', :'e', :'s', 1, 20, 4, 'thai', ${max}, 'equal', repeat('a', 64));
    set session_replication_role = origin`, { k, v, e: examId, s: set })
  return v
}
const KM = keyOf(EM, '', 20)
const tv1 = id(); const tpl = id()
const geom = JSON.stringify({ schema: 'classn-omr/test', note: 'generated for the gradebook test, not a real layout', pages: [{ page: 1, questions: [] }] })
sql(`set session_replication_role = replica;
  insert into public.exam_sheet_templates (id, owner_id, name) values (:'tpl', :'t1', 'สมุดคะแนน (ทดสอบ)');
  insert into public.exam_sheet_template_versions (id, template_id, version, spec, geometry, geometry_checksum, question_count, choice_count, choice_style)
    values (:'tv1', :'tpl', 1, '{}', :'g1', encode(sha256(convert_to(:'g1', 'utf8')), 'hex'), 20, 4, 'thai');
  set session_replication_role = origin`, { tpl, tv1, g1: geom, t1: T1 })
const BM = id()
sql(`insert into public.exam_scan_batches (id, exam_id, ink, source, profile, engine, created_by) values (:'b', :'e', 'pencil', 'scanner', '{}', 'test', :'t')`, { b: BM, e: EM, t: T1 })
const scan = (o) => {
  const r = id()
  const confirmed = o.state === 'confirmed'
  sql(`set session_replication_role = replica;
    insert into public.exam_scan_results (id, batch_id, exam_id, source_name, status, raw, answers, review_state, reviewed_score, reviewed_at, reviewed_by,
        student_id, classroom_id, resolved_student_id, resolved_classroom_id, read_set_label, resolved_set_label, key_version_id, resolved_key_version_id,
        template_version_id, issues, open_count)
      values (:'r', :'b', :'e', 'ทดสอบสมุดคะแนน.pdf', 'read', '{}', '{}'::jsonb, :'st', ${o.score ?? 'null'}, ${confirmed ? 'now()' : 'null'}, ${confirmed ? `'${T1}'` : 'null'},
        :'s', :'room', :'s', :'room', null, '', :'k', :'k', :'tv', :'iss'::text[], ${o.open ?? 0});
    set session_replication_role = origin`, { r, b: BM, e: EM, st: o.state, s: o.student, room: f.roomA, k: KM, tv: tv1, iss: `{${(o.issues ?? []).join(',')}}` })
  return r
}
const refused = async (label, promise, contains = '') => {
  const r = await promise
  check(Boolean(r.error) && (!contains || r.error.message.includes(contains)), `refused: ${label}`, r.error?.message ?? 'was accepted')
  return r
}
const start = async (examId) => { const r = await t1.rpc('start_exam_written_grading', { p_exam_id: examId, p_doc_version_id: null }); if (r.error) throw new Error(`start: ${r.error.message}`) }
const rev = (examId, s) => { const v = sql(`select coalesce((select revision::text from public.exam_written_scores where exam_id = :'e' and student_id = :'s'), '')`, { e: examId, s }); return v ? Number(v) : null }
// marks for many students of one room in one call: rows = [[studentId, changes, attendance?]]
const markMany = async (examId, room, rows) => {
  const r = await t1.rpc('save_exam_written_scores', { p_exam_id: examId, p_rows: rows.map(([sid, changes, attendance]) => ({ student_id: sid, classroom_id: room, base_revision: rev(examId, sid), changes, ...(attendance ? { attendance } : {}) })) })
  if (r.error) throw new Error(`mark: ${r.error.message}`)
}
const center = async (examId) => {
  const r = await t1.rpc('exam_score_center', { p_exam_id: examId })
  if (r.error) throw new Error(`center: ${r.error.message}`)
  return Object.fromEntries(r.data.students.map((s) => [s.student_id, s]))
}
// confirm (score centre) every student who is ready, or only the ones given
const confirmReady = async (examId, only = null) => {
  const by = await center(examId)
  const items = Object.values(by).filter((s) => s.status === 'READY_TO_REVIEW' && (!only || only.includes(s.student_id))).map((s) => ({ student_id: s.student_id, fingerprint: s.fingerprint }))
  if (items.length === 0) return 0
  const r = await t1.rpc('review_exam_scores', { p_exam_id: examId, p_items: items })
  if (r.error) throw new Error(`review: ${r.error.message}`)
  return items.length
}
const preview = async (c, examId) => c.rpc('exam_gradebook_preview', { p_exam_id: examId })
const pv = async (examId) => {
  const r = await preview(t1, examId)
  if (r.error) throw new Error(`preview: ${r.error.message}`)
  return { p: r.data, by: Object.fromEntries(r.data.students.map((s) => [s.student_id, s])), room: Object.fromEntries(r.data.rooms.map((x) => [x.classroom_id, x])) }
}
const sync = (c, examId, items, key = id()) => c.rpc('sync_exam_to_gradebook', { p_exam_id: examId, p_request_key: key, p_items: items })
const item = (s, action = 'write', expected = s.cell_score === null ? null : Number(s.cell_score)) => ({ student_id: s.student_id, fingerprint: s.fingerprint, action, expected })
const cell = (column, s) => {
  const v = sql(`select coalesce(score::text, 'null') || '|' || coalesce(override_score::text, 'null') || '|' || updated_at from public.sgs_scores where column_id = :'c' and student_id = :'s'`, { c: column, s })
  if (!v) return { score: undefined, override: undefined, at: null }
  const [score, override, at] = v.split('|')
  return { score: score === 'null' ? null : Number(score), override: override === 'null' ? null : Number(override), at }
}
const count = (t, where = 'true', vars = {}) => Number(sql(`select count(*) from ${/^(pg_|information_schema\.)/.test(t) ? t : `public.${t}`} where ${where}`, vars))
const byStudent = (r) => Object.fromEntries(r.data.rows.map((x) => [x.student_id, x]))

// ── seeding ──────────────────────────────────────────────────────────
// EW: written only, 10 marks, three rooms of 40 students; every student marked (decimals) and confirmed
const W2 = [0, 0.25, 1.5, 2.75, 3, 4.5, 5]
const marksOf = (i) => ({ w1: String(i % 6), w2: String(W2[i % W2.length]) })
const totalOf = (i) => (i % 6) + W2[i % W2.length]
await start(EW)
for (const [room, ids] of [[f.roomA, A], [f.roomB, B], [f.roomC, C]]) await markMany(EW, room, ids.map((s, i) => [s, marksOf(i)]))
const confirmedEW = await confirmReady(EW)
// EM: objective (confirmed scan) + written; the first students carry the cases
const [m1, m2, m3, m4, m5, m6, m7, m8, m9] = A
await start(EM)
scan({ state: 'confirmed', score: 18, student: m1 }); await markMany(EM, f.roomA, [[m1, { w1: '5', w2: '3' }]]) // 18 + 8 = 26 / 30
scan({ state: 'confirmed', score: 12.25, student: m2 }); await markMany(EM, f.roomA, [[m2, { w1: '4.5', w2: '3.25' }]]) // 12.25 + 7.75 = 20
scan({ state: 'pending', student: m3, issues: ['answers'], open: 1 }); await markMany(EM, f.roomA, [[m3, { w1: '5', w2: '5' }]]) // scan not confirmed
scan({ state: 'confirmed', score: 15, student: m4 }) // written blank
scan({ state: 'confirmed', score: 10, student: m5 }); await markMany(EM, f.roomA, [[m5, { w1: '3' }]]) // written incomplete
await markMany(EM, f.roomA, [[m6, {}, 'absent']]) // absent
scan({ state: 'confirmed', score: 9, student: m7 }); await markMany(EM, f.roomA, [[m7, { w1: '2', w2: '2' }]]) // 13
scan({ state: 'confirmed', score: 11, student: m8 }); await markMany(EM, f.roomA, [[m8, { w1: '1', w2: '1' }]]) // 13
scan({ state: 'confirmed', score: 19.5, student: m9 }); await markMany(EM, f.roomA, [[m9, { w1: '5', w2: '0.25' }]]) // 24.75
await confirmReady(EM)
// EB (browser): room B all confirmed, room C half; one room-B student already has a value in the chosen column
await start(EB)
await markMany(EB, f.roomB, B.map((s, i) => [s, marksOf(i + 1)]))
await markMany(EB, f.roomC, C.slice(0, 20).map((s, i) => [s, marksOf(i + 2)]))
await confirmReady(EB)
await t1.rpc('set_sgs_score_cell', { p_column_id: colB2, p_student_id: B[2], p_action: 'override', p_value: 4 })
// EP: one student in the room of last year, marked and confirmed; EA: archived after a confirmation
await start(EP)
await markMany(EP, f.roomA, [[A[0], { w1: '1', w2: '1' }]])
await markMany(EP, f.roomT, [[T[0], { w1: '2', w2: '2' }]])
await confirmReady(EP)
await start(EA)
await markMany(EA, f.roomA, [[A[0], { w1: '1', w2: '1' }]])
await confirmReady(EA)
sql(`update public.exam_classrooms set sgs_column_id = :'c' where exam_id = :'e'`, { c: colA, e: EA })
sql(`update public.exam_sessions set status = 'archived' where id = :'e'`, { e: EA })

// ── audit of the existing gradebook ─────────────────────────────────
head('audit: sgs_scores is the gradebook, and it is private to the room teacher')
check(confirmedEW === 3 * PER_ROOM, `set-up: ${3 * PER_ROOM} students confirmed in the score centre (three rooms of ${PER_ROOM})`, String(confirmedEW))
{
  const pol = sql(`select string_agg(policyname || ':' || cmd || ':' || roles::text, ' ' order by policyname) from pg_policies where schemaname = 'public' and tablename = 'sgs_scores'`)
  const studentPol = count('pg_policies', `schemaname = 'public' and tablename = 'sgs_scores' and (qual ilike '%linked_profile%' or qual ilike '%my_student%' or with_check ilike '%linked_profile%')`)
  check(studentPol === 0 && !/DELETE/.test(pol), 'sgs_scores: no policy for students, no delete policy (read/insert/update for the room teacher only)', pol)
  const views = sql(`select coalesce(string_agg(viewname, ','), '') from pg_views where schemaname = 'public' and definition ilike '%sgs_scores%'`)
  check(views === '', 'no view in the API schema reads sgs_scores', views)
  const definers = sql(`select coalesce(string_agg(proname, ',' order by proname), '') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef and p.prosrc ilike '%sgs_scores%' and has_function_privilege('authenticated', p.oid, 'execute')`)
  check(definers === 'exam_gradebook_preview,sync_exam_to_gradebook', 'the only functions that read sgs_scores past its policies are the two new ones (both refuse anyone but the exam owner)', definers)
  const notify = count('pg_trigger t join pg_proc p on p.oid = t.tgfoid', `t.tgrelid = 'public.sgs_scores'::regclass and not t.tgisinternal and p.prosrc ilike '%notification%'`)
  check(notify === 0, 'no trigger on sgs_scores sends a notification')
  // grep exits 1 when nothing matches: that is the expected answer here
  let found = ''
  try { found = execFileSync('grep', ['-rlE', 'sgs_|exam_gradebook', join(root, 'src/pages/student'), join(root, 'src/features/student-portal'), join(root, 'src/features/student-portal-v2')], { encoding: 'utf8' }) } catch (e) { if (e.status !== 1) throw e }
  const studentCode = found.trim().split('\n').filter(Boolean)
  check(studentCode.length === 0, 'no student page reads the gradebook or the sync tables (the student "คะแนนสะสม" comes from assignment_submissions)', studentCode.join(', '))
}

// ── mapping (cases 5, 6, terms, rights) ─────────────────────────────
head('mapping: one column per room, checked by id')
{
  const { p, room } = await pv(EW)
  check(p.rooms.length === 3 && p.rooms.every((r) => r.problems.includes('no_column')) && p.students.length === 3 * PER_ROOM && p.students.every((s) => s.state === 'PENDING' && s.pending_reason === 'mapping'),
    'before a column is chosen: every room says "no column", every student waits (nothing to save)')
  const cand = room[f.roomA].candidates
  const bad = Object.fromEntries(cand.map((c) => [c.id, c.problems]))
  check(cand.length === 5 && bad[colA].length === 0 && bad[colA20].includes('max_mismatch') && bad[colAF].includes('formula') && bad[colEM].includes('max_mismatch') && !(colS2A in bad),
    'room A offers the columns of this subject and room only, each with its problems (max 20 ≠ 10, computed column)', JSON.stringify(cand.map((c) => [c.label, c.problems])))
}
await refused('5. a column of another subject (same room)', t1.rpc('set_exam_gradebook_column', { p_exam_id: EW, p_classroom_id: f.roomA, p_column_id: colS2A }), 'ไม่ตรงกับรายวิชา')
await refused('6. a column of another room (same subject)', t1.rpc('set_exam_gradebook_column', { p_exam_id: EW, p_classroom_id: f.roomA, p_column_id: colB }), 'ไม่ตรงกับรายวิชา')
await refused('full marks differ (column 20, exam 10)', t1.rpc('set_exam_gradebook_column', { p_exam_id: EW, p_classroom_id: f.roomA, p_column_id: colA20 }), 'คะแนนเต็ม')
await refused('a column computed from other work', t1.rpc('set_exam_gradebook_column', { p_exam_id: EW, p_classroom_id: f.roomA, p_column_id: colAF }), 'คำนวณ')
await refused('a room that is not in the exam', t1.rpc('set_exam_gradebook_column', { p_exam_id: EW, p_classroom_id: f.roomZ, p_column_id: colA }), 'ไม่อยู่ในรายการสอบ')
await refused('a column that does not exist', t1.rpc('set_exam_gradebook_column', { p_exam_id: EW, p_classroom_id: f.roomA, p_column_id: id() }), 'ไม่ตรงกับรายวิชา')
await refused('a room whose gradebook belongs to another teacher', t1.rpc('set_exam_gradebook_column', { p_exam_id: EP, p_classroom_id: f.roomD, p_column_id: colD }), 'ไม่ใช่ครูประจำ')
await refused('a room of another academic year', t1.rpc('set_exam_gradebook_column', { p_exam_id: EP, p_classroom_id: f.roomT, p_column_id: colT }), 'ปีการศึกษาหรือภาคเรียน')
await refused('another teacher picking a column of this exam', t2.rpc('set_exam_gradebook_column', { p_exam_id: EW, p_classroom_id: f.roomA, p_column_id: colA }), 'ไม่มีสิทธิ์')
await refused('a student picking a column', s1.rpc('set_exam_gradebook_column', { p_exam_id: EW, p_classroom_id: f.roomA, p_column_id: colA }))
await refused('signed out', anon.rpc('set_exam_gradebook_column', { p_exam_id: EW, p_classroom_id: f.roomA, p_column_id: colA }))
await refused('an archived exam', t1.rpc('set_exam_gradebook_column', { p_exam_id: EA, p_classroom_id: f.roomA, p_column_id: null }))
check(count('exam_classrooms', `exam_id = :'e' and sgs_column_id is not null`, { e: EW }) === 0, 'after all the refusals no room of the exam has a column')
for (const [room, c] of [[f.roomA, colA], [f.roomB, colB], [f.roomC, colC]]) {
  const r = await t1.rpc('set_exam_gradebook_column', { p_exam_id: EW, p_classroom_id: room, p_column_id: c })
  check(!r.error && r.data.changed === true, 'a matching column is accepted', r.error?.message)
}
{
  const again = await t1.rpc('set_exam_gradebook_column', { p_exam_id: EW, p_classroom_id: f.roomA, p_column_id: colA })
  check(!again.error && again.data.changed === false, 'choosing the same column again changes nothing')
  check(count('exam_audit_log', `exam_id = :'e' and action = 'gradebook_column'`, { e: EW }) === 3, 'each change of column is written to the exam history (3, not 4)')
  const em = await t1.rpc('set_exam_gradebook_column', { p_exam_id: EM, p_classroom_id: f.roomA, p_column_id: colEM })
  check(!em.error, 'the mixed exam (30 marks) gets the 30-mark column', em.error?.message)
}
// a room of last year forced in by hand (as an old database might hold): shown as a problem and never saved
sql(`update public.exam_classrooms set sgs_column_id = :'c' where exam_id = :'e' and classroom_id = :'r'`, { c: colT, e: EP, r: f.roomT })
{
  const { by, room } = await pv(EP)
  check(room[f.roomT].problems.includes('term_mismatch') && by[T[0]].state === 'PENDING' && by[T[0]].pending_reason === 'mapping', 'a column of last year forced in by hand: the preview shows "ปีการศึกษาไม่ตรง" and the student waits', JSON.stringify(room[f.roomT].problems))
  const r = await sync(t1, EP, [item(by[T[0]])])
  check(!r.error && r.data.rows[0].outcome === 'mapping' && r.data.rows[0].reason.includes('term_mismatch') && cell(colT, T[0]).score === undefined, '…and sending it anyway is refused (nothing in the gradebook)', JSON.stringify(r.error ?? r.data.rows))
}

// ── the preview writes nothing ───────────────────────────────────────
head('preview: what would be saved where (opening it saves nothing)')
const tablesNow = () => ['exam_gradebook_batches', 'exam_gradebook_items', 'exam_gradebook_log', 'sgs_scores'].map((t) => count(t)).join('/')
{
  const was = tablesNow()
  const { p, by, room } = await pv(EW)
  await pv(EW); await pv(EM)
  check(tablesNow() === was, 'opening the preview (three times) wrote nothing anywhere', `${was} → ${tablesNow()}`)
  check([f.roomA, f.roomB, f.roomC].every((r) => room[r].students === PER_ROOM && room[r].ready === PER_ROOM && room[r].existing === 0 && room[r].problems.length === 0),
    `each room: ${PER_ROOM} students, all ready, none with a value already`, JSON.stringify(p.rooms.map((r) => [r.students, r.ready, r.existing, r.problems])))
  check(p.subject?.code === 'ท32102' && p.max_score !== undefined && Number(p.max_score) === 10 && p.academic_year === '2569', 'the preview names the exam, its subject and full marks')
  check(A.every((s, i) => Number(by[s].total) === totalOf(i) && by[s].column_id === colA), 'every student of room A is shown with the total they will get, going to room A\'s column')
  const e = (await pv(EM)).by
  check(e[m1].state === 'READY' && Number(e[m1].total) === 26 && e[m2].state === 'READY' && Number(e[m2].total) === 20, 'mixed exam: 18 + 8 = 26 / 30 and 12.25 + 7.75 = 20 are ready')
  check([m3, m4, m5, m6].every((s) => e[s].state === 'PENDING' && e[s].total === null && e[s].fingerprint === null), '16–18. scan not confirmed, written blank, written incomplete, absent: waiting, no total (never 0)',
    JSON.stringify([m3, m4, m5, m6].map((s) => [e[s].state, e[s].pending_reason, e[s].total])))
  check(e[m6].pending_reason === 'exception' && e[m6].reasons.includes('absent') && e[m3].pending_reason !== 'reviewed', 'the reason of each wait is given (absent → exception)', JSON.stringify([e[m3].pending_reason, e[m4].pending_reason, e[m5].pending_reason, e[m6].pending_reason]))
}

// ── cases 1, 2: one student, objective + written ────────────────────
head('saving: one student (objective + written)')
{
  const { by } = await pv(EM)
  const r = await sync(t1, EM, [item(by[m1])])
  check(!r.error && r.data.rows[0].outcome === 'written' && r.data.counts.written === 1 && r.data.replayed === false, '1–2. one student sent: written', JSON.stringify(r.error ?? r.data.counts))
  const c = cell(colEM, m1)
  check(c.score === 26 && c.override === 26, '…the gradebook cell of that student in that column is 26 (kept as a teacher-entered value)', JSON.stringify(c))
  check(count('sgs_scores', `column_id = :'c'`, { c: colEM }) === 1, '…and nobody else got a value in that column')
  const it = sql(`select state || '|' || score || '|' || max_score || '|' || coalesce(previous_score::text, '-') || '|' || (actor_id = :'t') from public.exam_gradebook_items where exam_id = :'e' and student_id = :'s'`, { e: EM, s: m1, t: T1 })
  check(it === 'synced|26.00|30.00|-|true' || it === 'synced|26|30|-|true', '…the sync record: saved, 26 of 30, nothing before, by this teacher', it)
  const lg = sql(`select outcome || '|' || coalesce(previous_score::text, '-') || '|' || new_score || '|' || max_score || '|' || (batch_id = :'b') || '|' || (classroom_id = :'r') || '|' || (column_id = :'c') from public.exam_gradebook_log where exam_id = :'e' and student_id = :'s'`, { e: EM, s: m1, b: r.data.batch_id, r: f.roomA, c: colEM })
  check(/^written\|-\|26(\.00)?\|30(\.00)?\|true\|true\|true$/.test(lg), '…the history: exam, student, room, column, before (none), after 26, of 30, batch, who', lg)
  check((await pv(EM)).by[m1].state === 'SYNCED', '…and the preview now shows it as saved')
}

// ── cases 16–18: incomplete students are refused even if sent anyway ─
head('saving: students who are not complete are refused (never 0)')
{
  const fake = '0'.repeat(32)
  const r = await sync(t1, EM, [m3, m4, m5, m6].map((s) => ({ student_id: s, fingerprint: fake, action: 'write', expected: null })))
  const o = byStudent(r)
  check(!r.error && [m3, m4, m5, m6].every((s) => o[s].outcome === 'failed' && o[s].reason.startsWith('not_reviewed:')), '16–18. scan not confirmed / written blank / incomplete / absent: each refused as "not confirmed"', JSON.stringify(r.error ?? r.data.rows.map((x) => x.reason)))
  check([m3, m4, m5, m6].every((s) => cell(colEM, s).score === undefined), '…none of them has any value in the gradebook (not 0, nothing)')
}

// ── case 3: a whole room ─────────────────────────────────────────────
head('saving: a whole room')
const syncA = { key: id(), batch: null }
{
  const { by } = await pv(EW)
  const r = await sync(t1, EW, A.map((s) => item(by[s])), syncA.key)
  syncA.batch = r.data?.batch_id
  check(!r.error && r.data.counts.written === PER_ROOM && r.data.counts.failed === 0, `3. room A: ${PER_ROOM} written`, JSON.stringify(r.error ?? r.data.counts))
  check(A.every((s, i) => cell(colA, s).score === totalOf(i)), '…every cell equals that student\'s confirmed total (0, 0.25, 4.5 … exactly)')
  check(count('sgs_scores', `column_id in ('${colB}', '${colC}')`) === 0, '…nothing in the columns of rooms B and C')
}

// ── cases 4, 7, 13 and the transaction: several rooms with failures ─
head('saving: two rooms at once, some students failing')
const failedC = [C[0], C[1]]
{
  const { by } = await pv(EW)
  // after the preview: two students of room C are marked again and confirmed again (their source changed)
  await markMany(EW, f.roomC, failedC.map((s) => [s, { w1: '5', w2: '5' }]))
  await confirmReady(EW, failedC)
  const items = [...B, ...C].map((s) => item(by[s]))
  items.push({ student_id: Z[0], fingerprint: 'a'.repeat(32), action: 'write', expected: null }) // 7. a student who is not in this exam
  items.push({ student_id: X[0], fingerprint: 'a'.repeat(32), action: 'write', expected: null }) // 7. another teacher's student
  const r = await sync(t1, EW, items)
  const o = byStudent(r)
  check(!r.error && r.data.counts.written === 2 * PER_ROOM - 2 && r.data.counts.failed === 4, `4. rooms B and C in one request: ${2 * PER_ROOM - 2} written, 4 refused`, JSON.stringify(r.error ?? r.data.counts))
  check(failedC.every((s) => o[s].outcome === 'failed' && o[s].reason === 'stale') && cell(colC, C[0]).score === undefined, '13. the two whose marks changed after the preview are refused ("source changed"), the others are saved', JSON.stringify(failedC.map((s) => o[s])))
  check(o[Z[0]].outcome === 'failed' && o[Z[0]].reason === 'not_in_exam' && o[X[0]].reason === 'not_in_exam' && count('sgs_scores', `student_id in ('${Z[0]}', '${X[0]}')`) === 0, '7. a student who is not in the exam (and another teacher\'s student) is refused and gets nothing')
  check(count('sgs_scores', `column_id = '${colB}' and student_id not in (${B.map((s) => `'${s}'`).join(',')})`) === 0
    && count('sgs_scores', `column_id = '${colC}' and student_id not in (${C.map((s) => `'${s}'`).join(',')})`) === 0
    && count('sgs_scores', `column_id = '${colA}'`) === PER_ROOM, '4. every student landed in the column of their own room (no value crossed rooms)')
  const rooms = Object.fromEntries(Object.entries(r.data.rows.reduce((m, x) => { const k = x.classroom_id ?? 'none'; (m[k] ??= []).push(x.outcome); return m }, {})).map(([k, v]) => [k, v.length]))
  check(rooms[f.roomB] === PER_ROOM && rooms[f.roomC] === PER_ROOM && rooms.none === 2, 'the result is given per room (B 40, C 40, 2 with no room)', JSON.stringify(rooms))
  const items2 = sql(`select state, count(*) from public.exam_gradebook_items where exam_id = :'e' and classroom_id = :'c' group by state order by state`, { e: EW, c: f.roomC })
  check(items2.replace(/\n/g, ' ') === `failed|2 synced|${PER_ROOM - 2}`, 'the sync records of room C: 38 saved, 2 failed (to retry)', items2)
}
head('saving: a failure inside one student\'s write undoes that student only')
{
  // an error raised by the gradebook itself for one student (as a broken trigger would)
  sql(`create or replace function public.gbsync_test_boom() returns trigger language plpgsql as $f$ begin if new.student_id = '${C[2]}' and new.column_id = '${colC2}' then raise exception 'gbsync test failure'; end if; return new; end $f$;
       create trigger gbsync_test_boom before insert or update on public.sgs_scores for each row execute function public.gbsync_test_boom()`)
  await t1.rpc('set_exam_gradebook_column', { p_exam_id: EB, p_classroom_id: f.roomC, p_column_id: colC2 })
  const { by } = await pv(EB)
  const r = await sync(t1, EB, [C[1], C[2], C[3]].map((s) => item(by[s])))
  sql(`drop trigger gbsync_test_boom on public.sgs_scores; drop function public.gbsync_test_boom()`)
  const o = byStudent(r)
  check(!r.error && o[C[1]].outcome === 'written' && o[C[3]].outcome === 'written' && o[C[2]].outcome === 'failed' && o[C[2]].reason.includes('gbsync test failure'), 'transaction: the failing student is reported with the error, the two others are saved', JSON.stringify(r.error ?? r.data.rows.map((x) => [x.outcome, x.reason])))
  check(cell(colC2, C[2]).score === undefined && cell(colC2, C[1]).score !== undefined, '…the failing student has no row at all in the gradebook (even the empty row was undone)')
  // put EB back the way the browser part expects it: room C without a column, nothing saved
  sql(`set session_replication_role = replica; delete from public.sgs_scores where column_id = :'c'; delete from public.exam_gradebook_items where exam_id = :'e'; set session_replication_role = origin`, { c: colC2, e: EB })
  sql(`update public.exam_classrooms set sgs_column_id = null where exam_id = :'e'`, { e: EB })
  const bad = await sync(t1, EW, [{ student_id: B[0], fingerprint: 'a'.repeat(32), action: 'write' }, { student_id: B[0], fingerprint: 'a'.repeat(32), action: 'write' }])
  check(Boolean(bad.error) && bad.error.message.includes('ซ้ำ'), 'a request naming a student twice is refused as a whole (nothing written, no batch)', bad.error?.message)
  const junk = await sync(t1, EW, [{ student_id: 'not-a-uuid', action: 'write' }])
  check(Boolean(junk.error), 'a malformed request is refused as a whole')
}

// ── case 14: retry ───────────────────────────────────────────────────
head('retry: only what failed is written again')
{
  const { by } = await pv(EW)
  check(failedC.every((s) => by[s].state === 'READY') && by[C[5]].state === 'SYNCED', 'the preview shows the two failed students as ready again (new confirmed total) and the others as saved')
  const atBefore = [C[5], C[6], C[7]].map((s) => cell(colC, s).at)
  const itemBefore = sql(`select string_agg(batch_id::text || updated_at, ',' order by student_id) from public.exam_gradebook_items where exam_id = :'e' and student_id in ('${C[5]}', '${C[6]}', '${C[7]}')`, { e: EW })
  const r = await sync(t1, EW, [...failedC, C[5], C[6], C[7]].map((s) => item(by[s])))
  const o = byStudent(r)
  check(!r.error && failedC.every((s) => o[s].outcome === 'written') && [C[5], C[6], C[7]].every((s) => o[s].outcome === 'unchanged'), '14. retry: the two failed ones are written; the three already saved come back "unchanged"', JSON.stringify(r.error ?? r.data.counts))
  check(failedC.every((s) => cell(colC, s).score === 10), '…with their new total (10)')
  check([C[5], C[6], C[7]].map((s) => cell(colC, s).at).join() === atBefore.join() && sql(`select string_agg(batch_id::text || updated_at, ',' order by student_id) from public.exam_gradebook_items where exam_id = :'e' and student_id in ('${C[5]}', '${C[6]}', '${C[7]}')`, { e: EW }) === itemBefore,
    '…and the students already saved were not written again (gradebook row and sync record untouched)')
}

// ── cases 9, 10: an existing value ───────────────────────────────────
head('an existing value: shown, never overwritten without the teacher\'s choice')
{
  await t1.rpc('set_sgs_score_cell', { p_column_id: colEM, p_student_id: m2, p_action: 'override', p_value: 7 })
  const { by } = await pv(EM)
  const s = by[m2]
  check(s.state === 'CONFLICT' && Number(s.cell_score) === 7 && s.cell_manual === true && Boolean(s.cell_updated_at) && Number(s.total) === 20, '9. the student shows as "has a value": old 7, new 20, when it was last changed', JSON.stringify([s.state, s.cell_score, s.total, s.cell_updated_at]))
  check((await pv(EM)).room[f.roomA].existing === 2, 'the room counts the students who already have a value (2: m1 saved, m2 typed by hand)')
  const w = await sync(t1, EM, [item(s, 'write')])
  check(!w.error && w.data.rows[0].outcome === 'conflict' && cell(colEM, m2).score === 7, 'sent without "overwrite": refused as a conflict, the 7 stays', JSON.stringify(w.error ?? w.data.rows[0]))
  const sk = await sync(t1, EM, [{ ...item(s, 'skip'), reason: 'ครูกรอกเองแล้ว' }])
  check(!sk.error && sk.data.rows[0].outcome === 'skipped' && (await pv(EM)).by[m2].state === 'SKIPPED' && cell(colEM, m2).score === 7, 'skip: recorded as skipped, the 7 stays, the preview shows "ข้าม"')
  const ov = await sync(t1, EM, [item((await pv(EM)).by[m2], 'overwrite')])
  check(!ov.error && ov.data.rows[0].outcome === 'updated' && Number(ov.data.rows[0].previous) === 7 && cell(colEM, m2).score === 20, '10. overwrite chosen: updated 7 → 20', JSON.stringify(ov.error ?? ov.data.rows[0]))
  const lg = sql(`select string_agg(outcome || ':' || coalesce(previous_score::text, '-') || '>' || coalesce(new_score::text, '-'), ' ' order by id) from public.exam_gradebook_log where exam_id = :'e' and student_id = :'s'`, { e: EM, s: m2 })
  check(/^conflict:7(\.00)?>20(\.00)? skipped:-?.*>- updated:7(\.00)?>20(\.00)?$/.test(lg), 'every step is in the history with the old and new value (conflict, skipped, updated 7 → 20)', lg)
  check(sql(`select previous_score from public.exam_gradebook_items where exam_id = :'e' and student_id = :'s'`, { e: EM, s: m2 }).startsWith('7'), 'the sync record keeps the value that was replaced (7), so it can be put back')
}

// ── cases 11, 12: pressing twice, a resent request ───────────────────
head('pressing twice and resending: written once')
{
  const batches = count('exam_gradebook_batches', `exam_id = :'e'`, { e: EW })
  const at = A.map((s) => cell(colA, s).at).join()
  const { by } = await pv(EW)
  const again = await sync(t1, EW, A.map((s) => item(by[s])), syncA.key)
  check(!again.error && again.data.replayed === true && again.data.batch_id === syncA.batch && again.data.counts.written === PER_ROOM, '11. the same confirmation sent again: the first result comes back (replayed), same batch', JSON.stringify(again.error ?? [again.data.replayed, again.data.counts]))
  check(count('exam_gradebook_batches', `exam_id = :'e'`, { e: EW }) === batches && A.map((s) => cell(colA, s).at).join() === at, '…no new batch, no gradebook row touched')
  const k = id()
  const e = (await pv(EM)).by
  const [r1, r2] = await Promise.all([sync(t1, EM, [item(e[m7])], k), sync(t1, EM, [item(e[m7])], k)])
  check(!r1.error && !r2.error && r1.data.batch_id === r2.data.batch_id && [r1.data.replayed, r2.data.replayed].sort().join() === 'false,true', '12. two identical requests at the same moment: one does the work, the other gets its result', JSON.stringify([r1.error, r2.error, r1.data?.replayed, r2.data?.replayed]))
  check(count('exam_gradebook_batches', `exam_id = :'e' and request_key = :'k'`, { e: EM, k }) === 1 && count('exam_gradebook_log', `exam_id = :'e' and student_id = :'s' and outcome = 'written'`, { e: EM, s: m7 }) === 1 && cell(colEM, m7).score === 13, '…one batch, one "written" in the history, the cell is 13')
}

// ── case 15: concurrent changes ──────────────────────────────────────
head('concurrent changes')
{
  const { by } = await pv(EM)
  check(by[m8].state === 'READY' && by[m8].cell_score === null, 'm8: ready, empty in the preview')
  await t1.rpc('set_sgs_score_cell', { p_column_id: colEM, p_student_id: m8, p_action: 'override', p_value: 5 }) // typed in the gradebook meanwhile
  const r = await sync(t1, EM, [item(by[m8], 'overwrite')])
  check(!r.error && r.data.rows[0].outcome === 'changed' && cell(colEM, m8).score === 5, '15. the gradebook cell changed after the preview: refused ("changed"), the new 5 is kept — even with overwrite chosen', JSON.stringify(r.error ?? r.data.rows[0]))
  // a student of room A marked again and confirmed again: their old value is now different (a conflict to resolve)
  await markMany(EW, f.roomA, [[A[3], { w1: '5', w2: '5' }]])
  await confirmReady(EW, [A[3]])
  const s = (await pv(EW)).by[A[3]]
  check(s.state === 'CONFLICT' && s.edited_after_sync === false && Number(s.cell_score) === totalOf(3) && Number(s.total) === 10, 'a student confirmed again after saving: shown as a conflict (old saved value vs new total)')
  const [x, y] = await Promise.all([sync(t1, EW, [item(s, 'overwrite')]), sync(t1, EW, [item(s, 'overwrite')])])
  const outs = [x.data?.rows[0].outcome, y.data?.rows[0].outcome].sort().join()
  check(!x.error && !y.error && outs === 'unchanged,updated' && cell(colEM, m8).score === 5 && cell(colA, A[3]).score === 10, '15. two different confirmations at the same moment: one updates, the other finds it done ("unchanged"); written once', JSON.stringify([x.error, y.error, outs]))
  // another teacher's session cannot slip in a change either: the row lock and the exam lock serialise the writes
  check(count('exam_gradebook_log', `exam_id = :'e' and student_id = :'s' and outcome = 'updated'`, { e: EW, s: A[3] }) === 1, '…one "updated" in the history')
}

// ── archived exam ───────────────────────────────────────────────────
head('an archived exam is read-only')
{
  const p = await preview(t1, EA)
  check(!p.error && p.data.status === 'archived', 'the preview of an archived exam still opens (read-only)')
  const s = p.data.students.find((x) => x.student_id === A[0])
  await refused('saving from an archived exam', sync(t1, EA, [item(s)]))
  check(cell(colA, A[0]).score === totalOf(0), '…the gradebook keeps the value from the other exam')
}

// ── cases 19, 20: student and other teacher ─────────────────────────
head('student and other teacher kept out')
await refused('20. another teacher opening the preview', preview(t2, EW), 'ไม่มีสิทธิ์')
await refused('20. another teacher saving', sync(t2, EW, [{ student_id: B[0], fingerprint: 'a'.repeat(32), action: 'overwrite', expected: 0 }]), 'ไม่มีสิทธิ์')
await refused('19. a student opening the preview', preview(s1, EW))
await refused('19. a student saving', sync(s1, EW, [{ student_id: A[0], fingerprint: 'a'.repeat(32), action: 'write', expected: null }]))
await refused('20. this teacher opening the other teacher\'s exam', preview(t1, EX), 'ไม่มีสิทธิ์')
await refused('20. this teacher saving into the other teacher\'s exam', sync(t1, EX, [{ student_id: X[0], fingerprint: 'a'.repeat(32), action: 'write', expected: null }]), 'ไม่มีสิทธิ์')
await refused('signed out: preview', preview(anon, EW))
await refused('signed out: saving', sync(anon, EW, [{ student_id: A[0], fingerprint: 'a'.repeat(32), action: 'write', expected: null }]))
{
  const reads = {}
  for (const [who, c] of [['student', s1], ['other teacher', t2]]) {
    for (const t of ['exam_gradebook_batches', 'exam_gradebook_items', 'exam_gradebook_log', 'sgs_scores']) {
      const r = await c.from(t).select('*').limit(5)
      reads[`${who}:${t}`] = r.error ? 'refused' : r.data.length
    }
  }
  check(Object.values(reads).every((v) => v === 0 || v === 'refused'), '19–20. the student (linked to a room-A student who has a saved score) and the other teacher read 0 rows of the gradebook and of the sync tables', JSON.stringify(reads))
  const own = await t1.from('sgs_scores').select('id').eq('column_id', colA)
  check(!own.error && own.data.length === PER_ROOM, 'the room teacher reads the 40 values of room A (the policies themselves are unchanged)')
  const up = await t1.from('exam_gradebook_items').update({ score: 0 }).eq('exam_id', EW).select('id')
  const del = await t1.from('exam_gradebook_log').delete().eq('exam_id', EW).select('id')
  check((up.error || up.data.length === 0) && (del.error || del.data.length === 0) && count('exam_gradebook_log', `exam_id = :'e'`, { e: EW }) > 0, 'even the owner cannot change the sync records or delete the history through the API')
}

// ── history ─────────────────────────────────────────────────────────
head('the history cannot be edited')
{
  const e1 = sqlFails(`update public.exam_gradebook_log set new_score = 0 where exam_id = '${EW}'`)
  const e2 = sqlFails(`delete from public.exam_gradebook_log where exam_id = '${EW}'`)
  const e3 = sqlFails(`truncate public.exam_gradebook_log`)
  const e4 = sqlFails(`update public.exam_gradebook_batches set written = 0 where exam_id = '${EW}'`)
  const e5 = sqlFails(`delete from public.exam_gradebook_batches where exam_id = '${EW}'`)
  check([e1, e2, e3, e4, e5].every(Boolean), 'even the database owner cannot edit, delete or truncate the history or the batches', [e1, e2, e3, e4, e5].map((x) => x.split('\n')[0]).join(' | '))
  check(count('information_schema.role_table_grants', `table_schema = 'public' and table_name like 'exam_gradebook%' and grantee = 'anon'`) === 0, 'signed-out users have no grant on the sync tables')
  check(count('pg_policies', `schemaname = 'public' and tablename like 'exam_gradebook%' and cmd <> 'SELECT'`) === 0, 'only read policies on the sync tables (no write policy, no student policy)')
  check(count('pg_proc', `proname in ('exam_gradebook_preview', 'sync_exam_to_gradebook', 'set_exam_gradebook_column') and (prosrc ilike '%assignment_submissions%' or prosrc ilike '%notifications%')`) === 0, 'no sync function mentions assignment_submissions or notifications')
  const fields = sql(`select string_agg(column_name, ',' order by column_name) from information_schema.columns where table_schema = 'public' and table_name = 'exam_gradebook_log'`)
  check(['exam_id', 'student_id', 'classroom_id', 'column_id', 'previous_score', 'new_score', 'max_score', 'outcome', 'batch_id', 'actor_id', 'created_at', 'reason'].every((c) => fields.split(',').includes(c)), 'the history keeps exam, student, room, column, before, after, full marks, outcome, batch, who, when, reason', fields)
}

// ── cases 21–23 ─────────────────────────────────────────────────────
head('nothing else changed (cases 21–23)')
check(sideEffects() === before, '21–22. assignment_submissions (rows and scores) and notifications are unchanged', `${before} → ${sideEffects()}`)
check(elsewhere() === elsewhereBefore, '23. no other gradebook column changed (the value 6 typed in another column of room A is untouched)', `${elsewhereBefore} → ${elsewhere()}`)
{
  const grades = await s1.from('assignment_submissions').select('score').limit(50)
  check(!grades.error && grades.data.every((g) => g.score === null || typeof g.score === 'number') && grades.data.length === 0, '23. the student\'s accumulated score (from assignment_submissions) has nothing new: the exam is not in it', JSON.stringify(grades.error ?? grades.data.length))
}

// ── browser ──────────────────────────────────────────────────────────
if (process.env.DB_ONLY !== '1') {
  head('build: the app as teachers get it')
  const cache = join(root, 'node_modules/.cache/gradebook-it')
  mkdirSync(cache, { recursive: true })
  const buildEnv = { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }
  const outDir = join(cache, 'dist')
  execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], { cwd: root, env: buildEnv, stdio: ['ignore', 'ignore', 'inherit'] })
  check(true, 'the app builds')
  const vite = spawn('npx', ['vite', 'preview', '--outDir', outDir, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, env: buildEnv, stdio: 'ignore', detached: true })
  const errors = []
  const watch = (page, label, allow = null) => {
    page.on('pageerror', (e) => errors.push(`${label}: ${e.message.slice(0, 200)}`))
    const stackGap = /realtime\/v1\/websocket|google-oauth-status|Failed to load resource: net::ERR_FAILED/
    page.on('console', (m) => { if (m.type() === 'error' && !stackGap.test(m.text()) && !(allow && allow.test(m.text()))) errors.push(`${label}: ${m.text().slice(0, 200)}`) })
    return page
  }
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
  const shot = async (page, name, opts = {}) => {
    await page.evaluate(() => document.querySelectorAll('[role="status"] button[aria-label="ปิด"]').forEach((b) => b.click()))
    await sleep(150)
    await page.screenshot({ path: join(SHOTS, name), ...opts })
  }
  const row = (page, sid) => page.locator(`[data-testid="gb-row"][data-student="${sid}"]`)
  const roomCard = (page, rid) => page.locator(`[data-testid="gb-room"][data-room="${rid}"]`)
  let browser
  try {
    for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
    browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
    const page = watch(await ctx.newPage(), 'teacher')
    await loginAt(page, '/login', 't1')
    await page.waitForURL(/teacher\/dashboard/, { timeout: 30000 })

    head('browser: from the score centre to the gradebook')
    await page.goto(`${WEB}/teacher/exams/${EB}/scores`)
    await tid(page, 'center-to-gradebook').waitFor({ timeout: 20000 })
    await tid(page, 'center-to-gradebook').click()
    await page.waitForURL(new RegExp(`/teacher/exams/${EB}/gradebook$`), { timeout: 20000 })
    await tid(page, 'gb-private').waitFor({ timeout: 20000 })
    check(page.url().endsWith(`/teacher/exams/${EB}/gradebook`), 'the score centre links to its own page: /teacher/exams/<exam>/gradebook', page.url())
    check((await tid(page, 'gb-private').innerText()).includes('นักเรียนมองไม่เห็น'), 'the page says the gradebook is private to the teacher, nothing published, no notification')
    check(await tid(page, 'gb-room').count() === 2 && (await roomCard(page, f.roomB).innerText()).includes('ยังไม่ได้เลือก'), 'one card per room, no column chosen yet')
    check(await tid(page, 'gb-row').count() === 2 * PER_ROOM && await page.locator('[data-testid="gb-row"][data-state="PENDING"]').count() === 2 * PER_ROOM, `${2 * PER_ROOM} students, all waiting until a column is chosen`)
    const bad = await roomCard(page, f.roomB).getByTestId('gb-room-column').locator(`option[value="${colB20}"]`)
    const badState = await bad.evaluate((o) => ({ disabled: o.disabled, text: o.textContent }))
    check(badState.disabled === true && badState.text.includes('คะแนนเต็ม'), 'a column with other full marks is offered but cannot be picked, with the reason', JSON.stringify(badState))

    head('browser: choosing the columns')
    await roomCard(page, f.roomB).getByTestId('gb-room-column').selectOption(colB2)
    await page.waitForFunction((rid) => document.querySelector(`[data-testid="gb-room"][data-room="${rid}"] [data-testid="gb-room-problems"]`) === null, f.roomB, { timeout: 15000 })
    await roomCard(page, f.roomC).getByTestId('gb-room-column').selectOption(colC2)
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="gb-row"][data-state="READY"]').length >= 59, null, { timeout: 15000 })
    check(await page.locator('[data-testid="gb-row"][data-state="READY"]').count() === PER_ROOM - 1 + 20 && await page.locator('[data-testid="gb-row"][data-state="CONFLICT"]').count() === 1,
      'room B: 39 ready and 1 with a value already; room C: 20 ready, the 20 not yet confirmed keep waiting')
    check(count('exam_audit_log', `exam_id = :'e' and action = 'gradebook_column'`, { e: EB }) >= 2, 'the column choices are in the exam history')
    check((await row(page, C[30]).innerText()).includes('ยังไม่') && (await row(page, C[30]).getByTestId('gb-total').innerText()).trim() === '–', 'a student not confirmed yet shows why and has no score (not 0)', await row(page, C[30]).innerText())
    check(await sideways(page) === false, 'no sideways scrolling of the page at 1440 px')
    await shot(page, '01-desktop-mapping.png')

    head('browser: preview, the existing value, confirm')
    await tid(page, 'gb-choose-ready').click()
    await tid(page, 'gb-count-CONFLICT').click()
    const conflictRow = row(page, B[2])
    check((await conflictRow.getByTestId('gb-cell').innerText()).includes('4'), 'the student with a value shows the current gradebook value (4) next to the new total', await conflictRow.innerText())
    await conflictRow.getByTestId('gb-choose').check()
    await conflictRow.getByTestId('gb-conflict-choice').selectOption('overwrite')
    await shot(page, '02-desktop-conflict.png')
    await tid(page, 'gb-count-CONFLICT').click()
    await page.getByRole('button', { name: /^ทั้งหมด/ }).click()
    check((await tid(page, 'gb-save').innerText()).includes('(60)'), 'the save button counts the 60 chosen students (59 ready + 1 to overwrite)', await tid(page, 'gb-save').innerText())
    const writes = count('sgs_scores', `column_id in ('${colB2}', '${colC2}')`)
    await tid(page, 'gb-save').click()
    await tid(page, 'gb-confirm-dialog').waitFor({ timeout: 10000 })
    const plan = await tid(page, 'gb-confirm-plan').innerText()
    check(await tid(page, 'gb-confirm-room').count() === 2 && plan.includes('สอบย่อย') && plan.includes('เขียนทับคะแนนเดิม 1 คน') && await tid(page, 'gb-confirm-overwrite').isVisible(), 'the confirmation lists each room with its column, how many are written, and warns about the 1 overwrite', plan)
    check(count('sgs_scores', `column_id in ('${colB2}', '${colC2}')`) === writes, 'nothing was saved by choosing or by opening the confirmation')
    await shot(page, '03-desktop-confirm.png')
    await tid(page, 'gb-confirm-save').click()
    await tid(page, 'gb-result').waitFor({ timeout: 20000 })
    const res = await tid(page, 'gb-result').innerText()
    check(count('sgs_scores', `column_id = '${colB2}'`) === PER_ROOM && count('sgs_scores', `column_id = '${colC2}'`) === 20 && cell(colB2, B[2]).score !== 4, 'saved: 40 values in room B\'s column (the 4 replaced), 20 in room C\'s', `${count('sgs_scores', `column_id = '${colB2}'`)} / ${count('sgs_scores', `column_id = '${colC2}'`)}`)
    check(await tid(page, 'gb-result-room').count() === 2 && res.includes('59') && !(await tid(page, 'gb-retry').count()), 'the result shows each room (59 written, 1 updated), nothing to retry', res.slice(0, 300))
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="gb-row"][data-state="SYNCED"]').length === 60, null, { timeout: 15000 })
    check(await page.locator('[data-testid="gb-row"][data-state="SYNCED"]').count() === 60, 'after reloading, the 60 show as "บันทึกแล้ว (ส่วนตัว)"')
    await tid(page, 'gb-history-batch').first().waitFor({ timeout: 15000 })
    const hist = await tid(page, 'gb-history').innerText()
    check(hist.includes('ครูทดสอบ สมุดคะแนน') && /60/.test(hist), 'the history shows the batch, who saved it and how many', hist.slice(0, 300))
    await shot(page, '04-desktop-result-history.png', { fullPage: true })

    head('browser: other widths')
    await page.setViewportSize({ width: 1024, height: 768 })
    await sleep(400)
    check(await sideways(page) === false, 'no sideways scrolling of the page at 1024 px')
    await shot(page, '05-desktop-1024.png')
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
    const mp = watch(await m.newPage(), 'phone')
    await loginAt(mp, '/login', 't1')
    await mp.waitForURL(/teacher\//, { timeout: 30000 })
    await mp.goto(`${WEB}/teacher/exams/${EB}/gradebook`)
    await tid(mp, 'gb-cards').waitFor({ timeout: 20000 })
    check(await tid(mp, 'gb-row').count() === 2 * PER_ROOM && await sideways(mp) === false, 'phone (390 px): one card per student, no sideways scrolling')
    await shot(mp, '06-mobile-cards.png')
    await m.close()

    head('browser: other teacher and student kept out')
    {
      const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } })
      const p2 = watch(await c2.newPage(), 'other-teacher', /status of 400|status of 403|401|42501/)
      await loginAt(p2, '/login', 't2')
      await p2.waitForURL(/teacher\//, { timeout: 45000 })
      await p2.goto(`${WEB}/teacher/exams/${EB}/gradebook`)
      await sleep(3000)
      const html = await p2.content()
      check(html.includes('ไม่พบรายการสอบนี้ หรือคุณไม่มีสิทธิ์') && !html.includes('สมุดคะแนนสอง') && await tid(p2, 'gb-row').count() === 0, '20. another teacher opening the address sees "not found or no permission" and no student')
      await c2.close()
      const c3 = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })
      const p3 = watch(await c3.newPage(), 'student')
      await loginAt(p3, '/student/login', 's1')
      await p3.goto(`${WEB}/teacher/exams/${EB}/gradebook`)
      await sleep(2500)
      check(!new URL(p3.url()).pathname.startsWith('/teacher') && await tid(p3, 'gb-row').count() === 0 && !(await p3.content()).includes('สมุดคะแนนสอง'), '19. a signed-in student who types the address is sent away', p3.url())
      await p3.goto(`${WEB}/student/grades`)
      await sleep(2500)
      const g = await p3.content()
      check(!g.includes('สอบกลางภาค (ทดสอบ)') && !g.includes('สอบกลางภาค อัตนัย 10'), '19. the student\'s grade page shows nothing of the saved exam score')
      await c3.close()
    }

    head('browser: after everything')
    check(errors.length === 0, 'no page error and no console error in any window', errors.slice(0, 4).join(' | '))
    check(sideEffects() === before, 'assignment_submissions and notifications are still unchanged', `${before} → ${sideEffects()}`)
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
