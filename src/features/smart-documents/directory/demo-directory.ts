import { createMemoryDirectoryStore } from './memory-directory-store'
import type { DirectoryStore } from './directory-store'
import type { LearningArea, OrgUnit, StaffAssignment, StaffMember } from './types'

/**
 * Demo/Preview directory. The school and director are the owner's real
 * defaults (also seeded by migration 0035); every other person is FICTIONAL
 * and exists only in this file — never imported into any database.
 */

/** Readable names → stable UUIDs (ids must be UUIDs, like on the server). */
export const ID: Record<string, string> = {
  'area-1': '00000000-0000-4000-8000-000000000001',
  'area-2': '00000000-0000-4000-8000-000000000002',
  'area-3': '00000000-0000-4000-8000-000000000003',
  'area-4': '00000000-0000-4000-8000-000000000004',
  'area-5': '00000000-0000-4000-8000-000000000005',
  'area-6': '00000000-0000-4000-8000-000000000006',
  'area-7': '00000000-0000-4000-8000-000000000007',
  'area-8': '00000000-0000-4000-8000-000000000008',
  'demo-school': '00000000-0000-4000-8000-000000000009',
  'sg-1': '00000000-0000-4000-8000-00000000000a',
  'sg-2': '00000000-0000-4000-8000-00000000000b',
  'st-01': '00000000-0000-4000-8000-00000000000c',
  'st-02': '00000000-0000-4000-8000-00000000000d',
  'st-03': '00000000-0000-4000-8000-00000000000e',
  'st-04': '00000000-0000-4000-8000-00000000000f',
  'st-05': '00000000-0000-4000-8000-000000000010',
  'st-06': '00000000-0000-4000-8000-000000000011',
  'st-07': '00000000-0000-4000-8000-000000000012',
  'st-08': '00000000-0000-4000-8000-000000000013',
  'st-09': '00000000-0000-4000-8000-000000000014',
  'st-10': '00000000-0000-4000-8000-000000000015',
  'st-11': '00000000-0000-4000-8000-000000000016',
  'st-director': '00000000-0000-4000-8000-000000000017',
  'unit-acad': '00000000-0000-4000-8000-000000000018',
  'unit-acad-curr': '00000000-0000-4000-8000-000000000019',
  'unit-acad-reg': '00000000-0000-4000-8000-00000000001a',
  'unit-budget': '00000000-0000-4000-8000-00000000001b',
  'unit-general': '00000000-0000-4000-8000-00000000001c',
  'unit-hr': '00000000-0000-4000-8000-00000000001d',
}

const SCHOOL_ID = ID['demo-school']
const T = '2026-11-01T00:00:00.000Z'

const AREAS = ['ภาษาไทย', 'คณิตศาสตร์', 'วิทยาศาสตร์และเทคโนโลยี', 'สังคมศึกษา ศาสนา และวัฒนธรรม', 'สุขศึกษาและพลศึกษา', 'ศิลปะ', 'การงานอาชีพ', 'ภาษาต่างประเทศ']
const areas: LearningArea[] = AREAS.map((name, i) => ({ id: ID[`area-${i + 1}`], schoolId: SCHOOL_ID, name, sortOrder: (i + 1) * 10, isActive: true }))
const area = (name: string) => areas.find((a) => a.name === name)!.id

const units: OrgUnit[] = [
  { id: ID['unit-acad'], schoolId: SCHOOL_ID, parentId: null, name: 'ฝ่ายบริหารวิชาการ', description: '', sortOrder: 10, isActive: true },
  { id: ID['unit-hr'], schoolId: SCHOOL_ID, parentId: null, name: 'ฝ่ายบริหารงานบุคคล', description: '', sortOrder: 20, isActive: true },
  { id: ID['unit-budget'], schoolId: SCHOOL_ID, parentId: null, name: 'ฝ่ายบริหารงบประมาณ', description: '', sortOrder: 30, isActive: true },
  { id: ID['unit-general'], schoolId: SCHOOL_ID, parentId: null, name: 'ฝ่ายบริหารทั่วไป', description: '', sortOrder: 40, isActive: true },
  { id: ID['unit-acad-reg'], schoolId: SCHOOL_ID, parentId: ID['unit-acad'], name: 'งานทะเบียนและวัดผล', description: '', sortOrder: 1, isActive: true },
  { id: ID['unit-acad-curr'], schoolId: SCHOOL_ID, parentId: ID['unit-acad'], name: 'งานหลักสูตรและการสอน', description: '', sortOrder: 2, isActive: true },
]

