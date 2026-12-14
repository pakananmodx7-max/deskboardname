import { AlertTriangle, ArrowRight, Check, ScanLine } from 'lucide-react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/select'
import { ThemeScope } from '@/components/ui/theme-scope'
import { ExamStatusPill } from '@/features/exam-studio/exam-ui'
import { describeSections, EXAM_TYPE_LABEL, formatScore } from '@/features/exam-studio/model'
import { activeStudioKey, studioNav, type StudioNavItem } from '@/features/exam-studio/studio-nav'
import { useExamWorkspace } from '@/features/exam-studio/use-exam-workspace'
import { EXTRA_TOOLS, STATUS_LABEL, WORKFLOW_STEPS, stepOfTool, toolHref, type StepState, type StepStatus } from '@/features/exam-studio/workflow'
import { thaiDate } from '@/features/student-portal-v2/derive'
import { useScrollEdges } from '@/hooks/use-scroll-edges'
import { cn } from '@/lib/utils'

/** the Studio wears the platform workspace tokens on top of its earlier scope (dark mode, scoped rules) */
const STUDIO_THEME = 'theme-academic theme-workspace'

const tool = (key: string) => studioNav.find((i) => i.key === key) as StudioNavItem

const DOT: Record<StepStatus, string> = {
  done: 'border-success bg-success text-success-foreground',
  fix: 'border-warning bg-warning text-warning-foreground',
  doing: 'border-primary bg-primary-light text-primary',
  none: 'border-border bg-card text-muted-foreground',
  optional: 'border-dashed border-border bg-card text-muted-foreground',
  unknown: 'border-border bg-card text-muted-foreground',
}
const STATUS_TEXT: Record<StepStatus, string> = {
  done: 'text-success', fix: 'text-warning', doing: 'text-primary', none: 'text-muted-foreground', optional: 'text-muted-foreground', unknown: 'text-muted-foreground',
}

/**
 * Smart Exam Studio shell (Phase 12.2): the exam being worked on, the workflow in five steps with
 * the Studio's thirteen tools under them, and the one sensible next action. The exam travels with
 * every link, so a tool opens on it instead of asking again. Every tool, label and route is the one
 * the Studio already had; step status comes from the same owner-only reads the tools make.
 */
