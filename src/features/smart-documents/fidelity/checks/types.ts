import type { DataPath, DocumentCommand } from '../../core/index.ts'

/**
 * Deterministic document checks (no LLM). Every finding is a proposal: a
 * fix is a Document Command that goes into a Change Set for the user to
 * accept — nothing is applied automatically and no fact is invented.
 */

/** the four kinds of change the product keeps apart (review screen, reports) */
export type ChangeCategory =
  /** the look of the original: fonts, sizes, margins, spacing — a check never proposes changing these */
  | 'layout_fidelity'
  /** fixing mistakes of the source: numbering, spelling, inconsistent names, dates */
  | 'content_correction'
  /** another school's data replaced by this school's (School Profile / Staff Directory) */
  | 'school_data_replacement'
  /** adding/removing/moving items, sections or pages */
  | 'structural_change'

export type Severity = 'error' | 'warning' | 'info'

export interface Finding {
  rule: string
  severity: Severity
  category: ChangeCategory
  /** where in the document data ([] = whole document) */
  path: DataPath
  message: string
  /** deterministic fix, when one exists */
  fix?: DocumentCommand
  /**
   * who can resolve it when there is no deterministic fix:
   * "user" = a fact only a person knows (a name, a date) — never guessed;
   * "hermes" = needs language understanding (draft duties, wording) — Phase 6, still a proposal
   */
  needs?: 'user' | 'hermes'
}

export interface ValidationReport {
  findings: Finding[]
  errors: number
  warnings: number
  /** fixes that can be applied without asking anything */
  autoFixable: number
  ok: boolean
}

export function summarize(findings: Finding[]): ValidationReport {
  const errors = findings.filter((f) => f.severity === 'error').length
  return { findings, errors, warnings: findings.filter((f) => f.severity === 'warning').length, autoFixable: findings.filter((f) => f.fix).length, ok: errors === 0 }
}
