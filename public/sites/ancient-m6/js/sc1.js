/* ฉากของเรื่องอารยธรรมโบราณ: พีระมิด เมโสโปเตเมีย เอเธนส์ ท่อส่งน้ำโรมัน โมเฮนโจดาโร และเส้นทางสายไหม */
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
   2.2 พีระมิดแห่งกิซาและแม่น้ำไนล์
   ====================================================================== */
X.def('pyramid', {
  title: 'สร้างพีระมิดริมแม่น้ำไนล์', help: 'เลื่อนเพื่อวางหินทีละชั้น เปิดฤดูน้ำหลากเพื่อดูแม่น้ำไนล์พาดินตะกอนมาที่ทุ่งนา',
  build(S) {
    const s = day(S, { R: 14, sky: '#bfe3f5', ground: '#e8cf9c' }); s.add(at(mesh(new THREE.CircleGeometry(40, 48).rotateX(-PI / 2), sand()), 0, 0, 0));
    S.nile = mesh(new THREE.BoxGeometry(40, .2, 3), water()); S.nile.position.set(0, .05, 6); s.add(S.nile);
    S.field = mesh(new THREE.BoxGeometry(40, .06, 3), mat('#c9b27a')); S.field.position.set(0, .04, 3.4); s.add(S.field);
    S.layers = []; const N = 10, B = 7; for (let i = 0; i < N; i++) { const w = B * (1 - i / N), h = .62; const m = box(w, h, w, mat(i % 2 ? '#e2c27a' : '#d9b46a'), 0, h / 2 + i * h, -4); s.add(m); S.layers.push(m); }
    S.cap = mesh(new THREE.ConeGeometry(.45, .6, 4), M.gold()); S.cap.rotation.y = PI / 4; S.cap.position.set(0, N * .62 + .3, -4); s.add(S.cap);
    S.ramp = box(1.2, .2, 6, mat('#c9a77a'), 4.2, 1, -1.4); S.ramp.rotation.x = -.34; s.add(S.ramp);
    S.blk = box(.7, .5, .7, mat('#d9b46a'), 4.2, .8, 1); s.add(S.blk); S.crew = [0, 1, 2].map(i => { const p = KT.who({ cloth: '#f3ead2', cloth2: '#c9b58c' }); s.add(p); return p; });
    const sm = box(3, 2, 3, mat('#e2c27a'), -7, 1, -5); s.add(sm, at(mesh(new THREE.ConeGeometry(2.1, 1.6, 4), mat('#e2c27a')), -7, 2.8, -5, PI / 4));
    S.n = 10; S.flood = 0;
    S.label('มหาพีระมิดของคูฟู', v3(0, 7.4, -4), { cls: 'poi', fn: C('มหาพีระมิดแห่งกิซา', '<p>สร้างให้<b>ฟาโรห์คูฟู</b> ราว <b>2,560 ปีก่อน ค.ศ.</b> ใช้หินปูนก้อนใหญ่จำนวนมาก วางเป็นชั้น ๆ จนสูงเกือบ 150 เมตร</p><p>ชาวอียิปต์เชื่อเรื่อง<b>ชีวิตหลังความตาย</b> จึงทำมัมมี่และสร้างสุสานให้ฟาโรห์</p>') });
    S.label('แม่น้ำไนล์', v3(-4.5, .8, 6.4), { cls: 'poi', fn: C('ของขวัญจากแม่น้ำไนล์', '<p>ทุกปีแม่น้ำไนล์เอ่อล้นตลิ่ง พอน้ำลดจะทิ้ง<b>ดินตะกอนสีดำ</b>ไว้ ชาวอียิปต์ปลูกข้าวสาลีและข้าวบาร์เลย์ได้ดี</p><p>การจดวันน้ำหลากทุกปีทำให้อียิปต์คิด<b>ปฏิทิน 365 วัน</b></p>') });
    S.label('อักษรภาพ', v3(-7, 4.4, -5), { cls: 'poi', fn: C('อักษรภาพ (เฮียโรกลิฟิก)', '<p>เขียนด้วยภาพแทนเสียงและความหมาย บนผนังวิหารและบน<b>กระดาษปาปิรัส</b></p><p>พบ<b>ศิลาโรเซตตา</b> ค.ศ. 1799 มีข้อความเดียวกัน 3 แบบ ช็องปอลียงอ่านอักษรภาพได้ ค.ศ. 1822</p>') });
    S.set = n => { S.n = n; S.layers.forEach((m, i) => m.visible = i < n); S.cap.visible = n >= 10; if (S.ro) S.ro.innerHTML = `วางหินแล้ว <b>${n}</b> จาก 10 ชั้น ${n >= 10 ? '· ครอบยอดแล้ว' : ''}<br>${S.flood ? 'ฤดูน้ำหลาก: น้ำท่วมทุ่ง ชาวนาว่างงาน จึงมาช่วยสร้างพีระมิด' : 'ฤดูเพาะปลูก: น้ำลดแล้ว ทุ่งนาได้ดินตะกอนใหม่'}`; };
    S.view = { target: [0, 2.6, -1], th: .5, ph: 1.15, r: 20, min: 8, max: 34, phMin: .3, phMax: 1.45 }; S.wide = 1.5;
    S.enter = () => S.set(S.n);
    S.dock = d => { S.rg = d.range('ชั้นหิน', 0, 10, 1, S.n, v => v + ' ชั้น', v => S.set(v)); d.btn('เริ่มสร้างใหม่', () => { S.rg.set(0); S.set(0); }); d.toggle('ฤดูน้ำหลาก', !!S.flood, v => { S.flood = v ? 1 : 0; S.set(S.n); }); d.newRow(); S.ro = d.read(); S.set(S.n); };
    S.update = (dt, t) => { const k = 1 - Math.exp(-dt * 2); S.nile.scale.z += ((S.flood ? 2.6 : 1) - S.nile.scale.z) * k; S.nile.position.z = 6 - (S.nile.scale.z - 1) * 1.4; S.field.material.color.lerp(new THREE.Color(S.flood ? '#4f9fd8' : '#7fae4a'), k * .6);
      const f = (t * .25) % 1, z = 2 - f * 4.6, y = .5 + Math.max(0, 1.4 - z) * .34; S.blk.position.set(4.2, y, z); S.crew.forEach((p, i) => { p.position.set(3.8 + (i % 2) * .8, y - .5, z + 1 + i * .5); p.rotation.y = PI; }); S.blk.visible = S.n < 10; S.crew.forEach(p => p.visible = S.n < 10); };
  }
});

