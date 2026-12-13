#!/usr/bin/env node
// Smart Exam Studio — finding or creating the gradebook column of each exam room (migration 0058), and the
// one-popup publish flow built on it. DEV ONLY, invented data only.
//
//   bash scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/exam-channels-it.mjs [screenshot-dir]     (DB_ONLY=1 skips the browser)
//
// Database and API, with real sign-ins: an existing column (kept / reused), no column (created from the exam:
// name, full marks, subject, room, position, link, audit), several matching columns (the teacher chooses),
// other full marks and computed columns (never used; a new column is named "… (เต็ม N)"), 1 / 3 / 5 rooms,
// a failure in one room (the others are kept; only that room is sent again), pressing twice, a resent request,
// concurrent requests (never two columns for one room), rooms that cannot take a column (another teacher,
// another year), another room's or subject's column, an archived exam, the student / signed-out / other teacher
// kept out, and nothing in sgs_scores, notifications or assignment_submissions until the teacher saves and
// publishes. Then the whole chain the popup runs (resolve → save to the gradebook → publish → notices):
// existing values are not overwritten, unmarked and absent students are not written and never 0.
// Browser (the built app): the popup at desktop, tablet and phone widths, before/after click counts.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/exam-channels-shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54976
const WEB = `http://127.0.0.1:${PORT}`
const root = new URL('../../', import.meta.url).pathname
const sql = (statement, vars = {}) => {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it']
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  return execFileSync('psql', args, { input: `${statement};\n`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 }).trim()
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
const email = (k) => `gbchan.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ ช่องคะแนน' })
const T2 = await mkUser(email('t2'), { display_name: 'ครูทดสอบ อีกคน' })
const U1 = await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนทดสอบช่องคะแนน' })
const R = ['r1', 'r2', 'r3', 'r4', 'r5']
const f = Object.fromEntries([...R, 'rD', 'rOld', 'rArc', 'sub', 'sub2', 't2sub'].map((k) => [k, id()]))
const N = 12
const S = Object.fromEntries(R.map((r) => [r, Array.from({ length: N }, id)]))
const SD = id(); const SOld = id()
const student = (s, i, room, code, last) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '${code}${String(i + 1).padStart(3, '0')}', ${i + 1}, 'ทดลอง${i + 1}', '${last}'); insert into public.classroom_students (classroom_id, student_id) values (:'${room}', '${s}');`
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester, archived_at) values
    ${R.map((r, i) => `(:'${r}', :'t1', 'ม.3/${i + 1} ทดสอบช่องคะแนน', 'ม.3', '${i + 1}', '2569', '2', null)`).join(', ')},
    (:'rD', :'t2', 'ม.3/8 ห้องของครูอีกคน', 'ม.3', '8', '2569', '2', null),
    (:'rOld', :'t1', 'ม.3/9 ห้องปีการศึกษาเก่า', 'ม.3', '9', '2568', '2', null),
    (:'rArc', :'t1', 'ม.3/7 ห้องที่เก็บเข้าคลัง', 'ม.3', '7', '2569', '2', now());
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'sub', :'t1', 'คณิตศาสตร์ทดสอบช่องคะแนน', 'ค23102', '2569', '2'), (:'sub2', :'t1', 'คณิตศาสตร์ทดสอบช่องคะแนน', 'ค23102', '2569', '2'),
    (:'t2sub', :'t2', 'วิชาของครูอีกคน ช่องคะแนน', 'ว23102', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values
    ${R.map((r) => `(:'sub', :'${r}')`).join(', ')}, (:'sub', :'rD'), (:'sub', :'rOld'), (:'sub', :'rArc'), (:'sub2', :'r1'), (:'t2sub', :'rD');
  ${R.map((r, k) => S[r].map((s, i) => student(s, i, r, `9${k + 1}`, `ช่องคะแนน${k + 1}`)).join('\n')).join('\n')}
  ${student(SD, 0, 'rD', '98', 'ห้องครูอีกคน')}
  ${student(SOld, 0, 'rOld', '99', 'ปีเก่า')}
  set session_replication_role = origin`, { ...f, t1: T1, t2: T2 })

const col = (subject, room, label, max, formula = null) => {
  const c = id()
  sql(`insert into public.sgs_score_columns (id, subject_id, classroom_id, label, max_score, position, created_by, calculation_formula)
       values (:'c', :'s', :'r', :'l', ${max}, 1, :'o', ${formula ? `'${JSON.stringify(formula)}'::jsonb` : 'null'})`, { c, s: subject, r: room, l: label, o: T1 })
  return c
}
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
{
  const asked = await s1.from('student_account_link_requests').insert({ student_id: S.r1[0], requested_by: U1 }).select('id').single()
  if (asked.error) throw new Error(`link: ${asked.error.message}`)
  const ok = await t1.rpc('approve_student_link_request', { p_request_id: asked.data.id })
  if (ok.error) throw new Error(`approve: ${ok.error.message}`)
}

const W = (n, max, scores) => ({ kind: 'written', question_count: n, max_score: max, question_scores: scores })
const exam = (title, rooms, o = {}) => ({
  subject_id: o.subject ?? f.sub, title, exam_type: 'midterm', format: 'written', academic_year: '2569', semester: '2', exam_date: '2026-12-24',
  max_score: 10, set_labels: [], note: '', sections: [W(2, 10, [5, 5])],
  classrooms: rooms.map((r) => ({ classroom_id: r, sgs_column_id: null })),
})
const mkExam = async (c, body) => { const r = await c.rpc('save_exam_session', { p_exam: body }); if (r.error) throw new Error(`exam: ${r.error.message}`); return r.data }
const rooms = (...ks) => ks.map((k) => f[k])
const E1 = await mkExam(t1, exam('สอบกลางภาค ช่องคะแนนห้องเดียว', rooms('r1')))
const E3 = await mkExam(t1, exam('สอบย่อย สามห้อง', rooms('r1', 'r2', 'r3')))
const E5 = await mkExam(t1, exam('สอบปลายภาค ห้าห้อง', rooms(...R)))
const EC = await mkExam(t1, exam('สอบพร้อมกัน ห้าห้อง', rooms(...R)))
const EF = await mkExam(t1, exam('สอบห้องที่ล้มเหลว', rooms('r1', 'r2', 'r3')))
const EP = await mkExam(t1, exam('สอบห้องที่บันทึกไม่ได้', rooms('r1')))
const EA = await mkExam(t1, exam('สอบที่เก็บเข้าคลัง ช่องคะแนน', rooms('r1')))
const EX = await mkExam(t2, exam('สอบของครูอีกคน ช่องคะแนน', [f.rD], { subject: f.t2sub }))
const EB = await mkExam(t1, exam('สอบเก็บคะแนน หน้าเว็บ', rooms('r1', 'r2', 'r3')))
// rooms the exam form would not offer, added directly to probe the checks
sql(`set session_replication_role = replica; insert into public.exam_classrooms (exam_id, classroom_id) values (:'e', :'d'), (:'e', :'o'), (:'e', :'a'); set session_replication_role = origin`,
  { e: EP, d: f.rD, o: f.rOld, a: f.rArc })

// columns already in the gradebook (E3): r1 one column named like the exam; r2 two (other spacing); r3 the
// name with other full marks; plus a computed one and one under the second subject record of the same name
const c3r1 = col(f.sub, f.r1, 'สอบย่อย สามห้อง', 10)
const c3r2a = col(f.sub, f.r2, 'สอบย่อย สามห้อง', 10)
const c3r2b = col(f.sub, f.r2, 'สอบย่อย  สามห้อง ', 10)
const c3r3 = col(f.sub, f.r3, 'สอบย่อย สามห้อง', 20)
const cF = col(f.sub, f.r3, 'สอบย่อยสามห้อง', 10, { kind: 'sum', columns: [] })
const cOtherSub = col(f.sub2, f.r1, 'สอบกลางภาค ช่องคะแนนห้องเดียว', 10)
const cUnrelated = col(f.sub, f.r1, 'งานกลุ่ม', 10)
// a value already in the r1 column of E3 (must never be overwritten)
await t1.rpc('set_sgs_score_cell', { p_column_id: c3r1, p_student_id: S.r1[2], p_action: 'override', p_value: 3 })

const count = (t, where = 'true', vars = {}) => Number(sql(`select count(*) from public.${t} where ${where}`, vars))
const colsIn = (room, sub = f.sub) => count('sgs_score_columns', `subject_id = :'s' and classroom_id = :'r'`, { s: sub, r: room })
const scores = () => sql(`select count(*) || ':' || coalesce(sum(score), 0) || ':' || coalesce(sum(override_score), 0) from public.sgs_scores`)
const side = () => sql(`select (select count(*) from public.assignment_submissions) || '/' || (select count(*) from public.notifications) || '/' || (select count(*) from public.exam_score_publication_items)`)
const channels = (c, e) => c.rpc('exam_gradebook_channels', { p_exam_id: e })
const resolve = (c, e, list, key = id()) => c.rpc('resolve_exam_gradebook_channels', { p_exam_id: e, p_request_key: key, p_rooms: list })
const roomOf = (data, room) => data.rooms.find((x) => x.classroom_id === room)
const outOf = (data, room) => data.rooms.find((x) => x.classroom_id === room)
const mapped = (e, room) => sql(`select coalesce(sgs_column_id::text, '') from public.exam_classrooms where exam_id = :'e' and classroom_id = :'r'`, { e, r: room })
const refused = async (label, promise, contains = '') => {
  const r = await promise
  check(Boolean(r.error) && (!contains || r.error.message.includes(contains)), `refused: ${label}`, r.error?.message ?? 'was accepted')
  return r
}
const scoresBefore = scores()
const sideBefore = side()

// ══ 1. one room, no column ═══════════════════════════════════════════
head('1 room — no column: proposal create, then created from the exam')
{
  const r = await channels(t1, E1)
  check(!r.error, 'the owner reads the destinations', r.error?.message)
  const room = roomOf(r.data, f.r1)
  check(room.proposal === 'create' && room.new_label === 'สอบกลางภาค ช่องคะแนนห้องเดียว', 'no column of this exam in the room → create, named after the exam', JSON.stringify([room.proposal, room.new_label]))
  check(room.columns.some((c) => c.id === cUnrelated && !c.named && !c.linked), 'an unrelated column of the room is listed but not taken as the exam\'s column')
  check(!room.columns.some((c) => c.id === cOtherSub), 'a column under ANOTHER subject record with the same name is not offered (match by id, not by name)')
  const colsBefore = colsIn(f.r1)
  const positionBefore = Number(sql(`select coalesce(max(position), 0) from public.sgs_score_columns where subject_id = :'s' and classroom_id = :'r'`, { s: f.sub, r: f.r1 }))
  const key = id()
  const res = await resolve(t1, E1, [{ classroom_id: f.r1, action: 'create' }], key)
  check(!res.error && res.data.counts.created === 1 && outOf(res.data, f.r1).outcome === 'created', 'created', res.error?.message ?? JSON.stringify(res.data))
  const made = outOf(res.data, f.r1).column_id
  const row = sql(`select label || '|' || max_score::numeric(6,2) || '|' || subject_id || '|' || classroom_id || '|' || position || '|' || created_by || '|' || (calculation_formula is null) from public.sgs_score_columns where id = :'c'`, { c: made }).split('|')
  check(row[0] === 'สอบกลางภาค ช่องคะแนนห้องเดียว' && Number(row[1]) === 10, 'name = the exam title, full marks = the exam\'s full marks', row.join(' | '))
  check(row[2] === f.sub && row[3] === f.r1, 'the exam\'s subject and this room')
  check(Number(row[4]) === positionBefore + 1 && row[5] === T1 && row[6] === 'true', 'placed after the existing columns, made by the teacher, not computed')
  check(mapped(E1, f.r1) === made, 'the exam room now points at the new column')
  check(count('exam_gradebook_column_links', `exam_id = :'e' and column_id = :'c'`, { e: E1, c: made }) === 1, 'the link remembers the column was made for this exam')
  check(count('exam_audit_log', `exam_id = :'e' and action = 'gradebook_column_created'`, { e: E1 }) === 1, 'audit: gradebook_column_created')
  const again = await resolve(t1, E1, [{ classroom_id: f.r1, action: 'create' }], key)
  check(!again.error && again.data.replayed === true && outOf(again.data, f.r1).column_id === made, 'resent request (same key) → the first answer, nothing new')
  const twice = await resolve(t1, E1, [{ classroom_id: f.r1, action: 'create' }])
  check(!twice.error && outOf(twice.data, f.r1).outcome === 'kept' && colsIn(f.r1) === colsBefore + 1, 'pressed again (new key) → kept, still ONE column for the exam room', JSON.stringify(twice.data?.rooms))
  const after = await channels(t1, E1)
  check(roomOf(after.data, f.r1).proposal === 'keep', 'read again → keep')
}

// ══ 2. three rooms: reuse, choose, other full marks ═════════════════════
head('3 rooms — one match (reuse), two matches (choose), other full marks / computed (create "… (เต็ม 10)")')
{
  const r = await channels(t1, E3)
  const [a, b, c] = [roomOf(r.data, f.r1), roomOf(r.data, f.r2), roomOf(r.data, f.r3)]
  check(a.proposal === 'reuse' && a.proposed_column_id === c3r1, 'r1: exactly one column named like the exam → reuse it', JSON.stringify([a.proposal, a.proposed_column_id === c3r1]))
  check(b.proposal === 'choose' && !b.proposed_column_id && [c3r2a, c3r2b].every((x) => b.columns.find((c) => c.id === x)?.named), 'r2: two columns match ("สอบย่อย สามห้อง" and other spacing) → the teacher chooses, nothing picked at random')
  const r3cols = Object.fromEntries(c.columns.map((x) => [x.id, x]))
  check(r3cols[c3r3]?.problems.includes('max_mismatch') && r3cols[cF]?.problems.includes('formula'), 'r3: the column with full marks 20 and the computed column are listed with their problem')
  check(c.proposal === 'create' && c.new_label === 'สอบย่อย สามห้อง (เต็ม 10)', 'r3: none can take the scores → create, named with the full marks (the name is taken)', JSON.stringify([c.proposal, c.new_label]))
  const bad = await resolve(t1, E3, [{ classroom_id: f.r3, action: 'use', column_id: c3r3 }])
  check(!bad.error && outOf(bad.data, f.r3).outcome === 'failed' && /คะแนนเต็ม/.test(outOf(bad.data, f.r3).message), 'using the column with other full marks is refused by the 0055 check', JSON.stringify(bad.data?.rooms))
  const formula = await resolve(t1, E3, [{ classroom_id: f.r3, action: 'use', column_id: cF }])
  check(outOf(formula.data, f.r3).outcome === 'failed', 'using a computed column is refused')
  const cross = await resolve(t1, E3, [{ classroom_id: f.r2, action: 'use', column_id: c3r1 }])
  check(outOf(cross.data, f.r2).outcome === 'failed' && /ไม่ตรงกับรายวิชาและห้องเรียน/.test(outOf(cross.data, f.r2).message), 'another room\'s column → refused (no writing across rooms)')
  const sub2 = await resolve(t1, E3, [{ classroom_id: f.r1, action: 'use', column_id: cOtherSub }])
  check(outOf(sub2.data, f.r1).outcome === 'failed', 'a column of another subject record → refused')
  const before = [colsIn(f.r1), colsIn(f.r2), colsIn(f.r3)]
  const res = await resolve(t1, E3, [
    { classroom_id: f.r1, action: 'use', column_id: c3r1 }, { classroom_id: f.r2, action: 'use', column_id: c3r2b }, { classroom_id: f.r3, action: 'create' },
  ])
  check(!res.error && res.data.counts.used === 2 && res.data.counts.created === 1 && res.data.counts.failed === 0, '3 rooms in one request: 2 used, 1 created', JSON.stringify(res.data?.counts))
  check(mapped(E3, f.r1) === c3r1 && mapped(E3, f.r2) === c3r2b, 'r1 → its column, r2 → the column the teacher chose')
  check(colsIn(f.r1) === before[0] && colsIn(f.r2) === before[1] && colsIn(f.r3) === before[2] + 1, 'only r3 got a new column')
  check(sql(`select label from public.sgs_score_columns where id = :'c'`, { c: mapped(E3, f.r3) }) === 'สอบย่อย สามห้อง (เต็ม 10)', 'r3\'s new column carries the full marks in its name')
}

// ══ 3. five rooms ════════════════════════════════════════════════════
head('5 rooms — none has a column: all created, each in its own room')
{
  const r = await channels(t1, E5)
  check(r.data.rooms.length === 5 && r.data.rooms.every((x) => x.proposal === 'create'), '5 rooms → create ×5')
  const before = R.map((k) => colsIn(f[k]))
  const res = await resolve(t1, E5, R.map((k) => ({ classroom_id: f[k], action: 'create' })))
  check(!res.error && res.data.counts.created === 5, '5 created', JSON.stringify(res.data?.counts))
  check(R.every((k, i) => colsIn(f[k]) === before[i] + 1), 'exactly one new column per room')
  check(R.every((k) => sql(`select classroom_id from public.sgs_score_columns where id = :'c'`, { c: mapped(E5, f[k]) }) === f[k]), 'each room points at a column of its own room')
}

// ══ 4. concurrency ═══════════════════════════════════════════════════
head('concurrent requests and double clicks — never two columns for one room')
{
  const before = R.map((k) => colsIn(f[k]))
  const list = R.map((k) => ({ classroom_id: f[k], action: 'create' }))
  const t1b = await client('t1')
  const [x, y] = await Promise.all([resolve(t1, EC, list), resolve(t1b, EC, list)])
  check(!x.error && !y.error, 'two tabs at the same time: both answered', x.error?.message ?? y.error?.message)
  const created = (x.data?.counts.created ?? 0) + (y.data?.counts.created ?? 0)
  const kept = (x.data?.counts.kept ?? 0) + (y.data?.counts.kept ?? 0)
  check(created === 5 && kept === 5, 'one request created the 5 columns, the other kept them', JSON.stringify([x.data?.counts, y.data?.counts]))
  check(R.every((k, i) => colsIn(f[k]) === before[i] + 1), 'still exactly one new column per room')
  const key = id()
  const [p, q] = await Promise.all([resolve(t1, EC, list, key), resolve(t1b, EC, list, key)])
  check(!p.error && !q.error && [p.data.replayed, q.data.replayed].sort().join() === 'false,true', 'the same key twice at once (double click / resend): one runs, one replays', JSON.stringify([p.error?.message, q.error?.message, p.data?.replayed, q.data?.replayed]))
  check(count('exam_gradebook_channel_requests', `exam_id = :'e' and request_key = :'k'`, { e: EC, k: key }) === 1, 'one stored answer for that key')
}

// ══ 5. failure in one room, retry only that room ═══════════════════════
head('one room fails — the others are kept; only that room is sent again')
{
  // a test-only trigger makes the insert of r3's column fail (as a network or database fault would)
  sql(`create or replace function public.zz_test_fail_r3() returns trigger language plpgsql as $$ begin
         if new.classroom_id = '${f.r3}'::uuid and new.label like 'สอบห้องที่ล้มเหลว%' then raise exception 'จำลองความขัดข้องของฐานข้อมูล'; end if; return new; end $$;
       create trigger zz_test_fail_r3 before insert on public.sgs_score_columns for each row execute function public.zz_test_fail_r3()`)
  const before = [colsIn(f.r1), colsIn(f.r2), colsIn(f.r3)]
  const res = await resolve(t1, EF, rooms('r1', 'r2', 'r3').map((r) => ({ classroom_id: r, action: 'create' })))
  check(!res.error && res.data.counts.created === 2 && res.data.counts.failed === 1, '2 created, 1 failed (the request itself succeeds)', JSON.stringify(res.data?.counts ?? res.error?.message))
  const failed = outOf(res.data, f.r3)
  check(failed.outcome === 'failed' && failed.message.includes('จำลองความขัดข้อง'), 'the failed room carries its own message')
  check(colsIn(f.r3) === before[2] && mapped(EF, f.r3) === '' && count('exam_gradebook_column_links', `exam_id = :'e' and classroom_id = :'r'`, { e: EF, r: f.r3 }) === 0, 'nothing half-done in the failed room (no column, no mapping, no link)')
  check(colsIn(f.r1) === before[0] + 1 && colsIn(f.r2) === before[1] + 1 && mapped(EF, f.r1) !== '', 'the other rooms keep their new column')
  sql(`drop trigger zz_test_fail_r3 on public.sgs_score_columns; drop function public.zz_test_fail_r3()`)
  const retry = await resolve(t1, EF, [{ classroom_id: f.r3, action: 'create' }])
  check(!retry.error && retry.data.counts.created === 1 && retry.data.rooms.length === 1, 'retry of the failed room only → created', JSON.stringify(retry.data?.counts))
  check(colsIn(f.r1) === before[0] + 1 && colsIn(f.r2) === before[1] + 1 && colsIn(f.r3) === before[2] + 1, 'one column per room in the end')
}

// ══ 6. rooms that cannot take a column ═══════════════════════════════════
head('blocked rooms and wrong input')
{
  const r = await channels(t1, EP)
  const get = (k) => roomOf(r.data, f[k])
  check(get('rD').proposal === 'blocked' && get('rD').room_problems.includes('not_room_teacher'), 'another teacher\'s room → blocked (not_room_teacher)')
  check(get('rOld').proposal === 'blocked' && get('rOld').room_problems.includes('term_mismatch'), 'a room of another year → blocked (term_mismatch)')
  check(get('rArc').proposal === 'blocked' && get('rArc').room_problems.includes('room_archived'), 'an archived room → blocked')
  const before = [colsIn(f.rD), colsIn(f.rOld), colsIn(f.rArc)]
  const res = await resolve(t1, EP, ['rD', 'rOld', 'rArc', 'r1'].map((k) => ({ classroom_id: f[k], action: 'create' })))
  check(res.data.counts.failed === 3 && res.data.counts.created === 1, 'the 3 blocked rooms fail, the good room is created', JSON.stringify(res.data.counts))
  check(/ไม่ใช่ครูประจำ/.test(outOf(res.data, f.rD).message) && /ปีการศึกษา/.test(outOf(res.data, f.rOld).message) && /คลัง/.test(outOf(res.data, f.rArc).message), 'each says why in Thai')
  check(colsIn(f.rD) === before[0] && colsIn(f.rOld) === before[1] && colsIn(f.rArc) === before[2], 'no column was made in a blocked room')
  const notIn = await resolve(t1, EP, [{ classroom_id: f.r2, action: 'create' }])
  check(outOf(notIn.data, f.r2).outcome === 'failed' && /ไม่อยู่ในรายการสอบ/.test(outOf(notIn.data, f.r2).message), 'a room that is not in the exam → failed')
  const junk = await resolve(t1, EP, [{ classroom_id: 'nope', action: 'create' }, { classroom_id: f.r1, action: 'drop' }])
  check(junk.data.counts.failed === 2, 'a malformed room id and an unknown action are refused per room')
  await refused('no rooms', resolve(t1, EP, []), 'ไม่มีห้องเรียน')
  await refused('no request key', t1.rpc('resolve_exam_gradebook_channels', { p_exam_id: EP, p_request_key: null, p_rooms: [{ classroom_id: f.r1, action: 'create' }] }), 'รหัสคำขอ')
  await refused('more than 60 rooms', resolve(t1, EP, Array.from({ length: 61 }, () => ({ classroom_id: f.r1, action: 'create' }))), '60')
}

// ══ 7. who may do it ═════════════════════════════════════════════════
head('access')
{
  await t1.rpc('set_exam_session_status', { p_exam_id: EA, p_status: 'archived' })
  const ok = await channels(t1, EA)
  check(!ok.error, 'an archived exam can still be read')
  await refused('archived exam: create', resolve(t1, EA, [{ classroom_id: f.r1, action: 'create' }]), 'เก็บเข้าคลัง')
  await refused('student reads the destinations', channels(s1, E1))
  await refused('student creates a column', resolve(s1, E1, [{ classroom_id: f.r1, action: 'create' }]))
  await refused('signed out reads', channels(anon, E1))
  await refused('signed out creates', resolve(anon, E1, [{ classroom_id: f.r1, action: 'create' }]))
  await refused('another teacher reads', channels(t2, E1), 'ไม่มีสิทธิ์')
  await refused('another teacher creates on my exam', resolve(t2, E1, [{ classroom_id: f.r1, action: 'create' }]), 'ไม่มีสิทธิ์')
  await refused('I create on another teacher\'s exam', resolve(t1, EX, [{ classroom_id: f.rD, action: 'create' }]), 'ไม่มีสิทธิ์')
  for (const tbl of ['exam_gradebook_column_links', 'exam_gradebook_channel_requests']) {
    const st = await s1.from(tbl).select('*')
    const other = await t2.from(tbl).select('*')
    const mine = await t1.from(tbl).select('*')
    check(!st.error && st.data.length === 0 && !other.error && other.data.length === 0 && mine.data.length > 0, `${tbl}: the owner reads own rows; the student and another teacher read 0`)
    const ins = await t1.from(tbl).insert({ exam_id: E1, classroom_id: f.r1, column_id: cUnrelated, request_key: id(), result: {} })
    check(Boolean(ins.error), `${tbl}: no direct insert`)
  }
  for (const fn of ['exam_gradebook_channel_room', 'exam_gradebook_new_label']) {
    const r = await t1.rpc(fn, fn === 'exam_gradebook_channel_room' ? { p_exam_id: E1, p_classroom_id: f.r1 } : { p_subject_id: f.sub, p_classroom_id: f.r1, p_title: 'x', p_max: 10 })
    check(Boolean(r.error), `internal ${fn} is not callable`)
  }
  const stCols = await s1.from('sgs_scores').select('*')
  check(!stCols.error && stCols.data.length === 0, 'the student still reads 0 rows of sgs_scores directly')
}

head('no score written, nothing published, no notice by finding/creating columns')
check(scores() === scoresBefore, 'sgs_scores unchanged by every resolve above', `${scoresBefore} → ${scores()}`)
check(side() === sideBefore, 'assignment_submissions, notifications and publications unchanged', `${sideBefore} → ${side()}`)

// marks for many students of one room, then confirm everyone who is ready (score centre)
const markRoom = async (examId, room, rows) => {
  const rev = (sid) => { const v = sql(`select coalesce((select revision::text from public.exam_written_scores where exam_id = :'e' and student_id = :'s'), '')`, { e: examId, s: sid }); return v ? Number(v) : null }
  const r = await t1.rpc('save_exam_written_scores', { p_exam_id: examId, p_rows: rows.map(([sid, changes, attendance]) => ({ student_id: sid, classroom_id: room, base_revision: rev(sid), changes, ...(attendance ? { attendance } : {}) })) })
  if (r.error) throw new Error(`mark: ${r.error.message}`)
}
const startGrading = async (examId) => { const r = await t1.rpc('start_exam_written_grading', { p_exam_id: examId, p_doc_version_id: null }); if (r.error) throw new Error(`start: ${r.error.message}`) }
const confirmAll = async (examId) => {
  const center = await t1.rpc('exam_score_center', { p_exam_id: examId })
  const ready = center.data.students.filter((s) => s.status === 'READY_TO_REVIEW').map((s) => ({ student_id: s.student_id, fingerprint: s.fingerprint }))
  if (ready.length === 0) return 0
  const r = await t1.rpc('review_exam_scores', { p_exam_id: examId, p_items: ready })
  if (r.error) throw new Error(`review: ${r.error.message}`)
  return ready.length
}

// ══ 8. the chain the popup runs ══════════════════════════════════════════
head('the popup chain on E3: resolve (done above) → save to the gradebook → publish → notices')
{
  await startGrading(E3)
  // r1: 0..8 marked (2 has a value already in the column), 9 absent, 10..11 not marked; r2, r3: all marked
  await markRoom(E3, f.r1, [...S.r1.slice(0, 9).map((s, i) => [s, { w1: String(i % 6), w2: '2.5' }]), [S.r1[9], {}, 'absent']])
  await markRoom(E3, f.r2, S.r2.map((s, i) => [s, { w1: String((i + 1) % 6), w2: '1' }]))
  await markRoom(E3, f.r3, S.r3.map((s, i) => [s, { w1: '4', w2: String(i % 6) }]))
  const confirmedN = await confirmAll(E3)
  check(confirmedN === 9 + N + N, `${confirmedN} totals confirmed in the score centre`)
  const pv = await t1.rpc('exam_gradebook_preview', { p_exam_id: E3 })
  const by = Object.fromEntries(pv.data.students.map((s) => [s.student_id, s]))
  check(by[S.r1[2]].state === 'CONFLICT', 'the student with a value already in the column → CONFLICT (not overwritten)', by[S.r1[2]].state)
  check(by[S.r1[9]].state !== 'READY' && by[S.r1[10]].state !== 'READY', 'absent and unmarked students are not READY', `${by[S.r1[9]].state} ${by[S.r1[10]].state}`)
  const items = pv.data.students.filter((s) => s.state === 'READY').map((s) => ({ student_id: s.student_id, fingerprint: s.fingerprint, action: 'write', expected: null }))
  const sync = await t1.rpc('sync_exam_to_gradebook', { p_exam_id: E3, p_request_key: id(), p_items: items })
  check(!sync.error && sync.data.counts.written === items.length, `${items.length} READY students saved to the columns resolved above`, sync.error?.message ?? JSON.stringify(sync.data?.counts))
  const cellOf = (c, s) => sql(`select coalesce(score::text, '') || '|' || coalesce(override_score::text, '') from public.sgs_scores where column_id = :'c' and student_id = :'s'`, { c, s })
  check(cellOf(c3r1, S.r1[2]) === '|3.00' || cellOf(c3r1, S.r1[2]).endsWith('|3'), 'the existing value stays as it was', cellOf(c3r1, S.r1[2]))
  check(cellOf(c3r1, S.r1[9]) === '' && cellOf(c3r1, S.r1[10]) === '', 'absent and unmarked students: no cell written (never 0)')
  const r3col = mapped(E3, f.r3)
  check(count('sgs_scores', `column_id = :'c'`, { c: r3col }) === N, `the created r3 column holds the ${N} saved totals`)
  check(side() === sideBefore, 'still nothing published and no notice before the teacher publishes')
  const det = await t1.rpc('exam_publication_detail', { p_exam_id: E3 })
  const pub = det.data.students.filter((s) => s.state === 'READY_TO_PUBLISH').map((s) => ({ student_id: s.student_id, fingerprint: s.fingerprint, score: Number(s.total), published_version: s.published_version }))
  const p = await t1.rpc('publish_exam_scores', { p_exam_id: E3, p_request_key: id(), p_scope: rooms('r1', 'r2', 'r3'), p_items: pub, p_partial_confirmed: true, p_notify: true })
  check(!p.error, `${pub.length} published`, p.error?.message)
  check(!pub.some((x) => [S.r1[2], S.r1[9], S.r1[10]].includes(x.student_id)), 'the conflict, absent and unmarked students were not published')
  const d = await t1.rpc('deliver_exam_score_notices', { p_exam_id: E3 })
  check(!d.error, 'notices delivered after publishing', d.error?.message)
  const mine = await s1.rpc('my_exam_results')
  check(!mine.error && mine.data.some((x) => x.exam_id === E3), 'the linked student now sees the exam result through my_exam_results')
}

// ══ browser ══════════════════════════════════════════════════════════
// EB: three rooms — r1 one column named like the exam (reused; one student already has a value there),
// r2 two matching columns (the teacher chooses), r3 none (created); r1: the last one absent, the one before not marked.
// EN: one room (r4) for the lost-answer retry. EG: one room (r5) for the gradebook-page popup.
const EN = await mkExam(t1, exam('สอบเน็ตหลุด หน้าเว็บ', rooms('r4')))
const EG = await mkExam(t1, exam('สอบบันทึกอย่างเดียว หน้าเว็บ', rooms('r5')))
const cB1 = col(f.sub, f.r1, 'สอบเก็บคะแนน หน้าเว็บ', 10)
const cB2a = col(f.sub, f.r2, 'สอบเก็บคะแนน หน้าเว็บ', 10)
const cB2b = col(f.sub, f.r2, 'สอบเก็บคะแนน  หน้าเว็บ', 10)
await t1.rpc('set_sgs_score_cell', { p_column_id: cB1, p_student_id: S.r1[3], p_action: 'override', p_value: 2 })
await startGrading(EB)
await markRoom(EB, f.r1, [...S.r1.slice(0, N - 2).map((s, i) => [s, { w1: String(i % 6), w2: '3' }]), [S.r1[N - 1], {}, 'absent']])
await markRoom(EB, f.r2, S.r2.map((s, i) => [s, { w1: String(i % 6), w2: '1.5' }]))
await markRoom(EB, f.r3, S.r3.map((s, i) => [s, { w1: '5', w2: String(i % 6) }]))
await confirmAll(EB)
for (const [e, k] of [[EN, 'r4'], [EG, 'r5']]) { await startGrading(e); await markRoom(e, f[k], S[k].map((s, i) => [s, { w1: String(i % 6), w2: '2' }])); await confirmAll(e) }
const expectedEB = (N - 2) + N + N // r1 without the absent and the unmarked student

if (process.env.DB_ONLY !== '1') {
  head('build: the app as teachers get it')
  const cache = join(root, 'node_modules/.cache/channels-it')
  mkdirSync(cache, { recursive: true })
  const buildEnv = { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }
  const outDir = join(cache, 'dist')
  execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], { cwd: root, env: buildEnv, stdio: ['ignore', 'ignore', 'inherit'] })
  check(true, 'the app builds')
  const vite = spawn('npx', ['vite', 'preview', '--outDir', outDir, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, env: buildEnv, stdio: 'ignore', detached: true })
  const errors = []
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const watch = (page, label) => {
    page.on('pageerror', (e) => errors.push(`${label}: ${e.message.slice(0, 200)}`))
    const expected = /realtime\/v1\/websocket|google-oauth-status|Failed to load resource|TypeError: Failed to fetch/
    page.on('console', (m) => { if (m.type() === 'error' && !expected.test(m.text())) errors.push(`${label}: ${m.text().slice(0, 200)}`) })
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
    await sleep(200)
    await page.screenshot({ path: join(SHOTS, name), ...opts })
  }
  const dialogShot = async (page, name) => {
    await sleep(250)
    const box = tid(page, 'qp-dialog')
    await box.evaluate((el) => { el.dataset.h = el.style.maxHeight; el.style.maxHeight = 'none' })
    await box.screenshot({ path: join(SHOTS, name) })
    await box.evaluate((el) => { el.style.maxHeight = el.dataset.h ?? '' })
  }
  const qpRoom = (page, rid) => page.locator(`[data-testid="qp-room"][data-room="${rid}"]`)
  const clicks = { before: 0, after: 0 }
  let browser
  try {
    for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
    browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
    const page = watch(await ctx.newPage(), 'teacher')
    await loginAt(page, '/login', 't1')
    await page.waitForURL(/teacher\/dashboard/, { timeout: 30000 })

    head('browser: BEFORE — what the teacher had to do by hand')
    await page.goto(`${WEB}/teacher/exams/${EB}/gradebook`)
    await tid(page, 'gb-room').first().waitFor({ timeout: 20000 })
    await shot(page, '01-before-gradebook-no-column.png', { fullPage: true })
    await page.goto(`${WEB}/teacher/exams/${EB}/publication`)
    await tid(page, 'pub-room').first().waitFor({ timeout: 20000 })
    check(await tid(page, 'pub-count-READY_TO_PUBLISH').innerText().then((t) => /\b0\b/.test(t)), 'before: nothing can be published from the table (no room has a column yet)')
    await shot(page, '02-before-publication-page.png', { fullPage: true })

    head('browser: AFTER — one popup on the publication page')
    await tid(page, 'pub-quick').click(); clicks.after++
    await page.locator('[data-testid="qp-dialog"][data-phase="summary"]').waitFor({ timeout: 20000 })
    check(await qpRoom(page, f.r1).getAttribute('data-tone') === 'ok' && (await qpRoom(page, f.r1).innerText()).includes('ใช้ช่องคะแนนเดิม'), 'r1: "ใช้ช่องคะแนนเดิม" — the one matching column, chosen by the system')
    check(await qpRoom(page, f.r2).getAttribute('data-tone') === 'ask' && (await qpRoom(page, f.r2).innerText()).includes('พบช่องซ้ำ'), 'r2: "พบช่องซ้ำ" — the only question asked')
    check(await qpRoom(page, f.r3).getAttribute('data-tone') === 'new' && (await qpRoom(page, f.r3).innerText()).includes('สร้างช่องคะแนนใหม่'), 'r3: "สร้างช่องคะแนนใหม่" named after the exam')
    check(await tid(page, 'qp-go').isDisabled() && await tid(page, 'qp-waiting').isVisible(), 'the confirm button waits for the r2 choice')
    check(await page.locator('[data-testid="qp-group"][data-group="absent"]').count() === 1 && await page.locator('[data-testid="qp-group"][data-group="not_confirmed"]').count() === 1, 'exceptions listed apart: absent, not confirmed (collapsed)')
    check(await tid(page, 'qp-publish-on').isChecked() && await tid(page, 'qp-notify').isChecked(), 'publish and notify are on by default, shown before confirming')
    await dialogShot(page, '03-after-popup-summary-desktop.png')
    const offered = await tid(page, 'qp-choose').locator('option').evaluateAll((os) => os.map((o) => o.value))
    check(offered.includes(cB2a) && offered.includes(cB2b) && offered.includes('new'), 'r2: both matching columns and "create a new one" are offered')
    await tid(page, 'qp-choose').selectOption(cB2b); clicks.after++
    const expectedShown = Number(await tid(page, 'qp-expected').innerText())
    check(expectedShown === expectedEB, `after the choice: ${expectedEB} students to save and publish`, String(expectedShown))
    check((await tid(page, 'qp-go').innerText()).includes(`บันทึกและเผยแพร่ ${expectedEB} คน`), 'one primary button says exactly what happens')
    await dialogShot(page, '04-after-popup-choice.png')
    const notesBefore = count('notifications')
    await tid(page, 'qp-go').click(); clicks.after++
    await page.locator('[data-testid="qp-dialog"][data-phase="result"]').waitFor({ timeout: 60000 })
    const stepStates = await page.locator('[data-testid="qp-step"]').evaluateAll((els) => els.map((e) => `${e.dataset.step}:${e.dataset.state}`))
    check(stepStates.join() === 'channels:done,save:done,publish:done,notify:done', 'progress: columns → save → publish → notices, all done', stepStates.join())
    const col3 = await page.locator(`[data-testid="qp-result-room"][data-room="${f.r3}"]`).getAttribute('data-column')
    const col1 = await page.locator(`[data-testid="qp-result-room"][data-room="${f.r1}"]`).getAttribute('data-column')
    check(col3 === 'created' && col1 === 'used', 'result in the same popup: r3 created, r1 used', `${col1} ${col3}`)
    check(mapped(EB, f.r1) === cB1 && mapped(EB, f.r2) === cB2b && colsIn(f.r3) > 0, 'database: r1 → its column, r2 → the chosen one, r3 → a new column')
    check(sql(`select coalesce(override_score::text, '') from public.sgs_scores where column_id = :'c' and student_id = :'s'`, { c: cB1, s: S.r1[3] }).startsWith('2'), 'the existing value in r1 was not overwritten')
    check((await page.locator(`[data-testid="qp-result-room"][data-room="${f.r1}"]`).innerText()).includes('ไม่เขียนทับ 1'), 'the popup says 1 value was not overwritten')
    check(count('sgs_scores', `column_id = :'c' and student_id = :'s'`, { c: cB1, s: S.r1[N - 1] }) === 0 && count('sgs_scores', `column_id = :'c' and student_id = :'s'`, { c: cB1, s: S.r1[N - 2] }) === 0, 'absent and unmarked: nothing written (never 0)')
    const pub = count('exam_score_publication_items', `exam_id = :'e' and ended_at is null`, { e: EB })
    check(pub === expectedEB - 1, `${pub} published (all expected but the conflict)`)
    check(count('notifications') === notesBefore + 1, 'one notice: only the linked student account, after publishing', `${notesBefore} → ${count('notifications')}`)
    await dialogShot(page, '05-after-popup-result.png')
    await tid(page, 'qp-close').click(); clicks.after++
    check(clicks.after === 4, `clicks after: open, choose the duplicate, confirm, close = ${clicks.after}`)
    const colsAfter = [colsIn(f.r1), colsIn(f.r2), colsIn(f.r3)]
    await tid(page, 'pub-quick').click()
    await page.locator('[data-testid="qp-dialog"][data-phase="summary"]').waitFor({ timeout: 20000 })
    check(await qpRoom(page, f.r3).getAttribute('data-tone') === 'ok' && Number(await tid(page, 'qp-expected').innerText()) === 0 && await tid(page, 'qp-go').isDisabled(), 'opened again: every room uses its column, nothing left, nothing to confirm')
    await tid(page, 'qp-cancel').click()
    check([colsIn(f.r1), colsIn(f.r2), colsIn(f.r3)].join() === colsAfter.join(), 'opening again made no column')

    head('browser: an answer lost on the way — "ลองใหม่" is safe')
    let cut = 0
    await page.route('**/rest/v1/rpc/sync_exam_to_gradebook', async (route) => {
      if (cut++ === 0) { await route.fetch().catch(() => undefined); await route.abort('failed') } else await route.continue()
    })
    await page.goto(`${WEB}/teacher/exams/${EN}/publication`)
    await tid(page, 'pub-quick').click()
    await page.locator('[data-testid="qp-dialog"][data-phase="summary"]').waitFor({ timeout: 20000 })
    await tid(page, 'qp-go').click()
    await page.locator('[data-testid="qp-dialog"][data-phase="result"]').waitFor({ timeout: 60000 })
    check(await tid(page, 'qp-run-error').isVisible() && await page.locator('[data-testid="qp-step"][data-step="save"]').getAttribute('data-state') === 'failed', 'the save answer was lost: shown as failed, with "ลองใหม่"')
    const savedOnServer = count('sgs_scores', `column_id = :'c'`, { c: mapped(EN, f.r4) })
    check(savedOnServer === N, `the server had saved the ${N} totals before the answer was lost`, String(savedOnServer))
    await tid(page, 'qp-retry').click()
    await page.locator('[data-testid="qp-dialog"][data-phase="result"] [data-testid="qp-done"]').waitFor({ timeout: 60000 })
    check(count('exam_gradebook_batches', `exam_id = :'e'`, { e: EN }) === 1, 'retry with the same key: one gradebook batch, nothing saved twice')
    check(colsIn(f.r4) === Number(sql(`select count(*) from public.sgs_score_columns where classroom_id = :'r' and subject_id = :'s'`, { r: f.r4, s: f.sub })) && count('exam_gradebook_column_links', `exam_id = :'e'`, { e: EN }) === 1, 'one column for the room')
    check(count('exam_score_publication_items', `exam_id = :'e' and ended_at is null`, { e: EN }) === N, `all ${N} published after the retry`)
    await page.unroute('**/rest/v1/rpc/sync_exam_to_gradebook')
    await tid(page, 'qp-close').click()

    head('browser: gradebook page — save only, nothing published')
    await page.goto(`${WEB}/teacher/exams/${EG}/gradebook`)
    await tid(page, 'gb-quick').click()
    await page.locator('[data-testid="qp-dialog"][data-phase="summary"]').waitFor({ timeout: 20000 })
    check(!(await tid(page, 'qp-publish-on').isChecked()) && (await tid(page, 'qp-go').innerText()).includes(`บันทึกลงสมุดคะแนน ${N} คน`), 'from the gradebook page: publishing is off, the button only saves')
    await tid(page, 'qp-go').click()
    await page.locator('[data-testid="qp-dialog"][data-phase="result"]').waitFor({ timeout: 60000 })
    check(count('sgs_scores', `column_id = :'c'`, { c: mapped(EG, f.r5) }) === N && count('exam_score_publication_items', `exam_id = :'e'`, { e: EG }) === 0, `${N} saved, 0 published, no notice`)
    await tid(page, 'qp-close').click()
    await ctx.close()

    head('browser: tablet and phone')
    const E2 = await mkExam(t1, exam('สอบหน้าจอเล็ก', rooms('r1', 'r2')))
    for (const [w, h, name] of [[820, 1180, 'tablet'], [390, 844, 'phone']]) {
      const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, ...(w < 500 ? { isMobile: true, hasTouch: true } : {}) })
      const p = watch(await c.newPage(), name)
      await loginAt(p, '/login', 't1')
      await p.goto(`${WEB}/teacher/exams/${E2}/scores`)
      await tid(p, 'center-quick-publish').click()
      await p.locator('[data-testid="qp-dialog"][data-phase="summary"]').waitFor({ timeout: 20000 })
      check(!(await sideways(p)), `${name} ${w}px: the popup from the score centre fits, no sideways scroll`)
      const fit = await tid(p, 'qp-dialog').evaluate((el) => el.getBoundingClientRect().right <= window.innerWidth + 1 && el.getBoundingClientRect().left >= -1)
      check(fit, `${name}: the popup stays inside the screen`)
      await shot(p, `06-popup-${name}.png`)
      await tid(p, 'qp-cancel').click()
      if (name === 'phone') {
        await p.goto(`${WEB}/teacher/exams/publication`)
        await tid(p, 'publist-quick').first().click()
        await p.locator('[data-testid="qp-dialog"]').waitFor({ timeout: 20000 })
        check(true, 'phone: the popup opens straight from the publication list')
        await tid(p, 'qp-cancel').click().catch(() => undefined)
      }
      await c.close()
    }

    head('browser: student kept out')
    {
      const c3 = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })
      const p3 = watch(await c3.newPage(), 'student')
      await loginAt(p3, '/student/login', 's1')
      await p3.goto(`${WEB}/teacher/exams/${EB}/publication`)
      await sleep(1500)
      check(!(await tid(p3, 'pub-quick').count()), 'the student never reaches the popup')
      await c3.close()
    }

    // the old flow, counted from the existing pages (subject score tab + gradebook page + publication page),
    // for EB: create a column in r3 (open the subject, score tab, add, name, full marks, save = 6), choose a column
    // per room on the gradebook page (3), choose all ready (1), save (1), confirm (1), go to the publication page (1),
    // choose all ready (1), publish (1), tick partial (1), confirm (1) = 17 actions on 4 pages
    clicks.before = 17
    writeFileSync(join(SHOTS, 'clicks.json'), JSON.stringify({ exam: 'EB (3 rooms: reuse, choose, create)', before: clicks.before, after: clicks.after, pagesBefore: 4, pagesAfter: 1 }, null, 2))
    check(clicks.after < clicks.before, `clicks: ${clicks.before} on 4 pages → ${clicks.after} in one popup`)
    check(errors.length === 0, 'no page error and no console error in any window', errors.slice(0, 4).join(' | '))
  } catch (e) {
    check(false, 'the browser part ran to the end', String(e?.stack ?? e).slice(0, 900))
  } finally {
    await browser?.close().catch(() => undefined)
    try { process.kill(-vite.pid) } catch { /* already gone */ }
  }
  console.log(`\nscreenshots: ${SHOTS}`)
}

const failed = results.filter((x) => !x).length
console.log(`\n${results.length - failed}/${results.length} checks passed`)
process.exit(failed ? 1 : 0)
