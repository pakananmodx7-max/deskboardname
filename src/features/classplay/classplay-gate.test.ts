import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8')
const KEY = 'classplay-gate'

type Reply = Record<string, unknown> | 'offline'

/** gate.js on a minimal page: enough DOM to type a number and read what the visitor sees */
function open({ on = true, nav = 'navigate', kept, reply = () => ({ ok: true }) }: { on?: boolean; nav?: string; kept?: number; reply?: (fn: string, body: Record<string, string>) => Reply } = {}) {
  const nodes: Record<string, { value: string; textContent: string; hidden: boolean; disabled: boolean; [k: string]: unknown }> = {}
  const $ = (id: string) => (nodes[id] ??= { value: '', textContent: '', hidden: false, disabled: false, setAttribute() {}, focus() {}, querySelector: () => ({ textContent: '' }) })
  const store = new Map<string, string>(kept ? [[KEY, String(kept)]] : [])
  const asked: { fn: string; body: Record<string, string> }[] = []
  const window = { CLASSPLAY: on ? { url: 'https://x.supabase.co', key: 'sb_publishable_x' } : { home: '/' }, scrollTo() {} }
  const ctx = createContext({
    window, $, app: {}, modal: { close() {} }, document: { body: {} }, location: { protocol: 'https:' }, online: { on, home: '/' },
    heroArt: '', icon: () => '', esc: String, header() {}, clearInterval, timer: 0, game: null, screen: '', AbortSignal,
    performance: { getEntriesByType: () => [{ type: nav }] },
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: unknown) => store.set(k, String(v)) },
    fetch: async (url: string, init: { body: string }) => {
      const fn = url.split('/').pop() as string
      const body = JSON.parse(init.body) as Record<string, string>
      asked.push({ fn, body })
      const out = reply(fn, body)
      if (out === 'offline') throw new TypeError('Failed to fetch')
      return { ok: true, json: async () => out }
    },
  })
  runInContext(read('public/classplay/gate.js') + '\nlet trips=0;this.held=()=>gateHold(()=>{trips++});this.went=()=>trips;this.enter=()=>gateEnter({preventDefault(){}});this.pass=gatePass;this.number=()=>gateNumber', ctx)
  const api = ctx as unknown as { held: () => boolean; went: () => number; enter: () => Promise<void>; pass: (n?: string) => void; number: () => string }
  return { ...api, asked, store, error: () => $('gate-error').textContent, more: () => !$('gate-more').hidden, type: (v: string) => { $('gate-sid').value = v; return api.enter() } }
}

describe('ClassPlay student number gate', () => {
  it('asks first, checks with the library function and then goes where the visitor was going', async () => {
    const page = open()
    expect(page.held()).toBe(true)
    await page.type('๐๑๒๓๔')
    expect(page.asked).toEqual([{ fn: 'guest_media_library', body: { p_track: 'social_m2', p_student_number: '01234' } }])
    expect(page.went()).toBe(1)
    expect(page.held()).toBe(false)
    expect(page.number()).toBe('01234')
    // only "passed until" is kept on the device, never the number
    expect([...page.store.keys()]).toEqual([KEY])
    expect([...page.store.values()].join()).not.toContain('01234')
  })

  it('stays closed for a wrong number, too many tries and no network', async () => {
    for (const [reply, text, more] of [
      [{ ok: false, error: 'not_found' }, 'ไม่พบเลขประจำตัวนี้', false],
      [{ ok: false, error: 'rate_limited' }, 'ลองผิดหลายครั้งเกินไป', true],
      ['offline', 'เชื่อมต่อไม่สำเร็จ', false],
    ] as [Reply, string, boolean][]) {
      const page = open({ reply: () => reply })
      page.held()
      await page.type('99999')
      expect(page.error()).toContain(text)
      expect(page.more()).toBe(more)
      expect(page.went()).toBe(0)
      expect(page.held()).toBe(true)
    }
    const empty = open()
    empty.held()
    await empty.type('abc')
    expect(empty.asked).toEqual([])
    expect(empty.held()).toBe(true)
  })

  it('uses another subject when the first is switched off', async () => {
    const page = open({ reply: (fn, body) => fn === 'guest_media_tracks' ? ([{ code: 'social_m5' }] as unknown as Reply) : body.p_track === 'social_m2' ? { ok: false, error: 'bad_track' } : { ok: true } })
    page.held()
    await page.type('01234')
    expect(page.went()).toBe(1)
  })

  it('is kept over a refresh and Back, but asked again when ClassPlay is opened anew', () => {
    const later = Date.now() + 60_000
    expect(open({ nav: 'reload', kept: later }).held()).toBe(false)
    expect(open({ nav: 'back_forward', kept: later }).held()).toBe(false)
    expect(open({ nav: 'navigate', kept: later }).held()).toBe(true)
    expect(open({ nav: 'reload', kept: Date.now() - 1 }).held()).toBe(true)
    expect(open({ nav: 'reload' }).held()).toBe(true)
  })

  it('opens after the server let the visitor into a room, and is absent without Supabase', () => {
    const page = open()
    page.pass('01234')
    expect(page.held()).toBe(false)
    expect(open({ on: false }).held()).toBe(false)
  })

  it('guards every page that does not check the visitor itself', () => {
    const index = read('public/classplay/index.html')
    expect(index.indexOf('src="online.js"')).toBeLessThan(index.indexOf('src="gate.js"'))
    expect(index.indexOf('src="gate.js"')).toBeLessThan(index.indexOf('src="share.js"'))
    expect(read('public/classplay/share.js')).toContain('if(!room&&gateHold(boot))return')
    expect(read('public/classplay/app.js').match(/gateHold\(/g)).toHaveLength(2)
    expect(read('public/classplay/raid.js')).toContain("if(mode==='solo'&&gateHold(")
  })
})
