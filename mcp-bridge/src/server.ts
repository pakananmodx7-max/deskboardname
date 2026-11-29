import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { RegisteredTool } from '@modelcontextprotocol/sdk/server/mcp.js'

import type { AgentToolResult } from './edge-function-client.js'
import { logError } from './logger.js'
import { describeTool, toolSchemas, type ToolName } from './tool-schemas.js'

const SERVER_NAME = 'teacher-agent-tools-bridge'
const SERVER_VERSION = '0.1.0'

export interface CreatedServer {
  server: McpServer
  /** Exposed only so tests can call a registered tool's handler
   * directly without spinning up a real transport — index.ts never
   * touches this, it only connects `server`. */
  registeredTools: Record<string, RegisteredTool>
}

/**
 * Builds the MCP server and registers exactly the tools declared in
 * tool-schemas.ts (currently 12: 6 read + 6 write) — nothing else, and
 * this loop itself never distinguishes read from write: whether a given tool
 * mutates data is entirely a property of tool-schemas.ts's own
 * `annotations`/description for that entry, not of anything here. Each
 * tool's handler does nothing but call the Edge Function through
 * `client` and translate its response into an MCP CallToolResult; no
 * business logic (ownership checks, argument validation beyond the zod
 * shape Hermes itself will already enforce before sending, response
 * shaping) lives here — a write tool's actual mutation happens entirely
 * inside the already-deployed, already-authenticated teacher-agent-tools
 * Edge Function, exactly like every read.
 */
/** Anything that can run a tool on the server: the teacher-login client or the agent-token client. */
export interface ToolCaller {
  callTool(tool: string, args: Record<string, unknown>): Promise<AgentToolResult>
}

export interface ServerOptions {
  /** which tools to register (default: all of tool-schemas.ts) */
  tools?: readonly ToolName[]
  /** 'agent': write tools are described as proposals the teacher must approve */
  mode?: 'teacher' | 'agent'
}

export function createServer(client: ToolCaller, options: ServerOptions = {}): CreatedServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION })
  const registeredTools: Record<string, RegisteredTool> = {}

  const selected = new Set<string>(options.tools ?? Object.keys(toolSchemas))
  for (const [name, schema] of Object.entries(toolSchemas)) {
    if (!selected.has(name)) continue
    registeredTools[name] = server.registerTool(
      name,
      { description: describeTool(name as ToolName, options.mode ?? 'teacher'), inputSchema: schema.input, annotations: schema.annotations },
      async (args: Record<string, unknown>) => {
        try {
          const result = await client.callTool(name, args)

          if (!result.ok) {
            return {
              isError: true,
              content: [
                {
                  type: 'text' as const,
                  text: `${result.error.code}: ${result.error.message}`,
                },
              ],
            }
          }

          return {
            content: [{ type: 'text' as const, text: JSON.stringify(result.data, null, 2) }],
            structuredContent: (result.data ?? {}) as Record<string, unknown>,
          }
        } catch (err) {
          // Backstop only — every expected failure (auth, network,
          // malformed response) is already caught inside
          // EdgeFunctionClient.callTool and returned as a normal
          // `{ ok: false }` result above, never thrown. Reaching this
          // branch means something unexpected happened; it is logged
          // to stderr (never to the MCP response, which could reach
          // Hermes/Telegram) and reported to the caller generically.
          logError(`Unhandled error while running tool "${name}"`, err)
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: 'internal_error: The bridge hit an unexpected error. See the bridge process stderr for details.',
              },
            ],
          }
        }
      },
    )
  }

  return { server, registeredTools }
}
