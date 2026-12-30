/* แกนระบบ: ตัวเรนเดอร์ กล้อง การแตะวัตถุ ป้ายชื่อ และแผงควบคุม */
'use strict';
const X = window.X = { scenes: {}, cur: null, small: Math.min(innerWidth, innerHeight) < 600 };
const V3 = THREE.Vector3, PI = Math.PI, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t;
const $ = s => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
X.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- ตัวเรนเดอร์ ---------- */
const canvas = $('#gl');
X.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
X.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, X.small ? 1.75 : 2));
X.renderer.shadowMap.enabled = true;
X.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
X.cam = new THREE.PerspectiveCamera(42, 1, .05, 600);

/* แสงสะท้อนรอบตัว ให้ทองและทองเหลืองดูเป็นโลหะจริง */
(() => {
  const s = new THREE.Scene(), g = new THREE.SphereGeometry(10, 24, 12);
  s.add(new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 p;void main(){float h=normalize(p).y;vec3 c=mix(vec3(.16,.12,.09),vec3(.62,.72,.85),smoothstep(-.25,.7,h));c+=vec3(1.5,1.2,.8)*smoothstep(.12,.0,abs(h-.05))*.35;gl_FragColor=vec4(c,1.);}' })));
  const lamp = (x, y, z, w, i) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, w, w), new THREE.MeshBasicMaterial({ color: new THREE.Color(i, i * .92, i * .78) })); m.position.set(x, y, z); s.add(m); };
  lamp(5, 6, 3, 2.4, 9); lamp(-6, 3, -3, 1.6, 5); lamp(0, 7, -5, 2, 4);
  const p = new THREE.PMREMGenerator(X.renderer); X.env = p.fromScene(s, .03).texture; p.dispose();
})();

/* ---------- กล้อง ---------- */
const rig = X.rig = {
  target: new V3, th: 0, ph: 1.2, r: 10, g: { target: new V3, th: 0, ph: 1.2, r: 10 }, min: 2, max: 60, phMin: .05, phMax: PI - .05, k: 4, pan: 0, idle: 0, auto: 0, follow: null, yaw: 0, pitch: .5, dist: 1,
  set(o, snap) {
    const g = this.g; this.follow = null;
    if (o.target) g.target.copy(o.target.isVector3 ? o.target : new V3(...o.target));
    if (o.th != null) { let d = (o.th - g.th) % (2 * PI); if (d > PI) d -= 2 * PI; if (d < -PI) d += 2 * PI; g.th += d; }
    if (o.ph != null) g.ph = o.ph; if (o.r != null) g.r = o.r;
    for (const k of ['min', 'max', 'phMin', 'phMax', 'auto']) if (o[k] != null) this[k] = o[k];
    if (snap) { this.target.copy(g.target); this.th = g.th; this.ph = g.ph; this.r = g.r; }
  },
  update(dt) {
    const c = X.cam, a = 1 - Math.exp(-this.k * dt), g = this.g;
    if (this.follow) { this.follow(c, dt, a); return; }
    if (this.auto && !X.calm && performance.now() - this.idle > 2500) g.th += this.auto * dt;
    this.th += (g.th - this.th) * a; this.ph += (g.ph - this.ph) * a; this.r += (g.r - this.r) * a; this.target.lerp(g.target, a);
    c.up.set(0, 1, 0);
    c.position.set(Math.sin(this.ph) * Math.sin(this.th), Math.cos(this.ph), Math.sin(this.ph) * Math.cos(this.th)).multiplyScalar(this.r * (X.fit || 1)).add(this.target);
    c.lookAt(this.target);
  }
};

