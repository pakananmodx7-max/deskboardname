#!/usr/bin/env node
// Smart Exam Studio — Phase 11.10 (score publication control). DEV ONLY, invented data only.
//
//   bash scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/exam-publication-it.mjs [screenshot-dir]    (DB_ONLY=1 skips the browser)
//
// Publishing is the ONLY way a student ever sees an exam score. This suite walks the real path
// (mark → confirm in the score centre → save to the gradebook → publish) and then checks, with real
// sign-ins, that: nothing is visible before the teacher publishes; a publish is all-or-nothing and
// replay-safe; zero is published as zero while blank/absent/makeup are never published and never 0;
// partial publication needs its own confirmation; a republish makes a new version and the student
// sees only the newest; a revoke (with its reason) takes the score away and cancels undelivered
// notices; notices are queued in the same transaction, carry no score, are never sent twice and are
// retried after a failure; and no door (REST, RPC, other teacher, signed out) leaks a snapshot.
// sgs_scores, assignment_submissions and the accumulated score never change.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/exam-publication-shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54977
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
const count = (t, where = 'true', vars = {}) => Number(sql(`select count(*) from ${/^(pg_|information_schema\.)/.test(t) ? t : `public.${t}`} where ${where}`, vars))

// ── fixtures (invented) ──────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const mkUser = async (email, meta) => (await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })).data.user.id
const email = (k) => `pub.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ เผยแพร่คะแนน' })
const T2 = await mkUser(email('t2'), { display_name: 'ครูทดสอบ อีกคน' })
const U1 = await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนทดสอบเผยแพร่หนึ่ง' })
const U2 = await mkUser(email('s2'), { intended_role: 'student', display_name: 'นักเรียนทดสอบเผยแพร่สอง' })
const U3 = await mkUser(email('s3'), { intended_role: 'student', display_name: 'นักเรียนทดสอบเผยแพร่สาม' })
const f = { roomA: id(), roomB: id(), roomX: id(), sub: id(), t2sub: id() }
const A = Array.from({ length: 12 }, id)
const B = Array.from({ length: 8 }, id)
const X = [id()]
const student = (s, i, room, code, last) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '${code}${String(i + 1).padStart(3, '0')}', ${i + 1}, 'ทดลอง${i + 1}', '${last}'); insert into public.classroom_students (classroom_id, student_id) values (:'${room}', '${s}');`
sql(`set session_replication_role = replica;
  -- a previous run of this suite leaves immutable snapshots and notices behind (the app can never delete them);
  -- replica mode skips the immutability triggers, so only this fixture block can start from a clean slate
  delete from public.exam_score_publication_outbox;
  delete from public.exam_score_publication_history;
  delete from public.exam_score_publication_items;
  delete from public.exam_score_publications;
  delete from public.notifications where notification_type = 'exam_scores_published';
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'roomA', :'t1', 'ม.4/1 ทดสอบเผยแพร่', 'ม.4', '1', '2569', '2'), (:'roomB', :'t1', 'ม.4/2 ทดสอบเผยแพร่', 'ม.4', '2', '2569', '2'),
    (:'roomX', :'t2', 'ม.6/9 ห้องของครูอีกคน', 'ม.6', '9', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'sub', :'t1', 'สังคมศึกษาห้องทดสอบเผยแพร่', 'ส31102', '2569', '2'), (:'t2sub', :'t2', 'วิชาของครูอีกคน', 'ว30103', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'sub', :'roomA'), (:'sub', :'roomB'), (:'t2sub', :'roomX');
  ${A.map((s, i) => student(s, i, 'roomA', '91', 'เผยแพร่หนึ่ง')).join('\n')}
  ${B.map((s, i) => student(s, i, 'roomB', '92', 'เผยแพร่สอง')).join('\n')}
  ${student(X[0], 0, 'roomX', '98', 'ของครูอีกคน')}
  set session_replication_role = origin`, { ...f, t1: T1, t2: T2 })
const col = (room, label) => {
  const c = id()
  sql(`insert into public.sgs_score_columns (id, subject_id, classroom_id, label, max_score, position, created_by)
       values (:'c', :'s', :'r', :'l', 10, 1, :'o')`, { c, s: f.sub, r: room, l: label, o: T1 })
  return c
}
const colA = col(f.roomA, 'สอบกลางภาค (ทดสอบเผยแพร่)')
const colB = col(f.roomB, 'สอบกลางภาค (ทดสอบเผยแพร่)')
const colEB = col(f.roomB, 'สอบย่อย (ทดสอบเผยแพร่หน้าเว็บ)')
const colEA = col(f.roomA, 'เก็บเข้าคลัง (ทดสอบเผยแพร่)')

const client = async (who) => {
  const c = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
  const r = await c.auth.signInWithPassword({ email: email(who), password })
  if (r.error) throw new Error(`${who}: ${r.error.message}`)
  return c
}
const t1 = await client('t1')
const t2 = await client('t2')
const s1 = await client('s1')
const s2 = await client('s2')
const s3 = await client('s3')
const anon = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
const link = async (studentClient, user, studentId) => {
  const asked = await studentClient.from('student_account_link_requests').insert({ student_id: studentId, requested_by: user }).select('id').single()
  if (asked.error) throw new Error(`link: ${asked.error.message}`)
  const ok = await t1.rpc('approve_student_link_request', { p_request_id: asked.data.id })
  if (ok.error) throw new Error(`approve: ${ok.error.message}`)
}
await link(s1, U1, A[0])
await link(s2, U2, A[1])
await link(s3, U3, B[0])

