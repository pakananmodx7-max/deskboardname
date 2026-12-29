/* ฉากของเรื่องโลกปัจจุบัน: คณะมนตรีความมั่นคง อาเซียน วิกฤตต้มยำกุ้ง และโลกร้อน */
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
   6.5 ก. คณะมนตรีความมั่นคง: ลงคะแนน 15 เสียง และสิทธิยับยั้ง
   ====================================================================== */
const P5 = ['จีน', 'ฝรั่งเศส', 'รัสเซีย', 'อังกฤษ', 'สหรัฐฯ'];
const VT = { y: ['เห็นด้วย', '#4fa37a'], n: ['คัดค้าน', '#c8302c'], a: ['งดออกเสียง', '#9aa0a6'] };
X.def('un', {
  title: 'คณะมนตรีความมั่นคง', help: 'กดปุ่มชื่อสมาชิกถาวรเพื่อเปลี่ยนเสียง เลื่อนจำนวนสมาชิกไม่ถาวรที่เห็นด้วย แล้วดูว่ามติผ่านหรือไม่',
  build(S) {
    const s = M.museum(S, { R: 10 }); const wd = M.wood(), bl = mat('#6fa8d8');
    /* โต๊ะรูปเกือกม้า 15 ที่นั่ง */
    const R = 4.2; S.seats = [];
    for (let i = 0; i < 15; i++) {
      const a = PI * (.08 + .84 * i / 14), x = -Math.cos(a) * R, z = -Math.sin(a) * R + 1.4, perm = i >= 5 && i <= 9;
      const t = box(1.4, .1, .7, wd, 0, .95, 0); const g = grp(t, box(.12, .95, .12, M.dark(), 0, .47, 0)); at(g, x, 0, z, -a + PI / 2); s.add(g);
      const p = KT.who({ cloth: ['#2d3b56', '#3f5f8a', '#5b4632', '#7a4a5a', '#2f4f3a'][i % 5], cloth2: '#e8e2d4', robe: 0 }); const px = -Math.cos(a) * (R + .9), pz = -Math.sin(a) * (R + .9) + 1.4; at(p, px, 0, pz, Math.atan2(-px, -(pz - 1.4)) + PI / 2); s.add(p);
      const c = mesh(new THREE.BoxGeometry(.36, .5, .04), mat('#ffffff')); c.position.set(px, 2.25, pz); s.add(c);
      const pl = box(.5, .2, .05, perm ? mat('#ffd04a') : mat('#f6ecd2'), x * .98, 1.12, z * .98 + .02); s.add(pl);
      S.seats.push({ p, c, perm, v: 'y', i });
    }
    s.add(at(mesh(new THREE.CylinderGeometry(1.3, 1.3, .08, 40), bl), 0, .04, 1.4));
    const em = MK.sign('คณะมนตรีความมั่นคง', 4.4, .7, '#1f4f86', '#fff', 60); em.position.set(0, 4.6, -4.8); s.add(em);
    S.pm = S.seats.filter(q => q.perm); S.pm.forEach((q, k) => { q.name = P5[k]; });
    S.np = S.seats.filter(q => !q.perm); S.k = 10;
    S.rd = () => {
      S.np.forEach((q, i) => q.v = i < S.k ? 'y' : 'n');
      const yes = S.seats.filter(q => q.v === 'y').length, no = S.seats.filter(q => q.v === 'n').length, ab = 15 - yes - no, veto = S.pm.filter(q => q.v === 'n').map(q => q.name);
      S.seats.forEach(q => { q.c.material.color.set(VT[q.v][1]); });
      S.pm.forEach(q => { if (q.b) q.b.textContent = `${q.name}: ${VT[q.v][0]}`; });
      const ok = yes >= 9 && !veto.length, why = veto.length ? `${veto.join(' และ ')} เป็นสมาชิกถาวรที่คัดค้าน จึงเท่ากับใช้<b>สิทธิยับยั้ง (veto)</b>` : yes < 9 ? `ได้ ${yes} เสียง ไม่ถึง 9 เสียง` : 'ได้ 9 เสียงขึ้นไป และไม่มีสมาชิกถาวรคัดค้าน';
      S.ok = ok; if (S.ro) S.ro.innerHTML = `เห็นด้วย <b>${yes}</b> · คัดค้าน <b>${no}</b> · งดออกเสียง <b>${ab}</b><br>มติ <b style="color:${ok ? '#9be3a6' : '#ffb0a8'}">${ok ? 'ผ่าน' : 'ไม่ผ่าน'}</b> เพราะ${why}`;
    };
    const PR = { all: [10, 'yyyyy'], veto: [10, 'yyyny'], few: [3, 'yyyyy'], abs: [10, 'yyaya'] };
    S.pre = k => { const [n, v] = PR[k]; S.k = n; S.pm.forEach((q, i) => q.v = { y: 'y', n: 'n', a: 'a' }[v[i]]); S.rg && S.rg.set(n); S.rd(); };
    const C = (t, b) => () => X.card({ title: t, body: b });
    S.label('สหประชาชาติ', v3(0, 5.5, -4.8), { cls: 'poi', fn: C('สหประชาชาติ (United Nations)', '<p>ตั้งอย่างเป็นทางการ <b>24 ตุลาคม 1945</b> หลังสงครามโลกครั้งที่ 2 เพื่อรักษาสันติภาพ ส่งเสริมสิทธิมนุษยชน และพัฒนาความเป็นอยู่ของผู้คน</p><p>ไทยเข้าเป็นสมาชิกลำดับที่ <b>55</b> เมื่อ 16 ธันวาคม 1946</p><p><b>สมัชชาใหญ่</b> ให้ทุกประเทศสมาชิกมีเสียงเท่ากันประเทศละ 1 เสียง ส่วน<b>คณะมนตรีความมั่นคง</b>ในห้องนี้ดูแลเรื่องสันติภาพโดยตรง</p>') });
    S.label('ที่นั่ง 15 ประเทศ', v3(4.6, 2.6, 1.2), { cls: 'poi', fn: C('ใครนั่งในห้องนี้', '<ul><li><b>สมาชิกถาวร 5 ประเทศ</b> ป้ายสีเหลือง คือ จีน ฝรั่งเศส รัสเซีย อังกฤษ และสหรัฐฯ</li><li><b>สมาชิกไม่ถาวร 10 ประเทศ</b> เลือกตั้งจากสมัชชาใหญ่ อยู่วาระละ 2 ปี</li><li>มติสำคัญต้องได้อย่างน้อย <b>9 เสียง</b> และสมาชิกถาวรต้องไม่คัดค้าน</li></ul><p>การงดออกเสียงของสมาชิกถาวรไม่นับว่าเป็นการยับยั้ง</p>') });
    S.view = { target: [0, 1.5, -.4], th: 0, ph: 1.0, r: 11.5, min: 6, max: 22, phMin: .35, phMax: 1.45 }; S.wide = 1.5;
    S.enter = () => S.pre('all');
    S.dock = d => { d.btn('ทุกประเทศเห็นด้วย', () => S.pre('all')); d.btn('สมาชิกถาวรคัดค้าน 1', () => S.pre('veto')); d.btn('เสียงไม่พอ', () => S.pre('few')); d.btn('ถาวรงดออกเสียง', () => S.pre('abs')); d.newRow(); S.pm.forEach(q => { q.b = d.btn(q.name, () => { q.v = { y: 'n', n: 'a', a: 'y' }[q.v]; S.rd(); }, 'tg'); }); d.newRow(); S.rg = d.range('ไม่ถาวรเห็นด้วย', 0, 10, 1, S.k, v => v + ' ประเทศ', v => { S.k = v; S.rd(); }); d.newRow(); S.ro = d.read(); S.rd(); };
    S.update = (dt, t) => { S.seats.forEach((q, i) => { const up = q.v === 'y'; q.c.position.y = 2.25 + (up ? .12 + Math.sin(t * 3 + i) * .04 : 0); }); };
  }
});

