#!/usr/bin/env node
/**
 * A stand-in for "Hermes + its model" on the local stack — DEV ONLY.
 *
 * It serves the same local chat API shape the worker's `api` adapter speaks
 * (GET /v1/models, POST /v1/chat/completions) and, like the real runtime on
 * the VPS, it calls Class N through hermes-agent with ITS OWN connection
 * token (cna_…) and Telegram id — never with the job's identity.
 *
 * There is no model here. A handful of fixed patterns turn a Thai request
 * into tool calls, so the whole path
 *   web → gateway → queue → worker → runtime API → hermes-agent → proposal
 * runs for real without a paid model call. What a real model would decide
 * is NOT tested by this file.
 *
 * Reads <state>/fake-hermes.json { agentUrl, apikey, token, telegramId } on
 * every request (the test writes it after linking a connection) and appends
 * what it was asked to <state>/fake-hermes-log.jsonl.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'

import { secretary } from './fake-author.mjs'

const STATE = process.env.HERMES_STACK_STATE ?? '/tmp/classn-hermes-stack'
const PORT = Number(process.env.FAKE_HERMES_PORT ?? 54997)

const between = (text, open, close) => {
  const i = text.indexOf(open)
  const j = text.indexOf(close, i + open.length)
  return i >= 0 && j > i ? text.slice(i + open.length, j).trim() : ''
}
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10)
const hour = (n) => `${String(Number(n)).padStart(2, '0')}:00`

async function callTool(tool, args) {
  const link = JSON.parse(readFileSync(`${STATE}/fake-hermes.json`, 'utf8'))
  const res = await fetch(link.agentUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: link.apikey, Authorization: `Bearer ${link.token}`, 'X-Telegram-User-Id': String(link.telegramId) },
    body: JSON.stringify({ action: 'call', tool, args }),
  })
  return (await res.json().catch(() => null)) ?? { ok: false, error: { code: 'no_reply' } }
}
const proposed = (r, what) =>
  r.status === 'pending_approval' ? `เสนอ${what}แล้ว รอคุณอนุมัติในแผงนี้ (ยังไม่ได้บันทึก)` : `ยังเสนอ${what}ไม่ได้: ${r.error?.message ?? r.error?.code ?? r.status ?? 'ไม่ทราบสาเหตุ'}`

async function answer(prompt, signal, sessionKey) {
  const request = prompt.slice(prompt.lastIndexOf('คำขอของครู:') + 'คำขอของครู:'.length).trim()
  let context = {}
  try {
    context = JSON.parse(between(prompt, '<<<PAGE_CONTEXT', 'PAGE_CONTEXT>>>') || '{}')
  } catch {
    context = {}
  }
  const today = (prompt.match(/วันนี้: (\d{4}-\d{2}-\d{2})/) ?? [])[1] ?? new Date().toISOString().slice(0, 10)

  if (request.includes('/slow')) {
    await new Promise((resolve, reject) => {
      const t = setTimeout(resolve, 30_000)
      signal.addEventListener('abort', () => (clearTimeout(t), reject(new Error('aborted'))))
    })
    return 'เสร็จ (ช้า)'
  }
  // what the real runtime does when its provider refuses: HTTP 200, the error as the "answer"
  if (request.includes('/cap')) return 'API call failed after 3 retries: HTTP 429: Your project has exceeded its monthly spending cap.'
  if (request.includes('/ratelimit')) return '⚠️ Error: API call failed after 3 retries: HTTP 429 RESOURCE_EXHAUSTED rate limit'
  if (request.includes('/fail')) throw Object.assign(new Error('runtime refused'), { status: 400 })

  // secretary work (plan with committees, adjust in conversation, create, put the content in): fake-author.mjs
  const secretarial = await secretary({ request, context, sessionKey, callTool })
  if (secretarial !== null) return secretarial

  // a new document: find the template, propose a draft at once — no questions first, the school data comes from the registry
  if (/^ทำ(คำสั่ง|บันทึกข้อความ)/.test(request)) {
    const category = request.includes('บันทึกข้อความ') ? 'memo' : 'official_order'
    const found = await callTool('search_templates', { category })
    const template = (found.data?.templates ?? []).find((t) => t.usable)
    if (!template) return 'ยังไม่พบแม่แบบที่ใช้ได้สำหรับเอกสารนี้'
    const title = request.replace(/^ทำ/, '').trim().slice(0, 120)
    return proposed(await callTool('create_document_from_template', { templateVersionId: template.templateVersionId, title }), `ฉบับร่าง "${title}" จากแม่แบบ ${template.name}`)
  }

  // a whole exam / lesson plan: the text the teacher pasted goes into ONE prebuilt intent; the Studio's parser does the rest
  const whole = request.match(/^(สร้างข้อสอบ|สร้างแผนการสอน)[^\n]*\n([\s\S]+)$/)
  if (whole) {
    if (!context.documentId) return 'ยังไม่ได้เปิดเอกสารครับ เปิดเอกสารที่ต้องการก่อน'
    const outline = await callTool('get_document_outline', { documentId: context.documentId })
    if (!outline.ok) return `อ่านเอกสารนี้ไม่ได้: ${outline.error?.message ?? outline.error?.code}`
    const exam = whole[1] === 'สร้างข้อสอบ'
    const r = await callTool('propose_document_intent', {
      documentId: outline.data.documentId, baseSeq: outline.data.headSeq, summary: exam ? 'สร้างข้อสอบจากข้อความที่ครูให้' : 'สร้างแผนการสอนจากข้อความที่ครูให้',
      intent: exam ? 'exam.import_text' : 'lesson.import_text', params: exam ? { text: whole[2], mode: 'replace' } : { text: whole[2], mode: 'replace' },
    })
    return r.ok ? `เสนอ${exam ? 'ข้อสอบ' : 'แผนการสอน'}ใน **${outline.data.title}** แล้ว เปิดแผงข้อเสนอในเอกสารเพื่อดูและกดยอมรับ (เอกสารยังไม่เปลี่ยน)` : `เสนอไม่ได้: ${r.error?.message ?? r.error?.code}`
  }

  // documents (Phase 6D): the document that is open comes from the page context — an id, never its text
  if (/เอกสารนี้|วันที่เป็น|เลื่อนปี/.test(request)) {
    if (!context.documentId) return 'ยังไม่ได้เปิดเอกสารครับ เปิดเอกสารที่ต้องการก่อน'
    const outline = await callTool('get_document_outline', { documentId: context.documentId })
    if (!outline.ok) return `อ่านเอกสารนี้ไม่ได้: ${outline.error?.message ?? outline.error?.code}`
    const d = outline.data
    if (/ทำฉบับ/.test(request)) {
      const year = (request.match(/(25\d\d)/) ?? [])[1] ?? ''
      return proposed(await callTool('reuse_document', { sourceDocumentId: d.documentId, title: `${d.title} (ฉบับปี ${year})`.trim() }), `ฉบับร่างใหม่จาก "${d.title}"`)
    }
    // a prebuilt intent: the runtime names the builder, the Studio compiles it — no commands are written here
    if (/เลื่อนปี/.test(request)) {
      const r = await callTool('propose_document_intent', { documentId: d.documentId, baseSeq: d.headSeq, summary: 'เลื่อนปีในเอกสารไปปีถัดไป', intent: 'change_year', params: { delta: 1 } })
      return r.ok ? `เสนอเลื่อนปีใน **${d.title}** แล้ว เปิดแผงข้อเสนอในเอกสารเพื่อดูก่อน/หลังและกดยอมรับ (เอกสารยังไม่เปลี่ยน)` : `เสนอแก้ไขไม่ได้: ${r.error?.message ?? r.error?.code}`
    }
    if (/วันที่เป็น/.test(request)) {
      const r = await callTool('propose_document_changes', { documentId: d.documentId, baseSeq: d.headSeq, summary: 'เปลี่ยนวันที่เป็น 24 มิถุนายน 2569', commands: [{ type: 'set_field', path: ['order_date'], value: '2026-06-24' }] })
      return r.ok ? `เสนอแก้วันที่ใน **${d.title}** แล้ว เปิดแผงข้อเสนอในเอกสารเพื่อดูก่อน/หลังและกดยอมรับ (เอกสารยังไม่เปลี่ยน)` : `เสนอแก้ไขไม่ได้: ${r.error?.message ?? r.error?.code}`
    }
    return `**${d.title}** — ${d.statusLabel} · revision ${d.headSeq} · ${d.fields.length} ช่อง (${d.fields.map((x) => x.path).join(', ')})`
  }
  if (/กี่ห้อง|ห้องเรียนทั้งหมด/.test(request)) {
    const r = await callTool('list_classrooms', {})
    const rooms = r.data?.classrooms ?? r.data ?? []
    return Array.isArray(rooms) ? `คุณมีห้องเรียน ${rooms.length} ห้อง: ${rooms.map((c) => c.name ?? c.classroomName).join(', ')}` : `อ่านห้องเรียนไม่ได้: ${r.error?.code ?? ''}`
  }
  if (/ห้องนี้|ห้องเรียนนี้/.test(request)) {
    if (!context.classroomId) return 'หมายถึงห้องไหนครับ (ยังไม่ได้เปิดหน้าห้องเรียน)'
    const r = await callTool('get_classroom_summary', { classroomId: context.classroomId })
    return r.ok ? `สรุป **${r.data?.classroomName ?? 'ห้องนี้'}**: นักเรียน ${r.data?.studentCount ?? '?'} คน` : `อ่านข้อมูลห้องนี้ไม่ได้: ${r.error?.message ?? r.error?.code}`
  }
  if (/ประชุม|นัดหมาย|กิจกรรม/.test(request) && /เพิ่ม|พรุ่งนี้|วันที่|ลงปฏิทิน/.test(request)) {
    const hours = [...request.matchAll(/(\d{1,2})\s*โมง/g)].map((m) => m[1])
    const title = (request.match(/(ประชุม[^\s\d]*|นัดหมาย[^\s\d]*|กิจกรรม[^\s\d]*)/) ?? [])[1] ?? 'นัดหมาย'
    const args = { title, date: /พรุ่งนี้/.test(request) ? addDays(today, 1) : today, ...(hours[0] ? { startTime: hour(hours[0]) } : {}), ...(hours[1] ? { endTime: hour(hours[1]) } : {}) }
    return proposed(await callTool('create_calendar_event', args), `นัดหมาย "${title}" วันที่ ${args.date}`)
  }
  if (/เพิ่มงาน|สร้างงาน/.test(request)) {
    const title = request.replace(/.*(เพิ่มงาน|สร้างงาน)\s*/, '').trim() || 'งานใหม่'
    return proposed(await callTool('create_personal_task', { title }), `งาน "${title}"`)
  }
  if (/โน้ต|จดไว้/.test(request)) {
    const body = request.replace(/.*(เพิ่มโน้ต|โน้ต|จดไว้)(ว่า)?\s*/, '').trim() || request
    return proposed(await callTool('create_note', { body }), 'โน้ต')
  }
  if (/kanban|กระดาน/i.test(request)) {
    const r = await callTool('list_kanban_cards', {})
    const cols = r.data?.columns ?? []
    if (/ย้าย|เสร็จ/.test(request)) {
      // the card the teacher has open, otherwise the first one that is not started
      const taskId = context.selectedTaskId ?? cols.find((c) => c.status === 'todo')?.cards?.[0]?.id
      if (!taskId) return 'ไม่พบการ์ดที่จะย้าย'
      return proposed(await callTool('move_kanban_card', { taskId, toStatus: 'done' }), 'การย้ายการ์ดไป "เสร็จแล้ว"')
    }
    return r.ok ? `กระดานงาน: ${cols.map((c) => `${c.label ?? c.status} ${c.total ?? c.cards?.length ?? 0}`).join(' · ') || 'ว่าง'}` : `อ่านกระดานไม่ได้: ${r.error?.code}`
  }
  if (/งานค้าง|ยังทำไม่เสร็จ/.test(request)) {
    const r = await callTool('list_my_tasks', {})
    return r.ok ? `งานที่ยังไม่เสร็จ ${r.data?.tasks?.length ?? 0} งาน` : `อ่านงานไม่ได้: ${r.error?.code}`
  }
  return `รับทราบครับ (หน้า: ${context.pageType ?? 'ไม่ทราบ'})\n\n- คำขอ: ${request.slice(0, 200)}`
}

createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  // like the real API server once API_SERVER_KEY is set: no key, no answer
  if (process.env.FAKE_HERMES_KEY && req.headers.authorization !== `Bearer ${process.env.FAKE_HERMES_KEY}`) return send(401, { error: 'unauthorized' })
  if (req.method === 'GET' && req.url === '/v1/models') return send(200, { data: [{ id: 'hermes-agent' }] })
  if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return send(404, { error: 'not found' })
  let raw = ''
  for await (const chunk of req) raw += chunk
  const abort = new AbortController()
  res.on('close', () => {
    if (!res.writableEnded) abort.abort()
  })
  try {
    const body = JSON.parse(raw)
    const prompt = String(body.messages?.at(-1)?.content ?? '')
    appendFileSync(`${STATE}/fake-hermes-log.jsonl`, `${JSON.stringify({ session: req.headers['x-hermes-session-id'] ?? null, auth: req.headers.authorization ? 'bearer' : 'none', model: body.model ?? null, prompt })}\n`)
    const text = await answer(prompt, abort.signal, String(req.headers['x-hermes-session-id'] ?? ''))
    send(200, { model: 'fake-local-runtime', choices: [{ message: { role: 'assistant', content: text } }], usage: { prompt_tokens: Math.ceil(prompt.length / 4), completion_tokens: Math.ceil(text.length / 4) } })
  } catch (err) {
    if (!abort.signal.aborted) send(err.status ?? 500, { error: String(err.message ?? err) })
  }
}).listen(PORT, '127.0.0.1')
