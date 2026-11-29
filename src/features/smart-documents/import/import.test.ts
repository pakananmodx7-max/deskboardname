import { describe, expect, it } from 'vitest'

import { createDocumentApi } from '../api/document-api.ts'
import { createDemoStore } from '../demo/demo-store.ts'
import { analyzeImport } from '../fidelity/analyze-import.ts'
import { buildCapabilityRegistry } from '../fidelity/capabilities.ts'
import { inspectDocx } from '../fidelity/docx/inspect.ts'
import { existingAnchorNames } from '../fidelity/docx/instrument.ts'
import { openPackage, readPart, sameBytes } from '../fidelity/package.ts'
import { buildDocx, buildOrderDocx, para, run } from '../fidelity/testing/docx-fixtures.ts'
import { parseXml } from '../fidelity/xml/lossless.ts'
import { buildDocumentDocx } from '../export/build-document.ts'
import { saveImportedTemplate } from './save-template.ts'

/**
 * Template Import, end to end over the demo store. Synthetic fixtures
 * only — nothing here is evidence that a real school file imports
 * faithfully (that needs the real file and a human review).
 */

const fileOf = (bytes: Uint8Array, name: string, mime: string) => {
  const copy = new Uint8Array(bytes.length)
  copy.set(bytes)
  return new File([copy], name, { type: mime })
}
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

describe('analyzeImport reports what the file is and what it can do', () => {
  it('reads a Word order: paragraphs, fonts, page size, profile, capabilities', async () => {
    const bytes = await buildOrderDocx()
    const analysis = await analyzeImport({ name: 'คำสั่งแต่งตั้ง.docx', bytes, mime: DOCX_MIME }, [
      { family: 'TH SarabunPSK', styles: ['regular', 'bold', 'italic', 'bold-italic'], version: '1.0', license: 'dip-sipa-free' },
    ])
    expect(analysis.format).toBe('docx')
    expect(analysis.profile.profile).toBe('appointment_order')
    expect(analysis.paragraphs.length).toBeGreaterThan(5)
    expect(analysis.pageSize).toBe('A4')
    expect(analysis.fonts).toContain('TH SarabunPSK')
    expect(analysis.fontPolicy.canRenderFaithfully).toBe(true)
    expect(analysis.limits.join(' ')).toContain('ไฟล์ Word รองรับได้ครบ')
    // an imported file starts unverified: a synthetic read is not evidence
    expect(analysis.capabilities.fidelity).toBe('unverified')
    expect(analysis.capabilities.entries.find((e) => e.key === 'export_docx')?.support).toBe('yes')
    // nothing is promised before the fields and blocks are marked
    expect(analysis.capabilities.entries.find((e) => e.key === 'edit_text')).toMatchObject({ support: 'no', status: 'not_applicable' })
    expect(analysis.capabilities.entries.find((e) => e.key === 'add_remove_items')?.support).toBe('no')
    // and no capability may read as verified from reading a file
    expect(analysis.capabilities.entries.every((e) => e.status !== 'verified')).toBe(true)
  })

  it('a missing font is reported with choices and never substituted silently', async () => {
    const bytes = await buildOrderDocx()
    const analysis = await analyzeImport({ name: 'คำสั่ง.docx', bytes, mime: DOCX_MIME }, [])
    const req = analysis.fontPolicy.requirements.find((r) => r.family === 'TH SarabunPSK')!
    expect(req.status).toBe('missing')
    expect(req.choices).toContain('keep_original_export_docx')
    expect(analysis.fontPolicy.canRenderFaithfully).toBe(false)
    expect(analysis.fontPolicy.canExportDocx).toBe(true)
  })

  it('refuses a file type the engine does not read', async () => {
    await expect(analyzeImport({ name: 'a.doc', bytes: new Uint8Array([1]), mime: 'application/msword' }, [])).rejects.toThrow(/รองรับเฉพาะ/)
  })
})

