import type { DataSourceRegistry } from '@/features/smart-documents/core/data-sources'

/**
 * Questions that only READ what Class N already stores — the school profile,
 * the staff directory, the template library — are answered here, from the
 * database under the teacher's own Row Level Security, with no model call:
 * no tokens, no waiting for the queue, and nothing to make up.
 *
 * Deliberately narrow: a short question, one of three subjects, and no word
 * that asks for an action. Anything else goes to เมนเนม as before.
 */

export type FastKind = 'school' | 'staff' | 'templates'

const ACTION = /(ทำ|สร้าง|แก้|เปลี่ยน|เพิ่ม|ลบ|ย้าย|ส่ง|ร่าง|เขียน|เสนอ|อนุมัติ|ตั้ง|กรอก|ใส่|จัด|สรุป|วิเคราะห์|เปรียบเทียบ|ช่วย)/
const QUESTION = /(อะไรบ้าง|มีอะไร|กี่|ใคร|ไหน|อะไร|เท่าไร|ทั้งหมด|รายชื่อ|ใช้ได้|ข้อมูล|\?|ไหม)/

export function matchFastPath(prompt: string): FastKind | null {
  const text = prompt.replace(/\s+/g, ' ').trim()
  if (!text || text.length > 80 || ACTION.test(text) || !QUESTION.test(text)) return null
  if (/แม่แบบ|เทมเพลต|template/i.test(text)) return 'templates'
  if (/(บุคลากร|รายชื่อครู|ครูในโรงเรียน|ครู(ทั้งหมด)?กี่คน|ทะเบียนบุคลากร)/.test(text)) return 'staff'
  if (/(ข้อมูลโรงเรียน|โรงเรียน(ของ)?(ฉัน|เรา)|ชื่อโรงเรียน|ผู้อำนวยการ|ผู้ลงนาม|สังกัด|ปีการศึกษา(ปัจจุบัน)?)/.test(text)) return 'school'
  return null
}

const text = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim())
const MISSING = '— ยังไม่ได้กรอก'

export interface FastSources {
  registry: DataSourceRegistry
  /** usable templates: name and category label */
  templates: () => Promise<{ name: string; category: string }[]>
}

export async function fastAnswer(kind: FastKind, sources: FastSources): Promise<string> {
  if (kind === 'templates') {
    const list = await sources.templates()
    if (list.length === 0) return 'ยังไม่มีแม่แบบที่ใช้สร้างเอกสารได้ในระบบ'
    return [`แม่แบบที่ใช้ได้ ${list.length} แบบ:`, ...list.map((t, i) => `${i + 1}. ${t.name} (${t.category})`), '', 'บอกได้เลยว่าอยากทำเอกสารแบบไหน เช่น “ทำบันทึกข้อความขออนุญาต…”'].join('\n')
  }
  if (kind === 'staff') {
    const staff = (await sources.registry.get('staff')?.search({ filters: { status: 'active' }, limit: 500 })) ?? []
    if (staff.length === 0) return 'ยังไม่มีบุคลากรในทะเบียนของโรงเรียน — เพิ่มหรือนำเข้าได้ที่ ระบบเอกสาร → ทะเบียนบุคลากร'
    const shown = staff.slice(0, 30).map((r, i) => {
      const position = text(r.value.position)
      return `${i + 1}. ${text(r.value.name) || r.label}${position ? ` — ${position}` : ''}`
    })
    return [`บุคลากรที่ปฏิบัติงานอยู่ในทะเบียน ${staff.length} คน:`, ...shown, ...(staff.length > 30 ? [`…และอีก ${staff.length - 30} คน (ดูทั้งหมดที่ ทะเบียนบุคลากร)`] : [])].join('\n')
  }
  const school = (await sources.registry.get('school')?.search({}))?.[0]
  if (!school) return 'ยังไม่มีข้อมูลโรงเรียนในทะเบียน หรือบัญชีนี้ยังไม่ได้เป็นสมาชิกของโรงเรียน — ตั้งค่าได้ที่ ระบบเอกสาร → ทะเบียนบุคลากร'
  const v = school.value
  const signers = (await sources.registry.get('signers')?.search({}).catch(() => [])) ?? []
  const signer = signers[0]
  const year = text(v.academicYear)
  const semester = text(v.semester)
  const lines = [
    '**ข้อมูลโรงเรียน** (จากทะเบียนใน Class N)',
    `- ชื่อ: ${text(v.name) || school.label}`,
    `- สังกัด: ${text(v.affiliation) || MISSING}`,
    `- สพม./สพป.: ${text(v.areaOffice) || MISSING}`,
    `- ปีการศึกษา / ภาคเรียน: ${year || MISSING}${year && semester ? ` / ${semester}` : ''}`,
    `- ผู้ลงนาม: ${signer ? `${text(signer.value.name) || signer.label}${text(signer.value.title) ? ` — ${text(signer.value.title)}` : ''}` : MISSING}`,
  ]
  const gaps = [!text(v.affiliation) && 'สังกัด', !text(v.areaOffice) && 'สพม./สพป.', !year && 'ปีการศึกษา', !signer && 'ผู้ลงนาม'].filter(Boolean)
  if (gaps.length) lines.push('', `ยังว่าง: ${gaps.join(', ')} — กรอกได้ที่ ระบบเอกสาร → ทะเบียนบุคลากร → ข้อมูลโรงเรียน`)
  return lines.join('\n')
}