// written-only exams: the shortest honest path to a confirmed, saved total
const exam = (title, rooms, o = {}) => ({
  subject_id: o.subject ?? f.sub, title, exam_type: 'midterm', format: 'written', academic_year: '2569', semester: '2', exam_date: '2026-12-25',
  max_score: 10, set_labels: [], note: '', sections: [{ kind: 'written', question_count: 2, max_score: 10, question_scores: [5, 5] }],
  classrooms: rooms.map((r) => ({ classroom_id: r, sgs_column_id: null })),
})
const mkExam = async (c, body) => { const r = await c.rpc('save_exam_session', { p_exam: body }); if (r.error) throw new Error(`exam: ${r.error.message}`); return r.data }
const EW = await mkExam(t1, exam('สอบกลางภาค (ทดสอบเผยแพร่)', [f.roomA, f.roomB]))
const EB2 = await mkExam(t1, exam('สอบย่อย (ทดสอบเผยแพร่หน้าเว็บ)', [f.roomB]))
const EA = await mkExam(t1, exam('เก็บเข้าคลัง (ทดสอบเผยแพร่)', [f.roomA]))
const EX = await mkExam(t2, exam('ของครูอีกคน (ทดสอบเผยแพร่)', [f.roomX], { subject: f.t2sub }))

const start = async (examId) => { const r = await t1.rpc('start_exam_written_grading', { p_exam_id: examId, p_doc_version_id: null }); if (r.error) throw new Error(`start: ${r.error.message}`) }
const rev = (examId, s) => { const v = sql(`select coalesce((select revision::text from public.exam_written_scores where exam_id = :'e' and student_id = :'s'), '')`, { e: examId, s }); return v ? Number(v) : null }
const markMany = async (examId, room, rows) => {
  const r = await t1.rpc('save_exam_written_scores', { p_exam_id: examId, p_rows: rows.map(([sid, changes, attendance]) => ({ student_id: sid, classroom_id: room, base_revision: rev(examId, sid), changes, ...(attendance ? { attendance } : {}) })) })
  if (r.error) throw new Error(`mark: ${r.error.message}`)
}
const confirmReady = async (examId, only = null) => {
  const r = await t1.rpc('exam_score_center', { p_exam_id: examId })
  if (r.error) throw new Error(`center: ${r.error.message}`)
  const items = r.data.students.filter((s) => s.status === 'READY_TO_REVIEW' && (!only || only.includes(s.student_id))).map((s) => ({ student_id: s.student_id, fingerprint: s.fingerprint }))
  if (items.length === 0) return 0
  const ok = await t1.rpc('review_exam_scores', { p_exam_id: examId, p_items: items })
  if (ok.error) throw new Error(`review: ${ok.error.message}`)
  return items.length
}
const syncReady = async (examId, except = []) => {
  const p = await t1.rpc('exam_gradebook_preview', { p_exam_id: examId })
  if (p.error) throw new Error(`preview: ${p.error.message}`)
  // READY (no value yet) and CONFLICT (an older saved value — e.g. after remarking) are both saved; overwrite replaces the old value
  const items = p.data.students.filter((s) => ['READY', 'CONFLICT'].includes(s.state) && !except.includes(s.student_id))
    .map((s) => ({ student_id: s.student_id, fingerprint: s.fingerprint, action: 'overwrite', expected: s.cell_score === null ? null : Number(s.cell_score) }))
  if (items.length === 0) return 0
  const r = await t1.rpc('sync_exam_to_gradebook', { p_exam_id: examId, p_request_key: id(), p_items: items })
  if (r.error) throw new Error(`sync: ${r.error.message}`)
  const bad = r.data.rows.filter((x) => !['written', 'updated', 'unchanged'].includes(x.outcome))
  if (bad.length) throw new Error(`sync outcomes: ${JSON.stringify(bad)}`)
  return items.length
}
const detail = async (examId, c = t1) => {
  const r = await c.rpc('exam_publication_detail', { p_exam_id: examId })
  if (r.error) throw new Error(`detail: ${r.error.message}`)
  return { d: r.data, by: Object.fromEntries((r.data.students ?? []).map((s) => [s.student_id, s])) }
}
const pubItem = (s) => ({ student_id: s.student_id, fingerprint: s.fingerprint, score: Number(s.total), published_version: s.published_version })
const publish = (c, examId, scope, items, o = {}) => c.rpc('publish_exam_scores', {
  p_exam_id: examId, p_request_key: o.key ?? id(), p_scope: scope, p_items: items,
  p_partial_confirmed: o.partial ?? false, p_notify: o.notify ?? true,
})
const revoke = (c, examId, students, reason, key = id()) => c.rpc('revoke_exam_scores', { p_exam_id: examId, p_request_key: key, p_student_ids: students, p_reason: reason })
const deliver = (c, examId) => c.rpc('deliver_exam_score_notices', { p_exam_id: examId })
const my = async (c) => { const r = await c.rpc('my_exam_results'); if (r.error) throw new Error(`my: ${r.error.message}`); return r.data ?? [] }
const liveOf = (examId, s) => sql(`select coalesce(score::text, '') || '|' || coalesce(version::text, '') from public.exam_score_publication_items where exam_id = :'e' and student_id = :'s' and ended_at is null`, { e: examId, s })
const refused = async (label, promise, contains = '') => {
  const r = await promise
  check(Boolean(r.error) && (!contains || r.error.message.includes(contains)), `refused: ${label}`, r.error?.message ?? 'was accepted')
  return r
}

