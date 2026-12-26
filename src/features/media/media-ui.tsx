import { useEffect, useRef, useState } from 'react'
import {
  AppWindow, CircleHelp, ExternalLink, FlaskConical, Gamepad2, Globe, Landmark, Maximize2, MousePointerClick, Play,
  Presentation, ShieldCheck, Shapes, Star, type LucideIcon,
} from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Pill } from '@/features/student-portal-v2/ui'
import { siteOpenUrl } from '@/features/guest-media/model'
import { cn } from '@/lib/utils'

import { CATEGORY_LABEL, MEDIA_IFRAME_ALLOW, MEDIA_IFRAME_SANDBOX, mediaHost, type LearningMedia, type MediaCategory } from './model'

/**
 * Learning Media Center — shared pieces of the student gallery, the player page and the teacher's
 * preview: the 16:9 cover (a designed default per category when there is no image), the card, and
 * the "stage" that either frames an allowlisted site or opens it in a new tab.
 */

const CATEGORY_ICON: Record<MediaCategory, LucideIcon> = {
  educational_game: Gamepad2,
  interactive_media: MousePointerClick,
  simulation: FlaskConical,
  virtual_museum: Landmark,
  web_app: AppWindow,
  quiz_game: CircleHelp,
  interactive_presentation: Presentation,
  learning_website: Globe,
  other: Shapes,
}

const CATEGORY_BAND: Record<MediaCategory, string> = {
  educational_game: 'from-[#244b42] via-[#2f6a57] to-[#54866b] [.student-portal_&]:from-[#1d4ed8] [.student-portal_&]:via-[#2563eb] [.student-portal_&]:to-[#60a5fa]',
  interactive_media: 'from-[#2f5d7c] via-[#3c6c9b] to-[#487ab5] [.student-portal_&]:from-[#0369a1] [.student-portal_&]:via-[#0ea5e9] [.student-portal_&]:to-[#38bdf8]',
  simulation: 'from-[#1f4d4a] via-[#2c6a64] to-[#3f8580] [.student-portal_&]:from-[#0f766e] [.student-portal_&]:via-[#14b8a6] [.student-portal_&]:to-[#5eead4]',
  virtual_museum: 'from-[#6b5a2e] via-[#9a7a38] to-[#d69e45] [.student-portal_&]:from-[#b45309] [.student-portal_&]:via-[#d97706] [.student-portal_&]:to-[#fbbf24]',
  web_app: 'from-[#3d4f6b] via-[#52688d] to-[#6f87ad] [.student-portal_&]:from-[#1e3a8a] [.student-portal_&]:via-[#1d4ed8] [.student-portal_&]:to-[#3b82f6]',
  quiz_game: 'from-[#54866b] via-[#6c9c80] to-[#8bb39a] [.student-portal_&]:from-[#4338ca] [.student-portal_&]:via-[#6366f1] [.student-portal_&]:to-[#818cf8]',
  interactive_presentation: 'from-[#4a3f6b] via-[#5f5590] to-[#7d72b0] [.student-portal_&]:from-[#6d28d9] [.student-portal_&]:via-[#8b5cf6] [.student-portal_&]:to-[#a78bfa]',
  learning_website: 'from-[#244b42] via-[#2f5d7c] to-[#487ab5] [.student-portal_&]:from-[#1e40af] [.student-portal_&]:via-[#2563eb] [.student-portal_&]:to-[#38bdf8]',
  other: 'from-[#3a4a45] via-[#4f635c] to-[#6b7f78] [.student-portal_&]:from-[#334155] [.student-portal_&]:via-[#475569] [.student-portal_&]:to-[#64748b]',
}

