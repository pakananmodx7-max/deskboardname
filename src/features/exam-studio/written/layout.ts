import {
  numberQuestions, pageSize, type Align, type Block, type DocProblem, type FontFamily, type QuestionBlock, type TableBlock, type WrittenDoc,
} from './model'

/**
 * Lays a written-exam document out on real pages, in millimetres from the top-left corner of each
 * page. The result is a list of drawing primitives; the on-screen canvas and the PDF both draw
 * exactly these, so what the teacher sees is what is printed. Text is measured with the same font
 * files that are embedded in the PDF (through the `Measurer`).
 */
export type FontStyle = 'regular' | 'bold' | 'italic' | 'bolditalic'
export interface Measurer { /** width in mm */ width(text: string, family: FontFamily, style: FontStyle, sizePt: number): number }

export type StudentField = 'name' | 'room' | 'number' | 'studentCode' | 'sheetCode'
export type Prim =
  | { t: 'text'; x: number; y: number; text: string; family: FontFamily; style: FontStyle; size: number; color: string; align: Align; underline?: boolean; w: number }
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number; width: number; gray: number; dash?: [number, number] }
  | { t: 'rect'; x: number; y: number; w: number; h: number; width: number; gray: number }
  | { t: 'image'; x: number; y: number; w: number; h: number; path: string }
  | { t: 'field'; field: StudentField; x: number; y: number; size: number; maxW: number; family: FontFamily; style: FontStyle; align: Align }
  | { t: 'qr'; x: number; y: number; size: number }
  | { t: 'mark'; x: number; y: number; size: number }

export interface PlacedBlock { id: string; type: Block['type']; page: number; x: number; y: number; w: number; h: number; prims: Prim[]; /** a later piece of a block that continues on the next page */ continued?: boolean }
export interface PageLayout { index: number; w: number; h: number; content: { x: number; y: number; w: number; h: number }; furniture: Prim[]; blocks: PlacedBlock[] }
/** where a student writes the answer to a question, and where the teacher writes its mark */
export interface Region { qid: string; subId: string | null; role: 'answer' | 'score'; page: number; x: number; y: number; w: number; h: number }
export interface DocLayout { pages: PageLayout[]; regions: Region[]; problems: DocProblem[] }

export const PT_MM = 25.4 / 72
export const QR_SIZE = 16
export const QR_MODULES = 25
export const MARK_SIZE = 4
export const MARK_INSET = 5
export const MAX_PAGES = 40
const STRIP_H = 11
const r2 = (n: number) => Math.round(n * 100) / 100
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''))

function segments(text: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: 'word' }) => { segment(t: string): Iterable<{ segment: string }> } }).Segmenter
  if (Seg) return [...new Seg('th', { granularity: 'word' }).segment(text)].map((s) => s.segment)
  return text.split(/(\s+)/).filter(Boolean)
}
const isMark = (ch: string) => /[ัิ-ฺ็-๎]/.test(ch)

/** breaks text into lines no wider than maxW; Thai is broken between words, an over-long word between characters */
export function wrapLines(m: Measurer, text: string, family: FontFamily, style: FontStyle, size: number, maxW: number): string[] {
  const out: string[] = []
  for (const para of text.replace(/\r/g, '').split('\n')) {
    let line = ''
    const push = () => { out.push(line.trimEnd()); line = '' }
    for (const word of segments(para.replace(/[ \t]+/g, ' '))) {
      if (m.width((line + word).trimEnd(), family, style, size) <= maxW) { line += word; continue }
      if (line.trim()) push()
      let rest = word.trimStart()
      while (rest && m.width(rest, family, style, size) > maxW) {
        const chars = [...rest]
        let n = chars.length - 1
        while (n > 1 && (m.width(chars.slice(0, n).join(''), family, style, size) > maxW || isMark(chars[n]))) n--
        out.push(chars.slice(0, n).join(''))
        rest = chars.slice(n).join('')
      }
      line = rest
    }
    out.push(line.trimEnd())
  }
  return out
}

function cut(m: Measurer, text: string, family: FontFamily, style: FontStyle, size: number, maxW: number): string {
  if (m.width(text, family, style, size) <= maxW) return text
  let chars = [...text]
  while (chars.length > 1 && m.width(`${chars.join('')}…`, family, style, size) > maxW) chars = chars.slice(0, -1)
  return `${chars.join('')}…`
}

