import { describe, expect, it } from 'vitest'

import { BIG_DELETE_CHARS, canRedo, canUndo, createHistory, deletedChars, GROUP_MS, HISTORY_LIMIT, record, redo, undo, type NoteFields } from './note-history'

const f = (body: string, title = 'ประชุม'): NoteFields => ({ title, body, category: '', tags: '' })

describe('note editor undo history', () => {
  it('typing in one burst is a single undo step', () => {
    let h = createHistory(f(''))
    h = record(h, f('ส'), 1000)
    h = record(h, f('สว'), 1200)
    h = record(h, f('สวั'), 1400)
    h = undo(h)
    expect(h.present.body).toBe('')
    expect(canUndo(h)).toBe(false)
  })

  it('a pause starts a new step', () => {
    let h = createHistory(f(''))
    h = record(h, f('ก'), 1000)
    h = record(h, f('กข'), 1000 + GROUP_MS + 1)
    expect(undo(h).present.body).toBe('ก')
  })

  it('an accidental delete is undone on its own, bringing the text back exactly', () => {
    const text = 'สรุปประชุมกลุ่มสาระ วันศุกร์ เรื่องหลักสูตร 2569'
    let h = createHistory(f(text))
    h = record(h, f(''), 5000) // select all + Backspace
    expect(deletedChars(f(text), f(''))).toBeGreaterThanOrEqual(BIG_DELETE_CHARS)
    h = undo(h)
    expect(h.present.body).toBe(text)
  })

  it('a delete right after typing is still its own step', () => {
    let h = createHistory(f(''))
    h = record(h, f('abc'), 1000)
    h = record(h, f('ab'), 1100)
    expect(undo(h).present.body).toBe('abc')
  })

  it('redo puts the change back, and a new edit clears redo', () => {
    let h = createHistory(f('a'))
    h = record(h, f('ab'), 1000)
    h = undo(h)
    expect(canRedo(h)).toBe(true)
    expect(redo(h).present.body).toBe('ab')
    h = record(h, f('ax'), 5000)
    expect(canRedo(h)).toBe(false)
  })

  it('covers the title, category and tags too', () => {
    let h = createHistory(f('body', 'ชื่อเดิม'))
    h = record(h, { ...h.present, title: '' }, 1000)
    expect(undo(h).present.title).toBe('ชื่อเดิม')
  })

  it('ignores no-op changes and keeps at most HISTORY_LIMIT steps', () => {
    let h = createHistory(f(''))
    expect(record(h, f(''), 1)).toBe(h)
    for (let i = 1; i <= HISTORY_LIMIT + 20; i++) h = record(h, f('x'.repeat(i)), i * 10_000)
    expect(h.past.length).toBe(HISTORY_LIMIT)
  })

  it('undo and redo on an empty history change nothing', () => {
    const h = createHistory(f('a'))
    expect(undo(h)).toBe(h)
    expect(redo(h)).toBe(h)
  })
})
