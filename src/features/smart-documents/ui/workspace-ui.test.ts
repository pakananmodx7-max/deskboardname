// oxlint-disable react/no-children-prop -- these are createElement calls in a
// test, where `children` is just another required prop of the component
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { ToastProvider } from '@/components/ui/toast'

import type { FieldSchema } from '../core/index.ts'

import { BUILT_IN_TEMPLATES } from '../templates/built-in.ts'
import { DEMO_CATEGORIES, DEMO_ORDER_2568, DEMO_TEMPLATES } from '../demo/demo-templates.ts'
import { exportNativeDocx } from '../export/native-docx.ts'
import { openPackage, readPart } from '../fidelity/package.ts'
import { buildValidation } from '../validation/build-report.ts'
import { DocumentCenter, VerificationBadge } from './document-center'
import { DynamicForm } from './dynamic-form'
import { PreviewFrame } from './preview-frame'
import { applyMark, parseRichText, richTextToPlain } from './rich-text.ts'
import { TemplateImport } from './template-import'
import { ValidationPanel } from './validation-panel'
import { WorkspaceLayout } from './workspace-layout'

/**
 * Phase 4 workspace UI. Server-rendered markup only: these tests check
 * what the screens say — above all that they never claim a render, a
 * verification or a measurement they do not have.
 */

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const noop = () => {}
const markup = (element: Parameters<typeof renderToStaticMarkup>[0]) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(ToastProvider, null, element)))
const render = (element: Parameters<typeof renderToStaticMarkup>[0]) => text(markup(element))
const order = BUILT_IN_TEMPLATES.find((t) => t.key === 'order')!
const lesson = BUILT_IN_TEMPLATES.find((t) => t.key === 'lesson_plan')!
const entries = DEMO_TEMPLATES.map((t) => ({ template: t.template, version: t.version, verification: 'unverified' as const }))

describe('rich text (bold / italic / underline / bullets, stored as text)', () => {
  it('parses marks and bullet lines', () => {
    const lines = parseRichText('**หัวข้อ** ปกติ\n- ข้อหนึ่ง\n*เอียง* และ __ขีดเส้นใต้__')
    expect(lines.map((l) => l.kind)).toEqual(['paragraph', 'bullet', 'paragraph'])
    expect(lines[0].spans).toEqual([{ text: 'หัวข้อ', bold: true }, { text: ' ปกติ' }])
    expect(lines[2].spans).toEqual([{ text: 'เอียง', italic: true }, { text: ' และ ' }, { text: 'ขีดเส้นใต้', underline: true }])
    expect(richTextToPlain('**ก** - ข')).toBe('ก - ข')
  })

  it('applyMark wraps the selection and can be undone by applying it again', () => {
    const once = applyMark('ครูผู้สอน', 0, 3, 'bold')
    expect(once.value).toBe('**ครู**ผู้สอน')
    expect(applyMark(once.value, once.start, once.end, 'bold').value).toBe('ครูผู้สอน')
    expect(applyMark('บรรทัด', 0, 0, 'bullet').value).toBe('- บรรทัด')
  })
})

describe('Dynamic Form covers the Phase 4 field kinds from the schema alone', () => {
  it('renders the order form from its schema: dates, rich text and repeatable people', () => {
    const html = renderToStaticMarkup(createElement(DynamicForm, { schema: order.schema, data: DEMO_ORDER_2568, onCommand: noop }))
    const plain = text(html)
    // the committee list comes from the schema, with its own add button and item count
    expect(plain).toContain('คณะกรรมการ / ฝ่ายงาน (2)')
    expect(plain).toContain('เพิ่มฝ่าย')
    // rich text fields explain their marks instead of needing an editor the teacher must learn
    expect(plain).toContain('ขึ้นต้น')
    expect(html).toContain('<textarea')
    expect(html).toContain('type="date"')
  })

  it('optional sections of the lesson plan can be switched off per document', () => {
    const plain = text(renderToStaticMarkup(createElement(DynamicForm, { schema: lesson.schema, data: {}, onCommand: noop })))
    // "ใส่ในเอกสาร" is the per-section switch; local-curriculum sections start off
    expect(plain).toContain('ใส่ในเอกสาร')
    expect(plain).toContain('หลักสูตรท้องถิ่น')
  })

  it('an image field accepts a file and a table field shows its columns', () => {
    const schema: FieldSchema = {
      type: 'object',
      properties: {
        logo: { type: 'string', title: 'ตราโรงเรียน', 'x-kind': 'image' },
        scores: { type: 'array', title: 'ตารางคะแนน', 'x-kind': 'table', 'x-columns': ['รายการ', 'คะแนน'], items: { type: 'object', properties: {} } },
      },
    }
    const html = renderToStaticMarkup(createElement(DynamicForm, { schema, data: {}, onCommand: noop }))
    expect(html).toContain('type="file"')
    expect(text(html)).toContain('รายการ')
    expect(text(html)).toContain('คะแนน')
  })
})

