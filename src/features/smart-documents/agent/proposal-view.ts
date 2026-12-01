import type { ChangeSetReview } from '../api/document-api.ts'
import type { ChangeSet, FieldSchema, JsonValue } from '../core/index.ts'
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