/* ======================================================================
   2.1 เมโสโปเตเมีย: ซิกกุรัต คลองชลประทาน และแผ่นดินเหนียว
   ====================================================================== */
X.def('meso', {
  title: 'ดินแดนระหว่างแม่น้ำ', help: 'เปิดประตูคลองเพื่อพาน้ำจากแม่น้ำเข้าทุ่งนา แตะป้ายเพื่ออ่านเรื่องซิกกุรัต อักษรรูปลิ่ม และกฎหมายฮัมมูราบี',
  build(S) {
    const s = day(S, { R: 14, sky: '#c6e2f0', ground: '#d9c08a' }); s.add(at(mesh(new THREE.CircleGeometry(40, 48).rotateX(-PI / 2), mat('#d9c08a')), 0, 0, 0));
    for (const x of [-9, 9]) s.add(at(mesh(new THREE.BoxGeometry(2.4, .2, 40), water()), x, .05, 0));
    S.canal = []; for (const z of [-4, 0, 4]) { const c = mesh(new THREE.BoxGeometry(14, .12, .5), water(.0)); c.position.set(0, .06, z); s.add(c); S.canal.push(c); }
    S.fields = []; for (let i = 0; i < 6; i++) { const f = mesh(new THREE.BoxGeometry(5.4, .06, 3), mat('#c9b27a')); f.position.set(i % 2 ? 3.2 : -3.2, .04, -6 + Math.floor(i / 2) * 4); s.add(f); S.fields.push(f); }
    const zg = grp(); [[7, 1.4], [5, 1.2], [3, 1.1]].reduce((y, [w, h]) => { zg.add(box(w, h, w, mat('#cfa06a', { roughness: .9 }), 0, y + h / 2, 0)); return y + h; }, 0); zg.add(box(1.2, 1, 1.2, mat('#e8c48a'), 0, 4.2, 0), box(.8, .2, 4, mat('#b88a52'), 0, 1.6, 4.3)); at(zg, 0, 0, -12); s.add(zg);
    const tab = box(.9, 1.1, .2, mat('#c9a06a'), -4, 1.2, 8); s.add(tab, box(1.4, 1, 1, M.wood(), -4, .5, 8.3));
    const st = grp(box(1, 2.2, .45, mat('#2f2f33'), 0, 1.1, 0), (() => { const m = mesh(new THREE.CylinderGeometry(.5, .5, .45, 20, 1, false, -PI / 2, PI), mat('#2f2f33')); m.rotation.x = PI / 2; m.position.y = 2.2; return m; })()); at(st, 3, 0, 8); s.add(st);
    S.label('ซิกกุรัต', v3(0, 6, -12), { cls: 'poi', fn: C('ซิกกุรัต', '<p>วิหารบนฐานขั้นบันไดขนาดใหญ่ สร้างด้วยอิฐดินเผา ชาวสุเมเรียนเชื่อว่ายอดซิกกุรัตใกล้เทพเจ้า และเป็นศูนย์กลางของเมือง</p>') });
    S.label('อักษรรูปลิ่ม', v3(-4, 2.4, 8), { cls: 'poi', fn: C('อักษรรูปลิ่ม', '<p>ชาวสุเมเรียนใช้ไม้ปลายแหลมกดลงบน<b>แผ่นดินเหนียว</b>เป็นรูปลิ่ม ราว 3,200 ปีก่อน ค.ศ. ใช้จดบัญชีข้าวและภาษี</p><p>นี่คือจุดเริ่มต้นของ<b>สมัยประวัติศาสตร์</b></p>') });
    S.label('กฎหมายฮัมมูราบี', v3(2.6, 3.4, 8), { cls: 'poi', fn: C('ประมวลกฎหมายฮัมมูราบี', '<p>พระเจ้าฮัมมูราบีแห่งบาบิโลนให้จารึกกฎหมายบนแท่นหินบะซอลต์สีดำ ราว <b>1,750 ปีก่อน ค.ศ.</b> มีคำตัดสิน <b>282</b> ข้อ</p><p>ใช้หลัก<b>ตาต่อตา ฟันต่อฟัน</b> และโทษขึ้นกับฐานะของคน ปัจจุบันอยู่ที่พิพิธภัณฑ์ลูฟวร์</p>') });
    S.label('ไทกริส', v3(9, 1, -16), { cls: 'city' }); S.label('ยูเฟรทีส', v3(-9, 1, -16), { cls: 'city' });
    S.open = 0;
    S.rd = () => { if (S.ro) S.ro.innerHTML = S.open ? '<b>เปิดประตูคลองแล้ว</b> น้ำไหลเข้าทุ่ง ข้าวสาลีงอกงาม แต่การขุดและดูแลคลองต้องใช้คนจำนวนมาก จึงต้องมี<b>ผู้นำ กฎหมาย และการจดบันทึก</b>' : 'ทุ่งนายังแห้ง ฝนในเมโสโปเตเมียตกน้อย ต้องพาน้ำจากแม่น้ำมาใช้'; };
    S.view = { target: [0, 1.6, -1], th: 0, ph: 1.0, r: 21, min: 8, max: 34, phMin: .3, phMax: 1.45 }; S.wide = 1.5;
    S.enter = () => S.rd();
    S.dock = d => { d.toggle('เปิดประตูคลอง', !!S.open, v => { S.open = v ? 1 : 0; S.rd(); }); d.newRow(); S.ro = d.read(); S.rd(); };
    S.update = (dt, t) => { const k = 1 - Math.exp(-dt * 1.5); S.canal.forEach(c => { c.material.opacity += ((S.open ? .9 : 0) - c.material.opacity) * k; }); S.fields.forEach((f, i) => f.material.color.lerp(new THREE.Color(S.open ? (i % 2 ? '#7fae4a' : '#9cc765') : '#c9b27a'), k * .5)); };
  }
});

