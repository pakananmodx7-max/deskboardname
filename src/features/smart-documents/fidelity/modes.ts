/**
 * Document Working Modes — one engine, five presets of the same capability
 * set. A mode never changes HOW a file is produced (always: original +
 * mappings + data); it only selects which proposals are prepared.
 */

export type Capability =
  /** edit mapped fields; item numbers recomputed */
  | 'edit_fields'
  /** deterministic validation and fixes (numbering, dates, roles, exam checks) */
  | 'validate_repair'
  /** replace the source school's data from School Profile / Staff Directory; staff slots by role */
  | 'school_adaptation'
  /** suggest missing content (duties, wording, structure) — needs Hermes, always as a Change Set */
  | 'complete_content'
  | 'improve_language'
  | 'restructure'

export type WorkingMode = 'preserve' | 'repair' | 'adapt' | 'improve' | 'custom'

export interface ModeSpec { mode: WorkingMode; code: 'A' | 'B' | 'C' | 'D' | 'E'; label: string; capabilities: Capability[]; needsHermes: boolean }

export const MODES: ModeSpec[] = [
  { mode: 'preserve', code: 'A', label: 'รักษาต้นฉบับ แก้เฉพาะที่ระบุ', capabilities: ['edit_fields'], needsHermes: false },
  { mode: 'repair', code: 'B', label: 'ตรวจ แก้ไข และเติมให้สมบูรณ์', capabilities: ['edit_fields', 'validate_repair', 'complete_content'], needsHermes: false },
  { mode: 'adapt', code: 'C', label: 'ปรับแบบฟอร์มของโรงเรียนอื่นมาใช้', capabilities: ['edit_fields', 'validate_repair', 'school_adaptation'], needsHermes: false },
  { mode: 'improve', code: 'D', label: 'ให้ Hermes เสนอปรับปรุง', capabilities: ['edit_fields', 'validate_repair', 'complete_content', 'improve_language', 'restructure'], needsHermes: true },
  { mode: 'custom', code: 'E', label: 'เลือกเอง', capabilities: [], needsHermes: false },
]

export const HERMES_CAPABILITIES: Capability[] = ['complete_content', 'improve_language', 'restructure']

/** Layout fidelity is not a capability that can be switched off: every mode keeps the original's look. */
export const ALWAYS = { preserveLayout: true, originalKept: true, changesAsChangeSet: true } as const

export interface ModeSignals { foreignSchool: boolean; errors: number; warnings: number; missingContent: number }

/** A deterministic suggestion so the user does not have to pick a mode every time. */
export function suggestMode(s: ModeSignals): { mode: WorkingMode; reason: string } {
  if (s.foreignSchool) return { mode: 'adapt', reason: 'เอกสารเป็นของโรงเรียนอื่น — เปลี่ยนข้อมูลโรงเรียนและจัดบุคลากรใหม่' }
  if (s.errors + s.warnings > 0 || s.missingContent > 0) return { mode: 'repair', reason: `พบจุดที่ควรแก้ ${s.errors + s.warnings} จุด${s.missingContent ? ` และส่วนที่ยังไม่ครบ ${s.missingContent} จุด` : ''}` }
  return { mode: 'preserve', reason: 'เอกสารครบถ้วน — แก้เฉพาะข้อมูลที่ต้องการ' }
}

export function capabilitiesOf(mode: WorkingMode, custom: Capability[] = []): Capability[] {
  return mode === 'custom' ? [...new Set<Capability>(['edit_fields', ...custom])] : (MODES.find((m) => m.mode === mode)?.capabilities ?? ['edit_fields'])
}
