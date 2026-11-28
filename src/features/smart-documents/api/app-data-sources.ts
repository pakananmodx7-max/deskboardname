import { buildInitialClassrooms, ALL_CLASSROOM_STUDENTS } from '@/demo/classrooms'
import { buildInitialSubjects } from '@/demo/subjects'
import { getClassrooms } from '@/services/classroom-service'
import { getStudentsByClassroom } from '@/services/student-service'
import { getSubjects } from '@/services/subject-service'

import { createDataSourceRegistry, matchesText, type DataSource, type DataSourceRecord, type DataSourceRegistry, type FieldSchema } from '../core/index.ts'

/**
 * The app's Data Source Registry (ADR-0007). Real mode reads through the
 * EXISTING services, so each teacher sees exactly what RLS already lets
 * them see — no new policy on any existing table. Demo mode reads the
 * existing demo data. Read-only. Staff and school sources arrive with the
 * Staff Directory (Phase 2).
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

export function createAppDataSources(mode: 'demo' | 'supabase', loader: Loader = mode === 'demo' ? demoLoader : realLoader): DataSourceRegistry {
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

  return createDataSourceRegistry([semester, classrooms, subjects, students])
}
