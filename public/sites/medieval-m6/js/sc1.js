/* ฉากของเรื่องสมัยกลาง: พีระมิดฟิวดัล คฤหาสน์ มหาวิหาร สงครามครูเสด และบ้านแห่งปัญญา */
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

const sand = () => mat('#e8cf9c', { roughness: .95 }), water = (o = .85) => new THREE.MeshStandardMaterial({ color: '#4f9fd8', transparent: true, opacity: o, roughness: .2 });
const C = (t, b) => () => X.card({ title: t, body: b });
const day = (S, o) => { const s = M.day(S, o); s.background = new THREE.Color(o.sky); s.fog = new THREE.Fog(o.sky, 45, 95); return s; };
/* ======================================================================
   3.1 ระบบฟิวดัล: คฤหาสน์ของลอร์ดกับกาฬโรค
   ====================================================================== */
const RANK = [['king', 'กษัตริย์', 'ยกที่ดิน (ฟีฟ) ให้ขุนนาง และเรียกทหารจากขุนนางเมื่อมีสงคราม'], ['lord', 'ขุนนาง (ลอร์ด)', 'สาบานจงรักภักดีต่อกษัตริย์ ส่งทหาร และปกครองคฤหาสน์ของตน'], ['knight', 'อัศวิน', 'รบและคุ้มครองขุนนาง ได้ที่ดินผืนเล็กเป็นค่าตอบแทน'], ['serf', 'ไพร่ ทาสติดที่ดิน', 'ทำนาบนที่ดินของขุนนาง แบ่งผลผลิตให้ขุนนางและโบสถ์ ย้ายไปไหนเองไม่ได้']];
X.def('feudal', {
  title: 'คฤหาสน์ของลอร์ด', help: 'เลือกชั้นของคนเพื่อดูหน้าที่ แล้วเปิดกาฬโรค ดูว่าเมื่อคนทำนาหายไปราว 1 ใน 3 ค่าจ้างและอำนาจต่อรองของไพร่เปลี่ยนไปอย่างไร',
  build(S) {
    const s = day(S, { R: 16, sky: '#c9e0ef', ground: '#7fae4a' }); s.add(at(mesh(new THREE.CircleGeometry(40, 48).rotateX(-PI / 2), mat('#8fbf58')), 0, 0, 0));
    const ca = KT.castle(); at(ca, 0, 0, -9); s.add(ca); const ch = KT.church({ L: 3.4, W: 1.8, H: 1.8, T: 3.4, tw: 1, sp: 1.6 }); at(ch, 7, 0, -6, -.4); s.add(ch);
    for (let i = 0; i < 4; i++) { const h = M.house(1.6, 1.2, 1.4, '#e6d6b8'); at(h, -9 + i * 2.2, 0, -3 - (i % 2) * .8, .3); s.add(h); }
    for (let i = 0; i < 6; i++) s.add(box(4.4, .06, 2.4, mat(i % 2 ? '#d9c06a' : '#b9d98a'), -6 + (i % 3) * 4.8, .04, 2.6 + Math.floor(i / 3) * 2.8));
    for (const [x, z] of [[-12, -8], [12, 2], [-12, 6], [11, -10]]) { const t = M.tree(1.1); at(t, x, 0, z); s.add(t); }
    const mk = (o, x, z, ry = 0) => { const p = KT.who(o); at(p, x, 0, z, ry); s.add(p); return p; };
    S.king = mk({ hat: 'crown', cloth: '#8e2430', cloth2: '#c9a04e' }, 0, -5.4); S.lord = [mk({ cloth: '#3f5f8a', cloth2: '#c9a04e', hat: 'cap', hatc: '#3f5f8a' }, -2, -4.6, .3), mk({ cloth: '#3f5f8a', cloth2: '#c9a04e', hat: 'cap', hatc: '#3f5f8a' }, 2, -4.6, -.3)];
    S.knight = [-3.5, 0, 3.5].map(x => mk({ cloth: '#b8bfc6', cloth2: '#8e2430', hat: 'cap', hatc: '#8a9096' }, x, -2.4));
    S.serf = []; for (let i = 0; i < 12; i++) S.serf.push(mk({ cloth: ['#c9a77a', '#a68a62', '#b99a6e'][i % 3], cloth2: '#6b5a40' }, -7 + (i % 6) * 2.8, 3 + Math.floor(i / 6) * 2.8, PI));
    S.groups = { king: [S.king], lord: S.lord, knight: S.knight, serf: S.serf };
    S.ring = mesh(new THREE.TorusGeometry(.6, .06, 8, 32).rotateX(PI / 2), mat('#ffd04a', { emissive: '#ffb020', emissiveIntensity: .6 })); S.rings = []; s.add(S.ring); S.ring.visible = false;
    S.label('ปราสาทของลอร์ด', v3(0, 5.2, -9), { cls: 'poi', fn: C('คฤหาสน์ (แมเนอร์)', '<p>ที่ดินของขุนนางคนหนึ่ง มีปราสาท โบสถ์ ไร่นา และหมู่บ้านของไพร่ ผลิตอาหารและของใช้<b>เองเกือบทั้งหมด</b> จึงค้าขายและใช้เงินน้อย</p>') });
    S.label('โบสถ์', v3(7, 5.2, -6), { cls: 'poi', fn: C('โบสถ์ประจำคฤหาสน์', '<p>ไพร่ต้องแบ่งผลผลิตราว<b>หนึ่งในสิบ</b>ให้โบสถ์ เรียกว่าภาษีศาสนา นักบวชประกอบพิธีตั้งแต่เกิดจนตาย</p>') });
    S.k = 'serf'; S.pl = 0;
    S.rd = () => { if (!S.ro) return; const r = RANK.find(q => q[0] === S.k); S.ro.innerHTML = `<b>${r[1]}</b>: ${r[2]}<br>${S.pl ? 'กาฬโรค ค.ศ. 1347 คนทำนาหายไปราว <b>1 ใน 3</b> แรงงานขาด ไพร่ขอค่าจ้างสูงขึ้นและย้ายไปทำงานที่อื่น ระบบฟิวดัลจึงอ่อนแอลง' : 'ก่อนกาฬโรค: คนทำนามีมาก ขุนนางมีอำนาจเหนือไพร่'}`; };
    S.view = { target: [0, 1.4, -2], th: 0, ph: 1.05, r: 22, min: 8, max: 34, phMin: .3, phMax: 1.45 }; S.wide = 1.5;
    S.enter = () => S.rd();
    S.dock = d => { S.sg = d.seg('ชั้น', RANK.map(q => [q[0], q[1].split(' ')[0]]), S.k, v => { S.k = v; S.rd(); }); d.newRow(); d.toggle('กาฬโรคระบาด', !!S.pl, v => { S.pl = v ? 1 : 0; S.rd(); }); d.newRow(); S.ro = d.read(); S.rd(); };
    S.update = (dt, t) => { S.serf.forEach((p, i) => { p.visible = !S.pl || i % 3 !== 1; p.position.y = Math.max(0, Math.sin(t * 3 + i)) * .03; });
      const G = S.groups[S.k]; S.ring.visible = true; const q = G[Math.floor(t * .8) % G.length]; S.ring.position.set(q.position.x, .08, q.position.z); S.ring.scale.setScalar(1 + Math.sin(t * 4) * .08); };
  }
});