/* ======================================================================
   2.3 เอเธนส์กับสปาร์ตา: ลงมติในสภา
   ====================================================================== */
X.def('agora', {
  title: 'สภาของเอเธนส์', help: 'สลับนครรัฐ เลื่อนจำนวนพลเมืองที่เห็นด้วย แล้วกดลงมติ ดูว่าเสียงข้างมากตัดสินอย่างไร',
  build(S) {
    const s = day(S, { R: 14, sky: '#bfe3f5', ground: '#c9b58c' }); s.add(at(mesh(new THREE.CircleGeometry(40, 48).rotateX(-PI / 2), mat('#d9cdb8')), 0, 0, 0));
    const mb = mat('#f1ece0'); const tp = grp(box(10, .5, 5, mb, 0, .25, 0)); for (let i = 0; i < 8; i++) for (const z of [-2, 2]) tp.add(cyl(.22, .26, 3.6, mb, -4.2 + i * 1.2, 2.3, z, 14)); tp.add(box(10.4, .5, 5.4, mb, 0, 4.35, 0)); const sh = new THREE.Shape; sh.moveTo(-5.2, 0); sh.lineTo(0, 1.4); sh.lineTo(5.2, 0); tp.add(at(mesh(new THREE.ExtrudeGeometry(sh, { depth: 5.4, bevelEnabled: false }), mb), 0, 4.6, -2.7)); at(tp, 0, 0, -12); s.add(tp);
    S.ppl = []; for (let i = 0; i < 12; i++) { const a = PI * (.15 + .7 * i / 11), x = Math.cos(a) * 5, z = Math.sin(a) * 3.2 + 1; const p = KT.who({ cloth: ['#f3ead2', '#e8d9b8', '#d8c49a'][i % 3], cloth2: ['#3f5f8a', '#8e2430', '#5b7a3e'][i % 3], robe: 1 }); at(p, x, 0, z, Math.atan2(-x, -(z - 1)) + PI / 2); s.add(p); const h = box(.08, .5, .08, mat('#f6d2b0'), x, 2.1, z); s.add(h); S.ppl.push({ p, h }); }
    S.sol = []; for (let i = 0; i < 10; i++) { const p = KT.who({ cloth: '#8e2430', cloth2: '#c9a04e', hat: 'cap', hatc: '#b08a3a' }); p.visible = false; s.add(p); S.sol.push(p); }
    S.label('วิหารพาร์เธนอน', v3(0, 7, -12), { cls: 'poi', fn: C('วิหารพาร์เธนอน', '<p>วิหารของเทพีอะธีนาบนเนินอะโครโพลิสของเอเธนส์ ใช้เสาหินเรียงเป็นแถว เป็นแบบอย่างของสถาปัตยกรรมตะวันตกจนถึงวันนี้</p>') });
    S.label('นักปรัชญา', v3(-3.4, 2.6, 4.2), { cls: 'poi', fn: C('นักปรัชญากรีก', '<ul><li><b>โสกราตีส</b> ตั้งคำถามให้คนคิดหาเหตุผล</li><li><b>เพลโต</b> ศิษย์ของโสกราตีส เขียนเรื่องรัฐในอุดมคติ</li><li><b>อริสโตเติล</b> ศึกษาทั้งการเมือง วิทยาศาสตร์ และตรรกะ</li></ul>') });
    S.city = 'ath'; S.k = 7; S.vote = 0;
    S.rd = () => { if (!S.ro) return; if (S.city === 'spa') { S.ro.innerHTML = '<b>สปาร์ตา</b> เด็กชายเริ่มฝึกทหารตั้งแต่อายุ 7 ปี การตัดสินใจสำคัญอยู่กับผู้อาวุโสกลุ่มเล็ก พลเมืองทั่วไปไม่ได้อภิปรายทุกเรื่องแบบเอเธนส์'; return; } S.ro.innerHTML = `เห็นด้วย <b>${S.k}</b> · ไม่เห็นด้วย <b>${12 - S.k}</b>${S.vote ? ` · มติ <b>${S.k > 6 ? 'ผ่าน' : S.k === 6 ? 'เสมอ ต้องอภิปรายต่อ' : 'ไม่ผ่าน'}</b>` : ''}<br>ประชาธิปไตยทางตรง: พลเมืองชายลงมติด้วยตนเอง แต่ผู้หญิง ทาส และคนต่างชาติไม่มีสิทธิ`; };
    S.view = { target: [0, 2.2, -2], th: 0, ph: 1.15, r: 17, min: 7, max: 30, phMin: .3, phMax: 1.45 }; S.wide = 1.4;
    S.enter = () => S.rd();
    S.dock = d => { S.sg = d.seg('นครรัฐ', [['ath', 'เอเธนส์'], ['spa', 'สปาร์ตา']], S.city, v => { S.city = v; S.rd(); }); d.newRow(); d.range('เห็นด้วย', 0, 12, 1, S.k, v => v + ' คน', v => { S.k = v; S.vote = 0; S.rd(); }); d.btn('ลงมติ', () => { S.vote = 1; S.rd(); }, 'pri'); d.newRow(); S.ro = d.read(); S.rd(); };
    S.update = (dt, t) => { const ath = S.city === 'ath'; S.ppl.forEach((q, i) => { q.p.visible = ath; q.h.visible = ath && S.vote && i < S.k; }); S.sol.forEach((p, i) => { p.visible = !ath; const x = -6 + ((t * 1.2 + i * 1.3) % 13); p.position.set(x, Math.abs(Math.sin(t * 6 + i)) * .05, 2 + (i % 2) * 1.2); p.rotation.y = 0; }); };
  }
});

