import { existsSync, readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

// @ts-expect-error -- plain ESM script without type declarations
import { classplayConfig } from '../../../scripts/classplay-config.mjs'
import { ClassPlayButton, ClassPlayPill, CLASSPLAY_URL } from './classplay-link'

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8')

describe('ClassPlay entry (เกมส์ ClassN)', () => {
  it('links to the static game with a full page load', () => {
    for (const component of [ClassPlayPill, ClassPlayButton]) {
      const html = renderToStaticMarkup(createElement(component))
      expect(html).toContain('เกมส์ ClassN')
      expect(html).toContain(`href="${CLASSPLAY_URL}"`)
    }
    expect(existsSync(new URL(`../../../public${CLASSPLAY_URL}`, import.meta.url))).toBe(true)
  })

  it('is on the landing page and on both sign-in pages', () => {
    expect(read('src/pages/root/role-choice-page.tsx')).toContain('<ClassPlayPill')
    expect(read('src/pages/auth/login-page.tsx')).toContain('<ClassPlayButton')
    expect(read('src/pages/student/login-page.tsx')).toContain('<ClassPlayButton')
  })

  it('clears student-made lessons after 3 days and tells them whom to ask', () => {
    expect(read('public/classplay/index.html')).toContain('src="keep.js"')
    const keep = read('public/classplay/keep.js')
    expect(keep).toContain('KEEP_DAYS=3')
    expect(keep).toContain('ติดต่อครูเนม')
  })

  it('has the Buzzer room on the live page, without the preview demo', () => {
    const index = read('public/classplay/index.html')
    expect(index).toContain('src="buzzer.js"')
    expect(index).not.toContain('buzzer-demo')
    const sql = read('supabase/migrations/0065_classplay_buzzer.sql')
    expect(sql).toContain('create table classplay.buzzes')
    expect(sql).toContain("check (place between 1 and 10)")
  })

  it('is left alone by the service worker', () => {
    const config = read('vite.config.ts')
    expect(config).toContain("'classplay/**'")
    expect(config).toContain('/^\\/classplay(\\/|$)/')
  })

  it('never puts a secret key in the browser', () => {
    const url = 'https://abcdefghijklmnopqrst.supabase.co'
    const jwt = (role: string) => `x.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.y`
    const make = (key: string) => classplayConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key }) as { url?: string; key?: string; home: string }
    expect(classplayConfig({})).toEqual({ home: '/' })
    expect(make('sb_publishable_x')).toEqual({ url, key: 'sb_publishable_x', home: '/' })
    expect(make(jwt('anon')).url).toBe(url)
    expect(() => make('sb_secret_x')).toThrow()
    expect(() => make(jwt('service_role'))).toThrow()
  })
})
