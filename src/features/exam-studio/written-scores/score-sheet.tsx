import { AlertTriangle, CheckCircle2, ClipboardPaste, CloudOff, History, Loader2, Save, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'

import { Button } from '@/components/ui/button'
import { TableFrame } from '@/components/ui/table-frame'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { learningErrorMessage } from '@/features/learning/errors'
import { Pill, type Tone } from '@/features/student-portal-v2/ui'
import { cn } from '@/lib/utils'
import type { RosterRoom } from '@/services/exam-sheet-service'
import { saveWrittenScores, type SavedRow, type SaveRow, type WrittenGrading, type WrittenScoreRow } from '@/services/exam-written-score-service'
import {
  ATTENDANCE_LABEL, STATE_LABEL, backupKey, formatCents, isBlock, parseMark, readBackup, tally, wireValue, writeBackup,
  type Attendance, type DraftRow, type Drafts, type PastePlan, type PasteStudent, type RowState, type Tally,
} from './model'
import { HistoryDialog, PasteDialog } from './score-dialogs'
import { useNarrow } from './use-narrow'

interface Student { id: string; name: string; number: number | null; code: string | null; classroomId: string; classroomName: string }
type SaveState = 'idle' | 'saving' | 'saved' | 'error' | 'offline'

const STATE_PILL: Record<RowState, Tone> = { not_graded: 'muted', partial: 'warning', complete: 'secondary', absent: 'error', makeup: 'blue' }
const AUTOSAVE_MS = 1200

const isNetworkError = (e: unknown) => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  const m = (e as { message?: string } | null)?.message ?? ''
  const code = (e as { code?: string } | null)?.code
  return !code && /fetch|network|Failed to fetch|NetworkError|Load failed/i.test(m)
}

/**
 * The written score table. Marks typed here are kept in this browser until the server confirms
 * them; the server checks every mark, works out the totals and refuses to overwrite a row that
 * another tab changed in the meantime.
 */
