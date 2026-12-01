#!/usr/bin/env node
/**
 * The assistant's document tools — real integration, DEV ONLY, synthetic data, no model.
 *
 * hermes-agent (Deno, as committed) against real Auth and PostgREST with the
 * Smart Documents migrations (0034–0036) applied. Every call is shaped like
 * the runtime's own: Authorization: Bearer cna_… + X-Telegram-User-Id.
 *
 *   scripts/hermes-local-stack/up.sh hs256
 *   node scripts/hermes-local-stack/documents-it.mjs
 */
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const requireApp = createRequire(new URL('../../package.json', import.meta.url))
const { createClient } = requireApp('@supabase/supabase-js')

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const env = Object.fromEntries(
  readFileSync(`${STATE}/stack.env`, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 2, -1)]),
)
const API = env.STACK_API_URL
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

// ── fixtures ─────────────────────────────────────────────────────────
const run = Date.now()
const admin = createClient(API, env.STACK_SERVICE_KEY, { auth: { persistSession: false } })
async function teacher(name) {
  const email = `docs.${name}.${run}@example.com`
  const password = `local-${randomBytes(8).toString('hex')}`
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  const client = createClient(API, env.STACK_ANON_KEY, { auth: { persistSession: false } })
  const { data } = await client.auth.signInWithPassword({ email, password })
  return { id: created.data.user.id, client, session: data.session }
}
const A = await teacher('a')
const B = await teacher('b')
const id = () => crypto.randomUUID()
const f = { tpl: id(), ver: id(), draftVer: id(), school: id(), schoolB: id(), area: id(), s1: id(), s2: id(), sB: id() }
// fixtures are written past the row guards (they need a signed-in author); everything the tools do goes through them
sql(
  `set session_replication_role = replica;
   insert into public.smart_doc_templates (id, owner_id, category_key, name, description, visibility) values (:'tpl', :'a', 'official_order', 'DOCS: คำสั่งแต่งตั้งคณะกรรมการ', 'แม่แบบทดสอบ', 'private');
   insert into public.smart_doc_template_versions (id, template_id, version, status, field_schema, created_by, verified_by, verified_at) values
     (:'ver', :'tpl', 1, 'verified', '{"type":"object","properties":{"subject":{"type":"string"},"order_date":{"type":"string"},"academic_year":{"type":"string"},"members":{"type":"array","items":{"type":"object","properties":{"name":{"type":"string"},"role":{"type":"string"}}}}}}'::jsonb, :'a', :'a', now()),
     (:'draftVer', :'tpl', 2, 'draft', '{"type":"object","properties":{}}'::jsonb, :'a', null, null);
   insert into public.smart_doc_schools (id, name, affiliation, current_academic_year) values (:'school', 'DOCS: โรงเรียนสมมติวิทยา', 'สพม.สมมติ', 2569), (:'schoolB', 'DOCS: โรงเรียนของครู B', 'สพม.อื่น', 2569);
   insert into public.smart_doc_school_members (school_id, profile_id, role) values (:'school', :'a', 'school_admin'), (:'schoolB', :'b', 'school_admin');
   insert into public.smart_doc_learning_areas (id, school_id, name) values (:'area', :'school', 'ภาษาไทย');
   insert into public.smart_doc_staff (id, school_id, prefix, first_name, last_name, position, academic_standing, learning_area_id) values
     (:'s1', :'school', 'นาย', 'สมมติ', 'ผู้อำนวยการ', 'ผู้อำนวยการโรงเรียน', 'ชำนาญการพิเศษ', null),
     (:'s2', :'school', 'นาง', 'ตัวอย่าง', 'ครูภาษาไทย', 'ครู', 'ชำนาญการ', :'area'),
     (:'sB', :'schoolB', 'นาย', 'ของโรงเรียนอื่น', 'ห้ามเห็น', 'ครู', null, null);
   insert into public.smart_doc_access (profile_id, note) values (:'a', 'test owner'), (:'b', 'second listed teacher');
   insert into public.smart_doc_school_signers (school_id, staff_id, role, signature_title, is_default) values (:'school', :'s1', 'director', 'ผู้อำนวยการโรงเรียนสมมติวิทยา', true);
   set session_replication_role = origin`,
  { ...f, a: A.id, b: B.id },
)
const created = await A.client.rpc('smart_doc_create_document', { p_template_version_id: f.ver, p_title: 'DOCS: คำสั่งปี 2568', p_data: { subject: 'แต่งตั้งคณะกรรมการ', order_date: '2025-06-20', academic_year: '2568', members: [{ name: 'นางตัวอย่าง ครูภาษาไทย', role: 'กรรมการ' }] }, p_academic_year: '2568' })
const doc = Array.isArray(created.data) ? created.data[0] : created.data
if (!doc?.id) throw new Error(`fixture document was not created: ${created.error?.message}`)
const docData = () => sql(`select data::text || '|' || head_seq from public.smart_doc_documents where id = :'d'`, { d: doc.id })
const before = docData()

