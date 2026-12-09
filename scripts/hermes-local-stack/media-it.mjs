#!/usr/bin/env node
// Learning Media Center (Phase 10, migration 0045) — end-to-end test on the local stack (real Auth,
// PostgREST, RLS, every migration). DEV ONLY, invented data only.
//
//   node scripts/hermes-local-stack/media-it.mjs [screenshot-dir]
//
// Database / API as each user: URL rules (https only, no javascript:/data:/http:), embed allowlist,
// whole-school publishing for admins only, other teachers' rooms and subjects refused, drafts /
// hidden / archived unreadable by id, other-room and unapproved students see nothing, openings only
// through the RPC, per-room statistics only for the owner, notifications once and only to the right
// rooms, private cover storage, scores and attendance untouched.
// Browser: teacher adds a game by URL (embed) and a site (new tab), previews as a student (nothing
// recorded), publishes to a chosen room, reads the statistics; student finds it (search, category),
// starts the embedded game, opens the external site (no referrer, no opener, URL unchanged), sees the
// fallback when a site refuses to be framed, gets the notification; another room's student gets
// "not found" by direct URL; phone layout. The local stack has no Storage API, so the cover UPLOAD
// itself is not exercised in the browser (the storage policies are checked in SQL as each user).
//
//   MEDIA_IT_DIST=1 node scripts/hermes-local-stack/media-it.mjs [screenshot-dir]
//
// runs the same browser steps against the PRODUCTION BUILD served with the headers from vercel.json
// (Content-Security-Policy and friends), fails on any CSP violation, and probes the directives
// directly: https iframes and <object> PDFs (https and blob:) allowed, a plain-http frame refused.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, normalize } from 'node:path'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium, devices } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/media-shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54989
const WEB = `http://127.0.0.1:${PORT}`
const sql = (statement, vars = {}) => {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it']
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  return execFileSync('psql', args, { input: `${statement};\n`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
}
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
const email = (k) => `md.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูมาลี ทดสอบสื่อ' })
const T2 = await mkUser(email('t2'), { display_name: 'ครูวีระ ทดสอบ' })
const AD = await mkUser(email('ad'), { display_name: 'ผู้ดูแล ทดสอบ' })
const U1 = await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนห้องหนึ่ง' })
const U2 = await mkUser(email('s2'), { intended_role: 'student', display_name: 'นักเรียนห้องสอง' })
const U3 = await mkUser(email('s3'), { intended_role: 'student', display_name: 'รออนุมัติ' })
const U4 = await mkUser(email('s4'), { intended_role: 'student', display_name: 'นักเรียนห้องสาม' })
sql(`set session_replication_role = replica; update public.profiles set role = 'admin' where id = :'a'; set session_replication_role = origin`, { a: AD })

const f = { roomA: id(), roomB: id(), roomC: id(), math: id(), sci: id(), other: id(), s1: id(), s2: id(), s3: id(), s4: id(), unit: id(), asg: id() }
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'roomA', :'t1', 'ม.1/1', 'ม.1', '1', '2569', '2'), (:'roomB', :'t1', 'ม.1/2', 'ม.1', '2', '2569', '2'), (:'roomC', :'t2', 'ม.3/5', 'ม.3', '5', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'math', :'t1', 'คณิตศาสตร์ทดลอง', 'ค21101', '2569', '2'), (:'sci', :'t1', 'วิทยาศาสตร์ทดลอง', 'ว21101', '2569', '2'), (:'other', :'t2', 'ประวัติศาสตร์ทดลอง', 'ส23102', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'math', :'roomA'), (:'math', :'roomB'), (:'sci', :'roomA'), (:'other', :'roomC');
  insert into public.students (id, student_code, number, first_name, last_name) values
    (:'s1', '50001', 1, 'ทดลอง', 'หนึ่ง'), (:'s2', '50002', 1, 'ทดลอง', 'สอง'), (:'s3', '50003', 2, 'รอ', 'อนุมัติ'), (:'s4', '50004', 1, 'ทดลอง', 'สาม');
  insert into public.classroom_students (classroom_id, student_id) values (:'roomA', :'s1'), (:'roomB', :'s2'), (:'roomA', :'s3'), (:'roomC', :'s4');
  insert into public.assignments (id, subject_id, classroom_id, title, max_score, due_date) values (:'asg', :'math', :'roomA', 'ใบงานทดลอง', 10, current_date + 3);
  insert into public.assignment_submissions (assignment_id, student_id, status, score, reviewed_at) values (:'asg', :'s1', 'submitted', 8, now());
  insert into public.learning_units (id, subject_id, title, status, created_by) values (:'unit', :'math', 'หน่วยที่ 1 จำนวนเต็ม', 'published', :'t1');
  insert into public.learning_unit_classrooms (unit_id, classroom_id, created_by) values (:'unit', :'roomA', :'t1');
  set session_replication_role = origin`, { ...f, t1: T1, t2: T2 })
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
const ad = await client('ad')
const s1 = await client('s1')
const s2 = await client('s2')
const s3 = await client('s3')
const s4 = await client('s4')
for (const [c, sid, uid, teacher] of [[s1, f.s1, U1, t1], [s2, f.s2, U2, t1], [s4, f.s4, U4, t2]]) {
  const asked = await c.from('student_account_link_requests').insert({ student_id: sid, requested_by: uid }).select('id').single()
  if (asked.error) throw new Error(`link: ${asked.error.message}`)
  const ok = await teacher.rpc('approve_student_link_request', { p_request_id: asked.data.id })
  if (ok.error) throw new Error(`approve: ${ok.error.message}`)
}
await s3.from('student_account_link_requests').insert({ student_id: f.s3, requested_by: U3 })

const visible = async (c, mediaId) => ((await c.from('learning_media').select('id').eq('id', mediaId)).data ?? []).length === 1
const notices = (uid, mediaId) => sql(`select count(*) from public.notifications where recipient_user_id = :'u' and notification_type = 'media_published' and entity_id = :'m'`, { u: uid, m: mediaId })

// ── database / API ───────────────────────────────────────────────────
head('database — URL rules, embed allowlist, scope')
const base = { owner_id: T1, title: 'ทดสอบ', category: 'educational_game' }
for (const bad of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'http://example.org/game', 'https://user@example.org/', 'https://example.org/a b', 'ftp://example.org/x']) {
  check(!!(await t1.from('learning_media').insert({ ...base, url: bad })).error, `the database refuses url ${JSON.stringify(bad.slice(0, 30))}`)
}
check(!!(await t1.from('learning_media').insert({ ...base, url: 'https://not-allowed.example/game', display_mode: 'embed' })).error, 'embed is refused for a host outside the allowlist')
check(!(await t1.from('learning_media').insert({ ...base, url: 'https://not-allowed.example/game' })).error, 'the same host is accepted as "open in a new tab"')
check(!!(await t1.from('learning_media').insert({ ...base, url: 'https://wordwall.net/x', audience: 'school' })).error, 'a regular teacher cannot publish to the whole school')
check(!!(await t1.from('learning_media').insert({ ...base, owner_id: T2, url: 'https://wordwall.net/x' })).error, 'a teacher cannot create an item owned by someone else')
check(!!(await s1.from('learning_media').insert({ ...base, owner_id: U1, url: 'https://wordwall.net/x' })).error, 'a student cannot create media')
check(!!(await t1.from('learning_media_embed_hosts').insert({ host: 'evil.example' })).error, 'only an admin can change the embed allowlist')
// a host removed from the allowlist later must not lock the teacher out of hiding / archiving
const tempHost = `removed-${id().slice(0, 8)}.example`
sql(`insert into public.learning_media_embed_hosts (host) values (:'h')`, { h: tempHost })
const onRemoved = (await t1.from('learning_media').insert({ ...base, title: 'โฮสต์ที่ถูกถอด', url: `https://${tempHost}/g`, display_mode: 'embed' }).select('id').single()).data
sql(`delete from public.learning_media_embed_hosts where host = :'h'`, { h: tempHost })
check(!(await t1.from('learning_media').update({ status: 'archived' }).eq('id', onRemoved.id)).error, 'after an admin removes a host, the owner can still archive an existing embedded item')
check(!!(await t1.from('learning_media').update({ url: `https://${tempHost}/other` }).eq('id', onRemoved.id)).error, 'but cannot set a new embed link on the removed host')

