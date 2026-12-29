/* ฉากของเรื่องกระแสความคิด: แบ่งอำนาจ ปฏิวัติฝรั่งเศส รวมชาติ และโรงงานกับคนงาน */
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
   5.1 ก. แบ่งอำนาจสามฝ่าย: ลองเอาเสาออกแล้วดูหลังคาเอียง
   ====================================================================== */
X.def('power', {
  title: 'แบ่งอำนาจสามฝ่าย', help: 'สลับระบอบการปกครอง แล้วลองเอาเสาออกทีละต้น ดูว่าหลังคาที่หมายถึงอำนาจรัฐยังตั้งอยู่ได้ไหม แตะรูปปั้นนักคิดเพื่ออ่านแนวคิด',
  build(S) {
    const s = M.museum(S, { R: 9 }); const mb = mat('#efe7d6');
    const base = grp(box(7, .35, 3.2, mb, 0, .17, 0), box(6.6, .25, 2.9, mb, 0, .47, 0)); s.add(base);
    S.roof = grp(box(7, .35, 3.2, mb, 0, 0, 0)); const sh = new THREE.Shape; sh.moveTo(-3.6, 0); sh.lineTo(0, 1.3); sh.lineTo(3.6, 0); S.roof.add(at(mesh(new THREE.ExtrudeGeometry(sh, { depth: 3.2, bevelEnabled: false }), mb), 0, .17, -1.6)); const lab = MK.sign('อำนาจรัฐ', 2.6, .6, '#c9a04e', '#3a2618', 72); lab.position.set(0, .7, 1.62); S.roof.add(lab); S.roof.position.set(0, 3.9, 0); s.add(S.roof);
    const col = () => lathe([[.42, 0], [.42, .2], [.32, .32], [.28, 2.9], [.4, 3.05], [.45, 3.2]], mb, 20);
    S.cols = [['นิติบัญญัติ', 'ออกกฎหมาย', '#5b93cf', -2.2], ['บริหาร', 'ใช้กฎหมาย บริหารประเทศ', '#4fa37a', 0], ['ตุลาการ', 'ตัดสินคดีตามกฎหมาย', '#c4627d', 2.2]].map(([n, d, c, x]) => { const g = grp(col()); const sg = MK.sign(n, 1.5, .42, c, '#fff', 64); sg.position.set(0, 1.7, .5); g.add(sg); at(g, x, .6, 0); s.add(g); return { n, d, c, x, g, on: 1, y: 0 }; });
    /* ระบอบเก่า: เสาเดียวคือกษัตริย์ */
    S.king = grp(lathe([[.6, 0], [.6, .2], [.48, .32], [.44, 2.9], [.6, 3.05], [.65, 3.2]], mat('#c9a04e', { metalness: .5, roughness: .4 }), 24)); const ks = MK.sign('กษัตริย์', 1.6, .44, '#8e2430', '#fff', 64); ks.position.set(0, 1.7, .68); S.king.add(ks, at(KT.who({ robe: 1, cloth: '#8e2430', cloth2: '#ffd04a', hat: 'crown', beard: 1 }), 0, 3.2, 0, PI / 2, .6)); at(S.king, 0, .6, 0); s.add(S.king);
    /* รูปปั้นนักคิด */
    const C = (t, b) => () => X.card({ title: t, body: b }); const st = (x, z, o, n, t, b) => { const g = grp(cyl(.45, .5, .9, mb, 0, .45, 0, 20)); const p = MK.who(o); at(p, 0, .9, 0, PI / 2, 1); g.add(p); at(g, x, 0, z, Math.atan2(-x, -z) + PI); s.add(g); S.label(n, v3(x, 3, z), { cls: 'poi', fn: C(t, b) }); };
    st(-5.6, 3, { cloth: '#3f5f8a', cloth2: '#d8c49a', hat: 'wig' }, 'ล็อก', 'จอห์น ล็อก (1632–1704)', '<p>นักคิดชาวอังกฤษ เขียนหนังสือว่าด้วยการปกครอง (ค.ศ. 1689) ว่าคนเกิดมามี<b>สิทธิตามธรรมชาติ</b> คือชีวิต เสรีภาพ และทรัพย์สิน</p><p>รัฐบาลมีไว้ปกป้องสิทธินี้ ถ้ารัฐบาลละเมิด ประชาชนมีสิทธิเปลี่ยนรัฐบาลได้ ความคิดนี้อยู่ในคำประกาศอิสรภาพของอเมริกา ค.ศ. 1776</p>');
    st(-2.4, 4.6, { cloth: '#5b4632', cloth2: '#e8d9b8', hat: 'wig' }, 'มงเตสกิเออ', 'มงเตสกิเออ (1689–1755)', '<p>นักคิดชาวฝรั่งเศส เขียน <i>เจตนารมณ์แห่งกฎหมาย</i> (ค.ศ. 1748) เสนอให้แยกอำนาจเป็น 3 ฝ่าย คือ นิติบัญญัติ บริหาร และตุลาการ</p><p>เมื่ออำนาจไม่อยู่ในมือคนเดียว แต่ละฝ่ายจะคานกัน ป้องกันการใช้อำนาจตามใจ รัฐธรรมนูญของสหรัฐอเมริกา ค.ศ. 1787 ใช้หลักนี้</p>');
    st(2.4, 4.6, { cloth: '#7a4a5a', cloth2: '#e8d9b8' }, 'รุสโซ', 'ฌอง-ฌาก รุสโซ (1712–1778)', '<p>เขียน <i>สัญญาประชาคม</i> (ค.ศ. 1762) ว่าอำนาจสูงสุดเป็นของ<b>ประชาชน</b> รัฐเกิดจากการที่คนตกลงอยู่ร่วมกัน</p><p>แนวคิดนี้มีผลมากต่อนักปฏิวัติฝรั่งเศส</p>');
    st(5.6, 3, { cloth: '#2d3b56', cloth2: '#c9b58c', hat: 'wig' }, 'วอลแตร์', 'วอลแตร์ (1694–1778)', '<p>นักเขียนชาวฝรั่งเศส วิจารณ์การไม่ยอมรับความเห็นต่างทางศาสนาและการใช้อำนาจตามใจ สนับสนุน<b>เสรีภาพในการพูดและการนับถือศาสนา</b></p>');
    S.mode = 'split'; S.ty = 0; S.tz = 0;
    S.set = m => { S.mode = m; S.cols.forEach(c => c.on = 1); S.sg && S.sg.set(m); S.rows(); S.rd(); };
    S.rd = () => { if (!S.ro) return; const n = S.cols.filter(c => c.on).length; S.ro.innerHTML = S.mode === 'old' ? '<b>สมบูรณาญาสิทธิราชย์</b> อำนาจทั้งหมดอยู่ที่กษัตริย์คนเดียว ถ้ากษัตริย์ใช้อำนาจผิด ไม่มีใครคานได้' : n === 3 ? '<b>แบ่งอำนาจ 3 ฝ่าย</b> แต่ละฝ่ายช่วยกันรับน้ำหนัก และคอยตรวจสอบกัน' : `เหลือ ${n} เสา หลังคาเอียง: ${S.cols.filter(c => !c.on).map(c => `ไม่มีฝ่าย<b>${c.n}</b>คอย${c.d}`).join(' ')} อำนาจจึงตกไปอยู่ที่ฝ่ายที่เหลือ`; };
    S.rows = () => { if (!S.r2 || !X.dock) return; S.r2.innerHTML = ''; X.dock.row = S.r2; if (S.mode === 'split') S.cols.forEach(c => { const b = X.dock.toggle(`เสา${c.n}`, !!c.on, v => { c.on = v ? 1 : 0; S.rd(); }); }); };
    S.view = { target: [0, 2.3, 0], th: 0, ph: 1.28, r: 13, min: 6, max: 20, phMin: .5, phMax: 1.52 }; S.wide = 1.5;
    S.enter = () => S.set('split');
    S.dock = d => { S.sg = d.seg('ระบอบ', [['old', 'สมบูรณาญาสิทธิราชย์'], ['split', 'แบ่งอำนาจ 3 ฝ่าย']], S.mode, v => S.set(v)); d.newRow(); S.r2 = d.row; S.rows(); d.newRow(); S.ro = d.read(); S.rd(); };
    S.update = (dt, t) => {
      const old = S.mode === 'old', k = 1 - Math.exp(-dt * 4); S.king.visible = old; S.cols.forEach(c => { c.y += ((old || !c.on ? -3.4 : 0) - c.y) * k; c.g.position.y = .6 + c.y; c.g.visible = c.g.position.y > -2.6; });
      let tz = 0, dy = 0; if (!old) { const L = S.cols[0].on, Rr = S.cols[2].on, Mm = S.cols[1].on, n = L + Mm + Rr; tz = n === 3 ? 0 : (L && !Rr ? .22 : !L && Rr ? -.22 : 0); dy = n === 3 ? 0 : n === 2 ? -.15 : n === 1 ? -.6 : -1.2; if (n === 2 && !Mm) dy = -.3; } else { tz = Math.sin(t * .8) * .05; }
      S.tz += (tz - S.tz) * k; S.ty += (dy - S.ty) * k; S.roof.rotation.z = S.tz; S.roof.position.y = 3.9 + S.ty;
    };
  }
});

