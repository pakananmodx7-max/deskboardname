import type {
  DirectoryAuditEntry,
  ImportPlan,
  LearningArea,
  OrgUnit,
  School,
  SchoolProfileInput,
  SchoolRole,
  SchoolSigner,
  SignerRole,
  StaffAssignment,
  StaffHistoryEntry,
  StaffImportBatch,
  StaffImportRow,
  StaffInput,
  StaffMember,
} from './types'

/**
 * Persistence for the Staff Directory. Two implementations, same rules:
 *   supabase-directory-store.ts — RLS tables + RPCs of migration 0035
 *   memory-directory-store.ts   — Demo Mode / Preview (fictional data only)
 * The Data Source Registry reads through this interface, so the Template
 * Engine and Hermes see exactly what the signed-in user may see.
 */
export interface DirectoryStore {
  readonly mode: 'demo' | 'supabase'

  /** Schools the user belongs to, with their role. */
  listMySchools(): Promise<{ school: School; role: SchoolRole }[]>
  updateSchool(schoolId: string, input: Partial<SchoolProfileInput>): Promise<School>
  logoUrl(path: string): Promise<string | null>
  uploadLogo(schoolId: string, file: File): Promise<string>

  listLearningAreas(schoolId: string): Promise<LearningArea[]>
  saveLearningArea(schoolId: string, area: { id?: string; name: string; sortOrder: number; isActive?: boolean }): Promise<LearningArea>
  deleteLearningArea(id: string): Promise<void>

  listOrgUnits(schoolId: string): Promise<OrgUnit[]>
  saveOrgUnit(schoolId: string, unit: { id?: string; parentId: string | null; name: string; description?: string; sortOrder: number; isActive?: boolean }): Promise<OrgUnit>
  deleteOrgUnit(id: string): Promise<void>

  listStaff(schoolId: string): Promise<StaffMember[]>
  saveStaff(schoolId: string, staffId: string | null, input: StaffInput, effectiveOn?: string, historyNote?: string): Promise<StaffMember>
  deleteStaff(staffId: string): Promise<void>
  listHistory(staffIds: string[]): Promise<StaffHistoryEntry[]>

  listAssignments(schoolId: string): Promise<StaffAssignment[]>
  saveAssignment(a: { id?: string; staffId: string; orgUnitId: string; roleInUnit: string; isPrimary: boolean; sortOrder?: number }): Promise<StaffAssignment>
  deleteAssignment(id: string): Promise<void>

  listSigners(schoolId: string): Promise<SchoolSigner[]>
  saveSigner(schoolId: string, s: { id?: string; staffId: string; role: SignerRole; signatureTitle: string; isDefault: boolean; sortOrder?: number }): Promise<SchoolSigner>
  deleteSigner(id: string): Promise<void>

  findProfile(schoolId: string, email: string): Promise<{ id: string; displayName: string | null; email: string | null; role: string } | null>

  importStaff(schoolId: string, file: { name: string; sha256: string | null }, mapping: Record<string, number>, rows: StaffImportRow[], dryRun: boolean): Promise<ImportPlan>
  listImports(schoolId: string): Promise<StaffImportBatch[]>
  listAudit(schoolId: string, limit?: number): Promise<DirectoryAuditEntry[]>
}

/** Position as of a date from the history (latest entry on or before `asOf`). */
export function staffAsOf(staff: StaffMember, history: StaffHistoryEntry[], asOf: string | undefined): StaffMember {
  if (!asOf) return staff
  const entry = history
    .filter((h) => h.staffId === staff.id && h.effectiveOn <= asOf)
    .sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn) || b.recordedAt.localeCompare(a.recordedAt))[0]
  if (!entry) return staff
  return { ...staff, prefix: entry.prefix, position: entry.position, civilGrade: entry.civilGrade, academicStanding: entry.academicStanding, staffType: entry.staffType, workStatus: entry.workStatus }
}

/** Org units as a depth-first ordered list with depth (for trees and pickers). */
export function orderedUnits(units: OrgUnit[]): { unit: OrgUnit; depth: number }[] {
  const children = new Map<string | null, OrgUnit[]>()
  for (const u of units) {
    const key = u.parentId ?? null
    children.set(key, [...(children.get(key) ?? []), u])
  }
  for (const list of children.values()) list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'th'))
  const out: { unit: OrgUnit; depth: number }[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const u of children.get(parent) ?? []) {
      out.push({ unit: u, depth })
      if (depth < 8) walk(u.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}
