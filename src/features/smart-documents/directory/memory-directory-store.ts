import { DocumentCoreError } from '../core/index.ts'
import type { DirectoryStore } from './directory-store'
import { nameKey, validateStaff } from './staff-validation'
import type {
  DirectoryAuditEntry,
  ImportPlan,
  LearningArea,
  OrgUnit,
  School,
  SchoolRole,
  SchoolSigner,
  StaffAssignment,
  StaffHistoryEntry,
  StaffImportBatch,
  StaffInput,
  StaffMember,
} from './types'

/**
 * Demo Mode / Preview store. FICTIONAL people only — never written to any
 * database. Mirrors the server rules of migration 0035 (validation,
 * duplicates by name/employee code, history on position changes, same-school
 * checks, viewer = read-only, import plan then all-or-nothing commit).
 */

export interface DirectorySeed {
  school: School
  role: SchoolRole
  learningAreas: LearningArea[]
  orgUnits: OrgUnit[]
  staff: StaffMember[]
  assignments: StaffAssignment[]
  signers: SchoolSigner[]
}

export function createMemoryDirectoryStore(seed: DirectorySeed, clock: () => Date = () => new Date()): DirectoryStore {
  let school = structuredClone(seed.school)
  const role = seed.role
  let areas = structuredClone(seed.learningAreas)
  let units = structuredClone(seed.orgUnits)
  let staff = structuredClone(seed.staff)
  let assignments = structuredClone(seed.assignments)
  let signers = structuredClone(seed.signers)
  const history: StaffHistoryEntry[] = staff.map((s) => ({
    id: `h-${s.id}`, staffId: s.id, effectiveOn: '2025-05-16', prefix: s.prefix, position: s.position, civilGrade: s.civilGrade,
    academicStanding: s.academicStanding, staffType: s.staffType, workStatus: s.workStatus, note: 'ข้อมูลจำลอง', recordedAt: '2025-05-16T00:00:00.000Z',
  }))
  const imports: StaffImportBatch[] = []
  const audit: DirectoryAuditEntry[] = []
  let n = 0
  const id = (_kind: string) => {
    n += 1
    return crypto.randomUUID()
  }
  const now = () => clock().toISOString()
  const today = () => now().slice(0, 10)
  const log = (action: string, resourceType: string, details: Record<string, unknown>) =>
    audit.unshift({ id: audit.length + 1, occurredAt: now(), action, resourceType, details })

  const canEdit = () => role === 'school_admin' || role === 'editor'
  const requireEdit = () => {
    if (!canEdit()) throw new DocumentCoreError('forbidden', 'คุณไม่มีสิทธิ์แก้ไขทะเบียนบุคลากรของโรงเรียนนี้')
  }
  const sameSchool = (schoolId: string) => {
    if (schoolId !== school.id) throw new DocumentCoreError('forbidden', 'ไม่พบโรงเรียน หรือคุณไม่มีสิทธิ์')
  }

  function upsertStaff(staffId: string | null, input: StaffInput, effectiveOn?: string, note?: string): StaffMember {
    const issues = validateStaff(input as unknown as Record<string, unknown>)
    if (issues.length) throw new DocumentCoreError('validation_failed', issues[0], issues)
    if (input.learningAreaId && !areas.some((a) => a.id === input.learningAreaId)) {
      throw new DocumentCoreError('validation_failed', 'ไม่พบกลุ่มสาระนี้ในโรงเรียน')
    }
    const key = nameKey(input.firstName, input.lastName)
    const code = input.employeeCode?.trim() || null
    const clash = staff.find((s) => s.id !== staffId && (nameKey(s.firstName, s.lastName) === key || (code && s.employeeCode === code) || (input.profileId && s.profileId === input.profileId)))
    if (clash) throw new DocumentCoreError('invalid_command', 'มีบุคลากรชื่อนี้ เลขประจำตัวนี้ หรือบัญชีนี้อยู่แล้ว')
    const old = staffId ? staff.find((s) => s.id === staffId) : undefined
    if (staffId && !old) throw new DocumentCoreError('not_found', 'ไม่พบบุคลากร')
    const next: StaffMember = {
      id: old?.id ?? id('staff'),
      schoolId: school.id,
      profileId: input.profileId ?? null,
      prefix: input.prefix?.trim() ?? '',
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      position: input.position?.trim() ?? '',
      civilGrade: input.civilGrade ?? null,
      academicStanding: input.academicStanding ?? null,
      staffType: input.staffType ?? 'civil_servant',
      learningAreaId: input.learningAreaId ?? null,
      workStatus: input.workStatus ?? 'active',
      employeeCode: code,
      note: input.note ?? '',
      sortOrder: input.sortOrder ?? old?.sortOrder ?? 0,
      updatedAt: now(),
    }
    staff = old ? staff.map((s) => (s.id === old.id ? next : s)) : [...staff, next]
    const tracked = (s: StaffMember) => JSON.stringify([s.prefix, s.position, s.civilGrade, s.academicStanding, s.staffType, s.workStatus])
    if (!old || tracked(old) !== tracked(next)) {
      history.push({ id: id('h'), staffId: next.id, effectiveOn: effectiveOn ?? today(), prefix: next.prefix, position: next.position,
        civilGrade: next.civilGrade, academicStanding: next.academicStanding, staffType: next.staffType, workStatus: next.workStatus,
        note: note ?? '', recordedAt: now() })
    }
    log(old ? 'staff.update' : 'staff.insert', 'staff', { name: `${next.firstName} ${next.lastName}` })
    return structuredClone(next)
  }

  function plan(rows: Parameters<DirectoryStore['importStaff']>[3]): ImportPlan {
    const seenKeys = new Set<string>()
    const seenCodes = new Set<string>()
    const out: ImportPlan = { dryRun: true, insert: 0, update: 0, error: 0, rows: [] }
    for (const r of rows) {
      const issues = validateStaff(r.data as unknown as Record<string, unknown>)
      if (r.learningArea && !areas.some((a) => a.name.trim().toLowerCase() === r.learningArea!.trim().toLowerCase())) issues.push(`ไม่พบกลุ่มสาระ "${r.learningArea}"`)
      for (const u of r.units ?? []) if (!units.some((x) => x.name.trim().toLowerCase() === u.name.trim().toLowerCase())) issues.push(`ไม่พบฝ่ายงาน "${u.name}"`)
      const key = nameKey(r.data.firstName ?? '', r.data.lastName ?? '')
      const code = r.data.employeeCode?.trim() || null
      if (key && seenKeys.has(key)) issues.push('ชื่อซ้ำกับแถวอื่นในไฟล์')
      if (code && seenCodes.has(code)) issues.push('เลขประจำตัวซ้ำกับแถวอื่นในไฟล์')
      seenKeys.add(key)
      if (code) seenCodes.add(code)
      const existing = (code && staff.find((s) => s.employeeCode === code)) || (key && staff.find((s) => nameKey(s.firstName, s.lastName) === key)) || null
      const action = issues.length ? 'error' : existing ? 'update' : 'insert'
      out[action === 'error' ? 'error' : action] += 1
      out.rows.push({ row: r.row, action, staffId: existing ? existing.id : null, issues })
    }
    return out
  }

  return {
    mode: 'demo',
    listMySchools: async () => [{ school: structuredClone(school), role }],
    async updateSchool(schoolId, input) {
      sameSchool(schoolId)
      requireEdit()
      if (input.name !== undefined && !input.name.trim()) throw new DocumentCoreError('validation_failed', 'กรุณากรอกชื่อโรงเรียน')
      if (input.currentAcademicYear != null && (input.currentAcademicYear < 2400 || input.currentAcademicYear > 2800)) {
        throw new DocumentCoreError('validation_failed', 'ปีการศึกษาต้องเป็นปี พ.ศ. (2400–2800)')
      }
      school = { ...school, ...input }
      log('school.update', 'school', { name: school.name })
      return structuredClone(school)
    },
    logoUrl: async (path) => (path.startsWith('data:') ? path : null),
    async uploadLogo(schoolId, file) {
      sameSchool(schoolId)
      requireEdit()
      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new DocumentCoreError('validation_failed', 'รองรับเฉพาะ PNG, JPG, WEBP')
      if (file.size > 2 * 1024 * 1024) throw new DocumentCoreError('validation_failed', 'ไฟล์ใหญ่เกิน 2 MB')
      const bytes = new Uint8Array(await file.arrayBuffer())
      let bin = ''
      for (const b of bytes) bin += String.fromCharCode(b)
      return `data:${file.type};base64,${btoa(bin)}`
    },

    listLearningAreas: async () => structuredClone(areas).sort((a, b) => a.sortOrder - b.sortOrder),
    async saveLearningArea(schoolId, a) {
      sameSchool(schoolId)
      requireEdit()
      if (!a.name.trim()) throw new DocumentCoreError('validation_failed', 'กรุณากรอกชื่อกลุ่มสาระ')
      if (areas.some((x) => x.id !== a.id && x.name === a.name.trim())) throw new DocumentCoreError('invalid_command', 'มีกลุ่มสาระชื่อนี้แล้ว')
      const next: LearningArea = { id: a.id ?? id('area'), schoolId, name: a.name.trim(), sortOrder: a.sortOrder, isActive: a.isActive ?? true }
      areas = a.id ? areas.map((x) => (x.id === a.id ? next : x)) : [...areas, next]
      return next
    },
    async deleteLearningArea(areaId) {
      requireEdit()
      areas = areas.filter((a) => a.id !== areaId)
      staff = staff.map((s) => (s.learningAreaId === areaId ? { ...s, learningAreaId: null } : s))
    },

    listOrgUnits: async () => structuredClone(units),
    async saveOrgUnit(schoolId, u) {
      sameSchool(schoolId)
      requireEdit()
      if (!u.name.trim()) throw new DocumentCoreError('validation_failed', 'กรุณากรอกชื่อฝ่ายงาน')
      let cursor = u.parentId
      let depth = 0
      while (cursor) {
        if (cursor === u.id) throw new DocumentCoreError('validation_failed', 'โครงสร้างฝ่ายงานวนซ้ำ (ฝ่ายเป็นฝ่ายย่อยของตัวเอง)')
        if (++depth > 8) throw new DocumentCoreError('validation_failed', 'โครงสร้างฝ่ายงานลึกเกิน 8 ระดับ')
        cursor = units.find((x) => x.id === cursor)?.parentId ?? null
      }
      if (units.some((x) => x.id !== u.id && x.parentId === u.parentId && x.name === u.name.trim())) {
        throw new DocumentCoreError('invalid_command', 'มีฝ่ายงานชื่อนี้ในระดับเดียวกันแล้ว')
      }
      const next: OrgUnit = { id: u.id ?? id('unit'), schoolId, parentId: u.parentId, name: u.name.trim(), description: u.description ?? '', sortOrder: u.sortOrder, isActive: u.isActive ?? true }
      units = u.id ? units.map((x) => (x.id === u.id ? next : x)) : [...units, next]
      log(u.id ? 'org_unit.update' : 'org_unit.insert', 'org_unit', { name: next.name })
      return next
    },
    async deleteOrgUnit(unitId) {
      requireEdit()
      if (units.some((u) => u.parentId === unitId)) throw new DocumentCoreError('invalid_command', 'ลบไม่ได้: ฝ่ายนี้ยังมีฝ่ายย่อย')
      units = units.filter((u) => u.id !== unitId)
      assignments = assignments.filter((a) => a.orgUnitId !== unitId)
    },

    listStaff: async () => structuredClone(staff).sort((a, b) => a.sortOrder - b.sortOrder || a.firstName.localeCompare(b.firstName, 'th')),
    async saveStaff(schoolId, staffId, input, effectiveOn, note) {
      sameSchool(schoolId)
      requireEdit()
      return upsertStaff(staffId, input, effectiveOn, note)
    },
    async deleteStaff(staffId) {
      requireEdit()
      staff = staff.filter((s) => s.id !== staffId)
      assignments = assignments.filter((a) => a.staffId !== staffId)
      signers = signers.filter((s) => s.staffId !== staffId)
    },
    listHistory: async (ids) => structuredClone(history.filter((h) => ids.includes(h.staffId))),

    listAssignments: async () => structuredClone(assignments),
    async saveAssignment(a) {
      requireEdit()
      if (!staff.some((s) => s.id === a.staffId) || !units.some((u) => u.id === a.orgUnitId)) {
        throw new DocumentCoreError('validation_failed', 'บุคลากรและฝ่ายงานต้องอยู่ในโรงเรียนเดียวกัน')
      }
      if (assignments.some((x) => x.id !== a.id && x.staffId === a.staffId && x.orgUnitId === a.orgUnitId && x.roleInUnit === a.roleInUnit)) {
        throw new DocumentCoreError('invalid_command', 'มีการมอบหมายนี้แล้ว')
      }
      const next: StaffAssignment = { id: a.id ?? id('asg'), staffId: a.staffId, orgUnitId: a.orgUnitId, roleInUnit: a.roleInUnit, isPrimary: a.isPrimary, sortOrder: a.sortOrder ?? 0 }
      assignments = a.id ? assignments.map((x) => (x.id === a.id ? next : x)) : [...assignments, next]
      return next
    },
    async deleteAssignment(aid) {
      requireEdit()
      assignments = assignments.filter((a) => a.id !== aid)
    },

    listSigners: async () => structuredClone(signers),
    async saveSigner(schoolId, s) {
      sameSchool(schoolId)
      requireEdit()
      if (!staff.some((x) => x.id === s.staffId)) throw new DocumentCoreError('validation_failed', 'ผู้ลงนามต้องเป็นบุคลากรของโรงเรียนนี้')
      if (s.isDefault) signers = signers.map((x) => ({ ...x, isDefault: false }))
      const next: SchoolSigner = { id: s.id ?? id('signer'), schoolId, staffId: s.staffId, role: s.role, signatureTitle: s.signatureTitle, isDefault: s.isDefault, sortOrder: s.sortOrder ?? 0 }
      signers = s.id ? signers.map((x) => (x.id === s.id ? next : x)) : [...signers, next]
      return next
    },
    async deleteSigner(sid) {
      requireEdit()
      signers = signers.filter((s) => s.id !== sid)
    },

    findProfile: async () => null,

    async importStaff(schoolId, file, mapping, rows, dryRun) {
      sameSchool(schoolId)
      requireEdit()
      if (rows.length === 0) throw new DocumentCoreError('validation_failed', 'ไม่มีข้อมูลที่จะนำเข้า')
      if (rows.length > 2000) throw new DocumentCoreError('validation_failed', 'นำเข้าได้ครั้งละไม่เกิน 2,000 แถว')
      const p = plan(rows)
      if (dryRun) return p
      if (p.error > 0) throw new DocumentCoreError('validation_failed', `มี ${p.error} แถวที่ไม่ถูกต้อง — แก้ไขหรือนำออกก่อนนำเข้า`)
      rows.forEach((r, i) => {
        const area = r.learningArea ? areas.find((a) => a.name.trim().toLowerCase() === r.learningArea!.trim().toLowerCase()) : undefined
        const saved = upsertStaff(p.rows[i].staffId, { ...r.data, learningAreaId: area?.id ?? r.data.learningAreaId }, today(), `นำเข้าจาก ${file.name}`)
        for (const u of r.units ?? []) {
          const unit = units.find((x) => x.name.trim().toLowerCase() === u.name.trim().toLowerCase())!
          const existing = assignments.find((a) => a.staffId === saved.id && a.orgUnitId === unit.id && a.roleInUnit === (u.role ?? ''))
          if (existing) existing.isPrimary = !!u.primary
          else assignments.push({ id: id('asg'), staffId: saved.id, orgUnitId: unit.id, roleInUnit: u.role ?? '', isPrimary: !!u.primary, sortOrder: 0 })
        }
      })
      const batch: StaffImportBatch = { id: id('import'), fileName: file.name, rowCount: rows.length, insertedCount: p.insert, updatedCount: p.update, createdAt: now() }
      imports.unshift(batch)
      log('import.insert', 'import', { file_name: file.name, inserted: p.insert, updated: p.update, mapping })
      return { ...p, dryRun: false, importId: batch.id }
    },
    listImports: async () => structuredClone(imports),
    listAudit: async (_schoolId, limit = 50) => structuredClone(audit.slice(0, limit)),
  }
}
