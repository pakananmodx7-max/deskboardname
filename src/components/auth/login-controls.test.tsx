import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { LoginError, LoginField, LoginPasswordField, LoginRoleSwitch, LoginSubmit } from './login-controls'

describe('sign-in controls', () => {
  it('the role switch links to both sign-in pages and marks the current one', () => {
    const html = renderToStaticMarkup(<MemoryRouter><LoginRoleSwitch current="teacher" /></MemoryRouter>)
    expect(html).toContain('href="/student/login"')
    expect(html).toMatch(/<a aria-current="page"[^>]*href="\/login"/)
    expect(html.match(/aria-current/g)).toHaveLength(1)
  })

  it('inputs use 16px text, so iOS Safari does not zoom in on focus', () => {
    const html = renderToStaticMarkup(<LoginField id="email" label="อีเมล" type="email" />)
    expect(html).toContain('for="email"')
    expect(html).toContain('text-base')
    expect(html).not.toContain('text-sm shadow')
  })

  it('the password starts hidden, with a labelled show button that never submits the form', () => {
    const html = renderToStaticMarkup(<LoginPasswordField id="pw" label="รหัสผ่าน" autoComplete="current-password" />)
    expect(html).toContain('type="password"')
    expect(html).toMatch(/<button type="button" aria-label="แสดงรหัสผ่าน"/)
  })

  it('errors are announced; submitting reads as busy', () => {
    expect(renderToStaticMarkup(<LoginError>ผิด</LoginError>)).toContain('role="alert"')
    const busy = renderToStaticMarkup(<LoginSubmit submitting />)
    expect(busy).toContain('aria-busy="true"')
    expect(busy).toContain('กำลังเข้าสู่ระบบ...')
  })
})
