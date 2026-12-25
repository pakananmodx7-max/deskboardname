/**
 * Undo / redo for the note editor (client side only).
 *
 * The note autosaves a moment after typing stops, so an accidental delete
 * (select-all then Backspace, a cut, a wrong paste) used to be gone as soon
 * as it was saved, and phones have no Ctrl+Z at all. This keeps a short
 * in-memory history of the editor's fields while the note is open:
 *
 * - typing in one burst is one step (a pause of GROUP_MS starts a new step);
 * - a deletion never joins a step of typing, so "undo" brings back exactly
 *   what was deleted;
 * - undoing restores the text in the editor and saves it again like any
 *   other edit. Nothing here touches the database directly.
 */

export interface NoteFields {
  title: string
  body: string
  category: string
  tags: string
}

type ChangeKind = 'insert' | 'delete' | 'other'

export interface NoteHistory {
  past: NoteFields[]
  present: NoteFields
  future: NoteFields[]
  /** time of the last recorded change (ms), 0 after undo/redo */
  lastAt: number
  lastKind: ChangeKind | null
}

export const HISTORY_LIMIT = 100
export const GROUP_MS = 1000
/** A single change that removes at least this many characters offers an undo toast. */
export const BIG_DELETE_CHARS = 15

const FIELDS: (keyof NoteFields)[] = ['title', 'body', 'category', 'tags']

export function sameFields(a: NoteFields, b: NoteFields): boolean {
  return FIELDS.every((k) => a[k] === b[k])
}

function totalLength(f: NoteFields): number {
  return FIELDS.reduce((n, k) => n + f[k].length, 0)
}

/** Characters removed by going from `prev` to `next` (0 when text was only added). */
export function deletedChars(prev: NoteFields, next: NoteFields): number {
  return FIELDS.reduce((n, k) => n + Math.max(0, prev[k].length - next[k].length), 0)
}

function kindOf(prev: NoteFields, next: NoteFields): ChangeKind {
  const diff = totalLength(next) - totalLength(prev)
  if (diff < 0) return 'delete'
  if (diff > 0) return 'insert'
  return 'other'
}

export function createHistory(present: NoteFields): NoteHistory {
  return { past: [], present, future: [], lastAt: 0, lastKind: null }
}

export function record(history: NoteHistory, next: NoteFields, now: number): NoteHistory {
  if (sameFields(history.present, next)) return history
  const kind = kindOf(history.present, next)
  const group =
    history.lastAt > 0 &&
    now - history.lastAt < GROUP_MS &&
    kind === history.lastKind &&
    kind !== 'other' &&
    deletedChars(history.present, next) < BIG_DELETE_CHARS
  if (group) return { ...history, present: next, future: [], lastAt: now }
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
    lastAt: now,
    lastKind: kind,
  }
}

export function canUndo(history: NoteHistory): boolean {
  return history.past.length > 0
}

export function canRedo(history: NoteHistory): boolean {
  return history.future.length > 0
}

export function undo(history: NoteHistory): NoteHistory {
  if (!canUndo(history)) return history
  const previous = history.past[history.past.length - 1]
  return { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future], lastAt: 0, lastKind: null }
}

export function redo(history: NoteHistory): NoteHistory {
  if (!canRedo(history)) return history
  const [next, ...rest] = history.future
  return { past: [...history.past, history.present], present: next, future: rest, lastAt: 0, lastKind: null }
}
