/**
 * Mock runtime — for tests and for a local end-to-end run of the queue
 * without any model. It calls no network and no LLM. `HERMES_ALLOW_MOCK=1`
 * is required to select it, so it can never answer a real user by mistake.
 */
import { AdapterError, type ProbeResult, type RunOptions, type RunResult, type RuntimeAdapter, type RuntimeJob } from './types.js'

export type MockScript = (job: RuntimeJob, options: RunOptions) => Promise<RunResult>

export class MockAdapter implements RuntimeAdapter {
  readonly name = 'mock'
  readonly usesRuntimeTools = false
  constructor(private readonly script?: MockScript) {}

  probe(): Promise<ProbeResult> {
    return Promise.resolve({ ok: true, detail: 'mock runtime (no model is called)', reported: 'mock' })
  }

  async run(job: RuntimeJob, options: RunOptions): Promise<RunResult> {
    if (options.signal.aborted) throw new AdapterError('aborted', 'aborted', false)
    if (this.script) return this.script(job, options)
    return { text: `[mock] ${job.kind}: ${job.prompt.length} characters received, ${job.allowedTools.length} tools allowed`, usage: { model: 'mock', provider: 'mock', input_tokens: 0, output_tokens: 0 } }
  }
}

/** Tests only: a mock run that makes ONE tool call through the gateway and reports whether it was accepted. */
export const toolProbeScript =
  (tool: string): MockScript =>
  async (job, options) => {
    const answer = (await options.callTool?.(tool, {})) as { ok?: unknown } | undefined
    return { text: `[mock] ${job.kind}: tool ${tool} answered ok=${String(answer?.ok)}`, usage: { model: 'mock', provider: 'mock', input_tokens: 0, output_tokens: 0 } }
  }
