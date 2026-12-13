/**
 * Turns one probed preview frame (a full engine read of a downscaled frame, with its trace) into
 * what the scanner UI needs: a status, the sheet outlines to draw, and concrete Thai advice. It
 * never changes what was read — it only names what the engine saw, stage by stage, reusing the
 * engine's own calibrated warnings ('dark' | 'bright' | 'blurred') instead of inventing a second
 * set of thresholds.
 */
import type { PageRead, PageTrace, Pt } from '../engine'
import { insideQuad, type PaperFound } from './paper'

export type FrameStatus =
  /** no sheet in the frame yet */
  | 'searching'
  /** a sheet is outlined but the image is not good enough to capture */
  | 'adjust'
  /** sheet found, image good — hold still for the countdown */
  | 'ready'

/**
 * What the live view saw, as one specific code (each with its own Thai reason). The paper edge and
 * the four OMR marks are separate findings: "paper found, marks not yet" is never shown as "no paper".
 */
export type FrameCode =
  | 'A4_NOT_FOUND' | 'OMR_MARKS_NOT_FOUND' | 'OMR_MARKS_INCOMPLETE' | 'GEOMETRY_MISMATCH' | 'PAPER_CURVED'
  | 'BLURRY' | 'LOW_LIGHT' | 'GLARE' | 'QR_NOT_FOUND' | 'TOO_FAR' | 'OUT_OF_FRAME' | 'TILTED' | 'MANUAL_REVIEW' | 'READY_TO_SCAN'

export const FRAME_REASON: Record<FrameCode, string> = {
  A4_NOT_FOUND: 'ยังไม่พบขอบกระดาษ และยังไม่พบเครื่องหมาย OMR — วางกระดาษบนพื้นหลังที่สีต่างจากกระดาษ ให้เห็นทั้งแผ่น',
  OMR_MARKS_NOT_FOUND: 'พบกระดาษ แต่ยังไม่พบเครื่องหมาย OMR (สี่เหลี่ยมดำ 4 จุดรอบส่วนวงคำตอบ) — ขยับกล้องเข้าใกล้ส่วนที่มีวงคำตอบอีกนิด',
  OMR_MARKS_INCOMPLETE: 'พบสี่เหลี่ยมดำบางจุด แต่ยังไม่ครบ 4 จุดที่เข้าชุดกับกระดาษคำตอบ — ให้เห็นสี่เหลี่ยมดำทั้งสี่จุดรอบส่วนวงคำตอบ ไม่ถูกนิ้วหรือเงาบัง',
  GEOMETRY_MISMATCH: 'พบเครื่องหมายครบแล้ว แต่ตำแหน่งไม่ตรงกับแบบกระดาษ — ถือกล้องให้ขนานกับกระดาษแล้วลองใหม่',
  PAPER_CURVED: 'กระดาษไม่เรียบ (โค้งหรืองอ) วงคำตอบด้านในเลื่อนจากแบบ — วางกระดาษบนโต๊ะให้แบน',
  BLURRY: 'ภาพเบลอ — ถือกล้องให้นิ่ง หรือแตะหน้าจอให้กล้องโฟกัส',
  LOW_LIGHT: 'แสงไม่พอ — เพิ่มแสงหรือเปิดไฟ',
  GLARE: 'แสงสะท้อนบนกระดาษ — เอียงกระดาษหนีแสงหรือขยับเงาออก',
  QR_NOT_FOUND: 'พบเครื่องหมาย OMR แล้ว แต่ยังอ่าน QR ไม่ได้ — ขยับเข้าใกล้ให้ QR ชัด ไม่มีแสงสะท้อน',
  TOO_FAR: 'พบกระดาษคำตอบแล้ว แต่ไกลเกินไป รายละเอียดไม่พอให้อ่าน — ขยับกล้องเข้าใกล้ให้ส่วนวงคำตอบเต็มกรอบ',
  OUT_OF_FRAME: 'กระดาษไม่อยู่ในกรอบทั้งหมด — ถอยกล้องออกเล็กน้อยให้เห็นสี่เหลี่ยมดำทั้งสี่จุด',
  TILTED: 'ภาพเอียงมาก — ยกกล้องให้ตรงกับกระดาษ',
  MANUAL_REVIEW: 'QR นี้ไม่ใช่กระดาษของรายการสอบนี้ หรือข้อมูลไม่ตรง — ตรวจว่าเลือกรายการสอบถูกต้อง',
  READY_TO_SCAN: 'พร้อมถ่าย ถือนิ่ง ๆ',
}

