#!/usr/bin/env node
/**
 * The floating Hermes assistant, end to end — DEV ONLY, synthetic data, no model.
 *
 *   Class N web app (Vite, this branch, in Chromium)
 *     → hermes-gateway (Deno)  → queue (Postgres, migrations 0038 + 0040)
 *     → hermes-worker (built, `api` adapter, bound to the teacher)
 *     → fake-hermes.mjs  (stands in for "Hermes + its model"; like the real
 *       runtime it calls hermes-agent with ITS OWN cna_ connection token)
 *     → hermes-agent (Deno): reads / proposals → approval in the chat panel
 *     → the database, under the teacher's own Row Level Security
 *
 * What a real model would understand or decide is NOT tested here.
 *
 *   scripts/hermes-local-stack/up.sh hs256
 *   (cd hermes-worker && npm run build)
 *   node scripts/hermes-local-stack/assistant-it.mjs [screenshot-dir]
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium, devices } = createRequire(import.meta.url)('playwright')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const SHOTS = process.argv[2] ?? `${STATE}/shots`
mkdirSync(SHOTS, { recursive: true })
const env = Object.fromEntries(
  readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]),
)
const API = env.STACK_API_URL
const WEB = 'http://127.0.0.1:54996'
const FAKE_PORT = 54997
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
const children = []
const start = (cmd, args, extraEnv, log) => {
  const child = spawn(cmd, args, { env: { ...process.env, ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  const chunks = []
  child.stdout.on('data', (d) => chunks.push(d))
  child.stderr.on('data', (d) => chunks.push(d))
  children.push({ child, log, chunks })
  return child
}
const stop = (child) => {
  try {
    process.kill(-child.pid)
  } catch {
    /* already gone */
  }
}

// ── fixtures ─────────────────────────────────────────────────────────
const run = Date.now()
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
async function account(name) {
  const email = `assist.${name}.${run}@example.com`
  const password = `local-${randomBytes(8).toString('hex')}`
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  const client = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
  const { data } = await client.auth.signInWithPassword({ email, password })
  return { id: created.data.user.id, email, client, session: data.session }
}
const A = await account('a') // the owner: has the runtime's connection and the worker
const B = await account('b') // another teacher: no connection, no worker
const id = () => crypto.randomUUID()
const f = { c: id(), s1: id(), task: id(), cb: id() }
sql(
  `update public.hermes_settings set enabled = true, web_jobs_enabled = true;
   insert into public.classrooms (id, teacher_id, name) values (:'c', :'a', 'ASSIST: ห้อง ม.5/1'), (:'cb', :'b', 'ASSIST: ห้องของครู B');
   insert into public.students (id, first_name, last_name) values (:'s1', 'ASSIST', 'สมมติ');
   insert into public.classroom_students (classroom_id, student_id) values (:'c', :'s1');
   insert into public.workspace_tasks (id, owner_id, title, status) values (:'task', :'a', 'ASSIST: เตรียมสอบ', 'todo')`,
  { ...f, a: A.id, b: B.id },
)
const gateway = async (body, headers = {}) => {
  const res = await fetch(`${API}/functions/v1/hermes-gateway`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: env.STACK_ANON_KEY, ...headers }, body: JSON.stringify(body) })
  return { status: res.status, json: await res.json().catch(() => null) }
}
const agent = async (body, headers = {}) => {
  const res = await fetch(`${API}/functions/v1/hermes-agent`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: env.STACK_ANON_KEY, ...headers }, body: JSON.stringify(body) })
  return { status: res.status, json: await res.json().catch(() => null) }
}
const bearer = (who) => ({ Authorization: `Bearer ${who.session.access_token}` })

// the runtime's own link to Class N — exactly how the VPS bridge is linked (a cna_ token of teacher A)
const telegram = 6000000 + (run % 900000)
const code = (await A.client.rpc('agent_create_link_code', { p_telegram_user_id: telegram, p_label: 'ASSIST runtime' })).data[0].code
const { token } = (await agent({ action: 'redeem_link_code', code, telegramUserId: telegram })).json
const cna = { Authorization: `Bearer ${token}`, 'X-Telegram-User-Id': String(telegram) }
writeFileSync(`${STATE}/fake-hermes.json`, JSON.stringify({ agentUrl: `${API}/functions/v1/hermes-agent`, apikey: env.STACK_ANON_KEY, token, telegramId: telegram }), { mode: 0o600 })
rmSync(`${STATE}/fake-hermes-log.jsonl`, { force: true })
const runtimeLog = () => (existsSync(`${STATE}/fake-hermes-log.jsonl`) ? readFileSync(`${STATE}/fake-hermes-log.jsonl`, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])

