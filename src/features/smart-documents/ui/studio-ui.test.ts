import { readFileSync } from 'node:fs'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { success } from '@/features/classroom-analytics/resource'
import { DocumentCenterView } from '@/features/document-center/document-center-view'
import { ToastProvider } from '@/components/ui/toast'

import { createDocumentApi } from '../api/document-api.ts'
import { createDemoStore } from '../demo/demo-store.ts'
import { DEMO_EXAM_DRAFT, DEMO_ORDER_2568, DEMO_TEMPLATES } from '../demo/demo-templates.ts'
import { DocumentPreview } from './document-preview'
import { DocumentStudio } from './document-studio'
import { DynamicForm } from './dynamic-form'
import { StudioEntryCard } from './studio-entry-card'

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const version = (id: string) => DEMO_TEMPLATES.find((t) => t.template.id === id)!.version
const noop = () => {}

describe('DocumentPreview (native structural preview)', () => {
  it('renders an order with Thai numerals and official dates', () => {
    const v = version('tpl-order')
    const html = text(renderToStaticMarkup(createElement(DocumentPreview, { heading: 'คำสั่ง', schema: v.fieldSchema, data: DEMO_ORDER_2568, formatters: v.formatters, numeralStyle: 'thai' })))
    expect(html).toContain('๑ สิงหาคม พ.ศ. ๒๕๖๘')
    expect(html).toContain('นายสมมติ ใจดี')
    expect(html).toContain('๔๕/๒๕๖๘')
    // free text keeps the digits as typed
    expect(html).toContain('ประจำปีการศึกษา 2568')
    // nested blocks render: a sub-committee inside a committee
    expect(html).toContain('ฝ่ายสถานที่')
  })

  it('renders the same exam with Arabic numerals and a draft watermark', () => {
    const v = version('tpl-exam')
    const html = text(renderToStaticMarkup(createElement(DocumentPreview, { heading: 'ข้อสอบ', schema: v.fieldSchema, data: DEMO_EXAM_DRAFT, formatters: v.formatters, numeralStyle: 'arabic', watermark: 'ฉบับร่าง' })))
    expect(html).toContain('2569')
    expect(html).toContain('15 กุมภาพันธ์ 2570')
    expect(html).toContain('ฉบับร่าง')
    expect(html).not.toMatch(/[๐-๙]/)
  })
})

describe('DynamicForm is generated from the schema', () => {
  it('builds inputs for every field type of a nested exam schema', () => {
    const html = renderToStaticMarkup(createElement(DynamicForm, { schema: version('tpl-exam').fieldSchema, data: DEMO_EXAM_DRAFT, onCommand: noop }))
    expect(html).toContain('type="date"')
    expect(html).toContain('type="number"')
    expect(html).toContain('<select')
    expect(html).toContain('<textarea')
    expect(text(html)).toContain('เพิ่มข้อสอบ')
    expect(text(html)).toContain('ข้อสอบ 2')
  })

  it('is read-only when disabled (final documents)', () => {
    const html = renderToStaticMarkup(createElement(DynamicForm, { schema: version('tpl-memo').fieldSchema, data: {}, onCommand: noop, disabled: true }))
    expect(html).toContain('disabled=""')
    expect(text(html)).not.toContain('เพิ่ม')
  })

  it('shows validation messages next to the field', () => {
    const html = text(
      renderToStaticMarkup(
        createElement(DynamicForm, { schema: version('tpl-memo').fieldSchema, data: {}, onCommand: noop, issues: [{ path: ['subject'], kind: 'required', message: 'กรุณากรอก เรื่อง' }] }),
      ),
    )
    expect(html).toContain('กรุณากรอก เรื่อง')
  })
})

describe('Document Studio: the centre comes first, the workspace when a document is open', () => {
  const render = async (openFirst: boolean) => {
    const api = createDocumentApi(createDemoStore())
    const element = createElement(MemoryRouter, null, createElement(ToastProvider, null, createElement(DocumentStudio, { api, demo: true })))
    if (!openFirst) return text(renderToStaticMarkup(element))
    return text(renderToStaticMarkup(element))
  }

  it('the start page has two ways in — new document (the school templates) and my documents', async () => {
    const html = await render(false)
    expect(html).toContain('ระบบเอกสาร')
    expect(html).toContain('ข้อมูลจำลอง')
    expect(html).toContain('สร้างเอกสารใหม่')
    expect(html).toContain('เอกสารของฉัน')
    expect(html).toContain('แม่แบบ 001')
    expect(html).toContain('แม่แบบ 002')
    // the import system and the template library still exist, but are not main menus any more
    expect(html).not.toContain('ใช้เอกสารต้นฉบับ')
    expect(html).not.toContain('คลังแม่แบบ')
  })
})

describe('Document Center regression', () => {
  const base = {
    data: success([]),
    drive: { status: 'disconnected' as const },
    userId: 'me',
    favorites: new Set<string>(),
    onSetFavorites: noop,
    onRetry: noop,
    onConnectDrive: noop,
    onManageDrive: noop,
    onPreview: noop,
    onDownload: noop,
    onOpenSource: noop,
    onCopyLink: noop,
    busyId: null,
    now: new Date('2026-11-28T00:00:00Z'),
    storage: { status: 'not_connected' as const },
    storageActions: { reload: async () => {}, upload: async () => {}, createFolder: async () => {}, rename: async () => {}, trash: async () => {}, fetchFile: async () => new Blob(), retry: noop },
  }
  const render = (studioEntry?: React.ReactNode) =>
    renderToStaticMarkup(createElement(MemoryRouter, null, createElement(DocumentCenterView, { ...base, studioEntry } as never)))

  it('without the flag the Document Center renders exactly as before (no entry)', () => {
    const before = render()
    expect(before).not.toContain('smart-documents-entry')
    expect(render(null)).toBe(before)
  })

  it('with the flag the entry card links to the studio', () => {
    const html = render(createElement(StudioEntryCard))
    expect(html).toContain('href="/teacher/documents/studio"')
    expect(html).toContain('Document Studio')
  })
})

describe('feature flag gating (source checks)', () => {
  const router = readFileSync(new URL('../../../app/router.tsx', import.meta.url), 'utf8')
  const page = readFileSync(new URL('../../../pages/teacher/documents/document-center-page.tsx', import.meta.url), 'utf8')

  it('the studio route exists only when ENABLE_SMART_DOCUMENTS is on, and is lazy-loaded', () => {
    expect(router).toMatch(/const smartDocumentRoutes = ENABLE_SMART_DOCUMENTS\s*\?/)
    expect(router).toContain("lazy(() => import('@/pages/teacher/documents/document-studio-page'))")
    expect(router).not.toMatch(/^import .*document-studio-page/m)
  })

  it('the Document Center entry is gated by the same flag', () => {
    expect(page).toContain('studioEntry={ENABLE_SMART_DOCUMENTS ? <SmartDocumentsOnly><StudioEntryCard /></SmartDocumentsOnly> : null}')
  })
})
