/* ภาพ 3 มิติแบบสมจริง: เติมผิวหญ้า ดิน ทราย หินจากภาพถ่ายจริง (ambientCG, CC0) ให้ทุกฉาก
   ผิวเพิ่มความละเอียดตามระยะกล้อง ซูมเข้าใกล้แค่ไหนก็ยังเห็นเม็ดดินเม็ดหิน สีหลักของฉากยังเป็นสีเดิม */
import { ka as T } from './chunks/chunk-BESSECSP.js';
const N = 512;
const blank = new T.DataArrayTexture(new Uint8Array([128, 128, 128, 128]), 1, 1, 1); blank.needsUpdate = true;
export const U = { tDet: { value: blank }, kDet: { value: 0 }, hDet: { value: 900 }, sDet: { value: 0 } };
(async () => {
  try {
    const im = new Image(); im.src = new URL('./art/detail.webp', import.meta.url).href; await im.decode();
    const c = document.createElement('canvas'); c.width = c.height = N * 4; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); const D = new Uint8Array(N * N * 4 * 4);
    for (let l = 0; l < 4; l++) for (let k = 0; k < 4; k++) { const a = x.getImageData((l % 2) * N * 2 + (k % 2) * N, (l >> 1) * N * 2 + (k >> 1) * N, N, N).data; for (let i = 0, o = l * N * N * 4 + k; i < N * N; i++) D[o + i * 4] = a[i * 4]; }
    c.width = c.height = 1; const t = new T.DataArrayTexture(D, N, N, 4); t.wrapS = t.wrapT = T.RepeatWrapping; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; U.tDet.value = t; U.kDet.value = 1;
  } catch (e) { console.warn('detail', e); }
})();
const VD = 'varying vec3 vDp, vDn; varying float vDz;\n';
const VM = '#include <project_vertex>\n{ mat3 q=mat3(modelMatrix); vec3 s=vec3(length(q[0]),length(q[1]),length(q[2])); vDp=transformed*s; vDn=objectNormal/max(s,vec3(1e-4)); vDz=-mvPosition.z*2./projectionMatrix[1][1]; }\n';
const FD = `varying vec3 vDp, vDn; varying float vDz; uniform mediump sampler2DArray tDet; uniform float kDet, hDet, sDet;
#ifndef USE_NORMALMAP_OBJECTSPACE
uniform mat3 normalMatrix;
#endif
vec4 dTex(vec3 p, vec3 dx, vec3 dy, vec3 w, float l, out vec3 g){
  vec4 a=textureGrad(tDet,vec3(p.zy,l),dx.zy,dy.zy), b=textureGrad(tDet,vec3(p.xz,l),dx.xz,dy.xz), c=textureGrad(tDet,vec3(p.xy,l),dx.xy,dy.xy);
  a=a*2.-1.; b=b*2.-1.; c=c*2.-1.; g=vec3(0.,a.w,a.z)*w.x+vec3(b.z,0.,b.w)*w.y+vec3(c.z,c.w,0.)*w.z; return a*w.x+b*w.y+c*w.z; }
`;
const FM = `#include <normal_fragment_maps>
if(kDet>0.){
  vec3 n0=normalize(vDn), w=pow(abs(n0),vec3(5.)); w/=w.x+w.y+w.z;
  vec3 b=sqrt(max(diffuseColor.rgb,0.)); float mx=max(b.r,max(b.g,b.b)), mn=min(b.r,min(b.g,b.b)), sa=(mx-mn)/(mx+.02);
  float gr=smoothstep(-.005,.03,b.g-b.r)*smoothstep(.04,.1,b.g-b.b), wt=smoothstep(.02,.1,b.b-b.r)*smoothstep(-.06,.02,b.b-b.g+.04), hot=smoothstep(.55,.8,sa)*step(b.b,b.r)*smoothstep(.45,.7,mx), sn=smoothstep(.8,.92,mn);
  float up=abs(n0.y), l=gr>.5?0.:(up>.72&&sa>.16?1.:(sa<.3?2.:(up>.72?1.:3.)));
  float f=log2(clamp(vDz/hDet*512.,.02,3.5)), i=floor(f); f-=i; float s=exp2(-i); vec3 dx=dFdx(vDp)*s, dy=dFdy(vDp)*s, g1,g2;
  vec4 d1=dTex(vDp*s,dx,dy,w,l,g1), d2=dTex(vDp*s*.5+.37,dx*.5,dy*.5,w,l,g2); f=smoothstep(.15,.85,f); vec4 d=mix(d1,d2,f); vec3 g=mix(g1,g2,f);
  float k=kDet*(1.-wt*.95)*(1.-hot*.72)*(1.-sn*.3);
  float a=clamp(d.x*1.15,-.75,1.); diffuseColor.rgb*=max(.12,1.+a*k); diffuseColor.rgb*=max(vec3(.2),1.+k*(l<.5?(d.y>0.?d.y*vec3(-.8,.5,-.8):-d.y*vec3(.75,-.35,.1)):d.y*vec3(-.4,.1,-.4)));
  vec3 v=normalMatrix*g; float q=length(v); if(q>1e-5) normal=normalize(normal+v/q*length(g)*k*(1.1+.5*step(1.5,l)));
  if(wt>.4&&roughnessFactor<.35&&n0.y>.6){ vec2 q=vDp.xz; vec4 e1=textureLod(tDet,vec3(q*.55+sDet*vec2(.02,.013),3.),3.6), e2=textureLod(tDet,vec3(q*1.3-sDet*vec2(.017,.031),3.),3.4); vec2 e=(e1.zw+e2.zw-1.)*1.5; normal=normalize(normal+normalMatrix*vec3(e.x,0.,e.y)*.3); diffuseColor.rgb*=1.+(e.x+e.y)*.3; roughnessFactor=max(roughnessFactor,.3); }
  roughnessFactor=mix(roughnessFactor,clamp(roughnessFactor-a*.15,.35,1.),k);
}
`;
function patch(s, m) {
  s.uniforms.tDet = U.tDet; s.uniforms.kDet = U.kDet; s.uniforms.hDet = U.hDet; s.uniforms.sDet = U.sDet;
  if (!s.vertexShader.includes('#include <project_vertex>') || !s.fragmentShader.includes('#include <normal_fragment_maps>')) return;
  s.vertexShader = VD + s.vertexShader.replace('#include <project_vertex>', VM); s.fragmentShader = FD + s.fragmentShader.replace('#include <normal_fragment_maps>', FM.replace('k=kDet*', 'k=' + (m.userData.det || 1).toFixed(2) + '*kDet*'));
}
/* ทุกวัสดุแบบมีแสงเงาได้ผิวละเอียดเอง ยกเว้นวัสดุที่ตั้ง userData.plain */
const own = new WeakMap(), wrap = new WeakMap(), none = () => { };
const isPlain = m => m.userData.plain || (!own.has(m) && !m.vertexColors && !m.map && Math.min(m.color.r, m.color.g, m.color.b) > .72);
Object.defineProperty(T.MeshStandardMaterial.prototype, 'onBeforeCompile', {
  configurable: true, set(f) { own.set(this, f); wrap.delete(this); },
  get() { let w = wrap.get(this); if (!w) { const m = this, f = own.get(this) || none; w = function (s, r) { f.call(m, s, r); if (!isPlain(m)) patch(s, m); }; w.toString = () => 'det' + (isPlain(m) ? 0 : m.userData.det || 1) + f.toString(); wrap.set(this, w); } return w; }
});
/* ตัวเร่ง: ถ้าเครื่องช้าลดความละเอียดทีละขั้น */
export class Clear {
  constructor(r) { this.r = r; this.cnt = 0; this.sum = 0; this.lv = 0; this.v = new T.Vector2(); r.setPixelRatio(Math.min(devicePixelRatio || 1, 2.5)); }
  pace() { const n = performance.now(), d = n - (this.tl || n); this.tl = n; if (d <= 0 || d > 400) return; this.sum += d; if (++this.cnt < 50) return; const a = this.sum / this.cnt; this.sum = this.cnt = 0; if (a > 36 && this.lv < 4) { this.lv++; this.r.setPixelRatio(Math.max(1, this.r.getPixelRatio() * .8)); } }
  /* ฉากถ้ำกับซุ้มหินคำนวณหนัก เริ่มที่ความละเอียดต่ำกว่าเล็กน้อย */
  start(k) { this.lv = this.cnt = this.sum = 0; this.r.setPixelRatio(Math.min(devicePixelRatio || 1, k)); }
  render(s, c) { this.pace(); U.sDet.value = performance.now() / 1000 % 5000; U.hDet.value = this.r.getDrawingBufferSize(this.v).y; this.r.render(s, c); }
  dispose() { }
}

