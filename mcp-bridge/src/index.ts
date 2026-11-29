#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'

import { AgentEdgeFunctionClient } from './agent-client.js'
import { ConfigError, defaultAgentTokenFile, loadConfig, type BridgeConfig } from './config.js'
import { EdgeFunctionClient } from './edge-function-client.js'
import { link } from './link.js'
import { logError, logInfo } from './logger.js'
import { createServer, type ToolCaller } from './server.js'
import { ALL_TOOL_NAMES, READ_TOOL_NAMES, WRITE_TOOL_NAMES } from './tool-schemas.js'
import { TeacherAuthError, TeacherSession, type TeacherBridgeConfig } from './teacher-session.js'

export const BRIDGE_VERSION = 'repo-0.3.0'

/**
 * Process entry point.
 *
 *   (no argument)   the MCP stdio server, as Hermes starts it
 *   link <code> --replace-existing-connection
 *                   token mode, once: trade a link code for this bridge's own token
 *   probe           report what this bridge would expose and whether the server
 *                   accepts it — no model, no tool that changes anything
 *
 * Fails fast (clear stderr message, exit code 1) on any startup problem.
 * Every message goes to stderr: stdout belongs to the MCP transport.
 */
function makeCaller(config: BridgeConfig): { caller: ToolCaller; agent: AgentEdgeFunctionClient | null; session: TeacherSession | null } {
  if (config.auth.mode === 'agent_token') {
    const agent = new AgentEdgeFunctionClient(config.auth, config.supabaseUrl, config.supabaseAnonKey)
    return { caller: agent, agent, session: null }
  }
  const session = new TeacherSession(config as TeacherBridgeConfig)
  return { caller: new EdgeFunctionClient(session, config.supabaseUrl, config.supabaseAnonKey), agent: null, session }
}

/** token mode: read tools only by default; CLASSN_BRIDGE_PROPOSALS=1 adds the write tools; CLASSN_BRIDGE_TOOLS=proposals gives the write tools alone */
function toolsFor(config: BridgeConfig) {
  if (config.auth.mode !== 'agent_token') return ALL_TOOL_NAMES
  if (config.proposalsOnly) return WRITE_TOOL_NAMES
  return config.proposals ? ALL_TOOL_NAMES : READ_TOOL_NAMES
}

async function serve(): Promise<void> {
  const config = loadConfig(process.env)
  if (config.serviceRoleKeyPresentButIgnored) {
    logInfo(
      'SUPABASE_SERVICE_ROLE_KEY is set in this environment but is NEVER read by this bridge — ' +
        'remove it, it has no effect here and should not be present on a machine running Hermes.',
    )
  }
  const { caller, agent, session } = makeCaller(config)
  if (agent) {
    const beat = await agent.heartbeat(BRIDGE_VERSION).catch(() => ({ ok: false, code: 'network_error' }))
    if (!beat.ok && beat.code === 'unauthorized') throw new ConfigError('The server does not accept this bridge\'s token (revoked, expired or another Telegram account). Run "link" with a new code.')
    if (!beat.ok) logInfo(`heartbeat not recorded (${beat.code}); tools will still be tried`)
  } else if (session) {
    // Sign in once up front so a bad credential is reported immediately.
    await session.ensureValidSession()
  }
  const tools = toolsFor(config)
  const { server } = createServer(caller, { tools, mode: agent ? 'agent' : 'teacher' })
  const transport = new StdioServerTransport()
  await server.connect(transport)
  logInfo(`connected over stdio — ${agent ? 'TOKEN mode (agent of one teacher)' : 'teacher-login mode'} — registered ${tools.length} tools: ${tools.join(', ')}`)
}

async function probe(): Promise<void> {
  const config = loadConfig(process.env)
  const tools = toolsFor(config)
  logInfo(`mode: ${config.auth.mode === 'agent_token' ? 'token' : 'teacher login'} · would register ${tools.length} tools: ${tools.join(', ')}`)
  const { caller, agent } = makeCaller(config)
  if (agent) {
    const beat = await agent.heartbeat(BRIDGE_VERSION).catch((err: unknown) => ({ ok: false, code: err instanceof Error ? err.message : 'network_error' }))
    logInfo(`server accepts this token: ${beat.ok ? 'yes' : `no (${beat.code})`}`)
  }
  const read = await caller.callTool('list_classrooms', {})
  const count = read.ok ? ((read.data as { classrooms?: unknown[] })?.classrooms?.length ?? 0) : null
  logInfo(read.ok ? `read check: list_classrooms answered (${count} classrooms)` : `read check failed: ${read.error.code}`)
  if (!read.ok) process.exitCode = 1
}

async function linkCommand(args: string[]): Promise<void> {
  const supabaseUrl = process.env.SUPABASE_URL?.trim()
  const publicKey = process.env.SUPABASE_ANON_KEY?.trim()
  if (!supabaseUrl || !publicKey) throw new ConfigError('link needs SUPABASE_URL and SUPABASE_ANON_KEY (the public key).')
  const result = await link({
    supabaseUrl,
    publicKey,
    code: args.find((a) => !a.startsWith('--')) ?? '',
    telegramUserId: process.env.CLASSN_AGENT_TELEGRAM_ID?.trim() ?? '',
    tokenFile: defaultAgentTokenFile(process.env),
    replaceExisting: args.includes('--replace-existing-connection'),
  })
  logInfo(`linked. Token written to ${result.tokenFile} (ends …${result.hint}). Set CLASSN_AGENT_TOKEN_FILE to this path and remove the teacher login from config.yaml.`)
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2)
  if (command === 'link') return linkCommand(rest)
  if (command === 'probe') return probe()
  return serve()
}

main().catch((err) => {
  if (err instanceof ConfigError) {
    logError('Configuration error', err)
  } else if (err instanceof TeacherAuthError) {
    logError('Teacher authentication failed at startup', err)
  } else {
    logError('Fatal error starting teacher-agent-mcp-bridge', err)
  }
  process.exit(1)
})