export function WrittenScoreSheet({ examId, userId, grading, rooms, roomNames, initialRows, readOnlyNote }: {
  examId: string
  userId: string
  grading: WrittenGrading
  rooms: RosterRoom[]
  roomNames: Map<string, string>
  initialRows: WrittenScoreRow[]
  /** why the table can only be looked at (archived exam, maximum changed); null = editable */
  readOnlyNote: string | null
}) {
  const readOnly = readOnlyNote !== null
  const { toast } = useToast()
  const narrow = useNarrow()
  const items = grading.items
  const students = useMemo<Student[]>(() => rooms.flatMap((r) => r.students.map((s) => ({
    id: s.id, name: s.name, number: s.number, code: s.studentCode, classroomId: r.classroomId, classroomName: roomNames.get(r.classroomId) ?? 'ห้องเรียน',
  }))), [rooms, roomNames])
  const byId = useMemo(() => new Map(students.map((s) => [s.id, s])), [students])

  // ── data: what the server holds, and what was typed but not saved yet ──
  const [server, setServer] = useState<Record<string, WrittenScoreRow>>(() => Object.fromEntries(initialRows.map((r) => [r.studentId, r])))
  const serverRef = useRef(server)
  const key = backupKey(examId, userId)
  const [restore, setRestore] = useState<Drafts | null>(() => (readOnly ? null : readBackup(key)))
  const [drafts, setDraftsState] = useState<Drafts>({})
  const draftsRef = useRef(drafts)
  const setDrafts = useCallback((fn: (d: Drafts) => Drafts) => {
    const next = fn(draftsRef.current)
    draftsRef.current = next
    setDraftsState(next)
  }, [])
  const [conflicts, setConflictsState] = useState<Record<string, SavedRow>>({})
  const conflictsRef = useRef(conflicts)
  const setConflicts = useCallback((fn: (c: Record<string, SavedRow>) => Record<string, SavedRow>) => {
    const next = fn(conflictsRef.current)
    conflictsRef.current = next
    setConflictsState(next)
  }, [])
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [inflight, setInflight] = useState<Set<string>>(new Set())
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<Date | null>(null)

  // ── effective values ──
  const textOf = useCallback((sid: string, k: string) => {
    const d = drafts[sid]?.marks[k]
    if (d !== undefined) return d
    return formatCents(server[sid]?.marks[k])
  }, [drafts, server])
  const attendanceOf = useCallback((sid: string): Attendance => drafts[sid]?.attendance ?? server[sid]?.attendance ?? 'present', [drafts, server])
  const rowView = useCallback((sid: string) => {
    const att = attendanceOf(sid)
    const marks: Record<string, number | null> = {}
    const errors: Record<string, string> = {}
    for (const it of items) {
      const p = parseMark(textOf(sid, it.key), it.max)
      if (p.kind === 'ok') marks[it.key] = p.cents
      else if (p.kind === 'error') errors[it.key] = p.message
    }
    const t: Tally = tally(items, marks, att)
    const hasMarks = Object.values(marks).some((m) => m !== null && m !== undefined)
    if (att !== 'present' && hasMarks) errors._row = `ล้างคะแนนก่อนบันทึกว่า${ATTENDANCE_LABEL[att]}`
    return { att, marks, errors, tally: t, valid: Object.keys(errors).length === 0 }
  }, [items, textOf, attendanceOf])

  // ── editing ──
  const editCell = useCallback((sid: string, k: string, text: string) => {
    setDrafts((all) => {
      const saved = serverRef.current[sid]
      const cur: DraftRow = all[sid] ?? { base: saved?.revision ?? null, marks: {} }
      const marks = { ...cur.marks }
      const p = parseMark(text)
      const savedCents = saved?.marks[k] ?? null
      const same = (p.kind === 'empty' && savedCents === null) || (p.kind === 'ok' && p.cents === savedCents && text.trim() === formatCents(savedCents))
      if (same) delete marks[k]
      else marks[k] = text
      const next: DraftRow = { ...cur, marks }
      const out = { ...all }
      if (Object.keys(marks).length === 0 && next.attendance === undefined) delete out[sid]
      else out[sid] = next
      return out
    })
    setRowErrors((e) => { if (!e[sid]) return e; const n = { ...e }; delete n[sid]; return n })
  }, [setDrafts])

  const setAttendance = useCallback((sid: string, att: Attendance) => {
    setDrafts((all) => {
      const saved = serverRef.current[sid]
      const cur: DraftRow = all[sid] ?? { base: saved?.revision ?? null, marks: {} }
      const next: DraftRow = { ...cur, attendance: att === (saved?.attendance ?? 'present') ? undefined : att }
      const out = { ...all }
      if (Object.keys(next.marks).length === 0 && next.attendance === undefined) delete out[sid]
      else out[sid] = next
      return out
    })
  }, [setDrafts])

  // ── saving ──
  const savingRef = useRef(false)
  const againRef = useRef(false)
  const retryRef = useRef<number | null>(null)
  const retryDelay = useRef(4000)
  const timerRef = useRef<number | null>(null)

  const apply = useCallback((rows: SavedRow[], sent: Drafts) => {
    const now: Record<string, WrittenScoreRow> = {}
    const conflictRows: Record<string, SavedRow> = {}
    for (const r of rows) {
      if (r.status === 'conflict') { conflictRows[r.studentId] = r; continue }
      if (r.revision !== null) {
        const prev = serverRef.current[r.studentId]
        now[r.studentId] = { studentId: r.studentId, classroomId: prev?.classroomId ?? byId.get(r.studentId)?.classroomId ?? '', marks: r.marks, attendance: r.attendance, total: r.total, state: r.state, revision: r.revision, updatedAt: r.updatedAt ?? new Date().toISOString() }
      }
    }
    serverRef.current = { ...serverRef.current, ...now }
    setServer(serverRef.current)
    setDrafts((all) => {
      const out = { ...all }
      for (const r of rows) {
        if (r.status === 'conflict') continue
        const cur = out[r.studentId]
        const was = sent[r.studentId]
        if (!cur || !was) continue
        const marks = { ...cur.marks }
        for (const [k, t] of Object.entries(was.marks)) if (marks[k] === t) delete marks[k]
        const attendance = cur.attendance !== undefined && cur.attendance === was.attendance ? undefined : cur.attendance
        if (Object.keys(marks).length === 0 && attendance === undefined) delete out[r.studentId]
        else out[r.studentId] = { base: r.revision, marks, attendance }
      }
      return out
    })
    if (Object.keys(conflictRows).length) setConflicts((c) => ({ ...c, ...conflictRows }))
  }, [byId, setDrafts, setConflicts])

  // checked against the latest typing (refs), not the render that scheduled the save
  const validNow = useCallback((sid: string) => {
    const d = draftsRef.current[sid]
    const sv = serverRef.current[sid]
    const att = d?.attendance ?? sv?.attendance ?? 'present'
    let has = false
    for (const it of items) {
      const p = parseMark(d?.marks[it.key] ?? formatCents(sv?.marks[it.key]), it.max)
      if (p.kind === 'error') return false
      if (p.kind === 'ok') has = true
    }
    return att === 'present' || !has
  }, [items])

  const payloadOf = useCallback((sid: string, d: DraftRow): SaveRow => {
    const changes: Record<string, string | null> = {}
    const saved = serverRef.current[sid]
    for (const [k, text] of Object.entries(d.marks)) {
      const it = items.find((i) => i.key === k)
      const p = parseMark(text, it?.max)
      if (p.kind === 'ok') changes[k] = wireValue(p.cents)
      else if (p.kind === 'empty' && saved?.marks[k] !== undefined) changes[k] = null
    }
    return { studentId: sid, classroomId: byId.get(sid)?.classroomId ?? saved?.classroomId ?? '', base: d.base, changes, attendance: d.attendance }
  }, [items, byId])

  const flushRef = useRef<() => Promise<void>>(async () => {})
  const flush = useCallback(async () => {
    if (readOnly) return
    if (savingRef.current) { againRef.current = true; return }
    if (timerRef.current) { window.clearTimeout(timerRef.current); timerRef.current = null }
    const ready = Object.entries(draftsRef.current).filter(([sid]) => !conflictsRef.current[sid] && byId.has(sid) && validNow(sid))
    if (ready.length === 0) return
    const sent: Drafts = Object.fromEntries(ready)
    const payload = ready.map(([sid, d]) => payloadOf(sid, d))
    savingRef.current = true
    setInflight(new Set(ready.map(([sid]) => sid)))
    setSaveState('saving')
    try {
      const res = await saveWrittenScores(examId, payload)
      apply(res.rows, sent)
      setSaveState('saved'); setSaveMessage(null); setSavedAt(new Date()); retryDelay.current = 4000
    } catch (e) {
      if (isNetworkError(e)) {
        setSaveState('offline'); setSaveMessage('เชื่อมต่อไม่ได้ คะแนนยังเก็บไว้ในเครื่องนี้ ระบบจะลองบันทึกใหม่เอง')
        if (retryRef.current) window.clearTimeout(retryRef.current)
        retryRef.current = window.setTimeout(() => { retryRef.current = null; void flushRef.current() }, retryDelay.current)
        retryDelay.current = Math.min(retryDelay.current * 2, 60000)
      } else if (payload.length > 1) {
        // a rule broken somewhere in the batch: save row by row so the good rows are kept and the bad one is named
        const errors: Record<string, string> = {}
        for (const row of payload) {
          try { apply((await saveWrittenScores(examId, [row])).rows, { [row.studentId]: sent[row.studentId] }) }
          catch (err) { errors[row.studentId] = learningErrorMessage(err, 'บันทึกไม่สำเร็จ') }
        }
        setRowErrors((x) => ({ ...x, ...errors }))
        const n = Object.keys(errors).length
        setSaveState(n ? 'error' : 'saved'); setSaveMessage(n ? `บันทึกไม่สำเร็จ ${n} คน ดูข้อความที่แถวนั้น` : null)
        if (!n) setSavedAt(new Date())
      } else {
        const msg = learningErrorMessage(e, 'บันทึกไม่สำเร็จ')
        setRowErrors((x) => ({ ...x, [payload[0].studentId]: msg }))
        setSaveState('error'); setSaveMessage(msg)
      }
    } finally {
      savingRef.current = false
      setInflight(new Set())
      if (againRef.current) { againRef.current = false; void flushRef.current() }
    }
  }, [readOnly, byId, validNow, payloadOf, examId, apply])
  useEffect(() => { flushRef.current = flush }, [flush])

  // autosave shortly after typing stops; the backup in this browser is written on every change
  const [restoreDecided, setRestoreDecided] = useState(restore === null)
  useEffect(() => {
    if (restoreDecided) writeBackup(key, drafts)
    if (readOnly || Object.keys(drafts).length === 0) return
    if (timerRef.current) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => { timerRef.current = null; void flushRef.current() }, AUTOSAVE_MS)
    return () => { if (timerRef.current) window.clearTimeout(timerRef.current) }
  }, [drafts, key, readOnly, restoreDecided])

  const dirtyCount = Object.keys(drafts).length
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (draftsRef.current && Object.keys(draftsRef.current).length) { e.preventDefault(); e.returnValue = '' } }
    const online = () => { void flushRef.current() }
    window.addEventListener('beforeunload', warn)
    window.addEventListener('online', online)
    return () => { window.removeEventListener('beforeunload', warn); window.removeEventListener('online', online) }
  }, [])
  useEffect(() => () => { if (retryRef.current) window.clearTimeout(retryRef.current) }, [])

  const resolveConflict = (sid: string, keepMine: boolean) => {
    const c = conflicts[sid]
    if (!c) return
    const row: WrittenScoreRow | null = c.revision === null ? null : { studentId: sid, classroomId: byId.get(sid)?.classroomId ?? '', marks: c.marks, attendance: c.attendance, total: c.total, state: c.state, revision: c.revision, updatedAt: c.updatedAt ?? '' }
    const n = { ...serverRef.current }
    if (row) n[sid] = row
    else delete n[sid]
    serverRef.current = n
    setServer(n)
    setDrafts((all) => {
      const out = { ...all }
      if (!keepMine || !out[sid]) delete out[sid]
      else out[sid] = { ...out[sid], base: c.revision }
      return out
    })
    setConflicts((x) => { const n = { ...x }; delete n[sid]; return n })
  }

  // ── filters ──
  const [room, setRoom] = useState('all')
  const [search, setSearch] = useState('')
  const [onlyOpen, setOnlyOpen] = useState<Set<string> | null>(null)
  const inRoom = useMemo(() => students.filter((s) => room === 'all' || s.classroomId === room), [students, room])
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return inRoom.filter((s) => (!onlyOpen || onlyOpen.has(s.id))
      && (!q || s.name.toLowerCase().includes(q) || (s.code ?? '').toLowerCase().includes(q) || String(s.number ?? '') === q))
  }, [inRoom, search, onlyOpen])
  const counts = useMemo(() => {
    const c: Record<RowState, number> = { not_graded: 0, partial: 0, complete: 0, absent: 0, makeup: 0 }
    for (const s of inRoom) c[rowView(s.id).tally.state]++
    return c
  }, [inRoom, rowView])
  const toggleOpen = () => setOnlyOpen((cur) => (cur ? null : new Set(inRoom.filter((s) => ['not_graded', 'partial', 'makeup'].includes(rowView(s.id).tally.state)).map((s) => s.id))))

  // ── keyboard: Enter / arrows move like a spreadsheet; Tab is the browser's own order ──
  const gridRef = useRef<HTMLDivElement>(null)
  const focusCell = (r: number, c: number) => {
    const el = gridRef.current?.querySelector<HTMLInputElement>(`input[data-row="${r}"][data-col="${c}"]`)
    if (el) { el.focus(); el.select() }
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>, r: number, c: number, sid: string, k: string) => {
    const el = e.currentTarget
    if (e.key === 'Enter') { e.preventDefault(); focusCell(e.shiftKey ? r - 1 : r + 1, c) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); focusCell(r + 1, c) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focusCell(r - 1, c) }
    else if (e.key === 'ArrowLeft' && el.selectionStart === 0 && el.selectionEnd === 0) { e.preventDefault(); focusCell(r, c - 1) }
    else if (e.key === 'ArrowRight' && el.selectionStart === el.value.length) { e.preventDefault(); focusCell(r, c + 1) }
    else if (e.key === 'Escape') { editCell(sid, k, formatCents(server[sid]?.marks[k])) }
  }

  // ── pasting a block ──
  const [paste, setPaste] = useState<{ text: string; row: number; col: number; label: string } | null>(null)
  const pasteStudents = useCallback((list: Student[]): PasteStudent[] => list.map((s) => ({ id: s.id, name: s.name, code: s.code, number: s.number, attendance: attendanceOf(s.id) })), [attendanceOf])
  const current = useCallback((sid: string, k: string) => { const p = parseMark(textOf(sid, k)); return p.kind === 'ok' ? p.cents : null }, [textOf])
  const onPaste = (e: ClipboardEvent<HTMLInputElement>, r: number, c: number) => {
    const text = e.clipboardData.getData('text/plain')
    if (!isBlock(text)) return
    e.preventDefault()
    const s = visible[r]
    setPaste({ text, row: r, col: c, label: `ข้อ ${items[c]?.label ?? ''} ของ${s ? s.name : 'แถวแรก'}` })
  }
  const applyPaste = (plan: PastePlan) => {
    for (const cell of plan.cells) if (!cell.error && cell.cents !== null) editCell(cell.studentId, cell.key, formatCents(cell.cents))
    setPaste(null)
    toast(`ใส่คะแนน ${plan.changed} ช่องลงตารางแล้ว ระบบกำลังบันทึก`, 'success')
  }

  const [historyOf, setHistoryOf] = useState<{ id: string; name: string } | null>(null)

  // ── per-row save status ──
  const rowStatus = (sid: string): { label: string; tone: 'ok' | 'muted' | 'warn' | 'error' | 'busy' } => {
    if (conflicts[sid]) return { label: 'ถูกแก้จากที่อื่น', tone: 'error' }
    if (rowErrors[sid]) return { label: 'บันทึกไม่สำเร็จ', tone: 'error' }
    if (inflight.has(sid)) return { label: 'กำลังบันทึก', tone: 'busy' }
    if (drafts[sid]) return rowView(sid).valid ? { label: 'ยังไม่บันทึก', tone: 'warn' } : { label: 'กรอกผิด', tone: 'error' }
    if (server[sid]) return { label: 'บันทึกแล้ว', tone: 'ok' }
    return { label: '–', tone: 'muted' }
  }

  const totalMaxText = formatCents(grading.totalMax)
  const badCells = students.reduce((n, s) => n + Object.keys(rowView(s.id).errors).length, 0)
  const status = saveState === 'saving' ? { icon: Loader2, text: 'กำลังบันทึก…', cls: 'text-muted-foreground', spin: true, state: 'saving' }
    : saveState === 'offline' ? { icon: CloudOff, text: saveMessage ?? 'เชื่อมต่อไม่ได้', cls: 'text-warning-foreground', spin: false, state: 'offline' }
    : saveState === 'error' ? { icon: AlertTriangle, text: saveMessage ?? 'บันทึกไม่สำเร็จ', cls: 'text-destructive', spin: false, state: 'error' }
    : dirtyCount > 0 ? { icon: AlertTriangle, text: badCells ? `มีช่องที่กรอกผิด ${badCells} ช่อง ยังไม่บันทึกแถวนั้น` : `ยังไม่บันทึก ${dirtyCount} คน`, cls: badCells ? 'text-destructive' : 'text-muted-foreground', spin: false, state: 'dirty' }
    : { icon: CheckCircle2, text: savedAt ? `บันทึกทั้งหมดแล้ว ${savedAt.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : 'คะแนนทั้งหมดบันทึกแล้ว', cls: 'text-success', spin: false, state: 'saved' }
  const StatusIcon = status.icon

  const cell = (s: Student, r: number, c: number, compact: boolean) => {
    const it = items[c]
    const v = rowView(s.id)
    const err = v.errors[it.key]
    const disabled = readOnly || v.att !== 'present'
    return (
      <Input
        value={textOf(s.id, it.key)}
        onChange={(e) => editCell(s.id, it.key, e.target.value)}
        onKeyDown={(e) => onKey(e, r, c, s.id, it.key)}
        onPaste={(e) => onPaste(e, r, c)}
        onFocus={(e) => e.currentTarget.select()}
        disabled={disabled}
        inputMode="decimal"
        autoComplete="off"
        aria-label={`คะแนนข้อ ${it.label} ของ ${s.name} (เต็ม ${formatCents(it.max)})`}
        aria-invalid={err ? true : undefined}
        title={err ?? undefined}
        data-row={r}
        data-col={c}
        data-testid="score-cell"
        className={cn('h-10 px-2 text-center text-base tabular-nums', compact ? 'w-full' : 'w-[4.5rem]',
          err && 'border-destructive bg-destructive/10 focus-visible:border-destructive focus-visible:ring-destructive/30',
          !err && drafts[s.id]?.marks[it.key] !== undefined && 'border-primary/60 bg-primary/5')}
      />
    )
  }

  const attendanceSelect = (s: Student) => (
    <NativeSelect value={attendanceOf(s.id)} disabled={readOnly} onChange={(e) => setAttendance(s.id, e.target.value as Attendance)}
      aria-label={`สถานะการสอบของ ${s.name}`} className="h-9 text-sm" data-testid="attendance">
      {(['present', 'absent', 'makeup'] as Attendance[]).map((a) => <option key={a} value={a}>{ATTENDANCE_LABEL[a]}</option>)}
    </NativeSelect>
  )

  const statusCell = (s: Student) => {
    const st = rowStatus(s.id)
    return (
      <span className={cn('inline-flex items-center gap-1 text-xs', st.tone === 'ok' && 'text-success', st.tone === 'warn' && 'text-muted-foreground', st.tone === 'error' && 'text-destructive', st.tone === 'muted' && 'text-muted-foreground')}
        data-testid="row-save" data-state={st.tone} title={rowErrors[s.id] ?? undefined}>
        {st.tone === 'busy' && <Loader2 className="size-3 animate-spin" />}{st.label}
      </span>
    )
  }

  const totalText = (s: Student) => { const t = rowView(s.id).tally; return t.total === null ? '–' : formatCents(t.total) }

  return (
    <div className="space-y-4">
      {readOnly && <p className="rounded-xl border border-border bg-muted p-3 text-sm" data-testid="scores-readonly">{readOnlyNote}</p>}

      {restore && !restoreDecided && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" role="alert" data-testid="restore-banner">
          <span>พบคะแนนที่กรอกในเครื่องนี้แต่ยังไม่ได้บันทึก {Object.keys(restore).length} คน</span>
          <span className="flex gap-2">
            <Button size="sm" onClick={() => { setDrafts((d) => ({ ...restore, ...d })); setRestore(null); setRestoreDecided(true) }} data-testid="restore-apply">กู้คืนแล้วบันทึก</Button>
            <Button size="sm" variant="outline" onClick={() => { writeBackup(key, {}); setRestore(null); setRestoreDecided(true) }} data-testid="restore-discard">ทิ้ง</Button>
          </span>
        </div>
      )}

      {Object.keys(conflicts).length > 0 && (
        <div className="space-y-2 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm" role="alert" data-testid="conflict-banner">
          <p className="font-medium">คะแนนของนักเรียน {Object.keys(conflicts).length} คนถูกแก้จากหน้าอื่นหรือเครื่องอื่นระหว่างที่คุณกรอก ระบบยังไม่ได้บันทึกทับ</p>
          <ul className="space-y-2">
            {Object.values(conflicts).map((c) => {
              const s = byId.get(c.studentId)
              const theirs = items.filter((it) => c.marks[it.key] !== undefined).map((it) => `${it.label}=${formatCents(c.marks[it.key])}`).join(', ') || 'ยังไม่มีคะแนน'
              return (
                <li key={c.studentId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-card p-2" data-testid="conflict-row">
                  <span><strong>{s?.name ?? 'นักเรียน'}</strong> · ค่าในระบบตอนนี้: {theirs}{c.attendance !== 'present' && ` (${ATTENDANCE_LABEL[c.attendance]})`}</span>
                  <span className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => resolveConflict(c.studentId, false)} data-testid="conflict-theirs">ใช้ค่าในระบบ</Button>
                    <Button size="sm" onClick={() => resolveConflict(c.studentId, true)} data-testid="conflict-mine">ใช้ค่าที่ฉันกรอก</Button>
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2" data-testid="score-counts">
        <Pill tone="secondary">ตรวจครบ {counts.complete}</Pill>
        <Pill tone="warning">ตรวจบางข้อ {counts.partial}</Pill>
        <Pill tone="muted">ยังไม่ตรวจ {counts.not_graded}</Pill>
        <Pill tone="error">ขาดสอบ {counts.absent}</Pill>
        <Pill tone="blue">รอสอบเพิ่ม {counts.makeup}</Pill>
        <span className="text-xs text-muted-foreground">จาก {inRoom.length} คน</span>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-36 flex-col gap-1 text-xs text-muted-foreground">ห้องเรียน
          <NativeSelect value={room} onChange={(e) => { setRoom(e.target.value); setOnlyOpen(null) }} data-testid="filter-room">
            <option value="all">ทุกห้อง</option>
            {rooms.map((r) => <option key={r.classroomId} value={r.classroomId}>{roomNames.get(r.classroomId) ?? 'ห้องเรียน'}</option>)}
          </NativeSelect>
        </label>
        <label className="relative flex min-w-48 flex-1 flex-col gap-1 text-xs text-muted-foreground">ค้นหา
          <Search className="pointer-events-none absolute bottom-2.5 left-3 size-4" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ชื่อ รหัส หรือเลขที่" className="pl-9" data-testid="filter-search" />
        </label>
        <Button variant={onlyOpen ? 'default' : 'outline'} onClick={toggleOpen} aria-pressed={Boolean(onlyOpen)} data-testid="filter-open">เฉพาะที่ยังตรวจไม่ครบ</Button>
        {!readOnly && <Button variant="outline" onClick={() => setPaste({ text: '', row: 0, col: 0, label: `ข้อ ${items[0]?.label} ของแถวแรกที่แสดง` })} data-testid="paste-open"><ClipboardPaste className="size-4" />วางจาก Excel</Button>}
        {!readOnly && <Button onClick={() => void flush()} disabled={dirtyCount === 0 || saveState === 'saving'} data-testid="save-now"><Save className="size-4" />บันทึก</Button>}
      </div>

      <p className={cn('flex items-center gap-1.5 text-sm', status.cls)} role="status" aria-live="polite" data-testid="save-status" data-state={status.state}>
        <StatusIcon className={cn('size-4 shrink-0', status.spin && 'animate-spin')} />{status.text}
      </p>

      <div ref={gridRef}>
        {visible.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground" data-testid="no-rows">ไม่มีนักเรียนตามตัวกรองนี้</p>
        ) : narrow ? (
          <ul className="space-y-3" data-testid="score-cards">
            {visible.map((s, r) => {
              const v = rowView(s.id)
              return (
                <li key={s.id} className={cn('space-y-3 rounded-2xl border bg-card p-3 shadow-soft', conflicts[s.id] || rowErrors[s.id] || !v.valid ? 'border-destructive/50' : 'border-border')} data-testid="score-row" data-student={s.id}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold leading-snug">{s.number !== null && <span className="tabular-nums">{s.number}. </span>}{s.name}</p>
                      <p className="text-xs text-muted-foreground">{s.code ?? 'ไม่มีรหัส'} · {s.classroomName}</p>
                    </div>
                    <Pill tone={STATE_PILL[v.tally.state]}>{STATE_LABEL[v.tally.state]}</Pill>
                  </div>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {items.map((it, c) => (
                      <label key={it.key} className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                        <span className="truncate">ข้อ {it.label} <span className="tabular-nums">/{formatCents(it.max)}</span></span>
                        {cell(s, r, c, true)}
                      </label>
                    ))}
                  </div>
                  {(v.errors._row || rowErrors[s.id]) && <p className="text-xs text-destructive" data-testid="row-error">{v.errors._row ?? rowErrors[s.id]}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm">รวม <strong className="tabular-nums" data-testid="row-total">{totalText(s)}</strong> / {totalMaxText}</span>
                    {statusCell(s)}
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex-1">{attendanceSelect(s)}</div>
                    <Button size="sm" variant="ghost" onClick={() => setHistoryOf({ id: s.id, name: s.name })} aria-label={`ประวัติการแก้คะแนนของ ${s.name}`}><History className="size-4" /></Button>
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          <TableFrame scrollClassName="max-h-[70vh] overflow-auto" label="ตารางคะแนนข้อเขียน" testId="score-table-wrap">
            <table className="w-max min-w-full border-separate border-spacing-0 text-sm" data-testid="score-table">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="sticky left-0 top-0 z-30 w-14 border-b border-border bg-muted px-3 py-2 font-medium">เลขที่</th>
                  <th scope="col" className="sticky left-14 top-0 z-30 min-w-48 max-w-60 border-b border-r border-border bg-muted px-3 py-2 font-medium">ชื่อ-นามสกุล · รหัส</th>
                  <th scope="col" className="sticky top-0 z-20 border-b border-border bg-muted px-3 py-2 font-medium">ห้อง</th>
                  {items.map((it) => (
                    <th key={it.key} scope="col" className="sticky top-0 z-20 border-b border-border bg-muted px-1 py-2 text-center font-medium" data-testid="item-head">
                      <span className="block text-foreground">ข้อ {it.label}</span>
                      <span className="block tabular-nums">เต็ม {formatCents(it.max)}</span>
                    </th>
                  ))}
                  <th scope="col" className="sticky top-0 z-20 border-b border-l border-border bg-muted px-3 py-2 text-center font-medium">
                    <span className="block text-foreground">อัตนัยรวม</span><span className="block tabular-nums">เต็ม {totalMaxText}</span>
                  </th>
                  <th scope="col" className="sticky top-0 z-20 border-b border-border bg-muted px-3 py-2 font-medium">สถานะการตรวจ</th>
                  <th scope="col" className="sticky top-0 z-20 border-b border-border bg-muted px-3 py-2 font-medium">การสอบ</th>
                  <th scope="col" className="sticky top-0 z-20 border-b border-border bg-muted px-3 py-2 font-medium">การบันทึก</th>
                  <th scope="col" className="sticky top-0 z-20 border-b border-border bg-muted px-2 py-2"><span className="sr-only">ประวัติ</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((s, r) => {
                  const v = rowView(s.id)
                  const bad = conflicts[s.id] || rowErrors[s.id] || v.errors._row
                  return (
                    <tr key={s.id} className={cn('group', bad && 'bg-destructive/5')} data-testid="score-row" data-student={s.id}>
                      <td className="sticky left-0 z-10 border-b border-border bg-card px-3 py-1.5 tabular-nums group-hover:bg-accent">{s.number ?? '–'}</td>
                      <td className="sticky left-14 z-10 border-b border-r border-border bg-card px-3 py-1.5 group-hover:bg-accent">
                        <span className="block font-medium leading-snug">{s.name}</span>
                        <span className="block text-xs text-muted-foreground">{s.code ?? 'ไม่มีรหัส'}</span>
                        {(v.errors._row || rowErrors[s.id]) && <span className="block max-w-56 text-xs text-destructive" data-testid="row-error">{v.errors._row ?? rowErrors[s.id]}</span>}
                      </td>
                      <td className="max-w-36 truncate whitespace-nowrap border-b border-border px-3 py-1.5 text-muted-foreground" title={s.classroomName}>{s.classroomName}</td>
                      {items.map((it, c) => <td key={it.key} className="border-b border-border px-1 py-1.5">{cell(s, r, c, false)}</td>)}
                      <td className="border-b border-l border-border px-3 py-1.5 text-center text-base font-semibold tabular-nums" data-testid="row-total">{totalText(s)}</td>
                      <td className="border-b border-border px-3 py-1.5"><Pill tone={STATE_PILL[v.tally.state]}>{STATE_LABEL[v.tally.state]}</Pill></td>
                      <td className="border-b border-border px-3 py-1.5">{attendanceSelect(s)}</td>
                      <td className="whitespace-nowrap border-b border-border px-3 py-1.5">{statusCell(s)}</td>
                      <td className="border-b border-border px-2 py-1.5">
                        <Button size="sm" variant="ghost" onClick={() => setHistoryOf({ id: s.id, name: s.name })} aria-label={`ประวัติการแก้คะแนนของ ${s.name}`} data-testid="row-history"><History className="size-4" /></Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </TableFrame>
        )}
      </div>

      {!readOnly && !narrow && <p className="text-xs text-muted-foreground">Tab / Shift+Tab ไปช่องถัดไป/ก่อนหน้า · Enter หรือลูกศรลงไปนักเรียนคนถัดไป · Esc ยกเลิกช่องที่กำลังแก้ · ช่องว่าง = ยังไม่ตรวจ, 0 = ตรวจแล้วได้ศูนย์</p>}

      {paste && (
        <PasteDialog open onOpenChange={(o) => { if (!o) setPaste(null) }} initialText={paste.text} start={{ row: paste.row, col: paste.col, label: paste.label }}
          visible={pasteStudents(visible)} roster={pasteStudents(students)} items={items} current={current} onApply={applyPaste} />
      )}
      <HistoryDialog examId={examId} student={historyOf} onClose={() => setHistoryOf(null)} />
    </div>
  )
}