/* ======================================================================
   2.4 ท่อส่งน้ำโรมัน: น้ำไหลตามความลาด
   ====================================================================== */
X.def('aqueduct', {
  title: 'ท่อส่งน้ำโรมัน', help: 'ปรับความลาดของรางน้ำ ถ้ารางเอียงลงหาเมือง น้ำจะไหลด้วยแรงโน้มถ่วง ถ้ารางราบหรือเอียงกลับ น้ำจะหยุด',
  build(S) {
    const s = day(S, { R: 14, sky: '#bfe3f5', ground: '#a9c26b' }); s.add(at(mesh(new THREE.CircleGeometry(40, 48).rotateX(-PI / 2), mat('#a9c26b')), 0, 0, 0));
    const hill = mesh(new THREE.ConeGeometry(6, 7, 24), mat('#7fae4a')); hill.position.set(-13, 3.5, 0); s.add(hill); s.add(at(mesh(new THREE.CylinderGeometry(1.6, 1.6, .3, 24), water()), -11.5, 6.4, 0));
    const st = mat('#d9b48a', { roughness: .9 }); S.arch = grp(); for (let i = 0; i < 9; i++) { const x = -9 + i * 2.2; S.arch.add(box(.5, 5.4, 1, st, x - 1.1, 2.7, 0)); const a = mesh(new THREE.TorusGeometry(.85, .25, 6, 16, PI), st); a.position.set(x, 5.4, 0); S.arch.add(a); } s.add(S.arch);
    S.ch = grp(box(20, .4, 1.2, st, 0, 0, 0)); S.ch.position.set(0, 6.4, 0); s.add(S.ch);
    S.drops = []; for (let i = 0; i < 40; i++) { const d = sph(.12, mat('#5fb0e8'), 0, 0, 0); s.add(d); S.drops.push({ d, f: i / 40 }); }
    const ct = grp(box(6, 2.5, 5, mat('#efe2c6'), 0, 1.25, 0), box(6.4, .3, 5.4, mat('#c9603e'), 0, 2.6, 0)); at(ct, 13, 0, -3); s.add(ct); S.ftn = cyl(1, 1.1, .6, st, 12, .3, 3, 20); s.add(S.ftn); S.fw = cyl(.85, .85, .1, water(), 12, .62, 3, 20); s.add(S.fw);
    s.add(box(30, .05, 1.6, mat('#9a9a9a'), 0, .03, 6));
    S.label('ท่อส่งน้ำ', v3(0, 8, 0), { cls: 'poi', fn: C('ท่อส่งน้ำ (Aqueduct)', '<p>ชาวโรมันสร้างรางน้ำบนซุ้มโค้งจากแหล่งน้ำบนภูเขาเข้าสู่เมือง รางเอียงลงทีละน้อยตลอดทาง น้ำจึงไหลได้เองด้วย<b>แรงโน้มถ่วง</b> ไม่ต้องใช้เครื่องสูบ</p><p>ซุ้มโค้งรับน้ำหนักได้ดี และชาวโรมันยังใช้<b>คอนกรีต</b>ด้วย</p>') });
    S.label('ถนนโรมัน', v3(-4, .8, 6), { cls: 'poi', fn: C('ถนนโรมัน', '<p>ถนนปูหินเชื่อมทั่วจักรวรรดิ ช่วยให้ทหาร พ่อค้า และข่าวสารเดินทางเร็ว จนมีคำกล่าวว่า “ถนนทุกสายมุ่งสู่กรุงโรม”</p>') });
    S.label('กฎหมายสิบสองโต๊ะ', v3(13, 3.6, -3), { cls: 'poi', fn: C('กฎหมายของโรมัน', '<p><b>กฎหมายสิบสองโต๊ะ</b> ราว 450 ปีก่อน ค.ศ. เขียนกฎหมายติดไว้ให้ทุกคนเห็น ชาวสามัญจึงรู้สิทธิของตน</p><p>กฎหมายโรมันเป็นรากของกฎหมายหลายประเทศในยุโรป</p>') });
    S.sl = 2;
    S.rd = () => { if (S.ro) S.ro.innerHTML = S.sl > 0 ? `รางเอียงลง <b>${S.sl}</b> ระดับ น้ำ<b>ไหล</b>เข้าเมือง${S.sl > 4 ? ' เร็วเกินไป น้ำจะกัดเซาะราง วิศวกรโรมันจึงทำให้ลาดเพียงเล็กน้อย' : ''}` : S.sl === 0 ? 'รางราบ น้ำ<b>หยุดนิ่ง</b>' : 'รางเอียงกลับ น้ำ<b>ไหลย้อน</b>ไม่ถึงเมือง'; };
    S.view = { target: [0, 3.6, 0], th: .35, ph: 1.2, r: 24, min: 9, max: 38, phMin: .3, phMax: 1.45 }; S.wide = 1.4;
    S.enter = () => S.rd();
    S.dock = d => { d.range('ความลาด', -2, 6, 1, S.sl, v => v, v => { S.sl = v; S.rd(); }); d.newRow(); S.ro = d.read(); S.rd(); };
    S.update = (dt, t) => { const a = -S.sl * .012, k = 1 - Math.exp(-dt * 3); S.ch.rotation.z += (a - S.ch.rotation.z) * k; const v = S.sl * .05; S.drops.forEach(q => { q.f = (q.f + dt * v + 1) % 1; const x = -10 + q.f * 20; q.d.position.set(x, 6.7 + Math.tan(S.ch.rotation.z) * x, (q.f * 7 % 1 - .5) * .6); q.d.visible = S.sl !== 0; }); S.fw.material.opacity += ((S.sl > 0 ? .9 : .1) - S.fw.material.opacity) * k; };
  }
});