/* ======================================================================
   6.5 ข. อาเซียน: จาก 5 เป็น 11 ประเทศ
   ====================================================================== */
const AS = [['ไทย', 1967, 0, -.2, 1.2, 1.4], ['อินโดนีเซีย', 1967, .6, 3.4, 3.6, 1.1], ['มาเลเซีย', 1967, .4, 1.5, 1.4, .8], ['ฟิลิปปินส์', 1967, 3.6, -.4, .9, 2], ['สิงคโปร์', 1967, .9, 2.3, .4, .4],
  ['บรูไน', 1984, 2.4, 1.6, .5, .4], ['เวียดนาม', 1995, 1.8, -.8, .7, 2.4], ['ลาว', 1997, 1, -1.4, .8, 1], ['เมียนมา', 1997, -1.2, -1.2, 1.1, 2.2], ['กัมพูชา', 1999, 1.1, .3, .9, .8], ['ติมอร์-เลสเต', 2025, 3.4, 4.3, .8, .4]];
X.def('asean', {
  title: 'อาเซียนจาก 5 เป็น 11 ประเทศ', help: 'เลื่อนปีแล้วดูประเทศเข้าเป็นสมาชิก ภาพนี้วางประเทศตามทิศโดยประมาณ ไม่ใช่แผนที่จริง',
  build(S) {
    const s = M.museum(S, { R: 10 }); const tb = KT.table(9.6, 7.4, 1); s.add(tb); const top = 1.06;
    s.add(at(mesh(new THREE.BoxGeometry(9.4, .02, 7.2), mat('#8fc6e6')), 0, top + .01, .9));
    S.c = AS.map(([n, y, x, z, w, d]) => { const m = mat('#b8b2a6', { roughness: .7 }); const b = mesh(new THREE.BoxGeometry(w, .3, d), m); b.position.set(x - .8, top + .15, z - .5); s.add(b); return { n, y, b, m, L: S.label(n, b, { cls: 'city', dy: .35 }) }; });
    S.Y = S.label('', v3(0, 3.6, -2.6), { cls: 'big' }); S.y = 2025; S.play = 0;
    const C = (t, b) => () => X.card({ title: t, body: b });
    S.label('ปฏิญญากรุงเทพ', v3(-4.2, 1.9, 3), { cls: 'poi', fn: C('ปฏิญญากรุงเทพ 8 สิงหาคม 1967', '<p>รัฐมนตรีต่างประเทศของ <b>อินโดนีเซีย มาเลเซีย ฟิลิปปินส์ สิงคโปร์ และไทย</b> ลงนามในปฏิญญาอาเซียนที่กรุงเทพฯ ตั้ง<b>สมาคมประชาชาติแห่งเอเชียตะวันออกเฉียงใต้</b></p><p>เป้าหมายคือร่วมมือทางเศรษฐกิจ สังคม และวัฒนธรรม และรักษาสันติภาพในภูมิภาค ช่วงนั้นเป็นสงครามเย็น หลายประเทศกังวลเรื่องความขัดแย้งในภูมิภาค</p>') });
    S.label('สมาชิกใหม่ 2025', v3(3.6, 1.9, 4.2), { cls: 'poi', fn: C('สมาชิกลำดับที่ 11', '<p><b>ติมอร์-เลสเต</b> เข้าเป็นสมาชิกลำดับที่ 11 เมื่อ <b>26 ตุลาคม 2025</b> ในการประชุมสุดยอดอาเซียนครั้งที่ 47 นับเป็นการขยายสมาชิกครั้งแรกในรอบกว่า 25 ปี</p>') });
    S.set = y => { S.y = y; const j = S.c.filter(o => y >= o.y), m = Math.max(...j.map(o => o.y)); S.c.forEach(o => o.L.on = y >= o.y && o.y === m); S.rg && S.rg.set(Math.floor(y)); S.Y.text(`ค.ศ. ${Math.round(y)}`); if (S.ro) { const nw = j.filter(o => o.y === m && m > 1967).map(o => o.n); S.ro.innerHTML = `สมาชิก <b>${j.length}</b> ประเทศ${nw.length ? ` · เพิ่งเข้าร่วม: <b>${nw.join(' · ')}</b> (${m})` : ' · ผู้ก่อตั้ง 5 ประเทศ'}`; } };
    S.view = { target: [0, 1.4, .4], th: 0, ph: .9, r: 13.5, min: 6, max: 22, phMin: .3, phMax: 1.4 }; S.wide = 1.6;
    S.enter = () => S.set(S.y);
    S.dock = d => { S.rg = d.range('ปี ค.ศ.', 1967, 2025, 1, S.y, v => v, v => { S.play = 0; S.set(v); }); d.btn('ดูการขยายทีละปี', () => { S.set(1967); S.play = 1; }, 'pri'); d.newRow(); S.ro = d.read(); S.set(S.y); };
    S.update = (dt, t) => {
      if (S.play) { const y = S.y + dt * 4; if (y >= 2025) { S.play = 0; S.set(2025); } else S.set(y); S.rg && S.rg.set(Math.floor(S.y)); }
      const k = 1 - Math.exp(-dt * 4); for (const o of S.c) { const on = S.y >= o.y; o.m.color.lerp(new THREE.Color(on ? (o.y === 1967 ? '#4fa37a' : '#f0b44c') : '#b8b2a6'), k); o.b.scale.y += ((on ? 1 : .3) - o.b.scale.y) * k; }
    };
  }
});

