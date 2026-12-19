import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { handleEvent, handleWebhook, type BridgeDeps, type LineEvent } from '../../supabase/functions/_shared/line/bridge.ts'
import { detectIntent, looksLikeStudentCode } from '../../supabase/functions/_shared/line/intents.ts'
import {
  announcementsReply,
  bangkokToday,
  dueReply,
  examReply,
  NO_DATA,
  pendingReply,
  scoreNotice,
  scoresReply,
  statusLabel,
  statusReply,
  TEXT,
  thaiDate,
  type AssignmentRow,
} from '../../supabase/functions/_shared/line/messages.ts'
import { classifyPush, dispatchNotices, type ClaimedNotice } from '../../supabase/functions/_shared/line/notify.ts'
import { safeEqual, signLineBody, verifyLineSignature } from '../../supabase/functions/_shared/line/signature.ts'

const SECRET = 'test-channel-secret'
const sign = (body: string) => createHmac('sha256', SECRET).update(body).digest('base64')
const USER_A = 'U' + 'a'.repeat(32)
const TODAY = '2026-12-19'
const NOW = new Date('2026-12-19T03:00:00Z') // 10:00 in Bangkok

describe('LINE signature', () => {
  it('accepts the exact body, rejects a changed body, a wrong or missing signature', async () => {
    const body = JSON.stringify({ events: [{ type: 'message' }] })
    expect(await verifyLineSignature(body, sign(body), SECRET)).toBe(true)
    expect(await verifyLineSignature(body + ' ', sign(body), SECRET)).toBe(false)
    expect(await verifyLineSignature(body, sign(body).replace(/.$/, 'A'), SECRET)).toBe(false)
    expect(await verifyLineSignature(body, null, SECRET)).toBe(false)
    expect(await verifyLineSignature(body, sign(body), '')).toBe(false)
    expect(await signLineBody(body, SECRET)).toBe(sign(body))
    expect(safeEqual('abc', 'abd')).toBe(false)
  })
})

describe('intents', () => {
  it.each([
    ['สวัสดี', 'menu'],
    ['เมนู', 'menu'],
    ['ช่วยเหลือ', 'help'],
    ['งานค้างของฉัน', 'pending'],
    ['งานที่ยังไม่ได้ส่ง', 'pending'],
    ['มีการบ้านอะไรบ้าง', 'pending'],
    ['กำหนดส่งงาน', 'due'],
    ['สถานะงาน', 'status'],
    ['คะแนนของฉัน', 'scores'],
    ['คะแนนรายวิชา', 'scores'],
    ['คะแนนสอบ', 'exam_scores'],
    ['ผลสอบกลางภาค', 'exam_scores'],
    ['ประกาศล่าสุด', 'announcements'],
    ['ถาม AI', 'ask_ai'],
    ['ยกเลิกการเชื่อมต่อ', 'unlink'],
    ['ขาดเรียนกี่ครั้ง', 'classn_other'],
    ['ช่วยอธิบายการสังเคราะห์แสงหน่อย', 'general'],
  ])('%s → %s', (text, intent) => {
    expect(detectIntent(text)).toBe(intent)
  })

  it('student codes: digits/letters only, spaces allowed, no Thai', () => {
    expect(looksLikeStudentCode('69092068')).toBe(true)
    expect(looksLikeStudentCode(' 6909 2068 ')).toBe(true)
    expect(looksLikeStudentCode('สวัสดี')).toBe(false)
    expect(looksLikeStudentCode('')).toBe(false)
  })
})

const A = (o: Partial<AssignmentRow>): AssignmentRow => ({
  assignment_id: o.title ?? 'x',
  title: 'งาน',
  subject_name: 'สังคมศึกษา',
  classroom_name: 'ม.5/1',
  due_date: null,
  max_score: 10,
  status: 'not_submitted',
  score: null,
  reviewed_at: null,
  ...o,
})

