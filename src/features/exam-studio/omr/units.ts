/**
 * Units of the answer sheet. Everything is laid out in millimetres with the origin at the TOP-LEFT
 * of one answer sheet; a PDF works in points (1/72 inch) with the origin at the BOTTOM-left of the
 * page. These are the only conversions — no CSS scaling, no "fit to page".
 */
export const MM_PER_INCH = 25.4
export const PT_PER_INCH = 72
export const PT_PER_MM = PT_PER_INCH / MM_PER_INCH

export const mmToPt = (mm: number) => mm * PT_PER_MM
export const ptToMm = (pt: number) => pt / PT_PER_MM
/** millimetres to pixels of a raster made at `dpi` */
export const mmToPx = (mm: number, dpi: number) => (mm * dpi) / MM_PER_INCH
export const pxToMm = (px: number, dpi: number) => (px * MM_PER_INCH) / dpi

/** one answer sheet: half of an A4 sheet, as wide as A4 and (to also fit a real A5) 148 mm high */
export const SHEET_W = 210
export const SHEET_H = 148

export type PaperKind = 'a4x2' | 'a5'

export interface Paper {
  kind: PaperKind
  label: string
  /** physical page, millimetres */
  width: number
  height: number
  /** where each answer sheet's top-left corner sits on the page, millimetres from the page's top-left */
  slots: { x: number; y: number }[]
  /** horizontal cut line (y in mm from the top) or null */
  cutY: number | null
}

/**
 * A4 portrait holds two sheets. Each half is 148.5 mm; the 148 mm sheet is centred in its half, so
 * the same sheet geometry is used on A4 halves and on real A5 paper.
 */
export const PAPERS: Record<PaperKind, Paper> = {
  a4x2: { kind: 'a4x2', label: 'A4 แนวตั้ง — สองชุดต่อแผ่น (ตัดครึ่ง)', width: 210, height: 297, slots: [{ x: 0, y: 0.25 }, { x: 0, y: 148.75 }], cutY: 148.5 },
  a5: { kind: 'a5', label: 'A5 แนวนอน — หนึ่งชุดต่อหน้า', width: 210, height: 148, slots: [{ x: 0, y: 0 }], cutY: null },
}

/** a point of a sheet (mm, top-left origin) → PDF page coordinates (pt, bottom-left origin) */
export function sheetToPagePt(paper: Paper, slot: number, x: number, y: number): { x: number; y: number } {
  const s = paper.slots[slot]
  return { x: mmToPt(s.x + x), y: mmToPt(paper.height - (s.y + y)) }
}

export const round3 = (n: number) => Math.round(n * 1000) / 1000
