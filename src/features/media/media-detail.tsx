import { CalendarDays, ChevronLeft, ChevronRight, Eye, Layers, ListChecks, Lightbulb, UserRound } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { thaiDate } from '@/features/student-portal-v2/derive'
import { Pill } from '@/features/student-portal-v2/ui'

import { CategoryPill, MediaCard, MediaStage } from './media-ui'
import { CATEGORY_LABEL, type LearningMedia } from './model'

/**
 * The page of one media item — used by the student (/student/media/:id) and, unchanged, by the
 * teacher's preview (no view is recorded there and every link stays inside the preview).
 */

export interface DetailUnit { id: string; title: string; subjectId: string }

export function MediaDetailView({
  item, coverUrl, embed, units, related, backTo, unitHref, relatedHref, onOpen, myOpenCount, banner,
}: {
  item: LearningMedia
  coverUrl: string | null
  embed: boolean
  units: DetailUnit[]
  related: { item: LearningMedia; coverUrl: string | null }[]
  backTo: string
  unitHref?: (u: DetailUnit) => string
  relatedHref: (id: string) => string
  onOpen?: () => void
  myOpenCount?: number | null
  banner?: React.ReactNode
}) {
  return (
    <div className="space-y-5" data-testid="media-detail">
      {banner}
      <nav aria-label="breadcrumb" className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
        <Link to={backTo} className="shrink-0 rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">สื่อการเรียนรู้</Link>
        <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 truncate text-foreground" title={item.title} aria-current="page">{item.title}</span>
      </nav>

      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <CategoryPill category={item.category} />
          {item.subjects.map((s) => <Pill key={s.id} tone="secondary">{s.name ?? 'รายวิชา'}</Pill>)}
        </div>
        <h1 className="text-xl font-semibold leading-snug text-foreground [overflow-wrap:anywhere] sm:text-2xl">{item.title}</h1>
        {item.publisherName && <p className="text-sm text-muted-foreground">เผยแพร่โดย {item.publisherName}</p>}
      </header>

      <MediaStage item={item} coverUrl={coverUrl} embed={embed} onOpen={onOpen} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-4">
          {item.description && (
            <section className="rounded-2xl border border-border bg-card p-4 shadow-soft sm:p-5" aria-label="เกี่ยวกับสื่อนี้">
              <h2 className="mb-2 text-base font-semibold">เกี่ยวกับสื่อนี้</h2>
              <p className="whitespace-pre-line text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]">{item.description}</p>
            </section>
          )}
          {item.howToUse && (
            <section className="rounded-2xl border border-border bg-card p-4 shadow-soft sm:p-5" aria-label="วิธีใช้งาน">
              <h2 className="mb-2 flex items-center gap-2 text-base font-semibold"><Lightbulb className="size-4 text-primary" aria-hidden="true" />วิธีใช้งาน / วิธีเล่น</h2>
              <p className="whitespace-pre-line text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]">{item.howToUse}</p>
            </section>
          )}
          {item.objectives.length > 0 && (
            <section className="rounded-2xl border border-border bg-card p-4 shadow-soft sm:p-5" aria-label="จุดประสงค์การเรียนรู้">
              <h2 className="mb-2 flex items-center gap-2 text-base font-semibold"><ListChecks className="size-4 text-primary" aria-hidden="true" />จุดประสงค์การเรียนรู้</h2>
              <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed">
                {item.objectives.map((o, i) => <li key={i} className="[overflow-wrap:anywhere]">{o}</li>)}
              </ul>
            </section>
          )}
        </div>
        <aside className="space-y-3 self-start rounded-2xl border border-border bg-card p-4 text-sm shadow-soft" aria-label="ข้อมูลสื่อ">
          <Info icon={Layers} label="ประเภท" value={CATEGORY_LABEL[item.category]} />
          {item.publisherName && <Info icon={UserRound} label="ครูผู้เผยแพร่" value={item.publisherName} />}
          {item.publishedAt && <Info icon={CalendarDays} label="เผยแพร่เมื่อ" value={thaiDate(item.publishedAt)} />}
          {myOpenCount !== undefined && <Info icon={Eye} label="คุณเปิดสื่อนี้" value={myOpenCount ? `${myOpenCount} ครั้ง` : 'ยังไม่เคยเปิด'} />}
          {units.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground">หน่วยการเรียนรู้ที่เกี่ยวข้อง</p>
              <ul className="space-y-1">
                {units.map((u) => (
                  <li key={u.id} className="[overflow-wrap:anywhere]">
                    {unitHref ? <Link to={unitHref(u)} className="text-primary hover:underline">{u.title}</Link> : <span>{u.title}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Button asChild variant="outline" size="sm" className="w-full"><Link to={backTo}><ChevronLeft />กลับสู่คลังสื่อ</Link></Button>
        </aside>
      </div>

      {related.length > 0 && (
        <section aria-label="สื่ออื่นที่เกี่ยวข้อง" className="space-y-3">
          <h2 className="text-base font-semibold">สื่ออื่นที่เกี่ยวข้อง</h2>
          <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 xl:grid-cols-4">
            {related.map((r) => <MediaCard key={r.item.id} item={r.item} coverUrl={r.coverUrl} to={relatedHref(r.item.id)} testId="related-media" />)}
          </div>
        </section>
      )}
    </div>
  )
}

function Info({ icon: Icon, label, value }: { icon: typeof Eye; label: string; value: string }) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="font-medium [overflow-wrap:anywhere]">{value}</p>
      </div>
    </div>
  )
}
