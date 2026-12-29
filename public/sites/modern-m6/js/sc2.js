/* ฉากบทที่ 3 การปฏิวัติอุตสาหกรรม และห้องจัดแสดงหน้าแรก */
'use strict';
/* แท่งเชื่อมระหว่างสองจุด ขยับได้ทุกเฟรม */
MK.link = (r, m) => { const o = mesh(new THREE.CylinderGeometry(r, r, 1, 10), m); o.set = (a, b) => { o.position.copy(a).add(b).multiplyScalar(.5); const d = b.clone().sub(a); o.scale.set(1, d.length(), 1); o.quaternion.setFromUnitVectors(new V3(0, 1, 0), d.normalize()); }; return o; };
/* เฟืองฟันตรง หันหน้าไปทาง +z */
MK.gear = (r, n, m, th = .14) => { const g = grp(at(mesh(new THREE.CylinderGeometry(r, r, th, 32).rotateX(PI / 2), m), 0, 0, 0)); for (let i = 0; i < n; i++) { const a = i / n * PI * 2, t = box(.07, .1, th, m, Math.cos(a) * (r + .04), Math.sin(a) * (r + .04), 0); t.rotation.z = a + PI / 2; g.add(t); } return g; };
/* ไอน้ำ: ก้อนสีขาวลอยขึ้นแล้วจางหาย */
MK.puffs = (s, n = 40) => { const m = new THREE.MeshStandardMaterial({ color: '#f4f6f8', transparent: true, opacity: .7, depthWrite: false, roughness: 1 }), P = []; for (let i = 0; i < n; i++) { const o = mesh(new THREE.IcosahedronGeometry(.18, 1), m.clone()); o.castShadow = false; o.visible = false; s.add(o); P.push({ o, t: 9 }); } let k = 0; return { emit(p, v = [0, 1, 0], sz = 1) { const q = P[k++ % n]; q.t = 0; q.o.position.copy(p); q.v = new V3(...v).add(new V3((Math.random() - .5) * .3, 0, (Math.random() - .5) * .3)); q.s = sz; q.o.visible = true; }, step(dt) { for (const q of P) { if (q.t > 2.2) { q.o.visible = false; continue; } q.t += dt; q.o.position.addScaledVector(q.v, dt); q.o.scale.setScalar(q.s * (1 + q.t * 1.6)); q.o.material.opacity = .7 * (1 - q.t / 2.2); } } }; };

/* ======================================================================
   3.1 เครื่องจักรไอน้ำของเจมส์ วัตต์ ลองเดินเครื่องทีละขั้น
   ====================================================================== */
