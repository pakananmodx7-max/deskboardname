#!/usr/bin/env node
// Learning Media Center — teacher acceptance test (release blocker "no teacher page to add media").
// DEV ONLY, invented data only. Needs the local stack WITH Storage, so the cover upload is real:
//
//   STACK_STORAGE=1 scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/media-teacher-accept-it.mjs [screenshot-dir]
//
// Desktop and phone, as a teacher: the top-level sidebar entry "จัดการสื่อการเรียนรู้" is there
// (also with the classroom group closed, and in the phone menu), the page has a clear
// "+ เพิ่มสื่อการเรียนรู้" button, the form takes a REAL cover upload (Storage API + its policies),
// a game URL, a target classroom, preview, publish; the list searches and filters by type and
// subject and archives with a confirmation. As students: the one in the chosen room is notified,
// sees the item with its cover and opens the game inside the page; the one in another room is not
// notified and gets "ไม่พบสื่อนี้" by direct URL. No real student or school data is used.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium, devices } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/media-accept-shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54988
const WEB = `http://127.0.0.1:${PORT}`
if (!(await fetch(`${API}/storage/v1/status`).then((r) => r.ok, () => false))) {
  console.error('This test needs the Storage API: start the stack with STACK_STORAGE=1 scripts/hermes-local-stack/up.sh hs256')
  process.exit(2)
}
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
const email = (k) => `ma.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ สื่อการเรียนรู้' })
const U1 = await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนห้องทดสอบหนึ่ง' })
const U2 = await mkUser(email('s2'), { intended_role: 'student', display_name: 'นักเรียนห้องทดสอบสอง' })
const f = { roomA: id(), roomB: id(), math: id(), sci: id(), s1: id(), s2: id() }
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'roomA', :'t1', 'ม.2/8 ทดสอบ', 'ม.2', '8', '2569', '2'), (:'roomB', :'t1', 'ม.2/9 ทดสอบ', 'ม.2', '9', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'math', :'t1', 'คณิตศาสตร์ห้องทดสอบ', 'ค22901', '2569', '2'), (:'sci', :'t1', 'วิทยาศาสตร์ห้องทดสอบ', 'ว22901', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'math', :'roomA'), (:'math', :'roomB'), (:'sci', :'roomA');
  insert into public.students (id, student_code, number, first_name, last_name) values (:'s1', '82001', 1, 'ทดลอง', 'ห้องแปด'), (:'s2', '82002', 1, 'ทดลอง', 'ห้องเก้า');
  insert into public.classroom_students (classroom_id, student_id) values (:'roomA', :'s1'), (:'roomB', :'s2');
  set session_replication_role = origin`, { ...f, t1: T1 })
const client = async (who) => {
  const c = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
  const r = await c.auth.signInWithPassword({ email: email(who), password })
  if (r.error) throw new Error(`${who}: ${r.error.message}`)
  return c
}
const t1 = await client('t1')
for (const [who, sid, uid] of [['s1', f.s1, U1], ['s2', f.s2, U2]]) {
  const c = await client(who)
  const asked = await c.from('student_account_link_requests').insert({ student_id: sid, requested_by: uid }).select('id').single()
  if (asked.error) throw new Error(`link: ${asked.error.message}`)
  const ok = await t1.rpc('approve_student_link_request', { p_request_id: asked.data.id })
  if (ok.error) throw new Error(`approve: ${ok.error.message}`)
}
// a second, older item (a simulation for science) so search and filters have something to separate
const sim = id()
sql(`insert into public.learning_media (id, owner_id, title, category, url, display_mode, status) values (:'m', :'t', 'สถานการณ์จำลองวงจรไฟฟ้า', 'simulation', 'https://phet.colorado.edu/sims/html/circuit/latest/circuit_th.html', 'embed', 'draft');
     insert into public.learning_media_subjects (media_id, subject_id) values (:'m', :'sci')`, { m: sim, t: T1, sci: f.sci })
const notices = (uid, mediaId) => sql(`select count(*) from public.notifications where recipient_user_id = :'u' and notification_type = 'media_published' and entity_id = :'m'`, { u: uid, m: mediaId })

