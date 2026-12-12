#!/usr/bin/env node
// Smart Exam Studio — Phase 11.8 (score centre). DEV ONLY, invented data only.
//
//   bash scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/exam-score-center-it.mjs [screenshot-dir]     (DB_ONLY=1 skips the browser)
//
// The score centre puts the objective score of the CONFIRMED scan next to the written total the teacher
// typed, per student, and gives a total only when every part is complete. Database and API, with real
// sign-ins: the 20 acceptance cases of the owner (26/30, decimals, written 0, written blank, scan not
// confirmed, double marks, duplicate scans, paper sets, several rooms, absent, make-up, multi-page,
// editing after review, recomputing, no double counting, other teacher, student, nothing written to
// sgs_scores / assignment_submissions / notifications). Browser (the built app): menu, table, filters,
// detail, review, a stale review refused, CSV export, phone width, other teacher and student kept out.
//
// Scan results are written straight into the database for these checks (generated, not scanned): this
// suite tests how results are combined, not how sheets are read.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/exam-score-center-shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54979
const WEB = `http://127.0.0.1:${PORT}`
const root = new URL('../../', import.meta.url).pathname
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
const num = (v) => (v === null || v === undefined ? null : Number(v))

// ── fixtures (invented) ──────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const mkUser = async (email, meta) => (await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })).data.user.id
const email = (k) => `scorecenter.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ รวมคะแนน' })
const T2 = await mkUser(email('t2'), { display_name: 'ครูทดสอบ อีกคน' })
const U1 = await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนทดสอบรวมคะแนน' })
const f = { roomA: id(), roomB: id(), roomX: id(), roomZ: id(), sub: id(), t2sub: id() }
const A = Array.from({ length: 12 }, id)
const B = Array.from({ length: 4 }, id)
const DUAL = id()
const X = [id()]
const Z = [id()]
const student = (s, i, room, code, last) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '${code}${String(i + 1).padStart(3, '0')}', ${i + 1}, 'ทดลอง${i + 1}', '${last}'); insert into public.classroom_students (classroom_id, student_id) values (:'${room}', '${s}');`
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'roomA', :'t1', 'ม.4/1 ทดสอบรวมคะแนน', 'ม.4', '1', '2569', '2'), (:'roomB', :'t1', 'ม.4/2 ทดสอบรวมคะแนน', 'ม.4', '2', '2569', '2'),
    (:'roomZ', :'t1', 'ม.4/9 ห้องที่ไม่ได้สอบ', 'ม.4', '9', '2569', '2'), (:'roomX', :'t2', 'ม.6/7 ทดสอบรวมคะแนน', 'ม.6', '7', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'sub', :'t1', 'วิทยาศาสตร์ห้องทดสอบรวมคะแนน', 'ว31102', '2569', '2'), (:'t2sub', :'t2', 'วิชาของครูอีกคน', 'ว33102', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'sub', :'roomA'), (:'sub', :'roomB'), (:'sub', :'roomZ'), (:'t2sub', :'roomX');
  ${A.map((s, i) => student(s, i, 'roomA', '71', 'รวมคะแนนหนึ่ง')).join('\n')}
  ${B.map((s, i) => student(s, i, 'roomB', '72', 'รวมคะแนนสอง')).join('\n')}
  insert into public.students (id, student_code, number, first_name, last_name) values ('${DUAL}', '73001', 20, 'ทดลองสองห้อง', 'รวมคะแนนพิเศษ');
  insert into public.classroom_students (classroom_id, student_id) values (:'roomA', '${DUAL}'), (:'roomB', '${DUAL}');
  ${student(Z[0], 0, 'roomZ', '79', 'ห้องอื่น')}
  ${student(X[0], 0, 'roomX', '78', 'ของครูอีกคน')}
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

const exam = (title, sections, o = {}) => ({
  subject_id: o.subject ?? f.sub, title, exam_type: 'midterm', format: o.format ?? 'mixed', academic_year: '2569', semester: '2', exam_date: '2026-12-24',
  max_score: sections.reduce((n, s) => n + s.max_score, 0), set_labels: o.sets ?? [], note: '', sections,
  classrooms: (o.rooms ?? [f.roomA, f.roomB]).map((r) => ({ classroom_id: r, sgs_column_id: null })),
})
const mkExam = async (c, body) => { const r = await c.rpc('save_exam_session', { p_exam: body }); if (r.error) throw new Error(`exam: ${r.error.message}`); return r.data }
const O = (n, max) => ({ kind: 'objective', question_count: n, max_score: max, choice_count: 4, choice_style: 'thai' })
const W = (n, max, scores) => ({ kind: 'written', question_count: n, max_score: max, ...(scores ? { question_scores: scores } : {}) })
const EM = await mkExam(t1, exam('สอบกลางภาค ปรนัย 20 + อัตนัย 10 (ศูนย์รวมคะแนน)', [O(20, 20), W(2, 10, [5, 5])], { sets: ['A', 'B'] }))
const EO = await mkExam(t1, exam('ปรนัยล้วน (ศูนย์รวมคะแนน)', [O(20, 20)], { format: 'objective', rooms: [f.roomB] }))
const EW = await mkExam(t1, exam('อัตนัยล้วน (ศูนย์รวมคะแนน)', [W(2, 10, [5, 5])], { format: 'written', rooms: [f.roomB] }))
const ES = await mkExam(t1, exam('ปรนัยสองส่วน (ศูนย์รวมคะแนน)', [O(10, 10), O(10, 10), W(1, 10)], { rooms: [f.roomB] }))
const EA = await mkExam(t1, exam('เก็บเข้าคลัง (ศูนย์รวมคะแนน)', [O(20, 20)], { format: 'objective', rooms: [f.roomB] }))
const EX = await mkExam(t2, exam('ของครูอีกคน (ศูนย์รวมคะแนน)', [O(20, 20)], { format: 'objective', subject: f.t2sub, rooms: [f.roomX] }))

