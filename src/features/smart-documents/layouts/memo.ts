import type { JsonObject } from '../core/index.ts'
import { b, Blanks, body, cell, center, createReader, DOTS, gap, image, list, p, pageOf, richParagraphs, row, str, t, table, type LayoutContext } from './helpers.ts'
import type { Block, LayoutDocument, ParagraphBlock, TableRow } from './model.ts'

/**
 * บันทึกข้อความ — ครุฑ 1.5 ซม. มุมซ้ายบน · "บันทึกข้อความ" ตัวหนากึ่งกลาง ·
 * ส่วนราชการ · ที่ / วันที่ · เรื่อง (เส้นคั่น) · เรียน · เนื้อความ ·
 * ลงชื่อผู้เสนอ · สายการลงนามเป็นกรอบต่อกัน (ตามบันทึกของโรงเรียน)
 */

const SIGN_LEFT = 6.5 // the signature block sits in the right part of the page

/** "ลงชื่อ……" is the line that is signed, so the room above it is a paragraph spacing, not empty lines */
const signature = (name: string, position: string, blanks: Blanks, label: string, gapPt: number): ParagraphBlock[] => {
  if (!name) blanks.note(label)
  return [
    center([t('ลงชื่อ'), t(DOTS(44))], { leftCm: SIGN_LEFT, beforePt: gapPt, keepNext: true }),
    center(name ? `(${name})` : [t('('), gap(36), t(')')], { leftCm: SIGN_LEFT, keepNext: true }),
    center(position ? (position.startsWith('ตำแหน่ง') || !/^ครู|^พนักงาน|^เจ้าหน้าที่/.test(position) ? position : `ตำแหน่ง ${position}`) : [t('ตำแหน่ง '), gap(30)], { leftCm: SIGN_LEFT }),
  ]
}

export function layoutMemo(ctx: LayoutContext): LayoutDocument {
  const blanks = new Blanks()
  const r = createReader(ctx, blanks)
  const blocks: Block[] = []
  const TEXT_WIDTH = 21 - ctx.style.marginsCm.left - ctx.style.marginsCm.right
  const signGap = ctx.style.signatureGapPt / 3

  blocks.push(table([2.5, TEXT_WIDTH - 5, 2.5], [row([cell(image('garuda', 1.5, 'left')), cell(center(b('บันทึกข้อความ', { sizePt: 29 })), { vAlign: 'center' }), cell('')])], 'none', { afterPt: 4 }))

  const department = r.text('department') || [ctx.school.name, ctx.school.address].filter(Boolean).join(' ')
  if (!department) blanks.note('ส่วนราชการ')
  blocks.push(p([b('ส่วนราชการ', { sizePt: 20 }), t(' '), department ? t(department) : gap(90)]))

  const half = TEXT_WIDTH / 2
  blocks.push(table([half, half], [row([
    cell(p([b('ที่', { sizePt: 20 }), t(' '), r.run('memoNumber', 'เลขที่บันทึก', { gap: 36 })])),
    cell(p([b('วันที่', { sizePt: 20 }), t(' '), r.run('date', 'วันที่', { gap: 40 })])),
  ])]))
  blocks.push(p([b('เรื่อง', { sizePt: 20 }), t(' '), r.run('subject', 'เรื่อง', { gap: 90 })], { ruleBelow: true, afterPt: 4 }))
  blocks.push(p([t('เรียน '), r.run('to', 'เรียน', { gap: 50 })]))

  const text = r.text('body')
  if (text) blocks.push(...richParagraphs(text, { role: 'body', bullet: (n) => `${r.digits(String(n))}.`, field: r.editable('body') }))
  else {
    blanks.note('เนื้อความ')
    blocks.push(body([gap(118)]), p([gap(150)]), p([gap(150)]))
  }

  // รายการแนบท้าย: สองคอลัมน์เหมือนบันทึกของโรงเรียน
  const items = list(r.raw('items')).map((i) => str(i.text)).filter(Boolean)
  if (items.length) {
    const rows: TableRow[] = []
    for (let i = 0; i < items.length; i += 2) {
      rows.push(row([cell(p(`${r.digits(String(i + 1))}. ${items[i]}`)), cell(p(items[i + 1] ? `${r.digits(String(i + 2))}. ${items[i + 1]}` : ''))]))
    }
    blocks.push(table([half, half], rows, 'none'))
  }

  blocks.push(body(r.text('closing') ? r.field('closing') : 'จึงเรียนมาเพื่อโปรดทราบ', { beforePt: ctx.style.sectionGapPt }))

  const author = (r.raw('author') ?? {}) as JsonObject
  blocks.push(...signature(str(author.name), str(author.position), blanks, 'ผู้เสนอ', signGap))

  // สายการลงนาม: กรอบละหนึ่งผู้ลงนาม ต่อกันลงมา
  const approvals = list(r.raw('approvals'))
  if (approvals.length) {
    const rows = approvals.map((a) => {
      const note = str(a.note)
      const inner: ParagraphBlock[] = [p(str(a.label) || [gap(40)])]
      // a line to write on only where an opinion is asked for ("ข้อเสนอแนะ…", "ความเห็น…"), as in the school's memos
      if (note) inner.push(...richParagraphs(note, { leftCm: 1 }))
      else if (/ข้อเสนอ|ความเห็น|พิจารณา|สั่งการ/.test(str(a.label))) inner.push(p(DOTS(120), { leftCm: 3 }))
      inner.push(...signature(str(a.name), str(a.position), blanks, 'ผู้ลงนามในสายการลงนาม', signGap / 2))
      return row([cell(inner)])
    })
    blocks.push(table([TEXT_WIDTH], rows, 'box'))
  }

  const subject = r.text('subject')
  return {
    layout: 'memo',
    title: subject ? `บันทึกข้อความ เรื่อง ${subject}` : 'บันทึกข้อความ',
    ...pageOf(ctx),
    blocks,
    blanks: blanks.labels,
  }
}
