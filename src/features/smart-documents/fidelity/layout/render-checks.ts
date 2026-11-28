import type { LayoutFinding, PageBox, PageLine } from './types.ts'

/**
 * Layout checks AFTER rendering — on the text lines a renderer reports
 * (LibreOffice service, or the lab). Pure functions: they do not render and
 * they change nothing. Each finding lists what the user may decide.
 */

const SIGN_DATE = /^(สั่ง\s*ณ\s*วันที่|ประกาศ\s*ณ\s*วันที่|ลงชื่อ)/
const SIGN_NAME = /^\(\s*[^()]{4,80}\s*\)$/

/** the signing block must not be split over pages, and must not stand alone at the top of a page */
export function checkSignatureBlock(lines: PageLine[]): LayoutFinding[] {
  const out: LayoutFinding[] = []
  lines.forEach((line, i) => {
    if (!SIGN_NAME.test(line.text.trim())) return
    // the nearest signing phrase before the name, and the position line right after it
    const date = [...lines.slice(Math.max(0, i - 12), i)].reverse().find((l) => SIGN_DATE.test(l.text.trim()))
    const position = lines.slice(i + 1, i + 4).find((l) => l.page === line.page ? l.y > line.y : true)
    if (date && date.page !== line.page) {
      out.push({ rule: 'signature_split', severity: 'error', category: 'layout_fidelity', path: ['page', line.page], message: `ส่วนลงนามแยกหน้า: "${date.text.trim().slice(0, 30)}" อยู่หน้า ${date.page} แต่ชื่อผู้ลงนามอยู่หน้า ${line.page}`, options: ['keep_together', 'move_to_next_page'] })
    }
    if (position && position.page !== line.page) {
      out.push({ rule: 'signature_split', severity: 'error', category: 'layout_fidelity', path: ['page', line.page], message: `ส่วนลงนามแยกหน้า: ชื่อผู้ลงนามอยู่หน้า ${line.page} แต่ตำแหน่งอยู่หน้า ${position.page}`, options: ['keep_together', 'move_to_next_page'] })
    }
    const anchor = date && date.page === line.page ? date : line
    const before = lines.filter((l) => l.page === anchor.page && l.y < anchor.y - 1 && !/^[-~\s๐-๙0-9]+$/.test(l.text))
    if (anchor.page > 1 && before.length === 0) {
      out.push({ rule: 'signature_alone', severity: 'warning', category: 'layout_fidelity', path: ['page', anchor.page], message: `ส่วนลงนามขึ้นหน้าใหม่ (หน้า ${anchor.page}) โดยไม่มีเนื้อความนำหน้า — ตามระเบียบควรมีเนื้อความอย่างน้อย 2 บรรทัดในหน้าเดียวกับลายมือชื่อ`, options: ['keep_together', 'shorten_text'] })
    }
  })
  return out
}

/** text or a table that runs past the edge of the paper */
export function checkPageBounds(lines: PageLine[], pages: PageBox[]): LayoutFinding[] {
  const out: LayoutFinding[] = []
  const seen = new Set<number>()
  for (const line of lines) {
    const page = pages[line.page - 1] ?? pages[0]
    if (!page) continue
    const limit = page.width - (page.marginRight ?? 0) * 0.25
    if ((line.x + line.w > limit + 0.5 || line.x < -0.5) && !seen.has(line.page)) {
      seen.add(line.page)
      out.push({
        rule: 'content_outside_page', severity: 'error', category: 'layout_fidelity', path: ['page', line.page],
        message: `หน้า ${line.page}: มีเนื้อหาล้นขอบกระดาษ ("${line.text.trim().slice(0, 30)}" ถึง ${(line.x + line.w).toFixed(0)} pt จากความกว้าง ${page.width.toFixed(0)} pt) — มักเกิดจากตารางกว้างเกินหน้า`,
        options: ['widen_column_in_template', 'allow_smaller_font'],
        measured: { needed: +(line.x + line.w).toFixed(1), available: +page.width.toFixed(1) },
      })
    }
  }
  return out
}

/** rows of a tab-aligned list whose last column is not in the column the other rows use */
export function checkColumnAlignment(lines: PageLine[], options: { isLastColumn: (text: string) => boolean; isRowStart: (text: string) => boolean; expectedRows?: number }): LayoutFinding[] {
  const last = lines.filter((l) => options.isLastColumn(l.text.trim()))
  if (last.length === 0) return []
  const xs = new Map<number, number>()
  for (const l of last) xs.set(Math.round(l.x), (xs.get(Math.round(l.x)) ?? 0) + 1)
  const column = [...xs].sort((a, b) => b[1] - a[1])[0][0]
  const out: LayoutFinding[] = []
  let aligned = 0
  for (const l of last) {
    const sameRow = lines.some((o) => o.page === l.page && Math.abs(o.y - l.y) < 2 && o.x < l.x && options.isRowStart(o.text.trim()))
    if (Math.abs(l.x - column) <= 1.5 && sameRow) aligned++
    else {
      out.push({ rule: 'column_misaligned', severity: 'warning', category: 'layout_fidelity', path: ['page', l.page], message: `หน้า ${l.page}: "${l.text.trim().slice(0, 30)}" ${sameRow ? 'ไม่อยู่ในแนวคอลัมน์เดียวกับแถวอื่น' : 'ตกไปอยู่คนละบรรทัดกับชื่อ'}`, options: ['abbreviate_prefix', 'shorten_text', 'widen_column_in_template', 'allow_wrap'] })
    }
  }
  if (options.expectedRows !== undefined && aligned + out.length < options.expectedRows) {
    out.push({ rule: 'column_misaligned', severity: 'warning', category: 'layout_fidelity', path: [], message: `พบแถวที่จัดคอลัมน์ถูกต้อง ${aligned} จาก ${options.expectedRows} แถว — บางแถวถูกดันจนคอลัมน์สุดท้ายไปรวมกับข้อความอื่น`, options: ['abbreviate_prefix', 'shorten_text', 'widen_column_in_template'] })
  }
  return out
}

/** content grew or shrank by whole pages — never wrong by itself, always shown */
export function checkPageCount(before: number, after: number, expectedMax?: number): LayoutFinding[] {
  const out: LayoutFinding[] = []
  if (after !== before) out.push({ rule: 'page_count_changed', severity: 'info', category: 'layout_fidelity', path: [], message: `จำนวนหน้าเปลี่ยนจาก ${before} เป็น ${after} หน้า (เนื้อหา${after > before ? 'เพิ่ม' : 'ลด'})`, options: [] })
  if (expectedMax !== undefined && after > expectedMax) out.push({ rule: 'exceeds_page_limit', severity: 'warning', category: 'layout_fidelity', path: [], message: `เอกสารยาว ${after} หน้า เกินที่แม่แบบกำหนด (${expectedMax} หน้า)`, options: ['shorten_text', 'allow_smaller_font'] })
  return out
}

/** text drawn into a fixed PDF area that does not fit (from overlayPdf's report) — never shrunk without permission */
export function overlayOverflowFindings(overflow: { index: number; text: string; needed: number; available: number }[]): LayoutFinding[] {
  return overflow.map((o) => ({
    rule: 'pdf_area_overflow', severity: 'error' as const, category: 'layout_fidelity' as const, path: ['overlay', o.index],
    message: `ข้อความ "${o.text.slice(0, 30)}" กว้าง ${o.needed} pt เกินพื้นที่ที่กำหนด ${o.available} pt ใน PDF`,
    options: ['shorten_text', 'allow_smaller_font'] as LayoutFinding['options'],
    measured: { needed: o.needed, available: o.available },
  }))
}
