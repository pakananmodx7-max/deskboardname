#!/usr/bin/env node
// Smart Exam Studio — Phase 11.11 (วิเคราะห์ผลสอบ). DEV ONLY, invented data only.
//
//   bash scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/exam-analytics-it.mjs [screenshot-dir]     (DB_ONLY=1 skips the browser)
//
// The analysis reads only what the exam's owner can already read (score centre 0054, confirmed scan
// details 0052, key versions 0050, written marks 0053, live published snapshots 0056). This suite:
//  * seeds a mixed exam (objective 10 questions, sets A and B + written 2 questions, two rooms), with
//    absent, make-up, waiting-for-scan and incomplete students; the scan details are produced by the
//    real marking function (exam_scan_refresh), including a corrected double mark and a voided question;
//  * checks permissions on every source (other teacher, student, signed out) and that nothing is written
//    except the export history entry;
//  * opens the built app and compares every number on the page with values this script computes on its
//    own from the seeded data (mean, S.D., median, min, max, bands, pass, rooms, P, D, KR-20, alpha),
//    switches to the published basis, exports the report, and checks phone width and the other users.
//
// Scan results are written straight into the database (generated, not scanned): this suite tests the
// analysis, not how sheets are read.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/exam-analytics-shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54980
const WEB = `http://127.0.0.1:${PORT}`
const root = new URL('../../', import.meta.url).pathname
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

// ── independent statistics (plain formulas, not the app's module) ─────────────────────────────
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length
const sdSample = (xs) => { const m = mean(xs); return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)) }
const pvar = (xs) => { const m = mean(xs); return xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length }
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const h = Math.floor(s.length / 2); return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2 }
const f2 = (x) => x.toFixed(2)

// ── fixtures (invented) ──────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const mkUser = async (email, meta) => (await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })).data.user.id
const email = (k) => `analytics.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ วิเคราะห์ผล' })
const T2 = await mkUser(email('t2'), { display_name: 'ครูทดสอบ อีกคน' })
const U1 = await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนทดสอบวิเคราะห์' })
const f = { roomA: id(), roomB: id(), roomX: id(), sub: id(), t2sub: id() }
const N = 28 // 24 complete + absent + make-up + waiting for scan + written incomplete
const S = Array.from({ length: N }, id)
const roomOf = (i) => (i < 14 ? 'roomA' : 'roomB')
const X = id()
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'roomA', :'t1', 'ม.5/1 ทดสอบวิเคราะห์', 'ม.5', '1', '2569', '2'), (:'roomB', :'t1', 'ม.5/2 ทดสอบวิเคราะห์', 'ม.5', '2', '2569', '2'),
    (:'roomX', :'t2', 'ม.6/8 ทดสอบวิเคราะห์', 'ม.6', '8', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'sub', :'t1', 'คณิตศาสตร์ทดสอบวิเคราะห์', 'ค32102', '2569', '2'), (:'t2sub', :'t2', 'วิชาของครูอีกคน', 'ค33102', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'sub', :'roomA'), (:'sub', :'roomB'), (:'t2sub', :'roomX');
  ${S.map((s, i) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '81${String(i + 1).padStart(3, '0')}', ${(i % 14) + 1}, 'ทดลอง${i + 1}', 'วิเคราะห์ผล'); insert into public.classroom_students (classroom_id, student_id) values (:'${roomOf(i)}', '${s}');`).join('\n')}
  insert into public.students (id, student_code, number, first_name, last_name) values ('${X}', '89001', 1, 'ทดลอง', 'ของครูอีกคน');
  insert into public.classroom_students (classroom_id, student_id) values (:'roomX', '${X}');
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
  const asked = await s1.from('student_account_link_requests').insert({ student_id: S[0], requested_by: U1 }).select('id').single()
  if (asked.error) throw new Error(`link: ${asked.error.message}`)
  const ok = await t1.rpc('approve_student_link_request', { p_request_id: asked.data.id })
  if (ok.error) throw new Error(`approve: ${ok.error.message}`)
}
const anon = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
const sideEffects = () => sql(`select (select count(*) from public.sgs_scores) || '/' || (select count(*) from public.assignment_submissions) || '/' || (select count(*) from public.notifications)`)
const before = sideEffects()

