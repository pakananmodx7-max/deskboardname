import { buildInitialClassrooms, ALL_CLASSROOM_STUDENTS } from '@/demo/classrooms'
import { buildInitialSubjects } from '@/demo/subjects'
import { getClassrooms } from '@/services/classroom-service'
import { getStudentsByClassroom } from '@/services/student-service'
import { getSubjects } from '@/services/subject-service'

import { createDataSourceRegistry, matchesText, type DataSource, type DataSourceRecord, type DataSourceRegistry, type FieldSchema } from '../core/index.ts'
import { orderedUnits, staffAsOf, type DirectoryStore } from '../directory/directory-store'
import { fullName, positionLine, SIGNER_ROLES, staffTypeLabel } from '../directory/types'

/**
 * The app's Data Source Registry (ADR-0007). Real mode reads through the
 * EXISTING services, so each teacher sees exactly what RLS already lets
 * them see — no new policy on any existing table. Demo mode reads the
 * existing demo data. Read-only.
 *
 * Phase 2 adds the directory sources (school, staff, org_units,
 * learning_areas, signers) read through the DirectoryStore — RLS of
 * migration 0035 decides what a user may see — and `profile` (the signed-in
 * user's own Class N profile). Students, classrooms and subjects are NOT
 * copied: they are read from the existing services.
 */

interface Loader {
  semesters(): Promise<{ academicYear: string; semester: string }[]>
  classrooms(): Promise<{ id: string; name: string; academicYear: string | null; semester: string | null }[]>
  subjects(): Promise<{ id: string; name: string; code: string | null; academicYear: string | null; semester: string | null }[]>
  students(classroomId: string): Promise<{ id: string; number: number | null; studentCode: string | null; firstName: string; lastName: string }[]>
}

const realLoader: Loader = {
  async semesters() {
    const [classrooms, subjects] = await Promise.all([getClassrooms(), getSubjects()])
    return [...classrooms, ...subjects].filter((r) => r.academicYear && r.semester).map((r) => ({ academicYear: r.academicYear as string, semester: r.semester as string }))
  },
  classrooms: async () => (await getClassrooms()).map((c) => ({ id: c.id, name: c.name, academicYear: c.academicYear, semester: c.semester })),
  subjects: async () => (await getSubjects()).map((s) => ({ id: s.id, name: s.name, code: s.subjectCode, academicYear: s.academicYear, semester: s.semester })),
  students: async (classroomId) =>
    (await getStudentsByClassroom(classroomId)).map((s) => ({ id: s.id, number: s.number, studentCode: s.studentCode, firstName: s.firstName, lastName: s.lastName })),
}

const demoLoader: Loader = {
  semesters: async () => buildInitialSubjects().map((s) => ({ academicYear: s.academicYear, semester: s.semester })),
  classrooms: async () => buildInitialClassrooms().map((c) => ({ id: c.id, name: c.name, academicYear: '2569', semester: '2' })),
  subjects: async () => buildInitialSubjects().map((s) => ({ id: s.id, name: s.name, code: s.code, academicYear: s.academicYear, semester: s.semester })),
  async students(classroomId) {
    const room = buildInitialClassrooms().find((c) => c.id === classroomId)
    const ids = new Set(room?.studentIds ?? [])
    return ALL_CLASSROOM_STUDENTS.filter((s) => ids.has(s.id)).map((s) => ({ id: s.id, number: s.number, studentCode: s.studentCode, firstName: s.firstName, lastName: s.lastName }))
  },
}

const str = (title: string): FieldSchema => ({ type: 'string', title })

function limit<T>(items: T[], n = 50): T[] {
  return items.slice(0, n)
}

export interface AppDataSourceOptions {
  loader?: Loader
  directory?: DirectoryStore
  /** The signed-in user's own profile (Class N account). */
  profile?: () => Promise<{ id: string; displayName: string | null; email: string | null } | null>
}