/* ======================================================================
   2.6 โมเฮนโจดาโร: ฝนตกแล้วน้ำไหลตามท่อระบาย
   ====================================================================== */
X.def('indus', {
  title: 'เมืองโมเฮนโจดาโร', help: 'เปิดฝน แล้วลองปิดท่อระบายน้ำ เทียบว่าถนนเป็นอย่างไร ตึกในภาพวางตามผังตารางแบบเมืองจริง',
  build(S) {
    const s = day(S, { R: 14, sky: '#c6e2f0', ground: '#c9a06a' }); s.add(at(mesh(new THREE.CircleGeometry(40, 48).rotateX(-PI / 2), mat('#c9a06a')), 0, 0, 0));
    const br = mat('#c98a5a', { roughness: .9, map: M.tex.plaster ? M.tex.plaster() : null });
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { if (i === 0 && j === 0) continue; const h = 1 + ((i * 7 + j * 3 + 20) % 3) * .5; s.add(box(2.6, h, 2.6, br, i * 3.6, h / 2, j * 3.6)); }
    const bath = grp(box(3, .4, 2.4, mat('#b97a4a'), 0, .2, 0), box(2.4, .1, 1.8, water(), 0, .38, 0)); s.add(bath);
    S.dr = []; for (const v of [-1.8, 1.8, -5.4, 5.4]) { const a = mesh(new THREE.BoxGeometry(18, .06, .35), water(.25)); a.position.set(0, .05, v); s.add(a); S.dr.push(a); const b = mesh(new THREE.BoxGeometry(.35, .06, 18), water(.25)); b.position.set(v, .05, 0); s.add(b); S.dr.push(b); }
    S.street = mesh(new THREE.BoxGeometry(18, .05, 18), water(0)); S.street.position.y = .07; s.add(S.street);
    s.add(at(mesh(new THREE.BoxGeometry(40, .15, 4), water()), 0, .05, 12));
    S.rain = []; for (let i = 0; i < 160; i++) { const r = box(.03, .4, .03, mat('#bfe3ff'), (Math.random() - .5) * 20, Math.random() * 10, (Math.random() - .5) * 20); r.visible = false; s.add(r); S.rain.push(r); }
    S.label('ท่อระบายน้ำ', v3(5.4, 1, -7), { cls: 'poi', fn: C('ท่อระบายน้ำ', '<p>บ้านในโมเฮนโจดาโรมีห้องน้ำ และน้ำทิ้งไหลลง<b>ท่อระบายน้ำ</b>ที่ก่อด้วยอิฐใต้ถนน เป็นระบบที่วางแผนไว้ตั้งแต่สร้างเมือง</p>') });
    S.label('สระน้ำใหญ่', v3(0, 1.6, 0), { cls: 'poi', fn: C('สระน้ำใหญ่ (Great Bath)', '<p>สระก่ออิฐกลางเมือง นักโบราณคดีคิดว่าอาจใช้ในพิธีกรรมชำระล้าง แต่เพราะ<b>อ่านอักษรของลุ่มแม่น้ำสินธุไม่ออก</b> เราจึงยังไม่รู้แน่ชัด</p>') });
    S.label('แม่น้ำสินธุ', v3(-8, 1, 12), { cls: 'city' });
    S.on = 0; S.shut = 0;
    S.rd = () => { if (S.ro) S.ro.innerHTML = !S.on ? 'วันแดดออก เปิดฝนเพื่อดูว่าน้ำไปไหน' : S.shut ? '<b>ปิดท่อแล้ว</b> น้ำขังเต็มถนน เมืองสกปรกและเสี่ยงโรค' : '<b>ฝนตก</b> น้ำไหลลงท่อระบายที่อยู่ข้างถนน แล้วออกไปที่แม่น้ำ ถนนจึงแห้งเร็ว'; };
    S.view = { target: [0, 0, 1], th: .4, ph: .85, r: 22, min: 8, max: 34, phMin: .3, phMax: 1.4 }; S.wide = 1.3;
    S.enter = () => S.rd();
    S.dock = d => { d.toggle('ฝนตก', !!S.on, v => { S.on = v ? 1 : 0; S.rd(); }); d.toggle('ปิดท่อระบาย', !!S.shut, v => { S.shut = v ? 1 : 0; S.rd(); }); d.newRow(); S.ro = d.read(); S.rd(); };
    S.update = (dt, t) => { const k = 1 - Math.exp(-dt * 1.2); S.rain.forEach(r => { r.visible = !!S.on; if (S.on) { r.position.y -= dt * 14; if (r.position.y < 0) r.position.y = 10; } }); S.dr.forEach(d => d.material.opacity += (((S.on && !S.shut) ? .9 : .25) - d.material.opacity) * k); S.street.material.opacity += ((S.on && S.shut ? .6 : 0) - S.street.material.opacity) * k; };
  }
});

