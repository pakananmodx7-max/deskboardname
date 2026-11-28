import type { SupabaseClient } from '@supabase/supabase-js'

import { DocumentCoreError } from '../core/index.ts'
import { toCoreError } from '../api/supabase-store.ts'
import type { DirectoryStore } from './directory-store'
import { cleanStaffInput } from './staff-validation'
import type { LearningArea, OrgUnit, School, SchoolProfileInput, SchoolSigner, StaffAssignment, StaffHistoryEntry, StaffMember } from './types'

/**
 * Supabase implementation over migration 0035. Reads go through RLS (school
 * membership); staff and imports are written only through the validating
 * RPCs. Not used until 0035 is applied and both Smart Documents flags are on.
 */

export const ASSET_BUCKET = 'smart-doc-assets'

interface PgError {
  code?: string
  message?: string
  hint?: string
}

function check<T>(result: { data: T | null; error: PgError | null }): T {
  if (result.error) {
    if (result.error.hint === 'smart_doc_duplicate') throw new DocumentCoreError('invalid_command', result.error.message ?? 'ข้อมูลซ้ำ', result.error)
    throw toCoreError(result.error)
  }
  return result.data as T
}

/* eslint-disable @typescript-eslint/no-explicit-any -- row mappers over untyped PostgREST rows */
const mapSchool = (r: any): School => ({
  id: r.id, name: r.name, shortName: r.short_name, logoPath: r.logo_path, address: r.address, affiliation: r.affiliation,
  areaOffice: r.area_office, phone: r.phone, email: r.email, website: r.website, letterhead: r.letterhead ?? {},
  currentAcademicYear: r.current_academic_year, currentSemester: r.current_semester, defaultNumeralStyle: r.default_numeral_style,
})
const mapArea = (r: any): LearningArea => ({ id: r.id, schoolId: r.school_id, name: r.name, sortOrder: r.sort_order, isActive: r.is_active })
const mapUnit = (r: any): OrgUnit => ({
  id: r.id, schoolId: r.school_id, parentId: r.parent_id, name: r.name, description: r.description, sortOrder: r.sort_order, isActive: r.is_active,
})
export const mapStaff = (r: any): StaffMember => ({
  id: r.id, schoolId: r.school_id, profileId: r.profile_id, prefix: r.prefix, firstName: r.first_name, lastName: r.last_name,
  position: r.position, civilGrade: r.civil_grade, academicStanding: r.academic_standing, staffType: r.staff_type,
  learningAreaId: r.learning_area_id, workStatus: r.work_status, employeeCode: r.employee_code, note: r.note, sortOrder: r.sort_order,
  updatedAt: r.updated_at,
})
const mapAssignment = (r: any): StaffAssignment => ({
  id: r.id, staffId: r.staff_id, orgUnitId: r.org_unit_id, roleInUnit: r.role_in_unit, isPrimary: r.is_primary, sortOrder: r.sort_order,
})
const mapHistory = (r: any): StaffHistoryEntry => ({
  id: r.id, staffId: r.staff_id, effectiveOn: r.effective_on, prefix: r.prefix, position: r.position, civilGrade: r.civil_grade,
  academicStanding: r.academic_standing, staffType: r.staff_type, workStatus: r.work_status, note: r.note, recordedAt: r.recorded_at,
})
const mapSigner = (r: any): SchoolSigner => ({
  id: r.id, schoolId: r.school_id, staffId: r.staff_id, role: r.role, signatureTitle: r.signature_title, isDefault: r.is_default, sortOrder: r.sort_order,
})
/* eslint-enable @typescript-eslint/no-explicit-any */

const SCHOOL_COLUMNS: Record<keyof SchoolProfileInput, string> = {
  name: 'name', shortName: 'short_name', logoPath: 'logo_path', address: 'address', affiliation: 'affiliation', areaOffice: 'area_office',
  phone: 'phone', email: 'email', website: 'website', letterhead: 'letterhead', currentAcademicYear: 'current_academic_year',
  currentSemester: 'current_semester', defaultNumeralStyle: 'default_numeral_style',
}

