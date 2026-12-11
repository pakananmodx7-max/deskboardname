import { useCallback, useMemo, useState } from 'react'
import { AlertTriangle, ArrowLeft, CheckCircle2, ClipboardCheck, Copy, FileWarning, Lock, QrCode, ScanLine, SearchCheck, Sigma } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { formatScore } from '@/features/exam-studio/model'
import {
  filterReview, isBlocking, issueLabel, neighbours, NO_FILTER, queueOf, stateLabel, summariseReview, type ListState, type QueueMode, type ReviewFilter, type ReviewRow,
} from '@/features/exam-studio/review/model'
import { ReasonDialog } from '@/features/exam-studio/review/reason-dialog'
import { SheetWorkspace } from '@/features/exam-studio/review/sheet-workspace'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { learningErrorMessage } from '@/features/learning/errors'
import { Chips, EmptyState, ErrorState, Pill, ProgressBar, SkeletonRows, StatCard } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { confirmCleanResults, getScanBatch, listReviewResults, rekeyResults, setAsideResults, type RekeyItem } from '@/services/exam-review-service'
import { getExamSession } from '@/services/exam-studio-service'

const MODE_LABEL: Record<QueueMode, string> = { all: 'ตรวจทีละใบ', answers: 'ข้อที่ต้องตัดสิน', qr: 'QR ที่มีปัญหา', duplicate: 'กระดาษซ้ำ' }
const MODES: QueueMode[] = ['all', 'answers', 'qr', 'duplicate']

