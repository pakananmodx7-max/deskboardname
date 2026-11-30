/**
 * Runtime Adapter (Phase 6B). The worker does not know which runtime, which
 * provider or which model answers: it hands a job to an adapter and takes
 * back text plus whatever usage the runtime itself reported.
 *
 * An adapter NEVER names a provider's model. The runtime's own
 * configuration decides that — it is one thing on the owner's machine today
 * and may be another tomorrow — and the adapter passes back what the
 * runtime says it used.
 */

export interface RuntimeJob {
  id: string
  kind: string
  /** the complete text for the runtime: rules, page context (as data) and the user's request */
  prompt: string
  allowedTools: string[]
  sessionKey: string
}

export interface RuntimeUsage {
  model?: string
  provider?: string
  input_tokens?: number
  output_tokens?: number
}

export interface RunResult {
  text: string
  usage: RuntimeUsage
}

export interface ProbeResult {
  ok: boolean
  detail: string
  /** what the runtime calls its agent / reports as its model, when it says so */
  reported?: string
}

export interface RunOptions {
  signal: AbortSignal
  /** only the mock adapter calls tools itself; a real runtime calls them through its own MCP bridge */
  callTool?: (tool: string, args: unknown) => Promise<unknown>
}

export interface RuntimeAdapter {
  readonly name: string
  /**
   * true when the runtime calls Class N with ITS OWN linked identity (its MCP bridge and connection
   * token) rather than with the job's token. Such a worker must be bound to that one teacher: the
   * worker refuses to take jobs until the gateway confirms it is (migration 0040).
   */
  readonly usesRuntimeTools: boolean
  /** is the runtime there? Must not start a model call. */
  probe(): Promise<ProbeResult>
  run(job: RuntimeJob, options: RunOptions): Promise<RunResult>
}

export class AdapterError extends Error {
  constructor(
    message: string,
    readonly code: string,
    /** true when another attempt may succeed (runtime not reachable, 5xx); false for a refusal */
    readonly retryable: boolean,
  ) {
    super(message)
  }
}
