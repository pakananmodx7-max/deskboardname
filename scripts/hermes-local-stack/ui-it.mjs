#!/usr/bin/env node
/**
 * The approval card in the real web app, end to end — DEV ONLY, synthetic data.
 *
 * Vercel Previews run in demo mode by design (ADR-0011: one Supabase
 * project, a Preview may never carry its key), and in demo mode the card is
 * not rendered. So the card is exercised here instead: the Class N web app
 * (Vite dev server, this repository) in Chromium, signed in as a synthetic
 * teacher of the LOCAL stack, with requests proposed by the real
 * hermes-agent the way the VPS bridge proposes them.
 *
 *   scripts/hermes-local-stack/up.sh hs256
 *   node scripts/hermes-local-stack/ui-it.mjs [screenshot.png]
 */
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOT = process.argv[2] ?? `${STATE}/approval-card.png`
const env = Object.fromEntries(
  readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]),
)
const API = env.STACK_API_URL
const WEB_PORT = 54996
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

// ── synthetic teacher, data, and a linked bridge ─────────────────────
const run = Date.now()
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const email = `ui.${run}@example.com`
const password = `local-${randomBytes(8).toString('hex')}`
const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
const teacher = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
const { data: signedIn } = await teacher.auth.signInWithPassword({ email, password })
const T = created.data.user.id
const id = () => crypto.randomUUID()
const f = { c: id(), sub: id(), as: id(), s1: id() }
sql(
  `insert into public.classrooms (id, teacher_id, name) values (:'c', :'t', 'UI: ห้องทดสอบ');
   insert into public.students (id, first_name, last_name) values (:'s1', 'UI', 'สมมติ');
   insert into public.classroom_students (classroom_id, student_id) values (:'c', :'s1');
   insert into public.subjects (id, teacher_id, name) values (:'sub', :'t', 'UI: วิชา');
   insert into public.subject_classrooms (subject_id, classroom_id) values (:'sub', :'c');
   insert into public.assignments (id, subject_id, classroom_id, title, max_score, created_by) values (:'as', :'sub', :'c', 'UI: งานทดสอบ', 10, :'t');
   insert into public.assignment_submissions (assignment_id, student_id, status, score) values (:'as', :'s1', 'submitted', 4)`,
  { ...f, t: T },
)
const row = () => sql(`select status || '|' || coalesce(score::text, '-') from public.assignment_submissions where assignment_id = :'as' and student_id = :'s1'`, f)
const post = async (body, headers = {}) => (await fetch(`${API}/functions/v1/hermes-agent`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: env.STACK_ANON_KEY, ...headers }, body: JSON.stringify(body) })).json()
const telegram = 8000000 + (run % 900000)
const code = (await teacher.rpc('agent_create_link_code', { p_telegram_user_id: telegram, p_label: 'UI IT' })).data[0].code
const { token } = await post({ action: 'redeem_link_code', code, telegramUserId: telegram })
const propose = (tool, args) => post({ action: 'call', tool, args }, { Authorization: `Bearer ${token}`, 'X-Telegram-User-Id': String(telegram) })

