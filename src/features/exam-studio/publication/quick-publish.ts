import { problemText } from '@/features/exam-studio/gradebook/model'
import { formatCents } from '@/features/exam-studio/written-scores/model'

import { fullName, reasonText, type PubDetail, type PubStudent } from './model'

/**
 * One-popup publishing: the system finds (or prepares) the gradebook column of every room, saves the
 * confirmed totals and publishes them; the teacher only answers where a decision is really needed
 * (several matching columns, rooms that cannot take scores) and confirms once. Everything here is a
 * plan for the screen: every rule is checked again on the server (0055, 0056, 0058).
 */

export type Proposal = 'keep' | 'reuse' | 'choose' | 'create' | 'blocked'
export interface ChannelColumn { id: string; label: string; maxScore: number /* hundredths */; linked: boolean; named: boolean; problems: string[] }
export interface ChannelRoom {
  classroomId: string; name: string
  currentColumnId: string | null; currentLabel: string | null; currentProblems: string[] | null
  roomProblems: string[]; columns: ChannelColumn[]
  proposal: Proposal; proposedColumnId: string | null; newLabel: string | null
}
export interface Channels {
  examId: string; title: string; status: string; maxScore: number
  academicYear: string | null; semester: string | null
  subject: { id: string; name: string; code: string | null } | null
  rooms: ChannelRoom[]
}
export type ResolveOutcome = 'kept' | 'used' | 'created' | 'failed'
export interface ResolveRoom { classroomId: string; outcome: ResolveOutcome; columnId: string | null; label: string | null; message: string | null }
export interface ResolveResult { replayed: boolean; counts: Record<ResolveOutcome, number>; rooms: ResolveRoom[] }
export interface ResolveRequest { classroom_id: string; action: 'use' | 'create'; column_id?: string }

/** the teacher's answer for a room with several matching columns: a column id, or a new column */
export type Choice = string | 'new'
export const NEW_COLUMN: Choice = 'new'

/** columns that can take this exam's totals (every 0055 check passes) */
export const usable = (c: ChannelColumn) => c.problems.length === 0
/** the columns offered when the teacher has to choose: the matching ones first, then the other usable ones */
export function choices(room: ChannelRoom): ChannelColumn[] {
  const ok = room.columns.filter(usable)
  return [...ok.filter((c) => c.linked || c.named), ...ok.filter((c) => !c.linked && !c.named)]
}

export type ChannelTone = 'ok' | 'new' | 'ask' | 'blocked'
export interface RoomChannelPlan {
  classroomId: string; name: string
  tone: ChannelTone
  /** what the popup says about the column */
  title: string; detail: string
  /** the current column cannot take the scores (other full marks, computed, …): the plan replaces it */
  mismatch: string | null
  /** what will be sent to resolve_exam_gradebook_channels (null: nothing to change) */
  request: ResolveRequest | null
  /** still waiting for the teacher's choice */
  needsChoice: boolean
}

const maxText = (cents: number) => formatCents(cents)

