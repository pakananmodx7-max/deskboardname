/* ลูกโลก: พื้นผิวนูนตามความสูงจริง เส้นทาง เรือ และชั้นสีซ้อน */
'use strict';
const R = 10;
const G = X.G = { scene: new THREE.Scene(), R };
const ll = (la, lo, r = R) => { const v = D.vec(la, lo); return new V3(v[0] * r, v[1] * r, v[2] * r); };
G.ll = ll;
const imgTex = (src, srgb, cb) => { const t = new THREE.Texture, i = new Image; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, X.renderer.capabilities.getMaxAnisotropy()); i.onload = () => { t.image = i; t.needsUpdate = true; cb && cb(i); }; i.src = src; return t; };
G.init = () => new Promise(done => {
  const s = G.scene; s.background = new THREE.Color('#0b1a33');
  s.add(new THREE.AmbientLight('#fff', 1.75)); const sun = new THREE.DirectionalLight('#fff0d2', 2.1); G.sun = sun; s.add(sun, sun.target);
  let need = 2; const ok = () => { if (!--need) done(); };
  const ov = el('canvas'); ov.width = 2048; ov.height = 1024; G.ov = ov.getContext('2d'); const ot = G.ovTex = new THREE.CanvasTexture(ov); ot.colorSpace = THREE.SRGBColorSpace; ot.wrapS = THREE.RepeatWrapping; ot.anisotropy = 4;
  const m = G.mat = new THREE.MeshStandardMaterial({ map: imgTex(TEX.antique, 1, ok), roughness: .86, metalness: 0 });
  const e = imgTex(TEX.elev, 0, i => { const c = el('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0); G.el = g.getImageData(0, 0, i.width, i.height); ok(); });
  m.displacementMap = e; m.displacementScale = .3; G.ovA = { value: 0 };
  m.onBeforeCompile = q => { q.uniforms.ovMap = { value: ot }; q.uniforms.ovA = G.ovA; q.fragmentShader = q.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D ovMap;uniform float ovA;').replace('#include <map_fragment>', '#include <map_fragment>\nvec4 ovc=texture2D(ovMap,vMapUv);diffuseColor.rgb=mix(diffuseColor.rgb,ovc.rgb,ovc.a*ovA);'); };
  G.ball = new THREE.Mesh(new THREE.SphereGeometry(R, X.small ? 300 : 420, X.small ? 150 : 210), m); s.add(G.ball);
  const at = new THREE.Mesh(new THREE.SphereGeometry(R * 1.13, 64, 40), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending, vertexShader: 'varying vec3 n,v;void main(){vec4 p=modelViewMatrix*vec4(position,1.);n=normalize(normalMatrix*normal);v=normalize(p.xyz);gl_Position=projectionMatrix*p;}', fragmentShader: 'varying vec3 n,v;void main(){float k=pow(clamp(dot(n,v)*1.0,0.,1.),3.2);gl_FragColor=vec4(vec3(.42,.62,.85)*k*1.5,k);}' })); s.add(at);
  const st = new Float32Array(1500 * 3), r = rng(1); for (let i = 0; i < 1500; i++) { const v = new V3(r() - .5, r() - .5, r() - .5).normalize().multiplyScalar(190 + r() * 60); st.set([v.x, v.y, v.z], i * 3); } const sg = new THREE.BufferGeometry; sg.setAttribute('position', new THREE.BufferAttribute(st, 3)); s.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: '#d9c79c', size: 1.5, sizeAttenuation: false, transparent: true, opacity: .75 })));
});
/* ความสูงผิวลูกโลก ณ พิกัด */
G.alt = (la, lo) => { const e = G.el; if (!e) return 0; const x = Math.floor((lo + 540) % 360 / 360 * e.width) % e.width, y = clamp(Math.floor((90 - la) / 180 * e.height), 0, e.height - 1); return e.data[(y * e.width + x) * 4] / 255 * .3; };
G.surf = (la, lo, h = .02) => ll(la, lo, R + G.alt(la, lo) + h);
G.look = (la, lo, r, o = {}) => { const v = ll(la, lo, 1); rig.set({ target: [0, 0, 0], th: Math.atan2(v.x, v.z), ph: Math.acos(v.y), r, min: 11.2, max: 46, phMin: .12, phMax: PI - .12, ...o }, o.snap); };
/* พื้นผิวแบบแผนที่โบราณ/ภูมิประเทศจริง */
G.skin = async k => { if (k === 'natural' && !TEX.natural) await new Promise((a, b) => { const s = el('script'); s.src = 'tex/natural.js'; s.onload = a; s.onerror = b; document.head.append(s); }); G[k] = G[k] || (k === 'antique' ? G.mat.map : imgTex(TEX[k], 1)); if (k === 'natural') G.antique = G.antique || G.mat.map; G.mat.map = G[k]; G.kind = k; };
/* ชั้นสีซ้อนบนผิวโลก: วาดด้วยพิกัด */
G.paint = fn => { const g = G.ov, w = 2048, h = 1024; g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, w, h); if (fn) fn(g, lo => (lo + 180) / 360 * w, la => (90 - la) / 180 * h, w, h); G.ovTex.needsUpdate = true; G.ovA.value = fn ? 1 : 0; };

