#!/usr/bin/env node
// Smart Exam Studio — Phase 11.7 (written score entry). DEV ONLY, invented data only.
//
//   bash scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/exam-written-scores-it.mjs [screenshot-dir]     (DB_ONLY=1 skips the browser)
//
// The teacher marks written answers on paper and types the marks into a table. Database and API,
// with real sign-ins: marks are stored only through save_exam_written_scores, which checks the
// owner, the room, every mark (no negatives, at most 2 decimals, not over the question's maximum),
// works out the total itself, refuses to overwrite a row another tab changed, and writes a history
// line with every value before and after. Blank means "not marked yet"; 0 is a mark. Nobody but the
// exam's owner reads the marks; nothing reaches the gradebook (sgs_scores), assignment_submissions or
// a notification. A multi-page objective sheet can never be confirmed or added up.
// Browser (the built app): entry, keyboard, paste from Excel, autosave, refresh, offline, two tabs.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/exam-written-scores-shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54986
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

// ── fixtures (invented) ──────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const mkUser = async (email, meta) => (await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })).data.user.id
const email = (k) => `wscore.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ กรอกคะแนน' })
const T2 = await mkUser(email('t2'), { display_name: 'ครูทดสอบ อีกคน' })
const U1 = await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนทดสอบกรอกคะแนน' })
const f = { roomA: id(), roomB: id(), roomX: id(), roomZ: id(), sub: id(), t2sub: id() }
const A = Array.from({ length: 6 }, id)
const B = Array.from({ length: 4 }, id)
const X = [id()]
const Z = [id()]
const student = (s, i, room, code, last) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '${code}${String(i + 1).padStart(3, '0')}', ${i + 1}, 'ทดลอง${i + 1}', '${last}'); insert into public.classroom_students (classroom_id, student_id) values (:'${room}', '${s}');`
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'roomA', :'t1', 'ม.5/1 ทดสอบกรอกคะแนน', 'ม.5', '1', '2569', '2'), (:'roomB', :'t1', 'ม.5/2 ทดสอบกรอกคะแนน', 'ม.5', '2', '2569', '2'),
    (:'roomZ', :'t1', 'ม.5/9 ห้องที่ไม่ได้สอบ', 'ม.5', '9', '2569', '2'), (:'roomX', :'t2', 'ม.6/8 ทดสอบกรอกคะแนน', 'ม.6', '8', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'sub', :'t1', 'ภาษาไทยห้องทดสอบกรอกคะแนน', 'ท32102', '2569', '2'), (:'t2sub', :'t2', 'วิชาของครูอีกคน', 'ท33102', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'sub', :'roomA'), (:'sub', :'roomB'), (:'sub', :'roomZ'), (:'t2sub', :'roomX');
  ${A.map((s, i) => student(s, i, 'roomA', '81', 'กรอกคะแนนหนึ่ง')).join('\n')}
  ${B.map((s, i) => student(s, i, 'roomB', '82', 'กรอกคะแนนสอง')).join('\n')}
  ${student(Z[0], 0, 'roomZ', '89', 'ห้องอื่น')}
  ${student(X[0], 0, 'roomX', '88', 'ของครูอีกคน')}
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
  subject_id: o.subject ?? f.sub, title, exam_type: 'midterm', format: o.format ?? 'written', academic_year: '2569', semester: '2', exam_date: '2026-12-22',
  max_score: sections.reduce((n, s) => n + s.max_score, 0), set_labels: [], note: '', sections,
  classrooms: (o.rooms ?? [f.roomA, f.roomB]).map((r) => ({ classroom_id: r, sgs_column_id: null })),
})
const mkExam = async (c, body) => { const r = await c.rpc('save_exam_session', { p_exam: body }); if (r.error) throw new Error(`exam: ${r.error.message}`); return r.data }
const W = (n, max, scores) => ({ kind: 'written', question_count: n, max_score: max, ...(scores ? { question_scores: scores } : {}) })
const EW = await mkExam(t1, exam('อัตนัย 3 ข้อ (ทดสอบกรอกคะแนน)', [W(3, 10, [3, 3, 4])]))
const EQ = await mkExam(t1, exam('อัตนัยแบ่งเท่ากัน (ทดสอบกรอกคะแนน)', [W(3, 10)], { rooms: [f.roomB] }))
const EM = await mkExam(t1, exam('ปรนัยและอัตนัย (ทดสอบกรอกคะแนน)', [{ kind: 'objective', question_count: 20, max_score: 10, choice_count: 4, choice_style: 'thai' }, W(2, 10)], { format: 'mixed', rooms: [f.roomB] }))
const ED = await mkExam(t1, exam('อัตนัยจากเอกสาร (ทดสอบกรอกคะแนน)', [W(2, 10)], { rooms: [f.roomB] }))
const EA = await mkExam(t1, exam('อัตนัยที่เก็บเข้าคลัง (ทดสอบกรอกคะแนน)', [W(2, 10)], { rooms: [f.roomB] }))
const EO = await mkExam(t1, exam('ปรนัยล้วน (ทดสอบกรอกคะแนน)', [{ kind: 'objective', question_count: 20, max_score: 10, choice_count: 4, choice_style: 'thai' }], { format: 'objective', rooms: [f.roomB] }))
const EX = await mkExam(t2, exam('อัตนัยของครูอีกคน', [W(2, 10)], { subject: f.t2sub, rooms: [f.roomX] }))
const UI = await mkExam(t1, exam('สอบกลางภาค อัตนัย 4 ข้อ (หน้าจอกรอกคะแนน)', [W(4, 20, [5, 5, 4.5, 5.5])]))

// a written document (0049) with sub-questions, as the designer would publish it
const docOf = (owner, examId, name, map) => {
  const d = id(); const v = id()
  sql(`set session_replication_role = replica;
    insert into public.exam_written_docs (id, owner_id, exam_id, name, doc_kind, draft, draft_checksum) values (:'d', :'o', :'e', :'n', 'exam', '{}', 'x');
    insert into public.exam_written_doc_versions (id, doc_id, version, content, checksum, question_map, layout_map, page_count) values (:'v', :'d', 1, '{}', 'x', :'m'::jsonb, '[]'::jsonb, 1);
    set session_replication_role = origin`, { d, v, o: owner, e: examId, n: name, m: JSON.stringify(map) })
  return { doc: d, version: v }
}
const MAP = [
  { qid: 'qa', number: 1, maxScore: 4, subs: [{ id: 's1', label: '1.1', maxScore: 1.5 }, { id: 's2', label: '1.2', maxScore: 2.5 }] },
  { qid: 'qb', number: 2, maxScore: 6, subs: [] },
]
const DOC = docOf(T1, ED, 'ข้อเขียนเรื่องสั้น (ทดสอบ)', MAP)
const DOC3 = docOf(T1, ED, 'ข้อเขียนสามข้อ (ทดสอบ)', [...MAP, { qid: 'qc', number: 3, maxScore: 1, subs: [] }])
const DOCX = docOf(T2, EX, 'ของครูอีกคน', MAP)