const mkExam = async (c, body) => { const r = await c.rpc('save_exam_session', { p_exam: body }); if (r.error) throw new Error(`exam: ${r.error.message}`); return r.data }
const exam = (title, sections, o = {}) => ({
  subject_id: o.subject ?? f.sub, title, exam_type: 'midterm', format: o.format ?? 'mixed', academic_year: '2569', semester: '2', exam_date: '2026-12-24',
  max_score: sections.reduce((n, s) => n + s.max_score, 0), set_labels: o.sets ?? [], note: '', sections,
  classrooms: (o.rooms ?? [f.roomA, f.roomB]).map((r) => ({ classroom_id: r, sgs_column_id: null })),
})
const O10 = { kind: 'objective', question_count: 10, max_score: 10, choice_count: 4, choice_style: 'thai' }
const W2 = { kind: 'written', question_count: 2, max_score: 10, question_scores: [5, 5] }
const EM = await mkExam(t1, exam('สอบกลางภาค วิเคราะห์ผล (ปรนัย 10 + อัตนัย 10)', [O10, W2], { sets: ['A', 'B'] }))
const ESM = await mkExam(t1, exam('แบบทดสอบย่อย กลุ่มเล็ก (วิเคราะห์ผล)', [O10], { format: 'objective', rooms: [f.roomB] }))
const EE = await mkExam(t1, exam('ยังไม่มีคะแนน (วิเคราะห์ผล)', [W2], { format: 'written', rooms: [f.roomB] }))
const EX = await mkExam(t2, exam('ของครูอีกคน (วิเคราะห์ผล)', [O10], { format: 'objective', subject: f.t2sub, rooms: [f.roomX] }))

// keys: set A = 1 2 3 4 1 2 3 4 1 2 · set B = the same questions in another order
const KEY = { A: [1, 2, 3, 4, 1, 2, 3, 4, 1, 2], B: [4, 3, 2, 1, 4, 3, 2, 1, 4, 3], '': [1, 2, 3, 4, 1, 2, 3, 4, 1, 2] }
const keyOf = (examId, set) => {
  const k = id(); const v = id()
  sql(`set session_replication_role = replica;
    insert into public.exam_answer_keys (id, exam_id, set_label, draft, active_version_id) values (:'k', :'e', :'s', '{}', :'v');
    insert into public.exam_answer_key_versions (id, key_id, exam_id, set_label, version, question_count, choice_count, choice_style, section_max_score, score_mode, checksum, blank_rule)
      values (:'v', :'k', :'e', :'s', 1, 10, 4, 'thai', 10, 'equal', repeat('b', 64), 'zero');
    ${KEY[set].map((c, j) => `insert into public.exam_answer_key_items (version_id, exam_id, question_index, correct_choice, max_score, rule) values (:'v', :'e', ${j + 1}, ${c}, 1, 'single');`).join('\n')}
    set session_replication_role = origin`, { k, v, e: examId, s: set })
  return v
}
const KA = keyOf(EM, 'A')
const KB = keyOf(EM, 'B')
const KS = keyOf(ESM, '')
const tv = id(); const tpl = id()
const geom = JSON.stringify({ schema: 'classn-omr/test', note: 'generated for the analytics test, not a real layout', pages: [{ page: 1, questions: [] }] })
sql(`set session_replication_role = replica;
  insert into public.exam_sheet_templates (id, owner_id, name) values (:'tpl', :'t1', 'วิเคราะห์ผล (ทดสอบ)');
  insert into public.exam_sheet_template_versions (id, template_id, version, spec, geometry, geometry_checksum, question_count, choice_count, choice_style)
    values (:'tv', :'tpl', 1, '{}', :'g', encode(sha256(convert_to(:'g', 'utf8')), 'hex'), 10, 4, 'thai');
  set session_replication_role = origin`, { tpl, tv, g: geom, t1: T1 })
const batchOf = (examId) => { const b = id(); sql(`insert into public.exam_scan_batches (id, exam_id, ink, source, profile, engine, created_by) values (:'b', :'e', 'pencil', 'scanner', '{}', 'test', :'t')`, { b, e: examId, t: T1 }); return b }
const BM = batchOf(EM)
const BS = batchOf(ESM)

