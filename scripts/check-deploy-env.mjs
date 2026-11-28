#!/usr/bin/env node
/**
 * Build-time environment identity guard (Phase 0B, docs/smart-documents/STAGING_PLAN.md).
 *
 * Runs automatically before `npm run build` (the `prebuild` npm script),
 * so it runs on every Vercel build: Production and Preview.
 *
 * It only REFUSES builds that are misconfigured. A correctly configured
 * Production build, a Preview with no Supabase key (demo mode, as today)
 * and a local build all pass unchanged.
 *
 * Rules:
 *   1. A build that declares itself staging (VITE_APP_ENV=staging) must
 *      point at exactly the staging Supabase project:
 *      - VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY are both set
 *      - STAGING_SUPABASE_PROJECT_REF is set
 *      - and it equals the project ref in VITE_SUPABASE_URL.
 *   2. A Vercel Preview build that is connected to Supabase (URL + key set)
 *      must be a staging build (rule 1). A Preview can therefore never
 *      talk to any other Supabase project, Production included.
 *   3. A Vercel Production build must not declare itself staging and must
 *      not turn on the Smart Documents flag (until Phase 8 sets
 *      ALLOW_SMART_DOCUMENTS_IN_PRODUCTION=true on purpose).
 *
 * STAGING_SUPABASE_PROJECT_REF has no VITE_ prefix, so Vite never puts it
 * in the browser bundle. This script never prints the publishable key,
 * only whether it is set.
 */

const TRUE_VALUES = new Set(['true', '1', 'yes', 'on'])

function isTrue(value) {
  return TRUE_VALUES.has(String(value ?? '').trim().toLowerCase())
}

function clean(value) {
  const trimmed = String(value ?? '').trim()
  return trimmed === '' ? null : trimmed
}

/** "https://abcdefghijklmnop.supabase.co" → "abcdefghijklmnop"; anything else → null. */
export function supabaseProjectRef(url) {
  const value = clean(url)
  if (!value) return null
  try {
    const { hostname, protocol } = new URL(value)
    if (protocol !== 'https:') return null
    const match = /^([a-z0-9]{15,40})\.supabase\.co$/.exec(hostname)
    return match ? match[1] : null
  } catch {
    return null
  }
}

/**
 * Pure decision function (unit-tested in scripts/check-deploy-env.test.ts).
 * @param {Record<string, string | undefined>} env
 * @returns {{ ok: boolean, errors: string[], summary: Record<string, string> }}
 */
export function evaluateDeployEnvironment(env) {
  const vercelEnv = clean(env.VERCEL_ENV) ?? 'local'
  const appEnv = clean(env.VITE_APP_ENV)?.toLowerCase() ?? null
  const url = clean(env.VITE_SUPABASE_URL)
  const hasKey = clean(env.VITE_SUPABASE_PUBLISHABLE_KEY) !== null
  const ref = supabaseProjectRef(url)
  const stagingRef = clean(env.STAGING_SUPABASE_PROJECT_REF)
  const smartDocs = isTrue(env.VITE_ENABLE_SMART_DOCUMENTS)
  const supabaseConfigured = url !== null && hasKey

  const errors = []

  if (appEnv !== null && !['staging', 'production', 'development'].includes(appEnv)) {
    errors.push(`VITE_APP_ENV="${appEnv}" is not one of staging | production | development.`)
  }

  const isStaging = appEnv === 'staging'

  if (isStaging) {
    if (!supabaseConfigured) {
      errors.push('VITE_APP_ENV=staging but VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY are not both set.')
    }
    if (!stagingRef) {
      errors.push('VITE_APP_ENV=staging but STAGING_SUPABASE_PROJECT_REF is not set, so the target project cannot be verified.')
    }
    if (url !== null && ref === null) {
      errors.push('VITE_SUPABASE_URL is not an https://<project-ref>.supabase.co URL.')
    }
    if (ref && stagingRef && ref !== stagingRef) {
      errors.push(`VITE_SUPABASE_URL points at project "${ref}", not the staging project "${stagingRef}".`)
    }
  }

  if (vercelEnv === 'preview' && supabaseConfigured && !isStaging) {
    errors.push(
      'This Vercel Preview build is connected to Supabase but is not a staging build. ' +
        'Set VITE_APP_ENV=staging and STAGING_SUPABASE_PROJECT_REF for this branch, ' +
        'or remove the Supabase key from Preview so it runs in demo mode.',
    )
  }

  if (vercelEnv === 'production') {
    if (isStaging) {
      errors.push('A Vercel Production build must not set VITE_APP_ENV=staging.')
    }
    if (smartDocs && !isTrue(env.ALLOW_SMART_DOCUMENTS_IN_PRODUCTION)) {
      errors.push('VITE_ENABLE_SMART_DOCUMENTS is on for a Production build. Smart Documents stays off in Production until Phase 8.')
    }
  }

  const mode = supabaseConfigured ? 'supabase' : 'demo'
  const summary = {
    vercel_env: vercelEnv,
    git_branch: clean(env.VERCEL_GIT_COMMIT_REF) ?? '-',
    app_env: appEnv ?? '(unset)',
    data_mode: mode,
    supabase_project_ref: ref ?? (url ? '(unrecognised URL)' : '(unset)'),
    publishable_key: hasKey ? 'set' : 'unset',
    staging_project_ref: stagingRef ?? '(unset)',
    smart_documents_flag: smartDocs ? 'on' : 'off',
  }

  return { ok: errors.length === 0, errors, summary }
}

function main() {
  const { ok, errors, summary } = evaluateDeployEnvironment(process.env)
  const lines = Object.entries(summary).map(([key, value]) => `  ${key.padEnd(22)} ${value}`)
  console.log(`[check-deploy-env] environment identity\n${lines.join('\n')}`)
  if (!ok) {
    for (const error of errors) console.error(`[check-deploy-env] ERROR: ${error}`)
    console.error('[check-deploy-env] Build stopped. See docs/smart-documents/STAGING_PLAN.md.')
    process.exit(1)
  }
  console.log('[check-deploy-env] OK')
}

const invokedDirectly = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href
if (invokedDirectly) main()
