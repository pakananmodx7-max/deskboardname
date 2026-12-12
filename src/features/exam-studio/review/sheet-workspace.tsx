import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, Copy, History, Lock, RotateCcw, ScanLine, UserSearch } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Disclosure } from '@/components/ui/disclosure'
import { useToast } from '@/components/ui/toast'
import { learningErrorMessage } from '@/features/learning/errors'
import { Chips, EmptyState, ErrorState, Pill, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { cn } from '@/lib/utils'
import {
  chooseSet, confirmResult, downloadScanImage, getReviewDetail, getScanBatch, pickThisResult, rekeyResults, reopenResult, restoreResult, reviewImageUrl, saveReread, setAsideResults,
  type RekeyItem, type ReviewDetail,
} from '@/services/exam-review-service'
import type { ExamSession } from '@/services/exam-studio-service'
import { formatScore } from '../model'
import { parseGeometry } from '../omr/geometry'
import { PROBLEM_LABEL } from '../scan/scan-labels'
import { STUDIO_BASE } from '../studio-nav'
import { IdentifyDialog } from './identify-dialog'
import { SheetImageViewer } from './image-viewer'
import { confidenceOf, DEFAULT_LAYERS, describeLog, DUPLICATE_REASONS, isBlocking, issueLabel, lettersFor, questionRows, SET_ASIDE_REASONS, stateLabel, type ViewerLayers } from './model'
import { QuestionTable } from './question-table'
import { ReasonDialog } from './reason-dialog'
import { profileOfBatch, REREAD_PROBLEM, rereadStoredSheet } from './reread'

export interface WorkspacePosition { index: number; total: number; previous: string | null; next: string | null; label: string }
type Ask = null | 'set_aside' | 'use' | 'reopen' | 'confirm' | 'rekey' | { set: string }
const when = (iso: string) => new Date(iso).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })
const score = (v: number | null, max: number | null) => (v === null ? '–' : `${formatScore(v)}${max !== null ? ` / ${formatScore(max)}` : ''}`)

function useImageSize(url: string | null) {
  const [size, setSize] = useState<{ url: string; w: number; h: number } | null>(null)
  useEffect(() => {
    if (!url) return
    const img = new Image()
    img.onload = () => setSize({ url, w: img.naturalWidth, h: img.naturalHeight })
    img.src = url
    return () => { img.onload = null }
  }, [url])
  return size && size.url === url ? { w: size.w, h: size.h } : null
}

/**
 * One scanned sheet beside what was read from it. Everything the teacher decides here goes through
 * a server function that checks ownership, records who decided what and why, and marks the sheet
 * again; the machine's reading and the stored picture are only ever shown.
 */