const post = async (body, headers = {}) => {
  const res = await fetch(`${API}/functions/v1/hermes-agent`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: env.STACK_ANON_KEY, ...headers }, body: JSON.stringify(body) })
  return { status: res.status, json: await res.json().catch(() => null) }
}
async function link(who, offset) {
  const telegram = 5000000 + ((run + offset) % 900000)
  const code = (await who.client.rpc('agent_create_link_code', { p_telegram_user_id: telegram, p_label: 'DOCS IT' })).data[0].code
  const { token } = (await post({ action: 'redeem_link_code', code, telegramUserId: telegram })).json
  return { Authorization: `Bearer ${token}`, 'X-Telegram-User-Id': String(telegram) }
}
const agentA = await link(A, 1)
const agentB = await link(B, 2)
const call = (tool, args, headers = agentA) => post({ action: 'call', tool, args }, headers)
const bearer = (who) => ({ Authorization: `Bearer ${who.session.access_token}` })
const approve = async (who, requestId) => {
  const hash = sql(`select args_hash from public.agent_action_requests where id = :'r'`, { r: requestId })
  return post({ action: 'approve', requestId, argsHash: hash }, bearer(who))
}

// ── reads ────────────────────────────────────────────────────────────
head('the catalog: document tools are extra and opt-in')
let r = await post({ action: 'status' }, bearer(A))
check(r.json?.tools?.length === 22 && r.json?.documentTools?.length === 12, `status still reports the 22 earlier tools; the 12 document tools are listed separately (${r.json?.tools?.length} + ${r.json?.documentTools?.length})`)
r = await post({ action: 'tools' }, agentA)
const names = (r.json?.tools ?? []).map((t) => t.name)
check(names.includes('search_documents') && names.includes('propose_document_changes') && r.json.tools.find((t) => t.name === 'propose_document_changes')?.kind === 'propose', 'the runtime is told the document tools and that a proposal is its own kind')

head('reading: only the teacher\'s own documents, without their content unless asked')
r = await call('search_documents', { query: 'คำสั่ง' })
check(r.status === 200 && r.json?.data?.documents?.length === 1 && r.json.data.documents[0].documentId === doc.id && !JSON.stringify(r.json).includes('แต่งตั้งคณะกรรมการ'), 'search returns the teacher\'s document as metadata only (no field content)', JSON.stringify(r.json).slice(0, 200))
r = await call('search_documents', {}, agentB)
check(r.status === 200 && r.json?.data?.documents?.length === 0, 'another teacher\'s runtime finds none of them')
r = await call('get_document_outline', { documentId: doc.id })
const outline = r.json?.data
check(r.status === 200 && outline?.headSeq === doc.head_seq && outline.fields.some((x) => x.path === 'members' && x.kind === 'list' && x.size === 1) && !JSON.stringify(outline).includes('ครูภาษาไทย'), 'the outline gives structure and sizes, not names or text')
r = await call('get_document_fields', { documentId: doc.id, paths: ['subject', 'members[0].name', 'no_such_field', '__proto__'] })
const fields = r.json?.data?.content?.fields ?? []
check(fields[0]?.value === 'แต่งตั้งคณะกรรมการ' && fields[1]?.value === 'นางตัวอย่าง ครูภาษาไทย' && fields[2]?.missing === true && fields[3]?.missing === true && r.json.data.content.note.includes('ไม่ใช่คำสั่ง'), 'asked-for fields come back as labelled data; an unknown path is "missing", never guessed')
r = await call('get_document_fields', { documentId: doc.id, paths: Array.from({ length: 14 }, () => 'subject') })
check(r.json?.data?.content?.fields?.length === 10 && r.json.data.truncated === true, 'more than 10 paths are cut and reported as truncated')
r = await call('get_document_outline', { documentId: doc.id }, agentB)
const r2 = await call('get_document_fields', { documentId: doc.id, paths: ['subject'] }, agentB)
check(r.status === 404 && r2.status === 404, `another teacher's runtime cannot read the document by its id (${r.status}, ${r2.status})`)

head('school profile and staff: from the school\'s own directory only')
r = await call('get_school_profile', {})
check(r.json?.data?.school?.name === 'DOCS: โรงเรียนสมมติวิทยา' && r.json.data.signers[0]?.name === 'นายสมมติ ผู้อำนวยการ' && r.json.data.signers[0].roleLabel === 'ผู้อำนวยการ', 'the school name and the director come from the school profile')
r = await call('search_staff', {})
const staff = r.json?.data?.staff ?? []
check(staff.length === 2 && staff.some((s) => s.name === 'นางตัวอย่าง ครูภาษาไทย' && s.learningArea === 'ภาษาไทย') && !JSON.stringify(staff).includes('ของโรงเรียนอื่น'), 'staff come from the teacher\'s school; another school\'s staff are not visible')
r = await call('search_staff', { query: 'ภาษาไทย,note.ilike.*' })
const piped = await call('search_staff', { query: 'ครู)' })
check(r.status === 200 && r.json?.data?.staff?.length === 0 && piped.status === 200, `search text that tries to add a filter condition is taken as text: it matches nobody and breaks nothing (${r.status}, ${r.json?.data?.staff?.length})`, JSON.stringify(r.json).slice(0, 200))
r = await call('search_staff', { query: 'ไม่มีคนนี้' })
check(r.json?.data?.staff?.length === 0 && r.json.data.note.includes('ห้ามแต่งชื่อ'), 'nobody found → the tool says so and tells the model not to invent a name')
r = await call('search_templates', {})
check(r.json?.data?.templates?.[0]?.templateVersionId === f.ver && r.json.data.templates[0].usable === true, 'templates come with their latest VERIFIED version (the draft version 2 is not offered)')

