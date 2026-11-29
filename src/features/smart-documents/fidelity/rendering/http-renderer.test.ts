import { describe, expect, it, vi } from 'vitest'

import { RenderError } from './contract.ts'
import { createHttpRenderer, DOCX_CONTENT_TYPE, renderServiceUrl } from './http-renderer.ts'

/** Rendering Service client — fake fetch only; the real conversion is exercised by scripts/local-renderer.mjs. */

const b64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes))
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

describe('renderServiceUrl', () => {
  it('is null when nothing is configured: the workspace then offers the DOCX download only', () => {
    expect(renderServiceUrl({})).toBeNull()
    expect(renderServiceUrl({ VITE_RENDER_SERVICE_URL: '  ' })).toBeNull()
  })
  it('accepts https and a local test renderer, refuses plain http elsewhere', () => {
    expect(renderServiceUrl({ VITE_RENDER_SERVICE_URL: 'https://render.example.com/' })).toBe('https://render.example.com')
    expect(renderServiceUrl({ VITE_RENDER_SERVICE_URL: 'http://127.0.0.1:8787' })).toBe('http://127.0.0.1:8787')
    expect(renderServiceUrl({ VITE_RENDER_SERVICE_URL: 'http://render.example.com' })).toBeNull()
    expect(renderServiceUrl({ VITE_RENDER_SERVICE_URL: 'not a url' })).toBeNull()
  })
})

describe('createHttpRenderer', () => {
  it('sends the SAME docx bytes it was given and returns the PDF and the page images', async () => {
    const fetcher = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => ok({ renderer: 'libreoffice-service', pdf: b64([37, 80, 68, 70]), pages: [b64([137, 80, 78, 71])], pageCount: 1, pageSizes: [{ width: 595, height: 842 }], fonts: ['THSarabunPSK'], fontFallback: [], seconds: 1.2 }))
    const renderer = createHttpRenderer('http://127.0.0.1:8787', fetcher as unknown as typeof fetch)
    const file = new Uint8Array([80, 75, 3, 4, 9, 9])
    const result = await renderer.render({ file, format: 'docx', output: 'png-preview', documentFonts: ['TH SarabunPSK'] })

    const [url, init] = fetcher.mock.calls[0]
    const headers = (init as RequestInit).headers as Record<string, string>
    expect(String(url)).toBe('http://127.0.0.1:8787/render?output=png-preview&dpi=110')
    expect((init as RequestInit).method).toBe('POST')
    expect(headers['Content-Type']).toBe(DOCX_CONTENT_TYPE)
    expect(JSON.parse(decodeURIComponent(headers['X-Document-Fonts']))).toEqual(['TH SarabunPSK'])
    expect([...((init as RequestInit).body as Uint8Array)]).toEqual([...file])

    expect([...result.pdf!]).toEqual([37, 80, 68, 70])
    expect(result.pages).toHaveLength(1)
    expect(result).toMatchObject({ renderer: 'libreoffice-service', pageCount: 1, fonts: ['THSarabunPSK'], fontFallback: [] })
    // LibreOffice is a close preview, never the authoritative page
    expect(renderer.info.authoritative).toBe(false)
  })

  it('sends the signed-in user\'s token as a bearer token, and none when there is no session', async () => {
    const seen: (string | undefined)[] = []
    const fetcher = async (_url: RequestInfo | URL, init?: RequestInit) => {
      seen.push((init?.headers as Record<string, string> | undefined)?.Authorization)
      return ok({ renderer: 'libreoffice-service', pdf: b64([1]), pages: [], pageCount: 1, pageSizes: [], fonts: [], fontFallback: [], seconds: 0 })
    }
    const request = { file: new Uint8Array([80, 75]), format: 'docx' as const, output: 'pdf' as const, documentFonts: [] }
    await createHttpRenderer('https://r.example.com', { fetcher: fetcher as unknown as typeof fetch, getToken: async () => 'user-jwt' }).render(request)
    await createHttpRenderer('https://r.example.com', { fetcher: fetcher as unknown as typeof fetch, getToken: async () => null }).render(request)
    expect(seen).toEqual(['Bearer user-jwt', undefined])
    const refused = createHttpRenderer('https://r.example.com', (async () => new Response('{}', { status: 401 })) as unknown as typeof fetch)
    await expect(refused.render(request)).rejects.toMatchObject({ code: 'unauthorized' })
  })

  it('reports a font substitution instead of hiding it', async () => {
    const fetcher = async () => ok({ renderer: 'libreoffice-service', pdf: b64([1]), pages: [], pageCount: 1, pageSizes: [], fonts: ['Loma'], fontFallback: ['Loma'], seconds: 1 })
    const result = await createHttpRenderer('https://r.example.com', fetcher as unknown as typeof fetch).render({ file: new Uint8Array([80, 75]), format: 'docx', output: 'pdf', documentFonts: ['TH SarabunPSK'] })
    expect(result.fontFallback).toEqual(['Loma'])
  })

  it('maps service errors and an unreachable service to RenderError codes', async () => {
    const full = createHttpRenderer('https://r.example.com', (async () => new Response(JSON.stringify({ error: 'queue_full', message: 'ไม่ว่าง' }), { status: 503 })) as unknown as typeof fetch)
    await expect(full.render({ file: new Uint8Array([80, 75]), format: 'docx', output: 'pdf', documentFonts: [] })).rejects.toMatchObject({ code: 'queue_full' })
    const down = createHttpRenderer('https://r.example.com', (async () => { throw new TypeError('network') }) as unknown as typeof fetch)
    await expect(down.render({ file: new Uint8Array([80, 75]), format: 'docx', output: 'pdf', documentFonts: [] })).rejects.toBeInstanceOf(RenderError)
    await expect(down.health()).rejects.toMatchObject({ code: 'unavailable' })
    await expect(full.render({ file: new Uint8Array([1]), format: 'pdf', output: 'pdf', documentFonts: [] })).rejects.toMatchObject({ code: 'unsupported' })
  })
})
