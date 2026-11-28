import { describe, expect, it } from 'vitest'

import { checkAdaptationExport } from './adaptation-export.ts'
import { compareDocx } from './docx/compare.ts'
import { listDocxImages, removeDocxImages, replaceDocxImage } from './docx/images.ts'
import { inspectDocx } from './docx/inspect.ts'
import { applyImportOptions, detectFormatDeviations, paperName } from './docx/standardize.ts'
import { openPackage, readPart, sha256Hex } from './package.ts'
import { buildDocx, para, picture, PNG_SIGNATURE, run } from './testing/docx-fixtures.ts'

/**
 * School Adaptation on the FILE (not just the data) and Import Options.
 * Mock content: "another school's order" with its crest in the header, a
 * state emblem on top, and a signature picture above the signer's name.
 */

const OTHER = 'โรงเรียนสมมุติพิทยาคม'
const SIGNER = 'นายเดิม ผู้บริหารเก่า'
const foreignOrder = (o: { letter?: boolean } = {}) =>
  buildDocx(
    [
      para(picture('rId2'), { align: 'center' }),
      para(run(`คำสั่ง${OTHER}`), { align: 'center' }),
      para(run('ที่ ๑๒ / ๒๕๖๘'), { align: 'center' }),
      para(run(`ด้วย${OTHER} กำหนดจัดกิจกรรม จึงแต่งตั้งคณะกรรมการ ดังนี้`), { align: 'both' }),
      para(run('1.1 นายเดิม ครูเก่า\tครู\tกรรมการ'), { tabs: [3686, 6521] }),
      para(run('สั่ง ณ วันที่ ๑ สิงหาคม พ.ศ. ๒๕๖๘'), { indent: 2835 }),
      para(picture('rId9', 900000), { align: 'center' }),
      para(run(`(${SIGNER})`), { align: 'center' }),
      para(run(`ผู้อำนวยการ${OTHER}`), { align: 'center' }),
    ].join(''),
    { header: para([picture('rId1', 300000), run(` ${OTHER}`, { size: 24 })], { align: 'center' }), footer: para(run(`${OTHER} · งานธุรการ`, { size: 24 })), signature: true, headerLogo: true, ...o },
  )
const SOURCE = { schoolVariants: [OTHER], signerName: SIGNER, people: ['นายเดิม ครูเก่า'] }

describe('pictures in the file', () => {
  it('lists every picture with where it is and what it probably is', async () => {
    const images = await listDocxImages(await foreignOrder())
    expect(images.map((i) => `${i.id}:${i.role}`)).toEqual(['word/document.xml#0:emblem_or_logo', 'word/document.xml#1:signature_or_stamp', 'word/header1.xml#0:emblem_or_logo'])
    expect(images[1]).toMatchObject({ target: 'word/media/image2.png', widthEmu: 900000, inHeaderOrFooter: false })
    expect(images[1].context).toContain(SIGNER)
    expect(images[2].inHeaderOrFooter).toBe(true)
  })

  it('removing a signature takes it out of the FILE: no drawing, no relationship, no media bytes', async () => {
    const original = await foreignOrder()
    const signatureHash = await sha256Hex(PNG_SIGNATURE)
    // the header crest uses the same picture file: remove both uses so the bytes really leave the package
    const { bytes, removed, mediaDeleted } = await removeDocxImages(original, ['word/document.xml#1', 'word/header1.xml#0'])
    expect(removed).toHaveLength(2)
    expect(mediaDeleted).toEqual(['word/media/image2.png'])
    const pkg = await openPackage(bytes)
    expect(pkg.parts.has('word/media/image2.png')).toBe(false)
    expect(readPart(pkg, 'word/_rels/document.xml.rels')).not.toContain('image2.png')
    expect(readPart(pkg, 'word/_rels/header1.xml.rels')).not.toContain('image2.png')
    for (const [, data] of pkg.parts) expect(await sha256Hex(data)).not.toBe(signatureHash)
    expect((await listDocxImages(bytes)).map((i) => i.id)).toEqual(['word/document.xml#0'])
    // the text and its formatting are untouched; the state emblem stays
    const cmp = await compareDocx(original, bytes)
    expect(cmp.textChanged.filter((c) => c.before.trim() !== c.after.trim())).toEqual([])
    // only the two paragraphs that held the removed pictures differ (they lost a run); nothing else
    expect(cmp.formatChanged.map((c) => `${c.part}#${c.indexBefore}`).sort()).toEqual(['word/document.xml#6', 'word/header1.xml#0'])
    expect((await inspectDocx(bytes)).paragraphs.map((p) => p.text)).toContain(`(${SIGNER})`)
  })

  it('a picture still used elsewhere keeps its media file (only the chosen use disappears)', async () => {
    const { mediaDeleted, bytes } = await removeDocxImages(await foreignOrder(), ['word/document.xml#1'])
    expect(mediaDeleted).toEqual([])
    expect((await listDocxImages(bytes)).map((i) => i.id)).toEqual(['word/document.xml#0', 'word/header1.xml#0'])
  })

  it('replaces a crest in place, same size and position', async () => {
    const original = await foreignOrder()
    const mine = Uint8Array.from([...PNG_SIGNATURE, 0])
    const bytes = await replaceDocxImage(original, 'word/header1.xml#0', mine, 'png')
    const after = (await listDocxImages(bytes)).find((i) => i.id === 'word/header1.xml#0')!
    expect(after.sha256).toBe(await sha256Hex(mine))
    expect(after.widthEmu).toBe(300000)
    await expect(replaceDocxImage(original, 'word/header1.xml#0', mine, 'jpeg')).rejects.toThrow(/ชนิดเดียวกัน/)
  })
})

