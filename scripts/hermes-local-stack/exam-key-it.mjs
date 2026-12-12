#!/usr/bin/env node
// Smart Exam Studio — Phase 11.4 (answer keys). DEV ONLY, invented data only.
//
//   STACK_STORAGE=1 bash scripts/hermes-local-stack/up.sh hs256
//   node scripts/hermes-local-stack/exam-key-it.mjs [screenshot-dir]
//
// Database and API, with real sign-ins: a key is saved only through save_exam_answer_key_draft and
// published only through publish_exam_answer_key (complete, marks add up, cancelled questions need
// a policy the caller repeats, a change needs an acknowledgement); a published version can never be
// rewritten; resolve_exam_sheet_answer_key gives a sheet the key of its own paper set and of the
// version in force, or says why not; nobody but the exam's owner reads anything.
// Browser, desktop and phone: the editor, keyboard entry, paste, sets, publish, history, copy.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/exam-key-shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]))
const API = env.STACK_API_URL
const PORT = 54983
const WEB = `http://127.0.0.1:${PORT}`
const sql = (statement, vars = {}) => {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it']
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  return execFileSync('psql', args, { input: `${statement};\n`, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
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

// the app's own sheet geometry (to issue real sheets) and key model, bundled for node
const root = new URL('../../', import.meta.url).pathname
const cache = join(root, 'node_modules/.cache/key-it')
mkdirSync(cache, { recursive: true })
const entry = join(cache, 'entry.ts')
writeFileSync(entry, [...['geometry', 'spec'].map((m) => `export * from '${root}src/features/exam-studio/omr/${m}.ts'`), `export * as key from '${root}src/features/exam-studio/answer-key/model.ts'`].join('\n'))
const bundle = join(cache, 'key.mjs')
{
  const { rolldown } = requireApp('rolldown')
  const built = await rolldown({ input: entry, external: ['@cantoo/pdf-lib', 'fontkit', 'qrcode'], platform: 'node', logLevel: 'silent' })
  await built.write({ file: bundle, format: 'esm' })
}
const app = await import(pathToFileURL(bundle).href)

// ── fixtures (invented) ──────────────────────────────────────────────
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const run = Date.now()
const password = `local-${randomBytes(8).toString('hex')}`
const mkUser = async (email, meta) => (await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: meta })).data.user.id
const email = (k) => `key.${k}.${run}@example.com`
const T1 = await mkUser(email('t1'), { display_name: 'ครูทดสอบ เฉลย' })
const T2 = await mkUser(email('t2'), { display_name: 'ครูทดสอบ อีกคน' })
const U1 = await mkUser(email('s1'), { intended_role: 'student', display_name: 'นักเรียนทดสอบเฉลย' })
const f = { roomA: id(), roomB: id(), roomX: id(), soc: id(), t2sub: id() }
const A = Array.from({ length: 3 }, id)
const B = Array.from({ length: 2 }, id)
const X = [id()]
const names = ['ทดลอง', 'สมมติ', 'ตัวอย่าง']
sql(`set session_replication_role = replica;
  insert into public.classrooms (id, teacher_id, name, grade_level, section, academic_year, semester) values
    (:'roomA', :'t1', 'ม.6/1 ทดสอบ', 'ม.6', '1', '2569', '2'), (:'roomB', :'t1', 'ม.6/2 ทดสอบ', 'ม.6', '2', '2569', '2'), (:'roomX', :'t2', 'ม.5/9 ทดสอบ', 'ม.5', '9', '2569', '2');
  insert into public.subjects (id, teacher_id, name, subject_code, academic_year, semester) values
    (:'soc', :'t1', 'สังคมศึกษาห้องทดสอบ', 'ส33901', '2569', '2'), (:'t2sub', :'t2', 'วิชาของครูอีกคน', 'ท33901', '2569', '2');
  insert into public.subject_classrooms (subject_id, classroom_id) values (:'soc', :'roomA'), (:'soc', :'roomB'), (:'t2sub', :'roomX');
  ${A.map((s, i) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '71${String(i + 1).padStart(3, '0')}', ${i + 1}, '${names[i]}ก', 'เฉลยหนึ่ง'); insert into public.classroom_students (classroom_id, student_id) values (:'roomA', '${s}');`).join('\n')}
  ${B.map((s, i) => `insert into public.students (id, student_code, number, first_name, last_name) values ('${s}', '72${String(i + 1).padStart(3, '0')}', ${i + 1}, '${names[i]}ข', 'เฉลยสอง'); insert into public.classroom_students (classroom_id, student_id) values (:'roomB', '${s}');`).join('\n')}
  insert into public.students (id, student_code, number, first_name, last_name) values ('${X[0]}', '79001', 1, 'ห้องอื่น', 'ของครูอีกคน');
  insert into public.classroom_students (classroom_id, student_id) values (:'roomX', '${X[0]}');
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
  const asked = await s1.from('student_account_link_requests').insert({ student_id: A[0], requested_by: U1 }).select('id').single()
  if (asked.error) throw new Error(`link: ${asked.error.message}`)
  const ok = await t1.rpc('approve_student_link_request', { p_request_id: asked.data.id })
  if (ok.error) throw new Error(`approve: ${ok.error.message}`)
}
const anon = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
const TABLES = ['exam_answer_keys', 'exam_answer_key_versions', 'exam_answer_key_items']
const sideEffects = () => sql(`select (select count(*) from public.sgs_scores) || '/' || (select count(*) from public.assignment_submissions) || '/' || (select count(*) from public.notifications)`)
const examBody = (over = {}) => ({
  subject_id: f.soc, title: 'สอบกลางภาค (ทดสอบเฉลย)', exam_type: 'midterm', format: 'mixed', academic_year: '2569', semester: '2', exam_date: '2026-12-20', max_score: 30, set_labels: ['A', 'B'], note: '',
  sections: [{ kind: 'objective', question_count: 40, max_score: 20, choice_count: 4, choice_style: 'thai' }, { kind: 'written', question_count: 2, max_score: 10 }],
  classrooms: [{ classroom_id: f.roomA, sgs_column_id: null }, { classroom_id: f.roomB, sgs_column_id: null }], ...over,
})
const mkExam = async (c, over = {}) => {
  const r = await c.rpc('save_exam_session', { p_exam: examBody(over) })
  if (r.error) throw new Error(`exam: ${r.error.message}`)
  return r.data
}
const objective = (title, n, max, choices = 4, style = 'thai', sets = []) => ({ title, exam_type: 'quiz', format: 'objective', max_score: max, set_labels: sets, sections: [{ kind: 'objective', question_count: n, max_score: max, choice_count: choices, choice_style: style }], classrooms: [{ classroom_id: f.roomA, sgs_column_id: null }] })
const E1 = await mkExam(t1)
const E2 = await mkExam(t1, objective('แบบทดสอบ 10 ข้อ (ทดสอบฐานข้อมูล)', 10, 5))
const E3 = await mkExam(t1, objective('แบบทดสอบ 30 ข้อ 5 ตัวเลือก (ทดสอบ)', 30, 20, 5, 'latin'))
const E5 = await mkExam(t1, objective('แบบทดสอบที่จะเปลี่ยนจำนวนข้อ (ทดสอบ)', 10, 5))
const EW = await mkExam(t1, { title: 'ข้อเขียนล้วน (ทดสอบ)', format: 'written', max_score: 10, set_labels: [], sections: [{ kind: 'written', question_count: 2, max_score: 10 }] })
const EX = await mkExam(t2, { subject_id: f.t2sub, classrooms: [{ classroom_id: f.roomX, sgs_column_id: null }] })
const UI1 = await mkExam(t1, objective('แบบทดสอบหน้าจอ 10 ข้อ', 10, 5))
const UI2 = await mkExam(t1, { title: 'สอบกลางภาคหน้าจอ สองชุด' })
const UI3 = await mkExam(t1, objective('แบบทดสอบหน้าจอ 10 ข้อ ชุดสำรอง', 10, 5))