/* ======================================================================
   2.7 เส้นทางสายไหม: กองคาราวานจากฉางอานถึงโรม
   ====================================================================== */
const STOP = [['ฉางอาน', 6, '#c8302c', 'เมืองหลวงของราชวงศ์ฮั่น จีนส่ง<b>ผ้าไหม</b> กระดาษ และเครื่องเคลือบออกไป ราชวงศ์ฮั่นเริ่มค้าขายอย่างเป็นทางการกับตะวันตกราว 130 ปีก่อน ค.ศ.', 'ผ้าไหม กระดาษ'], ['เอเชียกลาง', 2.6, '#c9a04e', 'เมืองโอเอซิสกลางทะเลทราย พ่อค้าพักและแลกสินค้ากันต่อเป็นทอด ๆ ไม่มีใครเดินครบทั้งเส้นทาง', 'ม้า หยก'],
  ['อินเดีย', -.2, '#4fa37a', 'ทางแยกลงใต้ไปอินเดีย <b>พระพุทธศาสนา</b>เดินทางจากอินเดียไปจีนตามเส้นทางนี้ และพระพุทธรูปแบบคันธาระได้อิทธิพลจากศิลปะกรีก', 'พระพุทธศาสนา เครื่องเทศ'], ['เปอร์เซีย', -3, '#5b93cf', 'คนกลางสำคัญระหว่างตะวันออกกับตะวันตก รับสินค้าจากเอเชียไปขายต่อ', 'พรม เงิน'], ['โรม', -6.4, '#8e2430', 'ชาวโรมันชอบผ้าไหมจากจีนมาก ส่ง<b>ทอง เงิน แก้ว</b> และเหล้าองุ่นไปแลก ต่อมาความรู้เรื่องกระดาษและตัวเลขอินเดียก็เดินทางมาถึงตะวันตก', 'ทอง แก้ว']];