/* ======================================================================
   3.2 มหาวิหาร: คริสตจักรกับภาษีศาสนา
   ====================================================================== */
X.def('church', {
  title: 'คริสตจักรในสมัยกลาง', help: 'เลื่อนผลผลิตของหมู่บ้าน ดูว่าต้องแบ่งให้โบสถ์เท่าไร แตะป้ายเพื่ออ่านบทบาทด้านศาสนา การเมือง และความรู้',
  build(S) {
    const s = day(S, { R: 16, sky: '#cfe0ee', ground: '#9fbf6a' }); s.add(at(mesh(new THREE.CircleGeometry(40, 48).rotateX(-PI / 2), mat('#b8c79a')), 0, 0, 0));
    const ch = KT.church({ L: 7, W: 3.4, H: 3.4, T: 7, tw: 1.9, sp: 3.2 }); at(ch, 0, 0, -6, PI); s.add(ch);
    const pope = KT.who({ hat: 'mitre', cloth: '#f3ead2', cloth2: '#c9a04e', staff: 1 }); at(pope, -1.8, 0, 2.6); s.add(pope);
    const emp = KT.who({ hat: 'crown', cloth: '#8e2430', cloth2: '#c9a04e' }); at(emp, 1.6, 0, 2.6, -.2); s.add(emp);
    const desk = grp(box(1.4, .08, .9, M.wood(), 0, .9, 0), box(.1, .9, .1, M.wood(), -.6, .45, -.35), box(.1, .9, .1, M.wood(), .6, .45, .35), box(.1, .9, .1, M.wood(), .6, .45, -.35), box(.1, .9, .1, M.wood(), -.6, .45, .35)); const bk = KT.book('#6b2f1e', 1); at(bk, 0, .96, 0); desk.add(bk, at(KT.candle(.3), .5, .94, -.2)); at(desk, -6, 0, -2.4); s.add(desk);
    const monk = KT.who({ hat: 'tonsure', cloth: '#6b4a2e', cloth2: '#4a3220' }); at(monk, -6, 0, -1.3, PI); s.add(monk);
    S.sacks = []; for (let i = 0; i < 10; i++) { const k = M.sack('#d9b86a'); at(k, 4 + (i % 5) * .9, 0, 1 + Math.floor(i / 5) * 1); s.add(k); S.sacks.push(k); }
    S.cart = box(1.6, .5, 1, M.wood(), 4.8, .5, -2.4); s.add(S.cart);
    S.label('พระสันตะปาปา', v3(-1.8, 2.7, 2.6), { cls: 'poi', fn: C('พระสันตะปาปา', '<p>ผู้นำของคริสตจักรโรมันคาทอลิกที่กรุงโรม ค.ศ. 800 พระสันตะปาปาสวมมงกุฎให้<b>ชาร์เลอมาญ</b>เป็นจักรพรรดิ แสดงว่าคริสตจักรรับรองอำนาจของผู้ปกครอง</p><p>ผู้ที่ขัดขืนอาจถูก<b>ตัดขาดจากศาสนา</b> ซึ่งชาวคริสต์กลัวมาก</p>') });
    S.label('จักรพรรดิ', v3(1.6, 2.4, 2.6), { cls: 'poi', fn: C('คริสตจักรกับกษัตริย์', '<p>คริสตจักรกับกษัตริย์แข่งอำนาจกันตลอดสมัยกลาง ใครจะแต่งตั้งบิชอป ใครเก็บภาษีได้ เป็นเรื่องที่ขัดแย้งกันบ่อย</p>') });
    S.label('นักบวชคัดลอกหนังสือ', v3(-6, 2.7, -2.4), { cls: 'poi', fn: C('อารามและความรู้', '<p>ก่อนมีการพิมพ์ นักบวชใน<b>อาราม</b>คัดลอกหนังสือด้วยมือ ช่วยรักษาความรู้ไว้ ต่อมาเกิด<b>มหาวิทยาลัย</b> เช่น โบโลญญา ปารีส และออกซฟอร์ด</p>') });
    S.label('มหาวิหารแบบโกธิก', v3(2.4, 6, -6), { cls: 'poi', fn: C('ศิลปะแบบโกธิก', '<p>มหาวิหารสูง หลังคาแหลม หน้าต่าง<b>กระจกสี</b>เล่าเรื่องในคัมภีร์ไบเบิลให้คนที่อ่านหนังสือไม่ออกได้ดู</p>') });
    S.n = 10;
    S.rd = () => { if (S.ro) S.ro.innerHTML = `หมู่บ้านเก็บข้าวได้ <b>${S.n * 10}</b> กระสอบ ต้องแบ่งให้โบสถ์ <b>${S.n}</b> กระสอบ (หนึ่งในสิบ)<br>คริสตจักรจึงร่ำรวยและมีที่ดินมาก ซึ่งต่อมาทำให้คนวิจารณ์ จนเกิดการปฏิรูปศาสนา ค.ศ. 1517`; };
    S.view = { target: [0, 2.4, -2], th: .2, ph: 1.15, r: 19, min: 7, max: 32, phMin: .3, phMax: 1.45 }; S.wide = 1.5;
    S.enter = () => S.rd();
    S.dock = d => { d.range('ผลผลิต', 2, 10, 1, S.n, v => v * 10 + ' กระสอบ', v => { S.n = v; S.rd(); }); d.newRow(); S.ro = d.read(); S.rd(); };
    S.update = (dt, t) => { const k = Math.min(S.sacks.length, S.n); S.sacks.forEach((q, i) => { const go = i < Math.max(1, Math.round(S.n / 10)) ; q.position.x += ((go ? 4.4 + i * .5 : 4 + (i % 5) * .9) - q.position.x) * dt * 2; q.position.z += ((go ? -2.4 : 1 + Math.floor(i / 5)) - q.position.z) * dt * 2; q.position.y = go ? .8 : 0; q.visible = i < k || go; }); };
  }
});

