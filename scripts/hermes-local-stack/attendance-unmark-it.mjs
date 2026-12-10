#!/usr/bin/env node
// ยกเลิกการเช็คชื่อ รายบุคคล (0046) — end-to-end on the local stack (real Auth, PostgREST, RLS,
// every migration incl. 0046). DEV ONLY, invented data only.
//
//   node scripts/hermes-local-stack/attendance-unmark-it.mjs [screenshot-dir]
//
// Teacher (browser, desktop + phone): today's subject roll call has three marked students; the ⋯
// menu of a marked student offers "ยกเลิกการเช็คชื่อ", an unchecked one does not; choosing it shows
// "ยังไม่เช็ค" at once, auto-saves, and after a reload the student is still "ยังไม่เช็ค". In the
// database only that record is gone. A student can be marked again afterwards.
// API as each user: another teacher, a student account and an anonymous caller cannot clear;
// direct table deletes remove nothing; homeroom / other subjects / other days are untouched.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium, devices } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/attendance-unmark-shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const WEB = 'http://127.0.0.1:54996'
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
const id = () => randomUUID()

// ── fixtures (invented) ──────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const mkUser = async (email, meta) => (await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })).data.user.id
const email = (k) => `au.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ เช็คชื่อ' })
await mkUser(email('t2'), { display_name: 'ครูอีกคน ทดสอบ' })
const U1 = await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนทดสอบ' })

const f = { room: id(), math: id(), sci: id(), s1: id(), s2: id(), s3: id(), s4: id() }
const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values (:'room', :'t1', 'ม.1/9', 'ม.1', '9', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'math', :'t1', 'คณิตศาสตร์ทดสอบ', 'ค21901', '2569', '2'), (:'sci', :'t1', 'วิทยาศาสตร์ทดสอบ', 'ว21901', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'math', :'room'), (:'sci', :'room');
  insert into public.students (id, student_code, number, first_name, last_name, status) values
    (:'s1', '91001', 1, 'กานดา', 'ทดลอง', 'active'), (:'s2', '91002', 2, 'ขจร', 'ทดลอง', 'active'),
    (:'s3', '91003', 3, 'คมสัน', 'ทดลอง', 'active'), (:'s4', '91004', 4, 'งามตา', 'ทดลอง', 'active');
  insert into public.classroom_students (classroom_id, student_id) values (:'room', :'s1'), (:'room', :'s2'), (:'room', :'s3'), (:'room', :'s4');
  update public.students set linked_profile_id = :'u1' where id = :'s1';
  set session_replication_role = origin`, { ...f, t1: T1, u1: U1 })

const client = async (who) => {
  const c = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
  const r = await c.auth.signInWithPassword({ email: email(who), password })
  if (r.error) throw new Error(`${who}: ${r.error.message}`)
  return c
}
const t1 = await client('t1')
const t2 = await client('t2')
const s1 = await client('s1')
const anon = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })

// Today's roll call, saved the normal way (as the teacher, through save_attendance_session):
// math (no คาบ) s1 absent + note, s2 present, s3 late; s4 unchecked. Plus the same students in
// science today and in math yesterday, which must never be touched.
const saveAs = async (c, subject, date, recs) => {
  const r = await c.rpc('save_attendance_session', { p_classroom_id: f.room, p_attendance_date: date, p_records: recs, p_subject_id: subject, p_period_number: null })
  if (r.error) throw new Error(r.error.message)
}
const yesterday = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10)
const three = [
  { student_id: f.s1, status: 'absent', note: 'เช็คผิดคน' },
  { student_id: f.s2, status: 'present', note: null },
  { student_id: f.s3, status: 'late', note: null },
]
await saveAs(t1, f.math, today, three)
await saveAs(t1, f.sci, today, three)
await saveAs(t1, f.math, yesterday, three)
const recordsOf = (subject, date) =>
  sql(`select coalesce(string_agg(st.student_code || ':' || r.status, ',' order by st.student_code), '') from public.attendance_records r
         join public.attendance_sessions s on s.id = r.attendance_session_id join public.students st on st.id = r.student_id
        where s.classroom_id = :'room' and s.subject_id = :'subj' and s.attendance_date = :'d' and s.period_number is null`, { room: f.room, subj: subject, d: date }).replace(/9100/g, 's')
