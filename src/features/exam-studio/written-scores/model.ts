/**
 * Smart Exam Studio — written scores (Phase 11.7). The teacher marks the written answers on paper and
 * types the marks into a table. Pure functions only: parsing what was typed, totals, states, a pasted
 * block from Excel, and the browser-side backup of marks not saved yet.
 *
 * Marks are kept as whole hundredths (1.25 → 125) so no binary floating-point sum is ever shown. The
 * server (migration 0053) checks every mark again with numeric arithmetic and computes the total
 * itself; nothing here decides a stored score.
 *
 * An empty cell means "not marked yet" and is never counted as 0.
 */

export type Attendance = 'present' | 'absent' | 'makeup'
export type RowState = 'not_graded' | 'partial' | 'complete' | 'absent' | 'makeup'

export interface ScoreItem { key: string; label: string; max: number /* hundredths */ }

export const ATTENDANCE_LABEL: Record<Attendance, string> = { present: 'มาสอบ', absent: 'ขาดสอบ', makeup: 'รอสอบเพิ่ม' }
export const STATE_LABEL: Record<RowState, string> = {
  not_graded: 'ยังไม่ตรวจ', partial: 'ตรวจบางข้อ', complete: 'ตรวจครบ', absent: 'ขาดสอบ', makeup: 'รอสอบเพิ่ม',
}
export const STATE_TONE: Record<RowState, 'neutral' | 'warning' | 'success' | 'danger' | 'info'> = {
  not_graded: 'neutral', partial: 'warning', complete: 'success', absent: 'danger', makeup: 'info',
}

/** a stored mark (a JSON number or numeric string from the server) in hundredths */
export function toCents(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? Math.round(n * 100) : null
}

/** hundredths as the teacher writes them: 125 → "1.25", 150 → "1.5", 300 → "3" */
export function formatCents(c: number | null | undefined): string {
  if (c === null || c === undefined) return ''
  const sign = c < 0 ? '-' : ''
  const a = Math.abs(c)
  const whole = Math.floor(a / 100)
  const frac = a % 100
  if (frac === 0) return `${sign}${whole}`
  return `${sign}${whole}.${String(frac).padStart(2, '0').replace(/0$/, '')}`
}

export type Parsed = { kind: 'empty' } | { kind: 'ok'; cents: number } | { kind: 'error'; message: string }

const DIGITS_TH = '๐๑๒๓๔๕๖๗๘๙'

/** what was typed in a cell; `max` in hundredths */
export function parseMark(text: string, max?: number): Parsed {
  let t = text.trim()
  if (t === '') return { kind: 'empty' }
  t = t.replace(/[๐-๙]/g, (d) => String(DIGITS_TH.indexOf(d)))
  if (/^[-−–]/.test(t)) return { kind: 'error', message: 'คะแนนติดลบไม่ได้' }
  if (t.startsWith('.')) t = `0${t}`
  if (!/^\d+(\.\d+)?$/.test(t)) return { kind: 'error', message: 'กรอกเป็นตัวเลขเท่านั้น' }
  const [whole, frac = ''] = t.split('.')
  if (frac.length > 2) return { kind: 'error', message: 'ทศนิยมได้ไม่เกิน 2 ตำแหน่ง' }
  if (whole.replace(/^0+/, '').length > 4) return { kind: 'error', message: 'ตัวเลขมากเกินไป' }
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0'))
  if (max !== undefined && cents > max) return { kind: 'error', message: `เกินคะแนนเต็ม (${formatCents(max)})` }
  return { kind: 'ok', cents }
}

/** the value sent to the server for a parsed mark: a decimal string, never a float */
export const wireValue = (cents: number) => formatCents(cents)

export interface Tally { total: number | null; graded: number; count: number; state: RowState }

/** the same rule as exam_written_tally in 0053 */
export function tally(items: ScoreItem[], marks: Record<string, number | null | undefined>, attendance: Attendance): Tally {
  let total = 0
  let graded = 0
  for (const it of items) {
    const m = marks[it.key]
    if (m === null || m === undefined) continue
    total += m
    graded += 1
  }
  const state: RowState = attendance !== 'present' ? attendance : graded === 0 ? 'not_graded' : graded < items.length ? 'partial' : 'complete'
  return { total: attendance === 'present' && graded > 0 ? total : null, graded, count: items.length, state }
}

export const totalMax = (items: ScoreItem[]) => items.reduce((n, i) => n + i.max, 0)

// ── a block pasted from Excel / Google Sheets ───────────────────────