describe('Validation panel is explicit about what it does not know', () => {
  const validation = buildValidation({ schema: order.schema, data: {}, profile: 'appointment_order', requireComplete: true })

  it('lists missing fields and groups the findings', () => {
    const html = render(createElement(ValidationPanel, { validation, onApplyFixes: noop }))
    expect(html).toContain('ช่องที่ยังไม่ครบ')
    expect(validation.ok).toBe(false)
  })

  it('shows the measurement note when the browser lacks the document font', () => {
    const html = render(createElement(ValidationPanel, { validation, measurementNote: 'เบราว์เซอร์ยังไม่มีฟอนต์ TH SarabunPSK — ผลการวัดความกว้างเป็นเพียงค่าประมาณ' }))
    expect(html).toContain('เป็นเพียงค่าประมาณ')
  })
})

describe('Preview frame never presents HTML as a real render', () => {
  it('the rendered tab says there is no conversion service and offers DOCX instead', () => {
    const html = render(createElement(PreviewFrame, { mode: 'rendered', onModeChange: noop, onExportDocx: noop, canExportDocx: true, children: 'โครงสร้าง' }))
    expect(html).toContain('ยังไม่มีบริการแปลงไฟล์ในระบบ')
    expect(html).toContain('ส่งออก')
  })

  it('the structure tab labels itself as a structural preview, not the final layout', () => {
    const html = render(createElement(PreviewFrame, { mode: 'structure', onModeChange: noop, children: 'เนื้อหา' }))
    expect(html).toContain('ตัวอย่างโครงสร้าง')
    expect(html).toContain('เนื้อหา')
  })

  it('the original tab says so when the template has no source file', () => {
    const html = render(createElement(PreviewFrame, { mode: 'original', onModeChange: noop, children: 'x' }))
    expect(html).toContain('ต้นฉบับ')
  })
})

describe('Workspace layout', () => {
  it('renders all three panes plus the mobile tabs', () => {
    const html = render(createElement(WorkspaceLayout, { header: 'หัว', form: 'ฟอร์ม', assistant: 'ผู้ช่วย', preview: 'ตัวอย่าง' }))
    expect(html).toContain('ฟอร์ม')
    expect(html).toContain('ตัวอย่าง')
    expect(html).toContain('กรอกข้อมูล')
    // checks and history: a mobile tab and a button — closed at first, so the form and the page get the width
    expect(html).toContain('ตรวจ · ประวัติ')
    expect(html).toContain('ผลตรวจและประวัติ')
    expect(html).not.toContain('ผู้ช่วย')
    // the assistant is the app's one chat panel: no assistant mode or pane in the Studio
    expect(html).not.toContain('เมนเนม')
  })
})

