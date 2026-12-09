import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'

import { useToast } from '@/components/ui/toast'
import { useDemoClassroom } from '@/demo/demo-context'
import { useAuth } from '@/lib/auth-context'
import { toFriendlyErrorMessage } from '@/lib/errors'
import { useStudentNotificationsContext } from '@/lib/student-notifications-context'

import { buildDemoTeacherNotifications, createDemoNotificationSource } from './demo-notifications'
import { mergeStudentFeeds, notificationTarget, TEACHER_LINK_REQUESTS_PATH, type AppNotification } from './notification-model'
import { NotificationPopover } from './notification-popover'
import { createSupabaseNotificationSource } from './notification-feed-controller'
import { useNotificationFeed, type NotificationFeed } from './use-notification-feed'

const NO_ITEMS: AppNotification[] = []

const TEACHER_UNAVAILABLE = 'ระบบแจ้งเตือนยังไม่พร้อมใช้งาน — ผู้ดูแลระบบต้องติดตั้งฐานข้อมูลการแจ้งเตือนก่อน'

/** Mark read (if unread) then go to the notification's page. Reading a
 * notification never approves/rejects or changes anything else. */
function useOpenNotification(markRead: (n: AppNotification) => Promise<void>) {
  const navigate = useNavigate()
  const { toast } = useToast()
  return useCallback(
    (n: AppNotification) => {
      if (n.readAt === null) markRead(n).catch((err: unknown) => toast(toFriendlyErrorMessage(err, 'บันทึกสถานะการอ่านไม่สำเร็จ')))
      navigate(notificationTarget(n))
    },
    [markRead, navigate, toast],
  )
}

function FeedBell({ feed, unavailableText }: { feed: NotificationFeed; unavailableText?: string }) {
  const { toast } = useToast()
  const markOne = useCallback((n: AppNotification) => feed.markRead([n.id]), [feed])
  const open = useOpenNotification(markOne)
  return (
    <NotificationPopover
      status={feed.status}
      error={feed.error}
      items={feed.items}
      unreadCount={feed.unreadCount}
      hasMore={feed.hasMore}
      loadingMore={feed.loadingMore}
      connection={feed.connection}
      unavailableText={unavailableText}
      onRetry={feed.retry}
      onLoadMore={feed.loadMore}
      onOpen={open}
      onMarkRead={(n) => markOne(n).catch((err: unknown) => toast(toFriendlyErrorMessage(err, 'บันทึกสถานะการอ่านไม่สำเร็จ')))}
      onMarkAllRead={() => feed.markAllRead().catch((err: unknown) => toast(toFriendlyErrorMessage(err, 'บันทึกสถานะการอ่านไม่สำเร็จ')))}
    />
  )
}

/** New link requests close together are announced in one toast. */
export const REQUEST_TOAST_BATCH_MS = 1200

/**
 * A subtle toast for new student link requests (live, or found after a
 * reconnect / tab return) — once per request, several at once grouped.
 * "ดูคำขอ" opens that request (marking it read) or the request list.
 */
function useLinkRequestToasts(open: (n: AppNotification) => void) {
  const { toast } = useToast()
  const navigate = useNavigate()
  const pending = useRef<AppNotification[]>([])
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef({ open, toast, navigate })

  useEffect(() => {
    latest.current = { open, toast, navigate }
  })
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  return useCallback((items: AppNotification[]) => {
    const requests = items.filter((n) => n.type === 'link_request')
    if (requests.length === 0) return
    pending.current.push(...requests)
    if (timer.current) return
    timer.current = setTimeout(() => {
      timer.current = null
      const batch = pending.current
      pending.current = []
      const { open: openOne, toast: show, navigate: go } = latest.current
      if (batch.length === 1) {
        const [n] = batch
        show(`คำขอเชื่อมบัญชีใหม่ — ${n.body ?? n.title}`, 'info', { action: { label: 'ดูคำขอ', onClick: () => openOne(n) } })
      } else {
        show(`มีคำขอเชื่อมบัญชีใหม่ ${batch.length} รายการ`, 'info', { action: { label: 'ดูคำขอ', onClick: () => go(TEACHER_LINK_REQUESTS_PATH) } })
      }
    }, REQUEST_TOAST_BATCH_MS)
  }, [])
}

