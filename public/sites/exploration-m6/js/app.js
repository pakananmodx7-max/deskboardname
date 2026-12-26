/* โครงหน้า: บทเรียน เส้นเวลา โหมดหน้าชั้นเรียน */
'use strict';
let CH = 0;
X.def('home', { title: 'ห้าเส้นทางสำรวจ', help: 'ลากเพื่อหมุนลูกโลก แตะชื่อเรือเพื่อเปิดเรื่องของนักสำรวจคนนั้น', build(S) { G.stage(S); S.q = []; for (const k in D.voyages) { const v = D.voyages[k], L = G.line(v.path, { c: v.color, r: .045, rest: .28, prog: .3 }); S.group.add(L); const o = M.mini('nao', v.flag, v.em); o.traverse(q => q.castShadow = q.receiveShadow = false); const w = grp(o); S.group.add(w); S.label(v.short, w, { cls: 'shipn', color: v.color, fn: () => X.open(4, 'voyage', k), off: [0, -26] }); S.q.push({ v, L, o, w, km: v.path.len * (.12 + S.q.length * .17) }); } S.enter = () => { S.show(); G.look(14, -22, X.w < 700 ? 25 : 26, { snap: 1 }); rig.auto = .045; }; S.exit = () => { S.hide(); rig.auto = 0; }; S.update = (dt, t) => { for (const q of S.q) { q.km = (q.km + dt * 420) % q.v.path.len; G.pose(q.w, q.v.path, q.km, .035); q.o.scale.setScalar(.085); q.o.position.y = .02; q.o.rotation.x = Math.sin(t * 1.4 + q.km) * .05; q.L.u.prog.value = q.km / q.v.path.len; } G.light(); }; } });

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
  const c = X.ch[n], same = CH === n && $('#lesson').childElementCount; CH = n; document.body.dataset.ch = n;
  if (!same) {
    $('main').prepend($('#stage')); document.body.style.setProperty('--uc', HM.COL[n] || '#1f4f86');
    const L = $('#lesson'); if (!n) { L.innerHTML = HM.html(); HM.ready(); } else L.innerHTML = `<header class="lh"><div class="lha">${HM.art(n)}<i>${n}</i></div><h2>${c.t}</h2>${c.q ? `<p class="gq">${c.q}</p>` : ''}</header>${c.body}<section class="refs"><h3>แหล่งอ้างอิง</h3><ol>${c.refs.map(([t, u]) => `<li>${u ? `<a href="${u}" target="_blank" rel="noopener">${t}</a>` : t}</li>`).join('')}</ol></section><nav class="pn">${n > 1 ? `<button type="button" class="b" data-ch="${n - 1}">บทที่ ${n - 1}</button>` : ''}${n < 9 ? `<button type="button" class="b pri" data-ch="${n + 1}">ไปบทที่ ${n + 1}: ${X.ch[n + 1].t}</button>` : '<button type="button" class="b" data-ch="0">กลับสารบัญ</button>'}</nav>`;
    $('#tabs').innerHTML = c.scenes.length > 1 ? c.scenes.map(s => `<button type="button" data-s="${s}">${X.scenes[s].def.title}</button>`).join('') : ''; $('#tabs').hidden = c.scenes.length < 2; for (const b of document.querySelectorAll('#nums button')) b.setAttribute('aria-current', +b.dataset.ch === n ? 'page' : 'false'); $('#ctitle').textContent = n ? `บทที่ ${n} ${c.t}` : 'ยุคแห่งการสำรวจทางทะเล'; $('#prev').disabled = n === 0; $('#next').disabled = n === 9; dress(L, n); if (n === 4) X.syncWho(X.scenes.voyage.main || 'dias'); X.toTop(); if (n === 9) QZ.render(); if (n === 8 && LB.s.step === 5) { if (LB.s.ev) LB.s.ev = LB.s.ev; }
    try { history.replaceState(null, '', n ? '#bot-' + n : '#home'); } catch (e) { }
  }
  X.setScene(scene || c.scenes[0], arg); if (n === 8) LB.render();
};
X.syncWho = id => { const w = $('#who'); if (!w) return; w.innerHTML = Object.values(D.voyages).map(v => `<button type="button" class="wb" data-who="${v.id}" aria-pressed="${v.id === id}" style="--c:${v.flag}"><b>${v.short}</b><span>${v.years}</span></button>`).join(''); const v = D.voyages[id]; $('#whob').innerHTML = X.ch[4].who[id] + `<dl class="vf"><div><dt>ผู้สนับสนุน</dt><dd>${v.nation}</dd></div><div><dt>กองเรือ</dt><dd>${v.ships}</dd></div><div><dt>ระยะทาง</dt><dd>ราว ${D.num(Math.round(v.path.len / 100) * 100)} กม.</dd></div><div><dt>เวลา</dt><dd>${D.num(v.days)} วัน</dd></div></dl><h4>จุดแวะสำคัญ</h4><ol class="stops">${v.stops.map(p => `<li class="${p.k ? 'k' : ''}"><button type="button" data-stop="${id}:${p.i}"><span>${p.exact ? D.date(p.day) : 'ระหว่างทาง'}</span>${p.n}</button></li>`).join('')}</ol>`; };

