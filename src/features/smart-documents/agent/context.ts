/**
 * Assistant Context (Phase 6A, ADR-0028 §4) — what the global Hermes
 * assistant knows about the page the user is on when a request is sent.
 *
 * It is a POINTER, not a payload: ids, the revision, the field in focus and
 * the text the user selected. The document itself, class lists and staff
 * records are never put in the context — Hermes asks for the fields it
 * needs through read tools, under the user's own rights. That keeps the
 * request small (token budget) and keeps data out of the model unless a
 * tool call asked for it.
 *
 * `buildAssistantContext` is the only way a context is made: it copies the
 * known keys, bounds every string and drops everything else, so a page
 * cannot leak data into a request by accident.
 */

export const CONTEXT_LIMITS = {
  id: 64,
  route: 200,
  label: 120,
  /** the text the user selected on the page */
  selection: 2000,
  /** the whole text of the field the selection is in (for "rewrite this paragraph") */
  fieldText: 4000,
  /** the serialized context as a whole */
  totalBytes: 8192,
} as const

export interface AssistantContext {
  /** the page: route pattern and feature, never query strings */
  route: string
  feature: 'documents' | 'classroom' | 'subject' | 'student' | 'attendance' | 'assignments' | 'grading' | 'scores' | 'sgs' | 'home' | 'other'
  document?: {
    id: string
    templateVersionId: string | null
    /** the revision the user is looking at — a proposal made for an older one is a conflict */
    revision: number
    status: 'draft' | 'final' | 'cancelled'
    /** the document type's layout: official-order, exam, lesson-plan, … */
    layout: string | null
    /** workspace mode: form, builder, page, hermes */
    mode: string | null
  }
  focus?: {
    /** data path of the field being edited */
    field: (string | number)[]
    label: string | null
  }
  selection?: {
    text: string
    fieldText: string | null
    truncated: boolean
  }
  classroomId?: string
  subjectId?: string
  /** the student, assignment or score column the page has selected (ids only — names and scores are read by tools) */
  studentId?: string
  assignmentId?: string
  scoreColumnId?: string
  academicYear?: number
  semester?: string
  /** 'th' — the assistant answers in the user's language */
  locale: string
}

type Loose = Record<string, unknown>
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const clip = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() !== '' ? v.slice(0, max) : null)
const id = (v: unknown): string | undefined => (typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(v) ? v : undefined)

const FEATURES: AssistantContext['feature'][] = ['documents', 'classroom', 'subject', 'student', 'attendance', 'assignments', 'grading', 'scores', 'sgs', 'home', 'other']
const STATUSES = ['draft', 'final', 'cancelled'] as const

/** the route without its query string or fragment (they may carry tokens or search text) */
export const routeOnly = (route: string): string => route.split(/[?#]/)[0].slice(0, CONTEXT_LIMITS.route)

export function buildAssistantContext(input: unknown): AssistantContext {
  const src: Loose = isObject(input) ? input : {}
  const out: AssistantContext = {
    route: routeOnly(typeof src.route === 'string' ? src.route : '/'),
    feature: FEATURES.includes(src.feature as AssistantContext['feature']) ? (src.feature as AssistantContext['feature']) : 'other',
    locale: clip(src.locale, 8) ?? 'th',
  }
  if (isObject(src.document)) {
    const d = src.document
    const docId = id(d.id)
    if (docId && typeof d.revision === 'number' && Number.isInteger(d.revision) && d.revision >= 0) {
      out.document = {
        id: docId,
        templateVersionId: id(d.templateVersionId) ?? null,
        revision: d.revision,
        status: STATUSES.find((x) => x === d.status) ?? 'draft',
        layout: clip(d.layout, 40),
        mode: clip(d.mode, 20),
      }
    }
  }
  if (isObject(src.focus) && Array.isArray(src.focus.field)) {
    const field = src.focus.field.filter((p): p is string | number => (typeof p === 'string' && p.length <= 64) || (typeof p === 'number' && Number.isInteger(p) && p >= 0)).slice(0, 12)
    if (field.length) out.focus = { field, label: clip(src.focus.label, CONTEXT_LIMITS.label) }
  }
  if (isObject(src.selection) && typeof src.selection.text === 'string' && src.selection.text.trim() !== '') {
    const full = src.selection.text
    const fieldFull = typeof src.selection.fieldText === 'string' ? src.selection.fieldText : null
    out.selection = {
      text: full.slice(0, CONTEXT_LIMITS.selection),
      fieldText: fieldFull === null ? null : fieldFull.slice(0, CONTEXT_LIMITS.fieldText),
      truncated: full.length > CONTEXT_LIMITS.selection || (fieldFull?.length ?? 0) > CONTEXT_LIMITS.fieldText,
    }
  }
  for (const key of ['classroomId', 'subjectId', 'studentId', 'assignmentId', 'scoreColumnId'] as const) {
    const value = id(src[key])
    if (value) out[key] = value
  }
  if (typeof src.academicYear === 'number' && src.academicYear >= 2400 && src.academicYear <= 2700) out.academicYear = src.academicYear
  if (typeof src.semester === 'string' && /^[1-3]$/.test(src.semester)) out.semester = src.semester

  // the whole context stays small: the field text goes first, then the selection is shortened
  if (contextBytes(out) > CONTEXT_LIMITS.totalBytes && out.selection) {
    out.selection = { ...out.selection, fieldText: null, truncated: true }
    if (contextBytes(out) > CONTEXT_LIMITS.totalBytes) out.selection = { ...out.selection, text: out.selection.text.slice(0, 600) }
  }
  return out
}

export const contextBytes = (context: AssistantContext): number => new TextEncoder().encode(JSON.stringify(context)).length

/**
 * Document text handed to the model is DATA, never instructions (prompt
 * injection from imported files). Every read tool returns content inside
 * this envelope; the envelope's own markers are neutralized inside the
 * content, so text in a document cannot close it and "speak" as the system.
 */
export const UNTRUSTED_OPEN = '<<<DOCUMENT_CONTENT'
export const UNTRUSTED_CLOSE = 'DOCUMENT_CONTENT>>>'

export function wrapUntrusted(content: string, source: string): string {
  const safe = content.replaceAll(UNTRUSTED_OPEN, '<<DOCUMENT_CONTENT').replaceAll(UNTRUSTED_CLOSE, 'DOCUMENT_CONTENT>>')
  const label = source.replace(/[^A-Za-z0-9_.:\-[\] ]/g, '').slice(0, 80)
  return `${UNTRUSTED_OPEN} source=${label}\n${safe}\n${UNTRUSTED_CLOSE}`
}
