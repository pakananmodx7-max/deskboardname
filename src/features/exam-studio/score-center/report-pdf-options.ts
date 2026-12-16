import type { ScoreCenter } from './model'

/**
 * ตัวเลือกที่ครูกรอกเองก่อนดาวน์โหลดรายงาน PDF
 * ใช้กับวิชาที่ไม่ได้อยู่ในรายวิชาของครูในระบบ: ครูพิมพ์ชื่อวิชา ชื่อครูผู้สอน และเลือกห้องที่จะพิมพ์เอง
 * ค่าเหล่านี้ใช้พิมพ์หัวรายงานเท่านั้น ไม่บันทึกลงฐานข้อมูลและไม่เปลี่ยนคะแนน
 */
export interface ReportPdfOptions {
  subjectName: string
  subjectCode: string
  termLabel: string
  teacherName: string
  /** classroomId → ชื่อห้องที่พิมพ์ในรายงาน; มีเฉพาะห้องที่เลือก */
  rooms: Record<string, string>
}

export interface ReportPdfDefaults {
  subjectName: string | null
  subjectCode: string | null
  termLabel: string | null
  teacherName: string | null
}

/** ค่าเริ่มต้น: ข้อมูลจากรายการสอบ ห้องตามตัวกรองปัจจุบัน (ทุกห้องถ้าไม่ได้กรอง) */
export function initialOptions(center: Pick<ScoreCenter, 'rooms'>, roomFilter: string, d: ReportPdfDefaults, saved?: Partial<ReportPdfOptions> | null): ReportPdfOptions {
  const picked = center.rooms.filter((r) => roomFilter === 'all' || r.classroomId === roomFilter)
  const rooms: Record<string, string> = {}
  for (const r of picked) rooms[r.classroomId] = saved?.rooms?.[r.classroomId]?.trim() || r.name
  return {
    subjectName: saved?.subjectName ?? d.subjectName ?? '',
    subjectCode: saved?.subjectCode ?? d.subjectCode ?? '',
    termLabel: saved?.termLabel ?? d.termLabel ?? '',
    teacherName: saved?.teacherName ?? d.teacherName ?? '',
    rooms,
  }
}

const KEY = (examId: string) => `classn.exam-report-pdf.${examId}`

/** จำค่าที่ครูกรอกไว้ในเบราว์เซอร์นี้ เพื่อไม่ต้องพิมพ์ซ้ำครั้งหน้า (ไม่จำเป็นต้องมี) */
export function loadSavedOptions(examId: string): Partial<ReportPdfOptions> | null {
  try {
    const raw = localStorage.getItem(KEY(examId))
    return raw ? (JSON.parse(raw) as Partial<ReportPdfOptions>) : null
  } catch { return null }
}

export function saveOptions(examId: string, o: ReportPdfOptions) {
  try { localStorage.setItem(KEY(examId), JSON.stringify(o)) } catch { /* private window: skip */ }
}
