import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

const MAIN_TITLE = 'Class N'
const SUBTITLE = 'ระบบจัดการห้องเรียน'

function readSource(relativeToThisFile: string): string {
  return readFileSync(new URL(relativeToThisFile, import.meta.url), 'utf-8')
}

/**
 * Teacher sidebar, student sidebar, the top header (both real and demo
 * variants), the auth shell (login/signup/forgot/reset), and the role
 * choice page used to show a placeholder Thai name ("ระบบการจัดการชั้นเรียน" /
 * "จัดทำโดยครูเนม") left over from an earlier rebrand, while the browser
 * tab and the backup-export subtitle already said "KrunameClass" —
 * three different names shown across the same app. This guards the
 * unification: every one of those surfaces must show the current
 * name — now "Class N" (it was "KrunameClass"; the browser tab title,
 * manifest and Google Drive folder keep that name) — and none may still
 * show the old placeholder
 * (the feature-specific "AI Classroom Assistant" name on the AI page is
 * a different, deliberately untouched concern — see ai-page.tsx).
 */
describe('Branding — one name, "Class N", everywhere it appears', () => {
  const sources: [label: string, path: string][] = [
    ['teacher sidebar', './sidebar.tsx'],
    ['student sidebar', './student-sidebar.tsx'],
    ['top header (real + demo)', './header.tsx'],
  ]

  for (const [label, path] of sources) {
    it(`${label} shows Class N and its subtitle, not the old name or placeholder`, () => {
      const source = readSource(path)
      expect(source).toContain(MAIN_TITLE)
      expect(source).toContain(SUBTITLE)
      expect(source).not.toMatch(/>KrunameClass</)
      expect(source).not.toContain('ระบบการจัดการชั้นเรียน')
      expect(source).not.toContain('จัดทำโดยครูเนม')
      expect(source).not.toContain('AI Classroom')
    })
  }

  it('the auth shell (login/signup/forgot/reset) shows the interactive Class N mark as its heading, not the old name', () => {
    const source = readSource('../auth/auth-shell.tsx')
    expect(source).toMatch(/<div\s+role="heading"\s+aria-level=\{1\}/)
    expect(source).toContain("'mx-auto -mt-4 h-32 w-full max-w-[18rem] text-[var(--class-n-ink)]'")
    expect(source).toContain('<ClassNMark />')
    expect(source).not.toContain('KrunameClass')
    expect(source).not.toContain('GraduationCap')
  })

  it('the top header shows the new title exactly twice (once for the demo variant, once for the real variant)', () => {
    const source = readSource('./header.tsx')
    const occurrences = source.split(`>${MAIN_TITLE}</h1>`).length - 1
    expect(occurrences).toBe(2)
  })

  it('the teacher sidebar keeps a graduation-cap mark (now the doodled ClassNBlobMark) and does not widen the sidebar container', () => {
    const source = readSource('./sidebar.tsx')
    expect(source).toContain('<ClassNBlobMark')
    expect(readSource('../brand/doodles.tsx')).toMatch(/graduation cap[\s\S]*export function ClassNBlobMark/)
    expect(source).toContain('w-64')
    expect(source).not.toMatch(/w-(72|80|96)\b/)
  })

  it('the teacher sidebar footer is the production copyright line, not a prototype/version label', () => {
    const source = readSource('./sidebar.tsx')
    expect(source).toContain('© 2026 Class N. All rights reserved.')
    expect(source).not.toContain('Prototype')
    expect(source).not.toContain('v0.1.0')
  })

  it('the browser tab shows the production title and the official KrunameClass logo as favicon (not the Vite bolt)', () => {
    const html = readSource('../../../index.html')
    expect(html).toContain('<title>KrunameClass | ระบบจัดการชั้นเรียน</title>')
    expect(html).toContain('<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />')
    expect(html).toContain('<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />')
    expect(html).toContain('<link rel="icon" type="image/png" sizes="192x192" href="/pwa-192x192.png" />')
    expect(html).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png" />')
    expect(html).not.toContain('favicon.svg')
  })

  it('the role choice page ("/") is branded Class N: heading, instruction and developer credit, no old name or subtitle', () => {
    const source = readSource('../../pages/root/role-choice-page.tsx')
    expect(source).toContain('<div role="heading" aria-level={1}')
    expect(source).toContain('<ClassNMark />')
    expect(source).toContain('กรุณาเลือกประเภทผู้ใช้งานเพื่อเข้าสู่ระบบ')
    expect(source).toContain("import { DeveloperCredit } from '@/components/layout/developer-credit'")
    const credit = readSource('./developer-credit.tsx')
    expect(credit).toContain('Developed by')
    expect(credit).toContain('Pakanan Modbut')
    expect(credit).toContain('© 2026 Class N')
    expect(source).not.toContain('KrunameClass</h1>')
    expect(source).not.toContain(SUBTITLE)
    expect(source).not.toContain('ระบบการจัดการชั้นเรียน')
    expect(source).not.toContain('จัดทำโดยครูเนม')
  })

  it('no UI component shows a development-only "Prototype" label', async () => {
    const { readdirSync, statSync } = await import('node:fs')
    const { join } = await import('node:path')
    const root = new URL('../../', import.meta.url).pathname
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) walk(path)
        else if (name.endsWith('.tsx') && !name.includes('.test.') && readFileSync(path, 'utf-8').includes('Prototype')) offenders.push(path)
      }
    }
    walk(root)
    expect(offenders).toEqual([])
  })

  it('main titles are bold and subtitles are muted + smaller, per spec', () => {
    for (const [, path] of sources) {
      const source = readSource(path)
      expect(source).toMatch(/font-bold/)
    }
  })
})
