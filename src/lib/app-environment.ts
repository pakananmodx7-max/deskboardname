/**
 * Which deployment this build belongs to, from VITE_APP_ENV.
 *
 * Production leaves it unset ('production' is assumed), so nothing changes
 * for current users. The staging Preview sets VITE_APP_ENV=staging, which
 * shows the STAGING banner (src/features/environment/environment-banner.tsx).
 * Whether a staging build really points at the staging Supabase project is
 * checked before the build by scripts/check-deploy-env.mjs, not here.
 */
export type AppEnvironment = 'production' | 'staging' | 'development'

export function parseAppEnvironment(raw: string | undefined | null): AppEnvironment {
  const value = raw?.trim().toLowerCase()
  if (value === 'staging' || value === 'development') return value
  return 'production'
}

export const appEnvironment: AppEnvironment = parseAppEnvironment(import.meta.env.VITE_APP_ENV)

/** Project ref of the Supabase URL this build talks to (public: it is in
 * every request the browser makes). Shown on the staging banner so a
 * tester can see which database they are using. */
export function supabaseProjectRef(url: string | undefined | null): string | null {
  if (!url) return null
  try {
    const match = /^([a-z0-9]{15,40})\.supabase\.co$/.exec(new URL(url).hostname)
    return match ? match[1] : null
  } catch {
    return null
  }
}