/* ======================================================================
   6.6 ก. วิกฤตต้มยำกุ้ง 1997: โดมิโนล้มต่อกัน
   ====================================================================== */
const DOM = [['กู้เงินระยะสั้น', 'ธุรกิจกู้เงินต่างประเทศระยะสั้นจำนวนมาก หนี้ระยะสั้นมีถึงราว 65% ของหนี้ต่างประเทศทั้งหมด'], ['ฟองสบู่อสังหาฯ', 'เงินกู้ไหลไปลงทุนและเก็งกำไรอสังหาริมทรัพย์มากเกินไป สถาบันการเงินปล่อยกู้หละหลวม'],
  ['ส่งออกชะลอ', 'ปี 1996 การส่งออกชะลอตัวมาก ประเทศขาดดุลบัญชีเดินสะพัดสูง'], ['ค่าเงินถูกโจมตี', 'นักเก็งกำไรโจมตีค่าเงินบาท ธนาคารแห่งประเทศไทยใช้ทุนสำรองปกป้อง จนทุนสำรองลดจาก 38,700 ล้านดอลลาร์ (1996) เหลือ 2,850 ล้านดอลลาร์'],
  ['ลอยค่าเงินบาท', '<b>2 กรกฎาคม 1997</b> ประกาศลอยค่าเงินบาท เลิกผูกค่าเงินไว้ราว 25 บาทต่อดอลลาร์ ค่าเงินบาทอ่อนลงมาก หนี้ที่เป็นเงินดอลลาร์จึงกลายเป็นเงินบาทมากขึ้น'],
  ['ปิดบริษัทเงินทุน', 'บริษัทเงินทุนถูกปิด <b>58</b> แห่ง ธุรกิจล้ม คนตกงานจำนวนมาก'], ['ลามทั่วเอเชีย', 'วิกฤตลามไปหลายประเทศในเอเชีย จึงเรียกว่า<b>วิกฤตการเงินเอเชีย</b> ไทยเรียกว่า<b>วิกฤตต้มยำกุ้ง</b>']];