/* ======================================================================
   3.3 สงครามครูเสด: เดินทัพจากแคลร์มงต์ถึงเยรูซาเลม
   ====================================================================== */
const CRU = [['1095', 'แคลร์มงต์', 0, 'สันตะปาปา<b>เออร์บันที่ 2</b> กล่าวที่สภาแคลร์มงต์ ฝรั่งเศส 27 พ.ย. 1095 เรียกร้องให้ชาวคริสต์ไปช่วยไบแซนไทน์และยึดเยรูซาเลม'], ['1097', 'คอนสแตนติโนเปิล', .45, 'กองทัพครูเสดรวมตัวที่คอนสแตนติโนเปิล เมืองหลวงของจักรวรรดิไบแซนไทน์ แล้วข้ามไปเอเชียไมเนอร์'], ['1099', 'เยรูซาเลม', 1, 'ครูเสดครั้งที่ 1 ยึด<b>เยรูซาเลม</b>ได้ 15 ก.ค. 1099 และตั้งรัฐครูเสดหลายแห่ง'], ['1187', 'ซาลาดินยึดคืน', 1, '<b>ซาลาดิน</b>ผู้นำมุสลิมยึดเยรูซาเลมคืน ครูเสดครั้งต่อ ๆ มาส่วนใหญ่ล้มเหลว'], ['1291', 'สิ้นสุด', 1, 'ครูเสดเสียฐานสุดท้ายในดินแดนตะวันออก แต่ผลระยะยาวคือ<b>การค้า</b>ของเวนิสและเจนัวรุ่งเรือง และ<b>ความรู้</b>จากโลกอิสลามเข้าสู่ยุโรป']];
X.def('crusade', {
  title: 'เส้นทางครูเสด', help: 'เลือกปีหรือกดเดินทัพ ดูกองทัพจากยุโรปไปเยรูซาเลม ธงบนเยรูซาเลมเปลี่ยนตามผู้ครอง เรือเวนิสเพิ่มขึ้นตามการค้า ภาพนี้วางเมืองตามทิศโดยประมาณ',
  build(S) {
    const s = M.museum(S, { R: 10 }); const tb = KT.table(15, 6, 1); s.add(tb); const top = 1.06;
    s.add(at(mesh(new THREE.BoxGeometry(14.6, .02, 5.6), mat('#9fd0ef')), 0, top + .01, 0));
    const land = (pts, c) => { const sh = new THREE.Shape(); sh.moveTo(...pts[0]); pts.slice(1).forEach(p => sh.lineTo(...p)); const m = mesh(new THREE.ExtrudeGeometry(sh, { depth: .06, bevelEnabled: false }).rotateX(-PI / 2), mat(c)); m.position.y = top + .02; s.add(m); };
    land([[-7, 2.6], [-1, 2.6], [-.6, 1.2], [-2.6, .2], [-4.4, .6], [-5, -.6], [-7, -.4]], '#efe2c0'); land([[-.4, 2.6], [7, 2.6], [7, -2.7], [3, -2.7], [2.4, -1.2], [1, -.6], [-.2, 1]], '#e8d6a8'); land([[-3, -.2], [-1.6, -1.2], [-2.2, -2.6], [-3.4, -2]], '#efe2c0');
    const P = [v3(-5.4, top + .1, -1.6), v3(-.2, top + .1, -1.4), v3(3.6, top + .1, 1.6)]; P.forEach(p => p.z *= -1);
    S.curve = new THREE.CatmullRomCurve3([P[0], v3(-3, top + .1, 2), P[1], v3(2, top + .1, .4), P[2]]); s.add(mesh(new THREE.TubeGeometry(S.curve, 80, .05, 6), mat('#c8302c')));
    [['แคลร์มงต์', P[0], '#3f5f8a'], ['คอนสแตนติโนเปิล', P[1], '#7a5aa0'], ['เยรูซาเลม', P[2], '#c8302c']].forEach(([n, p, c]) => { s.add(cyl(.22, .26, .26, mat(c), p.x, top + .14, p.z, 16)); S.label(n, v3(p.x, top + .7, p.z), { cls: 'poi', fn: () => S.go(n === 'แคลร์มงต์' ? 0 : n === 'เยรูซาเลม' ? 2 : 1) }); });
    S.flag = grp(box(.04, 1, .04, M.wood(), 0, .5, 0)); S.cloth = box(.5, .32, .02, mat('#ffffff'), .27, .82, 0); S.flag.add(S.cloth); S.flag.position.set(P[2].x, top + .1, P[2].z); s.add(S.flag);
    S.army = grp(); for (let i = 0; i < 5; i++) S.army.add(at(KT.who({ cloth: '#f3ead2', cloth2: '#c8302c', hat: 'cap', hatc: '#8a9096' }), (i % 3) * .35 - .35, 0, Math.floor(i / 3) * .35, 0, .28)); s.add(S.army);
    S.ships = []; for (let i = 0; i < 6; i++) { const m = M.mini('nao', '#c8302c'); at(m, -1.2 + i * .55, top + .05, -1.6 + (i % 2) * .4, PI / 2, .18); s.add(m); S.ships.push(m); }
    S.label('เวนิส', v3(-1.6, top + .6, -1.2), { cls: 'city' });
    S.i = 0; S.u = 0; S.tu = 0;
    S.go = i => { S.i = i; S.tu = CRU[i][2]; S.sg && S.sg.set(String(i)); if (S.ro) S.ro.innerHTML = `<b>ค.ศ. ${CRU[i][0]} · ${CRU[i][1]}</b><br>${CRU[i][3]}`; };
    S.view = { target: [0, 1.2, .3], th: 0, ph: .95, r: 12.5, min: 6, max: 22, phMin: .3, phMax: 1.45 }; S.wide = 1.7;
    S.enter = () => S.go(S.i);
    S.dock = d => { S.sg = d.seg('ปี ค.ศ.', CRU.map((q, i) => [String(i), q[0]]), String(S.i), v => S.go(+v)); d.newRow(); d.btn('เดินทัพครูเสดครั้งที่ 1', () => { S.u = 0; S.play = 1; S.go(0); }, 'pri'); d.newRow(); S.ro = d.read(); S.go(S.i); };
    S.update = (dt, t) => { if (S.play) { S.tu = Math.min(1, S.tu + dt * .2); const j = S.tu < .45 ? 0 : S.tu < 1 ? 1 : 2; if (j !== S.i) S.go(j); S.tu = j === 2 ? 1 : S.tu; if (S.i === 2) S.play = 0; else S.tu = Math.min(1, S.tu); } S.u += (S.tu - S.u) * (1 - Math.exp(-dt * 3));
      const p = S.curve.getPointAt(Math.min(1, S.u)); S.army.position.set(p.x, p.y, p.z); S.army.children.forEach((q, i) => q.position.y = Math.abs(Math.sin(t * 8 + i)) * .03);
      const who = S.i < 2 ? 'mus' : S.i === 2 ? 'chr' : 'mus'; S.cloth.material.color.set(who === 'chr' ? '#ffffff' : '#2f8a5a'); S.flag.rotation.y = Math.sin(t * 2) * .2;
      S.ships.forEach((m, i) => { m.visible = i < 1 + S.i * 1.3; m.position.x = -1.2 + i * .55 + Math.sin(t + i) * .05; }); };
  }
});