// ── seeding ──────────────────────────────────────────────────────────
// roomA: 0=7.5 (linked s1), 1=0 (linked s2), 2=0.25, 3=blank, 4=absent, 5=makeup,
//        6=confirmed but NOT saved to the gradebook, 7..11 ordinary marks
const W = (w1, w2) => ({ w1: String(w1), w2: String(w2) })
await start(EW)
await markMany(EW, f.roomA, [
  [A[0], W(5, 2.5)], [A[1], W(0, 0)], [A[2], W(0, 0.25)],
  [A[4], {}, 'absent'], [A[5], {}, 'makeup'],
  [A[6], W(3, 3)], [A[7], W(4, 4)], [A[8], W(2, 2)], [A[9], W(1, 1.5)], [A[10], W(5, 5)], [A[11], W(2.5, 2.5)],
])
await markMany(EW, f.roomB, B.map((s, i) => [s, W(i % 6, 2)]))
const confirmed = await confirmReady(EW)
for (const [room, c] of [[f.roomA, colA], [f.roomB, colB]]) {
  const r = await t1.rpc('set_exam_gradebook_column', { p_exam_id: EW, p_classroom_id: room, p_column_id: c })
  if (r.error) throw new Error(`column: ${r.error.message}`)
}
const synced = await syncReady(EW, [A[6]])
// EB2 for the browser: roomB fully ready, left unpublished by the DB part
await start(EB2)
await markMany(EB2, f.roomB, B.map((s, i) => [s, W((i + 1) % 6, 1.5)]))
await confirmReady(EB2)
await t1.rpc('set_exam_gradebook_column', { p_exam_id: EB2, p_classroom_id: f.roomB, p_column_id: colEB })
await syncReady(EB2)
// EA: ready, then archived
await start(EA)
await markMany(EA, f.roomA, [[A[0], W(1, 1)]])
await confirmReady(EA)
await t1.rpc('set_exam_gradebook_column', { p_exam_id: EA, p_classroom_id: f.roomA, p_column_id: colEA })
await syncReady(EA)
sql(`update public.exam_sessions set status = 'archived' where id = :'e'`, { e: EA })

// what must never change
const sgsState = () => sql(`select coalesce(string_agg(column_id::text || student_id::text || coalesce(score::text, '') || updated_at::text, ',' order by column_id, student_id), '') from public.sgs_scores where column_id in ('${colA}', '${colB}', '${colEB}', '${colEA}')`)
const submissions = () => sql(`select count(*) || '/' || coalesce(sum(score), 0) from public.assignment_submissions`)
const otherNotifications = () => count('notifications', `notification_type <> 'exam_scores_published'`)
let sgsBefore = sgsState() // re-captured after the republish re-sync: that save is the teacher's own Phase 11.9 action, not a publication side effect
const subBefore = submissions()
const noteBefore = otherNotifications()

// ── 1. nothing is visible before the teacher publishes ───────────────
head('1. confirming and saving to the gradebook publish NOTHING')
check(confirmed === 9 + 8 && synced === 8 + 8, `set-up: ${confirmed} confirmed (9 of room A — absent, make-up and the blank cannot be confirmed — + 8 of room B), ${synced} saved to the gradebook (A6 left out on purpose)`, `${confirmed}/${synced}`)
check((await my(s1)).length === 0 && (await my(s2)).length === 0 && (await my(s3)).length === 0, 'the three linked students see no exam result (sync is not publish)')
check(count('exam_score_publication_items') === 0 && count('exam_score_publication_outbox') === 0 && count('notifications', `notification_type = 'exam_scores_published'`) === 0, 'no snapshot, no queued notice, no notification exists yet')
{
  const reads = {}
  for (const [who, c] of [['student', s1], ['other teacher', t2], ['signed out', anon]]) {
    for (const t of ['exam_score_publications', 'exam_score_publication_items', 'exam_score_publication_history', 'exam_score_publication_outbox']) {
      const r = await c.from(t).select('*').limit(5)
      reads[`${who}:${t}`] = r.error ? 'refused' : r.data.length
    }
  }
  check(Object.values(reads).every((v) => v === 0 || v === 'refused'), 'REST: students, the other teacher and signed-out visitors read 0 rows of all four publication tables', JSON.stringify(reads))
}

// ── 2. the teacher's picture of the exam ─────────────────────────────
head('2. the publication page knows who is ready and who is not (and why)')
{
  const { d, by } = await detail(EW)
  const st = (s) => [by[s].state, by[s].reason]
  check(d.notice_text === 'ครูเผยแพร่ผลสอบแล้ว สามารถเข้าดูคะแนนได้ในระบบ', 'the notice text shown to the teacher is the fixed sentence (no score in it)')
  check(by[A[0]].state === 'READY_TO_PUBLISH' && Number(by[A[0]].total) === 7.5 && by[A[1]].state === 'READY_TO_PUBLISH' && Number(by[A[1]].total) === 0,
    'a confirmed 7.5 and a confirmed 0 are both ready (0 is a score)', JSON.stringify([st(A[0]), st(A[1])]))
  check(by[A[2]].state === 'READY_TO_PUBLISH' && Number(by[A[2]].total) === 0.25, 'a decimal total (0.25) is ready and exact')
  check(st(A[3]).join('|') === 'INCOMPLETE|waiting_for_written' && by[A[3]].total === null, 'a blank student waits (no total, never 0)')
  check(st(A[4]).join('|') === 'INCOMPLETE|absent' && st(A[5]).join('|') === 'INCOMPLETE|makeup' && by[A[4]].total === null && by[A[5]].total === null,
    'absent and makeup wait with their reason (never 0)', JSON.stringify([st(A[4]), st(A[5])]))
  check(st(A[6]).join('|') === 'PENDING_REVIEW|not_in_gradebook', 'confirmed but not saved to the gradebook: not ready, with the reason', JSON.stringify(st(A[6])))
  check(B.every((s) => by[s].state === 'READY_TO_PUBLISH'), 'all of room B is ready')
}

