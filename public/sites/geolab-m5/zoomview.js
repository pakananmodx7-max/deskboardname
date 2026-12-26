/* โหมดซูมทีละขั้นของฉาก 3 มิติทุกฉาก
   ใช้ฉากและขั้นตอนเดิมจาก app.js (window.__lab) แต่ดูเต็มจอ กล้องเข้าใกล้จุดสำคัญ และมีคำอธิบายด้านล่าง
   ปรับมุมกล้องของแต่ละขั้นได้ที่ zoom-cams.js */
import { ka as T } from './chunks/chunk-BESSECSP.js';
import { stone } from './real.js';
import { CAM, TOYS, TAGS, ACTS } from './zoom-cams.js';
const IC = { play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg>', pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM14 5h4v14h-4z"/></svg>', re: '<svg class="ln" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12a7 7 0 1 0 2.200-5.100M4 4v5h5"/></svg>' };
const ROCK = new Set(['#8a7a6c', '#a9713f', '#b98a62', '#9a6f4c', '#5b6070', '#fff0c0', '#f0cf8e', '#ffe2a0']);
let cur = null;
export function openZoomView() { if (!cur && window.__cute && window.__lab) cur = new View(); return cur; }
class View {
  constructor() {
    const s = this.s = window.__cute.st, L = window.__lab; this.id = L.id; this.i = 0; this.on = false; this.still = matchMedia('(prefers-reduced-motion:reduce)').matches;
    this.keep = { t: s.t, mode: s.mode, compare: s.compare, labels: s.showLabels }; s.compare = false; s.playing = false; s.range = null; s.showLabels = true; window.__cute.near(false);
    const el = this.el = document.createElement('section'); el.className = 'mz kz'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'ซูมดูทีละขั้น ' + L.th);
    el.innerHTML = `<div class="mzv"></div><div class="mzp"><div class="mzd"></div><div class="mzx" aria-live="polite"><h3></h3><p></p></div><div class="mzb"><button type="button" data-a="prev">ก่อนหน้า</button><button type="button" data-a="re" aria-label="ดูขั้นนี้ซ้ำ">${IC.re}</button><button type="button" data-a="play"></button><button type="button" data-a="next" class="pri">ถัดไป</button></div></div>`;
    const tp = this.tp = document.createElement('div'); tp.className = 'mzt kzt'; tp.innerHTML = '<h2></h2><button type="button" data-a="x" aria-label="ปิดโหมดซูม"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>'; tp.firstChild.textContent = L.th;
    this.v = document.getElementById('view'); this.back = document.activeElement; document.body.append(el, tp); document.body.classList.add('kzo'); document.documentElement.style.overflow = 'hidden'; this.q = x => el.querySelector(x);
    const click = e => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset; if (d.s) { this.play(false); this.go(+d.s); } if (d.a === 'x') this.close(); if (d.a === 'prev') { this.play(false); this.go(this.i - 1); } if (d.a === 'next') { this.play(false); if (this.i >= this.L.length - 1) this.close(); else this.go(this.i + 1); } if (d.a === 're') this.go(this.i); if (d.a === 'play') this.play(!this.on); }; el.onclick = click; tp.onclick = click;
    this.key = e => { if (e.key === 'Escape') this.close(); else if (e.key === 'ArrowRight') this.go(this.i + 1); else if (e.key === 'ArrowLeft') this.go(this.i - 1); else return; e.preventDefault(); e.stopPropagation(); }; addEventListener('keydown', this.key, true);
    this.hc = () => { if (!location.hash.startsWith('#/lab/' + this.id)) this.close(); }; addEventListener('hashchange', this.hc); window.__zoomSync = () => { if (window.__lab.id !== this.id) this.close(); };
    this.grab = () => { this.free = true; }; s.controls.addEventListener('start', this.grab); this.md = s.controls.minDistance; s.controls.minDistance = Math.min(this.md, 1.2); this.far = s.camera.near;
    this.ro = new ResizeObserver(() => this.fit()); this.ro.observe(this.q('.mzv')); this.fit(); this.build(); this.go(0, true); this.play(false); window.__zv = this; tp.lastChild.focus({ preventScroll: true });
  }
  fit() { const r = this.q('.mzv').getBoundingClientRect(), a = this.v.style; for (const e of [a, this.tp.style]) { e.left = r.left + 'px'; e.top = r.top + 'px'; e.width = r.width + 'px'; } a.height = r.height + 'px'; this.th = this.tp.firstChild.offsetHeight; if (this.L) this.aim(true); }
  build() {
    const st = window.__lab.st.filter((x, i, a) => !i || x.t > a[i - 1].t); this.L = st.map((x, i) => ({ t: x.t, e: i < st.length - 1 ? st[i + 1].t : 1, h: x.th.replace(/^\d+\.\s*/, ''), x: x.tx }));
    this.q('.mzd').innerHTML = this.L.map((x, i) => `<button type="button" data-s="${i}" aria-label="ขั้นที่ ${i + 1}"></button>`).join('');
  }
  /* มุมกล้อง: ใช้ค่าที่จูนไว้ใน CAM ถ้าไม่มีใช้มุมภาพยนตร์ของฉาก */
  pose() {
    const s = this.s, l = this.L[this.i], c = (CAM[this.id] || [])[this.i], a = s.w / Math.max(1, s.h); let t, p;
    if (c) { const [tg, d, half] = c; t = new T.Vector3(...tg); p = new T.Vector3(...d).normalize().multiplyScalar(Math.max(half / (Math.tan(s.camera.fov * Math.PI / 360) * Math.min(1.3, a)), half * 1.5)).add(t); }
    else { const m = s.mod, q = m.shot ? m.shot(l.t + (l.e - l.t) * .6, s.params) : { pos: m.view.pos, target: m.view.target }; t = new T.Vector3(...q.target); p = new T.Vector3(...q.pos).sub(t).multiplyScalar(.8 * (a < 1 ? 1.15 : 1)).add(t); }
    return { t, p };
  }
  aim(now) { const s = this.s, { t, p } = this.pose(); this.free = false; s.camTarget = null; window.__cute.tk = TOYS[this.id] || .62; this.dist = p.distanceTo(t); if (now || this.still) { s.camera.position.copy(p); s.controls.target.copy(t); this.fly = null; } else this.fly = { a: s.camera.position.clone(), b: s.controls.target.clone(), p, t, k: 0 }; }
  go(i, now) {
    i = Math.max(0, Math.min(this.L.length - 1, i)); this.i = i; const l = this.L[i], s = this.s; this.q('h3').textContent = `${i + 1}. ${l.h}`; this.q('p').textContent = l.x;
    this.el.querySelectorAll('[data-s]').forEach((b, k) => { b.classList.toggle('on', k === i); b.classList.toggle('did', k < i); }); this.q('[data-a=prev]').disabled = !i; this.q('[data-a=next]').textContent = i === this.L.length - 1 ? 'จบแล้ว' : 'ถัดไป';
    const end = l.e >= 1 ? 1 : l.t + (l.e - l.t) * .985, d = Math.max(3.4, Math.min(8, (end - l.t) * 42)); s.setT(l.t); this.dur = d; this.t0 = performance.now(); if (this.still) s.setT(end); else s.playRange(l.t, end, d); this.extra(true); this.pick(l, end); this.aim(now);
  }
  /* ป้ายเสริมและเม็ดเคลื่อนไหวเฉพาะขั้น */
  extra(on) {
    const s = this.s; for (const l of this.xl || []) { l.el.remove(); const k = s.labels.indexOf(l); if (k >= 0) s.labels.splice(k, 1); } this.xl = []; if (this.ag) { s.scene.remove(this.ag); this.ag.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); this.ag = null; } this.ac = []; if (!on) return;
    for (const [text, x, y, z] of (TAGS[this.id] || {})[this.i] || []) { s.addLabel({ text, pos: [x, y, z], cls: 'zt' }); const l = s.labels[s.labels.length - 1]; l.xz = true; this.xl.push(l); }
    const A = (ACTS[this.id] || {})[this.i]; if (!A) return; const g = this.ag = new T.Group();
    for (const [c, n, k, a, b, d, sp, gr, hop, xr] of A) { const m = new T.InstancedMesh(ROCK.has(c) ? stone(n) : new T.IcosahedronGeometry(1, 2), new T.MeshStandardMaterial({ color: c, roughness: ROCK.has(c) ? 1 : .25, flatShading: ROCK.has(c), emissive: c, emissiveIntensity: ROCK.has(c) ? .06 : .22, depthTest: !xr, transparent: !!xr }), n); if (xr) m.renderOrder = 50; m.frustumCulled = false; g.add(m); this.ac.push({ m, n, k, d, sp, gr, hop: hop || 0, p: Array.from({ length: n }, (_, i) => { const q = j => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5; return v - Math.floor(v); }; return { x: a[0] + (b[0] - a[0]) * q(1), y: a[1] + (b[1] - a[1]) * q(2), z: a[2] + (b[2] - a[2]) * q(3), t: q(4), s: .6 + q(5) * .8 }; }) }); } s.scene.add(g);
  }
  act(time) {
    const M = this._m || (this._m = new T.Object3D()), G = window.__cute.g;
    for (const a of this.ac || []) { a.p.forEach((p, i) => { const t = this.still ? p.t : (time * a.sp + p.t) % 1; let x = p.x + a.d[0] * t, y = p.y + a.d[1] * t, z = p.z + a.d[2] * t; if (a.gr && G) y = (G.hAt(x, z) ?? 0) + p.y * .15 + a.k * .8; y += Math.abs(Math.sin((t * 5 + p.t) * Math.PI)) * a.hop; M.position.set(x, y, z); M.rotation.set(t * 9, i, 0); M.scale.setScalar(a.k * p.s * Math.min(1, t * 8, (1 - t) * 8)); M.updateMatrix(); a.m.setMatrixAt(i, M.matrix); }); a.m.instanceMatrix.needsUpdate = true; }
  }
  /* แสดงเฉพาะป้ายที่เกี่ยวกับขั้นนี้ ไม่เกิน 4 ป้าย */
  pick(l, end) {
    const L = this.s.labels, P = this.s.params, at = (a, t) => { try { return a.when ? !!a.when(t, P) : true; } catch { return true; } }; let c = [];
    const mx = 4 - (this.xl || []).length; for (const a of L) { if (a.xz) continue; a.zoff = true; if (!at(a, end) && !at(a, (l.t + end) / 2)) continue; const nw = !at(a, Math.max(0, l.t - .012)) && l.t > 0 ? 1 : 0; let k = nw * 1.5; if (a.play) { const o = Math.min(a.play[1], end) - Math.max(a.play[0], l.t); k += o > .004 ? 1 + o / Math.max(.02, a.play[1] - a.play[0]) : -.6; } else if (/proc|zone/.test(a.cls || '')) k += nw || l.t === 0 ? .8 : a.when ? .25 : -.5; if (/big/.test(a.cls || '')) k += .2; c.push([k, a]); }
    c.sort((x, y) => y[0] - x[0]); c.filter((x, i) => i < mx && (x[0] > .2 || (i < 1 && mx > 3))).forEach(x => { x[1].zoff = false; });
  }
  play(v) { this.on = v; const b = this.q('[data-a=play]'); b.innerHTML = v ? IC.pause : IC.play; b.setAttribute('aria-label', v ? 'หยุด' : 'เล่นต่อเนื่อง'); if (v) this.go(this.i); }
  /* cute.js เรียกทุกเฟรม */
  tick() {
    const f = this.fly, s = this.s, nw = performance.now(), dt = Math.min(.25, (nw - (this.le ?? nw)) / 1000); this.le = nw; s.labelTop = this.th + 18; this.act(s.elapsed); s.labelRight = s.w - 6; s.mode = 'explore';
    if (f && !this.free) { f.k = Math.min(1, f.k + dt / 1.6); const e = f.k * f.k * (3 - 2 * f.k); s.camera.position.lerpVectors(f.a, f.p, e); s.controls.target.lerpVectors(f.b, f.t, e); if (f.k >= 1) this.fly = null; }
    if (this.on && performance.now() - this.t0 > Math.max(this.dur * 1000 + 1800, 7000)) { if (this.i < this.L.length - 1) this.go(this.i + 1); else this.play(false); }
  }
  close() {
    if (cur !== this) return; cur = null; window.__zoomSync = null; const s = this.s; this.extra(false); removeEventListener('keydown', this.key, true); removeEventListener('hashchange', this.hc); this.ro.disconnect(); s.controls.removeEventListener('start', this.grab); s.controls.minDistance = this.md; s.labelTop = s.labelRight = 0; s.mode = this.keep.mode; s.playing = false; s.range = null; s.showLabels = this.keep.labels;
    for (const k of ['left', 'top', 'width', 'height']) this.v.style[k] = ''; document.body.classList.remove('kzo'); document.documentElement.style.overflow = ''; this.el.remove(); this.tp.remove(); window.__cute.zv = null; for (const a of s.labels) a.zoff = false; window.__cute.tk = 1;
    setTimeout(() => { s.resize(); if (window.__lab.id === this.id) { s.setT(this.L[this.i].t); s.resetView(); } }, 30); if (/[?&]step=/.test(location.hash)) try { history.replaceState(null, '', location.hash.split('?')[0]); } catch { }
    if (this.back && this.back.isConnected) this.back.focus({ preventScroll: true });
  }
}