// answer keys (published versions), an answer-sheet template of 1 page and one of 2 pages, a scan batch
const keyOf = (examId, set, max, version = 1) => {
  const k = sql(`select id from public.exam_answer_keys where exam_id = :'e' and set_label = :'s'`, { e: examId, s: set }) || id()
  const v = id()
  sql(`set session_replication_role = replica;
    insert into public.exam_answer_keys (id, exam_id, set_label, draft, active_version_id) values (:'k', :'e', :'s', '{}', :'v')
      on conflict (exam_id, set_label) do update set active_version_id = excluded.active_version_id;
    insert into public.exam_answer_key_versions (id, key_id, exam_id, set_label, version, question_count, choice_count, choice_style, section_max_score, score_mode, checksum)
      values (:'v', :'k', :'e', :'s', ${version}, 20, 4, 'thai', ${max}, 'equal', repeat('a', 64));
    set session_replication_role = origin`, { k, v, e: examId, s: set })
  return v
}
const KA = keyOf(EM, 'A', 20)
const KB = keyOf(EM, 'B', 20)
const KO = keyOf(EO, '', 20)
const KA_WRONG_MAX = keyOf(ES, '', 25) // a version whose full marks do not match (used below on EM)
const tv1 = id(); const tv2 = id(); const tpl = id()
const geom = (pages) => JSON.stringify({ schema: 'classn-omr/test', note: 'generated for the score centre test, not a real layout', pages: Array.from({ length: pages }, (_, i) => ({ page: i + 1, questions: [] })) })
sql(`set session_replication_role = replica;
  insert into public.exam_sheet_templates (id, owner_id, name) values (:'tpl', :'t1', 'ศูนย์รวมคะแนน (ทดสอบ)');
  insert into public.exam_sheet_template_versions (id, template_id, version, spec, geometry, geometry_checksum, question_count, choice_count, choice_style)
    values (:'tv1', :'tpl', 1, '{}', :'g1', encode(sha256(convert_to(:'g1', 'utf8')), 'hex'), 20, 4, 'thai'), (:'tv2', :'tpl', 2, '{}', :'g2', encode(sha256(convert_to(:'g2', 'utf8')), 'hex'), 20, 4, 'thai');
  set session_replication_role = origin`, { tpl, tv1, tv2, g1: geom(1), g2: geom(2), t1: T1 })
const batchOf = (examId) => { const b = id(); sql(`insert into public.exam_scan_batches (id, exam_id, ink, source, profile, engine, created_by) values (:'b', :'e', 'pencil', 'scanner', '{}', 'test', :'t')`, { b, e: examId, t: T1 }); return b }
const BM = batchOf(EM)
const BO = batchOf(EO)
// one scan result, as the reader and the scan review would leave it
const scan = (examId, batch, o) => {
  const r = id()
  const confirmed = o.state === 'confirmed'
  sql(`set session_replication_role = replica;
    insert into public.exam_scan_results (id, batch_id, exam_id, source_name, status, raw, answers, review_state, reviewed_score, reviewed_at, reviewed_by,
        student_id, classroom_id, resolved_student_id, resolved_classroom_id, read_set_label, resolved_set_label, key_version_id, resolved_key_version_id,
        template_version_id, issues, open_count)
      values (:'r', :'b', :'e', 'ทดสอบรวมคะแนน.pdf', 'read', '{}', :'ans'::jsonb, :'st', ${o.score ?? 'null'}, ${confirmed ? 'now()' : 'null'}, ${confirmed ? `'${T1}'` : 'null'},
        ${o.student ? `'${o.student}'` : 'null'}, ${o.room ? `'${o.room}'` : 'null'}, ${o.student ? `'${o.student}'` : 'null'}, ${o.room ? `'${o.room}'` : 'null'},
        ${o.set ? `'${o.set}'` : 'null'}, '${o.set ?? ''}', ${o.key ? `'${o.key}'` : 'null'}, ${o.key ? `'${o.key}'` : 'null'},
        :'tv', :'iss'::text[], ${o.open ?? 0});
    set session_replication_role = origin`, {
    r, b: batch, e: examId, st: o.state, tv: o.tv ?? tv1, ans: JSON.stringify(o.answers ?? {}), iss: `{${(o.issues ?? []).join(',')}}`,
  })
  return r
}
const refused = async (label, promise, contains = '') => {
  const r = await promise
  check(Boolean(r.error) && (!contains || r.error.message.includes(contains)), `refused: ${label}`, r.error?.message ?? 'was accepted')
  return r
}
const center = async (c, examId) => c.rpc('exam_score_center', { p_exam_id: examId })
const rowsOf = async (examId) => {
  const r = await center(t1, examId)
  if (r.error) throw new Error(`center: ${r.error.message}`)
  return { c: r.data, by: Object.fromEntries(r.data.students.map((s) => [s.student_id, s])) }
}
const start = (c, examId) => c.rpc('start_exam_written_grading', { p_exam_id: examId, p_doc_version_id: null })
const writtenRev = (examId, s) => sql(`select coalesce((select revision::text from public.exam_written_scores where exam_id = :'e' and student_id = :'s'), '')`, { e: examId, s })
const mark = async (examId, sid, room, changes, attendance) => {
  const rev = writtenRev(examId, sid)
  const r = await t1.rpc('save_exam_written_scores', { p_exam_id: examId, p_rows: [{ student_id: sid, classroom_id: room, base_revision: rev ? Number(rev) : null, changes, ...(attendance ? { attendance } : {}) }] })
  if (r.error) throw new Error(`mark: ${r.error.message}`)
  return r
}
const review = (c, examId, items) => c.rpc('review_exam_scores', { p_exam_id: examId, p_items: items.map((s) => ({ student_id: s.student_id, fingerprint: s.fingerprint })) })
const reviewLog = (examId, sid) => JSON.parse(sql(`select coalesce(json_agg(json_build_object('action', action, 'before', total_before, 'after', total_after, 'actor', actor_id, 'sources', sources) order by id), '[]') from public.exam_score_review_log where exam_id = :'e' and student_id = :'s'`, { e: examId, s: sid }))

