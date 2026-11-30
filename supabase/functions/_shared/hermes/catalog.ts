/**
 * Every tool the Hermes agent may call through the hermes-agent Edge
 * Function, with its kind and group. Pure data/logic (no Deno, no npm).
 *
 * Teacher tools keep the existing names and argument contracts of
 * teacher-agent-tools (the same handlers run). The difference is HOW they
 * run: from the agent, a write tool never executes — it becomes an
 * approval request that only the teacher can approve in Class N.
 */
import { DOCUMENT_PROPOSE_TOOLS, DOCUMENT_READ_TOOLS, DOCUMENT_WRITE_TOOLS } from './documents.ts'
import { SECRETARY_DESCRIPTIONS, SECRETARY_READ_TOOLS, SECRETARY_WRITE_TOOLS, type SecretaryToolName } from './secretary.ts'

/** propose = records a proposal row that changes nothing (a document Change Set); a person applies it elsewhere */
export type ToolKind = 'read' | 'write' | 'propose'
export type ToolGroup = 'teacher' | 'secretary' | 'system' | 'document'

export interface CatalogEntry {
  name: string
  kind: ToolKind
  group: ToolGroup
}

export const TEACHER_READ_TOOLS = ['list_classrooms', 'list_assignments', 'get_missing_submissions', 'get_classroom_summary', 'get_student_summary', 'get_classroom_submission_summary'] as const
export const TEACHER_WRITE_TOOLS = ['create_assignment', 'copy_assignment_to_classrooms', 'mark_attendance_bulk', 'mark_submission_status', 'mark_submission_status_bulk', 'set_assignment_scores_bulk'] as const

/** The agent asks how one of its proposals is going. */
export const SYSTEM_TOOLS = ['get_action_request_status'] as const

export const AGENT_CATALOG: CatalogEntry[] = [
  ...TEACHER_READ_TOOLS.map((name) => ({ name, kind: 'read' as const, group: 'teacher' as const })),
  ...TEACHER_WRITE_TOOLS.map((name) => ({ name, kind: 'write' as const, group: 'teacher' as const })),
  ...SECRETARY_READ_TOOLS.map((name) => ({ name, kind: 'read' as const, group: 'secretary' as const })),
  ...SECRETARY_WRITE_TOOLS.map((name) => ({ name, kind: 'write' as const, group: 'secretary' as const })),
  ...SYSTEM_TOOLS.map((name) => ({ name, kind: 'read' as const, group: 'system' as const })),
  // Phase 6D — all off until named in HERMES_AGENT_DOCUMENT_TOOLS
  ...DOCUMENT_READ_TOOLS.map((name) => ({ name, kind: 'read' as const, group: 'document' as const })),
  ...DOCUMENT_PROPOSE_TOOLS.map((name) => ({ name, kind: 'propose' as const, group: 'document' as const })),
  ...DOCUMENT_WRITE_TOOLS.map((name) => ({ name, kind: 'write' as const, group: 'document' as const })),
]

const byName = new Map(AGENT_CATALOG.map((e) => [e.name, e]))

export function catalogEntry(name: string): CatalogEntry | undefined {
  return byName.get(name)
}

export function isSecretaryTool(name: string): name is SecretaryToolName {
  return byName.get(name)?.group === 'secretary'
}

export { SECRETARY_DESCRIPTIONS }

/** Tools switched off with HERMES_AGENT_DISABLED_TOOLS="a,b". */
export function parseDisabledTools(value: string | undefined | null): Set<string> {
  return new Set((value ?? '').split(',').map((s) => s.trim()).filter(Boolean))
}

// ==================================================
// Rate limiting (events per connection per minute)
// ==================================================

export const RATE_LIMIT_PER_MINUTE = 60

export function isRateLimited(recentEvents: number, limit = RATE_LIMIT_PER_MINUTE): boolean {
  return recentEvents >= limit
}

// ==================================================
// Activity-log redaction: argument NAMES and sizes only, never values
// (no student names, scores, note text or ids of pupils in the log).
// ==================================================

export function redactArgs(args: Record<string, unknown>): Record<string, unknown> {
  const keys = Object.keys(args).sort()
  const sizes: Record<string, number> = {}
  for (const k of keys) {
    const v = args[k]
    if (Array.isArray(v)) sizes[k] = v.length
  }
  return Object.keys(sizes).length ? { keys, sizes } : { keys }
}

/** Removes the agent-only `idempotencyKey` field before the tool's own schema check. */
export function splitIdempotencyKey(args: Record<string, unknown>): { args: Record<string, unknown>; idempotencyKey: unknown } {
  const { idempotencyKey, ...rest } = args
  return { args: rest, idempotencyKey }
}

/** Stable JSON (sorted keys) — used to derive a default idempotency key. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

/**
 * Without an explicit key, the same tool + same arguments from the same
 * connection within a 10-minute window maps to the same request, so an
 * agent that retries or repeats itself cannot queue duplicates.
 */
export function defaultIdempotencyBasis(connectionId: string, tool: string, args: Record<string, unknown>, now = Date.now()): string {
  return `${connectionId}|${tool}|${canonicalJson(args)}|${Math.floor(now / 600_000)}`
}