// the worker: its token never reaches the database — only the hash, registered for teacher A
const workerToken = randomBytes(32).toString('hex')
sql(`select public.hermes_register_worker_for('ASSIST worker', :'h', :'a'::uuid)`, { h: createHash('sha256').update(workerToken).digest('hex'), a: A.id })
const runtimeKey = randomBytes(32).toString('hex')
const workerEnv = {
  HERMES_API_LOCAL_KEY: runtimeKey,
  HERMES_GATEWAY_URL: `${API}/functions/v1/hermes-gateway`,
  HERMES_GATEWAY_PUBLIC_KEY: env.STACK_ANON_KEY,
  HERMES_WORKER_TOKEN: workerToken,
  HERMES_ADAPTER: 'api',
  HERMES_API_BASE_URL: `http://127.0.0.1:${FAKE_PORT}/v1`,
  HERMES_WORKER_STATE_DIR: `${STATE}/worker`,
}
start('node', ['scripts/hermes-local-stack/fake-hermes.mjs'], { FAKE_HERMES_PORT: String(FAKE_PORT), HERMES_STACK_STATE: STATE, FAKE_HERMES_KEY: runtimeKey }, 'fake-hermes')
let worker = start('node', ['hermes-worker/dist/index.js', 'run'], workerEnv, 'worker')
start('npx', ['vite', '--port', '54996', '--strictPort', '--host', '127.0.0.1'], { VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY }, 'vite')

const storageKey = `sb-${new URL(API).hostname.split('.')[0]}-auth-token`
const signedIn = async (browser, who, options = {}) => {
  const context = await browser.newContext(options)
  await context.addInitScript(([k, v]) => localStorage.setItem(k, v), [storageKey, JSON.stringify(who.session)])
  return context
}
const tomorrow = new Date(Date.now() + 7 * 3600_000 + 86400_000).toISOString().slice(0, 10)
const jobCount = () => Number(sql(`select count(*) from public.hermes_jobs where user_id = :'a'`, { a: A.id }))
const doneTasks = () => Number(sql(`select count(*) from public.workspace_tasks where owner_id = :'a' and status = 'done'`, { a: A.id }))
const taskRow = (title) => sql(`select coalesce(string_agg(status || '|' || coalesce(due_date::text, '-'), ','), 'none') from public.workspace_tasks where owner_id = :'a' and title = :'t'`, { a: A.id, t: title })