/* ======================================================================
   5.1 ข. ปฏิวัติฝรั่งเศสทีละขั้น
   ====================================================================== */
X.def('paris', {
  title: 'ปารีส ค.ศ. 1789', help: 'กดปุ่มตามลำดับเพื่อดูเหตุการณ์สำคัญของการปฏิวัติฝรั่งเศส แตะป้ายสีเหลืองเพื่ออ่านรายละเอียด',
  build(S) {
    const s = M.day(S, { R: 16 }); s.add(M.sky('#7fb6de', '#d8e8f0', '#ead9bd')); const g0 = mesh(new THREE.CircleGeometry(60, 48).rotateX(-PI / 2), mat('#cdb994', { map: M.tex.stone() })); g0.castShadow = false; s.add(g0);
    /* ป้อมบาสตีย์ 8 หอ */
    const st = KT.stone(1.4, 1); S.bas = grp(); const tw = []; for (let i = 0; i < 8; i++) { const x = (i % 4 - 1.5) * 1.9, z = i < 4 ? -1.4 : 1.4; const t = grp(cyl(.6, .65, 4.2, st, 0, 2.1, 0, 18), cyl(.7, .66, .3, st, 0, 4.3, 0, 18)); at(t, x, 0, z); S.bas.add(t); tw.push(t); } S.bas.add(box(5.7, 3.4, 2.6, st, 0, 1.7, 0)); S.tw = tw; at(S.bas, 0, 0, -3); s.add(S.bas);
    S.pole = grp(rod([0, 0, 0], [0, 2.4, 0], .04, M.pole())); S.f0 = MK.flag(['#f6f2e6'], true, 1.2, .8); S.f0.position.y = 2; S.f1 = MK.flag(['#2f4f9a', '#f6f2e6', '#c8302c'], true, 1.2, .8); S.f1.position.y = 2; S.pole.add(S.f0, S.f1); at(S.pole, 0, 4.5, -3); s.add(S.pole);
    /* ฝูงชนฐานันดรที่ 3 */
    const R = rng(5), cl = ['#3f5f8a', '#7a4a2a', '#5b7a3e', '#8e2430', '#6b5a4a', '#c9a04e']; S.crowd = []; for (let i = 0; i < 34; i++) { const p = KT.who({ cloth: cl[i % 6], cloth2: '#d8c49a', hat: i % 3 ? '' : 'cap', hatc: '#2a2a2a', robe: i % 4 === 0 ? 1 : 0 }); const a = R() * PI - PI, r = 6 + R() * 4; p.home = v3(Math.cos(a) * r, 0, 4 + Math.sin(a) * -r * .4 + R() * 3); p.go = v3((R() - .5) * 6, 0, .2 + R() * 2.4); at(p, p.home.x, 0, p.home.z, -PI / 2); p.scale.setScalar(.95); s.add(p); S.crowd.push(p); }
    S.scroll = grp(box(1.4, .05, 1.9, mat('#f6ecd2'), 0, 0, 0)); S.scroll.rotation.x = -1.1; at(S.scroll, -5.2, 1.6, 2.2); s.add(S.scroll, at(KT.table(1.6, 1, 1), -5.2, 0, 2.2)); S.scroll.visible = false;
    S.nap = grp(cyl(.6, .7, 1.4, mat('#e9dfcc'), 0, .7, 0, 20), at(MK.who({ cloth: '#2f3e66', cloth2: '#f2eee2', hat: 'bicorne', hatc: '#1f1f22', arms: [[.26, .3], [.3, -.1]] }), 0, 1.4, 0, PI / 2, 1.1)); at(S.nap, 5.4, 0, 2.4, -.5); s.add(S.nap); S.nap.visible = false;
    for (const [x, z, c] of [[-10, -6, '#e9cf9c'], [-7, -8, '#f0dcb4'], [7.5, -8, '#d9a77a'], [10, -5, '#f3e4c8'], [-11, 1, '#e2b98a'], [11, 2, '#e9cf9c']]) { const h = M.house(2.6, 3.4, 2.4, c, { n: 3 }); at(h, x, 0, z, Math.atan2(x, z) + PI); s.add(h); }
    const ST = [['ฐานันดรที่ 3 ไม่พอใจ', 1788, 'สามัญชนแบกภาษี ขนมปังแพง รัฐเป็นหนี้ ผู้คนรวมตัวกันในกรุงปารีส'], ['ทลายคุกบาสตีย์', 1789, '14 กรกฎาคม 1789 ชาวปารีสบุกยึดคุกบาสตีย์ สัญลักษณ์ของอำนาจกษัตริย์'], ['ประกาศสิทธิมนุษย์', 1789, 'สิงหาคม 1789 สภาประกาศว่าคนเกิดมาเสรีและเท่าเทียมกันในสิทธิ'], ['ตั้งสาธารณรัฐ', 1792, 'ล้มระบอบกษัตริย์ ธงไตรรงค์ขึ้นแทน'], ['นโปเลียนขึ้นครองอำนาจ', 1804, 'นโปเลียน โบนาปาร์ต สถาปนาตนเป็นจักรพรรดิ ออกประมวลกฎหมายนโปเลียน']];
    S.i = 0; S.a = null; S.L = S.label('', v3(0, 7.4, -3), { cls: 'big' });
    const C = (t, b) => () => X.card({ title: t, body: b });
    S.label('คุกบาสตีย์', v3(-3, 5.6, -3), { cls: 'poi', fn: C('คุกบาสตีย์ (Bastille)', '<p>ป้อมเก่าในกรุงปารีส ใช้ขังผู้ที่ขัดคำสั่งกษัตริย์ วันที่ 14 กรกฎาคม 1789 ชาวปารีสบุกยึดเพื่อหาดินปืน ในคุกเหลือนักโทษเพียง 7 คน แต่การยึดครั้งนี้กลายเป็น<b>สัญลักษณ์ของการล้มอำนาจกษัตริย์</b></p><p>ฝรั่งเศสจึงใช้วันที่ 14 กรกฎาคมเป็นวันชาติ</p>') });
    S.label('ฐานันดรที่ 3', v3(0, 2.4, 6), { cls: 'poi', fn: C('สามฐานันดร', `${vs('ฐานันดรที่ 1–2', ['นักบวชและขุนนาง', 'มีสิทธิพิเศษ ไม่เสียภาษีที่ดิน', 'มีคนน้อย แต่มีที่ดินมาก'], 'ฐานันดรที่ 3', ['ชาวนา คนงาน พ่อค้า นักกฎหมาย', 'เสียภาษีเกือบทั้งหมด', 'มีราว 97% ของคนทั้งประเทศ'])}`) });
    S.Lsc = S.label('คำประกาศสิทธิ', v3(-5.2, 2.6, 2.2), { cls: 'poi', fn: C('คำประกาศสิทธิมนุษย์และพลเมือง (1789)', '<p>ประกาศว่าคนเกิดมาเสรีและเท่าเทียมกันในสิทธิ อำนาจอธิปไตยเป็นของชาติ ทุกคนเท่ากันตามกฎหมาย และมีเสรีภาพในการพูดและการนับถือศาสนา</p><p>ได้แนวคิดจากล็อก มงเตสกิเออ รุสโซ และคำประกาศอิสรภาพของอเมริกา</p>') });
    S.Lnp = S.label('นโปเลียน', v3(5.4, 3.6, 2.4), { cls: 'poi', fn: C('นโปเลียน โบนาปาร์ต', '<p>นายทหารที่ขึ้นมามีอำนาจหลังการปฏิวัติ สถาปนาตนเป็นจักรพรรดิ ค.ศ. 1804 ออก<b>ประมวลกฎหมายนโปเลียน</b> ที่ให้คนเท่าเทียมกันตามกฎหมาย</p><p>กองทัพของเขาพาแนวคิดของการปฏิวัติไปทั่วยุโรป จนผู้คนในดินแดนที่ถูกยึดเกิด<b>ชาตินิยม</b>ลุกขึ้นต่อต้าน เขาแพ้ครั้งสุดท้ายที่วอเตอร์ลู ค.ศ. 1815</p>') });
    S.reset = () => { S.i = 0; S.a = null; S.crowd.forEach(p => p.position.copy(p.home)); S.tw.forEach(t => { t.scale.y = 1; t.position.y = 0; }); S.bas.children.at(-1).scale.y = 1; S.f0.visible = true; S.f1.visible = false; S.scroll.visible = false; S.nap.visible = false; S.Lsc.on = S.Lnp.on = false; S.L.text('ก่อน ค.ศ. 1789'); };
    S.rd = () => { if (!S.ro) return; S.sb.forEach((b, j) => { b.disabled = !!S.a || j !== S.i; b.classList.toggle('pri', j === S.i); }); S.ro.innerHTML = S.i < 5 ? `ขั้นต่อไป: <b>${ST[S.i][0]}</b>` : 'ครบทุกขั้นแล้ว กดเริ่มใหม่เพื่อดูอีกครั้ง'; };
    S.run = j => { if (S.a || j !== S.i) return; S.a = { j, t: 0 }; X.card(); S.rd(); };
    S.view = { target: [0, 2.2, 0], th: .35, ph: 1.15, r: 20, min: 8, max: 32, phMin: .4, phMax: 1.5 }; S.wide = 1.4; S.panMax = 6;
    S.enter = () => S.reset();
    S.dock = d => { S.sb = ST.map((q, j) => d.btn(`${j + 1}. ${q[0]}`, () => S.run(j))); d.btn('เริ่มใหม่', () => { S.reset(); S.rd(); }); d.newRow(); S.ro = d.read(); S.rd(); };
    S.update = (dt, t) => {
      MK.wave(S.f0, t); MK.wave(S.f1, t);
      if (S.a) { S.a.t += dt * .5; const k = smooth(Math.min(1, S.a.t)), j = S.a.j;
        if (j === 0) S.crowd.forEach(p => p.position.lerpVectors(p.home, p.go, k * .5));
        if (j === 1) { S.crowd.forEach(p => p.position.lerpVectors(p.home, p.go, .5 + k * .5)); S.tw.forEach((w, i) => { w.scale.y = 1 - k * (i % 2 ? .7 : .5); }); S.bas.children.at(-1).scale.y = 1 - k * .6; }
        if (j === 2) { S.scroll.visible = true; S.scroll.position.y = 1.2 + k * .4; S.Lsc.on = true; }
        if (j === 3) { S.f0.visible = k < .5; S.f1.visible = k >= .5; }
        if (j === 4) { S.nap.visible = true; S.nap.scale.setScalar(Math.max(.01, k)); S.Lnp.on = true; }
        if (S.a.t >= 1) { const q = ST[j]; S.L.text(`ค.ศ. ${q[1]}`); X.card({ title: `${j + 1}. ${q[0]}`, body: `<p>${q[2]}</p>` }); X.tlDate && X.tlDate(q[1]); S.a = null; S.i = j + 1; S.rd(); } }
      S.crowd.forEach((p, i) => { p.position.y = Math.abs(Math.sin(t * 4 + i)) * .05 * (S.i > 0 ? 1 : 0); });
    };
  }
});

