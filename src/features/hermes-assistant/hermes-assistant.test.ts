import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { viewRequest, plainValue, requestStatus, thaiDate, STALE_MESSAGE } from '@/services/hermes-request-view'

import { mayLinkRuntime, mayQueueJob } from '../../../supabase/functions/_shared/hermes/owner-scope'

import { createDemoBackend, jobErrorMessage, NO_RETRY_CODES } from './assistant-backend'
import { ASSISTANT_NAME, ASSISTANT_WELCOME } from './assistant-identity'
import { clampFraction, desktopWindow, fractionAfterDrag, phoneSheet, PHONE_DEFAULT_FRACTION, PHONE_MAX_FRACTION, PHONE_MIN_FRACTION } from './panel-size'
import { BUTTON_SIZE, clampPosition, defaultPosition, positionFromDrop } from './button-position'
import { parseBlocks, parseInline } from './markdown-model'
import { derivePageContext, mergePageContext, suggestionsFor } from './page-context'

const C = '11111111-1111-4111-8111-111111111111'
const S = '22222222-2222-4222-8222-222222222222'
const A = '33333333-3333-4333-8333-333333333333'

describe('page context (what Hermes is told about the page)', () => {
  it('reads the kind of page and its ids from the URL', () => {
    expect(derivePageContext(`/teacher/classrooms/${C}`)).toMatchObject({ pageType: 'classroom', classroomId: C })
    expect(derivePageContext(`/teacher/subjects/${S}/classrooms/${C}/assignments/${A}`)).toMatchObject({ pageType: 'assignment', subjectId: S, classroomId: C, assignmentId: A })
    expect(derivePageContext(`/teacher/subjects/${S}/classrooms/${C}/students/${A}/analytics`)).toMatchObject({ pageType: 'student', studentId: A })
    expect(derivePageContext('/teacher/workspace', '?tab=calendar&date=2026-12-01')).toMatchObject({ pageType: 'calendar', selectedDate: '2026-12-01' })
    expect(derivePageContext('/teacher/workspace', `?tab=kanban&task=${A}`)).toMatchObject({ pageType: 'kanban', selectedTaskId: A })
    expect(derivePageContext('/teacher/workspace').pageType).toBe('workspace')
    expect(derivePageContext('/teacher/dashboard').pageType).toBe('dashboard')
    expect(derivePageContext('/student/home').pageType).toBe('other')
  })
  it('never carries anything that is not a well-formed id or date (no names, no free text, no query string)', () => {
    const context = derivePageContext('/teacher/classrooms/not-an-id', '?q=ชื่อนักเรียน&token=eyJhbGciOi.secret.sig')
    expect(context.classroomId).toBeUndefined()
    expect(JSON.stringify(context)).not.toMatch(/token|secret|ชื่อนักเรียน/)
    const merged = mergePageContext(context, { selectedTaskId: A, selectedNoteId: '<script>', studentName: 'ด.ช. ทดสอบ', selectedDate: '1 ธ.ค.', nested: { classroomId: C } })
    expect(merged.selectedTaskId).toBe(A)
    expect(Object.keys(merged).sort()).toEqual(['pageType', 'route', 'selectedTaskId'])
    expect(JSON.stringify(mergePageContext(context, null))).toBe(JSON.stringify(context))
  })
  it('suggests only what the tools behind Hermes can do, by page', () => {
    expect(suggestionsFor('calendar').map((s) => s.label)).toEqual(['วันนี้มีงานอะไร', 'เพิ่มนัดหมาย', 'สรุปตารางงานสัปดาห์นี้'])
    expect(suggestionsFor('classroom').map((s) => s.label)).toContain('สรุปห้องเรียนนี้')
    expect(suggestionsFor('kanban').map((s) => s.label)).toEqual(['สร้างงานใหม่', 'เพิ่มโน้ต', 'สรุป Kanban'])
    // a suggestion that needs details is put in the box, not sent
    expect(suggestionsFor('calendar').find((s) => s.label === 'เพิ่มนัดหมาย')?.send).toBe(false)
    // documents: only what the document tools can do (Phase 6D) — no spell-check promise without a tool for it
    expect(suggestionsFor('documents').map((s) => s.label)).toEqual(['สรุปเอกสารนี้', 'ตรวจความครบถ้วนของเอกสารนี้', 'ใช้เอกสารนี้ทำฉบับใหม่', 'ปรับภาษาราชการ'])
    expect(JSON.stringify(suggestionsFor('documents'))).not.toMatch(/คำผิด/)
  })
})