/** a confirmed sheet: answers by question, optional teacher corrections; the server's own marking fills the detail */
const scan = (examId, batch, o) => {
  const r = id()
  sql(`set session_replication_role = replica;
    insert into public.exam_scan_results (id, batch_id, exam_id, source_name, status, raw, answers, corrected, review_state, reviewed_at, reviewed_by,
        student_id, classroom_id, read_set_label, key_version_id, template_version_id)
      values (:'r', :'b', :'e', 'ทดสอบวิเคราะห์.pdf', 'read', '{}', :'ans'::jsonb, ${o.corrected ? `'${JSON.stringify(o.corrected)}'::jsonb` : 'null'}, 'pending', null, null,
        :'st', :'room', ${o.set ? `'${o.set}'` : 'null'}, :'key', :'tv');
    select public.exam_scan_refresh(:'r');
    update public.exam_scan_results set review_state = 'confirmed', reviewed_at = now(), reviewed_by = :'t' where id = :'r' and reviewed_score is not null and cardinality(issues) = 0;
    select public.exam_scan_refresh(:'r');
    set session_replication_role = origin`, { r, b: batch, e: examId, t: T1, st: o.student, room: o.room, key: o.key, tv, ans: JSON.stringify(o.answers) })
  return r
}

// the 24 complete students: right answers on the first `right` questions; wrong ones spread over the
// other choices so that every distractor is used by someone
const plan = Array.from({ length: 24 }, (_, i) => ({ i, set: i % 3 === 2 ? 'B' : 'A', right: (i * 7) % 11, w1: (i * 3) % 6, w2: ((i * 5) % 11) / 2 }))
plan[1].w1 = 2.5 // a decimal written mark
const answersOf = (p) => {
  const key = KEY[p.set]
  const a = {}
  key.forEach((k, j) => { a[j + 1] = j < p.right ? k : ((k - 1 + 1 + ((p.i + j) % 3)) % 4) + 1 })
  return a
}
const special = { 5: { blank: 10 }, 6: { double: 9 }, 7: { voidFull: 10 } }
await t1.rpc('start_exam_written_grading', { p_exam_id: EM, p_doc_version_id: null })
const mark = async (examId, sid, room, changes, attendance) => {
  const rev = sql(`select coalesce((select revision::text from public.exam_written_scores where exam_id = :'e' and student_id = :'s'), '')`, { e: examId, s: sid })
  const r = await t1.rpc('save_exam_written_scores', { p_exam_id: examId, p_rows: [{ student_id: sid, classroom_id: room, base_revision: rev ? Number(rev) : null, changes, ...(attendance ? { attendance } : {}) }] })
  if (r.error) throw new Error(`mark: ${r.error.message}`)
}
const expectRows = [] // what this script expects per complete student (computed here, not by the app)
for (const p of plan) {
  const answers = answersOf(p)
  const corrected = {}
  const sp = special[p.i]
  if (sp?.blank) answers[sp.blank] = 0
  if (sp?.double) { answers[sp.double] = -1; corrected[sp.double] = KEY[p.set][sp.double - 1] } // the teacher picked the right one
  if (sp?.voidFull) corrected[sp.voidFull] = -3
  scan(EM, BM, { student: S[p.i], room: f[roomOf(p.i)], set: p.set, key: p.set === 'A' ? KA : KB, answers, corrected: Object.keys(corrected).length ? corrected : null })
  await mark(EM, S[p.i], f[roomOf(p.i)], { w1: String(p.w1), w2: String(p.w2) })
  // per question: 1 right, 0 wrong/blank, null = voided for this student
  const items = KEY[p.set].map((k, j) => (sp?.voidFull === j + 1 ? null : (corrected[j + 1] ?? answers[j + 1]) === k ? 1 : 0))
  const earned = items.reduce((s, x) => s + (x ?? 1), 0) // void_full counts as full marks
  expectRows.push({ ...p, items, choices: KEY[p.set].map((_, j) => corrected[j + 1] ?? answers[j + 1]), objective: earned, written: p.w1 + p.w2, total: earned + p.w1 + p.w2 })
}
// the four who are not complete
await mark(EM, S[24], f[roomOf(24)], {}, 'absent')
await mark(EM, S[25], f[roomOf(25)], {}, 'makeup')
await mark(EM, S[26], f[roomOf(26)], { w1: '3', w2: '3' }) // no scan yet
scan(EM, BM, { student: S[27], room: f[roomOf(27)], set: 'A', key: KA, answers: answersOf({ i: 27, set: 'A', right: 6 }) })
await mark(EM, S[27], f[roomOf(27)], { w1: '4' }) // written incomplete

// the small exam: 6 students of room B, objective only
for (let i = 14; i < 20; i++) scan(ESM, BS, { student: S[i], room: f.roomB, key: KS, answers: answersOf({ i, set: '', right: i - 12 }) })

