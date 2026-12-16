import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import type { SmartDocument } from '../core/index.ts'
import { DocumentCenter } from './document-center'

// เอกสารของฉัน: a delete button on draft rows only (the server deletes drafts of their owner only)
const doc = (id: string, status: SmartDocument['status'], ownerId = 'me') =>
  ({ id, status, ownerId, title: `เอกสาร ${id}`, categoryKey: 'order', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z' }) as SmartDocument

const render = (props: Partial<Parameters<typeof DocumentCenter>[0]>) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(DocumentCenter, {
    categories: [], templates: [], starters: [], importHref: '/x', initialView: 'mine', simple: true,
    documents: [doc('a', 'draft'), doc('b', 'final'), doc('c', 'draft', 'someone-else')],
    onOpen: () => undefined, onCreate: () => undefined, onExport: () => undefined,
    ...props,
  })))

const count = (html: string, id: string) => html.split(`data-testid="${id}"`).length - 1

describe('เอกสารของฉัน: delete button', () => {
  it('appears on draft rows only (by default)', () => {
    const html = render({ onDelete: () => undefined })
    expect(count(html, 'document-row')).toBe(3)
    expect(count(html, 'row-delete')).toBe(2)
    expect(html).toContain('aria-label="ลบ เอกสาร a"')
    expect(html).not.toContain('aria-label="ลบ เอกสาร b"')
  })

  it('canDelete narrows it to drafts the teacher owns', () => {
    const html = render({ onDelete: () => undefined, canDelete: (d) => d.status === 'draft' && d.ownerId === 'me' })
    expect(count(html, 'row-delete')).toBe(1)
    expect(html).toContain('aria-label="ลบ เอกสาร a"')
  })

  it('without onDelete the list is unchanged (no button)', () => {
    expect(count(render({}), 'row-delete')).toBe(0)
    expect(count(render({}), 'row-export-docx')).toBe(3)
  })
})