describe('saveImportedTemplate keeps the original and saves a DRAFT template', () => {
  it('registers the original plus an anchored copy, and writes the field mapping', async () => {
    const api = createDocumentApi(createDemoStore())
    const bytes = await buildOrderDocx()
    const file = fileOf(bytes, 'คำสั่งแต่งตั้ง.docx', DOCX_MIME)
    const analysis = await analyzeImport({ name: file.name, bytes, mime: DOCX_MIME }, [])
    const year = analysis.paragraphs.find((p) => p.text.includes('๒๕๖๘'))!

    const saved = await saveImportedTemplate(api, {
      file, bytes, analysis,
      name: 'คำสั่งแต่งตั้งคณะกรรมการ (นำเข้า)',
      categoryKey: 'official_order',
      mode: 'preserve',
      marks: [{ name: 'sd_year', label: 'ปีการศึกษา', paragraph: year.index, text: '๒๕๖๘' }],
      options: {},
    })
    expect(saved.anchors).toBe(1)

    const versions = await api.listTemplateVersions(saved.templateId)
    expect(versions).toHaveLength(1)
    const version = versions[0]
    // a draft cannot create documents until a person verifies it
    expect(version.status).toBe('draft')
    expect(version.verifiedAt).toBeNull()
    expect(await api.latestVerifiedVersion(saved.templateId)).toBeNull()
    expect(version.renderStrategy).toBe('docx-patch')
    expect(Object.keys(version.fieldSchema.properties ?? {})).toEqual(['sd_year'])
    expect(version.mappings).toEqual([expect.objectContaining({ fieldKey: 'sd_year', targetKind: 'docx_bookmark' })])
    expect(version.notes).toContain(analysis.sha256)

    // once a field is marked, "เปลี่ยนข้อความ" becomes available — but still unverified
    const after = buildCapabilityRegistry({ sourceFormat: 'docx', profile: 'appointment_order', mappings: version.mappings, repeatableBlocks: version.repeatableBlocks })
    expect(after.entries.find((e) => e.key === 'edit_text')).toMatchObject({ support: 'yes', status: 'unverified' })
    expect(after.fidelity).toBe('unverified')
    expect(after.pending.join(' ')).toContain('รอทดสอบกับไฟล์จริง')

    // two source files: the untouched original and the anchored copy
    const files = await api.listSourceFiles()
    expect(files.map((f) => f.fileName).sort()).toEqual(['คำสั่งแต่งตั้ง-anchored.docx', 'คำสั่งแต่งตั้ง.docx'])
    expect(version.sourceFileId).not.toBe(version.instrumentedFileId)
  })

  it('the anchored copy carries the bookmark and the original file bytes are untouched', async () => {
    const api = createDocumentApi(createDemoStore())
    const bytes = await buildOrderDocx()
    const before = bytes.slice()
    const analysis = await analyzeImport({ name: 'o.docx', bytes, mime: DOCX_MIME }, [])
    const year = analysis.paragraphs.find((p) => p.text.includes('๒๕๖๘'))!
    await saveImportedTemplate(api, {
      file: fileOf(bytes, 'o.docx', DOCX_MIME), bytes, analysis, name: 'o', categoryKey: 'other', mode: 'preserve',
      marks: [{ name: 'sd_year', label: 'ปี', paragraph: year.index, text: '๒๕๖๘' }], options: {},
    })
    expect(bytes).toEqual(before)

    // what the import would have written: re-run the same instrumentation
    const { instrumentDocx } = await import('../fidelity/docx/instrument.ts')
    const anchored = (await instrumentDocx(bytes, [{ kind: 'field', name: 'sd_year', paragraph: { index: year.index }, text: '๒๕๖๘' }])).bytes
    const pkg = await openPackage(anchored)
    expect(existingAnchorNames(parseXml(readPart(pkg, 'word/document.xml')).root)).toContain('sd_year')
    // the visible text is unchanged by anchoring
    expect((await inspectDocx(anchored)).paragraphs.map((p) => p.text)).toEqual((await inspectDocx(bytes)).paragraphs.map((p) => p.text))
  })

  it('a template imported with the school standard applied records what changed', async () => {
    const api = createDocumentApi(createDemoStore())
    const bytes = await buildDocx(para(run('ประกาศโรงเรียนตัวอย่างวิทยา', { size: 28 })), { letter: true })
    const analysis = await analyzeImport({ name: 'letter.docx', bytes, mime: DOCX_MIME }, [])
    expect(analysis.pageSize).toBe('Letter')
    expect(analysis.deviations?.matchesStandard).toBe(false)
    const saved = await saveImportedTemplate(api, {
      file: fileOf(bytes, 'letter.docx', DOCX_MIME), bytes, analysis, name: 'letter', categoryKey: 'other', mode: 'repair',
      marks: [], options: { paper: true },
    })
    expect(saved.notes.join(' ')).toContain('A4')
    const [version] = await api.listTemplateVersions(saved.templateId)
    // the standardised copy is kept separately; the original stays as uploaded
    expect(version.instrumentedFileId).not.toBeNull()
    expect(version.notes).toContain('ข้อจำกัด')
  })
})