/* ======================================================================
   5.2 รวมชาติ: แคว้นต่าง ๆ ค่อย ๆ รวมเป็นอิตาลีและเยอรมนี
   ====================================================================== */
/* [ชื่อ, ปีที่เข้าร่วม, x, z, กว้าง, ลึก] วางตามทิศโดยประมาณ ไม่ใช่รูปร่างจริงของแคว้น */
const IT = [['ซาร์ดิเนีย–ปีเยมอนเต', 1858, -1.6, -2.2, 1.6, 1.2], ['ลอมบาร์ดี', 1859, 0, -2.6, 1.4, 1], ['ทัสคานีและแคว้นกลาง', 1860, -.4, -.9, 1.6, 1.2], ['สองซิซิลี', 1860, 1, 2, 1.5, 2.6], ['เวเนเชีย', 1866, 1.5, -2.6, 1.3, 1], ['รัฐสันตะปาปา (โรม)', 1870, .5, .2, 1.2, 1.2]];
const DE = [['ปรัสเซีย', 1858, .6, -1.2, 3.2, 1.8], ['ฮันโนเวอร์และรัฐทางเหนือ', 1866, -1.6, -1, 1.2, 1.6], ['แซกโซนี', 1866, 1.2, .6, 1.3, 1], ['บาวาเรีย', 1871, .4, 2, 1.8, 1.4], ['เวือร์ทเทมแบร์ก', 1871, -1, 2, 1, 1.2], ['บาเดิน', 1871, -1.9, 1.6, .7, 1.3]];
X.def('unify', {
  title: 'รวมชาติอิตาลีและเยอรมนี', help: 'เลื่อนปีแล้วดูแคว้นต่าง ๆ รวมกัน แคว้นสีเทายังไม่รวม แตะชื่อผู้นำเพื่ออ่านเรื่อง ภาพนี้วางแคว้นตามทิศโดยประมาณ ไม่ใช่แผนที่จริง',
  build(S) {
    const s = M.museum(S, { R: 10 }); const tb = KT.table(13, 6.6, 1); s.add(tb); const top = 1.06;
    const mk = (L, ox, col) => L.map(([n, y, x, z, w, d]) => { const m = mat('#b8b2a6', { roughness: .7 }); const b = mesh(new THREE.BoxGeometry(w - .08, .3, d - .08), m); b.position.set(ox + x, top + .15, z); s.add(b); const o = { n, y, b, m, col, x: ox + x, z, sc: 1 }; o.L = S.label(n, b, { cls: 'city', dy: .35 }); return o; });
    S.it = mk(IT, -3.3, '#4fa37a'); S.de = mk(DE, 3.3, '#5b6f8f');
    const C = (t, b) => () => X.card({ title: t, body: b });
    S.label('อิตาลี', v3(-3.3, 3.2, -3.3), { cls: 'poi', fn: C('การรวมอิตาลี', `<ul><li><b>มาซซีนี</b> ตั้งขบวนการอิตาลีหนุ่ม ปลุกใจคนรุ่นใหม่ให้รักชาติ</li><li><b>คาวัวร์</b> นายกรัฐมนตรีแคว้นซาร์ดิเนีย ใช้การทูตดึงฝรั่งเศสมาช่วยรบกับออสเตรีย ค.ศ. 1859</li><li><b>การิบัลดี</b> นำกองทัพอาสาเสื้อแดงพันคนยึดอิตาลีตอนใต้ ค.ศ. 1860 แล้วยกให้กษัตริย์แห่งซาร์ดิเนีย</li></ul><p>ตั้งราชอาณาจักรอิตาลี ค.ศ. 1861 ได้เวเนเชีย 1866 และโรม 1870 ซึ่งกลายเป็นเมืองหลวงใน ค.ศ. 1871</p>`) });
    S.label('เยอรมนี', v3(3.3, 3.2, -3.3), { cls: 'poi', fn: C('การรวมเยอรมนี', `<p><b>อ็อทโท ฟอน บิสมาร์ก</b> นายกรัฐมนตรีแห่งปรัสเซีย ประกาศว่าปัญหาใหญ่จะแก้ด้วย<b>เลือดและเหล็ก</b> ไม่ใช่การพูดในสภา</p><ol><li>รบชนะเดนมาร์ก ค.ศ. 1864</li><li>รบชนะออสเตรีย ค.ศ. 1866 ตั้งสมาพันธรัฐเยอรมันเหนือ</li><li>รบชนะฝรั่งเศส ค.ศ. 1870–1871 รัฐทางใต้เข้าร่วม</li></ol><p>18 มกราคม 1871 ประกาศจักรวรรดิเยอรมันที่ห้องกระจกพระราชวังแวร์ซาย ฝรั่งเศสจึงแค้นมาก เป็นปมหนึ่งของสงครามโลกครั้งที่ 1</p>`) });
    S.Y = S.label('', v3(0, 3.6, 0), { cls: 'big' });
    S.y = 1871; S.play = 0;
    S.set = y => { S.y = y; S.Y.text(`ค.ศ. ${Math.round(y)}`); const it = S.it.filter(o => y >= o.y).length, de = S.de.filter(o => y >= o.y).length; const yy = Math.floor(y + .001), nw = L => { const j = L.filter(o => y >= o.y), m = Math.max(0, ...j.map(o => o.y)); L.forEach(o => o.L.on = o.y === m && j.length > 0 && o === j.find(q => q.y === m)); return j.filter(o => o.y === m && m > 1858 && yy - m < 2).map(o => o.n); }; const ni = nw(S.it), nd = nw(S.de), nn = [...ni, ...nd]; if (S.ro) S.ro.innerHTML = (nn.length ? `เพิ่งรวม: <b>${nn.join(' · ')}</b><br>` : '') + `อิตาลีรวมได้ <b>${it}/6</b> ส่วน${y >= 1861 ? ' (ราชอาณาจักรอิตาลี 1861)' : ''} · เยอรมนีรวมได้ <b>${de}/6</b> ส่วน${y >= 1871 ? ' (จักรวรรดิเยอรมัน 1871)' : ''}`; X.tlDate && X.tlDate(y); };
    S.view = { target: [0, 1.4, .4], th: 0, ph: .95, r: 14, min: 6, max: 22, phMin: .3, phMax: 1.4 }; S.wide = 1.6;
    S.enter = () => S.set(S.y);
    S.dock = d => { S.rg = d.range('ปี ค.ศ.', 1858, 1871, 1, S.y, v => v, v => { S.play = 0; S.set(v); }); d.btn('ดูการรวมทีละปี', () => { S.set(1858); S.play = 1; }, 'pri'); d.newRow(); S.ro = d.read(); S.set(S.y); };
    S.update = (dt, t) => {
      if (S.play) { const y = S.y + dt * 1.1; if (y >= 1871) { S.play = 0; S.set(1871); } else S.set(y); S.rg && S.rg.set(Math.floor(S.y)); }
      const k = 1 - Math.exp(-dt * 4); for (const o of [...S.it, ...S.de]) { const on = S.y >= o.y, ox = o.col === '#4fa37a' ? -3.3 : 3.3, tx = on ? o.x : o.x + (o.x - ox) * .5; o.b.position.x += (tx - o.b.position.x) * k; o.b.position.z += ((on ? o.z : o.z * 1.5) - o.b.position.z) * k; o.m.color.lerp(new THREE.Color(on ? o.col : '#b8b2a6'), k); o.b.position.y = 1.21 + (on ? 0 : .02 * Math.sin(t * 2 + o.x)); }
    };
  }
});

