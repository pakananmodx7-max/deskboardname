/* ประวัติศาสตร์สากล ม.6: หน้าเลือกบท + หน้าต่างเด้งของแต่ละบท
   ที่อยู่ของหน้าต่าง: #ch-4 (เรื่องในบท) #ch-4-media (สื่อ) #ch-4-docs (ใบความรู้ ใบงาน) #ch-4-2 (เรื่อง 4.2)
   QR ในสไลด์ชี้มาที่อยู่เหล่านี้ได้เลย */
(() => {
  const $ = (s, r = document) => r.querySelector(s)
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

  /* ---------- ภาพลายเส้น ---------- */
  const K = 'stroke="#2b211c" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"'
  const ART = {
    time: `<rect x="-360" y="-700" width="1080" height="920" fill="#d9c8f0"/><circle cx="300" cy="44" r="22" fill="#ffd43b" ${K}/>
      <path d="M-360 186h1080v34H-360z" fill="#9ed36a" ${K}/>
      <g ${K}><rect x="58" y="52" width="92" height="20" rx="6" fill="#b07a45"/><rect x="58" y="168" width="92" height="20" rx="6" fill="#b07a45"/>
      <path d="M70 72c0 34 30 40 30 48s-30 14-30 48h68c0-34-30-40-30-48s30-14 30-48z" fill="#eaf6ff"/>
      <path d="M78 160c6-14 24-18 26-26 2 8 20 12 26 26z" fill="#ffcf5e" stroke-width="3"/></g>
      <g ${K}><rect x="188" y="62" width="112" height="120" rx="10" fill="#fff"/><path d="M188 92h112" /><rect x="188" y="62" width="112" height="30" rx="10" fill="#e8594f"/>
      <circle cx="212" cy="58" r="6" fill="#fff"/><circle cx="276" cy="58" r="6" fill="#fff"/></g>
      <text x="244" y="148" text-anchor="middle" font-family="Mali,sans-serif" font-weight="700" font-size="34" fill="#2b211c">ค.ศ.</text>
      <g ${K}><circle cx="300" cy="160" r="20" fill="#bfe6ff"/><path d="M314 174l22 22"/></g>`,
    ancient: `<rect x="-360" y="-700" width="1080" height="920" fill="#ffd9a8"/><circle cx="292" cy="48" r="24" fill="#ffd43b" ${K}/>
      <path d="M-360 176h1080v44H-360z" fill="#f0c27a" ${K}/>
      <path d="M40 176L118 64l78 112z" fill="#f4b860" ${K}/><path d="M118 64l26 112M86 120h62M66 148h102" fill="none" ${K} stroke-width="3"/>
      <g ${K}><rect x="226" y="84" width="96" height="16" rx="3" fill="#fff6e6"/><path d="M220 100h108l-8-16H228z" fill="#fff6e6"/>
      <rect x="236" y="100" width="18" height="76" fill="#fff6e6"/><rect x="266" y="100" width="18" height="76" fill="#fff6e6"/><rect x="296" y="100" width="18" height="76" fill="#fff6e6"/>
      <path d="M216 84l58-30 58 30z" fill="#fff6e6"/></g>`,
    medieval: `<rect x="-360" y="-700" width="1080" height="920" fill="#bfe8dc"/><circle cx="66" cy="44" r="20" fill="#fff6c9" ${K}/>
      <path d="M-360 182h1080v38H-360z" fill="#8cc56a" ${K}/>
      <g ${K}><rect x="96" y="92" width="150" height="90" fill="#d9d2c5"/><rect x="76" y="62" width="44" height="120" fill="#cfc6b6"/><rect x="222" y="62" width="44" height="120" fill="#cfc6b6"/>
      <path d="M76 62v-12h11v12h11v-12h11v12h11v-12" fill="none"/><path d="M222 62v-12h11v12h11v-12h11v12h11v-12" fill="none"/>
      <path d="M150 182v-40a21 21 0 0 1 42 0v40z" fill="#7a4b2a"/><path d="M98 112v20M244 112v20" /></g>
      <g ${K}><path d="M286 96h48v38c0 24-24 38-24 38s-24-14-24-38z" fill="#e8594f"/><path d="M310 106v52M292 124h36" stroke="#fff6e6" stroke-width="7"/></g>`,
    modern: `<rect x="-360" y="-700" width="1080" height="920" fill="#bfe1ff"/><path d="M40 52c0-12 26-12 30-2 8-14 34-6 30 8 14 0 14 18 0 18H44c-14 0-16-20-4-24z" fill="#fff" ${K} stroke-width="3"/>
      <path d="M-360 150c30-10 60 10 90 0s60 10 90 0s60 10 90 0s60 10 90 0s60 10 90 0s60 10 90 0s60 10 90 0s60 10 90 0s60 10 90 0s60 10 90 0s60 10 90 0s60 10 90 0v70H-360z" fill="#3f8fd0" ${K}/>
      <g ${K}><path d="M70 146h150l-22 30H96z" fill="#a8693c"/><path d="M140 146V48" /><path d="M140 54c34 8 40 40 0 62z" fill="#fff6e6"/><path d="M140 58c-30 10-34 36 0 54z" fill="#fff6e6"/>
      <path d="M134 74h12M140 66v16" stroke="#e8594f" stroke-width="5"/></g>
      <g ${K}><circle cx="282" cy="92" r="44" fill="#ffd43b"/><circle cx="282" cy="92" r="32" fill="#fff6e6"/>
      <path d="M282 62l9 30-9 30-9-30z" fill="#e8594f"/><path d="M282 92l9 0-9 30-9-30z" fill="#fff"/></g>`,
    ideas: `<rect x="-360" y="-700" width="1080" height="920" fill="#ffd0dc"/><path d="M-360 184h1080v36H-360z" fill="#9ed36a" ${K}/>
      <g ${K}><rect x="40" y="112" width="120" height="72" fill="#d97c4a"/><path d="M40 112l30-22v22l30-22v22l30-22v22l30-22v22" fill="#d97c4a"/>
      <rect x="132" y="52" width="18" height="60" fill="#8d6e63"/><rect x="58" y="134" width="22" height="20" fill="#bfe6ff"/><rect x="96" y="134" width="22" height="20" fill="#bfe6ff"/></g>
      <path d="M140 46c-8-14 10-22 18-14 10-8 26 4 16 16" fill="#e0e0e0" ${K} stroke-width="3"/>
      <g ${K}><path d="M232 184V44" /><path d="M232 48h84l-14 22 14 22h-84z" fill="#ffd43b"/>
      <path d="M262 60l6 10 11 2-8 8 2 11-11-5-10 5 2-11-8-8 11-2z" fill="#e8594f" stroke-width="2.5"/></g>`,
    today: `<rect x="-360" y="-700" width="1080" height="920" fill="#c9efc1"/><path d="M-360 188h1080v32H-360z" fill="#7fbf5a" ${K}/>
      <g ${K}><circle cx="132" cy="108" r="64" fill="#5cb3f0"/><path d="M96 66c18 6 20 22 10 30s4 22-12 28-24-10-26-24c4-18 14-30 28-34zM150 52c16 4 28 18 34 32-14 2-16 14-26 16s-20-10-16-22 0-18 8-26zM150 120c14-6 30 2 32 14-6 16-18 26-30 30-8-10-14-30-2-44z" fill="#9ed36a" stroke-width="3"/></g>
      <g ${K}><path d="M236 92c20-26 58-26 78-6-14 2-22 8-26 18 18 4 30 16 30 30-26 6-52-4-64-24-8 4-16 4-22-2 4-6 6-12 4-16z" fill="#fff"/>
      <circle cx="252" cy="88" r="3" fill="#2b211c"/><path d="M230 90l-12 4 12 4" fill="#ffd43b" stroke-width="3"/>
      <path d="M232 126c10 8 20 10 30 6" fill="none" stroke="#2f7d32" stroke-width="5"/></g>`,
    explore: null, reform: null,
  }
  ART.explore = ART.modern
  /* ภาพของเว็บสมัยใหม่ 3 มิติ: โดมฟลอเรนซ์ วงโคจรดาว และโรงงานกับรถไฟ */
  ART.renai = `<rect x="-360" y="-700" width="1080" height="920" fill="#bfe6ff"/><circle cx="310" cy="40" r="20" fill="#ffd43b" ${K}/><path d="M-360 186h1080v34H-360z" fill="#9ed36a" ${K}/>
    <g ${K}><rect x="70" y="132" width="150" height="54" fill="#fff6e6"/><rect x="100" y="104" width="90" height="28" fill="#fff6e6"/><path d="M104 104q0-70 41-80q41 10 41 80z" fill="#e0703f"/><path d="M125 104q0-56 20-76M165 104q0-56-20-76" stroke="#fff6e6" stroke-width="4"/><rect x="138" y="8" width="14" height="18" fill="#fff6e6"/>
    <rect x="240" y="50" width="30" height="136" fill="#fff6e6"/><path d="M136 186v-30h18v30z" fill="#7a4b2a"/></g>`
  ART.sci = `<rect x="-360" y="-700" width="1080" height="920" fill="#22305e"/>${[[30, 30], [90, 60], [330, 30], [300, 90], [50, 120], [200, 24], [250, 150]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3" fill="#fff6c8"/>`).join('')}
    <g ${K}><ellipse cx="190" cy="110" rx="120" ry="44" fill="none" stroke-dasharray="3 10"/><ellipse cx="190" cy="110" rx="66" ry="24" fill="none" stroke-dasharray="3 10"/><circle cx="190" cy="110" r="24" fill="#ffd43b"/><circle cx="256" cy="104" r="10" fill="#5fa8d8"/><circle cx="78" cy="128" r="13" fill="#e0703f"/>
    <path d="M40 220l40-70 40 70" fill="none"/><rect x="40" y="138" width="90" height="16" rx="6" fill="#b07a45" transform="rotate(-30 85 146)"/></g>`
  ART.ind = `<rect x="-360" y="-700" width="1080" height="920" fill="#ffd9b8"/><path d="M-360 186h1080v34H-360z" fill="#c9a26b" ${K}/>
    <g ${K}><path d="M40 186v-70l34-26v26l34-26v26l34-26v96z" fill="#e9b48a"/><rect x="150" y="40" width="18" height="146" fill="#a85a3a"/><path d="M150 36q-16-10-4-24q10-14 26-2q14 4 6 18q-6 12-28 8z" fill="#eef2f4"/>
    <rect x="200" y="134" width="96" height="34" rx="14" fill="#e2b13c"/><rect x="276" y="112" width="40" height="56" fill="#3f5f8a"/><rect x="212" y="104" width="14" height="30" fill="#fff6e6"/><circle cx="226" cy="176" r="14" fill="#e2b13c"/><circle cx="292" cy="178" r="10" fill="#e2b13c"/></g>`
  /* ภาพของเว็บกระแสความคิด: ป้อมบาสตีย์ ธงไตรรงค์ และเสาอำนาจสามต้น */
  ART.ideas3 = `<rect x="-360" y="-700" width="1080" height="920" fill="#bfe6ff"/><path d="M-360 186h1080v34H-360z" fill="#9ed36a" ${K}/>
    <g ${K}><rect x="40" y="96" width="120" height="90" fill="#d9cdb8"/><rect x="24" y="70" width="34" height="116" fill="#cfc2ac"/><rect x="142" y="70" width="34" height="116" fill="#cfc2ac"/><path d="M84 186v-34q16-18 32 0v34z" fill="#8c6e5a"/><path d="M100 96V30" fill="none"/><rect x="100" y="30" width="16" height="24" fill="#2f4f9a"/><rect x="116" y="30" width="16" height="24" fill="#f6f2e6"/><rect x="132" y="30" width="16" height="24" fill="#c8302c"/>
    <path d="M206 98l64-34l64 34z" fill="#c9a04e"/><rect x="216" y="98" width="20" height="78" fill="#5b93cf"/><rect x="260" y="98" width="20" height="78" fill="#4fa37a"/><rect x="304" y="98" width="20" height="78" fill="#c4627d"/><rect x="204" y="176" width="132" height="10" fill="#efe7d6"/></g>`
  ART.reform = `<rect x="-360" y="-700" width="1080" height="920" fill="#ffe8a8"/><path d="M-360 186h1080v34H-360z" fill="#c9a26b" ${K}/>
    <g ${K}><rect x="44" y="96" width="132" height="90" fill="#8d6e63"/><rect x="62" y="60" width="96" height="36" fill="#a1887f"/><rect x="100" y="34" width="20" height="30" fill="#6d4c41"/>
    <path d="M70 140h80v26H70z" fill="#fff6e6"/><path d="M80 148h60M80 158h44" stroke-width="3"/></g>
    <g ${K}><path d="M222 186V96l50-40 50 40v90z" fill="#fff6e6"/><path d="M272 56V20M258 32h28" /><path d="M256 186v-44a16 16 0 0 1 32 0v44z" fill="#7a4b2a"/>
    <circle cx="272" cy="104" r="12" fill="#bfe6ff"/></g>`
  const pic = (key, cls = '') => {
    // the drawing keeps its whole picture and sits on its ground; its sky runs on above it in a taller box
    if (ART[key]) return `<svg class="art ${cls}" viewBox="0 0 360 220" preserveAspectRatio="xMidYMax meet" aria-hidden="true">${ART[key]}</svg>`
    return `<img class="art ${cls}" src="art/${key}.webp" alt="" loading="lazy" width="480" height="480">`
  }

  /* ---------- ไอคอน ---------- */
  const IC = {
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    dl: '<path d="M12 3v12m-5-5 5 5 5-5M4 20h16"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    next: '<path d="M9 5l7 7-7 7"/>',
    home: '<path d="M3 11l9-8 9 8M5 10v10h14V10"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h14v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/>',
    sheet: '<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h8M9 17h6"/>',
    play: '<path d="M7 4v16l13-8z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  }
  const ic = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`

  const STAT = { open: ['เปิดเรียนแล้ว', 'ok'], part: ['มีสื่อบางส่วน', 'half'], soon: ['รออัปเดต', 'wait'] }
  const TSTAT = { open: ['มีสื่อ', 'ok'], text: ['มีเนื้อหาย่อ · สื่อรออัปเดต', 'half'], soon: ['รออัปเดต', 'wait'] }
  const pill = ([t, c]) => `<span class="pill ${c}">${t}</span>`
  const KN = { k: ['ใบความรู้', 'dk'], w: ['ใบงาน', 'dw'], a: ['เฉลย', 'da'] }

  /* ---------- เฉลยที่ล็อก: ถอดรหัสในเครื่องหลังกรอกรหัสถูก (แบบเดียวกับเฉลย ม.2) ---------- */
  window.LOCKED = {}
  const KEYS = {}, PICS = {}
  const bytes = (t) => Uint8Array.from(atob(t), (x) => x.charCodeAt(0))
  const load = (id) => LOCKED[id] ? Promise.resolve(LOCKED[id]) : new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = `a/${id}.js`; sc.onload = () => LOCKED[id] ? ok(LOCKED[id]) : no(new Error('missing')); sc.onerror = no; document.head.append(sc) })
  const openPic = async (id, key) => { const raw = bytes(await load(id)), out = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, key, raw.slice(12))); let t = ''; for (let i = 0; i < out.length; i += 8192) t += String.fromCharCode.apply(null, out.subarray(i, i + 8192)); return (PICS[id] = `data:image/${out[0] === 0xff && out[1] === 0xd8 ? 'jpeg' : 'webp'};base64,` + btoa(t)) }
  async function unlock(c, pin) {
    const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey'])
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: bytes(c.docs.a.lock), iterations: 300000, hash: 'SHA-256' }, raw, { name: 'AES-GCM', length: 256 }, false, ['decrypt'])
    await openPic(`${c.n}-1`, key); KEYS[c.n] = key
  }
  const pageList = (c, k) => Array.from({ length: c.docs[k].pages }, (_, i) => { const id = `${c.n}-${i + 1}`; return k === 'a' && c.docs.a.lock ? () => PICS[id] || openPic(id, KEYS[c.n]) : `${k}/${id}.webp` })
  const NAME = { k: 'ใบความรู้', w: 'ใบงาน', a: 'เฉลยใบงาน' }
  window.CLASSN_PDF = (key) => {
    const [n, k] = key.split(':'), cs = n === 'all' ? CHAPTERS.filter((c) => c.docs[k]) : [CHAPTERS[+n - 1]]
    return { name: n === 'all' ? `${NAME[k]}ทั้งเล่ม ประวัติศาสตร์สากล ม.6` : `${NAME[k]} บทที่ ${n} ${cs[0].title} ม.6`, pages: cs.flatMap((c) => pageList(c, k)) }
  }
  /* หน้าต่างเด้งเป็น dialog ที่อยู่ชั้นบนสุด ตัวอ่านเต็มจอจึงต้องย้ายเข้าไปอยู่ในหน้าต่างเด้งเมื่อเปิดจากในนั้น */
  document.addEventListener('click', (e) => { if (!e.target.closest('[data-view]')) return; setTimeout(() => { const v = document.querySelector('.cnv'), p = $('#pop'); if (v) (p.open ? p : document.body).append(v) }) }, true)
  /* ฟอร์มกรอกรหัสในช่องเฉลย */
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-unlock]')
    if (!b) return
    e.preventDefault()
    const [n, k, act] = b.dataset.unlock.split(':'), tile = b.closest('.doc, .bk'), at = tile.querySelector('.two')
    at.outerHTML = `<form class="pin"><label>กรอกรหัสเพื่อเปิดเฉลย<input type="password" inputmode="numeric" maxlength="4" autocomplete="off" required></label><button class="btn y">เปิดเฉลย</button><small role="status"></small></form>`
    const f = tile.querySelector('.pin'), inp = f.querySelector('input'), m = f.querySelector('small'), go = f.querySelector('button')
    inp.focus()
    f.onsubmit = async (ev) => {
      ev.preventDefault(); if (go.disabled) return; go.disabled = true; m.textContent = 'กำลังตรวจรหัส'
      try {
        for (const c of (n === 'all' ? CHAPTERS : [CHAPTERS[+n - 1]])) if (c.docs.a && c.docs.a.lock && !KEYS[c.n]) await unlock(c, inp.value)
        shelf(); if ($('#pop').open) render()
        const sel = `[data-${act === 'view' ? 'view' : 'pdf'}="${n}:${k}"]`, next = document.querySelector('#popb ' + sel) || document.querySelector(sel)
        next && next.click()
      } catch (er) { go.disabled = false; m.textContent = er.name === 'OperationError' ? 'รหัสไม่ถูกต้อง ลองใหม่อีกครั้ง' : 'เปิดเฉลยไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่'; inp.value = ''; inp.focus() }
    }
  })

  /* ---------- ปุ่มเอกสาร ---------- */
  /* ปุ่มดูและโหลดใช้ตัวอ่านของ classn-pdf.js ภาพหน้ากระดาษอยู่ใน k/ w/ และเฉลยที่เข้ารหัสไว้ใน a/ */
  const two = (key, shut) => shut
    ? `<div class="two"><button type="button" class="btn" data-unlock="${key}:view">${ic('eye')}ดู</button><button type="button" class="btn y" data-unlock="${key}:pdf">${ic('dl')}PDF</button></div>`
    : `<div class="two"><button type="button" class="btn" data-view="${key}">${ic('eye')}<span>ดู</span></button><button type="button" class="btn y" data-pdf="${key}">${ic('dl')}<span>PDF</span></button></div>`
  /* ภาพหน้าแรกของเอกสาร: เฉลยที่ล็อกใช้หน้าแรกของใบงานแทน จึงไม่มีคำตอบในภาพหรือในไฟล์ภาพ */
  const thumbOf = (k, n) => { const c = CHAPTERS[n - 1]; if (k !== 'a') return c.docs[k] ? `${k}/${n}-1.webp` : ''; return c.docs.w ? `w/${n}-1.webp` : '' }
  const thumb = (src, k) => src ? `<span class="th${k === 'a' ? ' lk' : ''}"><img src="${src}" alt="" loading="lazy" width="1240" height="1754">${k === 'a' ? ic('lock') : ''}</span>` : ''
  const docTile = (k, d, small, n) => {
    const [name, cls] = KN[k]
    const lock = k === 'a' ? ic('lock') : ''
    if (!d) return `<div class="doc ${cls} none">${thumb(thumbOf(k, n), k)}<b>${name} ${lock}</b><small>รออัปเดต</small>${small ? '' : `<div class="two"><span class="btn off">${ic('eye')}ดู</span><span class="btn y off">${ic('dl')}PDF</span></div>`}</div>`
    return `<div class="doc ${cls}">${thumb(thumbOf(k, n), k)}<b>${name} ${lock}</b><small>${d.pages} หน้า</small>${two(`${n}:${k}`, k === 'a' && d.lock && !KEYS[n])}</div>`
  }

  /* ---------- หน้าแรก ---------- */
  const card = (c) => `<button type="button" class="cc ${c.status}" style="--c:${c.color}" data-go="#ch-${c.n}">
      ${pic(c.art)}
      <span class="cb"><small>บทที่ ${c.n}</small><b>${c.title}</b><span class="cs">${c.short}</span>
      <span class="cf">${pill(STAT[c.status])}<span class="cgo">เปิดบทนี้ ${ic('next')}</span></span></span></button>`
  $('#chs').innerHTML = CHAPTERS.map(card).join('')

  const book = (k) => {
    const [name, cls] = KN[k]
    const has = CHAPTERS.filter((c) => c.docs[k]), pages = has.reduce((t, c) => t + c.docs[k].pages, 0)
    const first = has[0], src = first ? (k === 'a' ? `w/${first.n}-1.webp` : `${k}/${first.n}-1.webp`) : ''
    return `<div class="bk ${cls}"><div class="bkp${k === 'a' ? ' lk' : ''}">${src ? `<img src="${src}" alt="" loading="lazy" width="1240" height="1754">${k === 'a' ? ic('lock') : ''}` : ic('sheet')}</div><div><h3>${name}ทั้งเล่ม ${k === 'a' ? ic('lock') : ''}</h3><p>${has.length ? `มีแล้ว ${has.length} จาก 6 บท · ${pages} หน้า` : '6 บท · รออัปเดต'}</p>
      ${has.length ? two(`all:${k}`, k === 'a' && has.some((c) => c.docs.a.lock && !KEYS[c.n])) : `<div class="two"><span class="btn off">${ic('eye')}ดูทั้งเล่ม</span><span class="btn y off">${ic('dl')}โหลดทั้งเล่ม</span></div>`}</div></div>`
  }
  const shelf = () => {
    $('#books').innerHTML = ['k', 'w', 'a'].map((k) => book(k)).join('')
    $('#shelf').innerHTML = CHAPTERS.map((c) => `<div class="row" style="--c:${c.color}"><button type="button" class="rh" data-go="#ch-${c.n}-docs"><small>บทที่ ${c.n}</small><b>${c.title}</b></button>
      <div class="rd">${['k', 'w', 'a'].map((k) => docTile(k, c.docs[k], true, c.n)).join('')}</div></div>`).join('')
  }
  shelf()

  /* ---------- สไลด์สอนรวมทุกเรื่อง ----------
     #slides = การ์ดสไลด์, #slides-view = กำลังเปิดสไลด์ ไฟล์เข้ารหัสใน s/ ถอดในเครื่องหลังกรอกรหัสถูกเท่านั้น */
  const deck = $('#deck'), VIEW = '#slides-view'
  const savePdf = async (b, s, buf) => {
    if (b.disabled) return
    const was = s.textContent; b.disabled = true; s.textContent = 'กำลังโหลด'
    try { await classnPdf.save({ filename: `สไลด์_ม6_ประวัติศาสตร์สากล_${DECK.title}.pdf`, data: new Blob([buf || await SLIDES.pdf(DECK.n)], { type: 'application/pdf' }) }); s.textContent = was }
    catch (e) { s.textContent = 'ลองอีกครั้ง'; setTimeout(() => { s.textContent = was }, 3500) }
    b.disabled = false
  }
  const openDeck = async () => { await SLIDES.deck(DECK.n); if (location.hash !== VIEW) history.pushState(null, '', VIEW); SLIDES.open(DECK.n, 'สไลด์สอน ' + DECK.title, '#slides', savePdf) }
  function drawDeck(act) {
    deck.innerHTML = `<section class="sls0">${pic('explore')}<div><small>รวม 13 ตอน · ${DECK.pages} หน้า</small><h3>${DECK.title}</h3><p>${DECK.desc}</p>${act
      ? `<form class="pin"><label>กรอกรหัสเพื่อ${act === 'pdf' ? 'โหลด PDF' : 'เปิดสไลด์'}<input type="password" inputmode="numeric" maxlength="6" autocomplete="off" required></label><button class="btn">${act === 'pdf' ? 'โหลด PDF' : 'เปิดสไลด์'}</button><small role="status"></small></form>`
      : `<div class="two"><button type="button" class="btn" data-deck="view">${ic('play')}<span>เปิดสไลด์</span></button><button type="button" class="btn" data-deck="pdf">${ic('dl')}<span>โหลด PDF</span></button></div>`}</div></section>`
    if (!act) return
    const f = $('.pin', deck), inp = $('input', f), m = $('small', f), go = $('button', f)
    inp.focus({ preventScroll: true })
    f.onsubmit = async (e) => {
      e.preventDefault(); if (go.disabled) return; go.disabled = true; m.textContent = act === 'pdf' ? 'กำลังเตรียมไฟล์ รอสักครู่' : 'กำลังเปิดสไลด์ รอสักครู่'
      try {
        const buf = await SLIDES.unlock(DECK.n, DECK.lock, inp.value, act === 'pdf')
        drawDeck()
        if (act === 'pdf') { const b = $('[data-deck="pdf"]', deck); savePdf(b, $('span', b), buf) } else await openDeck()
      } catch (er) { go.disabled = false; m.textContent = er.name === 'OperationError' ? 'รหัสไม่ถูกต้อง ลองใหม่อีกครั้ง' : 'เปิดไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่'; inp.value = ''; inp.focus() }
    }
  }
  drawDeck()
  deck.addEventListener('click', (e) => {
    const b = e.target.closest('[data-deck]')
    if (!b) return
    if (!SLIDES.ready(DECK.n)) drawDeck(b.dataset.deck)
    else if (b.dataset.deck === 'pdf') savePdf(b, $('span', b))
    else openDeck().catch(() => drawDeck('view'))
  })
  const deckHash = () => {
    if (location.hash === VIEW && SLIDES.ready(DECK.n)) return void openDeck()
    SLIDES.close()
    if (location.hash === '#slides' || location.hash === VIEW) setTimeout(() => { if (!pop.open) scrollTo({ top: $('#slides').offsetTop - 60 }) }, 30)
  }
  addEventListener('popstate', deckHash)
  addEventListener('hashchange', deckHash)
  if (/^#slides/.test(location.hash)) setTimeout(deckHash, 60)

  /* ---------- หน้าต่างเด้ง ---------- */
  const pop = $('#pop'), body = $('#popb')
  const mediaCard = (id, topic) => {
    const m = MEDIA[id]
    const used = topic ? '' : CHAPTER_OF_MEDIA(id)
    return `<div class="mc"><div class="mp">${pic(m.art)}<i>${m.kind}</i></div><div class="mt"><h4>${m.title}</h4><p>${m.desc}</p>${used}
      <a class="btn y" href="${esc(m.href)}">${ic('play')}${m.go}</a>
      ${m.parts ? `<details class="parts"><summary>เลือกตอน</summary><div class="chips">${m.parts.map(([n, t, h]) => `<a href="${esc(h)}">${n ? `<b>${n}</b>` : ''}${t}</a>`).join('')}</div></details>` : ''}</div></div>`
  }
  let current = null
  function CHAPTER_OF_MEDIA(id) {
    const ts = current ? current.topics.filter((t) => (t.media || []).includes(id)).map((t) => t.id) : []
    return ts.length ? `<small class="use">ใช้กับเรื่อง ${ts.join(', ')}</small>` : `<small class="use">ใช้ได้ทั้งบท</small>`
  }

  const tabs = (c, on) => `<div class="tabs" role="tablist">${[['', 'เรื่องในบท', c.topics.length + ' เรื่อง'], ['media', 'สื่อการเรียน', c.media.length ? c.media.length + ' ชิ้น' : 'รออัปเดต'], ['docs', 'ใบความรู้ ใบงาน', 'แยกบท']]
    .map(([k, t, s]) => `<button type="button" role="tab" aria-selected="${on === k}" data-tab="#ch-${c.n}${k ? '-' + k : ''}">${t}<small>${s}</small></button>`).join('')}</div>`

  /* หัวหน้าต่าง: พื้นสีอ่อนของบท ภาพบทใหญ่เต็มกว้าง (หน้าเรื่องย่อยใช้หัวแบบเล็ก) */
  const head = (c, sub) => `<div class="ph${sub ? ' sm' : ''}"><div class="phx"><div class="phk"><span>บทที่ ${c.n}</span>${sub ? `<span class="phs">${sub}</span>` : pill(STAT[c.status])}</div><h2 id="popt">${c.title}</h2></div>
    <button type="button" class="px" data-close aria-label="ปิดหน้าต่าง">${ic('x')}</button>${sub ? '' : `<div class="phb">${pic(c.art)}</div>`}</div>`
  const tpic = (t) => `t/${t.id.replace('.', '-')}.webp`

  function viewTopics(c) {
    let g = ''
    const rows = c.topics.map((t) => {
      const gh = t.group && t.group !== g ? `<li class="grp">${(g = t.group)}</li>` : ''
      return `${gh}<li><button type="button" class="tp ${t.status}" data-go="#ch-${c.n}-${t.id.split('.')[1]}"><span class="tpi"><img src="${tpic(t)}" alt="" loading="lazy" decoding="async"></span><span class="tt"><span class="no">${t.id}</span><b>${t.title}</b><small>${t.era ? t.era + ' · ' : ''}${TSTAT[t.status][0]}</small></span>${ic('next')}</button></li>`
    }).join('')
    const m0 = c.media.length && MEDIA[c.media[0]], d0 = c.docs.k && `k/${c.n}-1.webp`
    const more = `<h4 class="sh">ในบทที่ ${c.n} ยังมี</h4><div class="more">
      <button type="button" class="mo" data-tab="#ch-${c.n}-media"><span class="mop">${m0 ? pic(m0.art) : ic('play')}</span><b>สื่อการเรียน</b><small>${c.media.length ? c.media.length + ' ชิ้น' : 'รออัปเดต'}</small></button>
      <button type="button" class="mo" data-tab="#ch-${c.n}-docs"><span class="mop doc">${d0 ? `<img src="${d0}" alt="" loading="lazy">` : ic('sheet')}</span><b>ใบความรู้ ใบงาน</b><small>ของบทที่ ${c.n}</small></button></div>`
    return `${head(c)}${tabs(c, '')}<div class="pc"><p class="lead">${c.short}</p><ul class="tps">${rows}</ul>
      ${c.status === 'soon' ? '<p class="soonbox">บทนี้กำลังจัดทำ เนื้อหา สื่อ และใบงานจะขึ้นที่นี่เมื่ออัปเดต</p>' : more}</div>`
  }
  function viewMedia(c) {
    return `${head(c)}${tabs(c, 'media')}<div class="pc">${c.media.length ? `<div class="mcs">${c.media.map((id) => mediaCard(id)).join('')}</div>` : '<p class="soonbox">สื่อของบทนี้รออัปเดต</p>'}</div>`
  }
  function viewDocs(c) {
    return `${head(c)}${tabs(c, 'docs')}<div class="pc"><p class="lead">เอกสารของบทที่ ${c.n} เท่านั้น ไม่ปนกับบทอื่น</p><div class="docs">${['k', 'w', 'a'].map((k) => docTile(k, c.docs[k], false, c.n)).join('')}</div>
      ${DECK.ch.includes(c.n) ? `<button type="button" class="btn y wide" data-slides>${ic('play')}สไลด์สอนรวมทุกเรื่อง ${DECK.pages} หน้า</button>` : ''}
      <p class="hint">เฉลยจะล็อกไว้ ครูเป็นคนเปิดให้ดู</p></div>`
  }
  function viewTopic(c, i) {
    const t = c.topics[i], prev = c.topics[i - 1], next = c.topics[i + 1]
    const nav = (x, dir) => x ? `<button type="button" class="btn sm" data-go="#ch-${c.n}-${x.id.split('.')[1]}">${dir < 0 ? ic('back') : ''}${x.id} ${x.title}${dir > 0 ? ic('next') : ''}</button>` : '<span></span>'
    const media = (t.media || [])
    return `${head(c, 'เรื่อง ' + t.id)}<div class="pc topic">
      <button type="button" class="bkl" data-up="#ch-${c.n}">${ic('back')}ทุกเรื่องในบทที่ ${c.n}</button>
      <div class="tpb"><img src="${tpic(t)}" alt="ภาพประกอบเรื่อง ${t.title}" decoding="async"></div>
      <h3><span class="no">${t.id}</span>${t.title}</h3>
      <div class="meta">${t.era ? `<span class="era">${ic('clock')}${t.era}</span>` : ''}${pill(TSTAT[t.status])}</div>
      <p class="sum">${t.sum}</p>
      <h4 class="sh">สื่อของเรื่องนี้</h4>
      ${media.length ? `<div class="mcs">${media.map((id) => mediaCard(id, true)).join('')}</div>` : '<p class="soonbox">สื่อของเรื่องนี้รออัปเดต</p>'}
      ${t.pts ? `<div class="box"><h4>ประเด็นสำคัญ</h4><ul>${t.pts.map((p) => `<li>${p}</li>`).join('')}</ul></div>` : ''}
      ${t.q ? `<div class="box q"><h4>ชวนคิด</h4><p>${t.q}</p></div>` : ''}
      <button type="button" class="btn wide" data-tab="#ch-${c.n}-docs">${ic('sheet')}ใบความรู้ ใบงาน ของบทที่ ${c.n}</button>
      <div class="pn">${nav(prev, -1)}${nav(next, 1)}</div></div>`
  }

  function parse(h) {
    const m = /^#ch-([1-6])(?:-(media|docs|\d+))?$/.exec(h || '')
    if (!m) return null
    const c = CHAPTERS[+m[1] - 1]
    if (!m[2]) return { c, v: 'topics' }
    if (m[2] === 'media' || m[2] === 'docs') return { c, v: m[2] }
    const i = c.topics.findIndex((t) => t.id === `${c.n}.${m[2]}`)
    return i < 0 ? { c, v: 'topics' } : { c, v: 'topic', i }
  }
  /* สีอ่อนของบท: ผสมสีบท 18% กับสีกระดาษ ใช้เป็นพื้นหัวหน้าต่างและแถบสถานะของ iPhone */
  const tint = (hex) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.18 + parseInt('fffaf0'.slice(i - 1, i + 1), 16) * 0.82).toString(16).padStart(2, '0')).join('')
  const themeMeta = document.querySelector('meta[name="theme-color"]'), themeBase = themeMeta && themeMeta.content
  const theme = (c) => { if (themeMeta) themeMeta.content = c || themeBase }
  function render() {
    const r = parse(location.hash)
    if (!r) {
      if (pop.open) pop.close()
      document.body.classList.remove('lock'); theme()
      current = null
      return
    }
    current = r.c
    body.innerHTML = r.v === 'topic' ? viewTopic(r.c, r.i) : r.v === 'media' ? viewMedia(r.c) : r.v === 'docs' ? viewDocs(r.c) : viewTopics(r.c)
    pop.style.setProperty('--c', r.c.color); pop.style.setProperty('--tint', tint(r.c.color)); theme(tint(r.c.color))
    if (!pop.open) pop.showModal()
    document.body.classList.add('lock')
    body.scrollTop = 0
    body.focus({ preventScroll: true })
  }
  const depth = () => (history.state && history.state.d) || 0
  function go(h, replace) {
    const d = depth()
    try {
      if (replace) history.replaceState({ d }, '', h)
      else history.pushState({ d: d + 1 }, '', h)
    } catch (e) { location.hash = h; return }
    render()
  }
  function close() {
    const d = depth()
    if (d > 0) { history.go(-d); return }
    try { history.replaceState(null, '', location.pathname + location.search) } catch (e) { location.hash = '' }
    render()
  }
  function up(h) {
    const d = depth()
    if (d >= 2) history.back()
    else go(h, true)
  }

  document.addEventListener('click', (e) => { if (e.target.closest('[data-slides]')) location.hash = '#slides' })
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-go],[data-tab],[data-up],[data-close]')
    if (!a) return
    e.preventDefault()
    if (a.hasAttribute('data-close')) close()
    else if (a.dataset.up) up(a.dataset.up)
    else if (a.dataset.tab) go(a.dataset.tab, true)
    else {
      // a topic opened from the list is one step back to the list; moving between topics or tabs is not
      const cur = parse(location.hash), to = parse(a.dataset.go)
      go(a.dataset.go, !!(pop.open && cur && !(to && to.v === 'topic' && cur.v !== 'topic')))
    }
  })
  pop.addEventListener('cancel', (e) => { e.preventDefault(); close() })
  pop.addEventListener('click', (e) => { if (e.target === pop) close() })
  addEventListener('popstate', render)
  addEventListener('hashchange', render)

  /* ---------- แถบล่างบนมือถือ ---------- */
  const bar = $('#gbar')
  const marks = [['#top', 'หน้าหลัก', 'home'], ['#chapters', 'บทเรียน', 'book'], ['#slides', 'สไลด์', 'play'], ['#docs', 'คลังใบงาน', 'sheet']]
  bar.innerHTML = marks.map(([h, t, i]) => `<a href="${h}">${ic(i)}${t}</a>`).join('')
  const on = () => {
    const y = scrollY + innerHeight * 0.4
    let k = 0
    marks.forEach(([h], i) => { const el = h === '#top' ? null : $(h); if (el && el.offsetTop <= y) k = i })
    bar.querySelectorAll('a').forEach((a, i) => a.classList.toggle('on', i === k))
  }
  addEventListener('scroll', on, { passive: true })
  bar.addEventListener('click', (e) => {
    const a = e.target.closest('a')
    if (!a) return
    e.preventDefault()
    const el = a.getAttribute('href') === '#top' ? null : $(a.getAttribute('href'))
    scrollTo({ top: el ? el.offsetTop - 70 : 0, behavior: 'smooth' })
  })
  on()

  if (/^#(chapters|docs)$/.test(location.hash)) { const el = $(location.hash); if (el) setTimeout(() => scrollTo({ top: el.offsetTop - 70 }), 50) }
  render()
})()