/* ---------- เส้นเวลา: สถานีเรียงเท่ากัน เข็มเลื่อนตามปีจริงระหว่างสถานี ---------- */
(() => {
  const T = $('#tl'), E = D.timeline, n = E.length; T.innerHTML = `<div class="tin" style="--n:${n}"><div id="tnow" hidden><span></span></div>${E.map((e, i) => `<button type="button" class="ev" data-ev="${i}"><b>${e.y}</b><span>${e.t}</span></button>`).join('')}</div>`;
  T.onclick = ev => { const b = ev.target.closest('[data-ev]'); if (!b) return; const e = E[+b.dataset.ev]; X.open(e.c, e.s, e.a); if (e.s !== 'voyage') X.tlDate(e.y, 'ค.ศ. ' + e.y); };
  let lk = -2; X.tlDate = (y, l) => { const m = $('#tnow'); let k = -1; if (y == null) m.hidden = true; else { E.forEach((e, i) => { if (y >= e.y) k = i; }); const a = E[k], b = E[k + 1], f = k < 0 ? 0 : b ? (y - a.y) / (b.y - a.y || 1) : 0; m.hidden = false; m.style.left = ((Math.max(0, k) + clamp(f, 0, .96) + .5) / n * 100) + '%'; m.firstChild.textContent = l || Math.round(y); } if (k !== lk) { lk = k; T.querySelectorAll('.ev').forEach((b, i) => b.classList.toggle('on', i === k)); const o = T.querySelector('.on'); if (o && T.scrollWidth > T.clientWidth) T.scrollTo({ left: o.offsetLeft - T.clientWidth / 2 + 60, behavior: X.calm ? 'auto' : 'smooth' }); } };
})();