let browser
try {
  for (let i = 0; i < 90; i++) {
    if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break
    await sleep(1000)
  }
  for (let i = 0; i < 30; i++) {
    if (sql(`select count(*) from public.hermes_workers where last_heartbeat_at is not null and user_id = :'a'`, { a: A.id }) === '1') break
    await sleep(500)
  }
  browser = await chromium.launch()

  // ════════════════ desktop, teacher A ════════════════
  const desktop = await signedIn(browser, A, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 })
  const page = await desktop.newPage()
  const fab = page.getByTestId('hermes-fab')
  const panel = page.getByTestId('hermes-panel')
  const thinking = page.getByTestId('hermes-thinking')
  const openPanel = async () => {
    if (!(await panel.isVisible())) await fab.click()
    await panel.waitFor()
  }
  const ask = async (text, { wait = true } = {}) => {
    await openPanel()
    await page.getByTestId('hermes-input').fill(text)
    await page.getByTestId('hermes-send').click()
    if (!wait) return ''
    await thinking.waitFor({ timeout: 15000 }).catch(() => undefined)
    await thinking.waitFor({ state: 'detached', timeout: 90000 })
    return await panel.locator('[data-testid="hermes-message-assistant"], [data-testid="hermes-message-error"]').last().innerText().catch(() => '')
  }
  const lastCard = () => panel.getByTestId('hermes-request').last()
  const cardStatus = async () => (await lastCard().getByTestId('hermes-request-status').innerText()).trim()

  head('the button is on every teacher page')
  const pages = ['/teacher/dashboard', `/teacher/classrooms/${f.c}`, '/teacher/subjects', '/teacher/students', '/teacher/reports', '/teacher/workspace', '/teacher/workspace?tab=calendar', '/teacher/workspace?tab=kanban', '/teacher/documents', '/teacher/hermes', '/teacher/settings']
  const missing = []
  for (const path of pages) {
    await page.goto(`${WEB}${path}`)
    if (!(await fab.waitFor({ timeout: 20000 }).then(() => true, () => false))) missing.push(path)
  }
  check(missing.length === 0, `the floating button is shown on all ${pages.length} teacher pages checked`, missing.join(', '))
  await page.goto(`${WEB}/teacher/dashboard`)
  await fab.waitFor()
  await page.screenshot({ path: `${SHOTS}/desktop-button.png` })

  head('the assistant is called เมนเนม in the interface')
  await openPanel()
  const header = await panel.innerText()
  const placeholder = await page.getByTestId('hermes-input').getAttribute('placeholder')
  const fabLabel = await fab.getAttribute('aria-label')
  check(header.includes('เมนเนม') && header.includes('ผมเมนเนม') && placeholder === 'พิมพ์ข้อความถึงเมนเนม…' && fabLabel.includes('เมนเนม'), 'header, welcome, placeholder and the button all say เมนเนม', `${placeholder} / ${fabLabel}`)
  check(!/Hermes/i.test(header) && !/Hermes/i.test(placeholder), 'nothing a teacher reads in the panel still says Hermes', header.slice(0, 120))

  head('conversation through gateway → queue → worker → runtime → Class N tools')
  check((await page.getByTestId('hermes-suggestions').innerText()).includes('ฉันมีห้องเรียนกี่ห้อง'), 'an empty conversation offers suggestions')
  await page.getByTestId('hermes-suggestions').getByText('ฉันมีห้องเรียนกี่ห้อง').click()
  await thinking.waitFor({ timeout: 15000 })
  check(await page.getByTestId('hermes-fab-ring').isVisible(), 'while Hermes works the button shows its ring and the panel says so')
  await thinking.waitFor({ state: 'detached', timeout: 90000 })
  let reply = await panel.getByTestId('hermes-message-assistant').last().innerText()
  check(reply.includes('1 ห้อง') && reply.includes('ASSIST: ห้อง ม.5/1') && !reply.includes('ครู B'), 'the answer comes from the teacher\'s own data (1 classroom, not teacher B\'s)', reply)

  const deskBox = await panel.boundingBox()
  check(deskBox.width >= 380 && deskBox.width <= 420 && deskBox.height >= 520 && deskBox.height <= 600 && deskBox.x > 400, `desktop: a floating window of ${Math.round(deskBox.width)}×${Math.round(deskBox.height)} that leaves the page usable`)

  // the same panel in dark mode (the app stores the theme and sets it on <html>)
  await page.evaluate(() => {
    localStorage.setItem('ai-classroom-theme', 'dark')
    document.documentElement.dataset.theme = 'dark'
  })
  await sleep(250)
  await page.screenshot({ path: `${SHOTS}/desktop-dark.png` })
  const darkContrast = await panel.evaluate((el) => {
    const panelBg = getComputedStyle(el).backgroundColor
    const page = getComputedStyle(document.body).backgroundColor
    const text = getComputedStyle(el.querySelector('p')).color
    return { panelBg, page, text }
  })
  // the app's colours are oklch(L …); older builds would give rgb(r, g, b)
  const lum = (v) => {
    const ok = /oklch\(\s*([\d.]+)/.exec(v)
    if (ok) return Number(ok[1])
    const [r, g, b] = (v.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255
  }
  check(lum(darkContrast.panelBg) < 0.4 && lum(darkContrast.text) > 0.6, `dark mode: the panel is dark and its text light (bg ${darkContrast.panelBg}, text ${darkContrast.text})`)
  await page.evaluate(() => {
    localStorage.setItem('ai-classroom-theme', 'light')
    document.documentElement.dataset.theme = 'light'
  })
  await sleep(250)

  head('context: the page decides what "this classroom" means, and the panel survives navigation')
  await page.locator('a[href="/teacher/workspace"]').first().click()
  await page.waitForURL('**/teacher/workspace')
  // the route (and with it the context) settles a moment after the URL changes
  await page.getByTestId('hermes-context-label').filter({ hasText: 'พื้นที่ทำงาน' }).waitFor({ timeout: 10000 }).catch(() => undefined)
  const stillOpen = await panel.isVisible()
  const label = stillOpen ? await page.getByTestId('hermes-context-label').innerText() : '(panel closed)'
  check(stillOpen && label.includes('พื้นที่ทำงาน'), 'moving to another page inside the app keeps the panel open and the context follows the page', label)
  check((await panel.getByTestId('hermes-message-assistant').count()) === 1, 'the conversation is still there after navigating')
  reply = await ask('สรุปห้องเรียนนี้')
  check(reply.includes('ห้องไหน'), 'on a page without a classroom Hermes is not told one', reply)
  await page.goto(`${WEB}/teacher/classrooms/${f.c}`)
  await fab.waitFor()
  reply = await ask('สรุปห้องเรียนนี้')
  check(reply.includes('ASSIST: ห้อง ม.5/1'), 'on the classroom page "ห้องเรียนนี้" is that classroom — no need to name it', reply)
  check((await panel.getByTestId('hermes-message-user').count()) >= 3, 'after a full page load the conversation of this session is restored')
  const seen = runtimeLog()
  const lastPrompt = seen.at(-1)?.prompt ?? ''
  check(lastPrompt.includes(f.c) && lastPrompt.includes('<<<PAGE_CONTEXT') && lastPrompt.includes('<<<EARLIER_TURNS'), 'the runtime received the page context and the earlier turns as quoted data')
  check(!seen.some((e) => /eyJ[A-Za-z0-9_-]{10,}\.|cna_|sb_secret|service_role/.test(e.prompt) || e.prompt.includes(A.email) || e.prompt.includes(A.id)), 'no session token, key, e-mail address or user id ever reached the runtime')
  check(new Set(seen.map((e) => e.session)).size === 1 && /^classn-web-[0-9a-f]{32}$/.test(seen[0]?.session ?? '') && seen.every((e) => e.auth === 'bearer'), 'all turns of one conversation use one web-only Hermes session (X-Hermes-Session-Id classn-web-…) and a Bearer key')

  head('calendar: a Thai request becomes a proposal; nothing is saved before approval')
  await page.goto(`${WEB}/teacher/workspace?tab=calendar`)
  await fab.waitFor()
  await openPanel()
  await page.getByTestId('hermes-panel').getByRole('button', { name: 'เริ่มบทสนทนาใหม่' }).click()
  check((await page.getByTestId('hermes-suggestions').innerText()).includes('เพิ่มนัดหมาย'), 'the calendar page suggests calendar actions')
  reply = await ask('เพิ่มประชุมฝ่ายวิชาการ พรุ่งนี้ 9 โมงถึง 10 โมง')
  await lastCard().waitFor({ timeout: 15000 })
  let cardText = await lastCard().innerText()
  check(reply.includes('รอคุณอนุมัติ') && taskRow('ประชุมฝ่ายวิชาการ') === 'none', 'Hermes says it is waiting for approval and the calendar has no new entry', `${reply} / ${taskRow('ประชุมฝ่ายวิชาการ')}`)
  check(cardText.includes('เพิ่มนัดหมายในปฏิทิน') && cardText.includes('รออนุมัติ') && cardText.includes('วันที่') && cardText.includes('09:00') && cardText.includes('หมดอายุ'), 'the card names the action, the date and time, its state and its expiry in Thai', cardText)
  check(!/items\[|dueDate|timeLabel|_guard|_rev|[0-9a-f]{40}/.test(cardText), 'no raw field name, guard or hash is shown')
  await page.screenshot({ path: `${SHOTS}/desktop-approval.png` })
  await lastCard().getByTestId('hermes-request-approve').click()
  await page.getByTestId('hermes-notice').waitFor()
  check((await cardStatus()) === 'บันทึกแล้ว' && taskRow('ประชุมฝ่ายวิชาการ') === `todo|${tomorrow}`, `approving in the panel writes the event for tomorrow, Bangkok time (${taskRow('ประชุมฝ่ายวิชาการ')})`)
  const approved = sql(`select id || '|' || args_hash from public.agent_action_requests where teacher_id = :'a' and tool_name = 'create_calendar_event' order by created_at desc limit 1`, { a: A.id }).split('|')
  const again = await agent({ action: 'approve', requestId: approved[0], argsHash: approved[1] }, bearer(A))
  check(again.status === 409 && again.json?.error?.code === 'not_pending' && taskRow('ประชุมฝ่ายวิชาการ').split(',').length === 1, 'a second approval of the same request is refused and nothing is written twice')

  const sessions = [...new Set(runtimeLog().map((e) => e.session))]
  check(sessions.length === 2 && sessions.every((x) => /^classn-web-[0-9a-f]{32}$/.test(x ?? '')), `a new conversation ("เริ่มบทสนทนาใหม่") gets its own Hermes session (${sessions.length})`)

  head('tasks, notes: approve, reject, and the page refreshes itself')
  await page.goto(`${WEB}/teacher/workspace?tab=tasks`)
  await fab.waitFor()
  reply = await ask('เพิ่มงาน ตรวจข้อสอบปลายภาค')
  await lastCard().getByTestId('hermes-request-approve').waitFor()
  check(!(await page.locator('main').innerText()).includes('ตรวจข้อสอบปลายภาค') && taskRow('ตรวจข้อสอบปลายภาค') === 'none', 'the proposed task is not in the list yet')
  await lastCard().getByTestId('hermes-request-approve').click()
  await page.getByTestId('hermes-notice').waitFor()
  const appeared = await page.locator('main').getByText('ตรวจข้อสอบปลายภาค').first().waitFor({ timeout: 10000 }).then(() => true, () => false)
  check(appeared && taskRow('ตรวจข้อสอบปลายภาค').startsWith('todo|'), 'after approval the task is saved and the task list shows it without a reload')
  await ask('จดโน้ตว่า ประชุมผู้ปกครองวันที่ 15')
  await lastCard().getByTestId('hermes-request-reject').click()
  await page.getByTestId('hermes-notice').waitFor()
  await sleep(300)
  check((await cardStatus()) === 'ปฏิเสธแล้ว' && sql(`select count(*) from public.workspace_notes where owner_id = :'a'`, { a: A.id }) === '0', 'rejecting closes the request and no note is created')

  head('kanban: before → after, and a change made meanwhile is never overwritten')
  await page.goto(`${WEB}/teacher/workspace?tab=kanban`)
  await fab.waitFor()
  await ask('ย้ายการ์ดบนกระดานไปเสร็จ')
  await lastCard().getByTestId('hermes-request-approve').waitFor()
  cardText = await lastCard().innerText()
  check(cardText.includes('ย้ายการ์ดบนกระดานงาน') && cardText.includes('เดิม: ยังไม่เริ่ม') && cardText.includes('ใหม่: เสร็จแล้ว'), 'the card shows the state before and after', cardText)
  // the teacher edits the cards by hand after the proposal (whichever card Hermes picked)
  sql(`update public.workspace_tasks set title = title || ' (แก้เอง)' where owner_id = :'a' and status = 'todo'`, { a: A.id })
  await lastCard().getByTestId('hermes-request-approve').click()
  await page.getByTestId('hermes-notice').waitFor()
  const stale = await page.getByTestId('hermes-notice').innerText()
  await sleep(300)
  check(stale.includes('ข้อมูลมีการเปลี่ยนแปลง') && (await cardStatus()) === 'ข้อมูลมีการเปลี่ยนแปลง' && doneTasks() === 0, 'the task was edited after the proposal → the approval writes nothing and says the data changed', stale)
  await ask('ย้ายการ์ดบนกระดานไปเสร็จ')
  await lastCard().getByTestId('hermes-request-approve').click()
  await page.getByTestId('hermes-notice').waitFor()
  check(doneTasks() === 1, 'a fresh proposal on the current data is approved and applied')

  head('expiry')
  await ask('จดโน้ตว่า จะหมดอายุ')
  await lastCard().getByTestId('hermes-request-approve').waitFor()
  sql(`update public.agent_action_requests set expires_at = now() - interval '1 minute' where teacher_id = :'a' and status = 'pending'`, { a: A.id })
  await lastCard().getByTestId('hermes-request-approve').click()
  await page.getByTestId('hermes-notice').waitFor()
  await sleep(300)
  check((await cardStatus()) === 'หมดอายุ' && sql(`select count(*) from public.workspace_notes where owner_id = :'a'`, { a: A.id }) === '0', `an expired request cannot be approved (${(await page.getByTestId('hermes-notice').innerText()).slice(0, 60)})`)

  head('cancel, failure, retry, offline')
  await ask('/slow ทำงานนาน', { wait: false })
  await thinking.waitFor()
  await page.getByTestId('hermes-cancel').click()
  await thinking.waitFor({ state: 'detached', timeout: 60000 })
  check((await panel.innerText()).includes('ยกเลิกแล้ว') && sql(`select status from public.hermes_jobs where user_id = :'a' order by created_at desc limit 1`, { a: A.id }) === 'cancelled', 'a running job can be cancelled from the panel')
  reply = await ask('/fail')
  check((await panel.getByTestId('hermes-retry').last().isVisible()) && reply.includes('ไม่สำเร็จ'), 'a failed job is explained plainly and can be retried', reply)

  reply = await ask('/cap')
  const capJob = sql(`select status || ':' || error_code || ':' || attempt from public.hermes_jobs where user_id = :'a' order by created_at desc limit 1`, { a: A.id })
  const capRetry = await panel.locator('[data-testid="hermes-message-error"]').last().getByTestId('hermes-retry').count()
  check(capJob === 'failed:provider_quota:1' && reply.includes('วงเงิน') && capRetry === 0 && !/429|spending cap|API call failed/.test(reply), `a provider spending-cap reply is a FAILED job, tried once, shown in Thai without a retry button (${capJob})`, reply)
  reply = await ask('/ratelimit')
  const rateJob = sql(`select status || ':' || error_code || ':' || attempt from public.hermes_jobs where user_id = :'a' order by created_at desc limit 1`, { a: A.id })
  check(rateJob === 'failed:provider_rate_limited:2' && reply.includes('ถี่เกินไป'), `a provider rate limit is retried by the queue (2 attempts), then failed with a retry button (${rateJob})`, reply)

  const before = jobCount()
  await page.route('**/functions/v1/hermes-gateway', (route) => route.abort())
  reply = await ask('ฉันมีห้องเรียนกี่ห้อง')
  check(reply.includes('เชื่อมต่อไม่ได้') && jobCount() === before, 'gateway unreachable: an understandable error, no job', reply)
  await page.unroute('**/functions/v1/hermes-gateway')
  await panel.getByTestId('hermes-retry').last().click()
  await thinking.waitFor({ timeout: 15000 }).catch(() => undefined)
  await thinking.waitFor({ state: 'detached', timeout: 90000 })
  check((await panel.getByTestId('hermes-message-assistant').last().innerText()).includes('1 ห้อง') && jobCount() === before + 1, 'retry after the connection is back: answered, exactly one job')

  stop(worker)
  sql(`update public.hermes_workers set last_heartbeat_at = now() - interval '10 minutes' where user_id = :'a'`, { a: A.id })
  await page.getByTestId('hermes-panel-close').click()
  await openPanel()
  check(await page.getByTestId('hermes-offline').waitFor({ timeout: 10000 }).then(() => true, () => false), 'worker offline: the panel says Hermes is offline')
  await ask('ฉันมีห้องเรียนกี่ห้อง', { wait: false })
  await thinking.waitFor()
  check((await thinking.innerText()).includes('รอ Hermes') || (await thinking.innerText()).includes('กำลังส่ง'), 'a message sent while offline waits in the queue')
  worker = start('node', ['hermes-worker/dist/index.js', 'run'], workerEnv, 'worker')
  await thinking.waitFor({ state: 'detached', timeout: 90000 })
  check((await panel.getByTestId('hermes-message-assistant').last().innerText()).includes('1 ห้อง'), 'when the worker comes back the queued message is answered (restart loses nothing)')

  head('usage summary on the Hermes Agent page: what was recorded, nothing estimated')
  await page.goto(`${WEB}/teacher/hermes`)
  await page.getByTestId('hermes-usage-summary').waitFor({ timeout: 20000 })
  const dbUsage = sql(`select count(*) || '|' || coalesce(sum(input_tokens), 0) || '|' || count(*) filter (where status in ('failed', 'expired')) from public.hermes_jobs where user_id = :'a'`, { a: A.id }).split('|').map(Number)
  const shownUsage = async (name) => Number((await page.getByTestId(name).innerText()).replace(/[^0-9]/g, ''))
  const summaryText = await page.getByTestId('hermes-usage-summary').innerText()
  await page.getByTestId('hermes-usage-summary').scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${SHOTS}/usage-summary.png` })
  check((await shownUsage('usage-jobs-month')) === dbUsage[0] && (await shownUsage('usage-jobs-today')) === dbUsage[0] && (await shownUsage('usage-input-tokens')) === dbUsage[1] && (await shownUsage('usage-failed-jobs')) === dbUsage[2] && dbUsage[0] > 0,
    `the card shows the owner's own recorded jobs (${dbUsage[0]} jobs, ${dbUsage[1]} input tokens, ${dbUsage[2]} failed)`, summaryText)
  check(!/฿|บาท|\$|USD|THB/.test(await page.locator('main').innerText()), 'no amount of money is shown anywhere on the page')

  head('dragging and keyboard')
  await page.goto(`${WEB}/teacher/dashboard`)
  await fab.waitFor()
  const box = await fab.boundingBox()
  await page.mouse.move(box.x + 20, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(200, 300, { steps: 8 })
  await page.mouse.move(-400, -400, { steps: 4 }) // far outside the window
  await page.mouse.up()
  const dropped = await fab.boundingBox()
  check((await fab.getAttribute('data-side')) === 'left' && dropped.x >= 0 && dropped.y >= 0 && dropped.x + dropped.width <= 1280 && dropped.y + dropped.height <= 800 && !(await panel.isVisible()), 'dragged far outside the window, the button stays fully on screen, settles on the left and does not open')
  await page.reload()
  await fab.waitFor()
  const after = await fab.boundingBox()
  check((await fab.getAttribute('data-side')) === 'left' && Math.abs(after.y - dropped.y) < 3, 'the position is remembered after a reload')
  await fab.focus()
  await page.keyboard.press('Enter')
  await panel.waitFor()
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached' })
  check(await fab.evaluate((el) => document.activeElement === el), 'keyboard: Enter opens, Escape closes and focus returns to the button')
  await desktop.close()

  // ════════════════ phones ════════════════
  head('phones: iPhone 13, Android, a small screen, rotation')
  for (const [name, device] of [['iphone13', devices['iPhone 13']], ['android', devices['Pixel 5']], ['small', { viewport: { width: 320, height: 480 }, isMobile: true, hasTouch: true }]]) {
    const context = await signedIn(browser, A, device)
    const mobile = await context.newPage()
    await mobile.goto(`${WEB}/teacher/workspace?tab=calendar`)
    const mFab = mobile.getByTestId('hermes-fab')
    await mFab.waitFor({ timeout: 20000 })
    const size = mobile.viewportSize()
    const b = await mFab.boundingBox()
    const inView = b.x >= 0 && b.y >= 0 && b.x + b.width <= size.width && b.y + b.height <= size.height
    const noOverflow = await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    if (name !== 'small') await mobile.screenshot({ path: `${SHOTS}/${name}-button.png` })
    await mFab.tap()
    const mPanel = mobile.getByTestId('hermes-panel')
    await mPanel.waitFor()
    const p = await mPanel.boundingBox()
    const input = await mobile.getByTestId('hermes-input').boundingBox()
    const widthOk = Math.abs(p.width - size.width * 0.94) <= 4
    const heightOk = p.height / size.height >= 0.5 && p.height / size.height <= 0.65
    const sheet = widthOk && heightOk && p.x >= 4 && p.y > 40 && input.y + input.height <= size.height
    check(sheet, `${name} (${size.width}×${size.height}): a floating sheet — ${Math.round((p.width / size.width) * 100)}% wide, ${Math.round((p.height / size.height) * 100)}% tall, page visible above it, input on screen`, JSON.stringify({ widthOk, heightOk, top: Math.round(p.y) }))
    check(inView && noOverflow, `${name}: the button stays on screen and nothing scrolls sideways`)

    // drag the handle up: taller, and remembered
    const handle = mPanel.getByTestId('hermes-panel-handle')
    const h = await handle.boundingBox()
    await mobile.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
    await mobile.mouse.down()
    await mobile.mouse.move(h.x + h.width / 2, h.y - size.height * 0.2, { steps: 8 })
    await mobile.mouse.up()
    const dragged = await mPanel.boundingBox()
    check(dragged.height > p.height + 40 && dragged.height <= size.height, `${name}: dragging the handle up makes the sheet taller (${Math.round(p.height)} → ${Math.round(dragged.height)})`)

    // full screen only when asked, and back (the height is animated: wait for it to settle)
    const settled = async () => {
      let last = -1
      for (let i = 0; i < 40; i++) {
        const box = await mPanel.boundingBox()
        if (Math.abs(box.height - last) < 1) return box
        last = box.height
        await sleep(60)
      }
      return mPanel.boundingBox()
    }
    const expand = mPanel.getByTestId('hermes-panel-expand')
    if ((await mPanel.getAttribute('data-full')) === 'true') await expand.tap()
    await settled()
    await expand.tap()
    const expanded = await settled()
    await expand.tap()
    const shrunk = await settled()
    check(expanded.height / size.height >= 0.9 && shrunk.height < expanded.height - 40, `${name}: the expand button fills the screen and gives it back (${Math.round((expanded.height / size.height) * 100)}% → ${Math.round((shrunk.height / size.height) * 100)}%)`)

    await mobile.getByTestId('hermes-input').fill('เพิ่มประชุมผู้ปกครองพรุ่งนี้ 13 โมง')
    await mobile.getByTestId('hermes-send').tap()
    await mobile.getByTestId('hermes-thinking').waitFor({ timeout: 15000 }).catch(() => undefined)
    await mobile.getByTestId('hermes-thinking').waitFor({ state: 'detached', timeout: 90000 })
    const card = mPanel.getByTestId('hermes-request').last()
    const hasCard = await card.getByTestId('hermes-request-approve').waitFor({ timeout: 15000 }).then(() => true, () => false)
    const fits = hasCard ? await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= window.innerWidth) : false
    if (name !== 'small') await mobile.screenshot({ path: `${SHOTS}/${name}-panel.png` })
    if (hasCard) await card.getByTestId('hermes-request-reject').tap()
    check(hasCard && fits, `${name}: an approval card fits inside the sheet`)

    // the keyboard: the browser shrinks the visible viewport; the input must stay above it
    const keyboard = 300
    await mobile.setViewportSize({ width: size.width, height: size.height - keyboard })
    await sleep(400)
    const withKeyboard = await mobile.getByTestId('hermes-input').boundingBox()
    const panelWithKeyboard = await mPanel.boundingBox()
    check(withKeyboard.y + withKeyboard.height <= size.height - keyboard + 1 && panelWithKeyboard.y >= 0, `${name}: with the keyboard open the input stays visible and the sheet fits above it`)
    await mobile.setViewportSize(size)
    await sleep(300)

    await mobile.getByTestId('hermes-panel-close').tap()
    await mPanel.waitFor({ state: 'detached' })
    check(await mFab.isVisible(), `${name}: minimising brings back the floating icon`)
    if (name === 'iphone13') {
      await mobile.setViewportSize({ width: size.height, height: size.width })
      await sleep(300)
      const r = await mFab.boundingBox()
      const land = { width: size.height, height: size.width }
      await mFab.tap()
      await mPanel.waitFor()
      await sleep(300)
      const lp = await mPanel.boundingBox()
      await mPanel.getByTestId('hermes-panel-close').tap()
      check(r.x >= 0 && r.y >= 0 && r.x + r.width <= land.width && r.y + r.height <= land.height, 'after rotating to landscape the button is still fully on screen')
      check(lp.y >= 0 && lp.y + lp.height <= land.height + 1 && lp.x + lp.width <= land.width + 1, `in landscape the sheet still fits on screen (${Math.round(lp.width)}×${Math.round(lp.height)} in ${land.width}×${land.height})`)
    }
    await context.close()
  }

  // ════════════════ isolation and the server's own rules ════════════════
  head('another teacher, a student, nobody')
  const ctxB = await signedIn(browser, B, { viewport: { width: 1280, height: 800 } })
  const pageB = await ctxB.newPage()
  await pageB.goto(`${WEB}/teacher/dashboard`)
  await pageB.locator('main').waitFor()
  await sleep(2500)
  check((await pageB.getByTestId('hermes-fab').count()) === 0, 'teacher B (no worker registered for them) is not offered the assistant at all')
  await pageB.goto(`${WEB}/teacher/hermes`)
  await pageB.getByTestId('hermes-usage-summary').waitFor({ timeout: 20000 })
  check((await pageB.getByTestId('usage-jobs-month').innerText()).trim() === '0' && (await pageB.getByTestId('usage-input-tokens').innerText()).trim() === 'ไม่ทราบ', 'teacher B sees none of the owner\'s usage: zero jobs, tokens "ไม่ทราบ" (not 0)')
  await ctxB.close()
  const logBefore = runtimeLog().length
  let r = await gateway({ action: 'submit_job', kind: 'assistant', prompt: 'ฉันมีห้องเรียนกี่ห้อง', context: { classroomId: f.c }, idempotencyKey: `b-${run}-direct` }, bearer(B))
  await sleep(4000)
  const jobsB = sql(`select count(*) from public.hermes_jobs where user_id = :'b'`, { b: B.id })
  check(r.status === 403 && r.json?.error?.code === 'assistant_not_offered' && jobsB === '0' && runtimeLog().length === logBefore, `teacher B calling the gateway directly is refused by the server: no job exists, nothing reached A's runtime (${r.status} ${r.json?.error?.code}, ${jobsB} jobs)`)

  head('owner-only: linking a Hermes runtime')
  const telegramB = telegram + 1
  const codeB = (await B.client.rpc('agent_create_link_code', { p_telegram_user_id: telegramB, p_label: 'B tries' })).data?.[0]?.code
  r = await agent({ action: 'redeem_link_code', code: codeB, telegramUserId: telegramB })
  const connectionsB = sql(`select count(*) from public.agent_connections where teacher_id = :'b'`, { b: B.id })
  check(r.status === 403 && !r.json?.token && connectionsB === '0', `teacher B's link code is refused by hermes-agent: no token, no connection (${r.status} ${r.json?.error?.code})`)
  r = await gateway({ action: 'agent_link', code: codeB }, { 'x-agent-token': randomBytes(32).toString('hex'), 'x-agent-telegram-id': String(telegramB) })
  check(r.status === 401 && sql(`select count(*) from public.agent_connections where teacher_id = :'b'`, { b: B.id }) === '0', `the same code through the gateway's own link action is refused too (${r.status})`)
  const telegramA2 = telegram + 2
  const codeA2 = (await A.client.rpc('agent_create_link_code', { p_telegram_user_id: telegramA2, p_label: 'A second' })).data?.[0]?.code
  r = await agent({ action: 'redeem_link_code', code: codeA2, telegramUserId: telegramA2 })
  check(r.status === 200 && /^cna_/.test(r.json?.token ?? ''), 'the owner (who has the worker) can still link a runtime')
  r = await agent({ action: 'call', tool: 'list_classrooms', args: {} }, cna)
  check(r.status === 200, 'and the owner\'s existing connection keeps working')
  r = await gateway({ action: 'submit_job', kind: 'assistant', prompt: 'x', context: {}, idempotencyKey: `anon-${run}-1` })
  check(r.status === 401 || r.status === 403, `no session: refused (${r.status})`)
  r = await gateway({ action: 'submit_job', kind: 'assistant', prompt: 'x', context: {}, idempotencyKey: `cna-${run}-1` }, cna)
  check(r.status === 401 || r.status === 403, `the runtime's own connection token cannot queue a job (${r.status})`)
  const student = await account('s')
  sql(`update public.profiles set role = 'student' where id = :'s'`, { s: student.id })
  r = await gateway({ action: 'submit_job', kind: 'assistant', prompt: 'x', context: {}, idempotencyKey: `stu-${run}-1` }, bearer(student))
  check(r.status === 403, `a student account: refused (${r.status})`)
  const pendingId = (await agent({ action: 'call', tool: 'create_note', args: { body: 'ของครู A' } }, cna)).json?.requestId
  const hashA = sql(`select args_hash from public.agent_action_requests where id = :'r'`, { r: pendingId })
  r = await agent({ action: 'approve', requestId: pendingId, argsHash: hashA }, bearer(B))
  const r2 = await agent({ action: 'approve', requestId: pendingId, argsHash: hashA }, cna)
  check(r.status !== 200 && r2.status === 401 && sql(`select status from public.agent_action_requests where id = :'r'`, { r: pendingId }) === 'pending', `teacher B cannot approve A's request (${r.status}) and the runtime cannot approve its own (${r2.status})`)
  r = await agent({ action: 'call', tool: 'get_classroom_summary', args: { classroomId: f.cb } }, cna)
  check(r.status !== 200, `a classroom id of another teacher, sent as context, reads nothing (${r.status})`)

  head('the runtime API refuses a caller without its key')
  for (const [path, init] of [['/v1/models', {}], ['/v1/chat/completions', { method: 'POST', body: '{}' }]]) {
    const res = await fetch(`http://127.0.0.1:${FAKE_PORT}${path}`, init)
    check(res.status === 401, `${path} without the Bearer key: ${res.status}`)
  }

  head('Telegram side is untouched')
  r = await agent({ action: 'call', tool: 'list_classrooms', args: {} }, cna)
  check(r.status === 200 && JSON.stringify(r.json).includes('ASSIST: ห้อง ม.5/1'), 'the same connection token still answers a read exactly as before')
  r = await agent({ action: 'tools' }, cna)
  const listed = (r.json?.tools ?? []).filter((t) => t.group !== 'document')
  check(r.status === 200 && listed.length === 22, `hermes-agent still lists its 22 earlier tools (${listed.length}; the document tools are extra and opt-in)`)
} catch (err) {
  check(false, 'the end-to-end run reached its end', String(err?.stack ?? err).slice(0, 600))
} finally {
  await browser?.close()
  for (const { child } of children) stop(child)
  if (results.some((x) => !x)) {
    for (const { log, chunks } of children) if (log !== 'vite') console.log(`\n[${log}]\n${Buffer.concat(chunks).toString('utf8').split('\n').slice(-12).join('\n')}`)
  }
}

const failed = results.filter((x) => !x).length
console.log(`\n${failed === 0 ? 'ASSISTANT END-TO-END PASSED' : 'ASSISTANT END-TO-END FAILED'} — ${results.length - failed} of ${results.length} checks · screenshots: ${SHOTS}`)
process.exit(failed === 0 ? 0 : 1)
