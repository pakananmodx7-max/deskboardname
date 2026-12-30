/* โหลดใบงาน ใบความรู้ และชีสเป็น PDF ในเครื่องทันที ไม่ต้องออกจากเว็บ (ม.1 และ ม.5 ม.2 มีตัวสร้าง PDF ของตัวเองและใช้ save จากที่นี่)
   Any element with data-pdf="<key>" becomes a download button. The page sets window.CLASSN_PDF = key => ({ name, pages: [image urls, or functions that resolve to one] }).
   One sheet picture per A4 page. The pictures are asked for with CORS because these pages have an opaque origin.
   Any element with data-view="<key>" opens the same pages in a full-screen reader on the page itself, no download needed.
   window.classnView.open(title, pages) opens the reader directly; a page is an image url or a function that resolves to one.
   The pages are plain pictures, so the reader works the same on iPhone Safari, where a PDF inside a frame shows only its first page. */
(() => {
  async function jpeg(src) {
    const im = new Image(); im.crossOrigin = 'anonymous'; im.src = src; await im.decode()
    const cv = document.createElement('canvas'); cv.width = im.naturalWidth; cv.height = im.naturalHeight
    const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(im, 0, 0)
    const b = await new Promise((r) => cv.toBlob(r, 'image/jpeg', .92)), w = cv.width, h = cv.height
    cv.width = cv.height = 0 // iPhones run out of canvas memory otherwise
    return { w, h, d: new Uint8Array(await b.arrayBuffer()) }
  }
  function pdf(imgs) {
    const parts = [], off = [], enc = new TextEncoder(); let len = 0
    const put = (s) => { const u = typeof s === 'string' ? enc.encode(s) : s; parts.push(u); len += u.length }
    const obj = (n, f) => { off[n] = len; put(`${n} 0 obj\n`); f(); put('\nendobj\n') }
    put('%PDF-1.4\n')
    obj(1, () => put('<</Type/Catalog/Pages 2 0 R>>'))
    obj(2, () => put(`<</Type/Pages/Count ${imgs.length}/Kids[${imgs.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`))
    imgs.forEach((m, i) => {
      const n = 3 + i * 3, c = 'q 595 0 0 842 0 0 cm /I Do Q'
      obj(n, () => put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</I ${n + 1} 0 R>>>>/Contents ${n + 2} 0 R>>`))
      obj(n + 1, () => { put(`<</Type/XObject/Subtype/Image/Width ${m.w}/Height ${m.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${m.d.length}>>stream\n`); put(m.d); put('\nendstream') })
      obj(n + 2, () => put(`<</Length ${c.length}>>stream\n${c}\nendstream`))
    })
    const x = len
    put(`xref\n0 ${off.length}\n0000000000 65535 f \n${off.slice(1).map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size ${off.length}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`)
    return new Blob(parts, { type: 'application/pdf' })
  }
  async function save({ filename, data }) {
    // An iPhone home-screen app cannot save a download, so it opens the share sheet instead
    if (navigator.standalone && navigator.canShare) {
      const file = new File([data], filename, { type: 'application/pdf' })
      if (navigator.canShare({ files: [file] })) try { return await navigator.share({ files: [file] }) } catch (e) { if (e.name === 'AbortError') return }
    }
    const u = URL.createObjectURL(data), a = document.createElement('a')
    a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000)
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pdf]')
    if (!b) return
    e.preventDefault(); e.stopPropagation()
    if (b.dataset.busy) return
    const label = b.querySelector('span') || b, was = label.textContent
    b.dataset.busy = 1; b.setAttribute('aria-busy', 'true')
    try {
      const { name, pages } = window.CLASSN_PDF(b.dataset.pdf), imgs = []
      for (const src of pages) { label.textContent = pages.length > 1 ? `กำลังทำ ${imgs.length + 1}/${pages.length}` : 'กำลังทำ'; imgs.push(await jpeg(typeof src === 'function' ? await src() : src)) }
      await save({ filename: name.replace(/[\\/:*?"<>|\s]+/g, '_') + '.pdf', data: pdf(imgs) })
      label.textContent = was
    } catch { label.textContent = 'ไม่สำเร็จ ลองอีกครั้ง'; setTimeout(() => { label.textContent = was }, 3500) }
    delete b.dataset.busy; b.removeAttribute('aria-busy')
  }, true)
  window.classnPdf = { save }

  /* ตัวอ่านเต็มจอ: เปิดดูใบงานบนหน้าเว็บได้เลย แตะหน้ากระดาษเพื่อขยาย ปุ่มย้อนกลับของเครื่องก็ปิดได้ */
  const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>'
  let box = null, pushed = false, back = null
  function css() {
    const st = document.createElement('style')
    st.textContent = `.cnv{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;background:#fdf8ec;color:#1c2430;font-family:inherit}
.cnv[hidden]{display:none}
.cnv-h{display:flex;align-items:center;gap:10px;padding:10px 12px;padding-top:max(10px,env(safe-area-inset-top));background:#ffd43b;border-bottom:3px solid #1c2430}
.cnv-h b{flex:1;min-width:0;font-size:17px;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cnv-h output{font-size:14px;font-weight:700;white-space:nowrap}
.cnv-x{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 14px;border:3px solid #1c2430;border-radius:14px;background:#fff;color:#1c2430;font:inherit;font-weight:700;cursor:pointer}
.cnv-b{flex:1;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:14px 10px calc(30px + env(safe-area-inset-bottom))}
.cnv-t{text-align:center;margin:0 0 12px;font-size:14px;color:#5b4a1d}
.cnv-p{display:block;width:100%;max-width:860px;margin:0 auto 16px;padding:0;border:3px solid #1c2430;border-radius:8px;background:#fff;cursor:zoom-in;overflow:hidden}
.cnv-p img{display:block;width:100%;height:auto;aspect-ratio:1158/1638}
.cnv-p.z{max-width:none;width:200%;cursor:zoom-out}
.cnv-p.z img{aspect-ratio:auto}
.cnv-p.bad{padding:40px 14px;text-align:center;font-weight:700;cursor:default}
.cnv-f{text-align:center;font-size:13px;margin:-8px 0 16px;color:#5b4a1d}
@media(min-width:900px){.cnv-p.z{width:1600px}}
.cnv.w .cnv-p{max-width:1400px}.cnv.w .cnv-p.z{max-width:none;width:max(180%,1250px)}`
    document.head.append(st)
  }
  function build() {
    css()
    box = document.createElement('div'); box.className = 'cnv'; box.hidden = true
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true')
    box.innerHTML = '<div class="cnv-h"><b id="cnvT"></b><output id="cnvN"></output><button type="button" class="cnv-x" id="cnvX">✕ ปิด</button></div><div class="cnv-b" id="cnvB"></div>'
    document.body.append(box)
    box.setAttribute('aria-labelledby', 'cnvT')
    box.querySelector('#cnvX').onclick = () => close()
    const body = box.querySelector('#cnvB')
    body.addEventListener('click', (e) => { const p = e.target.closest('.cnv-p'); if (!p || p.classList.contains('bad')) return
      const r = p.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height, z = p.classList.toggle('z')
      // a wide page grows a lot, so keep the tapped spot under the finger
      if (box.classList.contains('w') && e.clientX) { const q = p.getBoundingClientRect(), b = body.getBoundingClientRect(); body.scrollLeft = z ? body.scrollLeft + q.left + fx * q.width - b.left - b.width / 2 : 0; body.scrollTop += q.top + fy * q.height - e.clientY } })
    body.addEventListener('scroll', count, { passive: true })
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && !box.hidden) close() })
    addEventListener('popstate', () => { if (pushed) { pushed = false; close(true) } })
  }
  function count() {
    const ps = box.querySelectorAll('.cnv-p'), mid = box.querySelector('#cnvB').getBoundingClientRect().top + 80
    let n = 1; ps.forEach((p, i) => { if (p.getBoundingClientRect().top < mid) n = i + 1 })
    box.querySelector('#cnvN').textContent = ps.length > 1 ? `หน้า ${n}/${ps.length}` : ''
  }
  // ratios (optional) = 'width/height' of each page, for pages that are not one A4 sheet, such as an exam page with its notes beside it
  function open(title, pages, ratios) {
    if (!box) build()
    box.classList.toggle('w', !!ratios)
    back = document.activeElement
    box.querySelector('#cnvT').textContent = title
    const body = box.querySelector('#cnvB'), N = pages.length
    body.innerHTML = `<p class="cnv-t">แตะที่หน้ากระดาษเพื่อขยาย แตะอีกครั้งเพื่อย่อ</p>` + pages.map((_, i) => `<button type="button" class="cnv-p" aria-label="หน้า ${i + 1} จาก ${N} แตะเพื่อขยายหรือย่อ"><img alt="${title.replace(/"/g, '&quot;')} หน้า ${i + 1}" loading="${i < 2 ? 'eager' : 'lazy'}" decoding="async"></button>${N > 1 ? `<p class="cnv-f">หน้า ${i + 1} จาก ${N}</p>` : ''}`).join('')
    body.querySelectorAll('.cnv-p').forEach((b, i) => {
      const im = b.querySelector('img'), p = pages[i]
      if (ratios) im.style.aspectRatio = ratios[i]
      const bad = () => { b.classList.add('bad'); b.textContent = 'เปิดหน้านี้ไม่ได้ ลองปิดแล้วเปิดใหม่' }
      im.onerror = bad
      if (typeof p === 'function') Promise.resolve().then(p).then((u) => { im.src = u }).catch(bad); else im.src = p
    })
    body.scrollTop = 0
    box.hidden = false
    document.documentElement.style.overflow = 'hidden'
    count()
    if (!pushed) { history.pushState({ classnView: 1 }, ''); pushed = true }
    box.querySelector('#cnvX').focus()
  }
  function close(fromBack) {
    if (!box || box.hidden) return
    box.hidden = true
    box.querySelector('#cnvB').innerHTML = ''
    document.documentElement.style.overflow = ''
    if (pushed && !fromBack) { pushed = false; history.back() }
    back?.focus?.()
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]')
    if (!b || !window.CLASSN_PDF) return
    e.preventDefault(); e.stopPropagation()
    const { name, pages } = window.CLASSN_PDF(b.dataset.view)
    open(name, pages)
  }, true)
  window.classnView = { open, close, eye: EYE }
})()
