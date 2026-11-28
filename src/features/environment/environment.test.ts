import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { EnvironmentBanner } from '@/features/environment/environment-banner'
import { parseAppEnvironment, supabaseProjectRef } from '@/lib/app-environment'
import { ENABLE_SMART_DOCUMENTS, parseBooleanFlag } from '@/lib/feature-flags'

describe('parseAppEnvironment', () => {
  it('treats unset or unknown values as production (current deployments unchanged)', () => {
    expect(parseAppEnvironment(undefined)).toBe('production')
    expect(parseAppEnvironment('')).toBe('production')
    expect(parseAppEnvironment('prod')).toBe('production')
  })

  it('recognises staging and development', () => {
    expect(parseAppEnvironment(' Staging ')).toBe('staging')
    expect(parseAppEnvironment('development')).toBe('development')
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

  it('labels staging and shows which Supabase project it uses', () => {
    const html = renderToStaticMarkup(
      createElement(EnvironmentBanner, { environment: 'staging', supabaseUrl: 'https://stagstagstagstag5678.supabase.co' }),
    )
    expect(html).toContain('STAGING')
    expect(html).toContain('stagstagstagstag5678')
    expect(html).toContain('pointer-events-none')
  })
})

describe('Smart Documents feature flag', () => {
  it('is off by default', () => {
    expect(ENABLE_SMART_DOCUMENTS).toBe(false)
    expect(parseBooleanFlag(undefined, false)).toBe(false)
  })
})