/* ผนังถ้ำและหน้าผาซุ้มหิน (ฉากที่คำนวณรูปทรงในเชดเดอร์) */
export const MARCHD = `precision mediump sampler2DArray; uniform sampler2DArray tDet; uniform float kDet,hDet;
vec4 dL(vec3 p,vec3 w,float l,float m,out vec3 g){ vec4 a=textureLod(tDet,vec3(p.zy,l),m)*2.-1., b=textureLod(tDet,vec3(p.xz,l),m)*2.-1., c=textureLod(tDet,vec3(p.xy,l),m)*2.-1.; g=vec3(0.,a.w,a.z)*w.x+vec3(b.z,0.,b.w)*w.y+vec3(c.z,c.w,0.)*w.z; return a*w.x+b*w.y+c*w.z; }`;
export const MARCH = ` if(kDet>0.){ vec3 w=pow(abs(n),vec3(5.)); w/=w.x+w.y+w.z; float sa=(max(alb.r,max(alb.g,alb.b))-min(alb.r,min(alb.g,alb.b)))/(max(alb.r,max(alb.g,alb.b))+.02);
  float gr=step(alb.r*1.04,alb.g)*step(alb.b*1.25,alb.g), wt=step(alb.r*1.25,alb.b); float l=gr>.5?0.:2.;
  float f=log2(clamp(t*2./projectionMatrix[1][1]/hDet*512.,.02,3.5)), i=floor(f); f-=i; float s=exp2(-i); vec3 g1,g2; vec4 d1=dL(p*s,w,l,f,g1), d2=dL(p*s*.5+.37,w,l,max(0.,f-1.),g2); f=smoothstep(.15,.85,f);
  vec4 d=mix(d1,d2,f); vec3 g=mix(g1,g2,f); float k=1.-wt*.9; alb*=max(.15,1.+d.x*1.15*k); n=normalize(n+g*k*.9); }
`;
/* ต้นไม้: พุ่มใบและต้นสนที่มีกิ่งจริง แทนก้อนกลมกับกรวย */
const rnd = s => () => { s = s * 16807 % 2147483647; return s / 2147483647; };
function build(P, N) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); return g; }
const tri = (P, N, a, b, c, n) => { P.push(...a, ...b, ...c, ...a, ...c, ...b); for (let i = 0; i < 6; i++) N.push(...n); };
export function leafy(R, seed, D = 74) {
  const r = rnd(seed * 977 + 3), P = [], N = [], V = (x, y, z) => new T.Vector3(x, y, z), C = [[0, .1, 0, .78], [.5, -.12, .15, .55], [-.45, -.05, .3, .56], [.05, -.1, -.5, .56], [-.1, .52, .05, .5]];
  for (const [cx, cy, cz, cr] of C) for (let i = 0; i < D; i++) {
    const u = r() * 2 - 1, a = r() * 6.2832, q = Math.sqrt(1 - u * u), n = V(q * Math.cos(a), u, q * Math.sin(a)), c = n.clone().multiplyScalar(cr * (.82 + r() * .26)).add(V(cx, cy, cz)).multiplyScalar(R);
    const t = V(r() - .5, r() - .5, r() - .5).cross(n).normalize(), b = n.clone().cross(t).addScaledVector(n, (r() - .5) * 1.3).normalize(), s = R * (.17 + r() * .12), nn = n.clone().multiplyScalar(.8).add(V((r() - .5) * .9, .25 + (r() - .5) * .8, (r() - .5) * .9)).normalize().toArray();
    const p = (x, y) => c.clone().addScaledVector(t, x * s).addScaledVector(b, y * s).toArray(); tri(P, N, p(0, -1), p(.6, 0), p(0, 1.1), nn); tri(P, N, p(0, -1), p(0, 1.1), p(-.6, 0), nn);
  }
  return build(P, N);
}
export function fir(R, H, L = 9) {
  const r = rnd(41), P = [], N = [];
  for (let l = 0; l < L; l++) { const f = l / (L - 1), y = -H * .32 + f * H * .92, rad = R * (1.05 - f * .9), k = Math.round(13 - f * 6);
    for (let i = 0; i < k; i++) { const a = (i + (l % 2) * .5 + (r() - .5) * .4) / k * 6.2832, q = rad * (.82 + r() * .3), c = Math.cos(a), s = Math.sin(a), w = rad * .3 + .015, dy = H * .13, at = (d, o, h) => [c * d - s * o, y + h, s * d + c * o], n = new T.Vector3(c * .75, .55 + r() * .3, s * .75).normalize().toArray(), up = H * .1;
      tri(P, N, at(0, 0, up), at(q * .55, w, up - dy * .75), at(q, 0, up - dy * 1.25), n); tri(P, N, at(0, 0, up), at(q, 0, up - dy * 1.25), at(q * .55, -w, up - dy * .75), n); tri(P, N, at(q * .3, 0, up - dy * .2), at(q * .8, w * .75, up - dy * 1.5), at(q * .8, -w * .75, up - dy * 1.5), n); } }
  return build(P, N);
}
/* ก้อนหินเหลี่ยม */
export function stone(seed = 5) { const g = new T.IcosahedronGeometry(1, 1), p = g.attributes.position, m = new Map(), r = rnd(seed); for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map(v => v.toFixed(2)).join(); if (!m.has(k)) m.set(k, .74 + r() * .5); const s = m.get(k); p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * .8, p.getZ(i) * s); } g.computeVertexNormals(); return g; }
