/* โครงหน้า: บทเรียน เส้นเวลา โหมดหน้าชั้นเรียน */
'use strict';
let CH = 0;
const OFF = SERIES.me.off; // เลขบทที่แสดง = เลขบทในเรื่องนี้ + OFF
let tt = 0; X.toast = t => { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(tt); tt = setTimeout(() => e.hidden = true, 2600); };
X.toTop = () => { const p = $('#panel'); p.scrollTop = 0; };
/* เติมภาพวาด แถบหัวข้อย่อย และปุ่มถูก/ผิด */
const dress = (L, n) => {
  if (!n) return; for (const s of L.querySelectorAll('.spot')) s.innerHTML = HM.spot(s.dataset.sp);
  const hs = [...L.querySelectorAll('.sec h3, .pickh, .words h3, .endb h3, .tfs h3')]; if (hs.length < 4) return;
  const nav = el('nav', 'jump'); nav.setAttribute('aria-label', 'หัวข้อในบทนี้'); hs.forEach((h, i) => { h.id = `h${n}-${i}`; const b = el('button', '', h.textContent); b.type = 'button'; b.dataset.jump = h.id; nav.append(b); });
  const d = el('details', 'jumpd'); d.append(el('summary', '', `หัวข้อในบทนี้ (${hs.length})`), nav); const at = L.querySelector('.sum') || L.querySelector('#labp'); at.after(d);
};
X.setScene = (id, a) => { X.go(id, a); for (const b of $('#tabs').children) b.setAttribute('aria-pressed', b.dataset.s === id); const cur = $('#tabs [aria-pressed=true]'); cur && cur.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
X.open = (n, scene, arg) => {
  if (n < 1 || n > 9) return SERIES.go(0);
  const c = X.ch[n], same = CH === n && $('#lesson').childElementCount; CH = n; document.body.dataset.ch = n;
  if (!same) {
    $('main').prepend($('#stage')); document.body.style.setProperty('--uc', HM.COL[n] || '#1f4f86');
    const L = $('#lesson'); if (!n) { L.innerHTML = HM.html(); HM.ready(); } else L.innerHTML = `<header class="lh"><div class="lha">${HM.art(n)}<i>${n + OFF}</i></div><h2>${X.nb(c.t)}</h2>${c.q ? `<p class="gq">${X.nb(c.q)}</p>` : ''}</header>${X.nb(c.body)}<section class="refs"><h3>แหล่งอ้างอิง</h3><ol>${c.refs.map(([t, u]) => `<li>${u ? `<a href="${u}" target="_blank" rel="noopener">${t}</a>` : t}</li>`).join('')}</ol></section><nav class="pn"><button type="button" class="b" data-g="${n + OFF - 1}">บทที่ ${n + OFF - 1}</button>${n < 9 ? `<button type="button" class="b pri" data-ch="${n + 1}">ไปบทที่ ${n + 1 + OFF}: ${X.ch[n + 1].t}</button>` : '<button type="button" class="b" data-ch="0">กลับสารบัญ</button>'}</nav>`;
    $('#tabs').innerHTML = c.scenes.length > 1 ? c.scenes.map(s => `<button type="button" data-s="${s}">${X.scenes[s].def.title}</button>`).join('') : ''; $('#tabs').hidden = c.scenes.length < 2; for (const b of document.querySelectorAll('#nums button')) b.setAttribute('aria-current', +b.dataset.g === n + OFF ? 'page' : 'false'); $('#ctitle').textContent = n ? `บทที่ ${n + OFF} ${c.t}` : 'การปฏิรูปศาสนา'; $('#prev').disabled = false; $('#next').disabled = n === 9; dress(L, n); X.toTop(); if (n === 9) QZ.render();
    try { history.replaceState(null, '', '#bot-' + (n + OFF)); } catch (e) { }
  }
  X.setScene(scene || c.scenes[0], arg);
};

/* ---------- เส้นเวลา: สถานีเรียงเท่ากัน เข็มเลื่อนตามปีจริงระหว่างสถานี ---------- */
(() => {
  const T = $('#tl'), E = D.timeline, n = E.length; T.innerHTML = `<div class="tin" style="--n:${n}"><div id="tnow" hidden><span></span></div>${E.map((e, i) => `<button type="button" class="ev" data-ev="${i}"><b>${e.y}</b><span>${X.nb(e.t)}</span></button>`).join('')}</div>`;
  T.onclick = ev => { const b = ev.target.closest('[data-ev]'); if (!b) return; const e = E[+b.dataset.ev]; X.open(e.c, e.s, e.a); X.tlDate(e.y, 'ค.ศ. ' + e.y); };
  let lk = -2; X.tlDate = (y, l) => { const m = $('#tnow'); let k = -1; if (y == null) m.hidden = true; else { E.forEach((e, i) => { if (y >= e.y) k = i; }); const a = E[k], b = E[k + 1], f = k < 0 ? 0 : b ? (y - a.y) / (b.y - a.y || 1) : 0; m.hidden = false; m.style.left = ((Math.max(0, k) + clamp(f, 0, .96) + .5) / n * 100) + '%'; m.firstChild.textContent = l || Math.round(y); } if (k !== lk) { lk = k; T.querySelectorAll('.ev').forEach((b, i) => b.classList.toggle('on', i === k)); const o = T.querySelector('.on'); if (o && T.scrollWidth > T.clientWidth) T.scrollTo({ left: o.offsetLeft - T.clientWidth / 2 + 60, behavior: X.calm ? 'auto' : 'smooth' }); } };
})();

/* ---------- เหตุการณ์ของหน้า ---------- */
$('#nums').innerHTML = SERIES.nums();
/* มือถือ: ซ่อนภาพชั่วคราวเพื่ออ่านเต็มจอ กดปุ่มดูภาพในบทเรียนแล้วภาพกลับมาเอง */
const readFull = on => { document.body.classList.toggle('read', on); $('#rd').textContent = on ? 'กลับไปดูภาพ 3 มิติ' : 'อ่านเต็มจอ'; $('#rd').setAttribute('aria-pressed', on); };
$('#rd').onclick = () => readFull(!document.body.classList.contains('read'));
document.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset; if (d.go || d.ev) readFull(false); if (d.photo) X.photo(d.photo); else if (d.g) SERIES.go(+d.g, d.sc); else if (d.ch != null && b.id !== 'x') X.open(+d.ch); else if (d.jump) { const h = document.getElementById(d.jump); b.closest('details').open = false; h.scrollIntoView({ block: 'start', behavior: X.calm ? 'auto' : 'smooth' }); } else if (d.tf) { const q = b.closest('.tf'), ok = d.tf === q.dataset.a; for (const x of q.querySelectorAll('[data-tf]')) { x.disabled = true; x.classList.toggle('ok', x.dataset.tf === q.dataset.a); } if (!ok) b.classList.add('no'); const w = q.querySelector('.tfw'); w.hidden = false; w.innerHTML = `<b>${ok ? 'ตอบถูกแล้ว' : 'ยังไม่ใช่'} ข้อความนี้${q.dataset.a === '1' ? 'ถูก' : 'ผิด'}</b> ${w.innerHTML}`; } else if (d.open) { const [n, s, a] = d.open.split(':'); X.open(+n, s, a); } else if (d.s) X.setScene(d.s); else if (d.go) { const [s, a] = d.go.split(':'); X.setScene(s, a); if (innerWidth < 900) window.scrollTo(0, 0); } });
$('#panel').addEventListener('click', e => QZ.click(e)); $('#panel').addEventListener('input', e => QZ.input(e)); $('#panel').addEventListener('change', e => QZ.input(e));
$('#prev').onclick = () => SERIES.go(CH + OFF - 1); $('#next').onclick = () => X.open(CH + 1); $('#homeb').onclick = () => SERIES.go(0);
$('#hint').onclick = () => $('#hint').classList.toggle('all');
$('#zin').onclick = () => X.zoom(.8); $('#zout').onclick = () => X.zoom(1.25);
$('#hide').onclick = () => { const h = document.body.classList.toggle('nopanel'); $('#hide').textContent = h ? 'แสดงเนื้อหา' : 'ซ่อนเนื้อหา'; $('#hide').setAttribute('aria-pressed', h); };
const pres = on => { document.body.classList.toggle('present', on); $('#full').textContent = on ? 'ออกจากหน้าชั้นเรียน' : 'หน้าชั้นเรียน'; $('#full').setAttribute('aria-pressed', on); };
$('#full').onclick = async () => { const on = !document.body.classList.contains('present'); pres(on); try { if (on) await document.documentElement.requestFullscreen(); else if (document.fullscreenElement) await document.exitFullscreen(); } catch (e) { if (on) X.toast('เบราว์เซอร์นี้ไม่ให้เต็มจอ จึงขยายภายในหน้าแทน'); } };
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) pres(false); });
document.addEventListener('keydown', e => { if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; if (e.key === 'PageDown' && CH < 9) X.open(CH + 1); if (e.key === 'PageUp') SERIES.go(CH + OFF - 1); if (e.key === '+' || e.key === '=') X.zoom(.85); if (e.key === '-') X.zoom(1.18); });
addEventListener('hashchange', () => { const [n, s] = SERIES.read(); if (n !== CH) X.open(n, X.scenes[s] ? s : undefined); });