const m1 = (await t1.from('learning_media').insert({ ...base, title: 'สื่อห้อง 1/1', url: 'https://wordwall.net/play/1', display_mode: 'embed', audience: 'classrooms' }).select('id, publisher_name').single()).data
check(m1?.publisher_name === 'ครูมาลี ทดสอบสื่อ', 'publisher name is taken from the owner profile by the server')
check(!(await t1.from('learning_media_classrooms').insert({ media_id: m1.id, classroom_id: f.roomA })).error, 'the teacher targets their own room')
check(!!(await t1.from('learning_media_classrooms').insert({ media_id: m1.id, classroom_id: f.roomC })).error, "another teacher's room is refused")
check(!!(await t1.from('learning_media_subjects').insert({ media_id: m1.id, subject_id: f.other })).error, "another teacher's subject is refused")
check(!(await t1.from('learning_media_subjects').insert({ media_id: m1.id, subject_id: f.math })).error && sql(`select subject_name from public.learning_media_subjects where media_id = :'m'`, { m: m1.id }) === 'คณิตศาสตร์ทดลอง', 'own subject linked, its name kept for students')
check(!(await t1.from('learning_media_units').insert({ media_id: m1.id, unit_id: f.unit })).error, 'own unit linked')

head('visibility — drafts, rooms, unapproved accounts')
check(!(await visible(s1, m1.id)), 'a draft is unreadable by id, even for a student of the target room')
await t1.from('learning_media').update({ status: 'published' }).eq('id', m1.id)
check(await visible(s1, m1.id), 'published: the student of the target room reads it')
check(!(await visible(s2, m1.id)), 'a student of another room of the same teacher does not')
check(!(await visible(s4, m1.id)), "a student of another teacher's room does not")
check(!(await visible(s3, m1.id)), 'an unapproved account in the target room does not')
check(!(await visible(t2, m1.id)), 'another teacher cannot read it')
check(!!(await t2.from('learning_media').update({ title: 'x' }).eq('id', m1.id).select('id')).data?.length === false, 'another teacher cannot change it')
check(((await s1.from('learning_media_classrooms').select('classroom_id').eq('media_id', m1.id)).data ?? []).length === 0, 'students never read the target room list')
check(((await s1.from('learning_media_units').select('unit_id').eq('media_id', m1.id)).data ?? []).length === 1, 'the student sees the linked unit (it is published to their room)')
check(notices(U1, m1.id) === '1' && notices(U2, m1.id) === '0' && notices(U3, m1.id) === '0' && notices(U4, m1.id) === '0', 'publishing notified only the approved student of the target room')
await t1.from('learning_media').update({ status: 'hidden' }).eq('id', m1.id)
check(!(await visible(s1, m1.id)), 'hidden: unreadable by id again')
await t1.from('learning_media').update({ status: 'published' }).eq('id', m1.id)
check(notices(U1, m1.id) === '1', 're-publishing does not notify twice')