export function ExamStudioLayout() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const active = activeStudioKey(pathname)
  const activeStep = stepOfTool(active)
  const ws = useExamWorkspace()
  const navRef = useScrollEdges<HTMLElement>('a[aria-current="page"]', active)
  const exam = ws.exam
  const here = pathname + search
  const nextHref = ws.next && exam ? toolHref(ws.next.tool, exam.id) : null

  const link = (item: StudioNavItem) => {
    const Icon = item.icon
    const on = item.key === active
    return (
      <li key={item.key} className="shrink-0">
        <Link to={toolHref(item.key, exam?.id ?? null)} aria-current={on ? 'page' : undefined}
          className={cn('inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-chip)] px-2 py-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 lg:min-h-8 lg:text-[13px]',
            on ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-accent',
            !item.ready && !on && 'text-muted-foreground')}>
          <Icon className="size-4 shrink-0" aria-hidden="true" />
          {item.label}
          {!item.ready && <span className={cn('rounded-[var(--radius-chip)] px-1.5 text-[11px] leading-4', on ? 'bg-primary-foreground/20' : 'bg-muted text-muted-foreground')}>เร็ว ๆ นี้</span>}
        </Link>
      </li>
    )
  }

  /** the tool a step opens: its first tool that fits this exam */
  const stepTool = (key: string) => {
    if (key === 'prepare') return exam ? 'overview' : 'list'
    if (key === 'paper') return 'sheets'
    if (key === 'mark') return exam && !exam.sections.some((x) => x.kind === 'objective') ? 'written' : 'scan'
    return key === 'scores' ? 'scores' : 'publication'
  }

  return (
    <ThemeScope className={STUDIO_THEME}>
      <div className={cn(STUDIO_THEME, 'space-y-2 sm:space-y-3')} data-testid="exam-studio">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-[var(--radius-2xl)] border border-border bg-card px-3 py-1.5 sm:gap-y-2 sm:px-4 sm:py-2.5" data-testid="exam-context">
          <div className="flex min-w-0 flex-1 basis-0 items-center gap-3 sm:basis-72">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-[var(--radius)] bg-primary-light text-primary max-sm:hidden" aria-hidden="true"><ScanLine className="size-5" /></span>
            <div className="min-w-0">
              {exam ? (
                <>
                  <p className="flex items-center gap-x-2 gap-y-0.5 text-base font-semibold leading-snug text-foreground sm:flex-wrap sm:text-lg" data-testid="exam-context-title">
                    <span className="min-w-0 break-words max-sm:truncate" title={exam.title}>{exam.title}</span><span className="shrink-0"><ExamStatusPill status={exam.status} /></span>
                  </p>
                  <p className="break-words text-xs leading-relaxed text-muted-foreground max-sm:line-clamp-1 sm:text-sm" data-testid="exam-context-meta" title={exam.rooms.map((r) => r.classroomName).join(', ')}>
                    <span className="font-medium">Smart Exam Studio</span>{ws.progress ? <span className="tabular-nums" data-testid="exam-context-progress"> · เสร็จ {ws.progress.done}/{ws.progress.of} ขั้น</span> : null}
                    {' '}· {exam.subjectName}{exam.subjectCode ? ` (${exam.subjectCode})` : ''} · {EXAM_TYPE_LABEL[exam.examType]} · {exam.rooms.length} ห้อง · {describeSections(exam.sections)} · เต็ม {formatScore(exam.maxScore)}
                    {exam.examDate ? ` · สอบ ${thaiDate(exam.examDate)}` : ''}
                  </p>
                  {ws.next && nextHref && (
                    <p className="text-xs leading-relaxed text-foreground max-sm:hidden sm:text-sm" data-testid="exam-next"><span className="font-semibold text-primary">ขั้นถัดไป</span> · {ws.next.reason}{nextHref === here && <span className="text-muted-foreground" data-testid="exam-next-here"> (ทำได้ในหน้านี้)</span>}</p>
                  )}
                </>
              ) : (
                <>
                  <p className="text-base font-semibold leading-snug text-foreground sm:text-xs sm:font-medium sm:leading-4 sm:text-muted-foreground">Smart Exam Studio</p>
                  <p className="text-xs leading-4 text-muted-foreground max-sm:line-clamp-1 sm:text-lg sm:font-semibold sm:leading-snug sm:text-foreground">ออกแบบกระดาษคำตอบ ตรวจข้อสอบ และจัดการคะแนนสอบ</p>
                </>
              )}
            </div>
          </div>
          <div className="max-sm:contents sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:justify-end sm:gap-2">
            {exam && ws.next && nextHref && nextHref !== here && (
              <Button asChild size="sm" className="max-sm:order-3 max-sm:h-10 max-sm:basis-full" variant={active === 'overview' ? 'default' : 'outline'}><Link to={nextHref} data-testid="exam-next-action">{ws.next.label}<ArrowRight className="size-4" /></Link></Button>
            )}
            {!exam && ws.lastExam && (
              <Button asChild size="sm" variant="outline" className="max-sm:order-3 max-sm:h-10 max-sm:basis-full"><Link to={toolHref(['list', 'new', 'templates'].includes(active) ? 'overview' : active, ws.lastExam.id)} data-testid="exam-context-resume"><ArrowRight className="size-4" />ทำต่อ: <span className="max-w-40 truncate">{ws.lastExam.title}</span></Link></Button>
            )}
            {ws.exams.length > 0 && (
              <NativeSelect
                aria-label={exam ? 'เปลี่ยนรายการสอบ' : 'เลือกรายการสอบที่จะทำงาน'} className="h-10 w-32 min-w-0 flex-none text-sm sm:h-9 sm:w-auto sm:max-w-56" data-testid="exam-context-switch"
                value={exam?.id ?? ''}
                onChange={(e) => {
                  const id = e.target.value
                  if (!id) return
                  // stay on the same tool for the other exam; pages that are not about one exam go to its overview
                  const leave = ['list', 'new', 'templates'].includes(active) || /\/(edit|gradebook|history)$/.test(pathname) || /^\/teacher\/exams\/(scan\/[^/]+\/review|paper)$/.test(pathname)
                  navigate(toolHref(leave ? 'overview' : active, id))
                }}>
                <option value="" disabled>{exam ? 'เปลี่ยนรายการสอบ' : 'เลือกรายการสอบ…'}</option>
                {ws.exams.map((e) => <option key={e.id} value={e.id}>{e.title} — {e.subjectName}</option>)}
              </NativeSelect>
            )}
          </div>
        </header>

        <div className="space-y-1 sm:space-y-1.5">
          <ol className="grid grid-cols-5 gap-1 sm:gap-2" aria-label="ขั้นตอนของรายการสอบ" data-testid="exam-steps-bar">
            {WORKFLOW_STEPS.map((step, i) => {
              const state: StepState | undefined = ws.steps?.find((s) => s.key === step.key)
              const status: StepStatus = state?.status ?? 'unknown'
              const current = step.key === activeStep
              return (
                <li key={step.key} data-testid="exam-step" data-step={step.key} data-step-status={state ? status : ''} aria-current={current ? 'step' : undefined} className="min-w-0">
                  <button type="button" onClick={() => navigate(toolHref(stepTool(step.key), exam?.id ?? null))} title={state?.detail || undefined}
                    className={cn('flex h-full w-full items-center gap-2 rounded-[var(--radius)] border bg-card px-1.5 py-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 max-sm:min-h-10 max-sm:flex-col max-sm:justify-center max-sm:gap-0 max-sm:px-0.5 max-sm:py-0.5 max-sm:text-center sm:px-2.5',
                      current ? 'border-primary ring-1 ring-primary' : 'border-border')}>
                    <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums max-sm:size-[18px] max-sm:text-[10px]', DOT[state ? status : 'unknown'])} aria-hidden="true">
                      {status === 'done' ? <Check className="size-3.5" /> : status === 'fix' ? <AlertTriangle className="size-3.5" /> : i + 1}
                    </span>
                    <span className="min-w-0 max-sm:w-full">
                      <span className="block text-[10px] font-semibold leading-4 text-foreground max-sm:truncate sm:text-sm sm:leading-5">{step.label}</span>
                      {state && STATUS_LABEL[status] && (
                        <span className={cn('block text-xs leading-4 max-sm:sr-only', STATUS_TEXT[status])} data-testid="exam-step-status">
                          {STATUS_LABEL[status]}{state.detail && <span className="text-muted-foreground max-2xl:hidden"> · {state.detail}</span>}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              )
            })}
          </ol>

          <nav ref={navRef} aria-label="เมนู Smart Exam Studio" className="kc-scroll-x -mx-1 px-1 pb-1 xl:overflow-visible" data-testid="exam-studio-nav">
            <ul className="flex items-center gap-1.5 xl:flex-wrap">
              {[...WORKFLOW_STEPS.map((x) => ({ key: x.key as string, label: x.label, tools: x.tools })), { key: 'extra', label: 'เครื่องมือ', tools: EXTRA_TOOLS }].map((group) => (
                <li key={group.key} className="shrink-0">
                  <ul aria-label={group.label} className={cn('flex gap-0.5 rounded-[var(--radius)] border p-0.5', group.key === activeStep ? 'border-primary/40 bg-primary-light' : group.key === 'extra' ? 'border-dashed border-border' : 'border-border bg-card')}>
                    {group.tools.map((k) => link(tool(k)))}
                  </ul>
                </li>
              ))}
            </ul>
          </nav>
        </div>
        <Outlet />
      </div>
    </ThemeScope>
  )
}
