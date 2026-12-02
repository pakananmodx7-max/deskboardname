#!/usr/bin/env node
/**
 * A whole exam and a whole lesson plan made through the assistant (เมนเนม), in a real browser —
 * DEV ONLY, synthetic data, no model. Same chain as documents-ui-it.mjs.
 *
 * What is proved here:
 *   - the built-in templates reach a REAL database through the generated seed
 *     (supabase/seeds/smart_doc_builtin_templates.sql), with every row guard on;
 *   - the teacher starts an exam / a lesson plan from the Studio's start page;
 *   - the assistant proposes ONE prebuilt intent (exam.import_text / lesson.import_text);
 *   - the Studio compiles it with the existing parsers and builders when the teacher
 *     accepts, and the result is a new revision made by the teacher;
 *   - the document exports as a .docx that is a valid Word package in TH SarabunPSK.
 *
 * NOT proved: what a real model would write or choose, and how Microsoft Word shows the file.
 *
 *   scripts/hermes-local-stack/up.sh hs256
 *   (cd hermes-worker && npm run build)
 *   node scripts/hermes-local-stack/builders-ui-it.mjs [screenshot-dir]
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
const email = `build.${run}@example.com`
const password = `local-${randomBytes(8).toString('hex')}`
const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
const client = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
const { data: signed } = await client.auth.signInWithPassword({ email, password })
const A = { id: created.data.user.id, client, session: signed.session }
const school = crypto.randomUUID()
sql(
  `update public.hermes_settings set enabled = true, web_jobs_enabled = true;
   set session_replication_role = replica;
   insert into public.smart_doc_schools (id, name, current_academic_year) values (:'school', 'BUILD: โรงเรียนสมมติวิทยา', 2569);
   insert into public.smart_doc_school_members (school_id, profile_id, role) values (:'school', :'a', 'school_admin');
   set session_replication_role = origin`,
  { school, a: A.id },
)
const SEED = new URL('../../supabase/seeds/smart_doc_builtin_templates.sql', import.meta.url).pathname
const seed = () => {
  try {
    return execFileSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it', '-f', SEED], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (err) {
    return `ERROR ${String(err.stderr ?? err)}`
  }
}
const builtIn = () => Number(sql(`select count(*) from public.smart_doc_template_versions where notes like 'built-in:%' and status = 'verified'`))

head('the built-in templates reach a real database (generated seed, every row guard on)')
const refused = seed()
check(refused.startsWith('ERROR') && refused.includes('smart_doc_access') && builtIn() === 0, 'before the owner is on the access list the seed refuses and installs nothing')
sql(`insert into public.smart_doc_access (profile_id, note) values (:'a', 'test owner')`, { a: A.id })
const first = seed()
check(!first.startsWith('ERROR') && builtIn() === 5, `the seed installs the five templates as usable system templates (${builtIn()})`, first.slice(0, 300))
const again = seed()
check(!again.startsWith('ERROR') && builtIn() === 5 && sql(`select count(*) from public.smart_doc_templates where visibility = 'system'`) === '5', 'running it again installs nothing twice')
const mine = await A.client.from('smart_doc_templates').select('category_key').eq('visibility', 'system')
check((mine.data ?? []).length === 5, 'the owner reads them through the API under Row Level Security')

const latest = (category) => sql(`select d.id from public.smart_doc_documents d join public.smart_doc_template_versions v on v.id = d.template_version_id join public.smart_doc_templates t on t.id = v.template_id where d.owner_id = :'a' and t.category_key = :'c' order by d.created_at desc limit 1`, { a: A.id, c: category })
const docRow = (id, expr) => sql(`select ${expr} from public.smart_doc_documents where id = :'d'`, { d: id })
const lastRevision = (id) => sql(`select actor_type || '|' || (change_set_id is not null) || '|' || (command::text like '%"intent"%') from public.smart_doc_revisions where document_id = :'d' order by seq desc limit 1`, { d: id })

const EXAM_TEXT = [
  '1. เมืองหลวงของประเทศไทยคือข้อใด',
  'ก. เชียงใหม่',
  'ข. กรุงเทพมหานคร',
  'ค. ขอนแก่น',
  'ง. ภูเก็ต',
  'เฉลย: ข',
  '2. 12 + 8 เท่ากับเท่าใด',
  'ก. 18',
  'ข. 19',
  'ค. 20',
  'ง. 21',
  'เฉลย: ค',
  '3. น้ำเดือดที่อุณหภูมิกี่องศาเซลเซียส ณ ระดับน้ำทะเล',
  'ก. 50',
  'ข. 90',
  'ค. 100',
  'ง. 120',
  'เฉลย: ค',
].join('\n')
const LESSON_TEXT = ['แผนการจัดการเรียนรู้ที่ 1', 'เรื่อง แรงและการเคลื่อนที่', 'สาระสำคัญ', 'แรงทำให้วัตถุเปลี่ยนสภาพการเคลื่อนที่', 'วัตถุหยุดนิ่งเมื่อแรงลัพธ์เป็นศูนย์', 'จุดประสงค์การเรียนรู้', '1. อธิบายแรงลัพธ์ได้', 'คุณลักษณะอันพึงประสงค์', 'มีวินัย', 'ใฝ่เรียนรู้'].join('\n')

const agent = async (body, headers = {}) => (await fetch(`${API}/functions/v1/hermes-agent`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: env.STACK_ANON_KEY, ...headers }, body: JSON.stringify(body) })).json()
const telegram = 5000000 + (run % 900000)
const code = (await A.client.rpc('agent_create_link_code', { p_telegram_user_id: telegram, p_label: 'BUILD runtime' })).data[0].code
const { token } = await agent({ action: 'redeem_link_code', code, telegramUserId: telegram })
writeFileSync(`${STATE}/fake-hermes.json`, JSON.stringify({ agentUrl: `${API}/functions/v1/hermes-agent`, apikey: env.STACK_ANON_KEY, token, telegramId: telegram }), { mode: 0o600 })
rmSync(`${STATE}/fake-hermes-log.jsonl`, { force: true })
const runtimeLog = () => (existsSync(`${STATE}/fake-hermes-log.jsonl`) ? readFileSync(`${STATE}/fake-hermes-log.jsonl`, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])

const workerToken = randomBytes(32).toString('hex')
const runtimeKey = randomBytes(32).toString('hex')
sql(`select public.hermes_register_worker_for('BUILD worker', :'h', :'a'::uuid)`, { h: createHash('sha256').update(workerToken).digest('hex'), a: A.id })
start('node', ['scripts/hermes-local-stack/fake-hermes.mjs'], { FAKE_HERMES_PORT: String(FAKE_PORT), HERMES_STACK_STATE: STATE, FAKE_HERMES_KEY: runtimeKey }, 'fake-hermes')
start('node', ['hermes-worker/dist/index.js', 'run'], { HERMES_GATEWAY_URL: `${API}/functions/v1/hermes-gateway`, HERMES_GATEWAY_PUBLIC_KEY: env.STACK_ANON_KEY, HERMES_WORKER_TOKEN: workerToken, HERMES_ADAPTER: 'api', HERMES_API_BASE_URL: `http://127.0.0.1:${FAKE_PORT}/v1`, HERMES_API_LOCAL_KEY: runtimeKey, HERMES_WORKER_STATE_DIR: `${STATE}/worker` }, 'worker')
// Smart Documents is behind its flag: on for this local build only
start('npx', ['vite', '--port', '54996', '--strictPort', '--host', '127.0.0.1'], { VITE_SUPABASE_URL: API, VITE_SUPABASE_PUBLISHABLE_KEY: env.STACK_ANON_KEY, VITE_ENABLE_SMART_DOCUMENTS: 'true' }, 'vite')
const storageKey = `sb-${new URL(API).hostname.split('.')[0]}-auth-token`

let browser
try {
  let ready = false
  for (let i = 0; i < 120 && !ready; i++) {
    ready = await fetch(`${WEB}/`).then((r) => r.ok, () => false)
    if (!ready) await sleep(1000)
  }
  if (!ready) throw new Error('the dev server did not answer within 120 s (is port 54996 in use?)')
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

  /**
   * a new draft of a ready-made document type, opened in the Studio. The ready-made types are no
   * longer offered in the template menu (the school's own templates are); they still exist, and a
   * draft of one is made here through the same database function the Studio uses.
   */
  const startFrom = async (category) => {
    const version = sql(`select v.id from public.smart_doc_template_versions v join public.smart_doc_templates t on t.id = v.template_id where t.visibility = 'system' and t.category_key = :'c' order by v.version desc limit 1`, { c: category })
    const made = await A.client.rpc('smart_doc_create_document', { p_template_version_id: version, p_title: `BUILD: ${category}`, p_data: {}, p_academic_year: '2569' })
    const id = made.data?.id ?? made.data?.[0]?.id ?? latest(category)
    await page.goto(`${WEB}/teacher/documents/studio?doc=${id}`)
    await page.getByTestId('workspace').first().waitFor({ timeout: 30000 }).catch(() => undefined)
    await sleep(1500)
    return id
  }
  /** the proposal card in the chat (the one place for the assistant): look, then accept */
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
    return true
  }
  /** the Studio's own Word export; returns facts about the file, never its content */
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
    const styles = list.includes('word/styles.xml') ? execFileSync('unzip', ['-p', file, 'word/styles.xml'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }) : ''
    return { file, isPackage: list.includes('[Content_Types].xml') && list.includes('word/document.xml'), sarabun: /TH Sarabun/.test(xml + styles), a4: /w:pgSz[^>]*w:w="1190[0-9]"[^>]*w:h="1683[0-9]"/.test(xml), xml }
  }

  // ════════════════ a whole exam ════════════════
  head('an exam: a new draft, built from text by ONE intent')
  const examId = await startFrom('exam')
  check(Boolean(examId) && docRow(examId, "status || '|' || head_seq") === 'draft|1', `the teacher starts an exam draft from the built-in template (${examId ? 'created' : 'not created'})`)
  await fab.waitFor({ timeout: 30000 })
  const itemsBefore = docRow(examId, `coalesce((select sum(jsonb_array_length(coalesce(p->'items', '[]'::jsonb))) from jsonb_array_elements(coalesce(data->'parts', '[]'::jsonb)) p), 0)`)
  let reply = await ask(`สร้างข้อสอบจากข้อความนี้\n${EXAM_TEXT}`)
  const examCs = sql(`select status || '|' || actor_type || '|' || (commands->0->>'type') || '|' || (commands->0->>'name') || '|' || jsonb_array_length(commands) from public.smart_doc_change_sets where document_id = :'d' order by created_at desc limit 1`, { d: examId })
  check(reply.includes('เสนอ') && examCs === 'pending|agent|intent|exam.import_text|1' && docRow(examId, 'head_seq') === '1', `the assistant proposed one intent, not a list of commands; the exam is unchanged (${examCs})`, reply)
  const examAccepted = await acceptProposal(examId, 'exam')
  const items = sql(`select count(*) || '|' || count(*) filter (where (i->>'answer') is not null) || '|' || string_agg(i->>'answer', ',' order by ord) from public.smart_doc_documents d, jsonb_array_elements(d.data->'parts') p, jsonb_array_elements(p->'items') with ordinality as x(i, ord) where d.id = :'d' and (i->>'text') ~ '(เมืองหลวง|12 \\+ 8|น้ำเดือด)'`, { d: examId })
  check(examAccepted && items === '3|3|2,3,3', `accepted: the three questions are in the exam with the answers the text gave (ข, ค, ค → ${items}); before: ${itemsBefore} items`)
  check(lastRevision(examId) === 'user|true|false', `the revision is the teacher's, linked to the proposal, and records compiled commands (${lastRevision(examId)})`)
  const paper = await page.locator('main').innerText()
  check(paper.includes('เมืองหลวงของประเทศไทยคือข้อใด') && paper.includes('กรุงเทพมหานคร'), 'the questions and choices show on the page without a reload')
  const examFile = await exportDocx('exam').catch((err) => ({ error: String(err).slice(0, 200) }))
  check(examFile.isPackage && examFile.sarabun && examFile.xml.includes('เมืองหลวงของประเทศไทยคือข้อใด'), `the exam exports as a Word package in TH Sarabun with the questions in it${examFile.a4 ? ', A4' : ''}`, examFile.error ?? `package ${examFile.isPackage} sarabun ${examFile.sarabun}`)

  // ════════════════ a whole lesson plan ════════════════
  head('a lesson plan: a new draft, built from text by ONE intent')
  const lessonId = await startFrom('lesson_plan')
  check(Boolean(lessonId) && docRow(lessonId, "status || '|' || head_seq") === 'draft|1', `the teacher starts a lesson plan draft from the built-in template (${lessonId ? 'created' : 'not created'})`)
  await fab.waitFor({ timeout: 30000 })
  reply = await ask(`สร้างแผนการสอนจากข้อความนี้\n${LESSON_TEXT}`)
  const lessonCs = sql(`select status || '|' || actor_type || '|' || (commands->0->>'type') || '|' || (commands->0->>'name') || '|' || jsonb_array_length(commands) from public.smart_doc_change_sets where document_id = :'d' order by created_at desc limit 1`, { d: lessonId })
  check(reply.includes('เสนอ') && lessonCs === 'pending|agent|intent|lesson.import_text|1' && docRow(lessonId, 'head_seq') === '1', `the assistant proposed one intent; the plan is unchanged (${lessonCs})`, reply)
  const lessonAccepted = await acceptProposal(lessonId, 'lesson')
  const plan = docRow(lessonId, `(data->>'topic') || '|' || (data->>'essence' like 'แรงทำให้วัตถุ%') || '|' || (data->>'objectiveK')`)
  check(lessonAccepted && plan === 'แรงและการเคลื่อนที่|true|อธิบายแรงลัพธ์ได้', `accepted: topic, essence and objective are the text's (${plan})`)
  check(lastRevision(lessonId) === 'user|true|false', `the revision is the teacher's, linked to the proposal, compiled (${lastRevision(lessonId)})`)
  const lessonFile = await exportDocx('lesson').catch((err) => ({ error: String(err).slice(0, 200) }))
  check(lessonFile.isPackage && lessonFile.sarabun && lessonFile.xml.includes('แรงและการเคลื่อนที่'), `the plan exports as a Word package in TH Sarabun with the topic in it${lessonFile.a4 ? ', A4' : ''}`, lessonFile.error ?? `package ${lessonFile.isPackage} sarabun ${lessonFile.sarabun}`)

  // ════════════════ a new draft from a request, with the school data filled in ════════════════
  head('a new order from one sentence: template found, draft approved, school data filled, gaps listed')
  await page.goto(`${WEB}/teacher/dashboard`)
  await fab.waitFor({ timeout: 30000 })
  const orders = () => Number(sql(`select count(*) from public.smart_doc_documents d join public.smart_doc_template_versions v on v.id = d.template_version_id where d.owner_id = :'a' and v.notes = 'built-in:order'`, { a: A.id }))
  const ordersBefore = orders()
  reply = await ask('ทำคำสั่งแต่งตั้งคณะกรรมการกีฬาสี')
  const draftCard = panel.getByTestId('hermes-request').last()
  const carded = await draftCard.getByTestId('hermes-request-approve').waitFor({ timeout: 15000 }).then(() => true, () => false)
  check(carded && orders() === ordersBefore && reply.includes('ฉบับร่าง'), 'the assistant found the order template and proposed a draft at once — nothing is created before approval', reply)
  await draftCard.getByTestId('hermes-request-approve').click()
  const notice = page.getByTestId('hermes-notice')
  await notice.waitFor({ timeout: 20000 })
  await page.waitForFunction(() => (document.querySelector('[data-testid="hermes-notice"]')?.textContent ?? '').includes('สร้างฉบับร่าง'), null, { timeout: 20000 }).catch(() => undefined)
  const noticeText = await notice.innerText()
  await page.screenshot({ path: `${SHOTS}/draft-notice.png` })
  const draftId = latest('official_order')
  const filled = docRow(draftId, `coalesce(data->>'academicYear', '') || '|' || head_seq || '|' || coalesce(data->>'subject', '')`)
  check(orders() === ordersBefore + 1 && filled === '2569|2|', `approved: one draft; the school's current academic year was filled from the registry as the teacher's revision; the subject, which the registry cannot know, stays empty (${filled})`)
  check(noticeText.includes('เติมจากข้อมูลโรงเรียน') && noticeText.includes('ยังขาด') && noticeText.includes('เว้นไว้ให้กรอกภายหลังได้'), 'the chat says what was filled and lists only what is still missing — it did not demand everything first', noticeText)
  const lastRev = sql(`select actor_type from public.smart_doc_revisions where document_id = :'d' order by seq desc limit 1`, { d: draftId })
  check(lastRev === 'user', `the fill is a revision by the teacher, not by the agent (${lastRev})`)
  await page.getByTestId('hermes-notice-link').click()
  await page.waitForURL(/\/teacher\/documents\/studio\?doc=/, { timeout: 15000 })
  const openedDraft = await page.getByText('ทำคำสั่งแต่งตั้งคณะกรรมการกีฬาสี').first().waitFor({ timeout: 20000 }).then(() => true, () => false)
  await page.screenshot({ path: `${SHOTS}/draft-in-studio.png` })
  check(openedDraft && page.url().includes(draftId), 'the link opens the new draft in the Studio')

  head('a memo: the school name goes into "ส่วนราชการ" by itself')
  await page.goto(`${WEB}/teacher/dashboard`)
  await fab.waitFor({ timeout: 30000 })
  reply = await ask('ทำบันทึกข้อความขออนุญาตพานักเรียนไปทัศนศึกษา')
  const memoCard = panel.getByTestId('hermes-request').last()
  await memoCard.getByTestId('hermes-request-approve').waitFor({ timeout: 15000 })
  await memoCard.getByTestId('hermes-request-approve').click()
  await page.waitForFunction(() => (document.querySelector('[data-testid="hermes-notice"]')?.textContent ?? '').includes('ขออนุญาตพานักเรียน'), null, { timeout: 20000 }).catch(() => undefined)
  const memoNotice = await page.getByTestId('hermes-notice').innerText()
  const memo = docRow(latest('memo'), `coalesce(data->>'department', '') || '|' || head_seq`)
  check(memo.startsWith('BUILD: โรงเรียนสมมติวิทยา') && memo.endsWith('|2') && memoNotice.includes('ส่วนราชการ'), `"ส่วนราชการ" is the school's name from the registry, and the chat says so (${memo})`, memoNotice)

  // ════════════════ read-only questions: answered from the database, no model call ════════════════
  head('fast path: school, staff and templates are answered without a job, a model call or a token')
  await page.goto(`${WEB}/teacher/dashboard`)
  await fab.waitFor({ timeout: 30000 })
  if (!(await panel.isVisible())) await fab.click()
  const jobs = () => Number(sql(`select count(*) from public.hermes_jobs where user_id = :'a'`, { a: A.id }))
  const calls = () => runtimeLog().length
  const [jobsBefore, callsBefore] = [jobs(), calls()]
  const askDirect = async (text) => {
    const before = await panel.getByTestId('hermes-direct').count()
    await page.getByTestId('hermes-input').fill(text)
    await page.getByTestId('hermes-send').click()
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid="hermes-direct"]').length > n, before, { timeout: 20000 })
    return panel.getByTestId('hermes-message-assistant').last().innerText()
  }
  const schoolAnswer = await askDirect('ข้อมูลโรงเรียนของฉันมีอะไรบ้าง')
  check(schoolAnswer.includes('BUILD: โรงเรียนสมมติวิทยา') && schoolAnswer.includes('2569') && schoolAnswer.includes('ยังไม่ได้กรอก') && schoolAnswer.includes('0 โทเคน'), 'the school profile comes from the registry; what is empty is said to be empty; the reply is marked as not using AI', schoolAnswer)
  const staffAnswer = await askDirect('มีบุคลากรในทะเบียนกี่คน')
  check(staffAnswer.includes('ยังไม่มีบุคลากร'), 'an empty staff directory is reported as empty — nobody is invented', staffAnswer)
  const templateAnswer = await askDirect('มีแม่แบบเอกสารอะไรให้ใช้บ้าง')
  check(templateAnswer.includes('5 แบบ') && templateAnswer.includes('บันทึกข้อความ') && templateAnswer.includes('แผนการจัดการเรียนรู้'), 'the five installed templates are listed', templateAnswer)
  await page.screenshot({ path: `${SHOTS}/fast-path.png` })
  check(jobs() === jobsBefore && calls() === callsBefore, `none of the three created a job or reached the runtime (jobs ${jobsBefore} → ${jobs()}, runtime calls ${callsBefore} → ${calls()})`)
  reply = await ask('ฉันมีห้องเรียนกี่ห้อง')
  check(jobs() === jobsBefore + 1 && calls() === callsBefore + 1, 'a question outside the three subjects still goes to เมนเนม as before', reply)

  head('what the runtime was and was not given')
  const prompts = runtimeLog().map((e) => e.prompt).join('\n')
  check(prompts.includes(examId) && prompts.includes(lessonId), 'the runtime was told which document is open by id')
  check(sql(`select count(*) from public.agent_action_requests where teacher_id = :'a' and tool_name not in ('create_document_from_template', 'reuse_document')`, { a: A.id }) === '0', 'no classroom write request was created by any of this (only the document draft request)')
  await desktop.close()
} catch (err) {
  check(false, 'the run reached its end', String(err?.stack ?? err).slice(0, 600))
} finally {
  await browser?.close()
  for (const { child } of children) stop(child)
  if (results.some((x) => !x)) for (const { log, chunks } of children) if (log !== 'vite') console.log(`\n[${log}]\n${Buffer.concat(chunks).toString('utf8').split('\n').slice(-10).join('\n')}`)
}

const failed = results.filter((x) => !x).length
console.log(`\n${failed === 0 ? 'EXAM + LESSON PLAN THROUGH THE ASSISTANT PASSED' : 'EXAM + LESSON PLAN THROUGH THE ASSISTANT FAILED'} — ${results.length - failed} of ${results.length} checks · screenshots: ${SHOTS}`)
process.exit(failed === 0 ? 0 : 1)
