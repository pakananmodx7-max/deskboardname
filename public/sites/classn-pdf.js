/* โหลดใบงาน ใบความรู้ และชีสเป็น PDF ในเครื่องทันที ไม่ต้องออกจากเว็บ (ม.1 และ ม.5 ม.2 มีตัวสร้าง PDF ของตัวเองและใช้ save จากที่นี่)
   Any element with data-pdf="<key>" becomes a download button. The page sets window.CLASSN_PDF = key => ({ name, pages: [image urls] }).
   One sheet picture per A4 page. The pictures are asked for with CORS because these pages have an opaque origin. */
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
      for (const src of pages) { label.textContent = pages.length > 1 ? `กำลังทำ ${imgs.length + 1}/${pages.length}` : 'กำลังทำ'; imgs.push(await jpeg(src)) }
      await save({ filename: name.replace(/[\\/:*?"<>|\s]+/g, '_') + '.pdf', data: pdf(imgs) })
      label.textContent = was
    } catch { label.textContent = 'ไม่สำเร็จ ลองอีกครั้ง'; setTimeout(() => { label.textContent = was }, 3500) }
    delete b.dataset.busy; b.removeAttribute('aria-busy')
  }, true)
  window.classnPdf = { save }
})()