export function createAppDataSources(mode: 'demo' | 'supabase', options: AppDataSourceOptions | Loader = {}): DataSourceRegistry {
  const opts: AppDataSourceOptions = 'semesters' in options ? { loader: options as Loader } : (options as AppDataSourceOptions)
  const loader = opts.loader ?? (mode === 'demo' ? demoLoader : realLoader)
  const semester: DataSource = {
    key: 'semester',
    label: 'ปีการศึกษา / ภาคเรียน',
    description: 'ปีการศึกษาและภาคเรียนจากห้องเรียนและรายวิชาของครู',
    recordSchema: { type: 'object', properties: { academicYear: { type: 'integer', title: 'ปีการศึกษา', 'x-kind': 'year' }, semester: str('ภาคเรียน') } },
    async search() {
      const seen = new Map<string, DataSourceRecord>()
      for (const s of await loader.semesters()) {
        const id = `${s.academicYear}/${s.semester}`
        if (!seen.has(id)) seen.set(id, { id, label: `ภาคเรียนที่ ${s.semester}/${s.academicYear}`, value: { academicYear: Number(s.academicYear), semester: s.semester } })
      }
      return [...seen.values()].sort((a, b) => b.id.localeCompare(a.id))
    },
    async resolve(ids) {
      return (await this.search({})).filter((r) => ids.includes(r.id))
    },
  }

  const classrooms: DataSource = {
    key: 'classrooms',
    label: 'ห้องเรียน',
    description: 'ห้องเรียนที่ครูดูแล',
    recordSchema: { type: 'object', properties: { name: str('ห้องเรียน'), academicYear: str('ปีการศึกษา'), semester: str('ภาคเรียน') } },
    async search(q) {
      return limit((await loader.classrooms()).filter((c) => matchesText(c.name, q.text)), q.limit).map((c) => ({
        id: c.id,
        label: c.name,
        value: { name: c.name, academicYear: c.academicYear, semester: c.semester },
      }))
    },
    async resolve(ids) {
      return (await this.search({ limit: 1000 })).filter((r) => ids.includes(r.id))
    },
  }

  const subjects: DataSource = {
    key: 'subjects',
    label: 'รายวิชา',
    description: 'รายวิชาที่ครูสอน',
    recordSchema: { type: 'object', properties: { name: str('รายวิชา'), code: str('รหัสวิชา'), academicYear: str('ปีการศึกษา'), semester: str('ภาคเรียน') } },
    async search(q) {
      return limit((await loader.subjects()).filter((s) => matchesText(`${s.name} ${s.code ?? ''}`, q.text)), q.limit).map((s) => ({
        id: s.id,
        label: s.code ? `${s.code} ${s.name}` : s.name,
        value: { name: s.name, code: s.code, academicYear: s.academicYear, semester: s.semester },
      }))
    },
    async resolve(ids) {
      return (await this.search({ limit: 1000 })).filter((r) => ids.includes(r.id))
    },
  }

  const students: DataSource = {
    key: 'students',
    label: 'รายชื่อนักเรียน',
    description: 'นักเรียนในห้องเรียนที่เลือก (ต้องระบุ classroomId)',
    recordSchema: { type: 'object', properties: { number: { type: 'integer', title: 'เลขที่' }, studentCode: str('เลขประจำตัว'), name: str('ชื่อ-นามสกุล') } },
    async search(q) {
      const classroomId = q.filters?.classroomId
      if (!classroomId) return []
      return limit((await loader.students(classroomId)).filter((s) => matchesText(`${s.firstName} ${s.lastName} ${s.studentCode ?? ''}`, q.text)), q.limit ?? 100).map((s) => ({
        id: s.id,
        label: `${s.number ?? '-'} ${s.firstName} ${s.lastName}`,
        value: { number: s.number, studentCode: s.studentCode, name: `${s.firstName} ${s.lastName}` },
      }))
    },
    async resolve() {
      // Students are resolved through a classroom (search with classroomId) — never by bare id across classrooms.
      return []
    },
  }

  const sources: DataSource[] = [semester, classrooms, subjects, students]
  if (opts.profile) sources.push(profileSource(opts.profile))
  if (opts.directory) sources.push(...directorySources(opts.directory))
  return createDataSourceRegistry(sources)
}

