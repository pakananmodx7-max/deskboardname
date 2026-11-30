/**
 * Environment configuration of the worker. Dependency-free, so it is unit
 * tested with a plain object standing in for `process.env`.
 *
 * SECURITY. The worker's whole credential is ONE secret it generated on its
 * own machine (`init`); the gateway knows only its SHA-256. This file makes
 * the rest structural rather than a matter of care:
 *   • it refuses to start when a service-role key or a database URL is in
 *     its environment — the worker must not be able to reach the database
 *     even by accident;
 *   • the gateway must be HTTPS (plain HTTP only for a loopback test);
 *   • the runtime's API must be on loopback — the worker never talks to a
 *     Hermes port over the network, and never opens one.
 */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export class ConfigError extends Error {}

export type AdapterKind = 'mock' | 'api' | 'cli'

export interface WorkerConfig {
  /** https://<project>.supabase.co/functions/v1/hermes-gateway */
  gatewayUrl: string
  /** the project's PUBLIC anon/publishable key, when the platform asks for one on every request; never a secret */
  publicKey: string | null
  workerToken: string
  adapter: AdapterKind
  historyMode: 'prompt' | 'session'
  api: { baseUrl: string; agentName: string | null; localKey: string | null; allowPrivate: boolean }
  cli: { command: string; args: string[]; versionArgs: string[] }
  stateDir: string
  label: string
}

const FORBIDDEN_ENV = ['SUPABASE_SERVICE_ROLE_KEY', 'SERVICE_ROLE_KEY', 'SUPABASE_DB_URL', 'DATABASE_URL', 'POSTGRES_URL', 'PGPASSWORD']

const value = (env: NodeJS.ProcessEnv, key: string): string | undefined => {
  const trimmed = env[key]?.trim()
  return trimmed ? trimmed : undefined
}

const isLoopback = (url: URL): boolean => ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(url.hostname)

/** true when the text is a JWT whose payload says role = service_role */
/** a single-label name (a container on a Docker network) or an RFC 1918 address — never a public host */
export function isPrivateHost(hostname: string): boolean {
  if (/^[a-z0-9]([a-z0-9_-]{0,61}[a-z0-9])?$/i.test(hostname) && !/^[0-9]+$/.test(hostname)) return true
  const m = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!m) return false
  const [a, b] = [Number(m[1]), Number(m[2])]
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

export function looksLikeServiceRoleKey(text: string): boolean {
  const part = text.split('.')[1]
  if (!part) return false
  try {
    const payload = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as { role?: unknown }
    return payload.role === 'service_role'
  } catch {
    return false
  }
}

function parseUrl(raw: string, name: string): URL {
  try {
    return new URL(raw)
  } catch {
    throw new ConfigError(`${name} is not a valid URL.`)
  }
}

function parseArgs(raw: string | undefined, name: string): string[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed) && parsed.every((v) => typeof v === 'string')) return parsed as string[]
  } catch {
    // fall through
  }
  throw new ConfigError(`${name} must be a JSON array of strings, e.g. ["chat","-q","{prompt}"].`)
}

export function defaultStateDir(env: NodeJS.ProcessEnv): string {
  return value(env, 'HERMES_WORKER_STATE_DIR') ?? join(homedir(), '.class-n-hermes-worker')
}

