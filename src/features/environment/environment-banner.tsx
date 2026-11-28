import { FlaskConical } from 'lucide-react'

import { appEnvironment, supabaseProjectRef, type AppEnvironment } from '@/lib/app-environment'

/**
 * A small fixed label on non-production builds so nobody mistakes the
 * staging Preview for the real KrunameClass. Renders nothing in
 * Production (VITE_APP_ENV unset). Never takes taps.
 */
export function EnvironmentBanner({
  environment = appEnvironment,
  supabaseUrl = import.meta.env.VITE_SUPABASE_URL,
}: {
  environment?: AppEnvironment
  supabaseUrl?: string
}) {
  if (environment === 'production') return null

  const ref = supabaseProjectRef(supabaseUrl)
  const label = environment === 'staging' ? 'STAGING' : 'DEVELOPMENT'

  return (
    <div
      role="note"
      aria-label={`ระบบทดสอบ (${label}) — ไม่ใช่ระบบจริง`}
      data-testid="environment-banner"
      className="pointer-events-none fixed left-1/2 top-0 z-[110] flex -translate-x-1/2 items-center gap-1.5 rounded-b-lg border border-t-0 border-warning/50 bg-warning px-3 py-0.5 text-[11px] font-semibold tracking-wide text-warning-foreground shadow-sm"
    >
      <FlaskConical className="size-3" aria-hidden="true" />
      <span>{label}</span>
      <span className="font-normal">· ระบบทดสอบ ข้อมูลจำลอง{ref ? ` · ${ref}` : ''}</span>
    </div>
  )
}
