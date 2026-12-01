import type { ChangeSetReview } from '../api/document-api.ts'
import { diffData, type ChangeSet, type DataChange, type FieldSchema, type JsonObject, type JsonValue } from '../core/index.ts'
import type { LoadedDocument } from '../api/document-api.ts'
import type { StudioApi } from '../studio-services.ts'

/**
 * A pending proposal on a document, shaped for a card in the assistant's chat: what it would change,
 * in the form's own Thai titles, with before and after. Built by the SAME review the Studio uses
 * (the proposal applied to the document as it is now) — nothing here changes anything.
 */

export interface ProposalChange {
  label: string
  kind: 'added' | 'removed' | 'changed'
  before: string
  after: string
}

export interface ProposalView {
  id: string
  documentId: string
  summary: string
  byAssistant: boolean
  /** the document moved on since the proposal was made (it is still reviewed against the current text) */
  stale: boolean
  /** it cannot be applied to the document as it is now */
  error: string | null
  /** changed fields by their top-level title, with how many places change in each */
  fields: { title: string; count: number }[]
  changes: ProposalChange[]
  total: number
  changeSet: ChangeSet
}

const MAX_CHANGES = 60

/** ["groups", 1, "members", 0, "role"] → "คณะกรรมการ / ฝ่ายงาน 2 › ผู้ได้รับแต่งตั้ง 1 › บทบาทในคณะกรรมการ" */
export function titledPath(schema: FieldSchema | undefined, path: readonly (string | number)[]): string {
  const parts: string[] = []
  let node: FieldSchema | undefined = schema
  for (const part of path) {
    if (typeof part === 'number') {
      if (parts.length) parts[parts.length - 1] += ` ${part + 1}`
      node = node?.items
    } else {
      node = node?.properties?.[part]
      parts.push(node?.title || part)
    }
  }
  return parts.join(' › ')
}

function show(value: JsonValue | undefined): string {
  if (value === undefined || value === null || value === '') return '(ว่าง)'
  if (typeof value === 'string') return value.length > 220 ? `${value.slice(0, 220)}…` : value
  if (typeof value !== 'object') return String(value)
  if (Array.isArray(value)) return `${value.length} รายการ`
  const named = value.name ?? value.text ?? value.title
  return typeof named === 'string' && named ? named : `${Object.keys(value).length} ช่อง`
}

export function proposalView(review: ChangeSetReview, schema: FieldSchema | undefined): ProposalView {
  const counts = new Map<string, number>()
  for (const c of review.changes) {
    const top = titledPath(schema, c.path.slice(0, 1))
    counts.set(top, (counts.get(top) ?? 0) + 1)
  }
  return {
    id: review.changeSet.id,
    documentId: review.changeSet.documentId,
    summary: review.changeSet.summary || 'ข้อเสนอการแก้ไข',
    byAssistant: review.changeSet.actorType === 'agent',
    stale: review.stale,
    error: review.error,
    fields: [...counts].map(([title, count]) => ({ title, count })),
    // hidden bookkeeping of a person (ids, source, date) is not something to read
    changes: review.changes
      .filter((c) => !['staffId', 'personSource', 'asOf', 'prefix', 'firstName', 'lastName'].includes(String(c.path.at(-1))))
      .slice(0, MAX_CHANGES)
      .map((c) => ({ label: titledPath(schema, c.path), kind: c.kind, before: show(c.before), after: show(c.after) })),
    total: review.changes.length,
    changeSet: review.changeSet,
  }
}

/** Pending proposals of one document, reviewed against its current text. */
export async function loadProposals(api: StudioApi, documentId: string): Promise<{ editable: boolean; proposals: ProposalView[] }> {
  const loaded = await api.load(documentId)
  const pending = (await api.listChangeSets(documentId)).filter((cs) => cs.status === 'pending')
  const reviews = await Promise.all(pending.map((cs) => api.reviewChangeSet(cs, loaded)))
  return { editable: loaded.document.status === 'draft', proposals: reviews.map((r) => proposalView(r, loaded.version.fieldSchema)) }
}

