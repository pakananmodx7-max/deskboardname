#!/usr/bin/env node
/**
 * Local end-to-end run of the queue — DEV ONLY, no model, no Supabase.
 *
 *   real worker (dist/, mock adapter)  ──HTTP on loopback──▶  this shim
 *   this shim  ──psql, as service_role──▶  the real SQL of migration 0038
 *
 * The shim stands in for the hermes-gateway Edge Function's worker and
 * job-tool actions and calls the very same database functions with the
 * same arguments. It proves, against a real PostgreSQL, that a registered
 * worker claims a queued job, calls a tool with the job's token, delivers
 * a result exactly once, and that a job outside its tool scope is refused.
 * It does not exercise Deno, PostgREST or the tool handlers.
 *
 * Needs: a disposable local database with migrations 0001–0038
 * (scripts/verify-migrations-local.sh shows how), `npm run build` here.
 *   node scripts/local-e2e.mjs <database>
 * Refuses any PGHOST that is not local.
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const db = process.argv[2]
const host = process.env.PGHOST ?? 'localhost'
if (!db) throw new Error('usage: node scripts/local-e2e.mjs <database>')
if (!['localhost', '127.0.0.1', '::1'].includes(host) && !host.startsWith('/')) throw new Error(`refusing non-local PGHOST=${host}`)

const sha256 = (text) => createHash('sha256').update(text).digest('hex')
/** one statement, parameters passed as psql variables (never spliced into SQL) */
function sql(statement, vars = {}, role = 'service_role') {
  const args = ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', db]
  for (const [k, v] of Object.entries(vars)) args.push('-v', `${k}=${v}`)
  const out = execFileSync('psql', args, { input: `${role ? `set role ${role};` : ''}\n${statement};\n`, encoding: 'utf8' })
  return out.trim().split('\n').pop() ?? ''
}
const call = (statement, vars) => JSON.parse(sql(statement, vars) || 'null')
const steps = []
const check = (ok, label) => {
  steps.push({ ok, label })
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
}

// ── fixtures: one synthetic teacher, switches on, one registered worker ──
const teacher = '6b000000-0000-4000-8000-00000000000a'
sql(`insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values (:'t', 'e2e.teacher@example.com', '{}', '{"krunameclass_allow_teacher":"true"}') on conflict (id) do nothing`, { t: teacher }, null)
sql(`update public.hermes_settings set enabled = true, web_jobs_enabled = true`, {}, null)
const stateDir = mkdtempSync(join(tmpdir(), 'hermes-e2e-'))
const workerToken = randomBytes(32).toString('hex')
writeFileSync(join(stateDir, 'worker-token'), workerToken, { mode: 0o600 })
sql(`select public.hermes_register_worker('local-e2e', :'h')`, { h: sha256(workerToken) }, null)