function profileSource(load: NonNullable<AppDataSourceOptions['profile']>): DataSource {
  return {
    key: 'profile',
    label: 'บัญชีของฉัน (Class N)',
    description: 'ชื่อและอีเมลของผู้ใช้ที่เข้าสู่ระบบ (เฉพาะของตนเอง)',
    recordSchema: { type: 'object', properties: { name: str('ชื่อ'), email: str('อีเมล') } },
    async search() {
      const p = await load()
      return p ? [{ id: p.id, label: p.displayName ?? p.email ?? 'ฉัน', value: { name: p.displayName, email: p.email } }] : []
    },
    async resolve(ids) {
      return (await this.search({})).filter((r) => ids.includes(r.id))
    },
  }
}

/** Directory sources share one school context: the first school the user belongs to. */
function directorySources(dir: DirectoryStore): DataSource[] {
  const schoolId = async () => (await dir.listMySchools())[0]?.school.id ?? null

  async function staffRecords(ids: string[] | null, filters: Record<string, string> = {}, asOf?: string, text?: string): Promise<DataSourceRecord[]> {
    const sid = await schoolId()
    if (!sid) return []
    const [staff, areas, units, assignments] = await Promise.all([dir.listStaff(sid), dir.listLearningAreas(sid), dir.listOrgUnits(sid), dir.listAssignments(sid)])
    const history = asOf ? await dir.listHistory(staff.map((s) => s.id)) : []
    const areaName = new Map(areas.map((a) => [a.id, a.name]))
    const unitName = new Map(units.map((u) => [u.id, u.name]))
    const status = filters.status ?? 'active'
    return staff
      .filter((s) => (ids ? ids.includes(s.id) : true))
      .filter((s) => ids || status === 'all' || s.workStatus === status)
      .filter((s) => !filters.orgUnitId || assignments.some((a) => a.staffId === s.id && a.orgUnitId === filters.orgUnitId))
      .filter((s) => !filters.learningAreaId || s.learningAreaId === filters.learningAreaId)
      .filter((s) => !filters.position || s.position === filters.position)
      .filter((s) => matchesText(`${fullName(s)} ${s.position} ${s.employeeCode ?? ''}`, text))
      .map((raw) => {
        const s = staffAsOf(raw, history, asOf)
        const mine = assignments.filter((a) => a.staffId === s.id)
        const primary = mine.find((a) => a.isPrimary)
        return {
          id: s.id,
          label: fullName(s),
          value: {
            name: fullName(s),
            prefix: s.prefix,
            firstName: s.firstName,
            lastName: s.lastName,
            position: s.position,
            positionLine: positionLine(s),
            academicStanding: s.academicStanding,
            civilGrade: s.civilGrade,
            staffType: staffTypeLabel(s.staffType),
            learningArea: s.learningAreaId ? (areaName.get(s.learningAreaId) ?? null) : null,
            units: mine.map((a) => unitName.get(a.orgUnitId) ?? '').filter(Boolean),
            primaryUnit: primary ? (unitName.get(primary.orgUnitId) ?? null) : null,
            roleInPrimaryUnit: primary?.roleInUnit ?? null,
            // lets a reused order report people who have left since (committee/model.ts refreshPositions)
            workStatus: s.workStatus,
          },
        }
      })
  }

  return [
    {
      key: 'school',
      label: 'ข้อมูลโรงเรียน',
      description: 'ชื่อ ที่อยู่ สังกัด หัวกระดาษ ปีการศึกษาปัจจุบัน',
      recordSchema: { type: 'object', properties: { name: str('ชื่อโรงเรียน'), address: str('ที่อยู่'), affiliation: str('สังกัด') } },
      async search() {
        return Promise.all((await dir.listMySchools()).map(async ({ school }) => ({
          id: school.id,
          label: school.name,
          value: {
            // a short-lived URL to the logo, read with the signed-in user's own rights (null when there is none)
            logoUrl: school.logoPath ? await dir.logoUrl(school.logoPath).catch(() => null) : null,
            name: school.name, shortName: school.shortName, address: school.address, affiliation: school.affiliation, areaOffice: school.areaOffice,
            phone: school.phone, email: school.email, website: school.website, letterheadLines: school.letterhead.lines ?? [],
            academicYear: school.currentAcademicYear, semester: school.currentSemester, logoPath: school.logoPath,
          },
        })))
      },
      async resolve(ids) {
        return (await this.search({})).filter((r) => ids.includes(r.id))
      },
    },
    {
      key: 'staff',
      label: 'บุคลากร',
      description: 'ทะเบียนบุคลากร — กรองด้วย orgUnitId, learningAreaId, position, status (ค่าเริ่มต้น active); resolve รองรับ asOf (ตำแหน่ง ณ วันที่ของเอกสาร)',
      recordSchema: { type: 'object', properties: { name: str('ชื่อ-นามสกุล'), position: str('ตำแหน่ง'), positionLine: str('ตำแหน่งและวิทยฐานะ') } },
      search: (q) => staffRecords(null, q.filters, q.filters?.asOf, q.text).then((r) => r.slice(0, q.limit ?? 500)),
      resolve: (ids, o) => staffRecords(ids, {}, o?.asOf),
    },
    {
      key: 'org_units',
      label: 'ฝ่ายงาน',
      description: 'โครงสร้างฝ่ายงานหลักและฝ่ายย่อย',
      recordSchema: { type: 'object', properties: { name: str('ฝ่ายงาน'), path: str('ฝ่ายหลัก › ฝ่ายย่อย') } },
      async search(q) {
        const sid = await schoolId()
        if (!sid) return []
        const units = await dir.listOrgUnits(sid)
        const byId = new Map(units.map((u) => [u.id, u]))
        const path = (id: string | null): string[] => (id && byId.get(id) ? [...path(byId.get(id)!.parentId), byId.get(id)!.name] : [])
        return orderedUnits(units)
          .filter(({ unit }) => unit.isActive && matchesText(unit.name, q.text))
          .map(({ unit, depth }) => ({ id: unit.id, label: unit.name, value: { name: unit.name, path: path(unit.id).join(' › '), depth, parentId: unit.parentId } }))
      },
      async resolve(ids) {
        return (await this.search({})).filter((r) => ids.includes(r.id))
      },
    },
    {
      key: 'learning_areas',
      label: 'กลุ่มสาระการเรียนรู้',
      description: 'กลุ่มสาระของโรงเรียน',
      recordSchema: { type: 'object', properties: { name: str('กลุ่มสาระ') } },
      async search(q) {
        const sid = await schoolId()
        if (!sid) return []
        return (await dir.listLearningAreas(sid)).filter((a) => a.isActive && matchesText(a.name, q.text)).map((a) => ({ id: a.id, label: a.name, value: { name: a.name } }))
      },
      async resolve(ids) {
        return (await this.search({})).filter((r) => ids.includes(r.id))
      },
    },
    {
      key: 'signers',
      label: 'ผู้ลงนาม',
      description: 'ผู้อำนวยการ รองผู้อำนวยการ และผู้มีอำนาจลงนาม (ผู้ลงนามหลักมาก่อน)',
      recordSchema: { type: 'object', properties: { name: str('ชื่อ'), title: str('ตำแหน่งใต้ลายเซ็น'), role: str('บทบาท') } },
      async search() {
        const sid = await schoolId()
        if (!sid) return []
        const [signers, staff] = await Promise.all([dir.listSigners(sid), dir.listStaff(sid)])
        const byId = new Map(staff.map((s) => [s.id, s]))
        return signers
          .filter((g) => byId.has(g.staffId))
          .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.sortOrder - b.sortOrder)
          .map((g) => ({
            id: g.id,
            label: `${fullName(byId.get(g.staffId)!)} (${SIGNER_ROLES.find((r) => r.key === g.role)?.label ?? g.role})`,
            value: { name: fullName(byId.get(g.staffId)!), title: g.signatureTitle || byId.get(g.staffId)!.position, role: g.role, isDefault: g.isDefault, staffId: g.staffId },
          }))
      },
      async resolve(ids) {
        return (await this.search({})).filter((r) => ids.includes(r.id))
      },
    },
  ]
}