// ── seeding the mixed exam (EM: objective 20 + written 10 = 30, sets A and B, rooms A and B) ──
const [a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11, a12] = A
const [b1, b2, b3, b4] = B
await start(t1, EM)
const R1 = scan(EM, BM, { state: 'confirmed', score: 18, student: a1, room: f.roomA, set: 'A', key: KA })
await mark(EM, a1, f.roomA, { w1: '5', w2: '3' })
const R2 = scan(EM, BM, { state: 'confirmed', score: 17.25, student: a2, room: f.roomA, set: 'B', key: KB })
await mark(EM, a2, f.roomA, { w1: '4.5', w2: '1.25' })
scan(EM, BM, { state: 'confirmed', score: 12.5, student: a3, room: f.roomA, set: 'A', key: KA })
await mark(EM, a3, f.roomA, { w1: '0', w2: '0' })
scan(EM, BM, { state: 'confirmed', score: 15, student: a4, room: f.roomA, set: 'A', key: KA })
// a4: nothing written yet
scan(EM, BM, { state: 'pending', score: null, student: a5, room: f.roomA, set: 'A', key: KA, answers: { 1: 2, 3: -1 }, issues: ['answers'], open: 1 })
await mark(EM, a5, f.roomA, { w1: '5', w2: '4' })
scan(EM, BM, { state: 'pending', student: a6, room: f.roomA, set: 'A', key: KA, issues: ['duplicate'] })
scan(EM, BM, { state: 'pending', student: a6, room: f.roomA, set: 'A', key: KA, issues: ['duplicate'] })
scan(EM, BM, { state: 'set_aside', student: a6, room: f.roomA, set: 'A', key: KA })
await mark(EM, a6, f.roomA, { w1: '2', w2: '2' })
scan(EM, BM, { state: 'set_aside', student: a7, room: f.roomA, set: 'A', key: KA }) // only a rejected scan
await mark(EM, a8, f.roomA, { w1: '3' }) // no scan at all, written partly marked
scan(EM, BM, { state: 'confirmed', score: 16, student: a9, room: f.roomA, set: 'A', key: KB }) // key of set B on a set-A sheet
await mark(EM, a9, f.roomA, { w1: '1', w2: '1' })
scan(EM, BM, { state: 'confirmed', score: 16, student: a10, room: f.roomA, set: '', key: KA_WRONG_MAX })
await mark(EM, a10, f.roomA, { w1: '1', w2: '1' })
scan(EM, BM, { state: 'confirmed', score: 14, student: a11, room: f.roomB, set: 'A', key: KA }) // scanned under the wrong room
await mark(EM, a11, f.roomA, { w1: '1', w2: '1' })
scan(EM, BM, { state: 'confirmed', score: 19, student: a12, room: f.roomA, set: 'A', key: KA, issues: ['key_outdated'] })
await mark(EM, a12, f.roomA, { w1: '1', w2: '1' })
await mark(EM, b1, f.roomB, {}, 'absent')
await mark(EM, b2, f.roomB, {}, 'makeup')
scan(EM, BM, { state: 'pending', student: b3, room: f.roomB, set: 'A', key: KA, tv: tv2, issues: ['multipage'] })
await mark(EM, b3, f.roomB, { w1: '5', w2: '5' })
scan(EM, BM, { state: 'confirmed', score: 10, student: b4, room: f.roomB, set: 'A', key: KA })
await mark(EM, b4, f.roomB, {}, 'absent')
scan(EM, BM, { state: 'confirmed', score: 20, student: DUAL, room: f.roomA, set: 'A', key: KA })
scan(EM, BM, { state: 'pending', set: 'A' }) // QR unreadable: nobody yet
scan(EM, BM, { state: 'confirmed', score: 11, student: Z[0], room: f.roomZ, set: 'A', key: KA }) // a student of another room

