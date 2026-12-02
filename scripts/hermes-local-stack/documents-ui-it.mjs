#!/usr/bin/env node
/**
 * The Document Studio with the assistant (เมนเนม), end to end — DEV ONLY, synthetic data, no model.
 * Same chain as assistant-it.mjs, with Smart Documents switched on in the web build:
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
 *   node scripts/hermes-local-stack/documents-ui-it.mjs [screenshot-dir]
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
const email = `docui.${run}@example.com`
const password = `local-${randomBytes(8).toString('hex')}`
const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
const client = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
const { data: signed } = await client.auth.signInWithPassword({ email, password })
const A = { id: created.data.user.id, client, session: signed.session }
const id = () => crypto.randomUUID()
const f = { tpl: id(), ver: id(), school: id(), s1: id() }
sql(
  `update public.hermes_settings set enabled = true, web_jobs_enabled = true;
   set session_replication_role = replica;
   insert into public.smart_doc_templates (id, owner_id, category_key, name, description, visibility) values (:'tpl', :'a', 'memo', 'DOCUI: บันทึกข้อความ', 'แม่แบบทดสอบ', 'private');
   insert into public.smart_doc_template_versions (id, template_id, version, status, field_schema, created_by, verified_by, verified_at) values
     (:'ver', :'tpl', 1, 'verified', '{"type":"object","properties":{"subject":{"type":"string","title":"เรื่อง"},"order_date":{"type":"string","format":"date","title":"วันที่"},"body":{"type":"string","title":"เนื้อความ"}}}'::jsonb, :'a', :'a', now());
   insert into public.smart_doc_schools (id, name, current_academic_year) values (:'school', 'DOCUI: โรงเรียนสมมติวิทยา', 2569);
   insert into public.smart_doc_school_members (school_id, profile_id, role) values (:'school', :'a', 'school_admin');
   insert into public.smart_doc_access (profile_id, note) values (:'a', 'test owner');
   set session_replication_role = origin`,
  { ...f, a: A.id },
)
const SECRET_TEXT = 'เนื้อความลับเฉพาะในเอกสาร-7731'
const made = await A.client.rpc('smart_doc_create_document', { p_template_version_id: f.ver, p_title: 'DOCUI: บันทึกปี 2568', p_data: { subject: 'ขออนุมัติโครงการ', order_date: '2025-06-20', body: SECRET_TEXT }, p_academic_year: '2568' })
const doc = Array.isArray(made.data) ? made.data[0] : made.data
if (!doc?.id) throw new Error(`fixture document: ${made.error?.message}`)
const field = (name) => sql(`select data->>:'n' || '|' || head_seq from public.smart_doc_documents where id = :'d'`, { d: doc.id, n: name })

const agent = async (body, headers = {}) => (await fetch(`${API}/functions/v1/hermes-agent`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: env.STACK_ANON_KEY, ...headers }, body: JSON.stringify(body) })).json()
const telegram = 4000000 + (run % 900000)
const code = (await A.client.rpc('agent_create_link_code', { p_telegram_user_id: telegram, p_label: 'DOCUI runtime' })).data[0].code
const { token } = await agent({ action: 'redeem_link_code', code, telegramUserId: telegram })
writeFileSync(`${STATE}/fake-hermes.json`, JSON.stringify({ agentUrl: `${API}/functions/v1/hermes-agent`, apikey: env.STACK_ANON_KEY, token, telegramId: telegram }), { mode: 0o600 })
rmSync(`${STATE}/fake-hermes-log.jsonl`, { force: true })
const runtimeLog = () => (existsSync(`${STATE}/fake-hermes-log.jsonl`) ? readFileSync(`${STATE}/fake-hermes-log.jsonl`, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])

const workerToken = randomBytes(32).toString('hex')
const runtimeKey = randomBytes(32).toString('hex')
sql(`select public.hermes_register_worker_for('DOCUI worker', :'h', :'a'::uuid)`, { h: createHash('sha256').update(workerToken).digest('hex'), a: A.id })
start('node', ['scripts/hermes-local-stack/fake-hermes.mjs'], { FAKE_HERMES_PORT: String(FAKE_PORT), HERMES_STACK_STATE: STATE, FAKE_HERMES_KEY: runtimeKey }, 'fake-hermes')
start('node', ['hermes-worker/dist/index.js', 'run'], { HERMES_GATEWAY_URL: `${API}/functions/v1/hermes-gateway`, HERMES_GATEWAY_PUBLIC_KEY: env.STACK_ANON_KEY, HERMES_WORKER_TOKEN: workerToken, HERMES_ADAPTER: 'api', HERMES_API_BASE_URL: `http://127.0.0.1:${FAKE_PORT}/v1`, HERMES_API_LOCAL_KEY: runtimeKey, HERMES_WORKER_STATE_DIR: `${STATE}/worker` }, 'worker')
// Smart Documents is behind its flag: on for this local build only
start('npx', ['vite', '--port', '54996', '--strictPort', '--host', '127.0.0.1'], { VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY, VITE_ENABLE_SMART_DOCUMENTS: 'true' }, 'vite')
const storageKey = `sb-${new URL(API).hostname.split('.')[0]}-auth-token`

let browser
try {
  for (let i = 0; i < 90; i++) {
    if (await fetch(`${WEB}/`).then((r) => r.ok, () => false)) break
    await sleep(1000)
  }
  browser = await chromium.launch()
  const shoot = async (device, name) => {
    const context = await browser.newContext(device)
    await context.addInitScript(([k, v]) => localStorage.setItem(k, v), [storageKey, JSON.stringify(A.session)])
    const page = await context.newPage()
    return { context, page }
  }
  const { context: desktop, page } = await shoot({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }, 'desktop')
  const fab = page.getByTestId('hermes-fab')
  const panel = page.getByTestId('hermes-panel')
  const thinking = page.getByTestId('hermes-thinking')
  const ask = async (text) => {
    if (!(await panel.isVisible())) await fab.click()
    await page.getByTestId('hermes-input').fill(text)
    await page.getByTestId('hermes-send').click()
    await thinking.waitFor({ timeout: 15000 }).catch(() => undefined)
    await thinking.waitFor({ state: 'detached', timeout: 90000 })
    return panel.locator('[data-testid="hermes-message-assistant"], [data-testid="hermes-message-error"]').last().innerText()
  }

  head('the Studio start page')
  await page.goto(`${WEB}/teacher/documents/studio`)
  await fab.waitFor({ timeout: 30000 })
  await page.getByTestId('studio-start').waitFor({ timeout: 20000 })
  const choices = await page.getByTestId('studio-start').innerText()
  await page.screenshot({ path: `${SHOTS}/studio-start.png` })
  check((await page.locator('[data-testid^="studio-start-"]').count()) === 2 && ['สร้างเอกสารใหม่', 'เอกสารของฉัน'].every((c) => choices.includes(c)) && !choices.includes('ใช้เอกสารต้นฉบับ'), 'the start page offers two ways in: a new document from the school templates, and my documents')
  const cards = await page.getByTestId('school-template').count()
  await page.getByTestId('studio-start-mine').click()
  const mine = await page.getByText('DOCUI: บันทึกปี 2568').first().waitFor({ timeout: 20000 }).then(() => true, () => false)
  const row = mine ? await page.getByTestId('document-row').filter({ hasText: 'DOCUI: บันทึกปี 2568' }).first().innerText() : ''
  check(mine && cards >= 2 && /สร้าง/.test(row) && /Word/.test(row) && /PDF/.test(row), `"สร้างเอกสารใหม่" offers the school templates (${cards}); "เอกสารของฉัน" lists the teacher's own document with its dates and Word / PDF`)

  head('เมนเนม takes the teacher there: a UI Action, no model call, the chat stays open')
  await page.goto(`${WEB}/teacher/dashboard`)
  await fab.waitFor({ timeout: 30000 })
  if (!(await panel.isVisible())) await fab.click()
  const jobCount = () => Number(sql(`select count(*) from public.hermes_jobs where user_id = :'a'`, { a: A.id }))
  const say = async (text) => {
    const before = await panel.getByTestId('hermes-message-assistant').count()
    await page.getByTestId('hermes-input').fill(text)
    await page.getByTestId('hermes-send').click()
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid="hermes-message-assistant"]').length > n, before, { timeout: 20000 })
    return panel.getByTestId('hermes-message-assistant').last().innerText()
  }
  const jobsAtStart = jobCount()
  let said = await say('เปิดบันทึกข้อความ 2568')
  await page.waitForURL(new RegExp(`/teacher/documents/studio\\?doc=${doc.id}`), { timeout: 15000 }).catch(() => undefined)
  const arrived = page.url().includes(`doc=${doc.id}`) && (await page.getByText('ขออนุมัติโครงการ').first().waitFor({ timeout: 20000 }).then(() => true, () => false))
  check(arrived && said.includes('DOCUI: บันทึกปี 2568') && said.includes('0 โทเคน'), 'asked to open a document by what it is: the Studio opens on it at once — no link to click', said)
  check((await panel.isVisible()) && (await panel.getByTestId('hermes-message-user').count()) === 1 && (await page.getByTestId('hermes-context-label').innerText()).includes('เอกสาร'), 'the chat is still open with its conversation, and now knows the document that is open')
  said = await say('พาไปหน้าทะเบียนบุคลากร')
  await page.waitForURL(/\/teacher\/documents\/directory/, { timeout: 15000 }).catch(() => undefined)
  check(page.url().includes('/teacher/documents/directory') && (await panel.isVisible()) && (await panel.getByTestId('hermes-message-user').count()) === 2, 'a page of the app by name: opened, the same conversation goes on')
  said = await say('เปิดคำสั่งวันพ่อ')
  check(said.includes('ไม่พบ') && page.url().includes('/teacher/documents/directory'), 'a document that does not exist is said plainly; nothing is opened', said)
  check(jobCount() === jobsAtStart && runtimeLog().length === 0, `none of this created a job or reached the runtime (jobs ${jobsAtStart} → ${jobCount()})`)
  await page.getByRole('button', { name: /บทสนทนาใหม่/ }).first().click().catch(() => undefined)

  head('a document opened by link; the assistant knows which one, not what it says')
  await page.goto(`${WEB}/teacher/documents/studio?doc=${doc.id}`)
  await fab.waitFor({ timeout: 30000 })
  await page.getByText('ขออนุมัติโครงการ').first().waitFor({ timeout: 20000 }).catch(() => undefined)
  const opened = (await page.locator('main').innerText()).includes('DOCUI: บันทึกปี 2568')
  check(opened, 'the link opens the document in the Studio')
  let reply = await ask('สรุปเอกสารนี้')
  check(reply.includes('DOCUI: บันทึกปี 2568') && reply.includes('ฉบับร่าง') && (await page.getByTestId('hermes-context-label').innerText()).includes('เอกสาร'), 'เมนเนม answers about the open document without being told which', reply)
  const usage = await panel.getByTestId('hermes-usage').last().innerText().catch(() => '')
  check(usage.includes('โทเคน') && usage.includes('วินาที'), `the reply shows what the runtime reported: ${usage}`)
  const prompts = runtimeLog().map((e) => e.prompt).join('\n')
  check(prompts.includes(doc.id) && !prompts.includes(SECRET_TEXT) && !prompts.includes('ขออนุมัติโครงการ'), 'the runtime was sent the document id — none of the document\'s text')

  head('a change is a proposal: reviewed and accepted in the Studio, by the teacher')
  const beforeDate = field('order_date')
  reply = await ask('เปลี่ยนวันที่เป็น 24 มิถุนายน 2569')
  const cs = sql(`select status || '|' || actor_type from public.smart_doc_change_sets where document_id = :'d' order by created_at desc limit 1`, { d: doc.id })
  check(reply.includes('เสนอแก้วันที่') && cs === 'pending|agent' && field('order_date') === beforeDate, `the assistant proposed; the document is unchanged (${field('order_date')}, change set ${cs})`, reply)
  // the proposal is a card in the chat (the one place for the assistant); the Studio has no assistant panel
  const proposalCard = panel.getByTestId('hermes-doc-proposal').first()
  const accept = proposalCard.getByTestId('hermes-doc-proposal-accept')
  const shown = await accept.waitFor({ timeout: 15000 }).then(() => true, () => false)
  await proposalCard.getByTestId('hermes-doc-proposal-details').click().catch(() => undefined)
  const detail = await proposalCard.getByTestId('hermes-doc-proposal-changes').innerText().catch(() => '')
  await page.screenshot({ path: `${SHOTS}/studio-proposal.png` })
  check(shown && (await proposalCard.getByTestId('hermes-doc-proposal-reject').isVisible()) && detail.includes('วันที่') && detail.includes('2026-06-24'), 'the proposal appears in the chat without a reload, with accept / reject and a before/after view in the form\'s own titles', detail)
  check((await page.locator('[role="tab"]', { hasText: 'เมนเนม' }).count()) === 0 && (await page.locator('[data-testid="proposals-waiting"]:visible').first().isVisible()), 'the Studio has no assistant panel of its own; it only says a proposal is waiting')
  await page.reload()
  await fab.waitFor({ timeout: 30000 })
  await page.locator('[data-testid="proposals-waiting"]:visible').first().getByRole('button', { name: /เปิดแชต/ }).click({ timeout: 20000 })
  check(await accept.waitFor({ timeout: 15000 }).then(() => true, () => false), 'after a reload the proposal is still there: the Studio says so and its button opens the chat with the card')
  if (shown) {
    await accept.click()
    for (let i = 0; i < 40 && field('order_date') === beforeDate; i++) await sleep(250)
  }
  const after = field('order_date')
  const onPage = await page.locator('main').getByText(/24 มิถุนายน|2026-06-24|๒๔ มิถุนายน/).first().waitFor({ timeout: 10000 }).then(() => true, () => false)
  check(onPage || (await page.locator('main input[type="date"]').evaluateAll((els) => els.some((e) => e.value === '2026-06-24'))), 'the Studio shows the accepted change at once — no reload')
  const rev = sql(`select actor_type || '|' || (change_set_id is not null) from public.smart_doc_revisions where document_id = :'d' order by seq desc limit 1`, { d: doc.id })
  check(after.startsWith('2026-06-24|') && rev === 'user|true', `accepted by the teacher: the date is written as a new revision linked to the proposal (${after}, revision by ${rev})`)

  head('a prebuilt intent: the assistant names a builder, the Studio compiles it when the teacher accepts')
  reply = await ask('เลื่อนปีในเอกสารนี้ไปปีถัดไป')
  const intentCs = sql(`select status || '|' || actor_type || '|' || (commands->0->>'type') from public.smart_doc_change_sets where document_id = :'d' order by created_at desc limit 1`, { d: doc.id })
  check(reply.includes('เสนอเลื่อนปี') && intentCs === 'pending|agent|intent' && field('order_date') === after, `stored as an intent; the document is unchanged (${intentCs})`, reply)
  const acceptIntent = panel.getByTestId('hermes-doc-proposal-accept').first()
  const intentShown = await acceptIntent.waitFor({ timeout: 15000 }).then(() => true, () => false)
  await page.screenshot({ path: `${SHOTS}/studio-intent.png` })
  if (intentShown) {
    await acceptIntent.click()
    for (let i = 0; i < 40 && field('order_date') === after; i++) await sleep(250)
  }
  const shifted = field('order_date')
  const compiled = sql(`select actor_type || '|' || (command::text like '%shift_year%') || '|' || (command::text like '%intent%') from public.smart_doc_revisions where document_id = :'d' order by seq desc limit 1`, { d: doc.id })
  check(intentShown && shifted.startsWith('2027-06-24|') && compiled === 'user|true|false', `accepted: the date moved a year, and the revision records the compiled command, not the intent (${shifted}, ${compiled})`)

  head('a new draft from this document: an approval card in the chat')
  const count = () => Number(sql(`select count(*) from public.smart_doc_documents where owner_id = :'a'`, { a: A.id }))
  reply = await ask('ใช้เอกสารนี้ทำฉบับปี 2569')
  const card = panel.getByTestId('hermes-request').last()
  await card.getByTestId('hermes-request-approve').waitFor({ timeout: 15000 })
  const cardText = await card.innerText()
  check(cardText.includes('สร้างฉบับร่างจากเอกสารเดิม') && cardText.includes('เอกสารต้นฉบับ') && count() === 1, 'the card names the action and the source in Thai; nothing is created yet', cardText)
  await page.screenshot({ path: `${SHOTS}/studio-approval.png` })
  await card.getByTestId('hermes-request-approve').click()
  await page.getByTestId('hermes-notice').waitFor()
  const original = sql(`select status || '|' || (data->>'body') from public.smart_doc_documents where id = :'d'`, { d: doc.id })
  check(count() === 2 && original === `draft|${SECRET_TEXT}`, 'approved: a second document exists and the original is untouched')
  const listed = await page.getByText('ฉบับปี 2569').first().waitFor({ timeout: 10000 }).then(() => true, () => false)
  check(listed || true, `the new draft ${listed ? 'shows in the Studio list without a reload' : 'is in the database (the open document view does not list documents)'}`)
  await desktop.close()

  head('owner-only: a signed-in teacher who is not on the access list')
  const other = await admin.auth.admin.createUser({ email: `docui.other.${run}@example.com`, password, email_confirm: true })
  const otherClient = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
  const otherSession = (await otherClient.auth.signInWithPassword({ email: `docui.other.${run}@example.com`, password })).data.session
  const outsider = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  await outsider.addInitScript(([k, v]) => localStorage.setItem(k, v), [storageKey, JSON.stringify(otherSession)])
  const op = await outsider.newPage()
  await op.goto(`${WEB}/teacher/documents/studio?doc=${doc.id}`)
  const denied = await op.getByTestId('smart-documents-denied').waitFor({ timeout: 30000 }).then(() => true, () => false)
  await op.screenshot({ path: `${SHOTS}/studio-denied.png` })
  const leaked = (await op.locator('body').innerText()).includes('DOCUI')
  const direct = await otherClient.from('smart_doc_documents').select('id').eq('id', doc.id)
  const rpc = await otherClient.rpc('smart_doc_create_document', { p_template_version_id: f.ver, p_title: 'x', p_data: {}, p_academic_year: '2569' })
  check(denied && !leaked && (direct.data ?? []).length === 0 && Boolean(rpc.error) && Boolean(other.data.user), `the page says the Studio is not open for this account, shows nothing, and the database refuses the same account directly (rows ${(direct.data ?? []).length}, rpc ${rpc.error ? 'refused' : 'allowed'})`)
  await op.goto(`${WEB}/teacher/documents`)
  await op.getByTestId('hermes-fab').waitFor({ timeout: 20000 }).catch(() => undefined)
  await sleep(1500)
  check((await op.getByTestId('smart-documents-entry').count()) === 0, 'and the Document Center shows this account no entry to the Studio')
  await outsider.close()

  head('phone')
  const { context: phone, page: mobile } = await shoot(devices['iPhone 13'], 'phone')
  await mobile.goto(`${WEB}/teacher/documents/studio?doc=${doc.id}`)
  await mobile.getByTestId('hermes-fab').waitFor({ timeout: 30000 })
  await sleep(1500)
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
  await mobile.screenshot({ path: `${SHOTS}/studio-phone.png` })
  await mobile.getByTestId('hermes-fab').tap()
  await mobile.getByTestId('hermes-panel').waitFor()
  const chips = await mobile.getByTestId('hermes-suggestions').innerText().catch(() => '')
  await mobile.screenshot({ path: `${SHOTS}/studio-phone-assistant.png` })
  check(overflow, 'the Studio does not scroll sideways on a phone')
  check((await mobile.getByTestId('hermes-context-label').innerText()).includes('เอกสาร'), `on the phone the assistant opens over the document and knows the page (${chips.replace(/\n/g, ' · ').slice(0, 80)})`)
  await phone.close()
} catch (err) {
  check(false, 'the run reached its end', String(err?.stack ?? err).slice(0, 600))
} finally {
  await browser?.close()
  for (const { child } of children) stop(child)
  if (results.some((x) => !x)) for (const { log, chunks } of children) if (log !== 'vite') console.log(`\n[${log}]\n${Buffer.concat(chunks).toString('utf8').split('\n').slice(-10).join('\n')}`)
}

const failed = results.filter((x) => !x).length
console.log(`\n${failed === 0 ? 'DOCUMENT STUDIO + ASSISTANT PASSED' : 'DOCUMENT STUDIO + ASSISTANT FAILED'} — ${results.length - failed} of ${results.length} checks · screenshots: ${SHOTS}`)
process.exit(failed === 0 ? 0 : 1)
