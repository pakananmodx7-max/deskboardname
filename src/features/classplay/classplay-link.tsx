import { ArrowRight, Gamepad2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** The ClassPlay game is a static site in public/classplay/, outside the router: a plain link, not <Link>. */
export const CLASSPLAY_URL = '/classplay/index.html'

/** "เกมส์ ClassN" on the role-choice page, a sibling of เยี่ยมชมคลังสื่อ. */
export function ClassPlayPill({ className }: { className?: string }) {
  return (
    <a
      href={CLASSPLAY_URL}
      className={cn(
        'kc-role-card group flex items-center gap-3 rounded-full border border-sky-200/80 bg-white/90 py-2.5 pl-2.5 pr-4 text-left',
        'outline-none hover:border-sky-300 focus-visible:outline-solid focus-visible:outline-[3px] focus-visible:outline-offset-4 focus-visible:outline-blue-600',
        className,
      )}
    >
      <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-100 to-blue-100 text-blue-600">
        <Gamepad2 className="size-5" strokeWidth={1.9} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-bold text-slate-900">เกมส์ ClassN</span>
        <span className="block text-xs text-slate-500 sm:text-sm">ใช้รหัสห้องและเลขประจำตัวนักเรียน</span>
      </span>
      <ArrowRight aria-hidden="true" className="size-5 shrink-0 text-blue-500 transition-transform group-hover:translate-x-0.5" />
    </a>
  )
}

/** The same entry inside the teacher and student sign-in cards. */
export function ClassPlayButton({ className }: { className?: string }) {
  return (
    <Button asChild variant="outline" className={cn('w-full', className)}>
      <a href={CLASSPLAY_URL}>
        <Gamepad2 />เกมส์ ClassN
      </a>
    </Button>
  )
}