const cyc = (n, pattern = [1, 2, 3, 4]) => Array.from({ length: n }, (_, i) => pattern[i % pattern.length])
const draftOf = (answers, over = {}) => ({ schema: 'classn-key/1', answers, score_mode: 'equal', scores: null, cancelled: [], cancel_policy: null, blank_rule: 'zero', ...over })
const saveK = (c, exam, set, d, base = null) => c.rpc('save_exam_answer_key_draft', { p_exam_id: exam, p_set_label: set, p_draft: d, p_base_updated_at: base })
const publishK = (c, exam, set, a = {}) => c.rpc('publish_exam_answer_key', { p_exam_id: exam, p_set_label: set, p_cancel_policy: a.policy ?? null, p_acknowledge_changes: a.ack ?? false, p_note: a.note ?? null })
const resolve = (c, code, read = null) => c.rpc('resolve_exam_sheet_answer_key', { p_sheet_code: code, p_read_set_label: read })
const refused = async (label, promise, contains = '') => {
  const r = await promise
  check(Boolean(r.error) && (!contains || r.error.message.includes(contains)), `refused: ${label}`, r.error?.message ?? 'was accepted')
}
const spec = (n, c, style, sets) => app.defaultSpec({ questionCount: n, choiceCount: c, choiceStyle: style, setLabels: sets })
const geoText = (s) => app.serializeGeometry(app.buildGeometry({ questionCount: s.questionCount, choiceCount: s.choiceCount, choiceStyle: s.choiceStyle, setLabels: s.setLabels, columns: s.columns }))
const mkTemplate = async (name, s) => {
  const r = await t1.rpc('save_exam_sheet_template', { p_template_id: null, p_name: name, p_spec: s, p_geometry: geoText(s) })
  if (r.error) throw new Error(`template: ${r.error.message}`)
  return r.data.version_id
}
const issue = async (a) => {
  const r = await t1.rpc('issue_exam_sheets', { p_exam_id: a.exam, p_version_id: a.version, p_kind: a.kind ?? 'personalized', p_classroom_ids: a.rooms ?? null, p_student_ids: a.students ?? null, p_set_mode: a.set ?? 'none', p_reissue: a.reissue ?? false })
  if (r.error) throw new Error(`issue: ${r.error.message}`)
  return r.data
}

// ── database and API ─────────────────────────────────────────────────
head('database: drafts')
const before = sideEffects()
const partial = cyc(40).map((a, i) => (i < 30 ? a : 0))
const first = await saveK(t1, E1, 'A', draftOf(partial))
check(!first.error && first.data?.key_id && first.data.draft_updated_at, 'the owner saves an unfinished draft for set A (no question text anywhere)', first.error?.message)
const KA = first.data.key_id
check(sql(`select count(*) from public.exam_audit_log where exam_id = :'e' and action = 'answer_key_created'`, { e: E1 }) === '1', 'creating a key is written to the audit log')
{
  const same = await saveK(t1, E1, 'A', draftOf(partial), first.data.draft_updated_at)
  check(!same.error && same.data.draft_updated_at === first.data.draft_updated_at, 'saving the same draft again changes nothing')
  const next = await saveK(t1, E1, 'A', draftOf(cyc(40).map((a, i) => (i < 35 ? a : 0))), first.data.draft_updated_at)
  check(!next.error && next.data.draft_updated_at !== first.data.draft_updated_at && next.data.key_id === KA, 'an edit is saved onto the same key')
  const stale = await saveK(t1, E1, 'A', draftOf(cyc(40)), first.data.draft_updated_at)
  check(stale.error?.code === 'P0002', 'a save that started from an older draft is refused (another window saved first), not overwritten', stale.error?.message ?? 'was accepted')
  check(sql(`select (draft -> 'answers' ->> 34) || '/' || (draft -> 'answers' ->> 35) from public.exam_answer_keys where id = :'k'`, { k: KA }) === '3/0', 'the refused save left the newer draft as it was')
}
await refused('a key with 39 answers for a 40-question exam', saveK(t1, E1, 'A', draftOf(cyc(39))), 'แต่รายการสอบกำหนดไว้ 40 ข้อ')
await refused('an answer outside the choices (choice 5 on a 4-choice exam)', saveK(t1, E1, 'A', draftOf([5, ...cyc(39)])), 'นอกตัวเลือก')
await refused('a paper set the exam does not have', saveK(t1, E1, 'C', draftOf(cyc(40))), 'ไม่มีชุดข้อสอบ')
await refused('a key without a set on an exam that has sets', saveK(t1, E1, '', draftOf(cyc(40))), 'ไม่มีชุดข้อสอบ')
await refused('a set on an exam with a single set', saveK(t1, E2, 'A', draftOf(cyc(10))), 'ชุดข้อสอบเดียว')
await refused('a key for an exam with no objective part', saveK(t1, EW, '', draftOf(cyc(2))), 'ไม่มีส่วนปรนัย')
await refused('marks per question of the wrong length', saveK(t1, E2, '', draftOf(cyc(10), { score_mode: 'custom', scores: [1, 1] })), 'ครบ 10 ข้อ')
await refused('a negative mark', saveK(t1, E2, '', draftOf(cyc(10), { score_mode: 'custom', scores: [-1, ...Array(9).fill(0.5)] })), '0–1000')
await refused('a cancelled question beyond the last one', saveK(t1, E2, '', draftOf(cyc(10), { cancelled: [11] })), 'นอกจำนวนข้อ')
await refused('a made-up cancellation policy', saveK(t1, E2, '', draftOf(cyc(10), { cancelled: [1], cancel_policy: 'half' })), 'นโยบาย')
await refused('text that is not a key', saveK(t1, E2, '', { hello: 'world' }), 'รูปแบบ')
await refused('another teacher saving a key on this exam', saveK(t2, E1, 'A', draftOf(cyc(40))), 'ไม่พบรายการสอบ')
await refused('a student saving a key', saveK(s1, E1, 'A', draftOf(cyc(40))), 'ไม่พบรายการสอบ')
check(Boolean((await saveK(anon, E1, 'A', draftOf(cyc(40)))).error), 'refused: a signed-out caller')
check(sql(`select count(*) from public.exam_answer_keys where exam_id = any (array[:'a', :'b', :'c']::uuid[])`, { a: E1, b: E2, c: EW }) === '1', 'refused saves left nothing behind (one key)')

head('database: publishing makes versions that never change')
await refused('publishing while 5 questions have no answer', publishK(t1, E1, 'A'), 'ยังไม่ได้กำหนดเฉลย 5 ข้อ')
await refused('publishing a set that has no draft', publishK(t1, E1, 'B'), 'ยังไม่มีเฉลยของชุดนี้')
await saveK(t1, E1, 'A', draftOf(cyc(40)))
const v1 = await publishK(t1, E1, 'A', { note: 'เฉลยฉบับแรก' })
check(!v1.error && v1.data?.version === 1, 'a complete key is published → version 1', v1.error?.message)
const V1 = v1.data.version_id
check(sql(`select count(*) || '/' || min(max_score) || '/' || max(max_score) || '/' || count(*) filter (where rule = 'single') from public.exam_answer_key_items where version_id = :'v'`, { v: V1 }) === '40/0.5000/0.5000/40', 'version 1 has 40 items of 0.5 marks each')
check(sql(`select (active_version_id = :'v')::text from public.exam_answer_keys where id = :'k'`, { v: V1, k: KA }) === 'true', 'the published version is the one in force')
check(sql(`select exam_id || '/' || set_label || '/' || question_count || '/' || choice_count || '/' || trim_scale(section_max_score) || '/' || score_mode || '/' || blank_rule || '/' || multiple_rule || '/' || unclear_rule || '/' || (created_by = :'t')::text || '/' || note from public.exam_answer_key_versions where id = :'v'`, { v: V1, t: T1 }) === `${E1}/A/40/4/20/equal/zero/review/review/true/เฉลยฉบับแรก`, 'the version records exam, set, counts, marks, rules and who published it')
{
  const log = sql(`select detail::text from public.exam_audit_log where exam_id = :'e' and action = 'answer_key_published'`, { e: E1 })
  check(log.includes('"version": 1') && !log.includes('answers') && !log.includes('correct'), 'publication is written to the audit log without the answers', log)
}
await refused('publishing again with nothing changed', publishK(t1, E1, 'A', { ack: true }), 'เหมือนกับเวอร์ชันที่ใช้อยู่')
await saveK(t1, E1, 'A', draftOf([2, ...cyc(40).slice(1)]))
await refused('publishing a change without acknowledging what changes', publishK(t1, E1, 'A'), 'ยืนยันก่อนเผยแพร่')
const v2 = await publishK(t1, E1, 'A', { ack: true })
check(!v2.error && v2.data.version === 2, 'with the acknowledgement the change becomes version 2', v2.error?.message)
check(sql(`select string_agg(correct_choice::text, '' order by question_index) from public.exam_answer_key_items where version_id = :'v'`, { v: V1 }) === cyc(40).join(''), 'version 1 still holds exactly the answers it was published with')
check(sql(`select correct_choice from public.exam_answer_key_items where version_id = :'v' and question_index = 1`, { v: v2.data.version_id }) === '2', 'version 2 holds the changed answer')