// ── Several proposals on one document: one preview ───────────────────

export type ProposalState =
  /** part of the preview; accepted with the others, oldest first */
  | 'applies'
  /** everything it changes is changed again by a later proposal: the later one stands, this one is not applied */
  | 'superseded'
  /** it cannot be applied to the document as it is now */
  | 'error'

export interface CombinedProposals {
  editable: boolean
  /** the document as it would be after every applicable proposal, oldest first — NOT saved anywhere */
  after: JsonObject
  /** stored document → after */
  changes: DataChange[]
  /** top-level fields that change */
  fields: { key: string; title: string; count: number }[]
  details: ProposalChange[]
  items: (ProposalView & { state: ProposalState })[]
}

const key = (path: readonly (string | number)[]) => path.map(String).join('\u0000')
/** a later write at `later` replaces an earlier write at `earlier` when it is the same place or a place that contains it */
const covers = (later: string, earlier: string) => later === earlier || earlier.startsWith(`${later}\u0000`)

/**
 * The places a proposal WRITES, from its commands: a field it sets or clears, a list it adds to, edits
 * or reorders. Null when that cannot be told from the commands (a prebuilt intent, a year shift): the
 * caller then uses the places that actually differ.
 */
function writePaths(commands: readonly unknown[]): string[] | null {
  const out: string[] = []
  for (const command of commands) {
    const c = command as { type?: string; path?: (string | number)[]; commands?: unknown[] }
    if (c.type === 'batch' && Array.isArray(c.commands)) {
      const inner = writePaths(c.commands)
      if (!inner) return null
      out.push(...inner)
    } else if (Array.isArray(c.path) && (c.type === 'set_field' || c.type === 'clear_field')) out.push(key(c.path))
    // a change INSIDE a list builds on what is there: it can be replaced by a later write of the list, but replaces nothing itself
    else if (Array.isArray(c.path) && ['add_block_item', 'update_block_item', 'remove_block_item', 'move_block_item'].includes(String(c.type))) out.push(key([...c.path, `#${String(c.type)}#${out.length}`]))
    else return null
  }
  return out
}
const HIDDEN = ['staffId', 'personSource', 'asOf', 'prefix', 'firstName', 'lastName']

/**
 * Pending proposals of one document as ONE preview. They are applied oldest first, each to the result
 * of the ones before it, so proposals on different fields add up and, where two touch the same place,
 * the later one wins — exactly what accepting them in that order does. A proposal is "superseded" only
 * when later ones write every place it writes (the same field, or a field that contains it); a proposal
 * on other fields, or one only partly covered, is never dropped because a newer one exists. Nothing is written: this is a computation on a copy.
 */
export async function combineProposals(api: StudioApi, loaded: LoadedDocument, changeSets: ChangeSet[]): Promise<CombinedProposals> {
  const schema = loaded.version.fieldSchema
  const pending = changeSets.filter((cs) => cs.status === 'pending').sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  let data = loaded.document.data
  const steps: { view: ProposalView; paths: string[]; error: boolean }[] = []
  for (const cs of pending) {
    // reviewed against the document AS THE EARLIER PROPOSALS LEAVE IT (the same review the Studio always used)
    const review = await api.reviewChangeSet(cs, { ...loaded, document: { ...loaded.document, data } })
    const view = proposalView({ ...review, stale: cs.baseSeq !== loaded.document.headSeq }, schema)
    steps.push({ view, paths: writePaths(cs.commands) ?? review.changes.map((c) => key(c.path)), error: Boolean(review.error) })
    if (!review.error) data = review.after
  }
  const items = steps.map((step, i) => {
    const later = steps.slice(i + 1).filter((s) => !s.error).flatMap((s) => s.paths)
    const state: ProposalState = step.error ? 'error' : step.paths.length > 0 && step.paths.every((p) => later.some((l) => covers(l, p))) ? 'superseded' : 'applies'
    return { ...step.view, state }
  })
  const changes = diffData(loaded.document.data, data)
  const counts = new Map<string, number>()
  for (const c of changes) counts.set(String(c.path[0]), (counts.get(String(c.path[0])) ?? 0) + 1)
  return {
    editable: loaded.document.status === 'draft',
    after: data,
    changes,
    fields: [...counts].map(([k, count]) => ({ key: k, title: titledPath(schema, [k]), count })),
    details: changes
      .filter((c) => !HIDDEN.includes(String(c.path.at(-1))))
      .slice(0, MAX_CHANGES)
      .map((c) => ({ label: titledPath(schema, c.path), kind: c.kind, before: show(c.before), after: show(c.after) })),
    items,
  }
}

