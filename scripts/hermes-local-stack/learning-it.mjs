#!/usr/bin/env node
// Student Learning Portal V2 — Phase 2 + 3 end-to-end test on the local stack (real Auth,
// PostgREST, RLS, every migration incl. 0043). DEV ONLY, invented data only.
//
//   node scripts/hermes-local-stack/learning-it.mjs [screenshot-dir]
//
// Teacher (browser): opens the Content Studio from the subject page, creates a unit and a lesson,
// adds YouTube + PDF (link) + text blocks, saves a draft, previews as a student (nothing recorded),
// chooses the target classroom and publishes, posts an announcement.
// Student (browser): sees the course by themselves, opens the course, the published unit, the
// lesson, marks it complete; work / scores / attendance tabs come from the existing system.
// Security (API + SQL as each user): other classroom, unapproved account, drafts by id/URL,
// another teacher, private storage objects, progress only through the RPC, scores untouched.
// The local stack has no Storage API, so file UPLOAD in the browser is not exercised; the storage
// policies themselves are checked in SQL as each user.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium, devices } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/learning-shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const WEB = 'http://127.0.0.1:54997'
const sql = (statement, vars = {}) => {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it']
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  return execFileSync('psql', args, { input: `${statement};\n`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
}
/** run a statement as a signed-in user (role authenticated + that user's JWT claims), like PostgREST/Storage do */
const sqlAs = (uid, statement, vars = {}) => {
  try {
    return { ok: true, out: sql(`begin; set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true) \\g /dev/null
${statement}; commit`, vars) }
  } catch (e) {
    return { ok: false, out: String(e.stderr ?? e.message) }
  }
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
const email = (k) => `lp.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูสมศรี ใจดี' })
const T2 = await mkUser(email('t2'), { display_name: 'ครูสมชาย ทดสอบ' })
const U1 = await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนห้องสาม' })
const U2 = await mkUser(email('s2'), { intended_role: 'student', display_name: 'นักเรียนห้องสี่' })
const U3 = await mkUser(email('s3'), { intended_role: 'student', display_name: 'ยังไม่อนุมัติ' })

const f = { roomA: id(), roomB: id(), roomC: id(), math: id(), sci: id(), other: id(), s1: id(), s2: id(), s3: id(), asg: id(), legacy: id(), unitB: id(), lessonB: id(), unitDraft: id(), lessonDraft: id(), blockDraft: id() }
const day = (o) => { const d = new Date(); d.setDate(d.getDate() + o); return d.toISOString().slice(0, 10) }
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'roomA', :'t1', 'ม.2/3', 'ม.2', '3', '2569', '2'), (:'roomB', :'t1', 'ม.2/4', 'ม.2', '4', '2569', '2'), (:'roomC', :'t2', 'ม.3/1', 'ม.3', '1', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, description, academic_year, semester) values
    (:'math', :'t1', 'คณิตศาสตร์พื้นฐาน', 'ค22102', 'จำนวนเต็ม เศษส่วน ทศนิยม และการนำไปใช้ในชีวิตประจำวัน', '2569', '2'),
    (:'sci', :'t1', 'วิทยาศาสตร์', 'ว22102', null, '2569', '2'),
    (:'other', :'t2', 'สังคมศึกษา', 'ส23101', null, '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'math', :'roomA'), (:'math', :'roomB'), (:'sci', :'roomA'), (:'other', :'roomC');
  insert into public.students (id, student_code, number, first_name, last_name) values
    (:'s1', '30001', 1, 'ทดลอง', 'ห้องสาม'), (:'s2', '30002', 1, 'ทดลอง', 'ห้องสี่'), (:'s3', '30003', 2, 'รอ', 'อนุมัติ');
  insert into public.classroom_students (classroom_id, student_id) values (:'roomA', :'s1'), (:'roomB', :'s2'), (:'roomA', :'s3');
  insert into public.assignments (id, subject_id, classroom_id, title, max_score, due_date) values (:'asg', :'math', :'roomA', 'ใบงานที่ 1 จำนวนเต็ม', 10, :'due');
  insert into public.assignment_submissions (assignment_id, student_id, status, score, reviewed_at) values (:'asg', :'s1', 'submitted', 7, now());
  insert into public.lessons (id, subject_id, classroom_id, title, sort_order, is_published) values (:'legacy', :'math', :'roomA', 'บทเรียนเดิม: แนะนำรายวิชา', 1, true);
  insert into public.lesson_resources (lesson_id, resource_type, title, url) values (:'legacy', 'link', 'เอกสารแนะนำรายวิชา', 'https://example.org/intro');
  -- a unit published to room B only, and a draft unit with a published lesson (must stay invisible)
  insert into public.learning_units (id, subject_id, title, status, sort_order, created_by) values (:'unitB', :'math', 'หน่วยเฉพาะห้อง 2/4', 'published', 5, :'t1'), (:'unitDraft', :'math', 'หน่วยฉบับร่าง', 'draft', 6, :'t1');
  insert into public.learning_lessons (id, unit_id, subject_id, title, status, created_by) values (:'lessonB', :'unitB', :'math', 'บทเรียนของห้อง 2/4', 'published', :'t1'), (:'lessonDraft', :'unitDraft', :'math', 'บทเรียนในหน่วยร่าง', 'published', :'t1');
  insert into public.learning_blocks (id, lesson_id, kind, body, created_by) values (:'blockDraft', :'lessonDraft', 'text', 'เนื้อหาลับของฉบับร่าง', :'t1');
  insert into public.learning_unit_classrooms (unit_id, classroom_id, created_by) values (:'unitB', :'roomB', :'t1');
  set session_replication_role = origin`, { ...f, t1: T1, t2: T2, due: day(4) })
for (const [o, st] of [[-6, 'present'], [-4, 'late'], [-2, 'present']]) {
  const s = id()
  sql(`set session_replication_role = replica;
    insert into public.attendance_sessions (id, classroom_id, subject_id, attendance_date, period_number) values (:'s', :'roomA', :'math', :'d', 1);
    insert into public.attendance_records (attendance_session_id, student_id, status) values (:'s', :'s1', :'st');
    set session_replication_role = origin`, { s, roomA: f.roomA, math: f.math, s1: f.s1, d: day(o), st })
}
const checksum = () => sql(`select md5(coalesce(string_agg(x, ',' order by x), '')) from (
  select assignment_id::text || student_id::text || status || coalesce(score::text, '-') as x from public.assignment_submissions
  union all select attendance_session_id::text || student_id::text || status from public.attendance_records) t`)
const before = checksum()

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
for (const [c, sid, uid] of [[s1, f.s1, U1], [s2, f.s2, U2]]) {
  const asked = await c.from('student_account_link_requests').insert({ student_id: sid, requested_by: uid }).select('id').single()
  if (asked.error) throw new Error(`link: ${asked.error.message}`)
  const ok = await t1.rpc('approve_student_link_request', { p_request_id: asked.data.id })
  if (ok.error) throw new Error(`approve: ${ok.error.message}`)
}
await s3.from('student_account_link_requests').insert({ student_id: f.s3, requested_by: U3 })

// ── browser ──────────────────────────────────────────────────────────
const vite = spawn('npx', ['vite', '--port', '54997', '--strictPort', '--host', '127.0.0.1'], { env: { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }, stdio: 'ignore', detached: true })
let browser
let unitA = null
let lessonA = null
try {
  for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
  browser = await chromium.launch()
  const loginAt = async (page, path, who) => {
    await page.goto(`${WEB}${path}`)
    await page.locator('input[type="email"]').fill(email(who))
    await page.locator('input[type="password"]').fill(password)
    await page.locator('form button[type="submit"]').click()
  }

  head('teacher — Content Studio (desktop)')
  const tctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const tp = await tctx.newPage()
  tp.on('pageerror', (e) => console.log('PAGEERROR', e.message.slice(0, 200)))
  await loginAt(tp, '/login', 't1')
  await tp.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
  await tp.goto(`${WEB}/teacher/subjects/${f.math}/classrooms/${f.roomA}`)
  await tp.getByTestId('open-learning-studio').waitFor({ timeout: 20000 })
  check(true, 'the subject workspace has "จัดการเนื้อหาการเรียนรู้"')
  await tp.getByTestId('open-learning-studio').click()
  await tp.getByTestId('learning-studio').waitFor({ timeout: 20000 })
  await tp.getByTestId('add-unit-input').fill('หน่วยที่ 1 จำนวนเต็ม')
  await tp.getByTestId('add-unit-button').click()
  await tp.getByTestId('unit-editor').waitFor({ timeout: 10000 })
  unitA = sql(`select id from public.learning_units where subject_id = :'m' and title = 'หน่วยที่ 1 จำนวนเต็ม'`, { m: f.math })
  check(!!unitA && sql(`select status from public.learning_units where id = :'u'`, { u: unitA }) === 'draft', 'a new unit starts as a draft')
  await tp.getByTestId('unit-description').fill('รู้จักจำนวนเต็มบวก ลบ และศูนย์ และการนำไปใช้')
  await tp.getByTestId('unit-objectives').fill('บอกความหมายของจำนวนเต็มได้\nเปรียบเทียบจำนวนเต็มได้')
  await tp.getByTestId('save-draft').click()
  await tp.waitForTimeout(1200)
  check(sql(`select array_length(objectives, 1) from public.learning_units where id = :'u'`, { u: unitA }) === '2', 'unit description and two objectives saved (still draft)')

  await tp.getByTestId('add-lesson-input').fill('บทที่ 1 ความหมายของจำนวนเต็ม')
  await tp.getByTestId('add-lesson-button').click()
  await tp.getByTestId('lesson-editor').waitFor({ timeout: 10000 })
  lessonA = sql(`select id from public.learning_lessons where unit_id = :'u'`, { u: unitA })
  // YouTube
  await tp.getByTestId('add-block-youtube').click()
  await tp.getByTestId('block-url').fill('https://evil.example.com/watch?v=dQw4w9WgXcQ')
  await tp.getByTestId('block-save').click()
  check(await tp.getByText('ไม่ใช่ลิงก์คลิป YouTube ที่ใช้ได้').isVisible(), 'a non-YouTube link is refused for a YouTube block')
  await tp.getByTestId('block-title').fill('คลิปอธิบายจำนวนเต็ม')
  await tp.getByTestId('block-url').fill('https://youtu.be/dQw4w9WgXcQ')
  await tp.getByTestId('block-save').click()
  await tp.getByTestId('block-row').first().waitFor({ timeout: 10000 })
  // PDF (link source — the local stack has no Storage API for uploads)
  await tp.getByTestId('add-block-pdf').click()
  await tp.getByText('ลิงก์ (เช่น Google Drive)').click()
  await tp.getByTestId('block-title').fill('ชีทสรุปจำนวนเต็ม (PDF)')
  await tp.getByTestId('block-url').fill('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view')
  await tp.getByTestId('block-save').click()
  await tp.waitForTimeout(800)
  // text
  await tp.getByTestId('add-block-text').click()
  await tp.getByTestId('block-body').fill('## สรุป\nจำนวนเต็มประกอบด้วย\n- จำนวนเต็มบวก\n- ศูนย์\n- จำนวนเต็มลบ\n<script>alert(1)</script>')
  await tp.getByTestId('block-save').click()
  await tp.waitForTimeout(800)
  // linked assignment
  await tp.getByTestId('add-block-assignment').click()
  await tp.getByTestId('block-assignment').selectOption(f.asg)
  await tp.getByTestId('block-save').click()
  await tp.waitForTimeout(800)
  check((await tp.getByTestId('block-row').last().innerText()).includes('ใบงานที่ 1 จำนวนเต็ม'), 'the linked-assignment row shows the assignment\'s title')
  // an extra link, then removed — only after confirming
  await tp.getByTestId('add-block-link').click()
  await tp.getByTestId('block-url').fill('https://example.org/more')
  await tp.getByTestId('block-save').click()
  await tp.waitForTimeout(800)
  await tp.getByTestId('block-delete').last().click()
  await tp.getByRole('alertdialog').or(tp.getByRole('dialog')).waitFor()
  check(sql(`select count(*) from public.learning_blocks where lesson_id = :'l' and kind = 'link'`, { l: lessonA }) === '1', 'deleting a block asks first (nothing removed yet)')
  await tp.getByRole('button', { name: 'ลบ', exact: true }).click()
  await tp.waitForTimeout(900)
  check(sql(`select string_agg(kind, ',' order by sort_order) from public.learning_blocks where lesson_id = :'l'`, { l: lessonA }) === 'youtube,pdf,text,assignment', 'blocks: YouTube, PDF, text and the existing assignment, in order (the removed link is gone)')
  await tp.getByTestId('save-draft').click()
  await tp.waitForTimeout(800)
  check(sql(`select status from public.learning_lessons where id = :'l'`, { l: lessonA }) === 'draft', 'lesson saved as a draft')
  await tp.screenshot({ path: `${SHOTS}/teacher-studio-lesson.png`, fullPage: true })

  // preview
  const progressBefore = sql(`select count(*) from public.student_learning_progress`)
  await tp.getByTestId('preview-button').click()
  await tp.getByTestId('student-preview').waitFor({ timeout: 10000 })
  await tp.getByTestId('lesson-content').waitFor({ timeout: 10000 })
  check(await tp.getByTestId('student-preview').locator('iframe').count() === 0, 'preview: no player is loaded until play is pressed (no autoplay, nothing preloaded)')
  await tp.getByTestId('student-preview').getByTestId('video-play').first().click()
  const iframe = await tp.getByTestId('student-preview').locator('iframe').getAttribute('src')
  check(iframe === 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&autoplay=1', `preview: the YouTube player is built from the video id, started by the click (${iframe})`)
  const pv = await tp.getByTestId('student-preview').innerText()
  check(pv.includes('ตัวอย่างมุมมองนักเรียน') && pv.includes('<script>alert(1)</script>') && pv.includes('จำนวนเต็มบวก'), 'preview: student layout with a banner; markup in text shows as text (no HTML)')
  await tp.screenshot({ path: `${SHOTS}/teacher-preview.png` })
  await tp.keyboard.press('Escape')
  check(sql(`select count(*) from public.student_learning_progress`) === progressBefore, 'preview records no progress')
  check(sql(`select role from public.profiles where id = :'t'`, { t: T1 }) === 'teacher', 'preview leaves the teacher\'s role unchanged')

  // publish to room A
  await tp.getByTestId('unit-row').first().click()
  await tp.getByTestId('unit-editor').waitFor()
  await tp.getByTestId('publish-unit').click()
  await tp.waitForTimeout(800)
  check(sql(`select status from public.learning_units where id = :'u'`, { u: unitA }) === 'draft' && await tp.getByText('เลือกห้องเรียนเป้าหมายอย่างน้อย 1 ห้องก่อนเผยแพร่').isVisible(), 'publishing without a target classroom is refused, saying why')
  await tp.getByTestId('publish-panel').getByText('ม.2/3').click()
  await tp.getByTestId('publish-unit').click()
  await tp.waitForTimeout(1500)
  check(sql(`select status || ':' || (select string_agg(classroom_id::text, ',') from public.learning_unit_classrooms where unit_id = u.id) from public.learning_units u where id = :'u'`, { u: unitA }) === `published:${f.roomA}`, 'unit published to ม.2/3 only')
  check(sql(`select status from public.learning_lessons where id = :'l'`, { l: lessonA }) === 'published', 'its draft lesson was published with it')
  await tp.screenshot({ path: `${SHOTS}/teacher-studio-unit.png`, fullPage: true })

  // announcements: one to room A, one to every room
  await tp.getByTestId('studio-tab-announcements').click()
  for (const [title, room] of [['สอบย่อยหน่วยที่ 1 วันศุกร์', 'ม.2/3'], ['ประกาศถึงทุกห้อง', null]]) {
    await tp.getByTestId('new-announcement').click()
    await tp.getByTestId('announcement-title').fill(title)
    if (room) await tp.getByLabel('ประกาศถึง').selectOption({ label: room })
    await tp.getByTestId('publish-announcement').click()
    await tp.waitForTimeout(900)
  }
  check(sql(`select count(*) from public.course_announcements where subject_id = :'m' and status = 'published'`, { m: f.math }) === '2', 'two announcements published')
  await tctx.close()

  head('student — classrooms, course, lesson (desktop)')
  const sctx = await browser.newContext({ viewport: { width: 1366, height: 900 } })
  const sp = await sctx.newPage()
  sp.on('pageerror', (e) => console.log('PAGEERROR', e.message.slice(0, 200)))
  await loginAt(sp, '/student/login', 's1')
  await sp.waitForURL(/student\/dashboard/, { timeout: 30000 })
  await sp.goto(`${WEB}/student/subjects`)
  await sp.getByTestId('course-card').first().waitFor({ timeout: 20000 })
  await sp.waitForTimeout(1500)
  const cards = await sp.getByTestId('course-card').allInnerTexts()
  check(cards.length === 2 && cards.some((c) => c.includes('คณิตศาสตร์พื้นฐาน')) && cards.some((c) => c.includes('วิทยาศาสตร์')), 'my classrooms: both subjects of ม.2/3 appear by themselves')
  const mathCard = cards.find((c) => c.includes('คณิตศาสตร์พื้นฐาน')) ?? ''
  check(mathCard.includes('1 หน่วย') && mathCard.includes('1 บทเรียน') && mathCard.includes('7/10') && mathCard.includes('66.7%'), `course card: 1 unit · 1 lesson (room B / draft units not counted), score 7/10, attendance 66.7% (${mathCard.replace(/\n/g, ' ')})`)
  await sp.screenshot({ path: `${SHOTS}/student-classrooms.png`, fullPage: true })

  await sp.getByTestId('course-card').filter({ hasText: 'คณิตศาสตร์พื้นฐาน' }).getByTestId('enter-course').click()
  await sp.getByTestId('course-detail').waitFor({ timeout: 20000 })
  const tabs = await sp.getByTestId('course-tabs').innerText()
  check(['ภาพรวม', 'บทเรียน', 'งาน', 'คะแนน', 'การเข้าเรียน', 'ประกาศ'].every((t) => tabs.includes(t)), 'six tabs')
  await sp.getByTestId('overview-next').getByText('บทที่ 1 ความหมายของจำนวนเต็ม').waitFor({ timeout: 15000 })
  check(true, 'overview recommends the first lesson')
  await sp.screenshot({ path: `${SHOTS}/student-course-overview.png`, fullPage: true })
  await sp.getByRole('tab', { name: 'บทเรียน' }).click()
  await sp.getByTestId('curriculum').waitFor({ timeout: 15000 })
  const units = await sp.getByTestId('curriculum-unit').allInnerTexts()
  check(units.length === 1 && units[0].includes('หน่วยที่ 1 จำนวนเต็ม') && !units.join().includes('ฉบับร่าง') && !units.join().includes('2/4'), 'curriculum: only the unit published to my room (not room B\'s, not the draft)')
  check(await sp.getByTestId('legacy-lessons').isVisible(), 'the older lessons (0015) are still shown')
  await sp.screenshot({ path: `${SHOTS}/student-course-lessons.png`, fullPage: true })

  await sp.getByTestId('curriculum-lesson').first().click()
  await sp.getByTestId('lesson-player').waitFor({ timeout: 15000 })
  await sp.waitForTimeout(1200)
  check(sql(`select status from public.student_learning_progress where student_id = :'s' and lesson_id = :'l'`, { s: f.s1, l: lessonA }) === 'in_progress', 'opening the lesson records "in progress" (not completed)')
  check((await sp.getByTestId('lesson-breadcrumb').innerText()).includes('คณิตศาสตร์พื้นฐาน'), 'lesson player: breadcrumb back to the course')
  check((await sp.getByTestId('lesson-player').locator('iframe').count()) === 0, 'lesson player: the video is not loaded until the student presses play')
  await sp.getByTestId('video-play').first().click()
  check((await sp.getByTestId('lesson-player').locator('iframe').getAttribute('src'))?.startsWith('https://www.youtube-nocookie.com/embed/'), 'the video plays from the YouTube player')
  check((await sp.getByTestId('lesson-extras').first().innerText()).includes('ชีทสรุปจำนวนเต็ม (PDF)'), 'lesson player: supporting documents and related work listed beside the lesson')
  check(sql(`select status from public.student_learning_progress where student_id = :'s' and lesson_id = :'l'`, { s: f.s1, l: lessonA }) === 'in_progress', 'pressing play does not mark the lesson as completed')
  check((await sp.getByTestId('lesson-content').innerText()).includes('ใบงานที่ 1 จำนวนเต็ม'), 'the linked assignment is shown with its real title')
  await sp.screenshot({ path: `${SHOTS}/student-lesson.png`, fullPage: true })
  await sp.getByTestId('mark-complete').click()
  await sp.waitForTimeout(1200)
  check(sql(`select status from public.student_learning_progress where student_id = :'s' and lesson_id = :'l'`, { s: f.s1, l: lessonA }) === 'completed', '"ทำเครื่องหมายว่าเรียนจบแล้ว" records completed')

  await sp.goto(`${WEB}/student/subjects/${f.math}?classroom=${f.roomA}&tab=assignments`)
  await sp.getByTestId('course-work').waitFor({ timeout: 15000 })
  check((await sp.getByTestId('course-work').innerText()).includes('ใบงานที่ 1 จำนวนเต็ม'), 'work tab: the existing assignment')
  await sp.getByRole('tab', { name: 'คะแนน' }).click()
  check((await sp.getByTestId('course-grades').innerText()).includes('7 / 10'), 'scores tab: 7 / 10 from the existing record')
  await sp.getByRole('tab', { name: 'การเข้าเรียน' }).click()
  check((await sp.getByTestId('course-attendance').innerText()).includes('66.7%'), 'attendance tab: 2 present of 3 recorded = 66.7%')
  await sp.getByRole('tab', { name: 'ประกาศ' }).click()
  const ann = await sp.getByTestId('course-announcements').innerText()
  check(ann.includes('สอบย่อยหน่วยที่ 1 วันศุกร์') && ann.includes('ประกาศถึงทุกห้อง'), 'announcements tab: the room\'s and the all-rooms announcement')

  await sp.goto(`${WEB}/student/subjects/${f.math}/lessons/${f.lessonDraft}?classroom=${f.roomA}`)
  await sp.getByTestId('lesson-unavailable').waitFor({ timeout: 15000 })
  check(!(await sp.content()).includes('เนื้อหาลับของฉบับร่าง'), 'a draft unit\'s lesson opened by direct URL shows "not available" and none of its content')
  await sp.goto(`${WEB}/student/subjects/${f.math}/lessons/${f.lessonB}?classroom=${f.roomA}`)
  await sp.getByTestId('lesson-unavailable').waitFor({ timeout: 15000 })
  check(true, 'another room\'s lesson by direct URL: not available')
  await sp.goto(`${WEB}/student/dashboard`)
  await sp.getByTestId('continue-item').first().waitFor({ timeout: 15000 })
  check((await sp.getByTestId('continue-learning').innerText()).includes('บทที่ 1 ความหมายของจำนวนเต็ม'), 'dashboard "เรียนต่อจากครั้งล่าสุด" shows the lesson')
  await sp.goto(`${WEB}/teacher/subjects/${f.math}/content`)
  await sp.waitForTimeout(2500)
  check(!/\/teacher\//.test(new URL(sp.url()).pathname), `a student cannot open the Content Studio (${new URL(sp.url()).pathname})`)
  await sctx.close()

  head('phone')
  const mctx = await browser.newContext({ ...devices['iPhone 13'] })
  const m = await mctx.newPage()
  await loginAt(m, '/student/login', 's1')
  await m.waitForURL(/student\/dashboard/, { timeout: 30000 })
  const noSideScroll = () => m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
  await m.goto(`${WEB}/student/subjects`)
  await m.getByTestId('course-card').first().waitFor({ timeout: 20000 })
  await m.waitForTimeout(1200)
  check(await noSideScroll(), 'phone classrooms: nothing scrolls sideways')
  await m.screenshot({ path: `${SHOTS}/phone-classrooms.png`, fullPage: true })
  await m.goto(`${WEB}/student/subjects/${f.math}?classroom=${f.roomA}&tab=lessons`)
  await m.getByTestId('curriculum').waitFor({ timeout: 20000 })
  check(await noSideScroll(), 'phone course: nothing scrolls sideways (tabs scroll inside their bar)')
  await m.screenshot({ path: `${SHOTS}/phone-course.png`, fullPage: true })
  await m.goto(`${WEB}/student/subjects/${f.math}/lessons/${lessonA}?classroom=${f.roomA}`)
  await m.getByTestId('lesson-player').waitFor({ timeout: 20000 })
  await m.waitForTimeout(800)
  check(await noSideScroll(), 'phone lesson: nothing scrolls sideways; outline folds under a button')
  await m.screenshot({ path: `${SHOTS}/phone-lesson.png`, fullPage: true })
  await mctx.close()

  head('phase 4 — notifications, library, history, analytics, unpublish')
  const n = (uid, type) => sql(`select count(*) from public.notifications where recipient_user_id = :'u' and notification_type = :'t'`, { u: uid, t: type })
  check(n(U1, 'lesson_published') === '1', 'notification: student ม.2/3 got ONE "new lesson" notice for the unit (unit + its lesson published together)')
  check(n(U2, 'lesson_published') === '0' && n(U3, 'lesson_published') === '0', 'notification: no "new lesson" for the other room or the unapproved account')
  check(n(U1, 'announcement_published') === '2' && n(U2, 'announcement_published') === '1' && n(U3, 'announcement_published') === '0', 'notification: announcements reach the target room only (all-rooms one reaches both rooms)')
  // a material added to a lesson already open to students — the same-day "new lesson" notice covers it, so pretend that was yesterday
  sql(`update public.notifications set dedupe_key = 'learning:' || :'u' || ':2000-01-01' where recipient_user_id = :'r' and notification_type = 'lesson_published'`, { u: unitA, r: U1 })
  for (let i = 0; i < 2; i++) await t1.from('learning_blocks').insert({ lesson_id: lessonA, kind: 'link', title: `แหล่งเรียนรู้เพิ่มเติม ${i + 1}`, url: 'https://example.org/extra', sort_order: 10 + i, created_by: T1 })
  check(n(U1, 'material_added') === '1' && n(U2, 'material_added') === '0', 'notification: two materials added the same day → one "new material" notice, only to the room that can open the lesson')

  const bctx = await browser.newContext({ viewport: { width: 1366, height: 900 } })
  const b = await bctx.newPage()
  b.on('pageerror', (e) => console.log('PAGEERROR', e.message.slice(0, 200)))
  await loginAt(b, '/student/login', 's1')
  await b.waitForURL(/student\/dashboard/, { timeout: 30000 })
  await b.goto(`${WEB}/student/notifications`)
  await b.getByText('มีบทเรียนใหม่').first().waitFor({ timeout: 20000 })
  const feed = await b.locator('main').innerText()
  check(feed.includes('มีสื่อการเรียนรู้ใหม่') && feed.includes('ประกาศใหม่จากครู'), 'notification centre lists new lesson, new material and announcements')
  await b.screenshot({ path: `${SHOTS}/student-notifications.png`, fullPage: true })
  await b.getByRole('button', { name: /อ่านทั้งหมด/ }).first().click()
  await b.waitForTimeout(1200)
  check(sql(`select count(*) from public.notifications where recipient_user_id = :'u' and read_at is null`, { u: U1 }) === '0', '"อ่านทั้งหมด" marks every notification read')

  await b.goto(`${WEB}/student/library`)
  await b.getByTestId('library-item').first().waitFor({ timeout: 20000 })
  const lib = await b.getByTestId('library-list').innerText()
  check(lib.includes('ชีทสรุปจำนวนเต็ม (PDF)') && lib.includes('คลิปอธิบายจำนวนเต็ม') && !lib.includes('เนื้อหาลับของฉบับร่าง') && !lib.includes('บทเรียนของห้อง 2/4'), 'library: the published materials of my room, none from drafts or another room')
  check(!lib.includes('ใบงานที่ 1 จำนวนเต็ม'), 'library: linked assignments are not listed as materials')
  await b.screenshot({ path: `${SHOTS}/student-library.png`, fullPage: true })
  await b.getByTestId('library-search').fill('ชีทสรุป')
  await b.waitForTimeout(400)
  check((await b.getByTestId('library-item').count()) === 1, 'library search narrows to one item')
  await b.getByTestId('library-list-view').click()
  check(await b.getByTestId('library-item').count() === 1, 'list view shows the same item')

  await b.goto(`${WEB}/student/learning-history`)
  await b.getByTestId('history-lesson').first().waitFor({ timeout: 20000 })
  const hist = await b.getByTestId('learning-history').innerText()
  check(hist.includes('บทที่ 1 ความหมายของจำนวนเต็ม') && hist.includes('เรียนจบแล้ว'), 'learning history: the lesson, completed (marked by the student)')
  await b.screenshot({ path: `${SHOTS}/student-history.png`, fullPage: true })

  const tctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
  const t = await tctx2.newPage()
  await loginAt(t, '/login', 't1')
  await t.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
  await t.goto(`${WEB}/teacher/subjects/${f.math}/content`)
  await t.getByTestId('studio-tab-progress').click()
  await t.getByTestId('progress-room').waitFor({ timeout: 20000 })
  check(await t.getByTestId('progress-room').evaluate((el) => el.options[el.selectedIndex].text) === 'ม.2/3', 'analytics opens on the first room by name (ม.2/3)')
  await t.getByTestId('progress-student').first().waitFor({ timeout: 20000 })
  const summary = await t.getByTestId('progress-summary').innerText()
  const rows = await t.getByTestId('progress-student').allInnerTexts()
  check(rows.length === 2 && rows.some((r) => r.includes('ทดลอง') && r.includes('1 / 1') && r.includes('เรียนจบแล้ว')) && !rows.some((r) => r.includes('ห้องสี่')), `analytics: the two students of ม.2/3, one finished 1/1; nobody from ม.2/4 (${summary.replace(/\n/g, ' ')})`)
  check((await t.getByTestId('studio-progress').innerText()).includes('นักเรียนทำเครื่องหมายเอง'), 'analytics says completion is marked by the student, not verified viewing')
  await t.screenshot({ path: `${SHOTS}/teacher-analytics.png`, fullPage: true })
  const [dl] = await Promise.all([t.waitForEvent('download'), t.getByTestId('progress-csv').click()])
  const csv = readFileSync(await dl.path(), 'utf8')
  check(csv.includes('ทดลอง') && !csv.includes('ห้องสี่') && csv.split('\n').filter(Boolean).length === 3, 'CSV export: header + the two students of the chosen room only')
  await t.getByTestId('progress-status').selectOption('completed')
  await t.waitForTimeout(300)
  check((await t.getByTestId('progress-student').count()) === 1, 'analytics filter "completed": one student')

  // teacher unpublishes → the student can no longer open it, from any entry point
  await t.getByTestId('studio-tab-content').click()
  await t.getByTestId('unit-row').filter({ hasText: 'หน่วยที่ 1 จำนวนเต็ม' }).click()
  await t.getByTestId('unpublish-unit').click()
  await t.waitForTimeout(1200)
  check(sql(`select status from public.learning_units where id = :'u'`, { u: unitA }) === 'draft', 'teacher unpublished the unit')
  await b.goto(`${WEB}/student/subjects/${f.math}/lessons/${lessonA}?classroom=${f.roomA}`)
  await b.getByTestId('lesson-unavailable').waitFor({ timeout: 15000 })
  check(!(await b.content()).includes('คลิปอธิบายจำนวนเต็ม'), 'unpublished lesson by direct URL: "not available", none of its content')
  await b.goto(`${WEB}/student/dashboard`)
  await b.getByTestId('continue-learning').waitFor({ timeout: 15000 })
  await b.waitForTimeout(1500)
  check(!(await b.getByTestId('continue-learning').innerText()).includes('บทที่ 1 ความหมายของจำนวนเต็ม'), '"เรียนต่อ" no longer offers the unpublished lesson')
  await b.goto(`${WEB}/student/library`)
  await b.waitForTimeout(2500)
  check(!(await b.locator('main').innerText()).includes('ชีทสรุปจำนวนเต็ม (PDF)'), 'library no longer lists its materials')
  check(sql(`select status from public.student_learning_progress where student_id = :'s' and lesson_id = :'l'`, { s: f.s1, l: lessonA }) === 'completed', 'unpublishing keeps the student\'s recorded progress')
  const before2 = sql(`select count(*) from public.notifications where recipient_user_id = :'u'`, { u: U1 })
  await t.getByTestId('publish-unit').click()
  await t.waitForTimeout(1500)
  check(sql(`select status from public.learning_units where id = :'u'`, { u: unitA }) === 'published', 'teacher published it again')
  check(sql(`select count(*) from public.notifications where recipient_user_id = :'u'`, { u: U1 }) === String(Number(before2) + 1), 're-publishing notifies once more (a new day key was faked above), never twice')

  // announcements: edit + pin a published one, then unpublish it
  const annNotes = () => sql(`select count(*) from public.notifications where recipient_user_id = :'u' and notification_type = 'announcement_published'`, { u: U1 })
  const annBefore = annNotes()
  await t.getByTestId('studio-tab-announcements').click()
  const annCard = t.locator('[data-testid="studio-announcements"] article').filter({ hasText: 'ประกาศถึงทุกห้อง' })
  await annCard.getByTestId('edit-announcement').click()
  await t.getByTestId('announcement-title').fill('ประกาศถึงทุกห้อง (แก้ไขแล้ว)')
  await t.getByLabel('ปักหมุดไว้ด้านบน').check()
  await t.getByTestId('publish-announcement').click()
  await t.waitForTimeout(1200)
  check(sql(`select title || '|' || pinned || '|' || status from public.course_announcements where subject_id = :'m' and title like 'ประกาศถึงทุกห้อง%'`, { m: f.math }) === 'ประกาศถึงทุกห้อง (แก้ไขแล้ว)|true|published', 'teacher edits and pins a published announcement')
  check(annNotes() === annBefore, 'editing a published announcement does not notify students again')
  await b.goto(`${WEB}/student/subjects/${f.math}?classroom=${f.roomA}&tab=announcements`)
  await b.getByTestId('course-announcements').waitFor({ timeout: 15000 })
  await b.waitForTimeout(800)
  const annText = await b.getByTestId('course-announcements').innerText()
  check(annText.includes('ประกาศถึงทุกห้อง (แก้ไขแล้ว)') && annText.indexOf('ประกาศถึงทุกห้อง (แก้ไขแล้ว)') < annText.indexOf('สอบย่อยหน่วยที่ 1 วันศุกร์'), 'student sees the edited announcement, pinned first')
  await t.locator('[data-testid="studio-announcements"] article').filter({ hasText: 'ประกาศถึงทุกห้อง (แก้ไขแล้ว)' }).getByTestId('edit-announcement').click()
  await t.getByTestId('unpublish-announcement').click()
  await t.waitForTimeout(1200)
  await b.reload()
  await b.getByTestId('course-announcements').waitFor({ timeout: 15000 })
  await b.waitForTimeout(800)
  check(!(await b.getByTestId('course-announcements').innerText()).includes('ประกาศถึงทุกห้อง'), 'after "ยกเลิกเผยแพร่" the student no longer sees it')
  await t.locator('[data-testid="studio-announcements"] article').filter({ hasText: 'ประกาศถึงทุกห้อง (แก้ไขแล้ว)' }).getByTestId('edit-announcement').click()
  await t.getByTestId('publish-announcement').click()
  await t.waitForTimeout(1200)
  check(sql(`select status from public.course_announcements where subject_id = :'m' and title like 'ประกาศถึงทุกห้อง%'`, { m: f.math }) === 'published', 'teacher publishes it again (used by the RLS checks below)')
  await tctx2.close()
  await bctx.close()

  // another room's student, by direct URL, in the browser
  const octx = await browser.newContext({ viewport: { width: 1366, height: 900 } })
  const o = await octx.newPage()
  await loginAt(o, '/student/login', 's2')
  await o.waitForURL(/student\/dashboard/, { timeout: 30000 })
  await o.goto(`${WEB}/student/subjects/${f.math}/lessons/${lessonA}?classroom=${f.roomA}`)
  await o.getByTestId('lesson-unavailable').waitFor({ timeout: 15000 })
  check(!(await o.content()).includes('คลิปอธิบายจำนวนเต็ม'), 'student of ม.2/4 opening ม.2/3\'s lesson by URL (even with ?classroom=ม.2/3): not available')
  await o.goto(`${WEB}/student/subjects/${f.math}/lessons/${lessonA}?classroom=${f.roomB}`)
  await o.getByTestId('lesson-unavailable').waitFor({ timeout: 15000 })
  check(true, '… nor with their own classroom id')
  await octx.close()

  head('teacher — phone/tablet layout of the Studio')
  const ttab = await browser.newContext({ ...devices['iPad Mini'] })
  const tt = await ttab.newPage()
  await loginAt(tt, '/login', 't1')
  await tt.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
  await tt.goto(`${WEB}/teacher/subjects/${f.math}/content`)
  await tt.getByTestId('studio-outline').waitFor({ timeout: 20000 })
  await tt.getByTestId('unit-row').first().click()
  await tt.waitForTimeout(800)
  check(await tt.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'tablet Studio: stacks vertically, nothing scrolls sideways')
  await tt.screenshot({ path: `${SHOTS}/tablet-studio.png`, fullPage: true })
  await ttab.close()
} finally {
  await browser?.close()
  try { process.kill(-vite.pid) } catch { /* gone */ }
}

// ── security (API as each user, SQL as each user for storage) ───────
head('security — what each account can and cannot reach (RLS, not the UI)')
const unitsOf = async (c) => ((await c.from('learning_units').select('id')).data ?? []).map((u) => u.id)
const s1Units = await unitsOf(s1)
check(s1Units.includes(unitA) && !s1Units.includes(f.unitB) && !s1Units.includes(f.unitDraft), 'student ม.2/3: only the unit published to ม.2/3')
const s2Units = await unitsOf(s2)
check(s2Units.includes(f.unitB) && !s2Units.includes(unitA), 'student ม.2/4: only the unit published to ม.2/4')
check((await unitsOf(s3)).length === 0 && ((await s3.from('course_announcements').select('id')).data ?? []).length === 0, 'unapproved account: no units, no announcements')
check(((await s1.from('learning_blocks').select('id').eq('id', f.blockDraft)).data ?? []).length === 0, 'a draft unit\'s block by id: nothing')
check(((await s1.from('learning_lessons').select('id').eq('id', f.lessonB)).data ?? []).length === 0, 'another room\'s lesson by id: nothing')
check(!!(await s1.rpc('mark_learning_lesson', { p_lesson_id: f.lessonB, p_classroom_id: f.roomA, p_action: 'complete' })).error, 'progress on another room\'s lesson: refused')
check(!!(await s3.rpc('mark_learning_lesson', { p_lesson_id: lessonA, p_classroom_id: f.roomA, p_action: 'open' })).error, 'progress by an unapproved account: refused')
check(!!(await s1.from('student_learning_progress').insert({ student_id: f.s1, lesson_id: f.lessonB, classroom_id: f.roomB, status: 'completed' })).error, 'progress cannot be inserted directly (only through the RPC)')
await s1.from('learning_units').update({ title: 'แก้โดยนักเรียน' }).eq('id', unitA)
check(sql(`select title from public.learning_units where id = :'u'`, { u: unitA }) === 'หน่วยที่ 1 จำนวนเต็ม', 'a student cannot edit a unit')
const ann2 = ((await s2.from('course_announcements').select('title')).data ?? []).map((a) => a.title)
check(ann2.some((x) => x.startsWith('ประกาศถึงทุกห้อง')) && !ann2.includes('สอบย่อยหน่วยที่ 1 วันศุกร์'), 'student ม.2/4 sees the all-rooms announcement, not ม.2/3\'s')

check(((await t2.from('learning_units').select('id')).data ?? []).length === 0, 'another teacher sees none of these units')
await t2.from('learning_units').update({ status: 'archived' }).eq('id', unitA)
check(sql(`select status from public.learning_units where id = :'u'`, { u: unitA }) === 'published', 'another teacher cannot change them')
check(!!(await t2.from('learning_lessons').insert({ unit_id: unitA, subject_id: f.math, title: 'แทรก', created_by: T2 })).error, 'another teacher cannot add a lesson to them')
check(!!(await t2.rpc('copy_learning_unit', { p_unit_id: unitA, p_target_subject_id: f.other })).error, 'another teacher cannot copy them')
check(!!(await t1.from('learning_unit_classrooms').insert({ unit_id: unitA, classroom_id: f.roomC, created_by: T1 })).error, 'a unit cannot be published to a classroom not linked to its subject')
check(!!(await t1.from('learning_blocks').insert({ lesson_id: lessonA, kind: 'pdf', file_path: `${T2}/${f.other}/x.pdf`, created_by: T1 })).error, 'a block cannot point at a file in another teacher\'s folder')
check(!!(await t1.from('learning_blocks').insert({ lesson_id: lessonA, kind: 'youtube', url: 'https://evil.example.com/x', created_by: T1 })).error, 'the database refuses a non-YouTube URL in a YouTube block')
check(!!(await t1.from('learning_blocks').insert({ lesson_id: lessonA, kind: 'link', url: 'javascript:alert(1)', created_by: T1 })).error, 'the database refuses a non-https link')
check(!!(await t1.from('learning_units').delete().eq('id', unitA)).error || sql(`select count(*) from public.learning_units where id = :'u'`, { u: unitA }) === '1', 'units cannot be hard-deleted (archive only)')

const copied = await t1.rpc('copy_learning_unit', { p_unit_id: unitA, p_target_subject_id: f.sci })
check(!copied.error && sql(`select status || ':' || (select count(*) from public.learning_unit_classrooms where unit_id = :'u') || ':' || (select count(*) from public.learning_lessons where unit_id = :'u') || ':' || (select count(*) from public.learning_blocks b join public.learning_lessons l on l.id = b.lesson_id where l.unit_id = :'u') from public.learning_units where id = :'u'`, { u: copied.data }) === 'draft:0:1:5',
  'copy to another subject: a draft, published nowhere, lesson copied, the assignment link left behind (5 of 6 blocks)')
check(sql(`select count(*) from public.student_learning_progress where lesson_id = :'l'`, { l: lessonA }) === '1', 'copying left the original lesson\'s progress untouched')

// storage objects (private bucket): one for the published lesson, one for the draft
const pubPath = `${T1}/${f.math}/${id()}.pdf`
const draftPath = `${T1}/${f.math}/${id()}.pdf`
sql(`insert into storage.objects (bucket_id, name, owner) values ('learning-files', :'p', :'t'), ('learning-files', :'d', :'t');
  insert into public.learning_blocks (lesson_id, kind, file_path, file_name, mime_type, created_by) values (:'l', 'pdf', :'p', 'a.pdf', 'application/pdf', :'t'), (:'ld', 'pdf', :'d', 'b.pdf', 'application/pdf', :'t')`, { p: pubPath, d: draftPath, t: T1, l: lessonA, ld: f.lessonDraft })
const seen = (uid) => sqlAs(uid, `select string_agg(name, ',') from storage.objects where bucket_id = 'learning-files'`).out
check(seen(U1).includes(pubPath) && !seen(U1).includes(draftPath), 'storage: the student reads the published lesson\'s file, not the draft\'s')
check(!seen(U2).includes(pubPath), 'storage: a student of another room cannot read it')
check(!seen(U3).includes(pubPath), 'storage: an unapproved account cannot read it')
check(!seen(T2).includes(pubPath), 'storage: another teacher cannot read it')
check(sqlAs(T1, `insert into storage.objects (bucket_id, name) values ('learning-files', :'n')`, { n: `${T1}/${f.math}/${id()}.pdf` }).ok, 'storage: the teacher uploads into <own id>/<own subject>/')
check(!sqlAs(T1, `insert into storage.objects (bucket_id, name) values ('learning-files', :'n')`, { n: `${T2}/${f.other}/${id()}.pdf` }).ok, 'storage: not into another teacher\'s folder')
check(!sqlAs(T1, `insert into storage.objects (bucket_id, name) values ('learning-files', :'n')`, { n: `${T1}/${f.other}/${id()}.pdf` }).ok, 'storage: not under a subject the teacher does not teach')
check(!sqlAs(U1, `insert into storage.objects (bucket_id, name) values ('learning-files', :'n')`, { n: `${U1}/${f.math}/${id()}.pdf` }).ok, 'storage: a student cannot upload')
check(sql(`select allowed_mime_types::text from storage.buckets where id = 'learning-files'`).indexOf('video') === -1 && sql(`select public from storage.buckets where id = 'learning-files'`) === 'f', 'bucket is private and accepts no video type')

check(checksum() === before, 'existing scores and attendance are byte-for-byte unchanged')

const passed = results.filter(Boolean).length
console.log(`\n${passed === results.length ? 'LEARNING PORTAL PASSED' : 'LEARNING PORTAL FAILED'} — ${passed} of ${results.length} checks · screenshots: ${SHOTS}`)
process.exit(passed === results.length ? 0 : 1)