describe('replies', () => {
  const rows = [
    A({ title: 'ใบงานเศรษฐศาสตร์', due_date: '2026-12-16' }),
    A({ title: 'แบบฝึกหัดภูมิศาสตร์', due_date: '2026-12-24' }),
    A({ title: 'รายงานกลุ่ม', status: 'submitted', due_date: '2026-12-18' }),
    A({ title: 'แบบทดสอบย่อย', status: 'submitted', score: 0, due_date: '2026-12-10' }),
    A({ title: 'งานยกเว้น', status: 'excused', due_date: '2026-12-01' }),
  ]

  it('pending: grouped by subject, numbered, with the total (the sample format)', () => {
    const text = pendingReply(rows, TODAY).text
    expect(text).toContain('ตรวจสอบงานค้างให้แล้วครับ')
    expect(text).toContain('วิชาสังคมศึกษา')
    expect(text).toContain('1. ใบงานเศรษฐศาสตร์ (เกินกำหนด 3 วัน)')
    expect(text).toContain('2. แบบฝึกหัดภูมิศาสตร์ (ส่ง 24 ธ.ค.)')
    expect(text).toContain('มีงานค้างทั้งหมด 2 รายการ (เกินกำหนด 1)')
    expect(text).toContain('ส่งแล้ว รอครูตรวจ 1 รายการ')
  })

  it('no pending work / no data', () => {
    expect(pendingReply([rows[2], rows[3]], TODAY).text).toContain('ไม่มีงานค้าง')
    expect(pendingReply([], TODAY).text).toBe(NO_DATA)
  })

  it('status labels: ยังไม่ส่ง · เกินกำหนด · ส่งแล้ว รอตรวจ · ส่งช้า รอตรวจ · ตรวจแล้ว (0 is a score) · ยกเว้น', () => {
    expect(statusLabel(rows[1], TODAY)).toBe('ยังไม่ส่ง')
    expect(statusLabel(rows[0], TODAY)).toBe('เกินกำหนด')
    expect(statusLabel(rows[2], TODAY)).toBe('ส่งแล้ว รอตรวจ')
    expect(statusLabel(A({ status: 'late' }), TODAY)).toBe('ส่งช้า รอตรวจ')
    expect(statusLabel(rows[3], TODAY)).toBe('ตรวจแล้ว ได้ 0/10')
    expect(statusLabel(rows[4], TODAY)).toBe('ได้รับการยกเว้น')
    expect(statusReply(rows, TODAY).text).toContain('รายงานกลุ่ม — ส่งแล้ว รอตรวจ')
  })

  it('due: only upcoming unsent work, overdue counted separately', () => {
    const text = dueReply(rows, TODAY).text
    expect(text).toContain('แบบฝึกหัดภูมิศาสตร์ — ส่ง 24 ธ.ค.')
    expect(text).not.toContain('ใบงานเศรษฐศาสตร์')
    expect(text).toContain('มีงานเกินกำหนดอีก 1 รายการ')
  })

  it('scores: per subject from scored work only; a missing score is never 0', () => {
    const text = scoresReply([A({ score: 8, max_score: 10 }), A({ score: null, status: 'submitted' }), A({ subject_name: 'ไทย' })], 2).text
    expect(text).toContain('สังคมศึกษา (ม.5/1): 8/10 คะแนน (ตรวจแล้ว 1 งาน) · รอตรวจ 1')
    expect(text).not.toContain('ไทย')
    expect(text).toContain('มีผลสอบที่ครูเผยแพร่แล้ว 2 รายการ')
    expect(scoresReply([A({})], 0).text).toBe(NO_DATA)
  })

  it('exam results and announcements', () => {
    const exam = examReply([{ exam_id: 'e', title: 'สอบกลางภาค', exam_type: 'midterm', exam_date: '2026-12-10', subject_name: 'สังคมศึกษา', score: '41.00', max_score: '50.00', version: 2, published_at: '' }], TODAY).text
    expect(exam).toContain('สอบกลางภาค (สังคมศึกษา, กลางภาค · 10 ธ.ค.): 41/50 (ปรับปรุงแล้ว)')
    expect(examReply([], TODAY).text).toContain(NO_DATA)
    const ann = announcementsReply([{ title: 'สอบกลางภาค', body: 'x'.repeat(300), subject_name: 'สังคม', published_at: '2026-12-18T01:00:00Z', pinned: true }], TODAY).text
    expect(ann).toContain('📌 สอบกลางภาค')
    expect(ann).toContain('…')
    expect(announcementsReply([], TODAY).text).toContain(NO_DATA)
  })

  it('dates: Bangkok day, Thai months, Buddhist year when not this year', () => {
    expect(bangkokToday(new Date('2026-12-18T18:30:00Z'))).toBe('2026-12-19')
    expect(thaiDate('2027-01-05', TODAY)).toBe('5 ม.ค. 2570')
  })

  it('score notice: with or without the score', () => {
    const n = { title: 'สอบกลางภาค', subject_name: 'สังคม', score: 41, max_score: 50, version: 1 }
    expect(scoreNotice(n, true).text).toContain('คะแนนของคุณ: 41 / 50')
    expect(scoreNotice(n, false).text).not.toContain('41')
    expect(scoreNotice({ ...n, version: 2 }, true).text).toContain('ปรับปรุงผลสอบ')
  })
})

