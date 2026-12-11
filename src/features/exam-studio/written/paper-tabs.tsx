import { Link } from 'react-router-dom'

import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { cn } from '@/lib/utils'

/** the two kinds of paper under "ออกแบบกระดาษคำตอบ": the objective answer sheet and the written document */
export function PaperTabs({ active }: { active: 'omr' | 'written' }) {
  const tab = (key: 'omr' | 'written', to: string, label: string) => (
    <Link to={to} aria-current={active === key ? 'page' : undefined} data-testid={`paper-tab-${key}`}
      className={cn('rounded-lg px-3 py-2 text-sm font-medium transition', active === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground')}>{label}</Link>
  )
  return (
    <nav aria-label="ประเภทกระดาษ" className="inline-flex flex-wrap gap-1 rounded-xl border border-border bg-card p-1">
      {tab('omr', `${STUDIO_BASE}/sheets`, 'กระดาษคำตอบปรนัย')}
      {tab('written', `${STUDIO_BASE}/paper`, 'ข้อสอบ / กระดาษข้อเขียน')}
    </nav>
  )
}