const untouched = () => `${recordsOf(f.sci, today)}|${recordsOf(f.math, yesterday)}`
const untouchedBefore = untouched()
check(recordsOf(f.math, today) === 's1:absent,s2:present,s3:late', 'fixture: today math has s1 absent, s2 present, s3 late; s4 unchecked', recordsOf(f.math, today))

// ── API: who may clear ───────────────────────────────────────────────
head('API — only the classroom/subject teacher can clear')
const args = (ids) => ({ p_classroom_id: f.room, p_attendance_date: today, p_student_ids: ids, p_subject_id: f.math, p_period_number: null })
let r = await t2.rpc('clear_attendance_records', args([f.s1]))
check(r.error && r.error.code === '42501', 'another teacher is refused (42501)', JSON.stringify(r.error ?? r.data))
r = await s1.rpc('clear_attendance_records', args([f.s1]))
check(r.error && r.error.code === '42501', 'a student account (even the linked student) is refused', JSON.stringify(r.error ?? r.data))
r = await anon.rpc('clear_attendance_records', args([f.s1]))
check(r.error, 'an anonymous caller cannot call it', JSON.stringify(r.data))
r = await t1.from('attendance_records').delete().eq('student_id', f.s2).select('student_id')
check(!r.error && (r.data ?? []).length === 0, 'a direct table delete by the owner removes nothing (no DELETE policy)', JSON.stringify(r.error ?? r.data))
r = await t2.from('attendance_records').delete().eq('student_id', f.s2).select('student_id')
check(!r.error && (r.data ?? []).length === 0, 'a direct table delete by another teacher removes nothing')
check(recordsOf(f.math, today) === 's1:absent,s2:present,s3:late', 'after every refused attempt the records are unchanged', recordsOf(f.math, today))