/** what happens to the column of one room, given the teacher's choice when one is needed */
export function planChannel(room: ChannelRoom, maxScore: number, choice?: Choice): RoomChannelPlan {
  const base = { classroomId: room.classroomId, name: room.name }
  const current = room.columns.find((c) => c.id === room.currentColumnId)
  const mismatch = room.currentColumnId && room.currentProblems && room.currentProblems.length > 0
    ? `ช่องคะแนนไม่ตรงกับรายการสอบ: “${room.currentLabel ?? '–'}” — ${room.currentProblems.map(problemText).join(', ')}`
    : null
  const create = (why: string): RoomChannelPlan => ({
    ...base, tone: 'new', title: 'สร้างช่องคะแนนใหม่', detail: `“${room.newLabel ?? '–'}” คะแนนเต็ม ${maxText(maxScore)} ${why}`.trim(),
    mismatch, request: { classroom_id: room.classroomId, action: 'create' }, needsChoice: false,
  })
  const reuseColumn = (col: ChannelColumn | undefined, id: string, why = ''): RoomChannelPlan => ({
    ...base, tone: 'ok', title: 'ใช้ช่องคะแนนเดิม', detail: `“${col?.label ?? '–'}” คะแนนเต็ม ${col ? maxText(col.maxScore) : '–'}${why}`,
    mismatch, request: { classroom_id: room.classroomId, action: 'use', column_id: id }, needsChoice: false,
  })
  switch (room.proposal) {
    case 'blocked':
      return { ...base, tone: 'blocked', title: 'ห้องนี้บันทึกคะแนนไม่ได้', detail: room.roomProblems.map(problemText).join(', '), mismatch: null, request: null, needsChoice: false }
    case 'keep':
      return { ...base, tone: 'ok', title: 'ใช้ช่องคะแนนเดิม', detail: `“${current?.label ?? room.currentLabel ?? '–'}” คะแนนเต็ม ${current ? maxText(current.maxScore) : maxText(maxScore)}`, mismatch: null, request: null, needsChoice: false }
    case 'reuse': {
      const col = room.columns.find((c) => c.id === room.proposedColumnId)
      return reuseColumn(col, room.proposedColumnId as string, col?.linked ? ' (สร้างไว้สำหรับรายการสอบนี้)' : ' (ชื่อตรงกับรายการสอบ)')
    }
    case 'create':
      return create('(ยังไม่มีช่องของรายการสอบนี้ในห้องนี้)')
    case 'choose': {
      const offered = choices(room)
      if (choice === NEW_COLUMN) return create('(ตามที่เลือก)')
      const col = offered.find((c) => c.id === choice)
      if (col) return reuseColumn(col, col.id, ' (ตามที่เลือก)')
      return {
        ...base, tone: 'ask', title: 'พบช่องซ้ำ เลือกช่องที่จะใช้',
        detail: `มี ${offered.filter((c) => c.linked || c.named).length} ช่องที่ตรงกับรายการสอบ ระบบไม่เลือกให้เอง`,
        mismatch, request: null, needsChoice: true,
      }
    }
  }
}

// ── students ─────────────────────────────────────────────────────────

export type GroupKey = 'publish' | 'republish' | 'already' | 'not_confirmed' | 'absent' | 'gradebook_differs' | 'blocked_room' | 'other'
export const GROUP_LABEL: Record<GroupKey, string> = {
  publish: 'จะบันทึกและเผยแพร่',
  republish: 'คะแนนเปลี่ยน — เผยแพร่ฉบับใหม่แทน',
  already: 'เผยแพร่ไว้แล้ว (ไม่เปลี่ยน)',
  not_confirmed: 'ยังตรวจหรือยืนยันคะแนนไม่ครบ (ยังไม่บันทึก)',
  absent: 'ขาดสอบหรือรอสอบเพิ่ม (ไม่ใช่ 0)',
  gradebook_differs: 'มีคะแนนเดิมในสมุดคะแนนไม่ตรง (ไม่เขียนทับ)',
  blocked_room: 'อยู่ในห้องที่บันทึกคะแนนไม่ได้',
  other: 'ต้องจัดการก่อน',
}
/** the groups the teacher may need to act on, in the order shown */
export const EXCEPTION_GROUPS: GroupKey[] = ['not_confirmed', 'absent', 'gradebook_differs', 'blocked_room', 'other']

/** a confirmed total that is not in the gradebook yet only because the room had no usable column, or was never saved */
const waitingForGradebook = (s: PubStudent) => s.centerStatus === 'REVIEWED' && (s.reason === 'mapping' || s.reason === 'not_in_gradebook')

export function groupOf(s: PubStudent, blockedRooms: ReadonlySet<string>): GroupKey {
  if (s.state === 'ALREADY_PUBLISHED') return 'already'
  if (s.classroomId && blockedRooms.has(s.classroomId)) return 'blocked_room'
  if (s.state === 'READY_TO_PUBLISH') return s.publishedVersion !== null ? 'republish' : 'publish'
  if (waitingForGradebook(s)) return 'publish'
  if (s.reason === 'absent' || s.reason === 'makeup') return 'absent'
  if (s.reason === 'gradebook_differs') return 'gradebook_differs'
  if (s.state === 'PENDING_REVIEW' || s.state === 'INCOMPLETE') return 'not_confirmed'
  return 'other'
}

