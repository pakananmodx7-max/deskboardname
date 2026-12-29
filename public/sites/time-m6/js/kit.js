/* ชิ้นส่วน 3 มิติของเรื่องการปฏิรูปศาสนา: คน โบสถ์ ปราสาท แท่นพิมพ์ และโต๊ะแผนที่ยุโรป */
'use strict';
const KT = window.KT = {};
const texm = (k, rx, ry) => { const t = M.tex[k]().clone(); t.repeat.set(rx, ry); t.needsUpdate = true; return mat('#fff', { map: t }); };
KT.stone = (rx = 1, ry = 1) => once('kst' + rx + '|' + ry, () => texm('stone', rx, ry));
KT.slate = () => once('kslate', () => mat('#4e6478', { roughness: .6 }));
KT.red = () => once('kred', () => mat('#a8442c'));
KT.glass = (c = '#3f7fc0') => once('kgl' + c, () => mat(c, { roughness: .25, emissive: c, emissiveIntensity: .35 }));
KT.paper = (draw, w = 256, h = 340) => { const t = tx(w, h, g => { g.fillStyle = '#f6ecd2'; g.fillRect(0, 0, w, h); speck(g, w, h, 900, ['rgba(120,85,40,.1)', 'rgba(255,255,255,.2)'], 3); draw(g, w, h); }); return mat('#fff', { map: t, side: THREE.DoubleSide, roughness: .95 }); };
/* ตัวหนังสือจำลองเป็นเส้นหมึก ไม่ใช่ข้อความจริง */
KT.lines = (g, x, y, w, n, dy, seed = 1, lw = 4) => { const r = rng(seed); g.strokeStyle = '#3a2618'; g.lineWidth = lw; g.lineCap = 'round'; for (let i = 0; i < n; i++) { let a = x; const e = x + w * (i === n - 1 ? .6 : 1); while (a < e - 8) { const l = 8 + r() * 26; g.beginPath(); g.moveTo(a, y + i * dy); g.lineTo(Math.min(e, a + l), y + i * dy); g.stroke(); a += l + 9; } } };
KT.cross = (s = 1, m = M.gold()) => { const g = grp(box(.07, .62, .07, m, 0, .31, 0), box(.36, .07, .07, m, 0, .4, 0)); g.scale.setScalar(s); return g; };
/* คน: เพิ่มหมวกและเครื่องแต่งกายของยุคนี้ให้ M.person */
KT.who = (o = {}) => {
  const p = M.person({ robe: 1, skin: '#e2b893', ...o, hat: ['mitre', 'crown', 'tonsure', 'coif', 'biretta', 'ruff', 'doc'].includes(o.hat) ? undefined : o.hat }), h = p.head, hc = mat(o.hatc || '#1f1a1c');
  if (o.hat === 'mitre') { const c = lathe([[.148, 0], [.155, .1], [.1, .3], [0, .4]], mat(o.hatc || '#f3ead2'), 22); c.scale.z = .7; c.position.set(-.01, .07, 0); h.add(c, box(.03, .3, .035, M.gold(), .125, .2, 0), at(mesh(new THREE.TorusGeometry(.143, .018, 8, 24).rotateX(PI / 2), M.gold()), -.01, .085, 0)); }
  if (o.hat === 'crown') { h.add(at(mesh(new THREE.CylinderGeometry(.15, .14, .09, 22, 1, true), Object.assign(M.gold().clone(), { side: THREE.DoubleSide })), 0, .13, 0)); for (let i = 0; i < 8; i++) { const a = i * PI / 4; h.add(at(mesh(new THREE.ConeGeometry(.03, .1, 6), M.gold()), Math.cos(a) * .148, .22, Math.sin(a) * .148), sph(.016, mat(['#c23a2b', '#2f6fae'][i % 2], { roughness: .2 }), Math.cos(a) * .152, .13, Math.sin(a) * .152, 8)); } }
  if (o.hat === 'tonsure') h.add(at(mesh(new THREE.SphereGeometry(.105, 20, 10, 0, 7, 0, PI * .4), mat(o.skin || '#e2b893', { roughness: .6 })), -.03, .088, 0));
  if (o.hat === 'coif') { const c = mesh(new THREE.SphereGeometry(.165, 24, 16), mat(o.hatc || '#f3ead8')); c.scale.set(.95, 1.12, 1); c.position.set(-.04, .015, 0); h.add(c); if (o.veil) h.add(at(mesh(new THREE.ConeGeometry(.24, .5, 22, 1, true), mat(o.veil, { side: THREE.DoubleSide })), -.06, -.06, 0)); }
  if (o.hat === 'biretta') h.add(at(box(.24, .1, .24, hc), -.02, .16, 0), at(box(.2, .04, .03, hc), -.02, .225, 0), at(box(.03, .04, .2, hc), -.02, .225, 0));
  if (o.hat === 'doc') h.add(at(cyl(.17, .15, .08, hc), -.02, .14, 0));
  if (o.ruff) p.add(at(mesh(new THREE.TorusGeometry(.13, .035, 8, 22).rotateX(PI / 2), mat('#fbf6ea')), 0, 1.53, 0));
  if (o.collar) p.add(at(mesh(new THREE.ConeGeometry(.27, .22, 22, 1, true), mat(o.collar, { side: THREE.DoubleSide })), 0, 1.42, 0));
  if (o.book) { const b = grp(box(.05, .3, .22, mat(o.book === 1 ? '#6b2f1e' : o.book)), box(.036, .27, .23, mat('#f6ecd2'), .004, 0, .005)); at(b, .34, 1.08, .06); p.add(b); }
  if (o.staff) p.add(rod([.3, 0, .34], [.3, 1.75, .34], .02, M.gold()), at(mesh(new THREE.TorusGeometry(.1, .02, 8, 20, 4.6), M.gold()), .3, 1.86, .34, PI / 2));
  return p;
};
/* โบสถ์กอทิก หันหน้าไปทาง +z */
KT.church = (o = {}) => {
  const g = grp(), st = KT.stone(1.2, 1), L = o.L || 5, W = o.W || 2.6, H = o.H || 2.6, roof = o.roof === 'red' ? KT.red() : KT.slate(), gl = KT.glass();
  g.add(box(W, H, L, st, 0, H / 2, 0)); const s = new THREE.Shape; s.moveTo(-W / 2 - .15, 0); s.lineTo(0, W * .72); s.lineTo(W / 2 + .15, 0); const r = mesh(new THREE.ExtrudeGeometry(s, { depth: L + .1, bevelEnabled: false }), roof, 0, H, -L / 2 - .05); g.add(r);
  const ap = mesh(new THREE.CylinderGeometry(W * .46, W * .46, H * .9, 8), st, 0, H * .45, -L / 2); g.add(ap, at(mesh(new THREE.ConeGeometry(W * .52, W * .6, 8), roof), 0, H * .9 + W * .3, -L / 2));
  const win = (w, h) => { const q = new THREE.Shape; q.moveTo(-w / 2, 0); q.lineTo(-w / 2, h * .6); q.quadraticCurveTo(-w / 2, h * .85, 0, h); q.quadraticCurveTo(w / 2, h * .85, w / 2, h * .6); q.lineTo(w / 2, 0); return new THREE.ExtrudeGeometry(q, { depth: .05, bevelEnabled: false }); };
  for (const x of [-1, 1]) for (let i = 0; i < 4; i++) { const z = -L / 2 + L * (i + .5) / 4; const w = mesh(win(.42, 1.5), gl, x * (W / 2 - (x < 0 ? .0 : .01)), H * .28, z); w.rotation.y = x * PI / 2; g.add(w); if (i) { g.add(box(.34, H * .82, .2, st, x * (W / 2 + .14), H * .41, z - L / 8), at(mesh(new THREE.ConeGeometry(.17, .42, 4), st), x * (W / 2 + .14), H * .82 + .2, z - L / 8, PI / 4)); } }
  const T = o.T || 5.2, tw = o.tw || 1.5, tz = L / 2 + tw * .3; g.add(box(tw, T, tw, st, 0, T / 2, tz), box(tw + .16, .12, tw + .16, st, 0, T, tz), box(tw + .1, .1, tw + .1, st, 0, T * .62, tz), at(mesh(new THREE.ConeGeometry(tw * .74, o.sp || 2.6, 4), roof), 0, T + (o.sp || 2.6) / 2, tz, PI / 4));
  for (const y of [T * .72]) for (const [x, z, ry] of [[0, tw / 2, 0], [tw / 2, 0, PI / 2], [-tw / 2, 0, -PI / 2]]) { const w = mesh(win(.5, 1), M.dark(), x, y, tz + z - .02); w.rotation.y = ry; g.add(w); }
  const d = mesh(win(.8, 1.4), M.dark(), 0, .02, tz + tw / 2 - .02); g.add(d); const rose = mesh(new THREE.CylinderGeometry(.3, .3, .06, 24).rotateX(PI / 2), gl, 0, T * .45, tz + tw / 2 + .01); g.add(rose);
  const c = KT.cross(1); c.position.set(0, T + (o.sp || 2.6) - .06, tz); g.add(c); return M.bake(g, q => q === c);
};
KT.castle = (o = {}) => { const g = grp(), st = KT.stone(1, 1), tw = (x, z, h, r = .6) => { g.add(cyl(r, r * 1.08, h, st, x, h / 2, z, 20), cyl(r * 1.14, r * 1.1, .24, st, x, h + .1, z, 20), at(mesh(new THREE.ConeGeometry(r * 1.2, r * 2.1, 20), KT.slate()), x, h + .22 + r * 1.05, z)); }; g.add(box(4.2, 1.7, .4, st, 0, .85, 1.9), box(4.2, 1.7, .4, st, 0, .85, -1.9), box(.4, 1.7, 3.8, st, 2, .85, 0), box(.4, 1.7, 3.8, st, -2, .85, 0)); for (let i = 0; i < 9; i++) for (const z of [1.9, -1.9]) g.add(box(.24, .24, .42, st, -1.8 + i * .45, 1.82, z)); for (const [x, z] of [[-2, 1.9], [2, 1.9], [-2, -1.9], [2, -1.9]]) tw(x, z, 2.6); g.add(box(2, 3, 1.7, st, 0, 1.5, -.5), at(mesh(new THREE.ConeGeometry(1.55, 1.2, 4), KT.slate()), 0, 3.6, -.5, PI / 4), box(.9, 1.2, .1, M.dark(), 0, .6, 2.12)); const f = pennant(o.flag || '#c23a2b', 1.2); f.position.set(0, 5.1, -.5); g.add(rod([0, 4.1, -.5], [0, 5.3, -.5], .04, M.pole()), f); M.bake(g, q => q === f); g.flag = f; return g; };
/* แท่นพิมพ์แบบสกรู ชิ้นที่ขยับได้: bed (เลื่อนเข้าออก z) platen (กดลง y) bar (คันโยก) */
KT.press = () => {
  const g = grp(), w = M.wood(), d = M.dark(); for (const x of [-1.05, 1.05]) g.add(box(.3, 3.5, .5, w, x, 1.75, 0), box(.5, .16, 1.5, d, x, .08, 0)); g.add(box(2.5, .42, .56, w, 0, 3.35, 0), box(2.3, .3, .5, w, 0, 2.3, 0), box(2.3, .22, .5, w, 0, .82, 0), box(2.8, .14, .7, d, 0, 3.63, 0));
  for (const x of [-.55, .55]) g.add(box(.1, .1, 4, d, x, 1.0, .75)); for (const x of [-.55, .55]) g.add(box(.12, 1, .12, d, x, .5, 2.6));
  M.bake(g);
  const scr = grp(cyl(.13, .13, 1.1, M.iron(), 0, 2.45, 0, 20)); for (let i = 0; i < 9; i++) scr.add(at(mesh(new THREE.TorusGeometry(.135, .022, 6, 20).rotateX(PI / 2), M.iron()), 0, 2.55 + i * .07, 0)); const bar = grp(rod([0, 0, 0], [1.75, 0, .5], .05, w, .035), sph(.085, d, 1.75, 0, .5)); bar.position.y = 2.02; const plat = grp(box(.95, .16, .8, w, 0, 1.6, 0), box(.5, .3, .4, d, 0, 1.82, 0)); g.add(scr, bar, plat);
  const bed = grp(box(1.15, .1, 1.35, w, 0, 1.1, 0)), type = grp(box(.86, .1, 1.08, metal('#8f9196', .45), 0, 1.2, 0)); const r = rng(5); for (let i = 0; i < 15; i++) type.add(box(.7 * (.6 + r() * .4), .02, .03, metal('#6e7076', .5), -.02, 1.258, -.46 + i * .066)); M.bake(type); bed.add(type); const ink = mesh(new THREE.PlaneGeometry(.84, 1.06).rotateX(-PI / 2), mat('#120e0c', { transparent: true, opacity: 0, roughness: .25 }), 0, 1.274, 0); ink.castShadow = false; bed.add(ink);
  const tym = grp(), blank = KT.paper(() => { }), pm = KT.paper((g2, W, H) => { g2.strokeStyle = '#5a3a20'; g2.lineWidth = 3; g2.strokeRect(22, 22, W - 44, H - 44); g2.fillStyle = '#a62a20'; g2.fillRect(38, 40, 44, 44); g2.fillStyle = '#2b1a10'; g2.fillRect(94, 44, 118, 14); g2.fillRect(94, 68, 86, 10); KT.lines(g2, 40, 108, W - 80, 13, 16, 7, 4); }); const fr = box(1, .05, 1.24, w, 0, 0, .62); const pap = mesh(new THREE.PlaneGeometry(.8, 1.02).rotateX(PI / 2), blank, 0, -.032, .62); tym.add(fr, pap); tym.position.set(0, 1.3, -.62); tym.rotation.x = -1.9; bed.add(tym); bed.position.z = 1.9; g.add(bed);
  Object.assign(g, { bed, plat, bar, scr, ink, tym, pap, blank, printed: pm }); return g;
};
KT.table = (w, d, h = 1, m) => M.bake(grp(box(w, .12, d, m || M.wood(), 0, h, 0), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => box(.14, h, .14, M.dark(), x * (w / 2 - .15), h / 2, z * (d / 2 - .15)))));
KT.book = (c = '#6b2f1e', open) => { const pg = mat('#f6ecd2'); if (!open) return M.bake(grp(box(.5, .12, .66, mat(c), 0, .06, 0), box(.47, .09, .64, pg, .025, .06, 0))); const g = grp(box(1.06, .04, .7, mat(c), 0, .02, 0)); for (const x of [-1, 1]) { const p = mesh(new THREE.PlaneGeometry(.5, .66, 8, 1).rotateX(-PI / 2), once('bkpg', () => KT.paper((g2, W, H) => { KT.lines(g2, 30, 40, W - 60, 16, 17, 3, 4); })), x * .255, .09, 0), q = p.geometry.attributes.position; for (let i = 0; i < q.count; i++) q.setY(i, Math.cos(q.getX(i) / .5 * PI) * .035); p.geometry.computeVertexNormals(); g.add(p, box(.5, .06, .66, pg, x * .255, .045, 0)); } return M.bake(g); };
KT.candle = (h = .5) => { const f = mesh(new THREE.ConeGeometry(.035, .12, 10), new THREE.MeshBasicMaterial({ color: '#ffc04a' }), 0, h + .13, 0); f.castShadow = false; return grp(lathe([[0, 0], [.13, 0], [.12, .03], [.04, .06], [.04, .16], [.09, .18], [0, .18]], M.brass(), 18), cyl(.04, .045, h - .1, mat('#f7efd8'), 0, h / 2 + .1, 0, 12), f); };
KT.throne = (c = '#8e2430') => M.bake(grp(box(1.1, .5, .9, M.wood(), 0, .25, 0), box(.95, .1, .8, mat(c), 0, .54, .02), box(1.1, 2, .16, M.wood(), 0, 1.2, -.42), box(.85, 1.5, .06, mat(c), 0, 1.25, -.32), box(.14, .5, .8, M.wood(), -.52, .75, 0), box(.14, .5, .8, M.wood(), .52, .75, 0), sph(.1, M.gold(), -.5, 2.28, -.42), sph(.1, M.gold(), .5, 2.28, -.42)));
KT.gm = () => once('kgrass', () => mat('#ffffff', { map: tx(512, 512, (g, w, h) => { g.fillStyle = '#a5c468'; g.fillRect(0, 0, w, h); speck(g, w, h, 9000, ['rgba(90,130,50,.16)', 'rgba(230,240,160,.2)', 'rgba(120,160,70,.2)'], 5); }, 7, 7) }));
KT.grass = (r, x = 1, z = 1) => { const m = mesh(new THREE.CircleGeometry(r, 60).rotateX(-PI / 2), KT.gm()); m.scale.set(x, 1, z); m.castShadow = false; return m; };

/* ---------- โต๊ะแผนที่ยุโรป: เขตยกเป็นแผ่น เปลี่ยนสีได้ ---------- */
