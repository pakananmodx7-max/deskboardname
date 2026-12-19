// LINE webhook core: one verified LINE event in, at most one reply out. Pure logic with injected I/O,
// so every rule is unit-tested without LINE or a database.
//
// Rules
//   * The student is ALWAYS found from the LINE user id via the server-side link (rpc line_me);
//     nothing in a message can name another student.
//   * ClassN data questions are answered from the database here — never by the AI.
//   * Only a LINE-linked student's general question (no ClassN topic) is forwarded to the Hermes LINE
//     adapter, which then answers with the event's reply token itself. Hermes gets the question text and
//     the LINE user id it must reply to — no student id, code, score or other ClassN data.
//   * Each webhookEventId is handled once (LINE may redeliver).
//   * Logs carry event types and outcome codes only — never message text, codes or LINE ids.

import { detectIntent, looksLikeStudentCode, type Intent } from './intents.ts'
import {
  announcementsReply,
  bangkokToday,
  dueReply,
  examReply,
  pendingReply,
  plain,
  scoresReply,
  statusReply,
  TEXT,
  welcomeBack,
  withMenu,
  type AnnouncementRow,
  type AssignmentRow,
  type ExamResultRow,
  type LineTextMessage,
} from './messages.ts'

// deno-lint-ignore no-explicit-any
export type LineEvent = Record<string, any>

export interface BridgeDeps {
  /** Calls a service-role database function; resolves to its rows/value, throws on error. */
  rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>
  reply: (replyToken: string, messages: LineTextMessage[]) => Promise<void>
  /** Hands one event to the Hermes LINE adapter; null when the AI is not configured. */
  forwardToHermes: ((event: LineEvent) => Promise<boolean>) | null
  now: () => Date
  log: (line: string) => void
}

export type Outcome =
  | 'duplicate'
  | 'ignored'
  | 'standby'
  | 'non_user_source'
  | 'unfollowed'
  | 'welcome'
  | 'welcome_back'
  | 'linked'
  | 'link_invalid'
  | 'link_locked'
  | 'link_busy'
  | 'ask_code'
  | 'forwarded'
  | 'error'
  | `answered:${Intent}`

const LINE_USER = /^U[0-9a-f]{32}$/