/* ======================================================================
   5.3 โรงงานกับคนงาน: เทียบกฎหมายแรงงาน
   ====================================================================== */
const ERA = { 1830: { t: 'ก่อนมีกฎหมาย', h: 14, kid: 1, kmin: 'ราว 6 ขวบ', note: 'เด็กเล็กทำงานในโรงงานฝ้าย ยืนกะละ 12–16 ชั่วโมง ค่าจ้างต่ำ ไม่มีวันลา ไม่มีเงินชดเชยเมื่อบาดเจ็บ' }, 1833: { t: 'กฎหมายโรงงาน 1833', h: 12, kid: 1, kmin: '9 ขวบ', note: 'อังกฤษห้ามจ้างเด็กอายุต่ำกว่า 9 ปีในโรงงานทอผ้า เด็กอายุ 9–13 ปีทำงานได้ไม่เกิน 9 ชั่วโมงต่อวัน และตั้งผู้ตรวจโรงงาน' }, 1847: { t: 'กฎหมาย 10 ชั่วโมง 1847', h: 10, kid: 1, kmin: '9 ขวบ', note: 'ผู้หญิงและเยาวชนอายุ 13–18 ปีในโรงงานทอผ้าทำงานได้ไม่เกินวันละ 10 ชั่วโมง เป็นผลจากการเรียกร้องของคนงาน' }, 2025: { t: 'ไทยวันนี้', h: 8, kid: 0, kmin: '15 ปี', note: 'กฎหมายคุ้มครองแรงงานของไทยกำหนดเวลาทำงานปกติไม่เกินวันละ 8 ชั่วโมง ห้ามจ้างเด็กอายุต่ำกว่า 15 ปี และมีค่าแรงขั้นต่ำ' } };
X.def('mill', {
  title: 'โรงงานฝ้ายกับคนงาน', help: 'เลือกช่วงเวลาเพื่อเทียบชั่วโมงทำงานและแรงงานเด็ก เปิดสหภาพแรงงานเพื่อดูคนงานรวมตัวต่อรอง แตะป้ายสีเหลืองเพื่ออ่านเรื่อง',
  build(S) {
    const s = M.museum(S, { R: 10 }); const w = M.wood(), ir = M.iron();
    S.looms = []; for (let i = 0; i < 6; i++) { const x = (i % 3 - 1) * 3.2, z = i < 3 ? -1.6 : 1.6; const g = grp(box(2, .1, 1, w, 0, .9, 0)); for (const [a, b] of [[-.9, -.4], [.9, -.4], [-.9, .4], [.9, .4]]) g.add(rod([a, 0, b], [a, 1.4, b], .04, w)); g.add(box(1.9, .06, .06, ir, 0, 1.4, -.4), box(1.9, .06, .06, ir, 0, 1.4, .4)); const sh = box(.3, .08, .12, mat('#c9a04e'), 0, .98, 0); g.add(sh); const cl = mesh(new THREE.PlaneGeometry(1.6, .7).rotateX(-PI / 2), mat('#f4efe2', { side: THREE.DoubleSide })); cl.position.set(0, .96, 0); g.add(cl); at(g, x, 0, z); s.add(g); S.looms.push(sh); }
    s.add(box(.3, .3, 9, ir, 0, 3.3, 0)); for (const x of [-3.2, 0, 3.2]) s.add(rod([x, 1.4, 0], [x, 3.2, 0], .03, mat('#6b5a4a')));
    S.ad = []; S.kd = []; for (let i = 0; i < 6; i++) { const x = (i % 3 - 1) * 3.2, z = i < 3 ? -2.5 : 2.5; const a = KT.who({ cloth: ['#7a4a5a', '#3f5f8a', '#5b7a3e'][i % 3], cloth2: '#e8d9b8', hat: i % 2 ? 'coif' : 'cap', hatc: '#4a4440', robe: i % 2 }); at(a, x + .4, 0, z, z < 0 ? PI / 2 : -PI / 2); s.add(a); S.ad.push(a); const k = KT.who({ cloth: '#8a7a6a', cloth2: '#d8c49a', hat: 'cap', hatc: '#3a3430' }); k.scale.setScalar(.62); at(k, x - .7, 0, z * .9, z < 0 ? PI / 2 : -PI / 2); k.scale.setScalar(.62); s.add(k); S.kd.push(k); }
    const ck = grp(cyl(.8, .8, .1, mat('#f6efe0'), 0, 0, 0, 40)); ck.children[0].rotation.x = PI / 2; S.hand = box(.06, .6, .04, mat('#2a2a2a'), 0, .28, .07); const hp = grp(S.hand); ck.add(hp); S.hp = hp; at(ck, 0, 4.6, -4.2); s.add(ck, at(mesh(new THREE.TorusGeometry(.82, .06, 8, 40), M.brass()), 0, 4.6, -4.2));
    S.ban = MK.sign('รวมกันเราอยู่', 3, .7, '#c8302c', '#fff', 66); S.ban.position.set(0, 2.6, 5.4); s.add(S.ban); S.uni = []; for (let i = 0; i < 9; i++) { const p = KT.who({ cloth: ['#3f5f8a', '#7a4a5a', '#5b7a3e'][i % 3], cloth2: '#e8d9b8', hat: 'cap', hatc: '#2a2a2a', arms: [[.3, .3], [.3, .3]] }); at(p, -2.6 + i * .65, 0, 6.2, -PI / 2); s.add(p); S.uni.push(p); }
    const C = (t, b) => () => X.card({ title: t, body: b });
    S.label('นาฬิกาโรงงาน', v3(0, 5.6, -4.2), { cls: 'poi', fn: C('ทำงานตามนาฬิกา', '<p>ในโรงงาน คนงานต้องมาตามเสียงระฆังและนาฬิกา มาสายถูกหักค่าจ้าง ต่างจากชาวนาที่ทำงานตามฤดูกาลและแสงอาทิตย์</p>') });
    S.label('แรงงานเด็ก', v3(-3.9, 1.6, -2.3), { cls: 'poi', fn: C('ทำไมโรงงานใช้เด็ก', '<p>เด็กค่าจ้างถูก ตัวเล็กมุดเข้าใต้เครื่องเพื่อต่อด้ายหรือเก็บเศษฝ้ายได้ หลายครอบครัวยากจนจนต้องให้ลูกไปทำงาน เด็กจำนวนมากบาดเจ็บ ป่วย และไม่ได้เรียนหนังสือ</p>') });
    S.label('โรเบิร์ต โอเวน', v3(4.6, 2.2, 4), { cls: 'poi', fn: C('โรเบิร์ต โอเวน กับนิวลานาร์ก', '<p>เจ้าของโรงงานปั่นฝ้ายที่นิวลานาร์กในสก็อตแลนด์ ลดชั่วโมงทำงาน ไม่รับเด็กเล็กเข้าทำงาน เปิดโรงเรียนให้ลูกคนงาน และสร้างร้านค้าราคาถูก</p><p>เขาเชื่อว่าสภาพแวดล้อมที่ดีทำให้คนดีขึ้น นักประวัติศาสตร์จัดเขาเป็น<b>นักสังคมนิยมยุคแรก</b> ที่ใช้วิธีสันติ</p>') });
    const ow = KT.who({ cloth: '#2d3b56', cloth2: '#d8c49a', hat: 'doc', hatc: '#1d1b1c' }); at(ow, 4.6, 0, 4, -2.2); s.add(ow);
    S.label('มาร์กซ์และเองเงิลส์', v3(-4.6, 2.2, 4), { cls: 'poi', fn: C('แถลงการณ์คอมมิวนิสต์ (1848)', '<p>คาร์ล มาร์กซ์ และฟรีดริช เองเงิลส์ มองว่าประวัติศาสตร์คือการต่อสู้ระหว่างชนชั้น ในยุคอุตสาหกรรมคือ<b>นายทุน</b>ผู้เป็นเจ้าของโรงงาน กับ<b>กรรมาชีพ</b>ผู้มีเพียงแรงงาน</p><p>พวกเขาเรียกร้องให้กรรมาชีพรวมตัวกันปฏิวัติ แนวคิดนี้ต่อมามีผลต่อการปฏิวัติรัสเซีย ค.ศ. 1917</p>') });
    const mx = KT.who({ cloth: '#3a2a22', cloth2: '#c9b58c', beard: 1, book: 1 }); at(mx, -4.6, 0, 4, -1); s.add(mx);
    S.e = 1830; S.union = 0;
    S.set = e => { S.e = e; S.sg && S.sg.set(String(e)); const q = ERA[e]; S.kd.forEach(k => k.visible = !!q.kid); if (S.ro) S.ro.innerHTML = `<b>${q.t}</b> · ทำงาน <b>${q.h}</b> ชั่วโมงต่อวัน · อายุขั้นต่ำ ${q.kmin}<br>${q.note}`; };
    S.view = { target: [0, 1.6, .8], th: .55, ph: 1.12, r: 15, min: 6, max: 24, phMin: .4, phMax: 1.5 }; S.wide = 1.4;
    S.enter = () => { S.set(S.e); };
    S.dock = d => { S.sg = d.seg('ช่วงเวลา', Object.keys(ERA).map(k => [k, k === '2025' ? 'ไทยวันนี้' : k]), String(S.e), v => S.set(+v)); d.newRow(); d.toggle('สหภาพแรงงาน', !!S.union, v => { S.union = v; if (v) X.card({ title: 'สหภาพแรงงาน', body: '<p>คนงานคนเดียวต่อรองกับเจ้าของโรงงานได้ยาก แต่ถ้ารวมกันเป็น<b>สหภาพแรงงาน</b> ก็ต่อรองเรื่องค่าจ้าง ชั่วโมงทำงาน และความปลอดภัยได้ อังกฤษยอมรับสหภาพแรงงานตามกฎหมายใน ค.ศ. 1871</p>' }); }); d.newRow(); S.ro = d.read(); S.set(S.e); };
    S.update = (dt, t) => { const sp = ERA[S.e].h / 8; S.looms.forEach((l, i) => l.position.x = Math.sin(t * 3 * sp + i) * .75); S.hp.rotation.z = -t * .6 * sp; S.ad.concat(S.kd).forEach((p, i) => p.position.y = Math.abs(Math.sin(t * 2.5 + i)) * .03); S.ban.visible = !!S.union; S.uni.forEach((p, i) => { p.visible = !!S.union; p.position.y = Math.abs(Math.sin(t * 3 + i)) * .1; }); };
  }
});