const refused = async (label, promise, contains = '') => {
  const r = await promise
  check(Boolean(r.error) && (!contains || r.error.message.includes(contains)), `refused: ${label}`, r.error?.message ?? 'was accepted')
  return r
}
const start = (c, examId, version = null) => c.rpc('start_exam_written_grading', { p_exam_id: examId, p_doc_version_id: version })
const saveRows = (c, examId, rows) => c.rpc('save_exam_written_scores', { p_exam_id: examId, p_rows: rows })
const rowOf = (examId, s) => JSON.parse(sql(`select coalesce((select row_to_json(x) from (select scores, attendance, total, graded_count as graded, item_count as items, state, revision, classroom_id as room, updated_by from public.exam_written_scores where exam_id = :'e' and student_id = :'s') x), 'null')`, { e: examId, s }))
const logOf = (examId, s) => JSON.parse(sql(`select coalesce(json_agg(row_to_json(l)::jsonb - 'id' order by l.id), '[]') from (select id, action, changes, attendance_before, attendance_after, total_before, total_after, revision, actor_id from public.exam_written_score_log where exam_id = :'e' and (:'s' = '' or student_id::text = :'s')) l`, { e: examId, s: s ?? '' }))
const num = (v) => (v === null || v === undefined ? null : Number(v))
const one = async (c, examId, sid, room, changes, o = {}) => {
  const cur = rowOf(examId, sid)
  return saveRows(c, examId, [{ student_id: sid, classroom_id: room, base_revision: o.base !== undefined ? o.base : cur?.revision ?? null, changes, ...(o.attendance ? { attendance: o.attendance } : {}) }])
}

// ── database and API ─────────────────────────────────────────────────
head('database: the score table of an exam')
{
  const r = await start(t1, EW)
  const g = JSON.parse(sql(`select row_to_json(x) from (select source, items, total_max from public.exam_written_gradings where exam_id = :'e') x`, { e: EW }))
  check(!r.error && g.source === 'config' && g.items.map((i) => `${i.key}:${num(i.max)}`).join() === 'w1:3,w2:3,w3:4' && num(g.total_max) === 10, 'from the exam configuration: one column per question with the marks set per question (3, 3, 4 = 10)', JSON.stringify(r.error ?? g))
  const again = await start(t1, EW)
  check(!again.error && logOf(EW).filter((l) => l.action === 'grading_started').length === 1, 'starting again with nothing changed does nothing (one history line)', again.error?.message)
  await start(t1, EQ)
  const q = JSON.parse(sql(`select items from public.exam_written_gradings where exam_id = :'e'`, { e: EQ }))
  check(q.map((i) => num(i.max)).join() === '3.33,3.33,3.34', 'an equal share of 10 over 3 questions is 3.33 + 3.33 + 3.34 — the columns add up to exactly 10', q.map((i) => i.max).join())
  const d = await start(t1, ED, DOC.version)
  const dg = JSON.parse(sql(`select row_to_json(x) from (select source, doc_version_id as v, items from public.exam_written_gradings where exam_id = :'e') x`, { e: ED }))
  check(!d.error && dg.source === 'designer' && dg.v === DOC.version && dg.items.map((i) => `${i.label}:${num(i.max)}:${i.qid}`).join() === '1.1:1.5:qa,1.2:2.5:qa,2:6:qb', 'from a Written Exam Designer document: columns for sub-questions 1.1 and 1.2, and question 2, linked by question ID', JSON.stringify(d.error ?? dg.items))
  await refused('a document with 3 questions for an exam of 2', start(t1, ED, DOC3.version), 'มีข้อเขียน 3 ข้อ')
  await refused('another teacher\'s document', start(t1, ED, DOCX.version), 'ไม่พบเอกสาร')
  await refused('an exam with no written part', start(t1, EO), 'ไม่มีส่วนอัตนัย')
  await refused('another teacher\'s exam', start(t2, EW), 'ไม่มีสิทธิ์')
  await refused('signed out', start(anon, EW))
  await refused('a student', start(s1, EW))
  await start(t1, EM); await start(t1, EA)
  check(sql(`select count(*) from public.exam_audit_log where exam_id = :'e' and action = 'written_grading_started'`, { e: ED }) === '1', 'starting a score table is written to the exam\'s audit log')
}