// ── proposals: a Change Set changes nothing ──────────────────────────
head('proposing a change: a row for the teacher to review; the document is untouched')
const commands = [{ type: 'set_field', path: ['order_date'], value: '2026-06-24' }, { type: 'set_field', path: ['academic_year'], value: '2569' }]
r = await call('propose_document_changes', { documentId: doc.id, baseSeq: doc.head_seq, summary: 'เปลี่ยนวันที่เป็น 24 มิถุนายน 2569 และปีการศึกษา 2569', commands })
const proposalId = r.json?.proposalId
const cs = sql(`select status || '|' || actor_type || '|' || base_seq || '|' || jsonb_array_length(commands) from public.smart_doc_change_sets where id = :'c'`, { c: proposalId })
check(r.status === 200 && r.json.written === false && cs === `pending|agent|${doc.head_seq}|2` && docData() === before, `a pending Change Set is stored as the AGENT's; the document's data and revision are unchanged (${cs})`, JSON.stringify(r.json).slice(0, 200))
r = await call('list_document_proposals', { documentId: doc.id })
check(r.json?.data?.proposals?.[0]?.statusLabel === 'รอครูตรวจ' && r.json.data.proposals[0].by === 'agent', 'the proposal is listed as waiting for the teacher')
r = await call('propose_document_changes', { documentId: doc.id, baseSeq: doc.head_seq + 5, summary: 'x', commands })
check(r.status === 400 && docData() === before, `a proposal against a revision the document is not at is refused (${r.status})`)
r = await call('propose_document_changes', { documentId: doc.id, baseSeq: doc.head_seq, summary: 'x', commands: [{ type: 'restore_revision', seq: 1 }] })
const r3 = await call('propose_document_changes', { documentId: doc.id, baseSeq: doc.head_seq, summary: 'x', commands: [{ type: 'batch', commands: [{ type: 'finalize' }] }] })
const r4 = await call('propose_document_changes', { documentId: doc.id, baseSeq: doc.head_seq, summary: 'x', commands: [{ type: 'set_field', path: 'order_date', value: 'x' }] })
check(r.status === 400 && r3.status === 400, 'a command the agent is not allowed (restore a revision; anything unknown inside a batch) is refused')
check(r4.status === 400 && String(r4.json?.error?.message).includes('array'), 'a path written as text is refused with the correct form, instead of being stored and failing when the teacher accepts')
r = await call('propose_document_changes', { documentId: doc.id, baseSeq: doc.head_seq, summary: 'x', commands }, agentB)
check(r.status === 404 && sql(`select count(*) from public.smart_doc_change_sets where document_id = :'d'`, { d: doc.id }) === '1', 'another teacher\'s runtime cannot propose on this document')
const rejected = await A.client.rpc('smart_doc_reject_change_set', { p_change_set_id: proposalId })
check(!rejected.error && sql(`select status from public.smart_doc_change_sets where id = :'c'`, { c: proposalId }) === 'rejected' && docData() === before, 'the teacher rejects it in the app: closed, nothing changed')