// a published snapshot (written directly for the test): the first 10 complete students as they are now,
// and one more whose score was published before a change (it differs from the current total)
const centerOf = async (c, examId) => c.rpc('exam_score_center', { p_exam_id: examId })
const cm = await centerOf(t1, EM)
if (cm.error) throw new Error(`center: ${cm.error.message}`)
const byId = Object.fromEntries(cm.data.students.map((s) => [s.student_id, s]))
const pubId = id()
const published = expectRows.slice(0, 11).map((r, k) => ({ sid: S[r.i], room: f[roomOf(r.i)], score: k === 10 ? r.total - 1 : r.total }))
sql(`set session_replication_role = replica;
  insert into public.exam_score_publications (id, exam_id, version, action, request_key, classroom_ids, published, actor_id) values (:'p', :'e', 1, 'publish', gen_random_uuid(), array[:'ra', :'rb']::uuid[], 11, :'t');
  ${published.map((x) => `insert into public.exam_score_publication_items (publication_id, exam_id, version, student_id, classroom_id, score, max_score, fingerprint, published_by) values (:'p', :'e', 1, '${x.sid}', '${x.room}', ${x.score}, 20, md5('${x.sid}'), :'t');`).join('\n')}
  set session_replication_role = origin`, { p: pubId, e: EM, t: T1, ra: f.roomA, rb: f.roomB })

const fingerprint = () => sql(`select md5(coalesce(string_agg(id::text || coalesce(reviewed_detail::text, '') || coalesce(reviewed_score::text, '') || review_state, ',' order by id), '')) from public.exam_scan_results where exam_id in (:'a', :'b')`, { a: EM, b: ESM })
const writtenPrint = () => sql(`select md5(coalesce(string_agg(student_id::text || scores::text || revision, ',' order by student_id), '')) from public.exam_written_scores where exam_id = :'e'`, { e: EM })
const scansBefore = fingerprint()
const writtenBefore = writtenPrint()

// ── expected values (this script's own arithmetic) ──────────────────────────────────────────────
const complete = expectRows
const totals = complete.map((r) => r.total)
const exp = { n: complete.length, mean: mean(totals), sd: sdSample(totals), median: median(totals), min: Math.min(...totals), max: Math.max(...totals) }
const bands = Array.from({ length: 10 }, () => 0)
for (const t of totals) bands[Math.min(9, Math.floor((t * 10) / 20))]++
const passAt = (pct) => totals.filter((t) => t >= Math.ceil(20 * pct) / 100 * 1).length
const roomStats = ['roomA', 'roomB'].map((r) => complete.filter((x) => roomOf(x.i) === r).map((x) => x.total))
// items of set A
const setA = complete.filter((r) => r.set === 'A')
const pA = KEY.A.map((_, j) => { const xs = setA.map((r) => r.items[j]).filter((x) => x !== null); return xs.reduce((s, x) => s + x, 0) / xs.length })
const krRows = setA.filter((r) => r.items.every((x) => x !== null)).map((r) => r.items)
const kr = (rows) => { const k = rows[0].length; const n = rows.length; let pq = 0; for (let j = 0; j < k; j++) { const p = rows.reduce((s, r) => s + r[j], 0) / n; pq += p * (1 - p) } return (k / (k - 1)) * (1 - pq / pvar(rows.map((r) => r.reduce((s, x) => s + x, 0)))) }
const expKrA = kr(krRows)
const wRows = complete.map((r) => [r.w1, r.w2])
const expAlpha = 2 * (1 - (pvar(wRows.map((r) => r[0])) + pvar(wRows.map((r) => r[1]))) / pvar(wRows.map((r) => r[0] + r[1])))
// D of question 1, set A: upper / lower 27 % by proportion correct (ties by student id, as documented)
const gA = Math.min(Math.max(1, Math.round(0.27 * setA.length)), Math.floor(setA.length / 2))
const propA = setA.map((r) => { const xs = r.items.filter((x) => x !== null); return { sid: S[r.i], prop: xs.reduce((s, x) => s + x, 0) / xs.length, q1: r.items[0] } })
const ord = [...propA].sort((a, b) => b.prop - a.prop || (a.sid < b.sid ? -1 : a.sid > b.sid ? 1 : 0))
const expDA1 = (ord.slice(0, gA).reduce((s, x) => s + x.q1, 0) - ord.slice(-gA).reduce((s, x) => s + x.q1, 0)) / gA
const pubScores = published.map((x) => x.score)

