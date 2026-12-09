import { BookOpen } from 'lucide-react'

import { cn } from '@/lib/utils'

/**
 * The cover of a course until teachers can upload one (Phase 3): a calm colour band picked from the
 * portal palette by the subject's own name (the same subject always gets the same colour), with the
 * subject code. No stock images, nothing random per page load.
 */
const BANDS = [
  'from-[#244b42] to-[#54866b]',
  'from-[#2f5d7c] to-[#487ab5]',
  'from-[#54866b] to-[#8bb39a]',
  'from-[#6b5a2e] to-[#d69e45]',
  'from-[#3d4f6b] to-[#6f87ad]',
  'from-[#1f4d4a] to-[#3f8580]',
]

function hash(s: string): number {
  let h = 0
  for (const ch of s) h = (h * 31 + ch.codePointAt(0)!) >>> 0
  return h
}

export function CourseCover({ name, code, className }: { name: string; code: string | null; className?: string }) {
  return (
    <div className={cn('relative flex items-end overflow-hidden bg-gradient-to-br p-3 text-white', BANDS[hash(name) % BANDS.length], className)} aria-hidden="true">
      <BookOpen className="absolute -right-3 -top-3 size-20 opacity-15" />
      {code && <span className="rounded-md bg-white/20 px-1.5 py-0.5 text-[11px] font-semibold tracking-wide backdrop-blur-sm">{code}</span>}
    </div>
  )
}