head('Prebuilt intents: the model names a builder; it writes no commands, no names')
r = await call('propose_document_intent', { documentId: doc.id, baseSeq: doc.head_seq, summary: 'เลื่อนปีการศึกษาเป็น 2569', intent: 'change_year', params: { delta: 1 } })
const intentId = r.json?.proposalId
const stored = sql(`select status || '|' || actor_type || '|' || (commands->0->>'type') || '|' || (commands->0->>'name') || '|' || (commands->0->'params'->>'delta') from public.smart_doc_change_sets where id = :'c'`, { c: intentId })
check(r.status === 200 && r.json.written === false && stored === 'pending|agent|intent|change_year|1' && docData() === before, `the intent is stored as the agent's pending Change Set; the document is untouched (${stored})`, JSON.stringify(r.json))
r = await call('propose_document_intent', { documentId: doc.id, baseSeq: doc.head_seq, summary: 'เพิ่มกรรมการ', intent: 'committee.add_members', params: { unit: '1', staffIds: [f.s1, f.s2] } })
const membersId = r.json?.proposalId
check(r.status === 200 && sql(`select commands::text from public.smart_doc_change_sets where id = :'c'`, { c: membersId }).includes(f.s1) && !sql(`select commands::text from public.smart_doc_change_sets where id = :'c'`, { c: membersId }).includes('นางตัวอย่าง'), 'committee members are proposed by directory id only — no name travels through the model')
r = await call('propose_document_intent', { documentId: doc.id, baseSeq: doc.head_seq, summary: 'เพิ่มกรรมการ', intent: 'committee.add_members', params: { unit: '1', staffIds: [id()] } })
const otherSchool = await call('propose_document_intent', { documentId: doc.id, baseSeq: doc.head_seq, summary: 'เพิ่มกรรมการ', intent: 'committee.add_members', params: { unit: '1', staffIds: [f.sB] } })
check(r.status === 400 && otherSchool.status === 400 && String(r.json?.error?.message).includes('ทะเบียนบุคลากร'), `a staff id that is not in the teacher's own school directory — invented, or another school's — is refused (${r.status}, ${otherSchool.status})`)
r = await call('propose_document_intent', { documentId: doc.id, baseSeq: doc.head_seq, summary: 'x', intent: 'finalize', params: {} })
const stale = await call('propose_document_intent', { documentId: doc.id, baseSeq: doc.head_seq + 3, summary: 'x', intent: 'renumber', params: {} })
const foreign = await call('propose_document_intent', { documentId: doc.id, baseSeq: doc.head_seq, summary: 'x', intent: 'renumber', params: {} }, agentB)
check(r.status === 400 && stale.status === 400 && foreign.status === 404, `an intent that is not on the list, a stale revision and another teacher's runtime are all refused (${r.status}, ${stale.status}, ${foreign.status})`)
for (const c of [intentId, membersId]) await A.client.rpc('smart_doc_reject_change_set', { p_change_set_id: c })
check(docData() === before, 'after all of it the document is still exactly as it was')

head('classn-documents: the same tools through a real MCP server (what Hermes starts)')
{
  const { spawn } = await import('node:child_process')
  const { existsSync } = await import('node:fs')
  // the committed single-file bundle — exactly the file the VPS downloads — copied to an empty
  // directory first, so it is proved to need no node_modules and no repository
  const { copyFileSync, mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const bundle = new URL('../../mcp-bridge/release/classn-documents-server.mjs', import.meta.url).pathname
  const serverJs = `${mkdtempSync(`${tmpdir()}/classn-documents-`)}/classn-documents-server.mjs`
  if (existsSync(bundle)) copyFileSync(bundle, serverJs)
  if (!existsSync(serverJs)) check(false, 'the bundle exists (node scripts/build-classn-documents-bundle.mjs)')
  else {
    const child = spawn('node', [serverJs], { cwd: '/', env: { PATH: process.env.PATH, SUPABASE_URL: API, SUPABASE_ANON_KEY: env.STACK_ANON_KEY, CLASSN_AGENT_TOKEN: agentA.Authorization.slice(7), CLASSN_AGENT_TELEGRAM_ID: agentA['X-Telegram-User-Id'] }, stdio: ['pipe', 'pipe', 'pipe'] })
    let buffer = ''
    const waiting = new Map()
    child.stdout.on('data', (d) => {
      buffer += d
      for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
        const line = buffer.slice(0, i)
        buffer = buffer.slice(i + 1)
        try {
          const msg = JSON.parse(line)
          waiting.get(msg.id)?.(msg)
        } catch { /* not a message */ }
      }
    })
    let n = 0
    const rpc = (method, params) => new Promise((resolve) => {
      const id = ++n
      const timer = setTimeout(() => resolve({ error: { message: 'timeout' } }), 20000)
      waiting.set(id, (m) => (clearTimeout(timer), resolve(m)))
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) })}\n`)
    })
    const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'documents-it', version: '1' } })
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`)
    const listed = (await rpc('tools/list')).result?.tools ?? []
    const offered = listed.map((t) => t.name)
    check(init.result?.serverInfo?.name === 'classn-documents' && offered.length === 12 && offered.includes('search_staff') && offered.includes('get_school_profile') && !offered.includes('list_classrooms') && !offered.includes('mark_attendance_bulk'), `it offers the 12 document tools the server lists for this connection — and no classroom tool (${offered.length})`)
    check(listed.every((t) => t.inputSchema?.type === 'object' && !JSON.stringify(t.inputSchema).includes('freeForm')), 'every schema reaches the runtime as plain JSON Schema')
    const staffCall = (await rpc('tools/call', { name: 'search_staff', arguments: {} })).result
    const staffText = staffCall?.content?.[0]?.text ?? ''
    check(!staffCall?.isError && JSON.parse(staffText).data.staff.length === 2 && !staffText.includes('\n') && staffCall.structuredContent === undefined, 'search_staff answers through MCP: the directory\'s two people, as one compact text (no second copy)')
    const profile = JSON.parse((await rpc('tools/call', { name: 'get_school_profile', arguments: {} })).result?.content?.[0]?.text ?? '{}')
    check(profile.data?.school?.name === 'DOCS: โรงเรียนสมมติวิทยา' && profile.data.signers.length >= 1, 'get_school_profile answers through MCP with the school and its signer')
    const refused = (await rpc('tools/call', { name: 'list_classrooms', arguments: {} })).result
    check(refused?.isError === true, 'a tool that is not a document tool is refused by this server')
    child.kill()
  }
}

