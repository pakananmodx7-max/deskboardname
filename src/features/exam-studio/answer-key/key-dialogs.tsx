import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { formatScore } from '@/features/exam-studio/model'
import { Pill } from '@/features/student-portal-v2/ui'
import { cn } from '@/lib/utils'
import type { KeyVersionInfo, SheetPrintGroup } from '@/services/exam-key-service'

import {
  BLANK_RULE_LABEL, CANCEL_POLICY_LABEL, checkKey, diffIsEmpty, diffKeys, draftAsKey, letterOf, lettersOf, parseAnswerPaste, setName,
  type KeyDraft, type KeyFacts, type PasteEntry, type PublishedKey,
} from './model'

const dateTime = (iso: string) => new Date(iso).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })

/** a compact read-only view of a key: question number over its answer */
export function KeyGrid({ k, facts, testId }: { k: PublishedKey; facts: KeyFacts; testId?: string }) {
  return (
    <ol className="grid grid-cols-5 gap-1 text-center text-xs sm:grid-cols-10" data-testid={testId}>
      {k.items.map((i) => (
        <li key={i.question} className={cn('rounded-md border border-border px-1 py-1 leading-tight', i.rule === 'cancelled' && 'bg-muted text-muted-foreground')}>
          <span className="block text-[10px] text-muted-foreground">{i.question}</span>
          <span className="block font-semibold">{i.rule === 'cancelled' ? 'ยกเลิก' : letterOf(facts, i.correct) || '—'}</span>
        </li>
      ))}
    </ol>
  )
}