// ── database and API ─────────────────────────────────────────────────
head('database: the sources of the analysis and who can read them')
{
  check(cm.data.students.length === N, `the score centre lists all ${N} students of the two rooms`, String(cm.data.students.length))
  const totalsDb = cm.data.students.filter((s) => s.total !== null).map((s) => Number(s.total))
  check(totalsDb.length === 24 && JSON.stringify([...totalsDb].sort((a, b) => a - b)) === JSON.stringify([...totals].sort((a, b) => a - b)), '24 complete totals, exactly the totals this script expects from the seeded answers and marks (incl. a corrected double mark, a blank and a voided question)', JSON.stringify(totalsDb))
  check(byId[S[24]].total === null && byId[S[25]].total === null && byId[S[26]].total === null && byId[S[27]].total === null, 'absent, make-up, waiting for scan and written incomplete have no total (never 0)')
  const det = await t1.from('exam_scan_results').select('id, reviewed_detail').eq('exam_id', EM).eq('review_state', 'confirmed')
  const q7 = det.data?.find((r) => r.reviewed_detail?.questions?.some((q) => q.outcome === 'void_full'))
  check(!det.error && det.data.length === 25 && q7, 'the owner reads the 25 confirmed sheets with per-question detail (one has a question voided with full marks)', det.error?.message ?? String(det.data?.length))
  for (const [who, c] of [['another teacher', t2], ['a student', s1], ['signed out', anon]]) {
    const a = await c.rpc('exam_score_center', { p_exam_id: EM })
    check(Boolean(a.error), `${who}: exam_score_center refused`, a.error ? '' : 'returned data')
    const b = await c.from('exam_scan_results').select('id').eq('exam_id', EM)
    const k = await c.from('exam_answer_key_items').select('question_index').eq('exam_id', EM)
    const w = await c.from('exam_written_scores').select('student_id').eq('exam_id', EM)
    const p = await c.from('exam_score_publication_items').select('score').eq('exam_id', EM)
    const none = (r) => Boolean(r.error) || (r.data ?? []).length === 0
    check(none(b) && none(k) && none(w) && none(p), `${who}: no scan detail, no answer key, no written mark, no published row of this exam`, JSON.stringify([b.data?.length, k.data?.length, w.data?.length, p.data?.length]))
    const pd = await c.rpc('exam_publication_detail', { p_exam_id: EM })
    check(Boolean(pd.error), `${who}: exam_publication_detail refused`)
    const lg = await c.rpc('log_exam_score_export', { p_exam_id: EM, p_rows: 1, p_scope: 'analytics:draft' })
    check(Boolean(lg.error), `${who}: cannot write the export history of this exam`)
  }
  const mine = await s1.rpc('my_exam_results')
  check(!mine.error && mine.data.length === 1 && Number(mine.data[0].score) === published[0].score && JSON.stringify(mine.data).indexOf(S[1]) < 0, 'the linked student sees only their own published score (no other student, no statistics)', JSON.stringify(mine.data ?? mine.error).slice(0, 200))
  const own = await t2.rpc('exam_score_center', { p_exam_id: EX })
  check(!own.error, 'the other teacher still reads their own exam (the check is per owner, not a blanket refusal)', own.error?.message ?? '')
}