/* มือถือแนวตั้ง: การ์ดคำอธิบายอยู่ใต้ภาพ จะได้ไม่บังฉาก */
const cardSpot = () => { const m = matchMedia('(max-width:899px) and (orientation:portrait)').matches, c = $('#card'), p = m ? $('#stage') : $('#view'); if (c.parentElement !== p) p.append(c); };
addEventListener('resize', cardSpot); cardSpot();

/* ภาพหนังสือจริงเต็มจอ: แตะภาพเพื่อขยาย ลากเพื่อเลื่อนดู */
X.photo = id => { const b = BOOKS.find(q => q.id === id), w = el('div', 'pho'); w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true'); w.setAttribute('aria-label', b.n); w.innerHTML = `<div class="phb"><p><b>${b.n}</b><span>${b.m}</span></p><button type="button" class="b" id="phx">ปิดภาพ</button></div><div class="phv"><img src="img/books/${b.id}.webp" width="${b.w}" height="${b.h}" alt="${b.alt}"></div>`; const last = document.activeElement, shut = () => { w.remove(); document.removeEventListener('keydown', key, true); last && last.focus && last.focus(); }, key = e => { e.stopPropagation(); if (e.key === 'Escape') shut(); }; document.addEventListener('keydown', key, true); w.onclick = e => { e.stopPropagation(); if (e.target.tagName === 'IMG') { const v = w.querySelector('.phv'), r = e.target.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; w.classList.toggle('big'); v.scrollTo(x * v.scrollWidth - v.clientWidth / 2, y * v.scrollHeight - v.clientHeight / 2); } else if (e.target.closest('#phx') || !e.target.closest('.phb')) shut(); }; document.body.append(w); w.querySelector('#phx').focus(); };

/* ---------- เริ่มทำงาน ---------- */
(async () => {
  const p = $('#lp'); try { p.textContent = 'กำลังกางแผนที่โลก'; await G.init(); p.textContent = 'กำลังเตรียมเมืองและผู้คน'; await (document.fonts ? Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 2500))]) : 0); const [n, s0] = SERIES.read(); const boot = d => { if (d && d.ans) QZ.loadState(d); X.open(n, X.scenes[s0] ? s0 : undefined); $('#load').hidden = true; X.ready = true; if (!X.manual) requestAnimationFrame(X.loop); }; window.claude?.hot?.ready ? window.claude.hot.ready(boot) : boot(); if (window.claude?.hot?.ready) setTimeout(() => { if (!X.ready) boot(); }, 3000); } catch (e) { p.textContent = 'เปิดภาพ 3 มิติไม่สำเร็จ ลองอัปเดตเบราว์เซอร์หรือเปิดด้วย Chrome'; console.error(e); }
})();
