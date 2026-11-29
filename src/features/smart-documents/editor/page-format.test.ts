import { describe, expect, it } from 'vitest'

import { applyCommands, validateForSave, type JsonObject } from '../core/index.ts'
import { buildDocumentDocx, layoutOf } from '../export/build-document.ts'
import { openPackage, readPart } from '../fidelity/package.ts'
import type { ParagraphBlock } from '../layouts/model.ts'
import { ORDER_SAMPLES, SAMPLE_SCHOOL } from '../layouts/testing/samples.ts'
import { BUILT_IN_TEMPLATES } from '../templates/built-in.ts'
import { EDIT_BLOCK_MESSAGE, editBlockOf, EDITOR_ADAPTERS, activeEditor } from './adapter.ts'
import { commandPath, committedText, editableFields, fieldTitle, markCommand, orphanMarks, readMarks, resetCommand, styleCommand, supportsPageFormat, templateStyleFrom } from './page-format.ts'

const order = BUILT_IN_TEMPLATES.find((t) => t.key === 'order')!
const version = { fieldSchema: order.schema, formatters: order.formatters ?? {}, renderStrategy: 'native' as const, repeatableBlocks: [], mappings: [], sourceFileId: null, instrumentedFileId: null }
const page = (data: JsonObject) => layoutOf({ data, numeralStyle: 'arabic', status: 'draft' }, version, SAMPLE_SCHOOL)!
const paragraphs = (data: JsonObject) => page(data).blocks.filter((b): b is ParagraphBlock => b.kind === 'paragraph')
const apply = (data: JsonObject, ...commands: Parameters<typeof applyCommands>[1]) => applyCommands(data, commands, order.schema)

describe('page editing: Field Mapping', () => {
  it('every built-in template declares the hidden page format, and the form does not show it', () => {
    for (const t of BUILT_IN_TEMPLATES) {
      expect(supportsPageFormat(t.schema), t.key).toBe(true)
      expect(t.schema.properties?.pageFormat?.['x-hidden']).toBe(true)
    }
    expect(supportsPageFormat({ type: 'object', properties: {} })).toBe(false)
  })

  it('marks the text of mapped fields, and nothing else, as editable', () => {
    const fields = editableFields(page(ORDER_SAMPLES.p100))
    expect(fields).toContain('subject')
    expect(fields).toContain('groups.0.name')
    expect(fields.some((f) => /^groups\.\d+\.duties\.\d+\.text$/.test(f))).toBe(true)
    // names come from the staff registry: they are never edited on the page
    expect(fields.some((f) => /members/.test(f))).toBe(false)
    expect(fields.some((f) => /signer/.test(f))).toBe(false)
  })

  it('an edit on the page is a set_field on the mapped path: the form reads the same value', () => {
    const next = apply(ORDER_SAMPLES.p100, { type: 'set_field', path: commandPath('groups.0.name'), value: 'คณะกรรมการที่ปรึกษา' })
    expect(((next.groups as JsonObject[])[0]).name).toBe('คณะกรรมการที่ปรึกษา')
    const run = paragraphs(next).flatMap((p) => p.runs).find((r) => r.field === 'groups.0.name')
    expect(run?.text).toBe('คณะกรรมการที่ปรึกษา')
  })

  it('text the page does not show as stored (a list, formatted text) is not editable', () => {
    const data = { ...ORDER_SAMPLES.p100, closing: '- ข้อหนึ่ง\n- ข้อสอง' }
    expect(editableFields(page(data))).not.toContain('closing')
  })

  it('cleans what a contenteditable returns', () => {
    expect(committedText('  แต่งตั้ง​ คณะ\n กรรมการ⁠ ')).toBe('แต่งตั้ง คณะ กรรมการ')
  })

  it('names a field the way the form does', () => {
    expect(fieldTitle(order.schema, 'subject')).toBe('เรื่อง')
    expect(fieldTitle(order.schema, 'groups.0.name')).toContain('›')
  })
})