// ---------- webhook core with a fake database and LINE ----------

function fakeDeps(opts: { linked?: boolean; forward?: boolean | 'fail'; seen?: Set<string>; linkOutcome?: string; failRpc?: string } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const replies: { token: string; texts: string[] }[] = []
  const forwarded: LineEvent[] = []
  const logs: string[] = []
  const seen = opts.seen ?? new Set<string>()
  let linked = opts.linked ?? false
  const deps: BridgeDeps = {
    rpc: async (fn, args) => {
      calls.push({ fn, args })
      if (fn === opts.failRpc) throw Object.assign(new Error('boom'), { code: '57014' })
      switch (fn) {
        case 'line_record_event':
          if (seen.has(String(args.p_event_id))) return false
          seen.add(String(args.p_event_id))
          return true
        case 'line_me':
          return linked ? [{ student_id: 's-a', first_name: 'เอ' }] : []
        case 'line_link_student': {
          const outcome = opts.linkOutcome ?? (args.p_student_code === '69060001' ? 'linked' : 'invalid')
          if (outcome === 'linked') linked = true
          return [{ outcome, first_name: outcome === 'linked' ? 'เอ' : null }]
        }
        case 'line_unlink':
          linked = false
          return true
        case 'line_my_assignments':
          return [A({ title: 'ใบงาน', due_date: '2026-12-20' })]
        case 'line_my_exam_results':
          return []
        case 'line_my_announcements':
          return []
        default:
          return null
      }
    },
    reply: async (token, messages) => {
      replies.push({ token, texts: messages.map((m) => m.text) })
    },
    forwardToHermes: opts.forward
      ? async (event) => {
          forwarded.push(event)
          return opts.forward !== 'fail'
        }
      : null,
    now: () => NOW,
    log: (l) => logs.push(l),
  }
  return { deps, calls, replies, forwarded, logs, isLinked: () => linked }
}

let seq = 0
const ev = (o: Partial<LineEvent>): LineEvent => ({
  type: 'message',
  mode: 'active',
  webhookEventId: `01H${++seq}`,
  replyToken: `rt-${seq}`,
  source: { type: 'user', userId: USER_A },
  message: { type: 'text', text: 'เมนู' },
  ...o,
})
const text = (t: string, o: Partial<LineEvent> = {}) => ev({ message: { type: 'text', text: t }, ...o })

