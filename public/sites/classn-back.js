/* ปุ่มกลับหน้าแรกของ ClassN — ใส่ในแถบบนของเว็บบทเรียนทุกเว็บใน /sites/ เห็นทุกหน้า
   The site opens in the same tab (and an installed app has no browser buttons), so it needs its own way back.
   Where the bar is crowded (GeoLab inner pages on a phone, ม.6 chapters) only a house icon is shown. */
(() => {
  const SITES = {
    'social-m2': { bar: 'header.top .wrap' },
    'history-m1': { bar: 'header.top .wrap' },
    'geolab-m5': { bar: 'header.top', inner: () => !/^(#\/?)?$/.test(location.hash) },
    'exploration-m6': { bar: '#top', inner: () => /^#bot-\d/.test(location.hash), always: true, title: '#ctitle' },
    'reformation-m6': { bar: '#top', inner: () => true, always: true },
  }
  const site = SITES[(/^\/sites\/([^/]+)\//.exec(location.pathname) || [])[1]]
  if (!site || window.top !== window) return
  const bar = document.querySelector(site.bar)
  if (!bar) return

  const css = document.createElement('style')
  css.textContent =
    '#classn-back{flex:none;display:inline-flex;align-items:center;gap:4px;min-height:40px;padding:0 13px 0 9px;border:2px solid #43342c;border-radius:12px;' +
    'background:#ffd43b;color:#2b211b;font-family:inherit;font-weight:700;font-size:15px;line-height:1;text-decoration:none;white-space:nowrap}' +
    '#classn-back:hover{background:#ffe27a}#classn-back:focus-visible{outline:3px solid #fff;outline-offset:2px}' +
    '#classn-back svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round;stroke-linejoin:round}' +
    '#classn-back .house{display:none}' +
    '#classn-back.tight{padding:0 9px}#classn-back.tight span,#classn-back.tight .chev{display:none}#classn-back.tight .house{display:block}' +
    '@media(min-width:821px){#classn-back.tight.phone{padding:0 13px 0 9px}#classn-back.tight.phone span{display:inline}#classn-back.tight.phone .chev{display:block}#classn-back.tight.phone .house{display:none}}' +
    '@media print{#classn-back{display:none}}'
  document.head.append(css)

  const back = document.createElement('a')
  back.id = 'classn-back'
  back.href = '/'
  back.setAttribute('aria-label', 'กลับหน้าแรก ClassN')
  back.innerHTML =
    '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>' +
    '<svg class="house" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11l9-7 9 7M6 10v10h12V10"/></svg><span>หน้าแรก</span>'
  bar.prepend(back)

  if (!site.inner) return
  if (!site.always) back.classList.add('phone')
  const update = () => back.classList.toggle('tight', site.inner())
  // ม.6 changes its address without a hashchange event: watch its title instead
  const title = site.title && document.querySelector(site.title)
  if (title) new MutationObserver(() => setTimeout(update)).observe(title, { childList: true, characterData: true, subtree: true })
  addEventListener('hashchange', () => setTimeout(update))
  update()
})()
