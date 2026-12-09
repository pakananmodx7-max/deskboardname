#!/usr/bin/env node
// Student Learning Portal V2 — Phase 5 quality gate on the local stack (real Auth, PostgREST, RLS,
// every migration incl. 0043 + 0044). DEV ONLY, invented data only (no real student appears here).
//
//   node scripts/hermes-local-stack/portal-qa-it.mjs [screenshot-dir]
//
// 1. Realistic volume: one school-sized teacher (3 rooms × 40 students, 8 subjects, 200 lessons,
//    600 materials, 120 assignments, 2,400 attendance records, 300 notifications).
// 2. Performance: requests, bytes and rows the student dashboard / library / lesson pull for ONE
//    student; no other student's name in any response; no duplicate requests; videos lazy.
// 3. Permission matrix over the API (RLS) for: approved student, pending account, other-room
//    student, owner teacher, non-owner teacher.
// 4. Security: stored XSS as text, URL rules, progress forgery, notification forgery, cache
//    isolation between two accounts in one browser, session sign-out.
// 5. Responsive (360 / 390 / 768 / 1024 / 1440 / 1920) on every portal page: no sideways scroll,
//    bottom bar on phones, touch targets; accessibility: names, labels, focus ring, contrast.
// 6. Empty / error states: no courses, offline, database error, session expired, not found.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium, devices } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/portal-qa-shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const WEB = 'http://127.0.0.1:54998'
const sql = (statement, vars = {}) => {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it']
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  return execFileSync('psql', args, { input: `${statement};\n`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
}
const results = []
const notes = []
const check = (ok, label, detail = '') => {
  results.push(Boolean(ok))
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok || !detail ? '' : `  → ${detail}`}`)
}
const note = (label) => { notes.push(label); console.log(`info ${label}`) }
const head = (t) => console.log(`\n── ${t}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const id = () => randomUUID()

// ── fixtures ─────────────────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const email = (k) => `qa.${k}.${run}@example.com`
const mkUser = async (k, meta) => (await admin.auth.admin.createUser({ email: email(k), password, email_confirm: true, user_metadata: meta })).data.user.id
const T = await mkUser('t', { display_name: 'ครูเจ้าของวิชา' })
const T2 = await mkUser('t2', { display_name: 'ครูอีกคน' })
const UA = await mkUser('a', { intended_role: 'student', display_name: 'ผู้ทดสอบหนึ่ง' })
const UA2 = await mkUser('a2', { intended_role: 'student', display_name: 'ผู้ทดสอบสอง' })
const UB = await mkUser('b', { intended_role: 'student', display_name: 'ผู้ทดสอบห้องบี' })
const UP = await mkUser('p', { intended_role: 'student', display_name: 'รออนุมัติ' })
const UE = await mkUser('e', { intended_role: 'student', display_name: 'ยังไม่มีวิชา' })

const f = { roomA: id(), roomB: id(), roomC: id(), roomE: id(), sA: id(), sA2: id(), sB: id(), sP: id(), sE: id(), subOther: id() }
const subjects = Array.from({ length: 8 }, () => id())
const marker = 'เพื่อนลับ' // every other student's first name — must never reach this student's browser
const t0 = Date.now()
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'ra', :'t', 'ม.4/1', 'ม.4', '1', '2569', '2'), (:'rb', :'t', 'ม.4/2', 'ม.4', '2', '2569', '2'),
    (:'rc', :'t2', 'ม.5/1', 'ม.5', '1', '2569', '2'), (:'re', :'t', 'ม.4/9', 'ม.4', '9', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester)
    select s, :'t', (array['คณิตศาสตร์','ภาษาไทย','วิทยาศาสตร์','สังคมศึกษา','ภาษาอังกฤษ','ศิลปะ','สุขศึกษา','การงานอาชีพ'])[i] || 'พื้นฐาน', 'ว' || (31100 + i), '2569', '2'
      from unnest(:'subs'::uuid[]) with ordinality as x(s, i);
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values (:'so', :'t2', 'วิชาของครูอีกคน', 'อ32101', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) select s, :'ra' from unnest(:'subs'::uuid[]) s;
  insert into public.subject_classrooms (subject_id, classroom_id) select s, :'rb' from unnest((:'subs'::uuid[])[1:4]) s;
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'so', :'rc');
  insert into public.students (id, student_code, number, first_name, last_name) values
    (:'sa', '40001', 1, 'ผู้ทดสอบ', 'หนึ่ง'), (:'sa2', '40002', 2, 'ผู้ทดสอบ', 'สอง'), (:'sb', '40101', 1, 'ผู้ทดสอบ', 'ห้องบี'),
    (:'sp', '40003', 3, 'รอ', 'อนุมัติ'), (:'se', '40901', 1, 'ยังไม่มี', 'วิชา');
  insert into public.classroom_students (classroom_id, student_id) values (:'ra', :'sa'), (:'ra', :'sa2'), (:'rb', :'sb'), (:'ra', :'sp'), (:'re', :'se');
  set session_replication_role = origin`, { ra: f.roomA, rb: f.roomB, rc: f.roomC, re: f.roomE, t: T, t2: T2, so: f.subOther, sa: f.sA, sa2: f.sA2, sb: f.sB, sp: f.sP, se: f.sE, subs: `{${subjects.join(',')}}` })
// room rosters (simple loop keeps the SQL readable)
for (const [room, count] of [[f.roomA, 37], [f.roomB, 39], [f.roomC, 40]]) {
  sql(`set session_replication_role = replica;
    with s as (insert into public.students (student_code, number, first_name, last_name)
               select '9' || substr(md5(random()::text), 1, 6), g + 3, '${marker}' || g, 'นามสมมติ' from generate_series(1, :'c'::int) g returning id)
    insert into public.classroom_students (classroom_id, student_id) select :'r', id from s;
    set session_replication_role = origin`, { r: room, c: count })
}
// learning content: per subject 5 units × 5 lessons × 3 blocks, published to room A (units 1–2 also to room B)
sql(`set session_replication_role = replica;
  with u as (
    insert into public.learning_units (subject_id, title, description, status, sort_order, created_by)
    select s, 'หน่วยที่ ' || k || ' เรื่องทดสอบ', 'คำอธิบายหน่วย', 'published', k, :'t' from unnest(:'subs'::uuid[]) s, generate_series(1, 5) k
    returning id, subject_id, sort_order),
  uc as (insert into public.learning_unit_classrooms (unit_id, classroom_id, created_by)
         select id, :'ra'::uuid, :'t'::uuid from u union all select id, :'rb'::uuid, :'t'::uuid from u where sort_order <= 2 returning unit_id),
  l as (
    insert into public.learning_lessons (unit_id, subject_id, title, status, sort_order, created_by)
    select u.id, u.subject_id, 'บทที่ ' || k || ' ของหน่วย ' || u.sort_order, 'published', k, :'t' from u, generate_series(1, 5) k
    returning id)
  insert into public.learning_blocks (lesson_id, kind, title, body, url, sort_order, created_by)
  select l.id, b.kind, b.title, b.body, b.url, b.o, :'t' from l, (values
    ('youtube', 'คลิปบรรยาย', null, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 1),
    ('text', null, 'สรุปเนื้อหาสั้น ๆ ของบทเรียน', null, 2),
    ('link', 'แหล่งเรียนรู้เพิ่มเติม', null, 'https://example.org/read', 3)) b(kind, title, body, url, o);
  insert into public.assignments (subject_id, classroom_id, title, max_score, due_date)
    select s, :'ra', 'งานชิ้นที่ ' || k, 10, current_date + (k - 7) from unnest(:'subs'::uuid[]) s, generate_series(1, 15) k;
  insert into public.assignment_submissions (assignment_id, student_id, status, score, reviewed_at)
    select a.id, :'sa', 'submitted', (a.due_date - current_date + 10) % 11, now() from public.assignments a where a.classroom_id = :'ra' and a.due_date < current_date;
  with ses as (insert into public.attendance_sessions (classroom_id, subject_id, attendance_date, period_number)
               select :'ra', s, current_date - (k * 2), 1 from unnest((:'subs'::uuid[])[1:4]) s, generate_series(1, 15) k returning id, attendance_date)
  insert into public.attendance_records (attendance_session_id, student_id, status)
    select ses.id, cs.student_id, (array['present','present','present','late','absent','leave'])[1 + (extract(doy from ses.attendance_date)::int + cs.ord) % 6]
      from ses, (select student_id, row_number() over () ord from public.classroom_students where classroom_id = :'ra') cs;
  insert into public.notifications (recipient_user_id, notification_type, title, body, entity_type, entity_id, dedupe_key, created_at)
    select :'ua', 'lesson_published', 'มีบทเรียนใหม่', 'บทเรียนทดสอบ ' || g, 'learning_unit', gen_random_uuid(), 'qa:' || g, now() - g * interval '1 hour' from generate_series(1, 300) g;
  set session_replication_role = origin`, { ra: f.roomA, rb: f.roomB, t: T, sa: f.sA, ua: UA, subs: `{${subjects.join(',')}}` })
note(`fixtures: ${sql(`select count(*) from public.classroom_students where classroom_id in (:'a', :'b', :'c')`, { a: f.roomA, b: f.roomB, c: f.roomC })} students in 3 rooms, ` +
  `${sql(`select count(*) from public.learning_lessons where subject_id = any(:'s'::uuid[])`, { s: `{${subjects.join(',')}}` })} lessons, ` +
  `${sql(`select count(*) from public.learning_blocks b join public.learning_lessons l on l.id = b.lesson_id where l.subject_id = any(:'s'::uuid[])`, { s: `{${subjects.join(',')}}` })} materials, ` +
  `${sql(`select count(*) from public.attendance_records r join public.attendance_sessions s on s.id = r.attendance_session_id where s.classroom_id = :'a'`, { a: f.roomA })} attendance records (${Date.now() - t0} ms)`)

const client = async (who) => {
  const c = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
  const r = await c.auth.signInWithPassword({ email: email(who), password })
  if (r.error) throw new Error(`${who}: ${r.error.message}`)
  return c
}
const ct = await client('t')
const ct2 = await client('t2')
const ca = await client('a')
const ca2 = await client('a2')
const cb = await client('b')
const cp = await client('p')
const ce = await client('e')
for (const [c, sid, uid] of [[ca, f.sA, UA], [ca2, f.sA2, UA2], [cb, f.sB, UB], [ce, f.sE, UE]]) {
  const asked = await c.from('student_account_link_requests').insert({ student_id: sid, requested_by: uid }).select('id').single()
  if (asked.error) throw new Error(`link: ${asked.error.message}`)
  const ok = await ct.rpc('approve_student_link_request', { p_request_id: asked.data.id })
  if (ok.error) throw new Error(`approve: ${ok.error.message}`)
}
await cp.from('student_account_link_requests').insert({ student_id: f.sP, requested_by: UP })
const lessonA = sql(`select l.id from public.learning_lessons l join public.learning_units u on u.id = l.unit_id where l.subject_id = :'s' and u.sort_order = 1 and l.sort_order = 1`, { s: subjects[0] })
const lessonA5 = sql(`select l.id from public.learning_lessons l join public.learning_units u on u.id = l.unit_id where l.subject_id = :'s' and u.sort_order = 5 and l.sort_order = 1`, { s: subjects[0] })
const checksum = () => sql(`select md5(coalesce(string_agg(x, ',' order by x), '')) from (
  select assignment_id::text || student_id::text || status || coalesce(score::text, '-') as x from public.assignment_submissions
  union all select attendance_session_id::text || student_id::text || status from public.attendance_records) t`)
const before = checksum()

// ── permission matrix (API = RLS) ────────────────────────────────────
head('permission matrix — API as each account (RLS decides, not the UI)')
const rows = async (c, table, q = (x) => x) => { const r = await q(c.from(table).select('*', { count: 'exact', head: false }).limit(1000)); return r.error ? -1 : (r.data ?? []).length }
const pending = { students: await rows(cp, 'students'), units: await rows(cp, 'learning_units'), att: await rows(cp, 'attendance_records'), sub: await rows(cp, 'assignment_submissions'), ann: await rows(cp, 'course_announcements') }
check(Object.values(pending).every((n) => n <= 0), `pending account: reads no students, units, attendance, submissions or announcements (${JSON.stringify(pending)})`)
check(!!(await cp.rpc('mark_learning_lesson', { p_lesson_id: lessonA, p_classroom_id: f.roomA, p_action: 'open' })).error, 'pending account: cannot record progress')
const aStudents = ((await ca.from('students').select('first_name')).data ?? [])
check(aStudents.length >= 1 && !aStudents.some((s) => s.first_name.startsWith(marker)), `approved student: reads own student row, no classmate (${aStudents.length} rows)`)
const aAtt = ((await ca.from('attendance_records').select('student_id')).data ?? [])
check(aAtt.length > 0 && aAtt.every((r) => r.student_id === f.sA), `approved student: attendance — only own records (${aAtt.length})`)
const aSub = ((await ca.from('assignment_submissions').select('student_id')).data ?? [])
check(aSub.length > 0 && aSub.every((r) => r.student_id === f.sA), `approved student: submissions/scores — only own (${aSub.length})`)
await ca.from('assignment_submissions').update({ score: 10 }).eq('student_id', f.sA)
await ca.from('attendance_records').update({ status: 'present' }).eq('student_id', f.sA)
check(checksum() === before, 'approved student: cannot change own score or attendance (update silently matches nothing)')
check(!!(await ca.from('attendance_records').insert({ attendance_session_id: id(), student_id: f.sA, status: 'present' })).error, 'approved student: cannot insert attendance')
const aProg = await ca.rpc('mark_learning_lesson', { p_lesson_id: lessonA, p_classroom_id: f.roomA, p_action: 'open' })
check(!aProg.error, 'approved student: records own progress through the RPC')
await ca2.rpc('mark_learning_lesson', { p_lesson_id: lessonA, p_classroom_id: f.roomA, p_action: 'complete' })
check(((await ca.from('student_learning_progress').select('student_id')).data ?? []).every((r) => r.student_id === f.sA), 'approved student: reads only own progress (classmate\'s progress invisible)')
await ca.from('student_learning_progress').update({ status: 'completed' }).eq('student_id', f.sA2)
check(sql(`select status from public.student_learning_progress where student_id = :'s' and lesson_id = :'l'`, { s: f.sA2, l: lessonA }) === 'completed' && sql(`select count(*) from public.student_learning_progress where student_id = :'s'`, { s: f.sA }) === '1' && sql(`select status from public.student_learning_progress where student_id = :'s'`, { s: f.sA }) === 'in_progress', 'approved student: cannot write progress directly (own or a classmate\'s)')
check(((await ca.from('notifications').select('recipient_user_id')).data ?? []).every((r) => r.recipient_user_id === UA), 'approved student: reads only own notifications')
check(!!(await ca.from('notifications').insert({ recipient_user_id: UA2, notification_type: 'lesson_published', title: 'ปลอม' })).error, 'approved student: cannot create notifications (for anyone)')
const bUnits = ((await cb.from('learning_units').select('id, sort_order')).data ?? [])
check(bUnits.length === 8 && bUnits.every((u) => u.sort_order <= 2), `other-room student (ม.4/2): only the 2 units × 4 subjects published to ม.4/2 (${bUnits.length}), none of ม.4/1-only units`)
check(((await cb.from('learning_lessons').select('id').eq('id', lessonA5)).data ?? []).length === 0, 'other-room student: a ม.4/1-only lesson by id → nothing')
check(!!(await cb.rpc('mark_learning_lesson', { p_lesson_id: lessonA5, p_classroom_id: f.roomA, p_action: 'open' })).error, 'other-room student: cannot record progress on it by naming ม.4/1')
check((await rows(ct2, 'learning_units', (q) => q.in('subject_id', subjects))) === 0 && (await rows(ct2, 'student_learning_progress')) === 0, 'non-owner teacher: sees none of these units and none of the progress')
await ct2.from('learning_units').update({ status: 'archived' }).in('subject_id', subjects)
check(sql(`select count(*) from public.learning_units where subject_id = any(:'s'::uuid[]) and status = 'published'`, { s: `{${subjects.join(',')}}` }) === '40', 'non-owner teacher: cannot unpublish/archive them')
check(!!(await ct2.from('course_announcements').insert({ subject_id: subjects[0], title: 'แทรก', status: 'published', created_by: T2 })).error, 'non-owner teacher: cannot post an announcement to the subject')
check((await rows(ct, 'student_learning_progress')) === 2, 'owner teacher: reads the progress of the students of their subjects')
check(!!(await ct.from('student_learning_progress').update({ status: 'not_started' }).eq('student_id', f.sA)).error || sql(`select status from public.student_learning_progress where student_id = :'s'`, { s: f.sA }) === 'in_progress', 'owner teacher: cannot rewrite a student\'s progress either')
check(!!(await ct.from('profiles').update({ role: 'admin' }).eq('id', T)).error || sql(`select role from public.profiles where id = :'t'`, { t: T }) === 'teacher', 'owner teacher: cannot raise own role (admin scope unchanged)')
check(!!(await ca.from('profiles').update({ role: 'teacher' }).eq('id', UA)).error || sql(`select role from public.profiles where id = :'u'`, { u: UA }) === 'student', 'student: cannot turn own account into a teacher')

// ── security details ─────────────────────────────────────────────────
head('security — stored XSS, URLs, upload rules')
const xss = '<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>'
const ann = await ct.from('course_announcements').insert({ subject_id: subjects[0], classroom_id: f.roomA, title: `ประกาศ ${xss}`.slice(0, 190), body: `เนื้อหา ${xss} [ลิงก์](javascript:alert(1))`, status: 'published', created_by: T }).select('id').single()
check(!ann.error, 'teacher posts an announcement containing markup')
const evilBlock = await ct.from('learning_blocks').insert({ lesson_id: lessonA, kind: 'text', body: `# หัวข้อ\n${xss}\n[คลิก](javascript:alert(1)) [ดี](https://example.org)`, sort_order: 9, created_by: T })
check(!evilBlock.error, 'teacher saves a text block containing markup and a javascript: link')
for (const [kind, url] of [['link', 'http://example.org/plain'], ['link', 'data:text/html,hi'], ['youtube', 'https://www.youtube.com.evil.example/watch?v=dQw4w9WgXcQ'], ['video_url', 'https://example.org/video.mp4']]) {
  check(!!(await ct.from('learning_blocks').insert({ lesson_id: lessonA, kind, url, created_by: T })).error, `database refuses ${kind} ${url}`)
}
const bucket = sql(`select public::int || '|' || coalesce(file_size_limit::text, '-') || '|' || coalesce(array_to_string(allowed_mime_types, ','), '-') from storage.buckets where id = 'learning-files'`)
const [bPublic, bLimit, bMimes] = bucket.split('|')
check(bPublic === '0' && Number(bLimit) > 0 && Number(bLimit) <= 50 * 1024 * 1024 && !/video|html|javascript|svg/.test(bMimes), `upload bucket: private, size limit ${Math.round(Number(bLimit) / 1048576)} MB, types without video/html/js/svg (${bMimes})`)