// ── paste many answers ───────────────────────────────────────────────────────────────────────────
export function PasteDialog({ open, onOpenChange, facts, draft, onApply }: { open: boolean; onOpenChange: (o: boolean) => void; facts: KeyFacts; draft: KeyDraft; onApply: (entries: PasteEntry[]) => void }) {
  const [text, setText] = useState('')
  const [start, setStart] = useState('1')
  const startAt = /^\d{1,3}$/.test(start.trim()) ? Number(start) : 0
  const result = useMemo(() => (text.trim() ? parseAnswerPaste(text, facts, startAt) : null), [text, facts, startAt])
  const changed = result ? result.entries.filter((e) => draft.answers[e.question - 1] !== e.choice).length : 0
  const replaced = result ? result.entries.filter((e) => draft.answers[e.question - 1] !== 0 && draft.answers[e.question - 1] !== e.choice).length : 0
  const ok = result !== null && result.errors.length === 0 && result.entries.length > 0
  const letters = lettersOf(facts)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl" data-testid="key-paste">
        <DialogHeader>
          <DialogTitle>วางเฉลยหลายข้อ</DialogTitle>
          <DialogDescription>
            วางเฉลยเรียงตามข้อ เช่น <span className="font-medium text-foreground">{letters.join(' ')} {letters[0]} {letters[1]}</span> หรือระบุเลขข้อ เช่น <span className="font-medium text-foreground">1.{letters[0]} 2.{letters[1]}</span> ใช้ได้ทั้ง ก ข ค ง จ และ A B C D E คั่นด้วยช่องว่าง จุลภาค หรือขึ้นบรรทัดใหม่
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block text-sm font-medium">เฉลยที่วาง
            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} className="mt-1 font-mono" placeholder={`${letters.join(' ')} …`} autoFocus data-testid="key-paste-text" />
          </label>
          {result?.mode !== 'numbered' && (
            <label className="flex items-center gap-2 text-sm">เริ่มที่ข้อ
              <Input value={start} onChange={(e) => setStart(e.target.value)} inputMode="numeric" className="w-20" aria-label="เริ่มที่ข้อ" data-testid="key-paste-start" />
              <span className="text-muted-foreground">จาก {facts.questionCount} ข้อ</span>
            </label>
          )}
          {result && (
            <div className="space-y-2" data-testid="key-paste-preview">
              <p className="text-sm">
                <span className="font-medium">ตัวอย่างก่อนนำเข้า:</span> อ่านได้ {result.entries.length} ข้อ{result.mode === 'numbered' ? ' (ระบุเลขข้อ)' : ''}
                {ok && <> · เปลี่ยนจากเดิม {changed} ข้อ{replaced > 0 && <span className="font-medium text-warning"> (ทับเฉลยเดิม {replaced} ข้อ)</span>}</>}
              </p>
              {result.errors.map((m, i) => <p key={i} role="alert" className="flex gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-2 text-sm text-destructive" data-testid="key-paste-error"><XCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{m}</p>)}
              {result.warnings.map((m, i) => <p key={i} className="flex gap-2 rounded-lg border border-warning/40 bg-warning/10 p-2 text-sm" data-testid="key-paste-warning"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{m}</p>)}
              {result.entries.length > 0 && (
                <ol className="grid max-h-48 grid-cols-5 gap-1 overflow-y-auto text-center text-xs sm:grid-cols-10">
                  {result.entries.map((e, i) => {
                    const was = draft.answers[e.question - 1]
                    return (
                      <li key={i} className={cn('rounded-md border px-1 py-1 leading-tight', was !== e.choice ? 'border-primary/50 bg-primary-light' : 'border-border')}>
                        <span className="block text-[10px] text-muted-foreground">{e.question}</span>
                        <span className="block font-semibold">{letterOf(facts, e.choice)}</span>
                      </li>
                    )
                  })}
                </ol>
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>ยกเลิก</Button>
          <Button type="button" disabled={!ok} onClick={() => { if (result) { onApply(result.entries); setText(''); onOpenChange(false) } }} data-testid="key-paste-apply">นำเข้า {ok ? `${result.entries.length} ข้อ` : ''}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── check, confirm, publish ──────────────────────────────────────────────────────────────────────
type Level = 'ok' | 'bad' | 'warn' | 'info'
const ICON: Record<Level, typeof Info> = { ok: CheckCircle2, bad: XCircle, warn: AlertTriangle, info: Info }
const COLOR: Record<Level, string> = { ok: 'text-success', bad: 'text-destructive', warn: 'text-warning', info: 'text-muted-foreground' }

export interface PublishChoice { cancelPolicy: KeyDraft['cancelPolicy']; acknowledgeChanges: boolean; note: string }

export function PublishDialog({ open, onOpenChange, facts, draft, setLabel, examSets, groups, active, activeInfo, busy, onPublish }: {
  open: boolean; onOpenChange: (o: boolean) => void; facts: KeyFacts; draft: KeyDraft; setLabel: string; examSets: string[]
  groups: SheetPrintGroup[]; active: PublishedKey | null; activeInfo: KeyVersionInfo | null; busy: boolean; onPublish: (c: PublishChoice) => void
}) {
  const [policyOk, setPolicyOk] = useState(false)
  const [ack, setAck] = useState(false)
  const [note, setNote] = useState('')
  const check = checkKey(draft, facts)
  const next = check.problems.length === 0 ? draftAsKey(draft, facts) : null
  const diff = active && next ? diffKeys(active, next, facts) : null
  const same = diff !== null && diffIsEmpty(diff)

  const rows: { level: Level; text: string; id: string }[] = []
  const has = (at: string) => check.problems.filter((p) => p.at === at)
  rows.push(check.unset.length === 0 && has('answers').length === 0
    ? { id: 'answers', level: 'ok', text: `เฉลยครบทุกข้อ (${check.setCount} ข้อ${check.cancelledCount ? ` และยกเลิก ${check.cancelledCount} ข้อ` : ''})` }
    : { id: 'answers', level: 'bad', text: has('answers').map((p) => p.message).join(' · ') })
  rows.push(has('exam').length === 0
    ? { id: 'count', level: 'ok', text: `จำนวนข้อตรงกับรายการสอบ (${facts.questionCount} ข้อ ${facts.choiceCount} ตัวเลือก)` }
    : { id: 'count', level: 'bad', text: has('exam').map((p) => p.message).join(' · ') })
  rows.push(has('scores').length === 0
    ? { id: 'scores', level: 'ok', text: draft.scoreMode === 'equal' ? `คะแนนเท่ากันทุกข้อ รวม ${formatScore(facts.sectionMax)} คะแนน` : `คะแนนรายข้อรวม ${formatScore(check.scoreTotal)} ตรงกับคะแนนเต็มส่วนปรนัย` }
    : { id: 'scores', level: 'bad', text: has('scores').map((p) => p.message).join(' · ') })
  if (check.cancelledCount || has('cancel').length) rows.push(has('cancel').length === 0
    ? { id: 'cancel', level: 'ok', text: `ข้อที่ยกเลิก ${check.cancelledCount} ข้อ (ข้อ ${draft.cancelled.join(', ')}): ${CANCEL_POLICY_LABEL[draft.cancelPolicy!]}` }
    : { id: 'cancel', level: 'bad', text: has('cancel').map((p) => p.message).join(' · ') })
  for (const w of check.warnings) rows.push({ id: `w-${w.message}`, level: 'warn', text: w.message })

  // answer sheets already printed for this paper set (blank sheets carry no set of their own)
  const mine = groups.filter((g) => !setLabel || g.setLabel === setLabel || g.setLabel === null)
  const fitting = mine.filter((g) => g.questionCount === facts.questionCount && g.choiceCount === facts.choiceCount)
  const unfit = mine.filter((g) => !fitting.includes(g))
  const count = (gs: SheetPrintGroup[]) => gs.reduce((n, g) => n + g.count, 0)
  if (mine.length === 0) rows.push({ id: 'sheets', level: 'info', text: examSets.length && groups.length ? `ยังไม่มีกระดาษคำตอบที่ออกให้${setName(setLabel)}` : 'ยังไม่ได้ออกกระดาษคำตอบของรายการสอบนี้ (ออกภายหลังได้)' })
  if (fitting.length) rows.push({ id: 'sheets', level: 'ok', text: `กระดาษคำตอบที่ออกแล้ว ${count(fitting)} รายการ ตรงกับเฉลยนี้ (${facts.questionCount} ข้อ ${facts.choiceCount} ตัวเลือก${setLabel ? ` · ${setName(setLabel)}` : ''})` })
  if (unfit.length) rows.push({ id: 'sheets-unfit', level: 'warn', text: `กระดาษคำตอบ ${count(unfit)} รายการพิมพ์จากแม่แบบ ${unfit[0].questionCount} ข้อ ${unfit[0].choiceCount} ตัวเลือก ไม่ตรงกับเฉลยนี้ ระบบจะไม่ใช้เฉลยนี้ตรวจกระดาษเหล่านั้น ต้องออกกระดาษใหม่ให้ตรงกับรายการสอบ` })
  if (setLabel) rows.push({ id: 'set', level: 'ok', text: `เฉลยนี้ใช้ตรวจเฉพาะกระดาษ${setName(setLabel)} เท่านั้น` })

  const needPolicy = check.cancelledCount > 0 && has('cancel').length === 0
  const needAck = active !== null
  const ready = check.problems.length === 0 && !same && (!needPolicy || policyOk) && (!needAck || ack)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl" data-testid="key-publish">
        <DialogHeader>
          <DialogTitle>ตรวจสอบและเผยแพร่เฉลย{setLabel ? ` ${setName(setLabel)}` : ''}</DialogTitle>
          <DialogDescription>การเผยแพร่จะสร้างเวอร์ชันใหม่ของเฉลยและใช้เวอร์ชันนั้นตรวจข้อสอบ นักเรียนมองไม่เห็นเฉลย และยังไม่มีการบันทึกหรือเผยแพร่คะแนนในขั้นตอนนี้</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <section>
            <h3 className="text-sm font-semibold">สรุปการตรวจสอบ</h3>
            <ul className="mt-1.5 space-y-1.5" data-testid="key-validation">
              {rows.map((r) => { const Icon = ICON[r.level]; return (
                <li key={r.id} className="flex gap-2 text-sm leading-snug" data-level={r.level} data-check={r.id}><Icon className={cn('mt-0.5 size-4 shrink-0', COLOR[r.level])} aria-hidden="true" /><span><span className="sr-only">{r.level === 'ok' ? 'ผ่าน: ' : r.level === 'bad' ? 'ไม่ผ่าน: ' : ''}</span>{r.text}</span></li>
              ) })}
            </ul>
          </section>

          <section className="rounded-xl border border-border p-3 text-sm">
            <h3 className="font-semibold">กติกาการให้คะแนน</h3>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
              <li>ข้อที่เว้นว่าง: {BLANK_RULE_LABEL[draft.blankRule]}</li>
              <li>ฝนมากกว่าหนึ่งตัวเลือก หรือรอยฝนไม่ชัดเจน: ส่งให้ครูตรวจทานเสมอ ระบบไม่เดาคำตอบ</li>
            </ul>
          </section>

          {needPolicy && (
            <label className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
              <input type="checkbox" className="mt-1 size-4" checked={policyOk} onChange={(e) => setPolicyOk(e.target.checked)} data-testid="key-confirm-policy" />
              <span>ยืนยันนโยบายสำหรับข้อที่ยกเลิก {check.cancelledCount} ข้อ: <span className="font-semibold">{CANCEL_POLICY_LABEL[draft.cancelPolicy!]}</span></span>
            </label>
          )}

          {active && activeInfo && (
            <section className="rounded-xl border border-border p-3" data-testid="key-impact">
              <h3 className="text-sm font-semibold">สิ่งที่เปลี่ยนจากเวอร์ชัน {activeInfo.version} ที่ใช้อยู่</h3>
              {!diff ? <p className="mt-1 text-sm text-muted-foreground">แก้ไขรายการที่ไม่ผ่านด้านบนก่อน จึงจะเทียบกับเวอร์ชันเดิมได้</p>
                : same ? <p className="mt-1 text-sm" data-testid="key-no-change">ฉบับร่างเหมือนกับเวอร์ชันที่ใช้อยู่ ไม่มีอะไรต้องเผยแพร่</p>
                : (
                  <>
                    <ul className="mt-1.5 max-h-40 space-y-1 overflow-y-auto text-sm" data-testid="key-changes">
                      {diff.changes.map((c) => (
                        <li key={`${c.question}-${c.kind}`}>ข้อ {c.question}: {c.kind === 'score' ? 'คะแนน' : c.kind === 'cancelled' ? 'ยกเลิกข้อ' : c.kind === 'restored' ? 'นำกลับมาใช้' : 'เฉลย'} <span className="font-medium">{c.from}</span> → <span className="font-medium">{c.to}</span></li>
                      ))}
                      {diff.policy && <li>นโยบายข้อที่ยกเลิก: {diff.policy.from ? CANCEL_POLICY_LABEL[diff.policy.from] : 'ไม่มี'} → {diff.policy.to ? CANCEL_POLICY_LABEL[diff.policy.to] : 'ไม่มี'}</li>}
                      {diff.blankRule && <li>ข้อที่เว้นว่าง: {BLANK_RULE_LABEL[diff.blankRule.from]} → {BLANK_RULE_LABEL[diff.blankRule.to]}</li>}
                      {diff.scoreMode && <li>รูปแบบคะแนน: {diff.scoreMode.from === 'equal' ? 'เท่ากันทุกข้อ' : 'กำหนดรายข้อ'} → {diff.scoreMode.to === 'equal' ? 'เท่ากันทุกข้อ' : 'กำหนดรายข้อ'}</li>}
                    </ul>
                    <p className="mt-2 rounded-lg bg-muted p-2 text-sm leading-relaxed" data-testid="key-regrade-note">
                      ผลกระทบต่อผลตรวจ: ยังไม่มีผลตรวจจากการสแกนในระบบ (การสแกนเปิดใช้ในระยะถัดไป) จึงไม่มีคะแนนใดเปลี่ยนในตอนนี้ เมื่อมีผลตรวจแล้ว ระบบจะแสดงตัวอย่างคะแนนก่อนและหลังให้ดูก่อนเสมอ และจะไม่เปลี่ยนคะแนนที่ครูยืนยันหรือเผยแพร่แล้วโดยอัตโนมัติ เวอร์ชัน {activeInfo.version} ยังถูกเก็บไว้ในประวัติ
                    </p>
                    <label className="mt-2 flex items-start gap-2 text-sm">
                      <input type="checkbox" className="mt-1 size-4" checked={ack} onChange={(e) => setAck(e.target.checked)} data-testid="key-confirm-changes" />
                      <span>ตรวจดูสิ่งที่เปลี่ยนแล้ว ยืนยันสร้างเวอร์ชัน {activeInfo.version + 1} และใช้ตรวจแทนเวอร์ชันเดิม</span>
                    </label>
                  </>
                )}
            </section>
          )}

          <label className="block text-sm font-medium">บันทึกช่วยจำของเวอร์ชันนี้ (ไม่บังคับ)
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} className="mt-1" placeholder="เช่น แก้เฉลยข้อ 12 ตามมติกลุ่มสาระ" data-testid="key-note" />
          </label>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>กลับไปแก้ไข</Button>
          <Button type="button" disabled={!ready || busy} onClick={() => onPublish({ cancelPolicy: check.cancelledCount ? draft.cancelPolicy : null, acknowledgeChanges: ack, note })} data-testid="key-publish-confirm">
            {busy ? 'กำลังเผยแพร่…' : active ? 'เผยแพร่เวอร์ชันใหม่' : 'เผยแพร่เฉลย'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── history ──────────────────────────────────────────────────────────────────────────────────────
export function HistoryDialog({ open, onOpenChange, facts, versions, activeVersionId, readOnly, loadVersion, onRestore, onActivate }: {
  open: boolean; onOpenChange: (o: boolean) => void; facts: KeyFacts; versions: KeyVersionInfo[]; activeVersionId: string | null; readOnly: boolean
  loadVersion: (v: KeyVersionInfo) => Promise<PublishedKey>; onRestore: (v: KeyVersionInfo, k: PublishedKey) => void; onActivate: (v: KeyVersionInfo) => void
}) {
  const [shown, setShown] = useState<Record<string, PublishedKey | 'loading' | 'error' | undefined>>({})
  const show = async (v: KeyVersionInfo): Promise<PublishedKey | null> => {
    const have = shown[v.id]
    if (have && have !== 'loading' && have !== 'error') return have
    setShown((s) => ({ ...s, [v.id]: 'loading' }))
    try { const k = await loadVersion(v); setShown((s) => ({ ...s, [v.id]: k })); return k } catch { setShown((s) => ({ ...s, [v.id]: 'error' })); return null }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl" data-testid="key-history">
        <DialogHeader>
          <DialogTitle>ประวัติเฉลย</DialogTitle>
          <DialogDescription>เวอร์ชันที่เผยแพร่แล้วแก้ไขไม่ได้ จะแก้เฉลยต้องเผยแพร่เป็นเวอร์ชันใหม่ ระบบตรวจด้วยเวอร์ชันที่กำหนดว่า "ใช้ตรวจอยู่" เท่านั้น ไม่เปลี่ยนเองตามเวอร์ชันล่าสุด</DialogDescription>
        </DialogHeader>
        {versions.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="key-history-empty">ยังไม่เคยเผยแพร่เฉลยของชุดนี้</p> : (
          <ul className="space-y-3">
            {versions.map((v) => {
              const k = shown[v.id]
              const inForce = v.id === activeVersionId
              return (
                <li key={v.id} className="rounded-xl border border-border p-3" data-testid="key-version" data-version={v.version}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">เวอร์ชัน {v.version}</span>
                    {inForce && <Pill tone="secondary">ใช้ตรวจอยู่</Pill>}
                    <span className="text-sm text-muted-foreground">{dateTime(v.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {v.questionCount} ข้อ · {v.choiceCount} ตัวเลือก · เต็ม {formatScore(v.sectionMax)} · {v.scoreMode === 'equal' ? 'คะแนนเท่ากันทุกข้อ' : 'คะแนนรายข้อ'}
                    {v.cancelledCount > 0 && v.cancelPolicy && <> · ยกเลิก {v.cancelledCount} ข้อ ({CANCEL_POLICY_LABEL[v.cancelPolicy]})</>}
                  </p>
                  {v.note && <p className="mt-1 text-sm">บันทึก: {v.note}</p>}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => void show(v)} data-testid="key-version-view">ดูเฉลย</Button>
                    {!readOnly && <Button type="button" size="sm" variant="outline" onClick={async () => { const got = await show(v); if (got) onRestore(v, got) }} data-testid="key-version-restore">นำมาแก้ไขเป็นฉบับร่าง</Button>}
                    {!readOnly && !inForce && <Button type="button" size="sm" variant="outline" onClick={() => onActivate(v)} data-testid="key-version-activate">ใช้เวอร์ชันนี้ตรวจ</Button>}
                  </div>
                  {k === 'loading' && <p className="mt-2 text-sm text-muted-foreground">กำลังโหลด…</p>}
                  {k === 'error' && <p className="mt-2 text-sm text-destructive" role="alert">โหลดเฉลยของเวอร์ชันนี้ไม่สำเร็จ</p>}
                  {k && k !== 'loading' && k !== 'error' && <div className="mt-2"><KeyGrid k={k} facts={facts} testId="key-version-grid" /></div>}
                </li>
              )
            })}
          </ul>
        )}
        <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>ปิด</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ── copy a key ───────────────────────────────────────────────────────────────────────────────────
export interface CopySource { id: string; label: string; detail: string }

export function CopyDialog({ open, onOpenChange, sources, hasAnswers, busy, onCopy }: { open: boolean; onOpenChange: (o: boolean) => void; sources: CopySource[]; hasAnswers: boolean; busy: boolean; onCopy: (sourceId: string) => void }) {
  const [picked, setPicked] = useState('')
  const [sure, setSure] = useState(false)
  const chosen = sources.find((s) => s.id === picked) ?? null
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="key-copy">
        <DialogHeader>
          <DialogTitle>คัดลอกเฉลย</DialogTitle>
          <DialogDescription>คัดลอกเฉลยจากชุดอื่นหรือรายการสอบอื่นที่มีจำนวนข้อและตัวเลือกเท่ากันมาเป็นฉบับร่าง แล้วแก้เฉพาะข้อที่ต่างกัน เฉลยต้นทางไม่ถูกแก้ไข</DialogDescription>
        </DialogHeader>
        {sources.length === 0 ? <p className="text-sm text-muted-foreground" data-testid="key-copy-empty">ยังไม่มีเฉลยอื่นที่มีจำนวนข้อและตัวเลือกเท่ากับรายการสอบนี้</p> : (
          <div className="space-y-3">
            <label className="block text-sm font-medium">คัดลอกจาก
              <NativeSelect value={picked} onChange={(e) => { setPicked(e.target.value); setSure(false) }} className="mt-1 w-full min-w-0" data-testid="key-copy-source">
                <option value="">เลือกเฉลยต้นทาง</option>
                {sources.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </NativeSelect>
            </label>
            {chosen && <p className="text-sm text-muted-foreground">{chosen.detail}</p>}
            {hasAnswers && chosen && (
              <label className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
                <input type="checkbox" className="mt-1 size-4" checked={sure} onChange={(e) => setSure(e.target.checked)} data-testid="key-copy-sure" />
                <span>ฉบับร่างปัจจุบันมีเฉลยอยู่แล้ว ยืนยันแทนที่ด้วยเฉลยที่คัดลอกมา (เวอร์ชันที่เผยแพร่แล้วไม่ถูกแตะต้อง)</span>
              </label>
            )}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>ยกเลิก</Button>
          <Button type="button" disabled={!chosen || busy || (hasAnswers && !sure)} onClick={() => chosen && onCopy(chosen.id)} data-testid="key-copy-apply">{busy ? 'กำลังคัดลอก…' : 'คัดลอกมาเป็นฉบับร่าง'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