type P = Omit<StaffMember, 'schoolId' | 'profileId' | 'note' | 'updatedAt' | 'employeeCode' | 'workStatus'> & Partial<Pick<StaffMember, 'workStatus' | 'employeeCode'>>
const people: P[] = [
  { id: ID['st-director'], prefix: 'นาย', firstName: 'สุริยา', lastName: 'ปราณี', position: 'ผู้อำนวยการโรงเรียนสักงามวิทยา', civilGrade: null, academicStanding: null, staffType: 'civil_servant', learningAreaId: null, sortOrder: 1 },
  { id: ID['st-01'], prefix: 'นาง', firstName: 'จำลอง', lastName: 'ตัวอย่างดี', position: 'รองผู้อำนวยการโรงเรียน', civilGrade: 3, academicStanding: 'ชำนาญการพิเศษ', staffType: 'civil_servant', learningAreaId: null, sortOrder: 2 },
  { id: ID['st-02'], prefix: 'ว่าที่ร้อยตรี', firstName: 'สมมติ', lastName: 'ทดสอบงาน', position: 'ครู', civilGrade: 3, academicStanding: 'ชำนาญการพิเศษ', staffType: 'civil_servant', learningAreaId: area('คณิตศาสตร์'), sortOrder: 10, employeeCode: 'D001' },
  { id: ID['st-03'], prefix: 'นางสาว', firstName: 'ตัวอย่าง', lastName: 'ใจงาม', position: 'ครู', civilGrade: 2, academicStanding: 'ชำนาญการ', staffType: 'civil_servant', learningAreaId: area('ภาษาไทย'), sortOrder: 11, employeeCode: 'D002' },
  { id: ID['st-04'], prefix: 'นาย', firstName: 'จำลองชัย', lastName: 'มีสุข', position: 'ครู', civilGrade: 1, academicStanding: null, staffType: 'civil_servant', learningAreaId: area('วิทยาศาสตร์และเทคโนโลยี'), sortOrder: 12 },
  { id: ID['st-05'], prefix: 'นาง', firstName: 'สมมุติ', lastName: 'แสนดี', position: 'ครู', civilGrade: 3, academicStanding: 'ชำนาญการพิเศษ', staffType: 'civil_servant', learningAreaId: area('สังคมศึกษา ศาสนา และวัฒนธรรม'), sortOrder: 13 },
  { id: ID['st-06'], prefix: 'นาย', firstName: 'ทดลอง', lastName: 'กีฬาเด่น', position: 'ครู', civilGrade: 2, academicStanding: 'ชำนาญการ', staffType: 'civil_servant', learningAreaId: area('สุขศึกษาและพลศึกษา'), sortOrder: 14 },
  { id: ID['st-07'], prefix: 'นางสาว', firstName: 'ศิลป์จำลอง', lastName: 'งามตา', position: 'ครูผู้ช่วย', civilGrade: null, academicStanding: null, staffType: 'civil_servant', learningAreaId: area('ศิลปะ'), sortOrder: 15 },
  { id: ID['st-08'], prefix: 'นาย', firstName: 'ช่างสมมติ', lastName: 'ทำดี', position: 'พนักงานราชการ (ครู)', civilGrade: null, academicStanding: null, staffType: 'government_employee', learningAreaId: area('การงานอาชีพ'), sortOrder: 16 },
  { id: ID['st-09'], prefix: 'Miss', firstName: 'Sample', lastName: 'Teacher', position: 'ครูอัตราจ้าง', civilGrade: null, academicStanding: null, staffType: 'contract_teacher', learningAreaId: area('ภาษาต่างประเทศ'), sortOrder: 17 },
  { id: ID['st-10'], prefix: 'นางสาว', firstName: 'ธุรการ', lastName: 'ตัวอย่าง', position: 'เจ้าหน้าที่ธุรการ', civilGrade: null, academicStanding: null, staffType: 'temporary_employee', learningAreaId: null, sortOrder: 30 },
  { id: ID['st-11'], prefix: 'นาย', firstName: 'ย้ายแล้ว', lastName: 'จำลองไว้', position: 'ครู', civilGrade: 2, academicStanding: 'ชำนาญการ', staffType: 'civil_servant', learningAreaId: area('คณิตศาสตร์'), sortOrder: 40, workStatus: 'transferred_out' },
]