describe('Document Center', () => {
  it('shows the starters, the search box, the category filter and the verification status', () => {
    const html = markup(
      createElement(DocumentCenter, {
        categories: DEMO_CATEGORIES, templates: entries, documents: [], starters: entries, onOpen: noop, onCreate: noop, importHref: '/teacher/documents/import',
      }),
    )
    expect(text(html)).toContain('สร้างเอกสารใหม่')
    expect(text(html)).toContain('คลังแม่แบบ')
    // the start page offers exactly four ways in, and nothing else until one is chosen
    expect(html.match(/data-testid="studio-start-/g)).toHaveLength(4)
    for (const choice of ['สร้างเอกสารใหม่', 'ใช้เอกสารต้นฉบับ', 'ใช้แม่แบบ', 'เอกสารของฉัน']) expect(text(html)).toContain(choice)
    expect(html).not.toContain('ค้นหาเอกสารหรือแม่แบบ')
    // every template card carries its verification status, spelled out
    expect(text(html)).toContain('ยังไม่ได้ตรวจสอบกับไฟล์จริง')
  })

  it('"ใช้เอกสารต้นฉบับ" lists what was imported — file name, date, usable again — and offers a new import', () => {
    const imported = { ...entries[0], template: { ...entries[0].template, id: 'tpl-imported', name: 'คำสั่งของโรงเรียน (ต้นฉบับ)' }, source: { fileName: 'คำสั่งแต่งตั้ง-ต้นฉบับ.docx', importedAt: '2026-11-30T08:00:00Z' } }
    const props = { categories: DEMO_CATEGORIES, documents: [], starters: entries, onOpen: noop, onCreate: noop, onInspect: noop, importHref: '/teacher/documents/import', initialView: 'source' as const }
    const html = markup(createElement(DocumentCenter, { ...props, templates: [...entries, imported] }))
    const t = text(html)
    expect(t).toContain('คำสั่งของโรงเรียน (ต้นฉบับ)')
    expect(t).toContain('ไฟล์: คำสั่งแต่งตั้ง-ต้นฉบับ.docx')
    expect(t).toContain('นำเข้าเมื่อ')
    expect(t).toContain('ใช้ต้นฉบับนี้')
    expect(t).toContain('ไม่ถูกแก้ไข')
    // only imported originals are listed here — the built-in templates are in "ใช้แม่แบบ"
    expect(html.match(/ใช้ต้นฉบับนี้/g)).toHaveLength(1)
    expect(html).toContain('href="/teacher/documents/import"')
    expect(html).toContain('ค้นหาเอกสารหรือแม่แบบ')
    // what the file can do is read from the file itself, never one fixed label
    expect(t).toContain('ยังไม่มีช่องแก้ไข')
    expect(t).toContain('ยังไม่ได้ตรวจสอบรูปแบบ Word')
    expect(t).not.toContain('รองรับแบบจำกัด')
    const word = { ...imported, source: { ...imported.source, format: 'docx', fields: 3 } }
    const again = markup(createElement(DocumentCenter, { ...props, templates: [word], onSmart: noop, onRemap: noop }))
    expect(text(again)).toContain('แก้ไขข้อความได้ 3 ช่อง')
    expect(again).toContain('data-testid="source-smart"')
    expect(again).toContain('data-testid="source-remap"')
    // already made from every paragraph: nothing more to read again
    const full = markup(createElement(DocumentCenter, { ...props, templates: [{ ...word, source: { ...word.source, auto: true } }], onSmart: noop, onRemap: noop }))
    expect(full).not.toContain('data-testid="source-remap"')
    // nothing imported yet: it says so, and how a file gets kept
    const empty = text(markup(createElement(DocumentCenter, { ...props, templates: entries })))
    expect(empty).toContain('ยังไม่มีเอกสารต้นฉบับที่นำเข้าไว้')
    expect(empty).toContain('กดบันทึก')
  })

  it('the verification badge never shows a percentage and spells the status out', () => {
    expect(text(renderToStaticMarkup(createElement(VerificationBadge, { status: 'unverified' })))).toContain('ยังไม่ได้ตรวจสอบกับไฟล์จริง')
    expect(text(renderToStaticMarkup(createElement(VerificationBadge, { status: 'limited_support' })))).toContain('รองรับแบบจำกัด')
    expect(text(renderToStaticMarkup(createElement(VerificationBadge, { status: 'verified' })))).not.toMatch(/\d+%/)
  })
})

describe('Template Import screen', () => {
  const props = {
    analyze: async () => {
      throw new Error('not called in this test')
    },
    applyOptions: async () => [],
    save: async () => 'x',
    categories: DEMO_CATEGORIES.map((c) => ({ key: c.key, name: c.name })),
    backHref: '/teacher/documents/studio',
  }

  it('starts with the file picker and names the formats, Word first', () => {
    const html = render(createElement(TemplateImport, props))
    expect(html).toContain('นำเข้าแบบฟอร์ม')
    expect(html).toContain('.docx (รองรับครบที่สุด)')
    expect(html).toContain('เลือกไฟล์')
    // nothing about fields, options or modes before a file is read
    expect(html).not.toContain('กำหนดช่องข้อมูล')
    expect(html).not.toContain('โหมดการทำงาน')
  })
})

describe('native DOCX export (what a teacher opens in Word)', () => {
  it('writes A4 at TH SarabunPSK 16 pt with the document title', async () => {
    const bytes = await exportNativeDocx({
      title: 'คำสั่งแต่งตั้งคณะกรรมการ', schema: order.schema, data: DEMO_ORDER_2568, formatters: order.formatters, numeralStyle: 'thai',
    })
    const pkg = await openPackage(bytes)
    const xml = readPart(pkg, 'word/document.xml')
    expect(xml).toContain('w:w="11906"')
    expect(xml).toContain('w:h="16838"')
    expect(xml).toContain('TH SarabunPSK')
    expect(xml).toContain('<w:sz w:val="32"/>')
    expect(xml).toContain('คำสั่งแต่งตั้งคณะกรรมการ')
  })

  it('marks a draft with the note it was given', async () => {
    const bytes = await exportNativeDocx({
      title: 'ร่างคำสั่ง', schema: order.schema, data: {}, formatters: {}, numeralStyle: 'arabic', watermarkNote: 'ฉบับร่าง — ยังไม่ใช่เอกสารที่ลงนาม',
    })
    expect(readPart(await openPackage(bytes), 'word/document.xml')).toContain('ฉบับร่าง')
  })
})