const m2 = (await t1.from('learning_media').insert({ ...base, title: 'สื่อทุกห้องคณิต', url: 'https://example.org/sim', category: 'simulation', audience: 'subjects' }).select('id').single()).data
await t1.from('learning_media_subjects').insert({ media_id: m2.id, subject_id: f.math })
await t1.from('learning_media').update({ status: 'published' }).eq('id', m2.id)
check(await visible(s1, m2.id) && await visible(s2, m2.id) && !(await visible(s4, m2.id)), '"every room of a subject": both rooms of the subject, nobody else')
check(notices(U2, m2.id) === '1' && notices(U4, m2.id) === '0', 'subject-wide publishing notified both rooms only')

const m3 = (await ad.from('learning_media').insert({ owner_id: AD, title: 'พิพิธภัณฑ์ทั้งโรงเรียน', url: 'https://example.org/museum', category: 'virtual_museum', audience: 'school', status: 'published' }).select('id').single())
check(!m3.error, 'an admin publishes to the whole school', m3.error?.message)
check(await visible(s1, m3.data.id) && await visible(s4, m3.data.id) && !(await visible(s3, m3.data.id)), 'whole school: every approved student, never an unapproved account')
await ad.from('learning_media').update({ status: 'archived' }).eq('id', m3.data.id)
check(!(await visible(s1, m3.data.id)), 'archived: unreadable')
check(!!(await t1.from('learning_media').delete().eq('id', m1.id)).error || sql(`select count(*) from public.learning_media where id = :'m'`, { m: m1.id }) === '1', 'media cannot be hard-deleted (archive only)')

head('openings and statistics')
check(!(await s1.rpc('open_learning_media', { p_media_id: m1.id })).error && !(await s1.rpc('open_learning_media', { p_media_id: m1.id })).error, 'the student records two openings through the RPC')
check(sql(`select open_count from public.learning_media_views where media_id = :'m' and student_id = :'s'`, { m: m1.id, s: f.s1 }) === '2', 'one row per student, counted twice')
check(!!(await s2.rpc('open_learning_media', { p_media_id: m1.id })).error, 'a student who cannot see the item cannot record an opening')
check(!!(await s1.from('learning_media_views').insert({ media_id: m1.id, student_id: f.s1 })).error && !!(await s1.from('learning_media_views').update({ open_count: 99 }).eq('media_id', m1.id).select().then((r) => r.error ?? (r.data?.length ? null : 'none'))), 'students cannot write view rows directly')
check(((await s2.from('learning_media_views').select('media_id')).data ?? []).length === 0, "a student cannot read another student's openings")
const stats = (await t1.rpc('learning_media_classroom_stats', { p_media_id: m1.id })).data ?? []
check(stats.length === 1 && stats[0].eligible_students === 1 && stats[0].opened_students === 1 && stats[0].open_count === 2, 'per-room statistics for the owner: 1 of 1 approved student opened it, 2 times', JSON.stringify(stats))
check(((await t2.rpc('learning_media_classroom_stats', { p_media_id: m1.id })).data ?? []).length === 0, 'another teacher gets no statistics for it')
check(((await t2.from('learning_media_views').select('media_id').eq('media_id', m1.id)).data ?? []).length === 0, "another teacher cannot read its openings")

