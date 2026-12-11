import { getSupabaseClient } from '@/lib/supabase'
import { normalizeSpec, type OmrSpec } from '@/features/exam-studio/omr/spec'
import { isOptionalTableMissingError } from '@/services/student-portal-service'

/**
 * Answer sheet templates and issued sheets (migration 0048). Reads go through RLS (owner only);
 * writes go through save_exam_sheet_template / set_exam_sheet_template_status / issue_exam_sheets.
 * When 0048 is not installed, reads return `installed: false`. Nothing here touches a score.
 */

export interface TemplateVersion {
  id: string
  version: number
  spec: OmrSpec
  /** the stored geometry text — sheets of this version are always drawn and read from it */
  geometry: string
  checksum: string
  createdAt: string
  /** sheets issued from this version; above zero the version can no longer change */
  sheetCount: number
}

export interface SheetTemplate {
  id: string
  name: string
  status: 'active' | 'archived'
  updatedAt: string
  /** newest first */
  versions: TemplateVersion[]
}

interface VersionRow { id: string; version: number; spec: Partial<OmrSpec>; geometry: string; geometry_checksum: string; question_count: number; choice_count: number; choice_style: 'thai' | 'latin'; set_labels: string[] | null; created_at: string }
interface TemplateRow { id: string; name: string; status: 'active' | 'archived'; updated_at: string; exam_sheet_template_versions: VersionRow[] | null }

export async function listSheetTemplates(): Promise<{ installed: boolean; items: SheetTemplate[] }> {
  const db = getSupabaseClient()
  const res = await db.from('exam_sheet_templates')
    .select('id, name, status, updated_at, exam_sheet_template_versions(id, version, spec, geometry, geometry_checksum, question_count, choice_count, choice_style, set_labels, created_at)')
    .order('updated_at', { ascending: false })
  if (res.error) {
    if (isOptionalTableMissingError(res.error)) return { installed: false, items: [] }
    throw res.error
  }
  const rows = res.data as unknown as TemplateRow[]
  const versionIds = rows.flatMap((t) => (t.exam_sheet_template_versions ?? []).map((v) => v.id))
  const used = new Map<string, number>()
  if (versionIds.length) {
    const sheets = await db.from('exam_sheets').select('template_version_id').in('template_version_id', versionIds).limit(20000)
    if (sheets.error) throw sheets.error
    for (const s of sheets.data as { template_version_id: string }[]) used.set(s.template_version_id, (used.get(s.template_version_id) ?? 0) + 1)
  }
  return {
    installed: true,
    items: rows.map((t) => ({
      id: t.id, name: t.name, status: t.status, updatedAt: t.updated_at,
      versions: (t.exam_sheet_template_versions ?? []).map((v) => ({
        id: v.id, version: v.version, geometry: v.geometry, checksum: v.geometry_checksum, createdAt: v.created_at, sheetCount: used.get(v.id) ?? 0,
        spec: normalizeSpec({ ...v.spec, questionCount: v.question_count, choiceCount: v.choice_count, choiceStyle: v.choice_style, setLabels: v.set_labels ?? [] }),
      })).sort((a, b) => b.version - a.version),
    })),
  }
}

export interface SavedTemplate { templateId: string; versionId: string; version: number; newVersion: boolean; checksum: string }

/** Saves the template. The database decides whether this is a correction of an unused version or a new version. */
export async function saveSheetTemplate(templateId: string | null, name: string, spec: OmrSpec, geometry: string): Promise<SavedTemplate> {
  const { data, error } = await getSupabaseClient().rpc('save_exam_sheet_template', { p_template_id: templateId, p_name: name, p_spec: spec, p_geometry: geometry })
  if (error) throw error
  const d = data as { template_id: string; version_id: string; version: number; new_version: boolean; checksum: string }
  return { templateId: d.template_id, versionId: d.version_id, version: d.version, newVersion: d.new_version, checksum: d.checksum }
}

export async function setSheetTemplateStatus(templateId: string, status: 'active' | 'archived'): Promise<void> {
  const { error } = await getSupabaseClient().rpc('set_exam_sheet_template_status', { p_template_id: templateId, p_status: status })
  if (error) throw error
}

