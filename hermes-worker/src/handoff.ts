/**
 * Handing a job's tool token to the tool bridge on the same machine.
 *
 * The runtime calls tools through its own MCP bridge, not through the
 * worker. For a web job that bridge must act as THAT job — with the job's
 * own tool token, never with a teacher login. The worker therefore writes
 * the token to one file in its private state directory just before it
 * starts the runtime, and removes it the moment the job ends. One job at a
 * time, so there is never more than one identity on disk.
 *
 * The bridge side that reads this file ("job mode") is not built in Phase
 * 6B: how the runtime passes a session to its MCP servers has to be
 * checked on the real machine first (ADR-0029 §7, blocker B2).
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Handoff {
  readonly path: string
  write(job: { id: string; tool_token: string; allowed_tools: string[]; deadline_at: string }, gateway: { url: string; publicKey: string | null }): void
  clear(): void
}

export function fileHandoff(stateDir: string): Handoff {
  const path = join(stateDir, 'current-job.json')
  return {
    path,
    write(job, gateway) {
      mkdirSync(stateDir, { recursive: true, mode: 0o700 })
      const body = { jobId: job.id, toolToken: job.tool_token, allowedTools: job.allowed_tools, expiresAt: job.deadline_at, gatewayUrl: gateway.url, publicKey: gateway.publicKey }
      writeFileSync(path, JSON.stringify(body), { mode: 0o600 })
    },
    clear() {
      rmSync(path, { force: true })
    },
  }
}