/** The combined proposals of a document, read through the Studio API. */
export async function loadCombined(api: StudioApi, documentId: string): Promise<CombinedProposals> {
  const loaded = await api.load(documentId)
  return combineProposals(api, loaded, await api.listChangeSets(documentId))
}

export interface AcceptOutcome {
  /** summaries of the proposals that were applied (each is now a revision of the document) */
  accepted: string[]
  /** the proposal that could not be applied, and why — everything after it was NOT attempted */
  failed: { summary: string; reason: string } | null
  /** proposals not attempted because an earlier one failed (they are still pending) */
  notAttempted: string[]
  /** replaced proposals closed as rejected (only when everything applicable was applied) */
  closed: number
}

/**
 * Accept what the preview shows: the applicable proposals in order (each becomes a revision of the
 * teacher, linked to its proposal, through the same API as always). If one fails, the work STOPS there
 * — later proposals were previewed on top of it — and the outcome says exactly which were applied,
 * which failed and which were not attempted; nothing is reported as done that was not. Replaced
 * proposals are closed as rejected only after everything applicable succeeded, so an older result can
 * never be applied over a newer one later. Proposals in error stay as they are.
 */
export async function acceptCombined(api: StudioApi, combined: CombinedProposals): Promise<AcceptOutcome> {
  const outcome: AcceptOutcome = { accepted: [], failed: null, notAttempted: [], closed: 0 }
  const applicable = combined.items.filter((item) => item.state === 'applies')
  for (const [i, item] of applicable.entries()) {
    try {
      await api.acceptChangeSet(item.changeSet)
      outcome.accepted.push(item.summary)
    } catch (err) {
      outcome.failed = { summary: item.summary, reason: (err as Error).message || 'ไม่ทราบสาเหตุ' }
      outcome.notAttempted = applicable.slice(i + 1).map((x) => x.summary)
      return outcome
    }
  }
  for (const item of combined.items) {
    if (item.state !== 'superseded') continue
    try {
      await api.rejectChangeSet(item.id)
      outcome.closed += 1
    } catch {
      // it stays pending and is shown again; nothing was applied wrongly
    }
  }
  return outcome
}

/** One honest sentence about an accept: what was applied, what failed, what was left. */
export function acceptMessage(outcome: AcceptOutcome): { tone: 'ok' | 'error'; text: string } {
  const list = (items: string[]) => items.map((s) => `“${s}”`).join(', ')
  if (!outcome.failed) {
    return { tone: 'ok', text: `ยอมรับแล้ว ${outcome.accepted.length} รายการ — เอกสารอัปเดตเป็นฉบับแก้ไขใหม่${outcome.closed ? ` (ปิดข้อเสนอเก่าที่ถูกแทนที่ ${outcome.closed} รายการ)` : ''}` }
  }
  const parts = [
    outcome.accepted.length ? `บันทึกแล้ว ${outcome.accepted.length} รายการ: ${list(outcome.accepted)}` : 'ยังไม่มีรายการใดถูกบันทึก',
    `ไม่สำเร็จ: ${list([outcome.failed.summary])} (${outcome.failed.reason})`,
    ...(outcome.notAttempted.length ? [`ยังไม่ได้ดำเนินการ ${outcome.notAttempted.length} รายการ: ${list(outcome.notAttempted)}`] : []),
    'รายการที่ยังไม่สำเร็จยังรออยู่ในการ์ดนี้ ลองยอมรับอีกครั้งหรือปฏิเสธได้',
  ]
  return { tone: 'error', text: parts.join(' · ') }
}