describe('export gate for School Adaptation — reads the output file', () => {
  it('blocks export while the source school is still in the file (body, header, footer, pictures)', async () => {
    const check = await checkAdaptationExport(await foreignOrder(), { ...SOURCE, imageHashes: [await sha256Hex(PNG_SIGNATURE)] })
    expect(check.exportable).toBe(false)
    const text = check.findings.map((f) => f.message).join('\n')
    expect(text).toMatch(/เนื้อความ: ยังมีชื่อโรงเรียนเดิม/)
    expect(text).toMatch(/หัวกระดาษ: ยังมีชื่อโรงเรียนเดิม/)
    expect(text).toMatch(/ท้ายกระดาษ: ยังมีชื่อโรงเรียนเดิม/)
    expect(text).toMatch(/ยังมีชื่อผู้ลงนามเดิม/)
    expect(text).toMatch(/ยังมีชื่อบุคลากรของโรงเรียนเดิม/)
    expect(check.findings.filter((f) => f.rule === 'foreign_image')).toHaveLength(2)
    expect(text).toMatch(/พบตรา\/โลโก้ที่ยังไม่ได้ยืนยัน/)
  })

  it('a decision cannot wave through a picture known to be the source school\'s', async () => {
    const check = await checkAdaptationExport(await foreignOrder(), { schoolVariants: [], imageHashes: [await sha256Hex(PNG_SIGNATURE)] }, { 'word/document.xml#1': 'keep_confirmed', 'word/header1.xml#0': 'keep_confirmed', 'word/document.xml#0': 'keep_confirmed' })
    expect(check.exportable).toBe(false)
  })

  it('without known hashes, a picture in the signing position still needs an explicit decision', async () => {
    const original = await foreignOrder()
    const none = await checkAdaptationExport(original, { schoolVariants: [] })
    expect(none.findings.map((f) => f.rule).sort()).toEqual(['foreign_signature', 'unconfirmed_logo', 'unconfirmed_logo'])
    const decided = await checkAdaptationExport(original, { schoolVariants: [] }, { 'word/document.xml#0': 'keep_confirmed', 'word/document.xml#1': 'keep_confirmed', 'word/header1.xml#0': 'replaced' })
    expect(decided.exportable).toBe(true)
  })

  it('passes once names are replaced and the foreign pictures are out of the file', async () => {
    const { fillDocx } = await import('./docx/fill.ts')
    const { instrumentDocx } = await import('./docx/instrument.ts')
    const original = await foreignOrder()
    const { bytes: instrumented } = await instrumentDocx(original, [
      { kind: 'field', name: 'sd_s1', paragraph: { index: 1 }, text: OTHER },
      { kind: 'field', name: 'sd_s2', paragraph: { index: 3 }, text: OTHER },
      { kind: 'field', name: 'sd_m', paragraph: { index: 4 }, text: 'นายเดิม ครูเก่า' },
      { kind: 'field', name: 'sd_sig', paragraph: { index: 7 }, text: SIGNER },
      { kind: 'field', name: 'sd_pos', paragraph: { index: 8 }, text: `ผู้อำนวยการ${OTHER}` },
      { kind: 'field', name: 'sd_h', part: 'word/header1.xml', paragraph: { index: 0 }, text: OTHER },
      { kind: 'field', name: 'sd_f', part: 'word/footer1.xml', paragraph: { index: 0 }, text: OTHER },
    ])
    const mine = 'โรงเรียนตัวอย่างวิทยา'
    const filled = await fillDocx(
      instrumented,
      { fields: ['sd_s1', 'sd_s2', 'sd_h', 'sd_f'].map((b) => ({ key: 'school', bookmark: b })).concat([{ key: 'member', bookmark: 'sd_m' }, { key: 'signer', bookmark: 'sd_sig' }, { key: 'pos', bookmark: 'sd_pos' }]), blocks: [] },
      { fields: { school: mine, member: '', signer: 'นายสมมติ ตัวอย่างดี', pos: `ผู้อำนวยการ${mine}` } },
    )
    const cleaned = await removeDocxImages(filled.bytes, ['word/document.xml#1', 'word/header1.xml#0'])
    const check = await checkAdaptationExport(cleaned.bytes, { ...SOURCE, imageHashes: [await sha256Hex(PNG_SIGNATURE)] }, { 'word/document.xml#0': 'keep_confirmed' })
    expect(check.findings).toEqual([])
    expect(check.exportable).toBe(true)
  })
})