export function createSupabaseDirectoryStore(client: SupabaseClient): DirectoryStore {
  return {
    mode: 'supabase',

    async listMySchools() {
      const { data: auth } = await client.auth.getUser()
      const uid = auth.user?.id
      if (!uid) return []
      const rows = check(await client.from('smart_doc_school_members').select('role, smart_doc_schools(*)').eq('profile_id', uid))
      return (rows as unknown as { role: never; smart_doc_schools: unknown }[])
        .filter((r) => r.smart_doc_schools)
        .map((r) => ({ school: mapSchool(r.smart_doc_schools), role: r.role }))
    },
    async updateSchool(schoolId, input) {
      const patch: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(input)) patch[SCHOOL_COLUMNS[k as keyof SchoolProfileInput]] = v
      return mapSchool(check(await client.from('smart_doc_schools').update(patch).eq('id', schoolId).select('*').single()))
    },
    async logoUrl(path) {
      const { data } = await client.storage.from(ASSET_BUCKET).createSignedUrl(path, 3600)
      return data?.signedUrl ?? null
    },
    async uploadLogo(schoolId, file) {
      const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
      const path = `${schoolId}/logo-${Date.now()}.${ext}`
      const up = await client.storage.from(ASSET_BUCKET).upload(path, file, { contentType: file.type, upsert: false })
      if (up.error) throw new DocumentCoreError('invalid_command', 'อัปโหลดตราโรงเรียนไม่สำเร็จ', up.error)
      return path
    },

    listLearningAreas: async (schoolId) => check(await client.from('smart_doc_learning_areas').select('*').eq('school_id', schoolId).order('sort_order')).map(mapArea),
    async saveLearningArea(schoolId, a) {
      const row = { name: a.name.trim(), sort_order: a.sortOrder, is_active: a.isActive ?? true }
      const q = a.id
        ? client.from('smart_doc_learning_areas').update(row).eq('id', a.id)
        : client.from('smart_doc_learning_areas').insert({ ...row, school_id: schoolId })
      return mapArea(check(await q.select('*').single()))
    },
    async deleteLearningArea(id) {
      check(await client.from('smart_doc_learning_areas').delete().eq('id', id))
    },

    listOrgUnits: async (schoolId) => check(await client.from('smart_doc_org_units').select('*').eq('school_id', schoolId).order('sort_order')).map(mapUnit),
    async saveOrgUnit(schoolId, u) {
      const row = { parent_id: u.parentId, name: u.name.trim(), description: u.description ?? '', sort_order: u.sortOrder, is_active: u.isActive ?? true }
      const q = u.id ? client.from('smart_doc_org_units').update(row).eq('id', u.id) : client.from('smart_doc_org_units').insert({ ...row, school_id: schoolId })
      return mapUnit(check(await q.select('*').single()))
    },
    async deleteOrgUnit(id) {
      check(await client.from('smart_doc_org_units').delete().eq('id', id))
    },

    listStaff: async (schoolId) =>
      check(await client.from('smart_doc_staff').select('*').eq('school_id', schoolId).order('sort_order').order('first_name')).map(mapStaff),
    saveStaff: async (schoolId, staffId, input, effectiveOn, historyNote) =>
      mapStaff(check(await client.rpc('smart_doc_save_staff', {
        p_school_id: schoolId, p_staff_id: staffId, p_data: cleanStaffInput(input), p_effective_on: effectiveOn ?? null, p_history_note: historyNote ?? null,
      }))),
    async deleteStaff(staffId) {
      check(await client.rpc('smart_doc_delete_staff', { p_staff_id: staffId }))
    },
    listHistory: async (ids) =>
      ids.length === 0 ? [] : check(await client.from('smart_doc_staff_history').select('*').in('staff_id', ids).order('effective_on', { ascending: false })).map(mapHistory),

    async listAssignments(schoolId) {
      const rows = check(await client.from('smart_doc_staff_assignments').select('*, smart_doc_staff!inner(school_id)').eq('smart_doc_staff.school_id', schoolId))
      return rows.map(mapAssignment)
    },
    async saveAssignment(a) {
      const row = { role_in_unit: a.roleInUnit, is_primary: a.isPrimary, sort_order: a.sortOrder ?? 0 }
      const q = a.id
        ? client.from('smart_doc_staff_assignments').update(row).eq('id', a.id)
        : client.from('smart_doc_staff_assignments').insert({ ...row, staff_id: a.staffId, org_unit_id: a.orgUnitId })
      return mapAssignment(check(await q.select('*').single()))
    },
    async deleteAssignment(id) {
      check(await client.from('smart_doc_staff_assignments').delete().eq('id', id))
    },

    listSigners: async (schoolId) => check(await client.from('smart_doc_school_signers').select('*').eq('school_id', schoolId).order('sort_order')).map(mapSigner),
    async saveSigner(schoolId, s) {
      if (s.isDefault) {
        check(await client.from('smart_doc_school_signers').update({ is_default: false }).eq('school_id', schoolId).eq('is_default', true))
      }
      const row = { role: s.role, signature_title: s.signatureTitle, is_default: s.isDefault, sort_order: s.sortOrder ?? 0 }
      const q = s.id
        ? client.from('smart_doc_school_signers').update(row).eq('id', s.id)
        : client.from('smart_doc_school_signers').insert({ ...row, school_id: schoolId, staff_id: s.staffId })
      return mapSigner(check(await q.select('*').single()))
    },
    async deleteSigner(id) {
      check(await client.from('smart_doc_school_signers').delete().eq('id', id))
    },

    async findProfile(schoolId, email) {
      const rows = check(await client.rpc('smart_doc_find_profile', { p_school_id: schoolId, p_email: email })) as unknown as { id: string; display_name: string | null; email: string | null; role: string }[]
      const r = rows?.[0]
      return r ? { id: r.id, displayName: r.display_name, email: r.email, role: r.role } : null
    },

    importStaff: async (schoolId, file, mapping, rows, dryRun) =>
      check(await client.rpc('smart_doc_import_staff', {
        p_school_id: schoolId, p_file_name: file.name, p_sha256: file.sha256, p_mapping: mapping,
        p_rows: rows.map((r) => ({ ...r, data: cleanStaffInput(r.data) })), p_dry_run: dryRun,
      })) as never,
    async listImports(schoolId) {
      const rows = check(await client.from('smart_doc_staff_imports').select('id, file_name, row_count, inserted_count, updated_count, created_at').eq('school_id', schoolId).order('created_at', { ascending: false }).limit(50))
      return (rows as { id: string; file_name: string; row_count: number; inserted_count: number; updated_count: number; created_at: string }[]).map((r) => ({
        id: r.id, fileName: r.file_name, rowCount: r.row_count, insertedCount: r.inserted_count, updatedCount: r.updated_count, createdAt: r.created_at,
      }))
    },
    async listAudit(schoolId, limit = 50) {
      const rows = check(await client.from('smart_doc_directory_audit').select('id, occurred_at, action, resource_type, details').eq('school_id', schoolId).order('occurred_at', { ascending: false }).limit(limit))
      return (rows as { id: number; occurred_at: string; action: string; resource_type: string; details: Record<string, unknown> }[]).map((r) => ({
        id: r.id, occurredAt: r.occurred_at, action: r.action, resourceType: r.resource_type, details: r.details,
      }))
    },
  }
}