// ── browser ──────────────────────────────────────────────────────────
const vite = spawn('npx', ['vite', '--port', '54998', '--strictPort', '--host', '127.0.0.1'], { env: { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }, stdio: 'ignore', detached: true })
let browser
try {
  for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
  browser = await chromium.launch()
  const login = async (page, who, path = '/student/login') => {
    await page.goto(`${WEB}${path}`)
    await page.locator('input[type="email"]').fill(email(who))
    await page.locator('input[type="password"]').fill(password)
    await page.locator('form button[type="submit"]').click()
  }
  /** watch every API response of a page: count, bytes, the largest row count, duplicates, other students' names */
  const watch = (page) => {
    const log = []
    page.on('response', async (r) => {
      if (!r.url().startsWith(API) || r.request().method() === 'OPTIONS') return
      try {
        const body = await r.text()
        let rowsN = 0
        try { const j = JSON.parse(body); rowsN = Array.isArray(j) ? j.length : 0 } catch { /* not json */ }
        log.push({ url: r.url(), method: r.request().method(), bytes: body.length, rows: rowsN, leak: body.includes(marker) })
      } catch { /* aborted */ }
    })
    return log
  }
  const stats = (log) => {
    const reads = log.filter((l) => l.method === 'GET')
    const dup = reads.length - new Set(reads.map((l) => l.url)).size
    const seen = new Map()
    for (const l of reads) { const k = new URL(l.url).pathname.replace(/^\/(rest|auth)\/v1\//, ''); seen.set(k, (seen.get(k) ?? 0) + 1) }
    const top = [...seen].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k}×${n}`).join(' ')
    return { requests: log.length, kb: Math.round(log.reduce((n, l) => n + l.bytes, 0) / 1024), maxRows: Math.max(0, ...log.map((l) => l.rows)), dup, top, leak: log.some((l) => l.leak) }
  }

  head('performance — one student, school-sized data')
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const p = await ctx.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await login(p, 'a')
  await p.waitForURL(/student\/dashboard/, { timeout: 30000 })
  let log = watch(p)
  let t = Date.now()
  await p.goto(`${WEB}/student/dashboard`)
  await p.getByTestId('continue-item').first().waitFor({ timeout: 30000 })
  await p.waitForLoadState('networkidle').catch(() => {})
  const dash = { ms: Date.now() - t, ...stats(log) }
  note(`dashboard: ${dash.ms} ms to content · ${dash.requests} requests · ${dash.kb} KB · largest response ${dash.maxRows} rows · ${dash.dup} repeated GETs (${dash.top})`)
  check(!dash.leak, 'dashboard: no response contains another student\'s name')
  check(dash.maxRows < 1000, `dashboard: no response pulls a school-sized table (largest ${dash.maxRows} rows)`)
  check(dash.requests <= 60, `dashboard: bounded number of requests (${dash.requests})`)
  await p.screenshot({ path: `${SHOTS}/perf-dashboard.png` })

  log = watch(p)
  t = Date.now()
  await p.goto(`${WEB}/student/library`)
  await p.getByTestId('library-item').first().waitFor({ timeout: 30000 })
  await p.waitForLoadState('networkidle').catch(() => {})
  const lib = { ms: Date.now() - t, ...stats(log), shown: await p.getByTestId('library-item').count() }
  note(`library: ${lib.ms} ms · ${lib.requests} requests · ${lib.kb} KB · ${lib.shown} cards on page 1`)
  check(lib.shown <= 24 && await p.getByTestId('library-pages').isVisible(), `library: paginated (${lib.shown} cards on the first page of ~400 materials)`)
  check(!lib.leak, 'library: no other student\'s data in any response')

  log = watch(p)
  await p.goto(`${WEB}/student/subjects/${subjects[0]}/lessons/${lessonA}?classroom=${f.roomA}`)
  await p.getByTestId('lesson-player').waitFor({ timeout: 30000 })
  await p.waitForLoadState('networkidle').catch(() => {})
  check(await p.locator('iframe').count() === 0, 'lesson: no video player loaded before play (25 videos in this subject, none preloaded)')
  check(!(await p.content()).includes('window.__xss') || (await p.evaluate(() => window.__xss)) === undefined, 'lesson: stored markup in a text block is shown as text, never run')
  const hrefs = await p.getByTestId('lesson-content').locator('a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))
  check(!hrefs.some((h) => /^javascript:/i.test(h ?? '')) && (await p.getByTestId('lesson-content').innerText()).includes('[คลิก](javascript:alert(1))'), `lesson: text blocks make no links — the javascript: link is shown as plain text (links: ${hrefs.join(' ')})`)
  check(!stats(log).leak, 'lesson: no other student\'s data')

  await p.goto(`${WEB}/student/subjects/${subjects[0]}?classroom=${f.roomA}&tab=announcements`)
  await p.getByTestId('course-announcements').waitFor({ timeout: 20000 })
  await p.waitForTimeout(800)
  check((await p.evaluate(() => window.__xss)) === undefined && (await p.getByTestId('course-announcements').innerText()).includes('<script>'), 'announcement markup is displayed as text, not executed')

  log = watch(p)
  await p.goto(`${WEB}/student/notifications`)
  await p.getByText('มีบทเรียนใหม่').first().waitFor({ timeout: 20000 })
  await p.waitForLoadState('networkidle').catch(() => {})
  check(stats(log).maxRows <= 60, `notifications: 300 rows are paged (largest response ${stats(log).maxRows})`)
  check(errors.length === 0, `no uncaught page errors (${errors.slice(0, 2).join(' | ')})`)

  head('cache isolation and sign-out')
  await p.goto(`${WEB}/student/profile`)
  await p.getByText('ผู้ทดสอบ').first().waitFor({ timeout: 20000 })
  await p.getByRole('button', { name: /ออกจากระบบ/ }).first().click()
  await p.waitForURL(/login/, { timeout: 20000 })
  const stored = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('auth-token')).length)
  check(stored === 0, 'sign-out removes the session from the browser')
  await p.goto(`${WEB}/student/dashboard`)
  await p.waitForURL(/login/, { timeout: 20000 })
  check(true, 'after sign-out the portal sends you to sign in')
  log = watch(p)
  await login(p, 'b')
  await p.waitForURL(/student\/dashboard/, { timeout: 30000 })
  await p.getByTestId('continue-learning').waitFor({ timeout: 20000 })
  await p.waitForLoadState('networkidle').catch(() => {})
  const pageB = await p.locator('body').innerText()
  check(!pageB.includes('หนึ่ง') && pageB.includes('ห้องบี') && !stats(log).leak, 'next account in the same browser sees only its own data (nothing of the previous student cached)')
  await ctx.close()

  head('responsive + accessibility on every portal page')
  const pages = [
    ['dashboard', '/student/dashboard', 'continue-learning'],
    ['classrooms', '/student/subjects', 'course-card'],
    ['course-overview', `/student/subjects/${subjects[0]}?classroom=${f.roomA}`, 'course-detail'],
    ['course-lessons', `/student/subjects/${subjects[0]}?classroom=${f.roomA}&tab=lessons`, 'curriculum'],
    ['course-grades', `/student/subjects/${subjects[0]}?classroom=${f.roomA}&tab=grades`, 'course-grades'],
    ['course-attendance', `/student/subjects/${subjects[0]}?classroom=${f.roomA}&tab=attendance`, 'course-attendance'],
    ['lesson', `/student/subjects/${subjects[0]}/lessons/${lessonA}?classroom=${f.roomA}`, 'lesson-player'],
    ['library', '/student/library', 'library-item'],
    ['history', '/student/learning-history', 'learning-history'],
    ['assignments', '/student/assignments', null],
    ['grades', '/student/grades', null],
    ['attendance', '/student/attendance', null],
    ['notifications', '/student/notifications', null],
    ['profile', '/student/profile', null],
  ]
  const audit = () => {
    const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' }
    const nameOf = (el) => (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby'))?.textContent || el.textContent || el.getAttribute('title') || '').trim()
    const unnamed = [...document.querySelectorAll('button, a[href], [role="button"], [role="tab"]')].filter(vis).filter((el) => !nameOf(el)).map((el) => el.outerHTML.slice(0, 80))
    const unlabeled = [...document.querySelectorAll('input:not([type="hidden"]), select, textarea')].filter(vis).filter((el) => !(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || (el.id && document.querySelector(`label[for="${el.id}"]`)) || el.closest('label'))).map((el) => el.outerHTML.slice(0, 80))
    const noAlt = [...document.querySelectorAll('img')].filter(vis).filter((el) => !el.hasAttribute('alt')).length
    const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = '1'] = m[1].split(/[ ,/]+/).filter(Boolean); return [Number(r), Number(g), Number(b), Number(a)] }
    const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const bgOf = (el) => { let stack = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) { stack.push(c); if (c[3] >= 1) break } } let out = [255, 255, 255]; for (const c of stack.reverse()) out = out.map((v, i) => v * (1 - c[3]) + c[i] * c[3]); return out }
    const lowContrast = []
    for (const el of document.querySelectorAll('main *, nav *, header *')) {
      if (!vis(el) || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue
      const s = getComputedStyle(el)
      const fg = parse(s.color); if (!fg || el.closest('[aria-hidden="true"], button:disabled, [disabled]')) continue
      const bg = bgOf(el); const fgc = fg.slice(0, 3).map((v, i) => v * fg[3] + bg[i] * (1 - fg[3]))
      const [a, b] = [lum(fgc), lum(bg)].sort((x, y) => y - x); const ratio = (a + 0.05) / (b + 0.05)
      const large = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700)
      if (ratio < (large ? 3 : 4.5)) lowContrast.push(`${ratio.toFixed(2)} "${el.textContent.trim().slice(0, 24)}"`)
    }
    const sideways = document.documentElement.scrollWidth > window.innerWidth + 1
    const smallTargets = [...document.querySelectorAll('[data-testid="student-bottom-nav"] a, [data-testid="student-bottom-nav"] button')].filter(vis).filter((el) => { const r = el.getBoundingClientRect(); return r.height < 44 || r.width < 44 }).length
    // text cut off (ellipsis / line clamp / hidden overflow) with no way to read the rest (no title on it or a parent)
    const clipped = [...document.querySelectorAll('main *, nav *, header *')].filter(vis).filter((el) => {
      if (!el.textContent.trim() || el.children.length > 3) return false
      const st = getComputedStyle(el)
      const hides = st.overflow.includes('hidden') || st.overflowX.includes('hidden') || st.textOverflow === 'ellipsis' || st.webkitLineClamp !== 'none'
      if (!hides) return false
      const cut = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 2
      return cut && !el.closest('[title]') && !el.closest('[aria-label]') && !el.closest('[aria-hidden="true"]') && getComputedStyle(el).position !== 'absolute'
    }).map((el) => el.textContent.trim().slice(0, 30))
    return { unnamed, unlabeled, noAlt, lowContrast, sideways, smallTargets, clipped }
  }
  const widths = [360, 390, 768, 1024, 1440, 1920]
  const problems = { sideways: [], unnamed: new Set(), unlabeled: new Set(), noAlt: 0, contrast: new Set(), targets: [], clipped: new Set(), overlap: [] }
  for (const w of widths) {
    const c = await browser.newContext({ viewport: { width: w, height: w < 800 ? 800 : 900 }, isMobile: w < 768, hasTouch: w < 768, deviceScaleFactor: 1 })
    const pg = await c.newPage()
    await login(pg, 'a')
    await pg.waitForURL(/student\/dashboard/, { timeout: 30000 })
    for (const [name, path, ready] of pages) {
      await pg.goto(`${WEB}${path}`)
      if (ready) await pg.getByTestId(ready).first().waitFor({ timeout: 20000 }).catch(() => {})
      await pg.waitForLoadState('networkidle').catch(() => {})
      await pg.waitForTimeout(300)
      const r = await pg.evaluate(audit)
      if (r.sideways) problems.sideways.push(`${name}@${w}`)
      r.unnamed.forEach((x) => problems.unnamed.add(`${name}: ${x}`))
      r.unlabeled.forEach((x) => problems.unlabeled.add(`${name}: ${x}`))
      problems.noAlt += r.noAlt
      if (w === 1440 || w === 390) r.lowContrast.forEach((x) => problems.contrast.add(`${name}@${w}: ${x}`))
      if (r.smallTargets) problems.targets.push(`${name}@${w}`)
      r.clipped.forEach((x) => problems.clipped.add(`${name}@${w}: ${x}`))
      if (name === 'lesson' && w < 1024) {
        // scrolled to the very end, the sticky lesson bar must not cover the previous/next links
        const overlap = await pg.evaluate(async () => {
          for (const e of [document.scrollingElement, ...document.querySelectorAll('*')]) if (e && /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight) e.scrollTop = e.scrollHeight
          await new Promise((r) => setTimeout(r, 200))
          const bar = document.querySelector('[data-testid="lesson-mobile-bar"]')?.getBoundingClientRect()
          const nav = document.querySelector('nav[aria-label="บทเรียนก่อนหน้าและถัดไป"]')?.getBoundingClientRect()
          const bottomNav = document.querySelector('[data-testid="student-bottom-nav"]')?.getBoundingClientRect()
          return { bar: bar && nav ? bar.top < nav.bottom - 1 && bar.bottom > nav.top + 1 : false, nav: nav && bottomNav ? nav.bottom > bottomNav.top + 1 : false }
        })
        if (overlap.bar || overlap.nav) problems.overlap.push(`lesson@${w}${overlap.bar ? ' bar over prev/next' : ''}${overlap.nav ? ' bottom nav over prev/next' : ''}`)
      }
      if (process.env.REVIEW_SHOTS && (w === 1440 || w === 390)) {
        // the layout scrolls inside an inner container, so grow the viewport to the content first
        const tall = await pg.evaluate(() => Math.max(document.documentElement.scrollHeight, ...[...document.querySelectorAll('*')].filter((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY)).map((e) => e.scrollHeight + e.getBoundingClientRect().top)))
        await pg.setViewportSize({ width: w, height: Math.min(Math.ceil(tall) + 20, 6000) })
        await pg.waitForTimeout(300)
        await pg.screenshot({ path: `${SHOTS}/review-${w}-${name}.png` })
        await pg.setViewportSize({ width: w, height: w < 800 ? 800 : 900 })
      }
      if ([360, 768, 1920].includes(w) && ['dashboard', 'course-lessons', 'lesson', 'library'].includes(name)) await pg.screenshot({ path: `${SHOTS}/w${w}-${name}.png`, fullPage: w !== 1920 })
    }
    if (w < 1024) check(await pg.getByTestId('student-bottom-nav').isVisible().catch(() => false), `${w}px: bottom navigation is shown (phones and tablets)`)
    else check(!(await pg.getByTestId('student-bottom-nav').isVisible().catch(() => false)), `${w}px: sidebar layout (no bottom bar)`)
    await c.close()
  }
  check(problems.sideways.length === 0, `no page scrolls sideways at ${widths.join(' / ')} px`, problems.sideways.join(', '))
  check(problems.unnamed.size === 0, 'every button / link / tab has an accessible name', [...problems.unnamed].slice(0, 5).join(' | '))
  check(problems.unlabeled.size === 0, 'every input / select has a label', [...problems.unlabeled].slice(0, 5).join(' | '))
  check(problems.noAlt === 0, 'every image has alt text')
  check(problems.targets.length === 0, 'bottom navigation targets are at least 44 × 44 px', problems.targets.join(', '))
  check(problems.overlap.length === 0, 'lesson on phones: at the end of the page nothing covers the previous / next links', problems.overlap.join(', '))
  check(problems.clipped.size === 0, 'no text is cut off without a way to read it (title / full text)', [...problems.clipped].slice(0, 60).join(' | '))
  check(problems.contrast.size === 0, 'text contrast ≥ 4.5:1 (3:1 for large text) in light mode', [...problems.contrast].slice(0, 8).join(' | '))

  head('keyboard')
  const kc = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const k = await kc.newPage()
  await login(k, 'a')
  await k.waitForURL(/student\/dashboard/, { timeout: 30000 })
  await k.getByTestId('continue-item').first().waitFor({ timeout: 20000 })
  let ringed = 0
  let tabbed = 0
  for (let i = 0; i < 14; i++) {
    await k.keyboard.press('Tab')
    const f2 = await k.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return null; const s = getComputedStyle(e); return { ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 || (s.boxShadow && s.boxShadow !== 'none') } })
    if (f2) { tabbed += 1; if (f2.ring) ringed += 1 }
  }
  check(tabbed >= 10 && ringed === tabbed, `Tab moves through the dashboard and every focused control shows a focus ring (${ringed}/${tabbed})`)
  await k.goto(`${WEB}/student/subjects/${subjects[0]}?classroom=${f.roomA}`)
  await k.getByRole('tab', { name: 'บทเรียน' }).focus()
  await k.keyboard.press('Enter')
  await k.getByTestId('curriculum').waitFor({ timeout: 15000 })
  check(true, 'course tabs open with the keyboard')
  await k.goto(`${WEB}/student/subjects/${subjects[0]}/lessons/${lessonA}?classroom=${f.roomA}`)
  await k.getByTestId('video-play').first().focus()
  await k.keyboard.press('Enter')
  check(await k.locator('iframe').count() === 1, 'the video starts from the keyboard (one player, only the one pressed)')
  await kc.close()

  head('empty and error states')
  const ec = await browser.newContext({ viewport: { width: 1366, height: 900 } })
  const e = await ec.newPage()
  await login(e, 'e')
  await e.waitForURL(/student\/dashboard/, { timeout: 30000 })
  await e.waitForLoadState('networkidle').catch(() => {})
  await e.waitForTimeout(800)
  const empty = await e.locator('main').innerText()
  check(/ยังไม่มี/.test(empty) && !/undefined|NaN|null/.test(empty), 'student with no subjects: dashboard shows Thai empty states, no "undefined/NaN"')
  for (const [path, label] of [['/student/subjects', 'classrooms'], ['/student/library', 'library'], ['/student/learning-history', 'history'], ['/student/grades', 'grades'], ['/student/attendance', 'attendance'], ['/student/assignments', 'assignments'], ['/student/notifications', 'notifications']]) {
    await e.goto(`${WEB}${path}`)
    await e.waitForLoadState('networkidle').catch(() => {})
    await e.waitForTimeout(500)
    const txt = await e.locator('main').innerText()
    check(/ยังไม่มี|ไม่มี/.test(txt) && !/undefined|NaN|Error|error/.test(txt), `empty ${label}: a Thai empty state`)
  }
  await e.screenshot({ path: `${SHOTS}/empty-notifications.png` })
  await e.goto(`${WEB}/student/subjects/${id()}?classroom=${id()}`)
  await e.waitForLoadState('networkidle').catch(() => {})
  await e.waitForTimeout(800)
  check(await e.getByTestId('course-not-found').isVisible(), 'unknown course id: "ไม่พบรายวิชานี้" with a way back')
  await e.goto(`${WEB}/student/subjects/${subjects[0]}/lessons/${lessonA}?classroom=${f.roomA}`)
  await e.getByTestId('lesson-unavailable').waitFor({ timeout: 15000 })
  check(true, 'a lesson of a course the student is not in: not available')
  await e.goto(`${WEB}/no-such-page-${run}`)
  await e.waitForTimeout(800)
  check(await e.getByTestId('not-found').isVisible(), 'unknown address: a Thai 404 page')
  await ec.close()

  const xc = await browser.newContext({ viewport: { width: 1366, height: 900 } })
  const x = await xc.newPage()
  await login(x, 'a')
  await x.waitForURL(/student\/dashboard/, { timeout: 30000 })
  await x.getByTestId('continue-item').first().waitFor({ timeout: 20000 })
  // database error: the API answers 500 for learning data
  await x.route(`${API}/rest/v1/learning_units*`, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'XX000', message: 'internal error at pg_some_function line 42', details: 'stack: at foo (bar.c:1)' }) }))
  await x.goto(`${WEB}/student/library`)
  await x.getByTestId('error-state').first().waitFor({ timeout: 20000 })
  const errTxt = await x.locator('main').innerText()
  check(/ลองใหม่|ลองอีกครั้ง/.test(errTxt) && !/pg_some_function|stack|bar\.c|XX000/.test(errTxt), 'database error: a Thai message with retry, no internal detail or stack trace')
  await x.screenshot({ path: `${SHOTS}/error-database.png` })
  await x.unroute(`${API}/rest/v1/learning_units*`)
  // offline: navigate inside the app with the network cut
  await x.goto(`${WEB}/student/dashboard`)
  await x.getByTestId('continue-item').first().waitFor({ timeout: 20000 })
  await xc.setOffline(true)
  await x.getByRole('link', { name: 'คลังการเรียนรู้' }).first().click()
  await x.getByTestId('error-state').first().waitFor({ timeout: 20000 })
  check((await x.locator('main').innerText()).includes('อินเทอร์เน็ต'), 'offline: "cannot connect to the internet" in Thai')
  await x.screenshot({ path: `${SHOTS}/error-offline.png` })
  await xc.setOffline(false)
  // session expired: the stored session is no longer valid
  await x.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.includes('auth-token')) localStorage.removeItem(key) })
  await x.goto(`${WEB}/student/grades`)
  await x.waitForURL(/login/, { timeout: 20000 }).catch(() => {})
  check(/login/.test(x.url()), `session gone/expired: sent to the sign-in page (${new URL(x.url()).pathname})`)
  await xc.close()

  head('pending account in the browser')
  const pc = await browser.newContext({ viewport: { width: 1366, height: 900 } })
  const pp = await pc.newPage()
  await login(pp, 'p')
  await pp.waitForTimeout(3000)
  for (const path of ['/student/dashboard', '/student/library', `/student/subjects/${subjects[0]}/lessons/${lessonA}?classroom=${f.roomA}`]) {
    await pp.goto(`${WEB}${path}`)
    await pp.waitForTimeout(2000)
    check(/student\/(pending|link-account)/.test(pp.url()) && !(await pp.content()).includes('คลิปบรรยาย'), `pending account opening ${path.split('?')[0]} → ${new URL(pp.url()).pathname}, no content`)
  }
  await pp.goto(`${WEB}/teacher/subjects/${subjects[0]}/content`)
  await pp.waitForTimeout(2000)
  check(!/\/teacher\//.test(new URL(pp.url()).pathname), 'pending account cannot open teacher pages')
  await pc.close()

  head('regression — signup, teacher approval, password reset (existing flows)')
  const sNew = id()
  sql(`set session_replication_role = replica;
    insert into public.students (id, student_code, number, first_name, last_name) values (:'s', '40777', 77, 'ทดลอง', 'สมัครใหม่');
    insert into public.classroom_students (classroom_id, student_id) values (:'r', :'s');
    set session_replication_role = origin`, { s: sNew, r: f.roomA })
  const rc = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const rp = await rc.newPage()
  await rp.goto(`${WEB}/student/signup`)
  await rp.locator('#student-signup-display-name').fill('ทดลอง สมัครใหม่')
  await rp.locator('#student-signup-email').fill(email('new'))
  await rp.locator('#student-signup-password').fill(password)
  await rp.locator('#student-signup-confirm-password').fill(password)
  await rp.locator('form button[type="submit"]').click()
  await rp.waitForURL(/student\/link-account/, { timeout: 20000 }).catch(() => {})
  check(/student\/link-account/.test(rp.url()), `student signup in the browser lands on the link page (${new URL(rp.url()).pathname})`)
  const uNew = sql(`select id from auth.users where email = :'e'`, { e: email('new') })
  check(sql(`select role from public.profiles where id = :'u'`, { u: uNew }) === 'student', 'the new account is created with role student (not teacher)')
  await rp.goto(`${WEB}/student/dashboard`)
  await rp.waitForTimeout(2500)
  check(/student\/(pending|link-account)/.test(rp.url()), 'before approval the new account cannot open the portal')
  // the link request goes through the same RLS path as the link page (submitLinkRequest)
  const cn = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
  await cn.auth.signInWithPassword({ email: email('new'), password })
  const askNew = await cn.from('student_account_link_requests').insert({ student_id: sNew, requested_by: uNew }).select('id').single()
  check(!askNew.error, 'the new account submits a link request')
  const tc = await browser.newContext({ viewport: { width: 1366, height: 900 } })
  const tp = await tc.newPage()
  await login(tp, 't', '/login')
  await tp.waitForURL(/teacher/, { timeout: 20000 }).catch(() => {})
  await tp.goto(`${WEB}/teacher/students/requests`)
  const card = tp.locator(`[data-request-id="${askNew.data?.id}"]`)
  const approve = card.getByRole('button', { name: 'อนุมัติ', exact: true })
  await approve.waitFor({ timeout: 20000 }).catch(() => {})
  check(await card.getByText('ทดลอง สมัครใหม่').first().isVisible().catch(() => false), 'teacher sees the request on the existing approval page')
  await approve.click().catch(() => {})
  for (let i = 0; i < 20 && sql(`select coalesce(linked_profile_id::text, '') from public.students where id = :'s'`, { s: sNew }) !== uNew; i++) await sleep(500)
  check(sql(`select coalesce(linked_profile_id::text, '') from public.students where id = :'s'`, { s: sNew }) === uNew, 'teacher approval in the browser links the account to the roster row')
  await tc.close()
  await rp.goto(`${WEB}/student/dashboard`)
  await rp.waitForTimeout(3000)
  check(/student\/dashboard/.test(rp.url()) && !(await rp.content()).includes(marker), 'after approval the student opens the dashboard and sees no classmate data')
  await rp.screenshot({ path: `${SHOTS}/regression-approved-mobile.png` })
  await rc.close()
  const fc = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const fp = await fc.newPage()
  await fp.goto(`${WEB}/student/forgot-password`)
  await fp.locator('input[type="email"]').fill(email('new'))
  await fp.locator('form button[type="submit"]').click()
  await fp.getByText('ตรวจสอบอีเมลของคุณ').waitFor({ timeout: 15000 }).catch(() => {})
  const fText = await fp.locator('body').innerText()
  check(fText.includes('ตรวจสอบอีเมลของคุณ') && !/Error:|at \w+ \(|stack/i.test(fText), 'student password-reset request answers in Thai, no internal error text')
  await fp.goto(`${WEB}/forgot-password`)
  check(await fp.locator('input[type="email"]').isVisible().catch(() => false), 'teacher password-reset page still opens')
  await fc.close()
} finally {
  await browser?.close()
  try { process.kill(-vite.pid) } catch { /* gone */ }
}

check(checksum() === before, 'existing scores and attendance are byte-for-byte unchanged after all of the above')
const passed = results.filter(Boolean).length
console.log(`\n${passed === results.length ? 'PORTAL QA PASSED' : 'PORTAL QA FAILED'} — ${passed} of ${results.length} checks · screenshots: ${SHOTS}`)
for (const n of notes) console.log(`  · ${n}`)
process.exit(passed === results.length ? 0 : 1)