// ── Browser ──────────────────────────────────────────────────────────
const vite = spawn('npx', ['vite', '--port', '54996', '--strictPort', '--host', '127.0.0.1'], { env: { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }, stdio: 'ignore', detached: true })
const browser = await chromium.launch()
try {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(WEB)).ok) break } catch { /* not up yet */ }
    await new Promise((res) => setTimeout(res, 500))
  }
  const consoleErrors = []
  const open = async (ctxOptions, label) => {
    const ctx = await browser.newContext(ctxOptions)
    const page = await ctx.newPage()
    // The local stack has no Realtime service: its websocket 404 is not an app error.
    page.on('console', (m) => { if (m.type() === 'error' && !/\/realtime\/v1\/websocket/.test(m.text())) consoleErrors.push(`${label}: ${m.text().slice(0, 200)}`) })
    page.on('pageerror', (e) => consoleErrors.push(`${label}: ${e.message.slice(0, 200)}`))
    await page.goto(`${WEB}/login`)
    await page.locator('input[type="email"]').fill(email('t1'))
    await page.locator('input[type="password"]').fill(password)
    await page.locator('button[type="submit"]').click()
    await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 })
    await page.goto(`${WEB}/teacher/subjects/${f.math}/classrooms/${f.room}?tab=attendance`)
    await page.getByTestId('attendance-board').waitFor({ timeout: 20000 })
    await page.getByRole('button', { name: /ขจร ทดลอง: มาเรียน/ }).first().waitFor({ timeout: 20000 })
    return { ctx, page }
  }
  const menuItems = async (page, first) => {
    await page.getByRole('button', { name: `ตัวเลือกของ ${first}` }).first().click()
    const items = await page.getByRole('menuitem').allInnerTexts()
    return items.map((t) => t.trim())
  }

  head('Browser (desktop 1440) — undo one mark')
  const { ctx, page } = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }, 'desktop')
  let items = await menuItems(page, 'งามตา')
  check(!items.includes('ยกเลิกการเช็คชื่อ'), 'an unchecked student (s4) has no "ยกเลิกการเช็คชื่อ" in the ⋯ menu', items.join(' / '))
  await page.keyboard.press('Escape')
  await page.mouse.click(5, 5)
  items = await menuItems(page, 'กานดา')
  check(items.includes('ยกเลิกการเช็คชื่อ'), 'a marked student (s1) has "ยกเลิกการเช็คชื่อ" in the ⋯ menu', items.join(' / '))
  await page.screenshot({ path: `${SHOTS}/1-desktop-menu.png` })
  await page.getByRole('menuitem', { name: 'ยกเลิกการเช็คชื่อ' }).click()
  await page.getByRole('button', { name: /กานดา ทดลอง: ยังไม่เช็ค/ }).first().waitFor({ timeout: 5000 })
  check(true, 'the card shows "ยังไม่เช็ค" at once')
  await page.getByText('บันทึกแล้ว').first().waitFor({ timeout: 15000 })
  check(recordsOf(f.math, today) === 's2:present,s3:late', 'auto-saved: only s1\'s record is gone from today\'s math session', recordsOf(f.math, today))
  check(untouched() === untouchedBefore, 'science today and math yesterday are untouched')
  await page.screenshot({ path: `${SHOTS}/2-desktop-after.png` })
  await page.reload()
  await page.getByRole('button', { name: /กานดา ทดลอง: ยังไม่เช็ค/ }).first().waitFor({ timeout: 20000 })
  check(true, 'after a reload s1 is still "ยังไม่เช็ค"')
  // Mark again: the normal save path still works for that student.
  await page.getByRole('button', { name: /กานดา ทดลอง: ยังไม่เช็ค/ }).first().click()
  await page.getByRole('button', { name: /กานดา ทดลอง: มาเรียน/ }).first().waitFor({ timeout: 5000 })
  for (let i = 0; i < 40 && recordsOf(f.math, today) !== 's1:present,s2:present,s3:late'; i++) await new Promise((res) => setTimeout(res, 250))
  check(recordsOf(f.math, today) === 's1:present,s2:present,s3:late', 're-marking after the undo saves normally (s1 มาเรียน)', recordsOf(f.math, today))
  await ctx.close()

  head('Browser (phone) — undo in list view')
  const phone = await open({ ...devices['iPhone 13'] }, 'phone')
  items = await menuItems(phone.page, 'ขจร')
  check(items.includes('ยกเลิกการเช็คชื่อ'), 'phone: the ⋯ menu of a marked student offers "ยกเลิกการเช็คชื่อ"', items.join(' / '))
  await phone.page.screenshot({ path: `${SHOTS}/3-phone-menu.png` })
  await phone.page.getByRole('menuitem', { name: 'ยกเลิกการเช็คชื่อ' }).click()
  await phone.page.getByText('บันทึกแล้ว').first().waitFor({ timeout: 15000 })
  check(recordsOf(f.math, today) === 's1:present,s3:late', 'phone: s2 cleared; s1 and s3 kept', recordsOf(f.math, today))
  const overflow = await phone.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  check(!overflow, 'phone: no horizontal overflow')
  await phone.page.screenshot({ path: `${SHOTS}/4-phone-after.png` })
  await phone.ctx.close()

  check(untouched() === untouchedBefore, 'end: other sessions still untouched')
  check(consoleErrors.length === 0, 'no console errors', consoleErrors.slice(0, 3).join(' | '))
} finally {
  await browser.close()
  try { process.kill(-vite.pid) } catch { /* already gone */ }
}

const failed = results.filter((x) => !x).length
console.log(`\n${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
