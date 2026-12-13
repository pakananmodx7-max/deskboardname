/**
 * Smart OMR Scanner 2.0 — the quality gate of ONE captured picture, before it is sent to be read.
 *
 * Nothing is measured here that the reader did not measure itself: the capture is read once by the
 * real OMR engine (the same `readPage` the scan queue uses) and this module only names the outcome
 * — a status, the reasons in Thai, and whether the picture may be sent on. No second set of
 * thresholds exists, so the gate can never disagree with the reader about what is readable.
 */
import { markOf, type PageRead, type Pt, type SheetRead } from '../engine'

export type CaptureStatus =
  /** the sheet(s) were read cleanly */
  | 'ready'
  /** readable, but some questions (or whose sheet it is) need the teacher's eyes afterwards */
  | 'review'
  /** the picture itself is the problem: take it again */
  | 'retake'
  /** no sheet was framed: drag the corners (or take it again) */
  | 'adjust'
  /** nothing safe can be read from this picture */
  | 'unreadable'

export const STATUS_LABEL: Record<CaptureStatus, string> = {
  ready: 'พร้อมตรวจ', review: 'อ่านได้ แต่มีส่วนที่ครูต้องตรวจทาน', retake: 'ควรถ่ายใหม่', adjust: 'ต้องปรับกรอบ', unreadable: 'อ่านไม่ได้อย่างปลอดภัย',
}

const MARK: Record<string, number> = { blank: 0, multiple: -1, unclear: -2 }

export interface SheetSummary {
  corners: Pt[]
  code: string | null
  problem: SheetRead['problem']
  pxPerMm: number
  warnings: string[]
  geometry: { verdict: 'ok' | 'review' | 'retake'; maxMm: number | null; /** set when the measuring circles followed bowed paper: how far, mm */ movedMm?: number } | null
  questions: number
  reviewQuestions: number
  /** per question, the same encoding the scan stores: 1…5 choice, 0 blank, −1 multiple, −2 unclear */
  answers: number[]
}
export interface GateLine { key: string; label: string; /** true pass, false fail, null = shown for information (no calibrated limit) */ ok: boolean | null; detail: string }
export interface CaptureCheck {
  status: CaptureStatus
  reasons: string[]
  /** may this picture be sent to the reader? (false: retake or adjust first) */
  canConfirm: boolean
  sheets: SheetSummary[]
  gate: GateLine[]
  /** the same picture read a second time after its lighting was evened out (see crossCheck) */
  cross?: CrossRead
}
/**
 * Two readings of the SAME picture: as it is, and after its lighting was evened out (colour kept).
 * Neither is preferred: a question both decided differently goes to the teacher. `onlyLit` and
 * `onlyRaw` count questions only one of the two could decide — kept as evidence, not acted on.
 */
export interface CrossRead { differs: { code: string; questions: number[] }[]; onlyLit: number; onlyRaw: number; compared: number }

export function summarise(sheet: SheetRead): SheetSummary {
  const answers = sheet.questions.map((q) => { const m = markOf(q); return typeof m === 'number' ? m : MARK[m] })
  return {
    corners: sheet.corners, code: sheet.code, problem: sheet.problem, pxPerMm: sheet.quality.pxPerMm, warnings: sheet.quality.warnings,
    geometry: sheet.geometry ? { verdict: sheet.geometry.verdict, maxMm: sheet.geometry.maxMm, ...(sheet.geometry.correction ? { movedMm: sheet.geometry.correction.maxShiftMm } : {}) } : null,
    questions: sheet.questions.length, reviewQuestions: sheet.questions.filter((q) => q.level === 'review').length, answers,
  }
}

const NO_SHEET: Record<string, string> = {
  no_marks: 'ไม่พบสี่เหลี่ยมดำที่มุมกระดาษ ให้เห็นกระดาษทั้งแผ่นและวางบนพื้นหลังที่ตัดกับสีกระดาษ',
  no_quad: 'พบมุมกระดาษไม่ครบสี่มุม หรือกระดาษบิดเบี้ยวมาก',
  verify: 'พบกรอบคล้ายกระดาษคำตอบ แต่ตรวจกับแม่แบบแล้วไม่ตรง',
}
const WARNING: Record<string, string> = {
  dark: 'ภาพมืดหรือจาง ควรเพิ่มแสง', bright: 'แสงจ้าหรือมีแสงสะท้อนบนกระดาษ', blurred: 'ภาพไม่ชัด กล้องน่าจะสั่นหรือยังไม่โฟกัส',
}
const fixed1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1)