/* ======================================================================
   3.4 บ้านแห่งปัญญา: ตัวเลขฮินดู-อารบิกกับเลขโรมัน
   ====================================================================== */
const roman = n => [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']].reduce((a, [v, r]) => { while (n >= v) { a += r; n -= v; } return a; }, '');
X.def('wisdom', {
  title: 'บ้านแห่งปัญญา แบกแดด', help: 'กดแปลตำรา ดูตำรากรีก เปอร์เซีย และอินเดีย เข้ามาที่ชั้นหนังสือ แล้วเลื่อนตัวเลข เทียบเลขโรมันกับตัวเลขที่เราใช้วันนี้',
  build(S) {
    const s = M.museum(S, { R: 10 });
    const dome = mesh(new THREE.SphereGeometry(2.4, 32, 16, 0, PI * 2, 0, PI / 2), mat('#5fb0a0')); dome.position.set(0, 4.2, -5); s.add(dome, box(6, 4.2, 4, mat('#f1e4c8'), 0, 2.1, -5));
    for (const x of [-4.2, 4.2]) s.add(cyl(.35, .4, 7, mat('#f1e4c8'), x, 3.5, -5), at(mesh(new THREE.ConeGeometry(.45, 1, 12), mat('#5fb0a0')), x, 7.5, -5));
    S.shelf = grp(box(4.4, 2.6, .5, M.wood(), 0, 1.3, 0)); for (let r = 0; r < 3; r++) S.shelf.add(box(4.2, .06, .46, M.wood(), 0, .4 + r * .8, .02)); at(S.shelf, 0, .9, -2.4); s.add(S.shelf, box(4.4, .9, .5, M.wood(), 0, .45, -2.4));
    S.books = []; const C3 = ['#8e2430', '#2f6fae', '#c9a04e']; for (let i = 0; i < 24; i++) { const b = box(.14, .55, .38, mat(C3[i % 3]), 0, 0, 0); s.add(b); const r = Math.floor(i / 8), c = i % 8; S.books.push({ b, home: v3(-1.6 + c * .45, 1.62 + r * .8, -2.3), src: v3([-4.4, -4.4, 4.4][i % 3] + (Math.floor(i / 3) % 3 - 1) * .3, .3 + (Math.floor(i / 9)) * .56, [1.4, -1.8, 1.4][i % 3]) }); }
    const tb = KT.table(3, 1.4, 1); at(tb, 0, 0, 1.4); s.add(tb); const sch = KT.who({ cloth: '#f3ead2', cloth2: '#2f6f62', hat: 'coif', hatc: '#ffffff' }); at(sch, 0, 0, 2.4, PI); s.add(sch); const ast = M.astrolabe(); at(ast, 1, 1.06, 1.4, 0, .5); s.add(ast); const bk = KT.book('#2f6f62', 1); at(bk, -.6, 1.08, 1.4); s.add(bk);
    S.label('ตำรากรีก', v3(-4.4, 2.2, 1.4), { cls: 'city' }); S.label('ตำราเปอร์เซีย', v3(-4.4, 2.2, -1.8), { cls: 'city' }); S.label('ตำราอินเดีย', v3(4.4, 2.2, 1.4), { cls: 'city' });
    S.label('อัล-คอวาริซมี', v3(0, 3.4, 2.4), { cls: 'poi', fn: C('อัล-คอวาริซมี', '<p>นักคณิตศาสตร์ที่บ้านแห่งปัญญา พัฒนา<b>พีชคณิต</b> (algebra มาจากคำว่า al-jabr ในชื่อหนังสือของเขา) และคำว่า <b>algorithm</b> ก็มาจากชื่อของเขา</p><p>เขาช่วยเผยแพร่<b>ตัวเลขฮินดู-อารบิก</b>ที่มีเลขศูนย์ ซึ่งเกิดในอินเดีย</p>') });
    S.label('แอสโตรเลบ', v3(1.6, 1.5, 1.6), { cls: 'poi', fn: C('แอสโตรเลบ', '<p>เครื่องมือวัดมุมของดวงดาว ใช้บอกเวลา หาทิศ และหาทิศของมักกะฮ์เพื่อละหมาด นักวิชาการมุสลิมพัฒนาให้ละเอียดขึ้น ต่อมานักเดินเรือยุโรปก็ใช้</p>') });
    S.label('ตำราการแพทย์', v3(-1.6, 1.5, 1.6), { cls: 'poi', fn: C('อิบน์ ซีนา', '<p>นักปราชญ์และแพทย์ชาวเปอร์เซีย เขียนตำราการแพทย์เล่มใหญ่ที่มหาวิทยาลัยในยุโรปใช้สอนหลายร้อยปี</p>') });
    S.tr = 0; S.n = 1453;
    S.rd = () => { if (S.ro) S.ro.innerHTML = `${S.tr ? 'แปลเป็นภาษาอาหรับแล้ว ความรู้เก่ารวมอยู่ที่แบกแดด และต่อมาเดินทางถึงยุโรปผ่านสเปนและสงครามครูเสด<br>' : 'ตำรายังอยู่ในภาษาเดิม กดแปลตำราเพื่อรวบรวมไว้ที่แบกแดด<br>'}ตัวเลขที่เราใช้ <b>${S.n}</b> · เลขโรมัน <b>${roman(S.n)}</b> (${roman(S.n).length} ตัว)`; };
    S.view = { target: [0, 2, 0], th: 0, ph: 1.2, r: 13, min: 6, max: 24, phMin: .4, phMax: 1.5 }; S.wide = 1.5;
    S.enter = () => S.rd();
    S.dock = d => { d.toggle('แปลตำรา', !!S.tr, v => { S.tr = v ? 1 : 0; S.rd(); }); d.newRow(); d.range('ตัวเลข', 1, 3999, 1, S.n, v => v, v => { S.n = v; S.rd(); }); d.newRow(); S.ro = d.read(); S.rd(); };
    S.update = (dt, t) => { const k = 1 - Math.exp(-dt * 2); S.books.forEach((q, i) => { const g = S.tr ? q.home : q.src; q.b.position.lerp(g, k);  }); ast.rotation.y += dt * .4; };
  }
});

/* ======================================================================
   ห้องจัดแสดงหน้าแรก
   ====================================================================== */
X.def('hall', {
  title: 'ห้องจัดแสดงสมัยกลาง', help: 'แตะป้ายเพื่อเข้าบทเรียน ลากเพื่อหมุนดูรอบห้อง',
  build(S) {
    const s = M.museum(S, { R: 9 }); const ped = (x, z) => { const p = M.pedestal(.9, 1.1); at(p, x, 0, z); s.add(p); };
    S.a = KT.castle(); at(S.a, -3.2, 1.12, 0, 0, .18); s.add(S.a); ped(-3.2, 0);
    S.b = KT.church({ L: 3, W: 1.6, H: 1.6, T: 3, tw: .9, sp: 1.4 }); at(S.b, 0, 1.12, -1.2, 0, .26); s.add(S.b); ped(0, -1.2);
    S.c = M.astrolabe(); at(S.c, 3.2, 1.6, 0, 0, .9); s.add(S.c); ped(3.2, 0);
    S.label('บทที่ 1 ระบบฟิวดัล', v3(-3.2, 2.6, 0), { cls: 'poi', fn: () => X.open(1) }); S.label('บทที่ 2 คริสตจักร', v3(0, 3.1, -1.2), { cls: 'poi', fn: () => X.open(2) }); S.label('บทที่ 3 ครูเสดและอิสลาม', v3(3.2, 2.6, 0), { cls: 'poi', fn: () => X.open(3) });
    S.view = { target: [0, 1.8, 0], th: 0, ph: 1.22, r: 10.5, min: 5, max: 16, phMin: .5, phMax: 1.5 }; S.wide = 1.5;
    S.update = (dt, t) => { S.a.rotation.y += dt * .3; S.b.rotation.y -= dt * .25; S.c.rotation.y += dt * .3; };
  }
});
