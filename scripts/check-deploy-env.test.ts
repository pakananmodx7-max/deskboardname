import { describe, expect, it } from 'vitest'

// @ts-expect-error -- plain ESM script without type declarations
import { evaluateDeployEnvironment, supabaseProjectRef } from './check-deploy-env.mjs'

const PROD_REF = 'prodprodprodprod1234'
const prodUrl = `https://${PROD_REF}.supabase.co`

type Env = Record<string, string | undefined>
const run = (env: Env) => evaluateDeployEnvironment(env) as { ok: boolean; errors: string[]; summary: Record<string, string> }

describe('supabaseProjectRef', () => {
  it('extracts the ref from a Supabase URL', () => {
    expect(supabaseProjectRef(prodUrl)).toBe(PROD_REF)
    expect(supabaseProjectRef(`${prodUrl}/`)).toBe(PROD_REF)
  })

  it('rejects anything that is not https://<ref>.supabase.co', () => {
    expect(supabaseProjectRef('')).toBeNull()
    expect(supabaseProjectRef(undefined)).toBeNull()
    expect(supabaseProjectRef(`http://${PROD_REF}.supabase.co`)).toBeNull()
    expect(supabaseProjectRef('https://example.com')).toBeNull()
    expect(supabaseProjectRef('not a url')).toBeNull()
  })
})

describe("today's deployments keep building", () => {
  it('Production as configured today passes', () => {
    const r = run({ VERCEL_ENV: 'production', VITE_SUPABASE_URL: prodUrl, VITE_SUPABASE_PUBLISHABLE_KEY: 'k' })
    expect(r.ok).toBe(true)
    expect(r.summary.data_mode).toBe('supabase')
  })

  it('Preview as configured today (Production URL, no key) passes in demo mode', () => {
    const r = run({ VERCEL_ENV: 'preview', VITE_SUPABASE_URL: prodUrl })
    expect(r.ok).toBe(true)
    expect(r.summary.data_mode).toBe('demo')
  })

  it('the Smart Documents preview branch (demo mode, flag on) passes', () => {
    const r = run({ VERCEL_ENV: 'preview', VITE_SUPABASE_URL: prodUrl, VITE_APP_ENV: 'preview', VITE_ENABLE_SMART_DOCUMENTS: 'true' })
    expect(r.ok).toBe(true)
    expect(r.summary.smart_documents_flag).toBe('on (set explicitly)')
  })

  it('a Preview needs no variable: a demo build reports the module on by default', () => {
    const r = run({ VERCEL_ENV: 'preview', VITE_SUPABASE_URL: prodUrl, VITE_APP_ENV: 'preview' })
    expect(r.ok).toBe(true)
    expect(r.summary.data_mode).toBe('demo')
    expect(r.summary.smart_documents_flag).toBe('on (default for a demo build)')
  })

  it('a real-mode build keeps it off by default, and an explicit false hides it anywhere', () => {
    const real = { VERCEL_ENV: 'preview', VITE_SUPABASE_URL: prodUrl, VITE_SUPABASE_PUBLISHABLE_KEY: 'k' }
    expect(run(real).summary.smart_documents_flag).toBe('off (default for a real-mode build)')
    expect(run({ VERCEL_ENV: 'preview', VITE_APP_ENV: 'preview', VITE_ENABLE_SMART_DOCUMENTS: 'false' }).summary.smart_documents_flag).toBe('off (set explicitly)')
  })

  it('a local build with no environment passes', () => {
    expect(run({}).ok).toBe(true)
  })
})

describe('Preview can never reach the Supabase database', () => {
  it('refuses a Preview with a publishable key (would read Production data)', () => {
    const r = run({ VERCEL_ENV: 'preview', VITE_SUPABASE_URL: prodUrl, VITE_SUPABASE_PUBLISHABLE_KEY: 'k' })
    expect(r.ok).toBe(false)
    expect(r.errors.join(' ')).toContain('demo mode')
  })

  it('refuses a key on Preview even without a URL', () => {
    expect(run({ VERCEL_ENV: 'preview', VITE_SUPABASE_PUBLISHABLE_KEY: 'k' }).ok).toBe(false)
  })

  it('never puts the publishable key in the result', () => {
    const r = run({ VERCEL_ENV: 'preview', VITE_SUPABASE_URL: prodUrl, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_SECRETVALUE' })
    expect(JSON.stringify(r)).not.toContain('SECRETVALUE')
  })
})

describe('Production safety', () => {
  const prod: Env = { VERCEL_ENV: 'production', VITE_SUPABASE_URL: prodUrl, VITE_SUPABASE_PUBLISHABLE_KEY: 'k' }

  it('refuses a Production build that declares preview', () => {
    expect(run({ ...prod, VITE_APP_ENV: 'preview' }).ok).toBe(false)
  })

  it('refuses Smart Documents in Production unless explicitly allowed', () => {
    expect(run({ ...prod, VITE_ENABLE_SMART_DOCUMENTS: 'true' }).ok).toBe(false)
    expect(run({ ...prod, VITE_ENABLE_SMART_DOCUMENTS: 'true', ALLOW_SMART_DOCUMENTS_IN_PRODUCTION: 'true' }).ok).toBe(true)
  })

  it('refuses an unknown VITE_APP_ENV (including the retired "staging")', () => {
    expect(run({ ...prod, VITE_APP_ENV: 'prod' }).ok).toBe(false)
    expect(run({ ...prod, VITE_APP_ENV: 'staging' }).ok).toBe(false)
  })
})
