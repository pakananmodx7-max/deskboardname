#!/usr/bin/env node
/**
 * Build-time environment identity guard (Phase 0B, revised — ADR-0011).
 *
 * Runs automatically before `npm run build` (the `prebuild` npm script),
 * so it runs on every Vercel build: Production and Preview.
 *
 * Decision (ADR-0011): Class N keeps ONE Supabase project (Production).
 * There is no staging project, so:
 *   1. A Vercel Preview build must run in DEMO MODE: it may not carry a
 *      Supabase publishable key. A Preview can therefore never read or
 *      write Production data, whatever its URL variable says.
 *   2. A Vercel Production build must not declare itself a preview
 *      (VITE_APP_ENV=preview) and must not turn on the Smart Documents
 *      flag until the owner approves it on purpose
 *      (ALLOW_SMART_DOCUMENTS_IN_PRODUCTION=true, Phase 8).
 *   3. VITE_APP_ENV, when set, must be production | preview | development.
 *
 * A correctly configured Production build, today's demo-mode Previews and
 * local builds all pass unchanged. The publishable key is never printed,
 * only whether it is set.
 */

const TRUE_VALUES = new Set(['true', '1', 'yes', 'on'])
const APP_ENVS = ['production', 'preview', 'development']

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
  const supabaseConfigured = url !== null && hasKey
  // Same rule as resolveSmartDocumentsFlag() in src/lib/feature-flags.ts:
  // unset means ON for a demo build (no Supabase env vars) and OFF once
  // Supabase is configured.
  const smartDocsRaw = clean(env.VITE_ENABLE_SMART_DOCUMENTS)
  const smartDocs = smartDocsRaw === null ? !supabaseConfigured : isTrue(smartDocsRaw)

  const errors = []

  if (appEnv !== null && !APP_ENVS.includes(appEnv)) {
    errors.push(`VITE_APP_ENV="${appEnv}" is not one of ${APP_ENVS.join(' | ')}.`)
  }

  if (vercelEnv === 'preview' && hasKey) {
    errors.push(
      'This Vercel Preview build has a Supabase publishable key. Previews must run in demo mode ' +
        '(Class N has a single Supabase project — Production). Remove VITE_SUPABASE_PUBLISHABLE_KEY from the Preview scope.',
    )
  }

  if (vercelEnv === 'production') {
    if (appEnv === 'preview') {
      errors.push('A Vercel Production build must not set VITE_APP_ENV=preview.')
    }
    if (smartDocs && !isTrue(env.ALLOW_SMART_DOCUMENTS_IN_PRODUCTION)) {
      errors.push('VITE_ENABLE_SMART_DOCUMENTS is on for a Production build. It stays off in Production until the owner approves it (Phase 8).')
    }
  }

  const summary = {
    vercel_env: vercelEnv,
    git_branch: clean(env.VERCEL_GIT_COMMIT_REF) ?? '-',
    app_env: appEnv ?? '(unset)',
    data_mode: supabaseConfigured ? 'supabase' : 'demo',
    supabase_project_ref: ref ?? (url ? '(unrecognised URL)' : '(unset)'),
    publishable_key: hasKey ? 'set' : 'unset',
    smart_documents_flag: `${smartDocs ? 'on' : 'off'}${smartDocsRaw === null ? ` (default for a ${supabaseConfigured ? 'real-mode' : 'demo'} build)` : ' (set explicitly)'}`,
  }

  return { ok: errors.length === 0, errors, summary }
}

function main() {
  const { ok, errors, summary } = evaluateDeployEnvironment(process.env)
  const lines = Object.entries(summary).map(([key, value]) => `  ${key.padEnd(22)} ${value}`)
  console.log(`[check-deploy-env] environment identity\n${lines.join('\n')}`)
  if (!ok) {
    for (const error of errors) console.error(`[check-deploy-env] ERROR: ${error}`)
    console.error('[check-deploy-env] Build stopped. See docs/smart-documents/adr/0011-single-supabase-project.md.')
    process.exit(1)
  }
  console.log('[check-deploy-env] OK')
}

const invokedDirectly = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href
if (invokedDirectly) main()