export function loadConfig(env: NodeJS.ProcessEnv, readFile: (path: string) => string = (p) => readFileSync(p, 'utf8')): WorkerConfig {
  for (const key of FORBIDDEN_ENV) {
    if (env[key] !== undefined && env[key] !== '') {
      throw new ConfigError(`${key} is set in this environment. The worker must never hold a service-role key or a database credential — remove it and start again.`)
    }
  }

  const gatewayRaw = value(env, 'HERMES_GATEWAY_URL')
  if (!gatewayRaw) throw new ConfigError('Missing HERMES_GATEWAY_URL (https://<project>.supabase.co/functions/v1/hermes-gateway).')
  const gateway = parseUrl(gatewayRaw, 'HERMES_GATEWAY_URL')
  if (gateway.protocol !== 'https:' && !(gateway.protocol === 'http:' && isLoopback(gateway))) {
    throw new ConfigError('HERMES_GATEWAY_URL must be https (http is accepted only for a loopback test gateway).')
  }

  const publicKey = value(env, 'HERMES_GATEWAY_PUBLIC_KEY') ?? null
  if (publicKey && looksLikeServiceRoleKey(publicKey)) {
    throw new ConfigError('HERMES_GATEWAY_PUBLIC_KEY is a service-role key. Use the PUBLIC anon/publishable key, or leave it unset.')
  }

  const stateDir = defaultStateDir(env)
  let workerToken = value(env, 'HERMES_WORKER_TOKEN')
  if (!workerToken) {
    const file = value(env, 'HERMES_WORKER_TOKEN_FILE') ?? join(stateDir, 'worker-token')
    try {
      workerToken = readFile(file).trim()
    } catch {
      throw new ConfigError(`No worker token. Run "init" first, or set HERMES_WORKER_TOKEN / HERMES_WORKER_TOKEN_FILE (looked in ${file}).`)
    }
  }
  if (!/^[0-9a-f]{64}$/.test(workerToken)) throw new ConfigError('The worker token must be 64 hex characters (made by "init").')

  const adapter = (value(env, 'HERMES_ADAPTER') ?? '') as AdapterKind
  if (!['mock', 'api', 'cli'].includes(adapter)) {
    throw new ConfigError('Set HERMES_ADAPTER to "api" (the runtime\'s local API server), "cli" (the runtime\'s command line) or "mock" (tests only).')
  }
  if (adapter === 'mock' && value(env, 'HERMES_ALLOW_MOCK') !== '1') {
    throw new ConfigError('The mock adapter answers without any runtime. It runs only with HERMES_ALLOW_MOCK=1, for tests.')
  }

  const apiBase = parseUrl(value(env, 'HERMES_API_BASE_URL') ?? 'http://127.0.0.1:8642/v1', 'HERMES_API_BASE_URL')
  // A worker in its own container reaches the runtime's container by its name on a private Docker
  // network. That is allowed only when asked for, and only for a name/address that cannot be public.
  const privateOk = value(env, 'HERMES_API_ALLOW_PRIVATE_NETWORK') === '1' && isPrivateHost(apiBase.hostname)
  if (!isLoopback(apiBase) && !privateOk) {
    throw new ConfigError('HERMES_API_BASE_URL must be on this machine (127.0.0.1 / localhost), or — with HERMES_API_ALLOW_PRIVATE_NETWORK=1 — a container name or private address on an internal Docker network. The worker never reaches a runtime over the internet.')
  }

  const command = value(env, 'HERMES_CLI_COMMAND') ?? ''
  if (adapter === 'cli' && !command) throw new ConfigError('HERMES_ADAPTER=cli needs HERMES_CLI_COMMAND and HERMES_CLI_ARGS (see README; check them against the runtime\'s own --help).')

  // 'session' only makes sense where the runtime keeps one session per conversation (the api adapter)
  const history = value(env, 'HERMES_WORKER_HISTORY') ?? 'prompt'
  if (!['prompt', 'session'].includes(history)) throw new ConfigError('HERMES_WORKER_HISTORY must be "prompt" (default) or "session".')
  if (history === 'session' && adapter !== 'api') throw new ConfigError('HERMES_WORKER_HISTORY=session needs HERMES_ADAPTER=api (the runtime session carries the earlier turns).')
  const historyMode = history as 'prompt' | 'session'

  return {
    gatewayUrl: gateway.toString().replace(/\/+$/, ''),
    publicKey,
    workerToken,
    adapter,
    historyMode,
    api: {
      baseUrl: apiBase.toString().replace(/\/+$/, ''),
      // the NAME the runtime's API gives its agent — not a model of any provider; asked from the runtime when unset
      agentName: value(env, 'HERMES_API_AGENT_NAME') ?? null,
      localKey: value(env, 'HERMES_API_LOCAL_KEY') ?? null,
      allowPrivate: privateOk,
    },
    cli: { command, args: parseArgs(value(env, 'HERMES_CLI_ARGS'), 'HERMES_CLI_ARGS'), versionArgs: parseArgs(value(env, 'HERMES_CLI_VERSION_ARGS'), 'HERMES_CLI_VERSION_ARGS') },
    stateDir,
    label: (value(env, 'HERMES_WORKER_LABEL') ?? 'hermes-worker').slice(0, 60),
  }
}

/** What may be printed: never the token, never a key. */
export function describeConfig(config: WorkerConfig): Record<string, unknown> {
  return {
    gateway: new URL(config.gatewayUrl).origin,
    publicKey: config.publicKey ? 'set' : 'not set',
    workerToken: `…${config.workerToken.slice(-4)}`,
    adapter: config.adapter,
    apiBaseUrl: config.adapter === 'api' ? config.api.baseUrl : undefined,
    cliCommand: config.adapter === 'cli' ? config.cli.command : undefined,
    stateDir: config.stateDir,
  }
}