head('cover storage (private bucket, SQL as each user)')
const coverPub = `${T1}/${id()}.png`
const coverDraft = `${T1}/${id()}.png`
const draftId = (await t1.from('learning_media').insert({ ...base, title: 'ร่าง', url: 'https://example.org/d' }).select('id').single()).data.id
sql(`insert into storage.objects (bucket_id, name, owner) values ('learning-media', :'p', :'t'), ('learning-media', :'d', :'t');
  update public.learning_media set cover_path = :'p' where id = :'m1'; update public.learning_media set cover_path = :'d' where id = :'md'`, { p: coverPub, d: coverDraft, t: T1, m1: m1.id, md: draftId })
const seen = (uid) => sqlAs(uid, `select coalesce(string_agg(name, ','), '') from storage.objects where bucket_id = 'learning-media'`).out
check(seen(U1).includes(coverPub) && !seen(U1).includes(coverDraft), "the student reads the published item's cover, not the draft's")
check(!seen(U2).includes(coverPub) && !seen(U3).includes(coverPub) && !seen(T2).includes(coverPub), 'other room, unapproved account and another teacher cannot read it')
check(sqlAs(T1, `insert into storage.objects (bucket_id, name) values ('learning-media', :'n')`, { n: `${T1}/${id()}.png` }).ok, 'the teacher uploads into their own folder')
check(!sqlAs(T1, `insert into storage.objects (bucket_id, name) values ('learning-media', :'n')`, { n: `${T2}/${id()}.png` }).ok, "not into another teacher's folder")
check(!sqlAs(U1, `insert into storage.objects (bucket_id, name) values ('learning-media', :'n')`, { n: `${U1}/${id()}.png` }).ok, 'a student cannot upload')
check(sql(`select public::text || ':' || file_size_limit || ':' || array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'learning-media'`) === 'false:2097152:image/jpeg,image/png,image/webp', 'bucket: private, 2 MB, images only (no SVG, no HTML)')