/** 16:9 cover — the uploaded image (lazy) or a calm band with the category's icon */
export function MediaCover({ item, url, className, eager }: { item: Pick<LearningMedia, 'title' | 'category'>; url: string | null; className?: string; eager?: boolean }) {
  const [broken, setBroken] = useState(false)
  const Icon = CATEGORY_ICON[item.category]
  if (url && !broken) {
    return (
      <div className={cn('relative aspect-video overflow-hidden bg-muted', className)}>
        <img src={url} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" onError={() => setBroken(true)} className="size-full object-cover" />
      </div>
    )
  }
  return (
    <div className={cn('relative flex aspect-video items-center justify-center overflow-hidden bg-gradient-to-br text-white', CATEGORY_BAND[item.category], className)} aria-hidden="true">
      <span className="absolute -left-6 -top-6 size-28 rounded-full bg-white/10" />
      <span className="absolute -bottom-10 -right-4 size-36 rounded-full bg-white/10" />
      <Icon className="relative size-12 drop-shadow-sm sm:size-14" strokeWidth={1.6} />
    </div>
  )
}

export function CategoryPill({ category }: { category: MediaCategory }) {
  const Icon = CATEGORY_ICON[category]
  return (
    <Pill tone="primary" className="gap-1">
      <Icon className="size-3.5" aria-hidden="true" />
      {CATEGORY_LABEL[category]}
    </Pill>
  )
}

export function MediaCard({ item, coverUrl, to, actionLabel, testId }: { item: LearningMedia; coverUrl: string | null; to: string; actionLabel?: string; testId?: string }) {
  const play = item.category === 'educational_game' || item.category === 'quiz_game'
  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-soft transition-[border-color,box-shadow] hover:border-primary/40 hover:shadow-md [.student-portal_&]:hover:shadow-soft" data-testid={testId ?? 'media-card'}>
      <Link to={to} tabIndex={-1} aria-hidden="true" className="block">
        <MediaCover item={item} url={coverUrl} className="transition-transform duration-300 group-hover:scale-[1.02]" />
      </Link>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <CategoryPill category={item.category} />
          {item.featured && <Pill tone="warning" className="gap-1"><Star className="size-3.5" aria-hidden="true" />แนะนำ</Pill>}
        </div>
        <h3 className="text-base font-semibold leading-snug text-foreground [overflow-wrap:anywhere]">
          <Link to={to} className="rounded-sm outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/50">{item.title}</Link>
        </h3>
        {item.description && <p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground" title={item.description}>{item.description}</p>}
        <div className="mt-auto space-y-1 pt-1 text-xs leading-relaxed text-muted-foreground">
          {item.subjects.length > 0 && (
            <p className="line-clamp-2" title={item.subjects.map((s) => s.name ?? '').join(', ')}>
              วิชา: {item.subjects.map((s) => s.name ?? 'รายวิชา').join(', ')}
            </p>
          )}
          {item.publisherName && <p className="truncate" title={item.publisherName}>เผยแพร่โดย {item.publisherName}</p>}
        </div>
        <Button asChild size="sm" className="mt-1 w-full">
          <Link to={to}>{play ? <Gamepad2 /> : <Play />}{actionLabel ?? (play ? 'เล่นเกม' : 'เข้าเรียนรู้')}</Link>
        </Button>
      </div>
    </article>
  )
}

/**
 * Where the media is used. Embedded only when `embed` is true (allowlisted host, chosen by the
 * teacher, not this app's origin): nothing loads until the student presses start, the frame is
 * sandboxed (no top navigation), gets fullscreen only, and sends no referrer. "เปิดในแท็บใหม่" is
 * always there, because a site may refuse to be framed (X-Frame-Options / CSP) and the browser
 * hides that from the page — no proxy is used to get around it. External items open in a new tab
 * with noopener/noreferrer. A course site of our own opens on the
 * school domain; any other URL is used exactly as stored. No token or student detail is added.
 */
