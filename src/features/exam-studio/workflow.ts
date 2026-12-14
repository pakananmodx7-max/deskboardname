/**
 * Smart Exam Studio — the exam workflow in five steps (Phase 12.2).
 *
 * The thirteen tools of the Studio stay exactly as they are; this module only says which step each
 * belongs to, how far one exam is on each step (from facts the Studio already reads), and which
 * single action is the sensible next one. Nothing here writes, confirms or publishes anything: a
 * "next action" is a link to the existing tool, where the teacher still confirms.
 */
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'

export type StepKey = 'prepare' | 'paper' | 'mark' | 'scores' | 'publish'
/** `optional` = the step has nothing required for this exam (e.g. answer sheets of a written-only exam) */
export type StepStatus = 'none' | 'doing' | 'done' | 'fix' | 'optional' | 'unknown'

export interface WorkflowStep { key: StepKey; label: string; tools: string[] }

/** the five steps and the Studio tools shown under each (keys of `studioNav`, in menu order) */
export const WORKFLOW_STEPS: WorkflowStep[] = [
  { key: 'prepare', label: 'เตรียมสอบ', tools: ['overview', 'list', 'new'] },
  { key: 'paper', label: 'กระดาษคำตอบ', tools: ['sheets', 'key'] },
  { key: 'mark', label: 'ตรวจข้อสอบ', tools: ['scan', 'written', 'review'] },
  { key: 'scores', label: 'จัดการคะแนน', tools: ['scores'] },
  { key: 'publish', label: 'เผยแพร่', tools: ['publication'] },
]
/** tools that are not a step of one exam's workflow */
export const EXTRA_TOOLS = ['analytics', 'templates', 'history']

export const STATUS_LABEL: Record<StepStatus, string> = {
  none: 'ยังไม่เริ่ม', doing: 'กำลังดำเนินการ', done: 'เสร็จแล้ว', fix: 'มีรายการต้องแก้ไข', optional: 'ไม่บังคับ', unknown: '',
}

export function stepOfTool(toolKey: string): StepKey | null {
  return WORKFLOW_STEPS.find((s) => s.tools.includes(toolKey))?.key ?? null
}