// ── the web app ──────────────────────────────────────────────────────
const vite = spawn('npx', ['vite', '--port', String(WEB_PORT), '--strictPort', '--host', '127.0.0.1'], {
  env: { ...process.env, VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY },
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
})
// kept so that a failure can say what the dev server was doing (a failed run once left no evidence at all)
const viteLog = []
let viteExit = null
vite.stdout.on('data', (d) => viteLog.push(d))
vite.stderr.on('data', (d) => viteLog.push(d))
vite.on('exit', (code) => (viteExit = code))
const stopVite = () => { try { process.kill(-vite.pid) } catch { /* already gone */ } }
let browser
let page
const pageErrors = []
try {
  let ready = false
  for (let i = 0; i < 120 && !ready && viteExit === null; i++) {
    ready = await fetch(`http://127.0.0.1:${WEB_PORT}/`).then((r) => r.ok, () => false)
    if (!ready) await new Promise((r) => setTimeout(r, 1000))
  }
  // say so plainly instead of going on to a page that cannot load
  if (!ready) throw new Error(viteExit !== null ? `the dev server exited with code ${viteExit} (is port ${WEB_PORT} in use?)` : `the dev server did not answer on port ${WEB_PORT} within 120 s`)
  browser = await chromium.launch()
  page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 900, height: 1100 } })
  page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 300)))
  // the session the app itself would have stored after signing in
  const storageKey = `sb-${new URL(API).hostname.split('.')[0]}-auth-token`
  await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [storageKey, JSON.stringify(signedIn.session)])
  const card = page.getByTestId('hermes-agent-requests')
  const open = async () => {
    await page.goto(`http://127.0.0.1:${WEB_PORT}/teacher/hermes`)
    await card.waitFor({ timeout: 30000 })
  }

  const r1 = await propose('mark_submission_status', { assignmentId: f.as, studentId: f.s1, status: 'late' })
  const r2 = await propose('set_assignment_scores_bulk', { updates: [{ assignmentId: f.as, studentId: f.s1, score: 9 }] })
  const r3 = await propose('set_assignment_scores_bulk', { updates: [{ assignmentId: f.as, studentId: f.s1, score: 3 }] })
  check(r1.status === 'pending_approval' && r2.status === 'pending_approval' && r3.status === 'pending_approval' && row() === 'submitted|4', 'three proposals are pending; nothing written yet')

  await open()
  const text = await card.innerText()
  check(/คำขอจาก Hermes ทาง Telegram \(3\)/.test(text), 'the card lists the 3 pending requests', text.slice(0, 120))
  check(text.includes('4') && text.includes('9'), 'the card shows the value before (4) and after (9)')
  check(!/_guard|_rev|[0-9a-f]{64}/.test(text), 'the guard, the revisions and hashes are not shown')
  await page.screenshot({ path: SHOT, fullPage: true })

  // the teacher grades by hand after the proposal → approving the score request must not overwrite it
  sql(`update public.assignment_submissions set score = 6 where assignment_id = :'as' and student_id = :'s1'`, f)
  await page.getByTestId('hermes-agent-request').nth(await indexOf(page, r2.requestId)).getByRole('button', { name: 'อนุมัติและบันทึก' }).click()
  await card.getByRole('status').waitFor()
  const notice = await card.getByRole('status').innerText()
  check(notice.includes('ข้อมูลเปลี่ยนไป') && row() === 'submitted|6', `approving after a manual edit shows the stale message and keeps the teacher's 6 (${row()})`, notice)

  await page.getByTestId('hermes-agent-request').nth(await indexOf(page, r3.requestId)).getByRole('button', { name: 'ปฏิเสธ' }).click()
  await card.getByText('ปฏิเสธแล้ว').waitFor()
  check(row() === 'submitted|6' && sql(`select status from public.agent_action_requests where id = :'r'`, { r: r3.requestId }) === 'rejected', 'rejecting writes nothing and closes the request')

  // r1 targets the same row, which the manual edit changed too → also stale, nothing written
  await page.getByTestId('hermes-agent-request').nth(await indexOf(page, r1.requestId)).getByRole('button', { name: 'อนุมัติและบันทึก' }).click()
  await card.getByText('ข้อมูลเปลี่ยนไป').waitFor()
  check(row() === 'submitted|6', `the status request on the same row is stale as well (${row()})`)

  const r4 = await propose('mark_submission_status', { assignmentId: f.as, studentId: f.s1, status: 'late' })
  await open()
  await page.getByTestId('hermes-agent-request').nth(await indexOf(page, r4.requestId)).getByRole('button', { name: 'อนุมัติและบันทึก' }).click()
  await card.getByText('บันทึกแล้ว').waitFor()
  check(row() === 'late|6', `approving a fresh proposal writes exactly it (${row()})`)
  await page.getByTestId('hermes-agent-request').first().waitFor({ state: 'detached' })
  check(true, 'the card is empty afterwards')
} catch (err) {
  check(false, 'the UI flow ran to the end', String(err?.stack ?? err).slice(0, 900))
  const failShot = SHOT.replace(/\.png$/, '-failure.png')
  await page?.screenshot({ path: failShot, fullPage: true }).then(() => console.log(`     screenshot at the failure: ${failShot}`), () => undefined)
  console.log(`     page: ${page?.url() ?? 'not opened'} · page errors: ${pageErrors.length ? pageErrors.join(' | ') : 'none'} · dev server: ${viteExit === null ? 'running' : `exited ${viteExit}`}`)
  console.log(`     [vite]\n${Buffer.concat(viteLog).toString('utf8').split('\n').slice(-15).join('\n')}`)
} finally {
  await browser?.close()
  stopVite()
}

// position of a request in the card (newest first, as the card orders them)
async function indexOf(page, requestId) {
  const ids = sql(`select string_agg(id::text, ',' order by created_at desc) from public.agent_action_requests where teacher_id = :'t' and status = 'pending'`, { t: T }).split(',')
  const i = ids.indexOf(requestId)
  if (i < 0) throw new Error(`request ${requestId} is not pending`)
  await page.getByTestId('hermes-agent-request').nth(i).waitFor()
  return i
}

const failed = results.filter((x) => !x).length
console.log(`\n${failed === 0 ? 'APPROVAL UI CHECK PASSED' : 'APPROVAL UI CHECK FAILED'} — ${results.length - failed} of ${results.length} checks · screenshot: ${SHOT}`)
process.exit(failed === 0 ? 0 : 1)