X.def('steam', {
  title: 'เดินเครื่องจักรไอน้ำ', help: 'กดปุ่มตามลำดับเพื่อให้ไอน้ำดันลูกสูบ แล้วดูล้อหมุน เปิดผ่าดูข้างในจะเห็นไอน้ำในกระบอกสูบ แตะป้ายสีเหลืองเพื่ออ่านหน้าที่ของแต่ละชิ้น',
  build(S) {
    const s = M.museum(S, { R: 10 }); const ir = M.iron(), br = M.brass(), bk = mat('#fff', { map: brick() }), P0 = new V3;
    /* เตาและหม้อน้ำ */
    s.add(box(2.6, 1.1, 1.8, bk, -4.4, .55, 0)); const mouth = box(.7, .45, .05, mat('#120806'), -4.4, .45, .92); s.add(mouth); S.fl = [0, 1, 2].map(i => { const f = mesh(new THREE.ConeGeometry(.16, .5, 8), glow(['#ff7a2a', '#ffb347', '#ff5a1f'][i], 1.6), -4.65 + i * .25, .45, .8); f.castShadow = false; s.add(f); return f; }); S.fire = new THREE.PointLight('#ff8a3a', 0, 6, 1.6); S.fire.position.set(-4.4, .6, 1.4); s.add(S.fire);
    const boil = mesh(new THREE.CylinderGeometry(.75, .75, 2.5, 28).rotateZ(PI / 2), metal('#8a5a3a', .45), -4.4, 1.8, 0); s.add(boil, sph(.75, boil.material, -5.65, 1.8, 0, 20), sph(.75, boil.material, -3.15, 1.8, 0, 20));
    const gauge = grp(cyl(.2, .2, .05, br, 0, 0, 0, 24), cyl(.17, .17, .052, mat('#f6efe0'), 0, 0, .003, 24)); gauge.children.forEach(c => c.rotation.x = PI / 2); S.ndl = box(.02, .15, .01, mat('#c0392b'), 0, .06, .035); const nd = grp(S.ndl); gauge.add(nd); S.nd = nd; at(gauge, -3.4, 2.15, .55); s.add(gauge, rod([-3.4, 2.05, .3], [-3.4, 2.15, .52], .025, br));
    s.add(cyl(.06, .06, .5, br, -4.8, 2.75, 0, 12)); S.sv = v3(-4.8, 3.05, 0);
    /* ท่อไอน้ำจากหม้อน้ำไปกล่องวาล์วข้างกระบอกสูบ */
    s.add(tube([[-4, 2.5, 0], [-3.2, 3.1, 0], [-2.2, 3.1, 0], [-1.85, 2.6, 0]], .08, br, 30, 8)); s.add(box(.3, 2, .5, ir, -1.75, 1.9, 0));
    /* กระบอกสูบ ลูกสูบ และไอน้ำในสองห้อง */
    S.cyM = mat('#6d6a66', { metalness: .6, roughness: .45, transparent: true, opacity: 1 }); const cy = cyl(.48, .48, 2.1, S.cyM, -1.2, 1.9, 0, 32); s.add(cy, cyl(.56, .56, .1, ir, -1.2, .85, 0, 32), cyl(.56, .56, .1, ir, -1.2, 2.95, 0, 32), cyl(.6, .6, .85, mat('#7a6a58'), -1.2, .42, 0, 24));
    S.pis = cyl(.44, .44, .12, br, -1.2, 1.2, 0, 28); s.add(S.pis); S.prod = MK.link(.05, M.silver()); s.add(S.prod);
    const ch = c => { const m = mesh(new THREE.CylinderGeometry(.43, .43, 1, 24), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .55, depthWrite: false })); m.castShadow = false; m.visible = false; s.add(m); return m; }; S.lo = ch('#ffffff'); S.hi = ch('#ffffff');
    /* ห้องควบแน่นแยกจุ่มในถังน้ำเย็น */
    const cis = box(1.5, .95, 1.4, mat('#4f8fc0', { transparent: true, opacity: .55, roughness: .1 }), -1.2, .48, 1.7); s.add(cis, box(1.6, .08, 1.5, M.wood(), -1.2, .02, 1.7)); S.cond = cyl(.25, .25, .7, M.iron(), -1.2, .5, 1.7, 18); s.add(S.cond, tube([[-1.2, .9, .4], [-1.2, .75, 1.0], [-1.2, .7, 1.5]], .07, ir, 16, 8)); S.cw = sph(.26, glow('#9fd8ff'), -1.2, .5, 1.7, 14); S.cw.visible = false; s.add(S.cw);
    /* คานโยก */
    s.add(box(.35, 4.3, .5, M.wood(), 1, 2.15, -.4), box(.35, 4.3, .5, M.wood(), 1, 2.15, .4), cyl(.09, .09, 1.1, ir, 1, 4.3, 0, 12)); s.children.at(-1).rotation.x = PI / 2;
    S.beam = grp(box(5.1, .32, .22, M.wood(), .62, 0, .15), box(5.1, .32, .22, M.wood(), .62, 0, -.15), box(.2, .44, .5, ir, -2.2, 0, 0), box(.2, .44, .5, ir, 2.475, 0, 0)); at(S.beam, 1, 4.3, 0); s.add(S.beam);
    /* เฟืองสุริยะกับดาวเคราะห์ และล้อตุนกำลัง */
    const AX = v3(3.475, 1.95, 0); S.AX = AX; S.sun = MK.gear(.42, 18, br); S.sun.position.copy(AX).add(v3(0, 0, .25)); S.pla = MK.gear(.42, 18, br); s.add(S.sun, S.pla); S.crod = MK.link(.07, ir); s.add(S.crod); s.add(box(.4, 2, .4, ir, 3.475, .95, -.95));
    const fw = grp(mesh(new THREE.TorusGeometry(1.55, .12, 10, 48), ir)); for (let i = 0; i < 8; i++) { const sp = box(.07, 3.1, .07, ir); sp.rotation.z = i * PI / 8; fw.add(sp); } fw.add(cyl(.18, .18, .3, ir, 0, 0, 0, 16)); fw.children.at(-1).rotation.x = PI / 2; fw.position.copy(AX).add(v3(0, 0, -.55)); s.add(fw, at(mesh(new THREE.CylinderGeometry(.06, .06, 1.2, 10).rotateX(PI / 2), M.silver()), AX.x, AX.y, -.15)); S.fw = fw;
    /* ตัวควบคุมความเร็วแบบลูกเหวี่ยง */
    const gv = grp(cyl(.03, .03, 1.1, M.silver(), 0, .55, 0, 8)); S.ga = [-1, 1].map(k => { const a = grp(box(.02, .5, .02, M.silver(), 0, -.25, 0), sph(.1, br, 0, -.5, 0, 14)); a.position.y = 1.1; a.k = k; gv.add(a); return a; }); at(gv, 5.2, 1.5, -.4); s.add(gv, box(.5, 1.5, .5, ir, 5.2, .75, -.4)); S.gv = gv;
    S.puff = MK.puffs(s, 46);
    const v = (x, y, z) => new V3(x, y, z), C = (t, b) => () => X.card({ title: t, body: b });
    S.label('เตาถ่านหิน', v(-4.4, 1.0, 1.1), { cls: 'poi', fn: C('เตาถ่านหิน', '<p>ถ่านหินให้ความร้อนสูงและอังกฤษมีถ่านหินมาก เครื่องจักรไอน้ำจึงเติบโตคู่กับเหมืองถ่านหิน</p><p>เครื่องรุ่นแรกของนิวโคเมน (ค.ศ. 1712) ใช้สูบน้ำออกจากเหมืองถ่านหินนั่นเอง</p>') });
    S.label('หม้อน้ำ', v(-4.4, 2.8, 0), { cls: 'poi', fn: C('หม้อน้ำ (boiler)', '<p>น้ำเดือดกลายเป็นไอ ไอน้ำมีปริมาตรมากกว่าน้ำมาก จึงดันออกทุกทิศ แรงดันนี้คือพลังงานที่เครื่องใช้</p><p>เข็มบนมาตรวัดบอกแรงดัน ถ้าแรงดันสูงเกินไป วาล์วนิรภัยจะปล่อยไอออก</p>') });
    S.label('กระบอกสูบ', v(-1.2, 3.3, .5), { cls: 'poi', fn: C('กระบอกสูบและลูกสูบ', '<p>ไอน้ำเข้ากระบอกสูบสลับด้านบนกับด้านล่าง ดันลูกสูบขึ้นและลง เครื่องแบบนี้เรียกว่า<b>เครื่องสองจังหวะ</b> (double-acting) ที่วัตต์จดสิทธิบัตร ค.ศ. 1782</p><p>เปิด “ผ่าดูข้างใน” จะเห็นห้องที่มีไอน้ำเป็นสีขาว ห้องที่ต่อกับห้องควบแน่นเป็นสีฟ้า</p>') });
    S.label('ห้องควบแน่นแยก', v(-1.2, 1.3, 2.2), { cls: 'poi', fn: C('ห้องควบแน่นแยก: ความคิดสำคัญของวัตต์', `<p>เครื่องของนิวโคเมนฉีดน้ำเย็นเข้าไปในกระบอกสูบทุกจังหวะ กระบอกสูบเย็นลงแล้วต้องเสียไอน้ำไปทำให้ร้อนใหม่ จึงเปลืองถ่านหินมาก</p><p>ค.ศ. 1765 เจมส์ วัตต์ คิดแยกห้องควบแน่นออกมาจุ่มน้ำเย็นไว้ กระบอกสูบจึงร้อนอยู่ตลอด และจดสิทธิบัตร ค.ศ. 1769</p>${vs('เครื่องของนิวโคเมน', ['ทำให้กระบอกสูบเย็นทุกจังหวะ', 'เปลืองถ่านหิน', 'ใช้สูบน้ำในเหมืองเป็นหลัก'], 'เครื่องของวัตต์', ['ควบแน่นในห้องแยก กระบอกสูบร้อนตลอด', 'ใช้ถ่านหินน้อยกว่ามาก', 'หมุนล้อได้ ใช้ขับเครื่องจักรในโรงงาน'])}`) });
    S.label('คานโยก', v(-.6, 4.85, 0), { cls: 'poi', fn: C('คานโยก (beam)', '<p>คานไม้ใหญ่โยกขึ้นลงบนเสา ปลายหนึ่งต่อกับลูกสูบ อีกปลายส่งแรงลงไปที่ล้อ</p><p>วัตต์คิดข้อต่อชุดหนึ่ง (parallel motion) ให้ก้านลูกสูบเลื่อนตรงขึ้นลงได้ทั้งตอนดันและตอนดึง</p>') });
    S.label('เฟือง', v(3.6, 2.5, .6), { cls: 'poi', fn: C('เฟืองสุริยะกับดาวเคราะห์', '<p>เปลี่ยนการขยับขึ้นลงเป็นการหมุน เฟืองดาวเคราะห์ติดกับก้านต่อ วิ่งวนรอบเฟืองสุริยะที่ติดกับเพลาของล้อ</p><p>เฟืองชุดนี้ทำให้ล้อหมุนสองรอบต่อการขึ้นลงของลูกสูบหนึ่งรอบ จดสิทธิบัตรในนามวัตต์ ค.ศ. 1781 โดยวิลเลียม เมอร์ด็อก ผู้ช่วยของเขาเป็นผู้คิด</p>') });
    S.label('ล้อตุนกำลัง', v(3.475, 3.8, -.6), { cls: 'poi', fn: C('ล้อตุนกำลัง (flywheel)', '<p>ล้อเหล็กหนักเก็บแรงหมุนไว้ จึงหมุนเรียบแม้ลูกสูบดันเป็นจังหวะ จากเพลานี้ใช้สายพานต่อไปขับเครื่องปั่นด้าย เครื่องทอผ้า หรือเครื่องจักรอื่นในโรงงาน</p><p>เมื่อเครื่องหมุนล้อได้ โรงงานก็ไม่ต้องตั้งริมแม่น้ำเพื่อใช้กังหันน้ำอีกต่อไป เมืองอุตสาหกรรมจึงเติบโตใกล้เหมืองถ่านหินและท่าเรือ</p>') });
    S.label('ตัวคุมความเร็ว', v(5.4, 2.4, -.4), { cls: 'poi', fn: C('ตัวควบคุมความเร็วแบบลูกเหวี่ยง', '<p>ยิ่งหมุนเร็ว ลูกตุ้มยิ่งเหวี่ยงกางออกและยกขึ้น ไปหรี่วาล์วไอน้ำให้เครื่องช้าลงเอง วัตต์นำมาใช้กับเครื่องจักรไอน้ำ ค.ศ. 1788</p><p>เป็นตัวอย่างแรก ๆ ของเครื่องจักรที่ควบคุมตัวเองได้</p>') });
    const ST = [['เติมถ่านหิน', 'ใส่ถ่านหินเข้าเตา ไฟลุกแรง'], ['ต้มน้ำ', 'น้ำในหม้อน้ำเดือดเป็นไอ แรงดันสูงขึ้น'], ['ไอน้ำดันขึ้น', 'ไอน้ำเข้าใต้ลูกสูบ ดันลูกสูบขึ้น ไอด้านบนไหลไปห้องควบแน่น'], ['ไอน้ำดันลง', 'สลับวาล์ว ไอน้ำเข้าด้านบน ดันลูกสูบลง ไอด้านล่างไปควบแน่นเป็นน้ำ']];
    S.i = 0; S.a = null; S.auto = 0; S.heat = 0; S.pr = 0; S.psi = 0; S.n = 0; S.rpm = 0; S.cut = 0;
    S.rd = () => { if (!S.ro) return; S.sb.forEach((b, j) => { b.disabled = S.auto || !!S.a || j !== S.i; b.classList.toggle('pri', j === S.i && !S.auto); }); S.ro.innerHTML = `ลูกสูบขึ้นลงแล้ว <b>${Math.floor(S.n / 2)}</b> รอบ · ล้อหมุน <b>${Math.floor(S.psi / PI)}</b> รอบ · ${S.auto ? 'กำลังเดินเครื่องต่อเนื่อง (เร่งเวลา)' : `ขั้นต่อไป: <b>${ST[S.i][0]}</b> ${ST[S.i][1]}`}`; };
    S.run = j => { if (S.a || j !== S.i) return; S.a = { j, t: 0, p0: S.psi }; X.card(); S.rd(); };
    S.reset = () => { S.i = 0; S.a = null; S.heat = 0; S.pr = 0; S.psi = 0; S.n = 0; };
    S.setCut = on => { S.cut = on; S.cyM.opacity = on ? .22 : 1; S.cyM.depthWrite = !on; S.lo.visible = S.hi.visible = on; S.cb && S.cb.set(on); };
    S.view = { target: [.4, 2.2, .4], th: .35, ph: 1.22, r: 12, min: 5, max: 22, phMin: .35, phMax: 1.52 }; S.panMax = 5; S.wide = 1.35;
    S.enter = () => { S.reset(); S.auto = 0; S.setCut(S.cut); };
    S.dock = d => { S.sb = ST.map((q, j) => d.btn(`${j + 1}. ${q[0]}`, () => S.run(j))); d.newRow(); d.toggle('เดินเครื่องต่อเนื่อง', !!S.auto, v => { S.auto = v; if (v) { S.heat = S.pr = 1; S.a = null; } else S.i = S.heat ? (S.psi % (2 * PI) < PI ? 2 : 3) : 0; S.rd(); }); S.cb = d.toggle('ผ่าดูข้างใน', !!S.cut, v => S.setCut(v)); d.btn('เทียบกับแรงม้า', () => X.card({ title: 'แรงม้า: หน่วยที่วัตต์คิดขึ้น', body: '<p>ลูกค้าของวัตต์เคยใช้ม้าหมุนเครื่องสูบน้ำและเครื่องโม่ วัตต์จึงคิดหน่วย <b>แรงม้า</b> (horsepower) ให้ลูกค้าเทียบได้ว่าเครื่องหนึ่งเครื่องทำงานแทนม้าได้กี่ตัว</p><p>ม้าต้องพัก กินอาหาร และเหนื่อย แต่เครื่องจักรทำงานได้ทั้งวันทั้งคืนถ้ามีถ่านหินและน้ำ ต่อมาหน่วยกำลังไฟฟ้า “วัตต์” ก็ตั้งตามชื่อเขา</p>' })); d.newRow(); S.ro = d.read(); S.rd(); };
    const tA = new V3, tB = new V3;
    S.update = (dt, t) => {
      let sp = 0; if (S.auto) { sp = 3.2; S.heat = Math.min(1, S.heat + dt); S.pr = Math.min(1, S.pr + dt); const q = Math.floor(S.psi / PI); S.psi += dt * sp; if (Math.floor(S.psi / PI) > q) S.n++; }
      else if (S.a) { S.a.t += dt * (S.a.j < 2 ? .7 : .55); const k = Math.min(1, S.a.t); if (S.a.j === 0) S.heat = smooth(k); if (S.a.j === 1) S.pr = smooth(k); if (S.a.j >= 2) { const np = S.a.p0 + smooth(k) * PI; sp = (np - S.psi) / dt; S.psi = np; } if (S.a.t >= 1) { const j = S.a.j; S.a = null; if (j >= 2) { S.n++; S.i = j === 2 ? 3 : 2; if (S.n === 2) X.card({ title: 'ครบหนึ่งรอบแล้ว', cls: 'good', body: '<p>ลูกสูบขึ้นหนึ่งครั้ง ลงหนึ่งครั้ง ล้อหมุนไปสองรอบ ทำซ้ำขั้นที่ 3 และ 4 ได้เรื่อย ๆ ตราบที่ยังมีไอน้ำ</p><p>ลองเปิด “เดินเครื่องต่อเนื่อง” แล้วดูลูกตุ้มของตัวควบคุมความเร็วกางออก</p>' }); } else S.i = j + 1; } S.rd(); }
      if (S.auto && Math.floor(t * 2) !== S.lastR) { S.lastR = Math.floor(t * 2); S.rd(); }
      S.rpm += (Math.abs(sp) - S.rpm) * (1 - Math.exp(-dt * 2));
      /* ไฟในเตาและแรงดัน */
      S.fl.forEach((f, i) => { const h = S.heat * (.8 + .35 * Math.sin(t * 13 + i * 2)); f.scale.set(.4 + h * .6, .1 + h, .4 + h * .6); f.visible = S.heat > .02; }); S.fire.intensity = S.heat * (9 + Math.sin(t * 17) * 2);
      S.nd.rotation.z = 2.2 - S.pr * 3.4 + Math.sin(t * 9) * .03 * S.pr; if (S.pr > .5 && Math.random() < dt * (S.auto ? 3 : 8) * (S.a && S.a.j === 1 ? 2 : .4)) S.puff.emit(S.sv, [0, 1.3, 0], .9);
      /* กลไก: มุมเฟืองดาวเคราะห์ psi */
      const c = Math.cos(S.psi), sn = Math.sin(S.psi), AX = S.AX; const yb = 4.3 + .9 * c, th = Math.asin(.9 * c / 2.475); S.beam.rotation.z = th; const pe = 4.3 - 2.2 * Math.sin(th), py = pe - 2.35; S.pis.position.y = py;
      tA.set(-1.2, pe, 0); tB.set(-1.2, py, 0); S.prod.set(tB, tA); const pc = tA.set(AX.x + .9 * sn, AX.y + .9 * c, .25); S.pla.position.copy(pc); tB.set(3.475, yb, .25); S.crod.set(pc.clone(), tB.clone()); S.sun.rotation.z = -2 * S.psi; S.fw.rotation.z = -2 * S.psi;
      /* ไอน้ำในห้องบนและล่าง: ขาขึ้นไอน้ำอยู่ล่าง ขาลงอยู่บน */
      const up = (S.psi % (2 * PI)) < PI, moving = S.auto || (S.a && S.a.j >= 2), lo = .91, hi = 2.89, pb = py - .06, pt = py + .06; S.lo.position.set(-1.2, (lo + pb) / 2, 0); S.lo.scale.y = Math.max(.01, pb - lo); S.hi.position.set(-1.2, (pt + hi) / 2, 0); S.hi.scale.y = Math.max(.01, hi - pt); S.lo.material.color.set(up ? '#ffffff' : '#7cc4f0'); S.hi.material.color.set(up ? '#7cc4f0' : '#ffffff'); S.lo.material.opacity = up ? .6 : .35; S.hi.material.opacity = up ? .35 : .6; S.cw.visible = !!moving;
      /* ตัวควบคุมความเร็ว */
      S.gv.rotation.y += dt * S.rpm * 2.4; const ga = clamp(.15 + S.rpm * .22, .15, .95); S.ga.forEach(a => a.rotation.z = a.k * ga); S.puff.step(dt);
    };
  }
});