/** Where a tool opens for one exam. Every URL is an existing route; with no exam it is the tool's own entry page. */
export function toolHref(toolKey: string, examId: string | null): string {
  if (!examId) {
    return toolKey === 'overview' ? STUDIO_BASE : `${STUDIO_BASE}/${toolKey}`
  }
  switch (toolKey) {
    case 'overview': return `${STUDIO_BASE}?exam=${examId}`
    case 'list': return `${STUDIO_BASE}/list`
    case 'new': return `${STUDIO_BASE}/new`
    case 'templates': return `${STUDIO_BASE}/templates`
    case 'scores': case 'publication': case 'analytics': return `${STUDIO_BASE}/${examId}/${toolKey}`
    case 'edit': return `${STUDIO_BASE}/${examId}/edit`
    default: return `${STUDIO_BASE}/${toolKey}?exam=${examId}`
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The exam a Studio URL is about: `?exam=` or `/:examId/…`. null when the URL names none. */
export function examIdOfLocation(pathname: string, search: string): string | null {
  const q = new URLSearchParams(search).get('exam')
  if (q && UUID.test(q)) return q
  const first = pathname.replace(/\/+$/, '').slice(STUDIO_BASE.length).replace(/^\//, '').split('/')[0] ?? ''
  return UUID.test(first) ? first : null
}

/** pages that belong to one exam but whose URL does not carry it (a scan batch, a written paper, the template shelf) */
export function keepsRememberedExam(pathname: string): boolean {
  const rest = pathname.replace(/\/+$/, '').slice(STUDIO_BASE.length).replace(/^\//, '')
  return /^scan\/[^/]+\/review$/.test(rest) || rest === 'paper' || rest === 'templates'
}

export interface WorkflowFacts {
  status: 'draft' | 'ready' | 'archived'
  hasObjective: boolean
  hasWritten: boolean
  /** paper sets that need an answer key (1 when the exam has a single set) */
  setCount: number
  /** students of the exam's rooms; null when not known */
  students: number | null
  /** each group is null when it could not be read (not installed, or the read failed) */
  sheets: { active: number } | null
  keys: { published: number } | null
  scan: { results: number; scannedStudents: number; todo: number; unreadable: number } | null
  written: { started: boolean; students: number; complete: number } | null
  publication: { students: number; ready: number; pending: number; incomplete: number; exception: number; published: number; outdated: number } | null
}

export interface StepState { key: StepKey; label: string; status: StepStatus; detail: string }

function combine(parts: StepStatus[]): StepStatus {
  if (parts.length === 0) return 'optional'
  if (parts.includes('unknown')) return 'unknown'
  if (parts.includes('fix')) return 'fix'
  if (parts.every((p) => p === 'done')) return 'done'
  if (parts.every((p) => p === 'none')) return 'none'
  return 'doing'
}

export function stepStates(f: WorkflowFacts): StepState[] {
  const out: StepState[] = []
  const label = (k: StepKey) => WORKFLOW_STEPS.find((s) => s.key === k)!.label

  out.push({ key: 'prepare', label: label('prepare'), status: f.status === 'draft' ? 'doing' : 'done', detail: f.status === 'draft' ? 'ฉบับร่าง' : f.status === 'archived' ? 'เก็บถาวร' : 'พร้อมใช้งาน' })

  // answer sheets and keys only exist for the multiple-choice part
  if (!f.hasObjective) out.push({ key: 'paper', label: label('paper'), status: 'optional', detail: 'ไม่มีส่วนปรนัย' })
  else if (!f.sheets || !f.keys) out.push({ key: 'paper', label: label('paper'), status: 'unknown', detail: '' })
  else {
    const sheets = f.sheets.active > 0
    const keys = f.keys.published >= f.setCount
    out.push({
      key: 'paper', label: label('paper'),
      status: sheets && keys ? 'done' : sheets || f.keys.published > 0 ? 'doing' : 'none',
      detail: `กระดาษ ${f.sheets.active} ใบ · เฉลย ${Math.min(f.keys.published, f.setCount)}/${f.setCount} ชุด`,
    })
  }

  const parts: StepStatus[] = []
  const details: string[] = []
  if (f.hasObjective) {
    if (!f.scan) parts.push('unknown')
    else {
      const target = f.students && f.students > 0 ? f.students : null
      const all = target !== null && f.scan.scannedStudents >= target
      parts.push(f.scan.results === 0 ? 'none' : f.scan.todo > 0 || f.scan.unreadable > 0 ? 'fix' : all ? 'done' : 'doing')
      details.push(`สแกน ${f.scan.scannedStudents}${target !== null ? `/${target}` : ''} คน${f.scan.todo > 0 ? ` · รอตรวจทาน ${f.scan.todo}` : ''}`)
    }
  }
  if (f.hasWritten) {
    if (!f.written) parts.push('unknown')
    else {
      const target = f.students && f.students > 0 ? f.students : f.written.students
      parts.push(!f.written.started || f.written.complete === 0 ? (f.written.started ? 'doing' : 'none') : f.written.complete >= target ? 'done' : 'doing')
      details.push(`ข้อเขียน ${f.written.complete}${target > 0 ? `/${target}` : ''} คน`)
    }
  }
  out.push({ key: 'mark', label: label('mark'), status: combine(parts), detail: details.join(' · ') })

  const p = f.publication
  if (!p) {
    out.push({ key: 'scores', label: label('scores'), status: 'unknown', detail: '' })
    out.push({ key: 'publish', label: label('publish'), status: 'unknown', detail: '' })
  } else {
    const settled = p.ready + p.published
    out.push({
      key: 'scores', label: label('scores'),
      status: p.exception > 0 ? 'fix' : p.students > 0 && settled >= p.students ? 'done' : settled + p.pending > 0 ? 'doing' : 'none',
      detail: p.students > 0 ? `พร้อม ${settled}/${p.students} คน${p.exception > 0 ? ` · ต้องแก้ ${p.exception}` : ''}` : '',
    })
    out.push({
      key: 'publish', label: label('publish'),
      status: p.outdated > 0 ? 'fix' : p.students > 0 && p.published >= p.students ? 'done' : p.published > 0 ? 'doing' : 'none',
      detail: p.students > 0 ? `เผยแพร่ ${p.published}/${p.students} คน${p.outdated > 0 ? ` · มีเวอร์ชันใหม่ ${p.outdated}` : ''}` : '',
    })
  }
  return out
}

/** steps that count towards progress, and how many of them are finished */
export function progressOf(states: StepState[]): { done: number; of: number } {
  const counted = states.filter((s) => s.status !== 'optional')
  return { done: counted.filter((s) => s.status === 'done').length, of: counted.length }
}

export interface NextAction { tool: string; label: string; reason: string }

/**
 * The one sensible next thing for this exam: the first rule that holds, in workflow order. Returns a
 * tool to open — never something done on the teacher's behalf. null when the facts needed are missing.
 */
export function nextAction(f: WorkflowFacts): NextAction | null {
  if (f.status === 'archived') return null
  if (f.status === 'draft') return { tool: 'edit', label: 'ทำรายการสอบให้เสร็จ', reason: 'รายการสอบนี้ยังเป็นฉบับร่าง' }
  if (f.hasObjective) {
    if (!f.sheets || !f.keys || !f.scan) return null
    if (f.sheets.active === 0) return { tool: 'sheets', label: 'ออกกระดาษคำตอบ', reason: 'ยังไม่ได้ออกกระดาษคำตอบ' }
    if (f.keys.published < f.setCount) return { tool: 'key', label: 'กำหนดเฉลย', reason: f.setCount > 1 ? `เฉลยเผยแพร่แล้ว ${f.keys.published} จาก ${f.setCount} ชุด` : 'ยังไม่ได้เผยแพร่เฉลย' }
    if (f.scan.todo > 0) return { tool: 'scan', label: `ตรวจทาน ${f.scan.todo} แผ่น`, reason: 'มีผลสแกนที่รอครูตรวจทาน' }
    const target = f.students && f.students > 0 ? f.students : null
    if (f.scan.results === 0) return { tool: 'scan', label: 'เริ่มสแกนกระดาษคำตอบ', reason: 'ยังไม่มีผลสแกน' }
    if (target !== null && f.scan.scannedStudents < target) return { tool: 'scan', label: `สแกนต่อ (เหลือ ${target - f.scan.scannedStudents} คน)`, reason: `สแกนแล้ว ${f.scan.scannedStudents} จาก ${target} คน` }
  }
  if (f.hasWritten) {
    if (!f.written) return null
    const target = f.students && f.students > 0 ? f.students : f.written.students
    if (!f.written.started || f.written.complete < target) {
      const left = Math.max(target - f.written.complete, 0)
      return { tool: 'written', label: left > 0 ? `กรอกคะแนนข้อเขียน (เหลือ ${left} คน)` : 'กรอกคะแนนข้อเขียน', reason: 'คะแนนข้อเขียนยังไม่ครบ' }
    }
  }
  const p = f.publication
  if (!p) return null
  if (p.exception > 0) return { tool: 'scores', label: `ตรวจคะแนนที่มีปัญหา ${p.exception} คน`, reason: 'มีคะแนนที่ต้องแก้ไขก่อนเผยแพร่' }
  if (p.pending > 0) return { tool: 'scores', label: `ยืนยันคะแนน ${p.pending} คน`, reason: 'คะแนนรวมแล้วแต่ครูยังไม่ยืนยันหรือยังไม่บันทึก' }
  if (p.outdated > 0) return { tool: 'publication', label: 'เผยแพร่เวอร์ชันล่าสุด', reason: `คะแนนของ ${p.outdated} คนเปลี่ยนหลังเผยแพร่` }
  if (p.ready > 0) return { tool: 'publication', label: `เผยแพร่คะแนน ${p.ready} คน`, reason: 'คะแนนพร้อมแล้ว นักเรียนยังมองไม่เห็นจนกว่าครูจะกดเผยแพร่' }
  if (p.students > 0 && p.published >= p.students) return { tool: 'analytics', label: 'ดูผลวิเคราะห์', reason: 'เผยแพร่คะแนนครบแล้ว' }
  return null
}
