/* ตัวเชื่อมฉาก 3 มิติกับภาพแบบสมจริง (real.js) โหมดซูม และตัวละครที่เปิดปิดได้ (cute-toys.js)
   app.js และ chunks/chunk-BEMAIMJS.js เรียกใช้ไฟล์นี้ */
import { ka as T } from './chunks/chunk-BESSECSP.js';
import { Clear } from './real.js';
/* 4) ผูกกับห้องทดลอง 19 ฉาก */
import { toys, climToys } from './cute-toys.js';
import { rockFace } from './cute-kit.js';
/* ปุ่มซ่อนหรือแสดงตัวละคร จำค่าไว้ในเครื่อง */
let show = false; try { show = localStorage.getItem('geolab.animals') === '1'; } catch { }
const btns = new Set();
function toggle(host, before) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'ctog'; b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 13.500q4 4.500 8 0"/><circle class="e" cx="9" cy="9.800" r="1.100"/><circle class="e" cx="15" cy="9.800" r="1.100"/></svg>';
  const set = () => { b.setAttribute('aria-pressed', show); b.title = show ? 'ซ่อนตัวละคร' : 'แสดงตัวละคร'; b.setAttribute('aria-label', b.title); }; b._set = set; set(); btns.add(b);
  b.onclick = () => { show = !show; try { localStorage.setItem('geolab.animals', show ? '1' : '0'); } catch { } for (const x of btns) x.isConnected ? x._set() : x === b || btns.delete(x); };
  host.appendChild(b); return b;
}
export class Cute {
  constructor(stage) {
    this.st = stage; this.ink = new Clear(stage.renderer); this.g = null; this.zoomBtn(); toggle(document.getElementById('ctl') || stage.host); window.__cute = this;
  }
  /* ปุ่มซูมใกล้: กล้องตามไปดูจุดสำคัญของแต่ละขั้น ลากฉากเองเมื่อไรก็หยุดตาม */
  zoomBtn() {
    const c = document.getElementById('ctl'); if (!c) return; const b = this.zb = document.createElement('button'); b.type = 'button'; b.className = 'cnear'; b.title = 'ซูมใกล้จุดสำคัญ'; b.setAttribute('aria-label', b.title);
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500L21 21M10.500 8v5M8 10.500h5"/></svg>'; c.prepend(b); this.near(false);
    b.onclick = () => { this.near(!this.nr); if (!this.nr) this.st.resetView(); }; this.st.controls.addEventListener('start', () => this.near(false));
  }
  near(v) { this.nr = v; if (this.zb) this.zb.setAttribute('aria-pressed', v); }
  follow() {
    const s = this.st, m = s.mod; if (!this.nr || !m || !m.shot || s.mode === 'cinema' || s.compare || s.camTarget) return;
    const q = m.shot(s.t, s.params), t = new T.Vector3(...q.target), p = new T.Vector3(...q.pos).sub(t).multiplyScalar(.72 * (s.w < s.h ? 1.12 : 1)); if (p.length() < s.controls.minDistance) p.setLength(s.controls.minDistance); p.add(t);
    s.camera.position.lerp(p, .07); s.controls.target.lerp(t, .07);
  }
  /* ป้ายชื่อบนจอแคบ: เว้นที่ให้แถบปุ่มด้านขวาและด้านบน ไม่ให้ป้ายโดนทับ */
  room() { const s = this.st, n = s.w < 620; if (n) { if (!s.labelRight) { s.labelRight = s.w - 54; this.mr = s.labelRight; } if (!s.labelTop) s.labelTop = this.mt = 112; } else { if (this.mr && s.labelRight === this.mr) s.labelRight = 0; if (this.mt && s.labelTop === this.mt) s.labelTop = 0; this.mr = this.mt = 0; } }
  lesson(id, mod) {
    this.clear(); this.near(false); if (this.mt && this.st.labelTop === this.mt) this.st.labelTop = 0; const h = this.st.host, old = h.querySelector('.mzo'); if (old) old.remove();
    const w = document.createElement('div'); w.className = 'mzo'; const add = (t, f) => { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500"/><path d="M15.500 15.500L21 21"/></svg>' + t; b.onclick = f; w.appendChild(b); };
    if (id === 'river') add('ซูมดูแม่น้ำทีละวัย', () => window.GEO_ZOOM('y0')); else add('ซูมดูทีละขั้น', () => window.GEO_STEP()); if (id === 'oxbow') add('ทำไมน้ำถึงโค้ง', () => window.GEO_ZOOM('m0')); h.appendChild(w); this.id = id; this.ink.start(id === 'cave' || id === 'arch' ? 1.8 : 2.5); this.st.resize();
    this.wait = 2; this.mod = mod;
    mod.root.traverse(o => { if (o.isLine || o.isPoints) for (const m of [].concat(o.material)) m.depthWrite = false; });
  }
  clear() { if (this.g) { this.st.scene.remove(this.g.root); this.g.dispose(); this.g = null; } }
  render(scene, cam) {
    if (window.__geoPause) return; if (this.zv) this.zv.tick(); else if (!this.st.compare) { this.follow(); this.room(); }
    if (this.wait && !--this.wait) { try { this.g = toys(this.id, this.mod, this.st); if (this.g) scene.add(this.g.root); } catch (e) { console.warn('toys', e); this.g = null; } }
    if (this.g) this.g.show(show);
    if (this.g && show) { const c = this.st.compare; this.half = c && !this.half; this.g.tk = this.tk || 1; this.g.near = this.zv ? this.zv.dist * .52 : 0; this.g.tick(this.st.elapsed, this.half ? this.st.compareT : this.st.t, this.st, c); }
    this.ink.render(scene, cam);
  }
  dispose() { this.clear(); this.ink.dispose(); }
}

/* 5) ผูกกับฉากย่อยในบทเรียนภูมิอากาศและภูเขาไฟ */
export class Clim {
  constructor(host, renderer, scene, camera, labels) {
    const box = host.closest('.csim'); this.id = box ? box.dataset.csim : ''; this.host = host; this.renderer = renderer; this.scene = scene; this.camera = camera; this.labelLayer = labels;
    this.ink = new Clear(renderer); this.t0 = performance.now(); this.wait = 3; this.f = 0; window.__clim = this;
  }
  render(scene, cam) {
    if (window.__geoPause) return;
    if (this.wait && !--this.wait) { try { this.g = climToys(this.id, this); if (this.g) scene.add(this.g.root); } catch (e) { console.warn('clim toys', e); this.g = null; } }
    if (this.f++ % 40 === 0) scene.traverse(o => { if (o.isLine || o.isPoints) for (const m of [].concat(o.material)) m.depthWrite = false; });
    this.w = this.host.clientWidth; this.h = this.host.clientHeight; this.elapsed = (performance.now() - this.t0) / 1000;
    if (this.g) { this.g.show(show); if (show) this.g.tick(this.elapsed, null, this); }
    if (!this.btn && this.g) { const bar = this.host.querySelector('.csbar'); if (bar) this.btn = toggle(bar); }
    this.ink.render(scene, cam);
  }
  dispose() { if (this.g) this.g.dispose(); this.ink.dispose(); }
}

/* 6) ตู้ตัวอย่างหิน */
export class Rock {
  constructor(r) { this.r = r; this.ink = new Clear(r); const v = document.getElementById('rkView'); if (v) toggle(v).classList.add('solo'); }
  set(mesh) { for (const m of [].concat(mesh.material)) m.userData.plain = true; try { this.f = rockFace(mesh); mesh.add(this.f); } catch (e) { console.warn('rock face', e); } }
  render(s, c) { if (this.f) this.f.visible = show; this.ink.render(s, c); }
  dispose() { this.ink.dispose(); if (this.f) this.f.geometry.dispose(); }
}

/* 7) ฉากซูมใกล้ โหลดเมื่อเปิดเท่านั้น */
window.GEO_ZOOM = id => import('./meander.js').then(m => m.openMeander(id)).catch(e => console.warn('zoom', e));
if (window.GEO_ZOOM_WANT) { window.GEO_ZOOM_WANT = false; window.GEO_ZOOM(); }

/* 8) โหมดซูมทีละขั้น ใช้ได้ทุกฉากในห้องทดลอง */
window.GEO_STEP = () => import('./zoomview.js').then(m => { if (window.__cute) window.__cute.zv = m.openZoomView(); }).catch(e => console.warn('step', e));