/* ======================================================================
   3.2 ปั่นด้ายด้วยมือกับสปินนิงเจนนี
   ====================================================================== */
MK.cop = m => lathe([[0, 0], [.06, .02], [.07, .12], [.03, .26], [0, .28]], m, 14);
X.def('jenny', {
  title: 'ปั่นด้าย: มือกับเครื่อง', help: 'กดเริ่มปั่นแล้วดูกระสวยด้ายของทั้งสองเครื่องโตขึ้น เครื่องซ้ายคือล้อปั่นด้าย 1 แกน เครื่องขวาคือสปินนิงเจนนี 8 แกน ใช้คนหมุน 1 คนเท่ากัน',
  build(S) {
    const s = M.museum(S, { R: 9 }); const w = M.wood(), yarn = mat('#f4eedd', { roughness: 1 });
    /* ล้อปั่นด้าย */
    const sw = grp(box(1.6, .12, .3, w, 0, .5, 0), rod([-.6, 0, 0], [-.6, .5, 0], .05, w), rod([.6, 0, 0], [.6, .5, 0], .05, w), rod([.5, .5, 0], [.5, 1.6, 0], .05, w)); S.ww = grp(mesh(new THREE.TorusGeometry(.75, .04, 8, 40), w)); for (let i = 0; i < 6; i++) { const sp = box(.03, 1.5, .03, w); sp.rotation.z = i * PI / 6; S.ww.add(sp); } at(S.ww, .5, 1.6, 0); sw.add(S.ww); const sp1 = grp(cyl(.015, .015, .5, M.silver(), 0, 0, 0, 8)); sp1.rotation.z = PI / 2; at(sp1, -.6, .9, 0); sw.add(sp1, rod([-.6, .5, 0], [-.6, .85, 0], .04, w)); S.c1 = MK.cop(yarn); S.c1.rotation.z = PI / 2; at(S.c1, -.65, .9, 0); sw.add(S.c1); at(sw, -3.2, 0, 0, .3); s.add(sw);
    const sp = KT.who({ robe: 1, cloth: '#7a4a5a', cloth2: '#e8d9b8', hat: 'coif', arms: [[.3, -.2], [.3, .1]] }); at(sp, -3.2, 0, 1.3, -PI / 2 + .3, 1.05); s.add(sp);
    /* สปินนิงเจนนี */
    const jf = grp(box(2.6, .1, .1, w, 0, .9, .45), box(2.6, .1, .1, w, 0, .9, -.45), box(.1, .1, 1, w, -1.25, .9, 0), box(.1, .1, 1, w, 1.25, .9, 0)); for (const [x, z] of [[-1.25, .45], [-1.25, -.45], [1.25, .45], [1.25, -.45]]) jf.add(rod([x, 0, z], [x, .9, z], .05, w)); jf.add(box(.12, .05, .95, w, -1.1, .55, 0));
    S.jc = []; for (let i = 0; i < 8; i++) { const z = -.38 + i * .108, c = MK.cop(yarn); at(c, -1.1, .58, z); jf.add(c, at(cyl(.008, .008, .4, M.silver(), 0, 0, 0, 6), -1.1, .75, z)); S.jc.push(c); }
    S.car = grp(box(.12, .14, 1, w, 0, 0, 0)); at(S.car, .4, 1.15, 0); jf.add(S.car); S.th = mesh(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#f4eedd' })); const tl = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#efe6cc' })); jf.add(tl); S.tl = tl;
    S.jw = grp(mesh(new THREE.TorusGeometry(.6, .035, 8, 36), w)); for (let i = 0; i < 4; i++) { const r = box(.03, 1.2, .03, w); r.rotation.z = i * PI / 4; S.jw.add(r); } S.jw.rotation.y = PI / 2; at(S.jw, 1.3, 1.1, .6); jf.add(S.jw); at(jf, 2.4, 0, 0, -.2); s.add(jf);
    const op = KT.who({ robe: 1, cloth: '#3f5f8a', cloth2: '#e8d9b8', hat: 'coif', arms: [[.3, .1], [.3, -.1]] }); at(op, 3.9, 0, 1.2, PI + 1.2, 1.05); s.add(op);
    const C = (t, b) => () => X.card({ title: t, body: b });
    S.label('ล้อปั่นด้าย 1 แกน', v3(-3.2, 2.6, 0), { cls: 'poi', fn: C('ล้อปั่นด้ายในบ้าน', '<p>ก่อนมีโรงงาน ครอบครัวชาวชนบทปั่นด้ายและทอผ้าในบ้าน พ่อค้านำฝ้ายหรือขนแกะมาส่งแล้วรับผ้ากลับไปขาย เรียกว่า<b>ระบบการผลิตในบ้าน</b> (domestic system)</p><p>คนหนึ่งปั่นได้ทีละเส้น ช่างทอต้องรอด้ายจากคนปั่นหลายคน</p>') });
    S.label('สปินนิงเจนนี 8 แกน', v3(2.4, 2.3, 0), { cls: 'poi', fn: C('สปินนิงเจนนี (Spinning Jenny)', '<p>เจมส์ ฮาร์กรีฟส์ (James Hargreaves) ช่างทอในแลงคาเชียร์ ประดิษฐ์ราว ค.ศ. 1764 คนหนึ่งคนหมุนวงล้อแล้วปั่นด้ายได้ 8 เส้นพร้อมกัน รุ่นหลังเพิ่มแกนปั่นได้อีกหลายสิบแกน</p><p>ด้ายจากเจนนียังไม่แข็งแรงนัก จึงตามมาด้วยเครื่องปั่นพลังน้ำของอาร์กไรต์ (ค.ศ. 1769) และเครื่องผสมของครอมป์ตัน (ค.ศ. 1779)</p>') });
    S.label('โรงงาน', v3(0, 3.4, -4), { cls: 'poi', fn: C('จากบ้านสู่โรงงาน', '<p>ค.ศ. 1771 ริชาร์ด อาร์กไรต์ (Richard Arkwright) ตั้งโรงปั่นด้ายที่ครอมฟอร์ดริมแม่น้ำ ใช้กังหันน้ำขับเครื่องจักรจำนวนมาก คนงานต้องมาทำงานตามเวลาที่โรงงานกำหนด</p><p>เมื่อเครื่องจักรไอน้ำหมุนล้อได้ โรงงานก็ย้ายไปตั้งในเมือง เช่น แมนเชสเตอร์ ที่ได้ชื่อว่าเมืองฝ้าย คนจากชนบทอพยพเข้าเมืองเพื่อหางาน</p>') });
    S.on = 0; S.k = 0; S.n1 = 0; S.n8 = 0;
    S.rd = () => { if (S.ro) S.ro.innerHTML = `ล้อปั่นด้าย <b>${Math.floor(S.n1)}</b> เส้น · สปินนิงเจนนี <b>${S.n8.toFixed(0)}</b> เส้น ${S.n1 ? `(มากกว่า ${Math.round(S.n8 / Math.max(1, S.n1))} เท่า)` : ''}`; };
    S.view = { target: [0, 1, .3], th: .1, ph: 1.12, r: 9.5, min: 4, max: 16, phMin: .4, phMax: 1.5 }; S.wide = 1.3;
    S.enter = () => { S.on = 0; S.k = 0; S.n1 = S.n8 = 0; S.grow(); };
    S.grow = () => { const g = .4 + Math.min(1, S.k / 8) * 1.1; S.c1.scale.set(g, 1, g); S.jc.forEach(c => c.scale.set(g, 1, g)); };
    S.dock = d => { d.btn('เริ่มปั่น', () => { S.on = 1; S.k = 0; S.n1 = S.n8 = 0; }, 'pri'); d.btn('เริ่มใหม่', () => S.enter()); d.newRow(); S.ro = d.read(); S.rd(); };
    S.update = (dt, t) => {
      const r = S.on ? 1 : 0; S.ww.rotation.z -= dt * 5 * r; S.jw.rotation.x -= dt * 5 * r; S.car.position.x = .4 + Math.sin(t * 1.6) * .5 * r;
      const p = []; for (let i = 0; i < 8; i++) { const z = -.38 + i * .108; p.push(-1.1, .78, z, S.car.position.x, 1.15, z); } S.tl.geometry.dispose(); S.tl.geometry = new THREE.BufferGeometry(); S.tl.geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      if (S.on) { S.k += dt; S.n1 += dt * 1.5; S.n8 = Math.floor(S.n1) * 8; S.grow(); S.rd(); if (S.k >= 8) { S.on = 0; X.card({ title: 'คนหนึ่งคน แต่ได้ด้ายมากกว่าเดิมหลายเท่า', cls: 'good', body: '<p>เจนนีปั่นได้ 8 เส้นพร้อมกัน ด้ายจึงถูกลง และมากพอให้ช่างทอใช้ ความต้องการเครื่องทอที่เร็วขึ้นก็ตามมา</p><p>เครื่องหนึ่งกระตุ้นให้เกิดอีกเครื่องหนึ่ง นี่คือเหตุที่การปฏิวัติอุตสาหกรรมเริ่มจาก<b>อุตสาหกรรมทอผ้าฝ้าย</b>ในอังกฤษ</p>' }); } }
    };
  }
});

/* ======================================================================
   3.3 รถไฟไอน้ำ
   ====================================================================== */
MK.loco = () => {
  const g = grp(), y = mat('#e2b13c', { roughness: .5 }), bk = mat('#22201e'), wh = mat('#f4efe6'), w = M.wood(), ir = M.iron();
  g.add(box(2.3, .12, .9, w, 0, .55, 0)); const bo = cyl(.36, .36, 1.7, y, -.1, 1.0, 0, 22); bo.rotation.z = PI / 2; g.add(bo, cyl(.4, .4, .55, mat('#c98f4a'), -1.05, .95, 0, 18));
  g.add(cyl(.09, .12, 1.45, wh, .65, 1.85, 0, 14), cyl(.15, .1, .14, wh, .65, 2.6, 0, 14));
  for (const z of [-.5, .5]) { const W = grp(mesh(new THREE.TorusGeometry(.62, .05, 8, 30), y)); for (let i = 0; i < 6; i++) { const s = box(.035, 1.2, .035, y); s.rotation.z = i * PI / 6; W.add(s); } W.position.set(.55, .65, z); W.name = 'drv'; g.add(W); const T = grp(mesh(new THREE.TorusGeometry(.32, .04, 8, 22), bk)); T.position.set(-.85, .35, z); T.name = 'drv'; g.add(T); const c = cyl(.08, .08, .8, ir, -.4, .95, z * 1.06, 12); c.rotation.z = -.75; g.add(c); }
  const td = grp(box(1.2, .12, .85, w, 0, .5, 0), cyl(.34, .34, 1, mat('#7a5a3a'), 0, .9, 0, 18)); td.children[1].rotation.z = PI / 2; for (const x of [-.35, .35]) for (const z of [-.45, .45]) { const W = mesh(new THREE.TorusGeometry(.3, .04, 8, 20), bk); W.position.set(x, .32, z); W.name = 'drv'; td.add(W); } td.position.x = -1.85; g.add(td);
  const cs = []; for (let k = 0; k < 2; k++) { const c = grp(box(1.6, .7, .9, mat(k ? '#e2b13c' : '#3f5f8a'), 0, 1.0, 0), box(1.7, .08, 1, mat('#2a2a2a'), 0, 1.4, 0)); for (let i = 0; i < 3; i++) c.add(box(.32, .3, .02, mat('#cfeaf5'), -.5 + i * .5, 1.05, .46)); for (const x of [-.5, .5]) for (const z of [-.45, .45]) { const W = mesh(new THREE.TorusGeometry(.3, .04, 8, 20), bk); W.position.set(x, .32, z); W.name = 'drv'; c.add(W); } c.position.x = -3.6 - k * 1.85; g.add(c); cs.push(c); }
  g.cars = [td, ...cs]; return g;
};
X.def('rail', {
  title: 'รถไฟไอน้ำ', help: 'เลื่อนความเร็วแล้วดูรถไฟวิ่งรอบราง ช่องข้อมูลบอกว่าถ้าวิ่งด้วยความเร็วนี้ ระหว่างลิเวอร์พูลกับแมนเชสเตอร์ใช้เวลาเท่าไร',
  build(S) {
    const s = M.day(S, { R: 16 }); s.add(M.sky('#6aaee0', '#d3e8f2', '#efe2c4')); const gr = mesh(new THREE.CircleGeometry(70, 48).rotateX(-PI / 2), mat('#9fbf6a')); gr.castShadow = false; s.add(gr);
    /* รางรูปวงรี: ทางตรง 2 ช่วง โค้ง 2 ช่วง */
    const Ls = 12, Rr = 6, per = 2 * Ls + 2 * PI * Rr; S.per = per; const pt = d => { d = ((d % per) + per) % per; if (d < Ls) return [Ls / 2 - d, Rr, PI]; d -= Ls; if (d < PI * Rr) { const a = d / Rr; return [-Ls / 2 - Math.sin(a) * Rr, Math.cos(a) * Rr, PI + a]; } d -= PI * Rr; if (d < Ls) return [-Ls / 2 + d, -Rr, 0]; d -= Ls; const a = d / Rr; return [Ls / 2 + Math.sin(a) * Rr, -Math.cos(a) * Rr, a]; }; S.ptf = pt;
    const ir = M.iron(), sl = new THREE.InstancedMesh(new THREE.BoxGeometry(.25, .08, 1.4), M.wood(), 220), q = new THREE.Object3D; for (let i = 0; i < 220; i++) { const [x, z, a] = pt(i / 220 * per); q.position.set(x, .04, z); q.rotation.y = -a + PI / 2 * 0; q.rotation.set(0, -a, 0); q.updateMatrix(); sl.setMatrixAt(i, q.matrix); } sl.receiveShadow = true; s.add(sl);
    for (const o of [-.5, .5]) { const p = []; for (let i = 0; i <= 200; i++) { const [x, z, a] = pt(i / 200 * per); p.push([x - Math.sin(a) * o, .12, z - Math.cos(a) * o]); } s.add(tube(p, .04, ir, 300, 6)); }
    /* สถานี */
    const stn = grp(box(5, .5, 2, mat('#cdb68c'), 0, .25, 0), box(5, 2.2, .3, mat('#fff', { map: M.tex.plaster() }), 0, 1.6, -.85), box(5.4, .15, 2.4, mat('#a8442c'), 0, 2.75, -.2)); for (const x of [-2.2, 0, 2.2]) stn.add(rod([x, .5, .8], [x, 2.7, .8], .06, ir)); at(stn, 0, 0, Rr + 2.4); s.add(stn);
    const ppl = [[-1.5, '#8e2430', 'bonnet'], [-.4, '#2d3b56', 'tophat'], [1.2, '#5b7a3e', ''], [2, '#3a3a3f', 'tophat']]; for (const [x, c, h] of ppl) { const p = KT.who({ robe: h === 'bonnet' ? 1 : 0, cloth: c, cloth2: '#3a3530', hat: h === 'tophat' ? 'doc' : h === 'bonnet' ? 'coif' : '', hatc: '#1d1b1c' }); at(p, x, .5, Rr + 2.2, PI / 2, 1); s.add(p); }
    for (const [x, z] of [[-14, -2], [14, 3], [-8, -12], [9, -11], [0, -14], [-16, 8]]) { const t = M.tree(1.5, '#4f7a36'); at(t, x, 0, z); s.add(t); }
    for (const [x, z, c] of [[-10, 12, '#e9cf9c'], [-6.5, 13, '#d9a77a'], [7, 12.5, '#f0dcb4']]) { const h = M.house(2.6, 2.4, 2.4, c); at(h, x, 0, z, PI); s.add(h); }
    S.tr = MK.loco(); s.add(S.tr); S.drv = []; S.tr.traverse(o => { if (o.name === 'drv') S.drv.push(o); }); S.puff = MK.puffs(s, 60);
    S.d = 0; S.kmh = 25; const C = (t, b) => () => X.card({ title: t, body: b });
    S.label('รถจักรร็อกเก็ต', S.tr.children[4], { cls: 'poi', dy: 1.6, fn: C('รถจักรร็อกเก็ต (Rocket)', '<p>จอร์จ สตีเฟนสัน (George Stephenson) และโรเบิร์ต ลูกชาย สร้างรถจักรร็อกเก็ต ชนะการแข่งขันที่เรนฮิลล์ ค.ศ. 1829 วิ่งได้เร็วราว 48 กิโลเมตรต่อชั่วโมง</p><p>หม้อน้ำมีท่อไฟหลายท่อวิ่งผ่าน น้ำจึงเดือดเร็ว และปล่อยไอน้ำที่ใช้แล้วออกทางปล่องให้ไฟในเตาลุกแรงขึ้น</p>') });
    S.label('สถานีรถไฟ', v3(0, 3.4, Rr + 2.4), { cls: 'poi', fn: C('ทางรถไฟลิเวอร์พูล–แมนเชสเตอร์', '<p>เปิดเดินรถ 15 กันยายน ค.ศ. 1830 เป็นเส้นทางแรกที่เชื่อมสองเมืองใหญ่ ใช้รถจักรไอน้ำล้วน มีตารางเวลา และรับทั้งคนกับสินค้า ระยะทางราว 56 กิโลเมตร</p><p>ฝ้ายจากท่าเรือลิเวอร์พูลส่งถึงโรงงานในแมนเชสเตอร์ได้เร็วและถูกกว่าทางคลองหรือเกวียน ไม่นานทางรถไฟก็ขยายไปทั่วอังกฤษ ยุโรป และโลก</p>') });
    S.label('แล้วสยามล่ะ', v3(-10, 4.2, 12), { cls: 'poi', fn: C('รถไฟในสยาม', '<p>ทางรถไฟสายแรกในสยามคือ<b>สายปากน้ำ</b> กรุงเทพฯ ถึงสมุทรปราการ เปิด ค.ศ. 1893 (พ.ศ. 2436) โดยบริษัทเอกชน</p><p>ค.ศ. 1897 (พ.ศ. 2440) รัชกาลที่ 5 เสด็จเปิดทางรถไฟหลวงสายกรุงเทพฯ ถึงอยุธยา เป็นส่วนหนึ่งของการปรับปรุงประเทศให้ทันสมัยในยุคที่ชาติตะวันตกแผ่อำนาจเข้ามา</p>') });
    S.view = { target: [0, 1, 1], th: .5, ph: 1.05, r: 26, min: 7, max: 42, phMin: .3, phMax: 1.5 }; S.panMax = 10; S.wide = 1.5;
    S.rd = () => { if (S.ro) S.ro.innerHTML = S.kmh ? `ความเร็ว <b>${S.kmh}</b> กม./ชม. · ลิเวอร์พูลถึงแมนเชสเตอร์ 56 กม. ใช้เวลาราว <b>${(56 / S.kmh).toFixed(1)}</b> ชั่วโมง` : 'รถไฟจอดอยู่ เลื่อนความเร็วเพื่อออกเดินทาง'; };
    S.dock = d => { d.range('ความเร็ว', 0, 50, 1, S.kmh, v => v + ' กม./ชม.', v => { S.kmh = v; S.rd(); }); d.seg('เทียบกับ', [['6', 'คนเดิน'], ['12', 'รถม้าโดยสาร'], ['48', 'ร็อกเก็ต']], '', v => { S.kmh = +v; d.root.querySelector('input').value = v; d.root.querySelector('output').textContent = v + ' กม./ชม.'; S.rd(); }); d.newRow(); S.ro = d.read(); S.rd(); };
    S.update = (dt, t) => {
      const sp = S.kmh / 9; S.d += dt * sp; const place = (o, off) => { const [x, z, a] = S.ptf(S.d + off); o.position.set(x, 0, z); o.rotation.y = -a + PI; };
      place(S.tr, 0); [-1.85, -3.6, -5.45].forEach((o, i) => { const c = S.tr.cars[i]; c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); s.attach && 0; }); S.tr.cars.forEach((c, i) => { if (c.parent === S.tr) s.attach(c); place(c, [-1.85, -3.6, -5.45][i]); });
      S.drv.forEach(w => w.rotation.z -= dt * sp * 1.6); if (sp && Math.random() < dt * (3 + sp * 2)) { const p = S.tr.localToWorld(v3(.65, 2.7, 0)); S.puff.emit(p, [0, 1.2, 0], .8); } S.puff.step(dt);
    };
  }
});