describe('webhook: linking', () => {
  it('follow → asks for the code; a correct code links; the next message needs no code', async () => {
    const f = fakeDeps()
    expect(await handleEvent(ev({ type: 'follow' }), f.deps)).toBe('welcome')
    expect(f.replies[0].texts[0]).toBe(TEXT.welcome)
    expect(await handleEvent(text('69060001'), f.deps)).toBe('linked')
    expect(f.replies[1].texts[0]).toBe(TEXT.linked)
    expect(await handleEvent(text('งานค้างของฉัน'), f.deps)).toBe('answered:pending')
    expect(f.calls.filter((c) => c.fn === 'line_link_student')).toHaveLength(1)
  })

  it('wrong, empty-looking and non-code messages: one generic answer, never "not found"', async () => {
    const f = fakeDeps()
    expect(await handleEvent(text('00000000'), f.deps)).toBe('link_invalid')
    expect(f.replies[0].texts[0]).toBe(TEXT.invalid)
    expect(await handleEvent(text('สวัสดีครับ'), f.deps)).toBe('ask_code')
    expect(await handleEvent(text('   '), f.deps)).toBe('ask_code')
    expect(f.calls.filter((c) => c.fn === 'line_link_student')).toHaveLength(1)
  })

  it('locked and busy answers', async () => {
    expect(await handleEvent(text('69060001'), fakeDeps({ linkOutcome: 'locked' }).deps)).toBe('link_locked')
    expect(await handleEvent(text('69060001'), fakeDeps({ linkOutcome: 'busy' }).deps)).toBe('link_busy')
  })

  it('follow when already linked → welcome back, no code asked', async () => {
    const f = fakeDeps({ linked: true })
    expect(await handleEvent(ev({ type: 'follow' }), f.deps)).toBe('welcome_back')
    expect(f.replies[0].texts[0]).toContain('ยินดีต้อนรับกลับครับ คุณเอ')
  })

  it('unfollow unlinks (no reply possible); "ยกเลิกการเชื่อมต่อ" unlinks and says so', async () => {
    const f = fakeDeps({ linked: true })
    expect(await handleEvent(ev({ type: 'unfollow', replyToken: undefined }), f.deps)).toBe('unfollowed')
    expect(f.calls.find((c) => c.fn === 'line_unlink')?.args).toEqual({ p_line_user_id: USER_A, p_reason: 'unfollow' })
    const g = fakeDeps({ linked: true })
    await handleEvent(text('ยกเลิกการเชื่อมต่อ'), g.deps)
    expect(g.replies[0].texts[0]).toBe(TEXT.unlinked)
    expect(g.isLinked()).toBe(false)
  })
})

describe('webhook: security', () => {
  it('the same event twice → handled once, one reply', async () => {
    const f = fakeDeps({ linked: true })
    const e = text('งานค้าง')
    expect(await handleEvent(e, f.deps)).toBe('answered:pending')
    expect(await handleEvent({ ...e, deliveryContext: { isRedelivery: true } }, f.deps)).toBe('duplicate')
    expect(f.replies).toHaveLength(1)
  })

  it('a student code or id typed in a message never selects another student: reads use only the event user id', async () => {
    const f = fakeDeps({ linked: true })
    await handleEvent(text('คะแนนของ 69060002 student_id=99999993-0000-0000-0000-000000006002'), f.deps)
    const reads = f.calls.filter((c) => c.fn.startsWith('line_my_'))
    expect(reads.length).toBeGreaterThan(0)
    for (const c of reads) expect(Object.values(c.args)).toEqual(expect.arrayContaining([USER_A]))
    for (const c of reads) expect(JSON.stringify(c.args)).not.toContain('69060002')
  })

  it('standby mode, group/room sources and events without an id are not answered', async () => {
    const f = fakeDeps({ linked: true })
    expect(await handleEvent(text('เมนู', { mode: 'standby' }), f.deps)).toBe('standby')
    expect(await handleEvent(text('เมนู', { source: { type: 'group', groupId: 'C1', userId: USER_A } }), f.deps)).toBe('non_user_source')
    expect(await handleEvent(text('เมนู', { webhookEventId: '' }), f.deps)).toBe('ignored')
    expect(f.replies).toHaveLength(0)
  })

  it('an unlinked user reads nothing', async () => {
    const f = fakeDeps()
    await handleEvent(text('คะแนนของฉัน'), f.deps)
    expect(f.calls.some((c) => c.fn.startsWith('line_my_'))).toBe(false)
  })

  it('errors: generic reply, the log holds no text, code or LINE id', async () => {
    const f = fakeDeps({ linked: true, failRpc: 'line_my_assignments' })
    expect(await handleEvent(text('งานค้าง 69060001'), f.deps)).toBe('error')
    expect(f.replies[0].texts[0]).toBe(TEXT.error)
    expect(f.logs.join(' ')).not.toMatch(/69060001|งานค้าง|U[0-9a-f]{32}/)
  })
})

