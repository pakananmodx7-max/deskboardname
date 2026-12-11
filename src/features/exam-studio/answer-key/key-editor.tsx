import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { AlertTriangle, Ban, CheckCircle2, ClipboardPaste, Copy, History, Info, RotateCcw, Save, Send, Undo2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { ExamStatusPill } from '@/features/exam-studio/exam-ui'
import { EXAM_TYPE_LABEL, formatScore, parseScore } from '@/features/exam-studio/model'
import { learningErrorMessage } from '@/features/learning/errors'
import { Chips, ErrorState, Pill, ProgressBar, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { cn } from '@/lib/utils'
import {
  getAnswerKey, getKeyVersion, getSheetPrintGroups, keyAsDraft, KeyConflictError, publishAnswerKey, saveAnswerKeyDraft, setActiveKeyVersion,
  type AnswerKeyFull, type AnswerKeySummary, type KeyVersionInfo, type SheetPrintGroup,
} from '@/services/exam-key-service'
import type { ExamSession } from '@/services/exam-studio-service'

import { CopyDialog, HistoryDialog, PasteDialog, PublishDialog, type CopySource, type PublishChoice } from './key-dialogs'
import {
  applyPaste, BLANK_RULE_LABEL, CANCEL_POLICY_LABEL, checkKey, choiceOfLetter, emptyKeyDraft, equalScore, lettersOf, normalizeKeyDraft, serializeKeyDraft, setAnswer, setName,
  setScore, setScoreMode, toggleCancelled, type BlankRule, type CancelPolicy, type KeyDraft, type KeyFacts, type PublishedKey,
} from './model'

const backupKey = (examId: string, set: string) => `classn-key-draft:${examId}:${set || '-'}`
const readBackup = (examId: string, set: string): { base: string | null; content: string } | null => {
  try { const raw = localStorage.getItem(backupKey(examId, set)); return raw ? JSON.parse(raw) as { base: string | null; content: string } : null } catch { return null }
}
const dropBackup = (examId: string, set: string) => { try { localStorage.removeItem(backupKey(examId, set)) } catch { /* private mode */ } }

interface Boot { key: AnswerKeyFull | null; groups: SheetPrintGroup[]; draft: KeyDraft; serverText: string; restored: boolean; resized: boolean }

/** every key the teacher has, to offer as a source for copying */
export interface OtherKey { summary: AnswerKeySummary; examTitle: string; questionCount: number; choiceCount: number }

interface Props { exam: ExamSession; facts: KeyFacts; sets: string[]; setLabel: string; keys: AnswerKeySummary[]; others: OtherKey[]; onPickExam: () => void; onSet: (label: string) => void; onChanged: () => void }

/** Loads the key of one exam and paper set (or starts an empty one), then shows the editor. */
export function KeyEditor(props: Props) {
  const { exam, facts, setLabel } = props
  const boot = useLoad<Boot>(async () => {
    const [key, groups] = await Promise.all([getAnswerKey(exam.id, setLabel), getSheetPrintGroups(exam.id)])
    const server = key ? normalizeKeyDraft(key.draft, facts) : emptyKeyDraft(facts)
    const serverText = serializeKeyDraft(server)
    const stored = key?.draft as { answers?: unknown[] } | null | undefined
    const resized = Array.isArray(stored?.answers) && stored.answers.length !== facts.questionCount
    // edits made just before a refresh or a lost connection are still in this browser
    const backup = readBackup(exam.id, setLabel)
    if (backup && backup.base === (key?.draftUpdatedAt ?? null) && backup.content !== serverText) {
      try { return { key, groups, draft: normalizeKeyDraft(JSON.parse(backup.content), facts), serverText, restored: true, resized } } catch { /* unreadable backup: ignore it */ }
    }
    if (backup) dropBackup(exam.id, setLabel)
    return { key, groups, draft: server, serverText, restored: false, resized }
  }, [exam.id, setLabel, facts.questionCount, facts.choiceCount])

  if (boot.loading) return <SkeletonRows rows={6} />
  if (boot.error || !boot.data) return <ErrorState message={boot.error ?? 'โหลดเฉลยไม่สำเร็จ'} onRetry={boot.reload} />
  return <Editor key={`${exam.id}:${setLabel}:${boot.data.key?.draftUpdatedAt ?? 'new'}`} {...props} boot={boot.data} onReload={boot.reload} />
}

type Filter = 'all' | 'unset' | 'cancelled'
type SaveState = 'idle' | 'saving' | 'error' | 'conflict'

function Editor({ exam, facts, sets, setLabel, keys, others, boot, onPickExam, onSet, onChanged, onReload }: Props & { boot: Boot; onReload: () => void }) {
  const { toast } = useToast()
  const readOnly = exam.status === 'archived'
  const letters = lettersOf(facts)

  const [draft, setDraft] = useState<KeyDraft>(boot.draft)
  const [savedText, setSavedText] = useState(boot.serverText)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [keyId, setKeyId] = useState<string | null>(boot.key?.id ?? null)
  const [versions, setVersions] = useState<KeyVersionInfo[]>(boot.key?.versions ?? [])
  const [activeVersionId, setActiveVersionId] = useState<string | null>(boot.key?.activeVersionId ?? null)
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')
  const [focusQ, setFocusQ] = useState(1)
  const [dialog, setDialog] = useState<null | 'paste' | 'publish' | 'history' | 'copy'>(null)
  const [activeKey, setActiveKey] = useState<PublishedKey | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<null | { title: string; description: string; label: string; run: () => Promise<void> | void }>(null)
  const [undo, setUndo] = useState<KeyDraft | null>(null)

  const text = serializeKeyDraft(draft)
  const dirty = text !== savedText
  const check = useMemo(() => checkKey(draft, facts), [draft, facts])
  const activeInfo = versions.find((v) => v.id === activeVersionId) ?? null

  // what the save routine needs, readable from a timer without waiting for a render
  const live = useRef({ draft, text, savedText })
  const base = useRef<string | null>(boot.key?.draftUpdatedAt ?? null)
  const inFlight = useRef<Promise<boolean> | null>(null)
  const wantFocus = useRef(false)
  const rows = useRef(new Map<number, HTMLDivElement>())
  useEffect(() => { live.current = { draft, text, savedText } })

  const save = useCallback(async (): Promise<boolean> => {
    if (inFlight.current) await inFlight.current
    const now = live.current
    if (now.text === now.savedText) return true
    setSaveState('saving')
    const run = saveAnswerKeyDraft(exam.id, setLabel, now.draft, base.current).then((r) => {
      base.current = r.draftUpdatedAt
      live.current = { ...live.current, savedText: now.text }
      setKeyId(r.keyId); setSavedText(now.text); setSaveState('idle')
      if (live.current.text === now.text) dropBackup(exam.id, setLabel)
      return true
    }, (err: unknown) => {
      if (err instanceof KeyConflictError) setSaveState('conflict')
      else { setSaveState('error'); toast(learningErrorMessage(err, 'บันทึกเฉลยไม่สำเร็จ'), 'error') }
      return false
    })
    inFlight.current = run
    const ok = await run
    inFlight.current = null
    return ok
  }, [exam.id, setLabel, toast])

  // autosave: a copy in this browser at once, the server a moment after the last change
  useEffect(() => {
    if (!dirty || readOnly || saveState === 'conflict') return
    try { localStorage.setItem(backupKey(exam.id, setLabel), JSON.stringify({ base: base.current, content: text })) } catch { /* storage full or private mode: the server save still runs */ }
    const t = setTimeout(() => { void save() }, 1500)
    return () => clearTimeout(t)
  }, [text, dirty, readOnly, saveState, exam.id, setLabel, save])

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  useEffect(() => {
    if (!wantFocus.current) return
    wantFocus.current = false
    rows.current.get(focusQ)?.focus()
  }, [focusQ, draft])

  const edit = (next: KeyDraft) => { if (!readOnly && next !== draft) setDraft(next) }
  const replaceDraft = (next: KeyDraft, message: string) => { setUndo(draft); setDraft(next); toast(message, 'success') }

  // which questions are listed
  const visible = useMemo(() => {
    const t = search.trim()
    const one = /^\d{1,3}$/.exec(t)
    const range = /^(\d{1,3})\s*-\s*(\d{1,3})$/.exec(t)
    return Array.from({ length: facts.questionCount }, (_, i) => i + 1).filter((q) => {
      if (one && q !== Number(one[0])) return false
      if (range && (q < Number(range[1]) || q > Number(range[2]))) return false
      if (filter === 'unset') return draft.answers[q - 1] === 0 && !draft.cancelled.includes(q)
      if (filter === 'cancelled') return draft.cancelled.includes(q)
      return true
    })
    // the list of unanswered questions must not jump while the teacher fills it in: recomputed on filter/search only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, search, facts.questionCount, filter === 'unset' ? 0 : draft.cancelled.join(',')])

  const move = (from: number, by: number) => {
    const at = visible.indexOf(from)
    const next = visible[Math.max(0, Math.min(visible.length - 1, (at < 0 ? 0 : at) + by))]
    if (next !== undefined) { wantFocus.current = true; setFocusQ(next) }
  }
  const onRowKey = (e: KeyboardEvent<HTMLDivElement>, q: number) => {
    if ((e.target as HTMLElement).tagName === 'INPUT' || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); move(q, 1); return }
    if (e.key === 'ArrowUp') { e.preventDefault(); move(q, -1); return }
    if (readOnly) return
    if (e.key === 'Backspace' || e.key === 'Delete') { e.preventDefault(); edit(setAnswer(draft, q, 0)); return }
    const choice = /^[1-5]$/.test(e.key) ? Number(e.key) : choiceOfLetter(e.key)
    if (choice >= 1 && choice <= facts.choiceCount && !draft.cancelled.includes(q)) { e.preventDefault(); edit(setAnswer(draft, q, choice)); move(q, 1) }
  }

  const switchSet = async (label: string) => { if (label !== setLabel && (await save())) onSet(label) }

  const openPublish = async () => {
    if (!(await save())) return
    setActiveKey(null)
    if (activeInfo) {
      try { setActiveKey(await getKeyVersion(activeInfo)) } catch (err) { toast(learningErrorMessage(err, 'โหลดเวอร์ชันที่ใช้อยู่ไม่สำเร็จ'), 'error'); return }
    }
    setDialog('publish')
  }
  const publish = async (c: PublishChoice) => {
    setBusy(true)
    try {
      if (!(await save())) return
      const res = await publishAnswerKey({ examId: exam.id, setLabel, cancelPolicy: c.cancelPolicy, acknowledgeChanges: c.acknowledgeChanges, note: c.note })
      const fresh = await getAnswerKey(exam.id, setLabel)
      if (fresh) { setVersions(fresh.versions); setActiveVersionId(fresh.activeVersionId) }
      setDialog(null)
      toast(`เผยแพร่เฉลย${setLabel ? ` ${setName(setLabel)}` : ''} เวอร์ชัน ${res.version} แล้ว`, 'success')
      onChanged()
    } catch (err) { toast(learningErrorMessage(err, 'เผยแพร่เฉลยไม่สำเร็จ'), 'error') } finally { setBusy(false) }
  }
  const activate = (v: KeyVersionInfo) => setConfirm({
    title: `ใช้เวอร์ชัน ${v.version} ตรวจข้อสอบ`,
    description: `ระบบจะตรวจกระดาษ${setLabel ? setName(setLabel) : 'ของรายการสอบนี้'}ด้วยเฉลยเวอร์ชัน ${v.version} แทนเวอร์ชันที่ใช้อยู่\nยังไม่มีผลตรวจจากการสแกนในระบบ จึงไม่มีคะแนนใดเปลี่ยน และคะแนนที่ครูยืนยันหรือเผยแพร่แล้วจะไม่ถูกเปลี่ยนโดยอัตโนมัติ`,
    label: 'ใช้เวอร์ชันนี้',
    run: async () => {
      if (!keyId) return
      try { await setActiveKeyVersion(keyId, v.id); setActiveVersionId(v.id); toast(`ใช้เวอร์ชัน ${v.version} ตรวจแล้ว`, 'success'); onChanged() } catch (err) { toast(learningErrorMessage(err, 'เปลี่ยนเวอร์ชันไม่สำเร็จ'), 'error') }
    },
  })
  const restore = (v: KeyVersionInfo, k: PublishedKey) => setConfirm({
    title: `นำเวอร์ชัน ${v.version} มาแก้ไข`,
    description: 'ฉบับร่างปัจจุบันจะถูกแทนที่ด้วยเฉลยของเวอร์ชันนี้ (กดเลิกทำได้) เวอร์ชันที่เผยแพร่แล้วทั้งหมดยังอยู่ในประวัติเหมือนเดิม',
    label: 'นำมาเป็นฉบับร่าง',
    run: () => { replaceDraft(normalizeKeyDraft(keyAsDraft(k), facts), `นำเวอร์ชัน ${v.version} มาเป็นฉบับร่างแล้ว`); setDialog(null) },
  })

  // other keys with the same shape, newest exam first: other sets of this exam, then other exams
  const sources = useMemo<(CopySource & { other: OtherKey })[]>(() => others
    .filter((o) => !(o.summary.examId === exam.id && o.summary.setLabel === setLabel) && o.questionCount === facts.questionCount && o.choiceCount === facts.choiceCount)
    .sort((a, b) => Number(b.summary.examId === exam.id) - Number(a.summary.examId === exam.id))
    .map((o) => {
      const v = o.summary.versions.find((x) => x.id === o.summary.activeVersionId)
      return {
        id: o.summary.id, other: o,
        label: `${o.summary.examId === exam.id ? 'รายการสอบนี้' : o.examTitle} · ${setName(o.summary.setLabel)}${v ? ` · เวอร์ชัน ${v.version}` : ' · ฉบับร่าง'}`,
        detail: v ? `คัดลอกจากเวอร์ชัน ${v.version} ที่ใช้ตรวจอยู่` : 'เฉลยนี้ยังไม่เคยเผยแพร่ จะคัดลอกจากฉบับร่าง',
      }
    }), [others, exam.id, setLabel, facts.questionCount, facts.choiceCount])
  const copyFrom = async (sourceId: string) => {
    const src = sources.find((s) => s.id === sourceId)
    if (!src) return
    setBusy(true)
    try {
      const v = src.other.summary.versions.find((x) => x.id === src.other.summary.activeVersionId)
      let next: KeyDraft
      if (v) next = normalizeKeyDraft(keyAsDraft(await getKeyVersion(v)), facts)
      else {
        const full = await getAnswerKey(src.other.summary.examId, src.other.summary.setLabel)
        if (!full) throw new Error('ไม่พบเฉลยต้นทาง')
        next = normalizeKeyDraft(full.draft, facts)
      }
      // marks belong to this exam: a copied key keeps them only when they still add up here
      if (next.scoreMode === 'custom' && checkKey(next, facts).problems.some((p) => p.at === 'scores')) next = { ...next, scoreMode: draft.scoreMode, scores: draft.scores }
      replaceDraft(next, 'คัดลอกเฉลยมาเป็นฉบับร่างแล้ว ตรวจและแก้ข้อที่ต่างกันก่อนเผยแพร่')
      setDialog(null)
    } catch (err) { toast(learningErrorMessage(err, 'คัดลอกเฉลยไม่สำเร็จ'), 'error') } finally { setBusy(false) }
  }

  const each = equalScore(facts)
  const eachText = Math.abs(each * 100 - Math.round(each * 100)) < 1e-9 ? formatScore(each) : `${formatScore(facts.sectionMax)}/${facts.questionCount} (ประมาณ ${each.toFixed(4)})`
  const left = facts.questionCount - draft.cancelled.length
  const saveLabel = saveState === 'saving' ? 'กำลังบันทึก…' : saveState === 'conflict' ? 'มีการแก้ไขจากหน้าต่างอื่น' : saveState === 'error' ? 'บันทึกไม่สำเร็จ' : dirty ? 'ยังไม่ได้บันทึก' : keyId ? 'บันทึกแล้ว' : 'ยังไม่มีการแก้ไข'
  const saveKind = saveState === 'idle' ? (dirty ? 'dirty' : 'saved') : saveState

  return (
    <div className="space-y-4" data-testid="key-editor">
      <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2"><span className="text-lg font-semibold leading-snug">กำหนดเฉลย</span><ExamStatusPill status={exam.status} /></p>
          <p className="mt-0.5 font-medium leading-snug">{exam.title}</p>
          <p className="text-sm text-muted-foreground">{exam.subjectName}{exam.subjectCode ? ` (${exam.subjectCode})` : ''} · {EXAM_TYPE_LABEL[exam.examType]} · ปรนัย {facts.questionCount} ข้อ · {facts.choiceCount} ตัวเลือก ({letters.join(' ')}) · เต็ม {formatScore(facts.sectionMax)} คะแนน</p>
          <p className="mt-1 text-xs text-muted-foreground">กรอกเฉพาะเฉลย ไม่ต้องกรอกโจทย์ จำนวนข้อ ตัวเลือก และคะแนนเต็มมาจากรายการสอบ</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={async () => { if (await save()) onPickExam() }} data-testid="key-change-exam">เปลี่ยนรายการสอบ</Button>
      </header>

      {sets.length > 0 && (
        <nav aria-label="ชุดข้อสอบ" className="flex flex-wrap items-center gap-2" data-testid="key-sets">
          <span className="text-sm font-medium">ชุดข้อสอบ</span>
          {sets.map((s) => {
            const k = keys.find((x) => x.examId === exam.id && x.setLabel === s)
            const on = s === setLabel
            const v = on ? activeInfo : k?.versions.find((x) => x.id === k.activeVersionId)
            return (
              <button key={s} type="button" onClick={() => void switchSet(s)} aria-current={on ? 'page' : undefined} data-testid={`key-set-${s}`}
                className={cn('inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 py-1.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50', on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-accent')}>
                ชุด {s}
                <span className={cn('rounded-full px-1.5 text-[11px] leading-4', on ? 'bg-primary-foreground/20' : 'bg-muted text-muted-foreground')}>{v ? `เวอร์ชัน ${v.version}` : (on ? keyId : k) ? 'ฉบับร่าง' : 'ยังไม่มีเฉลย'}</span>
              </button>
            )
          })}
          <span className="text-xs text-muted-foreground">แต่ละชุดมีเฉลยของตัวเอง ระบบไม่นำเฉลยของชุดหนึ่งไปตรวจอีกชุดหนึ่ง</span>
        </nav>
      )}

      {readOnly && <p className="rounded-xl border border-border bg-muted p-3 text-sm" role="status">รายการสอบนี้ถูกเก็บถาวรแล้ว เปิดดูเฉลยได้แต่แก้ไขไม่ได้</p>}
      {boot.restored && <p className="rounded-xl border border-primary/30 bg-primary-light p-3 text-sm" role="status" data-testid="key-restored">กู้คืนการแก้ไขที่ยังไม่ได้บันทึกจากเบราว์เซอร์นี้แล้ว ระบบกำลังบันทึกให้</p>}
      {boot.resized && <p className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" role="alert" data-testid="key-resized">จำนวนข้อของรายการสอบเปลี่ยนไปหลังจากบันทึกเฉลยครั้งก่อน ระบบปรับเฉลยฉบับร่างให้มี {facts.questionCount} ข้อแล้ว กรุณาตรวจทานทุกข้อ</p>}
      {saveState === 'conflict' && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" role="alert" data-testid="key-conflict">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" /><span className="min-w-0 flex-1">เฉลยนี้ถูกแก้ไขจากหน้าต่างหรืออุปกรณ์อื่น ระบบไม่บันทึกทับให้ โหลดฉบับล่าสุดก่อนแก้ไขต่อ</span>
          <Button type="button" size="sm" variant="outline" onClick={() => { dropBackup(exam.id, setLabel); onReload() }} data-testid="key-reload">โหลดฉบับล่าสุด</Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-3 shadow-soft lg:sticky lg:top-2 lg:z-10" data-testid="key-toolbar">
        {!readOnly && <Button type="button" size="sm" onClick={async () => { if (await save()) toast('บันทึกฉบับร่างแล้ว', 'success') }} disabled={!dirty || saveState === 'saving' || saveState === 'conflict'} data-testid="key-save"><Save />บันทึกฉบับร่าง</Button>}
        {!readOnly && <Button type="button" size="sm" variant="outline" onClick={() => setDialog('paste')} data-testid="key-open-paste"><ClipboardPaste />วางเฉลยหลายข้อ</Button>}
        {!readOnly && <Button type="button" size="sm" variant="outline" onClick={() => setDialog('copy')} data-testid="key-open-copy"><Copy />คัดลอกเฉลย</Button>}
        <Button type="button" size="sm" variant="outline" onClick={() => setDialog('history')} data-testid="key-open-history"><History />ประวัติเฉลย{versions.length ? ` (${versions.length})` : ''}</Button>
        {undo && !readOnly && <Button type="button" size="sm" variant="ghost" onClick={() => { setDraft(undo); setUndo(null) }} data-testid="key-undo"><Undo2 />เลิกทำการแทนที่</Button>}
        <span className="ml-auto flex items-center gap-2">
          <span className={cn('text-sm', saveKind === 'saved' ? 'text-muted-foreground' : saveKind === 'error' || saveKind === 'conflict' ? 'text-destructive' : 'text-foreground')} role="status" data-testid="key-save-state" data-save-state={saveKind}>{saveLabel}</span>
          {!readOnly && <Button type="button" size="sm" variant="success" onClick={() => void openPublish()} disabled={saveState === 'conflict'} data-testid="key-open-publish"><Send />ตรวจสอบและเผยแพร่</Button>}
        </span>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="min-w-0 rounded-2xl border border-border bg-card p-3 shadow-soft sm:p-4" aria-label="ตารางเฉลย">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-40 flex-1">
              <p className="text-sm font-medium" data-testid="key-progress">กำหนดแล้ว {check.setCount} จาก {left} ข้อ{draft.cancelled.length ? ` · ยกเลิก ${draft.cancelled.length} ข้อ` : ''}</p>
              <ProgressBar value={left ? (check.setCount * 100) / left : 0} label="ความคืบหน้าการกำหนดเฉลย" className="mt-1" />
            </div>
            <label className="flex items-center gap-2 text-sm">ค้นหาเลขข้อ
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="เช่น 12 หรือ 21-30" className="w-36" inputMode="numeric" data-testid="key-search" />
            </label>
          </div>
          <div className="mt-3">
            <Chips<Filter> label="กรองข้อ" value={filter} onChange={setFilter} options={[
              { key: 'all', label: 'ทุกข้อ', count: facts.questionCount },
              { key: 'unset', label: 'ยังไม่กำหนดเฉลย', count: check.unset.length },
              { key: 'cancelled', label: 'ข้อที่ยกเลิก', count: draft.cancelled.length },
            ]} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">แป้นพิมพ์: เลือกแถวแล้วกด {letters.join(' ')} (หรือ A–E, 1–5) เพื่อกำหนดเฉลยและไปข้อถัดไป · ↑ ↓ เลื่อนข้อ · Backspace ล้างเฉลย</p>

          <div role="table" aria-label="เฉลยรายข้อ" className="mt-3" data-testid="key-table">
            <div role="row" className="hidden grid-cols-[3rem_minmax(0,1fr)_6rem_8rem_6.5rem] items-center gap-2 border-b border-border px-2 pb-2 text-xs font-medium text-muted-foreground sm:grid">
              <span role="columnheader">ข้อ</span><span role="columnheader">เฉลย</span><span role="columnheader">คะแนน</span><span role="columnheader">สถานะ</span><span role="columnheader" className="text-right">ยกเลิกข้อ</span>
            </div>
            {visible.length === 0 && <p className="px-2 py-6 text-center text-sm text-muted-foreground" data-testid="key-no-rows">{filter === 'unset' ? 'กำหนดเฉลยครบทุกข้อแล้ว' : filter === 'cancelled' ? 'ไม่มีข้อที่ยกเลิก' : 'ไม่พบข้อที่ค้นหา'}</p>}
            {visible.map((q) => {
              const answer = draft.answers[q - 1]
              const cancelled = draft.cancelled.includes(q)
              const scoreText = draft.scoreMode === 'custom' ? draft.scores?.[q - 1] ?? '' : ''
              const scoreBad = draft.scoreMode === 'custom' && parseScore(scoreText) === null
              return (
                <div key={q} role="row" tabIndex={q === focusQ ? 0 : -1} ref={(el) => { if (el) rows.current.set(q, el); else rows.current.delete(q) }}
                  onKeyDown={(e) => onRowKey(e, q)} onFocus={() => { if (q !== focusQ) setFocusQ(q) }} data-testid="key-row" data-q={q} data-answer={answer} data-cancelled={cancelled || undefined}
                  className={cn('grid grid-cols-[2.25rem_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 border-b border-border/60 px-1 py-2 outline-none focus-visible:bg-accent sm:grid-cols-[3rem_minmax(0,1fr)_6rem_8rem_6.5rem] sm:px-2', cancelled && 'bg-muted/60')}>
                  <span role="cell" className="text-sm font-semibold tabular-nums">{q}</span>
                  <span role="cell" className="flex flex-wrap gap-1.5">
                    {letters.map((l, i) => (
                      <button key={l} type="button" tabIndex={-1} disabled={readOnly || cancelled} aria-pressed={answer === i + 1} aria-label={`ข้อ ${q} เฉลย ${l}`}
                        onClick={() => { edit(setAnswer(draft, q, answer === i + 1 ? 0 : i + 1)); setFocusQ(q) }} data-testid="key-choice" data-choice={i + 1}
                        className={cn('flex size-9 items-center justify-center rounded-full border text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50',
                          answer === i + 1 ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:bg-accent')}>{l}</button>
                    ))}
                  </span>
                  <span role="cell" className="col-start-2 row-start-2 sm:col-start-3 sm:row-start-1">
                    {draft.scoreMode === 'custom' ? (
                      <Input value={scoreText} onChange={(e) => edit(setScore(draft, q, e.target.value))} disabled={readOnly} inputMode="decimal" aria-label={`คะแนนข้อ ${q}`} aria-invalid={scoreBad || undefined}
                        className={cn('h-8 w-20 px-2 text-sm', scoreBad && 'border-destructive')} data-testid="key-score" />
                    ) : <span className="text-sm tabular-nums text-muted-foreground" data-testid="key-score-equal">{Math.abs(each * 100 - Math.round(each * 100)) < 1e-9 ? formatScore(each) : each.toFixed(4)}</span>}
                  </span>
                  <span role="cell" className="col-start-3 row-start-2 justify-self-end sm:col-start-4 sm:row-start-1 sm:justify-self-start" data-testid="key-status">
                    {cancelled ? <Pill tone="muted">ยกเลิก</Pill> : answer ? <Pill tone="secondary">กำหนดแล้ว</Pill> : <Pill tone="warning">ยังไม่กำหนด</Pill>}
                  </span>
                  <span role="cell" className="col-start-3 row-start-1 justify-self-end sm:col-start-5">
                    {!readOnly && (
                      <button type="button" tabIndex={-1} onClick={() => edit(toggleCancelled(draft, q))} aria-label={cancelled ? `นำข้อ ${q} กลับมาใช้` : `ยกเลิกข้อ ${q}`} data-testid="key-cancel"
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-border px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
                        {cancelled ? <><RotateCcw className="size-3.5" aria-hidden="true" /><span className="hidden sm:inline">นำกลับ</span></> : <><Ban className="size-3.5" aria-hidden="true" /><span className="hidden sm:inline">ยกเลิกข้อ</span></>}
                      </button>
                    )}
                  </span>
                </div>
              )
            })}
          </div>
        </section>

        <aside className="min-w-0 space-y-4 lg:sticky lg:top-20 lg:self-start">
          <section className="rounded-2xl border border-border bg-card p-4 shadow-soft" data-testid="key-status-card">
            <h2 className="text-sm font-semibold">สถานะเฉลย{setLabel ? ` ${setName(setLabel)}` : ''}</h2>
            {activeInfo ? (
              <p className="mt-1 flex items-start gap-2 text-sm"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" /><span>ใช้ตรวจอยู่: <span className="font-medium">เวอร์ชัน {activeInfo.version}</span></span></p>
            ) : <p className="mt-1 flex items-start gap-2 text-sm"><Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" /><span>ยังไม่เคยเผยแพร่ ระบบจะยังไม่ใช้เฉลยนี้ตรวจจนกว่าจะกดเผยแพร่</span></p>}
            {check.problems.length > 0 ? (
              <ul className="mt-2 space-y-1 text-sm" data-testid="key-problems">
                {check.problems.map((p) => <li key={p.message} className="flex gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" /><span>{p.message}</span></li>)}
              </ul>
            ) : <p className="mt-2 text-sm text-success" data-testid="key-ready">เฉลยพร้อมเผยแพร่</p>}
          </section>

          <section className="rounded-2xl border border-border bg-card p-4 shadow-soft" data-testid="key-rules">
            <h2 className="text-sm font-semibold">คะแนนและกติกา</h2>
            <fieldset className="mt-2 space-y-1.5" disabled={readOnly}>
              <legend className="text-sm font-medium">คะแนนรายข้อ</legend>
              <label className="flex items-start gap-2 text-sm"><input type="radio" name="score-mode" className="mt-1" checked={draft.scoreMode === 'equal'} onChange={() => edit(setScoreMode(draft, 'equal', facts))} data-testid="key-mode-equal" /><span>เท่ากันทุกข้อ (ข้อละ {eachText})</span></label>
              <label className="flex items-start gap-2 text-sm"><input type="radio" name="score-mode" className="mt-1" checked={draft.scoreMode === 'custom'} onChange={() => edit(setScoreMode(draft, 'custom', facts))} data-testid="key-mode-custom" /><span>กำหนดแต่ละข้อ{draft.scoreMode === 'custom' && <span className={cn('block text-xs', check.problems.some((p) => p.at === 'scores') ? 'text-destructive' : 'text-muted-foreground')} data-testid="key-score-total">รวม {formatScore(check.scoreTotal)} จาก {formatScore(facts.sectionMax)} คะแนน</span>}</span></label>
            </fieldset>
            <label className="mt-3 block text-sm font-medium">ข้อที่เว้นว่าง
              <NativeSelect value={draft.blankRule} disabled={readOnly} onChange={(e) => edit({ ...draft, blankRule: e.target.value as BlankRule })} className="mt-1 w-full min-w-0" data-testid="key-blank-rule">
                <option value="zero">{BLANK_RULE_LABEL.zero}</option>
                <option value="review">{BLANK_RULE_LABEL.review}</option>
              </NativeSelect>
            </label>
            <p className="mt-3 text-sm"><span className="font-medium">ฝนมากกว่าหนึ่งตัวเลือก หรือรอยฝนไม่ชัดเจน</span><span className="block text-muted-foreground">ส่งให้ครูตรวจทานเสมอ ระบบไม่เดาคำตอบ</span></p>

            <fieldset className="mt-3 space-y-1.5 border-t border-border pt-3" disabled={readOnly || draft.cancelled.length === 0} data-testid="key-cancel-policy">
              <legend className="text-sm font-medium">ข้อที่ยกเลิก{draft.cancelled.length ? ` (${draft.cancelled.length} ข้อ: ข้อ ${draft.cancelled.join(', ')})` : ''}</legend>
              {draft.cancelled.length === 0 ? <p className="text-sm text-muted-foreground">ยังไม่มีข้อที่ยกเลิก กด "ยกเลิกข้อ" ในตารางเมื่อข้อใดใช้ไม่ได้</p> : (
                <>
                  <p className="text-xs text-muted-foreground">คุณครูต้องเลือกเอง ระบบไม่เลือกให้</p>
                  {(['full_marks', 'drop'] as CancelPolicy[]).map((p) => (
                    <label key={p} className="flex items-start gap-2 text-sm">
                      <input type="radio" name="cancel-policy" className="mt-1" checked={draft.cancelPolicy === p} onChange={() => edit({ ...draft, cancelPolicy: p })} data-testid={`key-policy-${p}`} />
                      <span>{CANCEL_POLICY_LABEL[p]}
                        <span className="block text-xs text-muted-foreground">{p === 'full_marks'
                          ? 'ทุกคนได้คะแนนของข้อที่ยกเลิก ไม่ว่าจะตอบอะไร คะแนนเต็มเท่าเดิม'
                          : `คิดคะแนนจากข้อที่เหลือ ${left} ข้อ แล้วเทียบเป็นคะแนนเต็ม ${formatScore(facts.sectionMax)} คะแนนเท่าเดิม`}</span>
                      </span>
                    </label>
                  ))}
                </>
              )}
            </fieldset>
          </section>
        </aside>
      </div>

      <PasteDialog key={dialog === 'paste' ? 'paste-open' : 'paste-closed'} open={dialog === 'paste'} onOpenChange={(o) => setDialog(o ? 'paste' : null)} facts={facts} draft={draft}
        onApply={(entries) => { setUndo(draft); edit(applyPaste(draft, entries)); toast(`นำเข้าเฉลย ${entries.length} ข้อแล้ว`, 'success') }} />
      {dialog === 'publish' && <PublishDialog open onOpenChange={(o) => !o && setDialog(null)} facts={facts} draft={draft} setLabel={setLabel} examSets={sets} groups={boot.groups}
        active={activeKey} activeInfo={activeInfo} busy={busy} onPublish={(c) => void publish(c)} />}
      <HistoryDialog open={dialog === 'history'} onOpenChange={(o) => setDialog(o ? 'history' : null)} facts={facts} versions={versions} activeVersionId={activeVersionId} readOnly={readOnly}
        loadVersion={getKeyVersion} onRestore={restore} onActivate={activate} />
      <CopyDialog key={dialog === 'copy' ? 'copy-open' : 'copy-closed'} open={dialog === 'copy'} onOpenChange={(o) => setDialog(o ? 'copy' : null)} sources={sources} hasAnswers={draft.answers.some((a) => a > 0)} busy={busy} onCopy={(id) => void copyFrom(id)} />
      <ConfirmDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)} title={confirm?.title ?? ''} description={confirm?.description ?? ''} confirmLabel={confirm?.label ?? 'ยืนยัน'}
        onConfirm={async () => { await confirm?.run(); setConfirm(null) }} />
    </div>
  )
}