// ── browser ──────────────────────────────────────────────────────────
const DIST = process.env.MEDIA_IT_DIST === '1'
const appEnv = { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }
let vite = null
let distServer = null
if (DIST) {
  // the production build, served the way Vercel serves it: SPA rewrite + the headers in vercel.json
  const outDir = `${STATE}/media-dist`
  execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir'], { env: appEnv, stdio: 'ignore' })
  const vercel = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'))
  const allPaths = vercel.headers.find((h) => h.source === '/(.*)').headers
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' }
  distServer = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, WEB).pathname)).replace(/^(\.\.[/\\])+/, '')
    let file = join(outDir, path)
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(outDir, 'index.html')
    for (const h of allPaths) res.setHeader(h.key, h.value)
    res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream')
    res.end(readFileSync(file))
  }).listen(PORT, '127.0.0.1')
} else {
  vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { env: appEnv, stdio: 'ignore', detached: true })
}
const cspViolations = []
const watch = (page) => {
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message.slice(0, 200)))
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) cspViolations.push(m.text().slice(0, 200)) })
  return page
}
let browser
let gameId = null
let siteId = null
try {
  for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
  browser = await chromium.launch()
  // third-party sites, served locally: a game that may be framed, a site that refuses framing,
  // and a site that reports what it received (referrer, opener)
  const fakeSites = async (ctx) => {
    await ctx.route('https://wordwall.net/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><title>game</title><h1 id="g">เกมทดสอบในกรอบ</h1>' }))
    await ctx.route('https://www.geogebra.org/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', headers: { 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'" }, body: '<!doctype html><h1>refuses framing</h1>' }))
    await ctx.route('https://example.org/**', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><script>document.title = "ref=" + document.referrer + ";opener=" + (window.opener === null)</script>' }))
  }
  const loginAt = async (page, path, who) => {
    await page.goto(`${WEB}${path}`)
    await page.locator('input[type="email"]').fill(email(who))
    await page.locator('input[type="password"]').fill(password)
    await page.locator('form button[type="submit"]').click()
  }
  const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)

  head('teacher — จัดการสื่อการเรียนรู้ (desktop)')
  const tctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await fakeSites(tctx)
  const tp = watch(await tctx.newPage())
  await loginAt(tp, '/login', 't1')
  await tp.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
  await tp.getByRole('link', { name: 'จัดการสื่อการเรียนรู้' }).first().click()
  await tp.waitForURL(/\/teacher\/media$/)
  await tp.getByTestId('teacher-media-page').waitFor()
  check(await tp.getByTestId('teacher-media-row').count() >= 2, 'the sidebar menu opens the media list with the teacher\'s own items')

  await tp.getByTestId('media-new').click()
  await tp.getByTestId('teacher-media-editor').waitFor()
  await tp.getByTestId('media-url').fill('javascript:alert(1)')
  check(await tp.getByTestId('media-url-error').isVisible(), 'the form explains that only https links are accepted')
  await tp.getByTestId('media-title').fill('เกมจับคู่จำนวนเต็ม')
  await tp.getByTestId('media-url').fill('https://wordwall.net/play/123/456/789')
  await tp.getByTestId('mode-embed').check()
  await tp.getByTestId('media-category').selectOption('educational_game')
  await tp.getByPlaceholder('สื่อนี้ช่วยให้นักเรียนได้เรียนรู้อะไร').fill('ฝึกจับคู่จำนวนเต็มบวกและลบกับตำแหน่งบนเส้นจำนวน')
  await tp.getByPlaceholder('ขั้นตอนการเล่นหรือการใช้งาน').fill('กดเริ่ม แล้วลากบัตรตัวเลขไปวางให้ตรงตำแหน่ง')
  await tp.locator('textarea').nth(2).fill('บอกตำแหน่งของจำนวนเต็มบนเส้นจำนวนได้\nเปรียบเทียบจำนวนเต็มได้')
  await tp.getByTestId('media-featured').check()
  await tp.getByTestId('media-cover-input').setInputFiles({ name: 'cover.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') })
  check(await tp.getByText('ภาพปกต้องเป็นไฟล์ JPG, PNG หรือ WebP').first().waitFor({ timeout: 5000 }).then(() => true, () => false), 'an SVG cover is refused before upload')
  await tp.getByTestId('media-publish').click()
  check(await tp.getByTestId('media-problems').getByText('เลือกห้องเรียนอย่างน้อย 1 ห้อง').isVisible(), 'publishing without a room explains what is missing')
  await tp.getByTestId('media-classrooms').getByLabel(/ม\.1\/1/).check()
  await tp.getByTestId('media-subjects').getByLabel(/คณิตศาสตร์ทดลอง/).check()
  await tp.locator('summary', { hasText: 'หน่วยการเรียนรู้ที่เกี่ยวข้อง' }).click()
  await tp.getByTestId('media-units').first().getByLabel(/หน่วยที่ 1 จำนวนเต็ม/).check()
  await tp.screenshot({ path: `${SHOTS}/teacher-media-editor.png`, fullPage: true })
  await tp.getByTestId('media-save').click()
  await tp.waitForURL(/\/teacher\/media\/[0-9a-f-]{36}$/)
  gameId = tp.url().split('/').pop()
  check(sql(`select status || ':' || display_mode || ':' || featured from public.learning_media where id = :'m'`, { m: gameId }) === 'draft:embed:true', 'saved as a draft, embed mode, featured')
  check(notices(U1, gameId) === '0', 'a draft notifies nobody')

  await tp.getByTestId('media-preview').click()
  await tp.getByTestId('media-preview-banner').waitFor()
  check(await tp.getByTestId('media-stage-embed').isVisible(), 'preview shows the student page with the embedded stage')
  await tp.getByTestId('media-start').click()
  await tp.getByTestId('media-frame').waitFor()
  check(await tp.frameLocator('[data-testid="media-frame"]').locator('#g').waitFor({ timeout: 10000 }).then(() => true, () => false), 'the allowlisted game loads inside the sandboxed frame')
  check(sql(`select count(*) from public.learning_media_views where media_id = :'m'`, { m: gameId }) === '0', 'the preview records no opening and creates no student')
  await tp.screenshot({ path: `${SHOTS}/teacher-media-preview.png`, fullPage: true })
  await tp.getByRole('link', { name: 'กลับไปแก้ไข' }).click()
  await tp.getByTestId('media-publish').click()
  await tp.waitForURL(/\/teacher\/media$/)
  check(sql(`select status from public.learning_media where id = :'m'`, { m: gameId }) === 'published', 'published from the editor')
  check(notices(U1, gameId) === '1' && notices(U2, gameId) === '0', 'the student of ม.1/1 is notified, ม.1/2 is not')

  await tp.getByTestId('media-new').click()
  await tp.getByTestId('media-title').fill('แหล่งเรียนรู้เส้นจำนวน')
  await tp.getByTestId('media-url').fill('https://example.org/numberline?lang=th')
  check(await tp.getByTestId('mode-embed').isDisabled(), 'embed cannot be chosen for a site outside the allowlist')
  await tp.getByTestId('media-category').selectOption('learning_website')
  await tp.getByTestId('audience-subjects').check()
  check(await tp.getByTestId('audience-school').isDisabled(), '"whole school" is not offered to a regular teacher')
  await tp.getByTestId('media-subjects').getByLabel(/คณิตศาสตร์ทดลอง/).check()
  await tp.getByTestId('media-publish').click()
  await tp.waitForURL(/\/teacher\/media$/)
  siteId = sql(`select id from public.learning_media where title = 'แหล่งเรียนรู้เส้นจำนวน' and owner_id = :'t'`, { t: T1 })
  check(sql(`select status || ':' || display_mode || ':' || audience from public.learning_media where id = :'m'`, { m: siteId }) === 'published:external:subjects', 'second item: new-tab site published to every room of the subject')

  head('student — สื่อการเรียนรู้ (desktop)')
  const sctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await fakeSites(sctx)
  const sp = watch(await sctx.newPage())
  await loginAt(sp, '/student/login', 's1')
  await sp.waitForURL(/student\/dashboard/, { timeout: 30000 })
  await sp.getByRole('link', { name: 'สื่อการเรียนรู้' }).first().click()
  await sp.getByTestId('student-media-page').waitFor()
  await sp.getByTestId('media-hero').waitFor()
  check((await sp.getByTestId('media-hero').innerText()).includes('เกมจับคู่จำนวนเต็ม'), 'the featured game is the hero')
  const titles = await sp.getByTestId('student-media-page').innerText()
  check(titles.includes('สื่อห้อง 1/1') && titles.includes('สื่อทุกห้องคณิต') && titles.includes('แหล่งเรียนรู้เส้นจำนวน') && !titles.includes('พิพิธภัณฑ์ทั้งโรงเรียน') && !titles.includes('ร่าง'), 'the gallery lists only published items for this student (no archived, no draft)')
  check(await sp.locator('[data-testid="media-newest"] a', { hasText: 'เล่นเกม' }).count() >= 1, 'game cards offer "เล่นเกม"')
  await sp.screenshot({ path: `${SHOTS}/student-media-desktop.png`, fullPage: true })
  await sp.getByTestId('media-search').fill('เส้นจำนวน')
  check(await sp.getByTestId('media-result').count() === 2, 'search finds the two items about the number line', String(await sp.getByTestId('media-result').count()))
  await sp.getByTestId('media-search').fill('')
  await sp.getByRole('radio', { name: /สถานการณ์จำลอง/ }).click()
  check(await sp.getByTestId('media-result').count() === 1, 'category filter: one simulation')
  await sp.getByRole('radio', { name: /ทั้งหมด/ }).click()

  await sp.goto(`${WEB}/student/media/${gameId}`)
  await sp.getByTestId('media-detail').waitFor()
  check(await sp.getByTestId('media-frame').count() === 0, 'nothing from the game site loads before the student presses start')
  await sp.getByTestId('media-start').click()
  check(await sp.frameLocator('[data-testid="media-frame"]').locator('#g').waitFor({ timeout: 10000 }).then(() => true, () => false), 'student: the game plays inside the page')
  const frame = sp.getByTestId('media-frame')
  check((await frame.getAttribute('sandbox')).split(' ').includes('allow-scripts') && !(await frame.getAttribute('sandbox')).includes('allow-top-navigation') && (await frame.getAttribute('referrerpolicy')) === 'no-referrer' && (await frame.getAttribute('allow')) === 'fullscreen', 'frame: sandboxed, no top navigation, no referrer, fullscreen only')
  check((await frame.getAttribute('src')) === 'https://wordwall.net/play/123/456/789', 'the frame URL is exactly the stored link (no token, no student data)')
  check(await sp.getByTestId('media-open-external').isVisible(), '"เปิดในแท็บใหม่" stays available next to the frame')
  check(await sp.getByText('จุดประสงค์การเรียนรู้').isVisible() && await sp.getByText('หน่วยที่ 1 จำนวนเต็ม').isVisible(), 'objectives and the linked unit are shown')
  await sleep(500)
  check(sql(`select open_count from public.learning_media_views where media_id = :'m' and student_id = :'s'`, { m: gameId, s: f.s1 }) === '1', 'pressing start recorded one opening')
  await sp.screenshot({ path: `${SHOTS}/student-media-player-embed.png`, fullPage: true })

  await sp.goto(`${WEB}/student/media/${siteId}`)
  await sp.getByTestId('media-stage-external').waitFor()
  const [popup] = await Promise.all([sp.waitForEvent('popup'), sp.getByTestId('media-open-external').first().click()])
  await popup.waitForLoadState()
  await sleep(300)
  check(popup.url() === 'https://example.org/numberline?lang=th', 'the external site opens in a new tab with the link unchanged', popup.url())
  check((await popup.title()) === 'ref=;opener=true', 'the external site gets no referrer and no window.opener', await popup.title())
  await popup.close()
  await sp.screenshot({ path: `${SHOTS}/student-media-player-external.png`, fullPage: true })

  // a site that refuses to be framed: the fallback stays usable (no proxy is ever used)
  const refusing = (await t1.from('learning_media').insert({ owner_id: T1, title: 'สื่อที่ไม่ยอมให้ฝัง', url: 'https://www.geogebra.org/m/abc', display_mode: 'embed', category: 'simulation', status: 'published' }).select('id').single()).data.id
  await t1.from('learning_media_classrooms').insert({ media_id: refusing, classroom_id: f.roomA })
  await sp.goto(`${WEB}/student/media/${refusing}`)
  await sp.getByTestId('media-start').click()
  await sleep(1500)
  const refusedContent = await sp.frameLocator('[data-testid="media-frame"]').locator('h1').isVisible().catch(() => false)
  check(!refusedContent, 'the browser blocks the refusing site inside the frame (X-Frame-Options honoured, no proxy)')
  check(await sp.getByTestId('media-open-external').isVisible() && (await sp.getByTestId('media-frame-hint').innerText()).includes('เปิดในแท็บใหม่'), 'fallback: the "open in a new tab" button and the hint are shown')
  const fallbackBox = await sp.getByTestId('media-open-external').boundingBox()
  check(!!fallbackBox && fallbackBox.y >= 0 && fallbackBox.y + fallbackBox.height <= 900, 'the fallback button is on screen without scrolling (1440×900)', JSON.stringify(fallbackBox))
  await sp.screenshot({ path: `${SHOTS}/student-media-refused-fallback.png` })

  await sp.goto(`${WEB}/student/notifications`)
  await sp.getByText('มีสื่อการเรียนรู้ใหม่').first().waitFor()
  await sp.getByText('“เกมจับคู่จำนวนเต็ม”').first().click()
  await sp.waitForURL(new RegExp(`/student/media/${gameId}`))
  check(true, 'the notification opens the media page')

  head('student of another room, phone layout')
  const octx = await browser.newContext({ ...devices['iPhone 13'] })
  await fakeSites(octx)
  const op = watch(await octx.newPage())
  await loginAt(op, '/student/login', 's2')
  await op.waitForURL(/student\/dashboard/, { timeout: 30000 })
  await op.goto(`${WEB}/student/media/${gameId}`)
  const nf = await op.getByTestId('media-not-found').waitFor({ timeout: 15000 }).then(() => true, () => false)
  if (!nf) { await op.screenshot({ path: `${SHOTS}/debug-other-room.png`, fullPage: true }); console.log('URL', op.url()) }
  check(nf, "another room's student gets \"not found\" by direct URL")
  await op.goto(`${WEB}/student/media`)
  await op.getByTestId('student-media-page').waitFor()
  await op.getByTestId('media-newest').first().waitFor()
  const otext = await op.getByTestId('student-media-page').innerText()
  check(otext.includes('สื่อทุกห้องคณิต') && otext.includes('แหล่งเรียนรู้เส้นจำนวน') && !otext.includes('เกมจับคู่จำนวนเต็ม'), 'ม.1/2 sees only the subject-wide items')
  check(await noOverflow(op), 'phone: no horizontal scrolling on the gallery')
  await op.screenshot({ path: `${SHOTS}/student-media-mobile.png`, fullPage: true })
  await op.getByRole('button', { name: /เพิ่มเติม/ }).click()
  check(await op.getByRole('link', { name: 'สื่อการเรียนรู้' }).last().isVisible(), 'phone: "สื่อการเรียนรู้" is under "เพิ่มเติม"')
  await op.goto(`${WEB}/student/media/${siteId}`)
  await op.getByTestId('media-stage-external').waitFor()
  check(await noOverflow(op), 'phone: no horizontal scrolling on the media page')
  await op.screenshot({ path: `${SHOTS}/student-media-player-mobile.png`, fullPage: true })

  const pctx = await browser.newContext({ ...devices['iPhone 13'] })
  const pp = watch(await pctx.newPage())
  await loginAt(pp, '/student/login', 's3')
  await sleep(3000)
  await pp.goto(`${WEB}/student/media`)
  await sleep(2000)
  check(!/\/student\/media$/.test(pp.url()) || (await pp.getByTestId('media-newest').count()) === 0, 'an unapproved account never reaches media (sent to the link/pending page)', pp.url())

  head('teacher — statistics, unpublish')
  await tp.goto(`${WEB}/teacher/media`)
  const row = tp.getByTestId('teacher-media-row').filter({ hasText: 'เกมจับคู่จำนวนเต็ม' })
  check((await row.innerText()).includes('เปิด 1 ครั้ง') && (await row.innerText()).includes('นักเรียน 1 คน'), 'the list shows openings and students for the game')
  await row.getByTestId('media-stats-toggle').click()
  await tp.getByTestId('media-classroom-stats').locator('table').waitFor()
  check((await tp.getByTestId('media-classroom-stats').innerText()).includes('1 / 1'), 'per-room table: 1 of 1 approved student opened it')
  await tp.screenshot({ path: `${SHOTS}/teacher-media-list.png`, fullPage: true })
  await tp.goto(`${WEB}/teacher/media/${gameId}`)
  await tp.getByTestId('media-hide').click()
  await sleep(800)
  check(sql(`select status from public.learning_media where id = :'m'`, { m: gameId }) === 'hidden', 'the teacher unpublishes (hides) the game')
  await sp.goto(`${WEB}/student/media/${gameId}`)
  const hiddenGone = await sp.getByTestId('media-not-found').waitFor({ timeout: 15000 }).then(() => true, () => false)
  if (!hiddenGone) await sp.screenshot({ path: `${SHOTS}/debug-hidden.png`, fullPage: true })
  check(hiddenGone, 'after hiding, the student gets "not found" by direct URL')

  const tm = await browser.newContext({ ...devices['iPad Mini'] })
  const tmp = watch(await tm.newPage())
  await loginAt(tmp, '/login', 't1')
  await tmp.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
  await tmp.goto(`${WEB}/teacher/media/${siteId}`)
  await tmp.getByTestId('teacher-media-editor').waitFor()
  check(await noOverflow(tmp), 'tablet: the editor fits without horizontal scrolling')
  await tmp.screenshot({ path: `${SHOTS}/teacher-media-editor-tablet.png`, fullPage: true })
  if (DIST) {
    head('production build with the vercel.json headers')
    const res = await fetch(`${WEB}/student/media`)
    check(/frame-src 'self' https: blob:/.test(res.headers.get('content-security-policy') ?? ''), 'every route is served with the Content-Security-Policy from vercel.json')
    const pctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    await fakeSites(pctx)
    await pctx.route('https://files.example.test/**', (r) => r.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n%%EOF' }))
    const pp = watch(await pctx.newPage())
    await pp.goto(`${WEB}/student/login`)
    await pp.locator('input[type="email"]').waitFor()
    const probe = await pp.evaluate(async () => {
      const seen = []
      document.addEventListener('securitypolicyviolation', (e) => seen.push(`${e.violatedDirective} ${e.blockedURI}`))
      const blob = URL.createObjectURL(new Blob(['%PDF-1.4\n%%EOF'], { type: 'application/pdf' }))
      const add = (tag, attrs) => { const el = document.createElement(tag); Object.assign(el, attrs); el.style.cssText = 'width:4px;height:4px'; document.body.append(el) }
      add('object', { type: 'application/pdf', data: 'https://files.example.test/sheet.pdf' })
      add('object', { type: 'application/pdf', data: blob })
      add('iframe', { src: 'https://wordwall.net/play/1' })
      add('iframe', { src: 'http://insecure.example.test/game' })
      await new Promise((r) => setTimeout(r, 2000))
      return seen
    })
    check(!probe.some((v) => /object-src|plugin/.test(v)), 'a PDF in <object> (signed https URL or blob:) is not blocked — the Phase 4 PDF preview keeps working', probe.join(' | '))
    check(!probe.some((v) => /wordwall/.test(v)), 'an https game in an iframe is allowed', probe.join(' | '))
    check(probe.some((v) => /frame-src/.test(v) && /insecure\.example\.test/.test(v)), 'a plain-http frame is refused by the CSP (the policy is really in force)', probe.join(' | '))
    await pctx.close()
  }
} finally {
  await browser?.close()
  if (vite) try { process.kill(-vite.pid) } catch { /* gone */ }
  distServer?.close()
}
// expected and excluded: the deliberate http probe, and the refusing site's OWN policy (frame-ancestors)
const ours = cspViolations.filter((m) => !/insecure\.example\.test/.test(m) && !/geogebra\.org.*frame-ancestors 'none'/.test(m))
if (DIST) check(ours.length === 0, 'no violation of our Content-Security-Policy anywhere in the teacher and student flows', ours.join(' | '))

check(checksum() === before, 'existing scores and attendance are byte-for-byte unchanged')

const passed = results.filter(Boolean).length
console.log(`\n${passed === results.length ? 'MEDIA CENTER PASSED' : 'MEDIA CENTER FAILED'} — ${passed} of ${results.length} checks · screenshots: ${SHOTS}`)
process.exit(passed === results.length ? 0 : 1)
