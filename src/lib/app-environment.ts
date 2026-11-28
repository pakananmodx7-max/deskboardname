/**
 * Which deployment this build belongs to.
 *
 * VITE_APP_ENV wins when set; otherwise VITE_VERCEL_ENV (which Vercel fills
 * in for Vite projects when system variables are exposed). Production
 * leaves both at "production" or unset, so nothing changes for current
 * users. A preview build shows the PREVIEW banner
 * (src/features/environment/environment-banner.tsx). Whether a Preview is
 * really in demo mode is enforced before the build by
 * scripts/check-deploy-env.mjs (ADR-0011).
 */
export type AppEnvironment = 'production' | 'preview' | 'development'

export function parseAppEnvironment(raw: string | undefined | null, vercelEnv?: string | null): AppEnvironment {
  for (const candidate of [raw, vercelEnv]) {
    const value = candidate?.trim().toLowerCase()
    if (value === 'preview' || value === 'development' || value === 'production') return value
  }
  return 'production'
}

export const appEnvironment: AppEnvironment = parseAppEnvironment(import.meta.env.VITE_APP_ENV, import.meta.env.VITE_VERCEL_ENV)

/** Project ref of a Supabase URL (public: it is in every request the browser makes). */
export function supabaseProjectRef(url: string | undefined | null): string | null {
  if (!url) return null
  try {
    const match = /^([a-z0-9]{15,40})\.supabase\.co$/.exec(new URL(url).hostname)
    return match ? match[1] : null
  } catch {
    return null
  }
}