/* ======================================================================
   ห้องจัดแสดงหน้าแรกและหน้าแบบทดสอบ
   ====================================================================== */
X.def('hall', {
  title: 'ห้องจัดแสดงสมัยใหม่', help: 'แตะป้ายเพื่อเข้าบทเรียน ลากเพื่อหมุนดูรอบห้อง',
  build(S) {
    const s = M.museum(S, { R: 9 }); const ped = (x, z) => { const p = M.pedestal ? M.pedestal(.9, 1.1) : cyl(.9, 1, 1.1, mat('#e9dfcc'), 0, .55, 0); at(p, x, 0, z); s.add(p); };
    const cl = new THREE.Plane(new V3(0, -1, 0), 99); const dm = grp(cyl(1, 1, .8, mat('#fff', { map: marble() }), 0, .4, 0, 8), at(MK.dome(cl), 0, .8, 0), at(MK.lantern(), 0, 3.95, 0)); dm.children[0].rotation.y = PI / 8; dm.scale.setScalar(.3); at(dm, -3.2, 1.12, 0); s.add(dm); ped(-3.2, 0); S.dm = dm;
    const sc = MK.scope(); sc.scale.setScalar(.9); at(sc, 0, 1.12, -1.2, .5); s.add(sc); ped(0, -1.2); S.sc = sc;
    const lo = MK.loco(); lo.scale.setScalar(.5); lo.cars.slice(1).forEach(c => c.visible = false); at(lo, 3.4, 1.12, 0, -.6); s.add(lo); ped(3.4, 0); S.lo = lo;
    S.label('บทที่ 1 เรอเนสซองส์', v3(-3.2, 2.7, 0), { cls: 'poi', fn: () => X.open(1) }); S.label('บทที่ 2 ปฏิวัติวิทยาศาสตร์', v3(0, 3.6, -1.2), { cls: 'poi', fn: () => X.open(2) }); S.label('บทที่ 3 ปฏิวัติอุตสาหกรรม', v3(3.4, 2.9, 0), { cls: 'poi', fn: () => X.open(3) });
    S.view = { target: [0, 1.8, 0], th: 0, ph: 1.22, r: 10.5, min: 5, max: 16, phMin: .5, phMax: 1.5 }; S.wide = 1.5;
    S.update = dt => { S.dm.rotation.y += dt * .3; S.sc.rotation.y += dt * .25; S.lo.rotation.y += dt * .3; };
  }
});