// ── 3–5. partial publication of room A ───────────────────────────────
head('3–5. publishing part of room A (A7 deliberately left out)')
const key1 = id()
let PUB1
{
  const { by } = await detail(EW)
  const chosen = [A[0], A[1], A[2], A[8], A[9], A[10], A[11]].map((s) => pubItem(by[s]))
  await refused('a partial publication without its own confirmation', publish(t1, EW, [f.roomA], chosen), 'ยืนยันการเผยแพร่บางส่วน')
  check((await my(s1)).length === 0 && count('exam_score_publication_items') === 0, '…and that refusal published nothing')
  const r = await publish(t1, EW, [f.roomA], chosen, { partial: true, key: key1 })
  check(!r.error && r.data.published === 7 && r.data.republished === 0 && r.data.partial === true && r.data.left_out === 5 && r.data.version === 1,
    '7 published as version 1, marked partial, 5 of the room left out (A3–A7)', JSON.stringify(r.error ?? r.data))
  PUB1 = r.data?.publication_id
  check(r.data.notices === 2 && r.data.no_account === 5, 'notices queued only for the 2 published students with a linked account; 5 have none', JSON.stringify([r.data.notices, r.data.no_account]))
  check(liveOf(EW, A[0]) === '7.50|1' || liveOf(EW, A[0]) === '7.5|1', 'the snapshot of 7.5 is live at version 1', liveOf(EW, A[0]))
  check(count('exam_score_publication_history', `exam_id = :'e' and action = 'published'`, { e: EW }) === 7, 'seven "published" rows in the history')
  check([A[3], A[4], A[5], A[6], A[7]].every((s) => liveOf(EW, s) === ''), 'nobody who was waiting got a snapshot (and nobody got 0)')
}

// ── 6. the student side ──────────────────────────────────────────────
head('6. students see exactly their own published score, nothing more')
{
  const m1 = await my(s1); const m2 = await my(s2); const m3 = await my(s3)
  check(m1.length === 1 && Number(m1[0].score) === 7.5 && Number(m1[0].max_score) === 10 && m1[0].updated === false && m1[0].title.includes('สอบกลางภาค'),
    'the first student sees their 7.5 / 10 (not marked as a change)', JSON.stringify(m1))
  check(m2.length === 1 && Number(m2[0].score) === 0, 'the second student sees their 0 (a real zero, published on purpose)', JSON.stringify(m2))
  check(m3.length === 0, 'the room-B student (not yet published) still sees nothing')
  check((await my(t1)).length === 0, 'a teacher calling the student door gets nothing (no linked student)')
  const probe = await s1.from('exam_score_publication_items').select('*')
  check(!probe.error && probe.data.length === 0, 'REST: the student still reads 0 snapshot rows (only the my_exam_results door exists)')
}

// ── 7. notices: queued in the transaction, delivered once, no score ──
head('7. notices (outbox → notifications)')
{
  check(count('exam_score_publication_outbox', `exam_id = :'e' and state = 'pending'`, { e: EW }) === 2 && count('notifications', `notification_type = 'exam_scores_published'`) === 0,
    'queued, not yet sent: publishing alone creates no notification row')
  const r = await deliver(t1, EW)
  check(!r.error && r.data.sent === 2 && r.data.failed === 0 && r.data.remaining === 0, 'delivering sends the two queued notices', JSON.stringify(r.error ?? r.data))
  const n = sql(`select count(*) || '|' || string_agg(distinct title, ',') || '|' || string_agg(distinct notification_type, ',') from public.notifications where notification_type = 'exam_scores_published'`)
  check(n.startsWith('2|ผลสอบเผยแพร่แล้ว|'), 'two notifications, titled "ผลสอบเผยแพร่แล้ว"', n)
  const leak = count('notifications', `notification_type = 'exam_scores_published' and (metadata ? 'score' or metadata ? 'max_score' or body ~ '[0-9]')`)
  check(leak === 0, 'no notification carries a score — not in the metadata, not in the text')
  const again = await deliver(t1, EW)
  check(!again.error && again.data.sent === 0 && count('notifications', `notification_type = 'exam_scores_published'`) === 2, 'delivering again sends nothing twice')
}