const staff: StaffMember[] = people.map((p) => ({ schoolId: SCHOOL_ID, profileId: null, note: '', updatedAt: T, employeeCode: null, workStatus: 'active', ...p }))

const assignments: StaffAssignment[] = [
  { id: 'a1', staffId: ID['st-01'], orgUnitId: ID['unit-acad'], roleInUnit: 'หัวหน้าฝ่าย', isPrimary: true, sortOrder: 1 },
  { id: 'a2', staffId: ID['st-02'], orgUnitId: ID['unit-acad-reg'], roleInUnit: 'หัวหน้างาน', isPrimary: true, sortOrder: 1 },
  { id: 'a3', staffId: ID['st-02'], orgUnitId: ID['unit-general'], roleInUnit: 'กรรมการ', isPrimary: false, sortOrder: 2 },
  { id: 'a4', staffId: ID['st-03'], orgUnitId: ID['unit-acad-curr'], roleInUnit: 'เจ้าหน้าที่', isPrimary: true, sortOrder: 1 },
  { id: 'a5', staffId: ID['st-04'], orgUnitId: ID['unit-general'], roleInUnit: 'เจ้าหน้าที่', isPrimary: true, sortOrder: 1 },
  { id: 'a6', staffId: ID['st-05'], orgUnitId: ID['unit-hr'], roleInUnit: 'หัวหน้าฝ่าย', isPrimary: true, sortOrder: 1 },
  { id: 'a7', staffId: ID['st-06'], orgUnitId: ID['unit-general'], roleInUnit: 'กรรมการ', isPrimary: false, sortOrder: 3 },
  { id: 'a8', staffId: ID['st-10'], orgUnitId: ID['unit-budget'], roleInUnit: 'เจ้าหน้าที่การเงิน', isPrimary: true, sortOrder: 1 },
]

export function createDemoDirectoryStore(): DirectoryStore {
  return createMemoryDirectoryStore({
    school: {
      id: SCHOOL_ID,
      name: 'โรงเรียนสักงามวิทยา',
      shortName: 'สักงามวิทยา',
      logoPath: null,
      address: null,
      affiliation: null,
      areaOffice: null,
      phone: null,
      email: null,
      website: null,
      letterhead: { lines: ['โรงเรียนสักงามวิทยา'], showGaruda: true, showLogo: true },
      currentAcademicYear: 2569,
      currentSemester: '2',
      defaultNumeralStyle: 'thai',
    },
    role: 'school_admin',
    learningAreas: areas,
    orgUnits: units,
    staff,
    assignments,
    signers: [
      { id: ID['sg-1'], schoolId: SCHOOL_ID, staffId: ID['st-director'], role: 'director', signatureTitle: 'ผู้อำนวยการโรงเรียนสักงามวิทยา', isDefault: true, sortOrder: 1 },
      { id: ID['sg-2'], schoolId: SCHOOL_ID, staffId: ID['st-01'], role: 'deputy_director', signatureTitle: 'รองผู้อำนวยการโรงเรียนสักงามวิทยา', isDefault: false, sortOrder: 2 },
    ],
  })
}

let shared: DirectoryStore | null = null

/** One demo directory per browser tab, shared by the Directory page and the
 * Document Studio (so people added or imported in Preview can be picked). */
export function getDemoDirectoryStore(): DirectoryStore {
  shared ??= createDemoDirectoryStore()
  return shared
}