// ── browser ──────────────────────────────────────────────────────────
const vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { env: { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }, stdio: 'ignore', detached: true })
const errors = []
const watch = (page, label) => {
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message.slice(0, 160)}`))
  // the local stack has no Realtime service and no google-oauth-status function (the documents
  // page asks it); those failures are the stack's, not the app's
  const stackGap = /realtime\/v1\/websocket|google-oauth-status|Failed to load resource: net::ERR_FAILED/
  page.on('console', (m) => { if (m.type() === 'error' && !stackGap.test(m.text())) errors.push(`${label}: ${m.text().slice(0, 160)}`) })
  return page
}
const fakeGame = async (ctx) => {
  await ctx.route('https://wordwall.net/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>game</title><h1 id="g">เกมทดสอบในกรอบ</h1>' }))
}
const loginAt = async (page, path, who) => {
  await page.goto(`${WEB}${path}`)
  await page.locator('input[type="email"]').fill(email(who))
  await page.locator('input[type="password"]').fill(password)
  await page.locator('form button[type="submit"]').click()
}
const imgLoaded = (loc) => loc.evaluate((img) => img.complete && img.naturalWidth > 0).catch(() => false)
let browser
let gameId = null
try {
  for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
  browser = await chromium.launch()

  // a real 1280×720 PNG cover, drawn by the browser itself
  const draw = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await draw.setContent('<body style="margin:0"><div style="width:1280px;height:720px;display:grid;place-items:center;background:linear-gradient(135deg,#244B42,#54866B);color:white;font:700 88px sans-serif">เกมเศษส่วน</div></body>')
  const cover = await draw.screenshot({ type: 'png' })
  await draw.close()

  head('1–9 teacher (desktop 1440): sidebar → page → add → upload cover → URL → room → preview → publish')
  const tctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  await fakeGame(tctx)
  const tp = watch(await tctx.newPage(), 'teacher')
  await loginAt(tp, '/login', 't1')
  await tp.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
  // with the classroom group closed (on another section) the entry is still visible: it is top level
  await tp.goto(`${WEB}/teacher/documents`)
  const navLink = tp.locator('a:visible', { hasText: /^\s*จัดการสื่อการเรียนรู้\s*$/ }).first()
  check(await navLink.waitFor({ timeout: 15000 }).then(() => true, () => false), '2. the sidebar shows "จัดการสื่อการเรียนรู้" without opening the classroom group')
  await tp.screenshot({ path: `${SHOTS}/1-teacher-sidebar.png` })
  await navLink.click()
  await tp.waitForURL(/\/teacher\/media$/)
  await tp.getByTestId('teacher-media-page').waitFor()
  const add = tp.getByTestId('media-new')
  check(await add.isVisible() && (await add.innerText()).includes('เพิ่มสื่อการเรียนรู้'), '3. the media page opens with a visible "+ เพิ่มสื่อการเรียนรู้" button')
  check(await tp.locator('nav a[aria-current="page"]', { hasText: 'จัดการสื่อการเรียนรู้' }).count() >= 1, '   the sidebar marks the entry as the current page')
  await add.click()
  await tp.getByTestId('teacher-media-editor').waitFor()
  check(await tp.getByRole('heading', { name: 'เพิ่มสื่อการเรียนรู้' }).isVisible(), '4. the add form opens')
  await tp.getByTestId('media-title').fill('เกมจับคู่เศษส่วน')
  await tp.getByTestId('media-cover-input').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: cover })
  await tp.getByTestId('media-url').fill('https://wordwall.net/play/1111/222/333')
  await tp.getByTestId('mode-embed').check()
  await tp.getByTestId('media-category').selectOption('educational_game')
  await tp.getByPlaceholder('สื่อนี้ช่วยให้นักเรียนได้เรียนรู้อะไร').fill('ฝึกจับคู่เศษส่วนที่มีค่าเท่ากัน')
  await tp.getByPlaceholder('ขั้นตอนการเล่นหรือการใช้งาน').fill('กดเริ่ม แล้วจับคู่บัตรเศษส่วนที่มีค่าเท่ากัน')
  await tp.getByTestId('media-classrooms').getByLabel(/ม\.2\/8/).check()
  await tp.getByTestId('media-subjects').getByLabel(/คณิตศาสตร์ห้องทดสอบ/).check()
  await tp.screenshot({ path: `${SHOTS}/2-teacher-add-form.png`, fullPage: true })
  await tp.getByTestId('media-save').click()
  const saved = await tp.waitForURL(/\/teacher\/media\/[0-9a-f-]{36}$/, { timeout: 20000 }).then(() => true, () => false)
  if (!saved) {
    await tp.screenshot({ path: `${SHOTS}/x-save-failed.png`, fullPage: true })
    throw new Error(`save did not finish: ${(await tp.locator('[data-sonner-toast], [role="alert"], [data-testid="media-problems"]').allInnerTexts()).join(' | ')} · ${errors.join(' | ')}`)
  }
  gameId = tp.url().split('/').pop()
  const coverPath = sql(`select coalesce(cover_path, '') from public.learning_media where id = :'m'`, { m: gameId })
  check(coverPath.startsWith(`${T1}/`), '5. the cover was uploaded for real into the teacher\'s own folder', coverPath)
  check(sql(`select count(*) from storage.objects where bucket_id = 'learning-media' and name = :'n'`, { n: coverPath }) === '1', '   Storage holds the object (bucket learning-media, private)')
  check(sql(`select status || ':' || display_mode || ':' || url from public.learning_media where id = :'m'`, { m: gameId }) === 'draft:embed:https://wordwall.net/play/1111/222/333', '6–7. saved as a draft with the game URL in embed mode')
  check(notices(U1, gameId) === '0', '   a draft notifies nobody')

  await tp.getByTestId('media-preview').click()
  await tp.getByTestId('media-preview-banner').waitFor()
  await tp.getByTestId('media-start').click()
  check(await tp.frameLocator('[data-testid="media-frame"]').locator('#g').waitFor({ timeout: 10000 }).then(() => true, () => false), '8. preview (student view) loads the game in the sandboxed frame')
  check(sql(`select count(*) from public.learning_media_views where media_id = :'m'`, { m: gameId }) === '0', '   the preview records no opening')
  await tp.getByRole('link', { name: 'กลับไปแก้ไข' }).click()
  await tp.getByTestId('media-publish').click()
  await tp.waitForURL(/\/teacher\/media$/)
  check(sql(`select status from public.learning_media where id = :'m'`, { m: gameId }) === 'published', '9. published')
  check(notices(U1, gameId) === '1' && notices(U2, gameId) === '0', '   only the student of the chosen room (ม.2/8) is notified')

  // the list: cover, search, type and subject filters, archive with confirmation
  const rows = tp.getByTestId('teacher-media-row')
  await rows.first().waitFor()
  check(await imgLoaded(rows.filter({ hasText: 'เกมจับคู่เศษส่วน' }).locator('img').first()), 'list: the uploaded cover is shown (signed URL from Storage)')
  await tp.screenshot({ path: `${SHOTS}/3-teacher-media-list.png`, fullPage: true })
  await tp.getByTestId('teacher-media-search').fill('เศษส่วน')
  check(await rows.count() === 1, 'list: search narrows to the matching item', String(await rows.count()))
  await tp.getByTestId('teacher-media-search').fill('')
  await tp.getByTestId('teacher-media-category').selectOption('simulation')
  check(await rows.count() === 1 && (await rows.first().innerText()).includes('วงจรไฟฟ้า'), 'list: type filter (สถานการณ์จำลอง)')
  await tp.getByTestId('teacher-media-category').selectOption('all')
  await tp.getByTestId('teacher-media-subject').selectOption({ label: 'คณิตศาสตร์ห้องทดสอบ' })
  check(await rows.count() === 1 && (await rows.first().innerText()).includes('เศษส่วน'), 'list: subject filter')
  await tp.getByTestId('teacher-media-subject').selectOption('all')
  await rows.filter({ hasText: 'วงจรไฟฟ้า' }).getByTestId('media-archive').click()
  await tp.getByRole('button', { name: 'เก็บถาวร', exact: true }).last().click()
  for (let i = 0; i < 40 && sql(`select status from public.learning_media where id = :'m'`, { m: sim }) !== 'archived'; i++) await sleep(250)
  check(sql(`select status from public.learning_media where id = :'m'`, { m: sim }) === 'archived', 'list: archive asks first, then archives')
  await tctx.close()

  head('10–12 student of ม.2/8 (desktop): sees it with the cover, opens the game')
  const sctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  await fakeGame(sctx)
  const sp = watch(await sctx.newPage(), 'student')
  await loginAt(sp, '/student/login', 's1')
  await sp.waitForURL(/student\/dashboard/, { timeout: 30000 })
  await sp.getByRole('link', { name: 'สื่อการเรียนรู้' }).first().click()
  await sp.getByTestId('student-media-page').waitFor()
  const card = sp.getByTestId('student-media-page').locator('a', { hasText: 'เกมจับคู่เศษส่วน' }).first()
  check(await card.waitFor({ timeout: 15000 }).then(() => true, () => false), '11. the published game appears in สื่อการเรียนรู้')
  check(!(await sp.getByTestId('student-media-page').innerText()).includes('วงจรไฟฟ้า'), '   the archived item does not')
  const studentCover = sp.getByTestId('student-media-page').locator('img').first()
  await studentCover.waitFor({ timeout: 10000 }).catch(() => {})
  await sp.waitForTimeout(800)
  await sp.screenshot({ path: `${SHOTS}/4a-student-media-center.png` })
  check(await imgLoaded(studentCover), '   its cover image loads for the student (private bucket, signed URL)')
  await sp.goto(`${WEB}/student/media/${gameId}`)
  await sp.getByTestId('media-detail').waitFor()
  await sp.getByTestId('media-start').click()
  check(await sp.frameLocator('[data-testid="media-frame"]').locator('#g').waitFor({ timeout: 10000 }).then(() => true, () => false), '12. the student opens the game inside the page')
  const frameSandbox = await sp.getByTestId('media-frame').getAttribute('sandbox')
  check(frameSandbox !== null && !frameSandbox.includes('allow-same-origin allow-top-navigation'), '   the frame is sandboxed', String(frameSandbox))
  await sp.screenshot({ path: `${SHOTS}/4b-student-game-desktop.png` })
  check(sql(`select count(*) from public.learning_media_views where media_id = :'m'`, { m: gameId }) === '1', '   the opening is recorded once (no score, no attendance)')
  await sctx.close()

  head('13 student of ม.2/9: no notice, not listed, "not found" by direct URL')
  const octx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const op = watch(await octx.newPage(), 'other-room')
  await loginAt(op, '/student/login', 's2')
  await op.waitForURL(/student\/dashboard/, { timeout: 30000 })
  await op.goto(`${WEB}/student/media`)
  await op.getByTestId('student-media-page').waitFor()
  check(!(await op.getByTestId('student-media-page').innerText()).includes('เกมจับคู่เศษส่วน'), '13. not listed for a student of another room')
  await op.goto(`${WEB}/student/media/${gameId}`)
  check(await op.getByTestId('media-not-found').waitFor({ timeout: 15000 }).then(() => true, () => false), '   direct URL → "ไม่พบสื่อนี้"')
  await octx.close()

  head('phone (iPhone 13): teacher menu + add button, student opens the game')
  const mctx = await browser.newContext({ ...devices['iPhone 13'] })
  await fakeGame(mctx)
  const mp = watch(await mctx.newPage(), 'teacher-phone')
  await loginAt(mp, '/login', 't1')
  await mp.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
  await mp.getByRole('button', { name: 'เปิดเมนู' }).click()
  const mLink = mp.getByRole('link', { name: 'จัดการสื่อการเรียนรู้', exact: true }).last()
  await mLink.waitFor()
  check(await mLink.isVisible(), 'phone: the menu shows "จัดการสื่อการเรียนรู้"')
  await mp.screenshot({ path: `${SHOTS}/5-teacher-phone-menu.png` })
  await mLink.click()
  await mp.getByTestId('teacher-media-page').waitFor()
  check(await mp.getByTestId('media-new').isVisible(), 'phone: the "+ เพิ่มสื่อการเรียนรู้" button is visible')
  check(await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'phone: the media page has no horizontal overflow')
  await mp.screenshot({ path: `${SHOTS}/6-teacher-phone-list.png`, fullPage: true })
  await mp.getByTestId('media-new').click()
  await mp.getByTestId('teacher-media-editor').waitFor()
  check(await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'phone: the add form has no horizontal overflow')
  const msp = watch(await (await browser.newContext({ ...devices['iPhone 13'] })).newPage(), 'student-phone')
  await fakeGame(msp.context())
  await loginAt(msp, '/student/login', 's1')
  await msp.waitForURL(/student\/dashboard/, { timeout: 30000 })
  await msp.goto(`${WEB}/student/media/${gameId}`)
  await msp.getByTestId('media-start').click()
  check(await msp.frameLocator('[data-testid="media-frame"]').locator('#g').waitFor({ timeout: 10000 }).then(() => true, () => false), 'phone: the student opens the game')
  await msp.screenshot({ path: `${SHOTS}/7-student-game-phone.png` })

  check(errors.length === 0, 'no page or console errors', errors.slice(0, 3).join(' | '))
} finally {
  await browser?.close()
  try { process.kill(-vite.pid) } catch { /* already gone */ }
}

const failed = results.filter((x) => !x).length
console.log(`\n${failed ? 'MEDIA TEACHER ACCEPTANCE FAILED' : 'MEDIA TEACHER ACCEPTANCE PASSED'} — ${results.length - failed} of ${results.length} checks · screenshots: ${SHOTS}`)
if (!existsSync(SHOTS)) console.log('(no screenshots)')
process.exit(failed ? 1 : 0)