head('database: marks (acceptance cases)')
const [a1, a2, a3, a4, a5, a6] = A
{
  let r = await one(t1, EW, a1, f.roomA, { w1: '3', w2: '3', w3: '4' })
  check(!r.error && r.data.rows[0].status === 'saved' && num(rowOf(EW, a1).total) === 10 && rowOf(EW, a1).state === 'complete', 'full marks 3 + 3 + 4 = 10, state "complete"', r.error?.message)
  r = await one(t1, EW, a2, f.roomA, { w1: '0', w2: '0', w3: '0' })
  check(!r.error && num(rowOf(EW, a2).total) === 0 && rowOf(EW, a2).state === 'complete', 'zero on every question is a mark: total 0, state "complete" (not "not graded")', r.error?.message)
  r = await one(t1, EW, a3, f.roomA, { w1: '0.25', w2: '0.75', w3: '1.25' })
  const r3 = rowOf(EW, a3)
  check(!r.error && r3.total === 2.25 && r3.scores.w1 === 0.25 && r3.scores.w2 === 0.75 && r3.scores.w3 === 1.25, '0.25 + 0.75 + 1.25 = 2.25 exactly (numeric, not floating point)', JSON.stringify(r.error ?? r3))
  r = await one(t1, EW, a4, f.roomA, { w1: 0.1, w2: 0.2 })
  check(!r.error && rowOf(EW, a4).total === 0.3 && rowOf(EW, a4).state === 'partial' && rowOf(EW, a4).graded === 2, '0.1 + 0.2 = 0.3 exactly; two of three questions marked → "partial"', JSON.stringify(rowOf(EW, a4)))
  r = await one(t1, EW, a5, f.roomA, { w1: '2.5' })
  check(!r.error && rowOf(EW, a5).state === 'partial' && !('w2' in rowOf(EW, a5).scores), 'marking only question 1: the others stay blank (not 0)')
  const unchanged = rowOf(EW, a6)
  check(unchanged === null, 'a student nobody marked has no row: "not graded"')
  const refuse = async (label, changes, msg, sid = a6) => {
    const rev = rowOf(EW, sid)?.revision ?? null
    await refused(label, one(t1, EW, sid, f.roomA, changes), msg)
    check((rowOf(EW, sid)?.revision ?? null) === rev, `…and nothing was stored (${label})`)
  }
  await refuse('3.5 on a question worth 3', { w1: '3.5' }, 'เกินคะแนนเต็ม (3 คะแนน)')
  await refuse('a negative mark', { w1: '-1' }, 'ติดลบไม่ได้')
  await refuse('a negative number sent as a number', { w1: -0.5 }, 'ติดลบไม่ได้')
  await refuse('three decimals', { w1: '1.255' }, 'ทศนิยมไม่เกิน 2 ตำแหน่ง')
  await refuse('text', { w1: 'abc' }, 'ทศนิยมไม่เกิน 2 ตำแหน่ง')
  await refuse('an empty string', { w1: '' }, 'ไม่ใช่ตัวเลข')
  await refuse('a column that is not in the table', { w9: '1' }, 'ไม่พบข้อนี้')
  const msg = (await one(t1, EW, a6, f.roomA, { w2: '4' })).error?.message ?? ''
  check(msg.includes('ทดลอง6') && msg.includes('ข้อ 2'), 'the message names the student and the question', msg)

  // blank = take the mark away
  r = await one(t1, EW, a5, f.roomA, { w1: null })
  check(!r.error && rowOf(EW, a5).state === 'not_graded' && rowOf(EW, a5).total === null && Object.keys(rowOf(EW, a5).scores).length === 0, 'clearing a cell removes the mark: back to "not graded", total empty (not 0)', JSON.stringify(rowOf(EW, a5)))
  // edit
  const rev = rowOf(EW, a3).revision
  r = await one(t1, EW, a3, f.roomA, { w3: '2' })
  check(!r.error && rowOf(EW, a3).total === 3 && rowOf(EW, a3).revision === rev + 1, 'editing a mark: 2.25 → 3, the revision goes up by one')
  r = await one(t1, EW, a3, f.roomA, { w3: '2.00' })
  check(!r.error && r.data.rows[0].status === 'unchanged' && rowOf(EW, a3).revision === rev + 1, 'sending the same mark again ("2.00" = 2) changes nothing and writes no history', JSON.stringify(r.data ?? r.error))
  // absent / make-up
  await refused('marking absent while marks are there', one(t1, EW, a4, f.roomA, {}, { attendance: 'absent' }), 'ล้างคะแนน')
  r = await one(t1, EW, a4, f.roomA, { w1: null, w2: null }, { attendance: 'absent' })
  check(!r.error && rowOf(EW, a4).state === 'absent' && rowOf(EW, a4).total === null, 'absent: marks cleared in the same save, state "absent", total empty — never an automatic 0', JSON.stringify(r.error ?? rowOf(EW, a4)))
  r = await one(t1, EW, a6, f.roomA, {}, { attendance: 'makeup' })
  check(!r.error && rowOf(EW, a6).state === 'makeup' && rowOf(EW, a6).total === null, 'make-up exam pending: state "makeup", no total', r.error?.message)
  await refused('a mark for a student marked absent', one(t1, EW, a4, f.roomA, { w1: '1' }), 'ล้างคะแนน')
  r = await one(t1, EW, a6, f.roomA, { w1: '1' }, { attendance: 'present' })
  check(!r.error && rowOf(EW, a6).state === 'partial', 'back from the make-up exam: "present" again and marked')
  // several rows in one save; one bad row stops the whole save
  r = await saveRows(t1, EW, [
    { student_id: a5, classroom_id: f.roomA, base_revision: rowOf(EW, a5).revision, changes: { w1: '1' } },
    { student_id: a6, classroom_id: f.roomA, base_revision: rowOf(EW, a6).revision, changes: { w2: '9' } },
  ])
  check(Boolean(r.error) && rowOf(EW, a5).state === 'not_graded', 'a save of several rows with one bad mark stores nothing (all or nothing)', r.error?.message ?? 'accepted')
  r = await saveRows(t1, EW, [
    { student_id: a5, classroom_id: f.roomA, base_revision: rowOf(EW, a5).revision, changes: { w1: '1' } },
    { student_id: a5, classroom_id: f.roomA, base_revision: rowOf(EW, a5).revision, changes: { w1: '2' } },
  ])
  check(Boolean(r.error) && r.error.message.includes('ซ้ำ'), 'the same student twice in one save is refused', r.error?.message)
  // decimals: the equal-share exam allows 3.34 only on the last question
  await refused('3.34 on a question worth 3.33', one(t1, EQ, B[0], f.roomB, { w1: '3.34' }), 'เกินคะแนนเต็ม (3.33 คะแนน)')
  r = await one(t1, EQ, B[0], f.roomB, { w1: '3.33', w2: '3.33', w3: '3.34' })
  check(!r.error && rowOf(EQ, B[0]).total === 10, '3.33 + 3.33 + 3.34 = 10 exactly, never over the written maximum', JSON.stringify(r.error ?? rowOf(EQ, B[0])))
}

head('database: two tabs (no silent overwrite)')
{
  const base = rowOf(EW, a2).revision
  let r = await one(t1, EW, a2, f.roomA, { w1: '1' }, { base })
  check(!r.error && r.data.saved === 1, 'tab 1 saves with the revision it loaded')
  r = await one(t1, EW, a2, f.roomA, { w1: '2' }, { base })
  const c = r.data?.rows?.[0]
  check(!r.error && r.data.conflicts === 1 && c.status === 'conflict' && num(c.scores.w1) === 1 && num(rowOf(EW, a2).scores.w1) === 1, 'tab 2 saves with the OLD revision: answered "conflict" with the current marks, and nothing is overwritten', JSON.stringify(r.data ?? r.error))
  r = await one(t1, EW, B[1], f.roomB, { w1: '1' }, { base: 4 })
  check(!r.error && r.data.rows[0].status === 'conflict', 'a revision for a row that does not exist yet is a conflict too')
  r = await one(t1, EW, a2, f.roomA, { w1: '2' }, { base: c.revision })
  check(!r.error && r.data.saved === 1 && num(rowOf(EW, a2).scores.w1) === 2, 'after looking at the current marks, tab 2 saves with the new revision')
}

