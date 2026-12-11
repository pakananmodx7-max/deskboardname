#!/usr/bin/env node
// Student Portal — UI review screenshots (before / after a visual change). DEV ONLY, invented data.
//
//   STACK_STORAGE=1 scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/student-ui-shots.mjs before      # on the old code
//   node scripts/hermes-local-stack/student-ui-shots.mjs after       # on the new code, SAME data
//
// The first run seeds one school-like fixture and stores its ids in the stack state; later runs
// reuse it, so "before" and "after" show the same data and the teacher pages can be compared pixel
// by pixel (a student-only theme must leave them identical). Every student page is opened at 360,
// 390, 768, 1024, 1440 and 1920 px and checked for sideways scrolling; the review widths (390 and
// 1440) are saved full length at 2x. Nothing here touches a real school or a real student.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium } = createRequire(import.meta.url)('playwright')

const LABEL = process.argv[2] ?? 'after'
const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const OUT = process.argv[3] ?? `${STATE}/student-ui-shots`
const DIR = `${OUT}/${LABEL}`
mkdirSync(DIR, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54987
const WEB = `http://127.0.0.1:${PORT}`
const sql = (statement, vars = {}) => {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it']
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  return execFileSync('psql', args, { input: `${statement};\n`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const id = () => randomUUID()
const results = []
const check = (ok, label, detail = '') => {
  results.push(Boolean(ok))
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok || !detail ? '' : `  → ${detail}`}`)
}

const vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { env: { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }, stdio: 'ignore', detached: true })
let browser
try {
  for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
  browser = await chromium.launch()

  // ── fixture: seeded once, reused by later runs ───────────────────────
  const FIX = `${STATE}/student-ui-fixture.json`
  let f = existsSync(FIX) ? JSON.parse(readFileSync(FIX, 'utf8')) : null
  if (f && sql(`select count(*) from public.classrooms where id = :'r'`, { r: f.room }) !== '1') f = null // the stack was rebuilt
  if (!f) {
    const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
    const run = Date.now()
    const password = `local-${randomBytes(8).toString('hex')}`
    const email = (k) => `ui.${k}.${run}@example.com`
    const mkUser = async (k, meta) => (await admin.auth.admin.createUser({ email: email(k), password, email_confirm: true, user_metadata: meta })).data.user.id
    const T = await mkUser('t', { display_name: 'ครูผู้สอน ทดสอบระบบ' })
    const U = await mkUser('s', { intended_role: 'student', display_name: 'นักเรียนทดสอบ' })
    const UP = await mkUser('p', { intended_role: 'student', display_name: 'นักเรียนรออนุมัติ' })
    await mkUser('l', { intended_role: 'student', display_name: 'นักเรียนยังไม่เชื่อมบัญชี' })
    f = { password, t: email('t'), s: email('s'), p: email('p'), l: email('l'), room: id(), student: id(), pending: id(), subjects: Array.from({ length: 5 }, id), media: Array.from({ length: 5 }, id) }
    const subs = `{${f.subjects.join(',')}}`
    sql(`set session_replication_role = replica;
      insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values (:'r', :'t', 'ม.3/2', 'ม.3', '2', '2569', '2');
      insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester)
        select s, :'t', (array['คณิตศาสตร์พื้นฐาน','วิทยาศาสตร์และเทคโนโลยี','ภาษาไทย','สังคมศึกษา ศาสนาและวัฒนธรรม','ภาษาอังกฤษเพื่อการสื่อสาร'])[i],
               (array['ค23102','ว23102','ท23102','ส23102','อ23102'])[i], '2569', '2' from unnest(:'subs'::uuid[]) with ordinality as x(s, i);
      insert into public.subject_classrooms (subject_id, classroom_id) select s, :'r' from unnest(:'subs'::uuid[]) s;
      insert into public.students (id, student_code, number, first_name, last_name) values (:'st', '30201', 1, 'ทดลอง', 'เรียนดี'), (:'pe', '30202', 2, 'ทดลอง', 'รออนุมัติ');
      insert into public.classroom_students (classroom_id, student_id) values (:'r', :'st'), (:'r', :'pe');
      with s as (insert into public.students (student_code, number, first_name, last_name)
                 select '3' || lpad((g + 210)::text, 4, '0'), g + 2, 'เพื่อนร่วมห้อง' || g, 'นามสมมติ' from generate_series(1, 28) g returning id)
      insert into public.classroom_students (classroom_id, student_id) select :'r', id from s;
      with u as (
        insert into public.learning_units (subject_id, title, description, status, sort_order, created_by)
        select s, 'หน่วยที่ ' || k || ' ' || (array['จำนวนและพีชคณิต','การวัดและเรขาคณิต','สถิติและความน่าจะเป็น'])[k], 'เนื้อหาและแบบฝึกของหน่วยการเรียนรู้นี้', 'published', k, :'t'
          from unnest(:'subs'::uuid[]) s, generate_series(1, 3) k returning id, subject_id, sort_order),
      uc as (insert into public.learning_unit_classrooms (unit_id, classroom_id, created_by) select id, :'r'::uuid, :'t'::uuid from u returning unit_id),
      l as (
        insert into public.learning_lessons (unit_id, subject_id, title, status, sort_order, created_by)
        select u.id, u.subject_id, 'บทเรียนที่ ' || k || ' ' || (array['ทบทวนความรู้เดิม','เนื้อหาหลักและตัวอย่าง','แบบฝึกและสรุป'])[k], 'published', k, :'t' from u, generate_series(1, 3) k returning id)
      insert into public.learning_blocks (lesson_id, kind, title, body, url, sort_order, created_by)
      select l.id, b.kind, b.title, b.body, b.url, b.o, :'t' from l, (values
        ('youtube', 'คลิปบรรยายประกอบบทเรียน', null, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 1),
        ('text', null, 'สรุปเนื้อหาสำคัญของบทเรียน อ่านทบทวนก่อนทำแบบฝึกหัดท้ายบท', null, 2),
        ('link', 'แหล่งเรียนรู้เพิ่มเติม', null, 'https://example.org/read', 3)) b(kind, title, body, url, o);
      insert into public.assignments (subject_id, classroom_id, title, max_score, due_date)
        select s, :'r', (array['ใบงาน','แบบฝึกหัด','รายงานกลุ่ม','แบบทดสอบย่อย'])[1 + k % 4] || 'ที่ ' || k, 10, current_date + (k - 5) from unnest(:'subs'::uuid[]) s, generate_series(1, 9) k;
      insert into public.assignment_submissions (assignment_id, student_id, status, score, reviewed_at)
        select a.id, :'st', 'submitted', 5 + (extract(doy from a.due_date)::int % 6), now() from public.assignments a where a.classroom_id = :'r' and a.due_date < current_date - 1;
      with ses as (insert into public.attendance_sessions (classroom_id, subject_id, attendance_date, period_number)
                   select :'r', s, current_date - (k * 2), 1 from unnest((:'subs'::uuid[])[1:3]) s, generate_series(1, 14) k returning id, attendance_date)
      insert into public.attendance_records (attendance_session_id, student_id, status)
        select ses.id, :'st', (array['present','present','present','present','late','absent','leave'])[1 + extract(doy from ses.attendance_date)::int % 7] from ses;
      insert into public.course_announcements (subject_id, classroom_id, title, body, status, pinned, published_at, created_by) values
        ((:'subs'::uuid[])[1], :'r', 'สอบย่อยหน่วยที่ 2 วันศุกร์นี้', 'เตรียมเครื่องเขียนและทบทวนแบบฝึกหัดท้ายบท', 'published', true, now() - interval '3 hours', :'t'),
        ((:'subs'::uuid[])[2], :'r', 'นำอุปกรณ์การทดลองมาในคาบหน้า', 'กลุ่มละ 1 ชุด ตามใบงานที่แจก', 'published', false, now() - interval '1 day', :'t');
      insert into public.student_learning_progress (student_id, lesson_id, classroom_id, status, first_opened_at, last_opened_at, completed_at)
        select :'st', l.id, :'r', case when l.sort_order = 1 then 'completed' else 'in_progress' end, now() - interval '2 days', now() - (l.sort_order || ' hours')::interval,
               case when l.sort_order = 1 then now() - interval '1 day' end
          from public.learning_lessons l join public.learning_units u on u.id = l.unit_id where l.subject_id = (:'subs'::uuid[])[1] and u.sort_order = 1 and l.sort_order <= 2;
      insert into public.learning_media (id, owner_id, title, description, how_to_use, objectives, category, url, display_mode, audience, featured, sort_order, status, published_at, publisher_name)
        select m, :'t', (array['เกมจับคู่เศษส่วน','สถานการณ์จำลองวงจรไฟฟ้า','พิพิธภัณฑ์เสมือนประวัติศาสตร์ไทย','แบบทดสอบคำศัพท์ภาษาอังกฤษ','เว็บแอปวาดกราฟฟังก์ชัน'])[i],
               (array['ฝึกจับคู่เศษส่วนที่มีค่าเท่ากัน','ทดลองต่อวงจรอนุกรมและขนาน','เดินชมโบราณวัตถุสำคัญแบบสามมิติ','ทบทวนคำศัพท์หน่วยที่ 3','ลองเปลี่ยนค่าสัมประสิทธิ์แล้วดูกราฟ'])[i],
               'กดเริ่ม แล้วทำตามคำแนะนำบนหน้าจอ', array['เข้าใจแนวคิดหลักของบทเรียน','ฝึกทักษะผ่านการลงมือทำ'],
               (array['educational_game','simulation','virtual_museum','quiz_game','web_app'])[i],
               (array['https://wordwall.net/play/1111/222/333','https://phet.colorado.edu/sims/html/circuit/latest/circuit_th.html','https://example.org/museum','https://wordwall.net/play/4444/555/666','https://www.geogebra.org/graphing'])[i],
               (array['embed','embed','external','embed','external'])[i], 'classrooms', i = 1, i, 'published', now() - (i || ' days')::interval, 'ครูผู้สอน ทดสอบระบบ'
          from unnest(:'media'::uuid[]) with ordinality as x(m, i);
      insert into public.learning_media_classrooms (media_id, classroom_id) select m, :'r' from unnest(:'media'::uuid[]) m;
      insert into public.learning_media_subjects (media_id, subject_id, subject_name)
        select m, (:'subs'::uuid[])[i], (array['คณิตศาสตร์พื้นฐาน','วิทยาศาสตร์และเทคโนโลยี','สังคมศึกษา ศาสนาและวัฒนธรรม','ภาษาอังกฤษเพื่อการสื่อสาร','คณิตศาสตร์พื้นฐาน'])[i]
          from unnest(:'media'::uuid[]) with ordinality as x(m, i), (select 1) one;
      set session_replication_role = origin`, { r: f.room, t: T, st: f.student, pe: f.pending, subs, media: `{${f.media.join(',')}}` })
    // fix the subject link of media 3..5 (their subjects are 4, 5, 1 in the list above)
    sql(`update public.learning_media_subjects ms set subject_id = (:'subs'::uuid[])[x.s] from (values (3, 4), (4, 5), (5, 1)) x(i, s) where ms.media_id = (:'media'::uuid[])[x.i]`, { subs, media: `{${f.media.join(',')}}` })
    // real cover images in the private bucket, drawn by the browser (16:9)
    const draw = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    const palette = [['#f97316', '#fde68a'], ['#0ea5e9', '#a7f3d0'], ['#a855f7', '#fbcfe8'], ['#ef4444', '#fed7aa'], ['#14b8a6', '#bfdbfe']]
    for (const [i, m] of f.media.entries()) {
      const title = ['เศษส่วน', 'วงจรไฟฟ้า', 'พิพิธภัณฑ์', 'Vocabulary', 'f(x) = ax² + bx + c'][i]
      await draw.setContent(`<body style="margin:0"><div style="width:1280px;height:720px;display:grid;place-items:center;background:linear-gradient(135deg,${palette[i][0]},${palette[i][1]});color:white;font:800 110px sans-serif;text-shadow:0 6px 24px rgba(0,0,0,.25)">${title}</div></body>`)
      const path = `${T}/${m}.png`
      const up = await admin.storage.from('learning-media').upload(path, await draw.screenshot({ type: 'png' }), { contentType: 'image/png', upsert: true })
      if (up.error) throw new Error(`cover upload: ${up.error.message}`)
      sql(`set session_replication_role = replica; update public.learning_media set cover_path = :'p' where id = :'m'; set session_replication_role = origin`, { p: path, m })
    }
    await draw.close()
    // approve the student through the real flow; leave one request pending and one account unlinked
    const client = async (who) => {
      const c = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
      const r = await c.auth.signInWithPassword({ email: f[who], password })
      if (r.error) throw new Error(`${who}: ${r.error.message}`)
      return c
    }
    const ct = await client('t')
    const cs = await client('s')
    const asked = await cs.from('student_account_link_requests').insert({ student_id: f.student, requested_by: U }).select('id').single()
    if (asked.error) throw new Error(`link: ${asked.error.message}`)
    const ok = await ct.rpc('approve_student_link_request', { p_request_id: asked.data.id })
    if (ok.error) throw new Error(`approve: ${ok.error.message}`)
    const cp = await client('p')
    const pend = await cp.from('student_account_link_requests').insert({ student_id: f.pending, requested_by: UP })
    if (pend.error) throw new Error(`pending: ${pend.error.message}`)
    f.lesson = sql(`select l.id from public.learning_lessons l join public.learning_units u on u.id = l.unit_id where l.subject_id = :'s' and u.sort_order = 1 and l.sort_order = 2`, { s: f.subjects[0] })
    writeFileSync(FIX, JSON.stringify(f))
    console.log('fixture seeded')
  } else console.log('fixture reused')

  const fake = async (ctx) => {
    const page = (t) => ({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><body style="margin:0;display:grid;place-items:center;height:100vh;background:#0f172a;color:#e2e8f0;font:600 28px sans-serif"><div id="g">${t}</div></body>` })
    await ctx.route('https://wordwall.net/**', (r) => r.fulfill(page('เกมทดสอบในกรอบ (จำลอง)')))
    await ctx.route('https://phet.colorado.edu/**', (r) => r.fulfill(page('สถานการณ์จำลอง (จำลอง)')))
    await ctx.route(/youtube|ytimg|googlevideo/, (r) => r.abort())
  }
  const login = async (page, path, who) => {
    await page.goto(`${WEB}${path}`)
    await page.locator('input[type="email"]').fill(f[who])
    await page.locator('input[type="password"]').fill(f.password)
    await page.locator('form button[type="submit"]').click()
  }
  const settle = async (page, ready) => {
    if (ready) await page.getByTestId(ready).first().waitFor({ timeout: 20000 }).catch(() => {})
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.waitForTimeout(350)
  }
  // the shells scroll inside an inner container: grow the viewport to the content, then shoot
  const fullShot = async (page, w, h, file) => {
    const tall = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, ...[...document.querySelectorAll('*')].filter((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY)).map((e) => e.scrollHeight + e.getBoundingClientRect().top)))
    await page.setViewportSize({ width: w, height: Math.min(Math.max(Math.ceil(tall) + 8, h), 5000) })
    await page.waitForTimeout(250)
    await page.screenshot({ path: file })
    await page.setViewportSize({ width: w, height: h })
  }
  // true when the page scrolls sideways OR something visible sticks out past the right edge of the
  // screen (the shell scrolls inside an inner box, so the document width alone misses that).
  // Content inside a box that clips or scrolls on purpose (tab strips, tables, decorations) is fine.
  const sideways = (page) => page.evaluate(() => {
    if (document.documentElement.scrollWidth > window.innerWidth + 1) return true
    const edge = window.innerWidth + 1
    // a box that scrolls up and down (the page body of the shell) must not also be wider than itself
    for (const el of document.body.querySelectorAll('*')) {
      const cs = getComputedStyle(el)
      if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.clientHeight > 200 && el.scrollWidth > el.clientWidth + 1) return true
    }
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0 || r.right <= edge) continue
      let held = false
      for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        const ox = getComputedStyle(a).overflowX
        if (ox !== 'visible' && a.getBoundingClientRect().right <= edge) { held = true; break }
      }
      if (!held) return true
    }
    return false
  })

  const sub = f.subjects[0]
  const studentPages = [
    ['dashboard', '/student/dashboard', 'continue-learning'],
    ['classrooms', '/student/subjects', 'course-card'],
    ['course', `/student/subjects/${sub}?classroom=${f.room}`, 'course-detail'],
    ['course-lessons', `/student/subjects/${sub}?classroom=${f.room}&tab=lessons`, 'curriculum'],
    ['lesson', `/student/subjects/${sub}/lessons/${f.lesson}?classroom=${f.room}`, 'lesson-player'],
    ['library', '/student/library', 'library-item'],
    ['media', '/student/media', 'student-media-page'],
    ['game', `/student/media/${f.media[0]}`, 'media-detail'],
    ['grades', '/student/grades', null],
    ['attendance', '/student/attendance', null],
    ['work', '/student/assignments', null],
    ['notifications', '/student/notifications', null],
    ['profile', '/student/profile', null],
    ['history', '/student/learning-history', 'learning-history'],
  ]
  // TEACHER_ONLY=1 skips the student pass (used to re-take only the comparison shots)
  const widths = process.env.TEACHER_ONLY ? [] : [360, 390, 768, 1024, 1440, 1920]
  const overflow = []
  for (const w of widths) {
    const h = w < 800 ? 800 : 900
    const review = w === 390 || w === 1440
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 768, hasTouch: w < 768, deviceScaleFactor: review ? 2 : 1 })
    await fake(ctx)
    const page = await ctx.newPage()
    // signed-out pages
    for (const [name, path] of [['login', '/student/login'], ['signup', '/student/signup']]) {
      await page.goto(`${WEB}${path}`); await settle(page)
      if (await sideways(page)) overflow.push(`${name}@${w}`)
      if (review) await page.screenshot({ path: `${DIR}/${w}-${name}.png`, fullPage: true })
    }
    await login(page, '/student/login', 's')
    await page.waitForURL(/student\/dashboard/, { timeout: 30000 })
    for (const [name, path, ready] of studentPages) {
      await page.goto(`${WEB}${path}`); await settle(page, ready)
      if (name === 'game') { await page.getByTestId('media-start').click().catch(() => {}); await page.waitForTimeout(500) }
      if (await sideways(page)) overflow.push(`${name}@${w}`)
      if (review) await fullShot(page, w, h, `${DIR}/${w}-${name}.png`)
      else if (['dashboard', 'media', 'grades', 'attendance'].includes(name)) await page.screenshot({ path: `${DIR}/${w}-${name}.png` })
    }
    if (w === 390) {
      await page.goto(`${WEB}/student/dashboard`); await settle(page, 'continue-learning')
      await page.getByTestId('student-more').click(); await page.getByTestId('student-more-sheet').waitFor()
      await page.screenshot({ path: `${DIR}/390-more-menu.png` })
    }
    await ctx.close()
    if (review) {
      // the two waiting rooms of the account flow
      for (const [who, name, url] of [['p', 'pending', /student\/pending/], ['l', 'link-account', /student\/link-account/]]) {
        const c2 = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 768, hasTouch: w < 768, deviceScaleFactor: 2 })
        const p2 = await c2.newPage()
        await login(p2, '/student/login', who)
        await p2.waitForURL(url, { timeout: 30000 }).catch(() => {})
        await settle(p2)
        if (await sideways(p2)) overflow.push(`${name}@${w}`)
        await p2.screenshot({ path: `${DIR}/${w}-${name}.png`, fullPage: true })
        await c2.close()
      }
    }
    console.log(`  ${w}px done`)
  }
  if (widths.length) check(overflow.length === 0, `no sideways scrolling on any student page at ${widths.join(', ')} px`, overflow.join(', '))

  // ── teacher area: the same pages before and after must be pixel-identical ─────────
  for (const w of [390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, isMobile: w < 768, hasTouch: w < 768, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    await login(page, '/login', 't')
    await page.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
    for (const [name, path] of [['dashboard', '/teacher/dashboard'], ['subjects', '/teacher/subjects'], ['media', '/teacher/media'], ['settings', '/teacher/settings'], ['login', null]]) {
      if (path) { await page.goto(`${WEB}${path}`); await settle(page) } else { await ctx.clearCookies(); await page.evaluate(() => localStorage.clear()); await page.goto(`${WEB}/login`); await settle(page) }
      // things that change between two runs of the same code are taken out of the picture: the
      // animated login backdrop (canvas) and counters that grow with every capture run (digits)
      await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}canvas{visibility:hidden!important}' })
      await page.evaluate(() => {
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        for (let n = walk.nextNode(); n; n = walk.nextNode()) if (/\d/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(/\d+/g, '0')
      })
      await page.waitForTimeout(200)
      await page.screenshot({ path: `${DIR}/teacher-${w}-${name}.png` })
    }
    await ctx.close()
  }
  if (LABEL !== 'before' && existsSync(`${OUT}/before`)) {
    const cmp = await browser.newPage()
    const diffs = []
    for (const w of [390, 1440]) for (const name of ['dashboard', 'subjects', 'media', 'settings', 'login']) {
      const file = `teacher-${w}-${name}.png`
      if (!existsSync(`${OUT}/before/${file}`)) { diffs.push(`${file}: no "before" image`); continue }
      const [a, b] = [`${OUT}/before/${file}`, `${DIR}/${file}`].map((p) => `data:image/png;base64,${readFileSync(p).toString('base64')}`)
      const changed = await cmp.evaluate(async ([a, b]) => {
        const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src })
        const [ia, ib] = await Promise.all([load(a), load(b)])
        if (ia.width !== ib.width || ia.height !== ib.height) return -1
        const px = (img) => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, img.width, img.height).data }
        const [da, db] = [px(ia), px(ib)]
        let n = 0
        for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 6) n++
        return n
      }, [a, b])
      // two captures of the SAME code differ by a couple of anti-aliased edge pixels on a rounded
      // button, so up to 8 such pixels in 1.3 million is treated as rendering noise
      if (changed < 0 || changed > 8) diffs.push(`${file}: ${changed < 0 ? 'size changed' : `${changed} px differ`}`)
    }
    check(diffs.length === 0, 'teacher pages look the same as "before" (10 screenshots, phone and desktop; at most 8 edge pixels of noise each)', diffs.join(' · '))
  }
} finally {
  await browser?.close()
  try { process.kill(-vite.pid) } catch { /* already gone */ }
}
const failed = results.filter((x) => !x).length
console.log(`\n${failed ? 'STUDENT UI SHOTS: PROBLEMS' : 'STUDENT UI SHOTS OK'} (${LABEL}) — ${results.length - failed} of ${results.length} checks · ${DIR}`)
process.exit(failed ? 1 : 0)