/* ---------- เส้นทาง ---------- */
class Curve3 extends THREE.Curve { constructor(p) { super(); this.p = p; } getPoint(t, o = new V3) { const n = this.p.length - 1, f = clamp(t, 0, 1) * n, i = Math.min(n - 1, Math.floor(f)); return o.copy(this.p[i]).lerp(this.p[i + 1], f - i); } }
G.lw = { value: 1 };
G.line = (path, o = {}) => {
  const pts = path.p.map(v => { const [la, lo] = D.latlon(v); return new V3(...v).multiplyScalar(R + (o.land ? G.alt(la, lo) + .05 : .05) + (o.h || 0)); });
  // กระจายจุดให้ระยะเท่ากัน เพื่อให้เส้นประและความคืบหน้าสม่ำเสมอ
  const n = Math.min(900, Math.max(24, Math.round(path.len / 45))), q = []; let j = 0; for (let i = 0; i <= n; i++) { const k = path.len * i / n; while (j < path.km.length - 2 && path.km[j + 1] < k) j++; q.push(pts[j].clone().lerp(pts[j + 1], clamp((k - path.km[j]) / (path.km[j + 1] - path.km[j] || 1), 0, 1))); }
  const g = new THREE.TubeGeometry(new Curve3(q), n, o.r || .035, 6), u = { c: { value: new THREE.Color(o.c || '#ffd35c') }, prog: { value: o.prog ?? 1 }, dash: { value: o.dash ? path.len / 260 : 0 }, op: { value: o.op ?? 1 }, t: { value: 0 }, flow: { value: o.flow || 0 }, rest: { value: o.rest ?? 0 }, len: { value: path.len / 420 }, lw: G.lw, rad: { value: o.r || .035 } };
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, uniforms: u, vertexShader: 'uniform float lw,rad;varying vec2 u;varying vec3 n,v;void main(){u=uv;vec4 p=modelViewMatrix*vec4(position-normal*rad*(1.-lw),1.);n=normalMatrix*normal;v=-p.xyz;gl_Position=projectionMatrix*p;}', fragmentShader: `uniform vec3 c;uniform float prog,dash,op,t,flow,rest,len;varying vec2 u;varying vec3 n,v;void main(){float a=op;if(dash>0.&&fract(u.x*dash-t*.6)>.58)discard;if(u.x>prog){if(rest<=0.)discard;a*=rest;if(fract(u.x*len*3.)>.5)discard;}float l=.72+.38*max(dot(normalize(n),normalize(v)),0.);vec3 k=c*l;if(flow>0.){float f=fract(u.x*len-t*flow);k+=vec3(1.)*smoothstep(.8,1.,f)*.55;}gl_FragColor=vec4(k,a);
  #include <colorspace_fragment>
  }` })); m.u = u; m.path = path; return m;
};
/* ตำแหน่ง ณ ระยะ km บนเส้นทาง พร้อมทิศหัวเรือ */
G.at = (path, km, o = {}) => { const k = clamp(km, 0, path.len); let a = 0, b = path.km.length - 1; while (b - a > 1) { const m = (a + b) >> 1; path.km[m] <= k ? a = m : b = m; } const f = (k - path.km[a]) / (path.km[b] - path.km[a] || 1), A = path.p[a], B = path.p[b]; o.p = (o.p || new V3).set(lerp(A[0], B[0], f), lerp(A[1], B[1], f), lerp(A[2], B[2], f)).normalize(); const i0 = Math.max(0, a - 1), i1 = Math.min(path.p.length - 1, b + 1); o.d = (o.d || new V3).set(path.p[i1][0] - path.p[i0][0], path.p[i1][1] - path.p[i0][1], path.p[i1][2] - path.p[i0][2]); o.d.addScaledVector(o.p, -o.d.dot(o.p)).normalize(); return o; };
const mx = new THREE.Matrix4, zz = new V3, qq = new THREE.Quaternion;
G.pose = (obj, path, km, h = 0, land = 0, dt = 0) => { const o = G.at(path, km, obj.userData.at = obj.userData.at || {}); zz.crossVectors(o.d, o.p); mx.makeBasis(o.d, o.p, zz); qq.setFromRotationMatrix(mx); if (dt) obj.quaternion.slerp(qq, 1 - Math.exp(-dt * 6)); else obj.quaternion.copy(qq); let a = 0; if (land) { const [la, lo] = D.latlon(o.p.toArray()); a = G.alt(la, lo); } obj.position.copy(o.p).multiplyScalar(R + a + h); return o; };
/* หมุดเมือง */
G.pin = (la, lo, c = '#9c2f22', s = 1) => { const g = grp(), p = G.surf(la, lo, 0); g.add(mesh(new THREE.ConeGeometry(.045, .26, 10).rotateX(PI).translate(0, .13, 0), M.brass()), mesh(new THREE.SphereGeometry(.085, 16, 12).translate(0, .3, 0), mat(c, { roughness: .35 }))); g.position.copy(p); g.quaternion.setFromUnitVectors(new V3(0, 1, 0), p.clone().normalize()); g.scale.setScalar(s); return g; };
G.ring = (la, lo, c = '#ffd35c', r = .3) => { const m = new THREE.Mesh(new THREE.RingGeometry(r * .8, r, 40), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, transparent: true, opacity: .9 })), p = G.surf(la, lo, .06); m.position.copy(p); m.lookAt(p.clone().multiplyScalar(2)); return m; };
/* แปลงจุดที่แตะบนลูกโลกเป็นพิกัด */
G.touch = r => { const s = new THREE.Sphere(new V3, R), p = r.intersectSphere(s, new V3); return p ? D.latlon(p.toArray()) : null; };
/* กล้องตามเรือ */
G.chase = (obj, base = 2.2) => { rig.yaw = .5; rig.pitch = .62; rig.dist = 1; const up = new V3(0, 1, 0), pos = new V3, tg = new V3; let init = false; rig.follow = (c, dt, a) => { const n = obj.position.clone().normalize(), d = obj.userData.at.d.clone(), s = new V3().crossVectors(d, n), di = base * rig.dist * (X.w / X.h < 1 ? 1.25 : 1); const b = d.multiplyScalar(-Math.cos(rig.yaw)).addScaledVector(s, Math.sin(rig.yaw)); const w = obj.position.clone().addScaledVector(b, di * Math.cos(rig.pitch)).addScaledVector(n, di * Math.sin(rig.pitch) + .05), t = obj.position.clone().addScaledVector(n, .12); const k = init ? 1 - Math.exp(-dt * 3.5) : 1; if (!init) { pos.copy(w); tg.copy(t); up.copy(n); init = true; } pos.lerp(w, k); if (pos.length() < R + .28) pos.setLength(R + .28); tg.lerp(t, k); up.lerp(n, k).normalize(); c.up.copy(up); c.position.copy(pos); c.lookAt(tg); }; };
G.endChase = () => { if (!rig.follow) return; const p = X.cam.position.clone().normalize(); rig.follow = null; rig.set({ target: [0, 0, 0], th: Math.atan2(p.x, p.z), ph: Math.acos(p.y), r: 22 }, true); };
/* ลมประจำและกระแสน้ำผิวหน้า (แบบย่อ): คืนทิศที่ลมพัดไป [ตะวันออก, เหนือ] และความแรง 0–1 */
G.wind = (la, lo, month = 7) => { const s = la >= 0 ? 1 : -1, a = Math.abs(la); if (lo > 40 && lo < 100 && la > -8 && la < 25) return month >= 5 && month <= 9 ? [.8, .6, .85] : [-.7, -.7, .7]; if (lo > -24 && lo < -5 && la > 14 && la < 44) return [-.3, -.92, .72]; if (a < 5) return [-.6, .1 * s, .22]; if (a < 28) return [-.86, -.5 * s, .75]; if (a < 34) return [.2, .1 * s, .25]; if (a < 62) return [.95, .3 * s, a > 38 && s < 0 ? 1 : .85]; return [-.8, -.3 * s, .5]; };
/* ฉากบนลูกโลก: ใช้ลูกโลกเดียวร่วมกัน */
G.stage = S => { S.globe = true; S.scene = G.scene; S.group = new THREE.Group; const en = S.enter, ex = S.exit; S.show = () => { G.scene.add(S.group); G.paint(null); }; S.hide = () => { G.scene.remove(S.group); rig.follow = null; }; S.fov = 46; S.view = { target: [0, 0, 0], min: 11.2, max: 46, phMin: .12, phMax: PI - .12 }; };
G.light = () => { const p = X.cam.position; G.lw.value = clamp((p.length() - 9.6) / 12, .22, 1); G.sun.position.copy(p).addScaledVector(new V3(0, 1, 0), p.length() * .55).addScaledVector(new V3(p.z, 0, -p.x).normalize(), -p.length() * .6); };