head('database: who can do what')
{
  await refused('another teacher saving marks', saveRows(t2, EW, [{ student_id: a1, classroom_id: f.roomA, base_revision: rowOf(EW, a1).revision, changes: { w1: '0' } }]), 'ไม่มีสิทธิ์')
  await refused('a student saving marks', saveRows(s1, EW, [{ student_id: a1, classroom_id: f.roomA, base_revision: null, changes: { w1: '0' } }]))
  await refused('signed out saving marks', saveRows(anon, EW, [{ student_id: a1, classroom_id: f.roomA, base_revision: null, changes: { w1: '0' } }]))
  await refused('a student of a room that does not sit this exam', one(t1, EW, Z[0], f.roomZ, { w1: '1' }), 'ไม่ได้อยู่ในห้องเรียน')
  await refused('a student with the wrong room', one(t1, EW, a5, f.roomB, { w1: '1' }), 'ไม่ได้อยู่ในห้องเรียน')
  await refused('another teacher\'s student', one(t1, EW, X[0], f.roomX, { w1: '1' }), 'ไม่ได้อยู่ในห้องเรียน')
  await refused('a student id that does not exist', one(t1, EW, id(), f.roomA, { w1: '1' }), 'ไม่ได้อยู่ในห้องเรียน')
  await refused('saving without starting the score table', one(t2, EX, X[0], f.roomX, { w1: '1' }), 'ยังไม่ได้สร้างตารางคะแนน')
  const reads = async (c) => {
    const out = []
    for (const t of ['exam_written_gradings', 'exam_written_scores', 'exam_written_score_log']) out.push((await c.from(t).select('*').eq('exam_id', EW)).data?.length ?? 0)
    return out.join('/')
  }
  check((await reads(t1)) !== '0/0/0', 'the owner reads the table, the marks and the history', await reads(t1))
  check((await reads(t2)) === '0/0/0', 'another teacher reads nothing', await reads(t2))
  check((await reads(s1)) === '0/0/0', 'a student (linked to a marked row) reads nothing — not even their own marks', await reads(s1))
  check((await reads(anon)) === '0/0/0', 'signed out reads nothing', await reads(anon))
  const sum = async (c) => c.rpc('exam_score_summary', { p_exam_id: EW })
  check(!(await sum(t1)).error, 'the owner reads the score summary')
  await refused('another teacher reading the score summary', sum(t2), 'ไม่มีสิทธิ์')
  await refused('a student reading the score summary', sum(s1))
  await refused('signed out reading the score summary', sum(anon))
  // no direct writes
  const direct = [
    ['insert a mark directly', t1.from('exam_written_scores').insert({ exam_id: EW, student_id: B[2], classroom_id: f.roomB, scores: { w1: 3 }, total: 3, state: 'partial', item_count: 3, graded_count: 1 })],
    ['update a mark directly', t1.from('exam_written_scores').update({ total: 99 }).eq('exam_id', EW).select('id')],
    ['delete marks directly', t1.from('exam_written_scores').delete().eq('exam_id', EW).select('id')],
    ['change the score table directly', t1.from('exam_written_gradings').update({ total_max: 99 }).eq('exam_id', EW).select('id')],
    ['write a history line directly', t1.from('exam_written_score_log').insert({ exam_id: EW, student_id: a1, action: 'scores', changes: [] })],
    ['delete history directly', t1.from('exam_written_score_log').delete().eq('exam_id', EW).select('id')],
  ]
  let blocked = 0
  for (const [, p] of direct) { const r = await p; if (r.error || (r.data ?? []).length === 0) blocked++ }
  check(blocked === direct.length && num(rowOf(EW, a1).total) === 10, 'a teacher cannot insert, update or delete marks, the score table or the history directly — only through the checked functions', `${blocked}/${direct.length}`)
  for (const fn of ['exam_written_tally', 'exam_written_items_from_config']) {
    const r = await t1.rpc(fn, fn === 'exam_written_tally' ? { p_items: [], p_scores: {}, p_attendance: 'present' } : { p_exam_id: EW })
    check(Boolean(r.error), `an internal helper (${fn}) cannot be called from a teacher account`, r.error?.message ?? 'callable')
  }
  // the student portal reads nothing new
  check(sql(`select count(*) from information_schema.role_table_grants where table_schema = 'public' and table_name like 'exam_written_score%' and grantee = 'anon'`) === '0', 'signed-out users have no grant on the score tables')
}

head('database: history of every change (before and after)')
{
  const l = logOf(EW, a3)
  const first = l.find((x) => x.action === 'scores')
  const edit = l.find((x) => x.changes.some((c) => c.key === 'w3' && num(c.before) === 1.25))
  check(first && first.changes.length === 3 && first.changes.every((c) => c.before === null) && num(first.total_after) === 2.25 && first.actor_id === T1, 'the first save: three lines from blank to 0.25 / 0.75 / 1.25, total – → 2.25, by the teacher', JSON.stringify(first))
  check(edit && num(edit.changes[0].after) === 2 && num(edit.total_before) === 2.25 && num(edit.total_after) === 3, 'the edit: question 3 1.25 → 2, total 2.25 → 3', JSON.stringify(edit))
  const ab = logOf(EW, a4).find((x) => x.attendance_after === 'absent')
  check(ab && ab.attendance_before === 'present' && ab.changes.length === 2 && ab.changes.every((c) => c.after === null), 'marking absent: the two cleared marks and present → absent are recorded', JSON.stringify(ab))
  check(logOf(EW, a3).length === 2, 'the unchanged save ("2.00") wrote no history line', String(logOf(EW, a3).length))
  const e1 = sqlFails(`update public.exam_written_score_log set changes = '[]' where exam_id = :'e'`, { e: EW })
  const e2 = sqlFails(`delete from public.exam_written_score_log where exam_id = :'e'`, { e: EW })
  const e3 = sqlFails(`truncate public.exam_written_score_log`)
  check(e1.includes('แก้ไขไม่ได้') && e2.includes('ลบไม่ได้') && e3.includes('ลบไม่ได้'), 'even the database owner cannot edit, delete or truncate the history', [e1, e2, e3].map((x) => x.split('\n')[0]).join(' | '))
}

