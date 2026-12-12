import { ArrowLeft, History, RefreshCw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/select'
import { ACTION_LABEL, NOTICE_STATE_LABEL, when } from '@/features/exam-studio/publication/model'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { formatCents } from '@/features/exam-studio/written-scores/model'
import { useNarrow } from '@/features/exam-studio/written-scores/use-narrow'
import { EmptyState, ErrorState, Pill, SkeletonRows, type Tone } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { cn } from '@/lib/utils'
import { getPublicationLog, type PubLogEntry, type PubNotice } from '@/services/exam-publication-service'

const ACTION_TONE: Record<PubLogEntry['action'], Tone> = { published: 'secondary', republished: 'blue', revoked: 'warning' }
const NOTICE_TONE: Record<PubNotice['state'], Tone> = { pending: 'blue', sent: 'secondary', failed: 'error', cancelled: 'muted' }
const name = (x: { firstName: string | null; lastName: string | null; studentCode: string | null }) =>
  `${x.firstName ?? ''} ${x.lastName ?? ''}`.trim() || x.studentCode || 'ไม่ทราบชื่อ'
const score = (c: number | null) => (c === null ? '–' : formatCents(c))

/** ประวัติการเผยแพร่คะแนน — /teacher/exams/:examId/publication/history (append-only; nothing here can be edited) */
export function ExamPublicationHistoryPage() {
  const { examId = '' } = useParams()
  const state = useLoad(() => getPublicationLog(examId), [examId])
  const narrow = useNarrow()
  const [version, setVersion] = useState('all')
  const entries = useMemo(() => (state.data?.entries ?? []), [state.data])
  const versions = useMemo(() => [...new Set(entries.map((e) => e.version))].sort((a, b) => b - a), [entries])
  const rows = useMemo(() => (version === 'all' ? entries : entries.filter((e) => String(e.version) === version)), [entries, version])
  const notices = state.data?.notices ?? []

  const back = <Button asChild variant="ghost" size="sm" className="-ml-2"><Link to={`${STUDIO_BASE}/${examId}/publication`} data-testid="publog-back"><ArrowLeft className="size-4" />กลับไปหน้าเผยแพร่คะแนน</Link></Button>
  if (state.loading && !state.data) return <div className="space-y-4">{back}<SkeletonRows rows={6} /></div>
  if (state.error) {
    return <div className="space-y-4">{back}<ErrorState message={/สิทธิ์|not found|42501/.test(state.error) ? 'ไม่พบรายการสอบนี้ หรือคุณไม่มีสิทธิ์ดูประวัติของรายการสอบนี้' : state.error} onRetry={state.reload} /></div>
  }
  if (!state.data?.installed) {
    return (
      <div className="space-y-4">
        {back}
        <EmptyState icon={History} title="การเผยแพร่คะแนนสอบยังไม่ได้ติดตั้งในฐานข้อมูล" testId="publog-not-installed">
          <p>ผู้ดูแลระบบต้องรัน Migration 0056 ก่อน (ต่อจาก 0055)</p>
        </EmptyState>
      </div>
    )
  }
  return (
    <div className="space-y-4" data-testid="publog">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {back}
          <h1 className="text-lg font-semibold leading-snug">ประวัติการเผยแพร่คะแนน · {state.data.title}</h1>
          <p className="text-sm text-muted-foreground">คะแนนเต็ม {formatCents(state.data.maxScore)} · ประวัติเป็นบันทึกถาวร แก้ไขหรือลบไม่ได้ · {entries.length} รายการ</p>
        </div>
        <Button variant="outline" size="sm" onClick={state.reload} disabled={state.loading} data-testid="publog-reload"><RefreshCw className={cn('size-4', state.loading && 'animate-spin')} />โหลดล่าสุด</Button>
      </div>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">การเผยแพร่และการถอน</h2>
          <label className="text-xs text-muted-foreground">ฉบับที่
            <NativeSelect value={version} onChange={(e) => setVersion(e.target.value)} className="ml-2 inline-block w-auto" data-testid="publog-version">
              <option value="all">ทุกฉบับ</option>
              {versions.map((v) => <option key={v} value={String(v)}>ฉบับที่ {v}</option>)}
            </NativeSelect>
          </label>
        </div>
        {entries.length === 0 ? (
          <EmptyState icon={History} title="ยังไม่เคยเผยแพร่คะแนนของรายการสอบนี้" testId="publog-empty" />
        ) : narrow ? (
          <ul className="space-y-2" data-testid="publog-cards">
            {rows.map((e) => (
              <li key={e.id} className="rounded-xl border border-border bg-card p-3 text-sm" data-testid="publog-row">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium">{name(e)}</span>
                  <Pill tone={ACTION_TONE[e.action]}>{ACTION_LABEL[e.action]} · ฉบับ {e.version}</Pill>
                </div>
                <p className="text-xs text-muted-foreground">{e.classroomName ?? '–'} · เลขที่ {e.number ?? '–'}</p>
                <p className="tabular-nums">{e.action === 'revoked' ? `คะแนนที่เคยเห็น ${score(e.previous)}` : `${e.previous !== null ? `${score(e.previous)} → ` : ''}${score(e.score)} / ${score(e.max)}`}</p>
                {e.reason && <p className="text-xs text-muted-foreground">เหตุผล: {e.reason}</p>}
                <p className="text-xs text-muted-foreground">{when(e.createdAt)}{e.by ? ` · โดย ${e.by}` : ''}</p>
              </li>
            ))}
          </ul>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-border">
            <table className="w-full min-w-[46rem] border-collapse bg-card text-sm" data-testid="publog-table">
              <thead className="sticky top-0 bg-muted/60 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">เมื่อ</th>
                  <th className="px-3 py-2 font-medium">การกระทำ</th>
                  <th className="px-3 py-2 font-medium">นักเรียน</th>
                  <th className="px-3 py-2 font-medium">ห้อง</th>
                  <th className="px-3 py-2 text-right font-medium">คะแนนเดิม</th>
                  <th className="px-3 py-2 text-right font-medium">คะแนนที่เผยแพร่</th>
                  <th className="px-3 py-2 font-medium">เหตุผล</th>
                  <th className="px-3 py-2 font-medium">โดย</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => (
                  <tr key={e.id} className="border-t border-border" data-testid="publog-row">
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-muted-foreground">{when(e.createdAt)}</td>
                    <td className="px-3 py-2"><Pill tone={ACTION_TONE[e.action]}>{ACTION_LABEL[e.action]} · ฉบับ {e.version}</Pill></td>
                    <td className="px-3 py-2">{e.number !== null && <span className="text-muted-foreground">เลขที่ {e.number} · </span>}{name(e)}</td>
                    <td className="px-3 py-2">{e.classroomName ?? '–'}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{score(e.previous)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{e.action === 'revoked' ? '— (ถอน)' : `${score(e.score)} / ${score(e.max)}`}</td>
                    <td className="max-w-[14rem] truncate px-3 py-2 text-xs text-muted-foreground" title={e.reason ?? ''}>{e.reason ?? '–'}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{e.by ?? '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">การแจ้งเตือนถึงนักเรียน</h2>
        {notices.length === 0 ? (
          <p className="rounded-xl border border-border p-4 text-sm text-muted-foreground" data-testid="publog-no-notices">ยังไม่มีการแจ้งเตือน (การแจ้งเตือนถูกสร้างเมื่อเผยแพร่สำเร็จเท่านั้น และไม่มีคะแนนในข้อความ)</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-border">
            <table className="w-full min-w-[34rem] border-collapse bg-card text-sm" data-testid="publog-notices">
              <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">นักเรียน</th>
                  <th className="px-3 py-2 font-medium">ฉบับ</th>
                  <th className="px-3 py-2 font-medium">สถานะ</th>
                  <th className="px-3 py-2 text-right font-medium">ครั้งที่ส่ง</th>
                  <th className="px-3 py-2 font-medium">ส่งเมื่อ</th>
                  <th className="px-3 py-2 font-medium">ข้อผิดพลาดล่าสุด</th>
                </tr>
              </thead>
              <tbody>
                {notices.map((n, i) => (
                  <tr key={`${n.studentId}-${n.version}-${i}`} className="border-t border-border" data-testid="publog-notice">
                    <td className="px-3 py-2">{name(n)}</td>
                    <td className="px-3 py-2 tabular-nums">{n.version}</td>
                    <td className="px-3 py-2"><Pill tone={NOTICE_TONE[n.state]}>{NOTICE_STATE_LABEL[n.state]}</Pill></td>
                    <td className="px-3 py-2 text-right tabular-nums">{n.attempts}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{n.sentAt ? when(n.sentAt) : '–'}</td>
                    <td className="max-w-[12rem] truncate px-3 py-2 text-xs text-muted-foreground" title={n.lastError ?? ''}>{n.lastError ?? '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