export function MediaStage({ item, coverUrl, embed, onOpen }: { item: LearningMedia; coverUrl: string | null; embed: boolean; onOpen?: () => void }) {
  const [started, setStarted] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [slow, setSlow] = useState(false)
  const frameBox = useRef<HTMLDivElement>(null)
  const host = mediaHost(item.url) ?? ''

  useEffect(() => {
    if (!started || loaded) return
    const t = window.setTimeout(() => setSlow(true), 10000)
    return () => window.clearTimeout(t)
  }, [started, loaded])

  const fullscreen = () => {
    const el = frameBox.current
    if (el && document.fullscreenEnabled) void el.requestFullscreen().catch(() => undefined)
  }

  const externalButton = (variant: 'default' | 'outline') => (
    <Button asChild variant={variant} size={variant === 'default' ? 'lg' : 'sm'}>
      <a href={siteOpenUrl(item.url)} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" onClick={() => onOpen?.()} data-testid="media-open-external">
        <ExternalLink />เปิดในแท็บใหม่
      </a>
    </Button>
  )

  if (!embed) {
    return (
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft" data-testid="media-stage-external">
        <div className="relative">
          <MediaCover item={item} url={coverUrl} eager />
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" aria-hidden="true" />
          <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-end gap-3 p-4 text-white">
            <p className="min-w-0 flex-1 text-sm leading-relaxed">สื่อนี้เปิดบนเว็บไซต์ <span className="font-semibold [overflow-wrap:anywhere]">{host}</span></p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 p-4">
          {externalButton('default')}
          <p className="min-w-[min(100%,16rem)] flex-1 text-xs leading-relaxed text-muted-foreground">
            <ShieldCheck className="mr-1 inline size-3.5 align-[-2px] text-primary" aria-hidden="true" />
            เปิดในแท็บใหม่ ระบบไม่ส่งข้อมูลบัญชีของคุณให้เว็บไซต์ภายนอก แต่เว็บไซต์นั้นอาจมีนโยบายเก็บข้อมูลการใช้งานของตนเอง
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft" data-testid="media-stage-embed">
      <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
        {started && document.fullscreenEnabled && (
          <Button type="button" variant="outline" size="sm" onClick={fullscreen}><Maximize2 />เต็มหน้าจอ</Button>
        )}
        {externalButton('outline')}
        <p className={cn('min-w-[min(100%,16rem)] flex-1 text-xs leading-relaxed', slow ? 'font-medium text-[var(--sp-error-ink)]' : 'text-muted-foreground')} role="status" data-testid="media-frame-hint">
          {slow
            ? 'สื่อยังไม่แสดง — เว็บไซต์นี้อาจไม่อนุญาตให้แสดงในหน้านี้ กด "เปิดในแท็บใหม่" แทน'
            : `แสดงจาก ${host} · ถ้าสื่อไม่แสดง (บางเว็บไซต์ไม่อนุญาตให้ฝัง) กด "เปิดในแท็บใหม่"`}
        </p>
      </div>
      {/* height capped to the screen so the toolbar above and the page around stay in view */}
      <div ref={frameBox} className="relative aspect-video max-h-[calc(100dvh-13rem)] min-h-64 w-full bg-black">
        {started ? (
          <iframe
            src={item.url}
            title={item.title}
            className="absolute inset-0 size-full border-0 bg-white"
            sandbox={MEDIA_IFRAME_SANDBOX}
            allow={MEDIA_IFRAME_ALLOW}
            allowFullScreen
            referrerPolicy="no-referrer"
            loading="lazy"
            onLoad={() => setLoaded(true)}
            data-testid="media-frame"
          />
        ) : (
          <button type="button" onClick={() => { setStarted(true); onOpen?.() }} className="group absolute inset-0 block size-full text-left outline-none focus-visible:ring-4 focus-visible:ring-ring/60" data-testid="media-start">
            <MediaCover item={item} url={coverUrl} eager className="absolute inset-0 aspect-auto size-full" />
            <span className="absolute inset-0 bg-black/35 transition-colors group-hover:bg-black/25" aria-hidden="true" />
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white">
              <span className="flex size-16 items-center justify-center rounded-full bg-white/95 text-primary shadow-lg transition-transform group-hover:scale-105"><Play className="ml-1 size-7" aria-hidden="true" /></span>
              <span className="rounded-full bg-black/40 px-3 py-1 text-sm font-medium">เริ่มใช้งานสื่อ</span>
            </span>
          </button>
        )}
      </div>
    </div>
  )
}
