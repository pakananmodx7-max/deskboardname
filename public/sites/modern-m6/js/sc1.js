/* ฉากบทที่ 1 เรอเนสซองส์ และบทที่ 2 การปฏิวัติวิทยาศาสตร์ */
'use strict';
const MK = window.MK = {};
X.renderer.localClippingEnabled = true;
const v3 = (x, y, z) => new V3(x, y, z);
/* ดาวบนฟ้ากลางคืน */
MK.stars = (n = 1400, r = 240, seed = 3) => { const R = rng(seed), p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const u = R() * 2 - 1, a = R() * PI * 2, s = Math.sqrt(1 - u * u); p.set([Math.cos(a) * s * r, u * r, Math.sin(a) * s * r], i * 3); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); return new THREE.Points(g, new THREE.PointsMaterial({ color: '#f3f0e2', size: 1.6, sizeAttenuation: false })); };
/* เส้นวงกลมบนพื้นราบ */
MK.ring = (r, c = '#ffffff', o = .45, w = .018) => { const m = mesh(new THREE.TorusGeometry(r, w * Math.max(1, Math.sqrt(r) * .7), 4, 180).rotateX(PI / 2), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false })); m.castShadow = false; return m; };
/* เส้นที่ต่อจุดเพิ่มได้เรื่อย ๆ */
MK.trail = (n, c, o = .9) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setDrawRange(0, 0); const l = new THREE.Points(g, new THREE.PointsMaterial({ color: c, transparent: true, opacity: o, size: 3, sizeAttenuation: false, depthWrite: false })); l.frustumCulled = false; l.k = 0; l.n = n; l.push = v => { if (l.k >= n) { const a = g.attributes.position.array; a.copyWithin(0, 3); l.k = n - 1; } g.attributes.position.setXYZ(l.k++, v.x, v.y, v.z); g.attributes.position.needsUpdate = true; g.setDrawRange(0, l.k); }; l.clear = () => { l.k = 0; g.setDrawRange(0, 0); }; return l; };
const glow = (c, i = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i) });
/* ผิวดาวเคราะห์วาดด้วยแคนวาส */
MK.skin = (k, draw) => once('sk' + k, () => tx(512, 256, draw));
const bands = cs => (g, w, h) => { cs.forEach((c, i) => { g.fillStyle = c; g.fillRect(0, i * h / cs.length, w, h / cs.length + 1); }); const r = rng(cs.length); for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(255,255,255,${r() * .08})`; g.fillRect(r() * w, r() * h, 20 + r() * 60, 2 + r() * 3); } };
MK.moonTex = () => MK.skin('moon', (g, w, h) => { g.fillStyle = '#b9b5ac'; g.fillRect(0, 0, w, h); const r = rng(11); g.fillStyle = 'rgba(70,70,76,.55)'; for (const [x, y, s] of [[.28, .32, .14], [.4, .45, .1], [.58, .36, .12], [.62, .55, .08], [.32, .58, .07], [.8, .4, .09]]) { g.beginPath(); g.ellipse(x * w, y * h, s * w * .5, s * h, 0, 0, 7); g.fill(); } for (let i = 0; i < 420; i++) { const x = r() * w, y = r() * h, s = 1 + Math.pow(r(), 3) * 12; g.strokeStyle = 'rgba(60,58,56,.35)'; g.lineWidth = 1.2; g.beginPath(); g.arc(x, y, s, 0, 7); g.stroke(); g.fillStyle = 'rgba(255,255,250,.18)'; g.beginPath(); g.arc(x - s * .3, y - s * .3, s * .6, 0, 7); g.fill(); } });
MK.earthTex = () => MK.skin('ear', (g, W, H) => { g.fillStyle = '#3d7cc4'; g.fillRect(0, 0, W, H); const q = rng(4); g.fillStyle = '#6f9a4a'; for (let i = 0; i < 14; i++) { g.beginPath(); g.ellipse(q() * W, H * .2 + q() * H * .6, 20 + q() * 50, 12 + q() * 30, q() * 3, 0, 7); g.fill(); } g.fillStyle = '#f2f6f8'; g.fillRect(0, 0, W, 18); g.fillRect(0, H - 18, W, 18); });
MK.planet = (k, r, tex, o = {}) => { const m = new THREE.MeshStandardMaterial({ map: tex, roughness: .9, metalness: 0, ...o }); const s = mesh(new THREE.SphereGeometry(r, 40, 24), m); s.castShadow = false; s.receiveShadow = false; return s; };

/* ======================================================================
   1.1 เมืองฟลอเรนซ์และโดมของบรูเนลเลสกี
   ====================================================================== */
const marble = () => once('marble', () => tx(512, 256, (g, w, h) => { g.fillStyle = '#f2ece0'; g.fillRect(0, 0, w, h); g.strokeStyle = '#4f7a5a'; g.lineWidth = 10; for (let x = 16; x < w; x += 64) { g.strokeRect(x, 24, 40, 96); g.strokeRect(x, 140, 40, 96); } g.strokeStyle = '#c98a8a'; g.lineWidth = 5; for (let x = 16; x < w; x += 64) { g.strokeRect(x + 10, 46, 20, 50); g.strokeRect(x + 10, 162, 20, 50); } g.fillStyle = '#4f7a5a'; g.fillRect(0, 0, w, 10); g.fillRect(0, 128, w, 8); g.fillRect(0, h - 10, w, 10); }));
const brick = () => once('brickd', () => tx(256, 256, (g, w, h) => { g.fillStyle = '#b4542f'; g.fillRect(0, 0, w, h); const r = rng(5); for (let y = 0; y < h; y += 16) for (let x = (y / 16 % 2) * 16; x < w; x += 32) { g.fillStyle = `hsl(${12 + r() * 8},${48 + r() * 10}%,${36 + r() * 10}%)`; g.fillRect(x + 1, y + 1, 30, 14); } }));
MK.dome = (clip) => {
  const g = grp(), R = 2.35, H = 3.05, n = 9, prof = []; for (let i = 0; i <= n; i++) { const t = i / n, a = t * PI / 2; prof.push([R * Math.cos(a) * (1 - t * .18) + .02, H * Math.sin(a) * (1 + t * .04)]); } prof[n][0] = .5;
  const m = mat('#ffffff', { map: brick(), roughness: .9, side: THREE.DoubleSide, clippingPlanes: [clip] }), wm = mat('#f4efe6', { clippingPlanes: [clip] });
  const d = lathe(prof, m, 8); d.rotation.y = PI / 8; g.add(d);
  for (let k = 0; k < 8; k++) { const a = k * PI / 4; const p = prof.map(([r, y]) => [Math.cos(a) * r / Math.cos(PI / 8) * 1.01, y + .02, Math.sin(a) * r / Math.cos(PI / 8) * 1.01]); const t = tube(p, .07, wm, 30, 6); g.add(t); }
  g.add(at(mesh(new THREE.TorusGeometry(.55, .08, 6, 8).rotateX(PI / 2), wm), 0, H + .12, 0));
  return g;
};
MK.lantern = () => { const w = mat('#f4efe6'), g = grp(cyl(.42, .5, .7, w, 0, .35, 0, 8), at(mesh(new THREE.ConeGeometry(.42, .95, 8), w), 0, 1.17, 0), sph(.1, M.gold(), 0, 1.75, 0, 10)); for (let k = 0; k < 8; k++) { const a = k * PI / 4 + PI / 8; g.add(box(.12, .55, .12, w, Math.cos(a) * .52, .3, Math.sin(a) * .52)); } return g; };
X.def('florence', {
  title: 'เมืองฟลอเรนซ์', help: 'เลื่อนปีเพื่อดูโดมของมหาวิหารค่อย ๆ สูงขึ้น แตะป้ายสีเหลืองเพื่ออ่านเรื่องของแต่ละที่ ลากเพื่อหมุนรอบเมือง',
  build(S) {
    const s = M.day(S, { R: 18, pos: [12, 18, 9] }); s.add(M.sky('#5ea6dc', '#cfe5f1', '#efe0c0')); s.fog = new THREE.Fog('#dfe9ee', 40, 110);
    const pv = M.tex.stone().clone(); pv.repeat.set(12, 12); pv.needsUpdate = true; const gr = mesh(new THREE.CircleGeometry(60, 64).rotateX(-PI / 2), mat('#d8c7a6', { map: pv })); gr.castShadow = false; s.add(gr);
    /* มหาวิหาร: ส่วนกลางหันหน้าไปทาง +z โดมอยู่ด้านหลัง */
    const mb = mat('#fff', { map: marble() }), roof = mat('#a8442c'); const C = grp(box(3.4, 3.1, 7, mb, 0, 1.55, 2.6)); const sh = new THREE.Shape; sh.moveTo(-1.85, 0); sh.lineTo(0, 1.1); sh.lineTo(1.85, 0); C.add(at(mesh(new THREE.ExtrudeGeometry(sh, { depth: 7.1, bevelEnabled: false }), roof), 0, 3.1, -.95));
    C.add(box(4.2, 4.3, .5, mb, 0, 2.15, 6.2), at(mesh(new THREE.CylinderGeometry(.45, .45, .06, 24).rotateX(PI / 2), KT.glass('#5b88c4')), 0, 3.2, 6.47), box(1, 1.6, .06, M.dark(), 0, .8, 6.47));
    for (const x of [-1, 1]) C.add(box(1.6, 2.6, 2.8, mb, x * 2.4, 1.3, -1.2), at(mesh(new THREE.CylinderGeometry(1, 1, 2.6, 8, 1, false, 0, PI), mb), x * 2.4, 1.3, -2.6));
    C.add(cyl(2.55, 2.55, 2, mb, 0, 3.1 + 1, -2.4, 8)); C.children.at(-1).rotation.y = PI / 8; const base = 5.1;
    S.clip = new THREE.Plane(new V3(0, -1, 0), base); const dm = MK.dome(S.clip); at(dm, 0, base, -2.4); C.add(dm); S.lan = MK.lantern(); at(S.lan, 0, base + 3.17, -2.4); C.add(S.lan);
    s.add(C); S.domeBase = base;
    /* หอระฆังของจอตโต */
    const T = grp(box(1.3, 8.4, 1.3, mb, 0, 4.2, 0), box(1.5, .2, 1.5, mb, 0, 8.45, 0)); for (const y of [2.4, 4.4, 6.6]) for (const [x, z, r] of [[0, .66, 0], [.66, 0, PI / 2], [-.66, 0, -PI / 2]]) { const w = box(.34, .9, .04, M.dark(), x, y, z); w.rotation.y = r; T.add(w); } at(T, 3.4, 0, 5.4); s.add(T);
    /* หอศีลจุ่ม */
    const B = grp(cyl(1.5, 1.5, 2.6, mb, 0, 1.3, 0, 8), at(mesh(new THREE.ConeGeometry(1.7, 1, 8), mat('#d9d2c4')), 0, 3.1, 0), cyl(.3, .36, .5, mb, 0, 3.7, 0, 8)); B.children.forEach(c => c.rotation.y = PI / 8); at(B, 0, 0, 11); s.add(B);
    /* วังของตระกูลเมดิชีและบ้านเรือน */
    const pal = grp(box(4, 3.4, 3.2, mat('#fff', { map: M.tex.stone() }), 0, 1.7, 0), box(4.3, .25, 3.5, mat('#c9b48c'), 0, 3.5, 0)); for (let i = 0; i < 5; i++) for (const y of [1.2, 2.5]) pal.add(box(.36, .55, .06, M.dark(), -1.6 + i * .8, y, 1.62)); at(pal, -7.5, 0, 6.5, .5); s.add(pal);
    const R = rng(21), cols = ['#e9cf9c', '#f0dcb4', '#e2b98a', '#f3e4c8', '#d9a77a']; for (let i = 0; i < 16; i++) { const a = i / 16 * PI * 2 + .2, rr = 15 + R() * 3; if (Math.abs(a - 2.3) < .32) continue; const h = M.house(2.4 + R() * 1.2, 2.4 + R() * 1.8, 2.4, cols[i % 5], { n: 3 }); at(h, Math.cos(a) * rr, 0, Math.sin(a) * rr, -a + PI / 2); s.add(h); }
    /* โรงช่างศิลป์: ขาตั้งภาพและผู้ฝึกงาน */
    const shop = grp(box(3, 2.2, 2, mat('#fff', { map: M.tex.plaster() }), 0, 1.1, -.4), box(3.4, .12, 2.6, mat('#a8442c'), 0, 2.26, -.2)); const ea = grp(rod([0, 0, 0], [.1, 1.5, -.05], .03, M.wood()), rod([.6, 0, 0], [.5, 1.5, -.05], .03, M.wood()), rod([.3, 0, -.4], [.3, 1.4, -.05], .03, M.wood())); const cv = mesh(new THREE.PlaneGeometry(.75, .9), KT.paper(g => { g.fillStyle = '#7fb2d9'; g.fillRect(0, 0, 256, 160); g.fillStyle = '#9cb86a'; g.fillRect(0, 160, 256, 180); g.fillStyle = '#c0392b'; g.beginPath(); g.arc(128, 170, 46, 0, 7); g.fill(); g.fillStyle = '#e2b893'; g.beginPath(); g.arc(128, 100, 26, 0, 7); g.fill(); g.fillStyle = '#f2c84b'; g.beginPath(); g.arc(128, 96, 36, PI, 0); g.fill(); }), .3, 1.05, .04); ea.add(cv); at(ea, -.4, 0, 1, .2); shop.add(ea);
    const ap = KT.who({ cloth: '#3f6f9a', cloth2: '#d8c49a', hat: 'beret', hatc: '#7b2f24', arms: [[.3, -.1], [.1, .1]] }); at(ap, .9, 0, 1.1, PI + .5, 1.05); shop.add(ap); at(shop, 8, 0, 1, -1); s.add(shop);
    for (const [x, z, o] of [[-3, 9, { cloth: '#8e2430', robe: 1 }], [2.6, 9.6, { cloth: '#2d5a3d' }], [-5, 3, { cloth: '#5b4632', robe: 1, hat: 'coif' }], [5.6, 8, { cloth: '#3f5f8a', hat: 'beret', hatc: '#222' }]]) { const p = KT.who(o); at(p, x, 0, z, R() * 6); s.add(p); }
    for (const [x, z] of [[-11, -4], [11, -6], [-12, 2], [12, 5]]) { const t = M.tree(1.3, '#56703a'); at(t, x, 0, z); s.add(t); }
    S.y = 1436; S.anim = 0; S.L = S.label('', v3(0, 10.4, -2.4), { cls: 'big' });
    const P = (t, b) => () => X.card({ title: t, body: b });
    S.label('โดมของบรูเนลเลสกี', v3(-2.2, 8.2, -2.4), { cls: 'poi', fn: P('โดมของบรูเนลเลสกี', '<p>ฟีลิปโป บรูเนลเลสกี (Filippo Brunelleschi) เริ่มสร้างโดมของมหาวิหารฟลอเรนซ์ ค.ศ. 1420 และสร้างตัวโดมเสร็จ ค.ศ. 1436</p><ul><li>ปากโดมกว้างราว 45 เมตร กว้างเกินกว่าจะตั้งโครงไม้ค้ำจากพื้น</li><li>ใช้โดมสองชั้น ชั้นในหนา ชั้นนอกบางกว่า เบาลงแต่แข็งแรง</li><li>เรียงอิฐเป็นลายก้างปลา ให้อิฐที่เพิ่งก่อยึดกันเองได้</li><li>เขาออกแบบเครื่องยกของหนักที่ใช้วัวเดินหมุนด้วย</li></ul><p>นี่คือตัวอย่างของคนยุคเรอเนสซองส์ที่เรียนจากซากอาคารโรมันโบราณ แล้วคิดวิธีใหม่ด้วยคณิตศาสตร์และการทดลอง</p>') });
    S.label('หอระฆังของจอตโต', v3(3.4, 9.2, 5.4), { cls: 'poi', fn: P('หอระฆังของจอตโต', '<p>จอตโต (Giotto) จิตรกรคนสำคัญก่อนยุคเรอเนสซองส์ เริ่มออกแบบหอระฆังนี้ ค.ศ. 1334 ผิวอาคารประดับหินอ่อนสีขาว เขียว และชมพู</p><p>ภาพของจอตโตเริ่มทำให้คนในภาพดูมีน้ำหนักและอารมณ์เหมือนคนจริง ซึ่งเป็นทางให้จิตรกรรุ่นต่อมา</p>') });
    S.label('วังตระกูลเมดิชี', v3(-7.5, 4.6, 6.5), { cls: 'poi', fn: P('ตระกูลเมดิชี', '<p>ตระกูลเมดิชี (Medici) ร่ำรวยจากกิจการธนาคารที่มีสาขาในหลายเมืองของยุโรป แล้วใช้เงินอุปถัมภ์ศิลปินและนักปราชญ์</p><ul><li><b>โคซิโม เด เมดิชี</b> สนับสนุนการศึกษาผลงานกรีกและโรมัน</li><li><b>ลอเรนโซ เด เมดิชี</b> อุปถัมภ์ศิลปินรวมถึงไมเคิลแองเจโลตอนยังหนุ่ม</li></ul><p>เงินจากการค้าและธนาคารในเมืองอิตาลีจึงเป็นแรงหนุนสำคัญของยุคเรอเนสซองส์</p>') });
    S.label('โรงช่างศิลป์', v3(8, 3.2, 1), { cls: 'poi', fn: P('โรงช่างศิลป์ (bottega)', '<p>ศิลปินฝึกฝีมือในโรงช่างของครู เริ่มจากบดสี เตรียมแผ่นไม้ แล้วจึงได้วาดส่วนเล็ก ๆ ของภาพ</p><p>เลโอนาร์โด ดา วินชี ฝึกงานในโรงช่างของแวร์รอกกีโอ (Verrocchio) ที่ฟลอเรนซ์ ศิลปินยุคนี้ศึกษากายวิภาค แสงเงา และสัดส่วน เพื่อวาดคนและธรรมชาติให้เหมือนจริง</p>') });
    S.label('หอศีลจุ่ม', v3(0, 4.8, 11), { cls: 'city' });
    S.setY = y => { S.y = y; const p = clamp((y - 1420) / 16, 0, 1); S.clip.constant = S.domeBase + .02 + p * 3.25; S.lan.visible = y >= 1446; S.lan.scale.y = clamp((y - 1446) / 15, .05, 1); S.L.text(`ค.ศ. ${Math.round(y)}`); if (S.ro) S.ro.innerHTML = y < 1420 ? 'ยังไม่เริ่มสร้างโดม' : y < 1436 ? `กำลังสร้างโดม <b>${Math.round(p * 100)}%</b> ก่ออิฐจากขอบขึ้นไปทีละชั้น ไม่มีโครงไม้ค้ำจากพื้น` : y < 1446 ? '<b>ตัวโดมเสร็จ ค.ศ. 1436</b> ยังไม่มีตะเกียงบนยอด' : y < 1461 ? 'กำลังสร้างตะเกียงบนยอดโดม เริ่ม ค.ศ. 1446 ปีที่บรูเนลเลสกีเสียชีวิต' : '<b>ตะเกียงบนยอดเสร็จ ค.ศ. 1461</b> โดมนี้ยังเป็นโดมก่ออิฐที่ใหญ่ที่สุดในโลก'; X.tlDate && X.tlDate(y); };
    S.view = { target: [0, 3.6, 1], th: -.62, ph: 1.12, r: 25, min: 9, max: 46, phMin: .35, phMax: 1.48 }; S.panMax = 8; S.wide = 1.3;
    S.enter = a => { S.anim = 0; S.setY(a === 'build' ? 1420 : 1461); if (a === 'build') S.anim = 1; };
    S.dock = d => { S.rg = d.range('ปี ค.ศ.', 1418, 1461, 1, S.y, v => v, v => { S.anim = 0; S.setY(v); }); d.btn('ดูการสร้างโดม', () => { S.setY(1418); S.anim = 1; }, 'pri'); d.newRow(); S.ro = d.read(); S.setY(S.y); };
    S.update = dt => { if (S.anim) { const y = S.y + dt * 4.2; if (y >= 1461) { S.anim = 0; S.setY(1461); } else S.setY(y); S.rg && S.rg.set(Math.round(S.y)); } };
  }
});

/* ======================================================================
   1.2 ทัศนียภาพแบบจุดรวมสายตา
   ====================================================================== */
const painting = kind => KT.paper((g, w, h) => {
  if (kind === 'old') { g.fillStyle = '#e2b13c'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,240,180,.5)'; for (let i = 0; i < 60; i++) g.fillRect((i * 37) % w, (i * 53) % h, 6, 6); g.fillStyle = '#8e2430'; g.fillRect(90, 90, 76, 170); g.fillStyle = '#2f4f86'; g.fillRect(104, 120, 48, 140); g.fillStyle = '#e2b893'; g.beginPath(); g.arc(128, 74, 26, 0, 7); g.fill(); g.strokeStyle = '#fff3c0'; g.lineWidth = 6; g.beginPath(); g.arc(128, 74, 38, 0, 7); g.stroke(); for (const [x, y] of [[40, 250], [216, 250], [40, 140], [216, 140]]) { g.fillStyle = '#5b7a3e'; g.fillRect(x - 14, y - 30, 28, 60); g.fillStyle = '#e2b893'; g.beginPath(); g.arc(x, y - 40, 12, 0, 7); g.fill(); } g.fillStyle = '#7a4a2a'; g.fillRect(0, 300, w, 40); return; }
  const vx = 128, vy = 150; g.fillStyle = '#9fc6e6'; g.fillRect(0, 0, w, vy); g.fillStyle = '#d9c7a1'; g.fillRect(0, vy, w, h - vy); g.strokeStyle = '#7a5a3a'; g.lineWidth = 2; for (let i = -6; i <= 6; i++) { g.beginPath(); g.moveTo(vx + i * 60, h); g.lineTo(vx, vy); g.stroke(); } for (let k = 1; k < 9; k++) { const y = vy + (h - vy) * Math.pow(k / 9, 1.8); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  for (const [d, x] of [[1, 40], [1, 216], [.55, 74], [.55, 182], [.3, 98], [.3, 158]]) { const ht = 150 * d, y = vy + (h - vy) * d * .95; g.fillStyle = '#efe7d6'; g.fillRect(x - 6 * d, y - ht, 12 * d + 2, ht); }
  const fig = (x, y, s, c) => { g.fillStyle = c; g.fillRect(x - 10 * s, y - 50 * s, 20 * s, 50 * s); g.fillStyle = '#e2b893'; g.beginPath(); g.arc(x, y - 58 * s, 9 * s, 0, 7); g.fill(); };
  fig(90, 320, 2, '#8e2430'); fig(170, 250, 1.1, '#2f4f86'); fig(118, 205, .6, '#5b7a3e'); g.fillStyle = '#c0392b'; g.beginPath(); g.arc(vx, vy, 5, 0, 7); g.fill();
});
X.def('persp', {
  title: 'ทัศนียภาพแบบจุดรวมสายตา', help: 'กดยืนตรงจุดของจิตรกร แล้วเปิดเส้นนำสายตา จะเห็นเส้นขนานบนพื้นวิ่งไปรวมกันที่จุดเดียว เทียบภาพแบบยุคกลางกับยุคเรอเนสซองส์บนขาตั้งภาพได้',
  build(S) {
    const s = M.day(S, { R: 14, pos: [6, 14, 10], h: 1.8 }); s.background = new THREE.Color('#9fc6e6'); s.add(M.sky('#6aa9d8', '#cfe5f1', '#efe0c0'));
    const tile = once('chk', () => tx(256, 256, (g, w, h) => { for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.fillStyle = (x + y) % 2 ? '#7a4a2e' : '#efe6d2'; g.fillRect(x * 64, y * 64, 64, 64); } })); const tt = tile.clone(); tt.repeat.set(2, 6); tt.wrapS = tt.wrapT = THREE.RepeatWrapping; tt.needsUpdate = true;
    const fl = mesh(new THREE.PlaneGeometry(8, 24).rotateX(-PI / 2), mat('#fff', { map: tt })); fl.position.z = -4; fl.castShadow = false; s.add(fl); const out = mesh(new THREE.CircleGeometry(60, 40).rotateX(-PI / 2), mat('#b7c98a')); out.position.y = -.02; out.castShadow = false; s.add(out);
    const st = mat('#efe7d6'); const col = () => grp(lathe([[.3, 0], [.3, .2], [.2, .3], [.17, 2.9], [.26, 3.05], [.3, 3.2]], st, 18));
    for (let i = 0; i < 7; i++) for (const x of [-3.6, 3.6]) { const c = col(); at(c, x, 0, 7 - i * 3.5); s.add(c); }
    for (const x of [-3.6, 3.6]) s.add(box(.5, .4, 24, st, x, 3.4, -4)); s.add(box(8, .4, .5, st, 0, 3.4, -16)); const bw = grp(box(3, 3.2, .4, st, -2.5, 1.6, -16), box(3, 3.2, .4, st, 2.5, 1.6, -16)); s.add(bw);
    /* ขาตั้งภาพ */
    const ea = grp(rod([-.45, 0, 0], [-.3, 2.1, -.1], .04, M.wood()), rod([.45, 0, 0], [.3, 2.1, -.1], .04, M.wood()), rod([0, 0, -.6], [0, 2, -.1], .04, M.wood()), box(1.2, .06, .12, M.wood(), 0, .95, .02)); S.pm = { old: painting('old'), new: painting('new') }; S.cv = mesh(new THREE.PlaneGeometry(1.1, 1.45), S.pm.new, 0, 1.72, .05); S.cv.castShadow = false; ea.add(S.cv); at(ea, 5.6, 0, 7.6, -.5); s.add(ea);
    const ar = KT.who({ cloth: '#5b4632', cloth2: '#c9b58c', hat: 'beret', hatc: '#2a2a2a', arms: [[.3, -.1], [.1, .1]] }); at(ar, 6.6, 0, 8.6, PI + .9, 1.05); s.add(ar);
    /* เส้นนำสายตา วาดทับทุกอย่าง จะได้เห็นแม้อยู่หลังเสา */
    const lm = new THREE.MeshBasicMaterial({ color: '#d9312b', transparent: true, opacity: .85, depthTest: false }), E = 1.6, F = -400; S.ln = grp(); for (const [x, y] of [[-4, .02], [-2, .02], [0, .02], [2, .02], [4, .02], [-3.6, 3.6], [3.6, 3.6], [-3.6, 3.2], [3.6, 3.2]]) { const q = rod([x, y, 8], [x, y, F], .035, lm); q.renderOrder = 9; q.castShadow = false; q.frustumCulled = false; S.ln.add(q); }
    S.hz = rod([-600, E, F], [600, E, F], 1.2, new THREE.MeshBasicMaterial({ color: '#2f6fae', depthTest: false, transparent: true, opacity: .8 })); S.hz.renderOrder = 9; S.hz.castShadow = false;
    S.vp = mesh(new THREE.SphereGeometry(3.2, 16, 10), new THREE.MeshBasicMaterial({ color: '#d9312b', depthTest: false }), 0, E, F); S.vp.renderOrder = 10; s.add(S.ln, S.hz, S.vp);
    S.L1 = S.label('จุดรวมสายตา', S.vp, { cls: 'poi', dy: 8, fn: () => X.card({ title: 'จุดรวมสายตา (vanishing point)', body: '<p>เส้นที่ขนานกันจริง เช่น ขอบกระเบื้องและแนวเสา จะดูเหมือนวิ่งไปรวมกันที่จุดเดียวบนเส้นระดับสายตา</p><p>จิตรกรยุคเรอเนสซองส์ใช้หลักนี้วาดภาพบนพื้นแบนให้ดูลึกเหมือนมองผ่านหน้าต่าง ของที่อยู่ไกลจึงวาดเล็กลงตามระยะ ไม่ใช่ตามความสำคัญ</p>' }) });
    S.L2 = S.label('เส้นระดับสายตา', v3(-12, E, -30), { cls: 'city' });
    S.label('ขาตั้งภาพ', v3(5.6, 2.8, 7.6), { cls: 'poi', fn: () => X.card({ title: 'เทียบภาพสองแบบ', body: `${vs('ภาพแบบยุคกลาง', ['พื้นหลังสีทอง ไม่บอกสถานที่', 'คนสำคัญวาดตัวใหญ่ที่สุด', 'ไม่มีความลึก ทุกอย่างอยู่ระนาบเดียว'], 'ภาพแบบเรอเนสซองส์', ['มีพื้น เสา และฟ้า เหมือนสถานที่จริง', 'ของไกลวาดเล็กลงตามระยะ', 'เส้นขนานวิ่งไปรวมที่จุดรวมสายตา'])}`, actions: [['ดูภาพยุคกลาง', () => S.pick2('old')], ['ดูภาพเรอเนสซองส์', () => S.pick2('new')]] }) });
    S.pick2 = k => { S.cv.material = S.pm[k]; S.sg && S.sg.set(k); };
    S.eye = on => { S.atEye = on; rig.set(on ? { target: [0, E, -6], th: 0, ph: PI / 2, r: 13.5, min: 6, max: 20, phMin: PI / 2 - .25, phMax: PI / 2 + .1 } : S.view); S.eb && S.eb.set(on); };
    S.lines = on => { S.ln.visible = S.hz.visible = S.vp.visible = on; S.L1.on = S.L2.on = on; S.lb && S.lb.set(on); };
    S.view = { target: [0, 1.6, -1], th: .9, ph: 1.1, r: 17, min: 6, max: 30, phMin: .3, phMax: 1.5 }; S.wide = 1.1;
    S.enter = () => { S.lines(false); S.atEye = false; S.pick2('new'); };
    S.dock = d => { S.eb = d.toggle('ยืนตรงจุดของจิตรกร', S.atEye, v => S.eye(v)); S.lb = d.toggle('เส้นนำสายตา', S.ln.visible, v => S.lines(v)); d.newRow(); S.sg = d.seg('ภาพบนขาตั้ง', [['old', 'ยุคกลาง'], ['new', 'เรอเนสซองส์']], S.cv.material === S.pm.old ? 'old' : 'new', v => S.pick2(v)); };
  }
});

/* ======================================================================
   2.1 ระบบสุริยะ: โลกเป็นศูนย์กลาง ดวงอาทิตย์เป็นศูนย์กลาง และวงรีของเคปเลอร์
   ====================================================================== */
/* a = ระยะห่างเฉลี่ยจากดวงอาทิตย์ (หน่วยดาราศาสตร์) P = คาบโคจร (ปี) e = ความรี */
const PL = [['mer', 'ดาวพุธ', .387, .241, .206, '#b7a99a', .2, 1.2], ['ven', 'ดาวศุกร์', .723, .615, .007, '#e8cf8f', .3, 2.6], ['ear', 'โลก', 1, 1, .017, '#4f8fd0', .32, 0], ['mar', 'ดาวอังคาร', 1.524, 1.881, .093, '#d0603a', .27, 4.1], ['jup', 'ดาวพฤหัสบดี', 5.203, 11.86, .049, '#d9b48a', .55, 2.1]];
const AU = 2.2;
const kep = (a, e, P, t, w0) => { const Mn = 2 * PI * t / P + w0; let E = Mn; for (let i = 0; i < 8; i++) E -= (E - e * Math.sin(E) - Mn) / (1 - e * Math.cos(E)); return [a * (Math.cos(E) - e), a * Math.sqrt(1 - e * e) * Math.sin(E)]; };
X.def('cosmos', {
  title: 'ใครอยู่กลางจักรวาล', help: 'สลับแบบจำลอง แล้วดูเส้นทางของดาวอังคารเมื่อมองจากโลก ดาวเคราะห์วาดใหญ่กว่าจริงมาก ระยะห่างใช้สัดส่วนจริง',
  build(S) {
    const s = S.scene = new THREE.Scene(); s.background = new THREE.Color('#070b18'); s.add(MK.stars(1600, 220), new THREE.AmbientLight('#8090b0', .35)); const sl = new THREE.PointLight('#fff2d6', 900, 0, 1.6); s.add(sl); S.sl = sl;
    const sun = grp(sph(.62, glow('#ffd36a', 1.4), 0, 0, 0, 32), mesh(new THREE.SphereGeometry(.9, 24, 16), new THREE.MeshBasicMaterial({ color: '#ffb340', transparent: true, opacity: .25, depthWrite: false }))); s.add(sun); S.sun = sun;
    const sys = grp(); s.add(sys); S.sys = sys; S.P = PL.map(([k, n, a, P, e, c, r, w]) => { const t = k === 'ear' ? MK.earthTex() : k === 'jup' ? MK.skin('jupb', bands(['#e6d2b0', '#c49a6c', '#efe0c6', '#b88458', '#e9d6b6', '#c9a27a', '#f0e2c8', '#b98a5e'])) : null; const m = MK.planet(k, r, t, t ? {} : { color: c }); const o = { k, n, a, P, e, w, m, orb: MK.ring(a * AU, '#9fb4d8', .32) }; sys.add(m, o.orb); o.L = S.label(n, m, { cls: 'city', dy: r + .25 }); return o; });
    S.E = S.P[2]; S.M = S.P[3];
    /* วงหลักและวงย่อยของดาวอังคารในแบบของปโตเลมี */
    S.def = MK.ring(1.524 * AU, '#ffcf6b', .8); S.epi = MK.ring(AU, '#ff8f6b', .8); S.cen = sph(.07, glow('#ffcf6b'), 0, 0, 0, 10); s.add(S.def, S.epi, S.cen);
    /* ทิศที่เห็นดาวอังคารบนท้องฟ้า: จุดบนวงฟ้ารอบโลก */
    S.skyR = 8; S.skyRing = MK.ring(S.skyR, '#8fd0ff', .35); s.add(S.skyRing); S.dot = sph(.16, glow('#ff6b4a', 1.3), 0, 0, 0, 12); s.add(S.dot); S.tr = MK.trail(900, '#ff7a55'); S.tr2 = MK.trail(1400, '#ff9a6b', .7); s.add(S.tr, S.tr2); S.sight = MK.trail(2, '#ffd9c9', .45); s.add(S.sight);
    /* พื้นที่ที่กวาดได้ในเวลาเท่ากัน (กฎข้อ 2 ของเคปเลอร์) */
    S.fan = [0, 1].map(i => { const m = mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: i ? '#6bc4ff' : '#ffcf6b', transparent: true, opacity: .45, side: THREE.DoubleSide, depthWrite: false })); m.castShadow = false; s.add(m); return m; });
    S.mode = 'helio'; S.t = 0; S.sp = .25; S.run = 1; S.mx = 0; S.ex = 0; S.pd = null; S.bk = 0;
    S.pos = (o, t) => { const e = S.mode === 'kep' ? (o === S.M ? S.ex : o.e) : 0, [x, y] = kep(o.a * AU, e, o.P, t, o.w); return v3(x, 0, -y); };
    S.fans = () => { const e = S.ex, a = 1.524 * AU; S.fan.forEach((f, i) => { const c = i ? PI : 0, p = [0, 0, 0]; for (let k = 0; k <= 24; k++) { const Mn = c - .35 + k / 24 * .7; let E = Mn; for (let j = 0; j < 8; j++) E -= (E - e * Math.sin(E) - Mn) / (1 - e * Math.cos(E)); p.push(a * (Math.cos(E) - e), 0, -a * Math.sqrt(1 - e * e) * Math.sin(E)); } const ix = []; for (let k = 1; k <= 24; k++) ix.push(0, k, k + 1); f.geometry.dispose(); f.geometry = new THREE.BufferGeometry(); f.geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); f.geometry.setIndex(ix); f.visible = S.mode === 'kep'; }); const sc = (o, e) => { const b = o.a * AU * Math.sqrt(1 - e * e); o.orb.scale.set(1, 1, b / (o.a * AU)); o.orb.position.x = -o.a * AU * e; }; S.P.forEach(o => S.mode === 'kep' ? sc(o, o === S.M ? S.ex : o.e) : (o.orb.scale.set(1, 1, 1), o.orb.position.x = 0)); };
    S.setMode = m => { S.mode = m; S.tr.clear(); S.tr2.clear(); S.pd = null; if (m === 'kep' && !S.ex) S.ex = .093; S.fans(); S.sg && S.sg.set(m); S.ui(); const c = { geo: ['แบบโลกเป็นศูนย์กลาง', '<p>ปโตเลมี (Ptolemy) นักดาราศาสตร์ที่เมืองอเล็กซานเดรีย ราว ค.ศ. 150 เสนอว่าโลกอยู่นิ่งตรงกลาง ดวงอาทิตย์และดาวเคราะห์โคจรรอบโลก</p><p>เพื่ออธิบายว่าบางช่วงดาวอังคารดูเหมือนเดินถอยหลัง เขาให้ดาวเคราะห์วิ่งบน<b>วงย่อย</b> (epicycle) ที่หมุนอยู่บน<b>วงหลัก</b> (deferent) อีกที แบบนี้ใช้ทำนายตำแหน่งดาวได้ดีจนยุโรปใช้นานราว 1,400 ปี</p>'], helio: ['แบบดวงอาทิตย์เป็นศูนย์กลาง', '<p>นิโคเลาส์ โคเปอร์นิคัส (Copernicus) ชาวโปแลนด์ พิมพ์หนังสือเรื่องการหมุนของทรงกลมฟ้า ค.ศ. 1543 เสนอว่าโลกและดาวเคราะห์โคจรรอบดวงอาทิตย์</p><p>การเดินถอยหลังของดาวอังคารอธิบายได้ง่ายขึ้นมาก เพราะโลกวงในวิ่งเร็วกว่าแล้วแซงดาวอังคาร เหมือนรถที่แซงอีกคันแล้วเห็นคันนั้นถอยไปข้างหลัง</p>'], kep: ['วงโคจรเป็นวงรี', '<p>โยฮันเนส เคปเลอร์ (Kepler) ใช้ข้อมูลตำแหน่งดาวอังคารที่ทีโค บราห์ (Tycho Brahe) บันทึกไว้ละเอียดมาก แล้วพิมพ์ผลงาน ค.ศ. 1609 ว่า</p><ol><li>ดาวเคราะห์โคจรเป็น<b>วงรี</b> ดวงอาทิตย์อยู่ที่จุดโฟกัสหนึ่ง</li><li>เส้นจากดวงอาทิตย์ถึงดาวเคราะห์<b>กวาดพื้นที่เท่ากันในเวลาเท่ากัน</b> ใกล้ดวงอาทิตย์จึงวิ่งเร็ว ไกลจึงวิ่งช้า</li></ol><p>พื้นที่สีเหลืองและสีฟ้าใช้เวลาเท่ากัน ลองดูว่าขนาดเท่ากันไหม</p>'] }[m]; X.card({ title: c[0], body: c[1] }); };
    S.ui = () => { const g = S.mode === 'geo'; S.def.visible = S.epi.visible = S.cen.visible = g; if (S.exr) S.exr.hidden = S.mode !== 'kep'; };
    S.view = { target: [0, 0, 0], th: .2, ph: .7, r: 15, min: 5, max: 60, phMin: .02, phMax: 1.45 }; S.wide = 1.4; S.fov = 46;
    S.enter = a => { S.t = 0; S.setMode(a || 'helio'); X.card(); };
    S.dock = d => { S.sg = d.seg('แบบจำลอง', [['geo', 'โลกเป็นศูนย์กลาง'], ['helio', 'ดวงอาทิตย์เป็นศูนย์กลาง'], ['kep', 'วงรี (เคปเลอร์)']], S.mode, v => S.setMode(v)); d.newRow(); d.range('ความเร็ว', .05, 1, .05, S.sp, v => v < .2 ? 'ช้า' : v < .6 ? 'กลาง' : 'เร็ว', v => S.sp = v); S.pb = d.toggle('หยุดชั่วคราว', !S.run, v => S.run = !v); d.btn('ล้างเส้น', () => { S.tr.clear(); S.tr2.clear(); }); S.exr = d.range('ความรีดาวอังคาร', .093, .6, .01, S.ex || .093, v => v < .1 ? 'จริง 0.09' : v.toFixed(2) + ' (ขยาย)', v => { S.ex = v; S.fans(); S.tr.clear(); }); d.newRow(); S.ro = d.read(); S.ui(); };
    const tmp = new V3;
    S.update = dt => {
      if (S.run) S.t += dt * S.sp; const t = S.t; S.mx += ((S.mode === 'geo' ? 1 : 0) - S.mx) * (1 - Math.exp(-dt * 3));
      const E = S.pos(S.E, t), Mp = S.pos(S.M, t), off = E.clone().multiplyScalar(-S.mx); S.sun.position.copy(off); S.sl.position.copy(off);
      S.P.forEach(o => { o.m.position.copy(S.pos(o, t)).add(off); o.orb.parent && (o.orb.position.z = off.z, o.orb.position.x = (S.mode === 'kep' ? -o.a * AU * (o === S.M ? S.ex : o.e) : 0) + off.x); o.m.rotation.y += dt * 2; });
      S.fan.forEach(f => f.position.copy(off));
      const eW = S.E.m.position, mW = S.M.m.position; if (S.mode === 'geo') { S.def.position.copy(eW); S.cen.position.copy(eW).add(Mp); S.epi.position.copy(S.cen.position); }
      tmp.copy(mW).sub(eW).setY(0).normalize(); S.dot.position.copy(eW).addScaledVector(tmp, S.skyR); S.skyRing.position.copy(eW); S.tr.position.copy(eW); S.sight.clear(); S.sight.push(eW); S.sight.push(S.dot.position);
      const ang = Math.atan2(-tmp.z, tmp.x); if (S.pd != null && S.run) { let d = ang - S.pd; if (d > PI) d -= 2 * PI; if (d < -PI) d += 2 * PI; S.bk = d < 0 ? 1 : 0; } S.pd = ang;
      if (S.run && S.sp) { if (S.mode === 'geo') S.tr2.push(mW.clone()); S.tr.push(tmp.clone().multiplyScalar(S.skyR).setY(.02)); }
      if (S.ro) S.ro.innerHTML = `ผ่านไป <b>${t.toFixed(1)}</b> ปี · ดาวอังคารบนท้องฟ้า${S.bk ? '<b class="warn"> ดูเหมือนเดินถอยหลัง</b> เพราะโลกกำลังแซง' : ' เดินไปทางเดิม'}`;
    };
  }
});

/* ======================================================================
   2.2 มองผ่านกล้องโทรทรรศน์ของกาลิเลโอ
   ====================================================================== */
/* คาบโคจร (วัน) และระยะห่างจากดาวพฤหัสบดี (เท่าของรัศมีดาวพฤหัสบดี) */
const GM4 = [['ไอโอ', 1.769, 5.9, 0.4], ['ยูโรปา', 3.551, 9.4, 2.1], ['แกนิมีด', 7.155, 15, 4.4], ['คัลลิสโต', 16.689, 26.4, 1.3]];
MK.scope = () => { const lea = mat('#7a3e22', { roughness: .7 }), g = grp(), tb = grp(cyl(.075, .09, 1.6, lea, 0, 0, 0, 20), cyl(.1, .1, .12, M.gold(), 0, .78, 0, 20), cyl(.06, .06, .1, M.gold(), 0, -.82, 0, 16)); for (const y of [-.4, .1, .5]) tb.add(cyl(.095, .095, .04, M.gold(), 0, y, 0, 20)); tb.rotation.z = -1.05; tb.position.set(0, 1.45, 0); g.add(tb, rod([0, 0, 0], [0, 1.35, 0], .035, M.wood()), rod([0, 0, 0], [.45, 0, .3], .03, M.wood()), rod([0, 0, 0], [-.45, 0, .3], .03, M.wood()), rod([0, 0, 0], [0, 0, -.5], .03, M.wood())); g.children.slice(1).forEach(r => r.position.y += .02); const tp = grp(rod([0, 0, 0], [.32, -1.3, .25], .03, M.wood()), rod([0, 0, 0], [-.32, -1.3, .25], .03, M.wood()), rod([0, 0, 0], [0, -1.3, -.38], .03, M.wood())); tp.position.y = 1.35; g.children.splice(1, 4); g.add(tp, sph(.06, M.brass(), 0, 1.38, 0, 12)); g.tube = tb; return g; };
X.def('scope', {
  title: 'มองผ่านกล้องของกาลิเลโอ', help: 'เลือกสิ่งที่จะส่องดู แล้วเลื่อนคืนหรือวันเพื่อดูว่าเปลี่ยนไปอย่างไร หมุนกล้องจากด้านบนดาวพฤหัสบดีได้ จะเห็นว่าดวงจันทร์โคจรเป็นวง',
  build(S) {
    const s = S.scene = new THREE.Scene(); s.background = new THREE.Color('#0b1430'); s.add(MK.stars(1800, 380, 7), new THREE.HemisphereLight('#6d7fb0', '#2a2030', .9)); S.L = new THREE.DirectionalLight('#fff4e0', 3.2); s.add(S.L, S.L.target);
    /* ระเบียงที่เมืองปาดัว */
    const bal = grp(mesh(new THREE.BoxGeometry(8, .3, 6), mat('#fff', { map: M.tex.stone() }), 0, -.15, 0)); for (let i = 0; i < 13; i++) bal.add(at(lathe([[.1, 0], [.13, .2], [.08, .45], [.12, .65], [.1, .8]], mat('#d8cdb8'), 12), -3.6 + i * .6, 0, -2.8)); bal.add(box(8, .14, .3, mat('#d8cdb8'), 0, .87, -2.8)); s.add(bal); const lamp = new THREE.PointLight('#ffb35a', 6, 9, 1.5); lamp.position.set(-2.4, 1.6, 1.2); s.add(lamp, at(KT.candle(.4), -2.4, .95, 1.2), at(KT.table(1.4, .9, .9), -2.4, 0, 1.2));
    S.T = MK.scope(); at(S.T, .3, 0, .2, .6); s.add(S.T); const gal = KT.who({ robe: 1, cloth: '#2d2a2e', cloth2: '#5b4632', beard: 1, arms: [[.36, .25], [.3, .2]] }); at(gal, -.75, 0, .75, -.45, 1.15); s.add(gal);
    /* เป้าหมายบนท้องฟ้า วางไกลกันคนละทิศ */
    const F = 300; S.tg = { moon: v3(0, 60, -F), jup: v3(F, 70, 0), ven: v3(-F, 40, 0) };
    S.moon = MK.planet('moon', 7, MK.moonTex(), { bumpMap: MK.moonTex(), bumpScale: 2.5 }); S.moon.position.copy(S.tg.moon); s.add(S.moon);
    S.jup = MK.planet('jup', 2, MK.skin('jupb', bands(['#e6d2b0', '#c49a6c', '#efe0c6', '#b88458', '#e9d6b6', '#c9a27a', '#f0e2c8', '#b98a5e']))); S.jup.position.copy(S.tg.jup); s.add(S.jup);
    S.gm = GM4.map(([n, P, d, w]) => { const m = sph(.32, mat('#f1ead6'), 0, 0, 0, 14); s.add(m); const o = { n, P, d: 2.6 + d * .5, w, m, orb: MK.ring(2.6 + d * .5, '#9fb4d8', .3) }; o.orb.position.copy(S.tg.jup); s.add(o.orb); o.L = S.label(n, m, { cls: 'city', dy: .45 }); return o; });
    S.ven = MK.planet('ven', 1, null, { color: '#f3e3b8' }); S.ven.position.copy(S.tg.ven); s.add(S.ven);
    S.eyeEl = el('div', 'eyep'); S.eyeEl.hidden = true;
    S.day = 1; S.vd = 0; S.mph = 7; S.k = 'scope'; S.play = 0;
    const tmp = new V3;
    S.setK = k => { S.k = k; S.sg && S.sg.set(k); S.eyeEl.hidden = k === 'scope'; S.gm.forEach(o => o.L.on = k === 'jup'); const T = S.tg[k]; if (k === 'scope') { rig.set(S.view); S.wide = 1.1; } else { const dir = T.clone().normalize(), th = Math.atan2(dir.x, dir.z) + PI, r = { moon: 30, jup: 30, ven: 9 }[k]; rig.set({ target: T, th, ph: PI / 2 - .02, r, min: r * .4, max: r * 1.6, phMin: .05, phMax: PI - .05 }); S.wide = k === 'jup' ? 1.9 : 1.1; } X.resize(); S.rows(); S.info(); };
    S.info = () => { const c = { moon: ['ดวงจันทร์มีภูเขาและหลุม', '<p>กาลิเลโอเห็นแนวแบ่งมืดสว่างบนดวงจันทร์ขรุขระ มีจุดสว่างโผล่ในเขตมืด เขาสรุปว่าเป็นยอดเขาที่รับแสงก่อน ดวงจันทร์จึงไม่ใช่ทรงกลมเรียบสมบูรณ์อย่างที่คนเชื่อกันมาตั้งแต่สมัยอริสโตเติล</p><p>เขาพิมพ์สิ่งที่เห็นในหนังสือ <i>ผู้นำสารจากดวงดาว</i> (Sidereus Nuncius) ค.ศ. 1610</p>'], jup: ['ดวงจันทร์สี่ดวงของดาวพฤหัสบดี', '<p>คืนวันที่ 7 มกราคม ค.ศ. 1610 กาลิเลโอเห็น "ดาวดวงเล็ก" ข้างดาวพฤหัสบดี และตำแหน่งเปลี่ยนไปทุกคืน เขาสรุปว่าเป็นดวงจันทร์ที่โคจรรอบดาวพฤหัสบดี</p><p>หลักฐานนี้บอกว่า<b>ไม่ใช่ทุกอย่างโคจรรอบโลก</b> แบบโลกเป็นศูนย์กลางจึงเริ่มสั่นคลอน</p><p class="sm">ตำแหน่งในฉากเป็นแบบจำลองตามคาบโคจรจริง ระยะห่างย่อให้พอดีจอ</p>'], ven: ['ดาวศุกร์มีเฟส', '<p>ปลาย ค.ศ. 1610 กาลิเลโอเห็นดาวศุกร์มีข้างขึ้นข้างแรมครบทุกแบบเหมือนดวงจันทร์ และตอนเป็นเสี้ยวจะดูใหญ่กว่าตอนเต็มดวงมาก</p><p>ถ้าดาวศุกร์โคจรรอบโลกตามแบบของปโตเลมี จะไม่มีทางเห็นเต็มดวงแบบนี้ แต่ถ้าโคจรรอบดวงอาทิตย์จะเห็นได้ครบ นี่จึงเป็นหลักฐานสนับสนุนโคเปอร์นิคัส</p>'], scope: ['กล้องโทรทรรศน์ของกาลิเลโอ', '<p>ค.ศ. 1609 กาลิเลโอ กาลิเลอี ได้ข่าวว่ามีคนในเนเธอร์แลนด์ทำกล้องส่องทางไกล เขาจึงฝนเลนส์และสร้างกล้องเอง จนขยายได้ราว 20 เท่า แล้วหันขึ้นส่องท้องฟ้า</p><p>กล้องใช้เลนส์นูนด้านหน้าและเลนส์เว้าที่ตา เห็นภาพตั้งตรง แต่มองเห็นได้แคบมาก</p>'] }[S.k]; X.card({ title: c[0], body: c[1] }); };
    S.rows = () => { if (!X.dock || !S.r2) return; S.r2.innerHTML = ''; const d = X.dock; d.row = S.r2; if (S.k === 'jup') { S.rg = d.range('คืนที่', 1, 30, 1, S.day, v => v, v => { S.day = v; S.play = 0; S.pt && S.pt.set(false); }); S.pt = d.toggle('เล่นต่อเนื่อง', !!S.play, v => S.play = v); } else if (S.k === 'ven') { S.rg = d.range('วันที่', 0, 584, 4, S.vd, v => `${v} วัน`, v => { S.vd = v; S.play = 0; S.pt && S.pt.set(false); }); S.pt = d.toggle('เล่นต่อเนื่อง', !!S.play, v => S.play = v); } else if (S.k === 'moon') S.rg = d.range('ข้างขึ้น', 3, 14, 1, S.mph, v => `${v} ค่ำ`, v => S.mph = v); else S.rg = null; };
    S.view = { target: [0, 1.4, 0], th: 2.4, ph: 1.3, r: 6.5, min: 3, max: 12, phMin: .5, phMax: 1.55 }; S.wide = 1.1;
    S.enter = a => { $('#gl').after(S.eyeEl); S.setK(a || 'scope'); };
    S.exit = () => { S.eyeEl.remove(); S.wide = 1.1; };
    S.dock = d => { S.sg = d.seg('ส่องดู', [['scope', 'กล้อง'], ['moon', 'ดวงจันทร์'], ['jup', 'ดาวพฤหัสบดี'], ['ven', 'ดาวศุกร์']], S.k, v => { S.play = 0; S.setK(v); }); d.newRow(); S.r2 = d.row; S.rows(); d.newRow(); S.ro = d.read(); };
    S.update = dt => {
      if (S.play) { if (S.k === 'jup') { S.day += dt * 1.2; if (S.day > 30) S.day = 1; S.rg && S.rg.set(Math.floor(S.day)); } if (S.k === 'ven') { S.vd = (S.vd + dt * 40) % 584; S.rg && S.rg.set(Math.round(S.vd / 4) * 4); } }
      const J = S.tg.jup; S.gm.forEach(o => { const a = 2 * PI * (S.day - 1) / o.P + o.w; o.m.position.set(J.x + Math.cos(a) * o.d, J.y, J.z + Math.sin(a) * o.d); }); S.jup.rotation.y += dt * .05;
      /* แสงอาทิตย์ส่องเป้าหมายตามทิศจริง */
      const cam = X.cam.position, T = S.tg[S.k] || S.tg.moon; tmp.copy(cam).sub(T).normalize(); let txt = '';
      if (S.k === 'moon') { const ph = (S.mph / 29.53) * 2 * PI, a = PI - ph; S.L.target = S.moon; S.L.position.copy(T).add(tmp.clone().applyAxisAngle(new V3(0, 1, 0), a).multiplyScalar(80)); txt = `ข้างขึ้น ${S.mph} ค่ำ · ดูเส้นแบ่งมืดสว่าง จะเห็นขอบขรุขระจากภูเขาและหลุม`; }
      else if (S.k === 'ven') { const tE = S.vd / 365.25, Vg = [.723 * Math.cos(2 * PI * S.vd / 224.7 + PI), .723 * Math.sin(2 * PI * S.vd / 224.7 + PI)], Eg = [Math.cos(2 * PI * tE), Math.sin(2 * PI * tE)], toS = [-Vg[0], -Vg[1]], toE = [Eg[0] - Vg[0], Eg[1] - Vg[1]], dE = Math.hypot(...toE), ph = Math.acos(clamp((toS[0] * toE[0] + toS[1] * toE[1]) / (.723 * dE), -1, 1)), cr = toS[0] * toE[1] - toS[1] * toE[0]; S.ven.scale.setScalar(.6 / dE); S.L.target = S.ven; S.L.position.copy(T).add(tmp.clone().applyAxisAngle(new V3(0, 1, 0), (cr > 0 ? 1 : -1) * ph).multiplyScalar(60)); const lit = (1 + Math.cos(ph)) / 2; txt = `ห่างจากโลก <b>${dE.toFixed(2)}</b> หน่วยดาราศาสตร์ · สว่าง ${Math.round(lit * 100)}% ${lit > .85 ? '(เกือบเต็มดวง ดูเล็ก เพราะอยู่ฟากไกลของดวงอาทิตย์)' : lit < .25 ? '(เป็นเสี้ยว ดูใหญ่ เพราะอยู่ใกล้โลก)' : ''}`; }
      else if (S.k === 'jup') { S.L.target = S.jup; S.L.position.copy(T).add(tmp.clone().multiplyScalar(80)).add(v3(0, 20, 0)); txt = `คืนที่ <b>${Math.floor(S.day)}</b> · ดวงจันทร์ใกล้ที่สุดคือไอโอ วนครบรอบใน 1.8 วัน ไกลที่สุดคือคัลลิสโต 16.7 วัน`; }
      else { S.L.target = S.T; S.L.position.set(5, 8, 5); txt = 'คืนหนึ่งที่เมืองปาดัว ค.ศ. 1610 เลือกสิ่งที่จะส่องดูได้ด้านบน'; }
      if (S.ro) S.ro.innerHTML = txt;
    };
  }
});

/* ======================================================================
   2.3 ปืนใหญ่ของนิวตัน: ตกลงพื้นหรือโคจร
   ====================================================================== */
X.def('gravity', {
  title: 'แอปเปิลกับดวงจันทร์', help: 'เลือกความเร็วแล้วกดยิงจากยอดเขา ลูกปืนจะตกลงพื้น โคจรรอบโลก หรือหลุดออกไป ขนาดโลกและภูเขาวาดเกินจริงให้ดูง่าย',
  build(S) {
    const s = S.scene = new THREE.Scene(); s.background = new THREE.Color('#081024'); s.add(MK.stars(1400, 200, 9), new THREE.AmbientLight('#8fa0c8', .5)); const L = new THREE.DirectionalLight('#fff2dc', 3); L.position.set(20, 14, 18); s.add(L);
    const R0 = 3; const ea = MK.planet('ear2', R0, MK.earthTex()); s.add(ea); S.ea = ea; const mt = mesh(new THREE.ConeGeometry(.55, .9, 18), mat('#7d6b55', { flatShading: true }), 0, R0 + .35, 0); s.add(mt); const cn = grp(cyl(.07, .09, .55, M.iron(), 0, 0, 0, 14)); cn.children[0].rotation.z = PI / 2; at(cn, .15, R0 + .9, 0); s.add(cn);
    const tr = M.tree(.32, '#4f7a36'); tr.position.set(0, 0, 0); const tg = grp(tr); tg.rotation.x = PI / 2.4; tg.children[0].position.y = R0 - .02; s.add(tg); S.apple = sph(.06, mat('#c8301c', { roughness: .3 }), 0, 0, 0, 12); tg.add(S.apple); S.ay = 0;
    S.mn = sph(.5, mat('#c9c4b8'), 0, 0, 0, 24); s.add(S.mn, MK.ring(14, '#9fb4d8', .25)); S.mA = 0;
    S.ball = sph(.09, glow('#ffd36a', 1.2), 0, 0, 0, 12); s.add(S.ball); S.tr = MK.trail(3000, '#ffd36a'); s.add(S.tr); S.trs = [];
    const GM = 16, rL = R0 + .92, vc = Math.sqrt(GM / rL), ve = Math.sqrt(2 * GM / rL); S.kms = 7; S.st = null;
    S.fire = () => { if (S.st) { S.trs.push(S.tr); S.tr = MK.trail(3000, '#ffd36a'); s.add(S.tr); if (S.trs.length > 3) { const o = S.trs.shift(); s.remove(o); o.geometry.dispose(); } } const v = vc * S.kms / 7.9; S.st = { p: v3(.4, rL, 0), v: v3(v, 0, 0), a: 0, done: '' }; S.ball.visible = true; S.tr.clear(); S.tr.push(S.st.p); S.msg(''); };
    S.msg = m => { if (S.ro) S.ro.innerHTML = `ความเร็วที่ยิง <b>${S.kms.toFixed(1)}</b> กม./วินาที · ${m || (S.kms < 7.9 ? 'ช้ากว่า 7.9 จะตกกลับลงพื้น ยิ่งเร็วยิ่งตกไกล' : S.kms < 11.2 ? 'เร็วพอจะตกรอบโลกไปเรื่อย ๆ คือโคจร' : 'เร็วเกิน 11.2 จะหลุดจากแรงดึงดูดของโลก')}`; };
    S.view = { target: [0, 0, 0], th: 0, ph: 1.05, r: 22, min: 8, max: 50, phMin: .05, phMax: PI - .05 }; S.wide = 1.3;
    S.enter = () => { S.st = null; S.ball.visible = false; S.tr.clear(); S.trs.forEach(o => { s.remove(o); o.geometry.dispose(); }); S.trs = []; };
    S.dock = d => { d.range('ความเร็ว', 3, 12, .1, S.kms, v => v.toFixed(1) + ' กม./วิ', v => { S.kms = v; S.msg(); }); d.btn('ยิง', () => S.fire(), 'pri'); d.btn('ลองทั้งสามแบบ', () => { let i = 0; const q = [5, 7.9, 11.6]; const f = () => { if (X.cur !== S) return; S.kms = q[i]; S.fire(); if (++i < 3) setTimeout(f, 3200); }; f(); }); d.newRow(); S.ro = d.read(); S.msg(); };
    S.update = dt => {
      S.mA += dt * .12; S.mn.position.set(Math.cos(S.mA) * 14, 0, -Math.sin(S.mA) * 14); S.ea.rotation.y += dt * .04;
      S.ay += dt; const k = (S.ay % 2.2) / 1.4; S.apple.position.set(.18, R0 + .55 - Math.min(1, k) * k * .5, 0);
      const q = S.st; if (!q || q.done) return; for (let i = 0; i < 40; i++) { const h = dt / 40 * 2.2, r = q.p.length(), a = q.p.clone().multiplyScalar(-GM / (r * r * r)); q.v.addScaledVector(a, h); q.p.addScaledVector(q.v, h); q.a += h; if (q.p.length() < R0 + .02) { q.done = 'ตกกลับลงพื้นโลก'; break; } if (q.p.length() > 60) { q.done = 'หลุดออกไปในอวกาศ'; break; } if (q.a > 28) { q.done = 'โคจรรอบโลกครบแล้ว และจะวนต่อไปเรื่อย ๆ'; break; } }
      S.ball.position.copy(q.p); S.tr.push(q.p); if (q.done) { S.msg(`<b>${q.done}</b>`); if (q.done[0] === 'โ') X.card({ title: 'ตกรอบโลกไปเรื่อย ๆ', cls: 'good', body: '<p>ลูกปืนยังตกเข้าหาโลกตลอดเวลา แต่วิ่งไปข้างหน้าเร็วจนผิวโลกโค้งหนีพอดี จึงไม่ถึงพื้นเสียที</p><p>ไอแซก นิวตัน อธิบายในหนังสือ <i>หลักคณิตศาสตร์ของปรัชญาธรรมชาติ</i> (Principia) ค.ศ. 1687 ว่าแรงเดียวกันที่ทำให้แอปเปิลตก คือแรงที่ยึดดวงจันทร์ให้โคจรรอบโลก และดาวเคราะห์ให้โคจรรอบดวงอาทิตย์ เรียกว่า<b>แรงโน้มถ่วงสากล</b></p>' }); }
    };
    S.label('ต้นแอปเปิล', S.apple, { cls: 'poi', dy: .4, fn: () => X.card({ title: 'ทำไมแอปเปิลจึงตกลงพื้น', body: '<p>นิวตันเล่าในวัยชราว่าความคิดเรื่องแรงโน้มถ่วงเริ่มจากการเห็นแอปเปิลตกที่บ้านเกิด แล้วสงสัยว่าแรงนั้นยื่นขึ้นไปถึงดวงจันทร์ได้หรือไม่</p><p>เขาคำนวณว่าแรงดึงดูดลดลงตามระยะทางยกกำลังสอง และใช้กฎนี้อธิบายวงรีของเคปเลอร์ได้ทั้งหมด</p>' }) });
    S.label('ดวงจันทร์', S.mn, { cls: 'city', dy: .7 }); S.label('ปืนใหญ่บนยอดเขา', cn, { cls: 'city', dy: .3 });
  }
});
