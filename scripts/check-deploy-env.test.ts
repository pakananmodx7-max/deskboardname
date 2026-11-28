import { describe, expect, it } from 'vitest'

// @ts-expect-error -- plain ESM script without type declarations
import { evaluateDeployEnvironment, supabaseProjectRef } from './check-deploy-env.mjs'

const PROD_REF = 'prodprodprodprod1234'
const STAGING_REF = 'stagstagstagstag5678'
const prodUrl = `https://${PROD_REF}.supabase.co`
const stagingUrl = `https://${STAGING_REF}.supabase.co`

type Env = Record<string, string | undefined>
const run = (env: Env) => evaluateDeployEnvironment(env) as { ok: boolean; errors: string[]; summary: Record<string, string> }

describe('supabaseProjectRef', () => {
  it('extracts the ref from a Supabase URL', () => {
    expect(supabaseProjectRef(stagingUrl)).toBe(STAGING_REF)
    expect(supabaseProjectRef(`${stagingUrl}/`)).toBe(STAGING_REF)
  })

  it('rejects anything that is not https://<ref>.supabase.co', () => {
    expect(supabaseProjectRef('')).toBeNull()
    expect(supabaseProjectRef(undefined)).toBeNull()
    expect(supabaseProjectRef(`http://${STAGING_REF}.supabase.co`)).toBeNull()
    expect(supabaseProjectRef('https://example.com')).toBeNull()
    expect(supabaseProjectRef('not a url')).toBeNull()
  })
})

describe('evaluateDeployEnvironment — today\'s deployments keep building', () => {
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

  it('a local build with no environment passes', () => {
    expect(run({}).ok).toBe(true)
  })
})

describe('evaluateDeployEnvironment — staging Preview', () => {
  const staging: Env = {
    VERCEL_ENV: 'preview',
    VERCEL_GIT_COMMIT_REF: 'feature/universal-smart-documents',
    VITE_APP_ENV: 'staging',
    VITE_SUPABASE_URL: stagingUrl,
    VITE_SUPABASE_PUBLISHABLE_KEY: 'k',
    STAGING_SUPABASE_PROJECT_REF: STAGING_REF,
    VITE_ENABLE_SMART_DOCUMENTS: 'true',
  }

  it('a correctly configured staging Preview passes', () => {
    const r = run(staging)
    expect(r.ok).toBe(true)
    expect(r.summary.supabase_project_ref).toBe(STAGING_REF)
  })

  it('refuses a staging Preview that points at another project (e.g. Production)', () => {
    const r = run({ ...staging, VITE_SUPABASE_URL: prodUrl })
    expect(r.ok).toBe(false)
    expect(r.errors.join(' ')).toContain(PROD_REF)
  })

  it('refuses a staging build without STAGING_SUPABASE_PROJECT_REF', () => {
    expect(run({ ...staging, STAGING_SUPABASE_PROJECT_REF: undefined }).ok).toBe(false)
  })

  it('refuses a staging build without a key', () => {
    expect(run({ ...staging, VITE_SUPABASE_PUBLISHABLE_KEY: '' }).ok).toBe(false)
  })

  it('refuses a Preview connected to Supabase that does not declare staging', () => {
    const r = run({ VERCEL_ENV: 'preview', VITE_SUPABASE_URL: prodUrl, VITE_SUPABASE_PUBLISHABLE_KEY: 'k' })
    expect(r.ok).toBe(false)
  })

  it('refuses a Preview with the staging key but the shared Production URL', () => {
    const r = run({ ...staging, VITE_SUPABASE_URL: prodUrl, VITE_APP_ENV: undefined })
    expect(r.ok).toBe(false)
  })

  it('never puts the publishable key in the summary', () => {
    const r = run({ ...staging, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_SECRETVALUE' })
    expect(JSON.stringify(r)).not.toContain('SECRETVALUE')
  })
})

describe('evaluateDeployEnvironment — Production safety', () => {
  const prod: Env = { VERCEL_ENV: 'production', VITE_SUPABASE_URL: prodUrl, VITE_SUPABASE_PUBLISHABLE_KEY: 'k' }

  it('refuses a Production build that declares staging', () => {
    expect(run({ ...prod, VITE_APP_ENV: 'staging', STAGING_SUPABASE_PROJECT_REF: PROD_REF }).ok).toBe(false)
  })

  it('refuses Smart Documents in Production unless explicitly allowed', () => {
    expect(run({ ...prod, VITE_ENABLE_SMART_DOCUMENTS: 'true' }).ok).toBe(false)
    expect(run({ ...prod, VITE_ENABLE_SMART_DOCUMENTS: 'true', ALLOW_SMART_DOCUMENTS_IN_PRODUCTION: 'true' }).ok).toBe(true)
  })

  it('refuses an unknown VITE_APP_ENV', () => {
    expect(run({ ...prod, VITE_APP_ENV: 'prod' }).ok).toBe(false)
  })
})