await saveK(t1, E1, 'A', draftOf([0, 2, ...cyc(40).slice(2)], { cancelled: [1] }))
await refused('a cancelled question with no policy chosen', publishK(t1, E1, 'A', { ack: true }), 'เลือกนโยบาย')
await saveK(t1, E1, 'A', draftOf([0, 2, ...cyc(40).slice(2)], { cancelled: [1], cancel_policy: 'drop' }))
await refused('a policy the caller did not confirm', publishK(t1, E1, 'A', { ack: true }), 'ยืนยันนโยบาย')
await refused('a confirmation of a different policy', publishK(t1, E1, 'A', { ack: true, policy: 'full_marks' }), 'ยืนยันนโยบาย')
const v3 = await publishK(t1, E1, 'A', { ack: true, policy: 'drop' })
check(!v3.error && v3.data.version === 3, 'with the teacher\'s confirmation the policy is accepted → version 3', v3.error?.message)
check(sql(`select cancelled_count || '/' || cancel_policy from public.exam_answer_key_versions where id = :'v'`, { v: v3.data.version_id }) === '1/drop'
  && sql(`select rule || '/' || coalesce(correct_choice::text, 'none') from public.exam_answer_key_items where version_id = :'v' and question_index = 1`, { v: v3.data.version_id }) === 'cancelled/none', 'the cancelled question is stored as cancelled and needs no answer; the policy is on the version')
await saveK(t1, E2, '', draftOf(cyc(10), { cancelled: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], cancel_policy: 'full_marks' }))
await refused('cancelling every question', publishK(t1, E2, '', { policy: 'full_marks' }), 'ยกเลิกทุกข้อไม่ได้')

await saveK(t1, E2, '', draftOf(cyc(10), { score_mode: 'custom', scores: [1, 1, 1, 1, 1, 0.5, 0.5, 0.5, 0.5, 0.5] }))
await refused('marks per question that do not add up to the part\'s full marks', publishK(t1, E2, ''), 'รวมได้ 7.5 แต่คะแนนเต็มส่วนปรนัยคือ 5')
await saveK(t1, E2, '', draftOf(cyc(10), { score_mode: 'custom', scores: [1, 1, 1, null, 0.25, 0.25, 0.25, 0.25, 0.5, 0.5] }))
await refused('a question whose marks were not typed', publishK(t1, E2, ''), 'ยังกรอกคะแนนรายข้อไม่ครบ')
await saveK(t1, E2, '', draftOf(cyc(10), { score_mode: 'custom', scores: [1, 1, 1, 0, 0.25, 0.25, 0.25, 0.25, 0.5, 0.5] }))
const c1 = await publishK(t1, E2, '')
check(!c1.error && sql(`select string_agg(trim_scale(max_score)::text, ',' order by question_index) from public.exam_answer_key_items where version_id = :'v'`, { v: c1.data?.version_id }) === '1,1,1,0,0.25,0.25,0.25,0.25,0.5,0.5', 'marks per question that add up are published as typed', c1.error?.message)
await saveK(t1, E3, '', draftOf(cyc(30, [1, 2, 3, 4, 5])))
const e3 = await publishK(t1, E3, '')
check(!e3.error && sql(`select min(max_score) || '/' || choice_style || '/' || choice_count from public.exam_answer_key_items i join public.exam_answer_key_versions v on v.id = i.version_id where v.id = :'v' group by choice_style, choice_count`, { v: e3.data?.version_id }) === '0.6667/latin/5', '20 marks over 30 questions with five A–E choices: published (0.6667 each, shown rounded; marking divides exactly)', e3.error?.message)

{
  const a = sqlFails(`update public.exam_answer_key_items set correct_choice = 4 where version_id = :'v' and question_index = 2`, { v: V1 })
  const b = sqlFails(`update public.exam_answer_key_versions set note = 'แก้ย้อนหลัง' where id = :'v'`, { v: V1 })
  check(a.includes('เผยแพร่แล้วแก้ไขไม่ได้') && b.includes('เผยแพร่แล้วแก้ไขไม่ได้'), 'even the database owner cannot rewrite a published version or its items (trigger)', `${a} | ${b}`)
  const direct = await Promise.all([
    t1.from('exam_answer_key_items').update({ correct_choice: 4 }).eq('version_id', V1).select(),
    t1.from('exam_answer_key_items').delete().eq('version_id', V1).select(),
    t1.from('exam_answer_key_versions').insert({ key_id: KA, exam_id: E1, set_label: 'A', version: 9, question_count: 40, choice_count: 4, choice_style: 'thai', section_max_score: 20, score_mode: 'equal', checksum: '0'.repeat(64) }).select(),
    t1.from('exam_answer_keys').update({ active_version_id: null }).eq('id', KA).select(),
    t1.from('exam_answer_keys').delete().eq('id', KA).select(),
  ])
  check(direct.every((r) => r.error) && sql(`select count(*) from public.exam_answer_key_items where version_id = :'v'`, { v: V1 }) === '40', 'the owner cannot write to the key tables directly — only through the functions')
}

head('database: the version in force is chosen, never assumed')
{
  const back = await t1.rpc('set_exam_answer_key_active_version', { p_key_id: KA, p_version_id: V1 })
  check(!back.error && sql(`select (active_version_id = :'v')::text from public.exam_answer_keys where id = :'k'`, { v: V1, k: KA }) === 'true', 'the owner puts version 1 back in force although version 3 is newer', back.error?.message)
  check(sql(`select count(*) from public.exam_audit_log where exam_id = :'e' and action = 'answer_key_active_changed'`, { e: E1 }) === '1', 'the change of version is written to the audit log')
  await refused('putting a version of another key in force', t1.rpc('set_exam_answer_key_active_version', { p_key_id: KA, p_version_id: c1.data.version_id }), 'ไม่พบเวอร์ชันนี้')
  await refused('another teacher changing the version in force', t2.rpc('set_exam_answer_key_active_version', { p_key_id: KA, p_version_id: v3.data.version_id }), 'ไม่พบเฉลย')
  await refused('a student changing the version in force', s1.rpc('set_exam_answer_key_active_version', { p_key_id: KA, p_version_id: v3.data.version_id }), 'ไม่พบเฉลย')
}

