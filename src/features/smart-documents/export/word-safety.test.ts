import { describe, expect, it } from 'vitest'

import type { FieldMapping, JsonObject, JsonValue, TemplateVersion } from '../core/index.ts'
import { instrumentDocx } from '../fidelity/docx/instrument.ts'
import { openPackage, readPart } from '../fidelity/package.ts'
import { buildOrderDocx } from '../fidelity/testing/docx-fixtures.ts'
import { ORDER_ANCHORS } from '../fidelity/testing/fixture-templates.ts'
import { EXAM_SAMPLES, LESSON_SAMPLES, LETTER_SAMPLES, MEMO_SAMPLES, ORDER_SAMPLES, SAMPLE_SCHOOL } from '../layouts/testing/samples.ts'
import { BUILT_IN_TEMPLATES } from '../templates/built-in.ts'
import { buildDocumentDocx } from './build-document.ts'
import { xmlSafeData, xmlSafeText } from './xml-safe.ts'

/**
 * A Word file that Microsoft Word refuses to open is the worst thing an
 * export can produce. Text copied from a PDF carries control characters
 * (form feed, vertical tab, U+0001 …) that XML 1.0 cannot hold; these tests
 * push them through every way a document leaves the system.
 */

const NASTY = 'ข้อความ\u0001มี\u0008อักขระ\u000Bควบคุม\u000Cจาก PDF\u001F\uFFFE\uD800 <tag> & "quote"'
// eslint-disable-next-line no-control-regex
const INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/

const poison = (v: JsonValue): JsonValue =>
  typeof v === 'string' ? `${v} ${NASTY}` : Array.isArray(v) ? v.map(poison) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, poison(x as JsonValue)])) : v

async function expectWordSafe(bytes: Uint8Array) {
  const pkg = await openPackage(bytes)
  const parts = pkg.order.filter((name) => /\.(xml|rels)$/.test(name))
  expect(parts.length).toBeGreaterThan(3)
  for (const part of parts) {
    const xml = readPart(pkg, part)
    expect(INVALID.test(xml), `${part} has a character XML 1.0 forbids`).toBe(false)
    // fractional values where OOXML wants integers (half-points, twips) are refused by Word as well
    expect(xml, part).not.toMatch(/<w:(sz|szCs|spacing|ind|pgMar)\b[^>]*w:\w+="-?\d+\.\d+"/)
  }
}

const SAMPLES = { order: ORDER_SAMPLES, memo: MEMO_SAMPLES, letter: LETTER_SAMPLES, exam: EXAM_SAMPLES, lesson_plan: LESSON_SAMPLES } as const

describe('xmlSafeText', () => {
  it('turns page and line breaks into spaces, drops the rest, keeps everything else', () => {
    expect(xmlSafeText('ก\u000Cข\u000Bค\u0001ง\uFFFE')).toBe('ก ข คง')
    expect(xmlSafeText('แท็บ\tบรรทัด\nใหม่\r <ok> & ไทย 😀')).toBe('แท็บ\tบรรทัด\nใหม่\r <ok> & ไทย 😀')
    expect(xmlSafeText('ครึ่ง\uD800คู่\uDC00')).toBe('ครึ่งคู่')
    // a regex with the g flag must not keep state between calls
    expect([1, 2, 3].map(() => xmlSafeText('a\u0001b'))).toEqual(['ab', 'ab', 'ab'])
    expect(xmlSafeData({ a: ['x\u0002', { b: 'y\u000C' }], n: 3 })).toEqual({ a: ['x', { b: 'y ' }], n: 3 })
  })
})

describe('every export path produces a file Word can open', () => {
  for (const template of BUILT_IN_TEMPLATES) {
    it(`native layout: ${template.key}`, async () => {
      const data = poison(SAMPLES[template.key as keyof typeof SAMPLES].p100) as JsonObject
      const version = { fieldSchema: template.schema, formatters: template.formatters ?? {}, renderStrategy: 'native' as const, repeatableBlocks: [], mappings: [], sourceFileId: null, instrumentedFileId: null }
      const { bytes, kind } = await buildDocumentDocx({ data, numeralStyle: 'thai', status: 'draft', title: `ชื่อ ${NASTY}` }, version, SAMPLE_SCHOOL)
      expect(kind).toBe('native-layout')
      await expectWordSafe(bytes)
    })
  }

  it('generic listing (a template without a layout)', async () => {
    const schema = { type: 'object' as const, properties: { note: { type: 'string' as const, title: `หมายเหตุ` }, items: { type: 'array' as const, title: 'รายการ', items: { type: 'string' as const } } } }
    const version = { fieldSchema: schema, formatters: {}, renderStrategy: 'native' as const, repeatableBlocks: [], mappings: [], sourceFileId: null, instrumentedFileId: null }
    const { bytes, kind } = await buildDocumentDocx({ data: { note: NASTY, items: [NASTY] }, numeralStyle: 'arabic', status: 'final', title: NASTY }, version, SAMPLE_SCHOOL)
    expect(kind).toBe('generic')
    await expectWordSafe(bytes)
  })

  it('a template imported from Word (data filled into the original file)', async () => {
    const instrumented = (await instrumentDocx(await buildOrderDocx(), ORDER_ANCHORS)).bytes
    const map = (id: string, fieldKey: string, name: string): FieldMapping => ({ id, fieldKey, targetKind: 'docx_bookmark', locator: { name }, formatter: null, blockKey: null, sortOrder: 0 })
    const version: Pick<TemplateVersion, 'fieldSchema' | 'formatters' | 'renderStrategy' | 'repeatableBlocks' | 'mappings' | 'sourceFileId' | 'instrumentedFileId'> = {
      fieldSchema: { type: 'object', properties: {} }, formatters: {}, renderStrategy: 'docx-patch', sourceFileId: 'src', instrumentedFileId: 'inst',
      repeatableBlocks: [{ key: 'groups', path: 'groups', anchor: { name: 'sd_b_groups' } }],
      mappings: [map('m1', 'school.name', 'sd_school_1'), map('m7', 'signer.name', 'sd_signer'), map('g2', 'groups[].name', 'sd_g_title')],
    }
    const data = { school: { name: `โรงเรียน ${NASTY}` }, signer: { name: NASTY }, groups: [{ name: NASTY }] }
    const { bytes, kind } = await buildDocumentDocx({ data, numeralStyle: 'thai', status: 'draft', title: NASTY }, version, SAMPLE_SCHOOL, async () => instrumented)
    expect(kind).toBe('original-file')
    await expectWordSafe(bytes)
    const xml = readPart(await openPackage(bytes), 'word/document.xml')
    expect(xml).toContain('อักขระ ควบคุม')
  })
})