// ── 8–9. replay and concurrency ──────────────────────────────────────
head('8–9. pressing twice and resending')
{
  const { by } = await detail(EW)
  const items = [A[0], A[1], A[2], A[8], A[9], A[10], A[11]].map((s) => ({ student_id: s, fingerprint: 'a'.repeat(32), score: 0, published_version: null }))
  const r = await publish(t1, EW, [f.roomA], items, { partial: true, key: key1 })
  check(!r.error && r.data.replayed === true && r.data.publication_id === PUB1 && count('exam_score_publications', `exam_id = :'e'`, { e: EW }) === 1,
    'the same request key again: the first answer comes back, even with junk items — nothing is re-checked or re-written', JSON.stringify(r.error ?? [r.data.replayed, r.data.version]))
  const k = id()
  const item7 = pubItem(by[A[7]]) // A7 is still ready and unpublished
  const [x, y] = await Promise.all([publish(t1, EW, [f.roomA], [item7], { partial: true, key: k }), publish(t1, EW, [f.roomA], [item7], { partial: true, key: k })])
  const flags = [x.data?.replayed, y.data?.replayed].sort().join()
  check(!x.error && !y.error && flags === 'false,true' && x.data.publication_id === y.data.publication_id,
    'two identical requests at the same moment: one publishes, the other gets its result', JSON.stringify([x.error?.message, y.error?.message, flags]))
  check(count('exam_score_publication_items', `exam_id = :'e' and student_id = :'s'`, { e: EW, s: A[7] }) === 1, '…one snapshot for that student, not two')
}

// ── 10–12. bad requests are refused whole ────────────────────────────
head('10–12. a request that is not exactly what the teacher saw is refused whole')
{
  const { by } = await detail(EW)
  await refused('the same student named twice', publish(t1, EW, [f.roomA], [pubItem(by[A[0]]), pubItem(by[A[0]])], { partial: true }), 'ซ้ำ')
  await refused('empty scope', publish(t1, EW, [], [pubItem(by[A[0]])], { partial: true }), 'ห้องเรียน')
  await refused('no students', publish(t1, EW, [f.roomA], [], { partial: true }), 'ยังไม่ได้เลือกนักเรียน')
  await refused('a malformed item', publish(t1, EW, [f.roomA], [{ student_id: 'junk', fingerprint: 'x', score: 'high' }], { partial: true }), 'ไม่ถูกต้อง')
  // stale: the teacher looks, then the marks change behind the page
  const old8 = pubItem(by[A[8]]) // already published — not ready, so it alone is "bad"
  const before = count('exam_score_publication_items', `exam_id = :'e'`, { e: EW })
  const r = await publish(t1, EW, [f.roomA], [old8], { partial: true })
  check(Boolean(r.error) && r.error.message.includes('เปลี่ยนไปหรือยังไม่พร้อม'), 'a student who is no longer ready (already published) refuses the request', r.error?.message)
  // a genuinely stale fingerprint: remark A0, confirm, save again — then send the OLD snapshot request
  await markMany(EW, f.roomA, [[A[0], W(5, 4)]]) // 7.5 → 9
  await confirmReady(EW, [A[0]])
  await syncReady(EW, [A[6]])
  sgsBefore = sgsState()
  const r2 = await publish(t1, EW, [f.roomA], [pubItem(by[A[0]])], { partial: true }) // by[] is from BEFORE the remark
  check(Boolean(r2.error) && r2.error.message.includes('เปลี่ยนไป'), 'a fingerprint from before the change refuses the request (nothing partial happens)', r2.error?.message)
  check(count('exam_score_publication_items', `exam_id = :'e'`, { e: EW }) === before && (liveOf(EW, A[0]).startsWith('7.5')), '…no snapshot was added or replaced by the refused requests')
}

// ── 13. republish: a new version the student can tell apart ─────────
head('13. the score changed after publishing → a new version, never an edit')
{
  const { by } = await detail(EW)
  const s = by[A[0]]
  check(s.state === 'READY_TO_PUBLISH' && s.reason === 'changed_since_published' && Number(s.total) === 9 && s.published_version === 1 && Number(s.published_score) === 7.5,
    'the page says: confirmed 9 now, students still see 7.5 of version 1', JSON.stringify([s.state, s.reason, s.total, s.published_score]))
  await refused('republishing while claiming it was never published', publish(t1, EW, [f.roomA], [{ ...pubItem(s), published_version: null }], { partial: true }), 'เปลี่ยนไป')
  const r = await publish(t1, EW, [f.roomA], [pubItem(s)], { partial: true })
  check(!r.error && r.data.republished === 1 && r.data.published === 0, 'republishing with the version the teacher saw: 1 republished', JSON.stringify(r.error ?? r.data))
  const hist = sql(`select action || '|' || previous_score || '|' || new_score from public.exam_score_publication_history where exam_id = :'e' and student_id = :'s' and action = 'republished'`, { e: EW, s: A[0] })
  check(/^republished\|7\.50?\|9(\.00?)?$/.test(hist), 'the history keeps old (7.5) and new (9)', hist)
  check(sql(`select end_reason from public.exam_score_publication_items where exam_id = :'e' and student_id = :'s' and ended_at is not null`, { e: EW, s: A[0] }) === 'superseded',
    'the old snapshot is closed as "superseded", not deleted')
  const m1 = await my(s1)
  check(m1.length === 1 && Number(m1[0].score) === 9 && m1[0].updated === true, 'the student sees only the new 9, marked as a change', JSON.stringify(m1))
  const d2 = await deliver(t1, EW)
  const title = sql(`select title from public.notifications where notification_type = 'exam_scores_published' and recipient_user_id = :'u' order by created_at desc limit 1`, { u: U1 })
  check(!d2.error && d2.data.sent === 1 && title === 'ผลสอบมีการปรับปรุง', 'the student is told the result was UPDATED (still no score in the notice)', `${JSON.stringify(d2.data)} ${title}`)
}

