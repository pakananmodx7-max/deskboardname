#!/usr/bin/env node
// Student Portal V2 — real browser test against the local stack (real Auth, PostgREST, RLS, every
// migration). DEV ONLY, invented data only. Run after `scripts/hermes-local-stack/up.sh`:
//
//   node scripts/hermes-local-stack/student-portal-it.mjs [screenshot-dir]
//
// It seeds one teacher, one classroom, two subjects, two students (one linked to a student account,
// one not), assignments in every state, attendance, lessons (published and draft) and a message;
// signs the student in through the real login page; and checks every Phase 1 page on a desktop and
// a phone, plus what the database refuses to the student.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium, devices } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/student-shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const WEB = 'http://127.0.0.1:54998'
const sql = (statement, vars = {}) => {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it']
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  return execFileSync('psql', args, { input: `${statement};\n`, encoding: 'utf8' }).trim()
}
const results = []
const check = (ok, label, detail = '') => {
  results.push(Boolean(ok))
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok || !detail ? '' : `  → ${detail}`}`)
}
const head = (t) => console.log(`\n── ${t}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ── fixtures (invented) ──────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const mkUser = async (email, meta) => (await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })).data.user.id
const teacher = await mkUser(`sp.teacher.${run}@example.com`, { display_name: 'สมศรี ใจดี' })
const studentEmail = `sp.student.${run}@example.com`
const studentUser = await mkUser(studentEmail, { intended_role: 'student', display_name: 'นักเรียนทดสอบ' })
const pendingEmail = `sp.pending.${run}@example.com`
await mkUser(pendingEmail, { intended_role: 'student', display_name: 'ยังไม่อนุมัติ' })