X.def('crisis', {
  title: 'วิกฤตต้มยำกุ้ง 1997', help: 'กดผลักโดมิโนทีละตัว ดูว่าปัญหาหนึ่งพาไปสู่อีกปัญหาอย่างไร',
  build(S) {
    const s = M.museum(S, { R: 10 }); const tb = KT.table(11, 3, 1); s.add(tb); const top = 1.06;
    S.d = DOM.map(([n, b], i) => { const g = grp(); const m = mat(['#f3b4ac', '#f8d49a', '#fde3a7', '#cfe6a0', '#b4dcf2', '#d9c4ec', '#f5c3d6'][i]); const blk = box(.5, 1.8, .26, m, 0, .9, 0); g.add(blk); const sg = MK.sign(String(i + 1), .4, .4, '#fff', '#3a2618', 200); sg.position.set(0, 1.4, .14); g.add(sg); at(g, -4.5 + i * 1.5, top, 0); s.add(g); return { n, b, g, a: 0, L: S.label(n, v3(-4.5 + i * 1.5, top + 2.3, 0), { cls: 'city' }) }; }); S.d.forEach(o => o.L.on = false);
    S.i = 0; S.coin = mesh(new THREE.CylinderGeometry(.5, .5, .08, 32), M.gold()); S.coin.rotation.x = PI / 2; S.coin.position.set(5.6, top + .55, 0); s.add(S.coin);
    S.label('ค่าเงินบาท', S.coin, { cls: 'poi', dy: .8, fn: () => X.card({ title: 'บทเรียนจากวิกฤต', body: '<ul><li>อย่ากู้เงินระยะสั้นจากต่างประเทศมากเกินไป</li><li>สถาบันการเงินต้องตรวจสอบก่อนปล่อยกู้</li><li>ประเทศต้องมีทุนสำรองพอ</li></ul><p>วิกฤตนี้แสดงว่าในโลกาภิวัตน์ ปัญหาการเงินของประเทศหนึ่งลามไปประเทศอื่นได้เร็วมาก</p>' }) });
    S.go = n => { S.i = Math.max(0, Math.min(DOM.length, n)); S.d.forEach((o, i) => o.L.on = i === Math.max(0, S.i - 1)); if (S.ro) S.ro.innerHTML = S.i ? `<b>${S.i}. ${DOM[S.i - 1][0]}</b> ${DOM[S.i - 1][1]}` : 'โดมิโนยังตั้งอยู่ครบ 7 ตัว กดผลักตัวแรกเพื่อเริ่ม'; S.nx && (S.nx.disabled = S.i >= DOM.length); };
    S.view = { target: [0, 1.8, 0], th: -.45, ph: 1.2, r: 12, min: 6, max: 20, phMin: .4, phMax: 1.5 }; S.wide = 1.6;
    S.enter = () => S.go(0);
    S.dock = d => { S.nx = d.btn('ผลักโดมิโนตัวถัดไป', () => S.go(S.i + 1), 'pri'); d.btn('ตั้งใหม่', () => S.go(0)); d.newRow(); S.ro = d.read(); S.go(S.i); };
    S.update = (dt, t) => { const k = 1 - Math.exp(-dt * 5); S.d.forEach((o, i) => { const tg = i < S.i ? -1.2 : 0; o.a += (tg - o.a) * k; o.g.rotation.z = o.a; }); S.coin.rotation.z += dt * (S.i >= 5 ? 3 : .6); S.coin.position.y = 1.6 + (S.i >= 5 ? -.4 : 0); };
  }
});