// ── 14. several rooms in one confirmation ────────────────────────────
head('14. publishing two rooms at once')
{
  const { by } = await detail(EW)
  const items = [pubItem(by[A[7]]), ...B.map((s) => pubItem(by[s]))].filter((x) => x.fingerprint)
  // A7 is already published (ready? it was published in the concurrency case) — build from states instead
  const ready = Object.values(by).filter((s) => s.state === 'READY_TO_PUBLISH').map(pubItem)
  check(ready.length === 8 && items.length >= 8, 'eight students are still ready (all of room B)', String(ready.length))
  const r = await publish(t1, EW, [f.roomA, f.roomB], ready, { partial: true })
  check(!r.error && r.data.published === 8, 'both rooms in one request: 8 published', JSON.stringify(r.error ?? r.data))
  const perRoom = sql(`select classroom_id, count(*) from public.exam_score_publication_items where exam_id = :'e' and ended_at is null group by classroom_id order by classroom_id`, { e: EW })
  check(perRoom.split('\n').length === 2 && B.every((s) => liveOf(EW, s) !== ''), 'the snapshots carry each student\'s own room; every room-B student is live', perRoom)
  check((await my(s3)).length === 1, 'the room-B student now sees their score')
}

// ── 15. revoke ───────────────────────────────────────────────────────
head('15. revoking a published score (with its reason, before its notice went out)')
{
  check(count('exam_score_publication_outbox', `exam_id = :'e' and state = 'pending'`, { e: EW }) === 1, 'the room-B notice is still queued (not delivered yet)')
  await refused('a revoke without a real reason', revoke(t1, EW, [B[0]], 'x'), 'เหตุผล')
  await refused('revoking a student who has nothing published', revoke(t1, EW, [A[3]], 'กรอกคะแนนผิดคน'), 'ไม่มีคะแนนที่เผยแพร่อยู่')
  const r = await revoke(t1, EW, [B[0]], 'ตรวจพบว่ากรอกคะแนนผิดแถว')
  check(!r.error && r.data.revoked === 1, 'the revoke closes one snapshot', JSON.stringify(r.error ?? r.data))
  check((await my(s3)).length === 0, 'the student stops seeing the score at once')
  check(sql(`select state || '|' || last_error from public.exam_score_publication_outbox where exam_id = :'e' and student_id = :'s' order by created_at desc limit 1`, { e: EW, s: B[0] }) === 'cancelled|revoked',
    'the undelivered notice is cancelled — no "scores are out" message for a score that is gone')
  const hist = sql(`select action || '|' || coalesce(reason, '') from public.exam_score_publication_history where exam_id = :'e' and student_id = :'s' and action = 'revoked'`, { e: EW, s: B[0] })
  check(hist === 'revoked|ตรวจพบว่ากรอกคะแนนผิดแถว', 'the history keeps the revoke and its reason', hist)
  const rr = await revoke(t1, EW, [B[0]], 'ตรวจพบว่ากรอกคะแนนผิดแถว', r.data.publication_id ? id() : id())
  check(Boolean(rr.error), 'revoking again finds nothing live', rr.error?.message)
}

// ── 16. a failed notice is kept and retried, never duplicated ───────
head('16. notice failure and retry')
{
  const { by } = await detail(EW)
  const r = await publish(t1, EW, [f.roomB], [pubItem(by[B[0]])], { partial: true })
  check(!r.error && r.data.published === 1 && r.data.notices === 1, 'the revoked student is published again (a fresh snapshot, a fresh notice)', JSON.stringify(r.error ?? r.data))
  sql(`create or replace function public.pub_test_boom() returns trigger language plpgsql as $f$ begin if new.recipient_user_id = '${U3}' and new.notification_type = 'exam_scores_published' then raise exception 'pub test failure'; end if; return new; end $f$;
       create trigger pub_test_boom before insert on public.notifications for each row execute function public.pub_test_boom()`)
  const d1 = await deliver(t1, EW)
  check(!d1.error && d1.data.failed === 1 && d1.data.sent === 0 && d1.data.remaining === 1, 'a broken delivery is recorded as failed (and stays in the queue)', JSON.stringify(d1.error ?? d1.data))
  const o1 = sql(`select state || '|' || attempts || '|' || left(last_error, 20) from public.exam_score_publication_outbox where exam_id = :'e' and student_id = :'s' and state = 'failed'`, { e: EW, s: B[0] })
  check(o1.startsWith('failed|1|'), 'the outbox keeps the attempt count and the error', o1)
  sql(`drop trigger pub_test_boom on public.notifications; drop function public.pub_test_boom()`)
  const d2 = await deliver(t1, EW)
  check(!d2.error && d2.data.sent === 1 && d2.data.remaining === 0, 'the retry delivers it', JSON.stringify(d2.error ?? d2.data))
  check(count('notifications', `recipient_user_id = :'u' and notification_type = 'exam_scores_published'`, { u: U3 }) === 1, '…exactly one notification for that student')
}