describe('request card content (Thai labels, no raw field names)', () => {
  const base = { id: 'r1', args_hash: 'a'.repeat(64), created_at: '2026-11-30T03:00:00Z', expires_at: '2026-11-30T03:30:00Z', status: 'pending' }
  const now = Date.parse('2026-11-30T03:10:00Z')

  it('a calendar event reads as labelled fields with a Thai date and time', () => {
    const v = viewRequest({ ...base, tool_name: 'create_calendar_event', summary: 'เพิ่มนัดหมาย', preview: { title: 'ประชุมฝ่ายวิชาการ', description: '', dueDate: '2026-12-01', startDate: null, priority: 'medium', category: 'นัดหมาย', important: false, urgent: false, timeLabel: '09:00–10:00 น.', _guard: 'x' } }, now)!
    expect(v.kind).toBe('เพิ่มนัดหมายในปฏิทิน')
    expect(v.fields).toEqual([
      { label: 'ชื่อ', value: 'ประชุมฝ่ายวิชาการ' },
      { label: 'วันที่', value: 'อ. 1 ธ.ค. 2569' },
      { label: 'เวลา', value: '09:00–10:00 น.' },
    ])
    // the same fields on a task keep their task wording
    expect(viewRequest({ ...base, tool_name: 'create_personal_task', preview: { title: 'ตรวจข้อสอบ', dueDate: '2026-12-04', priority: 'high' } }, now)!.fields).toEqual([
      { label: 'ชื่อ', value: 'ตรวจข้อสอบ' },
      { label: 'วันครบกำหนด', value: 'ศ. 4 ธ.ค. 2569' },
      { label: 'ความสำคัญ', value: 'สูง' },
    ])
    expect(v.statusLabel).toBe('รออนุมัติ')
  })
  it('scores read as "คะแนนเดิม → ใหม่" per student, never as items[1].scoreBefore', () => {
    const v = viewRequest({ ...base, tool_name: 'set_assignment_scores_bulk', summary: 'บันทึกคะแนน 2 รายการ', preview: { _guard: 'f'.repeat(64), _rev: { k: 'v' }, items: [{ student: 'นักเรียน ก', assignment: 'งาน 1', score: 8, scoreBefore: 6 }, { student: 'นักเรียน ข', assignment: 'งาน 1', score: 9, scoreBefore: null }] } }, now)!
    expect(v.items).toEqual([
      { title: 'นักเรียน ก · งาน 1', before: '6', after: '8' },
      { title: 'นักเรียน ข · งาน 1', before: '—', after: '9' },
    ])
    expect(v.itemCount).toBe(2)
    expect(JSON.stringify(v)).not.toMatch(/items\[|scoreBefore|_guard|_rev|ffff/)
  })
  it('a task move shows before and after columns in Thai', () => {
    const v = viewRequest({ ...base, tool_name: 'move_kanban_card', summary: 'ย้ายการ์ด', preview: { task: 'ตรวจข้อสอบ', from: 'ยังไม่เริ่ม', to: 'เสร็จแล้ว' } }, now)!
    expect(v.items).toEqual([{ title: 'ตรวจข้อสอบ', before: 'ยังไม่เริ่ม', after: 'เสร็จแล้ว' }])
    expect(v.fields).toEqual([])
  })
  it('every state has a plain Thai name; a stale request says the data changed', () => {
    expect(requestStatus({ status: 'pending', expires_at: '2026-11-30T03:00:00Z' }, now)).toBe('expired')
    expect(viewRequest({ ...base, status: 'failed', error_code: 'stale_revision' }, now)).toMatchObject({ status: 'stale', statusLabel: 'ข้อมูลมีการเปลี่ยนแปลง', errorMessage: STALE_MESSAGE })
    expect(viewRequest({ ...base, status: 'rejected', error_code: 'job_cancelled' }, now)?.statusLabel).toBe('ยกเลิกแล้ว')
    expect(viewRequest({ ...base, status: 'succeeded' }, now)?.statusLabel).toBe('บันทึกแล้ว')
    expect(viewRequest({ ...base, status: 'executing' }, now)?.statusLabel).toBe('กำลังบันทึก')
    expect(viewRequest({ ...base, status: 'something-new' }, now)?.status).toBe('failed')
    expect(viewRequest({ no: 'id' })).toBeNull()
  })
  it('values become plain text: dates in the Buddhist era, booleans in Thai, nothing nested', () => {
    expect(thaiDate('2026-12-31')).toBe('พฤ. 31 ธ.ค. 2569')
    expect(thaiDate('2026-02-31')).toBe('2026-02-31')
    expect(plainValue(true)).toBe('ใช่')
    expect(plainValue('high')).toBe('สูง')
    expect(plainValue({ a: 1 })).toBe('—')
    expect(plainValue(['ก', 'ข'])).toBe('ก, ข')
  })
})

describe('safe markdown', () => {
  it('keeps markup as text: no tag, no handler, no script URL can become live', () => {
    const blocks = parseBlocks('<img src=x onerror=alert(1)> **หนา** `code`\n[คลิก](javascript:alert(1)) javascript:alert(2) https://example.com/a?b=1')
    const flat = JSON.stringify(blocks)
    expect(flat).toContain('<img src=x onerror=alert(1)>') // still there — as plain text
    expect(blocks[0].type).toBe('p')
    const links = parseInline('ดู https://example.com/x และ javascript:alert(1) และ data:text/html,x').filter((p) => p.type === 'link')
    expect(links).toEqual([{ type: 'link', text: 'https://example.com/x', href: 'https://example.com/x' }])
  })
  it('the renderer has no way to inject HTML', () => {
    const source = readFileSync(new URL('./safe-markdown.tsx', import.meta.url), 'utf8')
    expect(source).not.toMatch(/dangerouslySetInnerHTML|innerHTML|document\.write/)
    expect(source).toContain('noopener noreferrer')
  })
  it('understands lists, bold and code', () => {
    expect(parseBlocks('หัวข้อ\n\n- หนึ่ง\n- **สอง**\n\n1. ก\n2. ข').map((b) => b.type)).toEqual(['p', 'ul', 'ol'])
    expect(parseInline('**หนา** และ `x`').map((p) => p.type)).toEqual(['bold', 'text', 'code'])
  })
})

describe('floating button position', () => {
  it('stays on screen whatever was stored, and after a rotation', () => {
    expect(clampPosition({ side: 'right', bottom: 9999 }, 700).bottom).toBe(700 - BUTTON_SIZE - 72)
    expect(clampPosition({ side: 'left', bottom: -50 }, 700).bottom).toBe(14)
    expect(clampPosition({ side: 'x' as 'left', bottom: Number.NaN }, 300)).toEqual({ side: 'right', bottom: 14 })
    expect(clampPosition({ side: 'right', bottom: 500 }, 320).bottom).toBeLessThanOrEqual(320 - BUTTON_SIZE)
  })
  it('settles on the nearer side when dropped, and starts higher on a phone', () => {
    expect(positionFromDrop(20, 300, { width: 390, height: 844 })).toEqual({ side: 'left', bottom: 844 - 300 - BUTTON_SIZE })
    expect(positionFromDrop(300, 300, { width: 390, height: 844 }).side).toBe('right')
    expect(defaultPosition(390).bottom).toBeGreaterThan(defaultPosition(1280).bottom)
  })
})

describe('demo backend (Preview builds: nothing leaves the browser)', () => {
  it('answers, proposes, and writes nothing until approved; a second approval is refused', async () => {
    let t = 1_000_000
    const backend = createDemoBackend(() => t)
    expect(await backend.status()).toMatchObject({ offered: true, demo: true })
    const sent = await backend.submit({ prompt: 'เพิ่มนัดหมายประชุมพรุ่งนี้', context: derivePageContext('/teacher/workspace', '?tab=calendar'), idempotencyKey: 'k', conversationId: null })
    if (!sent.ok) throw new Error('demo submit failed')
    expect((await backend.job(sent.jobId))?.status).toBe('running')
    t += 1000
    expect(await backend.job(sent.jobId)).toMatchObject({ status: 'succeeded' })
    const [request] = await backend.requests('1970-01-01T00:00:00Z')
    expect(request).toMatchObject({ status: 'pending', kind: 'เพิ่มนัดหมายในปฏิทิน' })
    expect((await backend.approve(request)).ok).toBe(true)
    expect((await backend.approve(request)).ok).toBe(false)
    expect((await backend.requests('1970-01-01T00:00:00Z'))[0].status).toBe('succeeded')
  })
  it('the live backend and the UI never touch a key, a model or a service role', () => {
    for (const file of ['assistant-backend.ts', 'assistant-controller.ts', 'chat-panel.tsx', 'hermes-assistant.tsx']) {
      const source = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')
      expect(source).not.toMatch(/service_role|SERVICE_ROLE|generativelanguage|api[_-]?key|access_token/i)
    }
  })
})

describe('provider failures are told apart for the teacher', () => {
  it('each class has its own plain Thai message, and none shows provider text or a status code', () => {
    const codes = ['provider_quota', 'provider_rate_limited', 'provider_unavailable', 'provider_auth', 'provider_error']
    const messages = codes.map(jobErrorMessage)
    expect(new Set(messages).size).toBe(codes.length)
    for (const m of messages) expect(m).not.toMatch(/429|HTTP|RESOURCE|quota|API/i)
    expect(jobErrorMessage('provider_quota')).toContain('วงเงิน')
  })
  it('a spending cap or a rejected key offers no retry; a busy moment does', () => {
    expect(NO_RETRY_CODES.has('provider_quota')).toBe(true)
    expect(NO_RETRY_CODES.has('provider_auth')).toBe(true)
    expect(NO_RETRY_CODES.has('provider_rate_limited')).toBe(false)
    expect(NO_RETRY_CODES.has('provider_unavailable')).toBe(false)
  })
})

describe('owner-only release: the server rule', () => {
  const OWNER = 'owner-id'
  const OTHER = 'other-id'
  it('only a teacher with a worker of their own may queue a job', () => {
    expect(mayQueueJob([{ user_id: OWNER }], OWNER)).toBe(true)
    expect(mayQueueJob([{ user_id: OWNER }], OTHER)).toBe(false)
    expect(mayQueueJob([], OWNER)).toBe(false)
    // an unbound worker (test stacks) calls tools with the job's own token, so it may serve anyone
    expect(mayQueueJob([{ user_id: null }], OTHER)).toBe(true)
  })
  it('once a bound worker exists, only its teacher may link a runtime; before that linking is unchanged', () => {
    expect(mayLinkRuntime([{ user_id: OWNER }], OWNER)).toBe(true)
    expect(mayLinkRuntime([{ user_id: OWNER }], OTHER)).toBe(false)
    expect(mayLinkRuntime([{ user_id: OWNER }, { user_id: null }], OTHER)).toBe(false)
    expect(mayLinkRuntime([], OTHER)).toBe(true)
    expect(mayLinkRuntime([{ user_id: null }], OTHER)).toBe(true)
  })
  it('a refused account is told plainly and gets no retry button', () => {
    expect(jobErrorMessage('assistant_not_offered')).toContain('ยังไม่เปิดให้บัญชีนี้')
    expect(NO_RETRY_CODES.has('assistant_not_offered')).toBe(true)
  })
})

describe('the assistant\'s name in the interface', () => {
  it('is เมนเนม everywhere a teacher reads it, and the welcome introduces it', () => {
    expect(ASSISTANT_NAME).toBe('เมนเนม')
    expect(ASSISTANT_WELCOME).toContain('ผมเมนเนม')
    for (const code of ['timeout', 'expired', 'runtime_busy', 'provider_auth', 'hermes_disabled', 'assistant_not_offered']) {
      expect(jobErrorMessage(code)).not.toMatch(/Hermes/i)
    }
    expect(jobErrorMessage('unknown-code')).toContain('เมนเนม')
  })
  it('no user-facing string of the panel or the button still says Hermes', () => {
    for (const file of ['chat-panel.tsx', 'floating-button.tsx', 'assistant-identity.ts']) {
      const source = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')
      // comments and test ids keep the technical name; what a teacher sees must not
      const shown = source
        .split('\n')
        .filter((line) => !line.trim().startsWith('*') && !line.trim().startsWith('//') && !line.includes('data-testid') && !line.includes('htmlFor') && !line.includes("id=\"hermes-input\""))
        .join('\n')
      expect(shown).not.toMatch(/Hermes/)
    }
  })
})

describe('panel size', () => {
  it('a phone sheet keeps the page visible behind it and never fills the screen by default', () => {
    const screen = 844
    const sheet = phoneSheet(PHONE_DEFAULT_FRACTION, screen)
    expect(sheet.heightPx / screen).toBeGreaterThanOrEqual(0.55)
    expect(sheet.heightPx / screen).toBeLessThanOrEqual(0.6)
    expect(screen - sheet.heightPx).toBeGreaterThan(300) // the page shows above it
  })
  it('sits above the on-screen keyboard and the safe area, so the input is never covered', () => {
    const withKeyboard = phoneSheet(PHONE_DEFAULT_FRACTION, 480, 336, 34)
    expect(withKeyboard.bottomPx).toBe(336 + 8 + 34)
    expect(withKeyboard.heightPx).toBeLessThanOrEqual(480 - 16)
  })
  it('dragging the handle up makes it taller, down shorter, within bounds', () => {
    expect(fractionAfterDrag(0.58, -100, 800)).toBeCloseTo(0.705, 3)
    expect(fractionAfterDrag(0.58, 100, 800)).toBeCloseTo(0.455, 3)
    expect(fractionAfterDrag(0.58, -10000, 800)).toBe(PHONE_MAX_FRACTION)
    expect(fractionAfterDrag(0.58, 10000, 800)).toBe(PHONE_MIN_FRACTION)
    expect(clampFraction(Number.NaN)).toBe(PHONE_DEFAULT_FRACTION)
  })
  it('the desktop window stays in the asked range and shrinks with a small screen', () => {
    const big = desktopWindow({ width: 1920, height: 1080 }, 100)
    expect(big.widthPx).toBe(400)
    expect(big.heightPx).toBeGreaterThanOrEqual(520)
    expect(big.heightPx).toBeLessThanOrEqual(600)
    const small = desktopWindow({ width: 700, height: 600 }, 100)
    expect(small.heightPx).toBeLessThanOrEqual(500)
    expect(desktopWindow({ width: 300, height: 700 }, 0).widthPx).toBeLessThanOrEqual(300 - 28)
    // a phone held sideways is wide enough for the window branch but very short: it must still fit above the button
    const landscape = desktopWindow({ width: 664, height: 390 }, 172)
    expect(landscape.heightPx).toBeLessThanOrEqual(390 - 172)
    expect(landscape.widthPx).toBeLessThanOrEqual(664)
  })
})