export interface QuickPlan {
  rooms: RoomChannelPlan[]
  /** rooms whose students take part (not blocked, not waiting for a choice) */
  activeRooms: string[]
  groups: Record<GroupKey, PubStudent[]>
  /** students expected to be saved and published (publish + republish of active rooms) */
  expected: number
  /** a room still needs the teacher's choice */
  waiting: boolean
  /** the teacher is not the room teacher of any room: nothing can be done here */
  nothingToDo: boolean
}

export function buildQuickPlan(channels: Channels, detail: PubDetail, picks: Readonly<Record<string, Choice>>): QuickPlan {
  const rooms = channels.rooms.map((r) => planChannel(r, channels.maxScore, picks[r.classroomId]))
  const blocked = new Set(rooms.filter((r) => r.tone === 'blocked').map((r) => r.classroomId))
  const waitingRooms = new Set(rooms.filter((r) => r.needsChoice).map((r) => r.classroomId))
  const groups = Object.fromEntries((Object.keys(GROUP_LABEL) as GroupKey[]).map((k) => [k, [] as PubStudent[]])) as Record<GroupKey, PubStudent[]>
  for (const s of detail.students) groups[groupOf(s, blocked)].push(s)
  const active = rooms.filter((r) => r.tone !== 'blocked' && !r.needsChoice).map((r) => r.classroomId)
  const inActive = (s: PubStudent) => !!s.classroomId && active.includes(s.classroomId)
  const expected = [...groups.publish, ...groups.republish].filter(inActive).length
  return {
    rooms, activeRooms: active, groups, expected,
    waiting: waitingRooms.size > 0,
    nothingToDo: rooms.every((r) => r.tone === 'blocked'),
  }
}

/** the rooms that need a resolve request (keep needs none) */
export const resolveRequests = (plan: QuickPlan): ResolveRequest[] =>
  plan.rooms.filter((r) => r.request && plan.activeRooms.includes(r.classroomId)).map((r) => r.request as ResolveRequest)

export const studentLine = (s: PubStudent) => `${s.classroomName} · ${s.number ?? '–'}. ${fullName(s)}${s.reason ? ` — ${reasonText(s.reason)}` : ''}`

// ── the run and its result ───────────────────────────────────────────

export type StepKey = 'channels' | 'save' | 'publish' | 'notify'
export const STEP_LABEL: Record<StepKey, string> = {
  channels: 'เตรียมช่องคะแนน',
  save: 'บันทึกลงสมุดคะแนน',
  publish: 'เผยแพร่ให้นักเรียน',
  notify: 'ส่งการแจ้งเตือน',
}
export type StepState = 'waiting' | 'running' | 'done' | 'skipped' | 'failed'

export interface RoomOutcome {
  classroomId: string; name: string
  column: ResolveOutcome | 'none'; columnLabel: string | null; message: string | null
  saved: number; conflicts: number; published: number
}
/** per room: what happened to its column, how many were saved, how many were published */
export function roomOutcomes(
  plan: QuickPlan, resolved: ResolveRoom[], saved: { classroomId: string | null; outcome: string }[], published: Set<string>, students: PubStudent[],
): RoomOutcome[] {
  return plan.rooms.map((r) => {
    const res = resolved.find((x) => x.classroomId === r.classroomId)
    const mine = saved.filter((x) => x.classroomId === r.classroomId)
    return {
      classroomId: r.classroomId, name: r.name,
      column: res ? res.outcome : r.tone === 'blocked' || r.needsChoice ? 'none' : 'kept',
      columnLabel: res?.label ?? null, message: res?.message ?? (r.tone === 'blocked' ? r.detail : null),
      saved: mine.filter((x) => x.outcome === 'written' || x.outcome === 'updated' || x.outcome === 'unchanged').length,
      conflicts: mine.filter((x) => x.outcome === 'conflict' || x.outcome === 'changed').length,
      published: students.filter((s) => s.classroomId === r.classroomId && published.has(s.studentId)).length,
    }
  })
}
/** rooms whose column could not be prepared: the only ones sent again by "ลองใหม่เฉพาะห้องที่ล้มเหลว" */
export const failedRooms = (resolved: ResolveRoom[]) => resolved.filter((r) => r.outcome === 'failed').map((r) => r.classroomId)