/* ======================================================================
   6.6 ข. โลกร้อน: เลื่อนอุณหภูมิ ดูน้ำแข็งและระดับน้ำทะเล
   ====================================================================== */
X.def('climate', {
  title: 'โลกร้อนขึ้นกี่องศา', help: 'เลื่อนอุณหภูมิที่เพิ่มขึ้น แล้วดูน้ำแข็งละลายและน้ำทะเลสูงขึ้น ภาพนี้ขยายให้เห็นชัด ไม่ใช่ขนาดจริง',
  build(S) {
    const s = M.museum(S, { R: 10 }); const tb = KT.table(10, 5, 1); s.add(tb); const top = 1.06;
    const land = mesh(new THREE.BoxGeometry(4.6, .5, 4.6), mat('#9cc765')); land.position.set(2.4, top + .25, 0); s.add(land);
    for (let i = 0; i < 5; i++) { const h = M.house(1.6, 1.4, 1.4, ['#f3b27a', '#f6dc8c', '#e6d6b8'][i % 3]); h.scale.setScalar(.38); at(h, 1.2 + (i % 3) * 1, top + .5, -1.2 + Math.floor(i / 3) * 1.6); s.add(h); }
    S.sea = mesh(new THREE.BoxGeometry(9.6, .3, 4.8), new THREE.MeshStandardMaterial({ color: '#4f9fd8', transparent: true, opacity: .82, roughness: .2 })); S.sea.position.set(0, top + .15, 0); s.add(S.sea);
    S.ice = mesh(new THREE.ConeGeometry(1.4, 1.6, 7), mat('#f2f8fc', { roughness: .4 })); S.ice.position.set(-2.8, top + .9, .4); s.add(S.ice);
    S.th = grp(cyl(.16, .16, 3, mat('#ffffff', { transparent: true, opacity: .5 }), 0, 1.5, 0, 20), sph(.32, mat('#d9483b'), 0, 0, 0)); S.mer = cyl(.1, .1, 1, mat('#d9483b'), 0, .5, 0, 16); S.th.add(S.mer); at(S.th, -4.4, top + .3, -1.8); s.add(S.th);
    for (const [v, t] of [[1.5, '1.5 °C'], [2, '2 °C']]) { const tk = box(.5, .04, .04, mat('#2a2a2a'), 0, .3 + v * .9, 0); S.th.add(tk); S.label(t, v3(-4.4 + .6, top + .6 + v * .9, -1.8), { cls: 'city' }); }
    S.sun = sph(.7, glow('#ffd45e', 1.2), 3.6, 5.2, -3.4); s.add(S.sun);
    S.v = 0;
    const C = (t, b) => () => X.card({ title: t, body: b });
    S.label('ความตกลงปารีส', v3(0, 4.4, -2.4), { cls: 'poi', fn: C('ความตกลงปารีส 2015', '<p>ตกลงกันที่การประชุม COP21 กรุงปารีส <b>12 ธันวาคม 2015</b> มีผลบังคับ 4 พฤศจิกายน 2016</p><ul><li>รักษาให้โลกร้อนขึ้น<b>ต่ำกว่า 2 องศาเซลเซียส</b>เทียบกับก่อนยุคอุตสาหกรรม</li><li>พยายามไม่ให้เกิน <b>1.5 องศาเซลเซียส</b></li><li>ทุกประเทศส่งแผนลดก๊าซเรือนกระจกของตนทุก 5 ปี</li></ul><p>เป็นตัวอย่างปัญหาที่ประเทศเดียวแก้ไม่ได้ ต้องร่วมมือกันทั้งโลก</p>') });
    S.label('ทำไมโลกร้อน', v3(3.6, 6.2, -3.4), { cls: 'poi', fn: C('ก๊าซเรือนกระจก', '<p>การเผาถ่านหิน น้ำมัน และก๊าซธรรมชาติ ปล่อยคาร์บอนไดออกไซด์ ก๊าซนี้เก็บความร้อนไว้ในบรรยากาศเหมือนผ้าห่ม โลกจึงร้อนขึ้นช้า ๆ</p><p>การปฏิวัติอุตสาหกรรม (บทที่ 4) เป็นจุดเริ่มต้นของการเผาเชื้อเพลิงจำนวนมาก</p>') });
    S.set = v => { S.v = v; if (S.ro) S.ro.innerHTML = `โลกร้อนขึ้น <b>${v.toFixed(1)} °C</b> จากก่อนยุคอุตสาหกรรม · ${v <= 1.5 ? 'อยู่ในเป้าที่ความตกลงปารีส<b>พยายามรักษา</b>' : v <= 2 ? 'เกินเป้า 1.5 °C แต่ยัง<b>ไม่เกิน 2 °C</b>' : '<b>เกินเป้าของความตกลงปารีส</b> น้ำแข็งละลายมาก น้ำทะเลสูง และภัยธรรมชาติรุนแรงขึ้น'}`; };
    S.view = { target: [0, 1.6, 0], th: .35, ph: 1.12, r: 12.5, min: 6, max: 20, phMin: .4, phMax: 1.5 }; S.wide = 1.5;
    S.enter = () => S.set(S.v);
    S.dock = d => { S.rg = d.range('ร้อนขึ้น', 0, 3, .1, S.v, v => (+v).toFixed(1) + ' °C', v => S.set(+v)); d.btn('1.5 °C', () => { S.rg.set(1.5); S.set(1.5); }); d.btn('2 °C', () => { S.rg.set(2); S.set(2); }); d.newRow(); S.ro = d.read(); S.set(S.v); };
    S.update = (dt, t) => { const k = 1 - Math.exp(-dt * 3), f = S.v / 3; S.sea.scale.y += ((1 + f * .9) - S.sea.scale.y) * k; S.sea.position.y = 1.06 + .15 * S.sea.scale.y; S.ice.scale.setScalar(S.ice.scale.x + ((1 - f * .8) - S.ice.scale.x) * k); S.mer.scale.y += ((.6 + S.v * .9) - S.mer.scale.y) * k; S.mer.position.y = S.mer.scale.y / 2; S.sun.scale.setScalar(1 + f * .3 + Math.sin(t * 2) * .03); };
  }
});

