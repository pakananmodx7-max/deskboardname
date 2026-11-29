import type { JsonObject } from '../core/index.ts'
import { Blanks, body, cell, center, createReader, gap, image, list, p, pageOf, richParagraphs, row, str, t, table, type LayoutContext } from './helpers.ts'
import type { Block, LayoutDocument, ParagraphBlock } from './model.ts'

/**
 * หนังสือราชการ (หนังสือภายนอก) — ครุฑ 3 ซม. กึ่งกลาง · "ที่" ชิดซ้าย และ
 * ที่อยู่ส่วนราชการชิดขวาในระดับเท้าครุฑ · วันที่ · เรื่อง · เรียน · อ้างถึง ·
 * สิ่งที่ส่งมาด้วย · เนื้อความ · คำลงท้าย · ลงชื่อ · ส่วนราชการเจ้าของเรื่อง
 */

const RIGHT_BLOCK = 8 // the date, the closing and the signature start at the page's centre line

export function layoutOfficialLetter(ctx: LayoutContext): LayoutDocument {
  const blanks = new Blanks()
  const r = createReader(ctx, blanks)
  const blocks: Block[] = []

  const address = [ctx.school.name, ctx.school.address].map((s) => s?.trim()).filter(Boolean) as string[]
  if (address.length === 0) blanks.note('ชื่อและที่อยู่ส่วนราชการ (School Profile)')
  const addressBlocks: ParagraphBlock[] = address.length ? address.flatMap((line) => line.split(/\n+/)).map((line) => p(line)) : [p([gap(36)]), p([gap(36)])]

  blocks.push(table([6.25, 3.5, 6.25], [row([
    cell(p([t('ที่ '), r.run('letterNumber', 'เลขที่หนังสือ', { gap: 24 })]), { vAlign: 'bottom' }),
    cell(image('garuda', 3, 'center')),
    cell(addressBlocks, { vAlign: 'bottom' }),
  ])], 'none'))

  const gapPt = ctx.style.sectionGapPt
  const date = r.text('date')
  if (!date) blanks.note('วันที่')
  blocks.push(p(date ? date : [gap(10), t(' '), gap(18), t(' '), gap(10)], { leftCm: RIGHT_BLOCK, beforePt: gapPt, afterPt: gapPt }))

  // label, a tab stop, then the text hanging under itself — no spaces are used to line things up
  const labelled = (label: string, tabCm: number, content: ParagraphBlock['runs'], beforePt = gapPt) => p([t(`${label}\t`), ...content], { leftCm: tabCm, hangingCm: tabCm, tabsCm: [tabCm], beforePt })
  blocks.push(labelled('เรื่อง', 1.5, [r.run('subject', 'เรื่อง', { gap: 80 })], 0))
  blocks.push(labelled('เรียน', 1.5, [r.run('to', 'เรียน', { gap: 60 })]))

  const references = list(r.raw('references')).map((x) => str(x.text)).filter(Boolean)
  references.forEach((x, i) => blocks.push(labelled(i === 0 ? 'อ้างถึง' : '', 1.7, [t(references.length > 1 ? `${r.digits(String(i + 1))}. ${x}` : x)], i === 0 ? gapPt : 0)))
  const enclosures = list(r.raw('enclosures')).map((x) => str(x.text)).filter(Boolean)
  enclosures.forEach((x, i) => blocks.push(labelled(i === 0 ? 'สิ่งที่ส่งมาด้วย' : '', 3, [t(enclosures.length > 1 ? `${r.digits(String(i + 1))}. ${x}` : x)], i === 0 ? gapPt : 0)))

  const text = r.text('body')
  if (text) {
    const paragraphs = richParagraphs(text, { role: 'body', bullet: (n) => `${r.digits(String(n))}.`, field: r.editable('body') })
    if (paragraphs[0]) paragraphs[0] = { ...paragraphs[0], beforePt: gapPt }
    blocks.push(...paragraphs)
  } else {
    blanks.note('เนื้อความ')
    blocks.push(body([gap(112)], { beforePt: gapPt }), p([gap(145)]), p([gap(145)]))
  }
  blocks.push(...richParagraphs(r.text('purpose') || 'จึงเรียนมาเพื่อโปรดพิจารณา', { role: 'body', beforePt: gapPt, field: r.text('purpose') ? r.editable('purpose') : undefined }))

  blocks.push(center(r.text('complimentary') ? r.field('complimentary') : 'ขอแสดงความนับถือ', { leftCm: RIGHT_BLOCK, beforePt: gapPt * 2 }))
  const signer = (r.raw('signer') ?? {}) as JsonObject
  const name = str(signer.name)
  const position = str(signer.position)
  if (!name) blanks.note('ผู้ลงนาม')
  blocks.push(center(name ? `(${name})` : [t('('), gap(36), t(')')], { leftCm: RIGHT_BLOCK, beforePt: ctx.style.signatureGapPt, keepNext: true }))
  blocks.push(center(position ? position : [gap(40)], { leftCm: RIGHT_BLOCK, afterPt: 18 }))

  const contact = (r.raw('contact') ?? {}) as JsonObject
  const unit = str(contact.unit) || ctx.school.name || ''
  const phone = str(contact.phone) || ctx.school.phone || ''
  const email = str(contact.email) || ctx.school.email || ''
  blocks.push(p(unit ? unit : [gap(40)]))
  blocks.push(p(phone ? `โทร. ${r.digits(phone)}` : [t('โทร. '), gap(28)]))
  if (email) blocks.push(p(`ไปรษณีย์อิเล็กทรอนิกส์ ${email}`))
  if (!phone) blanks.note('โทรศัพท์ของส่วนราชการ')

  const subject = r.text('subject')
  return {
    layout: 'official-letter',
    title: subject ? `หนังสือราชการ เรื่อง ${subject}` : 'หนังสือราชการ',
    ...pageOf(ctx),
    blocks,
    blanks: blanks.labels,
  }
}