// ── 17. who may do what ──────────────────────────────────────────────
head('17. every other door is closed')
{
  const { by } = await detail(EW)
  const anyItem = [{ student_id: A[3], fingerprint: 'a'.repeat(32), score: 1, published_version: null }]
  await refused('another teacher reading the publication page', t2.rpc('exam_publication_detail', { p_exam_id: EW }), 'ไม่มีสิทธิ์')
  await refused('another teacher publishing', publish(t2, EW, [f.roomA], anyItem), 'ไม่มีสิทธิ์')
  await refused('another teacher revoking', revoke(t2, EW, [A[0]], 'ไม่ใช่ของครูคนนี้'), 'ไม่มีสิทธิ์')
  await refused('another teacher delivering notices', deliver(t2, EW), 'ไม่มีสิทธิ์')
  await refused('a student reading the publication page', s1.rpc('exam_publication_detail', { p_exam_id: EW }))
  await refused('a student publishing', publish(s1, EW, [f.roomA], anyItem))
  await refused('a student reading the log', s1.rpc('exam_publication_log', { p_exam_id: EW }))
  await refused('signed out: overview', anon.rpc('exam_publication_overview'))
  await refused('signed out: the student door', anon.rpc('my_exam_results'))
  await refused('this teacher publishing the other teacher\'s exam', publish(t1, EX, [f.roomX], anyItem), 'ไม่มีสิทธิ์')
  await refused('publishing into a room that is not in the exam', publish(t1, EW, [f.roomX], [pubItem(by[A[8]])], { partial: true }), 'ไม่อยู่ในรายการสอบ')
  await refused('an archived exam', publish(t1, EA, [f.roomA], anyItem), 'เก็บเข้าคลัง')
  const m2 = await my(s2)
  check(m2.length === 1 && m2[0].exam_id === EW, 'the second student still sees exactly their own one result (nothing of others leaked through the churn)')
  const up = await t1.from('exam_score_publication_items').update({ score: 0 }).eq('exam_id', EW).select('id')
  const del = await t1.from('exam_score_publication_history').delete().eq('exam_id', EW).select('id')
  check((up.error || up.data.length === 0) && (del.error || del.data.length === 0), 'even the owner cannot edit snapshots or delete history through the API')
}

// ── 18. the record cannot be rewritten ───────────────────────────────
head('18. snapshots and history cannot be edited, even by the database owner')
{
  const e1 = sqlFails(`update public.exam_score_publication_items set score = 0 where exam_id = '${EW}'`)
  const e2 = sqlFails(`delete from public.exam_score_publication_items where exam_id = '${EW}'`)
  const e3 = sqlFails(`update public.exam_score_publication_history set new_score = 0 where exam_id = '${EW}'`)
  const e4 = sqlFails(`delete from public.exam_score_publications where exam_id = '${EW}'`)
  const e5 = sqlFails(`truncate public.exam_score_publication_history`)
  check([e1, e2, e3, e4, e5].every(Boolean), 'update, delete and truncate are all refused', [e1, e2, e3, e4, e5].map((x) => x.split('\n')[0]).join(' | '))
}

// ── 19. nothing else changed ─────────────────────────────────────────
head('19. the gradebook, the assignments and the accumulated score never changed')
check(sgsState() === sgsBefore, 'every sgs_scores row (value and timestamp) is exactly as it was before the first publish')
check(submissions() === subBefore, 'assignment_submissions is untouched (rows and scores)')
check(otherNotifications() === noteBefore, 'no notification of any other kind was created')
{
  const grades = await s1.from('assignment_submissions').select('score').limit(50)
  check(!grades.error && grades.data.length === 0, 'the student\'s accumulated score has nothing new: the exam is not in it')
  const studentSgs = await s1.from('sgs_scores').select('*').limit(5)
  check(!studentSgs.error ? studentSgs.data.length === 0 : true, 'sgs_scores still has no student door', studentSgs.error?.message ?? String(studentSgs.data.length))
}