head('database: the score table cannot change under existing marks')
{
  // change the exam's written maximum: the table becomes read-only until it matches again
  const body = exam('อัตนัย 3 ข้อ (ทดสอบกรอกคะแนน)', [W(3, 12, [4, 4, 4])])
  const r = await t1.rpc('save_exam_session', { p_exam: { ...body, id: EW } })
  if (r.error) console.log('   (note) save_exam_session:', r.error.message)
  await refused('a mark after the written maximum was changed', one(t1, EW, a6, f.roomA, { w2: '1' }), 'คะแนนเต็มอัตนัยของรายการสอบถูกเปลี่ยน')
  await refused('rebuilding the table while marks exist', start(t1, EW), 'มีคะแนนที่กรอกไว้แล้ว')
  await t1.rpc('save_exam_session', { p_exam: { ...exam('อัตนัย 3 ข้อ (ทดสอบกรอกคะแนน)', [W(3, 10, [3, 3, 4])]), id: EW } })
  const ok = await one(t1, EW, a6, f.roomA, { w2: '1' })
  check(!ok.error, 'set back to 10: marks can be entered again', ok.error?.message)
  // rebuild while nothing is marked
  const rb = await start(t1, ED, null)
  check(!rb.error && sql(`select source from public.exam_written_gradings where exam_id = :'e'`, { e: ED }) === 'config' && logOf(ED).some((x) => x.action === 'grading_rebuilt'), 'with no marks yet the teacher can switch the columns (document → configuration), and it is recorded', rb.error?.message)
  // archived
  await t1.rpc('set_exam_session_status', { p_exam_id: EA, p_status: 'archived' })
  await refused('a mark on an archived exam', one(t1, EA, B[0], f.roomB, { w1: '1' }), 'เก็บเข้าคลังแล้ว')
}

head('database: score summary for Phase 11.8 (confirmed scans only; multi-page sheets blocked)')
{
  // objective results are seeded directly (generated, not scanned): one confirmed, one pending, one set aside, and duplicates
  const tvSingle = id(); const tvMulti = id(); const tpl = id(); const batch = id()
  const geom = (pages) => JSON.stringify({ schema: 'classn-omr/test', note: 'generated for the score summary test, not a real layout', pages: Array.from({ length: pages }, (_, i) => ({ page: i + 1, questions: [] })) })
  sql(`set session_replication_role = replica;
    insert into public.exam_sheet_templates (id, owner_id, name) values (:'tpl', :'t1', 'สรุปคะแนน (ทดสอบ)');
    insert into public.exam_sheet_template_versions (id, template_id, version, spec, geometry, geometry_checksum, question_count, choice_count, choice_style)
      values (:'tv1', :'tpl', 1, '{}', :'g1', encode(sha256(convert_to(:'g1', 'utf8')), 'hex'), 20, 4, 'thai'), (:'tv2', :'tpl', 2, '{}', :'g2', encode(sha256(convert_to(:'g2', 'utf8')), 'hex'), 20, 4, 'thai');
    insert into public.exam_scan_batches (id, exam_id, ink, source, profile, engine) values (:'b', :'e', 'pencil', 'scanner', '{}', 'test');
    set session_replication_role = origin`, { tpl, tv1: tvSingle, tv2: tvMulti, g1: geom(1), g2: geom(2), b: batch, e: EM, t1: T1 })
  const scan = (studentId, state, score, tv = tvSingle) => {
    const r = id()
    sql(`set session_replication_role = replica;
      insert into public.exam_scan_results (id, batch_id, exam_id, source_name, status, raw, review_state, reviewed_score, reviewed_at, resolved_student_id, template_version_id, issues)
        values (:'r', :'b', :'e', 'ทดสอบ.pdf', 'read', '{}', :'st', ${score === null ? 'null' : score}, ${state === 'confirmed' ? 'now()' : 'null'}, :'s', :'tv', '{}');
      set session_replication_role = origin`, { r, b: batch, e: EM, st: state, s: studentId, tv })
    return r
  }
  const [b1, b2, b3, b4] = B
  scan(b1, 'confirmed', 8.5)
  scan(b1, 'set_aside', 2)              // a set-aside re-scan is never counted
  scan(b2, 'pending', 9)                // not confirmed yet
  scan(b3, 'confirmed', 7)
  let dupErr = ''
  try { scan(b3, 'confirmed', 6) } catch (e) { dupErr = String(e.stderr ?? e.message) }
  check(dupErr.includes('exam_scan_results_one_confirmed'), 'a second confirmed sheet for the same student is refused by the database (one confirmed result per student and page)', dupErr.split('\n')[0])
  const multi = scan(b4, 'pending', null, tvMulti)
  await one(t1, EM, b1, f.roomB, { w1: '4', w2: '3.5' })
  await one(t1, EM, b2, f.roomB, { w1: '5', w2: '5' })
  await one(t1, EM, b3, f.roomB, { w1: '1', w2: '1' })
  await one(t1, EM, b4, f.roomB, {}, { attendance: 'absent' })
  const s = (await t1.rpc('exam_score_summary', { p_exam_id: EM })).data
  const by = Object.fromEntries((s?.students ?? []).map((x) => [x.student_id, x]))
  check(num(by[b1]?.objective) === 8.5 && by[b1]?.objective_state === 'confirmed' && num(by[b1]?.written) === 7.5 && num(by[b1]?.total) === 16 && by[b1]?.state === 'complete', 'confirmed objective 8.5 + written 7.5 = 16 (the set-aside scan is ignored)', JSON.stringify(by[b1]))
  check(by[b2]?.objective_state === 'pending' && by[b2]?.objective === null && by[b2]?.total === null && by[b2]?.state === 'pending', 'an objective scan that is not confirmed yet is not used: no total', JSON.stringify(by[b2]))
  check(by[b3]?.objective_state === 'confirmed' && num(by[b3]?.objective) === 7 && num(by[b3]?.total) === 9, 'the student whose duplicate was refused is counted once: 7 + 2 = 9', JSON.stringify(by[b3]))
  check(by[b4]?.state === 'absent' && by[b4]?.total === null, 'absent in the written part: state "absent", no total — not 0', JSON.stringify(by[b4]))
  check(num(s?.objective_max) === 10 && num(s?.written_max) === 10 && s?.multipage === true, 'maximums 10 + 10; the summary says a multi-page sheet is involved', JSON.stringify({ o: s?.objective_max, w: s?.written_max, m: s?.multipage }))
  check(by[b4]?.objective_state === 'unsupported', 'a multi-page objective sheet is "unsupported", never added up', JSON.stringify(by[b4]))
  // the guard trigger: flagged, and refused when confirmed
  sql(`update public.exam_scan_results set issues = issues where id = :'r'`, { r: multi })
  const flagged = sql(`select array_to_string(issues, ',') from public.exam_scan_results where id = :'r'`, { r: multi })
  check(flagged.split(',').includes('multipage'), 'a result on a 2-page answer sheet is flagged "multipage" for review', flagged)
  const err = sqlFails(`update public.exam_scan_results set review_state = 'confirmed', reviewed_score = 5, reviewed_at = now(), issues = '{}' where id = :'r'`, { r: multi })
  check(err.includes('หลายหน้า') && sql(`select review_state from public.exam_scan_results where id = :'r'`, { r: multi }) === 'pending', 'confirming a multi-page result is refused by the database itself, whatever the caller', err.split('\n')[0])
  const conf = await t1.rpc('confirm_exam_scan_batch', { p_batch_id: batch })
  check(sql(`select review_state from public.exam_scan_results where id = :'r'`, { r: multi }) === 'pending', 'confirming the whole batch skips it (it still has an open issue)', JSON.stringify(conf.error ?? conf.data).slice(0, 160))
}