head('database: which key reads which sheet')
const TV40 = await mkTemplate('แม่แบบทดสอบเฉลย 40 ข้อ', spec(40, 4, 'thai', ['A', 'B']))
const sheets = await issue({ exam: E1, version: TV40, rooms: [f.roomA, f.roomB], set: 'rotate' })
const blank = (await issue({ exam: E1, version: TV40, kind: 'generic' }))[0]
const sheetA = sheets.find((s) => s.set_label === 'A')
const sheetB = sheets.find((s) => s.set_label === 'B')
{
  const r = await resolve(t1, sheetA.code)
  check(!r.error && r.data.status === 'ok' && r.data.key_version_id === V1 && r.data.key_version === 1 && r.data.set_label === 'A' && r.data.template_version_id === TV40 && r.data.exam_id === E1 && r.data.items.length === 40,
    'a set A sheet resolves to set A\'s key — the version in force (1), not the newest (3)', r.error?.message ?? JSON.stringify(r.data).slice(0, 200))
  check(r.data.items.map((i) => i.correct_choice).join('') === cyc(40).join('') && r.data.items.every((i) => Number(i.max_score) === 0.5 && i.rule === 'single') && r.data.score_mode === 'equal' && Number(r.data.section_max_score) === 20 && r.data.blank_rule === 'zero' && r.data.multiple_rule === 'review' && r.data.unclear_rule === 'review',
    'the reader gets every question\'s answer, marks and rule, and the rules for blank, multiple and unclear marks')
  const b0 = await resolve(t1, sheetB.code)
  check(b0.data?.status === 'no_key' && b0.data.set_label === 'B' && !b0.data.items, 'a set B sheet gets NO key while set B has none — set A\'s key is not used instead', JSON.stringify(b0.data).slice(0, 160))
  await saveK(t1, E1, 'B', draftOf(cyc(40, [4, 3, 2, 1])))
  const b1d = await resolve(t1, sheetB.code)
  check(b1d.data?.status === 'no_key', 'a draft that was never published is not used to mark anything')
  const pb = await publishK(t1, E1, 'B')
  const b1 = await resolve(t1, sheetB.code)
  check(!pb.error && b1.data.status === 'ok' && b1.data.key_version_id === pb.data.version_id && b1.data.items.map((i) => i.correct_choice).join('') === cyc(40, [4, 3, 2, 1]).join(''), 'after set B is published, the set B sheet resolves to set B\'s own answers', pb.error?.message)
  const mis = await resolve(t1, sheetA.code, 'B')
  check(mis.data.status === 'set_mismatch' && mis.data.set_label === 'A' && mis.data.read_set_label === 'B' && !mis.data.items, 'a set A sheet on which set B was read is refused as a mismatch (no key returned)')
  const g0 = await resolve(t1, blank.code)
  const gA = await resolve(t1, blank.code, 'a')
  const gC = await resolve(t1, blank.code, 'C')
  check(g0.data.status === 'set_unknown' && gC.data.status === 'set_unknown' && gA.data.status === 'ok' && gA.data.key_version_id === V1, 'a blank sheet needs the set read from the paper: none or an unknown one → refused; A → set A\'s key')
  const re = await issue({ exam: E1, version: TV40, students: [sheetA.student_id], rooms: [sheetA.classroom_id], set: 'A', reissue: true })
  const old = await resolve(t1, sheetA.code)
  const fresh = await resolve(t1, re[0].code)
  check(old.data.status === 'sheet_void' && !old.data.items && fresh.data.status === 'ok', 'a sheet replaced by a reprint is refused as void; the reprint resolves', `${old.data.status}/${fresh.data.status}`)
  check((await resolve(t1, 'ABCDEF0123456789ABCD')).data.status === 'sheet_not_found', 'an unknown code → not found')
  const o = await resolve(t2, sheetB.code)
  const st = await resolve(s1, sheetB.code)
  check(o.data?.status === 'sheet_not_found' && st.data?.status === 'sheet_not_found' && Boolean((await resolve(anon, sheetB.code)).error), 'another teacher and a student get "not found" for this sheet\'s code; a signed-out caller is refused')
}
{
  const tv10 = await mkTemplate('แม่แบบทดสอบเฉลย 10 ข้อ', spec(10, 4, 'thai', []))
  const g = (await issue({ exam: E5, version: tv10, kind: 'generic' }))[0]
  await saveK(t1, E5, '', draftOf(cyc(10)))
  await publishK(t1, E5, '')
  check((await resolve(t1, g.code)).data.status === 'ok', 'single-set exam: the blank sheet resolves to the exam\'s key')
  const changed = await t1.rpc('save_exam_session', { p_exam: { ...examBody(objective('แบบทดสอบที่จะเปลี่ยนจำนวนข้อ (ทดสอบ)', 12, 6)), id: E5 } })
  check(!changed.error, 'the exam is changed to 12 questions after sheets were printed', changed.error?.message)
  await refused('publishing the old 10-answer draft for the 12-question exam', publishK(t1, E5, '', { ack: true }), 'เฉลยมี 10 ข้อ แต่รายการสอบกำหนดไว้ 12 ข้อ')
  await saveK(t1, E5, '', draftOf(cyc(12)))
  const p2 = await publishK(t1, E5, '', { ack: true })
  const r = await resolve(t1, g.code)
  check(!p2.error && r.data.status === 'incompatible' && r.data.key_question_count === 12 && r.data.sheet_question_count === 10 && !r.data.items, 'a key for 12 questions is NOT used on paper printed from a 10-question template (incompatible, no key returned)', JSON.stringify(r.data).slice(0, 200))
}

head('database: marking rule agrees with the web app')
{
  const r = await resolve(t1, (await issue({ exam: E1, version: TV40, students: [sheetA.student_id], rooms: [sheetA.classroom_id], set: 'A' }))[0].code)
  const key = { questionCount: r.data.question_count, choiceCount: r.data.choice_count, sectionMax: Number(r.data.section_max_score), scoreMode: r.data.score_mode, cancelPolicy: r.data.cancel_policy, blankRule: r.data.blank_rule, items: r.data.items.map((i) => ({ question: i.question_index, correct: i.correct_choice, maxScore: Number(i.max_score), rule: i.rule })) }
  const right = key.items.map((i) => i.correct)
  const half = right.map((m, i) => (i < 20 ? m : 'blank'))
  const messy = right.map((m, i) => (i === 0 ? 'multiple' : i === 1 ? 'unclear' : m))
  const a = app.key.markSheet(key, right); const b = app.key.markSheet(key, half); const c = app.key.markSheet(key, messy)
  check(a.score === 20 && b.score === 10 && c.score === null && c.review.join() === '1,2' && c.provisional === 19, 'with the key the reader receives: all right = 20, half = 10; two marks or an unclear mark wait for the teacher (no score, nothing guessed)', `${a.score}/${b.score}/${c.score}`)
}

head('database: nobody else reads a key')
{
  const own = await Promise.all(TABLES.map((t) => t1.from(t).select('*', { count: 'exact', head: true })))
  check(own.every((r) => !r.error && r.count > 0), 'the owner reads keys, versions and items', own.map((r) => r.count).join('/'))
  for (const [who, c] of [['another teacher', t2], ['a student of the exam\'s own room', s1], ['a signed-out visitor', anon]]) {
    const got = await Promise.all(TABLES.map((t) => c.from(t).select('*')))
    check(got.every((r) => r.error || r.data.length === 0), `${who} reads no key, no version and no item`, got.map((r) => r.error?.code ?? r.data.length).join('/'))
  }
  const byId = await s1.from('exam_answer_key_items').select('*').eq('version_id', V1)
  const viaExam = await s1.from('exam_sessions').select('id, exam_answer_keys(draft)').eq('id', E1)
  check((byId.error || byId.data.length === 0) && (viaExam.error || viaExam.data.length === 0), 'a student who knows the version id, or asks through the exam, still gets nothing')
  await refused('a student publishing', publishK(s1, E1, 'A', { ack: true }), 'ไม่พบรายการสอบ')
  await refused('another teacher publishing', publishK(t2, E1, 'A', { ack: true }), 'ไม่พบรายการสอบ')
  const fns = ['save_exam_answer_key_draft(uuid,text,jsonb,timestamptz)', 'publish_exam_answer_key(uuid,text,text,boolean,text)', 'set_exam_answer_key_active_version(uuid,uuid)', 'resolve_exam_sheet_answer_key(text,text)']
  check(sql(`select bool_or(has_function_privilege('anon', ('public.' || f)::regprocedure, 'execute'))::text from unnest(array[${fns.map((x) => `'${x}'`).join(',')}]) f`) === 'false'
    && sql(`select has_function_privilege('authenticated', 'public.exam_answer_key_clean_draft(jsonb,integer,integer)'::regprocedure, 'execute')::text`) === 'false', 'no key function can be called signed-out; the internal checker cannot be called by anyone signed in')
  check(sql(`select count(*) from pg_policies where schemaname = 'public' and tablename = any (array['exam_answer_keys','exam_answer_key_versions','exam_answer_key_items']) and cmd <> 'SELECT'`) === '0'
    && sql(`select bool_and(relrowsecurity)::text from pg_class where oid = any (array['public.exam_answer_keys'::regclass, 'public.exam_answer_key_versions'::regclass, 'public.exam_answer_key_items'::regclass])`) === 'true', 'row level security is on for the three tables, with read-only policies')
  const arch = await t1.rpc('set_exam_session_status', { p_exam_id: E3, p_status: 'archived' })
  await refused('editing the key of an archived exam', saveK(t1, E3, '', draftOf(cyc(30))), 'เก็บถาวร')
  check(!arch.error && (await t1.from('exam_answer_key_versions').select('id').eq('exam_id', E3)).data.length === 1, 'the key of an archived exam stays readable by its owner')
  check(sideEffects() === before, 'no gradebook score, assignment score or notification was written by any of this', `${before} → ${sideEffects()}`)
}