// ── browser ──────────────────────────────────────────────────────────
if (process.env.DB_ONLY !== '1') {
  head('build: the app as teachers and students get it')
  const cache = join(root, 'node_modules/.cache/publication-it')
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
  let browser
  try {
    for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
    browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
    const page = watch(await ctx.newPage(), 'teacher')
    await loginAt(page, '/login', 't1')
    await page.waitForURL(/teacher\/dashboard/, { timeout: 30000 })

    head('browser: the Studio menu leads to the publication list')
    await page.goto(`${WEB}/teacher/exams`)
    await tid(page, 'exam-overview').waitFor({ timeout: 30000 })
    const navLink = page.locator('[data-testid="exam-studio-nav"] a', { hasText: 'เผยแพร่คะแนนสอบ' })
    check(await navLink.count() === 1 && !(await navLink.innerText()).includes('เร็ว ๆ นี้'), 'the Studio menu has "เผยแพร่คะแนนสอบ", open (not "coming soon")')
    await navLink.click()
    await tid(page, 'publist').waitFor({ timeout: 20000 })
    check(new URL(page.url()).pathname === '/teacher/exams/publication', 'the list page is at /teacher/exams/publication', page.url())
    await tid(page, 'publist-exam').first().waitFor({ timeout: 20000 })
    check(await tid(page, 'publist-exam').count() >= 3, 'the list shows this teacher\'s exams (EW, EB2, EA)', String(await tid(page, 'publist-exam').count()))
    await tid(page, 'publist-search').fill('สอบย่อย')
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="publist-exam"]').length === 1, null, { timeout: 10000 })
    check(await sideways(page) === false, 'no sideways scrolling at 1440 px')
    await shot(page, '01-desktop-publication-list.png')

    head('browser: publishing a whole room from the page')
    await tid(page, 'publist-open').first().click()
    await page.waitForURL(new RegExp(`/teacher/exams/${EB2}/publication$`), { timeout: 20000 })
    await tid(page, 'pub-private').waitFor({ timeout: 20000 })
    check((await tid(page, 'pub-private').innerText()).includes('นักเรียน'), 'the page says scores stay hidden until the teacher publishes')
    await tid(page, 'pub-row').first().waitFor({ timeout: 20000 })
    check(await page.locator('[data-testid="pub-row"][data-state="READY_TO_PUBLISH"]').count() === 8, 'all 8 of room B are ready', String(await tid(page, 'pub-row').count()))
    await tid(page, 'pub-choose-ready').click()
    await tid(page, 'pub-publish').click()
    await tid(page, 'pub-confirm-dialog').waitFor({ timeout: 10000 })
    const plan = await tid(page, 'pub-confirm-plan').innerText()
    const noticeText = await tid(page, 'pub-confirm-notice').innerText()
    check(plan.includes('ม.4/2') && noticeText.includes('ครูเผยแพร่ผลสอบแล้ว'), 'the confirmation names the room and shows the exact notice text', plan.slice(0, 200))
    check(count('exam_score_publication_items', `exam_id = :'e'`, { e: EB2 }) === 0, 'opening the confirmation published nothing')
    await shot(page, '02-desktop-publish-confirm.png')
    await tid(page, 'pub-confirm-go').click()
    await tid(page, 'pub-result').waitFor({ timeout: 20000 })
    check(count('exam_score_publication_items', `exam_id = :'e' and ended_at is null`, { e: EB2 }) === 8, 'confirming published the 8 snapshots')
    check((await tid(page, 'pub-result').innerText()).includes('8'), 'the result panel reports the 8', (await tid(page, 'pub-result').innerText()).slice(0, 200))
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="pub-row"][data-state="ALREADY_PUBLISHED"]').length === 8, null, { timeout: 20000 })
    await shot(page, '03-desktop-publish-result.png', { fullPage: true })

    head('browser: the history page')
    await tid(page, 'pub-history-link').click()
    await tid(page, 'publog').waitFor({ timeout: 20000 })
    await tid(page, 'publog-row').first().waitFor({ timeout: 20000 })
    check(await tid(page, 'publog-row').count() === 8, 'the history lists the 8 "เผยแพร่" rows', String(await tid(page, 'publog-row').count()))
    await shot(page, '04-desktop-history.png', { fullPage: true })

    head('browser: other widths')
    await page.goto(`${WEB}/teacher/exams/${EB2}/publication`)
    await tid(page, 'pub-row').first().waitFor({ timeout: 20000 })
    await page.setViewportSize({ width: 1024, height: 768 })
    await sleep(400)
    check(await sideways(page) === false, 'no sideways scrolling at 1024 px')
    await shot(page, '05-desktop-1024.png')

    head('browser: the student sees published scores only — on their own page')
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
    const mp = watch(await m.newPage(), 'student')
    await loginAt(mp, '/student/login', 's1')
    await mp.goto(`${WEB}/student/grades`)
    await tid(mp, 'grade-exams-link').waitFor({ timeout: 20000 })
    await tid(mp, 'grade-exams-link').click()
    await mp.waitForURL(/student\/grades\/exams/, { timeout: 20000 })
    await tid(mp, 'examresults-item').first().waitFor({ timeout: 20000 })
    const items = await tid(mp, 'examresults-item').count()
    const text = await tid(mp, 'student-exam-results').innerText()
    check(items === 1 && text.includes('สอบกลางภาค') && /9 \/ 10/.test(text) && text.includes('คะแนนปรับใหม่'),
      'the linked room-A student sees exactly their one published result (9 / 10, marked as updated)', text.replace(/\s+/g, ' ').slice(0, 300))
    check(!text.includes('สอบย่อย'), 'the room-B exam (EB2) is not theirs and does not appear')
    check(await sideways(mp) === false, 'phone (390 px): no sideways scrolling')
    await shot(mp, '06-mobile-student-exam-results.png', { fullPage: true })
    await mp.goto(`${WEB}/teacher/exams/publication`)
    await sleep(2500)
    check(!new URL(mp.url()).pathname.startsWith('/teacher'), 'a signed-in student who types the teacher address is sent away', mp.url())
    await m.close()

    head('browser: the other teacher is kept out')
    {
      const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } })
      const p2 = watch(await c2.newPage(), 'other-teacher', /status of 400|status of 403|401|42501/)
      await loginAt(p2, '/login', 't2')
      await p2.waitForURL(/teacher\//, { timeout: 45000 })
      await p2.goto(`${WEB}/teacher/exams/${EB2}/publication`)
      await sleep(3000)
      const html = await p2.content()
      check(html.includes('ไม่มีสิทธิ์') && !html.includes('เผยแพร่สอง') && await tid(p2, 'pub-row').count() === 0,
        'another teacher opening the address sees "no permission" and not one student name')
      await shot(p2, '07-desktop-other-teacher.png')
      await c2.close()
    }

    head('browser: after everything')
    check(errors.length === 0, 'no page error and no console error in any window', errors.slice(0, 4).join(' | '))
    check(submissions() === subBefore && sgsState() === sgsBefore, 'assignment_submissions and sgs_scores are still unchanged after the browser run')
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