export async function handleEvent(event: LineEvent, deps: BridgeDeps): Promise<Outcome> {
  const type = String(event?.type ?? '')
  const eventId = String(event?.webhookEventId ?? '')
  if (!eventId) return 'ignored'
  if (event.mode === 'standby') return 'standby'

  const isNew = (await deps.rpc('line_record_event', { p_event_id: eventId, p_event_type: type })) === true
  if (!isNew) return 'duplicate'

  const source = event.source ?? {}
  const userId = String(source.userId ?? '')
  if (source.type !== 'user' || !LINE_USER.test(userId)) return 'non_user_source'
  const replyToken = typeof event.replyToken === 'string' ? event.replyToken : ''
  const send = async (messages: LineTextMessage[]) => {
    if (replyToken) await deps.reply(replyToken, messages)
  }

  try {
    if (type === 'unfollow') {
      await deps.rpc('line_unlink', { p_line_user_id: userId, p_reason: 'unfollow' })
      return 'unfollowed'
    }

    const me = firstRow<{ student_id: string; first_name: string }>(await deps.rpc('line_me', { p_line_user_id: userId }))

    if (type === 'follow') {
      if (me) {
        await send([welcomeBack(me.first_name)])
        return 'welcome_back'
      }
      await send([plain(TEXT.welcome)])
      return 'welcome'
    }

    if (type === 'postback') {
      // ours never use postbacks; Hermes's "get answer" button does → it belongs to Hermes
      if (me && deps.forwardToHermes && (await deps.forwardToHermes(event))) return 'forwarded'
      return 'ignored'
    }

    if (type !== 'message') return 'ignored'

    if (event.message?.type !== 'text') {
      await send([me ? withMenu(TEXT.nonText) : plain(TEXT.askCode)])
      return me ? 'answered:menu' : 'ask_code'
    }
    const text = String(event.message.text ?? '')

    if (!me) return await linkOrAsk(userId, text, send, deps)

    const intent = detectIntent(text)
    const today = bangkokToday(deps.now())
    // a number typed by an already linked student (often a student code): never sent to the AI
    if (intent === 'general' && /^[0-9\s-]{4,}$/.test(text.trim())) {
      await send([withMenu(TEXT.alreadyLinked)])
      return 'answered:menu'
    }
    switch (intent) {
      case 'menu':
        await send([withMenu(`สวัสดีครับ คุณ${me.first_name} 👋\n${TEXT.menu}`)])
        break
      case 'help':
        await send([withMenu(TEXT.help)])
        break
      case 'pending':
      case 'due':
      case 'status': {
        const rows = (await deps.rpc('line_my_assignments', { p_line_user_id: userId })) as AssignmentRow[]
        await deps.rpc('line_audit_read', { p_line_user_id: userId, p_what: intent })
        await send([intent === 'pending' ? pendingReply(rows, today) : intent === 'due' ? dueReply(rows, today) : statusReply(rows, today)])
        break
      }
      case 'scores': {
        const rows = (await deps.rpc('line_my_assignments', { p_line_user_id: userId })) as AssignmentRow[]
        const exams = (await deps.rpc('line_my_exam_results', { p_line_user_id: userId })) as ExamResultRow[]
        await deps.rpc('line_audit_read', { p_line_user_id: userId, p_what: 'scores' })
        await send([scoresReply(rows, exams.length)])
        break
      }
      case 'exam_scores': {
        const exams = (await deps.rpc('line_my_exam_results', { p_line_user_id: userId })) as ExamResultRow[]
        await deps.rpc('line_audit_read', { p_line_user_id: userId, p_what: 'exam_scores' })
        await send([examReply(exams, today)])
        break
      }
      case 'announcements': {
        const rows = (await deps.rpc('line_my_announcements', { p_line_user_id: userId, p_limit: 5 })) as AnnouncementRow[]
        await deps.rpc('line_audit_read', { p_line_user_id: userId, p_what: 'announcements' })
        await send([announcementsReply(rows, today)])
        break
      }
      case 'unlink': {
        const done = (await deps.rpc('line_unlink', { p_line_user_id: userId, p_reason: 'student_request' })) === true
        await send([plain(done ? TEXT.unlinked : TEXT.notLinkedNothingToUnlink)])
        break
      }
      case 'ask_ai':
        await send([plain(deps.forwardToHermes ? TEXT.askAi : TEXT.aiOff)])
        break
      case 'classn_other':
        await send([withMenu(TEXT.classnOther)])
        break
      case 'general': {
        if (!deps.forwardToHermes) {
          await send([withMenu(TEXT.aiOff)])
          break
        }
        if (await deps.forwardToHermes(event)) return 'forwarded'
        await send([withMenu(TEXT.aiUnavailable)])
        break
      }
    }
    return `answered:${intent}`
  } catch (err) {
    deps.log(`line event failed: type=${type} reason=${errorCode(err)}`)
    try {
      await send([plain(TEXT.error)])
    } catch {
      /* the reply token may be spent; nothing else to do */
    }
    return 'error'
  }
}

async function linkOrAsk(userId: string, text: string, send: (m: LineTextMessage[]) => Promise<void>, deps: BridgeDeps): Promise<Outcome> {
  if (!looksLikeStudentCode(text)) {
    await send([plain(TEXT.askCode)])
    return 'ask_code'
  }
  const res = firstRow<{ outcome: string; first_name: string | null }>(
    await deps.rpc('line_link_student', { p_line_user_id: userId, p_student_code: text }),
  )
  switch (res?.outcome) {
    case 'linked':
    case 'already_linked':
      await send([withMenu(TEXT.linked)])
      return 'linked'
    case 'locked':
      await send([plain(TEXT.locked)])
      return 'link_locked'
    case 'busy':
      await send([plain(TEXT.busy)])
      return 'link_busy'
    default:
      await send([plain(TEXT.invalid)])
      return 'link_invalid'
  }
}

function firstRow<T>(value: unknown): T | null {
  if (Array.isArray(value)) return (value[0] as T) ?? null
  return (value as T) ?? null
}

function errorCode(err: unknown): string {
  const code = (err as { code?: unknown })?.code
  return typeof code === 'string' ? code.slice(0, 20) : (err as Error)?.name ?? 'unknown'
}

/** Handles every event of one webhook delivery, in order, never throwing. */
export async function handleWebhook(events: LineEvent[], deps: BridgeDeps): Promise<Outcome[]> {
  const out: Outcome[] = []
  for (const event of events) {
    try {
      out.push(await handleEvent(event, deps))
    } catch (err) {
      deps.log(`line event failed before handling: reason=${errorCode(err)}`)
      out.push('error')
    }
  }
  return out
}