// ── browser ──────────────────────────────────────────────────────────
if (process.env.DB_ONLY !== '1') {
  head('build: the app as teachers get it')
  const cache = join(root, 'node_modules/.cache/analytics-it')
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
  const tile = async (page, key) => (await tid(page, `stat-${key}`).innerText()).replace(/\s+/g, ' ')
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
    const nav = page.locator('[data-testid="exam-studio-nav"] a', { hasText: 'วิเคราะห์ผลสอบ' }).first()
    await nav.waitFor({ timeout: 20000 })
    check(!(await nav.innerText()).includes('เร็ว ๆ นี้'), 'the Studio menu shows "วิเคราะห์ผลสอบ" as a working link', await nav.innerText())
    const soon = await page.locator('[data-testid="exam-studio-nav"] a', { hasText: 'เร็ว ๆ นี้' }).count()
    check(soon === 0, 'no Studio tool is marked "เร็ว ๆ นี้" any more', String(soon))
    await nav.click()
    await tid(page, 'analytics-exam-picker').waitFor({ timeout: 20000 })
    const names = await tid(page, 'analytics-exam-option').allInnerTexts()
    check(names.some((n) => n.includes('ปรนัย 10 + อัตนัย 10')) && !names.some((n) => n.includes('ของครูอีกคน')), 'the list holds this teacher\'s exams only', names.join(' | ').slice(0, 300))
    await shot(page, '01-desktop-picker.png')
    await tid(page, 'analytics-exam-option').filter({ hasText: 'ปรนัย 10 + อัตนัย 10' }).click()
    await tid(page, 'analytics-summary').waitFor({ timeout: 20000 })
    check(/\/teacher\/exams\/[^/]+\/analytics$/.test(page.url()) && (await page.locator('[data-testid="exam-studio-nav"] a[aria-current="page"]').innerText().catch(() => '')).includes('วิเคราะห์ผลสอบ'), 'the exam opens at /teacher/exams/:examId/analytics and the menu marks วิเคราะห์ผลสอบ as current', page.url())

    head('browser: who is counted (draft basis)')
    const cov = (await tid(page, 'analytics-coverage').innerText()).replace(/\s+/g, ' ')
    check(cov.includes(`นำมาคำนวณ 24 จาก ${N} คน`), 'coverage: 24 of 28 students are used', cov.slice(0, 200))
    for (const [k, label] of [['absent', 'ขาดสอบ 1 คน'], ['makeup', 'รอสอบเพิ่มเติม 1 คน'], ['waiting_scan', 'รอสแกน 1 คน'], ['written_incomplete', 'ข้อเขียนยังไม่ครบ 1 คน']]) {
      const t = await tid(page, `excluded-${k}`).innerText().catch(() => '')
      check(t.includes(label), `left out and named: ${label}`, t)
    }
    check(cov.includes('ไม่ถูกนับเป็นศูนย์'), 'the page says those students are not counted as zero')
    check(await tid(page, 'analytics-small').count() === 1, 'a group under 30 carries the small-sample warning')

    head('browser: summary numbers match this script\'s own arithmetic')
    check((await tile(page, 'n')).includes('24'), 'examinees used: 24')
    check((await tile(page, 'absent')).includes('1'), 'absent: 1 (make-up shown apart)', await tile(page, 'absent'))
    check((await tile(page, 'mean')).includes(f2(exp.mean)), `mean ${f2(exp.mean)}`, await tile(page, 'mean'))
    check((await tile(page, 'sd')).includes(f2(exp.sd)), `sample S.D. ${f2(exp.sd)}`, await tile(page, 'sd'))
    check((await tile(page, 'median')).includes(f2(exp.median)), `median ${f2(exp.median)}`, await tile(page, 'median'))
    check((await tile(page, 'max')).includes(f2(exp.max)) && (await tile(page, 'min')).includes(f2(exp.min)), `max ${f2(exp.max)} and min ${f2(exp.min)}`)
    const objMean = mean(complete.map((r) => r.objective))
    const wriMean = mean(complete.map((r) => r.written))
    const parts = await tile(page, 'parts')
    check(parts.includes(f2(objMean)) && parts.includes(f2(wriMean)), `part means: objective ${f2(objMean)}, written ${f2(wriMean)}`, parts)
    const bars = await tid(page, 'dist-bar').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-count'))))
    check(JSON.stringify(bars) === JSON.stringify(bands), `distribution in 10 bands matches (${bands.join(' ')})`, bars.join(' '))
    const pass50 = (await tid(page, 'analytics-pass-result').innerText()).replace(/\s+/g, ' ')
    check(pass50.includes(`ผ่าน ${passAt(50)} คน`), `pass at 50 %: ${passAt(50)} of 24`, pass50)
    await tid(page, 'analytics-pass').fill('80')
    await sleep(300)
    const pass80 = (await tid(page, 'analytics-pass-result').innerText()).replace(/\s+/g, ' ')
    check(pass80.includes(`ผ่าน ${passAt(80)} คน`) && pass80.includes('≥ 16'), `pass at 80 % (≥ 16): ${passAt(80)} of 24 — changes only on the page`, pass80)
    await tid(page, 'analytics-pass').fill('50')
    const rooms = await tid(page, 'room-row').allInnerTexts()
    check(rooms.length === 2 && rooms[0].includes(`${roomStats[0].length} / 14`) && rooms[0].includes(f2(mean(roomStats[0]))) && rooms[1].includes(`${roomStats[1].length} / 14`) && rooms[1].includes(f2(mean(roomStats[1]))),
      `rooms: ม.5/1 ${roomStats[0].length} students mean ${f2(mean(roomStats[0]))}, ม.5/2 ${roomStats[1].length} mean ${f2(mean(roomStats[1]))}`, rooms.join(' | ').replace(/\s+/g, ' '))

    head('browser: item analysis')
    check(await tid(page, 'analytics-set-A').count() === 1 && await tid(page, 'analytics-set-B').count() === 1, 'paper sets A and B are analysed apart')
    const rowsA = tid(page, 'analytics-set-A').getByTestId('item-row')
    check(await rowsA.count() === 10, 'set A: 10 questions')
    const q1 = (await rowsA.nth(0).innerText()).replace(/\s+/g, ' ')
    check(q1.includes(f2(pA[0])) && q1.includes(f2(expDA1)), `set A question 1: P ${f2(pA[0])}, D ${f2(expDA1)}`, q1)
    const q10 = (await rowsA.nth(9).innerText()).replace(/\s+/g, ' ')
    check(q10.includes(f2(pA[9])), `set A question 10 (voided for one student): P ${f2(pA[9])} from the 15 who have it`, q10)
    const choicesA1 = await rowsA.nth(0).getByTestId('choice-cell').allInnerTexts()
    const countA1 = [1, 2, 3, 4].map((c) => setA.filter((r) => r.choices[0] === c).length)
    check(choicesA1.length === 4 && choicesA1.every((t, k) => t.replace(/\s+/g, ' ').includes(` ${countA1[k]} (`)), `set A question 1: choice counts ${countA1.join('/')}, key marked`, choicesA1.join(' | '))
    const krText = (await tid(page, 'analytics-set-A').getByTestId('set-kr20').innerText()).replace(/\s+/g, ' ')
    check(krText.includes(f2(expKrA)) && krText.includes(`จาก ${krRows.length} คน`), `KR-20 of set A ${f2(expKrA)} from the ${krRows.length} students without a voided question`, krText)
    const krB = (await tid(page, 'analytics-set-B').getByTestId('set-kr20').innerText()).replace(/\s+/g, ' ')
    check(krB.includes('ข้อมูลไม่พอ'), `set B has ${complete.length - setA.length} sheets: no KR-20 below 10`, krB)
    const alpha = (await tid(page, 'written-alpha').innerText()).replace(/\s+/g, ' ')
    check(alpha.includes(f2(expAlpha)), `written: Cronbach's alpha ${f2(expAlpha)}`, alpha)
    check(await tid(page, 'witem-row').count() === 2, 'written: two questions analysed')
    await tid(page, 'analytics-methods').locator('summary').click()
    check((await tid(page, 'analytics-methods').innerText()).includes('n − 1') && (await tid(page, 'analytics-methods').innerText()).includes('27%'), 'how each value is computed is written on the page')
    await shot(page, '02-desktop-draft.png', { fullPage: true })

    head('browser: published basis (only what students see now)')
    await page.getByRole('radio', { name: /เผยแพร่แล้ว/ }).click()
    await sleep(400)
    const covP = (await tid(page, 'analytics-coverage').innerText()).replace(/\s+/g, ' ')
    check(covP.includes(`นำมาคำนวณ 11 จาก ${N} คน`) && (await tid(page, 'excluded-not_published').innerText()).includes('13'), 'published basis: 11 snapshots used; 13 complete but not published are named apart', covP.slice(0, 200))
    check((await tile(page, 'mean')).includes(f2(mean(pubScores))), `published mean ${f2(mean(pubScores))} (from the snapshots, incl. the one published before a change)`, await tile(page, 'mean'))
    check((await tid(page, 'analytics-pub-differs').innerText()).includes('1 คน'), 'one published score differs from the current total, and the page says so')
    check((await tid(page, 'analytics-part-note').innerText()).includes('10 คน'), 'parts and items use only the 10 students unchanged since publishing')
    await shot(page, '03-desktop-published.png', { fullPage: true })

    head('browser: export (statistics only)')
    const dl = page.waitForEvent('download', { timeout: 20000 })
    await tid(page, 'analytics-export').click()
    const file = await dl
    const csv = readFileSync(await file.path(), 'utf8')
    check(csv.startsWith('﻿') && csv.includes('KR-20') && csv.includes('คะแนนที่เผยแพร่ให้นักเรียนแล้ว'), 'the CSV opens in Excel (BOM) and names the basis it was made from')
    check(!/ทดลอง\d|810\d\d|วิเคราะห์ผล,/.test(csv) && !S.some((s) => csv.includes(s)), 'no student name, code or id in the file')
    const logged = sql(`select detail->>'scope' from public.exam_score_review_log where exam_id = :'e' and action = 'exported' order by id desc limit 1`, { e: EM })
    check(logged === 'analytics:published', 'the export was written to the existing score history first (scope analytics:published)', logged)

    head('browser: other sizes')
    await page.getByRole('radio', { name: /ตรวจครบแล้ว/ }).click()
    for (const [w, h, name] of [[1024, 768, '04-desktop-1024.png']]) {
      await page.setViewportSize({ width: w, height: h })
      await sleep(400)
      check(await sideways(page) === false, `no sideways scrolling of the page at ${w} px`)
      await shot(page, name)
    }
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
    const mp = watch(await m.newPage(), 'phone')
    await loginAt(mp, '/login', 't1')
    await mp.waitForURL(/teacher\//, { timeout: 30000 })
    await mp.goto(`${WEB}/teacher/exams/${EM}/analytics`)
    await tid(mp, 'analytics-summary').waitFor({ timeout: 20000 })
    check(await sideways(mp) === false, 'phone (390 px): no sideways scrolling of the page (wide tables scroll inside their box)')
    await shot(mp, '05-mobile-top.png')
    await tid(mp, 'analytics-set-A').scrollIntoViewIfNeeded()
    await shot(mp, '06-mobile-items.png')
    for (const w of [360]) {
      await mp.setViewportSize({ width: w, height: 800 })
      await sleep(300)
      check(await sideways(mp) === false, `phone (${w} px): no sideways scrolling`)
    }
    await m.close()

    head('browser: a small group and an exam without scores')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${WEB}/teacher/exams/${ESM}/analytics`)
    await tid(page, 'analytics-summary').waitFor({ timeout: 20000 })
    const smallRows = tid(page, 'analytics-set-single').getByTestId('item-row')
    const verdicts = await smallRows.evaluateAll((els) => els.map((e) => e.getAttribute('data-verdict')))
    const smallText = (await smallRows.nth(0).innerText()).replace(/\s+/g, ' ')
    check(verdicts.length === 10 && verdicts.every((v) => v === 'insufficient') && (smallText.match(/—/g) ?? []).length >= 2, '6 examinees: P only; D and r shown as "—"; every item "ข้อมูลไม่พอ"', `${verdicts.join(',')} ${smallText}`)
    check((await tid(page, 'analytics-small').innerText()).includes('ต่ำกว่า 10 คน'), 'the warning says D and reliability are not computed below 10')
    await shot(page, '07-desktop-small-group.png', { fullPage: true })
    await page.goto(`${WEB}/teacher/exams/${EE}/analytics`)
    await tid(page, 'analytics-empty').waitFor({ timeout: 20000 })
    check(await tid(page, 'analytics-summary').count() === 0 && await tid(page, 'analytics-export').isDisabled(), 'an exam with no complete score: an empty state, no statistics, export disabled')

    head('browser: other teacher and student kept out')
    {
      const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } })
      const p2 = watch(await c2.newPage(), 'other-teacher', /status of 400|status of 403|401|42501/)
      await loginAt(p2, '/login', 't2')
      await p2.waitForURL(/teacher\//, { timeout: 30000 })
      await p2.goto(`${WEB}/teacher/exams/${EM}/analytics`)
      await sleep(3000)
      const html = await p2.content()
      check(html.includes('ไม่พบรายการสอบนี้ หรือคุณไม่มีสิทธิ์') && await tid(p2, 'analytics-summary').count() === 0 && !html.includes('วิเคราะห์ผล (ปรนัย'), 'another teacher opening the address sees "not found or no permission" and no statistics')
      await c2.close()
      const c3 = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })
      const p3 = watch(await c3.newPage(), 'student')
      await loginAt(p3, '/student/login', 's1')
      await p3.goto(`${WEB}/teacher/exams/${EM}/analytics`)
      await sleep(2500)
      check(!new URL(p3.url()).pathname.startsWith('/teacher') && await tid(p3, 'analytics-summary').count() === 0, 'a signed-in student who types the address is sent away', p3.url())
      await c3.close()
    }

    head('browser: after everything')
    check(errors.length === 0, 'no page error and no console error in any window', errors.slice(0, 4).join(' | '))
    await ctx.close()
  } catch (e) {
    check(false, 'the browser part ran to the end', String(e?.stack ?? e).slice(0, 900))
  } finally {
    await browser?.close().catch(() => undefined)
    try { process.kill(-vite.pid) } catch { /* already gone */ }
  }
  console.log(`\nscreenshots: ${SHOTS}`)
}

head('nothing changed by looking')
check(fingerprint() === scansBefore, 'scan results (detail, score, state) are unchanged')
check(writtenPrint() === writtenBefore, 'written marks are unchanged')
check(sideEffects() === before, 'sgs_scores, assignment_submissions and notifications are unchanged', `${before} → ${sideEffects()}`)
const failed = results.filter((r) => !r).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed ? 1 : 0)