// ── database and API ─────────────────────────────────────────────────
head('database: the 20 acceptance cases (mixed exam, objective 20 + written 10 = 30)')
{
  const { c, by } = await rowsOf(EM)
  check(c.students.length === 17 && num(c.max_score) === 30 && num(c.objective_max) === 20 && num(c.written_max) === 10, '17 students (12 + 4 + one in both rooms, listed once); maximum 30 = 20 + 10', `${c.students.length} ${c.max_score}`)
  // 1
  check(by[a1].status === 'READY_TO_REVIEW' && num(by[a1].objective) === 18 && num(by[a1].written) === 8 && num(by[a1].total) === 26, '1. objective 18 + written 8 = 26 / 30, ready to review', JSON.stringify(by[a1]).slice(0, 300))
  // 2
  check(by[a2].status === 'READY_TO_REVIEW' && by[a2].objective === 17.25 && by[a2].written === 5.75 && by[a2].total === 23, '2. decimals: 17.25 + (4.5 + 1.25) = 23 exactly (numeric)', JSON.stringify([by[a2].objective, by[a2].written, by[a2].total]))
  // 3
  check(by[a3].status === 'READY_TO_REVIEW' && by[a3].written_state === 'complete' && num(by[a3].written) === 0 && num(by[a3].total) === 12.5, '3. written 0 + 0 is a mark: complete, total 12.5', JSON.stringify([by[a3].written_state, by[a3].written, by[a3].total]))
  // 4
  check(by[a4].status === 'WAITING_FOR_WRITTEN' && by[a4].total === null && num(by[a4].preliminary) === 15 && by[a4].written === null, '4. written still blank: waiting for written, no total (blank is not 0); preliminary 15 for the teacher only', JSON.stringify([by[a4].status, by[a4].total, by[a4].preliminary]))
  check(by[a8].status === 'WAITING_FOR_SCAN' && by[a8].objective_state === 'missing' && by[a8].total === null && num(by[a8].preliminary) === 3, '   no scan at all, written partly marked: waiting for scan, no total, preliminary 3 (only the marked question)', JSON.stringify([by[a8].status, by[a8].preliminary]))
  // 5 + 6
  check(by[a5].status === 'SCAN_NEEDS_REVIEW' && by[a5].objective_state === 'pending' && by[a5].objective === null && by[a5].total === null && num(by[a5].preliminary) === 9, '5. scan not confirmed: its score is not used (only the written 9 shows, as preliminary)', JSON.stringify([by[a5].status, by[a5].objective, by[a5].preliminary]))
  check(by[a5].open_result_id && by[a5].open_batch_id === BM, '6. a sheet with a double mark stays in scan review (it cannot be confirmed by itself) and the row links to it', JSON.stringify([by[a5].open_result_id, by[a5].open_batch_id]))
  // 7
  check(by[a6].status === 'SCAN_NEEDS_REVIEW' && by[a6].scan_pending === 2 && by[a6].scan_set_aside === 1 && by[a6].total === null, '7. duplicate scans (2 waiting, 1 set aside): not added, the teacher must pick one first', JSON.stringify([by[a6].scan_pending, by[a6].scan_set_aside]))
  let dupErr = ''
  try { scan(EM, BM, { state: 'confirmed', score: 1, student: a1, room: f.roomA, set: 'A', key: KA }) } catch (e) { dupErr = String(e.stderr ?? e.message) }
  check(dupErr.includes('exam_scan_results_one_confirmed'), '7. a second CONFIRMED sheet for the same student is refused by the database (so it can never be counted twice)', dupErr.split('\n')[0])
  check(by[a7].status === 'WAITING_FOR_SCAN' && by[a7].objective_state === 'rejected', '   only a rejected (set-aside) scan: "rejected", waiting for scan, not counted', by[a7].objective_state)
  // 8
  check(by[a1].set_label === 'A' && by[a1].key_version === 1 && by[a2].set_label === 'B' && num(by[a2].total) === 23, '8. paper sets: set A marked with key A, set B with key B, both totalled', JSON.stringify([by[a1].set_label, by[a2].set_label]))
  check(by[a9].status === 'EXCEPTION' && by[a9].reasons.includes('set_mismatch') && by[a9].total === null, '8. a set-A sheet marked with the set-B key is an exception, never totalled', JSON.stringify(by[a9].reasons))
  check(by[a10].status === 'EXCEPTION' && by[a10].reasons.includes('key_mismatch'), '   a key version whose full marks (25) differ from the objective part (20) is an exception', JSON.stringify(by[a10].reasons))
  check(by[a12].status === 'EXCEPTION' && by[a12].reasons.includes('scan_issue') && by[a12].scan_issues.includes('key_outdated'), '   a confirmed sheet marked with an older key is an exception (key changed after confirming)', JSON.stringify(by[a12].reasons))
  // 9
  check(by[a1].classroom_id === f.roomA && by[b3].classroom_id === f.roomB && c.rooms.length === 2, '9. several rooms: each student carries their own room id', `${by[a1].classroom_id === f.roomA} ${by[b3].classroom_id === f.roomB}`)
  check(by[DUAL].status === 'EXCEPTION' && by[DUAL].reasons.includes('two_rooms') && by[DUAL].classroom_ids.length === 2 && c.students.filter((s) => s.student_id === DUAL).length === 1, '9. a student in both rooms is listed once and flagged (never counted twice)', JSON.stringify(by[DUAL].reasons))
  check(by[a11].status === 'EXCEPTION' && by[a11].reasons.includes('room_mismatch'), '9. a scan stored under another room than the student\'s is an exception (no cross-room total)', JSON.stringify(by[a11].reasons))
  check(!by[Z[0]] && c.outside_roster === 1 && c.unidentified === 1, '   a scan of a student of another room and a scan nobody is identified on are not in the table; they are counted apart (1 + 1)', `${c.outside_roster} ${c.unidentified}`)
  // 10 + 11
  check(by[b1].status === 'EXCEPTION' && JSON.stringify(by[b1].reasons) === '["absent"]' && by[b1].total === null && by[b1].preliminary === null, '10. absent: own status, no total, never 0', JSON.stringify([by[b1].reasons, by[b1].total]))
  check(by[b2].status === 'EXCEPTION' && JSON.stringify(by[b2].reasons) === '["makeup"]' && by[b2].total === null, '11. waiting for a make-up exam: own status, no total', JSON.stringify(by[b2].reasons))
  check(by[b4].reasons.includes('absent_but_scanned'), '    marked absent but a confirmed scan exists: flagged for the teacher', JSON.stringify(by[b4].reasons))
  // 12
  check(by[b3].status === 'EXCEPTION' && by[b3].reasons.includes('multipage') && by[b3].objective_state === 'unsupported' && by[b3].total === null, '12. multi-page objective sheet: blocked (exception, no total) even though written is complete', JSON.stringify([by[b3].status, by[b3].reasons]))
  check(sideEffects() === before, '18–20. nothing written to sgs_scores, assignment_submissions or notifications so far', `${before} → ${sideEffects()}`)
}

