import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { EnvironmentBanner } from '@/features/environment/environment-banner'
import { parseAppEnvironment, supabaseProjectRef } from '@/lib/app-environment'
import { ENABLE_SMART_DOCUMENTS, parseBooleanFlag, resolveSmartDocumentsFlag } from '@/lib/feature-flags'

describe('parseAppEnvironment', () => {
  it('treats unset or unknown values as production (current deployments unchanged)', () => {
    expect(parseAppEnvironment(undefined)).toBe('production')
    expect(parseAppEnvironment('')).toBe('production')
    expect(parseAppEnvironment('prod')).toBe('production')
    expect(parseAppEnvironment('staging')).toBe('production')
  })

  it('recognises preview and development', () => {
    expect(parseAppEnvironment(' Preview ')).toBe('preview')
    expect(parseAppEnvironment('development')).toBe('development')
  })

  it('falls back to the Vercel environment when VITE_APP_ENV is unset', () => {
    expect(parseAppEnvironment(undefined, 'preview')).toBe('preview')
    expect(parseAppEnvironment(undefined, 'production')).toBe('production')
    expect(parseAppEnvironment('production', 'preview')).toBe('production')
  })
})

describe('supabaseProjectRef (browser side)', () => {
  it('reads the ref from a Supabase URL', () => {
    expect(supabaseProjectRef('https://abcdefghijklmnopqrst.supabase.co')).toBe('abcdefghijklmnopqrst')
    expect(supabaseProjectRef('https://example.com')).toBeNull()
    expect(supabaseProjectRef(undefined)).toBeNull()
  })
})

describe('EnvironmentBanner', () => {
  it('renders nothing in production', () => {
    expect(renderToStaticMarkup(createElement(EnvironmentBanner, { environment: 'production' }))).toBe('')
  })

  it('labels a demo-mode preview', () => {
    const html = renderToStaticMarkup(createElement(EnvironmentBanner, { environment: 'preview', mode: 'demo' }))
    expect(html).toContain('PREVIEW')
    expect(html).toContain('ข้อมูลจำลอง')
    expect(html).toContain('pointer-events-none')
  })
})

describe('Smart Documents feature flag', () => {
  it('defaults to ON in a demo build and OFF once Supabase is configured', () => {
    // a demo build (no Supabase env vars) can be tried without any variable
    // and without the database flag: it has no Supabase client at all
    expect(resolveSmartDocumentsFlag(undefined, false)).toBe(true)
    // a real-mode build keeps the module hidden until the owner opts in
    expect(resolveSmartDocumentsFlag(undefined, true)).toBe(false)
  })

  it('an explicit value always wins', () => {
    expect(resolveSmartDocumentsFlag('false', false)).toBe(false)
    expect(resolveSmartDocumentsFlag('true', true)).toBe(true)
    expect(resolveSmartDocumentsFlag('off', false)).toBe(false)
    expect(parseBooleanFlag(undefined, false)).toBe(false)
  })

  it('the app under test runs as a demo build, so the module is routed', () => {
    expect(ENABLE_SMART_DOCUMENTS).toBe(true)
  })
})