X.def('silk', {
  title: 'เส้นทางสายไหม', help: 'กดชื่อเมืองหรือกดเดินทาง ดูกองคาราวานพาสินค้า ศาสนา และความรู้ข้ามทวีป ภาพนี้วางเมืองตามทิศโดยประมาณ',
  build(S) {
    const s = M.museum(S, { R: 10 }); const tb = KT.table(15, 5, 1); s.add(tb); const top = 1.06;
    s.add(at(mesh(new THREE.BoxGeometry(14.6, .02, 4.6), mat('#f0dcaa')), 0, top + .01, 0));
    const pts = STOP.map(([, x], i) => v3(x, top + .05, i === 2 ? 1.4 : Math.sin(i) * .6)); S.curve = new THREE.CatmullRomCurve3([pts[0], pts[1], v3(0, top + .05, .2), pts[3], pts[4]]);
    s.add(mesh(new THREE.TubeGeometry(S.curve, 80, .06, 6), mat('#b88a3a'))); s.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(0, top + .05, .2), pts[2]]), 20, .05, 6), mat('#4fa37a')));
    STOP.forEach(([n, x, c, b, g], i) => { const p = pts[i]; s.add(cyl(.28, .32, .3, mat(c), p.x, top + .15, p.z, 16)); S.label(n, v3(p.x, top + .7, p.z), { cls: 'poi', fn: () => S.go(i) }); });
    const wl = grp(); for (let i = 0; i < 5; i++) wl.add(box(.6, .3 + (i % 2) * .1, .2, mat('#bdb2a8'), i * .6, .15, -i * .1)); at(wl, 5.6, top, -1.6, .3); s.add(wl);
    S.cam = grp(sph(.18, mat('#d9a35a'), 0, .3, 0), box(.5, .22, .2, mat('#d9a35a'), 0, .2, 0), box(.2, .26, .14, mat('#e8735d'), 0, .42, 0)); s.add(S.cam); S.u = 0; S.tu = 0; S.i = 0;
    S.go = i => { S.i = i; S.tu = [0, .26, .5, .72, 1][i]; const q = STOP[i]; if (S.ro) S.ro.innerHTML = `<b>${q[0]}</b> · สินค้าหรือสิ่งที่เดินทาง: ${q[4]}<br>${q[3]}`; S.sg && S.sg.set(String(i)); };
    S.view = { target: [0, 1.2, .4], th: 0, ph: .95, r: 12.5, min: 6, max: 22, phMin: .3, phMax: 1.45 }; S.wide = 1.7;
    S.enter = () => S.go(S.i);
    S.dock = d => { S.sg = d.seg('จุดแวะ', STOP.map((q, i) => [String(i), q[0]]), String(S.i), v => S.go(+v)); d.newRow(); d.btn('เดินทางจากจีนถึงโรม', () => { S.u = 0; S.play = 1; S.go(0); }, 'pri'); d.newRow(); S.ro = d.read(); S.go(S.i); };
    S.update = (dt, t) => { if (S.play) { S.tu = Math.min(1, S.tu + dt * .08); const j = [0, .26, .5, .72, 1].findIndex(v => v >= S.tu - .001); if (j !== S.i && j >= 0 && Math.abs([0, .26, .5, .72, 1][j] - S.tu) < .01) S.go(j); if (S.tu >= 1) S.play = 0; } S.u += (S.tu - S.u) * (1 - Math.exp(-dt * 3)); const p = S.curve.getPointAt(Math.min(1, Math.max(0, S.u))), q = S.curve.getPointAt(Math.min(1, S.u + .01)); S.cam.position.copy(p); S.cam.position.y += Math.abs(Math.sin(t * 6)) * .04; S.cam.lookAt(q.x, p.y, q.z); };
  }
});