export interface FrameVerdict {
  status: FrameStatus
  /** the one code that best names what was seen (the first tip is its reason) */
  code: FrameCode
  /** CYAN: the four OMR marks matched to the template, one outline per sheet read (source-frame pixels) */
  outlines: Pt[][]
  /** ORANGE: corners of the best group of four not yet confirmed as OMR marks (never shown as marks) */
  marks: Pt[]
  /** RED: groups of four that were checked against the template and refused */
  rejected: Pt[][]
  /** GREEN when valid: the paper edge, found separately from the marks; null = no paper edge found */
  paper: { corners: Pt[]; valid: boolean; touches: boolean } | null
  /** how many answer sheets the frame holds (an A4 two-up page reads as 2) */
  sheets: number
  /** the first advice is the one the UI shows big; the rest go in a list */
  tips: string[]
  /** the small indicators of the live view, from the same read */
  light: 'ok' | 'dark' | 'bright'
  /** null while no sheet is read (sharpness is judged on the sheet itself) */
  sharp: boolean | null
}

/** page brightness (0–1) below this: ask for light even before a sheet is found */
const DIM_BELOW = 0.3
/** a sheet more tilted than this reads worse — ask for a straighter hold before capturing */
const SKEW_DEG_MAX = 12
/** share of the frame's shorter side: an outline closer to the edge than this is probably cut off */
const EDGE_SHARE = 0.012

const MARK_STAGES = new Set(['orientation', 'marks', 'quiet'])
const QR_STAGES = new Set(['qr_region', 'qr', 'qr_payload'])

