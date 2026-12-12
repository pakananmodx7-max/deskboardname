import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/**
 * The grid for stat tiles: two per row up to 1023 px (tiles wide enough for Thai labels to stay
 * whole), four per row from 1024 px. Equal heights per row.
 */
export function StatGrid({ children, testId, className }: { children: ReactNode; testId?: string; className?: string }) {
  return <div className={cn('grid auto-rows-fr grid-cols-2 gap-3 lg:grid-cols-4', className)} data-testid={testId}>{children}</div>
}