/* ---------- การสัมผัส: ลากหมุน จีบซูม แตะเลือก ---------- */
const ray = new THREE.Raycaster(), pts = new Map(); let moved = 0, pinch = 0, grab = null, pan0 = null;
const ndc = e => { const b = canvas.getBoundingClientRect(); return new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1); };
X.hit = e => {
  const S = X.cur; if (!S) return null; ray.setFromCamera(ndc(e), X.cam);
  const list = S.pick.filter(o => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; });
  for (const h of ray.intersectObjects(list, true)) { let o = h.object, vis = true; for (let q = o; q; q = q.parent) if (!q.visible) vis = false; if (!vis) continue; while (o && !o.userData.pick) o = o.parent; if (o) return { o, id: o.userData.pick, p: h.point }; }
  return null;
};
canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; rig.idle = performance.now();
  if (pts.size === 1 && X.cur && X.cur.onDown) { ray.setFromCamera(ndc(e), X.cam); if (X.cur.onDown(X.hit(e) || X.near(e), ray.ray, e)) grab = e.pointerId; }
  if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); pan0 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
});
const panBy = (dx, dy) => { if (!rig.pan) return; const m = X.cam.matrixWorld.elements, s = rig.g.r * .0016; rig.g.target.addScaledVector(new V3(m[0], m[1], m[2]), -dx * s).addScaledVector(new V3(m[4], m[5], m[6]), dy * s); rig.g.target.clampLength(0, rig.pan); };
canvas.addEventListener('pointermove', e => {
  if (!pts.has(e.pointerId)) { if (e.pointerType === 'mouse' && X.cur) canvas.style.cursor = X.hit(e) ? 'pointer' : 'grab'; return; }
  const p = pts.get(e.pointerId), dx = e.clientX - p[0], dy = e.clientY - p[1]; pts.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy); rig.idle = performance.now();
  if (grab === e.pointerId) { ray.setFromCamera(ndc(e), X.cam); X.cur.onMove && X.cur.onMove(ray.ray, e); return; }
  if (pts.size === 2) {
    const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (pinch) X.zoom(pinch / d); pinch = d; panBy(c[0] - pan0[0], c[1] - pan0[1]); pan0 = c; return;
  }
  if (e.buttons === 2) { panBy(dx, dy); return; }
  if (rig.follow) { rig.yaw -= dx * .006; rig.pitch = clamp(rig.pitch + dy * .005, .12, 1.45); return; }
  if (X.cur && X.cur.lock) return; // ฉากเกมลากวาง: นิ้วเดียวไม่หมุนกล้อง กันภาพเลื่อนเมื่อแตะพลาด
  const k = X.cur && X.cur.globe ? .0052 * clamp((rig.g.r - 10) / 18, .12, 1) : .006;
  rig.g.th -= dx * k; rig.g.ph = clamp(rig.g.ph - dy * k, rig.phMin, rig.phMax);
});
const up = e => {
  if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId); pinch = 0;
  if (grab === e.pointerId) { grab = null; ray.setFromCamera(ndc(e), X.cam); X.cur.onUp && X.cur.onUp(ray.ray, e, moved); return; }
  if (moved < 9 && e.type === 'pointerup' && X.cur) { const h = X.hit(e); if (h) X.cur.onPick && X.cur.onPick(h.id, h); else X.cur.onMiss && X.cur.onMiss(ray.ray); }
};
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('contextmenu', e => e.preventDefault());
/* แตะใกล้ตัวละครก็จับได้ เหมาะกับนิ้วบนมือถือ */
X.near = e => { const S = X.cur; if (!S || !S.men) return null; const p = ndc(e), v = new V3, R = 34; let b = null, bd = R; S.men.forEach((m, i) => { v.copy(m.p.position); v.y += .95 * m.p.scale.y; v.project(X.cam); const d = Math.hypot((v.x - p.x) * X.w / 2, (v.y - p.y) * X.h / 2); if (d < bd) { bd = d; b = i; } }); return b == null ? null : { o: S.men[b].p, id: b }; };
X.zoom = f => { rig.idle = performance.now(); if (rig.follow) rig.dist = clamp(rig.dist * f, .35, 4); else rig.g.r = clamp(rig.g.r * f, rig.min, rig.max); };
canvas.addEventListener('wheel', e => { if (X.cur && X.cur.id === 'home') return; e.preventDefault(); X.zoom(Math.exp(clamp(e.deltaY, -120, 120) * .0012)); }, { passive: false });