describe('a document made from an imported Word template is filled INTO the original file', () => {
  it('keeps the emblem/logo, header and tables of the file and changes only the anchored text', async () => {
    const api = createDocumentApi(createDemoStore())
    // an "imported" order with a logo in its header (synthetic fixture)
    const bytes = await buildDocx(
      [para(run('คำสั่งโรงเรียนตัวอย่างวิทยา')), para([run('ที่ ๔๕/'), run('๒๕๖๘')]), para(run('เรื่อง แต่งตั้งคณะกรรมการ'))].join(''),
      { header: para(run('โรงเรียนตัวอย่างวิทยา')), headerLogo: true },
    )
    const file = fileOf(bytes, 'คำสั่ง.docx', DOCX_MIME)
    const analysis = await analyzeImport({ name: file.name, bytes, mime: DOCX_MIME }, [])
    const year = analysis.paragraphs.find((p) => p.text.includes('๒๕๖๘'))!
    const saved = await saveImportedTemplate(api, {
      file, bytes, analysis, name: 'คำสั่ง (นำเข้า)', categoryKey: 'official_order', mode: 'preserve',
      marks: [{ name: 'sd_year', label: 'ปี', paragraph: year.index, text: '๒๕๖๘' }], options: {},
    })
    const [version] = await api.listTemplateVersions(saved.templateId)

    const built = await buildDocumentDocx({ data: { sd_year: '๒๕๖๙' }, numeralStyle: 'thai', status: 'draft', title: 'คำสั่ง' }, version, { name: 'โรงเรียนตัวอย่างวิทยา' }, api.readSourceFile)
    expect(built.kind).toBe('original-file')
    const after = await inspectDocx(built.bytes)
    expect(after.paragraphs.map((p) => p.text)).toContain('ที่ ๔๕/๒๕๖๙')
    // every picture of the original (emblem, logo) is still there, byte for byte
    const [pkgBefore, pkgAfter] = await Promise.all([openPackage(bytes), openPackage(built.bytes)])
    const media = [...pkgBefore.parts.keys()].filter((part) => part.startsWith('word/media/'))
    expect(media.length).toBeGreaterThan(0)
    for (const part of media) expect(sameBytes(pkgAfter.parts.get(part) as Uint8Array, pkgBefore.parts.get(part) as Uint8Array), part).toBe(true)
    expect(readPart(pkgAfter, 'word/header1.xml')).toBe(readPart(pkgBefore, 'word/header1.xml'))
    expect(readPart(pkgAfter, 'word/styles.xml')).toBe(readPart(pkgBefore, 'word/styles.xml'))
  })

  it('refuses to rebuild the page from the data when the original file cannot be read', async () => {
    const version = { fieldSchema: { type: 'object' as const, properties: {} }, formatters: {}, renderStrategy: 'docx-patch' as const, repeatableBlocks: [], mappings: [], sourceFileId: 'gone', instrumentedFileId: null }
    await expect(buildDocumentDocx({ data: {}, numeralStyle: 'thai', status: 'draft', title: 'x' }, version, { name: null })).rejects.toThrow(/ไม่สร้างหน้ากระดาษใหม่/)
  })
})