// ── browser ──────────────────────────────────────────────────────────
const vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { env: { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }, stdio: 'ignore', detached: true })
const errors = []
let offline = false
// the deliberate "another window saved first" refusal is answered with HTTP 500 (SQLSTATE P0002)
let conflictExpected = false
const watch = (page, label) => {
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message.slice(0, 160)}`))
  const stackGap = /realtime\/v1\/websocket|google-oauth-status|Failed to load resource: net::ERR_FAILED/
  page.on('console', (m) => { if (m.type() === 'error' && !offline && !stackGap.test(m.text()) && !(conflictExpected && /status of 500/.test(m.text()))) errors.push(`${label}: ${m.text().slice(0, 160)}`) })
  page.on('dialog', (d) => { void d.accept().catch(() => undefined) })
  return page
}
const loginAt = async (page, path, who) => {
  await page.goto(`${WEB}${path}`)
  await page.locator('input[type="email"]').fill(email(who))
  await page.locator('input[type="password"]').fill(password)
  await page.locator('form button[type="submit"]').click()
}
const tid = (page, t) => page.getByTestId(t)
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
const row = (page, q) => page.locator(`[data-testid="key-row"][data-q="${q}"]`)
// Playwright's keyboard has no Thai layout: send the keydown a Thai keyboard would send
const thaiKey = (page, k) => page.evaluate((key) => { document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) }, k)
const answers = (page) => page.locator('[data-testid="key-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-answer')).join(''))
const saved = (page) => page.locator('[data-testid="key-save-state"][data-save-state="saved"]').waitFor({ timeout: 15000 })
const dbDraft = (exam, set) => sql(`select coalesce((select string_agg(x, '' order by ord) from jsonb_array_elements_text(draft -> 'answers') with ordinality t(x, ord)), '') from public.exam_answer_keys where exam_id = :'e' and set_label = :'s'`, { e: exam, s: set })
const dbVersions = (exam, set) => sql(`select coalesce(string_agg(version::text, ',' order by version), '') from public.exam_answer_key_versions where exam_id = :'e' and set_label = :'s'`, { e: exam, s: set })
const inForce = (exam, set) => sql(`select coalesce((select v.version::text from public.exam_answer_keys k join public.exam_answer_key_versions v on v.id = k.active_version_id where k.exam_id = :'e' and k.set_label = :'s'), 'none')`, { e: exam, s: set })
const paste = async (page, text) => {
  await tid(page, 'key-open-paste').click()
  await tid(page, 'key-paste').waitFor({ timeout: 10000 })
  await tid(page, 'key-paste-text').fill(text)
}
let browser
try {
  for (let i = 0; i < 90; i++) { if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break; await sleep(1000) }
  browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })

  head('browser: desktop — choosing an exam')
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  const page = watch(await ctx.newPage(), 'desktop')
  await loginAt(page, '/login', 't1')
  await page.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
  await page.goto(`${WEB}/teacher/exams`)
  await tid(page, 'exam-studio-nav').waitFor({ timeout: 20000 })
  {
    const nav = await page.locator('[data-testid="exam-studio-nav"] a').allInnerTexts()
    check(!nav.find((t) => t.includes('กำหนดเฉลย')).includes('เร็ว ๆ นี้') && nav.find((t) => t.includes('วิเคราะห์ผลสอบ')).includes('เร็ว ๆ นี้'), 'กำหนดเฉลย is open in the Studio menu; วิเคราะห์ผลสอบ is still marked as coming later (จัดการคะแนน opened in Phase 11.8) (ตรวจทานผล opened in Phase 11.6)')
  }
  await page.locator('[data-testid="exam-studio-nav"] a', { hasText: 'กำหนดเฉลย' }).click()
  await tid(page, 'key-exam-picker').waitFor({ timeout: 20000 })
  {
    const options = await tid(page, 'key-exam-option').allInnerTexts()
    check(options.length >= 6 && !options.join().includes('ข้อเขียนล้วน') && !options.join().includes('5 ตัวเลือก (ทดสอบ)'), 'the picker lists exams with an objective part; the written-only exam and the archived exam are not offered', String(options.length))
    const e1 = options.find((o) => o.includes('(ทดสอบเฉลย)'))
    const ui = options.find((o) => o.includes('แบบทดสอบหน้าจอ 10 ข้อ\n') || o.startsWith('แบบทดสอบหน้าจอ 10 ข้อ'))
    check(e1.includes('ชุด A: เผยแพร่แล้ว เวอร์ชัน 1') && e1.includes('ชุด B: เผยแพร่แล้ว เวอร์ชัน 1') && ui.includes('ยังไม่มีเฉลย'), 'each exam shows the state of its key per paper set', e1)
    await page.screenshot({ path: `${SHOTS}/d-01-picker.png`, fullPage: true })
  }

  head('browser: typing a key')
  await tid(page, 'key-exam-option').filter({ hasText: /^แบบทดสอบหน้าจอ 10 ข้อ(?! ชุดสำรอง)/ }).first().click()
  await tid(page, 'key-editor').waitFor({ timeout: 20000 })
  check((await tid(page, 'key-row').count()) === 10 && (await row(page, 1).getByTestId('key-choice').count()) === 4 && (await tid(page, 'key-progress').innerText()).includes('กำหนดแล้ว 0 จาก 10 ข้อ') && (await page.locator('textarea, [contenteditable]').count()) === 0,
    'the editor shows ten rows of ก ข ค ง buttons and nowhere to type a question')
  check((await tid(page, 'key-save-state').innerText()) === 'ยังไม่มีการแก้ไข' && dbDraft(UI1, '') === '', 'opening the editor saves nothing')
  await row(page, 1).locator('[data-choice="1"]').click()
  await row(page, 2).locator('[data-choice="2"]').click()
  await row(page, 3).locator('[data-choice="3"]').click()
  check((await answers(page)).startsWith('123') && (await row(page, 1).getByTestId('key-status').innerText()) === 'กำหนดแล้ว' && (await row(page, 4).getByTestId('key-status').innerText()) === 'ยังไม่กำหนด' && (await tid(page, 'key-progress').innerText()).includes('กำหนดแล้ว 3 จาก 10 ข้อ'),
    'clicking a choice sets the answer; status and the count follow')
  await row(page, 4).focus()
  await thaiKey(page, 'ง')
  await page.keyboard.press('a')
  await page.keyboard.press('2')
  check((await answers(page)).startsWith('123412') && (await page.evaluate(() => document.activeElement?.getAttribute('data-q'))) === '7', 'keyboard: ง, a and 2 set three answers in a row and move to the next question each time')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Backspace')
  check((await answers(page)).startsWith('123410') && (await page.evaluate(() => document.activeElement?.getAttribute('data-q'))) === '6', 'keyboard: ↑ goes back and Backspace clears that answer')
  await thaiKey(page, 'จ')
  check((await answers(page)).startsWith('123410'), 'keyboard: a letter the exam does not have (จ on four choices) is ignored')
  await thaiKey(page, 'ข')
  await saved(page)
  check(dbDraft(UI1, '') === '1234120000' && (await tid(page, 'key-save-state').innerText()) === 'บันทึกแล้ว', 'the draft is saved by itself a moment after the last change', dbDraft(UI1, ''))
  await page.reload()
  await tid(page, 'key-editor').waitFor({ timeout: 20000 })
  check((await answers(page)) === '1234120000', 'after a refresh the answers are still there')
  await page.screenshot({ path: `${SHOTS}/d-02-editor-typing.png`, fullPage: true })

  head('browser: pasting many answers')
  await paste(page, 'ก ข ฮ ง')
  check((await tid(page, 'key-paste-error').first().innerText()).includes('"ฮ"') && (await tid(page, 'key-paste-apply').isDisabled()), 'paste: a character that is not a choice is named and the import is blocked')
  await tid(page, 'key-paste-text').fill('ก ข จ ง')
  check((await tid(page, 'key-paste-error').first().innerText()).includes('นอกตัวเลือก') && (await tid(page, 'key-paste-apply').isDisabled()), 'paste: a choice the exam does not have is refused')
  await tid(page, 'key-paste-text').fill('ก ข ค ง ก ข ค ง ก ข ค')
  check((await tid(page, 'key-paste-error').first().innerText()).includes('วางมา 11 ข้อ') && (await tid(page, 'key-paste-apply').isDisabled()), 'paste: more answers than questions is refused')
  await tid(page, 'key-paste-text').fill('1.ก 2.ข 2.ค')
  check((await tid(page, 'key-paste-error').first().innerText()).includes('เลขข้อซ้ำ'), 'paste: a repeated question number is refused')
  await tid(page, 'key-paste-text').fill('ง ง ง')
  check((await tid(page, 'key-paste-warning').first().innerText()).includes('วางมา 3 ข้อ จาก 10 ข้อ') && (await tid(page, 'key-paste-apply').isEnabled()), 'paste: fewer answers than questions is allowed with a warning that says which questions are set')
  await tid(page, 'key-paste-text').fill('ง ค ข ก ง ค ข ก ง ค')
  await tid(page, 'key-paste-preview').waitFor()
  check((await tid(page, 'key-paste-preview').innerText()).includes('อ่านได้ 10 ข้อ') && (await answers(page)) === '1234120000', 'paste: the preview shows ten answers and nothing is changed until it is confirmed')
  await page.screenshot({ path: `${SHOTS}/d-03-paste-preview.png` })
  await tid(page, 'key-paste-apply').click()
  check((await answers(page)) === '4321432143' && (await tid(page, 'key-progress').innerText()).includes('กำหนดแล้ว 10 จาก 10 ข้อ'), 'paste: confirmed → all ten answers are set')
  await tid(page, 'key-undo').click()
  check((await answers(page)) === '1234120000', 'the paste can be undone')
  await paste(page, 'A B C D A B C D A B')
  await tid(page, 'key-paste-apply').click()
  await paste(page, '7.ง 8) ง')
  check((await tid(page, 'key-paste-preview').innerText()).includes('ระบุเลขข้อ'), 'paste: numbered answers are recognised')
  await tid(page, 'key-paste-apply').click()
  check((await answers(page)) === '1234124412', 'Latin letters and numbered answers land on the right questions')
  await paste(page, 'ก ก')
  await tid(page, 'key-paste-start').fill('9')
  await tid(page, 'key-paste-apply').click()
  check((await answers(page)) === '1234124411', 'a paste can start at a later question')

  head('browser: search, filter, marks, cancelled questions')
  await row(page, 5).locator('[data-choice="1"]').click()
  await page.getByRole('radio', { name: /ยังไม่กำหนดเฉลย/ }).click()
  check((await tid(page, 'key-row').count()) === 1 && (await tid(page, 'key-row').first().getAttribute('data-q')) === '5', 'the filter lists only the question without an answer')
  await row(page, 5).locator('[data-choice="3"]').click()
  await page.getByRole('radio', { name: /^ทุกข้อ/ }).click()
  await tid(page, 'key-search').fill('7')
  check((await tid(page, 'key-row').count()) === 1 && (await tid(page, 'key-row').first().getAttribute('data-q')) === '7', 'searching a question number shows that question')
  await tid(page, 'key-search').fill('3-5')
  check((await tid(page, 'key-row').count()) === 3, 'searching a range shows that range')
  await tid(page, 'key-search').fill('')
  check((await row(page, 1).getByTestId('key-score-equal').innerText()) === '0.5', 'equal marks: 5 marks over 10 questions shows 0.5 on every row')
  await tid(page, 'key-mode-custom').check()
  check((await row(page, 1).getByTestId('key-score').inputValue()) === '0.5' && (await tid(page, 'key-score-total').innerText()).includes('รวม 5 จาก 5'), 'marks per question start from the equal marks')
  await row(page, 1).getByTestId('key-score').fill('1')
  check((await tid(page, 'key-problems').innerText()).includes('คะแนนรายข้อรวมได้ 5.5 แต่คะแนนเต็มส่วนปรนัยคือ 5'), 'marks that no longer add up are reported at once')
  await row(page, 2).getByTestId('key-score').fill('0')
  check((await tid(page, 'key-ready').count()) === 1, 'marks that add up again clear the problem')
  await row(page, 3).getByTestId('key-cancel').click()
  check((await row(page, 3).getByTestId('key-status').innerText()) === 'ยกเลิก' && (await tid(page, 'key-problems').innerText()).includes('เลือกนโยบาย')
    && !(await tid(page, 'key-policy-full_marks').isChecked()) && !(await tid(page, 'key-policy-drop').isChecked()), 'cancelling a question asks for a policy and selects neither for the teacher')
  await page.screenshot({ path: `${SHOTS}/d-04-cancel-policy.png`, fullPage: true })

  head('browser: check and publish')
  await tid(page, 'key-open-publish').click()
  await tid(page, 'key-publish').waitFor({ timeout: 15000 })
  check((await tid(page, 'key-validation').locator('[data-check="cancel"]').getAttribute('data-level')) === 'bad' && (await tid(page, 'key-publish-confirm').isDisabled()), 'the summary shows the missing policy as failed and publishing is blocked')
  await page.keyboard.press('Escape')
  await tid(page, 'key-policy-drop').check()
  await tid(page, 'key-open-publish').click()
  await tid(page, 'key-publish').waitFor({ timeout: 15000 })
  {
    const levels = await tid(page, 'key-validation').locator('li').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-check')}:${e.getAttribute('data-level')}`).join(' '))
    check(['answers:ok', 'count:ok', 'scores:ok', 'cancel:ok'].every((x) => levels.includes(x)) && !levels.includes(':bad'), 'the summary passes: answers complete, count matches the exam, marks add up, cancelled question has a policy', levels)
    check((await tid(page, 'key-publish-confirm').isDisabled()), 'publishing still waits for the teacher to confirm the cancellation policy')
    await page.screenshot({ path: `${SHOTS}/d-05-publish-summary.png` })
    await tid(page, 'key-confirm-policy').check()
    await tid(page, 'key-note').fill('เฉลยฉบับแรกจากหน้าจอ')
    await tid(page, 'key-publish-confirm').click()
    await tid(page, 'key-publish').waitFor({ state: 'detached', timeout: 20000 })
    check(dbVersions(UI1, '') === '1' && inForce(UI1, '') === '1' && (await tid(page, 'key-status-card').innerText()).includes('เวอร์ชัน 1'), 'published → version 1, in force, shown on the page')
    check(sql(`select cancel_policy || '/' || cancelled_count || '/' || score_mode || '/' || note from public.exam_answer_key_versions where exam_id = :'e'`, { e: UI1 }) === 'drop/1/custom/เฉลยฉบับแรกจากหน้าจอ', 'the version carries the policy the teacher confirmed, the marks mode and the note')
  }
  await tid(page, 'key-open-publish').click()
  await tid(page, 'key-publish').waitFor({ timeout: 15000 })
  check((await tid(page, 'key-no-change').count()) === 1 && (await tid(page, 'key-publish-confirm').isDisabled()), 'with nothing changed there is nothing to publish')
  await page.keyboard.press('Escape')
  await row(page, 1).locator('[data-choice="2"]').click()
  await tid(page, 'key-open-publish').click()
  await tid(page, 'key-publish').waitFor({ timeout: 15000 })
  {
    const changes = await tid(page, 'key-changes').innerText()
    check(changes.includes('ข้อ 1: เฉลย ก → ข') && (await tid(page, 'key-changes').locator('li').count()) === 1, 'changing a published key: the dialog lists exactly what changes', changes)
    const noteText = await tid(page, 'key-regrade-note').innerText()
    check(noteText.includes('ยังไม่มีผลตรวจ') && noteText.includes('ไม่เปลี่ยนคะแนนที่ครูยืนยันหรือเผยแพร่แล้วโดยอัตโนมัติ'), 'the impact note says plainly that no result exists yet and that confirmed or published scores are never changed automatically')
    await tid(page, 'key-confirm-policy').check()
    check((await tid(page, 'key-publish-confirm').isDisabled()), 'the new version waits for the teacher to acknowledge the change')
    await page.screenshot({ path: `${SHOTS}/d-06-change-impact.png` })
    await tid(page, 'key-confirm-changes').check()
    await tid(page, 'key-publish-confirm').click()
    await tid(page, 'key-publish').waitFor({ state: 'detached', timeout: 20000 })
    check(dbVersions(UI1, '') === '1,2' && inForce(UI1, '') === '2', 'acknowledged → version 2 is in force; version 1 is kept')
  }

  head('browser: history')
  await tid(page, 'key-open-history').click()
  await tid(page, 'key-history').waitFor({ timeout: 10000 })
  {
    const cards = await tid(page, 'key-version').allInnerTexts()
    check(cards.length === 2 && cards[0].includes('เวอร์ชัน 2') && cards[0].includes('ใช้ตรวจอยู่') && cards[1].includes('เวอร์ชัน 1') && cards[1].includes('เฉลยฉบับแรกจากหน้าจอ') && !cards[1].includes('ใช้ตรวจอยู่'), 'history lists both versions, newest first, and marks the one in force')
    await page.locator('[data-testid="key-version"][data-version="1"]').getByTestId('key-version-view').click()
    await tid(page, 'key-version-grid').waitFor({ timeout: 10000 })
    const grid = await tid(page, 'key-version-grid').locator('li').allInnerTexts()
    check(grid.length === 10 && grid[0].replace(/\s+/g, '') === '1ก' && grid[2].includes('ยกเลิก'), 'an old version can be opened: question 1 was ก, question 3 cancelled', grid.slice(0, 3).join('|'))
    await page.screenshot({ path: `${SHOTS}/d-07-history.png` })
    await page.locator('[data-testid="key-version"][data-version="1"]').getByTestId('key-version-activate').click()
    await page.getByRole('button', { name: 'ใช้เวอร์ชันนี้', exact: true }).click()
    await page.locator('[data-testid="key-version"][data-version="1"]').getByText('ใช้ตรวจอยู่').waitFor({ timeout: 10000 })
    check(inForce(UI1, '') === '1' && dbVersions(UI1, '') === '1,2', 'the teacher puts version 1 back in force; nothing is deleted')
    await page.locator('[data-testid="key-version"][data-version="2"]').getByTestId('key-version-activate').click()
    await page.getByRole('button', { name: 'ใช้เวอร์ชันนี้', exact: true }).click()
    await page.locator('[data-testid="key-version"][data-version="2"]').getByText('ใช้ตรวจอยู่').waitFor({ timeout: 10000 })
    await page.locator('[data-testid="key-version"][data-version="1"]').getByTestId('key-version-restore').click()
    await page.getByRole('button', { name: 'นำมาเป็นฉบับร่าง', exact: true }).click()
    await tid(page, 'key-history').waitFor({ state: 'detached', timeout: 10000 })
    check((await answers(page)).startsWith('12') && (await row(page, 1).getAttribute('data-answer')) === '1' && inForce(UI1, '') === '2', 'an old version is brought back as a draft to edit; the version in force is untouched')
    await tid(page, 'key-undo').click()
    check((await row(page, 1).getAttribute('data-answer')) === '2', 'bringing a version back can be undone')
    await saved(page)
  }

  head('browser: lost connection, and two windows')
  await ctx.setOffline(true); offline = true
  await row(page, 10).locator('[data-choice="4"]').click()
  await page.locator('[data-testid="key-save-state"][data-save-state="error"]').waitFor({ timeout: 20000 })
  check(await page.evaluate((k) => (localStorage.getItem(k) ?? '').includes('answers'), `classn-key-draft:${UI1}:-`), 'offline: the save fails visibly and the edit is kept in this browser')
  await ctx.setOffline(false); offline = false
  await page.reload()
  await tid(page, 'key-editor').waitFor({ timeout: 20000 })
  check((await tid(page, 'key-restored').count()) === 1 && (await row(page, 10).getAttribute('data-answer')) === '4', 'back online after a refresh: the unsaved edit is restored')
  await saved(page)
  check(dbDraft(UI1, '').endsWith('4') && (await page.evaluate((k) => localStorage.getItem(k), `classn-key-draft:${UI1}:-`)) === null, 'and it is then saved to the server; the browser copy is removed')
  {
    const other = await saveK(t1, UI1, '', draftOf([3, 3, 3, 3, 3, 3, 3, 3, 3, 3]))
    check(!other.error, 'another window saves a different draft', other.error?.message)
    conflictExpected = true
    await row(page, 9).locator('[data-choice="2"]').click()
    await tid(page, 'key-conflict').waitFor({ timeout: 20000 })
    conflictExpected = false
    check(dbDraft(UI1, '') === '3333333333', 'this window is told about it and does not overwrite the newer draft')
    await tid(page, 'key-reload').click()
    await page.locator('[data-testid="key-row"][data-q="1"][data-answer="3"]').waitFor({ timeout: 20000 })
    check((await answers(page)) === '3333333333' && (await tid(page, 'key-conflict').count()) === 0, 'loading the latest draft shows the other window\'s answers')
  }

  head('browser: paper sets A and B')
  {
    const tv = await mkTemplate('แม่แบบหน้าจอ 40 ข้อ', spec(40, 4, 'thai', ['A', 'B']))
    await issue({ exam: UI2, version: tv, rooms: [f.roomA, f.roomB], set: 'rotate' })
  }
  await page.goto(`${WEB}/teacher/exams/key?exam=${UI2}`)
  await tid(page, 'key-editor').waitFor({ timeout: 20000 })
  check((await tid(page, 'key-set-A').getAttribute('aria-current')) === 'page' && (await tid(page, 'key-set-A').innerText()).includes('ยังไม่มีเฉลย') && (await tid(page, 'key-set-B').innerText()).includes('ยังไม่มีเฉลย') && (await tid(page, 'key-row').count()) === 40, 'an exam with two sets opens on set A with 40 rows; both sets start without a key')
  await paste(page, 'กขคง'.repeat(10))
  await tid(page, 'key-paste-apply').click()
  await tid(page, 'key-open-publish').click()
  await tid(page, 'key-publish').waitFor({ timeout: 15000 })
  {
    const sheetsRow = await tid(page, 'key-validation').locator('[data-check="sheets"]').innerText()
    const setRow = await tid(page, 'key-validation').locator('[data-check="set"]').innerText()
    check(sheetsRow.includes('ตรงกับเฉลยนี้') && sheetsRow.includes('40 ข้อ 4 ตัวเลือก') && sheetsRow.includes('ชุด A') && setRow.includes('เฉพาะกระดาษชุด A'), 'the summary checks the key against the answer sheets already issued for set A', `${sheetsRow} | ${setRow}`)
    await tid(page, 'key-publish-confirm').click()
    await tid(page, 'key-publish').waitFor({ state: 'detached', timeout: 20000 })
  }
  await tid(page, 'key-set-B').click()
  await page.waitForURL(/set=B/, { timeout: 10000 })
  await page.locator('[data-testid="key-set-B"][aria-current="page"]').waitFor({ timeout: 10000 })
  await tid(page, 'key-row').first().waitFor({ timeout: 20000 })
  check((await answers(page)) === '0'.repeat(40) && (await tid(page, 'key-set-A').innerText()).includes('เวอร์ชัน 1'), 'set B is its own empty key; set A now shows version 1')
  await tid(page, 'key-open-copy').click()
  await tid(page, 'key-copy').waitFor({ timeout: 10000 })
  {
    const opts = await tid(page, 'key-copy-source').locator('option').allInnerTexts()
    check(opts.some((o) => o.includes('รายการสอบนี้ · ชุด A · เวอร์ชัน 1')) && opts.some((o) => o.includes('(ทดสอบเฉลย)')) && !opts.some((o) => o.includes('10 ข้อ')), 'copy offers keys of the same shape (set A of this exam, other 40-question exams) and not the 10-question ones', opts.join(' | '))
    await tid(page, 'key-copy-source').selectOption({ label: opts.find((o) => o.includes('รายการสอบนี้ · ชุด A')) })
    await page.screenshot({ path: `${SHOTS}/d-08-copy.png` })
    await tid(page, 'key-copy-apply').click()
    await tid(page, 'key-copy').waitFor({ state: 'detached', timeout: 10000 })
    check((await answers(page)) === '1234'.repeat(10), 'set A\'s key is copied into set B\'s draft')
  }
  await row(page, 1).locator('[data-choice="4"]').click()
  await row(page, 2).locator('[data-choice="3"]').click()
  await page.screenshot({ path: `${SHOTS}/d-09-editor-sets.png`, fullPage: true })
  await tid(page, 'key-open-publish').click()
  await tid(page, 'key-publish').waitFor({ timeout: 15000 })
  await tid(page, 'key-publish-confirm').click()
  await tid(page, 'key-publish').waitFor({ state: 'detached', timeout: 20000 })
  check(sql(`select string_agg(set_label || ':' || (select string_agg(coalesce(i.correct_choice, 0)::text, '' order by i.question_index) from public.exam_answer_key_items i where i.version_id = v.id), ' ' order by set_label) from public.exam_answer_key_versions v where exam_id = :'e'`, { e: UI2 }) === `A:${'1234'.repeat(10)} B:43${'1234'.repeat(10).slice(2)}`,
    'the two sets are published with different answers; set A was not changed by editing set B')
  {
    const codes = sql(`select string_agg(set_label || '=' || code, ',' order by set_label, code) from public.exam_sheets where exam_id = :'e' and status = 'active' and kind = 'personalized'`, { e: UI2 }).split(',').map((x) => x.split('='))
    const got = []
    for (const [label, code] of [codes.find((c) => c[0] === 'A'), codes.find((c) => c[0] === 'B')]) got.push(`${label}:${(await resolve(t1, code)).data.items.slice(0, 2).map((i) => i.correct_choice).join('')}`)
    check(got.join(' ') === 'A:12 B:43', 'the sheets issued earlier resolve to the key of their own set', got.join(' '))
  }
  await tid(page, 'key-change-exam').click()
  await tid(page, 'key-exam-picker').waitFor({ timeout: 20000 })
  check((await tid(page, 'key-exam-option').filter({ hasText: 'สอบกลางภาคหน้าจอ สองชุด' }).innerText()).includes('ชุด B: เผยแพร่แล้ว เวอร์ชัน 1'), 'back on the picker the exam shows both sets as published')

  head('browser: archived, wrong address, other accounts')
  await t1.rpc('set_exam_session_status', { p_exam_id: UI1, p_status: 'archived' })
  await page.goto(`${WEB}/teacher/exams/key?exam=${UI1}`)
  await tid(page, 'key-editor').waitFor({ timeout: 20000 })
  check((await tid(page, 'key-save').count()) === 0 && (await tid(page, 'key-open-publish').count()) === 0 && (await tid(page, 'key-open-paste').count()) === 0 && (await row(page, 1).locator('[data-choice="1"]').isDisabled()) && (await tid(page, 'key-open-history').count()) === 1,
    'the key of an archived exam opens read-only: no save, paste or publish, choices disabled, history still there')
  await t1.rpc('set_exam_session_status', { p_exam_id: UI1, p_status: 'draft' })
  await page.goto(`${WEB}/teacher/exams/key?exam=${EW}`)
  await tid(page, 'key-exam-picker').waitFor({ timeout: 20000 })
  check((await tid(page, 'key-exam-missing').count()) === 1, 'a written-only exam typed into the address is refused with an explanation')
  {
    const c2 = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const p2 = watch(await c2.newPage(), 't2')
    await loginAt(p2, '/login', 't2')
    await p2.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
    await p2.goto(`${WEB}/teacher/exams/key?exam=${UI2}&set=A`)
    await tid(p2, 'key-exam-picker').waitFor({ timeout: 20000 })
    const texts = (await tid(p2, 'key-exam-option').allInnerTexts()).join()
    check((await tid(p2, 'key-editor').count()) === 0 && (await tid(p2, 'key-exam-missing').count()) === 1 && !texts.includes('หน้าจอ') && !texts.includes('เผยแพร่แล้ว'), 'another teacher cannot open this exam\'s key and sees none of these exams or keys')
    await c2.close()
    const c3 = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })
    const p3 = watch(await c3.newPage(), 'student')
    await loginAt(p3, '/student/login', 's1')
    await p3.waitForURL(/student\//, { timeout: 30000 })
    await p3.goto(`${WEB}/teacher/exams/key?exam=${UI2}&set=A`)
    await p3.waitForTimeout(2500)
    check(!/\/teacher\/exams/.test(p3.url()) && (await tid(p3, 'key-editor').count()) === 0, 'a student who types the key address is sent away', p3.url())
    await c3.close()
  }

  head('browser: phone and six widths')
  const overflow = []
  for (const w of [360, 390, 768, 1024, 1440, 1920]) {
    const c = await browser.newContext({ viewport: { width: w, height: w < 800 ? 800 : 900 }, isMobile: w < 768, hasTouch: w < 768, deviceScaleFactor: w === 390 ? 2 : 1 })
    const p = watch(await c.newPage(), `w${w}`)
    await loginAt(p, '/login', 't1')
    await p.waitForURL(/teacher\/dashboard/, { timeout: 30000 })
    for (const [name, path, ready] of [['picker', '/teacher/exams/key', 'key-exam-option'], ['editor', `/teacher/exams/key?exam=${UI2}&set=B`, 'key-row'], ['editor-10', `/teacher/exams/key?exam=${UI3}`, 'key-row']]) {
      await p.goto(`${WEB}${path}`)
      await tid(p, ready).first().waitFor({ timeout: 20000 })
      await p.waitForTimeout(400)
      if (await sideways(p)) overflow.push(`${name}@${w}`)
      if (w === 390 && name !== 'editor-10') await p.screenshot({ path: `${SHOTS}/m-${name}-mobile.png`, fullPage: name === 'picker' })
    }
    if (w === 390 || w === 360) {
      // five choices and marks per question are the widest row there is
      await tid(p, 'key-mode-custom').check()
      await p.waitForTimeout(200)
      if (await sideways(p)) overflow.push(`custom-marks@${w}`)
    }
    if (w === 390) {
      await row(p, 1).locator('[data-choice="3"]').tap()
      check((await row(p, 1).getAttribute('data-answer')) === '3', 'on a phone: tapping a choice sets the answer')
      await tid(p, 'key-open-paste').tap()
      await tid(p, 'key-paste').waitFor({ timeout: 10000 })
      await tid(p, 'key-paste-text').fill('ก ข ค ง ก ข ค ง ก ข')
      await tid(p, 'key-paste-preview').waitFor()
      const box = await tid(p, 'key-paste').boundingBox()
      check(box.width <= 390 && !(await sideways(p)), 'on a phone: the paste dialog and its preview fit the screen')
      await p.screenshot({ path: `${SHOTS}/m-paste-mobile.png` })
      await tid(p, 'key-paste-apply').tap()
      await p.locator('[data-testid="key-save-state"][data-save-state="saved"]').waitFor({ timeout: 15000 })
      check(dbDraft(UI3, '') === '1234123412', 'on a phone: pasted answers are saved', dbDraft(UI3, ''))
      await tid(p, 'key-open-publish').tap()
      await tid(p, 'key-publish').waitFor({ timeout: 15000 })
      check(!(await sideways(p)) && (await tid(p, 'key-publish-confirm').isVisible()), 'on a phone: the publish summary fits the screen')
      await p.screenshot({ path: `${SHOTS}/m-publish-mobile.png` })
    }
    await c.close()
  }
  check(overflow.length === 0, 'no sideways overflow on the picker and the editor at 360, 390, 768, 1024, 1440, 1920 px', overflow.join(', '))
  check(errors.length === 0, 'no console or page errors', errors.slice(0, 4).join(' | '))
  check(sideEffects() === before, 'after everything in the browser: still no gradebook score, assignment score or notification written', `${before} → ${sideEffects()}`)
  check(sql(`select count(*) from public.exam_answer_keys where exam_id = :'e'`, { e: EX }) === '0', 'the other teacher\'s exam never got a key from any of this')
} finally {
  await browser?.close()
  try { process.kill(-vite.pid) } catch { /* already gone */ }
}
const failed = results.filter((x) => !x).length
console.log(`\n${failed ? 'EXAM KEYS: PROBLEMS' : 'EXAM KEYS PASSED'} — ${results.length - failed} of ${results.length} checks · screenshots: ${SHOTS}`)
process.exit(failed ? 1 : 0)
