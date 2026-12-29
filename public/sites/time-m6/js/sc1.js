/* ฉากของเรื่องเวลาและวิธีการทางประวัติศาสตร์: ไม้บรรทัดศักราช ทางเดินยุคสมัย และโต๊ะนักสืบหลักฐาน */
'use strict';
const MK = window.MK = {};
const v3 = (x, y, z) => new V3(x, y, z);
const glow = (c, i = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i) });
/* ป้ายตัวหนังสือบนแผ่นไม้หรือผ้า วาดด้วยแคนวาส */
MK.sign = (t, w = 2, h = .6, bg = '#f6ecd2', fg = '#3a2618', fs = 64) => { const T = tx(512, Math.round(512 * h / w), (g, W, H) => { g.fillStyle = bg; g.fillRect(0, 0, W, H); g.fillStyle = fg; g.font = `700 ${fs}px Mali, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, W / 2, H / 2 + 4); }); const m = mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: T, roughness: .9, side: THREE.DoubleSide })); m.castShadow = false; return m; };
/* ธงผ้าแถบสี แนวตั้งหรือแนวนอน */
MK.flag = (cs, vert = true, w = 1.2, h = .8) => { const T = tx(240, 160, (g, W, H) => { cs.forEach((c, i) => { g.fillStyle = c; if (vert) g.fillRect(i * W / cs.length, 0, W / cs.length + 1, H); else g.fillRect(0, i * H / cs.length, W, H / cs.length + 1); }); }); const m = mesh(new THREE.PlaneGeometry(w, h, 10, 1), new THREE.MeshStandardMaterial({ map: T, side: THREE.DoubleSide, roughness: .8 })); m.geometry.translate(w / 2, 0, 0); m.castShadow = false; return m; };
MK.wave = (f, t) => { const p = f.geometry.attributes.position; if (!f.b) f.b = p.array.slice(); for (let i = 0; i < p.count; i++) { const x = f.b[i * 3]; p.setZ(i, Math.sin(x * 3 - t * 3) * .08 * x); } p.needsUpdate = true; };

/* คนแต่งกายยุคนี้: วิกผมขาวของศตวรรษที่ 18 และหมวกปีกสองแฉกแบบนโปเลียน */
MK.who = o => { const p = KT.who({ ...o, hat: ['wig', 'bicorne'].includes(o.hat) ? '' : o.hat }), h = p.head; if (o.hat === 'wig') { const w = mat('#f1ede4'); h.add(at(mesh(new THREE.SphereGeometry(.165, 20, 14), w), -.03, .03, 0)); for (const z of [-1, 1]) h.add(sph(.07, w, -.02, -.07, z * .15, 10)); } if (o.hat === 'bicorne') { const b = mesh(new THREE.SphereGeometry(.26, 20, 10, 0, PI * 2, 0, PI / 2), mat(o.hatc || '#1f1f22')); b.scale.set(.45, .7, 1.25); b.position.set(-.02, .1, 0); h.add(b); } return p; };

/* ======================================================================
   1.1 ไม้บรรทัดศักราช: เลื่อนปี ค.ศ. แล้วดูศักราชอื่น
   ====================================================================== */
const ERAS = [['พ.ศ.', 543, '#f3b4ac', 'พุทธศักราช นับจากพระพุทธเจ้าปรินิพพานครบ 1 ปี (ค.ศ. + 543)'], ['ม.ศ.', -77, '#f8d49a', 'มหาศักราช พบในศิลาจารึกสุโขทัย (พ.ศ. − 621)'], ['ฮ.ศ.', -621, '#cfe6a0', 'ฮิจเราะห์ศักราช นับตามจันทรคติ ค่านี้เป็นค่าโดยประมาณ (พ.ศ. − 1122)'],
  ['จ.ศ.', -637, '#b4dcf2', 'จุลศักราช พบในพงศาวดารอยุธยา (พ.ศ. − 1181)'], ['ร.ศ.', -1781, '#d9c4ec', 'รัตนโกสินทรศก นับจากปีตั้งกรุงเทพฯ ค.ศ. 1782 (พ.ศ. − 2324)']];
const EV = [[-543, 'ปีที่ 1 ของ พ.ศ. (ก่อน ค.ศ. 543)'], [476, 'โรมันตะวันตกล่มสลาย'], [622, 'ปีที่ 1 ของ ฮ.ศ.'], [1292, 'ศิลาจารึกพ่อขุนรามคำแหง'], [1453, 'ออตโตมันยึดคอนสแตนติโนเปิล'], [1782, 'ตั้งกรุงเทพฯ ปีที่ 1 ของ ร.ศ.'], [1893, 'วิกฤต ร.ศ. 112'], [1932, 'เปลี่ยนแปลงการปกครอง'], [2026, 'ปีนี้']];
X.def('calendar', {
  title: 'ไม้บรรทัดศักราช', help: 'เลื่อนปี ค.ศ. หรือกดเหตุการณ์ แล้วดูว่าตรงกับศักราชอื่นปีใด แถบสีเริ่มที่ปีที่ 1 ของแต่ละศักราช',
  build(S) {
    const s = M.museum(S, { R: 10 }); const tb = KT.table(12, 5.8, 1); s.add(tb); const top = 1.06;
    const X0 = -5.4, W = 10.8, xOf = y => X0 + (y + 700) / 2800 * W;
    s.add(box(W + .4, .06, .3, mat('#3a2618'), 0, top + .05, -1.6));
    for (const y of [-500, 500, 1500]) { s.add(box(.04, .12, .34, mat('#3a2618'), xOf(y), top + .1, -1.6)); S.label(y < 0 ? `ก่อน ค.ศ. ${-y}` : y ? `ค.ศ. ${y}` : 'ค.ศ. 1', v3(xOf(y), top + .4, -1.95), { cls: 'city' }); }
    S.tr = ERAS.map(([n, off, c], i) => { const y1 = 1 - off, x1 = xOf(y1), z = -1.1 + i * .85; const b = box(xOf(2100) - x1, .14, .32, mat(c), (x1 + xOf(2100)) / 2, top + .08, z); s.add(b, sph(.14, mat(c), x1, top + .2, z)); S.label(n, v3(x1 + .25, top + .45, z), { cls: 'city' }); return { n, off, z }; });
    S.gate = grp(box(.08, 1.3, .08, mat('#c8302c'), 0, .65, -1.9), box(.08, 1.3, .08, mat('#c8302c'), 0, .65, 2.9), box(.06, .06, 4.8, mat('#c8302c'), 0, 1.3, .5)); s.add(S.gate); S.gate.position.y = top;
    S.Y = S.label('', v3(0, top + 2.9, -1.6), { cls: 'big' }); S.y = 1453; S.gx = xOf(S.y); S.xOf = xOf;
    const C = (t, b) => () => X.card({ title: t, body: b });
    S.label('สูตรเทียบศักราช', v3(-3.6, 2.4, 3.2), { cls: 'poi', fn: C('สูตรเทียบศักราช', `<table><tr><th>เป็น พ.ศ.</th><th>สูตร</th></tr><tr><td>ค.ศ.</td><td>+ 543</td></tr><tr><td>ม.ศ.</td><td>+ 621</td></tr><tr><td>จ.ศ.</td><td>+ 1181</td></tr><tr><td>ร.ศ.</td><td>+ 2324</td></tr><tr><td>ฮ.ศ.</td><td>+ 1122 (โดยประมาณ)</td></tr></table><p>${ERAS.map(e => `<b>${e[0]}</b> ${e[3]}`).join('<br>')}</p>`) });
    S.set = y => { S.y = Math.round(y); const be = S.y + 543; S.Y.text(S.y > 0 ? `ค.ศ. ${S.y}` : `ก่อน ค.ศ. ${1 - S.y}`); if (S.ro) S.ro.innerHTML = ERAS.map(([n, off]) => { const v = n === 'พ.ศ.' ? be : be - { 'ม.ศ.': 621, 'ฮ.ศ.': 1122, 'จ.ศ.': 1181, 'ร.ศ.': 2324 }[n]; return `<b>${n}</b> ${v >= 1 ? (n === 'ฮ.ศ.' ? '≈ ' : '') + v : 'ยังไม่เริ่มนับ'}`; }).join(' · ') + (EV.find(e => e[0] === S.y) ? `<br>${EV.find(e => e[0] === S.y)[1]}` : ''); S.rg && S.rg.set(S.y); };
    S.view = { target: [0, 1.2, .6], th: 0, ph: .72, r: 11, min: 5, max: 20, phMin: .3, phMax: 1.45 }; S.wide = 1.45;
    S.enter = () => S.set(S.y);
    S.dock = d => { S.rg = d.range('ค.ศ.', -600, 2030, 1, S.y, v => v > 0 ? v : `ก่อน ${1 - v}`, v => S.set(v)); d.newRow(); for (const [y, t] of EV.slice(1)) d.btn(String(y), () => S.set(y)); d.newRow(); S.ro = d.read(); S.set(S.y); };
    S.update = (dt) => { const k = 1 - Math.exp(-dt * 6); S.gx += (S.xOf(S.y) - S.gx) * k; S.gate.position.x = S.gx; };
  }
});

/* ======================================================================
   1.2 ทางเดินยุคสมัย: ห้าซุ้มจากก่อนประวัติศาสตร์ถึงปัจจุบัน
   ====================================================================== */
const PER = [['ก่อนประวัติศาสตร์', 'ยังไม่มีตัวอักษร', '#d9cdb8', 'ยุคหินเก่า หินใหม่ สำริด และเหล็ก เรารู้เรื่องจากโบราณวัตถุ เช่น เครื่องมือหินและภาชนะดินเผา ตัวอย่างในไทยคือ<b>บ้านเชียง</b> อุดรธานี มรดกโลกปี 1992 พบภาชนะลายเขียนสีและเครื่องมือสำริด'],
  ['สมัยโบราณ', 'ราว 3,200 ปีก่อน ค.ศ.', '#f6dc8c', 'เริ่มเมื่อมี<b>ตัวอักษร</b> ชาวสุเมเรียนในเมโสโปเตเมียเขียนอักษรรูปลิ่มบนแผ่นดินเหนียว อารยธรรมสำคัญคือ เมโสโปเตเมีย อียิปต์ กรีก และโรมัน'],
  ['สมัยกลาง', 'ค.ศ. 476', '#cfe6a0', 'เริ่มเมื่อ<b>จักรวรรดิโรมันตะวันตกล่มสลาย</b> ยุโรปมีระบบฟิวดัลและคริสตจักรมีอำนาจมาก'],
  ['สมัยใหม่', 'ค.ศ. 1453', '#b4dcf2', 'เริ่มเมื่อ<b>ออตโตมันยึดคอนสแตนติโนเปิล</b> ตามมาด้วยเรเนสซองส์ การสำรวจทางทะเล การปฏิวัติวิทยาศาสตร์และอุตสาหกรรม'],
  ['สมัยปัจจุบัน', 'ค.ศ. 1945', '#f5c3d6', 'เริ่มหลัง<b>สงครามโลกครั้งที่ 2</b> มีสงครามเย็น สหประชาชาติ และโลกาภิวัตน์']];
X.def('eras', {
  title: 'ทางเดินยุคสมัย', help: 'กดชื่อสมัยเพื่อเดินไปดูซุ้มนั้น แตะป้ายเพื่ออ่านว่าใช้เหตุการณ์ใดแบ่งสมัย',
  build(S) {
    const s = M.museum(S, { R: 11 }); const st = M.tex.stone ? mat('#cfc4ba', { map: M.tex.stone() }) : mat('#cfc4ba');
    s.add(box(16, .06, 2.2, mat('#c9a77a'), 0, .03, 0));
    S.pv = PER.map(([n, y, c, b], i) => { const x = -6.4 + i * 3.2, g = grp(); g.add(box(2.6, .2, 2.4, mat(c), 0, .1, -2.2)); for (const a of [-1.1, 1.1]) g.add(box(.18, 2.6, .18, mat('#8a6a48'), a, 1.3, -1.2)); g.add(box(2.6, .2, .4, mat(c), 0, 2.7, -1.2)); at(g, x, 0, 0); s.add(g);
      const o = grp(); at(o, x, .2, -2.2); s.add(o);
      if (i === 0) { o.add(at(box(.5, .25, .14, mat('#9aa0a6')), 0, .9, 0, 0, 0, .5), rod([-.5, .4, 0], [.1, 1.1, 0], .04, M.wood())); o.add(at(mesh(new THREE.SphereGeometry(.4, 16, 10), mat('#c98a5a')), .8, .4, .3)); }
      if (i === 1) o.add(at(mesh(new THREE.ConeGeometry(1, 1.2, 4), mat('#e8c46a')), 0, .6, 0, 0, PI / 4));
      if (i === 2) { o.add(box(1, .8, .6, mat('#cfc4ba'), 0, .4, 0), box(.3, 1.2, .3, mat('#bdb2a8'), -.6, .6, 0), box(.3, 1.2, .3, mat('#bdb2a8'), .6, .6, 0)); }
      if (i === 3) { o.add(box(1.1, .4, .5, mat('#e2b13c'), 0, .45, 0), box(.4, .6, .5, mat('#3f5f8a'), .45, .75, 0), cyl(.08, .08, .4, mat('#2f3640'), -.35, .85, 0, 10)); for (const x2 of [-.35, .35]) o.add(at(mesh(new THREE.CylinderGeometry(.18, .18, .6, 16).rotateX(PI / 2), mat('#2f3640')), x2, .2, 0)); }
      if (i === 4) { o.add(box(.5, .9, .06, mat('#2f3640'), 0, .6, 0), box(.42, .76, .02, glow('#7fc4ef', 1), 0, .6, .04)); }
      return { x, L: S.label(n, v3(x, 3.1, -1.2), { cls: 'poi', fn: () => { S.go(i); X.card({ title: `${n} (${y})`, body: `<p>${b}</p>` }); } }) }; });
    S.walker = KT.who({ cloth: '#3f5f8a', cloth2: '#e8d9b8', hat: 'cap', hatc: '#2a2a2a' }); s.add(S.walker); S.wx = -6.4; S.i = 0;
    S.go = i => { S.i = i; const [n, y] = PER[i]; S.pv.forEach((p, j) => p.L.on = j === i); S.tx = S.pv[i].x; if (S.ro) S.ro.innerHTML = `<b>${n}</b> · เริ่ม ${y}<br>${PER[i][3]}`; S.sg && S.sg.set(String(i)); };
    S.view = { target: [0, 1.4, -1], th: 0, ph: 1.15, r: 10, min: 5, max: 24, phMin: .4, phMax: 1.5 }; S.wide = 1.2;
    S.enter = () => S.go(S.i);
    S.dock = d => { S.sg = d.seg('สมัย', PER.map((p, i) => [String(i), p[0]]), String(S.i), v => S.go(+v)); d.newRow(); S.ro = d.read(); S.go(S.i); };
    S.update = (dt, t) => { const tx = S.pv[S.i].x, k = 1 - Math.exp(-dt * 2.5), dx = tx - S.wx; if (X.rig && !S.drag) X.rig.g.target.x += (tx - X.rig.g.target.x) * k; S.wx += dx * k; S.walker.position.set(S.wx, Math.abs(dx) > .05 ? Math.abs(Math.sin(t * 8)) * .05 : 0, .4); S.walker.rotation.y = Math.abs(dx) > .05 ? (dx > 0 ? 0 : PI) : -PI / 2; };
  }
});

/* ======================================================================
   1.3 โต๊ะนักสืบ: หลักฐาน 6 ชิ้น และวิธีการทางประวัติศาสตร์ 5 ขั้น
   ====================================================================== */
const EVD = [['ศิลาจารึก', 1, 'ล', 'จารึกบนหิน บันทึกโดยคนในสมัยนั้น'], ['เหรียญโบราณ', 1, 'ม', 'บอกผู้ปกครองและการค้าในสมัยนั้น'], ['จดหมายเหตุ', 1, 'ล', 'บันทึกเหตุการณ์ที่เกิดขึ้นจริงในเวลานั้น'],
  ['ภาพถ่ายเก่า', 1, 'ม', 'ถ่ายไว้ในเวลานั้น แต่ต้องตรวจว่าถ่ายเมื่อไร ที่ไหน'], ['หนังสือเรียน', 0, 'ล', 'เขียนภายหลังโดยรวบรวมหลักฐานหลายชิ้น'], ['สารคดี', 0, 'ม', 'ผลิตภายหลังจากการค้นคว้า']];
const STP = [['กำหนดหัวเรื่อง', 'ตั้งคำถามที่อยากรู้ เช่น “เมืองนี้สร้างขึ้นเมื่อใด” คำถามที่ดีต้องหาคำตอบได้จากหลักฐาน'], ['รวบรวมหลักฐาน', 'หาหลักฐานทั้ง<b>ชั้นต้น</b>และ<b>ชั้นรอง</b> ทั้งที่เป็นลายลักษณ์อักษรและไม่เป็นลายลักษณ์อักษร'],
  ['ตรวจสอบหลักฐาน', '<b>ภายนอก</b> เป็นของจริงไหม ใครทำ ทำเมื่อไร · <b>ภายใน</b> ข้อความน่าเชื่อแค่ไหน ผู้บันทึกมีอคติไหม'], ['ตีความหลักฐาน', 'หาความหมายที่แท้จริงของข้อความหรือร่องรอย ผู้บันทึกต้องการบอกอะไร'], ['เรียบเรียง นำเสนอ', 'นำข้อมูลที่ผ่านการตรวจสอบมาเรียงเป็นเรื่องราว และบอกที่มาของหลักฐาน']];
X.def('detective', {
  title: 'โต๊ะนักสืบหลักฐาน', help: 'กดขั้นตอน 1–5 แล้วดูนักสืบทำงาน กดแยกหลักฐานเพื่อจัดเป็นชั้นต้นกับชั้นรอง แตะชื่อหลักฐานเพื่ออ่าน',
  build(S) {
    const s = M.museum(S, { R: 10 }); const tb = KT.table(8, 4, 1); s.add(tb); const top = 1.06;
    const mk = [() => grp(box(.5, .8, .18, mat('#bdb2a8'), 0, .4, 0)), () => grp(at(mesh(new THREE.CylinderGeometry(.24, .24, .05, 24), M.gold()), 0, .03, 0)), () => grp(box(.5, .02, .62, mat('#f6ecd2'), 0, .02, 0)),
      () => grp(box(.6, .02, .46, mat('#e6e1da'), 0, .02, 0), box(.5, .03, .36, mat('#8a8a8a'), 0, .03, 0)), () => grp(box(.46, .1, .62, mat('#5fa8d8'), 0, .06, 0)), () => grp(box(.7, .45, .06, mat('#2f3640'), 0, .25, 0), box(.6, .36, .02, glow('#7fc4ef', .9), 0, .25, .04))];
    S.it = EVD.map(([n, p, w, d], i) => { const g = mk[i](); const hx = -3 + i * 1.2; g.position.set(hx, top + .02, -.4); s.add(g); return { n, p, g, hx, x: hx, z: -.4, L: S.label(n, g, { cls: 'city', dy: i % 2 ? 1.5 : .9, fn: () => X.card({ title: n, body: `<p>${d}</p><p>หลักฐาน<b>ชั้น${p ? 'ต้น' : 'รอง'}</b> · ${w === 'ล' ? 'ลายลักษณ์อักษร' : 'ไม่เป็นลายลักษณ์อักษร'}</p>` }) }) }; });
    S.trays = [[-2, '#cfe6a0', 'ชั้นต้น'], [2, '#f8d49a', 'ชั้นรอง']].map(([x, c, t]) => { const b = box(3.6, .06, 1.6, mat(c), x, top + .03, 1.1); s.add(b); b.visible = false; const L = S.label(t, v3(x, top + .5, 2.1), { cls: 'poi' }); L.on = false; return { b, L }; });
    S.det = KT.who({ cloth: '#5b4632', cloth2: '#e8d9b8', hat: 'doc', hatc: '#3a2a22' }); at(S.det, 0, 0, -2.6, -PI / 2); s.add(S.det);
    S.lens = grp(at(mesh(new THREE.TorusGeometry(.22, .04, 8, 24), M.brass()), 0, 0, 0, PI / 2), rod([.2, 0, 0], [.6, 0, 0], .03, M.wood())); S.lens.position.set(0, top + 1, -.4); s.add(S.lens);
    S.q = MK.sign('?', .6, .6, '#fff8e6', '#c8302c', 300); S.q.position.set(0, 3.4, -2.6); s.add(S.q);
    S.step = 0; S.sort = 0;
    S.go = n => { S.step = n; if (S.ro) S.ro.innerHTML = n ? `<b>ขั้นที่ ${n} ${STP[n - 1][0]}</b> ${STP[n - 1][1]}` : 'กดขั้นตอนที่ 1 เพื่อเริ่มสืบ'; S.sg && S.sg.set(String(n)); };
    S.view = { target: [0, 1.4, 0], th: 0, ph: .95, r: 8.5, min: 4, max: 18, phMin: .35, phMax: 1.45 }; S.wide = 1.35;
    S.enter = () => S.go(S.step);
    S.dock = d => { S.sg = d.seg('ขั้น', [['0', 'เริ่ม'], ...STP.map((p, i) => [String(i + 1), `${i + 1} ${p[0]}`])], String(S.step), v => S.go(+v)); d.newRow(); d.toggle('แยกชั้นต้นกับชั้นรอง', !!S.sort, v => { S.sort = v ? 1 : 0; S.trays.forEach(t => { t.b.visible = !!v; t.L.on = !!v; }); }); d.newRow(); S.ro = d.read(); S.go(S.step); };
    S.update = (dt, t) => {
      const k = 1 - Math.exp(-dt * 4), st = S.step, show = st >= 2 || st === 0;
      let a = 0, b = 0; S.it.forEach((o, i) => { let tx = o.hx, tz = -.4; if (S.sort) { if (o.p) { tx = -3.2 + a * 1.2; a++; } else { tx = 1.4 + b * 1.2; b++; } tz = 1.1; } o.x += (tx - o.x) * k; o.z += (tz - o.z) * k; o.g.position.set(o.x, 1.08, o.z); o.g.visible = show; o.L.on = show; });
      const li = Math.floor(t * .7) % 6, tgt = S.it[li]; S.lens.visible = st === 3 || st === 4; if (S.lens.visible) { S.lens.position.x += (tgt.x - S.lens.position.x) * k; S.lens.position.z += (tgt.z - S.lens.position.z) * k; S.lens.position.y = 1.9 + Math.sin(t * 3) * .05; }
      S.q.visible = st === 1; S.q.rotation.y = Math.sin(t) * .3; S.det.position.y = st ? Math.abs(Math.sin(t * 2)) * .03 : 0;
    };
  }
});

/* ======================================================================
   ห้องจัดแสดงหน้าแรก
   ====================================================================== */
X.def('hall', {
  title: 'ห้องจัดแสดงเวลาและหลักฐาน', help: 'แตะป้ายเพื่อเข้าบทเรียน ลากเพื่อหมุนดูรอบห้อง',
  build(S) {
    const s = M.museum(S, { R: 9 }); const ped = (x, z) => { const p = M.pedestal(.9, 1.1); at(p, x, 0, z); s.add(p); };
    S.ck = grp(at(mesh(new THREE.CylinderGeometry(.55, .55, .08, 32), mat('#fff8e6')), 0, .6, 0, PI / 2)); S.hand = box(.04, .4, .03, mat('#2a2a2a'), 0, .15, .06); const hp = grp(S.hand); hp.position.set(0, .6, 0); S.ck.add(hp); S.hp = hp; at(S.ck, -3.2, 1.12, 0); s.add(S.ck); ped(-3.2, 0);
    S.py = mesh(new THREE.ConeGeometry(.6, .7, 4), mat('#e8c46a')); S.py.position.set(0, 1.47, -1.2); s.add(S.py); ped(0, -1.2);
    S.st = box(.5, .8, .18, mat('#bdb2a8'), 3.2, 1.52, 0); s.add(S.st); ped(3.2, 0);
    S.label('บทที่ 1 ศักราช', v3(-3.2, 2.6, 0), { cls: 'poi', fn: () => X.open(1) }); S.label('บทที่ 2 ยุคสมัย', v3(0, 3.1, -1.2), { cls: 'poi', fn: () => X.open(2) }); S.label('บทที่ 3 วิธีการทางประวัติศาสตร์', v3(3.2, 2.6, 0), { cls: 'poi', fn: () => X.open(3) });
    S.view = { target: [0, 1.8, 0], th: 0, ph: 1.22, r: 10.5, min: 5, max: 16, phMin: .5, phMax: 1.5 }; S.wide = 1.5;
    S.update = (dt, t) => { S.hp.rotation.z = -t; S.py.rotation.y += dt * .3; S.st.rotation.y -= dt * .3; };
  }
});
