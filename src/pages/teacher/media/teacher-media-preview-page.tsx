import { useMemo } from 'react'
import { Eye, Pencil } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { MediaDetailView } from '@/features/media/media-detail'
import { canEmbed, MEDIA_STATUS_LABEL, relatedMedia } from '@/features/media/model'
import { ErrorState, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { getEmbedHosts, getMediaItem, getMyMedia } from '@/services/learning-media-service'

/**
 * "ดูตัวอย่างในมุมมองนักเรียน" — the same page students get, filled with the teacher's own item
 * (any status). No student account is involved, no opening is recorded (open_learning_media is
 * never called here) and the teacher's role does not change.
 */
export function TeacherMediaPreviewPage() {
  const { mediaId = '' } = useParams()
  const detail = useLoad(() => getMediaItem(mediaId), [mediaId])
  const hosts = useLoad(getEmbedHosts)
  const mine = useLoad(getMyMedia)
  const item = detail.data?.item ?? null
  const related = useMemo(
    () => (item ? relatedMedia(item, (mine.data?.items ?? []).filter((m) => m.status === 'published')).map((m) => ({ item: m, coverUrl: m.coverUrl })) : []),
    [item, mine.data],
  )

  if (detail.loading || hosts.loading) return <SkeletonRows rows={5} />
  if (detail.error) return <ErrorState message={detail.error} onRetry={detail.reload} />
  if (!item) return <ErrorState message="ไม่พบสื่อนี้ หรือคุณไม่ใช่เจ้าของสื่อ" />

  return (
    <div className="student-portal mx-auto max-w-6xl rounded-3xl bg-background p-3 text-foreground sm:p-5">
      <MediaDetailView
        item={item}
        coverUrl={item.coverUrl}
        embed={canEmbed(item, hosts.data ?? new Set(), window.location.host)}
        units={detail.data?.units ?? []}
        related={related}
        backTo={`/teacher/media/${item.id}`}
        relatedHref={(id) => `/teacher/media/${id}/preview`}
        banner={
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[var(--sp-blue)]/30 bg-[color-mix(in_oklab,var(--sp-blue)_10%,transparent)] p-3 text-sm" role="status" data-testid="media-preview-banner">
            <Eye className="size-4 shrink-0 text-[var(--sp-blue-ink)]" aria-hidden="true" />
            <p className="min-w-[min(100%,14rem)] flex-1 leading-relaxed">ตัวอย่างในมุมมองนักเรียน · สถานะ <strong>{MEDIA_STATUS_LABEL[item.status]}</strong> · ไม่บันทึกการเปิดสื่อ</p>
            <Button asChild size="sm" variant="outline"><Link to={`/teacher/media/${item.id}`}><Pencil />กลับไปแก้ไข</Link></Button>
          </div>
        }
      />
    </div>
  )
}
