import type { ReactNode } from 'react'

import { ClassNMark } from '@/components/brand/class-n-mark'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'

interface AuthShellProps {
  title: string
  description?: string
  /** Optional row at the top of the card, above the title (the sign-in pages' role switch). */
  cardTop?: ReactNode
  children: ReactNode
  footer?: ReactNode
  /** Optional decoration behind the content, pinned to the bottom of the
   * page (teacher and student login). Space is reserved below the content so the
   * form never sits on top of it. Omitted → the shell is unchanged. */
  background?: ReactNode
  /** extra class on the page root — the student pages pass `student-portal` for the portal palette */
  className?: string
}

/** Shared centered-card shell for /login, /signup, /forgot-password, /reset-password. */
export function AuthShell({ title, description, cardTop, children, footer, background, className }: AuthShellProps) {
  return (
    <div
      className={cn(
        'flex min-h-screen items-center justify-center bg-background p-4',
        background &&
          'relative isolate overflow-x-clip pb-[clamp(112px,24vh,272px)] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[max(1rem,env(safe-area-inset-top))] supports-[height:1svh]:min-h-[100svh] supports-[height:1svh]:pb-[clamp(112px,24svh,272px)]',
        className,
      )}
    >
      {background}
      <div className={cn('w-full max-w-sm space-y-6', background && 'space-y-4')}>
        {/* The brand: the interactive "Class N" mark (its accessible name
            is "Class N"), announced as the page heading. Taller than the
            text with a negative top margin, so the letter labels above the
            selection frame are not cut off. */}
        <div
          role="heading"
          aria-level={1}
          className={cn(
            'mx-auto -mt-4 h-32 w-full max-w-[18rem] text-[var(--class-n-ink)]',
            // sign-in pages: a smaller mark, so the form starts higher on a phone
            background && 'mt-0 h-20 max-w-[13rem] sm:h-24 sm:max-w-[15rem]',
          )}
        >
          <ClassNMark />
        </div>

        <Card>
          {cardTop && <div className="p-3 pb-0">{cardTop}</div>}
          <CardHeader>
            <CardTitle className={cn(background && 'text-2xl leading-normal text-foreground')}>{title}</CardTitle>
            {description && <CardDescription className={cn(background && 'text-base')}>{description}</CardDescription>}
          </CardHeader>
          <CardContent className="space-y-4">{children}</CardContent>
        </Card>

        {footer && <div className={cn('text-center text-sm text-muted-foreground', background && 'text-base')}>{footer}</div>}
      </div>
    </div>
  )
}
