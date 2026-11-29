/**
 * Environment-variable configuration for the bridge. Deliberately tiny
 * and dependency-free so it can be unit tested with a plain object
 * standing in for `process.env`.
 *
 * SECURITY: this file is the one place that decides which credential
 * the bridge will use, and it enforces — structurally, not just by
 * convention — that a service_role key can never be one of them: there
 * is no code path anywhere in this module (or the rest of the bridge)
 * that reads `SUPABASE_SERVICE_ROLE_KEY` into a variable used for
 * anything. If it happens to be set (e.g. copy-pasted from the Edge
 * Function's own `.env`), loadConfig() only checks for its presence to
 * warn about it — the value itself is never read.
 */

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export class ConfigError extends Error {}

export type TeacherAuthConfig =
  | { mode: 'password'; email: string; password: string }
  | { mode: 'refresh_token'; refreshToken: string }

/**
 * Phase 6B.2 — the bridge holds an AGENT connection token instead of a
 * teacher login. The token is bound to one teacher and one Telegram
 * account on the server (agent_connections), stored there only as a
 * SHA-256, revocable by the teacher, and can never write: a read runs as
 * that teacher, a write becomes a request the teacher approves in Class N.
 */
export interface AgentTokenAuthConfig {
  mode: 'agent_token'
  token: string
  telegramUserId: string
}

export interface BridgeConfig {
  /** The Supabase project URL, e.g. https://hmlcebcbfyhbmicdbnkr.supabase.co */
  supabaseUrl: string
  /** The project's PUBLIC anon/publishable key — the same one already
   * shipped in the web app's browser bundle (VITE_SUPABASE_PUBLISHABLE_KEY).
   * Never the service_role key. */
  supabaseAnonKey: string
  auth: TeacherAuthConfig | AgentTokenAuthConfig
  /**
   * Token mode only: also expose the six write tools — as PROPOSALS that the
   * teacher approves in Class N. Off unless CLASSN_BRIDGE_PROPOSALS=1, so a
   * token-mode bridge starts read-only (a local kill switch on top of the
   * server's own).
   */
  proposals: boolean
  /**
   * Token mode only, CLASSN_BRIDGE_TOOLS=proposals: register ONLY the six
   * write tools (as proposals). For running next to another bridge that
   * already provides the read tools — e.g. the existing `classn` server on
   * the Hermes VPS — so the model never sees the same read tool twice.
   */
  proposalsOnly: boolean
  /** True when a SUPABASE_SERVICE_ROLE_KEY env var is present — its
   * value is never read, only its presence is used to emit a startup
   * warning (see index.ts). */
  serviceRoleKeyPresentButIgnored: boolean
}

function requireNonEmpty(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = env[key]
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

/** Where `link` writes the agent token by default (outside the repository and outside Hermes' config). */
export function defaultAgentTokenFile(env: NodeJS.ProcessEnv): string {
  return requireNonEmpty(env, 'CLASSN_AGENT_TOKEN_FILE') ?? join(homedir(), '.classn-bridge', 'agent-token')
}

const TEACHER_LOGIN_VARS = ['SUPABASE_TEACHER_EMAIL', 'SUPABASE_TEACHER_PASSWORD', 'SUPABASE_TEACHER_REFRESH_TOKEN'] as const

function loadAgentAuth(env: NodeJS.ProcessEnv, readFile: (path: string) => string): AgentTokenAuthConfig | null {
  const inline = requireNonEmpty(env, 'CLASSN_AGENT_TOKEN')
  const file = requireNonEmpty(env, 'CLASSN_AGENT_TOKEN_FILE')
  if (!inline && !file) return null
  // never both a teacher login and an agent token: token mode exists to get the password off this machine
  const login = TEACHER_LOGIN_VARS.filter((key) => env[key] !== undefined && env[key] !== '')
  if (login.length > 0) {
    throw new ConfigError(
      `Token mode cannot run next to a teacher login. Remove ${login.join(', ')} from this bridge's environment (and from Hermes' config.yaml).`,
    )
  }
  let token = inline
  if (!token && file) {
    try {
      token = readFile(file).trim()
    } catch {
      throw new ConfigError(`Cannot read the agent token file ${file}. Run "link" first.`)
    }
  }
  if (!token || !/^[0-9a-f]{64}$/.test(token)) throw new ConfigError('The agent token must be 64 hex characters (made by "link").')
  const telegramUserId = requireNonEmpty(env, 'CLASSN_AGENT_TELEGRAM_ID')
  if (!telegramUserId || !/^[1-9][0-9]{0,12}$/.test(telegramUserId)) {
    throw new ConfigError('Token mode needs CLASSN_AGENT_TELEGRAM_ID: the Telegram user id the connection was linked for.')
  }
  return { mode: 'agent_token', token, telegramUserId }
}

export function loadConfig(env: NodeJS.ProcessEnv, readFile: (path: string) => string = (path) => readFileSync(path, 'utf8')): BridgeConfig {
  const supabaseUrl = requireNonEmpty(env, 'SUPABASE_URL')
  if (!supabaseUrl) {
    throw new ConfigError('Missing required environment variable SUPABASE_URL.')
  }

  const supabaseAnonKey = requireNonEmpty(env, 'SUPABASE_ANON_KEY')
  if (!supabaseAnonKey) {
    throw new ConfigError(
      "Missing required environment variable SUPABASE_ANON_KEY (the project's public anon/publishable key — never the service_role key).",
    )
  }

  const serviceRoleKeyPresentButIgnored = Boolean(env.SUPABASE_SERVICE_ROLE_KEY)
  const agent = loadAgentAuth(env, readFile)
  if (agent) {
    const toolSet = requireNonEmpty(env, 'CLASSN_BRIDGE_TOOLS')
    if (toolSet && toolSet !== 'proposals') throw new ConfigError('CLASSN_BRIDGE_TOOLS accepts only "proposals" (leave it unset for the default).')
    return {
      supabaseUrl,
      supabaseAnonKey,
      auth: agent,
      proposals: env.CLASSN_BRIDGE_PROPOSALS === '1' || toolSet === 'proposals',
      proposalsOnly: toolSet === 'proposals',
      serviceRoleKeyPresentButIgnored,
    }
  }

  const email = requireNonEmpty(env, 'SUPABASE_TEACHER_EMAIL')
  const password = env.SUPABASE_TEACHER_PASSWORD // not trimmed — a password may legitimately start/end with whitespace
  const refreshToken = requireNonEmpty(env, 'SUPABASE_TEACHER_REFRESH_TOKEN')

  let auth: TeacherAuthConfig
  if (email && password) {
    auth = { mode: 'password', email, password }
  } else if (refreshToken) {
    auth = { mode: 'refresh_token', refreshToken }
  } else {
    throw new ConfigError(
      'Missing teacher credentials. Set either (SUPABASE_TEACHER_EMAIL and SUPABASE_TEACHER_PASSWORD) ' +
        'or SUPABASE_TEACHER_REFRESH_TOKEN. This bridge authenticates as a real teacher account through ' +
        'Supabase Auth — the same way the web app does — and must never be given a service_role key.',
    )
  }

  return {
    supabaseUrl,
    supabaseAnonKey,
    auth,
    proposals: false,
    proposalsOnly: false,
    serviceRoleKeyPresentButIgnored,
  }
}
