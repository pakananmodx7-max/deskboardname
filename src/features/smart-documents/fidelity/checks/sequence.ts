import { toArabic } from './thai.ts'

/**
 * Numbering as written in a source document ("1.", "๒.๑", "5.12") checked
 * against what it should be. Used when a document is imported: the system
 * itself never stores item numbers (they are computed when rendering), so
 * once imported the numbering cannot be wrong again.
 */

export interface SequenceIssue { index: number; label: string; expected: string; kind: 'duplicate' | 'gap' | 'wrong_parent' | 'missing' | 'out_of_order' }

/** "๒.๑" → [2, 1]; null when the label holds no number */
export function parseLabel(label: string): number[] | null {
  const m = /^\s*((?:[0-9๐-๙]+\s*\.\s*)*[0-9๐-๙]+)\s*[.)]?/.exec(label)
  if (!m) return null
  return toArabic(m[1]).split('.').map((s) => Number(s.trim()))
}

/**
 * @param labels   labels in document order (one list: top-level headings, or the members of one group)
 * @param parent   expected prefix, e.g. [2] for the members of group 2 (labels "2.1", "2.2" …)
 */
export function checkSequence(labels: (string | null)[], parent: number[] = []): SequenceIssue[] {
  const issues: SequenceIssue[] = []
  const seen = new Set<number>()
  labels.forEach((label, index) => {
    const expectedNumbers = [...parent, index + 1]
    const expected = expectedNumbers.join('.')
    const parsed = label === null ? null : parseLabel(label)
    if (!parsed) return void issues.push({ index, label: label ?? '', expected, kind: 'missing' })
    const own = parsed[parsed.length - 1]
    const prefix = parsed.slice(0, -1)
    // a list may be written flat ("1.", "2.") even under a parent — only a different, explicit parent is wrong
    const parentWrong = prefix.length > 0 && prefix.join('.') !== parent.join('.')
    if (parentWrong) issues.push({ index, label: label as string, expected, kind: 'wrong_parent' })
    else if (seen.has(own)) issues.push({ index, label: label as string, expected, kind: 'duplicate' })
    else if (own !== index + 1) issues.push({ index, label: label as string, expected, kind: own > index + 1 ? 'gap' : 'out_of_order' })
    seen.add(own)
  })
  return issues
}