export function SheetWorkspace({ exam, resultId, position, onOpen, onBack, onChanged }: {
  exam: ExamSession
  resultId: string
  position: WorkspacePosition
  onOpen: (id: string) => void
  onBack: () => void
  onChanged: () => void
}) {
  const { toast } = useToast()
  const detail = useLoad(() => getReviewDetail(resultId), [resultId])
  const reloadDetail = detail.reload
  const d = detail.data
  const [url, setUrl] = useState<{ path: string; url: string } | null>(null)
  const [layers, setLayers] = useState<ViewerLayers>(DEFAULT_LAYERS)
  const [focus, setFocus] = useState<number | null>(null)
  const [pane, setPane] = useState<'image' | 'answers'>('image')
  const [identify, setIdentify] = useState(false)
  const [ask, setAsk] = useState<Ask>(null)
  const [rekey, setRekey] = useState<RekeyItem | null>(null)
  const [busy, setBusy] = useState(false)
  const archived = exam.status === 'archived'

  const path = d && !d.row.imageRemoved ? d.row.imagePath : null
  useEffect(() => {
    if (!path) return
    let gone = false
    reviewImageUrl(path).then((u) => { if (!gone) setUrl({ path, url: u }) }).catch((e) => { if (!gone) toast(learningErrorMessage(e, 'เปิดภาพไม่สำเร็จ'), 'error') })
    return () => { gone = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path])
  const imageUrl = url && url.path === path ? url.url : null
  const natural = useImageSize(imageUrl)

  const geometry = useMemo(() => { try { return d?.template ? parseGeometry(d.template.geometry) : null } catch { return null } }, [d?.template])
  const letters = useMemo(() => (d?.template ? lettersFor(d.template.choiceStyle, d.template.choiceCount) : []), [d?.template])
  const rows = useMemo(() => (d ? questionRows(d.raw.questions, d.answers, d.corrected, d.marked) : []), [d])
  const conf = useMemo(() => confidenceOf(rows), [rows])

  const changed = useCallback(() => { reloadDetail(); onChanged() }, [reloadDetail, onChanged])
  const run = async (fn: () => Promise<void>, fail: string) => {
    setBusy(true)
    try { await fn() } catch (e) { toast(learningErrorMessage(e, fail), 'error') } finally { setBusy(false) }
  }

  const reread = useCallback(async (detailNow: ReviewDetail) => {
    if (!detailNow.template || !detailNow.row.imagePath) { toast('ไม่มีภาพหรือแม่แบบของกระดาษใบนี้ จึงอ่านใหม่ไม่ได้', 'error'); return }
    if (detailNow.template.pages > 1) { toast('กระดาษคำตอบแบบหลายหน้าที่อ่าน QR ไม่ได้ ระบบไม่เดาเลขหน้า ให้สแกนกระดาษใบนี้ใหม่', 'error'); return }
    setBusy(true)
    try {
      const [{ batch }, picture] = await Promise.all([getScanBatch(detailNow.row.batchId), downloadScanImage(detailNow.row.imagePath)])
      if (!batch) throw new Error('ไม่พบชุดสแกนของกระดาษใบนี้')
      const { read, payload } = await rereadStoredSheet(picture, detailNow.template.geometry, 1, profileOfBatch(batch))
      if (read.problem) { toast(REREAD_PROBLEM[read.geometry?.verdict === 'retake' ? 'geometry' : read.problem] ?? 'อ่านคำตอบจากภาพไม่สำเร็จ', 'error'); return }
      const id = await saveReread(detailNow.row.id, payload)
      toast('อ่านคำตอบจากภาพแล้ว ผลใหม่ถูกเก็บเป็นรายการใหม่ ผลเดิมเก็บไว้เป็นประวัติ', 'success')
      onChanged(); onOpen(id)
    } catch (e) {
      toast(learningErrorMessage(e, 'อ่านคำตอบจากภาพไม่สำเร็จ'), 'error')
    } finally { setBusy(false) }
  }, [onChanged, onOpen, toast])

  if (detail.loading && !d) return <SkeletonRows rows={6} />
  if (detail.error) return <ErrorState message={detail.error} onRetry={detail.reload} />
  if (!d) return <EmptyState icon={ScanLine} title="ไม่พบผลสแกนนี้" testId="review-missing"><p>ผลสแกนนี้อาจไม่ใช่ของรายการสอบของคุณครู</p><Button className="mt-2" variant="outline" onClick={onBack}>กลับไปรายการ</Button></EmptyState>

  const row = d.row
  const state = stateLabel(row)
  const pending = row.reviewState === 'pending'
  const blocking = row.issues.filter(isBlocking)
  const soft = row.issues.filter((i) => !isBlocking(i))
  const sheetImage = row.status !== 'unreadable' || (row.problem !== null && ['no_qr', 'bad_qr', 'unknown_sheet', 'sheet_void'].includes(row.problem))
  const canEditAnswers = pending && !archived && row.status !== 'unreadable' && !!d.template
  const lockedNote = archived ? 'รายการสอบนี้เก็บเข้าคลังแล้ว แก้ไขไม่ได้'
    : row.reviewState === 'confirmed' ? 'กระดาษใบนี้ยืนยันแล้ว ถ้าต้องแก้ให้กด "เปิดตรวจทานใหม่" ก่อน'
    : row.reviewState === 'set_aside' ? 'ผลสแกนนี้ไม่ได้ใช้งาน เก็บไว้เป็นประวัติ' : null
  const canIdentify = pending && !archived && (row.issues.includes('identity') || row.issues.includes('student') || row.manualIdentity)
  const duplicates = d.siblings.filter((s) => s.reviewState !== 'set_aside' && !s.rereadOf?.includes(row.id) && s.id !== row.rereadOf)
  const others = d.siblings.filter((s) => !duplicates.includes(s))
  const setOptions = exam.setLabels.length > 1 ? exam.setLabels : []

  const previewRekey = () => run(async () => {
    const out = await rekeyResults([row.id], false, null)
    setRekey(out.items[0] ?? null); setAsk('rekey')
  }, 'ตรวจสอบเฉลยเวอร์ชันล่าสุดไม่สำเร็จ')

  const download = async () => {
    if (!row.imagePath) return
    try { window.location.assign(await reviewImageUrl(row.imagePath, `${row.studentCode ?? 'sheet'}-${row.sourcePage}.jpg`)) } catch (e) { toast(learningErrorMessage(e, 'ดาวน์โหลดภาพไม่สำเร็จ'), 'error') }
  }

  const info = (
    <div className="space-y-4" data-testid="review-info">
      <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-soft" aria-label="ข้อมูลกระดาษ">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-semibold leading-snug" data-testid="review-student">{row.studentName ?? 'ยังไม่ระบุนักเรียน'}</h2>
            <p className="text-sm text-muted-foreground">{row.sourceName}{row.sourcePage > 1 ? ` · หน้า ${row.sourcePage}` : ''} · สแกนเมื่อ {when(row.createdAt)}</p>
          </div>
          <span data-testid="review-state" data-state={row.reviewState}><Pill tone={state.tone}>{state.label}</Pill></span>
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm sm:grid-cols-3">
          <div><dt className="text-xs text-muted-foreground">รหัสนักเรียน</dt><dd className="tabular-nums" data-testid="review-code">{row.studentCode ?? '–'}</dd></div>
          <div><dt className="text-xs text-muted-foreground">ห้องเรียน</dt><dd data-testid="review-room">{row.classroomName ?? '–'}</dd></div>
          <div><dt className="text-xs text-muted-foreground">เลขที่</dt><dd className="tabular-nums">{row.studentNumber ?? '–'}</dd></div>
          <div><dt className="text-xs text-muted-foreground">ชุดข้อสอบ</dt><dd data-testid="review-set">{row.setLabel ?? (exam.setLabels.length > 1 ? 'ยังไม่รู้' : 'ชุดเดียว')}</dd></div>
          <div><dt className="text-xs text-muted-foreground">แม่แบบกระดาษ</dt><dd>{d.template ? `เวอร์ชัน ${d.template.version}` : '–'}</dd></div>
          <div><dt className="text-xs text-muted-foreground">เฉลยที่ใช้ตรวจ</dt><dd data-testid="review-key">{d.key ? <>เวอร์ชัน {d.key.version}{!d.key.isActive && <span className="text-warning"> (เก่ากว่าที่ใช้อยู่)</span>}</> : 'ยังไม่มี'}</dd></div>
          <div><dt className="text-xs text-muted-foreground">คะแนนเบื้องต้น (เครื่อง)</dt><dd className="tabular-nums" data-testid="review-machine-score">{score(row.preliminaryScore, row.sectionMax)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">คะแนนหลังตรวจทาน</dt><dd className="font-semibold tabular-nums" data-testid="review-score">{score(row.reviewedScore, row.sectionMax)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">ความมั่นใจของเครื่อง</dt><dd className="tabular-nums" data-testid="review-confidence">{conf ? <>เฉลี่ย {Math.round(conf.mean * 100)}% · ต่ำสุด {Math.round(conf.lowest * 100)}% (ข้อ {conf.lowestQ})</> : '–'}</dd></div>
        </dl>
        {d.summary && <p className="text-sm text-muted-foreground" data-testid="review-summary">ถูก {d.summary.correct} · ผิด {d.summary.wrong} · เว้นว่าง {d.summary.blank}{d.summary.void ? ` · ยกเลิก ${d.summary.void}` : ''}{d.summary.missing ? ` · ไม่มีคำตอบ ${d.summary.missing}` : ''} · ครูแก้ไข {row.corrections} ข้อ</p>}
        <p className="text-xs text-muted-foreground">
          {row.manualIdentity ? `ครูระบุตัวนักเรียนด้วยมือ${d.identifiedAt ? ` เมื่อ ${when(d.identifiedAt)}` : ''}` : row.sheetCode ? 'ระบุตัวจาก QR บนกระดาษ' : 'ยังไม่มีการระบุตัว'}
          {row.problem ? ` · เครื่องแจ้ง: ${PROBLEM_LABEL[row.problem] ?? row.problem}` : ''}
          {d.raw.quality?.warnings?.length ? ` · คุณภาพภาพ: ${d.raw.quality.warnings.join(', ')}` : ''}
          {row.rereadOf ? ' · ผลนี้ได้จากการอ่านภาพอีกครั้งหลังระบุตัว' : ''}
        </p>
        {row.reviewState === 'confirmed' && <p className="text-sm" data-testid="review-confirmed-note"><CheckCircle2 className="mr-1 inline size-4 text-success" aria-hidden />ยืนยันแล้ว{d.reviewedAt ? ` เมื่อ ${when(d.reviewedAt)}` : ''}{d.exceptionReason ? ` · ยอมรับข้อสังเกตด้วยเหตุผล: ${d.exceptionReason}` : ''}</p>}
        {row.reviewState === 'set_aside' && <p className="text-sm text-muted-foreground" data-testid="review-aside-note">ไม่ใช้ผลนี้{row.setAsideReason ? `: ${row.setAsideReason}` : ''}</p>}
      </section>

      {(pending || row.issues.length > 0) && row.reviewState !== 'set_aside' && (
        <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-soft" aria-label="สิ่งที่ต้องจัดการ" data-testid="review-issues">
          <h3 className="font-semibold">{row.issues.length ? 'สิ่งที่ต้องจัดการก่อนยืนยัน' : 'พร้อมยืนยัน'}</h3>
          {row.issues.length === 0 ? <p className="text-sm text-muted-foreground">อ่านได้ครบทุกข้อ ไม่มีปัญหาค้าง</p> : (
            <ul className="space-y-2">
              {row.issues.map((i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/40 bg-warning/5 px-3 py-2 text-sm" data-testid="review-issue" data-issue={i}>
                  <span className="flex min-w-0 items-start gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden /><span>{issueLabel(i)}{i === 'answers' ? ` (${row.openCount} ข้อ)` : ''}{!isBlocking(i) && <span className="text-muted-foreground"> · ยอมรับได้ถ้าระบุเหตุผล</span>}</span></span>
                  {!archived && pending && (
                    <span className="flex flex-wrap gap-1.5">
                      {(i === 'identity' || i === 'student') && <Button size="sm" onClick={() => setIdentify(true)} disabled={busy} data-testid="issue-identify"><UserSearch className="size-4" />ระบุตัวนักเรียน</Button>}
                      {i === 'reread' && <Button size="sm" onClick={() => reread(d)} disabled={busy} data-testid="issue-reread"><RotateCcw className="size-4" />อ่านคำตอบจากภาพ</Button>}
                      {i === 'set' && setOptions.map((s) => <Button key={s} size="sm" variant="outline" onClick={() => setAsk({ set: s })} disabled={busy} data-testid={`issue-set-${s}`}>ชุด {s}</Button>)}
                      {i === 'key_outdated' && <Button size="sm" variant="outline" onClick={previewRekey} disabled={busy} data-testid="issue-rekey">ตรวจด้วยเฉลยล่าสุด</Button>}
                      {i === 'answers' && <Button size="sm" variant="outline" onClick={() => { setPane('answers'); setFocus(rows.find((r) => r.open)?.q ?? null) }} data-testid="issue-answers">ดูข้อที่ต้องตัดสิน</Button>}
                      {i === 'no_key' && <Button size="sm" variant="outline" onClick={previewRekey} disabled={busy} data-testid="issue-usekey">ตรวจด้วยเฉลยที่เผยแพร่แล้ว</Button>}
                      {i === 'no_key' && <Button size="sm" variant="outline" asChild><Link to={`${STUDIO_BASE}/key?exam=${exam.id}`}>ไปกำหนดเฉลย</Link></Button>}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {duplicates.length > 0 && (
            <div className="space-y-2" data-testid="review-duplicates">
              <p className="flex items-center gap-2 text-sm font-medium"><Copy className="size-4 text-warning" aria-hidden />ผลสแกนของนักเรียนคนเดียวกัน ({duplicates.length + 1} ใบ) เลือกใบที่จะใช้ ใบที่เหลือเก็บไว้เป็นประวัติ ไม่ถูกลบ</p>
              <ul className="divide-y divide-border rounded-xl border border-border text-sm">
                {[row, ...duplicates].map((s) => (
                  <li key={s.id} className={cn('flex flex-wrap items-center justify-between gap-2 px-3 py-2', s.id === row.id && 'bg-primary/5')} data-testid="duplicate-row" data-current={s.id === row.id ? 'yes' : 'no'}>
                    <span className="min-w-0"><span className="block truncate">{s.id === row.id ? 'ใบนี้' : 'อีกใบ'} · {s.sourceName}{s.sourcePage > 1 ? ` หน้า ${s.sourcePage}` : ''}</span><span className="block text-xs text-muted-foreground">สแกน {when(s.createdAt)} · {stateLabel(s).label} · คะแนน {score(s.reviewedScore, s.sectionMax)}{s.openCount ? ` · ต้องตัดสิน ${s.openCount} ข้อ` : ''}</span></span>
                    {s.id === row.id
                      ? (!archived && pending && <Button size="sm" onClick={() => setAsk('use')} disabled={busy} data-testid="duplicate-use">ใช้ผลใบนี้</Button>)
                      : <Button size="sm" variant="outline" onClick={() => onOpen(s.id)} data-testid="duplicate-open">เปิดดู</Button>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {!archived && (
        <div className="flex flex-wrap gap-2" data-testid="review-actions">
          {pending && <Button onClick={() => (soft.length ? setAsk('confirm') : run(async () => { await confirmResult(row.id, null); toast('ยืนยันกระดาษใบนี้แล้ว', 'success'); changed(); if (position.next) onOpen(position.next) }, 'ยืนยันไม่สำเร็จ'))} disabled={busy || blocking.length > 0} title={blocking.length ? 'ต้องจัดการปัญหาที่ค้างอยู่ก่อน' : undefined} data-testid="review-confirm"><CheckCircle2 className="size-4" />{soft.length ? 'ยืนยันพร้อมเหตุผล' : 'ยืนยันกระดาษใบนี้'}</Button>}
          {canIdentify && !row.issues.includes('identity') && !row.issues.includes('student') && <Button variant="outline" onClick={() => setIdentify(true)} disabled={busy} data-testid="review-reidentify"><UserSearch className="size-4" />เปลี่ยนนักเรียน</Button>}
          {pending && <Button variant="outline" onClick={() => setAsk('set_aside')} disabled={busy} data-testid="review-set-aside">ไม่ใช้ผลนี้</Button>}
          {row.reviewState === 'confirmed' && <Button variant="outline" onClick={() => setAsk('reopen')} disabled={busy} data-testid="review-reopen">เปิดตรวจทานใหม่</Button>}
          {row.reviewState === 'set_aside' && <Button variant="outline" onClick={() => run(async () => { await restoreResult(row.id); toast('นำผลนี้กลับมาใช้แล้ว', 'success'); changed() }, 'นำกลับมาใช้ไม่สำเร็จ')} disabled={busy} data-testid="review-restore">นำผลนี้กลับมาใช้</Button>}
        </div>
      )}
      {pending && blocking.length > 0 && !archived && <p className="text-xs text-muted-foreground" data-testid="review-blocked">ยังยืนยันไม่ได้: {blocking.map(issueLabel).join(' · ')}</p>}

      {row.status !== 'unreadable' && d.template ? (
        <QuestionTable key={`${row.id}-${row.corrections}-${row.reviewState}`} resultId={row.id} rows={rows} letters={letters} image={sheetImage ? imageUrl : null} natural={natural}
          editable={canEditAnswers} lockedNote={lockedNote} cancelPolicy={d.key?.cancelPolicy ?? null} hasKey={!!d.marked} focus={focus}
          onFocus={(q) => setFocus(q)} onSaved={changed} />
      ) : (
        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground" data-testid="review-no-answers">
          {row.issues.includes('identity') ? 'ยังอ่านคำตอบไม่ได้เพราะไม่รู้ว่ากระดาษใบนี้ใช้แม่แบบใด ระบุตัวนักเรียนก่อน แล้วระบบจะอ่านคำตอบจากภาพที่เก็บไว้' : row.issues.includes('reread') ? 'ระบุตัวแล้ว กด "อ่านคำตอบจากภาพ" เพื่ออ่านคำตอบของกระดาษใบนี้' : 'กระดาษใบนี้อ่านไม่ได้ จึงไม่มีคำตอบ ให้สแกนใหม่ หรือกด "ไม่ใช้ผลนี้"'}
        </p>
      )}

      <Disclosure summary={<span className="inline-flex items-center gap-1.5"><History className="size-4" aria-hidden />ประวัติการตรวจทานของกระดาษใบนี้ ({d.log.length})</span>} data-testid="review-log">
        {d.log.length === 0 ? <p className="text-sm text-muted-foreground">ยังไม่มีการแก้ไข</p> : (
          <ol className="space-y-1.5 text-sm">
            {d.log.map((e) => (
              <li key={e.id} className="rounded-lg border border-border px-3 py-2" data-testid="log-row" data-action={e.action}>
                <span className="font-medium">{describeLog(e, letters)}</span>
                {e.previousScore !== null || e.newScore !== null ? <span className="text-muted-foreground"> · คะแนน {e.previousScore !== null ? formatScore(e.previousScore) : '–'} → {e.newScore !== null ? formatScore(e.newScore) : '–'}</span> : null}
                <span className="block text-xs text-muted-foreground">{e.actorName ?? 'ระบบ'} · {when(e.createdAt)}{e.reason ? ` · เหตุผล: ${e.reason}` : ''}</span>
              </li>
            ))}
          </ol>
        )}
        {others.length > 0 && <p className="mt-2 text-xs text-muted-foreground">ผลอื่นที่เก็บไว้เป็นประวัติ: {others.map((s) => <button key={s.id} type="button" className="mr-2 text-primary underline-offset-2 hover:underline" onClick={() => onOpen(s.id)}>{s.sourceName}{s.sourcePage > 1 ? ` หน้า ${s.sourcePage}` : ''} ({stateLabel(s).label})</button>)}</p>}
      </Disclosure>
    </div>
  )

  return (
    <div className="space-y-3" data-testid="review-workspace" data-result={row.id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={onBack} data-testid="review-back"><ArrowLeft className="size-4" />กลับไปรายการ</Button>
        <div className="flex items-center gap-1.5" data-testid="review-nav">
          <span className="mr-1 text-sm text-muted-foreground" data-testid="review-position">{position.label}{position.index >= 0 ? ` · ใบที่ ${position.index + 1} จาก ${position.total}` : ''}</span>
          <Button variant="outline" size="sm" className="h-10" disabled={!position.previous} onClick={() => position.previous && onOpen(position.previous)} data-testid="review-previous"><ChevronLeft className="size-4" />ก่อนหน้า</Button>
          <Button variant="outline" size="sm" className="h-10" disabled={!position.next} onClick={() => position.next && onOpen(position.next)} data-testid="review-next">ถัดไป<ChevronRight className="size-4" /></Button>
        </div>
      </div>
      <p className="flex items-start gap-2 rounded-xl border border-primary/30 bg-primary/5 p-2.5 text-xs" data-testid="review-private-note"><Lock className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden /><span>ผลและภาพในหน้านี้เห็นเฉพาะคุณครูเจ้าของรายการสอบ ยังไม่ถูกบันทึกลงสมุดคะแนน ไม่แจ้งเตือน และนักเรียนมองไม่เห็น</span></p>

      <div className="lg:hidden"><Chips label="สลับระหว่างภาพกับคำตอบ" value={pane} onChange={setPane} options={[{ key: 'image', label: 'ภาพกระดาษ' }, { key: 'answers', label: 'คำตอบและการตัดสิน', count: row.openCount || undefined }]} /></div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start">
        <div className={cn('lg:sticky lg:top-3', pane === 'image' ? 'block' : 'hidden lg:block')}>
          {row.imageRemoved ? <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground" data-testid="review-image-removed">ภาพของผลนี้ถูกลบแล้ว (ผลนี้ไม่ได้ใช้งาน)</p> : (
            <SheetImageViewer url={imageUrl} sheetImage={sheetImage} geometry={geometry} page={d.qr.sheetPage ?? 1} rows={rows} focus={focus} layers={layers} onLayers={setLayers}
              onDownload={row.imagePath ? download : undefined} className="h-[62dvh] lg:h-[calc(100dvh-11rem)] lg:min-h-[28rem]" />
          )}
        </div>
        <div className={cn(pane === 'answers' ? 'block' : 'hidden lg:block')}>{info}</div>
      </div>

      <IdentifyDialog open={identify} onOpenChange={setIdentify} exam={exam} resultId={row.id} current={row.studentId}
        onDone={({ needsReread }) => { changed(); if (needsReread) getReviewDetail(row.id).then((fresh) => { if (fresh) void reread(fresh) }).catch(() => undefined) }} />

      <ReasonDialog open={ask === 'set_aside'} onOpenChange={(o) => !o && setAsk(null)} title="ไม่ใช้ผลสแกนนี้" confirmLabel="ไม่ใช้ผลนี้" presets={SET_ASIDE_REASONS} testId="aside-dialog"
        description="ผลนี้จะไม่ถูกนับเป็นคะแนนของนักเรียน แต่ยังเก็บไว้เป็นประวัติและนำกลับมาใช้ได้"
        onConfirm={async (reason) => { try { await setAsideResults([row.id], reason); toast('เก็บผลนี้ไว้เป็นประวัติแล้ว', 'success'); setAsk(null); changed() } catch (e) { toast(learningErrorMessage(e, 'ทำรายการไม่สำเร็จ'), 'error') } }} />
      <ReasonDialog open={ask === 'use'} onOpenChange={(o) => !o && setAsk(null)} title="ใช้ผลของกระดาษใบนี้" confirmLabel="ใช้ผลใบนี้" presets={DUPLICATE_REASONS} testId="use-dialog"
        description={`ผลสแกนใบอื่นของนักเรียนคนนี้อีก ${duplicates.length} ใบจะถูกเก็บไว้เป็นประวัติ ไม่ถูกลบ และไม่ถูกนับคะแนนซ้ำ`}
        onConfirm={async (reason) => { try { await pickThisResult(row.id, reason); toast('เลือกใช้ผลใบนี้แล้ว', 'success'); setAsk(null); changed() } catch (e) { toast(learningErrorMessage(e, 'ทำรายการไม่สำเร็จ'), 'error') } }} />
      <ReasonDialog open={ask === 'reopen'} onOpenChange={(o) => !o && setAsk(null)} title="เปิดตรวจทานใหม่" confirmLabel="เปิดตรวจทานใหม่" testId="reopen-dialog"
        description="กระดาษใบนี้จะกลับไปอยู่ในสถานะรอยืนยัน แก้ไขได้อีกครั้ง การเปิดใหม่ถูกบันทึกในประวัติ"
        onConfirm={async (reason) => { try { await reopenResult(row.id, reason); toast('เปิดตรวจทานใหม่แล้ว', 'success'); setAsk(null); changed() } catch (e) { toast(learningErrorMessage(e, 'ทำรายการไม่สำเร็จ'), 'error') } }} />
      <ReasonDialog open={ask === 'confirm'} onOpenChange={(o) => !o && setAsk(null)} title="ยืนยันทั้งที่มีข้อสังเกต" confirmLabel="ยืนยันกระดาษใบนี้" testId="exception-dialog"
        description={`กระดาษใบนี้มีข้อสังเกต: ${soft.map(issueLabel).join(' · ')}\nระบุเหตุผลที่ยอมรับ ระบบจะบันทึกเหตุผลนี้ไว้กับการยืนยัน`}
        presets={['ตรวจจากภาพแล้ว อ่านได้ถูกต้อง', 'ตั้งใจใช้เฉลยเวอร์ชันเดิม']}
        onConfirm={async (reason) => { try { await confirmResult(row.id, reason); toast('ยืนยันกระดาษใบนี้แล้ว', 'success'); setAsk(null); changed() } catch (e) { toast(learningErrorMessage(e, 'ยืนยันไม่สำเร็จ'), 'error') } }} />
      <ReasonDialog open={ask === 'rekey'} onOpenChange={(o) => { if (!o) { setAsk(null); setRekey(null) } }} title="ตรวจใหม่ด้วยเฉลยเวอร์ชันล่าสุด" confirmLabel="ตรวจใหม่ด้วยเฉลยล่าสุด" testId="rekey-dialog"
        presets={['เฉลยถูกแก้ไขหลังสแกน']}
        description={rekey?.status === 'change' ? `คะแนนจะเปลี่ยนจาก ${rekey.previousScore !== null ? formatScore(rekey.previousScore) : '–'} เป็น ${rekey.newScore !== null ? formatScore(rekey.newScore) : '–'} (เฉลยเวอร์ชัน ${rekey.toVersion ?? '–'})${rekey.open ? `\nยังมี ${rekey.open} ข้อที่ต้องตัดสิน` : ''}\nคำตอบที่ครูแก้ไว้ยังอยู่ ผลที่เครื่องอ่านไม่เปลี่ยน` : rekey?.status === 'incompatible' ? 'เฉลยเวอร์ชันล่าสุดไม่เข้ากับกระดาษใบนี้ จึงตรวจใหม่ไม่ได้' : rekey?.status === 'no_key' ? 'ยังไม่มีเฉลยที่เผยแพร่สำหรับชุดนี้ ไปที่เมนู "กำหนดเฉลย" แล้วเผยแพร่เฉลยก่อน' : 'ไม่มีการเปลี่ยนแปลง'}
        onConfirm={async (reason) => {
          if (rekey?.status !== 'change') { setAsk(null); return }
          try { await rekeyResults([row.id], true, reason); toast('ตรวจใหม่ด้วยเฉลยเวอร์ชันล่าสุดแล้ว', 'success'); setAsk(null); setRekey(null); changed() } catch (e) { toast(learningErrorMessage(e, 'ตรวจใหม่ไม่สำเร็จ'), 'error') }
        }} />
      <ReasonDialog open={typeof ask === 'object' && ask !== null} onOpenChange={(o) => !o && setAsk(null)} title={`กำหนดให้กระดาษใบนี้เป็นชุด ${typeof ask === 'object' && ask ? ask.set : ''}`} confirmLabel="ใช้ชุดนี้" testId="set-dialog"
        presets={['ดูจากหัวกระดาษ', 'นักเรียนไม่ได้ฝนชุด', 'ครูแจกชุดนี้ให้นักเรียนคนนี้']}
        description="ระบบจะตรวจกระดาษใบนี้ด้วยเฉลยของชุดที่เลือก และบันทึกว่าครูเป็นผู้เลือกชุด"
        onConfirm={async (reason) => { if (typeof ask !== 'object' || !ask) return; try { await chooseSet(row.id, ask.set, reason); toast(`กำหนดเป็นชุด ${ask.set} แล้ว`, 'success'); setAsk(null); changed() } catch (e) { toast(learningErrorMessage(e, 'เลือกชุดไม่สำเร็จ'), 'error') } }} />
    </div>
  )
}