describe('page editing: format', () => {
  it('page-wide settings are document data, valid against the schema, and change the layout', () => {
    let data = apply(ORDER_SAMPLES.p50, styleCommand(ORDER_SAMPLES.p50, { lineSpacing: 1.5, fontSizePt: 18 }))
    data = apply(data, styleCommand(data, { marginsCm: { left: 2.5 } }))
    expect(validateForSave(order.schema, data, false).filter((i) => String(i.path[0]) === 'pageFormat')).toEqual([])
    const layout = page(data)
    expect(layout.style.lineSpacing).toBe(1.5)
    expect(layout.font.sizePt).toBe(18)
    expect(layout.page.marginsCm).toMatchObject({ left: 2.5, right: 2 })
  })

  it('out-of-range settings are clamped, never an unprintable page', () => {
    const data = apply(ORDER_SAMPLES.p50, styleCommand(ORDER_SAMPLES.p50, { lineSpacing: 40, fontSizePt: 2, marginsCm: { left: 30 } }))
    const { style } = page(data)
    expect([style.lineSpacing, style.fontSizePt, style.marginsCm.left]).toEqual([3, 10, 6])
  })

  it('bold / italic / underline / alignment apply to the mapped field only', () => {
    let data = apply(ORDER_SAMPLES.p100, markCommand(ORDER_SAMPLES.p100, 'subject', { bold: true, underline: true }))
    data = apply(data, markCommand(data, 'subject', { align: 'left' }))
    const block = paragraphs(data).find((p) => p.runs.some((r) => r.field === 'subject'))!
    expect(block.align).toBe('left')
    expect(block.runs.find((r) => r.field === 'subject')).toMatchObject({ bold: true, underline: true })
    expect(block.runs.find((r) => !r.field)?.bold).toBeUndefined()
    // switching everything off removes the mark
    data = apply(data, markCommand(data, 'subject', { bold: false, underline: false, align: undefined }))
    expect(readMarks(data)).toEqual([])
    expect(data.pageFormat).toBeUndefined()
  })

  it('a format change never touches the text, and a text edit never loses the format', () => {
    let data = apply(ORDER_SAMPLES.p100, markCommand(ORDER_SAMPLES.p100, 'subject', { italic: true }))
    data = apply(data, { type: 'set_field', path: ['subject'], value: 'แต่งตั้งคณะกรรมการชุดใหม่' })
    data = apply(data, styleCommand(data, { lineSpacing: 1.15 }))
    expect(data.subject).toBe('แต่งตั้งคณะกรรมการชุดใหม่')
    expect(paragraphs(data).flatMap((p) => p.runs).find((r) => r.field === 'subject')).toMatchObject({ italic: true, text: 'แต่งตั้งคณะกรรมการชุดใหม่' })
  })

  it('reports marks whose field left the page instead of applying them elsewhere', () => {
    const data = apply(ORDER_SAMPLES.p100, markCommand(ORDER_SAMPLES.p100, 'groups.9.name', { bold: true }))
    expect(orphanMarks(page(data), readMarks(data)).map((m) => m.path)).toEqual(['groups.9.name'])
  })

  it('reset goes back to the template; saving as a template keeps the style and drops per-field marks', () => {
    let data = apply(ORDER_SAMPLES.p50, styleCommand(ORDER_SAMPLES.p50, { lineSpacing: 1.5, marginsCm: { left: 2.5 } }))
    data = apply(data, markCommand(data, 'subject', { bold: true }))
    expect(templateStyleFrom(order.schema, data)).toEqual({ lineSpacing: 1.5, marginsCm: { left: 2.5 } })
    const reset = apply(data, resetCommand())
    expect(page(reset).style.lineSpacing).toBe(1)
    expect(reset.subject).toBe(data.subject)
  })

  it('the Word file carries the same format as the page', async () => {
    let data = apply(ORDER_SAMPLES.p100, markCommand(ORDER_SAMPLES.p100, 'subject', { bold: true, underline: true }))
    data = apply(data, styleCommand(data, { lineSpacing: 1.15, marginsCm: { left: 2.5 } }))
    const { bytes, kind } = await buildDocumentDocx({ data, numeralStyle: 'arabic', status: 'draft', title: 't' }, version, SAMPLE_SCHOOL)
    expect(kind).toBe('native-layout')
    const pkg = await openPackage(bytes)
    const xml = readPart(pkg, 'word/document.xml')
    const subject = String(data.subject)
    const at = xml.indexOf(subject)
    const run = xml.slice(xml.lastIndexOf('<w:r>', at), at)
    expect(run).toContain('<w:b/>')
    expect(run).toContain('<w:u w:val="single"/>')
    expect(xml).toContain('w:left="1418"')
    expect(readPart(pkg, 'word/styles.xml')).toContain('w:line="276"')
  })
})

describe('editor adapter', () => {
  it('the built-in editor needs no server; ONLYOFFICE is declared but not installed', () => {
    expect(activeEditor().key).toBe('lightweight')
    expect(activeEditor().capabilities.needsServer).toBe(false)
    expect(EDITOR_ADAPTERS.onlyoffice.status).toBe('not-installed')
  })

  it('final, cancelled and imported documents are not edited on the page', () => {
    expect(editBlockOf('draft', 'native', true)).toBeNull()
    expect(editBlockOf('final', 'native', true)).toBe('final')
    expect(editBlockOf('cancelled', 'native', true)).toBe('cancelled')
    expect(editBlockOf('draft', 'docx-patch', false)).toBe('imported-file')
    expect(editBlockOf('draft', 'native', false)).toBe('no-layout')
    expect(EDIT_BLOCK_MESSAGE.final).toContain('ฉบับร่างใหม่')
  })
})