describe('webhook: AI routing', () => {
  it('a general question of a linked student goes to Hermes, which replies itself', async () => {
    const f = fakeDeps({ linked: true, forward: true })
    expect(await handleEvent(text('ช่วยอธิบายการสังเคราะห์แสง'), f.deps)).toBe('forwarded')
    expect(f.forwarded).toHaveLength(1)
    expect(f.replies).toHaveLength(0)
  })

  it('ClassN topics never go to the AI; unlinked users never reach the AI', async () => {
    const f = fakeDeps({ linked: true, forward: true })
    await handleEvent(text('คะแนนของฉัน'), f.deps)
    await handleEvent(text('ขาดเรียนกี่ครั้ง'), f.deps)
    expect(f.forwarded).toHaveLength(0)
    const g = fakeDeps({ forward: true })
    await handleEvent(text('ช่วยอธิบายการสังเคราะห์แสง'), g.deps)
    expect(g.forwarded).toHaveLength(0)
  })

  it('a linked student typing a number (e.g. another student\'s code) never reaches the AI', async () => {
    const f = fakeDeps({ linked: true, forward: true })
    await handleEvent(text('69060002'), f.deps)
    await handleEvent(text('6906 0002'), f.deps)
    expect(f.forwarded).toHaveLength(0)
    expect(f.replies[0].texts[0]).toBe(TEXT.alreadyLinked)
    expect(f.calls.some((c) => c.fn === 'line_link_student')).toBe(false)
  })

  it('AI not configured → says so; Hermes unreachable → apologises', async () => {
    const f = fakeDeps({ linked: true })
    await handleEvent(text('ช่วยอธิบายการสังเคราะห์แสง'), f.deps)
    expect(f.replies[0].texts[0]).toBe(TEXT.aiOff)
    const g = fakeDeps({ linked: true, forward: 'fail' })
    await handleEvent(text('ช่วยอธิบายการสังเคราะห์แสง'), g.deps)
    expect(g.replies[0].texts[0]).toBe(TEXT.aiUnavailable)
  })

  it('postbacks (Hermes "get answer") go to Hermes only for linked students', async () => {
    const f = fakeDeps({ linked: true, forward: true })
    expect(await handleEvent(ev({ type: 'postback', postback: { data: 'x' } }), f.deps)).toBe('forwarded')
    const g = fakeDeps({ forward: true })
    expect(await handleEvent(ev({ type: 'postback', postback: { data: 'x' } }), g.deps)).toBe('ignored')
  })

  it('handleWebhook processes every event and never throws', async () => {
    const f = fakeDeps({ linked: true })
    const out = await handleWebhook([text('เมนู'), { bad: true }, text('ประกาศล่าสุด')], f.deps)
    expect(out).toEqual(['answered:menu', 'ignored', 'answered:announcements'])
  })
})

describe('score notices', () => {
  it('classifies LINE push results', () => {
    expect(classifyPush(200)).toEqual({ ok: true })
    expect(classifyPush(409)).toEqual({ ok: true })
    expect(classifyPush(429).retryable).toBe(true)
    expect(classifyPush(503).retryable).toBe(true)
    expect(classifyPush(400).retryable).toBe(false)
  })

  it('pushes each claimed notice with its id as the retry key and records each result', async () => {
    const notices: ClaimedNotice[] = [
      { outbox_id: 'o1', line_user_id: USER_A, attempt: 1, title: 'สอบ', subject_name: 'สังคม', score: 41, max_score: 50, version: 1 },
      { outbox_id: 'o2', line_user_id: 'U' + 'b'.repeat(32), attempt: 1, title: 'สอบ', subject_name: 'สังคม', score: 37, max_score: 50, version: 1 },
      { outbox_id: 'o3', line_user_id: 'U' + 'c'.repeat(32), attempt: 5, title: 'สอบ', subject_name: 'สังคม', score: 9, max_score: 50, version: 1 },
    ]
    const results: Record<string, unknown>[] = []
    const pushes: { to: string; key: string; text: string }[] = []
    const summary = await dispatchNotices({
      rpc: async (fn, args) => {
        if (fn === 'line_outbox_claim') return notices
        results.push(args)
        return args.p_ok ? 'sent' : args.p_outbox_id === 'o2' ? 'pending' : 'failed'
      },
      push: async (to, messages, key) => {
        pushes.push({ to, key, text: messages[0].text })
        if (key === 'o2') return classifyPush(503)
        if (key === 'o3') throw new Error('network down')
        return classifyPush(200)
      },
      includeScore: true,
      log: () => undefined,
    })
    expect(summary).toEqual({ claimed: 3, sent: 1, retry: 1, failed: 1 })
    expect(pushes.map((p) => p.key)).toEqual(['o1', 'o2', 'o3'])
    expect(pushes[0].text).toContain('41 / 50')
    expect(results[1]).toMatchObject({ p_ok: false, p_error: 'http_503', p_retryable: true })
    expect(results[2]).toMatchObject({ p_ok: false, p_error: 'network', p_retryable: true })
  })
})

