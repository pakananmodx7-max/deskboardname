#!/usr/bin/env node
/**
 * เมนเนม as a secretary, end to end — DEV ONLY, synthetic data, no model.
 *
 *   Class N web app (Chromium) → hermes-gateway → queue → hermes-worker (session mode, as on
 *   Production) → fake-hermes.mjs + fake-author.mjs (scripted; calls hermes-agent for real)
 *   → hermes-agent 1.3.2 → proposal → the teacher accepts in the Document Studio → Word export
 *
 * Five situations: Father's Day (a whole conversation: plan, add a department, move people, add a
 * duty, then "make the order"), Mother's Day (memo), Wai Khru (official letter), Sports Day (order
 * at once), teaching documents (lesson plan and exam). All five built-in templates are used.
 * What a real model would understand or write is NOT tested here.
 *
 *   scripts/hermes-local-stack/up.sh hs256      (a fresh stack)
 *   (cd hermes-worker && npm run build)
 *   node scripts/hermes-local-stack/secretary-ui-it.mjs [screenshot-dir]
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')
const { chromium } = createRequire(import.meta.url)('playwright')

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

// ── fixtures: one teacher, one school, ten fictional staff in departments and learning areas ──
const run = Date.now()
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
const email = `sec.${run}@example.com`
const password = `local-${randomBytes(8).toString('hex')}`
const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
const client = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
const { data: signed } = await client.auth.signInWithPassword({ email, password })
const A = { id: created.data.user.id, client, session: signed.session }
const uid = () => crypto.randomUUID()
const school = uid()
const areas = { thai: uid(), math: uid() }
const units = { acad: uid(), general: uid() }
const STAFF = [
  ['นาย', 'สมมติ', 'ผู้นำ', 'ผู้อำนวยการโรงเรียน', null, null],
  ['นาง', 'สมมติ', 'รองหนึ่ง', 'รองผู้อำนวยการโรงเรียน', null, 'general'],
  ['นาง', 'ตัวอย่าง', 'ภาษาหนึ่ง', 'ครู', 'thai', 'acad'],
  ['นางสาว', 'ตัวอย่าง', 'ภาษาสอง', 'ครู', 'thai', 'acad'],
  ['นาย', 'ตัวอย่าง', 'คำนวณหนึ่ง', 'ครู', 'math', 'acad'],
  ['นาย', 'ตัวอย่าง', 'คำนวณสอง', 'ครู', 'math', 'general'],
  ['นาง', 'จำลอง', 'ทั่วไปหนึ่ง', 'ครู', null, 'general'],
  ['นาย', 'จำลอง', 'ทั่วไปสอง', 'ครู', null, 'general'],
  ['นางสาว', 'จำลอง', 'ทั่วไปสาม', 'ครูผู้ช่วย', null, null],
  ['นาย', 'จำลอง', 'ทั่วไปสี่', 'ครู', null, 'acad'],
].map(([prefix, first, last, position, area, unit], i) => ({ id: uid(), prefix, first, last, position, area, unit, sort: i, name: `${prefix}${first} ${last}` }))
const NAMES = new Set(STAFF.map((s) => s.name))
sql(
  `update public.hermes_settings set enabled = true, web_jobs_enabled = true;
   set session_replication_role = replica;
   insert into public.smart_doc_schools (id, name, current_academic_year) values (:'school', 'SEC: โรงเรียนสมมติวิทยา', 2569);
   insert into public.smart_doc_school_members (school_id, profile_id, role) values (:'school', :'a', 'school_admin');
   insert into public.smart_doc_learning_areas (id, school_id, name) values (:'thai', :'school', 'ภาษาไทย'), (:'math', :'school', 'คณิตศาสตร์');
   insert into public.smart_doc_org_units (id, school_id, name) values (:'acad', :'school', 'ฝ่ายบริหารวิชาการ'), (:'general', :'school', 'ฝ่ายบริหารทั่วไป');
   ${STAFF.map((s) => `insert into public.smart_doc_staff (id, school_id, prefix, first_name, last_name, position, learning_area_id, sort_order) values ('${s.id}', :'school', '${s.prefix}', '${s.first}', '${s.last}', '${s.position}', ${s.area ? `'${areas[s.area]}'` : 'null'}, ${s.sort});`).join('\n   ')}
   ${STAFF.filter((s) => s.unit).map((s) => `insert into public.smart_doc_staff_assignments (staff_id, org_unit_id, role_in_unit, is_primary) values ('${s.id}', '${units[s.unit]}', '', true);`).join('\n   ')}
   insert into public.smart_doc_school_signers (school_id, staff_id, role, signature_title, is_default) values (:'school', '${STAFF[0].id}', 'director', 'ผู้อำนวยการโรงเรียนสมมติวิทยา', true);
   insert into public.smart_doc_access (profile_id, note) values (:'a', 'test owner') on conflict do nothing;
   set session_replication_role = origin`,
  { school, a: A.id, ...areas, ...units },
)
execFileSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it', '-f', new URL('../../supabase/seeds/smart_doc_builtin_templates.sql', import.meta.url).pathname], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

const agent = async (body, headers = {}) => (await fetch(`${API}/functions/v1/hermes-agent`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: env.STACK_ANON_KEY, ...headers }, body: JSON.stringify(body) })).json()
const telegram = 6000000 + (run % 900000)
const code = (await A.client.rpc('agent_create_link_code', { p_telegram_user_id: telegram, p_label: 'SEC runtime' })).data[0].code
const { token } = await agent({ action: 'redeem_link_code', code, telegramUserId: telegram })
writeFileSync(`${STATE}/fake-hermes.json`, JSON.stringify({ agentUrl: `${API}/functions/v1/hermes-agent`, apikey: env.STACK_ANON_KEY, token, telegramId: telegram }), { mode: 0o600 })
rmSync(`${STATE}/fake-hermes-log.jsonl`, { force: true })
const runtimeLog = () => (existsSync(`${STATE}/fake-hermes-log.jsonl`) ? readFileSync(`${STATE}/fake-hermes-log.jsonl`, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])

const workerToken = randomBytes(32).toString('hex')
const runtimeKey = randomBytes(32).toString('hex')
sql(`select public.hermes_register_worker_for('SEC worker', :'h', :'a'::uuid)`, { h: createHash('sha256').update(workerToken).digest('hex'), a: A.id })
start('node', ['scripts/hermes-local-stack/fake-hermes.mjs'], { FAKE_HERMES_PORT: String(FAKE_PORT), HERMES_STACK_STATE: STATE, FAKE_HERMES_KEY: runtimeKey }, 'fake-hermes')
start('node', ['hermes-worker/dist/index.js', 'run'], { HERMES_GATEWAY_URL: `${API}/functions/v1/hermes-gateway`, HERMES_GATEWAY_PUBLIC_KEY: env.STACK_ANON_KEY, HERMES_WORKER_TOKEN: workerToken, HERMES_ADAPTER: 'api', HERMES_API_BASE_URL: `http://127.0.0.1:${FAKE_PORT}/v1`, HERMES_API_LOCAL_KEY: runtimeKey, HERMES_WORKER_STATE_DIR: `${STATE}/worker-sec`, HERMES_WORKER_HISTORY: 'session' }, 'worker')
start('npx', ['vite', '--port', '54996', '--strictPort', '--host', '127.0.0.1'], { VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY, VITE_ENABLE_SMART_DOCUMENTS: 'true' }, 'vite')
const storageKey = `sb-${new URL(API).hostname.split('.')[0]}-auth-token`

const docs = () => Number(sql(`select count(*) from public.smart_doc_documents where owner_id = :'a'`, { a: A.id }))
const latest = (category) => sql(`select d.id from public.smart_doc_documents d join public.smart_doc_template_versions v on v.id = d.template_version_id join public.smart_doc_templates t on t.id = v.template_id where d.owner_id = :'a' and t.category_key = :'c' order by d.created_at desc limit 1`, { a: A.id, c: category })
const docRow = (id, expr) => sql(`select ${expr} from public.smart_doc_documents where id = :'d'`, { d: id })
const data = (id) => JSON.parse(docRow(id, 'data::text'))
const pending = (id) => Number(sql(`select count(*) from public.smart_doc_change_sets where document_id = :'d' and status = 'pending'`, { d: id }))
const people = (groups) => groups.flatMap((g) => g.members ?? [])

let browser
try {
  let ready = false
  for (let i = 0; i < 120 && !ready; i++) {
    ready = await fetch(`${WEB}/`).then((r) => r.ok, () => false)
    if (!ready) await sleep(1000)
  }
  if (!ready) throw new Error('the dev server did not answer within 120 s (is port 54996 in use?)')
  browser = await chromium.launch()
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true })
  await context.addInitScript(([k, v]) => localStorage.setItem(k, v), [storageKey, JSON.stringify(A.session)])
  const page = await context.newPage()
  const fab = page.getByTestId('hermes-fab')
  const panel = page.getByTestId('hermes-panel')
  const thinking = page.getByTestId('hermes-thinking')
  const settle = async () => {
    await thinking.waitFor({ timeout: 15000 }).catch(() => undefined)
    await thinking.waitFor({ state: 'detached', timeout: 90000 })
  }
  const ask = async (text) => {
    if (!(await panel.isVisible())) await fab.click()
    await page.getByTestId('hermes-input').fill(text)
    await page.getByTestId('hermes-send').click()
    await settle()
    return panel.locator('[data-testid="hermes-message-assistant"], [data-testid="hermes-message-error"]').last().innerText()
  }
  const home = async () => {
    await page.goto(`${WEB}/teacher/dashboard`)
    await fab.waitFor({ timeout: 30000 })
    if (!(await panel.isVisible())) await fab.click()
    // each situation is its own conversation
    await page.getByRole('button', { name: /แชตใหม่|เริ่มใหม่|บทสนทนาใหม่/ }).first().click().catch(() => undefined)
  }
  /** approve the draft card; the assistant then goes on by itself and proposes the content */
  const approveAndFill = async (category) => {
    const card = panel.getByTestId('hermes-request').last()
    await card.getByTestId('hermes-request-approve').waitFor({ timeout: 15000 })
    const before = docs()
    await card.getByTestId('hermes-request-approve').click()
    await settle()
    await page.waitForFunction(() => (document.querySelector('[data-testid="hermes-notice"]')?.textContent ?? '').includes('ตรวจเนื้อหา'), null, { timeout: 30000 }).catch(() => undefined)
    const id = latest(category)
    const reply = await panel.locator('[data-testid="hermes-message-assistant"], [data-testid="hermes-message-error"]').last().innerText()
    return { id, made: docs() - before, reply }
  }
  const openFromNotice = async (id) => {
    await page.getByTestId('hermes-notice-link').click()
    await page.waitForURL(/\/teacher\/documents\/studio\?doc=/, { timeout: 15000 })
    return page.url().includes(id)
  }
  const acceptProposal = async (id, shot) => {
    if (!(await panel.isVisible())) await fab.click()
    const accept = panel.getByTestId('hermes-doc-proposal-accept').first()
    const shown = await accept.waitFor({ timeout: 20000 }).then(() => true, () => false)
    await page.screenshot({ path: `${SHOTS}/${shot}-proposal.png` })
    if (!shown) return false
    const before = docRow(id, 'head_seq')
    await accept.click()
    for (let i = 0; i < 60 && docRow(id, 'head_seq') === before; i++) await sleep(250)
    await sleep(800)
    await page.getByTestId('hermes-panel-close').click().catch(() => undefined)
    await page.screenshot({ path: `${SHOTS}/${shot}-accepted.png` })
    return docRow(id, 'head_seq') !== before
  }
  const exportDocx = async (name) => {
    const button = page.getByRole('button', { name: /Word|DOCX|\.docx/i }).first()
    if (!(await button.isVisible().catch(() => false))) {
      const menu = page.getByRole('button', { name: /ส่งออก|ดาวน์โหลด/ }).first()
      if (await menu.isVisible().catch(() => false)) await menu.click()
    }
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByRole('button', { name: /Word|DOCX|\.docx/i }).first().click().catch(() => page.getByRole('menuitem', { name: /Word|DOCX|\.docx/i }).first().click())])
    const file = `${SHOTS}/${name}.docx`
    await download.saveAs(file)
    const list = execFileSync('unzip', ['-l', file], { encoding: 'utf8' })
    const xml = execFileSync('unzip', ['-p', file, 'word/document.xml'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    // Word lays a name out in columns (first name · surname): compare without spaces
    return { isPackage: list.includes('[Content_Types].xml') && list.includes('word/document.xml'), text: xml.replace(/<[^>]+>/g, '').replace(/\s+/g, '') }
  }
  const lastRevision = (id) => sql(`select actor_type || '|' || (change_set_id is not null) from public.smart_doc_revisions where document_id = :'d' order by seq desc limit 1`, { d: id })

  // ════════ 1. Father's Day: a whole conversation ════════
  head('1. วันพ่อ — a short request becomes a plan with real people, choices and only the questions that matter')
  await home()
  const docsAtStart = docs()
  let reply = await ask('จะจัดงานวันพ่อ ช่วยจัดให้หน่อย')
  const named = STAFF.filter((s) => reply.includes(s.name)).length
  check(reply.includes('คณะกรรมการอำนวยการ') && reply.includes('คณะกรรมการฝ่ายพิธีการ') && reply.includes('หน้าที่') && reply.includes('ประธานกรรมการ') && named === STAFF.length, `the reply proposes departments, duties and roles with all ${STAFF.length} people from the directory (${named} named)`, reply.slice(0, 300))
  check(reply.includes('วันจัดงานและสถานที่') && reply.includes('ใช้ตามนี้') && reply.includes('ปรับฝ่ายหรือรายชื่อ') && reply.includes('กำหนดเองทั้งหมด'), 'it asks only for the date and the place, and offers three easy choices')
  check(docs() === docsAtStart && sql(`select count(*) from public.agent_action_requests where teacher_id = :'a'`, { a: A.id }) === '0', 'nothing was created and nothing waits for approval yet — it is a conversation')
  await page.screenshot({ path: `${SHOTS}/1-plan.png` })

  head('1. วันพ่อ — adjusting in the same conversation: add a department, move people, add a duty')
  reply = await ask('เพิ่มฝ่ายอาหารแล้วจัดคนให้ด้วย')
  check(reply.includes('คณะกรรมการฝ่ายอาหาร') && STAFF.some((s) => reply.includes(s.name)), 'a food department is added with people from the directory', reply)
  reply = await ask('เอาครูกลุ่มสาระภาษาไทยไปช่วยงานพิธีกร')
  check(reply.includes('นางตัวอย่าง ภาษาหนึ่ง') && reply.includes('นางสาวตัวอย่าง ภาษาสอง') && reply.includes('พิธีการ'), 'the Thai-language teachers are found by learning area and moved to the ceremony department', reply)
  reply = await ask('ย้ายครูจำลอง ทั่วไปสี่ไปฝ่ายสถานที่')
  check(reply.includes('นายจำลอง ทั่วไปสี่') && reply.includes('สถานที่'), 'one person is moved by name', reply)
  reply = await ask('ให้ฝ่ายสถานที่รับผิดชอบจัดโต๊ะ เก้าอี้ และเครื่องเสียง')
  check(reply.includes('จัดโต๊ะ เก้าอี้ และเครื่องเสียง'), 'a duty is added to a department', reply)
  reply = await ask('ย้ายครูที่ไม่มีอยู่จริงไปฝ่ายสถานที่')
  check(reply.includes('ไม่พบ'), 'a person who is not in the directory is not invented — the assistant asks', reply)
  check(docs() === docsAtStart, 'still no document: the teacher has not asked for one')

  head('1. วันพ่อ — "make the order": one approval, then the content goes in by itself')
  reply = await ask('จัดทำคำสั่งแต่งตั้งให้เลย')
  let r = await approveAndFill('official_order')
  const fatherId = r.id
  check(r.made === 1 && pending(fatherId) === 1 && !data(fatherId).subject, `one draft was created; its content waits as ONE proposal; the document is unchanged until accepted (${r.made} draft, ${pending(fatherId)} proposal)`, r.reply)
  check(r.reply.includes('ยังขาด') && r.reply.includes('วันที่'), 'the assistant says what it put in and what is still missing', r.reply)
  check(page.url().includes(fatherId), 'after the approval the Studio opened on the new draft by itself — the chat still open')
  // ── the page shows what the document WOULD be: marked, not saved ──
  const bar = page.locator('[data-testid="proposals-waiting"]:visible').first()
  await bar.waitFor({ timeout: 20000 })
  await page.locator('[data-proposed]:visible').first().waitFor({ timeout: 20000 }).catch(() => undefined)
  const marked = await page.locator('[data-proposed]:visible').allInnerTexts()
  await page.screenshot({ path: `${SHOTS}/1-father-preview.png` })
  check((await bar.innerText()).includes('ยังไม่บันทึก') && marked.some((t) => t.includes('วันพ่อแห่งชาติ')) && marked.some((t) => t.includes('ภาษาหนึ่ง')) && marked.some((t) => t.includes('จัดโต๊ะ')), `the page shows the proposed content at once, with the new text, names and duties marked (${marked.length} marks) — no button had to be pressed`)
  check((await page.locator('[data-proposed-field]:visible').count()) >= 3 && !data(fatherId).subject && docRow(fatherId, 'head_seq') === '2', 'the changed fields are marked in the form too; the stored document is still unchanged')
  await panel.getByTestId('hermes-doc-proposal-original').click()
  await page.waitForFunction(() => document.querySelectorAll('[data-proposed]').length === 0, null, { timeout: 10000 }).catch(() => undefined)
  const originalView = await page.locator('main').innerText()
  check((await page.locator('[data-proposed]').count()) === 0 && !originalView.includes('กตัญญูกตเวที'), '"ดูเอกสารเดิม" shows the stored document, without the proposal')
  await panel.getByTestId('hermes-doc-proposal-original').click()
  await page.locator('[data-proposed]:visible').first().waitFor({ timeout: 10000 }).catch(() => undefined)
  check((await page.locator('[data-proposed]:visible').count()) > 0, 'and back to the preview')
  const logged = await A.client.from('agent_activity_log').select('tool_name').in('tool_name', ['search_staff', 'get_document_outline', 'propose_document_changes'])
  check(new Set((logged.data ?? []).map((r) => r.tool_name)).size === 3, 'the steps the progress line names are real: the tool calls are recorded and readable by the teacher (and only by them)')
  check(await openFromNotice(fatherId), 'the link in the chat still leads to that draft')
  check(await acceptProposal(fatherId, '1-father'), 'the teacher sees the proposal in the Studio and accepts it')
  const onScreen = await page.locator('main').innerText()
  check(onScreen.includes('กตัญญูกตเวที') && (await page.locator('[role="tab"]', { hasText: 'เมนเนม' }).count()) === 0, 'the Studio shows the accepted content at once, without a reload — and has no assistant panel of its own')
  let d = data(fatherId)
  const byName = Object.fromEntries((d.groups ?? []).map((g) => [g.name, g]))
  check(String(d.subject).includes('วันพ่อแห่งชาติ') && String(d.rationale).length > 40 && d.activity?.name === 'กิจกรรมวันพ่อแห่งชาติ' && String(d.activity?.purpose).includes('กตัญญู'), 'the subject, the rationale, the activity and its objectives are in the document')
  check(Boolean(byName['คณะกรรมการฝ่ายอาหาร']) && (byName['คณะกรรมการฝ่ายพิธีการ']?.members ?? []).some((m) => m.name === 'นางตัวอย่าง ภาษาหนึ่ง') && (byName['คณะกรรมการฝ่ายสถานที่']?.members ?? []).some((m) => m.name === 'นายจำลอง ทั่วไปสี่') && (byName['คณะกรรมการฝ่ายสถานที่']?.duties ?? []).some((x) => x.text === 'จัดโต๊ะ เก้าอี้ และเครื่องเสียง'), 'everything agreed in the conversation is there: the food department, the moved people, the added duty')
  const everyone = people(d.groups)
  check(everyone.length >= STAFF.length && everyone.every((m) => NAMES.has(m.name) && m.staffId && m.personSource === 'directory' && m.role), `every one of the ${everyone.length} names is a person of the directory, with a role (none typed)`)
  check((byName['คณะกรรมการอำนวยการ']?.members ?? [])[0]?.position === 'ผู้อำนวยการโรงเรียน', 'positions come from the directory')
  check(!d.orderNumber && !d.issueDate && !d.activity?.startDate && !d.activity?.place, 'the order number, the dates and the place — which nobody gave — are left empty')
  check(lastRevision(fatherId) === 'user|true', `the change is the teacher's revision, linked to the proposal (${lastRevision(fatherId)})`)
  const fatherFile = await exportDocx('father-day').catch((err) => ({ error: String(err).slice(0, 200) }))
  check(fatherFile.isPackage && fatherFile.text.includes('วันพ่อแห่งชาติ') && fatherFile.text.includes('นางตัวอย่างภาษาหนึ่ง') && fatherFile.text.includes('จัดโต๊ะเก้าอี้และเครื่องเสียง'), 'the Word file holds the subject, the names and the duties', JSON.stringify(fatherFile).slice(0, 200))

  head('1. วันพ่อ — with the document open: a change goes into THIS document, no second document')
  const beforeChange = docs()
  reply = await ask('เปลี่ยนประธานฝ่ายอาหารเป็นครูตัวอย่าง คำนวณหนึ่ง')
  check(reply.includes('เสนอปรับในเอกสารแล้ว') && docs() === beforeChange && pending(fatherId) === 1, 'the change is a proposal on the open document; no new document was created', reply)
  check(await acceptProposal(fatherId, '1-father-change'), 'accepted in the Studio')
  d = data(fatherId)
  const food = (d.groups ?? []).find((g) => g.name === 'คณะกรรมการฝ่ายอาหาร')
  check(food?.members?.[0]?.name === 'นายตัวอย่าง คำนวณหนึ่ง' && food.members[0].role === 'ประธานกรรมการ' && (d.groups ?? []).length === Object.keys(byName).length && String(d.subject).includes('วันพ่อแห่งชาติ'), 'the new chair is in place; the other departments and the text are as they were')
  head('1. วันพ่อ — two instructions before accepting: one preview, the latest stands, nothing agreed is lost')
  reply = await ask('ให้ฝ่ายสถานที่รับผิดชอบเก็บอุปกรณ์หลังงาน')
  reply = await ask('ย้ายครูจำลอง ทั่วไปสาม ไปฝ่ายอาหาร')
  check(pending(fatherId) === 2, `two proposals wait on the same document (${pending(fatherId)})`)
  if (!(await panel.isVisible())) await fab.click()
  const cardText = await panel.getByTestId('hermes-doc-proposal').innerText()
  check((await panel.getByTestId('hermes-doc-proposal-item').count()) === 2 && cardText.includes('ถูกแทนที่') && cardText.includes('ยอมรับทั้งหมด'), 'ONE card lists both; the earlier one — fully covered by the later — is marked as replaced', cardText.slice(0, 300))
  const previewMarks = await page.locator('[data-proposed]:visible').allInnerTexts()
  check(previewMarks.some((t) => t.includes('เก็บอุปกรณ์หลังงาน')), 'the page preview holds the duty of the first instruction together with the move of the second')
  const seqBefore = Number(docRow(fatherId, 'head_seq'))
  await panel.getByTestId('hermes-doc-proposal-accept').click()
  for (let i = 0; i < 60 && pending(fatherId) > 0; i++) await sleep(250)
  d = data(fatherId)
  const place = (d.groups ?? []).find((g) => g.name === 'คณะกรรมการฝ่ายสถานที่')
  const foodNow = (d.groups ?? []).find((g) => g.name === 'คณะกรรมการฝ่ายอาหาร')
  check(pending(fatherId) === 0 && Number(docRow(fatherId, 'head_seq')) === seqBefore + 1 && (place?.duties ?? []).some((x) => x.text === 'เก็บอุปกรณ์หลังงาน') && (foodNow?.members ?? []).some((m) => m.name === 'นางสาวจำลอง ทั่วไปสาม'), 'accepted as previewed: one new revision (the latest proposal), the replaced one closed, and both instructions are in the document')
  check(sql(`select string_agg(status, ',' order by created_at) from public.smart_doc_change_sets where document_id = :'d'`, { d: fatherId }).endsWith('rejected,accepted'), 'the replaced proposal is closed as rejected — it can never be applied over the newer one later')
  await page.getByTestId('hermes-panel-close').click().catch(() => undefined)

  check(sql(`select count(*) from public.smart_doc_staff_assignments a join public.smart_doc_staff s on s.id = a.staff_id where s.school_id = :'school'`, { school }) === String(STAFF.filter((s) => s.unit).length), "the staff directory's own departments were not changed by any of this")

  // ════════ 2. Mother's Day: a memo ════════
  head("2. วันแม่ — a memo asking permission: created, written, accepted")
  await home()
  reply = await ask('ช่วยทำบันทึกข้อความขออนุญาตจัดกิจกรรมวันแม่')
  r = await approveAndFill('memo')
  await openFromNotice(r.id)
  check(r.made === 1 && (await acceptProposal(r.id, '2-mother')), 'one memo draft; the proposal is accepted in the Studio', r.reply)
  d = data(r.id)
  check(String(d.subject).includes('วันแม่แห่งชาติ') && d.to === 'ผู้อำนวยการโรงเรียน' && String(d.body).includes('กตัญญู') && d.department === 'SEC: โรงเรียนสมมติวิทยา' && !d.memoNumber, 'subject, addressee and body are written; the school name came from the registry; the memo number is empty')

  // ════════ 3. Wai Khru: an official letter ════════
  head('3. ไหว้ครู — an official letter of invitation')
  await home()
  reply = await ask('ช่วยทำหนังสือเชิญร่วมพิธีไหว้ครู')
  r = await approveAndFill('official_letter')
  await openFromNotice(r.id)
  check(r.made === 1 && (await acceptProposal(r.id, '3-waikhru')), 'one letter draft; the proposal is accepted in the Studio', r.reply)
  d = data(r.id)
  check(String(d.subject).includes('พิธีไหว้ครู') && String(d.body).includes('ขอเรียนเชิญ') && !d.letterNumber && !d.to, 'subject and body are written; the letter number and the addressee nobody named are empty')

  // ════════ 4. Sports Day: the order at once ════════
  head('4. กีฬาสี — "make the order now": no questions, committees proposed from the directory')
  await home()
  reply = await ask('ช่วยทำคำสั่งแต่งตั้งกรรมการกีฬาสี จัดทำคำสั่งให้เลย')
  r = await approveAndFill('official_order')
  await openFromNotice(r.id)
  check(r.made === 1 && r.id !== fatherId && (await acceptProposal(r.id, '4-sports')), 'a second order draft (its own document); the proposal is accepted', r.reply)
  d = data(r.id)
  const sportPeople = people(d.groups ?? [])
  check(String(d.subject).includes('กีฬาสี') && (d.groups ?? []).some((g) => g.name === 'คณะกรรมการฝ่ายจัดการแข่งขัน') && sportPeople.length === STAFF.length && sportPeople.every((m) => NAMES.has(m.name) && m.staffId), `committees for a sports day with ${sportPeople.length} directory people`)
  const sportFile = await exportDocx('sports-day').catch((err) => ({ error: String(err).slice(0, 200) }))
  check(sportFile.isPackage && sportFile.text.includes('กีฬาสี'), 'it exports as a Word file')

  // ════════ 5. Teaching documents ════════
  head('5. เอกสารการเรียนการสอน — a lesson plan and an exam from one sentence each')
  await home()
  reply = await ask('ช่วยทำแผนการสอน')
  check(reply.includes('วิชา') && reply.includes('ระดับชั้น') && docs() === docsAtStart + 4, 'without a subject the assistant asks only for what it needs — and creates nothing', reply)
  reply = await ask('ช่วยทำแผนการสอน วิชาการงานอาชีพ ม.3 เรื่อง ความปลอดภัยในงานช่างไม้')
  r = await approveAndFill('lesson_plan')
  await openFromNotice(r.id)
  check(r.made === 1 && (await acceptProposal(r.id, '5-lesson')), 'one lesson plan draft; the proposal is accepted', r.reply)
  d = data(r.id)
  check(d.topic === 'ความปลอดภัยในงานช่างไม้' && String(d.objectiveK ?? '').includes('อธิบายหลักการ'), `the plan has its topic and objectives (${d.topic})`)
  await home()
  reply = await ask('ช่วยทำข้อสอบ วิชาการงานอาชีพ ม.3 เรื่อง ความปลอดภัยในงานช่างไม้')
  r = await approveAndFill('exam')
  await openFromNotice(r.id)
  check(r.made === 1 && (await acceptProposal(r.id, '5-exam')), 'one exam draft; the proposal is accepted', r.reply)
  const items = sql(`select count(*) || '|' || count(*) filter (where (i->>'answer') is not null) from public.smart_doc_documents d, jsonb_array_elements(d.data->'parts') p, jsonb_array_elements(p->'items') i where d.id = :'d'`, { d: r.id })
  check(items === '2|2', `the exam holds the two questions with their answers (${items})`)

  head('what was and was not done')
  check(docs() === docsAtStart + 6, `six documents in all: two orders, a memo, a letter, a lesson plan, an exam (${docs() - docsAtStart})`)
  check(sql(`select count(*) from public.agent_action_requests where teacher_id = :'a' and tool_name <> 'create_document_from_template'`, { a: A.id }) === '0', 'no other kind of write was requested — no classroom data was touched')
  check(sql(`select count(*) from public.smart_doc_revisions r join public.smart_doc_documents d on d.id = r.document_id where d.owner_id = :'a' and r.actor_type <> 'user'`, { a: A.id }) === '0', "every revision of every document is the teacher's — the assistant only proposed")
  const sessionsUsed = new Set(runtimeLog().map((e) => e.session)).size
  check(sessionsUsed >= 5, `each situation ran in its own runtime session (${sessionsUsed})`)
  await context.close()
} catch (err) {
  check(false, 'the run reached its end', String(err?.stack ?? err).slice(0, 700))
} finally {
  await browser?.close()
  for (const { child } of children) stop(child)
  if (results.some((x) => !x)) for (const { log, chunks } of children) if (log !== 'vite') console.log(`\n[${log}]\n${Buffer.concat(chunks).toString('utf8').split('\n').slice(-12).join('\n')}`)
}

const failed = results.filter((x) => !x).length
console.log(`\n${failed === 0 ? 'SECRETARY END TO END PASSED' : 'SECRETARY END TO END FAILED'} — ${results.length - failed} of ${results.length} checks · screenshots: ${SHOTS}`)
process.exit(failed === 0 ? 0 : 1)