/* ---------- ป้ายชื่อบนภาพ 3 มิติ ---------- */
const layer = $('#labels');
class Scene3 {
  constructor(id, def) { this.id = id; this.def = def; this.pick = []; this.labels = []; this.scene = null; this.t = 0; }
  label(text, at, o = {}) {
    const e = el(o.pick || o.fn ? 'button' : 'div', 'lb ' + (o.cls || '')); e.textContent = text; if (o.color) e.style.setProperty('--c', o.color);
    if (o.pick || o.fn) { e.type = 'button'; e.onclick = () => o.fn ? o.fn() : this.onPick && this.onPick(o.pick, { id: o.pick }); }
    const L = { e, at, dy: o.dy || 0, far: o.far || 0, on: true, off: o.off || [0, 0], text(t) { e.textContent = t; }, rm: () => { e.remove(); this.labels = this.labels.filter(q => q !== L); } };
    this.labels.push(L); if (X.cur === this) layer.append(e); return L;
  }
  pickable(o, id) { o.userData.pick = id; this.pick.push(o); return o; }
}
const tmp = new V3, tmp2 = new V3;
function placeLabels(S) {
  const w = X.w, h = X.h, cp = X.cam.position;
  for (const L of S.labels) {
    let vis = L.on; if (vis) {
      if (L.at.isVector3) tmp.copy(L.at); else { L.at.getWorldPosition(tmp); for (let q = L.at; q; q = q.parent) if (!q.visible) vis = false; if (S.globe && !L.at.parent) vis = false; }
      tmp.y += L.dy;
      if (S.globe) { const n = tmp2.copy(tmp).normalize(), d = tmp2.dot(cp) - 10.02; if (d < cp.length() * .02) vis = false; if (L.far && cp.length() > L.far) vis = false; }
      tmp.project(X.cam); if (tmp.z > 1 || Math.abs(tmp.x) > 1.05 || Math.abs(tmp.y) > 1.05) vis = false;
    }
    if (vis !== L.v) { L.e.style.display = vis ? '' : 'none'; L.v = vis; }
    if (vis) L.e.style.transform = `translate(-50%,-100%) translate(${((tmp.x * .5 + .5) * w + L.off[0]).toFixed(1)}px,${((-tmp.y * .5 + .5) * h + L.off[1]).toFixed(1)}px)`;
  }
}

/* ---------- แผงควบคุมใต้ภาพ ---------- */
let uid = 0;
class Dock {
  constructor(root) { this.root = root; root.innerHTML = ''; this.row = null; this.newRow(); }
  newRow() { this.row = el('div', 'drow'); this.root.append(this.row); return this; }
  add(e) { this.row.append(e); return e; }
  btn(t, fn, cls) { const b = el('button', 'b ' + (cls || ''), t); b.type = 'button'; b.onclick = () => fn(b); return this.add(b); }
  toggle(t, v, fn) { const b = this.btn(t, () => { v = !v; b.setAttribute('aria-pressed', v); fn(v); }, 'tg'); b.setAttribute('aria-pressed', v); b.set = q => { v = q; b.setAttribute('aria-pressed', v); }; return b; }
  seg(label, items, cur, fn) {
    const w = el('div', 'seg'); w.setAttribute('role', 'group'); if (label) w.append(el('span', 'sl', label));
    const set = v => { for (const b of w.querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.v === String(v)); };
    for (const [v, t] of items) { const b = el('button', 'b', t); b.type = 'button'; b.dataset.v = v; b.onclick = () => { set(v); fn(v); }; w.append(b); }
    set(cur); w.set = set; return this.add(w);
  }
  range(label, min, max, step, val, fmt, fn) {
    const id = 'r' + (++uid), w = el('label', 'rg'), o = el('output'), i = el('input'); w.htmlFor = id;
    Object.assign(i, { id, type: 'range', min, max, step, value: val }); o.textContent = fmt(+val);
    i.oninput = () => { o.textContent = fmt(+i.value); fn(+i.value); };
    w.append(el('span', '', label), i, o); w.set = v => { i.value = v; o.textContent = fmt(+v); }; this.add(w); return w;
  }
  read(html) { return this.add(el('div', 'ro', html || '')); }
}
X.Dock = Dock;

/* ชื่อเฉพาะภาษาต่างประเทศ: ห้ามตัดกลางคำตอนขึ้นบรรทัดใหม่ */
const NBR = /(วิตเทนแบร์ก|ลูเทอแรน|ลูเทอร์|เวสต์ฟาเลีย|เอาก์สบูร์ก|เทรนต์|เวิร์มส์|โปรเตสแตนต์|แองกลิคัน|อนาแบปติสต์|อัลเบรชท์|อูเกอโนต์|เซเวียร์|โลโยลา|อิกเนเชียส|เยซูอิต|ฟุกเกอร์|กูเทนแบร์ก|เอลิซาเบธที่ 1|เฮนรีที่ 8|คาทอลิก|นูเรมเบิร์ก|ไลพ์ซิช|บาเซิล|เมลันช์ทอน|วาร์ทบูร์ก|สแกนดิเนเวีย|สกอตแลนด์|เนเธอร์แลนด์|ฮับส์บูร์ก|โคเปอร์นิคัส|บาร์โธโลมิว|ออกัสติเนียน|ฟรันซิสกัน|ดอมินิกัน|อารากอน|ค\.ศ\. \d{4}(?:[–-]\d{4})?)/g;
X.nb = h => ('>' + h + '<').replace(/<button[\s\S]*?<\/button>|>([^<]+)(?=<)/g, (m, t) => t ? '>' + t.replace(NBR, '<span class="nb">$1</span>') : m).slice(1, -1);