/* ======================================================================
   ห้องจัดแสดงหน้าแรกและหน้าแบบทดสอบ
   ====================================================================== */
X.def('hall', {
  title: 'ห้องจัดแสดงกระแสความคิด', help: 'แตะป้ายเพื่อเข้าบทเรียน ลากเพื่อหมุนดูรอบห้อง',
  build(S) {
    const s = M.museum(S, { R: 9 }); const ped = (x, z) => { const p = M.pedestal(.9, 1.1); at(p, x, 0, z); s.add(p); };
    const sc = grp(box(.08, .9, .08, M.brass(), 0, .45, 0), box(1.3, .06, .06, M.brass(), 0, .88, 0), cyl(.25, .1, .08, M.brass(), -.6, .6, 0, 16), cyl(.25, .1, .08, M.brass(), .6, .6, 0, 16)); at(sc, -3.2, 1.12, 0); s.add(sc); ped(-3.2, 0);
    const f = grp(rod([0, 0, 0], [0, 1.6, 0], .03, M.pole())); S.fl = MK.flag(['#2f4f9a', '#f6f2e6', '#c8302c'], true, .9, .6); S.fl.position.y = 1.3; f.add(S.fl); at(f, 0, 1.12, -1.2); s.add(f); ped(0, -1.2);
    const fac = grp(box(1.2, .6, .7, mat('#e8735d'), 0, .3, 0), box(.2, 1.2, .2, mat('#8c7f76'), .35, .6, 0)); at(fac, 3.2, 1.12, 0); s.add(fac); ped(3.2, 0);
    S.sc = sc; S.fac = fac;
    S.label('บทที่ 1 เสรีนิยมและการปฏิวัติ', v3(-3.2, 2.6, 0), { cls: 'poi', fn: () => X.open(1) }); S.label('บทที่ 2 ชาตินิยม', v3(0, 3.3, -1.2), { cls: 'poi', fn: () => X.open(2) }); S.label('บทที่ 3 สังคมนิยม', v3(3.2, 2.4, 0), { cls: 'poi', fn: () => X.open(3) });
    S.view = { target: [0, 1.8, 0], th: 0, ph: 1.22, r: 10.5, min: 5, max: 16, phMin: .5, phMax: 1.5 }; S.wide = 1.5;
    S.update = (dt, t) => { S.sc.rotation.y += dt * .3; S.fac.rotation.y -= dt * .25; MK.wave(S.fl, t); };
  }
});