/** tab-separated text as rows of cells; a quoted cell may hold a tab or line break */
export function parseClipboard(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const src = text.replace(/\r\n?/g, '\n')
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === '\t') { row.push(cell); cell = '' }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  while (rows.length && rows[rows.length - 1].every((c) => c.trim() === '')) rows.pop()
  return rows
}

/** a single value (no tab, no line break) is an ordinary paste into one cell */
export const isBlock = (text: string) => /[\t\n\r]/.test(text.replace(/[\r\n]+$/, ''))

export interface PasteStudent { id: string; name: string; code: string | null; number: number | null; attendance: Attendance }
export interface PasteCell { studentId: string; studentName: string; key: string; label: string; text: string; cents: number | null; before: number | null; error: string | null }
export interface PastePlan {
  byCode: boolean
  cells: PasteCell[]
  changed: number
  students: number
  blanks: number
  outside: number
  errors: number
  unknownCodes: string[]
}

const looksNumeric = (s: string) => parseMark(s).kind !== 'error'

/**
 * Where each pasted value goes. When the first column holds student codes of this exam, rows are
 * matched by code (name columns right after it are skipped) and values start at the first question.
 * Otherwise the block is placed from the cell the teacher pasted into, row by row in the order the
 * table shows. Blank pasted cells change nothing. Nothing is applied here.
 */
export function planPaste(input: {
  grid: string[][]
  visible: PasteStudent[]
  roster: PasteStudent[]
  items: ScoreItem[]
  startRow: number
  startCol: number
  current: (studentId: string, key: string) => number | null
}): PastePlan {
  const { grid, items, current } = input
  const codes = new Map(input.roster.filter((s) => s.code).map((s) => [s.code!.trim(), s]))
  const firstCol = grid.map((r) => (r[0] ?? '').trim()).filter((c) => c !== '')
  const byCode = grid.length > 0 && (grid[0]?.length ?? 0) >= 2 && firstCol.length > 0 && firstCol.filter((c) => codes.has(c)).length >= Math.ceil(firstCol.length / 2)
  const plan: PastePlan = { byCode, cells: [], changed: 0, students: 0, blanks: 0, outside: 0, errors: 0, unknownCodes: [] }
  const touched = new Set<string>()

  let lead = 0
  if (byCode) {
    lead = 1
    // name columns between the code and the marks
    const width = Math.max(...grid.map((r) => r.length))
    while (lead < width && grid.every((r) => { const c = (r[lead] ?? '').trim(); return c === '' || !looksNumeric(c) })) lead++
  }

  grid.forEach((cells, r) => {
    let student: PasteStudent | undefined
    if (byCode) {
      const code = (cells[0] ?? '').trim()
      if (code === '') return
      student = codes.get(code)
      if (!student) { plan.unknownCodes.push(code); return }
    } else {
      student = input.visible[input.startRow + r]
    }
    const values = cells.slice(lead)
    values.forEach((raw, c) => {
      const text = raw.trim()
      if (text === '') { plan.blanks++; return }
      const item = items[(byCode ? 0 : input.startCol) + c]
      if (!student || !item) { plan.outside++; return }
      const before = current(student.id, item.key)
      let error: string | null = null
      let cents: number | null = null
      if (student.attendance !== 'present') error = `${student.name} ถูกบันทึกว่า${ATTENDANCE_LABEL[student.attendance]} เปลี่ยนเป็นมาสอบก่อน`
      else {
        const p = parseMark(text, item.max)
        if (p.kind === 'error') error = p.message
        else if (p.kind === 'ok') cents = p.cents
      }
      if (error) plan.errors++
      else if (cents !== before) plan.changed++
      touched.add(student.id)
      plan.cells.push({ studentId: student.id, studentName: student.name, key: item.key, label: item.label, text, cents, before, error })
    })
  })
  plan.students = touched.size
  return plan
}

// ── marks typed but not saved yet, kept in this browser ─────────────

export interface DraftRow { base: number | null; marks: Record<string, string>; attendance?: Attendance }
export type Drafts = Record<string, DraftRow>

const BACKUP_PREFIX = 'classn.written-scores.'
export const backupKey = (examId: string, userId: string) => `${BACKUP_PREFIX}${userId}.${examId}`

export function readBackup(key: string): Drafts | null {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { v?: number; drafts?: Drafts }
    if (parsed?.v !== 1 || !parsed.drafts || typeof parsed.drafts !== 'object') return null
    return Object.keys(parsed.drafts).length ? parsed.drafts : null
  } catch { return null }
}

export function writeBackup(key: string, drafts: Drafts) {
  try {
    if (Object.keys(drafts).length === 0) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, JSON.stringify({ v: 1, savedAt: new Date().toISOString(), drafts }))
  } catch { /* storage full or blocked: the table still works, only the backup is missing */ }
}