// ── the shim: the worker's actions → the same SQL functions the Edge Function calls ──
const seen = []
const server = createServer((req, res) => {
  let raw = ''
  req.on('data', (c) => (raw += c))
  req.on('end', () => {
    const body = JSON.parse(raw || '{}')
    seen.push(body.action)
    const worker = sha256(String(req.headers['x-hermes-worker-token'] ?? ''))
    let out
    try {
      if (body.action === 'worker_heartbeat') out = call(`select public.hermes_worker_heartbeat(:'w', :'p', :'v', :'a')`, { w: worker, p: body.platform, v: body.version, a: body.adapter })
      else if (body.action === 'worker_claim') {
        const toolToken = randomBytes(32).toString('hex')
        out = call(`select public.hermes_claim_job(:'w', :'t')`, { w: worker, t: sha256(toolToken) })
        if (out?.job) out.job.tool_token = toolToken
      } else if (body.action === 'worker_renew') out = call(`select public.hermes_renew_job(:'w', :'j'::uuid)`, { w: worker, j: body.jobId })
      else if (body.action === 'worker_complete') out = call(`select public.hermes_complete_job(:'w', :'j'::uuid, :'r'::jsonb, :'u'::jsonb)`, { w: worker, j: body.jobId, r: JSON.stringify(body.result), u: JSON.stringify(body.usage ?? {}) })
      else if (body.action === 'worker_fail') out = call(`select public.hermes_fail_job(:'w', :'j'::uuid, :'c', :'m', :'x'::boolean)`, { w: worker, j: body.jobId, c: body.code, m: body.message, x: body.retryable === true })
      else if (body.action === 'tool') {
        const scope = call(`select public.hermes_job_tool_context(:'t', :'n')`, { t: sha256(String(req.headers['x-hermes-job-token'] ?? '')), n: body.tool })
        // the handlers themselves are Deno code; the shim only proves the token → scope decision
        out = scope.ok ? { ok: true, tool: body.tool, data: { shim: true } } : { ok: false, error: { code: scope.code, message: scope.code } }
      } else out = { ok: false, error: { code: 'unknown_action', message: '' } }
      if (out && out.ok === false && !out.error) out = { ok: false, error: { code: out.code, message: out.code } }
    } catch (err) {
      out = { ok: false, error: { code: 'internal_error', message: String(err).slice(0, 200) } }
    }
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(out))
  })
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const url = `http://127.0.0.1:${server.address().port}/functions/v1/hermes-gateway`

const submit = (prompt, tools, key) => call(`select public.hermes_submit_job(:'t'::uuid, 'chat', :'p', '{"route":"/teacher"}', :'tools'::text[], :'k')`, { t: teacher, p: prompt, tools: `{${tools.join(',')}}`, k: key })
const job1 = submit('งานทดสอบที่ 1', ['list_classrooms'], sha256('e2e-1').slice(0, 40))
const job2 = submit('งานทดสอบที่ 2', ['get_student_summary'], sha256('e2e-2').slice(0, 40))
check(job1.ok && job2.ok, 'two jobs are queued for the synthetic teacher')

const here = dirname(fileURLToPath(import.meta.url))
const worker = spawn(process.execPath, [join(here, '..', 'dist', 'index.js'), 'run'], {
  env: { PATH: process.env.PATH, HERMES_GATEWAY_URL: url, HERMES_ADAPTER: 'mock', HERMES_ALLOW_MOCK: '1', HERMES_MOCK_TOOL: 'list_classrooms', HERMES_WORKER_STATE_DIR: stateDir },
  stdio: ['ignore', 'ignore', 'pipe'],
})
let stderr = ''
worker.stderr.on('data', (c) => (stderr += c))

const jobRow = (id) => call(`select to_jsonb(j) - 'prompt' - 'context' from public.hermes_jobs j where id = :'j'::uuid`, { j: id })
const deadline = Date.now() + 30_000
while (Date.now() < deadline) {
  if (jobRow(job1.job.id).status !== 'queued' && jobRow(job2.job.id).status === 'succeeded') break
  await new Promise((r) => setTimeout(r, 300))
}
worker.kill()
server.close()

const r1 = jobRow(job1.job.id)
const r2 = jobRow(job2.job.id)
check(r1.status === 'succeeded' && r1.result?.text?.includes('tool list_classrooms answered ok=true'), `job 1: the worker ran it and its tool call inside the job's scope was accepted (${r1.result?.text ?? r1.status})`)
check(r2.status === 'succeeded' && r2.result?.text?.includes('answered ok=false'), `job 2: the same tool call OUTSIDE that job's scope was refused (${r2.result?.text ?? r2.status})`)
check(r1.model === 'mock' && r1.tool_calls === 1 && r1.tool_token_hash === null && r1.attempt === 1, 'usage, tool-call count and attempt are recorded; the tool token is gone after the job')
const events = (id) => sql(`select string_agg(event, ',' order by id) from public.hermes_job_events where job_id = :'j'::uuid`, { j: id })
check(events(job1.job.id) === 'submit,claim,tool,complete', `job 1 events: ${events(job1.job.id)}`)
check(events(job2.job.id) === 'submit,claim,denied,complete', `job 2 events: ${events(job2.job.id)}`)
check(sql(`select count(*) from public.hermes_jobs where status = 'running'`) === '0', 'nothing is left running')
check(seen.includes('worker_heartbeat') && seen.includes('worker_claim') && seen.includes('tool') && seen.includes('worker_complete'), 'the worker spoke only the gateway protocol')
check(!stderr.includes(workerToken), 'the worker log never contains its token')

rmSync(stateDir, { recursive: true, force: true })
const failed = steps.filter((s) => !s.ok).length
console.log(failed === 0 ? `LOCAL E2E PASSED (${steps.length} checks)` : `LOCAL E2E FAILED (${failed} of ${steps.length})`)
process.exit(failed === 0 ? 0 : 1)
