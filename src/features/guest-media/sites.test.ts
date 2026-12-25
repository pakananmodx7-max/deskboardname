import { existsSync, readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf-8')

/**
 * The teacher's course websites live in public/sites/<name>/ and are served from the ClassN domain.
 * They run in a sandbox (opaque origin): their scripts can never read the ClassN session, cookies or
 * storage, and the service worker never precaches them.
 */
describe('course websites under /sites', () => {
  const vercel = JSON.parse(read('../../../vercel.json')) as { headers: { source: string; headers: { key: string; value: string }[] }[] }
  const sites = vercel.headers.find((h) => h.source === '/sites/(.*)')

  it('are served in a sandbox without allow-same-origin, with CORS for their own fonts and images', () => {
    const csp = sites?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? ''
    expect(csp).toMatch(/^sandbox allow-scripts/)
    expect(csp).not.toContain('allow-same-origin')
    expect(csp).not.toContain('allow-top-navigation')
    expect(sites?.headers.find((h) => h.key === 'Access-Control-Allow-Origin')?.value).toBe('*')
  })

  it('are never precached by the ClassN service worker', () => {
    expect(read('../../../vite.config.ts')).toContain("'sites/**'")
  })

  it('สังคมศึกษา ม.2 is there, without the file-only offline bundle', () => {
    expect(existsSync(new URL('../../../public/sites/social-m2/index.html', import.meta.url))).toBe(true)
    expect(existsSync(new URL('../../../public/sites/social-m2/m3/offline.js', import.meta.url))).toBe(false)
  })

  it('ม.2 reads its map images into a canvas with CORS, so the sandboxed page can still use them', () => {
    // In the sandbox the page has an opaque origin, so an image loaded without crossOrigin taints the canvas
    // and getImageData throws. The 3D map reads its height and id maps this way.
    expect(read('../../../public/sites/social-m2/m3/app.js')).toContain('o.crossOrigin="anonymous"')
    expect(read('../../../public/sites/social-m2/app.js')).toContain('im.crossOrigin = "anonymous"')
  })
})