/** Real mode, teacher header. */
export function TeacherNotificationBell() {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const source = useMemo(() => (userId ? createSupabaseNotificationSource(userId) : null), [userId])
  const markReadRef = useRef<(ids: string[]) => Promise<void>>(async () => {})
  const markOne = useCallback((n: AppNotification) => markReadRef.current([n.id]), [])
  const open = useOpenNotification(markOne)
  const onNew = useLinkRequestToasts(open)
  const feed = useNotificationFeed(source, onNew)
  useEffect(() => {
    markReadRef.current = feed.markRead
  })
  return <FeedBell feed={feed} unavailableText={TEACHER_UNAVAILABLE} />
}

/** Demo Mode, teacher header — sample feed from the demo store. */
export function DemoTeacherNotificationBell() {
  const { subjects, classrooms, allStudents, subjectAssignments } = useDemoClassroom()
  // Built once per page load so marking read sticks while browsing.
  const [source] = useState(() => createDemoNotificationSource(buildDemoTeacherNotifications({ subjects, classrooms, allStudents, subjectAssignments }, new Date())))
  const feed = useNotificationFeed(source)
  return <FeedBell feed={feed} />
}

/**
 * The student's whole notification feed — notifications from 0029 (account, new work, grades,
 * deadlines) merged with teacher messages from 0012 (StudentNotificationsProvider) — held ONCE for
 * the portal, so the header bell, the sidebar badge and the การแจ้งเตือน page always show the same
 * items and the same unread count. Works with either table missing.
 */
interface StudentFeed {
  items: AppNotification[]
  unreadCount: number
  status: 'loading' | 'ready' | 'error'
  error: string | null
  feed: NotificationFeed
  hasSource: boolean
  markOne: (n: AppNotification) => Promise<void>
  markAll: () => Promise<void>
}
const StudentFeedContext = createContext<StudentFeed | null>(null)

export function StudentFeedProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const source = useMemo(() => (userId ? createSupabaseNotificationSource(userId) : null), [userId])
  const feed = useNotificationFeed(source)
  const messages = useStudentNotificationsContext()

  const appItems = feed.status === 'ready' ? feed.items : NO_ITEMS
  const items = useMemo(() => mergeStudentFeeds(appItems, messages.notifications), [appItems, messages.notifications])
  const appUnread = feed.status === 'ready' ? feed.unreadCount : 0
  const loading = (feed.status === 'loading' && source !== null) || messages.loading
  const status = loading ? 'loading' : feed.status === 'error' && items.length === 0 ? 'error' : 'ready'
  const error = feed.status === 'error' ? feed.error : (feed.error ?? messages.error)
  const markOne = useCallback(
    (n: AppNotification) => (n.origin === 'message' ? messages.markRead(n.id) : feed.markRead([n.id])),
    [messages, feed],
  )
  const markAll = useCallback(async () => {
    const work: Promise<void>[] = []
    if (appUnread > 0) work.push(feed.markAllRead())
    if (messages.unreadCount > 0) work.push(messages.markAllRead())
    await Promise.all(work)
  }, [appUnread, feed, messages])
  const value: StudentFeed = { items, unreadCount: appUnread + messages.unreadCount, status, error, feed, hasSource: source !== null, markOne, markAll }
  return <StudentFeedContext.Provider value={value}>{children}</StudentFeedContext.Provider>
}

export function useStudentFeed(): StudentFeed {
  const ctx = useContext(StudentFeedContext)
  if (!ctx) throw new Error('useStudentFeed must be used inside StudentFeedProvider')
  return ctx
}

/** Real mode, student header: the shared student feed (StudentFeedProvider) as a bell. */
export function StudentNotificationBell() {
  const { items, unreadCount, status, error, feed, markOne, markAll } = useStudentFeed()
  const { toast } = useToast()
  const open = useOpenNotification(markOne)
  const fail = (err: unknown) => toast(toFriendlyErrorMessage(err, 'บันทึกสถานะการอ่านไม่สำเร็จ'))

  return (
    <NotificationPopover
      status={status}
      error={error}
      items={items}
      unreadCount={unreadCount}
      hasMore={feed.status === 'ready' && feed.hasMore}
      loadingMore={feed.loadingMore}
      connection={feed.connection}
      onRetry={feed.retry}
      onLoadMore={feed.loadMore}
      onOpen={open}
      onMarkRead={(n) => markOne(n).catch(fail)}
      onMarkAllRead={() => markAll().catch(fail)}
    />
  )
}