head('database: nothing reaches the gradebook, the submissions or notifications')
check(sideEffects() === before, 'sgs_scores, assignment_submissions and notifications are unchanged', `${before} → ${sideEffects()}`)

// ── browser ──────────────────────────────────────────────────────────
if (process.env.DB_ONLY !== '1') {
  head('build: the app as teachers get it')
  const cache = join(root, 'node_modules/.cache/written-scores-it')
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
    page.on('dialog', (d) => { void d.accept().catch(() => undefined) })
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
  const row = (page, sid) => page.locator(`[data-testid="score-row"][data-student="${sid}"]`)
  const cellOf = (page, sid, c) => row(page, sid).getByTestId('score-cell').nth(c)
  const saved = (page) => page.waitForFunction(() => document.querySelector('[data-testid="save-status"]')?.getAttribute('data-state') === 'saved', null, { timeout: 20000 })
  const waitDb = async (sid, test, label, ms = 20000) => { const end = Date.now() + ms; for (;;) { const r = rowOf(UI, sid); if (test(r)) return r; if (Date.now() > end) throw new Error(`timed out: ${label} — ${JSON.stringify(r)}`); await sleep(300) } }
  let browser
  try {
    for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
    browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, permissions: ['clipboard-read', 'clipboard-write'] })
    // this tab is taken offline on purpose once; the browser then logs ERR_INTERNET_DISCONNECTED itself
    const page = watch(await ctx.newPage(), 'teacher', /net::ERR_INTERNET_DISCONNECTED/)
    await loginAt(page, '/login', 't1')
    await page.waitForURL(/teacher\/dashboard/, { timeout: 30000 })

    head('browser: menu, picking the exam, creating the table')
    await page.goto(`${WEB}/teacher/exams`)
    const nav = page.getByRole('link', { name: /ตรวจข้อเขียน/ }).first()
    await nav.waitFor({ timeout: 20000 })
    check(await nav.isVisible() && !(await nav.innerText()).includes('เร็ว ๆ นี้'), 'the Studio menu shows "ตรวจข้อเขียน" as a working link', await nav.innerText())
    await nav.click()
    await tid(page, 'written-exam-picker').waitFor({ timeout: 20000 })
    const names = await tid(page, 'written-exam-option').allInnerTexts()
    check(names.some((n) => n.includes('หน้าจอกรอกคะแนน')) && !names.some((n) => n.includes('ปรนัยล้วน')) && !names.some((n) => n.includes('เก็บเข้าคลัง')) && !names.some((n) => n.includes('ครูอีกคน')), 'the list holds only this teacher\'s exams with a written part (no objective-only, archived or other teacher\'s exam)', names.join(' | ').slice(0, 300))
    await shot(page, '01-desktop-exam-picker.png')
    await tid(page, 'written-exam-option').filter({ hasText: 'หน้าจอกรอกคะแนน' }).click()
    await tid(page, 'grading-setup').waitFor({ timeout: 20000 })
    check((await tid(page, 'source-config').innerText()).includes('5, 5, 4.5, 5.5'), 'the setup card shows the questions from the exam configuration (5, 5, 4.5, 5.5)', await tid(page, 'source-config').innerText())
    await shot(page, '02-desktop-setup.png')
    await tid(page, 'grading-start').click()
    await tid(page, 'score-table').waitFor({ timeout: 20000 })
    const heads = await tid(page, 'item-head').allInnerTexts()
    check(heads.map((h) => h.replace(/\s+/g, ' ')).join('|') === 'ข้อ 1 เต็ม 5|ข้อ 2 เต็ม 5|ข้อ 3 เต็ม 4.5|ข้อ 4 เต็ม 5.5', 'one column per question, the maximum in each header', heads.join('|'))
    check(await tid(page, 'score-row').count() === 10 && (await tid(page, 'written-private').innerText()).includes('นักเรียนมองไม่เห็น'), '10 students from both rooms; the page says the marks are private and not in the gradebook')

    head('browser: typing marks (keyboard, totals, invalid cells)')
    const [u1, u2, u3, u4, u5] = A
    await cellOf(page, u1, 0).click()
    await page.keyboard.type('5'); await page.keyboard.press('Tab')
    await page.keyboard.type('4.25'); await page.keyboard.press('Tab')
    await page.keyboard.type('0'); await page.keyboard.press('Tab')
    await page.keyboard.type('1.25')
    check((await row(page, u1).getByTestId('row-total').innerText()) === '10.5', 'Tab moves along the row; the total 5 + 4.25 + 0 + 1.25 = 10.5 appears at once', await row(page, u1).getByTestId('row-total').innerText())
    await page.keyboard.press('Enter')
    check(await page.evaluate(() => document.activeElement?.getAttribute('data-row')) === '1' && await page.evaluate(() => document.activeElement?.getAttribute('data-col')) === '3', 'Enter goes to the next student, same question')
    await page.keyboard.press('ArrowUp')
    check(await page.evaluate(() => document.activeElement?.getAttribute('data-row')) === '0', 'arrow up goes back one student')
    await page.keyboard.press('Shift+Tab')
    check(await page.evaluate(() => document.activeElement?.getAttribute('data-col')) === '2', 'Shift+Tab goes back one question')
    await saved(page)
    const r1 = await waitDb(u1, (r) => r && r.state === 'complete', 'autosave')
    check(num(r1.total) === 10.5 && num(r1.scores.w2) === 4.25, 'autosave stored the marks; the server total is 10.5', JSON.stringify(r1))
    check((await row(page, u1).getByTestId('row-save').innerText()).includes('บันทึกแล้ว'), 'the row says "บันทึกแล้ว"')

    await cellOf(page, u2, 0).fill('6')
    await cellOf(page, u2, 1).fill('-1')
    await cellOf(page, u2, 2).fill('1.255')
    await sleep(1800)
    const invalid = await row(page, u2).locator('[aria-invalid="true"]').count()
    check(invalid === 3 && rowOf(UI, u2) === null, 'over the maximum (6 of 5), negative and three decimals are highlighted, and that row is NOT saved', `${invalid} invalid, row ${JSON.stringify(rowOf(UI, u2))}`)
    check((await tid(page, 'save-status').getAttribute('data-state')) === 'dirty' && (await tid(page, 'save-status').innerText()).includes('กรอกผิด 3 ช่อง'), 'the status line counts the wrong cells', await tid(page, 'save-status').innerText())
    await shot(page, '03-desktop-invalid.png')
    await cellOf(page, u2, 0).fill('5'); await cellOf(page, u2, 1).fill('0.75'); await cellOf(page, u2, 2).fill('')
    await saved(page)
    const r2 = await waitDb(u2, (r) => r && r.state === 'partial', 'partial')
    check(num(r2.total) === 5.75 && r2.graded === 2 && !('w3' in r2.scores), 'fixed: 5 + 0.75 saved, the blank question stays "not marked" (not 0) → "ตรวจบางข้อ"', JSON.stringify(r2))

    head('browser: absent and make-up')
    await row(page, u3).getByTestId('attendance').selectOption('absent')
    await saved(page)
    await waitDb(u3, (r) => r && r.state === 'absent', 'absent')
    check(await cellOf(page, u3, 0).isDisabled() && (await row(page, u3).getByTestId('row-total').innerText()) === '–', 'absent: the cells are locked and the total is "–", not 0')
    await row(page, u4).getByTestId('attendance').selectOption('makeup')
    await saved(page)
    await waitDb(u4, (r) => r && r.state === 'makeup', 'makeup')
    check(true, 'make-up exam pending is stored as "รอสอบเพิ่ม"')

    head('browser: paste from Excel (preview, then apply)')
    const roomB = B
    const tsv = `82001\tทดลอง1 กรอกคะแนนสอง\t5\t5\t4.5\t5.5\n82002\tทดลอง2 กรอกคะแนนสอง\t4\t\t3\t2\n82003\tทดลอง3 กรอกคะแนนสอง\t7\t1\t1\t1\n82999\tไม่มีในห้อง\t1\t1\t1\t1\n`
    await tid(page, 'paste-open').click()
    await tid(page, 'paste-text').fill(tsv)
    await tid(page, 'paste-preview').waitFor({ timeout: 10000 })
    const summary = await tid(page, 'paste-summary').innerText()
    check(await tid(page, 'paste-apply').isDisabled() && (await tid(page, 'paste-errors').innerText()).includes('82999'), 'a code that is not in this exam and a mark over the maximum (7 of 5) are listed, and "apply" is disabled', summary.replace(/\s+/g, ' '))
    await shot(page, '04-desktop-paste-preview-errors.png')
    await tid(page, 'paste-text').fill(tsv.split('\n').slice(0, 2).join('\n') + '\n')
    await sleep(300)
    check(!(await tid(page, 'paste-apply').isDisabled()) && rowOf(UI, roomB[0]) === null, 'two good rows: apply is enabled; nothing is stored yet (preview only)', (await tid(page, 'paste-summary').innerText()).replace(/\s+/g, ' '))
    await shot(page, '05-desktop-paste-preview.png')
    await tid(page, 'paste-apply').click()
    await saved(page)
    const p1 = await waitDb(roomB[0], (r) => r && r.state === 'complete', 'paste row 1')
    const p2 = await waitDb(roomB[1], (r) => r && r.state === 'partial', 'paste row 2')
    check(num(p1.total) === 20 && num(p2.total) === 9 && !('w2' in p2.scores), 'pasted by student code: 5 + 5 + 4.5 + 5.5 = 20; the blank pasted cell stays blank (4 + 3 + 2 = 9)', JSON.stringify({ p1, p2 }))
    // a block pasted straight into a cell opens the same preview
    await cellOf(page, u5, 0).click()
    await page.evaluate(() => {
      const el = document.activeElement
      const dt = new DataTransfer(); dt.setData('text/plain', '1\t2\n3\t4')
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    })
    await tid(page, 'paste-preview').waitFor({ timeout: 10000 })
    check((await tid(page, 'paste-row').count()) >= 2, 'pasting a block into a cell opens the preview from that cell')
    await page.keyboard.press('Escape')

    head('browser: refresh keeps the marks; unsaved marks come back from this browser')
    await page.reload()
    await tid(page, 'score-table').waitFor({ timeout: 20000 })
    check((await cellOf(page, u1, 1).inputValue()) === '4.25' && (await row(page, u1).getByTestId('row-total').innerText()) === '10.5' && (await cellOf(page, u2, 2).inputValue()) === '', 'after a refresh the saved marks are there, and the blank cell is still blank')
    // offline: marks stay in the browser, then save when back
    await ctx.setOffline(true)
    await cellOf(page, u5, 0).fill('3.5')
    await page.waitForFunction(() => document.querySelector('[data-testid="save-status"]')?.getAttribute('data-state') === 'offline', null, { timeout: 20000 })
    check(rowOf(UI, u5) === null && (await tid(page, 'save-status').innerText()).includes('เก็บไว้ในเครื่องนี้'), 'connection lost: the page says the mark is kept in this browser and will be saved later')
    await shot(page, '06-desktop-offline.png')
    await ctx.setOffline(false)
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await saved(page)
    check(num((await waitDb(u5, (r) => r && r.state === 'partial', 'after offline')).scores.w1) === 3.5, 'back online: the mark is saved by itself')
    // closed before the autosave: the mark is offered back
    await page.route('**/rpc/save_exam_written_scores', (r) => r.abort())
    await cellOf(page, u5, 1).fill('2.5')
    await sleep(400)
    await page.unroute('**/rpc/save_exam_written_scores')
    await page.reload()
    await tid(page, 'restore-banner').waitFor({ timeout: 20000 })
    await shot(page, '07-desktop-restore.png')
    await tid(page, 'restore-apply').click()
    await saved(page)
    check(num((await waitDb(u5, (r) => r && 'w2' in r.scores, 'restored')).scores.w2) === 2.5, 'a mark typed but not saved before the page closed is offered back from this browser, then saved')

    head('browser: two tabs')
    const page2 = watch(await ctx.newPage(), 'teacher tab 2')
    await page2.goto(page.url())
    await tid(page2, 'score-table').waitFor({ timeout: 20000 })
    await cellOf(page, u2, 2).fill('4')
    await saved(page)
    await waitDb(u2, (r) => r && num(r.scores.w3) === 4, 'tab 1')
    await cellOf(page2, u2, 2).fill('1')
    await tid(page2, 'conflict-banner').waitFor({ timeout: 20000 })
    check(num(rowOf(UI, u2).scores.w3) === 4 && (await tid(page2, 'conflict-row').innerText()).includes('3=4'), 'tab 2 (opened earlier) types another mark: it is NOT saved over tab 1, and the teacher sees the current mark', (await tid(page2, 'conflict-row').innerText()).replace(/\s+/g, ' '))
    await shot(page2, '08-desktop-two-tabs.png')
    await tid(page2, 'conflict-mine').click()
    await saved(page2)
    check(num((await waitDb(u2, (r) => r && num(r.scores.w3) === 1, 'keep mine')).scores.w3) === 1, '"use mine" saves tab 2\'s mark on top of the current revision')
    await page2.close()

    head('browser: filters and history')
    await page.reload()
    await tid(page, 'score-table').waitFor({ timeout: 20000 })
    await tid(page, 'filter-room').selectOption({ label: 'ม.5/2 ทดสอบกรอกคะแนน' })
    check(await tid(page, 'score-row').count() === 4, 'room filter: 4 students of ม.5/2')
    await tid(page, 'filter-room').selectOption('all')
    await tid(page, 'filter-search').fill('81003')
    check(await tid(page, 'score-row').count() === 1, 'search by student code')
    await tid(page, 'filter-search').fill('')
    await tid(page, 'filter-open').click()
    const open = await tid(page, 'score-row').count()
    check(open === 7, '"not fully marked": 7 students (3 partial, 3 not marked, 1 make-up; complete and absent are left out)', String(open))
    await tid(page, 'filter-open').click()
    await shot(page, '09-desktop-table.png', { fullPage: true })
    await row(page, u1).getByTestId('row-history').click()
    await tid(page, 'history-entry').first().waitFor({ timeout: 15000 })
    const hist = await tid(page, 'history-entry').allInnerTexts()
    check(hist.length >= 1 && hist.join(' ').includes('4.25') && hist.join(' ').includes('ครูทดสอบ กรอกคะแนน'), 'history: every change with the value before → after and who made it', hist.join(' | ').replace(/\s+/g, ' ').slice(0, 300))
    await shot(page, '10-desktop-history.png')
    await page.keyboard.press('Escape')

    head('browser: phone and other widths')
    const signedIn = await ctx.storageState()
    {
      const c = await browser.newContext({ storageState: signedIn, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
      const p = watch(await c.newPage(), 'phone')
      await p.goto(`${WEB}/teacher/exams/written?exam=${UI}`)
      await tid(p, 'score-cards').waitFor({ timeout: 20000 })
      check(!(await sideways(p)), 'phone 390 px: cards, no sideways scrolling')
      await cellOf(p, A[5], 0).fill('2')
      await saved(p)
      check(num((await waitDb(A[5], (r) => r && num(r.scores.w1) === 2, 'phone')).scores.w1) === 2, 'a mark typed on the phone is saved')
      await shot(p, '11-mobile-cards.png')
      await shot(p, '12-mobile-full.png', { fullPage: true })
      await c.close()
    }
    const widths = []
    for (const w of [360, 390, 768, 1024, 1440, 1920]) {
      const c = await browser.newContext({ storageState: signedIn, viewport: { width: w, height: w < 800 ? 800 : 900 }, isMobile: w < 768, hasTouch: w < 768 })
      const p = watch(await c.newPage(), `w${w}`)
      await p.goto(`${WEB}/teacher/exams/written?exam=${UI}`)
      await p.locator('[data-testid="score-cards"], [data-testid="score-table"]').first().waitFor({ timeout: 20000 })
      const over = await sideways(p)
      const clipped = await p.evaluate(() => [...document.querySelectorAll('[data-testid="score-row"] *')].filter((e) => e.children.length === 0 && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow === 'visible' && !e.closest('[data-testid="score-table-wrap"]')).length)
      widths.push(`${w}:${over ? 'SIDEWAYS' : 'ok'}${clipped ? `/${clipped} clipped` : ''}`)
      if (w === 1024) await shot(p, '13-desktop-1024.png')
      await c.close()
    }
    check(widths.every((x) => x.endsWith('ok')), 'six widths (360, 390, 768, 1024, 1440, 1920): no sideways page scroll and no Thai text spilling out', widths.join(' '))

    head('browser: archived exam is read-only; other people see nothing')
    await page.goto(`${WEB}/teacher/exams/written?exam=${EA}`)
    await tid(page, 'scores-readonly').waitFor({ timeout: 20000 })
    check(await tid(page, 'paste-open').count() === 0 && await tid(page, 'save-now').count() === 0, 'an archived exam opened by link: read-only, no paste and no save')
    {
      const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } })
      const p2 = watch(await c2.newPage(), 'other teacher')
      await loginAt(p2, '/login', 't2')
      await p2.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
      await p2.goto(`${WEB}/teacher/exams/written?exam=${UI}`)
      await tid(p2, 'written-exam-missing').waitFor({ timeout: 20000 })
      check(!(await p2.content()).includes('ทดลอง1 กรอกคะแนน'), 'another teacher who types the address sees "not found" — no student, no mark')
      await c2.close()
      const c3 = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })
      const p3 = watch(await c3.newPage(), 'student')
      await loginAt(p3, '/student/login', 's1')
      await p3.waitForURL(/student\//, { timeout: 30000 })
      await p3.goto(`${WEB}/teacher/exams/written?exam=${UI}`)
      await sleep(2500)
      check(!new URL(p3.url()).pathname.startsWith('/teacher') && await tid(p3, 'score-row').count() === 0, 'a student who types the address is sent away from the teacher area', p3.url())
      await p3.goto(`${WEB}/student/grades`)
      await sleep(2500)
      check(!(await p3.content()).includes('หน้าจอกรอกคะแนน'), 'the student\'s grade page shows nothing of this exam')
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