/** ตรวจทานผล — the sheets of one scan batch (or of the whole exam): what needs a person, and the split-screen review. */
export function ExamScanReviewPage() {
  const { batchId = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const { toast } = useToast()
  const scope = params.get('scope') === 'exam' ? 'exam' : 'batch'
  const sheet = params.get('sheet')
  const mode = (MODES.includes(params.get('mode') as QueueMode) ? params.get('mode') : 'all') as QueueMode
  const [filter, setFilter] = useState<ReviewFilter>(NO_FILTER)
  const [confirmAll, setConfirmAll] = useState(false)
  const [dropPages, setDropPages] = useState(false)
  const [rekey, setRekey] = useState<RekeyItem[] | null>(null)
  const [working, setWorking] = useState(false)

  const head = useLoad(async () => {
    const b = await getScanBatch(batchId)
    if (!b.installed || !b.batch) return { installed: b.installed, batch: null, exam: null }
    const e = await getExamSession(b.batch.examId)
    return { installed: e.installed, batch: b.batch, exam: e.item }
  }, [batchId])
  const examId = head.data?.batch?.examId ?? null
  const results = useLoad(() => (examId ? listReviewResults({ examId, batchId: scope === 'batch' ? batchId : undefined }) : Promise.resolve([] as ReviewRow[])), [examId, batchId, scope])
  const reloadResults = results.reload
  const onChanged = useCallback(() => reloadResults(), [reloadResults])

  const rows = useMemo(() => results.data ?? [], [results.data])
  const sum = useMemo(() => summariseReview(rows), [rows])
  const shown = useMemo(() => queueOf(filterReview(rows, filter), 'all').concat(filterReview(rows, filter).filter((r) => r.reviewState === 'set_aside')), [rows, filter])
  const queue = useMemo(() => queueOf(rows, mode), [rows, mode])
  const sets = useMemo(() => [...new Set(rows.flatMap((r) => (r.setLabel ? [r.setLabel] : [])))].sort(), [rows])

  const go = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) { if (v === null) p.delete(k); else p.set(k, v) }
    setParams(p)
  }
  const start = (m: QueueMode) => {
    const q = queueOf(rows, m)
    const first = (m === 'all' ? q.find((r) => r.reviewState === 'pending' && r.issues.length > 0) ?? q.find((r) => r.reviewState === 'pending') : q[0]) ?? q[0]
    if (!first) { toast('ไม่มีกระดาษในกลุ่มนี้', 'success'); return }
    go({ sheet: first.id, mode: m === 'all' ? null : m })
  }

  if (head.loading && !head.data) return <SkeletonRows rows={5} />
  if (head.error || !head.data) return <ErrorState message={head.error ?? 'โหลดข้อมูลไม่สำเร็จ'} onRetry={head.reload} />
  if (!head.data.installed) {
    return (
      <EmptyState icon={SearchCheck} title="เครื่องมือตรวจทานผลยังไม่ได้ติดตั้งในฐานข้อมูล" testId="review-not-installed">
        <p>ผู้ดูแลระบบต้องรัน Migration 0051 และ 0052 ก่อน ส่วนอื่นของระบบใช้งานได้ตามปกติ</p>
      </EmptyState>
    )
  }
  const { batch, exam } = head.data
  if (!batch || !exam) {
    return (
      <EmptyState icon={SearchCheck} title="ไม่พบชุดสแกนนี้" testId="review-batch-missing">
        <p>ชุดสแกนนี้ไม่มีอยู่ หรือไม่ใช่ของรายการสอบของคุณครู</p>
        <Button asChild className="mt-2" variant="outline"><Link to={`${STUDIO_BASE}/review`}>ไปหน้าตรวจทานผล</Link></Button>
      </EmptyState>
    )
  }

  if (sheet) {
    const n = neighbours(queue, sheet)
    return (
      <SheetWorkspace key={sheet} exam={exam} resultId={sheet} onChanged={onChanged}
        position={{ index: n.index, total: queue.length, previous: n.previous?.id ?? null, next: n.next?.id ?? null, label: MODE_LABEL[mode] }}
        onOpen={(id) => go({ sheet: id })} onBack={() => go({ sheet: null, mode: null })} />
    )
  }

  const archived = exam.status === 'archived'
  const noSheet = rows.filter((r) => r.problem === 'no_sheet' && r.reviewState === 'pending')
  const reviewedShare = sum.total ? Math.round((sum.reviewed / sum.total) * 100) : null
  // sheets marked with an older key, or scanned before a key was published: the teacher decides
  const stale = rows.filter((r) => r.reviewState === 'pending' && (r.issues.includes('key_outdated') || r.issues.includes('no_key')))
  const rekeyAll = async (apply: boolean, reason: string | null) => {
    const items: RekeyItem[] = []
    for (let i = 0; i < stale.length; i += 500) items.push(...(await rekeyResults(stale.slice(i, i + 500).map((r) => r.id), apply, reason)).items)
    return items
  }
  const previewRekey = async () => {
    setWorking(true)
    try { setRekey(await rekeyAll(false, null)) } catch (e) { toast(learningErrorMessage(e, 'ตรวจสอบเฉลยเวอร์ชันล่าสุดไม่สำเร็จ'), 'error') } finally { setWorking(false) }
  }
  const willChange = rekey?.filter((i) => i.status === 'change') ?? []
  const scoreMoves = willChange.filter((i) => i.previousScore !== i.newScore).length

  return (
    <div className="space-y-5" data-testid="review-page">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold leading-snug">ตรวจทานผล · {exam.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{exam.subjectName}{exam.subjectCode ? ` (${exam.subjectCode})` : ''} · {scope === 'batch' ? `ชุดสแกนเมื่อ ${new Date(batch.createdAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })} · ${batch.ink === 'pencil' ? 'ดินสอ' : 'ปากกาน้ำเงิน'}` : 'ผลสแกนทั้งหมดของรายการสอบ'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Chips label="ขอบเขตที่แสดง" value={scope} onChange={(v) => go({ scope: v === 'exam' ? 'exam' : null })} options={[{ key: 'batch', label: 'ชุดสแกนนี้' }, { key: 'exam', label: 'ทั้งรายการสอบ' }]} />
          <Button variant="outline" size="sm" asChild><Link to={`${STUDIO_BASE}/review?exam=${exam.id}`} data-testid="review-hub-link"><ArrowLeft className="size-4" />ชุดสแกนอื่น</Link></Button>
        </div>
      </div>

      <p className="flex items-start gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm" data-testid="review-page-note">
        <Lock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <span>คะแนนในหน้านี้ยังเป็น<strong>ผลเบื้องต้น</strong>ของคุณครูเท่านั้น การยืนยันกระดาษ<strong>ไม่ได้</strong>บันทึกลงสมุดคะแนน ไม่แจ้งเตือน และไม่เผยแพร่ให้นักเรียน ผลที่เครื่องอ่านไว้และภาพต้นฉบับแก้ไขไม่ได้</span>
      </p>
      {archived && <p className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" role="alert" data-testid="review-archived">รายการสอบนี้เก็บเข้าคลังแล้ว ดูผลได้ แต่แก้ไขหรือยืนยันไม่ได้</p>}

      {results.error ? <ErrorState message={results.error} onRetry={results.reload} /> : results.loading && !results.data ? <SkeletonRows rows={4} /> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="review-summary-cards">
            <StatCard icon={ScanLine} label="กระดาษทั้งหมด" value={String(sum.total)} sub={sum.setAside ? `ไม่ใช้ ${sum.setAside} ใบ` : undefined} testId="review-stat-total" />
            <StatCard icon={CheckCircle2} label="อ่านสำเร็จ" value={String(sum.read)} sub={`พร้อมยืนยัน ${sum.clean} ใบ`} tone="secondary" testId="review-stat-read" />
            <StatCard icon={SearchCheck} label="รอตรวจทาน" value={String(sum.todo)} sub={`ข้อที่ต้องตัดสิน ${sum.openQuestions} ข้อ`} tone="warning" testId="review-stat-todo" />
            <StatCard icon={QrCode} label="QR ไม่ถูกต้อง" value={String(sum.qr)} tone="warning" testId="review-stat-qr" />
            <StatCard icon={Copy} label="กระดาษซ้ำ" value={String(sum.duplicates)} sub="ต้องเลือกใบที่จะใช้" tone="warning" testId="review-stat-duplicates" />
            <StatCard icon={FileWarning} label="อ่านไม่ได้" value={String(sum.unreadable)} sub={sum.noSheet ? `ไม่พบกระดาษ ${sum.noSheet} หน้า` : undefined} tone="error" testId="review-stat-unreadable" />
            <StatCard icon={Sigma} label="คะแนนเบื้องต้นเฉลี่ย" value={sum.average !== null ? formatScore(sum.average) : '–'} sub={`จาก ${sum.scored} ใบที่มีคะแนน`} testId="review-stat-score" />
            <StatCard icon={ClipboardCheck} label="ตรวจทานแล้ว" value={`${sum.reviewed} / ${sum.total}`} sub={`ยืนยัน ${sum.confirmed} ใบ`} tone="secondary" testId="review-stat-reviewed" />
          </div>
          <ProgressBar value={reviewedShare} label={`ความคืบหน้าการตรวจทาน ${reviewedShare ?? 0}%`} tone="secondary" />

          {rows.length === 0 ? (
            <EmptyState icon={ScanLine} title="ชุดสแกนนี้ยังไม่มีผล" testId="review-empty"><p>สแกนกระดาษคำตอบก่อน แล้วกลับมาตรวจทาน</p><Button asChild className="mt-2"><Link to={`${STUDIO_BASE}/scan?exam=${exam.id}`}>ไปสแกนข้อสอบ</Link></Button></EmptyState>
          ) : (
            <>
              <section className="space-y-2" aria-label="เริ่มตรวจทาน">
                <h2 className="font-semibold">เริ่มตรวจทาน</h2>
                <div className="flex flex-wrap gap-2" data-testid="review-start">
                  <Button onClick={() => start('all')} data-testid="start-all"><SearchCheck className="size-4" />ตรวจทีละใบ</Button>
                  <Button variant="outline" onClick={() => start('answers')} disabled={queueOf(rows, 'answers').length === 0} data-testid="start-answers">ข้อที่ต้องตัดสินทั้งหมด ({queueOf(rows, 'answers').length} ใบ)</Button>
                  <Button variant="outline" onClick={() => start('qr')} disabled={queueOf(rows, 'qr').length === 0} data-testid="start-qr">QR ที่มีปัญหา ({queueOf(rows, 'qr').length})</Button>
                  <Button variant="outline" onClick={() => start('duplicate')} disabled={queueOf(rows, 'duplicate').length === 0} data-testid="start-duplicate">กระดาษซ้ำ ({queueOf(rows, 'duplicate').length})</Button>
                  {!archived && scope === 'batch' && <Button variant="outline" onClick={() => setConfirmAll(true)} disabled={sum.clean === 0} data-testid="confirm-clean"><CheckCircle2 className="size-4" />ยืนยันทุกใบที่อ่านครบ ({sum.clean})</Button>}
                  {!archived && noSheet.length > 0 && <Button variant="outline" onClick={() => setDropPages(true)} data-testid="drop-pages">ไม่ใช้หน้าที่ไม่พบกระดาษ ({noSheet.length})</Button>}
                </div>
                {stale.length > 0 && (
                  <p className="flex flex-wrap items-center gap-2 rounded-xl border border-warning/40 bg-warning/5 p-3 text-sm" data-testid="review-key-outdated">
                    <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden />
                    <span className="min-w-0 flex-1">มี {stale.length} ใบที่ยังไม่ได้ตรวจด้วยเฉลยที่ใช้อยู่ตอนนี้ (สแกนก่อนเผยแพร่เฉลย หรือเฉลยถูกแก้หลังสแกน) ระบบไม่เปลี่ยนเฉลยให้เอง</span>
                    {!archived && <Button size="sm" variant="outline" onClick={previewRekey} disabled={working} data-testid="rekey-all">{working ? 'กำลังตรวจสอบ…' : 'ดูผลถ้าตรวจด้วยเฉลยล่าสุด'}</Button>}
                  </p>
                )}
              </section>

              <section className="space-y-3" aria-label="รายการกระดาษ">
                <h2 className="font-semibold">รายการกระดาษ</h2>
                <Chips<ListState> label="กรองตามสถานะ" value={filter.state} onChange={(state) => setFilter((f) => ({ ...f, state }))}
                  options={[{ key: 'all', label: 'ทั้งหมด', count: sum.total }, { key: 'todo', label: 'รอตรวจทาน', count: sum.todo }, { key: 'clean', label: 'พร้อมยืนยัน', count: sum.clean }, { key: 'confirmed', label: 'ยืนยันแล้ว', count: sum.confirmed }, { key: 'set_aside', label: 'ไม่ใช้', count: sum.setAside }]} />
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" data-testid="review-filters">
                  <NativeSelect value={filter.classroomId} onChange={(e) => setFilter((f) => ({ ...f, classroomId: e.target.value }))} aria-label="กรองตามห้องเรียน" data-testid="filter-room">
                    <option value="">ทุกห้องเรียน</option>
                    {exam.rooms.map((r) => <option key={r.classroomId} value={r.classroomId}>{r.classroomName}</option>)}
                  </NativeSelect>
                  <NativeSelect value={filter.set} onChange={(e) => setFilter((f) => ({ ...f, set: e.target.value }))} aria-label="กรองตามชุดข้อสอบ" disabled={sets.length === 0} data-testid="filter-set">
                    <option value="">ทุกชุดข้อสอบ</option>
                    {sets.map((s) => <option key={s} value={s}>ชุด {s}</option>)}
                  </NativeSelect>
                  <NativeSelect value={String(filter.minProblems)} onChange={(e) => setFilter((f) => ({ ...f, minProblems: Number(e.target.value) }))} aria-label="กรองตามจำนวนข้อที่มีปัญหา" data-testid="filter-problems">
                    <option value="0">ข้อที่มีปัญหา: ทั้งหมด</option><option value="1">ตั้งแต่ 1 ข้อ</option><option value="3">ตั้งแต่ 3 ข้อ</option><option value="5">ตั้งแต่ 5 ข้อ</option>
                  </NativeSelect>
                  <Input value={filter.text} onChange={(e) => setFilter((f) => ({ ...f, text: e.target.value }))} placeholder="ค้นหานักเรียน รหัส หรือชื่อไฟล์" aria-label="ค้นหานักเรียน" data-testid="filter-text" />
                </div>
                {shown.length === 0 ? <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground" data-testid="review-no-match">ไม่มีกระดาษที่ตรงกับตัวกรอง</p> : (
                  <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-soft">
                    <table className="w-full min-w-[720px] text-sm" data-testid="review-list">
                      <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                        <tr><th className="px-3 py-2 font-medium">นักเรียน</th><th className="px-3 py-2 font-medium">ห้อง</th><th className="px-3 py-2 font-medium">ชุด</th><th className="px-3 py-2 font-medium">สถานะ</th><th className="px-3 py-2 text-right font-medium">ข้อที่ต้องตัดสิน</th><th className="px-3 py-2 text-right font-medium">คะแนนเบื้องต้น</th><th className="px-3 py-2"><span className="sr-only">เปิด</span></th></tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {shown.map((r) => {
                          const st = stateLabel(r)
                          return (
                            <tr key={r.id} data-testid="review-row" data-state={r.reviewState} data-issues={r.issues.join(',')} data-id={r.id}>
                              <td className="px-3 py-2">{r.studentName ? <>{r.studentNumber !== null && <span className="text-muted-foreground">เลขที่ {r.studentNumber} · </span>}{r.studentName}{r.manualIdentity && <span className="text-xs text-muted-foreground"> (ครูระบุ)</span>}</> : <span className="text-muted-foreground">ยังไม่ระบุ</span>}<span className="block max-w-[16rem] truncate text-xs text-muted-foreground" title={r.sourceName}>{r.sourceName}{r.sourcePage > 1 ? ` หน้า ${r.sourcePage}` : ''}</span></td>
                              <td className="px-3 py-2">{r.classroomName ?? '–'}</td>
                              <td className="px-3 py-2">{r.setLabel ?? '–'}</td>
                              <td className="px-3 py-2"><Pill tone={st.tone}>{st.label}</Pill>{r.issues.length > 0 && r.reviewState !== 'set_aside' && <span className="mt-0.5 block text-xs text-muted-foreground">{r.issues.filter(isBlocking).concat(r.issues.filter((i) => !isBlocking(i))).slice(0, 2).map(issueLabel).join(' · ')}{r.issues.length > 2 ? ` +${r.issues.length - 2}` : ''}</span>}{r.reviewState === 'set_aside' && r.setAsideReason && <span className="mt-0.5 block text-xs text-muted-foreground">{r.setAsideReason}</span>}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{r.openCount || '–'}</td>
                              <td className="px-3 py-2 text-right tabular-nums" data-testid="review-row-score">{r.reviewedScore !== null ? `${formatScore(r.reviewedScore)}${r.sectionMax !== null ? ` / ${formatScore(r.sectionMax)}` : ''}` : '–'}{r.corrections > 0 && <span className="block text-xs text-muted-foreground">ครูแก้ {r.corrections} ข้อ</span>}</td>
                              <td className="px-3 py-2 text-right"><Button size="sm" variant={r.reviewState === 'pending' && r.issues.length ? 'default' : 'outline'} onClick={() => go({ sheet: r.id, mode: null })} data-testid="review-open">{r.reviewState === 'pending' && r.issues.length ? 'ตรวจ' : 'เปิดดู'}</Button></td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </>
      )}

      <ConfirmDialog open={confirmAll} onOpenChange={setConfirmAll} title={`ยืนยัน ${sum.clean} ใบที่อ่านครบ`} confirmLabel="ยืนยันทั้งหมด"
        description={'ระบบจะยืนยันเฉพาะกระดาษของชุดสแกนนี้ที่อ่านได้ครบทุกข้อและไม่มีปัญหาค้าง กระดาษที่มีข้อสังเกตหรือปัญหาจะไม่ถูกยืนยัน\nการยืนยันยังไม่บันทึกคะแนนลงสมุดคะแนน และไม่แจ้งนักเรียน'}
        onConfirm={async () => { try { const n = await confirmCleanResults(batch.id); toast(`ยืนยันแล้ว ${n} ใบ`, 'success'); setConfirmAll(false); onChanged() } catch (e) { toast(learningErrorMessage(e, 'ยืนยันไม่สำเร็จ'), 'error') } }} />
      <ReasonDialog open={rekey !== null} onOpenChange={(o) => !o && setRekey(null)} title="ตรวจด้วยเฉลยเวอร์ชันล่าสุด" confirmLabel={`ตรวจใหม่ ${willChange.length} ใบ`} presets={['เผยแพร่เฉลยหลังสแกน', 'เฉลยถูกแก้ไขหลังสแกน']} testId="rekey-all-dialog"
        description={`ตรวจใหม่ได้ ${willChange.length} ใบ (คะแนนเปลี่ยน ${scoreMoves} ใบ)${rekey?.some((i) => i.status === 'no_key') ? ` · ยังไม่มีเฉลยที่เผยแพร่ ${rekey.filter((i) => i.status === 'no_key').length} ใบ` : ''}${rekey?.some((i) => i.status === 'incompatible') ? ` · เฉลยไม่เข้ากับกระดาษ ${rekey.filter((i) => i.status === 'incompatible').length} ใบ` : ''}\nคำตอบที่ครูแก้ไว้ยังอยู่ ผลที่เครื่องอ่านไม่เปลี่ยน กระดาษที่ยืนยันแล้วไม่ถูกแตะต้อง การตรวจใหม่ถูกบันทึกในประวัติ`}
        onConfirm={async (reason) => {
          if (!willChange.length) { setRekey(null); return }
          try { const done = (await rekeyAll(true, reason)).filter((i) => i.status === 'change').length; toast(`ตรวจใหม่ด้วยเฉลยล่าสุดแล้ว ${done} ใบ`, 'success'); setRekey(null); onChanged() } catch (e) { toast(learningErrorMessage(e, 'ตรวจใหม่ไม่สำเร็จ'), 'error') }
        }} />
      <ReasonDialog open={dropPages} onOpenChange={setDropPages} title={`ไม่ใช้ ${noSheet.length} หน้าที่ไม่พบกระดาษคำตอบ`} confirmLabel="ไม่ใช้หน้าเหล่านี้" presets={['ไม่ใช่กระดาษคำตอบ', 'หน้าว่างหรือหน้าปก']} testId="drop-dialog"
        description="หน้าเหล่านี้ไม่มีกระดาษคำตอบที่ระบบรู้จัก จะถูกเก็บไว้เป็นประวัติและไม่นับเป็นงานค้าง นำกลับมาได้ภายหลัง"
        onConfirm={async (reason) => { try { const n = await setAsideResults(noSheet.map((r) => r.id), reason); toast(`เก็บเป็นประวัติแล้ว ${n} หน้า`, 'success'); setDropPages(false); onChanged() } catch (e) { toast(learningErrorMessage(e, 'ทำรายการไม่สำเร็จ'), 'error') } }} />
    </div>
  )
}