head('database: reviewing, editing after review, recomputing, no double counting (cases 13–15)')
{
  let { by } = await rowsOf(EM)
  let r = await review(t1, EM, [by[a1], by[a2], by[a3]])
  check(!r.error && r.data.reviewed === 3 && r.data.stale === 0, 'the teacher confirms three complete totals', JSON.stringify(r.error ?? r.data))
  ;({ by } = await rowsOf(EM))
  check(by[a1].status === 'REVIEWED' && num(by[a1].review_total) === 26 && by[a1].review_stale === false, 'a1 is "reviewed" at 26', JSON.stringify([by[a1].status, by[a1].review_total]))
  const rv = JSON.parse(sql(`select row_to_json(x) from (select objective, written, total, max_score, scan_result_id, key_version_id, written_revision, fingerprint from public.exam_score_reviews where exam_id = :'e' and student_id = :'s') x`, { e: EM, s: a1 }))
  check(num(rv.objective) === 18 && num(rv.written) === 8 && num(rv.total) === 26 && num(rv.max_score) === 30 && rv.scan_result_id === R1 && rv.key_version_id === KA && rv.written_revision === 1 && rv.fingerprint === by[a1].fingerprint,
    'the review keeps what it was based on: scan result, key version, written revision, both parts and the fingerprint', JSON.stringify(rv))
  // 15: the same review again
  r = await review(t1, EM, [by[a1]])
  check(!r.error && r.data.unchanged === 1 && r.data.reviewed === 0 && reviewLog(EM, a1).length === 1 && sql(`select count(*) from public.exam_score_reviews where exam_id = :'e' and student_id = :'s'`, { e: EM, s: a1 }) === '1',
    '15. confirming the same total again changes nothing: one review row, one history line', JSON.stringify(r.data))
  // not ready / stale / unknown
  r = await review(t1, EM, [by[a4], { student_id: a2, fingerprint: 'a'.repeat(32) }, { student_id: Z[0], fingerprint: 'b'.repeat(32) }])
  const st = Object.fromEntries((r.data?.rows ?? []).map((x) => [x.student_id, x.status]))
  check(!r.error && st[a4] === 'not_ready' && st[a2] === 'stale' && st[Z[0]] === 'not_found', 'refused per student: incomplete (not ready), a fingerprint that does not match (stale), a student not in the exam (not found)', JSON.stringify(st))
  check(sql(`select count(*) from public.exam_score_reviews where exam_id = :'e' and student_id in (:'a', :'z')`, { e: EM, a: a4, z: Z[0] }) === '0', '…and nothing was stored for them')
  // 13 + 14: edit the written score after the review
  await mark(EM, a1, f.roomA, { w2: '2' })
  ;({ by } = await rowsOf(EM))
  check(by[a1].status === 'READY_TO_REVIEW' && by[a1].review_stale === true && num(by[a1].total) === 25 && num(by[a1].review_total) === 26, '13–14. written 3 → 2 after the review: recomputed to 25, the old review (26) no longer counts, ready to review again', JSON.stringify([by[a1].status, by[a1].total, by[a1].review_total, by[a1].review_stale]))
  r = await review(t1, EM, [{ student_id: a1, fingerprint: rv.fingerprint }])
  check(!r.error && r.data.stale === 1, '    confirming with the fingerprint seen BEFORE the edit is refused as stale', JSON.stringify(r.data))
  r = await review(t1, EM, [by[a1]])
  const l = reviewLog(EM, a1)
  check(!r.error && r.data.reviewed === 1 && l.length === 2 && num(l[1].before) === 26 && num(l[1].after) === 25 && l[1].actor === T1, '    confirming again: history 26 → 25, by the teacher', JSON.stringify(l.map((x) => [x.before, x.after])))
  // 13: change the objective part after the review (reopen in scan review, then confirm a corrected score)
  const reo = await t1.rpc('reopen_exam_scan_result', { p_result_id: R2, p_reason: 'ตรวจทานใหม่ (ทดสอบ)' })
  ;({ by } = await rowsOf(EM))
  check(!reo.error && by[a2].status === 'SCAN_NEEDS_REVIEW' && by[a2].total === null && by[a2].review_stale === true, '13. the confirmed scan is reopened in scan review: no total any more, the review is stale', JSON.stringify(reo.error ?? [by[a2].status, by[a2].review_stale]))
  sql(`set session_replication_role = replica; update public.exam_scan_results set review_state = 'confirmed', reviewed_score = 18, reviewed_at = now(), reviewed_by = :'t', issues = '{}', resolved_student_id = :'s', resolved_classroom_id = :'r', resolved_set_label = 'B', resolved_key_version_id = :'k' where id = :'id'; set session_replication_role = origin`, { t: T1, s: a2, r: f.roomA, k: KB, id: R2 })
  ;({ by } = await rowsOf(EM))
  check(by[a2].status === 'READY_TO_REVIEW' && by[a2].total === 23.75 && by[a2].review_stale === true, '14. confirmed again at 18: total recomputed 18 + 5.75 = 23.75, to be confirmed again', JSON.stringify([by[a2].status, by[a2].total]))
  // two tabs at the same moment
  const [x, y] = await Promise.all([review(t1, EM, [by[a2]]), review(t1, EM, [by[a2]])])
  const outs = [x.data?.rows?.[0]?.status, y.data?.rows?.[0]?.status].sort().join(',')
  check(!x.error && !y.error && outs === 'reviewed,unchanged' && reviewLog(EM, a2).filter((e) => e.action === 'reviewed').length === 2, '15. two tabs confirming the same student at once: one is written, the other is "unchanged" (no double entry)', outs)
  // withdraw
  const w = await t1.rpc('withdraw_exam_score_reviews', { p_exam_id: EM, p_student_ids: [a3], p_reason: 'ตรวจอีกรอบ (ทดสอบ)' })
  ;({ by } = await rowsOf(EM))
  check(!w.error && w.data === 1 && by[a3].status === 'READY_TO_REVIEW' && by[a3].review_stale === false && reviewLog(EM, a3).map((e) => e.action).join() === 'reviewed,withdrawn', 'withdrawing a review: back to "ready to review", the review stays in the history', JSON.stringify(w.error ?? reviewLog(EM, a3).map((e) => e.action)))
  // exceptions can never be confirmed
  r = await review(t1, EM, [by[b1], by[b3], by[DUAL], by[a9]])
  check(!r.error && r.data.not_ready === 4 && r.data.reviewed === 0, 'absent, multi-page, two rooms and a set mismatch can never be confirmed', JSON.stringify(r.data))
}

head('database: other exam shapes')
{
  // objective only
  scan(EO, BO, { state: 'confirmed', score: 13.5, student: b1, room: f.roomB, set: '', key: KO })
  let { c, by } = await rowsOf(EO)
  check(c.written_max === null && by[b1].status === 'READY_TO_REVIEW' && num(by[b1].total) === 13.5 && by[b1].written_state === 'none' && by[b2].status === 'WAITING_FOR_SCAN', 'objective-only exam: a confirmed scan alone is the total (13.5); others wait for their scan', JSON.stringify([by[b1].status, by[b1].total, by[b2].status]))
  // written only
  await start(t1, EW)
  await mark(EW, b1, f.roomB, { w1: '4.75', w2: '5' })
  await mark(EW, b2, f.roomB, { w1: '4.75' })
  ;({ c, by } = await rowsOf(EW))
  check(c.objective_max === null && num(by[b1].total) === 9.75 && by[b1].objective_state === 'none' && by[b2].status === 'WRITTEN_INCOMPLETE' && by[b2].total === null, 'written-only exam: 4.75 + 5 = 9.75; one question marked = written incomplete, no total', JSON.stringify([by[b1].total, by[b2].status]))
  // written maximum changed after marking
  await t1.rpc('save_exam_session', { p_exam: { ...exam('อัตนัยล้วน (ศูนย์รวมคะแนน)', [W(2, 12, [6, 6])], { format: 'written', rooms: [f.roomB] }), id: EW } })
  ;({ by } = await rowsOf(EW))
  check(by[b1].status === 'EXCEPTION' && by[b1].reasons.includes('written_outdated') && by[b1].total === null, 'the exam\'s written maximum was changed after marking: an exception until it matches again', JSON.stringify(by[b1].reasons))
  await t1.rpc('save_exam_session', { p_exam: { ...exam('อัตนัยล้วน (ศูนย์รวมคะแนน)', [W(2, 10, [5, 5])], { format: 'written', rooms: [f.roomB] }), id: EW } })
  ;({ by } = await rowsOf(EW))
  check(by[b1].status === 'READY_TO_REVIEW' && num(by[b1].total) === 9.75, '…and back to normal when set back', by[b1].status)
  // two objective parts
  ;({ c, by } = await rowsOf(ES))
  check(c.sections_supported === false && c.students.every((s) => s.status === 'EXCEPTION' && s.reasons.includes('sections')), 'an exam with two objective parts cannot be totalled: every row is an exception', JSON.stringify(c.students[0]?.reasons))
  // archived
  await t1.rpc('set_exam_session_status', { p_exam_id: EA, p_status: 'archived' })
  const ea = await rowsOf(EA)
  await refused('confirming on an archived exam', review(t1, EA, ea.c.students.slice(0, 1).map((s) => ({ ...s, fingerprint: s.fingerprint }))), 'เก็บเข้าคลังแล้ว')
}

