import { readdirSync, readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { DOCUMENT_TOOLS } from '../../smart-documents/agent/tool-map.ts'
import { HERMES_READ_TOOLS, HERMES_WRITE_TOOLS } from '../hermes-status.ts'
import { GATEWAY_TABLES, PRODUCTION_ONLY_TABLES, PROPOSED_TABLES, RESTRICTED, TOOL_REGISTRY, toolById } from './tool-registry.ts'

const repo = new URL('../../../../', import.meta.url)
const source = (path: string) => readFileSync(new URL(path, repo), 'utf-8')

/** names of the tools the deployed Edge Function registers (read from its source) */
const deployed = ['read-tools.ts', 'write-tools.ts'].flatMap((f) => [...source(`supabase/functions/teacher-agent-tools/tools/${f}`).matchAll(/^\s{2}name: '([a-z_]+)',/gm)].map((m) => m[1]))

/** tables the repository's migrations create */
const migrationTables = new Set(
  readdirSync(new URL('supabase/migrations/', repo)).flatMap((f) => [...source(`supabase/migrations/${f}`).matchAll(/create table (?:if not exists )?public\.(\w+)/g)].map((m) => m[1])),
)

describe('Universal Tool Registry (Phase 6A proposal)', () => {
  it('lists every deployed tool under its own name — none removed, none renamed', () => {
    expect(deployed).toHaveLength(12)
    const existing = TOOL_REGISTRY.filter((t) => t.status === 'existing').map((t) => t.id).sort()
    expect(existing).toEqual([...deployed].sort())
    // the 10 the Hermes Agent page shows are among them (the page is two short: see the report)
    for (const shown of [...HERMES_READ_TOOLS, ...HERMES_WRITE_TOOLS]) expect(existing).toContain(shown.name)
    expect(HERMES_READ_TOOLS.length + HERMES_WRITE_TOOLS.length).toBe(10)
  })

  it('every tool states all the registry fields, and ids are unique', () => {
    expect(new Set(TOOL_REGISTRY.map((t) => t.id)).size).toBe(TOOL_REGISTRY.length)
    for (const t of TOOL_REGISTRY) {
      expect(t.id, t.id).toMatch(/^[a-z][a-z0-9_]{2,48}$/)
      expect(t.description.length, t.id).toBeGreaterThan(8)
      expect(Object.keys(t.input).length + t.output.length, t.id).toBeGreaterThan(0)
      expect(t.output, t.id).not.toBe('')
      expect(t.timeoutMs, t.id).toBeGreaterThanOrEqual(5000)
      expect(t.timeoutMs, t.id).toBeLessThanOrEqual(60_000)
      expect(t.tokenBudget.resultChars, t.id).toBeLessThanOrEqual(12_000)
      expect(t.errors, t.id).toEqual(expect.arrayContaining(['unauthorized', 'forbidden', 'invalid_arguments', 'disabled']))
    }
  })

  it('classification decides approval: read = level 1, draft = level 2 reviewed, write = level 3 approved and audited as a change', () => {
    for (const t of TOOL_REGISTRY) {
      if (t.access === 'read') expect([t.level, t.approval, t.idempotency], t.id).toEqual([1, 'none', 'pure'])
      if (t.access === 'draft') expect([t.level, t.approval, t.audit], t.id).toEqual([2, 'review', 'proposal'])
      if (t.access === 'write') {
        expect([t.level, t.approval, t.audit], t.id).toEqual([3, 'required', 'change'])
        expect(t.idempotency, t.id).not.toBe('pure')
        expect(t.errors, t.id).toEqual(expect.arrayContaining(['approval_required', 'approval_stale', 'conflict']))
      }
    }
  })

  it('the six deployed write tools are level 3 — the same tools, now behind an approval', () => {
    const writes = TOOL_REGISTRY.filter((t) => t.status === 'existing' && t.access === 'write').map((t) => t.id).sort()
    expect(writes).toEqual(['copy_assignment_to_classrooms', 'create_assignment', 'mark_attendance_bulk', 'mark_submission_status', 'mark_submission_status_bulk', 'set_assignment_scores_bulk'])
  })

  it('scores are computed by code: no score, SGS or calculation tool needs a model; only grading analysis and wording do', () => {
    for (const t of TOOL_REGISTRY.filter((x) => x.module === 'scores' || x.module === 'sgs')) expect(t.tokenBudget.llm, t.id).toBe('none')
    const llm = TOOL_REGISTRY.filter((t) => t.tokenBudget.llm !== 'none').map((t) => t.id).sort()
    expect(llm).toEqual(['propose_assignment', 'propose_feedback', 'propose_scores', 'web_research'])
  })

  it('grading reads work without names: its tools carry student refs or the work itself, never names', () => {
    for (const t of TOOL_REGISTRY.filter((x) => x.module === 'grading')) expect(t.privacy, t.id).not.toBe('student-names')
    expect(toolById('read_submission_content')!.errors).toContain('unreadable_content')
  })

  it('every table a tool names exists in the migrations, is proposed for Phase 6, or is one of the Production-only agent tables', () => {
    const known = new Set<string>([...migrationTables, ...PROPOSED_TABLES, ...PRODUCTION_ONLY_TABLES])
    for (const t of TOOL_REGISTRY) for (const table of t.tables) expect(known.has(table), `${t.id} → ${table}`).toBe(true)
    // the score and SGS tables the proposal relies on are really in the repository
    for (const table of ['assignments', 'assignment_submissions', 'assignment_submission_resources', 'attendance_sessions', 'attendance_records', 'sgs_score_columns', 'sgs_scores', 'students']) expect(migrationTables.has(table), table).toBe(true)
    // Phase 6B: the agent tables are in the repository as a baseline generated from Production's inventory (0037)
    const baseline = readFileSync(new URL('../../../../supabase/migrations/0037_agent_tables_baseline.sql', import.meta.url), 'utf-8')
    for (const table of PRODUCTION_ONLY_TABLES) {
      expect(migrationTables.has(table), table).toBe(true)
      expect(baseline, table).toContain(`create table public.${table} (`)
    }
    // and the gateway tables of 0038 exist, while what is still only proposed does not
    for (const table of GATEWAY_TABLES) expect(migrationTables.has(table), table).toBe(true)
    for (const table of PROPOSED_TABLES) expect(migrationTables.has(table), table).toBe(false)
  })

  it('carries the 12 document tools of the document tool map, none of them a direct write', () => {
    const documents = TOOL_REGISTRY.filter((t) => t.module === 'documents')
    expect(documents.map((t) => t.id).sort()).toEqual(DOCUMENT_TOOLS.map((t) => t.name).sort())
    expect(documents.every((t) => t.access !== 'write')).toBe(true)
  })

  it('no tool exists for the restricted level: no delete, role, SQL, secret or external-SGS tool', () => {
    expect(RESTRICTED.length).toBeGreaterThanOrEqual(9)
    for (const t of TOOL_REGISTRY) {
      expect(t.id, t.id).not.toMatch(/delete|drop|sql|role|secret|token|finalize|accept|cancel|cron|schedule|notify/)
      expect(t.tables.some((x) => ['profiles', 'app_settings', 'google_oauth_connections', 'student_qr_identities'].includes(x)), t.id).toBe(false)
    }
    // memory may forget what the USER stored; that is the only removal in the registry
    expect(TOOL_REGISTRY.filter((t) => /forget|remove/.test(t.id)).map((t) => t.id)).toEqual(['forget_memory'])
  })

  it('a write that changes official student data is reached only through an approval id or is one of the six deployed tools', () => {
    const proposedWrites = TOOL_REGISTRY.filter((t) => t.access === 'write' && t.status === 'proposed')
    for (const t of proposedWrites) expect('approvalId' in t.input || t.idempotency === 'revision' || t.module === 'memory', t.id).toBe(true)
  })
})
