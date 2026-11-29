import type { DataSourceRecord, DataSourceRegistry, DocumentCommand, JsonObject, JsonValue } from '../core/index.ts'

/**
 * The exam header from Class N (Phase 5B): subject and its code, level,
 * learning area, teacher, academic year and semester — read from the Data
 * Source Registry under the signed-in teacher's rights. Deterministic
 * lookups; a value Class N does not have stays empty for the teacher, and
 * a value the teacher already typed is never overwritten.
 */

const blank = (v: JsonValue | undefined) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '')
const text = (v: JsonValue | undefined) => (v === undefined || v === null ? '' : String(v).trim())

export interface HeaderSources {
  subjects: DataSourceRecord[]
  classrooms: DataSourceRecord[]
  learningAreas: DataSourceRecord[]
  profile: DataSourceRecord | null
  school: DataSourceRecord | null
}

export async function readHeaderSources(registry: DataSourceRegistry | null): Promise<HeaderSources> {
  const get = (key: string) => registry?.get(key)?.search({}).catch(() => [] as DataSourceRecord[]) ?? Promise.resolve([] as DataSourceRecord[])
  const [subjects, classrooms, learningAreas, profile, school] = await Promise.all([get('subjects'), get('classrooms'), get('learning_areas'), get('profile'), get('school')])
  return { subjects, classrooms, learningAreas, profile: profile[0] ?? null, school: school[0] ?? null }
}

/** the facts of a picked subject, for the fields that are still empty (or all of them when `replace`) */
export function subjectCommands(data: JsonObject, subject: DataSourceRecord, replace = true): DocumentCommand[] {
  const v = subject.value
  const out: DocumentCommand[] = [{ type: 'apply_source', path: ['subject'], value: text(v.name) || subject.label, source: { key: 'subjects', id: subject.id } }]
  if (text(v.code) && (replace || blank(data.subjectCode))) out.push({ type: 'set_field', path: ['subjectCode'], value: text(v.code) })
  if (/^\d{4}$/.test(text(v.academicYear)) && blank(data.academicYear)) out.push({ type: 'set_field', path: ['academicYear'], value: Number(v.academicYear) })
  if (['1', '2', '3'].includes(text(v.semester)) && blank(data.semester)) out.push({ type: 'set_field', path: ['semester'], value: text(v.semester) })
  return out
}

/**
 * Everything Class N can tell about an exam that is still blank. Returns the
 * commands and the labels of what was filled, for the notice.
 */
export function headerFromClassN(data: JsonObject, sources: HeaderSources): { commands: DocumentCommand[]; filled: string[] } {
  const commands: DocumentCommand[] = []
  const filled: string[] = []
  const set = (key: string, value: JsonValue, label: string) => {
    if (!blank(data[key]) || blank(value)) return
    commands.push({ type: 'set_field', path: [key], value })
    filled.push(label)
  }
  const teacher = sources.profile ? text(sources.profile.value.name) || sources.profile.label : ''
  if (teacher) set('teacher', teacher, 'ครูผู้สอน')
  const school = sources.school?.value ?? {}
  if (/^\d{4}$/.test(text(school.academicYear))) set('academicYear', Number(school.academicYear), 'ปีการศึกษา')
  if (['1', '2', '3'].includes(text(school.semester))) set('semester', text(school.semester), 'ภาคเรียน')
  // a subject typed by name: its code comes from the teacher's own subject of the same name
  const named = sources.subjects.find((s) => text(s.value.name) === text(data.subject))
  if (named && blank(data.subjectCode) && text(named.value.code)) {
    commands.push({ type: 'set_field', path: ['subjectCode'], value: text(named.value.code) })
    filled.push('รหัสวิชา')
  }
  // only one subject / classroom: there is nothing to choose
  if (blank(data.subject) && sources.subjects.length === 1) {
    commands.push(...subjectCommands(data, sources.subjects[0], false))
    filled.push('รายวิชา')
  }
  if (blank(data.classroom) && sources.classrooms.length === 1) set('classroom', text(sources.classrooms[0].value.name) || sources.classrooms[0].label, 'ระดับชั้น')
  return { commands, filled }
}
