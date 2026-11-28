import type { Finding } from '../checks/types.ts'

/** one rendered text line (PDF points, origin top-left) — produced by a renderer, see rendering/contract.ts */
export interface PageLine { page: number; x: number; y: number; w: number; h: number; text: string }

export interface PageBox { width: number; height: number; marginLeft?: number; marginRight?: number }

/**
 * Measures text the way the renderer will draw it. Returns null when the
 * font is not available — the caller then reports "cannot measure" instead
 * of guessing with another font.
 */
export type FontMeasurer = (text: string, font: { family: string; bold: boolean; italic: boolean; sizePt: number }) => number | null

/** what the user may choose when something does not fit — the system never picks one by itself */
export type OverflowOption = 'shorten_text' | 'abbreviate_prefix' | 'widen_column_in_template' | 'allow_wrap' | 'allow_smaller_font' | 'move_to_next_page' | 'keep_together'

export interface LayoutFinding extends Finding {
  category: 'layout_fidelity'
  options: OverflowOption[]
  /** numbers behind the finding (pt) */
  measured?: { needed: number; available: number }
}

export const OPTION_LABELS: Record<OverflowOption, string> = {
  shorten_text: 'ย่อข้อความ',
  abbreviate_prefix: 'ย่อคำนำหน้า/ตำแหน่ง',
  widen_column_in_template: 'ขยายคอลัมน์ (ปรับ tab/ตารางของแม่แบบ — เป็นเวอร์ชันใหม่ของแม่แบบ)',
  allow_wrap: 'ยอมให้ขึ้นบรรทัดใหม่',
  allow_smaller_font: 'อนุญาตให้ลดขนาดตัวอักษรเฉพาะจุดนี้',
  move_to_next_page: 'ขึ้นหน้าใหม่ก่อนส่วนนี้',
  keep_together: 'ให้ส่วนนี้อยู่หน้าเดียวกัน',
}
