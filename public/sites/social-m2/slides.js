// สไลด์สอน: ไฟล์ s/<บท>.bin (สไลด์) และ s/<บท>p.bin (PDF) เข้ารหัสไว้ทั้งก้อน (AES-GCM) ถอดในเครื่องหลังกรอกรหัสถูกเท่านั้น
window.SLIDES = (() => {
  const bins = {}, decks = {}, keys = {}, bytes = t => Uint8Array.from(atob(t), x => x.charCodeAt(0));
  const X = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const get = n => bins[n] ||= fetch(`s/${n}.bin`).then(r => { if (!r.ok) throw new Error("load"); return r.arrayBuffer(); }).catch(e => { delete bins[n]; throw e; });
  const plain = async (f, key) => { const bin = await get(f); return crypto.subtle.decrypt({ name: "AES-GCM", iv: bin.slice(0, 12) }, key, bin.slice(12)); };
  // pdf = true: ตรวจรหัสกับไฟล์ PDF แล้วคืนไฟล์นั้น ไม่ต้องโหลดตัวสไลด์
  async function unlock(n, salt, pin, pdf) {
    const S = crypto.subtle;
    const raw = await S.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
    const key = await S.deriveKey({ name: "PBKDF2", salt: bytes(salt), iterations: 600000, hash: "SHA-256" }, raw, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    const buf = await plain(pdf ? n + "p" : n, key); keys[n] = key;
    return pdf ? buf : build(n, buf);
  }
  const deck = async n => decks[n] || build(n, await plain(n, keys[n]));
  const pdf = n => plain(n + "p", keys[n]);
  function build(n, buf) {
    const len = new DataView(buf).getUint32(0, true), d = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))), url = {};
    for (const [id, [at, size]] of Object.entries(d.img)) url[id] = URL.createObjectURL(new Blob([new Uint8Array(buf, 4 + len + at, size)], { type: "image/webp" }));
    const fix = s => s.replace(/\/_blob\/(\w+)/g, (_, id) => url[id]);
    return decks[n] = { css: fix(d.css), sec: d.sec, list: d.list.map(fix) };
  }
  const FACE = [400, 500, 600, 700].flatMap(w => [["thai", "U+0E01-0E5B,U+200C-200D,U+25CC"], ["latin", "U+0-FF,U+2000-206F,U+2190-21FF"]].map(([s, r]) => `@font-face{font-family:MaliS;font-weight:${w};font-display:swap;src:url(fonts/mali-${s}-${w}.woff2);unicode-range:${r}}`)).join("");
  let at = {}, off = null;
  function open(n, title, back, save) {
    close();
    if (!document.getElementById("slf")) document.head.insertAdjacentHTML("beforeend", `<style id="slf">${FACE}</style>`);
    const d = decks[n], N = d.list.length, box = document.createElement("div"); box.className = "sl"; box.setAttribute("role", "region"); box.setAttribute("aria-label", title);
    box.innerHTML = `<div class="slt"><a class="slb" href="${back}">✕ ออก</a><select aria-label="ไปที่ตอน">${d.sec.map(([t, i]) => `<option value="${i}">${t}</option>`).join("")}</select><button type="button" class="slb" data-s="full" hidden>${X('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>')}<span>เต็มจอ</span></button><button type="button" class="slb" data-s="pdf" aria-label="โหลด PDF">${X('<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>')}<b>PDF</b></button></div><div class="slv"><div class="sls"></div></div><div class="sln"><button type="button" class="slb" data-s="prev">‹ ก่อนหน้า</button><b role="status"></b><button type="button" class="slb y" data-s="next">ถัดไป ›</button></div>`;
    document.body.append(box); document.body.classList.add("insl");
    const v = box.querySelector(".slv"), st = box.querySelector(".sls"), sel = box.querySelector("select"), no = box.querySelector(".sln b"), root = st.attachShadow({ mode: "open" });
    root.innerHTML = `<style>:host{display:block;color:#3A4A63;line-height:normal;font-family:MaliS,sans-serif;text-align:left}section{position:relative;width:1920px;height:1080px;overflow:hidden}.cover.fragment{cursor:pointer}.cover.fragment.visible{pointer-events:none}${d.css}</style><div></div>`;
    const pg = root.lastChild;
    const fit = () => { const k = Math.min(v.clientWidth / 1920, v.clientHeight / 1080); st.style.transform = `translate(-50%,-50%) scale(${k})`; };
    const shut = () => [...pg.querySelectorAll(".fragment:not(.visible)")];
    const show = (i, done) => {
      at[n] = i = Math.max(0, Math.min(N - 1, i)); pg.innerHTML = d.list[i]; if (done) shut().forEach(f => f.classList.add("visible"));
      pg.querySelectorAll("a").forEach(a => { a.target = "_blank"; a.rel = "noopener"; });
      no.textContent = `${i + 1} / ${N}`; sel.value = d.sec.filter(s => s[1] <= i).pop()[1];
      box.querySelector('[data-s="prev"]').disabled = !i;
      box.querySelector('[data-s="next"]').disabled = i === N - 1 && !shut().length;
    };
    const next = () => { const f = shut()[0]; if (f) { f.classList.add("visible"); if (at[n] === N - 1 && !shut().length) show(at[n], true); } else if (at[n] < N - 1) show(at[n] + 1); }, prev = () => at[n] && show(at[n] - 1, true);
    let x0 = null, moved = false;
    v.onpointerdown = e => { x0 = e.clientX; moved = false; };
    v.onpointerup = e => { if (x0 === null) return; const dx = e.clientX - x0; x0 = null; if (Math.abs(dx) > 45) { moved = true; dx < 0 ? show(at[n] + 1) : prev(); } };
    v.onpointercancel = () => x0 = null;
    pg.onclick = e => { if (moved) return; if (e.target.closest("a")) return e.stopPropagation(); const f = e.target.closest(".cover.fragment"); if (f) { f.classList.add("visible"); e.stopPropagation(); } };
    v.onclick = () => { if (!moved) next(); moved = false; };
    sel.onchange = () => { show(+sel.value); sel.blur(); };
    const full = box.querySelector('[data-s="full"]'); full.hidden = !document.fullscreenEnabled;
    box.addEventListener("click", e => { const b = e.target.closest("[data-s]"); if (!b) return; b.dataset.s === "next" ? next() : b.dataset.s === "prev" ? prev() : b.dataset.s === "pdf" ? save(b, b.querySelector("b")) : document.fullscreenElement ? document.exitFullscreen() : box.requestFullscreen().catch(() => full.hidden = true); });
    const key = e => { if (e.target.closest?.("select") || e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key, b = e.target.closest?.("button,a"); if (["ArrowRight", "PageDown"].includes(k) || k === " " && !b) next(); else if (["ArrowLeft", "PageUp"].includes(k)) prev(); else if (k === "Home") show(0); else if (k === "End") show(N - 1); else return; e.preventDefault(); };
    const ro = new ResizeObserver(fit); ro.observe(v); addEventListener("keydown", key);
    off = () => { ro.disconnect(); removeEventListener("keydown", key); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); box.remove(); document.body.classList.remove("insl"); };
    fit(); show(at[n] || 0);
  }
  function close() { off?.(); off = null; }
  return { unlock, deck, pdf, open, close, ready: n => !!keys[n] };
})();