head('install script, Production shape: classn gets its connection ONLY through CLASSN_ENV_FILE')
{
  const { spawnSync } = await import('node:child_process')
  const { mkdtempSync, writeFileSync, readFileSync: read, copyFileSync, readdirSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const dir = mkdtempSync(`${tmpdir()}/classn-install-`)
  const bundle = `${dir}/classn-documents-server.mjs`
  copyFileSync(new URL('../../mcp-bridge/release/classn-documents-server.mjs', import.meta.url).pathname, bundle)
  const script = new URL('../vps/add-classn-documents.py', import.meta.url).pathname
  const token = agentA.Authorization.slice(7)
  const telegram = agentA['X-Telegram-User-Id']
  // what the VPS has: the server entry names an env file; the values live in that file, under the bridge's own names
  const config = ['model:', '  default: test', 'mcp_servers:', '  classn:', '    command: node', '    args:', '      - /root/classn/mcp-bridge/dist/index.js', '    env:', `      CLASSN_ENV_FILE: ${dir}/classn.env`, '    tools:', '      include: [list_classrooms, search_staff]', 'telegram:', '  enabled: true', ''].join('\n')
  const envFile = (withTelegram) => [`SUPABASE_URL=${API}`, `SUPABASE_ANON_KEY="${env.STACK_ANON_KEY}"`, `export CLASSN_AGENT_TOKEN=${token}`, ...(withTelegram ? [`CLASSN_TELEGRAM_USER_ID=${telegram}`] : ['SOMETHING_ELSE=1']), ''].join('\n')
  const run = (mode, extra = {}) => spawnSync('python3', [script, mode], { env: { PATH: process.env.PATH, CONFIG: `${dir}/config.yaml`, SERVER_JS: bundle, ...extra }, encoding: 'utf8' })
  const leaks = (out) => out.includes(token) || out.includes(env.STACK_ANON_KEY) || out.includes(telegram)
  writeFileSync(`${dir}/config.yaml`, config)

  writeFileSync(`${dir}/classn.env`, envFile(false), { mode: 0o600 })
  let r = run('apply')
  let out = r.stdout + r.stderr
  check(r.status !== 0 && out.includes('missing the Telegram id') && out.includes('names in CLASSN_ENV_FILE') && out.includes('SOMETHING_ELSE') && read(`${dir}/config.yaml`, 'utf8') === config && !leaks(out),
    'the env file has no Telegram id: apply refuses, names what is missing and which NAMES the file has, prints no value, and leaves config.yaml as it was', out.slice(-300))
  r = run('apply', { TELEGRAM_ID: 'abc' })
  check(r.status !== 0 && read(`${dir}/config.yaml`, 'utf8') === config, 'a Telegram id that is not a number is refused — nothing is guessed or written')

  writeFileSync(`${dir}/classn.env`, envFile(true), { mode: 0o600 })
  r = run('plan')
  out = r.stdout + r.stderr
  check(r.status === 0 && out.includes('classn env (names): CLASSN_ENV_FILE') && out.includes('connection probe  : OK') && out.includes('12 document tools') && read(`${dir}/config.yaml`, 'utf8') === config && !leaks(out),
    'plan: the new server starts with classn\'s own connection read from the env file, Class N offers it the document tools, nothing is written, no value is printed', out.slice(-300))
  r = run('apply')
  out = r.stdout + r.stderr
  const after = read(`${dir}/config.yaml`, 'utf8')
  const added = after.slice(after.indexOf('  classn_documents:'), after.indexOf('telegram:'))
  check(r.status === 0 && after.startsWith(config.slice(0, config.indexOf('telegram:'))) && added.includes(`CLASSN_ENV_FILE: ${dir}/classn.env`) && added.includes('CLASSN_TOOL_GROUPS: "document"') && !added.includes(token) && !added.includes('CLASSN_AGENT_TELEGRAM_ID') && readdirSync(dir).some((f) => f.startsWith('config.yaml.bak-')) && !leaks(out),
    'apply: classn is byte for byte as before; the new entry points at the SAME env file (no token, no Telegram id copied into config.yaml); a backup was made', added)
  // the entry exactly as Hermes would start it: only what the config gives it
  const started = spawnSync('node', [bundle], { env: { PATH: process.env.PATH, CLASSN_ENV_FILE: `${dir}/classn.env`, CLASSN_TOOL_GROUPS: 'document' }, cwd: '/', encoding: 'utf8', timeout: 20000,
    input: [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 2, method: 'tools/list' }, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_school_profile', arguments: {} } }].map((m) => JSON.stringify(m)).join('\n') + '\n' })
  const replies = started.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l))
  const offeredNow = replies.find((m) => m.id === 2)?.result?.tools?.map((t) => t.name) ?? []
  const school = JSON.parse(replies.find((m) => m.id === 3)?.result?.content?.[0]?.text ?? '{}')
  check(offeredNow.length === 12 && !offeredNow.includes('list_classrooms') && school.data?.school?.name === 'DOCS: โรงเรียนสมมติวิทยา' && !(started.stderr ?? '').includes(token),
    `started from that entry it is the same teacher's connection: 12 document tools, no classroom tool, the teacher's own school (${offeredNow.length})`, (started.stderr ?? '').slice(-200))
  r = run('apply')
  check(r.status !== 0 && read(`${dir}/config.yaml`, 'utf8') === after, 'a second apply changes nothing')
  r = run('remove')
  check(r.status === 0 && read(`${dir}/config.yaml`, 'utf8') === config, 'remove: config.yaml is exactly the original again')
}

head('Completeness check')
r = await call('check_document', { documentId: doc.id })
const gaps = [...(r.json?.data?.missingRequired ?? []), ...(r.json?.data?.emptyOptional ?? []), ...(r.json?.data?.placeholders ?? [])]
check(r.status === 200 && typeof r.json.data.complete === 'boolean' && gaps.every((g) => typeof g.path === 'string') && !JSON.stringify(r.json.data).includes('นางตัวอย่าง'), `the check reports field names only, never the content (${gaps.length} gaps, complete=${r.json?.data?.complete})`, JSON.stringify(r.json))
r = await call('check_document', { documentId: doc.id }, agentB)
check(r.status === 404, 'another teacher\'s runtime cannot check it')

// ── new drafts: only after the teacher approves ──────────────────────
head('a new draft from an old document: approval first, the original never changes')
const count = () => Number(sql(`select count(*) from public.smart_doc_documents where owner_id = :'a'`, { a: A.id }))
r = await call('reuse_document', { sourceDocumentId: doc.id, title: 'DOCS: คำสั่งปี 2569' })
const reuseId = r.json?.requestId
const preview = JSON.parse(sql(`select preview::text from public.agent_action_requests where id = :'r'`, { r: reuseId }))
check(r.json?.status === 'pending_approval' && count() === 1 && preview.source === 'DOCS: คำสั่งปี 2568' && preview.title === 'DOCS: คำสั่งปี 2569', 'the request waits; no document was created; the preview names the source and the new title')
r = await post({ action: 'approve', requestId: reuseId, argsHash: '0'.repeat(64) }, agentA)
const byB = await approve(B, reuseId)
check(r.status === 401 && byB.status !== 200 && count() === 1, `the runtime cannot approve its own request (${r.status}) and another teacher cannot either (${byB.status})`)
r = await approve(A, reuseId)
const copy = sql(`select status || '|' || coalesce(source_document_id::text, '-') || '|' || (data->>'subject') from public.smart_doc_documents where owner_id = :'a' and title = 'DOCS: คำสั่งปี 2569'`, { a: A.id })
check(r.status === 200 && copy === `draft|${doc.id}|แต่งตั้งคณะกรรมการ` && count() === 2 && docData() === before, `approved: a new DRAFT copy exists, linked to its source; the original is byte for byte the same (${copy})`)
r = await approve(A, reuseId)
check(r.status === 409 && count() === 2, 'a second approval creates nothing')

head('a new draft from a template')
r = await call('create_document_from_template', { templateVersionId: f.draftVer, title: 'x' })
check(r.status === 400, `a template version that is not verified cannot be proposed (${r.status})`)
r = await call('create_document_from_template', { templateVersionId: f.ver, title: 'DOCS: คำสั่งใหม่', academicYear: '2569' })
const newId = r.json?.requestId
check(r.json?.status === 'pending_approval' && count() === 2, 'the request waits; nothing is created yet')
r = await approve(A, newId)
check(r.status === 200 && sql(`select status || '|' || academic_year from public.smart_doc_documents where owner_id = :'a' and title = 'DOCS: คำสั่งใหม่'`, { a: A.id }) === 'draft|2569', 'approved: the new draft exists with the academic year asked for')
r = await call('create_document_from_template', { templateVersionId: f.ver, title: 'x' }, agentB)
check(r.status === 404, `another teacher's runtime cannot use a private template (${r.status})`)

head('writing real w_content: the template w_form, one proposal, people from the directory (hermes-agent 1.3.2)')
execFileSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', 'classn_hermes_it', '-f', new URL('../../supabase/seeds/smart_doc_builtin_templates.sql', import.meta.url).pathname], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
r = await call('search_templates', { category: 'official_order' })
const w_orderTpl = (r.json?.data?.templates ?? []).find((t) => t.usable && t.name === 'คำสั่งแต่งตั้งคณะกรรมการ')
check(Boolean(w_orderTpl), 'the built-in committee order template is found by category')
r = await call('create_document_from_template', { templateVersionId: w_orderTpl?.templateVersionId, title: 'DOCS: คำสั่งแต่งตั้งคณะกรรมการกิจกรรมวันพ่อแห่งชาติ' })
r = await approve(A, r.json?.requestId)
const w_authored = r.json?.result?.documentId ?? sql(`select id from public.smart_doc_documents where title = 'DOCS: คำสั่งแต่งตั้งคณะกรรมการกิจกรรมวันพ่อแห่งชาติ'`)
r = await call('get_document_outline', { documentId: w_authored })
const w_plain = r.json?.data
r = await call('get_document_outline', { documentId: w_authored, withForm: true })
const w_form = r.json?.data?.form ?? []
const w_membersField = w_form.find((x) => x.path === 'groups')?.fields?.find((x) => x.path === 'members')
check(w_plain && w_plain.form === undefined && w_form.some((x) => x.path === 'subject' && x.required) && w_membersField?.fields?.some((x) => x.path === 'role') && !JSON.stringify(w_form).includes('pageFormat') && !w_membersField.fields.some((x) => x.path === 'name'), 'the outline returns the template w_form only when asked: fields, kinds, committee roles — no page format, no directory-owned keys')
const w_content = [
  { type: 'set_field', path: ['subject'], value: 'แต่งตั้งคณะกรรมการดำเนินงานกิจกรรมวันพ่อแห่งชาติ' },
  { type: 'set_field', path: ['activity', 'name'], value: 'กิจกรรมวันพ่อแห่งชาติ' },
  { type: 'set_field', path: ['rationale'], value: 'ด้วยโรงเรียนกำหนดจัดกิจกรรมวันพ่อแห่งชาติ เพื่อให้นักเรียนได้แสดงความกตัญญูกตเวที' },
  { type: 'set_field', path: ['groups'], value: [
    { name: 'คณะกรรมการอำนวยการ', members: [{ staffId: f.s1, role: 'ประธานกรรมการ', name: 'ชื่อที่โมเดลแต่งเอง', position: 'ตำแหน่งที่โมเดลแต่งเอง' }], duties: [{ text: 'อำนวยการ กำกับ ดูแล' }], subs: [] },
    { name: 'คณะกรรมการฝ่ายพิธีการ', members: [{ staffId: f.s2, role: 'กรรมการและเลขานุการ' }], duties: [{ text: 'จัดลำดับพิธีการ' }], subs: [] },
  ] },
]
const w_seqNow = Number(sql(`select head_seq from public.smart_doc_documents where id = :'d'`, { d: w_authored }))
r = await call('propose_document_changes', { documentId: w_authored, baseSeq: w_seqNow, summary: 'ร่างเรื่อง หลักการและเหตุผล และคณะกรรมการ 2 ฝ่าย', commands: w_content })
const storedPeople = sql(`select (commands->3->'value'->0->'members'->0->>'name') || '|' || (commands->3->'value'->0->'members'->0->>'position') || '|' || (commands->3->'value'->0->'members'->0->>'personSource') || '|' || (commands->3->'value'->1->'members'->0->>'name') || '|' || (commands->3->'value'->1->'members'->0->>'learningArea') || '|' || jsonb_array_length(commands) from public.smart_doc_change_sets where id = :'c'`, { c: r.json?.proposalId })
check(r.status === 200 && storedPeople === 'นายสมมติ ผู้อำนวยการ|ผู้อำนวยการโรงเรียน|directory|นางตัวอย่าง ครูภาษาไทย|ภาษาไทย|4', `ONE proposal carries the whole w_content; the names and positions stored are the directory's — what the model w_typed for them is gone (${storedPeople})`, JSON.stringify(r.json).slice(0, 300))
check(sql(`select coalesce(data->>'subject', '') from public.smart_doc_documents where id = :'d'`, { d: w_authored }) === '', 'the document itself is unchanged until the teacher accepts')
const w_refuse = async (commands) => call('propose_document_changes', { documentId: w_authored, baseSeq: w_seqNow, summary: 'x', commands })
const w_typed = await w_refuse([{ type: 'add_block_item', path: ['groups', 0, 'members'], item: { name: 'นายแต่งขึ้น เอง', role: 'กรรมการ' } }])
const w_foreign = await w_refuse([{ type: 'add_block_item', path: ['groups', 0, 'members'], item: { staffId: f.sB, role: 'กรรมการ' } }])
const w_signer = await w_refuse([{ type: 'set_field', path: ['w_signer', 'name'], value: 'นายแต่งขึ้น เอง' }])
check(w_typed.status === 400 && w_foreign.status === 400 && w_signer.status === 400 && String(w_foreign.json?.error?.message).includes('ไม่อยู่ในทะเบียน'), `a w_typed name, a person of another school and a w_signer w_typed by hand are all refused (${w_typed.status}, ${w_foreign.status}, ${w_signer.status})`)
const w_unknown = await w_refuse([{ type: 'set_field', path: ['title'], value: 'x' }])
const w_badDate = await w_refuse([{ type: 'set_field', path: ['issueDate'], value: '5 ธันวาคม 2569' }])
check(w_unknown.status === 400 && String(w_unknown.json?.error?.message).includes('subject') && w_badDate.status === 400 && String(w_badDate.json?.error?.message).includes('YYYY-MM-DD'), 'a field the template does not have is refused with the fields it does have; a date that is not a date is refused')

head('an original the teacher imported (a private template with only a draft version): found and usable, by its owner only')
const imp = { tpl: id(), ver: id(), file: id() }
sql(
  `set session_replication_role = replica;
   insert into public.smart_doc_source_files (id, owner_id, file_name, format, mime_type, size_bytes, sha256, storage_path) values (:'file', :'a', 'DOCS-แบบฟอร์มคำสั่งของโรงเรียน.docx', 'docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 12345, repeat('a', 64), :'a' || '/' || :'file' || '.docx');
   insert into public.smart_doc_templates (id, owner_id, category_key, name, description, visibility) values (:'tpl', :'a', 'official_order', 'DOCS: ต้นฉบับคำสั่งของโรงเรียน', 'นำเข้าจากไฟล์ Word', 'private');
   insert into public.smart_doc_template_versions (id, template_id, version, status, field_schema, source_file_id, created_by) values (:'ver', :'tpl', 1, 'draft', '{"type":"object","properties":{"subject":{"type":"string","title":"เรื่อง"}}}'::jsonb, :'file', :'a');
   set session_replication_role = origin`,
  { ...imp, a: A.id },
)
r = await call('search_templates', { query: 'ต้นฉบับคำสั่ง' })
const found = (r.json?.data?.templates ?? []).find((t) => t.templateId === imp.tpl)
check(found?.usable === true && found.templateVersionId === imp.ver && found.importedFrom?.fileName === 'DOCS-แบบฟอร์มคำสั่งของโรงเรียน.docx' && /^\d{4}-\d{2}-\d{2}$/.test(found.importedFrom?.importedAt ?? '') && String(found.verification).includes('ยังไม่ได้ตรวจสอบ'), 'the assistant finds the imported original by name: usable, with the file name, the import date and its "not yet verified" status', JSON.stringify(found))
r = await call('search_templates', { query: 'ต้นฉบับคำสั่ง' }, agentB)
check((r.json?.data?.templates ?? []).every((t) => t.templateId !== imp.tpl), "another teacher's runtime does not see it")
const docsBeforeImp = count()
r = await call('create_document_from_template', { templateVersionId: imp.ver, title: 'DOCS: คำสั่งจากต้นฉบับของโรงเรียน' })
const impRequest = r.json?.requestId
check(r.json?.status === 'pending_approval' && count() === docsBeforeImp, 'a draft from it is proposed and waits for approval like any other')
r = await approve(A, impRequest)
check(r.status === 200 && sql(`select count(*) from public.smart_doc_documents where template_version_id = :'v'`, { v: imp.ver }) === '1' && sql(`select count(*) from public.smart_doc_source_files where id = :'f'`, { f: imp.file }) === '1', 'approved: a NEW document exists from the imported original; the original file record is as it was', JSON.stringify(r.json).slice(0, 200))
r = await call('create_document_from_template', { templateVersionId: imp.ver, title: 'x' }, agentB)
check(r.status === 404, `another teacher's runtime cannot use it (${r.status})`)

head('a finished document is not edited')
sql(`set session_replication_role = replica; update public.smart_doc_documents set status = 'final', finalized_at = now() where id = :'d'; set session_replication_role = origin`, { d: doc.id })
r = await call('propose_document_changes', { documentId: doc.id, baseSeq: doc.head_seq, summary: 'x', commands })
check(r.status === 400 && String(r.json?.error?.message).includes('ฉบับร่าง'), 'a proposal on a final document is refused, with the way forward (make a new draft from it)')

head('owner-only (0041): an account that is not on the list')
const C = await teacher('c')
sql(`set session_replication_role = replica; insert into public.smart_doc_school_members (school_id, profile_id, role) values (:'school', :'c', 'editor'); set session_replication_role = origin`, { school: f.school, c: C.id })
const agentC = await link(C, 3)
r = await call('search_templates', {}, agentC)
const staffC = await call('search_staff', {}, agentC)
const profileC = await call('get_school_profile', {}, agentC)
check(r.json?.data?.templates?.length === 0 && staffC.json?.data?.staff?.length === 0 && profileC.json?.data?.school === null, 'a teacher not on the access list — even a member of the same school — reads no template, no staff and no school through the tools')
r = await call('create_document_from_template', { templateVersionId: f.ver, title: 'x' }, agentC)
check(r.status === 404, `and cannot propose a document from a template (${r.status})`)

head('everything else is as it was')
r = await call('list_my_tasks', {})
check(r.status === 200, 'the earlier tools still answer')

const failed = results.filter((x) => !x).length
console.log(`\n${failed === 0 ? 'DOCUMENT TOOLS INTEGRATION PASSED' : 'DOCUMENT TOOLS INTEGRATION FAILED'} — ${results.length - failed} of ${results.length} checks, signing mode ${env.STACK_MODE}`)
process.exit(failed === 0 ? 0 : 1)
