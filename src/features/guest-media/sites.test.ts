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

  it('ม.2 maps: Africa opens from its chapters, and both maps have every photo with its credit', () => {
    const dir = '../../../public/sites/social-m2/'
    const there = (path: string) => existsSync(new URL(`${dir}${path}`, import.meta.url))
    const app = read(dir + 'app.js')
    expect(app).toContain('href="africa/index.html')
    expect(there('art/africa-map.webp')).toBe(true)
    type Photo = [file: string, author: string, licence: string, caption: string]
    const africa = new Function('window', read(dir + 'africa/photos.js') + '\nreturn window.PHOTOS')({}) as Record<string, Photo>
    expect(Object.keys(africa)).toHaveLength(29)
    for (const [id, photo] of Object.entries(africa)) {
      expect(there(`africa/img/h_${id}.webp`) && there(`africa/img/p_${id}.webp`), id).toBe(true)
      expect(photo.every(Boolean), id).toBe(true)
    }
    // the Europe map reads its people, culture and belief data before the map program starts
    expect(app).toContain('js("m3/culture.js")).then(() => js("m3/app.js"))')
    type Item = { id: string; ph: { id: string; by: string; lic: string; f: string } }
    type Culture = { items: Item[]; join: Record<string, Omit<Item, 'id'>>; rel: Record<string, number[]> }
    const europe = new Function('window', read(dir + 'm3/culture.js') + '\nreturn window.EUC')({}) as Culture
    expect(europe.items).toHaveLength(30)
    for (const { id } of europe.items) expect(there(`m3/th/${id}.webp`), id).toBe(true)
    for (const { ph } of [...europe.items, ...Object.values(europe.join)]) {
      expect(there(`m3/ph/${ph.id}.webp`), ph.id).toBe(true)
      expect(Boolean(ph.by && ph.lic && ph.f), ph.id).toBe(true)
    }
    expect(Object.keys(europe.rel)).toHaveLength(45)
    expect(there('m3/tex/faith.webp')).toBe(true)
  })

  it('keep the ClassN-wide headers off /sites, so a course page can frame its own pages inside the sandbox', () => {
    // A sandboxed page has an opaque origin, which never matches frame-ancestors 'self'. ประวัติศาสตร์ ม.1
    // opens its Sukhothai city (city.html) in an iframe, so /sites must not get the app-wide frame-ancestors.
    const global = vercel.headers.find((h) => h.source === '/((?!sites/).*)')
    expect(global?.headers.find((h) => h.key === 'Content-Security-Policy')?.value).toContain("frame-ancestors 'self'")
    expect(vercel.headers.some((h) => h.source === '/(.*)')).toBe(false)
    const csp = sites?.headers.find((h) => h.key === 'Content-Security-Policy')?.value ?? ''
    expect(csp).not.toContain('frame-ancestors')
  })

  it('ประวัติศาสตร์ไทย ม.1 is there and no longer sends students to Claude', () => {
    expect(existsSync(new URL('../../../public/sites/history-m1/index.html', import.meta.url))).toBe(true)
    expect(existsSync(new URL('../../../public/sites/history-m1/city.html', import.meta.url))).toBe(true)
    expect(read('../../../public/sites/history-m1/index.html')).not.toContain('claude.ai/artifact')
  })

  it('ประวัติศาสตร์ไทย ม.1 has chapter 5 (ASEAN) and chapter 6 (Southeast Asia) with every part they link to', () => {
    const page = read('../../../public/sites/history-m1/index.html')
    const atlas = read('../../../public/sites/history-m1/atlas/app.js')
    expect(page).toContain('id="ch5"')
    expect(page).toContain('id="ch6"')
    const parts = /const SEA=(\{.*?\});/.exec(page)?.[1] ?? '{}'
    for (const [hash, part] of Object.entries(JSON.parse(parts) as Record<string, string>)) {
      expect(page).toContain(`href="#${hash}"`)
      expect(atlas).toMatch(new RegExp(`[{,]${part}:`))
    }
    expect(existsSync(new URL('../../../public/sites/history-m1/atlas/ASEAN-Story.mp4', import.meta.url))).toBe(true)
  })

  it('every worksheet, knowledge sheet and teaching sheet downloads as a PDF on the site itself', () => {
    const m1 = read('../../../public/sites/history-m1/index.html')
    expect(m1).toContain('<script src="../classn-pdf.js"></script>')
    expect(m1).toContain('data-pdf="all"')
    expect(m1).toContain('window.CLASSN_PDF=')
    const m5 = read('../../../public/sites/geolab-m5/ui.js')
    expect(read('../../../public/sites/geolab-m5/index.html')).toContain('<script src="../classn-pdf.js"></script>')
    expect(m5).toContain('data-pdf="${n}"')
    expect(m5).not.toContain('drive.google.com/file/')
    const m2 = read('../../../public/sites/social-m2/index.html')
    expect(m2.indexOf('classn-pdf.js')).toBeLessThan(m2.indexOf('src="app.js"'))
    expect(m2).toContain('classn-pdf.js')
  })

  it('ม.2 teaching slides ship only as an encrypted file, with no code or readable slide text in the page', () => {
    const files = ['app.js', 'slides.js', 'data.js', 'index.html'].map((f) => read(`../../../public/sites/social-m2/${f}`)).join('')
    expect(files).toContain('SLIDES.unlock(c.n, c.slides.lock, p.value, !!pdf)')
    for (const n of [7, 8]) {
      expect(read(`../../../public/sites/social-m2/s/${n}p.bin`)).not.toContain('%PDF')
      expect(read(`../../../public/sites/social-m2/s/${n}.bin`)).not.toContain('<section')
    }
  })

  it('ม.2 slide lock page stays on the teacher device and is not linked from the student pages', () => {
    const dir = '../../../public/sites/social-m2/'
    const lock = read(dir + 'lock.html')
    expect(lock).toContain('name="robots" content="noindex,nofollow"')
    // the only request is the already locked slide file, used to try the code
    expect(lock.match(/fetch\(/g)).toHaveLength(1)
    expect(lock).toContain("fetch('s/8.bin')")
    for (const call of ['XMLHttpRequest', 'sendBeacon', 'localStorage', 'sessionStorage', 'https://']) expect(lock).not.toContain(call)
    // same key settings as the viewer that opens the files
    for (const f of [lock, read(dir + 'slides.js')]) expect(f).toMatch(/iterations: 600000/)
    for (const f of ['index.html', 'app.js', 'data.js', 'slides.js']) expect(read(dir + f)).not.toContain('lock.html')
  })

  it('ม.2 has every worksheet page of chapters 1–5 and 7–10, and says รออัปเดต where a chapter has no file yet', () => {
    const dir = '../../../public/sites/social-m2/'
    type Chapter = { n: number; ws?: number; as?: number; soon?: boolean; wait?: string[]; kpages?: number; lessons?: unknown[] }
    const chapters = new Function(read(dir + 'data.js') + '\nreturn CHAPTERS')() as Chapter[]
    const open = chapters.filter((c) => !c.soon)
    expect(open.map((c) => [c.n, c.ws])).toEqual([[1, 9], [2, 7], [3, 5], [4, 4], [5, 5], [7, 11], [8, 11], [9, 9], [10, 14]])
    const there = (path: string) => existsSync(new URL(`${dir}${path}`, import.meta.url))
    for (const c of open) {
      for (let i = 1; i <= (c.ws ?? 0); i++) expect(there(`w/${c.n}-${i}.webp`), `w/${c.n}-${i}`).toBe(true)
      for (let i = 1; i <= (c.kpages ?? c.lessons?.length ?? 0); i++) expect(there(`k/${c.n}-${i}.webp`), `k/${c.n}-${i}`).toBe(true)
      for (let i = 1; i <= (c.lessons?.length ?? 0); i++) expect(there(`art/c${c.n}-${i}.webp`), `art/c${c.n}-${i}`).toBe(true)
    }
    // every geography chapter ends with its curriculum standards and indicators sheet
    for (const c of open.filter((x) => x.n >= 7)) expect(JSON.stringify(c.lessons?.at(-1)), `${c.n}`).toContain('มาตรฐานและตัวชี้วัด')
    // geography answer keys are published only behind the teacher's code, so Africa has none on the site yet
    for (const n of [7, 8, 9, 10]) expect(there(`a/${n}-1.webp`)).toBe(false)
    expect(open.filter((c) => c.wait?.includes('a')).map((c) => c.n)).toEqual([9, 10])
    // chapter 8 has two newer worksheets whose answers are not locked yet: the key pages stop at the files that exist
    const eight = open.find((c) => c.n === 8)
    expect(eight?.as).toBe(9)
    expect(there('a/8-9.js')).toBe(true)
    expect(there('a/8-10.js')).toBe(false)
    expect(read(dir + 'app.js')).toContain('k === "a" ? c.as || c.ws : c.ws')
  })

  it('ม.5 teaching slides ship only as an encrypted file and reuse the ม.2 viewer', () => {
    const ui = read('../../../public/sites/geolab-m5/ui.js')
    expect(ui).toContain('SLIDES.unlock(c.n, c.lock, p.value, pdf)')
    const page = read('../../../public/sites/geolab-m5/index.html')
    expect(page.indexOf('../social-m2/slides.js')).toBeGreaterThan(0)
    expect(page.indexOf('../social-m2/slides.js')).toBeLessThan(page.indexOf('src="ui.js"'))
    expect(read('../../../public/sites/geolab-m5/s/2p.bin')).not.toContain('%PDF')
    expect(read('../../../public/sites/geolab-m5/s/2.bin')).not.toContain('<section')
  })

  it('ม.5 has the geography Olympiad exams by round and year, linking to POSN instead of hosting its copyrighted papers', () => {
    const dir = '../../../public/sites/geolab-m5/'
    const page = read(dir + 'index.html')
    expect(page.indexOf('src="exams.js"')).toBeGreaterThan(0)
    expect(page.indexOf('src="exams.js"')).toBeLessThan(page.indexOf('src="ui.js"'))
    expect(read(dir + 'app.js')).toContain('e==="exams"&&(n.innerHTML=GEO.exams())')
    expect(read(dir + 'ui.js')).toContain('https://www.posn.or.th/examinations/${x.id}/')
    const ids = [...read(dir + 'exams.js').matchAll(/\{ n: 25\d\d, id: (\d+),/g)].map((m) => m[1])
    expect(ids).toHaveLength(14)
    expect(new Set(ids).size).toBe(14)
  })

  it('ม.5 has a worksheet book for all 6 chapters, with every page there and answer keys only as encrypted files', () => {
    const dir = '../../../public/sites/geolab-m5/'
    const w: Record<string, unknown> = {}
    new Function('window', read(dir + 'work.js'))(w)
    const work = w.GEO_WORK as { p: number; ch: { n: number; at: number; s: string[] }[] }
    expect(work.ch.map((c) => [c.n, c.s.length])).toEqual([[1, 12], [2, 20], [3, 5], [4, 6], [5, 7], [6, 8]])
    let at = 3
    for (const c of work.ch) { expect(c.at).toBe(at); at += c.s.length }
    expect(at - 1).toBe(work.p)
    for (let i = 1; i <= work.p; i++) expect(existsSync(new URL(`${dir}work/${String(i).padStart(2, '0')}.webp`, import.meta.url))).toBe(true)
    for (const k of ['all', 1, 2, 3, 4, 5, 6]) {
      expect(read(`${dir}x/w-${k}p.bin`)).not.toContain('%PDF')
      expect(read(`${dir}x/w-${k}.bin`)).not.toContain('WEBP')
    }
    for (const n of [1, 2, 3, 4]) {
      expect(read(`${dir}s/${n}p.bin`)).not.toContain('%PDF')
      expect(read(`${dir}s/${n}.bin`)).not.toContain('<section')
    }
  })

  it('ม.5 Olympiad answer keys ship only as encrypted files, opened with the teacher code', () => {
    const dir = '../../../public/sites/geolab-m5/'
    const w: Record<string, unknown> = {}
    new Function('window', read(dir + 'exams.js'))(w)
    const keys = (w.GEO_EXAMS as { y: { keys?: [string, string, number][] }[] }[]).flatMap((r) => r.y.flatMap((x) => x.keys ?? []))
    expect(keys).toHaveLength(13)
    expect(w.GEO_EXAM_LOCK).toMatch(/^[\w+/]{22}==$/)
    for (const [file] of keys) {
      expect(read(`${dir}x/${file}p.bin`)).not.toContain('%PDF')
      expect(read(`${dir}x/${file}.bin`)).not.toContain('WEBP')
    }
    expect(read(dir + 'ui.js')).toContain('salt: bytes(window.GEO_EXAM_LOCK), iterations: 600000')
  })

  it('ม.6 teaching slides are one deck for every story, shipped only as an encrypted file, with the ม.2 viewer', () => {
    const dir = '../../../public/sites/world-history-m6/'
    const page = read(dir + 'index.html')
    expect(page).toContain('id="slides"')
    expect(page.indexOf('../social-m2/slides.js')).toBeGreaterThan(0)
    expect(page.indexOf('../social-m2/slides.js')).toBeLessThan(page.indexOf('src="app.js"'))
    expect(read(dir + 'app.js')).toContain("SLIDES.unlock(DECK.n, DECK.lock, inp.value, act === 'pdf')")
    expect(read(dir + 'data.js')).toMatch(/const DECK = \{ n: 6, pages: 105,/)
    expect(read(dir + 's/6p.bin')).not.toContain('%PDF')
    expect(read(dir + 's/6.bin')).not.toContain('<section')
  })

  it('every sheet with a PDF button also has a button to read it on the page, without downloading', () => {
    const viewer = read('../../../public/sites/classn-pdf.js')
    expect(viewer).toContain('window.classnView = {')
    expect(viewer).toContain("closest('[data-view]')")
    // pictures, not a PDF in a frame, so iPhone Safari shows every page
    expect(viewer).not.toMatch(/<iframe|<embed|<object/)
    const m1 = read('../../../public/sites/history-m1/index.html')
    expect(m1).toContain('data-view="all"')
    expect(m1.match(/data-pdf="\$\{i\+1\}"/g)?.length).toBe(1)
    expect(m1).toContain('href="#lesson-${i+1}" aria-label="อ่านใบความรู้')
    const m2 = read('../../../public/sites/social-m2/app.js')
    expect(m2).toContain('see(`#c${c.n}-k`, "ดูทั้งบท")')
    expect(m2).toContain('see(`#c${c.n}-k${i + 1}`, "ดู")')
    expect(m2).toContain('see(`#c${c.n}-w`, `ดู${work(c)}`)')
    expect(m2).toContain('see(`#c${c.n}-a`, "ดูเฉลย")')
    expect(m2).toContain('data-see="${k}" data-all="${s.id}"')
    // a locked answer key still asks for its code before it can be read
    expect(m2).toMatch(/function look\(k, all\) \{\n  const cs = of\(all\); if \(shut\(cs\[0\], k\)\) return/)
    const m5 = read('../../../public/sites/geolab-m5/ui.js')
    expect(m5).toContain('<a class="dl vw" href="#/sheet/${u.n}"')
  })

  it('ม.2 PDF download buttons work outside Claude, through the browser itself', () => {
    const app = read('../../../public/sites/social-m2/app.js')
    expect(app).toContain('const browserSaver')
    expect(app).toContain('else useSaver(browserSaver)')
  })

  it.each([
    ['geolab-m5', 'GeoLab 3D ม.5'],
    ['exploration-m6', 'ยุคแห่งการสำรวจทางทะเล ม.6'],
    ['reformation-m6', 'การปฏิรูปศาสนา ม.6'],
    ['modern-m6', 'สมัยใหม่และการเปลี่ยนผ่าน ม.6'],
    ['ideas-m6', 'กระแสความคิด ม.6'],
    ['today-m6', 'โลกปัจจุบัน ม.6'],
    ['time-m6', 'เวลาและหลักฐาน ม.6'],
    ['ancient-m6', 'อารยธรรมโลกยุคโบราณ ม.6'],
    ['medieval-m6', 'สมัยกลาง ม.6'],
  ])('%s (%s) is there, asks its own pictures with CORS first, and leaves the file-only bundle out', (dir) => {
    const index = read(`../../../public/sites/${dir}/index.html`)
    expect(index).toContain('<meta charset="utf-8"><script src="classn-cors.js"></script>')
    expect(read(`../../../public/sites/${dir}/classn-cors.js`)).toContain("this.crossOrigin = 'anonymous'")
    expect(existsSync(new URL(`../../../public/sites/${dir}/offline-app.js`, import.meta.url))).toBe(false)
    expect(index).not.toContain('claude.ai/artifact')
  })

  it.each([
    ['history-m1', 'thai_history_m1'],
    ['exploration-m6', 'world_history_m6'],
    ['social-m2', 'social_m2'],
    ['geolab-m5', 'social_m5'],
    ['reformation-m6', 'world_history_m6'],
    ['modern-m6', 'world_history_m6'],
    ['ideas-m6', 'world_history_m6'],
    ['today-m6', 'world_history_m6'],
    ['time-m6', 'world_history_m6'],
    ['ancient-m6', 'world_history_m6'],
    ['medieval-m6', 'world_history_m6'],
    ['world-history-m6', 'world_history_m6'],
    ['history-map-m6', 'world_history_m6'],
  ])('%s has a button back to its own subject in the library', (dir, subject) => {
    expect(read(`../../../public/sites/${dir}/index.html`)).toContain('<script src="../classn-back.js"></script>')
    expect(read('../../../public/sites/classn-back.js')).toContain(`'${dir}': { subject: '${subject}'`)
  })

  it('ม.6 shows a drawn picture for every topic in the chapter windows', () => {
    const data = read('../../../public/sites/world-history-m6/data.js')
    const ids = [...data.slice(data.indexOf('const CHAPTERS')).matchAll(/id: '(\d)\.(\d+)'/g)].map((m) => `${m[1]}-${m[2]}`)
    expect(ids.length).toBeGreaterThanOrEqual(29)
    for (const id of ids) expect(existsSync(new URL(`../../../public/sites/world-history-m6/t/${id}.webp`, import.meta.url))).toBe(true)
    expect(read('../../../public/sites/world-history-m6/app.js')).toContain("t/${t.id.replace('.', '-')}.webp")
  })

  it('ม.6 answer-key lock page stays on the teacher device and is not linked from the student pages', () => {
    const lock = read('../../../public/sites/world-history-m6/lock.html')
    expect(lock).toContain('name="robots" content="noindex,nofollow"')
    expect(lock).toContain("sc.src = 'a/4-1.js'")
    for (const call of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'localStorage', 'sessionStorage', 'https://']) expect(lock).not.toContain(call)
    for (const f of ['index.html', 'app.js', 'data.js']) expect(read(`../../../public/sites/world-history-m6/${f}`)).not.toContain('lock.html')
    expect(read('../../../public/sites/classn-pdf.js')).toContain("typeof src === 'function' ? await src() : src")
  })

  it('ม.6 has one page of 6 chapters in curriculum order, and each story steps back to its chapter', () => {
    const hub = read('../../../public/sites/world-history-m6/index.html')
    const data = read('../../../public/sites/world-history-m6/data.js')
    expect(hub).toContain('<dialog id="pop"')
    expect(data).toContain("href: '../exploration-m6/index.html'")
    expect(data).toContain("href: '../reformation-m6/index.html'")
    expect(data).toContain("href: '../modern-m6/index.html'")
    expect(data).toContain("href: '../ideas-m6/index.html'")
    expect(data).toContain("href: '../today-m6/index.html'")
    expect(data).toContain("href: '../time-m6/index.html'")
    expect(data).toContain("href: '../ancient-m6/index.html'")
    expect(data).toContain("href: '../medieval-m6/index.html'")
    expect(data).toContain("const MAP = '../history-map-m6/'")
    const order = ['เวลา การแบ่งยุคสมัย', 'อารยธรรมโลกยุคโบราณ', 'สมัยกลาง', 'สมัยใหม่และการเปลี่ยนผ่าน', 'กระแสความคิดและการล่าอาณานิคม', 'โลกศตวรรษที่ 20–21']
    const chapters = data.slice(data.indexOf('const CHAPTERS'))
    const at = order.map((t) => chapters.indexOf(`title: '${t}`))
    expect(at.every((i) => i > 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    for (const f of [hub, data]) expect(f).not.toContain('claude.ai/artifact')
    const app = read('../../../public/sites/world-history-m6/app.js')
    expect(app).toContain('w/${n}-1.webp')
    expect(app).not.toMatch(/src="a\//)
    expect(app).not.toMatch(/`a\/\$\{[^`]*\.webp/)
    const back = read('../../../public/sites/classn-back.js')
    for (const dir of ['exploration-m6', 'reformation-m6', 'modern-m6', 'ideas-m6', 'today-m6', 'time-m6', 'ancient-m6', 'medieval-m6', 'history-map-m6']) expect(back).toMatch(new RegExp(`'${dir}': \\{[^}]*up: '/sites/world-history-m6/index.html#`))
  })

  it('the ม.6 history map from the teacher is there, opens one lesson from #lesson-N, and steps back to the chapters', () => {
    for (const page of ['index.html', 'colonies.html', 'empires.html']) {
      const html = read(`../../../public/sites/history-map-m6/${page}`)
      expect(html).toContain('<script src="../classn-back.js"></script>')
      expect(html).not.toContain('claude.ai/artifact')
    }
    expect(read('../../../public/sites/history-map-m6/index.html')).toContain('<script src="classn-go.js"></script>')
    expect(read('../../../public/sites/history-map-m6/classn-go.js')).toContain('chapter(+m[1] - 1)')
  })

  it('keeps the ม.6 Reformation answer key out of the public site', () => {
    expect(existsSync(new URL('../../../public/sites/reformation-m6/tex/natural.js', import.meta.url))).toBe(true)
    expect(existsSync(new URL('../../../public/sites/reformation-m6/pdf-teacher-only', import.meta.url))).toBe(false)
  })

  it('ภูมิศาสตร์ ม.5 has 6 chapters in the order the teacher gave, keeps all 7 units, and every sheet it names exists', () => {
    const dir = '../../../public/sites/geolab-m5/'
    const load = <T,>(file: string, key: string) => {
      const w: Record<string, unknown> = {}
      new Function('window', read(dir + file))(w)
      return w[key] as T
    }
    type Topic = { t?: string; u?: number; p?: string; i?: string }
    const chapters = load<{ n: number; t: string; i: string; all?: number; k?: number; topics: Topic[]; media?: { h: string; i: string }[] }[]>('chapters.js', 'GEO_CH')
    expect(chapters.map((c) => c.t)).toEqual([
      'แผนที่และเครื่องมือทางภูมิศาสตร์',
      'การเปลี่ยนแปลงทางกายภาพของโลก',
      'สิ่งแวดล้อมทางกายภาพกับประชากรและการตั้งถิ่นฐาน',
      'สิ่งแวดล้อมทางกายภาพกับกิจกรรมทางเศรษฐกิจ',
      'ภัยพิบัติทางธรรมชาติ',
      'ทรัพยากรธรรมชาติ สิ่งแวดล้อม และการพัฒนาที่ยั่งยืน',
    ])
    expect(chapters.flatMap((c) => [...c.topics.map((x) => x.u), c.all]).filter(Boolean)).toEqual([1, 2, 3, 4, 5, 6, 7])
    const has = (f: string) => expect(existsSync(new URL(dir + f, import.meta.url)), f).toBe(true)
    for (const c of chapters) {
      has(c.i)
      c.media?.forEach((m) => has(m.i))
      for (const x of c.topics) {
        if (x.i) has(x.i)
        if (!x.p) continue
        const [unit, pages] = x.p.split(':')
        pages.split(',').forEach((n) => has(`sheets/${unit}-${n.padStart(2, '0')}.webp`))
      }
    }
    // Every topic has a knowledge sheet now, and each chapter book (k pages) is complete.
    expect(chapters.flatMap((c) => c.topics).filter((x) => !x.u && !x.p)).toEqual([])
    expect(chapters.map((c) => c.k ?? 0)).toEqual([15, 0, 11, 10, 4, 12])
    for (const c of chapters) for (let i = 1; i <= (c.k ?? 0); i++) has(`sheets/k${c.n}-${String(i).padStart(2, '0')}.webp`)
    const index = read(dir + 'index.html')
    expect(index.indexOf('src="chapters.js"')).toBeGreaterThan(0)
    expect(index.indexOf('src="chapters.js"')).toBeLessThan(index.indexOf('src="ui.js"'))
  })

  it('GeoLab ม.5 opens the page named in ?go=, so QR codes in the slides keep their page', () => {
    expect(read('../../../public/sites/geolab-m5/index.html')).toContain('<script src="classn-cors.js"></script><script src="classn-go.js"></script>')
    expect(read('../../../public/sites/geolab-m5/classn-go.js')).toContain("history.replaceState(null, '', location.pathname + '#/' + page)")
  })
})