export function frameVerdict(read: PageRead, trace: PageTrace | null, frame?: { width: number; height: number }, paperFound?: PaperFound | null): FrameVerdict {
  const has = (token: string) => read.sheets.some((s) => s.quality.warnings.includes(token))
  const light: FrameVerdict['light'] = has('dark') || (read.sheets.length === 0 && read.quality.brightness < DIM_BELOW) ? 'dark' : has('bright') ? 'bright' : 'ok'
  const sharp = read.sheets.length === 0 ? null : !has('blurred')
  const outlines = read.sheets.map((s) => s.corners)
  // a paper edge that does not hold the marks read is something else (a screen, a book): not drawn
  const paper = paperFound && (outlines.length === 0 || outlines.every((o) => insideQuad(paperFound.corners, o)))
    ? { corners: paperFound.corners, valid: paperFound.valid, touches: paperFound.touches } : null
  const tried = trace ? trace.sheets.filter((s) => s.stage !== 'ok' && !s.code) : []
  const rejected = outlines.length === 0 ? tried.slice(0, 2).map((s) => s.corners) : []
  const marks = outlines.length === 0 && rejected.length === 0 && trace ? (trace.quads[0]?.pts ?? []) : []
  const base = { outlines, marks, rejected, paper, light, sharp }

  if (read.sheets.length === 0) {
    const stages = new Set(tried.map((s) => s.stage))
    const code: FrameCode = read.quality.brightness < DIM_BELOW ? 'LOW_LIGHT'
      : [...stages].some((s) => QR_STAGES.has(s)) ? 'QR_NOT_FOUND'
      : stages.has('resolution') ? 'TOO_FAR'
      : stages.has('geometry') ? 'PAPER_CURVED'
      : [...stages].some((s) => MARK_STAGES.has(s)) || (trace && trace.quads.length > 0) ? 'OMR_MARKS_INCOMPLETE'
      : paper ? (trace && trace.candidates.length >= 4 ? 'OMR_MARKS_INCOMPLETE' : 'OMR_MARKS_NOT_FOUND')
      : 'A4_NOT_FOUND'
    const tips = [FRAME_REASON[code]]
    if (code === 'LOW_LIGHT') tips.push(paper ? FRAME_REASON.OMR_MARKS_NOT_FOUND : FRAME_REASON.A4_NOT_FOUND)
    if (paper?.touches) tips.push('ขอบกระดาษชิดขอบภาพ อาจเห็นไม่ครบ')
    return { status: 'searching', code, sheets: 0, tips, ...base }
  }

  // a sheet (or two) was read on the preview frame — judge whether a capture now would be good,
  // from the engine's own per-sheet warnings
  const codes: FrameCode[] = []
  if (read.sheets.some((s) => s.problem === 'low_resolution')) codes.push('TOO_FAR')
  if (read.sheets.some((s) => s.geometry?.verdict === 'retake' && s.geometry.reason === 'offset')) codes.push('PAPER_CURVED')
  if (read.sheets.some((s) => s.problem === 'frame' || s.problem === 'page')) codes.push('GEOMETRY_MISMATCH')
  if (read.sheets.some((s) => s.problem === 'no_qr' || s.problem === 'bad_qr')) codes.push('QR_NOT_FOUND')
  if (read.sheets.some((s) => s.problem === 'unknown_sheet')) codes.push('MANUAL_REVIEW')
  if (has('dark')) codes.push('LOW_LIGHT')
  if (has('bright')) codes.push('GLARE')
  if (has('blurred')) codes.push('BLURRY')
  if (read.sheets.some((s) => Math.abs(s.quality.skewDeg) > SKEW_DEG_MAX)) codes.push('TILTED')
  if (frame) {
    const edge = Math.min(frame.width, frame.height) * EDGE_SHARE
    if (outlines.some((o) => o.some((p) => p.x < edge || p.y < edge || p.x > frame.width - edge || p.y > frame.height - edge))) codes.push('OUT_OF_FRAME')
  }
  if (codes.length > 0) return { status: 'adjust', code: codes[0], sheets: read.sheets.length, tips: codes.map((c) => FRAME_REASON[c]), ...base, marks: [] }
  return {
    status: 'ready', code: 'READY_TO_SCAN', sheets: read.sheets.length, ...base, marks: [],
    tips: [read.sheets.length > 1 ? `พบกระดาษคำตอบ ${read.sheets.length} ชุดในภาพ ถือนิ่ง ๆ` : 'พบเครื่องหมาย OMR ครบ 4 จุดแล้ว ถือนิ่ง ๆ'],
  }
}

// ── auto capture ─────────────────────────────────────────────────────────────
/**
 * The auto-capture rule, as a pure reducer over probe results: a frame may fire the shutter only
 * after the sheet has been READY on consecutive probes with the camera still, and then only after
 * a short visible countdown. A frame that goes bad resets the countdown — a half-good frame is
 * never captured automatically.
 */
export interface AutoState {
  /** consecutive ready-and-still probes so far */
  streak: number
  /** when the countdown ends and the shutter may fire (ms epoch); null = no countdown */
  readyAt: number | null
}
export const AUTO_START: AutoState = { streak: 0, readyAt: null }
/** ready probes needed before the countdown starts */
export const STREAK_NEEDED = 2
/** visible countdown before the shutter, ms — shown as 3 · 2 · 1 */
export const COUNTDOWN_MS = 1800
/** the number the countdown shows for the time left */
export const countdownNumber = (leftMs: number) => Math.max(1, Math.min(3, Math.ceil(leftMs / (COUNTDOWN_MS / 3))))

export function nextAuto(prev: AutoState, status: FrameStatus, still: boolean, now: number): { state: AutoState; fire: boolean; countdownLeft: number | null } {
  if (status !== 'ready' || !still) return { state: AUTO_START, fire: false, countdownLeft: null }
  const streak = prev.streak + 1
  if (streak < STREAK_NEEDED) return { state: { streak, readyAt: null }, fire: false, countdownLeft: null }
  const readyAt = prev.readyAt ?? now + COUNTDOWN_MS
  if (now >= readyAt) return { state: AUTO_START, fire: true, countdownLeft: 0 }
  return { state: { streak, readyAt }, fire: false, countdownLeft: readyAt - now }
}