describe('score notices: batching', () => {
  it('claims again while full batches come back, stops at a short batch, never loops on retries', async () => {
    const queue = Array.from({ length: 45 }, (_, i) => ({ outbox_id: `o${i}`, line_user_id: USER_A, attempt: 1, title: 't', subject_name: 's', score: 1, max_score: 2, version: 1 }))
    let claims = 0
    const summary = await dispatchNotices({
      rpc: async (fn, args) => {
        if (fn === 'line_outbox_claim') { claims += 1; return queue.splice(0, Number(args.p_limit)) }
        return 'sent'
      },
      push: async () => classifyPush(200),
      includeScore: true,
      log: () => undefined,
    })
    expect(claims).toBe(3)
    expect(summary).toEqual({ claimed: 45, sent: 45, retry: 0, failed: 0 })
  })

  it('at most maxBatches claims per call', async () => {
    let claims = 0
    await dispatchNotices({
      rpc: async (fn) => {
        if (fn === 'line_outbox_claim') { claims += 1; return Array.from({ length: 20 }, (_, i) => ({ outbox_id: `x${claims}-${i}`, line_user_id: USER_A, attempt: 1, title: 't', subject_name: 's', score: 1, max_score: 2, version: 1 })) }
        return 'pending'
      },
      push: async () => classifyPush(503),
      includeScore: true,
      log: () => undefined,
    })
    expect(claims).toBe(5)
  })
})

describe('source guards', () => {
  const webhook = readFileSync(new URL('../../supabase/functions/line-webhook/index.ts', import.meta.url), 'utf-8')
  const notify = readFileSync(new URL('../../supabase/functions/line-notify/index.ts', import.meta.url), 'utf-8')
  const shared = ['bridge.ts', 'notify.ts', 'messages.ts', 'client.ts', 'intents.ts', 'signature.ts'].map((f) =>
    readFileSync(new URL(`../../supabase/functions/_shared/line/${f}`, import.meta.url), 'utf-8'),
  )

  it('the webhook verifies the LINE signature before it touches the database', () => {
    expect(webhook.indexOf('verifyLineSignature(raw')).toBeGreaterThan(-1)
    expect(webhook.indexOf('verifyLineSignature(raw')).toBeLessThan(webhook.indexOf('createAdminClient()'))
    expect(webhook).toMatch(/return new Response\('invalid signature', \{ status: 401 \}\)/)
  })

  it('line-notify requires its own secret (≥ 32 chars, constant-time) before anything else', () => {
    expect(notify.indexOf('safeEqual(given, secret)')).toBeLessThan(notify.indexOf('createAdminClient()'))
    expect(notify).toContain('secret.length < 32')
  })

  it('both functions honour the LINE_BRIDGE_ENABLED kill switch', () => {
    expect(webhook).toContain("env('LINE_BRIDGE_ENABLED') !== 'true'")
    expect(notify).toContain("env('LINE_BRIDGE_ENABLED') !== 'true'")
  })

  it('no console.log anywhere; the database is reached only through line_* functions', () => {
    for (const src of [webhook, notify, ...shared]) expect(src).not.toMatch(/console\.log\(/)
    const rpcNames = [...shared.join('\n').matchAll(/rpc\('([a-z_]+)'/g)].map((m) => m[1])
    expect(rpcNames.length).toBeGreaterThan(5)
    for (const n of rpcNames) expect(n.startsWith('line_')).toBe(true)
    for (const src of [webhook, notify, ...shared]) expect(src).not.toMatch(/\.from\(['"]/)
  })

  it('Hermes is forwarded to over https only (http is a local-test switch)', () => {
    expect(webhook).toContain("forwardUrl.startsWith('https://')")
  })
})