export function captureCheck(read: PageRead): CaptureCheck {
  const sheets = read.sheets.map(summarise)
  const gate: GateLine[] = []
  const reasons: string[] = []

  if (sheets.length === 0) {
    const dark = read.quality.warnings.includes('dark')
    if (dark) reasons.push(WARNING.dark)
    reasons.push(NO_SHEET[read.noSheet ?? 'no_marks'])
    gate.push({ key: 'paper', label: 'ขอบกระดาษและสี่เหลี่ยมมุม', ok: false, detail: `พบสี่เหลี่ยมมุม ${read.marksFound} จุด` })
    // marks were seen but no sheet came out of them: framing by hand can still help; with no marks at all it cannot
    const status: CaptureStatus = dark ? 'retake' : read.noSheet === 'no_marks' && read.marksFound < 2 ? 'unreadable' : 'adjust'
    return { status, reasons, canConfirm: false, sheets, gate }
  }

  const any = (test: (s: SheetSummary) => boolean) => sheets.some(test)
  const minPx = Math.min(...sheets.map((s) => s.pxPerMm))
  gate.push({ key: 'paper', label: 'ขอบกระดาษและสี่เหลี่ยมมุม', ok: true, detail: sheets.length > 1 ? `พบ ${sheets.length} ชุดในภาพ` : 'พบครบสี่มุม' })
  gate.push({ key: 'resolution', label: 'ความละเอียด', ok: !any((s) => s.problem === 'low_resolution'), detail: `${fixed1(minPx)} จุดต่อ มม.` })
  gate.push({ key: 'sharp', label: 'ความคมชัด', ok: !any((s) => s.warnings.includes('blurred')), detail: any((s) => s.warnings.includes('blurred')) ? 'ไม่ชัด' : 'ชัด' })
  const lightBad = any((s) => s.warnings.includes('dark')) ? 'มืด' : any((s) => s.warnings.includes('bright')) ? 'แสงจ้า/สะท้อน' : null
  gate.push({ key: 'light', label: 'แสง', ok: lightBad === null, detail: lightBad ?? 'เหมาะสม' })
  const qrBad = sheets.filter((s) => s.problem === 'no_qr' || s.problem === 'bad_qr' || s.problem === 'unknown_sheet').length
  gate.push({ key: 'qr', label: 'QR', ok: qrBad === 0, detail: qrBad === 0 ? 'อ่านได้' : `อ่านไม่ได้หรือไม่ใช่ของรายการสอบนี้ ${qrBad} ชุด` })
  const geo = sheets.map((s) => s.geometry).filter((g): g is NonNullable<SheetSummary['geometry']> => g !== null)
  const worst = geo.reduce<number | null>((m, g) => (g.maxMm === null ? m : m === null ? g.maxMm : Math.max(m, g.maxMm)), null)
  const geoBad = geo.some((g) => g.verdict === 'retake'); const geoSome = geo.some((g) => g.verdict === 'review')
  gate.push({ key: 'bubbles', label: 'ตำแหน่งวงคำตอบเทียบแม่แบบ', ok: geo.length === 0 ? null : !geoBad && !geoSome, detail: geo.length === 0 ? 'ยังไม่ได้ตรวจ (ไม่รู้แม่แบบ)' : worst === null ? 'หาเส้นขอบวงไม่พบ' : `คลาดสูงสุด ${worst.toFixed(2)} มม.${geo.some((g) => g.movedMm !== undefined) ? ` (กระดาษไม่เรียบ ย้ายวงวัดตามวงที่พิมพ์ ${Math.max(...geo.map((g) => g.movedMm ?? 0)).toFixed(1)} มม.)` : ''}` })

  // ── the picture is the problem ────────────────────────────────────────────
  if (geoBad) reasons.push('วงคำตอบในภาพไม่ตรงตำแหน่งแม่แบบ กระดาษอาจโค้งหรืองอ วางกระดาษให้เรียบแล้วถ่ายใหม่')
  if (any((s) => s.problem === 'frame') && !geoBad) reasons.push('กรอบกระดาษในภาพตรวจกับแม่แบบไม่ผ่าน')
  if (any((s) => s.problem === 'low_resolution')) reasons.push('กระดาษเล็กเกินไปในภาพ ขยับกล้องเข้าใกล้อีก')
  if (reasons.length > 0) return { status: 'retake', reasons, canConfirm: false, sheets, gate }

  // ── readable, with something for the teacher ──────────────────────────────
  for (const token of ['blurred', 'dark', 'bright']) if (any((s) => s.warnings.includes(token))) reasons.push(WARNING[token])
  const softRetake = reasons.length > 0
  if (any((s) => s.problem === 'no_qr' || s.problem === 'bad_qr')) reasons.push('อ่าน QR ไม่ได้ ถ้าส่งต่อ ครูต้องระบุเจ้าของกระดาษเองในหน้าตรวจทาน')
  if (any((s) => s.problem === 'unknown_sheet')) reasons.push('QR ของกระดาษนี้ไม่ใช่ของรายการสอบที่เลือก')
  if (any((s) => s.problem === 'page')) reasons.push('หน้ากระดาษไม่ตรงกับแม่แบบ')
  const review = sheets.reduce((n, s) => n + s.reviewQuestions, 0)
  if (review > 0) reasons.push(`มี ${review} ข้อที่เครื่องไม่มั่นใจ จะส่งให้ครูตรวจทาน ไม่ตัดสินเอง`)
  if (softRetake) return { status: 'retake', reasons, canConfirm: true, sheets, gate }
  if (reasons.length > 0) return { status: 'review', reasons, canConfirm: true, sheets, gate }
  return { status: 'ready', reasons: [sheets.length > 1 ? `อ่านได้ครบ ${sheets.length} ชุด` : 'อ่านได้ครบทุกข้อ'], canConfirm: true, sheets, gate }
}