head('database: who can see and do what (cases 16–17)')
{
  await refused('16. another teacher opening the score centre', center(t2, EM), 'ไม่มีสิทธิ์')
  await refused('17. a student (linked to a1) opening the score centre', center(s1, EM))
  await refused('signed out opening the score centre', center(anon, EM))
  const { by } = await rowsOf(EM)
  await refused('16. another teacher confirming', review(t2, EM, [by[a4]]), 'ไม่มีสิทธิ์')
  await refused('17. a student confirming', review(s1, EM, [by[a4]]))
  await refused('another teacher withdrawing', t2.rpc('withdraw_exam_score_reviews', { p_exam_id: EM, p_student_ids: [a1], p_reason: null }), 'ไม่มีสิทธิ์')
  await refused('the teacher opening the score centre of the other teacher\'s own exam', t1.rpc('exam_score_center', { p_exam_id: EX }), 'ไม่มีสิทธิ์')
  await refused('another teacher logging an export', t2.rpc('log_exam_score_export', { p_exam_id: EM, p_rows: 1, p_scope: 'x' }), 'ไม่มีสิทธิ์')
  const reads = async (c) => {
    const out = []
    for (const t of ['exam_score_reviews', 'exam_score_review_log']) out.push((await c.from(t).select('*').eq('exam_id', EM)).data?.length ?? 0)
    return out.join('/')
  }
  check((await reads(t1)) !== '0/0', 'the owner reads the reviews and their history', await reads(t1))
  check((await reads(t2)) === '0/0', '16. another teacher reads nothing', await reads(t2))
  check((await reads(s1)) === '0/0', '17. a student reads nothing — not even their own reviewed total', await reads(s1))
  check((await reads(anon)) === '0/0', 'signed out reads nothing', await reads(anon))
  const rpcInternal = await t1.rpc('exam_score_rows', { p_exam_id: EM })
  check(Boolean(rpcInternal.error), 'the internal row function cannot be called from a teacher account (it has no ownership check)', rpcInternal.error?.message ?? 'callable')
  const direct = [
    t1.from('exam_score_reviews').insert({ exam_id: EM, student_id: a4, classroom_id: f.roomA, total: 30, max_score: 30, fingerprint: 'c'.repeat(32) }),
    t1.from('exam_score_reviews').update({ total: 30 }).eq('exam_id', EM).select('id'),
    t1.from('exam_score_reviews').delete().eq('exam_id', EM).select('id'),
    t1.from('exam_score_review_log').insert({ exam_id: EM, student_id: a4, action: 'reviewed' }),
    t1.from('exam_score_review_log').delete().eq('exam_id', EM).select('id'),
  ]
  let blocked = 0
  for (const p of direct) { const r = await p; if (r.error || (r.data ?? []).length === 0) blocked++ }
  check(blocked === direct.length && num(sql(`select total from public.exam_score_reviews where exam_id = :'e' and student_id = :'s'`, { e: EM, s: a1 })) === 25, 'a teacher cannot insert, change or delete reviews or their history directly', `${blocked}/${direct.length}`)
  const e1 = sqlFails(`update public.exam_score_review_log set total_after = 30 where exam_id = :'e'`, { e: EM })
  const e2 = sqlFails(`delete from public.exam_score_review_log where exam_id = :'e'`, { e: EM })
  const e3 = sqlFails(`truncate public.exam_score_review_log`)
  check(e1.includes('แก้ไขไม่ได้') && e2.includes('ลบไม่ได้') && e3.includes('ลบไม่ได้'), 'even the database owner cannot edit, delete or truncate the review history', [e1, e2, e3].map((x) => x.split('\n')[0]).join(' | '))
  check(sql(`select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name like 'exam_score_review%' and grantee = 'anon'`) === '0', 'signed-out users have no grant on the review tables')
  check(sql(`select count(*) from pg_policies where schemaname = 'public' and tablename like 'exam_score_review%' and cmd <> 'SELECT'`) === '0', 'only read policies (no student policy, no write policy)')
  check(sql(`select count(*) from pg_proc where proname in ('exam_score_rows', 'exam_score_center', 'review_exam_scores', 'withdraw_exam_score_reviews', 'log_exam_score_export') and (prosrc ilike '%sgs_scores%' or prosrc ilike '%assignment_submissions%' or prosrc ilike '%notifications%')`) === '0', 'no score-centre function mentions sgs_scores, assignment_submissions or notifications')
  const x = await t1.rpc('log_exam_score_export', { p_exam_id: EM, p_rows: 17, p_scope: 'all rooms' })
  check(!x.error && sql(`select count(*) from public.exam_score_review_log where exam_id = :'e' and action = 'exported' and actor_id = :'t'`, { e: EM, t: T1 }) === '1', 'an export of the scores is written to the history (who, how many rows)', x.error?.message)
  // the raw reading of every scan is untouched by all of the above
  check(sql(`select count(*) from public.exam_scan_results where exam_id = :'e' and raw <> '{}'::jsonb`, { e: EM }) === '0', 'the machine reading of the scans was never changed')
}

head('database: nothing reaches the gradebook, the submissions or notifications (cases 18–20)')
check(sideEffects() === before, '18–20. sgs_scores, assignment_submissions and notifications are unchanged', `${before} → ${sideEffects()}`)

