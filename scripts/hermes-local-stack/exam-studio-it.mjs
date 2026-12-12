#!/usr/bin/env node
// Smart Exam Studio — Phase 11.1 (exam configuration). DEV ONLY, invented data only.
//
//   scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/exam-studio-it.mjs [screenshot-dir]
//
// Database and API, with real sign-ins: the owner creates/updates an exam only through
// save_exam_session (all-or-nothing, marks must add up, rooms and destination columns must belong
// to the subject); nobody writes the tables directly; another teacher, a student and a signed-out
// visitor read nothing; saving an exam writes no score and no notification.
// Browser, desktop and phone: the sidebar entry "ตรวจข้อสอบ", the twelve Studio entries, creating
// the 40-item / 20-mark + 2-item / 10-mark = 30 example, the total check, the list, editing,
// archiving, and the "not available yet" page of later tools. No sideways overflow at six widths.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/exam-shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54986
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

// ── fixtures (invented) ──────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const mkUser = async (email, meta) => (await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })).data.user.id
const email = (k) => `ex.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ ตรวจข้อสอบ' })
const T2 = await mkUser(email('t2'), { display_name: 'ครูทดสอบ อีกคน' })
const U1 = await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนทดสอบสอบ' })
const f = { roomA: id(), roomB: id(), roomC: id(), roomX: id(), soc: id(), other: id(), t2sub: id(), colA: id(), colB: id(), colC: id(), s1: id() }
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'roomA', :'t1', 'ม.6/1 ทดสอบ', 'ม.6', '1', '2569', '2'), (:'roomB', :'t1', 'ม.6/2 ทดสอบ', 'ม.6', '2', '2569', '2'),
    (:'roomC', :'t1', 'ม.6/3 ทดสอบ', 'ม.6', '3', '2569', '2'), (:'roomX', :'t2', 'ม.5/9 ทดสอบ', 'ม.5', '9', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'soc', :'t1', 'สังคมศึกษาห้องทดสอบ', 'ส33901', '2569', '2'), (:'other', :'t1', 'ประวัติศาสตร์ห้องทดสอบ', 'ส33902', '2569', '2'),
    (:'t2sub', :'t2', 'วิชาของครูอีกคน', 'ท33901', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'soc', :'roomA'), (:'soc', :'roomB'), (:'other', :'roomC'), (:'t2sub', :'roomX');
  insert into public.sgs_score_columns (id, subject_id, classroom_id, label, max_score, position, created_by) values
    (:'colA', :'soc', :'roomA', 'คะแนนกลางภาค', 30, 1, :'t1'), (:'colB', :'soc', :'roomB', 'คะแนนกลางภาค', 20, 1, :'t1'),
    (:'colC', :'other', :'roomC', 'คะแนนกลางภาค', 30, 1, :'t1');
  insert into public.students (id, student_code, number, first_name, last_name) values (:'s1', '63001', 1, 'ทดลอง', 'สอบกลางภาค');
  insert into public.classroom_students (classroom_id, student_id) values (:'roomA', :'s1');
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
  const asked = await s1.from('student_account_link_requests').insert({ student_id: f.s1, requested_by: U1 }).select('id').single()
  if (asked.error) throw new Error(`link: ${asked.error.message}`)
  const ok = await t1.rpc('approve_student_link_request', { p_request_id: asked.data.id })
  if (ok.error) throw new Error(`approve: ${ok.error.message}`)
}
const anon = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
const TABLES = ['exam_sessions', 'exam_sections', 'exam_classrooms', 'exam_audit_log']
const sideEffects = () => sql(`select (select count(*) from public.sgs_scores) || '/' || (select count(*) from public.assignment_submissions) || '/' || (select count(*) from public.notifications)`)

const exam = (over = {}) => ({
  subject_id: f.soc, title: 'สอบกลางภาค (ทดสอบ API)', exam_type: 'midterm', format: 'mixed', academic_year: '2569', semester: '2', exam_date: '2026-12-20',
  max_score: 30, set_labels: ['B', 'A'], note: '',
  sections: [{ kind: 'objective', question_count: 40, max_score: 20, choice_count: 4, choice_style: 'thai' }, { kind: 'written', question_count: 2, max_score: 10, question_scores: [4, 6] }],
  classrooms: [{ classroom_id: f.roomA, sgs_column_id: f.colA }, { classroom_id: f.roomB, sgs_column_id: null }],
  ...over,
})
const save = (c, e) => c.rpc('save_exam_session', { p_exam: e })

// ── database and API ─────────────────────────────────────────────────
head('database: saving through save_exam_session')
const before = sideEffects()
const made = await save(t1, exam())
check(!made.error && typeof made.data === 'string', 'the owner creates an exam (objective 40 items/20 + written 2 items/10 = 30, two rooms)', made.error?.message)
const examId = made.data
{
  const got = await t1.from('exam_sessions').select('max_score, set_labels, status, exam_sections(kind, position, question_count, max_score, choice_count, question_scores), exam_classrooms(classroom_id, sgs_column_id)').eq('id', examId).single()
  const secs = (got.data?.exam_sections ?? []).sort((a, b) => a.position - b.position)
  check(Number(got.data?.max_score) === 30 && got.data.status === 'draft' && got.data.set_labels.join() === 'A,B', 'stored as a draft with full marks 30 and sets A, B (sorted, no duplicates)', JSON.stringify(got.data ?? got.error))
  check(secs.length === 2 && secs[0].kind === 'objective' && secs[0].question_count === 40 && Number(secs[0].max_score) === 20 && secs[0].choice_count === 4 && secs[1].question_scores.map(Number).join() === '4,6', 'both parts stored in order, with the per-question marks of the written part')
  check(got.data.exam_classrooms.length === 2 && got.data.exam_classrooms.find((r) => r.classroom_id === f.roomA)?.sgs_column_id === f.colA, 'two rooms stored; room 1 points at its gradebook column')
}
const refused = async (label, e, contains) => {
  const r = await save(t1, e)
  check(Boolean(r.error) && (!contains || (r.error.message ?? '').includes(contains)), label, r.error ? r.error.message : 'it was accepted')
}
await refused('refused: parts add up to 30 but the exam total says 40', exam({ max_score: 40 }), '30')
await refused('refused: per-question marks do not add up to the part', exam({ sections: [{ kind: 'objective', question_count: 40, max_score: 20, choice_count: 4, choice_style: 'thai' }, { kind: 'written', question_count: 2, max_score: 10, question_scores: [4, 5] }] }), 'รายข้อ')
await refused('refused: format "objective only" with a written part', exam({ format: 'objective' }), 'ปรนัย')
await refused('refused: a room that does not study the subject', exam({ classrooms: [{ classroom_id: f.roomC, sgs_column_id: null }] }), 'ห้องเรียน')
await refused('refused: a destination column of another room', exam({ classrooms: [{ classroom_id: f.roomA, sgs_column_id: f.colB }] }), 'ช่องคะแนน')
await refused('refused: a destination column of another subject', exam({ classrooms: [{ classroom_id: f.roomA, sgs_column_id: f.colC }] }), 'ช่องคะแนน')
await refused('refused: no room', exam({ classrooms: [] }), 'ห้องเรียน')
await refused('refused: 6 choices', exam({ sections: [{ kind: 'objective', question_count: 40, max_score: 20, choice_count: 6, choice_style: 'thai' }, { kind: 'written', question_count: 2, max_score: 10 }] }))
check(Number(sql(`select count(*) from public.exam_sessions where owner_id = :'t'`, { t: T1 })) === 1, 'every refused save left nothing behind (still exactly one exam)')
{
  const upd = await save(t1, exam({ id: examId, title: 'สอบกลางภาค (แก้ไขแล้ว)', classrooms: [{ classroom_id: f.roomA, sgs_column_id: f.colA }] }))
  const rooms = sql(`select count(*) from public.exam_classrooms where exam_id = :'e'`, { e: examId })
  check(!upd.error && upd.data === examId && rooms === '1', 'the owner updates the exam; the removed room is gone, the id is the same', upd.error?.message)
  const bad = await save(t1, exam({ id: examId, max_score: 99 }))
  const title = sql(`select title || '|' || (select count(*) from public.exam_sections where exam_id = :'e') from public.exam_sessions where id = :'e'`, { e: examId })
  check(Boolean(bad.error) && title === 'สอบกลางภาค (แก้ไขแล้ว)|2', 'a refused update changes nothing (title and both parts intact)', title)
}
check(sideEffects() === before, 'saving exams wrote no gradebook score, no assignment score and no notification', `${before} → ${sideEffects()}`)
check(Number(sql(`select count(*) from public.exam_audit_log where exam_id = :'e' and actor_id = :'t'`, { e: examId, t: T1 })) === 2, 'audit log has one row for the creation and one for the update')

head('database: who can read and write')
for (const [who, c] of [['another teacher', t2], ['an approved student', s1], ['a signed-out visitor', anon]]) {
  const seen = []
  for (const t of TABLES) { const r = await c.from(t).select('*'); if ((r.data ?? []).length > 0) seen.push(t) }
  check(seen.length === 0, `${who} reads nothing from the four exam tables`, seen.join(', '))
}
{
  const r = await save(t2, exam({ id: examId }))
  check(Boolean(r.error), 'another teacher cannot update the exam', r.error?.message ?? 'accepted')
  const r2 = await save(t2, exam())
  check(Boolean(r2.error), 'another teacher cannot create an exam in a subject they do not teach', r2.error?.message ?? 'accepted')
  const r3 = await t2.rpc('set_exam_session_status', { p_exam_id: examId, p_status: 'archived' })
  check(Boolean(r3.error), 'another teacher cannot archive it')
  const r4 = await save(s1, exam())
  check(Boolean(r4.error), 'a student cannot create an exam')
  const r5 = await save(anon, exam())
  check(Boolean(r5.error), 'a signed-out visitor cannot call save_exam_session')
}
{
  const ins = await t1.from('exam_sessions').insert({ owner_id: T1, subject_id: f.soc, title: 'x', exam_type: 'quiz', format: 'objective', max_score: 5 })
  const upd = await t1.from('exam_sessions').update({ max_score: 99 }).eq('id', examId).select('id')
  const del = await t1.from('exam_sessions').delete().eq('id', examId).select('id')
  const sec = await t1.from('exam_sections').update({ max_score: 99 }).eq('exam_id', examId).select('id')
  const log = await t1.from('exam_audit_log').delete().eq('exam_id', examId).select('id')
  const still = sql(`select max_score::int || '|' || (select count(*) from public.exam_audit_log where exam_id = :'e') from public.exam_sessions where id = :'e'`, { e: examId })
  check(Boolean(ins.error) && Boolean(upd.error) && Boolean(del.error) && Boolean(sec.error) && Boolean(log.error) && still === '30|2',
    'even the owner cannot insert, update or delete rows directly, nor erase the audit log (writes go through the checked functions)', still)
}
{
  const ready = await t1.rpc('set_exam_session_status', { p_exam_id: examId, p_status: 'ready' })
  const arch = await t1.rpc('set_exam_session_status', { p_exam_id: examId, p_status: 'archived' })
  const edit = await save(t1, exam({ id: examId }))
  check(!ready.error && !arch.error && Boolean(edit.error), 'the owner marks it ready, archives it, and an archived exam refuses edits', edit.error?.message)
  const back = await t1.rpc('set_exam_session_status', { p_exam_id: examId, p_status: 'draft' })
  const bad = await t1.rpc('set_exam_session_status', { p_exam_id: examId, p_status: 'published' })
  check(!back.error && Boolean(bad.error), 'restoring works; an unknown status is refused')
  sql(`delete from public.exam_sessions where id = :'e'`, { e: examId })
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
const sideways = (page) => page.evaluate(() => {
  if (document.documentElement.scrollWidth > window.innerWidth + 1) return true
  for (const el of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(el)
    if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.clientHeight > 200 && el.scrollWidth > el.clientWidth + 1) return true
  }
  return false
})
let browser
try {
  for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
  browser = await chromium.launch()

  head('browser: desktop — create an exam')
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  const page = watch(await ctx.newPage(), 'desktop')
  await loginAt(page, '/login', 't1')
  await page.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
  const entry = page.locator('a:visible', { hasText: 'ตรวจข้อสอบ' }).first()
  await entry.waitFor({ timeout: 15000 })
  check(true, 'the teacher sidebar has a top-level entry "ตรวจข้อสอบ"')
  await entry.click()
  await tid(page, 'exam-overview').waitFor({ timeout: 20000 })
  check(/\/teacher\/exams$/.test(page.url()) && (await page.getByText('Smart Exam Studio').first().isVisible()), 'it opens Smart Exam Studio (ภาพรวม)')
  const labels = await tid(page, 'exam-studio-nav').locator('a').allInnerTexts()
  const want = ['ภาพรวม', 'รายการสอบ', 'สร้างรายการสอบ', 'ออกแบบกระดาษคำตอบ', 'กำหนดเฉลย', 'สแกนข้อสอบ', 'ตรวจข้อเขียน', 'ตรวจทานผล', 'จัดการคะแนน', 'เผยแพร่คะแนนสอบ', 'วิเคราะห์ผลสอบ', 'คลังแม่แบบ', 'ประวัติการตรวจ']
  check(labels.length === 13 && want.every((w, i) => labels[i].includes(w)), 'the Studio lists its thirteen tools in order', labels.join(' | '))
  check(await tid(page, 'exam-privacy-note').isVisible(), 'the overview states that exam scores stay private until the teacher publishes')
  await page.screenshot({ path: `${SHOTS}/01-overview-empty-desktop.png`, fullPage: true })
  await tid(page, 'exam-create-first').click()
  await tid(page, 'exam-editor').waitFor({ timeout: 20000 })

  // press save on the empty form: nothing is saved, problems are listed
  await tid(page, 'exam-save-draft').click()
  await tid(page, 'exam-problems').waitFor({ timeout: 10000 })
  check(/\/teacher\/exams\/new$/.test(page.url()), 'saving an empty form is refused and lists what to fix')

  await tid(page, 'exam-title').fill('สอบกลางภาค สังคมศึกษา ม.6')
  await tid(page, 'exam-subject').selectOption(f.soc)
  check((await tid(page, 'exam-year').inputValue()) === '2569' && (await tid(page, 'exam-semester').inputValue()) === '2', 'term and year are filled in from the subject')
  await tid(page, 'exam-date').fill('2026-12-22')
  await tid(page, 'exam-max').fill('40')
  await tid(page, 'exam-objective-count').fill('40')
  await tid(page, 'exam-objective-max').fill('20')
  await tid(page, 'exam-written-count').fill('2')
  await tid(page, 'exam-written-max').fill('10')
  check((await tid(page, 'exam-objective-each').innerText()).includes('0.5'), 'objective part shows 0.5 marks per item (20 ÷ 40)')
  check((await tid(page, 'exam-total-status').getAttribute('data-ok')) === 'false' && (await tid(page, 'exam-total-status').innerText()).includes('30'), 'total 30 against full marks 40 is flagged before saving')
  await tid(page, 'exam-max').fill('30')
  check((await tid(page, 'exam-total-status').getAttribute('data-ok')) === 'true' && (await tid(page, 'exam-section-total').innerText()) === '30', 'with full marks 30 the parts match')
  await tid(page, 'exam-written-weights').check()
  const boxes = tid(page, 'exam-written-scores').locator('input')
  check((await boxes.count()) === 2 && (await boxes.nth(0).inputValue()) === '5', 'per-question marks open with one box per question, prefilled with the equal share')
  await boxes.nth(0).fill('4')
  check((await tid(page, 'exam-total-status').getAttribute('data-ok')) === 'false', 'per-question marks 4 + 5 ≠ 10 are flagged')
  await boxes.nth(1).fill('6')
  await tid(page, 'exam-set-A').check(); await tid(page, 'exam-set-B').check()
  const rooms = tid(page, 'exam-room')
  check((await rooms.count()) === 2, 'only the two rooms that study this subject are offered', String(await rooms.count()))
  await rooms.nth(0).getByTestId('exam-room-check').check()
  await rooms.nth(1).getByTestId('exam-room-check').check()
  await rooms.nth(0).getByTestId('exam-room-column').selectOption(f.colA)
  await rooms.nth(1).getByTestId('exam-room-column').selectOption(f.colB)
  check((await rooms.nth(1).getByTestId('exam-room-note').innerText()).includes('20'), 'a destination column with different full marks (20 vs 30) is pointed out')
  await page.locator('[data-sonner-toast], [role="status"], [data-testid="toast"]').first().waitFor({ state: 'detached', timeout: 8000 }).catch(() => {})
  await page.screenshot({ path: `${SHOTS}/02-editor-desktop.png`, fullPage: true })
  const beforeUi = sideEffects()
  await tid(page, 'exam-save-ready').click()
  await tid(page, 'exam-list-page').waitFor({ timeout: 20000 })
  const card = tid(page, 'exam-card').first()
  await card.waitFor({ timeout: 15000 })
  const text = await card.innerText()
  check(['สอบกลางภาค สังคมศึกษา ม.6', 'กลางภาค', 'พร้อมใช้งาน', 'ปรนัย 40 ข้อ 20 คะแนน', 'อัตนัย 2 ข้อ 10 คะแนน', 'ชุด A, B', 'ม.6/1 ทดสอบ', 'คะแนนกลางภาค'].every((t) => text.includes(t)),
    'saved; the list shows type, status, parts, sets, rooms and destination columns', text.replace(/\s+/g, ' ').slice(0, 300))
  check(sideEffects() === beforeUi, 'creating the exam from the page wrote no score and no notification')
  await page.screenshot({ path: `${SHOTS}/03-list-desktop.png`, fullPage: true })
  const uiExam = sql(`select id from public.exam_sessions where owner_id = :'t' limit 1`, { t: T1 })

  head('browser: desktop — edit, later tools, archive')
  await card.getByTestId('exam-edit').click()
  await tid(page, 'exam-editor').waitFor({ timeout: 20000 })
  check((await tid(page, 'exam-title').inputValue()) === 'สอบกลางภาค สังคมศึกษา ม.6' && (await tid(page, 'exam-objective-count').inputValue()) === '40'
    && (await tid(page, 'exam-written-scores').locator('input').nth(1).inputValue()) === '6' && (await tid(page, 'exam-set-B').isChecked())
    && (await tid(page, 'exam-room').nth(0).getByTestId('exam-room-column').inputValue()) === f.colA, 'reopening shows every saved value (marks per question, sets, rooms, columns)')
  await tid(page, 'exam-title').fill('สอบกลางภาค สังคมศึกษา ม.6 (ฉบับแก้ไข)')
  await tid(page, 'exam-save-draft').click()
  await tid(page, 'exam-list-page').waitFor({ timeout: 20000 })
  check((await tid(page, 'exam-card').first().innerText()).includes('(ฉบับแก้ไข)'), 'the edit is saved')
  await page.locator('[data-testid="exam-studio-nav"] a', { hasText: 'วิเคราะห์ผลสอบ' }).click()
  await tid(page, 'exam-pending').waitFor({ timeout: 10000 })
  check((await tid(page, 'exam-pending').innerText()).includes('ยังไม่เปิดใช้งาน'), 'a later tool (วิเคราะห์ผลสอบ; the scanner opened in 11.5, ตรวจข้อเขียน in 11.7, จัดการคะแนน in 11.8) says plainly that it is not available yet')
  await page.screenshot({ path: `${SHOTS}/04-pending-desktop.png`, fullPage: true })
  await page.goto(`${WEB}/teacher/exams/list`)
  await tid(page, 'exam-search').fill('ไม่มีคำนี้')
  await tid(page, 'exam-empty').waitFor({ timeout: 10000 })
  await tid(page, 'exam-search').fill('ม.6/2')
  check((await tid(page, 'exam-card').count()) === 1, 'search by room name finds the exam; an unknown word shows the empty state')
  await tid(page, 'exam-archive').first().click()
  await page.getByRole('button', { name: 'เก็บถาวร' }).last().click()
  await tid(page, 'exam-empty').waitFor({ timeout: 15000 })
  check(sql(`select status from public.exam_sessions where id = :'e'`, { e: uiExam }) === 'archived', 'archiving asks first, then removes it from the normal list (the row is kept)')
  await page.goto(`${WEB}/teacher/exams/${uiExam}/edit`)
  await tid(page, 'exam-archived').waitFor({ timeout: 15000 })
  check(true, 'an archived exam cannot be opened for editing')
  await page.goto(`${WEB}/teacher/exams/list`)
  await page.getByRole('radio', { name: /เก็บถาวร/ }).click()
  await tid(page, 'exam-restore').click()
  await page.getByRole('radio', { name: /ทั้งหมด/ }).click()
  await tid(page, 'exam-card').first().waitFor({ timeout: 15000 })
  check(sql(`select status from public.exam_sessions where id = :'e'`, { e: uiExam }) === 'draft', 'restoring brings it back as a draft')
  await page.goto(`${WEB}/teacher/exams`)
  await tid(page, 'exam-recent').waitFor({ timeout: 15000 })
  await page.screenshot({ path: `${SHOTS}/05-overview-desktop.png`, fullPage: true })
  await page.goto(`${WEB}/teacher/exams/00000000-0000-4000-8000-000000000000/edit`)
  await tid(page, 'exam-missing').waitFor({ timeout: 15000 })
  check(true, 'an unknown exam id shows "not found", not an error')
  await ctx.close()

  head('browser: another teacher and a student')
  {
    const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const p2 = watch(await c2.newPage(), 'teacher2')
    await loginAt(p2, '/login', 't2')
    await p2.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
    await p2.goto(`${WEB}/teacher/exams/list`)
    await tid(p2, 'exam-empty').waitFor({ timeout: 15000 })
    await p2.goto(`${WEB}/teacher/exams/${uiExam}/edit`)
    await tid(p2, 'exam-missing').waitFor({ timeout: 15000 })
    check(true, 'another teacher sees an empty list and "not found" for the direct link')
    await c2.close()
    const c3 = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })
    const p3 = watch(await c3.newPage(), 'student')
    await loginAt(p3, '/student/login', 's1')
    await p3.waitForURL(/student\/dashboard/, { timeout: 30000 })
    await p3.goto(`${WEB}/teacher/exams`)
    await p3.waitForTimeout(2500)
    check(!/\/teacher\/exams/.test(p3.url()) && (await tid(p3, 'exam-studio').count()) === 0, 'a student who types the Studio address is sent away', p3.url())
    await c3.close()
  }

  head('browser: phone and six widths')
  const overflow = []
  for (const w of [360, 390, 768, 1024, 1440, 1920]) {
    const c = await browser.newContext({ viewport: { width: w, height: w < 800 ? 800 : 900 }, isMobile: w < 768, hasTouch: w < 768, deviceScaleFactor: w === 390 ? 2 : 1 })
    const p = watch(await c.newPage(), `w${w}`)
    await loginAt(p, '/login', 't1')
    await p.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
    for (const [name, path, ready] of [['overview', '/teacher/exams', 'exam-recent'], ['list', '/teacher/exams/list', 'exam-card'], ['new', '/teacher/exams/new', 'exam-editor'], ['edit', `/teacher/exams/${uiExam}/edit`, 'exam-rooms'], ['pending', '/teacher/exams/analytics', 'exam-pending']]) {
      await p.goto(`${WEB}${path}`)
      await tid(p, ready).first().waitFor({ timeout: 20000 })
      await p.waitForTimeout(300)
      if (await sideways(p)) overflow.push(`${name}@${w}`)
      if (w === 390) await p.screenshot({ path: `${SHOTS}/m-${name}-mobile.png`, fullPage: true })
    }
    if (w === 390) {
      // the twelve entries are all reachable on a phone (the bar scrolls sideways inside itself)
      const last = tid(p, 'exam-studio-nav').locator('a').last()
      await last.scrollIntoViewIfNeeded()
      check(await last.isVisible(), 'on a phone the last Studio entry (ประวัติการตรวจ) can be scrolled into view')
      await p.goto(`${WEB}/teacher/dashboard`)
      await p.getByRole('button', { name: /เมนู/ }).first().click().catch(() => {})
      const inMenu = p.locator('a:visible', { hasText: 'ตรวจข้อสอบ' }).first()
      check(await inMenu.waitFor({ timeout: 8000 }).then(() => true, () => false), 'the phone menu has "ตรวจข้อสอบ"')
    }
    await c.close()
  }
  check(overflow.length === 0, 'no sideways overflow on the Studio pages at 360, 390, 768, 1024, 1440, 1920 px', overflow.join(', '))
  check(errors.length === 0, 'no console or page errors', errors.slice(0, 4).join(' | '))
} finally {
  await browser?.close()
  try { process.kill(-vite.pid) } catch { /* already gone */ }
}
const failed = results.filter((x) => !x).length
console.log(`\n${failed ? 'EXAM STUDIO: PROBLEMS' : 'EXAM STUDIO PASSED'} — ${results.length - failed} of ${results.length} checks · screenshots: ${SHOTS}`)
process.exit(failed ? 1 : 0)
