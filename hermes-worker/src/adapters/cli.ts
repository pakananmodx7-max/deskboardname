/**
 * Adapter for a runtime driven through its command line: one process per
 * job, which is also what keeps one user's job apart from another's.
 *
 * STATUS: NOT VERIFIED AGAINST A REAL RUNTIME. The command and its
 * arguments are configuration (HERMES_CLI_COMMAND, HERMES_CLI_ARGS), not
 * guesses in code: check them against the runtime's own --help. An argument
 * equal to "{prompt}" is replaced by the prompt; without one the prompt is
 * written to the process's standard input. No shell is involved, so the
 * prompt can never be interpreted as a command.
 *
 * The process inherits a minimal environment plus CLASSN_JOB_HANDOFF, the
 * path of the file that holds this job's tool token (handoff.ts) — never
 * the worker token.
 */
import { spawn } from 'node:child_process'

import { AdapterError, type ProbeResult, type RunOptions, type RunResult, type RuntimeAdapter, type RuntimeJob } from './types.js'

interface CliConfig {
  command: string
  args: string[]
  versionArgs: string[]
}

const PASS_THROUGH = ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'ComSpec', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'HOMEDRIVE', 'HOMEPATH', 'LANG', 'LC_ALL', 'HERMES_HOME']
const MAX_OUTPUT = 512 * 1024

export function childEnv(env: NodeJS.ProcessEnv, extra: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const key of PASS_THROUGH) if (env[key] !== undefined) out[key] = env[key] as string
  return { ...out, ...extra }
}

function runProcess(command: string, args: string[], input: string | null, env: Record<string, string>, signal: AbortSignal): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    const stop = () => child.kill()
    signal.addEventListener('abort', stop, { once: true })
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      if (stdout.length < MAX_OUTPUT) stdout += chunk
    })
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      if (stderr.length < 8192) stderr += chunk
    })
    child.on('error', (err) => {
      signal.removeEventListener('abort', stop)
      reject(err)
    })
    child.on('close', (code) => {
      signal.removeEventListener('abort', stop)
      resolve({ code, stdout, stderr })
    })
    child.stdin.on('error', () => undefined)
    child.stdin.end(input ?? '')
  })
}

export class CliAdapter implements RuntimeAdapter {
  readonly name = 'cli'
  readonly usesRuntimeTools = true
  constructor(
    private readonly config: CliConfig,
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly handoffPath: string | null = null,
  ) {}

  async probe(): Promise<ProbeResult> {
    const args = this.config.versionArgs.length > 0 ? this.config.versionArgs : ['--version']
    try {
      const result = await runProcess(this.config.command, args, null, childEnv(this.env, {}), AbortSignal.timeout(10_000))
      const line = (result.stdout || result.stderr).split(/\r?\n/).find((l) => l.trim() !== '') ?? ''
      return { ok: result.code === 0, detail: result.code === 0 ? `"${this.config.command}" answers` : `"${this.config.command}" exited with ${result.code}`, reported: line.trim().slice(0, 120) || undefined }
    } catch (err) {
      return { ok: false, detail: `cannot start "${this.config.command}": ${err instanceof Error ? err.message : String(err)}` }
    }
  }

  async run(job: RuntimeJob, options: RunOptions): Promise<RunResult> {
    const hasPlaceholder = this.config.args.includes('{prompt}')
    const args = this.config.args.map((a) => (a === '{prompt}' ? job.prompt : a === '{session}' ? job.sessionKey : a))
    const extra: Record<string, string> = { CLASSN_JOB_ID: job.id }
    if (this.handoffPath) extra.CLASSN_JOB_HANDOFF = this.handoffPath
    let result: { code: number | null; stdout: string; stderr: string }
    try {
      result = await runProcess(this.config.command, args, hasPlaceholder ? null : job.prompt, childEnv(this.env, extra), options.signal)
    } catch (err) {
      throw new AdapterError(`cannot start the runtime: ${err instanceof Error ? err.message : String(err)}`, 'runtime_unreachable', true)
    }
    if (options.signal.aborted) throw new AdapterError('aborted', 'aborted', false)
    if (result.code !== 0) throw new AdapterError(`the runtime exited with ${result.code}`, 'runtime_failed', false)
    const text = result.stdout.trim()
    if (!text) throw new AdapterError('the runtime printed nothing', 'empty_result', false)
    // a command line reports no model and no token counts: nothing is invented
    return { text, usage: {} }
  }
}
