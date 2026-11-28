import { FlaskConical } from 'lucide-react'

import { appEnvironment, type AppEnvironment } from '@/lib/app-environment'
import { dataMode, type DataMode } from '@/lib/data-mode'

/**
 * A small fixed label on non-production builds so nobody mistakes a
 * Preview for the real KrunameClass. Renders nothing in Production.
 * Never takes taps.
 */
export function EnvironmentBanner({ environment = appEnvironment, mode = dataMode }: { environment?: AppEnvironment; mode?: DataMode }) {
  if (environment === 'production') return null

  const label = environment === 'preview' ? 'PREVIEW' : 'DEVELOPMENT'
  const detail = mode === 'demo' ? 'ข้อมูลจำลอง ไม่เชื่อมฐานข้อมูลจริง' : 'เชื่อมฐานข้อมูล'

  return (
    <div
      role="note"
      aria-label={`ระบบทดสอบ (${label}) — ${detail}`}
      data-testid="environment-banner"
      className="pointer-events-none fixed left-1/2 top-0 z-[110] flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-b-lg border border-t-0 border-warning/50 bg-warning px-3 py-0.5 text-[11px] font-semibold tracking-wide text-warning-foreground shadow-sm"
    >
      <FlaskConical className="size-3" aria-hidden="true" />
      <span>{label}</span>
      <span className="hidden font-normal sm:inline">· {detail}</span>
    </div>
  )
}