/* ======================================================================
   ห้องจัดแสดงหน้าแรก
   ====================================================================== */
X.def('hall', {
  title: 'ห้องจัดแสดงอารยธรรมโบราณ', help: 'แตะป้ายเพื่อเข้าบทเรียน ลากเพื่อหมุนดูรอบห้อง',
  build(S) {
    const s = M.museum(S, { R: 9 }); const ped = (x, z) => { const p = M.pedestal(.9, 1.1); at(p, x, 0, z); s.add(p); };
    S.py = mesh(new THREE.ConeGeometry(.6, .7, 4), mat('#e8c46a')); S.py.position.set(-3.2, 1.47, 0); s.add(S.py); ped(-3.2, 0);
    S.cl = grp(...[0, 1, 2, 3].map(i => cyl(.06, .07, .7, mat('#f1ece0'), -.36 + i * .24, .35, 0, 10)), box(1, .1, .3, mat('#f1ece0'), 0, .75, 0)); at(S.cl, 0, 1.12, -1.2); s.add(S.cl); ped(0, -1.2);
    S.cm = grp(sph(.2, mat('#d9a35a'), 0, .45, 0), box(.6, .26, .24, mat('#d9a35a'), 0, .3, 0)); at(S.cm, 3.2, 1.12, 0); s.add(S.cm); ped(3.2, 0);
    S.label('บทที่ 1 เมโสโปเตเมียและอียิปต์', v3(-3.2, 2.6, 0), { cls: 'poi', fn: () => X.open(1) }); S.label('บทที่ 2 กรีกและโรมัน', v3(0, 3.1, -1.2), { cls: 'poi', fn: () => X.open(2) }); S.label('บทที่ 3 จีน อินเดีย สายไหม', v3(3.2, 2.6, 0), { cls: 'poi', fn: () => X.open(3) });
    S.view = { target: [0, 1.8, 0], th: 0, ph: 1.22, r: 10.5, min: 5, max: 16, phMin: .5, phMax: 1.5 }; S.wide = 1.5;
    S.update = (dt, t) => { S.py.rotation.y += dt * .3; S.cl.rotation.y -= dt * .25; S.cm.rotation.y += dt * .3; };
  }
});