/* ======================================================================
   ห้องจัดแสดงหน้าแรก
   ====================================================================== */
X.def('hall', {
  title: 'ห้องจัดแสดงโลกปัจจุบัน', help: 'แตะป้ายเพื่อเข้าบทเรียน ลากเพื่อหมุนดูรอบห้อง',
  build(S) {
    const s = M.museum(S, { R: 9 }); const ped = (x, z) => { const p = M.pedestal(.9, 1.1); at(p, x, 0, z); s.add(p); };
    S.gl = grp(sph(.55, mat('#5fa8d8'), 0, .6, 0)); at(S.gl, -3.2, 1.12, 0); s.add(S.gl); ped(-3.2, 0);
    const f = grp(rod([0, 0, 0], [0, 1.6, 0], .03, M.pole())); S.fl = MK.flag(['#6fb4e6'], true, .9, .6); S.fl.position.y = 1.3; f.add(S.fl); at(f, 0, 1.12, -1.2); s.add(f); ped(0, -1.2);
    S.dm = grp(...[0, 1, 2].map(i => box(.16, .7, .08, mat(['#f3b4ac', '#f8d49a', '#cfe6a0'][i]), (i - 1) * .3, .35, 0))); at(S.dm, 3.2, 1.12, 0); s.add(S.dm); ped(3.2, 0);
    S.label('บทที่ 1 สหประชาชาติ', v3(-3.2, 2.6, 0), { cls: 'poi', fn: () => X.open(1) }); S.label('บทที่ 2 อาเซียน', v3(0, 3.3, -1.2), { cls: 'poi', fn: () => X.open(2) }); S.label('บทที่ 3 ประเด็นร่วมสมัย', v3(3.2, 2.6, 0), { cls: 'poi', fn: () => X.open(3) });
    S.view = { target: [0, 1.8, 0], th: 0, ph: 1.22, r: 10.5, min: 5, max: 16, phMin: .5, phMax: 1.5 }; S.wide = 1.5;
    S.update = (dt, t) => { S.gl.rotation.y += dt * .4; S.dm.rotation.y -= dt * .25; MK.wave(S.fl, t); };
  }
});
