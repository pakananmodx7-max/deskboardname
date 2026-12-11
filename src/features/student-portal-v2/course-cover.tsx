import { BookOpen } from 'lucide-react'

import { cn } from '@/lib/utils'

/**
 * The cover of a course until teachers can upload one (Phase 3): a calm colour band picked from the
 * portal palette by the subject's own name (the same subject always gets the same colour), with the
 * subject code. No stock images, nothing random per page load. Inside the student portal
 * (.student-portal) the bands come from the Blue Edition palette; elsewhere they are unchanged.
 */
const BANDS = [
  'from-[#244b42] to-[#54866b] [.student-portal_&]:from-[#1d4ed8] [.student-portal_&]:to-[#60a5fa]',
  'from-[#2f5d7c] to-[#487ab5] [.student-portal_&]:from-[#0369a1] [.student-portal_&]:to-[#38bdf8]',
  'from-[#54866b] to-[#8bb39a] [.student-portal_&]:from-[#4338ca] [.student-portal_&]:to-[#818cf8]',
  'from-[#6b5a2e] to-[#d69e45] [.student-portal_&]:from-[#0f766e] [.student-portal_&]:to-[#5eead4]',
  'from-[#3d4f6b] to-[#6f87ad] [.student-portal_&]:from-[#1e3a8a] [.student-portal_&]:to-[#3b82f6]',
  'from-[#1f4d4a] to-[#3f8580] [.student-portal_&]:from-[#6d28d9] [.student-portal_&]:to-[#a78bfa]',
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