export interface RosterStudent { id: string; name: string; number: number | null; studentCode: string | null }
export interface RosterRoom { classroomId: string; students: RosterStudent[] }

/** Students of the given rooms from the existing roster, in seat-number order. */
export async function getRoster(classroomIds: string[]): Promise<RosterRoom[]> {
  if (!classroomIds.length) return []
  const res = await getSupabaseClient().from('classroom_students')
    .select('classroom_id, students(id, first_name, last_name, number, student_code, status)')
    .in('classroom_id', classroomIds).limit(5000)
  if (res.error) throw res.error
  type St = { id: string; first_name: string; last_name: string; number: number | null; student_code: string | null; status: string }
  const byRoom = new Map<string, RosterStudent[]>(classroomIds.map((id) => [id, []]))
  for (const row of res.data as unknown as { classroom_id: string; students: St | St[] | null }[]) {
    const s = Array.isArray(row.students) ? row.students[0] : row.students
    if (!s || s.status !== 'active') continue
    byRoom.get(row.classroom_id)?.push({ id: s.id, name: `${s.first_name} ${s.last_name}`.trim(), number: s.number, studentCode: s.student_code })
  }
  return classroomIds.map((classroomId) => ({
    classroomId,
    students: (byRoom.get(classroomId) ?? []).sort((a, b) => (a.number ?? 1e9) - (b.number ?? 1e9) || a.name.localeCompare(b.name, 'th')),
  }))
}

export interface IssuedSheet { sheetId: string; code: string; kind: 'personalized' | 'generic'; classroomId: string | null; studentId: string | null; setLabel: string | null; reused: boolean }
export type SetMode = 'none' | 'rotate' | 'A' | 'B' | 'C' | 'D'

/** Gives the sheets their codes (or returns the codes they already have). */
export async function issueSheets(input: { examId: string; versionId: string; kind: 'personalized' | 'generic'; classroomIds?: string[]; studentIds?: string[] | null; setMode?: SetMode; reissue?: boolean }): Promise<IssuedSheet[]> {
  const { data, error } = await getSupabaseClient().rpc('issue_exam_sheets', {
    p_exam_id: input.examId, p_version_id: input.versionId, p_kind: input.kind,
    p_classroom_ids: input.classroomIds ?? null, p_student_ids: input.studentIds ?? null, p_set_mode: input.setMode ?? 'none', p_reissue: input.reissue ?? false,
  })
  if (error) throw error
  return (data as { sheet_id: string; code: string; kind: 'personalized' | 'generic'; classroom_id: string | null; student_id: string | null; set_label: string | null; reused: boolean }[])
    .map((r) => ({ sheetId: r.sheet_id, code: r.code, kind: r.kind, classroomId: r.classroom_id, studentId: r.student_id, setLabel: r.set_label, reused: r.reused }))
}

export interface ExamSheetSummary { active: number; personalized: number; generic: number; voided: number; versionIds: string[]; studentIds: string[] }

/** How many sheets this exam has issued so far. */
export async function getExamSheetSummary(examId: string): Promise<ExamSheetSummary> {
  const res = await getSupabaseClient().from('exam_sheets').select('kind, status, template_version_id, student_id').eq('exam_id', examId).limit(20000)
  if (res.error) {
    if (isOptionalTableMissingError(res.error)) return { active: 0, personalized: 0, generic: 0, voided: 0, versionIds: [], studentIds: [] }
    throw res.error
  }
  const rows = res.data as { kind: string; status: string; template_version_id: string; student_id: string | null }[]
  const active = rows.filter((r) => r.status === 'active')
  return {
    active: active.length,
    personalized: active.filter((r) => r.kind === 'personalized').length,
    generic: active.filter((r) => r.kind === 'generic').length,
    voided: rows.length - active.length,
    versionIds: [...new Set(active.map((r) => r.template_version_id))],
    studentIds: active.flatMap((r) => (r.student_id ? [r.student_id] : [])),
  }
}