describe('Import Options — never automatic', () => {
  const mixed = () =>
    buildDocx(
      [
        para(run('หัวข้อ', { bold: true, size: 40 }), { align: 'center' }),
        para(run('เนื้อความปกติ')),
        para('<w:r><w:rPr><w:rFonts w:ascii="Angsana New" w:hAnsi="Angsana New" w:cs="Angsana New"/><w:sz w:val="32"/></w:rPr><w:t>ข้อความที่คัดลอกมา</w:t></w:r>'),
        para('<w:r><w:rPr><w:rFonts w:ascii="Cordia New" w:hAnsi="Cordia New" w:cs="Cordia New"/><w:sz w:val="28"/></w:rPr><w:t>อีกฟอนต์</w:t></w:r>'),
      ].join(''),
      { letter: true },
    )

  it('reports what differs from the school standard (font, paper) without changing anything', async () => {
    const d = await detectFormatDeviations(await mixed())
    expect(d.nonStandardFonts).toEqual(['Angsana New', 'Cordia New'])
    expect(d.paper).toEqual(['Letter'])
    expect(d.nonStandardPaper).toBe(true)
    expect(d.bodySizePt).toBe(16)
    expect(d.matchesStandard).toBe(false)
    expect(d.notes.join(' ')).toMatch(/Angsana New, Cordia New/)
    expect(paperName(11906, 16838)).toBe('A4')
    expect(paperName(16838, 11906)).toBe('A4')
  })

  it('option 1 — keep the original: the bytes are returned untouched', async () => {
    const original = await mixed()
    const { bytes, report } = await applyImportOptions(original, {})
    expect(bytes).toBe(original)
    expect(report).toMatchObject({ fontRecordsChanged: 0, sectionsResized: 0 })
  })

  it('option 2 — school standard: fonts become TH SarabunPSK, paper becomes A4; sizes, bold and text stay', async () => {
    const original = await mixed()
    const { bytes, report } = await applyImportOptions(original, { font: true, paper: true })
    expect(report.fontsReplaced).toEqual(['Angsana New', 'Cordia New'])
    expect(report.sectionsResized).toBe(1)
    const d = await detectFormatDeviations(bytes)
    expect(d.matchesStandard).toBe(true)
    expect(d.sizes).toEqual((await detectFormatDeviations(original)).sizes)
    const info = await inspectDocx(bytes)
    expect(info.page).toMatchObject({ widthTwips: 11906, heightTwips: 16838 })
    expect(info.page?.margins).toEqual((await inspectDocx(original)).page?.margins)
    expect(info.paragraphs.map((p) => p.text)).toEqual((await inspectDocx(original)).paragraphs.map((p) => p.text))
  })

  it('option 3 — only parts: just the paper, or just one font', async () => {
    const original = await mixed()
    const paper = await applyImportOptions(original, { paper: true })
    expect((await detectFormatDeviations(paper.bytes)).nonStandardFonts).toEqual(['Angsana New', 'Cordia New'])
    expect((await detectFormatDeviations(paper.bytes)).paper).toEqual(['A4'])
    const oneFont = await applyImportOptions(original, { font: { only: ['Angsana New'] } })
    const d = await detectFormatDeviations(oneFont.bytes)
    expect(d.nonStandardFonts).toEqual(['Cordia New'])
    expect(d.paper).toEqual(['Letter'])
  })
})