interface Built { h: number; prims: Prim[]; regions: Omit<Region, 'page'>[] }
const shift = (p: Prim, dy: number): Prim => (p.t === 'line' ? { ...p, y1: p.y1 + dy, y2: p.y2 + dy } : { ...p, y: p.y + dy })

export function layoutDoc(doc: WrittenDoc, m: Measurer): DocLayout {
  const size = pageSize(doc.page)
  const mg = doc.page.margin
  const content = { x: mg.left, y: mg.top, w: size.w - mg.left - mg.right, h: size.h - mg.top - mg.bottom }
  const base = doc.page.fontSize
  const fam = doc.page.font
  const problems: DocProblem[] = []
  const numbers = new Map(numberQuestions(doc).map((q) => [q.qid, q]))
  const zone = doc.page.qr ? QR_SIZE + 5 : doc.page.studentStrip ? STRIP_H + 2 : 0
  const top = content.y + zone
  const bottom = content.y + content.h
  if (content.w < 60 || bottom - top < 60) problems.push({ level: 'error', message: 'ระยะขอบกว้างเกินไป เหลือพื้นที่เนื้อหาไม่พอ' })

  const adv = (pt: number, lh: number) => pt * PT_MM * lh
  const firstBase = (pt: number, lh: number) => pt * PT_MM * (0.8 + (lh - 1) / 2)
  const text = (s: string, x: number, y: number, o: { size?: number; style?: FontStyle; family?: FontFamily; align?: Align; color?: string; underline?: boolean } = {}): Prim => {
    const sz = o.size ?? base
    const st = o.style ?? 'regular'
    const f = o.family ?? fam
    return { t: 'text', x: r2(x), y: r2(y), text: s, family: f, style: st, size: sz, color: o.color ?? '#000000', align: o.align ?? 'left', ...(o.underline ? { underline: true } : {}), w: r2(m.width(s, f, st, sz)) }
  }
  const rect = (x: number, y: number, w: number, h: number, width = 0.25, gray = 0): Prim => ({ t: 'rect', x: r2(x), y: r2(y), w: r2(w), h: r2(h), width, gray })
  const line = (x1: number, y1: number, x2: number, y2: number, width = 0.2, gray = 0.45, dash?: [number, number]): Prim => ({ t: 'line', x1: r2(x1), y1: r2(y1), x2: r2(x2), y2: r2(y2), width, gray, ...(dash ? { dash } : {}) })
  /** wrapped text; returns the height used */
  const para = (prims: Prim[], s: string, x: number, y: number, w: number, o: { size?: number; style?: FontStyle; family?: FontFamily; align?: Align; color?: string; underline?: boolean; lh?: number; paraGap?: number } = {}): number => {
    const sz = o.size ?? base
    const lh = o.lh ?? 1.45
    const lines = wrapLines(m, s, o.family ?? fam, o.style ?? 'regular', sz, w)
    let yy = y
    const src = s.replace(/\r/g, '').split('\n')
    let paraEnds = new Set<number>()
    if (o.paraGap && src.length > 1) {
      let n = 0
      paraEnds = new Set(src.slice(0, -1).map((p) => { n += wrapLines(m, p, o.family ?? fam, o.style ?? 'regular', sz, w).length; return n - 1 }))
    }
    lines.forEach((ln, i) => {
      const ax = o.align === 'center' ? x + w / 2 : o.align === 'right' ? x + w : x
      if (ln) prims.push(text(ln, ax, yy + firstBase(sz, lh), o))
      yy += adv(sz, lh)
      if (paraEnds.has(i)) yy += o.paraGap ?? 0
    })
    return yy - y
  }
  const answerArea = (prims: Prim[], q: QuestionBlock, x: number, y: number, w: number): number => {
    if (q.answer === 'none' || q.answerHeight <= 0) return 0
    if (q.answer === 'box') { prims.push(rect(x, y, w, q.answerHeight)); return q.answerHeight }
    const n = Math.max(1, Math.floor(q.answerHeight / q.lineGap))
    for (let i = 1; i <= n; i++) prims.push(line(x, y + i * q.lineGap, x + w, y + i * q.lineGap))
    return n * q.lineGap + 1
  }

  function build(b: Block, x: number, w: number): Built {
    const prims: Prim[] = []
    const regions: Omit<Region, 'page'>[] = []
    switch (b.type) {
      case 'text': {
        const sz = b.size > 0 ? b.size : base
        const style: FontStyle = b.bold && b.italic ? 'bolditalic' : b.bold ? 'bold' : b.italic ? 'italic' : 'regular'
        const pad = b.pad + (b.border ? 1.5 : 0)
        const h = para(prims, b.text, x + pad, pad, Math.max(10, w - pad * 2), { size: sz, style, family: b.font ?? fam, align: b.align, color: b.color, underline: b.underline, lh: b.lineHeight, paraGap: b.paraGap }) + pad * 2
        if (b.border) prims.push(rect(x, 0, w, h))
        return { h, prims, regions }
      }
      case 'heading': {
        const sz = base + (b.level === 1 ? 6 : b.level === 2 ? 3 : 1)
        return { h: para(prims, b.text, x, 0, w, { size: sz, style: 'bold', align: b.align, lh: 1.35 }), prims, regions }
      }
      case 'instructions': {
        const pad = 2.5
        let y = pad
        if (b.title.trim()) y += para(prims, b.title, x + pad, y, w - pad * 2, { style: 'bold', lh: 1.35 })
        y += para(prims, b.text, x + pad, y, w - pad * 2, { size: base - 1, lh: 1.4 })
        prims.push(rect(x, 0, w, y + pad))
        return { h: y + pad, prims, regions }
      }
      case 'question': {
        const q = numbers.get(b.qid)
        const label = `ข้อ ${q?.number ?? '?'}`
        const numW = m.width(`${label}.`, fam, 'bold', base) + 2.5
        const cellW = b.scoreCell ? 18 : 0
        const cellH = 8.5
        const scoreText = `(${b.score === null ? '…' : fmt(b.score)} คะแนน)`
        const scoreW = m.width(scoreText, fam, 'regular', base - 1) + 3
        const right = scoreW + (b.scoreCell ? cellW + 2 : 0)
        prims.push(text(label, x, firstBase(base, 1.45), { style: 'bold' }))
        let y = 0
        if (doc.kind === 'exam') y = para(prims, b.text, x + numW, 0, Math.max(20, w - numW - right), {})
        else y = adv(base, 1.45)
        prims.push(text(scoreText, x + w - (b.scoreCell ? cellW + 2 : 0), firstBase(base, 1.45), { size: base - 1, align: 'right' }))
        if (b.scoreCell) {
          prims.push(rect(x + w - cellW, 0, cellW, cellH, 0.3))
          if (b.score !== null) prims.push(text(`/${fmt(b.score)}`, x + w - 1.2, cellH - 2, { size: 9, align: 'right', color: '#555555' }))
          regions.push({ qid: b.qid, subId: null, role: 'score', x: r2(x + w - cellW), y: 0, w: cellW, h: cellH })
          y = Math.max(y, cellH + 1)
        }
        if (doc.kind === 'exam' && b.note.trim()) y += para(prims, b.note, x + numW, y, w - numW, { size: base - 1, style: 'italic', color: '#333333', lh: 1.4 })
        if (b.subs.length === 0) {
          y += 1.5
          const h = answerArea(prims, b, x, y, w)
          if (h > 0) regions.push({ qid: b.qid, subId: null, role: 'answer', x: r2(x), y: r2(y), w: r2(w), h: r2(h) })
          y += h
        } else {
          b.subs.forEach((s, i) => {
            y += 1.5
            const sl = `${q?.number ?? '?'}.${i + 1}`
            const slW = m.width(`${sl} `, fam, 'regular', base) + 2
            const st = s.score === null ? '' : `(${fmt(s.score)} คะแนน)`
            const stW = st ? m.width(st, fam, 'regular', base - 1) + 3 : 0
            prims.push(text(sl, x + numW, y + firstBase(base, 1.45)))
            if (st) prims.push(text(st, x + w, y + firstBase(base, 1.45), { size: base - 1, align: 'right' }))
            y += doc.kind === 'exam' ? Math.max(adv(base, 1.45), para(prims, s.text, x + numW + slW, y, Math.max(20, w - numW - slW - stW), {})) : adv(base, 1.45)
            const h = answerArea(prims, b, x + numW, y + 1, w - numW)
            if (h > 0) regions.push({ qid: b.qid, subId: s.id, role: 'answer', x: r2(x + numW), y: r2(y + 1), w: r2(w - numW), h: r2(h) })
            y += h + (h > 0 ? 1 : 0)
          })
        }
        return { h: y, prims, regions }
      }
      case 'lines': {
        for (let i = 1; i <= b.lines; i++) prims.push(line(x, i * b.lineGap, x + w, i * b.lineGap))
        return { h: b.lines * b.lineGap + 1, prims, regions }
      }
      case 'box': {
        let y = 0
        if (b.label.trim()) y += para(prims, b.label, x, 0, w, { size: base - 1, lh: 1.35 }) + 0.5
        prims.push(rect(x, y, w, b.h))
        return { h: y + b.h, prims, regions }
      }
      case 'table': return { ...table(b, x, w), regions }
      case 'image': case 'map': {
        // x and w are the picture itself (already fitted to the height and aligned by the caller)
        const ph = w / b.ratio
        if (b.path) prims.push({ t: 'image', x: r2(x), y: 0, w: r2(w), h: r2(ph), path: b.path })
        else {
          prims.push(rect(x, 0, w, ph, 0.2, 0.6))
          prims.push(text(b.type === 'map' ? 'ยังไม่ได้เลือกแผนที่' : 'ยังไม่ได้เลือกรูปภาพ', x + w / 2, ph / 2 + 1.5, { size: 10, align: 'center', color: '#777777' }))
          problems.push({ level: 'warning', message: `${b.type === 'map' ? 'แผนที่' : 'รูปภาพ'}ยังไม่ได้เลือกไฟล์ จะพิมพ์เป็นกรอบว่าง`, blockId: b.id })
        }
        let y = ph
        if (b.caption.trim()) y += 0.8 + para(prims, b.caption, content.x, y + 0.8, content.w, { size: base - 2, align: b.align, lh: 1.35 })
        return { h: y, prims, regions }
      }
      case 'drawing': {
        let y = 0
        if (b.label.trim()) y += para(prims, b.label, x, 0, w, { size: base - 2, color: '#444444', lh: 1.35 }) + 0.5
        if (b.grid) {
          for (let gx = 5; gx < w - 0.5; gx += 5) prims.push(line(x + gx, y, x + gx, y + b.h, 0.1, 0.78))
          for (let gy = 5; gy < b.h - 0.5; gy += 5) prims.push(line(x, y + gy, x + w, y + gy, 0.1, 0.78))
        }
        prims.push(rect(x, y, w, b.h))
        return { h: y + b.h, prims, regions }
      }
      case 'score': {
        const qs = [...numbers.values()]
        let y = 0
        if (b.label.trim()) y += para(prims, b.label, x, 0, w, { size: base - 2, style: 'bold', lh: 1.35 }) + 0.5
        const cells = [...qs.map((q) => ({ top: `ข้อ ${q.number}`, full: q.score })), { top: 'รวม', full: qs.reduce((n, q) => n + (q.score ?? 0), 0) }]
        const perRow = Math.max(2, Math.min(cells.length, Math.floor(w / 17)))
        const cw = Math.min(26, w / perRow)
        const rh = [6, 10, 5.5]
        for (let i = 0; i < cells.length; i += perRow) {
          const row = cells.slice(i, i + perRow)
          row.forEach((c, j) => {
            const cx = x + j * cw
            prims.push(rect(cx, y, cw, rh[0] + rh[1] + rh[2], 0.25))
            prims.push(line(cx, y + rh[0], cx + cw, y + rh[0], 0.2, 0))
            prims.push(line(cx, y + rh[0] + rh[1], cx + cw, y + rh[0] + rh[1], 0.2, 0))
            prims.push(text(c.top, cx + cw / 2, y + 4.3, { size: 10, style: 'bold', align: 'center' }))
            prims.push(text(`เต็ม ${c.full === null ? '…' : fmt(Math.round(c.full * 100) / 100)}`, cx + cw / 2, y + rh[0] + rh[1] + 4, { size: 8.5, align: 'center', color: '#444444' }))
          })
          y += rh[0] + rh[1] + rh[2] + 1.5
        }
        return { h: y - 1.5, prims, regions }
      }
      case 'signature': {
        const sw = Math.min(w, 75)
        const sx = b.align === 'left' ? x : b.align === 'right' ? x + w - sw : x + (w - sw) / 2
        const lw = m.width('ลงชื่อ ', fam, 'regular', base) + 1
        const rw = m.width(` ${b.label}`, fam, 'regular', base) + 1
        prims.push(text('ลงชื่อ', sx, 7), line(sx + lw, 7.6, sx + sw - rw, 7.6, 0.2, 0.3, [0.5, 1]), text(b.label, sx + sw, 7, { align: 'right' }))
        prims.push(text('(', sx + lw - 1.5, 15), line(sx + lw, 15.6, sx + sw - rw, 15.6, 0.2, 0.3, [0.5, 1]), text(')', sx + sw - rw + 0.5, 15))
        return { h: 18, prims, regions }
      }
      case 'divider': return { h: Math.max(1, b.thickness), prims: [line(x, 0.5, x + w, 0.5, b.thickness, 0.2, b.dashed ? [1.5, 1.5] : undefined)], regions }
      case 'break': return { h: 0, prims, regions }
    }
  }

  function table(b: TableBlock, x: number, w: number): { h: number; prims: Prim[] } {
    const prims: Prim[] = []
    const cw = w / b.cols
    const sz = base - 1
    let y = 0
    for (let r = 0; r < b.rows; r++) {
      const cellPrims: Prim[] = []
      let rh = b.rowHeight
      for (let c = 0; c < b.cols; c++) {
        const head = b.headerRow && r === 0
        const h = para(cellPrims, b.cells[r]?.[c] ?? '', x + c * cw + 1.5, y + 1, cw - 3, { size: sz, style: head ? 'bold' : 'regular', align: head ? 'center' : 'left', lh: 1.35 }) + 2
        if ((b.cells[r]?.[c] ?? '') !== '') rh = Math.max(rh, h)
      }
      prims.push(...cellPrims)
      if (r > 0) prims.push(line(x, y, x + w, y, 0.2, 0))
      y += rh
    }
    for (let c = 1; c < b.cols; c++) prims.push(line(x + c * cw, 0, x + c * cw, y, 0.2, 0))
    prims.push(rect(x, 0, w, y, 0.3))
    return { h: y, prims }
  }

  // ── flow the blocks down the pages ──
  const pages: PageLayout[] = []
  const regions: Region[] = []
  const newPage = () => { pages.push({ index: pages.length, w: size.w, h: size.h, content, furniture: [], blocks: [] }); return top }
  let y = newPage()
  const place = (b: Block, x: number, w: number, built: Built, continued = false) => {
    const page = pages[pages.length - 1]
    page.blocks.push({ id: b.id, type: b.type, page: page.index, x: r2(x), y: r2(y), w: r2(w), h: r2(Math.max(built.h, b.type === 'break' ? 3 : 0)), prims: built.prims.map((p) => shift(p, y)), ...(continued ? { continued } : {}) })
    for (const rg of built.regions) regions.push({ ...rg, y: r2(rg.y + y), page: page.index })
    y += built.h
  }
  for (const b of doc.blocks) {
    if (pages.length > MAX_PAGES) break
    let x = content.x + Math.min(b.x, Math.max(0, content.w - 20))
    let w = Math.max(10, Math.min(b.w > 0 ? b.w : content.w, content.x + content.w - x))
    if (b.type === 'image' || b.type === 'map') {
      w = Math.max(10, Math.min(b.w > 0 ? b.w : content.w, content.w, b.h * b.ratio))
      x = b.align === 'left' ? content.x + Math.min(b.x, content.w - w) : b.align === 'right' ? content.x + content.w - w : content.x + (content.w - w) / 2
    }
    if (b.type === 'break') {
      if (y + 3 > bottom) y = newPage()
      place(b, content.x, content.w, { h: 0, prims: [], regions: [] })
      y = newPage()
      continue
    }
    const atTop = y <= top + 0.01
    let gap = atTop ? 0 : b.gap
    if (b.type === 'lines') {
      // ruled lines may continue on the next page
      let left = b.lines
      let first = true
      while (left > 0) {
        const room = Math.floor((bottom - y - gap - 1) / b.lineGap)
        if (room < Math.min(left, 2)) { if (y <= top + 0.01) { problems.push({ level: 'error', message: 'ระยะห่างเส้นบรรทัดมากเกินกว่าหน้ากระดาษ', blockId: b.id }); break } y = newPage(); gap = 0; continue }
        const n = Math.min(left, room)
        y += gap
        place(b, x, w, build({ ...b, lines: n }, x, w), !first)
        left -= n
        first = false
        gap = 0
        if (left > 0) y = newPage()
      }
      continue
    }
    const built = build(b, x, w)
    if (!atTop && y + gap + built.h > bottom + 0.01) { y = newPage(); gap = 0 }
    if (built.h > bottom - top + 0.01) problems.push({ level: 'error', message: `${b.type === 'question' ? `ข้อ ${numbers.get((b as QuestionBlock).qid)?.number ?? ''}` : 'ส่วนประกอบ'}สูงเกินหนึ่งหน้ากระดาษ กรุณาลดความสูงหรือแบ่งเป็นหลายส่วน`, blockId: b.id })
    y += gap
    place(b, x, w, built)
  }
  if (pages.length > MAX_PAGES) { pages.length = MAX_PAGES; problems.push({ level: 'error', message: `เอกสารยาวเกิน ${MAX_PAGES} หน้า` }) }
  // a page break as the last block leaves an empty page — drop it
  while (pages.length > 1 && pages[pages.length - 1].blocks.length === 0) pages.pop()

  // ── what repeats on every page ──
  for (const page of pages) {
    const f = page.furniture
    const right = content.x + content.w
    const stripW = content.w - (doc.page.qr ? QR_SIZE + 4 : 0)
    if (doc.page.qr) {
      f.push({ t: 'qr', x: r2(right - QR_SIZE), y: content.y, size: QR_SIZE })
      f.push({ t: 'field', field: 'sheetCode', x: r2(right), y: r2(content.y + QR_SIZE + 2.4), size: 5.5, maxW: 60, family: fam, style: 'regular', align: 'right' })
      for (const [mx, my] of [[MARK_INSET, MARK_INSET], [size.w - MARK_INSET - MARK_SIZE, MARK_INSET], [MARK_INSET, size.h - MARK_INSET - MARK_SIZE], [size.w - MARK_INSET - MARK_SIZE, size.h - MARK_INSET - MARK_SIZE]]) f.push({ t: 'mark', x: mx, y: my, size: MARK_SIZE })
    }
    if (doc.page.studentStrip) {
      const sy = content.y + (doc.page.qr ? 2 : 0)
      f.push(rect(content.x, sy, stripW, STRIP_H, 0.3))
      const cols: [string, StudentField, number, number][] = [['ชื่อ-สกุล', 'name', 0, 0.5], ['ห้อง', 'room', 0.5, 0.22], ['เลขที่', 'number', 0.72, 0.11], ['รหัส', 'studentCode', 0.83, 0.17]]
      for (const [label, field, at, part] of cols) {
        const lx = content.x + 2 + stripW * at
        const lw = m.width(`${label} `, fam, 'regular', 9) + 0.8
        const end = content.x + stripW * (at + part) - 1.5
        f.push(text(label, lx, sy + 7, { size: 9, color: '#444444' }))
        f.push(line(lx + lw, sy + 7.8, end, sy + 7.8, 0.2, 0.4, [0.5, 1]))
        f.push({ t: 'field', field, x: r2(lx + lw + 0.5), y: r2(sy + 7), size: 11.5, maxW: r2(Math.max(4, end - lx - lw - 0.5)), family: fam, style: 'bold', align: 'left' })
      }
    }
    if (doc.page.header.trim()) f.push(text(cut(m, doc.page.header.trim(), fam, 'regular', 9, content.w), content.x, content.y - 2.5, { size: 9, color: '#555555' }))
    const fy = content.y + content.h + 5
    const pn = doc.page.pageNumbers ? `หน้า ${page.index + 1}/${pages.length}` : ''
    if (pn) f.push(text(pn, right, fy, { size: 9, align: 'right', color: '#555555' }))
    if (doc.page.footer.trim()) f.push(text(cut(m, doc.page.footer.trim(), fam, 'regular', 9, content.w - (pn ? 22 : 0)), content.x, fy, { size: 9, color: '#555555' }))
  }
  if (doc.page.qr && pages.length > 99) problems.push({ level: 'error', message: 'เอกสารที่มี QR รองรับได้ไม่เกิน 99 หน้า' })
  return { pages, regions, problems }
}

/** index in doc.blocks at which something dropped at (page, y) should be inserted */
export function insertIndexAt(doc: WrittenDoc, layout: DocLayout, page: number, y: number): number {
  const order = new Map(doc.blocks.map((b, i) => [b.id, i]))
  let index = 0
  for (const p of layout.pages) {
    if (p.index > page) break
    for (const b of p.blocks) {
      if (p.index < page || b.y + b.h / 2 < y) index = Math.max(index, (order.get(b.id) ?? 0) + 1)
    }
  }
  return index
}