// ── browser ──────────────────────────────────────────────────────────
if (process.env.DB_ONLY !== '1') {
  head('build: the app as teachers get it')
  const cache = join(root, 'node_modules/.cache/score-center-it')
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
  // waits for the page to settle first: a click before the app has started would submit nothing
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
    await page.evaluate(() => document.querySelectorAll('[role="status"] button[aria-label="ปิด"]').forEach((b) => b.click()))
    await sleep(150)
    await page.screenshot({ path: join(SHOTS, name), ...opts })
  }
  const rowText = (page, name) => tid(page, 'center-row').filter({ hasText: name })
  let browser
  try {
    for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
    browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true })
    const page = watch(await ctx.newPage(), 'teacher')
    await loginAt(page, '/login', 't1')
    await page.waitForURL(/teacher\/dashboard/, { timeout: 30000 })

    head('browser: menu and picking the exam')
    await page.goto(`${WEB}/teacher/exams`)
    const nav = page.getByRole('link', { name: /จัดการคะแนน/ }).first()
    await nav.waitFor({ timeout: 20000 })
    check(!(await nav.innerText()).includes('เร็ว ๆ นี้'), 'the Studio menu shows "จัดการคะแนน" as a working link', await nav.innerText())
    await nav.click()
    await tid(page, 'center-exam-picker').waitFor({ timeout: 20000 })
    const names = await tid(page, 'center-exam-option').allInnerTexts()
    check(names.some((n) => n.includes('ปรนัย 20 + อัตนัย 10')) && !names.some((n) => n.includes('ครูอีกคน')) && !names.some((n) => n.includes('เก็บเข้าคลัง')), 'the list holds this teacher\'s exams only (no archived exam, no other teacher\'s exam)', names.join(' | ').slice(0, 300))
    await shot(page, '01-desktop-exam-picker.png')
    await tid(page, 'center-exam-option').filter({ hasText: 'ปรนัย 20 + อัตนัย 10' }).click()
    await page.waitForURL(new RegExp(`/teacher/exams/${EM}/scores$`), { timeout: 20000 })
    await tid(page, 'center-table').waitFor({ timeout: 20000 })
    check(page.url().endsWith(`/teacher/exams/${EM}/scores`), 'the score centre has its own address: /teacher/exams/<exam>/scores', page.url())

    head('browser: the table')
    check(await tid(page, 'center-row').count() === 17, '17 rows (the student in two rooms appears once)', String(await tid(page, 'center-row').count()))
    check((await tid(page, 'center-private').innerText()).includes('นักเรียนมองไม่เห็น'), 'the page says the scores are private, not in the gradebook, not published')
    const a1row = rowText(page, '71001')
    check((await a1row.getByTestId('center-total').innerText()).replace(/\s+/g, ' ') === '25 / 30' && (await a1row.innerText()).includes('ยืนยันแล้ว'), 'a1: 18 + 7 = 25 / 30, confirmed', await a1row.innerText())
    const a4row = rowText(page, '71004')
    check((await a4row.getByTestId('center-preliminary').innerText()).includes('เบื้องต้น') && (await a4row.getByTestId('center-written').innerText()) === 'ยังไม่ตรวจ', 'a4: no total, "15 (เบื้องต้น)" shown apart, written "ยังไม่ตรวจ" (not 0)', await a4row.innerText())
    check((await rowText(page, '72001').innerText()).includes('ขาดสอบ') && (await rowText(page, '72001').getByTestId('center-no-total').count()) === 1, 'b1: "ขาดสอบ", no total')
    check((await rowText(page, '71003').getByTestId('center-written').innerText()) === '0', 'a3: written 0 is shown as 0 (a mark)')
    check(await tid(page, 'center-multipage').isVisible() && await tid(page, 'center-loose').isVisible(), 'warnings: a multi-page sheet is blocked; loose scans (unidentified / another room) are not counted')
    check((await tid(page, 'center-loose').innerText()).includes('1 ใบที่ยังไม่รู้ว่าเป็นของใคร') && (await tid(page, 'center-loose').innerText()).includes('1 ใบของนักเรียนที่ไม่อยู่ในห้อง'), 'the loose-scan warning gives both counts', await tid(page, 'center-loose').innerText())
    check(await sideways(page) === false, 'no sideways scrolling of the page at 1440 px')
    await shot(page, '02-desktop-center.png')

    head('browser: search, room, status and sort')
    await tid(page, 'center-room').selectOption(f.roomB)
    const roomB = await tid(page, 'center-row').allInnerTexts()
    check(roomB.length === 5 && roomB.every((t) => t.includes('ม.4/2') || t.includes('สองห้อง')), 'room ม.4/2: its 4 students and the one in both rooms', String(roomB.length))
    await tid(page, 'center-room').selectOption('all')
    await tid(page, 'count-EXCEPTION').click()
    const exc = await tid(page, 'center-row').count()
    check(exc === 9, 'the "ต้องแก้ไข" chip shows the 9 exceptions (absent, make-up, multi-page, two rooms, room, set, key, old key, absent but scanned)', String(exc))
    await tid(page, 'center-status').selectOption('all')
    await tid(page, 'center-search').fill('71002')
    check(await tid(page, 'center-row').count() === 1, 'search by student code')
    await tid(page, 'center-search').fill('')
    await tid(page, 'center-sort').selectOption('total_desc')
    const firstTotal = await tid(page, 'center-row').first().getByTestId('center-total').innerText()
    check(firstTotal.startsWith('25'), 'sort by total, highest first (complete totals only; students without a total go last)', firstTotal)
    await tid(page, 'center-sort').selectOption('number')

    head('browser: one student')
    await a4row.getByTestId('center-open').click()
    await tid(page, 'center-detail').waitFor({ timeout: 10000 })
    const detail = await tid(page, 'center-detail').innerText()
    check(detail.includes('ยังไม่ได้กรอกคะแนนข้อเขียน') && detail.includes('ยังไม่มีคะแนนรวม') && await tid(page, 'detail-written-link').isVisible() && await tid(page, 'detail-scan-link').isVisible(), 'the detail says why there is no total and links to scan review and to written marking', detail.slice(0, 300))
    check(await tid(page, 'detail-review-button').count() === 0, 'an incomplete student has no "confirm" button')
    await tid(page, 'detail-history').getByTestId('history-entry').first().waitFor({ timeout: 10000 }).catch(() => undefined)
    await page.keyboard.press('Escape')
    await rowText(page, '71001').getByTestId('center-open').click()
    await tid(page, 'detail-history').getByTestId('history-entry').first().waitFor({ timeout: 10000 })
    const hist = await tid(page, 'detail-history').innerText()
    check(hist.includes('ยืนยันคะแนนรวม 25 (เดิม 26)') && hist.includes('ข้อ 2: 3 → 2'), 'the history shows the review 26 → 25 and the written edit 3 → 2', hist.slice(0, 400))
    await shot(page, '03-desktop-detail.png')
    await page.keyboard.press('Escape')

    head('browser: confirming, and a change made meanwhile is refused')
    // a2 was confirmed in the database part: take it back so that a2 and a3 are both ready to confirm
    const wd = await t1.rpc('withdraw_exam_score_reviews', { p_exam_id: EM, p_student_ids: [a2], p_reason: 'ทดสอบยืนยันทั้งห้อง' })
    check(!wd.error && wd.data === 1, 'set-up: a2 is ready to confirm again', JSON.stringify(wd.error))
    await page.reload()
    await tid(page, 'center-table').waitFor({ timeout: 20000 })
    const before2 = sql(`select count(*) from public.exam_score_reviews where exam_id = :'e' and withdrawn_at is null`, { e: EM })
    // after the page loaded: a written mark of a3 changes elsewhere (another tab)
    await mark(EM, a3, f.roomA, { w1: '1' })
    await tid(page, 'center-review-all').click()
    await tid(page, 'center-review-dialog').waitFor({ timeout: 10000 })
    const dlg = await tid(page, 'center-review-dialog').innerText()
    check(dlg.includes('ไม่บันทึกลงสมุดคะแนน') && dlg.includes('ไม่เผยแพร่'), 'the confirm dialog says nothing goes to the gradebook and nothing is published')
    await shot(page, '04-desktop-confirm.png')
    await tid(page, 'center-review-confirm').click()
    await page.getByText(/คนมีข้อมูลเปลี่ยนระหว่างนี้/).first().waitFor({ timeout: 15000 })
    check(sql(`select count(*) from public.exam_score_reviews where exam_id = :'e' and student_id = :'s' and withdrawn_at is null`, { e: EM, s: a3 }) === '0', 'a3 changed after the page loaded: refused as changed, not confirmed')
    const after2 = sql(`select count(*) from public.exam_score_reviews where exam_id = :'e' and withdrawn_at is null`, { e: EM })
    check(Number(after2) === Number(before2) + 1 && sql(`select count(*) from public.exam_score_reviews where exam_id = :'e' and student_id = :'s' and withdrawn_at is null`, { e: EM, s: a2 }) === '1', 'the other ready student (a2) was confirmed', `${before2} → ${after2}`)
    await tid(page, 'center-table').waitFor()
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="center-row"]')].some((r) => r.textContent.includes('71003') && r.textContent.includes('13.5')), null, { timeout: 15000 })
    check((await rowText(page, '71003').innerText()).includes('พร้อมยืนยัน'), 'after reloading, a3 shows the new total 13.5 and is ready to confirm', await rowText(page, '71003').innerText())
    await shot(page, '05-desktop-after-confirm.png')

    head('browser: export')
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), tid(page, 'center-export').click()])
    const file = join(SHOTS, 'score-center-export.csv')
    await download.saveAs(file)
    const csv = readFileSync(file, 'utf8')
    const a4line = csv.split('\r\n').find((l) => l.includes('71004')) ?? ''
    check(csv.startsWith('\uFEFF') && csv.includes('ส่วนตัวของครู ยังไม่เผยแพร่') && a4line.includes('"15"') && csv.split('\r\n').length >= 20, 'CSV for Excel (UTF-8 with BOM), marked private, 17 students; a4\'s 15 only in the "preliminary" column', a4line)
    check(sql(`select count(*) from public.exam_score_review_log where exam_id = :'e' and action = 'exported'`, { e: EM }) === '2', 'the export is written to the history')

    head('browser: other widths')
    for (const [w, h, name] of [[1024, 768, '06-desktop-1024.png']]) {
      await page.setViewportSize({ width: w, height: h })
      await sleep(400)
      check(await sideways(page) === false, `no sideways scrolling of the page at ${w} px`)
      await shot(page, name)
    }
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
    const mp = watch(await m.newPage(), 'phone')
    await loginAt(mp, '/login', 't1')
    await mp.waitForURL(/teacher\//, { timeout: 30000 })
    await mp.goto(`${WEB}/teacher/exams/${EM}/scores`)
    await tid(mp, 'center-cards').waitFor({ timeout: 20000 })
    check(await tid(mp, 'center-row').count() === 17 && await sideways(mp) === false, 'phone (390 px): one card per student, no sideways scrolling')
    await shot(mp, '07-mobile-cards.png')
    await tid(mp, 'center-row').filter({ hasText: '71001' }).getByTestId('center-open').click()
    await tid(mp, 'center-detail').waitFor({ timeout: 10000 })
    await sleep(500)
    await shot(mp, '08-mobile-detail.png')
    await m.close()

    head('browser: other teacher and student kept out')
    {
      const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } })
      const p2 = watch(await c2.newPage(), 'other-teacher', /status of 400|status of 403|401|42501/)
      await loginAt(p2, '/login', 't2')
      await p2.waitForURL(/teacher\//, { timeout: 30000 })
      await p2.goto(`${WEB}/teacher/exams/${EM}/scores`)
      await sleep(3000)
      const html = await p2.content()
      check(html.includes('ไม่พบรายการสอบนี้ หรือคุณไม่มีสิทธิ์') && !html.includes('รวมคะแนนหนึ่ง') && await tid(p2, 'center-row').count() === 0, '16. another teacher opening the address sees "not found or no permission" and no student name')
      await c2.close()
      const c3 = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })
      const p3 = watch(await c3.newPage(), 'student')
      await loginAt(p3, '/student/login', 's1')
      await p3.goto(`${WEB}/teacher/exams/${EM}/scores`)
      await sleep(2500)
      const html3 = await p3.content()
      check(!/\/login/.test(p3.url()) && !new URL(p3.url()).pathname.startsWith('/teacher') && await tid(p3, 'center-row').count() === 0 && !html3.includes('ทดลอง2 รวมคะแนนหนึ่ง') && !html3.includes('รวมคะแนนสอง'), '17. a signed-in student who types the address is sent away and sees no other student', p3.url())
      await p3.goto(`${WEB}/student/grades`)
      await sleep(2500)
      check(!(await p3.content()).includes('ปรนัย 20 + อัตนัย 10'), '17. the student\'s grade page shows nothing of this exam')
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