const id = () => randomUUID()
const f = { room: id(), math: id(), thai: id(), me: id(), other: id(), l1: id(), l2: id() }
const a = Object.fromEntries(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 't1', 't2'].map((k) => [k, id()]))
const today = new Date()
const day = (offset) => { const d = new Date(today); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10) }
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values (:'room', :'t', 'ม.2/3', 'ม.2', '3', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values (:'math', :'t', 'คณิตศาสตร์พื้นฐาน', 'ค22102', '2569', '2'), (:'thai', :'t', 'ภาษาไทย', 'ท22102', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'math', :'room'), (:'thai', :'room');
  insert into public.students (id, student_code, number, first_name, last_name, nickname) values (:'me', '20451', 7, 'ทดลอง', 'เรียนดี', 'ต้นกล้า'), (:'other', '20452', 8, 'สมมติ', 'อีกคน', null);
  insert into public.classroom_students (classroom_id, student_id) values (:'room', :'me'), (:'room', :'other');
  insert into public.assignments (id, subject_id, classroom_id, title, max_score, due_date) values
    (:'m1', :'math', :'room', 'แบบฝึกหัดที่ 1 จำนวนเต็ม', 10, :'d_10'),
    (:'m2', :'math', :'room', 'แบบฝึกหัดที่ 2 เศษส่วน', 10, :'d_8'),
    (:'m3', :'math', :'room', 'ใบงานที่ 3 ทศนิยม', 10, :'d_2'),
    (:'m4', :'math', :'room', 'โจทย์ปัญหาร้อยละ', 20, :'d_1'),
    (:'m5', :'math', :'room', 'โครงงานสถิติ', 20, :'d3'),
    (:'m6', :'math', :'room', 'ใบงานวันกีฬาสี', 5, :'d_5'),
    (:'t1', :'thai', :'room', 'เรียงความเรื่องครอบครัว', 5, :'d_6'),
    (:'t2', :'thai', :'room', 'สรุปเรื่องสั้น', 10, :'d_3');
  insert into public.assignment_submissions (assignment_id, student_id, status, score, reviewed_at) values
    (:'m1', :'me', 'submitted', 8, now() - interval '3 days'),
    (:'m2', :'me', 'submitted', 0, now() - interval '2 days'),
    (:'m3', :'me', 'submitted', null, null),
    (:'m6', :'me', 'excused', null, null),
    (:'t1', :'me', 'late', 5, now() - interval '1 day'),
    (:'t2', :'me', 'missing', null, null),
    (:'m1', :'other', 'submitted', 10, now()),
    (:'m2', :'other', 'submitted', 9, now());
  insert into public.lessons (id, subject_id, classroom_id, title, sort_order, is_published) values (:'l1', :'math', :'room', 'บทที่ 1 จำนวนเต็ม', 1, true), (:'l2', :'math', :'room', 'บทที่ 2 ฉบับร่าง', 2, false);
  insert into public.lesson_resources (lesson_id, resource_type, title, url) values
    (:'l1', 'video', 'คลิปอธิบายจำนวนเต็ม', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
    (:'l1', 'link', 'แบบฝึกออนไลน์เพิ่มเติม', 'https://example.org/integers'),
    (:'l2', 'video', 'คลิปลับของฉบับร่าง', 'https://www.youtube.com/watch?v=aaaaaaaaaaa');
  insert into public.teacher_student_notifications (student_id, teacher_id, title, message) values
    (:'me', :'t', 'สอบย่อยวันศุกร์', 'สัปดาห์นี้มีสอบย่อยเรื่องเศษส่วน ให้ทบทวนแบบฝึกหัดที่ 2 ด้วย');
  set session_replication_role = origin`,
{ ...f, ...a, t: teacher, su: studentUser, d_10: day(-10), d_8: day(-8), d_2: day(-2), d_1: day(-1), d3: day(3), d_5: day(-5), d_6: day(-6), d_3: day(-3) })
// attendance: math 4 sessions (present, present, late, absent), thai 2 (present, leave), homeroom 1 (present),
// and one math session recorded only for the other student (must not count for "me")
const sessions = [['math', -9, 'present'], ['math', -7, 'present'], ['math', -4, 'late'], ['math', -2, 'absent'], ['thai', -6, 'present'], ['thai', -3, 'leave'], [null, -1, 'present']]
for (const [subject, offset, status] of sessions) {
  const sid = id()
  sql(`set session_replication_role = replica;
    insert into public.attendance_sessions (id, classroom_id, subject_id, attendance_date, period_number) values (:'s', :'room', ${subject ? `:'sub'` : 'null'}, :'d', ${subject ? 1 : 'null'});
    insert into public.attendance_records (attendance_session_id, student_id, status) values (:'s', :'me', :'st');
    set session_replication_role = origin`, { s: sid, room: f.room, me: f.me, sub: subject === 'math' ? f.math : f.thai, d: day(offset), st: status })
}
const lone = id()
sql(`set session_replication_role = replica;
  insert into public.attendance_sessions (id, classroom_id, subject_id, attendance_date, period_number) values (:'s', :'room', :'sub', :'d', 2);
  insert into public.attendance_records (attendance_session_id, student_id, status) values (:'s', :'other', 'absent');
  set session_replication_role = origin`, { s: lone, room: f.room, other: f.other, sub: f.math, d: day(-2) })

// the real linking flow: the student asks, the teacher approves (existing RLS + RPC)
const student = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
await student.auth.signInWithPassword({ email: studentEmail, password })
const asked = await student.from('student_account_link_requests').insert({ student_id: f.me, requested_by: studentUser }).select('id').single()
if (asked.error) throw new Error(`link request: ${asked.error.message}`)
const teacherClient = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
await teacherClient.auth.signInWithPassword({ email: `sp.teacher.${run}@example.com`, password })
const approved = await teacherClient.rpc('approve_student_link_request', { p_request_id: asked.data.id })
if (approved.error) throw new Error(`approve: ${approved.error.message}`)

// ── database: what the student may and may not do (RLS, not the UI) ──
head('database — the student sees only their own rows, and cannot write scores or attendance')
const subs = (await student.from('assignment_submissions').select('student_id, score')).data ?? []
check(subs.length === 6 && subs.every((s) => s.student_id === f.me), `own submissions only (${subs.length} rows, never the classmate's)`)
const studs = (await student.from('students').select('id')).data ?? []
check(studs.length === 1 && studs[0].id === f.me, 'students: only my own row')
const att = (await student.from('attendance_records').select('student_id')).data ?? []
check(att.length === 7 && att.every((r) => r.student_id === f.me), `attendance: only my own records (${att.length})`)
const sgs = await student.from('sgs_scores').select('id')
check(!sgs.error && sgs.data.length === 0, 'the teacher\'s SGS score sheet is not readable')
const draft = (await student.from('lessons').select('id, is_published')).data ?? []
check(draft.length === 1 && draft[0].id === f.l1, 'only the published lesson is readable (the draft is not)')
const draftRes = (await student.from('lesson_resources').select('title')).data ?? []
check(!draftRes.some((r) => r.title.includes('ฉบับร่าง')), 'the draft lesson\'s material is not readable')
await student.from('assignment_submissions').update({ score: 10 }).eq('assignment_id', a.m2).eq('student_id', f.me)
check(sql(`select score from public.assignment_submissions where assignment_id = :'a' and student_id = :'s'`, { a: a.m2, s: f.me }) === '0', 'a score cannot be changed by the student (still 0)')
const insAtt = await student.from('attendance_records').insert({ attendance_session_id: lone, student_id: f.me, status: 'present' })
check(!!insAtt.error, 'attendance cannot be written by the student')
const otherNote = await student.from('assignment_submissions').select('score').eq('student_id', f.other)
check((otherNote.data ?? []).length === 0, 'asking for the classmate\'s scores by id returns nothing (no IDOR)')

// ── browser ──────────────────────────────────────────────────────────
const vite = spawn('npx', ['vite', '--port', '54998', '--strictPort', '--host', '127.0.0.1'], { env: { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }, stdio: 'ignore', detached: true })
let browser
try {
  for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
  browser = await chromium.launch()
  const login = async (page, email) => {
    await page.goto(`${WEB}/student/login`)
    await page.locator('input[type="email"]').fill(email)
    await page.locator('input[type="password"]').fill(password)
    await page.locator('form button[type="submit"]').click()
  }

  head('a student whose link is not approved never reaches the portal')
  const pctx = await browser.newContext({ viewport: { width: 1280, height: 860 } })
  const pp = await pctx.newPage()
  await login(pp, pendingEmail)
  await pp.waitForURL(/student\/(pending|link-account)/, { timeout: 30000 }).catch(() => undefined)
  await pp.goto(`${WEB}/student/grades`)
  await pp.waitForTimeout(2500)
  check(/student\/(pending|link-account)/.test(pp.url()), `an unapproved account is sent away from /student/grades (${new URL(pp.url()).pathname})`)
  await pctx.close()

  head('desktop')
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message.slice(0, 200)))
  await login(page, studentEmail)
  await page.waitForURL(/student\/dashboard/, { timeout: 30000 })
  await page.getByTestId('student-dashboard').waitFor()
  await page.getByTestId('stat-score').waitFor({ timeout: 20000 })
  await page.waitForTimeout(1200)
  const nav = await page.getByTestId('student-sidebar').innerText()
  check(['หน้าหลัก', 'ห้องเรียนของฉัน', 'คลังการเรียนรู้', 'งานของฉัน', 'ผลการเรียน', 'การเข้าเรียน', 'การแจ้งเตือน', 'โปรไฟล์'].every((l) => nav.includes(l)), 'the sidebar has the eight menus')
  const welcome = await page.getByTestId('welcome').innerText()
  check(welcome.includes('ทดลอง เรียนดี') && welcome.includes('ม.2/3') && welcome.includes('ภาคเรียนที่ 2') && welcome.includes('2569'), 'welcome: name, class and term from the records')
  const score = await page.getByTestId('stat-score').innerText()
  check(/13\s*\/\s*90/.test(score) && score.includes('52%'), `score card: 8 + 0 + 5 = 13 out of every assignment's full marks (90); from marked work 13 / 25 = 52% (${score.replace(/\n/g, ' ')})`)
  const attCard = await page.getByTestId('stat-attendance').innerText()
  check(attCard.includes('57.1%') && attCard.includes('4 จาก 7'), `attendance card: present 4 of 7 recorded (${attCard.replace(/\n/g, ' ')})`)
  const pending = await page.getByTestId('stat-pending').innerText()
  check(/^งานที่ยังไม่ส่ง\s*3/.test(pending) && pending.includes('เลยกำหนดแล้ว 2'), `pending: m4 (overdue), m5 (upcoming), t2 (missing, overdue) — excused not counted (${pending.replace(/\n/g, ' ')})`)
  check((await page.getByTestId('course-card').count()) === 2, 'two course cards')
  await page.getByTestId('latest-material').first().waitFor({ timeout: 20000 })
  check((await page.getByTestId('latest-materials').innerText()).includes('คลิปอธิบายจำนวนเต็ม') && !(await page.getByTestId('latest-materials').innerText()).includes('ฉบับร่าง'), 'latest materials: the published clip, never the draft')
  check((await page.getByTestId('announcements').innerText()).includes('สอบย่อยวันศุกร์'), 'the teacher\'s message is shown')
  await page.screenshot({ path: `${SHOTS}/desktop-dashboard.png`, fullPage: true })

  await page.goto(`${WEB}/student/assignments`)
  await page.getByTestId('work-list').waitFor({ timeout: 20000 })
  check((await page.getByTestId('work-row').count()) === 3, 'งานของฉัน → ต้องส่ง: 3')
  await page.getByRole('radio', { name: /ทั้งหมด/ }).click()
  check((await page.getByTestId('work-row').count()) === 8, 'งานของฉัน → ทั้งหมด: 8')
  await page.screenshot({ path: `${SHOTS}/desktop-work.png`, fullPage: true })

  await page.goto(`${WEB}/student/grades`)
  await page.getByTestId('grade-total').waitFor({ timeout: 20000 })
  const states = await page.getByTestId('grade-row').evaluateAll((rows) => rows.map((r) => `${r.querySelector('td')?.textContent}|${r.getAttribute('data-state')}|${r.querySelectorAll('td')[2]?.textContent}`))
  check(states.some((s) => s.startsWith('แบบฝึกหัดที่ 2') && s.includes('|scored|') && s.includes('0 / 10')), 'a score of 0 shows as 0 / 10 (scored)')
  check(states.some((s) => s.startsWith('ใบงานที่ 3') && s.includes('|awaiting|') && s.includes('— / 10')), 'turned in, not marked: "รอตรวจ", never 0')
  check(states.some((s) => s.startsWith('ใบงานวันกีฬาสี') && s.includes('|excused|')), 'excused work is shown as excused')
  check((await page.getByTestId('grade-marked').innerText()).includes('52%'), 'from marked work: 13 / (10 + 10 + 5) = 52%')
  check((await page.getByTestId('grade-note').innerText()).includes('กลางภาค'), 'the page says midterm/final and weighting are not shown (teacher-only)')
  await page.screenshot({ path: `${SHOTS}/desktop-grades.png`, fullPage: true })

  await page.goto(`${WEB}/student/attendance`)
  await page.getByTestId('att-rate').waitFor({ timeout: 20000 })
  check((await page.getByTestId('att-rate').innerText()).includes('57.1%') && (await page.getByTestId('att-absent').innerText()).includes('1'), 'attendance page: rate 57.1%, absent 1 (the classmate-only session is not counted)')
  const bySubject = await page.getByTestId('att-by-subject').innerText()
  check(bySubject.includes('คณิตศาสตร์พื้นฐาน') && bySubject.includes('ภาษาไทย') && bySubject.includes('ประจำห้อง'), 'per subject, with homeroom sessions')
  await page.screenshot({ path: `${SHOTS}/desktop-attendance.png`, fullPage: true })

  await page.goto(`${WEB}/student/library`)
  await page.getByTestId('library-list').waitFor({ timeout: 20000 })
  check((await page.getByTestId('library-item').count()) === 2, 'library: the two published materials only')
  await page.screenshot({ path: `${SHOTS}/desktop-library.png`, fullPage: true })

  await page.goto(`${WEB}/student/notifications`)
  await page.getByTestId('notification-row').first().waitFor({ timeout: 20000 })
  await page.waitForTimeout(1000)
  const rows = await page.getByTestId('notification-row').count()
  const unreadRows = await page.locator('[data-testid="notification-row"][data-unread]').count()
  const bell = (await page.getByTestId('notification-badge').first().innerText().catch(() => '0')).trim()
  const side = (await page.getByTestId('student-sidebar').getByTestId('nav-unread').innerText().catch(() => '0')).trim()
  check(rows >= 2 && (await page.locator('[data-testid="notification-row"][data-origin="message"]').count()) === 1, `notifications page lists the combined feed (${rows} rows, incl. the teacher message)`)
  check(bell === String(unreadRows) && side === String(unreadRows), `bell (${bell}), menu badge (${side}) and page (${unreadRows} unread) agree`)
  await page.screenshot({ path: `${SHOTS}/desktop-notifications.png`, fullPage: true })
  await page.locator('[data-testid="notification-row"][data-origin="message"]').click()
  await page.waitForTimeout(1500)
  check(page.url().endsWith('/student/notifications'), 'opening a teacher message stays on the page')
  check(sql(`select read_at is not null from public.teacher_student_notifications where student_id = :'s'`, { s: f.me }) === 't', 'opening a message marks it read (existing RPC)')

  await page.goto(`${WEB}/student/profile`)
  await page.getByTestId('student-profile').waitFor({ timeout: 20000 })
  check((await page.getByTestId('student-profile').innerText()).includes('20451') && (await page.getByTestId('student-profile').innerText()).includes(studentEmail), 'profile: student code and sign-in email')
  await page.screenshot({ path: `${SHOTS}/desktop-profile.png`, fullPage: true })

  await page.goto(`${WEB}/teacher/dashboard`)
  await page.waitForTimeout(2500)
  check(!/\/teacher\//.test(new URL(page.url()).pathname), `a student account cannot open the teacher area (${new URL(page.url()).pathname})`)
  await ctx.close()

  head('phone')
  const mctx = await browser.newContext({ ...devices['iPhone 13'] })
  const m = await mctx.newPage()
  await login(m, studentEmail)
  await m.waitForURL(/student\/dashboard/, { timeout: 30000 })
  await m.getByTestId('stat-score').waitFor({ timeout: 20000 })
  await m.waitForTimeout(1200)
  check(await m.getByTestId('student-bottom-nav').isVisible() && !(await m.getByTestId('student-sidebar').isVisible()), 'phone: bottom bar, no sidebar')
  check(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'phone: nothing scrolls sideways')
  await m.screenshot({ path: `${SHOTS}/phone-dashboard.png`, fullPage: true })
  await m.getByTestId('student-more').click()
  await m.getByTestId('student-more-sheet').waitFor()
  check((await m.getByTestId('student-more-sheet').innerText()).includes('คลังการเรียนรู้') && (await m.getByTestId('student-more-sheet').innerText()).includes('โปรไฟล์'), 'phone: "เพิ่มเติม" holds the other four menus')
  await m.screenshot({ path: `${SHOTS}/phone-more.png` })
  await m.getByTestId('student-more-sheet').getByText('การเข้าเรียน').click()
  await m.getByTestId('att-rate').waitFor({ timeout: 20000 })
  await m.screenshot({ path: `${SHOTS}/phone-attendance.png`, fullPage: true })
  await m.goto(`${WEB}/student/grades`)
  await m.getByTestId('grade-total').waitFor({ timeout: 20000 })
  check(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'phone grades: nothing scrolls sideways (the table scrolls inside its card)')
  await m.screenshot({ path: `${SHOTS}/phone-grades.png`, fullPage: true })
  await mctx.close()
} finally {
  await browser?.close()
  try { process.kill(-vite.pid) } catch { /* gone */ }
}
const passed = results.filter(Boolean).length
console.log(`\n${passed === results.length ? 'STUDENT PORTAL PASSED' : 'STUDENT PORTAL FAILED'} — ${passed} of ${results.length} checks · screenshots: ${SHOTS}`)
process.exit(passed === results.length ? 0 : 1)
