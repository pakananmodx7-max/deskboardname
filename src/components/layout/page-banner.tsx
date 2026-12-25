import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { SquiggleUnderline } from '@/components/brand/doodles'
import type { NavTone } from '@/components/layout/nav-items'
import { cn } from '@/lib/utils'

interface PageBannerProps {
  title: string
  description?: ReactNode
  icon: LucideIcon
  tone?: NavTone
  /** buttons on the right (stack under the text on phones) */
  actions?: ReactNode
  className?: string
}

/**
 * The page heading in the Soft Pastel Classroom style: a lightly tinted
 * card in the page's tone (the same tone as its menu icon), the icon in a
 * hand-drawn blob, the title in the display face with a squiggle under it,
 * and little sparkle dots. Layout only; the page's own content follows.
 */
export function PageBanner({ title, description, icon: Icon, tone = 'lavender', actions, className }: PageBannerProps) {
  return (
    <header
      className={cn(
        `kc-tone-${tone} kc-tone-card kc-page-banner relative isolate flex flex-wrap items-center gap-x-4 gap-y-3 overflow-hidden rounded-3xl border p-4 shadow-soft sm:p-5`,
        className,
      )}
    >
      <span className="kc-tone-chip kc-blob flex size-12 shrink-0 items-center justify-center sm:size-14" aria-hidden="true">
        <Icon className="size-6 sm:size-7" />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <h1 className="text-xl font-bold text-foreground sm:text-2xl">{title}</h1>
        <SquiggleUnderline tone={tone} className="mt-0.5 w-16" />
        {description && <div className="mt-1.5 text-sm text-muted-foreground">{description}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2 max-sm:w-full">{actions}</div>}
    </header>
  )
}