/**
 * The same paper read twice — once as captured, once after the teacher adjusted the frame. Where
 * BOTH readings decided a question and decided it differently, neither is trusted: the questions
 * are returned so the sheet goes to manual review.
 */
export function disagreements(asCaptured: SheetSummary[], adjusted: SheetSummary[]): { code: string; questions: number[] }[] {
  const out: { code: string; questions: number[] }[] = []
  for (const b of adjusted) {
    if (!b.code) continue
    const a = asCaptured.find((s) => s.code === b.code)
    if (!a) continue
    const questions: number[] = []
    for (let i = 0; i < Math.min(a.answers.length, b.answers.length); i++) {
      if (a.answers[i] >= 0 && b.answers[i] >= 0 && a.answers[i] !== b.answers[i]) questions.push(i + 1)
    }
    if (questions.length > 0) out.push({ code: b.code, questions })
  }
  return out
}

/** joins two lists of disagreeing questions, per sheet */
export function mergeDiffers(a: { code: string; questions: number[] }[], b: { code: string; questions: number[] }[]): { code: string; questions: number[] }[] {
  const by = new Map<string, Set<number>>()
  for (const d of [...a, ...b]) { const set = by.get(d.code) ?? new Set<number>(); d.questions.forEach((q) => set.add(q)); by.set(d.code, set) }
  return [...by.entries()].map(([code, set]) => ({ code, questions: [...set].sort((x, y) => x - y) }))
}

/** compares the reading of a picture with the reading of its evenly lit version, and adds the outcome to the check */
export function crossCheck(check: CaptureCheck, lit: SheetSummary[]): CaptureCheck {
  let onlyLit = 0; let onlyRaw = 0; let compared = 0
  for (const a of check.sheets) {
    const b = a.code ? lit.find((s) => s.code === a.code) : undefined
    if (!b) continue
    for (let i = 0; i < Math.min(a.answers.length, b.answers.length); i++) {
      compared++
      if (a.answers[i] < 0 && b.answers[i] >= 0) onlyLit++
      if (a.answers[i] >= 0 && b.answers[i] < 0) onlyRaw++
    }
  }
  const differs = disagreements(check.sheets, lit)
  const cross: CrossRead = { differs, onlyLit, onlyRaw, compared }
  if (differs.length === 0 || !check.canConfirm) return { ...check, cross }
  const n = differs.reduce((t, d) => t + d.questions.length, 0)
  const reason = `ภาพเดิมกับภาพที่ปรับแสงแล้วอ่านคำตอบไม่ตรงกัน ${n} ข้อ ข้อเหล่านั้นจะส่งให้ครูตรวจทาน เครื่องไม่เลือกเอง`
  return { ...check, cross, status: check.status === 'ready' ? 'review' : check.status, reasons: check.status === 'ready' ? [reason] : [...check.reasons, reason] }
}

/** where the corner editor starts: the page corners estimated from the sheet's corner marks (one sheet only), as shares 0–1 */
export function startCorners(sheets: SheetSummary[], width: number, height: number): Pt[] | null {
  if (sheets.length !== 1 || sheets[0].corners.length !== 4) return null
  const c = sheets[0].corners
  const cx = c.reduce((s, p) => s + p.x, 0) / 4; const cy = c.reduce((s, p) => s + p.y, 0) / 4
  // the marks sit a little inside the page edge: push each corner outward by about that margin
  const clamp = (v: number) => Math.max(0, Math.min(1, v))
  return c.map((p) => ({ x: clamp((cx + (p.x - cx) * 1.1) / width), y: clamp((cy + (p.y - cy) * 1.14) / height) }))
}

/** what is kept with a reading about how its picture was captured (no pixels, no names) */
export interface CaptureNote {
  via: 'camera' | 'gallery'
  auto: boolean
  /** quarter turns the teacher applied */
  rotated: number
  /** the teacher framed the page by hand */
  framed: boolean
  gate: CaptureStatus
  /** sheets whose readings disagreed (as captured / after adjusting, or as it is / evenly lit) */
  differs: { code: string; questions: number[] }[]
  /** evidence from the evenly-lit reading: questions only one of the two readings could decide */
  lit?: { onlyLit: number; onlyRaw: number; compared: number }
}

/**
 * Guard against sending the same picture twice: the same gallery file chosen again, or a second
 * tap on the confirm button. A different photograph of the same paper is NOT caught here — that
 * is the server's duplicate detection, which keeps both readings and flags the later one.
 */
export class SentLedger {
  private seen = new Set<string>()
  static keyOfFile(f: { name: string; size: number; lastModified: number }) { return `file:${f.name}:${f.size}:${f.lastModified}` }
  has(key: string) { return this.seen.has(key) }
  /** true the first time a key is marked, false when it was already sent */
  mark(key: string) { if (this.seen.has(key)) return false; this.seen.add(key); return true }
}
