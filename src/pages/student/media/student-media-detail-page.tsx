import { useCallback, useMemo, useState } from 'react'
import { ChevronLeft, SearchX } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { MediaDetailView } from '@/features/media/media-detail'
import { canEmbed, relatedMedia } from '@/features/media/model'
import { EmptyState, ErrorState, Skeleton } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { getEmbedHosts, getMediaItem, getStudentMediaCenter, recordMediaOpen } from '@/services/learning-media-service'

/**
 * /student/media/:mediaId — one media item. RLS decides whether it exists for this student (a
 * draft, hidden or archived item, or one published to another room, comes back as "not found").
 * An opening is recorded only when the student actually starts it (presses start, or opens the
 * external site) — never just for visiting this page — and never changes scores or attendance.
 */
export function StudentMediaDetailPage() {
  const { mediaId = '' } = useParams()
  const detail = useLoad(() => getMediaItem(mediaId), [mediaId])
  const hosts = useLoad(getEmbedHosts)
  const center = useLoad(getStudentMediaCenter)
  const [opened, setOpened] = useState(0)

  const item = detail.data?.item ?? null
  const embed = item ? canEmbed(item, hosts.data ?? new Set(), window.location.host) : false
  const related = useMemo(() => (item ? relatedMedia(item, center.data?.items ?? []).map((m) => ({ item: m, coverUrl: m.coverUrl })) : []), [item, center.data])
  const baseCount = item ? center.data?.views.get(item.id)?.openCount ?? 0 : 0

  const onOpen = useCallback(() => {
    if (!item) return
    setOpened((n) => n + 1)
    // best effort: a failed record never blocks the student from using the media
    void recordMediaOpen(item.id).catch(() => undefined)
  }, [item])

  if (detail.loading || hosts.loading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="กำลังโหลด">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-9 w-2/3" />
        <Skeleton className="aspect-video w-full" />
      </div>
    )
  }
  if (detail.error) return <ErrorState message={detail.error} onRetry={detail.reload} />
  if (!item) {
    return (
      <div className="space-y-4">
        <EmptyState icon={SearchX} title="ไม่พบสื่อนี้" testId="media-not-found">สื่ออาจถูกซ่อน ยกเลิกการเผยแพร่ หรือไม่ได้เผยแพร่ให้ห้องเรียนของคุณ</EmptyState>
        <Button asChild variant="outline"><Link to="/student/media"><ChevronLeft />กลับสู่คลังสื่อ</Link></Button>
      </div>
    )
  }
  return (
    <MediaDetailView
      item={item}
      coverUrl={item.coverUrl}
      embed={embed}
      units={detail.data?.units ?? []}
      related={related}
      backTo="/student/media"
      unitHref={(u) => `/student/subjects/${u.subjectId}?tab=lessons`}
      relatedHref={(id) => `/student/media/${id}`}
      onOpen={onOpen}
      myOpenCount={center.loading ? undefined : baseCount + opened}
    />
  )
}