/* ---------- การ์ดข้อมูล ---------- */
const card = $('#card');
X.card = (o) => {
  if (!o) { card.hidden = true; card.innerHTML = ''; return; }
  $('#toast').hidden = true; card.innerHTML = ''; card.className = 'card ' + (o.cls || '') + (X.cur && X.cur.lock ? ' tr1' : '');
  const h = el('h3', '', X.nb(o.title)), x = el('button', 'x', '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16"/></svg>'); x.type = 'button'; x.setAttribute('aria-label', 'ปิดคำอธิบาย'); x.onclick = () => X.card();
  card.append(x, h, el('div', 'cb', X.nb(o.body))); if (o.actions) { const r = el('div', 'ca'); for (const [t, fn] of o.actions) { const b = el('button', 'b', t); b.type = 'button'; b.onclick = fn; r.append(b); } card.append(r); }
  card.hidden = false; card.scrollTop = 0;
};

/* ---------- สลับฉาก ---------- */
X.def = (id, def) => { X.scenes[id] = new Scene3(id, def); };
X.go = (id, arg) => {
  const S = X.scenes[id]; if (!S) return;
  if (X.cur && X.cur !== S) { X.cur.exit && X.cur.exit(); for (const L of X.cur.labels) L.e.remove(); }
  const first = !S.built;
  if (first) { S.def.build(S); S.built = true; }
  const same = X.cur === S; X.cur = S; X.card(); $('#toast').hidden = true; grab = null;
  for (const L of S.labels) { L.v = undefined; layer.append(L.e); }
  X.renderer.toneMapping = S.globe ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping; X.renderer.toneMappingExposure = S.exposure || 1.05;
  X.renderer.shadowMap.autoUpdate = true;
  if (!same) { rig.pan = S.panMax || 0; rig.auto = 0; if (S.view) rig.set(S.view, true); }
  document.body.classList.toggle('lock', !!S.lock); X.dock = null; S.enter && S.enter(arg); const d = new Dock($('#dock')); X.dock = d; S.dock && S.dock(d, arg);
  $('#dock').hidden = !$('#dock').textContent.trim();
  $('#hint').textContent = S.def.help || ''; X.resize();
};

/* ---------- วนแสดงผล ---------- */
X.resize = () => {
  const b = $('#view').getBoundingClientRect(), w = Math.max(2, Math.round(b.width)), h = Math.max(2, Math.round(b.height));
  if (w !== X.w || h !== X.h) { X.w = w; X.h = h; X.renderer.setSize(w, h, false); }
  const a = w / h, base = (X.cur && X.cur.fov) || 42; X.cam.aspect = a;
  const wd = (X.cur && X.cur.wide) || 1.15, need = Math.tan(base * PI / 360) * Math.max(1, wd / a), fv = Math.min(2 * Math.atan(need) * 180 / PI, 64); X.cam.fov = fv; X.fit = need / Math.tan(fv * PI / 360); const o = $('#tabs').hidden ? 0 : 22; X.cam.setViewOffset(w, h, 0, -o, w, h); X.cam.updateProjectionMatrix();
  if (X.ready && X.cur && X.cur.scene) { X.renderer.render(X.cur.scene, X.cam); placeLabels(X.cur); } // กันภาพกะพริบเมื่อแผงเปลี่ยนความสูง
};
new ResizeObserver(X.resize).observe($('#view'));
new IntersectionObserver(q => { X.away = !q.at(-1).isIntersecting; }, { rootMargin: '80px' }).observe($('#view'));
let last = 0; X.paused = false;
X.step = dt => { const S = X.cur; if (!S) return; S.t += dt; S.update && S.update(dt, S.t); rig.update(dt); X.cam.updateMatrixWorld(); X.renderer.render(S.scene, X.cam); placeLabels(S); };
X.loop = now => { requestAnimationFrame(X.loop); if (document.hidden || X.paused || X.away) { last = now; return; } const dt = Math.min(.05, (now - last) / 1000 || .016); last = now; X.step(dt); };
