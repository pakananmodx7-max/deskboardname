/* ปุ่มกลับคลังสื่อของ ClassN — ใส่ในแถบบนของเว็บบทเรียนทุกเว็บใน /sites/
   The site opens in the same tab (and an installed app has no browser buttons), so it needs its own way back.
   GeoLab already has a "กลับ" button on its inner pages, so there this one shows on the home page only.
   In ม.6 chapters it steps back to that site's home first, and from a ม.6 story's home to the list of
   ม.6 page of chapters (world-history-m6), opened on the chapter it came from, which then goes back to the library. */
(() => {
  const SITES = {
    'social-m2': { subject: 'social_m2', bar: 'header.top .wrap' },
    'history-m1': { subject: 'thai_history_m1', bar: 'header.top .wrap' },
    'geolab-m5': { subject: 'social_m5', bar: 'header.top', own: '#hBack' },
    'exploration-m6': { subject: 'world_history_m6', bar: '#top', home: '#homeb', title: '#ctitle', up: '/sites/world-history-m6/index.html#ch-4-2', upLabel: 'บทที่ 4' },
    'reformation-m6': { subject: 'world_history_m6', bar: '#top', home: '#homeb', title: '#ctitle', up: '/sites/world-history-m6/index.html#ch-4-3', upLabel: 'บทที่ 4' },
    'modern-m6': { subject: 'world_history_m6', bar: '#top', home: '#homeb', title: '#ctitle', up: '/sites/world-history-m6/index.html#ch-4', upLabel: 'บทที่ 4' },
    'ideas-m6': { subject: 'world_history_m6', bar: '#top', home: '#homeb', title: '#ctitle', up: '/sites/world-history-m6/index.html#ch-5', upLabel: 'บทที่ 5' },
    'today-m6': { subject: 'world_history_m6', bar: '#top', home: '#homeb', title: '#ctitle', up: '/sites/world-history-m6/index.html#ch-6', upLabel: 'บทที่ 6' },
    'time-m6': { subject: 'world_history_m6', bar: '#top', home: '#homeb', title: '#ctitle', up: '/sites/world-history-m6/index.html#ch-1', upLabel: 'บทที่ 1' },
    'ancient-m6': { subject: 'world_history_m6', bar: '#top', home: '#homeb', title: '#ctitle', up: '/sites/world-history-m6/index.html#ch-2', upLabel: 'บทที่ 2' },
    'medieval-m6': { subject: 'world_history_m6', bar: '#top', home: '#homeb', title: '#ctitle', up: '/sites/world-history-m6/index.html#ch-3', upLabel: 'บทที่ 3' },
    'world-history-m6': { subject: 'world_history_m6', bar: '#top' },
    'history-map-m6': { subject: 'world_history_m6', bar: 'header .bar', up: '/sites/world-history-m6/index.html#chapters', upLabel: 'ทุกบท' },
  }
  const site = SITES[(/^\/sites\/([^/]+)\//.exec(location.pathname) || [])[1]]
  if (!site || window.top !== window) return
  const bar = document.querySelector(site.bar)
  if (!bar) return

  const css = document.createElement('style')
  css.textContent =
    '#classn-back{flex:none;display:inline-flex;align-items:center;gap:4px;min-height:40px;padding:0 13px 0 9px;border:2px solid #43342c;border-radius:12px;' +
    'background:#ffd43b;color:#2b211b;font-family:inherit;font-weight:700;font-size:15px;line-height:1;text-decoration:none;white-space:nowrap}' +
    '#classn-back[hidden]{display:none}#classn-back:hover{background:#ffe27a}#classn-back:focus-visible{outline:3px solid #fff;outline-offset:2px}' +
    '#classn-back svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round;stroke-linejoin:round}' +
    '#classn-back.step{padding:0 9px}#classn-back.step span{display:none}' +
    '@media print{#classn-back{display:none}}'
  document.head.append(css)

  const back = document.createElement('a')
  back.id = 'classn-back'
  back.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg><span>คลังสื่อ</span>'
  bar.prepend(back)

  const inChapter = () => !!site.home && /^#bot-[1-9]$/.test(location.hash)
  const update = () => {
    const step = inChapter()
    back.classList.toggle('step', step)
    back.href = step ? '#home' : site.up || `/visit?subject=${site.subject}`
    back.querySelector('span').textContent = site.up ? site.upLabel || 'ทุกบท' : 'คลังสื่อ'
    back.setAttribute('aria-label', step ? 'กลับหน้าหลัก' : site.up ? 'กลับไปหน้าเลือกบท' : 'กลับคลังสื่อ')
    const own = site.own && document.querySelector(site.own)
    back.hidden = !!own && !own.hidden
  }
  back.addEventListener('click', (e) => {
    if (!inChapter()) return
    e.preventDefault()
    document.querySelector(site.home).click()
  })
  // ม.6 changes its address without a hashchange event, and GeoLab toggles its own button: watch those elements
  const watched = document.querySelector(site.title || site.own || '#classn-back-none')
  if (watched) new MutationObserver(() => setTimeout(update)).observe(watched, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['hidden'] })
  addEventListener('hashchange', () => setTimeout(update))
  update()
})()
