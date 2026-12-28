/* คณิตศาสตร์บนทรงกลม เส้นทางมิชชันนารี และเส้นเวลา */
'use strict';
const D = {};
/* ---------- คณิตศาสตร์บนทรงกลม ---------- */
D.vec = (la, lo) => { const a = la * Math.PI / 180, b = (lo + 180) * Math.PI / 180; return [-Math.cos(b) * Math.cos(a), Math.sin(a), Math.sin(b) * Math.cos(a)]; };
D.latlon = v => { const l = Math.hypot(...v); let lo = Math.atan2(v[2], -v[0]) * 180 / Math.PI - 180; if (lo < -180) lo += 360; return [Math.asin(v[1] / l) * 180 / Math.PI, lo]; };
D.km = (a, b) => 6371 * Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
const nrm = v => { const l = Math.hypot(...v); return v.map(q => q / l); };
const slerp = (a, b, t) => { const w = Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))); if (w < 1e-5) return a; const s = Math.sin(w); return a.map((q, i) => (Math.sin((1 - t) * w) * q + Math.sin(t * w) * b[i]) / s); };
/* เส้นทางโค้งเรียบผ่านทุกจุด คืนจุดบนทรงกลมรัศมี 1 กับระยะสะสม (กม.) และตำแหน่งของแต่ละจุดแวะ */
D.path = W => {
  const P = W.map(w => D.vec(w[0], w[1])), out = [], at = [];
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i], b = P[i + 1], d = D.km(a, b), n = Math.max(3, Math.ceil(d / 110)); at.push(out.length);
    const tan = (p, q, r, dp, dq) => p && r ? q.map((_, k) => ((q[k] - p[k]) / dp + (r[k] - q[k]) / dq) / 2 * 0 + (r[k] - p[k]) / (dp + dq)) : null;
    const T0 = i ? tan(P[i - 1], a, b, D.km(P[i - 1], a), d) : null, T1 = i < P.length - 2 ? tan(a, b, P[i + 2], d, D.km(b, P[i + 2])) : null, L = b.map((q, k) => (q - a[k]) / d);
    for (let j = 0; j < n; j++) { const t = j / n, s = slerp(a, b, t); if (d > 4500) { out.push(nrm(s)); continue; } const m0 = (T0 || L).map(q => q * d * .8), m1 = (T1 || L).map(q => q * d * .8), t2 = t * t, t3 = t2 * t; out.push(nrm(a.map((q, k) => (2 * t3 - 3 * t2 + 1) * q + (t3 - 2 * t2 + t) * m0[k] + (-2 * t3 + 3 * t2) * b[k] + (t3 - t2) * m1[k]))); }
  }
  at.push(out.length); out.push(P.at(-1)); const km = [0]; for (let i = 1; i < out.length; i++) km.push(km[i - 1] + D.km(out[i - 1], out[i])); return { p: out, km, at, len: km.at(-1) };
};
D.day = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5;
D.MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
D.date = d => { const t = new Date(d * 864e5); return `${t.getUTCDate()} ${D.MON[t.getUTCMonth()]} ค.ศ. ${t.getUTCFullYear()}`; };
D.year = d => { const t = new Date(d * 864e5), y = t.getUTCFullYear(); return y + (t.getUTCMonth() + t.getUTCDate() / 31) / 12; };
D.num = n => Math.round(n).toLocaleString('en-US');

/* ---------- เส้นทางมิชชันนารีคาทอลิก (แนวเส้นทางโดยประมาณ) ---------- */
D.routes = {
  xavier: { n: 'ฟรันซิส เซเวียร์ (เยซูอิต)', c: '#ffd35c', w: [[38.6, -9.8], [33, -14.6], [28.8, -19.6], [14, -21.5], [2, -22], [-12, -29], [-28, -20], [-36, 5], [-36.5, 21], [-33, 31], [-26, 37], [-15, 41.4], [-6, 42], [4, 53], [13, 70], [15.4, 73.4], [8, 76.6], [5.4, 80.4], [5.8, 90], [6.3, 95], [4.2, 99.6], [2.1, 102], [1.15, 103.6], [1.3, 104.8], [4, 105.4], [12, 111], [18, 113.6], [22.5, 118.6], [27, 124], [31.2, 129.6]] },
  siam: { n: 'คณะดอมินิกันสู่อยุธยา', c: '#ff9d6b', w: [[2.1, 102], [1.15, 103.6], [1.4, 104.7], [4, 104.6], [7.6, 102.6], [10.5, 100.7], [13.3, 100.5]] },
  spain: { n: 'มิชชันนารีสเปนสู่อเมริกา', c: '#c9a6f0', w: [[36.5, -6.6], [28.8, -18.8], [18, -40], [14.35, -59.8], [14.3, -61.8], [16.6, -70], [19.4, -80], [21.9, -86], [21, -93], [19.3, -95.9]] },
  manila: { n: 'จากเม็กซิโกสู่ฟิลิปปินส์', c: '#c9a6f0', w: [[16.7, -99.9], [13, -115], [12, -150], [13, 170], [13.6, 145.4], [13.2, 130], [12.7, 124.8], [12.9, 123.6], [13.2, 121.6], [14.1, 120.4]] }
};
for (const k in D.routes) { D.routes[k].id = k; D.routes[k].path = D.path(D.routes[k].w); }

/* ---------- เส้นเวลา ---------- */
D.timeline = [
  { y: 1455, t: 'คัมภีร์ฉบับกูเทนแบร์ก', c: 4, s: 'press' }, { y: 1517, t: 'ลูเทอร์เขียนข้อเสนอ 95 ข้อ', c: 3, s: 'door' }, { y: 1521, t: 'สภาเวิร์มส์', c: 3, s: 'worms' }, { y: 1525, t: 'สงครามชาวนาเยอรมัน', c: 7, s: 'wars', a: '1525' }, { y: 1534, t: 'อังกฤษแยกจากโรม', c: 5, s: 'leaders' }, { y: 1536, t: 'คาลวินพิมพ์หนังสือเล่มสำคัญ', c: 5, s: 'leaders' }, { y: 1540, t: 'พระสันตะปาปารับรองคณะเยซูอิต', c: 6, s: 'mission' }, { y: 1545, t: 'เริ่มสังคายนาแห่งเทรนต์', c: 6, s: 'trent' }, { y: 1555, t: 'สันติภาพ เอาก์สบูร์ก', c: 7, s: 'prince' }, { y: 1567, t: 'มิชชันนารีดอมินิกันถึงอยุธยา', c: 6, s: 'mission', a: 'siam' }, { y: 1572, t: 'การสังหารหมู่ที่ปารีส', c: 7, s: 'wars', a: '1572' }, { y: 1598, t: 'กฤษฎีกา แห่งน็องต์', c: 7, s: 'wars', a: '1598' }, { y: 1618, t: 'เริ่มสงครามสามสิบปี', c: 7, s: 'wars', a: '1618' }, { y: 1648, t: 'สันติภาพ เวสต์ฟาเลีย', c: 7, s: 'wars', a: '1648' }
];
window.D = D;
