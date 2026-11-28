import { fullName, type OrgUnit, type StaffAssignment, type StaffMember } from '../types'

export interface StaffFilters {
  text: string
  orgUnitId: string
  learningAreaId: string
  position: string
  status: string
}

export const DEFAULT_FILTERS: StaffFilters = { text: '', orgUnitId: '', learningAreaId: '', position: '', status: 'active' }

/** Pure filter used by the panel and the picker. Searching a department includes its sub-units. */
export function filterStaff(staff: StaffMember[], f: StaffFilters, assignments: StaffAssignment[], units: OrgUnit[]): StaffMember[] {
  const q = f.text.trim().toLowerCase()
  let unitIds: Set<string> | null = null
  if (f.orgUnitId) {
    unitIds = new Set([f.orgUnitId])
    let grew = true
    while (grew) {
      grew = false
      for (const u of units) {
        if (u.parentId && unitIds.has(u.parentId) && !unitIds.has(u.id)) {
          unitIds.add(u.id)
          grew = true
        }
      }
    }
  }
  return staff.filter(
    (s) =>
      (!q || `${fullName(s)} ${s.position} ${s.employeeCode ?? ''}`.toLowerCase().includes(q)) &&
      (!unitIds || assignments.some((a) => a.staffId === s.id && unitIds!.has(a.orgUnitId))) &&
      (!f.learningAreaId || s.learningAreaId === f.learningAreaId) &&
      (!f.position || s.position === f.position) &&
      (f.status === 'all' || s.workStatus === f.status),
  )
}
