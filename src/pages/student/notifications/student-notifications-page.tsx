import { Bell, CheckCheck, ChevronRight } from 'lucide-react'
import { useNavigate } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { useStudentFeed } from '@/features/notifications/notification-bells'
import { notificationTarget, type AppNotification } from '@/features/notifications/notification-model'
import { thaiDate } from '@/features/student-portal-v2/derive'
import { EmptyState, ErrorState, PageHeader, Pill, SkeletonRows } from '@/features/student-portal-v2/ui'
import { toFriendlyErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

const NOTIFICATIONS_PATH = '/student/notifications'

/**
 * Student Portal V2 — การแจ้งเตือน. The same combined feed as the header bell and the menu badge
 * (StudentFeedProvider): account/work/grade/deadline notifications plus messages teachers sent this
 * student — own rows only (RLS). Marking read goes through the existing calls; nothing else is written.
 * A notification that points somewhere else (a piece of work, the dashboard) opens it; a teacher's
 * message is read here, so opening it only marks it read.
 */
export function StudentNotificationsPage() {
  const { items, unreadCount, status, error, feed, markOne, markAll } = useStudentFeed()
  const navigate = useNavigate()
  const { toast } = useToast()
  const fail = (err: unknown) => toast(toFriendlyErrorMessage(err, 'บันทึกสถานะการอ่านไม่สำเร็จ'))

  const open = (n: AppNotification) => {
    if (!n.readAt) markOne(n).catch(fail)
    const target = notificationTarget(n)
    if (target !== NOTIFICATIONS_PATH) navigate(target)
  }

  return (
    <div className="space-y-5" data-testid="student-notifications">
      <PageHeader icon={Bell} title="การแจ้งเตือน" description="ข้อความจากครู งานใหม่ ผลคะแนน และสถานะบัญชี"
        actions={unreadCount > 0 ? <Button type="button" size="sm" variant="outline" onClick={() => markAll().catch(fail)}><CheckCheck />อ่านทั้งหมดแล้ว</Button> : undefined} />
      {status === 'loading' ? <SkeletonRows rows={4} /> : status === 'error' ? <ErrorState message={error ?? 'โหลดการแจ้งเตือนไม่สำเร็จ'} onRetry={feed.retry} /> : items.length === 0 ? (
        <EmptyState icon={Bell} title="ยังไม่มีการแจ้งเตือน">เมื่อครูส่งข้อความ มอบหมายงาน หรือให้คะแนน จะแสดงที่นี่</EmptyState>
      ) : (
        <>
          <ul className="space-y-2">
            {items.map((n) => {
              const leaves = notificationTarget(n) !== NOTIFICATIONS_PATH
              const sender = n.origin === 'message' && typeof n.metadata.sender_name === 'string' ? n.metadata.sender_name : null
              return (
                <li key={`${n.origin}:${n.id}`}>
                  <button type="button" onClick={() => open(n)}
                    className={cn('w-full rounded-2xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50', n.readAt ? 'border-border bg-card hover:bg-muted/40' : 'border-primary/30 bg-primary-light/60 hover:bg-primary-light')}
                    aria-label={`${n.title}${n.readAt ? '' : ' (ยังไม่ได้อ่าน)'}${leaves ? ' — เปิดรายละเอียด' : ''}`}
                    data-testid="notification-row" data-unread={n.readAt ? undefined : ''} data-origin={n.origin}>
                    <div className="flex items-start gap-2">
                      <p className="min-w-0 flex-1 font-medium leading-snug">{n.title}</p>
                      {!n.readAt && <Pill tone="error">ใหม่</Pill>}
                      {leaves && <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />}
                    </div>
                    {n.body && <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{n.body}</p>}
                    <p className="mt-2 text-xs text-muted-foreground">{sender ? `${sender} · ` : ''}{thaiDate(n.createdAt, { full: true })}</p>
                  </button>
                </li>
              )
            })}
          </ul>
          {feed.status === 'ready' && feed.hasMore && (
            <div className="flex justify-center">
              <Button type="button" variant="outline" size="sm" disabled={feed.loadingMore} onClick={feed.loadMore}>{feed.loadingMore ? 'กำลังโหลด…' : 'โหลดเพิ่ม'}</Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
