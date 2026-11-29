import { validateForSave, type FieldSchema, type JsonObject, type ValidationIssue } from '../core/index.ts'
import { validateExam } from '../exam/validate.ts'
import type { DocumentProfile } from '../fidelity/analysis/profile.ts'
import { checkCommitteeDocument } from '../fidelity/checks/committee.ts'
import { checkExamDocument } from '../fidelity/checks/exam.ts'
import { summarize, type ChangeCategory, type Finding, type ValidationReport } from '../fidelity/checks/types.ts'
import type { FontPolicyResult } from '../fidelity/fonts/policy.ts'
import type { LayoutFinding } from '../fidelity/layout/types.ts'

/**
 * One report for the workspace: schema, content (by profile), layout and
 * fonts. Pure — it renders nothing and calls no renderer, so it can run on
 * every change. What blocks export is decided here, in one place.
 */

export interface WorkspaceValidation {
  /** required / type problems from the template's field schema */
  schema: ValidationIssue[]
  /** deterministic content checks of the document profile */
  content: ValidationReport
  layout: LayoutFinding[]
  fonts: FontPolicyResult | null
  /** findings that stop a final document (not a draft) from being produced */
  blocking: Finding[]
  counts: Record<ChangeCategory | 'schema', number>
  ok: boolean
}

export interface ValidationInput {
  schema: FieldSchema
  data: JsonObject
  profile: DocumentProfile
  /** a final document must be complete; a draft may still have gaps */
  requireComplete: boolean
  schoolName?: string
  layout?: LayoutFinding[]
  fonts?: FontPolicyResult | null
}

/** content checks per profile; a profile without a check set gets none (no invented findings) */
export function contentFindings(profile: DocumentProfile, data: JsonObject, schoolName?: string): Finding[] {
  if (profile === 'appointment_order') return checkCommitteeDocument(data, { schoolName })
  // an exam built in the system (parts) has its own checks; an imported, flat exam keeps the Phase 3 checker
  if (profile === 'exam') return Array.isArray(data.parts) ? validateExam(data) : checkExamDocument(data)
  return []
}

export function buildValidation(input: ValidationInput): WorkspaceValidation {
  const schema = validateForSave(input.schema, input.data, input.requireComplete)
  const content = summarize(contentFindings(input.profile, input.data, input.schoolName))
  const layout = input.layout ?? []
  const counts: WorkspaceValidation['counts'] = { schema: schema.length, layout_fidelity: 0, content_correction: 0, school_data_replacement: 0, structural_change: 0 }
  for (const f of [...content.findings, ...layout]) counts[f.category]++
  const blocking = [...content.findings, ...layout].filter((f) => f.severity === 'error')
  return { schema, content, layout, fonts: input.fonts ?? null, blocking, counts, ok: schema.length === 0 && blocking.length === 0 }
}

/** short line for the toolbar */
export function validationSummary(v: WorkspaceValidation): string {
  const errors = v.schema.length + v.blocking.length
  const warnings = v.content.warnings + v.layout.filter((f) => f.severity === 'warning').length
  if (errors === 0 && warnings === 0) return 'ตรวจแล้ว ไม่พบปัญหา'
  return [errors ? `ต้องแก้ ${errors}` : '', warnings ? `ควรตรวจ ${warnings}` : ''].filter(Boolean).join(' · ')
}