/* ---------- เหตุการณ์ของหน้า ---------- */
$('#nums').innerHTML = X.ch.slice(1).map(c => `<button type="button" data-ch="${c.n}" title="${c.t}" aria-label="บทที่ ${c.n} ${c.t}">${c.n}</button>`).join('');
/* มือถือ: ซ่อนภาพชั่วคราวเพื่ออ่านเต็มจอ กดปุ่มดูภาพในบทเรียนแล้วภาพกลับมาเอง */
const readFull = on => { document.body.classList.toggle('read', on); $('#rd').textContent = on ? 'กลับไปดูภาพ 3 มิติ' : 'อ่านเต็มจอ'; $('#rd').setAttribute('aria-pressed', on); };
$('#rd').onclick = () => readFull(!document.body.classList.contains('read'));
document.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset; if (d.go || d.stop || d.ev) readFull(false); if (d.ch != null && b.id !== 'x') X.open(+d.ch); else if (d.jump) { const h = document.getElementById(d.jump); b.closest('details').open = false; h.scrollIntoView({ block: 'start', behavior: X.calm ? 'auto' : 'smooth' }); } else if (d.tf) { const q = b.closest('.tf'), ok = d.tf === q.dataset.a; for (const x of q.querySelectorAll('[data-tf]')) { x.disabled = true; x.classList.toggle('ok', x.dataset.tf === q.dataset.a); } if (!ok) b.classList.add('no'); const w = q.querySelector('.tfw'); w.hidden = false; w.innerHTML = `<b>${ok ? 'ตอบถูกแล้ว' : 'ยังไม่ใช่'} ข้อความนี้${q.dataset.a === '1' ? 'ถูก' : 'ผิด'}</b> ${w.innerHTML}`; } else if (d.open) { const [n, s, a] = d.open.split(':'); X.open(+n, s, a); } else if (d.s) X.setScene(d.s); else if (d.go) { const [s, a] = d.go.split(':'); X.setScene(s, a); if (innerWidth < 900) window.scrollTo(0, 0); } else if (d.who) { if (X.cur !== X.scenes.voyage) X.setScene('voyage', d.who); else X.scenes.voyage.pick1(d.who); } else if (d.stop) { const S = X.scenes.voyage, [id, i] = d.stop.split(':'); if (X.cur !== S || S.main !== id) X.setScene('voyage', id); const p = D.voyages[id].stops.find(q => q.i === +i); S.playing = false; S.icon(); S.d = p.day - D.voyages[id].t0; S.seen = +i; S.redraw(); S.stop(id, +i); if (S.cam !== 'follow') G.look(p.lat + 3, p.lon, 17); rig.idle = performance.now() + 4000; } });
$('#panel').addEventListener('click', e => { LB.click(e); QZ.click(e); }); $('#panel').addEventListener('input', e => { LB.input(e); QZ.input(e); }); $('#panel').addEventListener('change', e => { LB.input(e); QZ.input(e); });
$('#prev').onclick = () => X.open(CH - 1); $('#next').onclick = () => X.open(CH + 1); $('#homeb').onclick = () => X.open(0);
$('#hint').onclick = () => $('#hint').classList.toggle('all');
$('#zin').onclick = () => X.zoom(.8); $('#zout').onclick = () => X.zoom(1.25);
$('#hide').onclick = () => { const h = document.body.classList.toggle('nopanel'); $('#hide').textContent = h ? 'แสดงเนื้อหา' : 'ซ่อนเนื้อหา'; $('#hide').setAttribute('aria-pressed', h); };
const pres = on => { document.body.classList.toggle('present', on); $('#full').textContent = on ? 'ออกจากหน้าชั้นเรียน' : 'หน้าชั้นเรียน'; $('#full').setAttribute('aria-pressed', on); };
$('#full').onclick = async () => { const on = !document.body.classList.contains('present'); pres(on); try { if (on) await document.documentElement.requestFullscreen(); else if (document.fullscreenElement) await document.exitFullscreen(); } catch (e) { if (on) X.toast('เบราว์เซอร์นี้ไม่ให้เต็มจอ จึงขยายภายในหน้าแทน'); } };
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) pres(false); });
document.addEventListener('keydown', e => { if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; if (e.key === ' ' && X.cur === X.scenes.voyage && e.target.tagName !== 'BUTTON') { e.preventDefault(); X.scenes.voyage.pb.click(); } if (e.key === 'PageDown' && CH < 9) X.open(CH + 1); if (e.key === 'PageUp' && CH > 0) X.open(CH - 1); if (e.key === '+' || e.key === '=') X.zoom(.85); if (e.key === '-') X.zoom(1.18); });
addEventListener('hashchange', () => { const n = +(location.hash.match(/^#bot-(\d)$/) || [0, 0])[1]; if (n !== CH) X.open(n); });

/* ---------- เริ่มทำงาน ---------- */
(async () => {
  const p = $('#lp'); try { p.textContent = 'กำลังกางแผนที่โลก'; await G.init(); p.textContent = 'กำลังเตรียมเรือ'; await (document.fonts ? Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 2500))]) : 0); const n = +(location.hash.match(/^#bot-(\d)$/) || [0, 0])[1]; const boot = d => { if (d && d.ans) QZ.loadState(d); X.open(n); $('#load').hidden = true; X.ready = true; if (!X.manual) requestAnimationFrame(X.loop); }; window.claude?.hot?.ready ? window.claude.hot.ready(boot) : boot(); if (window.claude?.hot?.ready) setTimeout(() => { if (!X.ready) boot(); }, 3000); } catch (e) { p.textContent = 'เปิดภาพ 3 มิติไม่สำเร็จ ลองอัปเดตเบราว์เซอร์หรือเปิดด้วย Chrome'; console.error(e); }
})();
