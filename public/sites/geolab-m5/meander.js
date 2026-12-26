/* ฉากซูมใกล้: แม่น้ำ 3 ช่วงวัย
   วัยอ่อนบนภูเขา (y) วัยหนุ่มที่เริ่มคดโค้ง (m) และวัยชราปากแม่น้ำ (o)
   ช่วงคดโค้งเริ่มจากจุดอ่อนเล็ก ๆ บนตลิ่ง (หนูขุดรู แมลงขุดรู หรือต้นไม้ล้ม) จนแม่น้ำคดเคี้ยวทั้งสาย
   แม่น้ำไหลไปทาง +x ฝั่งไกลจอคือ -z  ปรับข้อความและมุมกล้องได้ที่ STEPS */
import { ka as T, la as Orbit } from './chunks/chunk-BESSECSP.js';
import { Clear, leafy, fir, stone } from './real.js';
import { Kit, TOY, toon } from './cute-kit.js';

const X0 = -2.2, K = Math.PI * 2 / 7.6, W = 1, WL = -.45, D = 1.15, XA = -7, XB = 7, ZB = 4.2, BOT = -2.3;
const ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const mix = (a, b, t) => a + (b - a) * t;
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = ss(0, 1, x - i), v = ss(0, 1, y - j); return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v); };

const CAUSE = {
  rat: { b: 'หนูขุดรู', t: 'หนูขุดรูริมตลิ่ง', x: 'หนูขุดรูอยู่ริมน้ำ ดินรอบรูจึงกลวงและอ่อนลง จุดเล็ก ๆ แบบนี้พอให้แม่น้ำเริ่มโค้งได้', l: 'รูหนู ดินกลวง' },
  bug: { b: 'แมลงขุดรู', t: 'แมลงขุดรูในดินเหนียว', x: 'ตัวอ่อนแมลงชีปะขาวบางชนิดขุดรูอยู่ในดินเหนียวริมตลิ่ง รูเล็กแต่มีจำนวนมาก ตลิ่งจึงเปราะขึ้น', l: 'รูแมลงจำนวนมาก' },
  tree: { b: 'ต้นไม้ล้ม', t: 'ต้นไม้ล้มขวางน้ำ', x: 'ต้นไม้ล้มลงน้ำที่ฝั่งหนึ่ง น้ำต้องเบี่ยงหนี จึงพุ่งไปชนตลิ่งอีกฝั่งแรงกว่าเดิม', l: 'น้ำเบี่ยงไปชนตลิ่ง', x2: 'น้ำที่เบี่ยงมาชนแรงขึ้น เซาะดินจนหลุดเป็นก้อน ตลิ่งตรงนี้เว้าเข้าไปนิดเดียว แต่พอให้น้ำเปลี่ยนทาง' }
};
/* ค่าตั้งต้นของแม่น้ำ แต่ละขั้นเปลี่ยนเฉพาะที่ระบุใน v
   A ความกว้างของโค้ง, ext โค้งลามถึงไหน, up ลามขึ้นต้นน้ำ, n รอยเว้า, h รู, cut ระนาบผ่า, sl ความลาดชัน, v ความชันของไหล่เขา, w ครึ่งความกว้างลำน้ำ, D ความลึก, l ระดับน้ำ, wg คดเล็กน้อย
   fall ความสูงน้ำตก, xf ตำแหน่งน้ำตก, ph หลุมกุมภลักษณ์, lv คันดิน, co น้ำลัดโค้ง, pl ตะกอนอุดปลายโค้ง, se ทะเล, dl ดินดอน · cam: จุดมอง ทิศกล้อง ครึ่งความกว้างที่ต้องเห็น */
const Z = { A: 0, ext: -.7, up: 0, n: 0, h: 0, cut: 7, sl: 0, v: 0, w: 1, D: 1.15, l: -.45, wg: 0, fall: 0, xf: 1.6, ph: 0, lv: 0, co: 0, pl: 0, se: 0, dl: 0 };
const PH = [[-.45, .1, .4], [.45, -.42, .33], [.5, .42, .27], [-1.35, -.35, .3], [1.35, .05, .33]], TH = [-.78, -.27, .24, .76], XS = 1.3;
const YT = { sl: .3, w: .5, D: .5, l: -.2 }, OL = { A: 1.75, ext: 9.5, up: 1 };
const CH = [['y', 'วัยอ่อน'], ['m', 'วัยหนุ่ม'], ['o', 'วัยชรา']];
const STEPS = [
  { id: 'y0', t: 'เกิดเป็นลำธารบนภูเขา', x: 'น้ำฝนกับน้ำใต้ดินไหลมารวมกันเป็นลำธารเล็ก ๆ บนที่สูง ทางชันมาก น้ำจึงไหลเร็วและแรง', v: { ...YT, v: .34, wg: .3 }, cam: [[1.4, .5, 0], [1, .62, .34], 3.7], L: [['ลำธารเล็ก ทางชัน', 3.4, -1, -.1, 'b']] },
  { id: 'y1', t: 'หินกลิ้งครูดท้องน้ำ', x: 'น้ำแรงพากรวดและหินกลิ้งชนท้องน้ำไปตลอดทาง เหมือนเอากระดาษทรายถูพื้น ท้องน้ำจึงลึกลงเรื่อย ๆ', v: { ...YT, v: .6, wg: .22, w: .6, D: .62 }, cam: [[2, -.95, 0], [1, .85, .45], 1.15], L: [['หินครูดท้องน้ำ', 2.1, -.55, -.35, 'r'], ['กัดลึกลงแนวดิ่ง', 1.2, -.05, .7, 'r']] },
  { id: 'y2', t: 'หลุมกลมในหิน (กุมภลักษณ์)', x: 'น้ำวนพากรวดหมุนอยู่ที่เดิมซ้ำ ๆ เจาะพื้นหินเป็นหลุมกลมคล้ายหม้อ ตัวอย่างที่มีชื่อคือสามพันโบก อุบลราชธานี', v: { ...YT, sl: .12, v: .4, w: 1.25, D: .3, l: -.13, ph: 1 }, cam: [[.1, -.45, 0], [.62, 1.25, .3], 1.25], L: [['กรวดหมุนวน', -.45, -.12, .1, 'r'], ['หลุมกลม', 1.35, -.4, .05, '']] },
  { id: 'y3', t: 'หุบเขารูปตัววี', x: 'ท้องน้ำลึกลงเร็วกว่าที่ตลิ่งจะกว้างออก ดินหินสองข้างจึงพังไหลลงมา เหลือหุบเขาแคบ ข้างชัน หน้าตัดเหมือนตัว V', v: { ...YT, v: 1.12, wg: .32, w: .55 }, cam: [[5, -.5, 0], [1, .36, .06], 4.5], L: [['ไหล่เขาพังลงมา', 5.6, 1.5, -2.4, ''], ['หน้าตัดรูปตัว V', 7, -2.4, 0, 'r']] },
  { id: 'y4', t: 'น้ำตก', x: 'ตรงที่หินแข็งวางทับหินอ่อน น้ำกัดหินอ่อนด้านล่างได้เร็วกว่า พื้นจึงต่างระดับกัน กลายเป็นน้ำตก', v: { ...YT, sl: .16, v: .42, w: .8, D: .4, fall: 1.7, xf: 1.9 }, cam: [[2.2, -1.25, 0], [1, .34, .3], 2.1], L: [['หินแข็ง', 2.05, -.42, -.95, ''], ['หินอ่อน สึกเร็ว', 2, -1.5, 1, 'r'], ['แอ่งใต้น้ำตก', 2.9, -2.35, 0, 'b']] },
  { id: 'y5', t: 'น้ำตกถอยร่น เหลือโตรกเขา', x: 'หินอ่อนใต้น้ำตกสึกเป็นโพรง หินแข็งข้างบนไม่มีฐานรองรับจึงหักลงมา น้ำตกเลยถอยขึ้นไปทางต้นน้ำทีละนิด', v: { ...YT, sl: .16, v: .42, w: .8, D: .4, fall: 1.7, xf: -1.9 }, cam: [[.6, -1, 0], [1, .5, .22], 3.3], L: [['น้ำตกถอยมาถึงตรงนี้', -1.8, .3, 0, 'r'], ['โตรกเขา', 3.2, -1.5, 0, '']] },
  { id: 'm0', t: 'ลงจากเขา น้ำเริ่มกัดด้านข้าง', x: 'พ้นภูเขาแล้วทางลาดน้อยลง น้ำจึงกัดลึกน้อยลง หันมากัดด้านข้างแทน ตลิ่งไม่ได้แข็งเท่ากันทุกจุด แค่มีจุดอ่อนก็เริ่มโค้งได้', v: { A: 0, ext: -.7, up: 0, n: 0, h: 0, cut: 7 }, cam: [[-.6, -.4, 0], [.12, .95, 1], 5.4], L: [['ฝั่งไกล', 1.4, .35, -1.6, ''], ['ฝั่งใกล้', 1.4, .35, 1.7, '']] },
  { id: 'm1', c: 1, v: { A: 0, ext: -.7, up: 0, n: 0, h: 1, cut: 7 }, cam: [[X0, -.18, -1.05], [.2, .5, 1], 1.0], L: [['@', X0 + .5, .3, -1.25, 'r']] },
  { id: 'm2', t: 'ตลิ่งพัง เกิดรอยเว้า', x: 'ดินที่อ่อนถูกน้ำเซาะจนหลุดเป็นก้อน ตลิ่งตรงนี้เว้าเข้าไปนิดเดียว แต่พอให้น้ำเปลี่ยนทาง', v: { A: 0, ext: -.7, up: 0, n: 1, h: 1, cut: 7 }, cam: [[X0, -.3, -1.05], [.3, .55, 1], 1.6], L: [['รอยเว้าแรก', X0, .3, -1.62, 'r']] },
  { id: 'm3', t: 'น้ำพุ่งเข้าหารอยเว้า', x: 'ขีดสีแดงคือน้ำที่ไหลเร็ว จะไปรวมที่ฝั่งนอกของโค้ง ขีดสีฟ้าฝั่งในไหลช้ากว่า', v: { A: .5, ext: 0, up: 0, n: .5, h: 0, cut: 7 }, cam: [[X0 + .3, -.4, -.4], [.1, 1.25, 1], 2.6], L: [['ฝั่งนอก น้ำเร็ว', X0, .3, -1.9, 'r'], ['ฝั่งใน น้ำช้า', X0 + .1, .1, 1.05, 'b']] },
  { id: 'm4', t: 'ซูมดูรอยกัดเซาะ', x: 'น้ำเร็วครูดโคนตลิ่งจนเป็นรอยและเป็นโพรง ดินข้างบนไม่มีอะไรรองรับ จึงพังตามลงมาเรื่อย ๆ', v: { A: .9, ext: .4, up: 0, n: 0, h: 0, cut: 7 }, cam: [[X0, -.3, -1.9], [.2, .34, 1], .95], L: [['รอยน้ำครูด', X0 - .62, -.14, -1.88, 'r'], ['รากไม้โผล่', X0 + .02, .04, -1.95, ''], ['โพรงใต้ตลิ่ง', X0 + .56, -.42, -1.84, 'r']] },
  { id: 'm5', t: 'ผ่าดูใต้น้ำ', x: 'ฝั่งนอกลึกและชัน ฝั่งในตื้นและลาด น้ำใต้ผิวหมุนเป็นเกลียว ตักดินจากฝั่งนอกแล้วพาตะกอนมาทางฝั่งใน', v: { A: 1.05, ext: .8, up: 0, n: 0, h: 0, cut: X0 }, cam: [[X0, -.75, -.75], [1, .3, .06], 1.75], L: [['ฝั่งนอก ลึก ชัน', X0, .28, -2.2, 'r'], ['ฝั่งใน ตื้น ลาด', X0, .22, .75, 'b'], ['น้ำหมุนเป็นเกลียว', X0, -1.72, -1, 'n']] },
  { id: 'm6', t: 'ฝั่งในทรายมากอง', x: 'น้ำช้าพาทรายต่อไม่ไหว ทรายจึงตกทับถมเป็นหาด ฝั่งหนึ่งถูกกัด อีกฝั่งถูกเติม แม่น้ำเลยขยับไปด้านข้าง', v: { A: 1.15, ext: 1.2, up: 0, n: 0, h: 0, cut: 7 }, cam: [[X0, -.3, .1], [-.32, .8, 1], 1.9], L: [['หาดทรายโค้งใน', X0 + .1, .08, .72, 'b'], ['ฝั่งนอกถูกกัด', X0, .3, -2.3, 'r']] },
  { id: 'm7', t: 'น้ำพุ่งไปชนฝั่งตรงข้าม', x: 'พอพ้นโค้งแรก น้ำพุ่งเฉียงไปชนอีกฝั่ง จึงเกิดโค้งที่สองกลับด้านกัน แล้วส่งต่อไปเป็นโค้งที่สาม', v: { A: 1.35, ext: 4.2, up: 0, n: 0, h: 0, cut: 7 }, cam: [[-.2, -.4, 0], [.05, 1.35, 1], 4], L: [['โค้งแรก', X0, .3, -2.5, 'r'], ['โค้งที่สอง', X0 + 3.8, .3, 2.45, 'r']] },
  { id: 'm8', t: 'คดเคี้ยวทั้งสาย', x: 'จากจุดอ่อนเล็ก ๆ จุดเดียว กลายเป็นแม่น้ำโค้งตวัด นี่คือหน้าตาของแม่น้ำวัยหนุ่ม หุบเขากว้างขึ้นเรื่อย ๆ', v: { A: 1.75, ext: 9.5, up: 1, n: 0, h: 0, cut: 7 }, cam: [[0, -.4, 0], [0, 1.7, 1], 6.3], L: [['กัดเซาะ', X0, .3, -2.9, 'r'], ['ทับถม', X0, .1, -.2, 'b'], ['กัดเซาะ', X0 + 3.8, .3, 2.95, 'r'], ['ทับถม', X0 + 3.8, .1, .2, 'b']] },
  { id: 'o0', t: 'ปลายน้ำ ที่ราบกว้าง', x: 'ใกล้ทะเลพื้นที่เกือบราบ น้ำไหลช้าและพาตะกอนละเอียดมาก งานหลักของแม่น้ำวัยนี้คือการทับถม', v: { ...OL }, cam: [[.6, -.3, -.2], [.08, .85, 1], 5], L: [['ที่ราบน้ำท่วมถึง', 1.6, .75, -2.3, ''], ['น้ำไหลช้า', 3.6, -.3, .15, 'b']] },
  { id: 'o1', t: 'น้ำหลากล้นตลิ่ง', x: 'หน้าฝนน้ำล้นออกไปบนที่ราบ พอพ้นลำน้ำก็ช้าลงทันที ตะกอนก้อนหนักจึงตกชิดตลิ่งก่อน ส่วนโคลนละเอียดไปได้ไกลกว่า', v: { ...OL, l: .13, lv: .8 }, cam: [[.4, 0, -.4], [.1, .7, 1], 3.7], L: [['น้ำท่วมทุ่ง', .2, .2, -2.9, 'b'], ['ตะกอนตกชิดตลิ่ง', 1.6, .3, .5, 'r']] },
  { id: 'o2', t: 'น้ำลด เหลือคันดินธรรมชาติ', x: 'น้ำท่วมหลายครั้งเข้า ตะกอนพอกเป็นแนวเนินยาวขนานลำน้ำ คนไทยมักตั้งบ้านบนแนวนี้เพราะสูงกว่าทุ่งนา', v: { ...OL, lv: 1 }, cam: [[1.6, 0, .3], [-.25, .5, 1], 2.5], L: [['คันดินธรรมชาติ', 1.6, .34, .42, 'r']] },
  { id: 'o3', t: 'น้ำตัดลัดโค้ง', x: 'โค้งยิ่งใหญ่ น้ำยิ่งอ้อมไกล พอน้ำหลากแรง ๆ น้ำจะกัดทางลัดตรงไปเลย เพราะทางลัดชันและสั้นกว่า', v: { ...OL, lv: .5, co: 1 }, cam: [[X0, -.3, -.2], [.05, 1.2, 1], 3.7], L: [['ทางลัดใหม่', X0, -.2, 1.5, 'r'], ['โค้งเดิม', X0, .2, -2.8, '']] },
  { id: 'o4', t: 'ทะเลสาบรูปแอก', x: 'ตะกอนอุดปลายโค้งเดิมทั้งสองข้าง เหลือเป็นบึงโค้งคล้ายแอกวัว นานไปจะตื้นเขินและกลายเป็นที่ลุ่ม', v: { ...OL, lv: .4, co: 1, pl: 1 }, cam: [[X0, -.3, -.5], [.05, 1.15, 1], 3.2], L: [['ทะเลสาบรูปแอก', X0, .1, -2.6, 'b'], ['ตะกอนอุดปลาย', X0 + 1.75, .1, -.15, 'r']] },
  { id: 'o5', t: 'ถึงทะเล เกิดดินดอนสามเหลี่ยม', x: 'น้ำไหลออกทะเลแล้วช้าลงจนแทบหยุด ตะกอนที่พามาตั้งแต่ภูเขาตกกองเป็นแผ่นดินใหม่รูปพัด ลำน้ำแตกเป็นหลายสาย', v: { A: .9, ext: -.4, up: 1, lv: .3, se: 1, dl: 1 }, cam: [[2.9, -.4, 0], [.3, 1.15, 1], 3.7], L: [['ดินดอนสามเหลี่ยม', 3.1, .1, -.55, 'r'], ['ทะเล', 4.7, -.4, 2.5, 'b']], end: 1 }
];
const AT = id => STEPS.findIndex(s => s.id === id);

/* แนวกลางแม่น้ำ ระดับท้องน้ำ และความแรงของโค้งที่ตำแหน่ง x */
function chan(x, S, o) {
  const p = (x - X0) * K, E = ss(X0 - 3 - S.up * 6, X0 - .7 - S.up * 5, x) * ss(S.ext + 1.3, S.ext - .9, x), cs = Math.cos(p), b = cs * E * Math.min(1, S.A / .7);
  const c0 = -S.A * E * cs + S.wg * Math.sin(x * .95 + .8), d0 = S.A * E * K * Math.sin(p) + S.wg * .95 * Math.cos(x * .95 + .8), win = S.co > 0 ? ss(3.2, 1.9, Math.abs(x - X0)) : 0, ac = win * ss(.35, .65, S.co);
  o.old = c0; o.win = win; o.c2 = mix(c0, 1.5, win); o.c = mix(c0, 1.5, ac); o.dc = d0 * (1 - ac); o.ko = S.w * Math.sqrt(1 + d0 * d0 * .8); o.k = S.w * Math.sqrt(1 + o.dc * o.dc * .8); o.as = Math.abs(b) * (1 - ac); o.os = b > 0 ? -1 : 1;
  const q = (x - X0) / .46; o.n = S.n * .55 * Math.exp(-q * q) * (1 + .25 * (noise(x * 7, 3) - .5));
  o.up = -S.sl * x; o.b = o.up - S.fall * ss(S.xf - .08, S.xf + .08, x); o.wl = o.b + S.l; return o;
}
const prof = (u, a) => (1 - ss(mix(.7, .95, a), mix(1.06, 1.07, a), u)) * ss(mix(-1.06, -1.62, a), mix(-.7, -.05, a), u);
/* ความสูงพื้น: คืนค่า y และเก็บสัดส่วนตลิ่งไว้ใช้ลงสี */
function height(x, z, o, r, S) {
  let a = o.as, d = (z - (S.co > 0 ? o.old : o.c)) / (S.co > 0 ? o.ko : o.k); if (d < 0) d /= 1 + o.n; let u = d * o.os, f = prof(u, a);
  if (S.co > 0) { f *= 1 - S.pl * o.win * ss(-.55, -.05, z); const e = (z - o.c2) / (.82 * o.k), f2 = prof(e, 0) * S.co * ss(.02, .2, o.win); if (f2 > f) { f = f2; u = e; a = 0; } }
  const q = S.se > 0 ? S.se * ss(1.5, 2.5, x + .25 * Math.sin(z * 1.7)) : 0; f *= 1 - q;
  const dd = Math.max(0, Math.abs(z - o.c) - o.k), g = (noise(x * .9 + 9, z * .9) - .5) * .16 * (1 - f) * ss(1.1, 2, Math.abs(u));
  let dp = S.D * f * (1 + .42 * a * Math.max(0, u)), y = o.up + g;
  if (S.v > 0) y += S.v * Math.pow(dd, .95) * (1 + .5 * (noise(x * .7 + 3, z * .7) - .5));
  if (S.fall > .02) { const t = (x - S.xf - .5) / .4; dp += .4 * Math.min(1, S.fall) * Math.exp(-t * t) * f; y = Math.min(y, o.b + 3.6 * dd); }
  if (S.lv > 0) { const w = Math.abs(d); y += S.lv * .3 * ss(1.02, 1.3, w) * (1 - ss(1.4, 2.1, w)) * (1 - f); }
  y -= dp; r.hole = 0;
  if (S.ph > 0) for (const h of PH) { const t = Math.hypot(x - h[0], z - h[1]) / h[2]; if (t < 1) { const e = 1 - ss(.74, 1, t); y -= S.ph * .52 * e; r.hole = e; } }
  r.fan = r.ch = 0; r.sea = q;
  if (q > 0) { y = mix(y, -1.3, q); const X = x - XS, R = Math.hypot(X, z), th = Math.atan2(z, X), lim = S.dl * 4 * (.8 + .2 * Math.cos(th * 3.4) + .12 * (noise(th * 5 + 20, 1) - .5)); if (X > 0 && Math.abs(th) < 1.15) { const e = (1 - ss(lim - .55, lim, R)) * (1 - ss(.95, 1.15, Math.abs(th))); let m = 9; for (const t of TH) m = Math.min(m, Math.abs(R * Math.sin(th - t - .1 * Math.sin(R * 1.6 + t * 4)))); const c = (1 - ss(.1, .2, m)) * S.dl, top = S.l + .11 - c * .34; if (e > 0) { const v = mix(-1.3, top, e); if (v > y) { y = v; r.fan = e; r.ch = c; } } } }
  r.f = f; r.u = u; r.a = a; r.dd = dd; return y;
}

const rat = () => new Kit().a('s', '#7d6a5c', [0, .34, -.1], [.27, .28, .32]).a('s', '#b9a591', [0, .3, .06], [.2, .22, .2]).a('s', '#7d6a5c', [0, .66, .16], [.28, .26, .27]).a('s', '#b98a80', [-.23, .88, .08], [.14, .15, .05]).a('s', '#b98a80', [.23, .88, .08], [.14, .15, .05]).a('s', '#7d6a5c', [-.23, .88, .04], [.17, .18, .06]).a('s', '#7d6a5c', [.23, .88, .04], [.17, .18, .06]).face([0, .66, .16], .27, { blush: 0, mouth: 0, w: .46, y: .12, mouth: 0 }).a('s', '#ff8f8a', [0, .62, .45], .05).a('b', '#ffffff', [0, .5, .42], [.07, .08, .02]).a('s', '#b98a80', [-.2, .36, .26], .07).a('s', '#b98a80', [.2, .36, .26], .07).a('s', '#b98a80', [-.13, .06, .1], [.08, .05, .13]).a('s', '#b98a80', [.13, .06, .1], [.08, .05, .13]).mesh();
const bug = () => { const k = new Kit(); for (let i = 0; i < 5; i++) k.a('s', i % 2 ? '#8a5a2c' : '#a8743a', [0, .2, -.12 - i * .16], [.17 - i * .02, .15 - i * .018, .12]); k.a('s', '#a8743a', [0, .26, .12], [.24, .22, .21]).face([0, .26, .12], .23, { blush: 0, mouth: 0, w: .5, y: .08 }); for (const q of [-1, 1]) { k.a('c', '#8a5a3c', [q * .1, .52, .14], [.014, .2, .014], [0, 0, -q * .4]).a('s', '#8a5a3c', [q * .14, .62, .14], .035); for (const z of [.02, -.14, -.3]) k.a('c', '#a87436', [q * .2, .1, z], [.02, .22, .02], [0, 0, q * .8]); } return k.mesh(); };
/* ต้นไม้ หิน และปลาแบบสมจริง */
const mat = (c, o = {}) => new T.MeshStandardMaterial({ color: c, roughness: 1, ...o });
const real = (parts) => { const g = new T.Group(); for (const [geo, m, x, y, z, k = 1, ry = 0] of parts) { const o = new T.Mesh(geo, m); o.position.set(x, y, z); o.scale.setScalar(k); o.rotation.y = ry; o.castShadow = o.receiveShadow = true; g.add(o); } return g; };
let sd = 3; const trunk = (a, b, h) => new T.CylinderGeometry(a, b, h, 9, 3);
const PROP = {
  tree: () => { const s = ++sd; return real([[trunk(.05, .085, .75), mat(0x5b4331), 0, .36, 0], [leafy(.46, s), mat(0x4c7a2b), 0, .98, 0, 1, s]]); },
  pine: () => real([[trunk(.03, .06, .5), mat(0x54402f), 0, .24, 0], [fir(.4, 1.4), mat(0x2f6138), 0, .74, 0, 1, ++sd]]),
  rock: () => { const s = ++sd; return real([[stone(s), mat(0x8b867e), 0, .1, 0, .3, s], [stone(s + 9), mat(0x7c776f), .38, .04, .12, .17, s]]); },
  bush: () => { const s = ++sd; return real([[leafy(.4, s), mat(0x5d8433), 0, .2, 0]]); }
};
const log = () => real([[trunk(.075, .12, 1.7), mat(0x5b4331), 0, .8, 0], [leafy(.62, 77), mat(0x4c7a2b), 0, 1.75, 0], [stone(4), mat(0x4a3727), 0, .02, 0, .2]]);
const fish = () => new Kit().a('s', '#8f9a94', [0, .3, 0], [.2, .24, .5]).a('s', '#cfd3c6', [0, .22, .04], [.16, .18, .42]).a('s', '#5f6b66', [0, .5, -.05], [.03, .12, .2]).a('k', '#5f6b66', [0, .3, -.62], [.05, .34, .2], [1.57, 0, 0]).a('s', '#1b1b1b', [.15, .36, .32], .035).a('s', '#1b1b1b', [-.15, .36, .32], .035).mesh();
const root = () => { const k = new Kit(); for (let i = 0; i < 7; i++) k.a('s', '#8a5a3c', [Math.sin(i * .9) * .03, -i * .045, .03 + Math.sin(i * .5) * .05], [.022 - i * .002, .034, .022 - i * .002]); return k.mesh(); };

let open = null;
export function openMeander(id = 'y0') { if (!open) open = new Meander(typeof id === 'number' ? id : Math.max(0, AT(id))); return open; }

class Meander {
  constructor(start) {
    const el = this.el = document.createElement('section'); el.className = 'mz'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'ฉากซูมใกล้ แม่น้ำ 3 ช่วงวัย');
    el.innerHTML = `<div class="mzv"><canvas aria-label="ภาพ 3 มิติของแม่น้ำ ลากเพื่อหมุน ใช้สองนิ้วเพื่อซูม"></canvas><div class="mzl"></div>
      <div class="mzt"><h2>ซูมดูแม่น้ำ 3 ช่วงวัย</h2><button type="button" data-a="x" aria-label="ปิดฉากซูม"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div></div>
      <div class="mzp"><div class="mzh" role="group" aria-label="เลือกช่วงวัย">${CH.map(c => `<button type="button" data-h="${c[0]}">${c[1]}</button>`).join('')}</div><div class="mzd">${STEPS.map((s, i) => `<button type="button" data-s="${i}" data-g="${s.id[0]}" aria-label="ขั้นที่ ${+s.id[1] + 1}"></button>`).join('')}</div>
      <div class="mzc" role="group" aria-label="เลือกจุดเริ่มต้น">${Object.entries(CAUSE).map(([k, c]) => `<button type="button" data-c="${k}">${c.b}</button>`).join('')}</div>
      <div class="mzx" aria-live="polite"><h3></h3><p></p></div>
      <div class="mzb"><button type="button" data-a="prev">ก่อนหน้า</button><button type="button" data-a="play" aria-label="เล่นต่อเนื่อง"></button><button type="button" data-a="next" class="pri">ถัดไป</button></div></div>`;
    document.body.appendChild(el); this.back = document.activeElement; window.__geoPause = true; document.documentElement.style.overflow = 'hidden';
    this.q = s => el.querySelector(s); this.cause = 'rat'; this.i = 0; this.still = matchMedia('(prefers-reduced-motion:reduce)').matches;
    el.onclick = e => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset; if (d.s) { this.play(false); this.go(+d.s); } if (d.h) { this.play(false); this.go(AT(d.h + '0')); } if (d.c) { this.cause = d.c; this.play(false); this.setCause(); this.go(AT('m1')); } if (d.a === 'x') this.close(); if (d.a === 'prev') { this.play(false); this.go(this.i - 1); } if (d.a === 'next') { this.play(false); if (STEPS[this.i].end) this.close(); else this.go(this.i + 1); } if (d.a === 'play') this.play(!this.on); };
    this.key = e => { if (e.key === 'Escape') this.close(); else if (e.key === 'ArrowRight') this.go(this.i + 1); else if (e.key === 'ArrowLeft') this.go(this.i - 1); else return; e.preventDefault(); e.stopPropagation(); }; addEventListener('keydown', this.key, true);
    this.hc = () => this.close(); addEventListener('hashchange', this.hc);
    try { this.build(); } catch (e) { console.warn('meander', e); this.q('.mzl').innerHTML = '<p class="mzn">อุปกรณ์นี้เปิดภาพ 3 มิติไม่ได้ อ่านคำอธิบายทีละขั้นด้านล่างได้</p>'; }
    this.go(start, true); this.play(false); this.q('[data-a=x]').focus({ preventScroll: true });
  }
  build() {
    const v = this.q('.mzv'), cv = this.q('canvas'), r = this.r = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); r.outputColorSpace = T.SRGBColorSpace; r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap; r.toneMapping = T.NeutralToneMapping; r.toneMappingExposure = 1.02;
    this.ink = new Clear(r);
    const s = this.sc = new T.Scene(), cam = this.cam = new T.PerspectiveCamera(36, 1, .05, 120); { const q = document.createElement('canvas'); q.width = 4; q.height = 256; const x = q.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#7fbce8'); g.addColorStop(.55, '#c3e2f5'); g.addColorStop(1, '#eef6fa'); x.fillStyle = g; x.fillRect(0, 0, 4, 256); const t = new T.CanvasTexture(q); t.colorSpace = T.SRGBColorSpace; s.background = t; } s.add(new T.HemisphereLight(0xeaf4ff, 0xb39a7a, 1.5));
    const sun = new T.DirectionalLight(0xfff3dc, 2.3); sun.position.set(5, 9, 7); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 30 }); sun.shadow.bias = -.0008; sun.shadow.normalBias = .03; s.add(sun);
    const c = this.ct = new Orbit(cam, cv); c.enableDamping = true; c.enablePan = false; c.minDistance = 1.6; c.maxDistance = 40; c.maxPolarAngle = 1.53; c.addEventListener('start', () => { this.fly = null; });
    /* พื้นดิน */
    const small = Math.min(innerWidth, innerHeight) < 600; this.nx = small ? 200 : 260; this.nz = small ? 130 : 170;
    const n = this.nx * this.nz, G = this.g = new T.BufferGeometry(), I = new Uint32Array((this.nx - 1) * (this.nz - 1) * 6); let k = 0;
    for (let j = 0; j < this.nz - 1; j++) for (let i = 0; i < this.nx - 1; i++) { const a = j * this.nx + i; I.set([a, a + this.nx, a + 1, a + 1, a + this.nx, a + this.nx + 1], k); k += 6; }
    G.setIndex(new T.BufferAttribute(I, 1)); for (const [a, w] of [['position', 3], ['color', 3], ['er', 1]]) G.setAttribute(a, new T.BufferAttribute(new Float32Array(n * w), w));
    const M = this.gm = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    /* รอยน้ำครูดบนตลิ่ง: ลายเส้นแนวนอนตามระดับน้ำ และเงามืดของโพรงตรงโคนตลิ่ง */
    M.onBeforeCompile = h => {
      h.vertexShader = h.vertexShader.replace('#include <common>', '#include <common>\nattribute float er; varying float vEr; varying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvEr=er; vP=position;');
      h.fragmentShader = h.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vEr; varying vec3 vP; float h1(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); } float n1(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }')
        .replace('#include <color_fragment>', `#include <color_fragment>
        float w=n1(vec2(vP.x*2.2,3.))*.07, ln=smoothstep(.62,.9,n1(vec2(vP.x*1.7,(vP.y+w)*26.)));
        float ck=smoothstep(.8,.95,n1(vec2(vP.x*9.,vP.y*1.6)))*smoothstep(-.32,-.12,vP.y);
        diffuseColor.rgb*=1.-vEr*(ln*.8+ck*.55);
        diffuseColor.rgb*=1.-vEr*.72*smoothstep(${(WL - .1).toFixed(2)},${(WL + .02).toFixed(2)},vP.y)*smoothstep(${(WL + .17).toFixed(2)},${(WL + .09).toFixed(2)},vP.y+w);`);
    };
    const m = this.gd = new T.Mesh(G, M); m.receiveShadow = true; m.frustumCulled = false; s.add(m);
    /* ผนังดินด้านหน้า ด้านปลายน้ำ และด้านต้นน้ำ */
    this.rows = 24; const wall = c => { const g = new T.BufferGeometry(), N = c * this.rows, ix = []; for (const a of ['position', 'color']) g.setAttribute(a, new T.BufferAttribute(new Float32Array(N * 3), 3)); for (let j = 0; j < this.rows - 1; j++) for (let i = 0; i < c - 1; i++) { const a = j * c + i; ix.push(a, a + c, a + 1, a + 1, a + c, a + c + 1); } g.setIndex(ix); const w = new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: T.DoubleSide })); w.frustumCulled = false; s.add(w); return w; };
    this.wF = wall(this.nx); this.wR = wall(this.nz); this.wL = wall(this.nz);
    /* น้ำ: ผิวน้ำเป็นแถบตามแม่น้ำ และหน้าตัดน้ำที่ระนาบผ่า */
    const strip = (c, op, col) => { const g = new T.BufferGeometry(), ix = []; g.setAttribute('position', new T.BufferAttribute(new Float32Array(c * 6), 3)); for (let i = 0; i < c - 1; i++) { const a = i * 2; ix.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); } g.setIndex(ix); const w = new T.Mesh(g, new T.MeshBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false, side: T.DoubleSide })); w.frustumCulled = false; w.renderOrder = 2; s.add(w); return w; };
    this.nw = 140; this.wt = strip(this.nw, .72, 0x2b7fb4); { const g = this.wt.geometry, n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 1; i < a.length; i += 3) a[i] = 1; g.setAttribute('normal', new T.BufferAttribute(a, 3)); this.wt.material = new T.MeshStandardMaterial({ color: 0x2b7fb4, roughness: .22, transparent: true, opacity: .72, depthWrite: false, side: T.DoubleSide }); } this.wc = strip(this.nz, .6, 0x3fa9ee);
    /* ขีดกระแสน้ำ */
    this.nf = small ? 80 : 120; const f = this.fl = new T.InstancedMesh(new T.SphereGeometry(1, 8, 6), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }), this.nf); f.frustumCulled = false; f.renderOrder = 3; s.add(f);
    this.fp = Array.from({ length: this.nf }, (_, i) => ({ x: mix(XA, XB, hash(i, 1)), u: (i / this.nf * 2 - 1) * .82, r: hash(i, 5) })); this.fp.forEach((p, i) => { p.u = (hash(i, 9) * 2 - 1) * .84; f.setColorAt(i, new T.Color('#ffffff')); });
    /* เศษดินที่หลุดจากโค้งนอกแล้วไปตกที่หาดโค้งในถัดไป */
    this.nb = 46; const b = this.bt = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), this.nb); b.frustumCulled = false; s.add(b); this.bp = Array.from({ length: this.nb }, (_, i) => ({ t: hash(i, 2), a: hash(i, 3), b: hash(i, 4) }));
    /* ลูกศรเกลียวน้ำในหน้าตัด */
    this.hx = new T.InstancedMesh(new T.ConeGeometry(1, 2.4, 10), new T.MeshBasicMaterial({ color: 0xffffff }), 12); this.hx.frustumCulled = false; this.hx.renderOrder = 4; s.add(this.hx);
    /* น้ำตก: ม่านน้ำ สายน้ำ ฟอง และแผ่นหินแข็งที่ยื่นออกมา */
    const wg = new T.PlaneGeometry(1, 1, 1, 1); wg.rotateY(Math.PI / 2); this.ws = new T.Mesh(wg, new T.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: .82, depthWrite: false, side: T.DoubleSide })); this.ws.renderOrder = 3; s.add(this.ws);
    this.sp = new T.InstancedMesh(new T.SphereGeometry(1, 8, 6), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .92, depthWrite: false }), 60); this.sp.frustumCulled = false; this.sp.renderOrder = 4; s.add(this.sp);
    this.cap = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial({ color: 0x6f7480, roughness: 1 })); this.cap.castShadow = true; s.add(this.cap);
    /* ตัวละครและของประกอบ */
    const put = (o, x, y, z, k = 1, ry = 0) => { const g = new T.Group(); g.add(o); g.position.set(x, y, z); g.scale.setScalar(k); g.rotation.y = ry; s.add(g); return g; };
    this.rat = put(rat(), X0, 0, 0, .42); this.bugs = Array.from({ length: 5 }, (_, i) => put(bug(), 0, 0, 0, .19 + i % 2 * .03)); this.log = put(log(), X0 - 1.35, 0, 1.25, .8);
    const hm = new T.MeshBasicMaterial({ color: 0x3b2418 }); this.holes = Array.from({ length: 9 }, () => { const h = new T.Mesh(new T.SphereGeometry(1, 16, 10), hm); s.add(h); return h; });
    this.roots = Array.from({ length: 7 }, (_, i) => put(root(), 0, 0, 0, .8 + hash(i, 7) * .5)); this.duck = put(new T.Group(), 0, 0, 0); this.fishy = put(fish(), 0, 0, 0, .3, 0);
    const D = (g, L) => L.map(([k, x, z, q]) => { const o = put((PROP[k] || TOY[k])(), x, 0, z, q, 0); o.userData.g = g; return o; });
    this.deco = [...D('low', [['tree', -5.3, -3.3, .95], ['tree', 4.9, -3.4, .9], ['pine', -3.7, -3.5, .8], ['bush', 3.2, -3.35, .62], ['rock', -5.6, 3.3, .5], ['tree', 5.8, 3.4, .8], ['rock', -.6, 3.5, .5], ['rock', .3, -3.4, .5], ['bush', -4.2, 3.6, .42]]),
      ...D('y', [['pine', -5.4, -2.3, 1], ['pine', -3.2, -3.1, 1.1], ['pine', -1.2, -2.6, 1], ['pine', .9, -3.4, 1.1], ['pine', 3.1, -2.9, 1], ['rock', 3.9, -2.1, .62], ['pine', 5.4, -3.6, 1], ['pine', -4.6, 2.6, 1], ['pine', -2, 3.1, 1.05], ['pine', .4, 2.7, .95], ['rock', 2.4, 2.6, .66], ['pine', 4.4, 3.3, 1.05]]), ...D('o', [['hut', 1.5, -1.6, .8], ['tree', 2.7, -2.6, .66], ['hut', -2.1, 3.1, .72], ['bush', 5.2, .9, .6]]), ...D('sea', [['boat', 4.6, -3.1, .7]])];
    this.drop = put(new T.Mesh(new T.SphereGeometry(.22, 20, 14), mat(0x9fd4ee, { roughness: .1, transparent: true, opacity: .85 })), 0, 0, 0, .34);
    this.S = { ...Z, ...STEPS[0].v }; this.ko = {}; this.ho = {}; this.C = {}; for (const [k, h] of Object.entries({ g1: '#6f8f49', g2: '#7f9a55', soil: '#94704f', deep: '#7b5a40', sand: '#dccaa0', bed: '#a78c68', l1: '#8a694c', l2: '#a98660', l3: '#c4a77c', l4: '#8b7a6e', r1: '#a79c94', r2: '#8f857f', hard: '#6f7480', soft: '#ad8c6c', s2: '#b99874', mud: '#b99a68', seab: '#dcc68f' })) this.C[k] = new T.Color(h).toArray();
    this.ro = new ResizeObserver(() => this.size()); this.ro.observe(v); this.size(); this.dirty = true; this.last = performance.now(); this.loop = this.loop.bind(this); this.raf = requestAnimationFrame(this.loop);
  }
  size() { const v = this.q('.mzv'), w = v.clientWidth || 1, h = v.clientHeight || 1; this.w = w; this.h = h; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); if (this.i != null && this.S) this.aim(true); }
  aim(now) {
    const tr = this.cause === 'tree' && (this.id === 'm1' || this.id === 'm2'), [t, d, half] = tr ? [[X0 - .1, -.3, -.2], [.12, .95, 1], 2.3] : STEPS[this.i].cam, dist = half / (Math.tan(this.cam.fov * Math.PI / 360) * Math.min(1.35, this.cam.aspect * .94)), tg = new T.Vector3(...t), p = new T.Vector3(...d).normalize().multiplyScalar(Math.max(dist, half * 1.7)).add(tg);
    if (now || this.still) { this.cam.position.copy(p); this.ct.target.copy(tg); this.fly = null; } else this.fly = { p, t: tg, a: this.cam.position.clone(), b: this.ct.target.clone(), k: 0 };
  }
  setCause() { this.el.querySelectorAll('[data-c]').forEach(b => b.setAttribute('aria-pressed', b.dataset.c === this.cause)); }
  go(i, now) {
    i = Math.max(0, Math.min(STEPS.length - 1, i)); this.i = i; const s = STEPS[i], c = CAUSE[this.cause]; this.setCause();
    this.id = s.id; this.q('.mzx h3').textContent = `${+s.id[1] + 1}. ${s.c ? c.t : s.t}`; this.q('.mzx p').textContent = s.c ? c.x : s.id === 'm2' && c.x2 || s.x; this.q('.mzc').hidden = !['m0', 'm1', 'm2'].includes(s.id); this.el.querySelectorAll('[data-h]').forEach(b => b.setAttribute('aria-pressed', b.dataset.h === s.id[0]));
    this.el.querySelectorAll('[data-s]').forEach((b, k) => { b.hidden = b.dataset.g !== s.id[0]; b.classList.toggle('on', k === i); b.classList.toggle('did', k < i); }); this.q('[data-a=prev]').disabled = !i; this.q('[data-a=next]').textContent = s.end ? 'จบแล้ว ปิดฉากซูม' : STEPS[i + 1].id[0] !== s.id[0] ? 'ไปวัยต่อไป' : 'ถัดไป';
    this.t0 = performance.now(); if (!this.S) return;
    this.from = { ...this.S }; this.k = now || this.still ? 1 : 0; if (this.k) { Object.assign(this.S, Z, s.v); this.dirty = true; } this.aim(now);
    const L = this.q('.mzl'); L.textContent = ''; this.lb = s.L.map(([t, x, y, z, k]) => { const e = document.createElement('span'); e.className = k; e.textContent = t === '@' ? c.l : t; L.appendChild(e); return { e, p: new T.Vector3(x, y, z) }; });
  }
  play(on) { this.on = on; this.t0 = performance.now(); const b = this.q('[data-a=play]'); b.innerHTML = on ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM14 5h4v14h-4z"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg>'; b.setAttribute('aria-label', on ? 'หยุด' : 'เล่นต่อเนื่อง'); }
  /* คำนวณรูปแผ่นดินใหม่เมื่อแม่น้ำขยับ */
  shape() {
    const S = this.S, { nx, nz, C } = this, P = this.g.attributes.position, Q = this.g.attributes.color, E = this.g.attributes.er, o = this.ko, r = this.ho, xm = Math.min(XB, S.cut), col = [0, 0, 0], t0 = [0, 0, 0], put = (a, b, t) => { col[0] = mix(a[0], b[0], t); col[1] = mix(a[1], b[1], t); col[2] = mix(a[2], b[2], t); }, to = (b, t) => { t0[0] = col[0]; t0[1] = col[1]; t0[2] = col[2]; put(t0, b, Math.max(0, Math.min(1, t))); };
    /* ถ้ามีน้ำตก ให้แถวจุดถี่ตรงหน้าผา */
    const X = this.X || (this.X = new Float32Array(nx)), F = S.fall > .02, a0 = (S.xf - .1 - XA) / (xm - XA) * .8; for (let i = 0; i < nx; i++) { const t = i / (nx - 1); X[i] = !F ? mix(XA, xm, t) : t < a0 ? mix(XA, S.xf - .1, t / a0) : t < a0 + .2 ? mix(S.xf - .1, S.xf + .1, (t - a0) / .2) : mix(S.xf + .1, xm, (t - a0 - .2) / (.8 - a0)); }
    const hy = -S.sl * S.xf + S.l - .06, yv = Math.min(1, S.v * 2.6), rock = (x, z) => ss(.35, .65, noise(x * 2.1, z * 2.1 + 40));
    for (let i = 0; i < nx; i++) {
      const x = X[i]; chan(x, S, o); const act = Math.max(o.as, S.n * Math.exp(-(((x - X0) / .7) ** 2)));
      /* แถวจุดเกาะไปกับแม่น้ำ และถี่ตรงตลิ่ง ขอบตลิ่งจึงเรียบไม่เป็นฟันปลา */
      let lo = o.c - 1.75 * o.k * (1 + o.n), hi = o.c + 1.75 * o.k; if (S.co > 0) { lo = Math.min(o.old - 1.7 * o.ko, o.c2 - 1.4); hi = Math.max(o.old + 1.7 * o.ko, o.c2 + 1.4); } if (S.se > 0) { const e = S.se * ss(.9, 1.7, x); lo = mix(lo, -3.7, e); hi = mix(hi, 3.7, e); } lo = Math.max(-ZB + .25, lo); hi = Math.min(ZB - .25, hi);
      for (let j = 0; j < nz; j++) {
        const q = j / (nz - 1), z = q < .1 ? mix(-ZB, lo, q / .1) : q > .9 ? mix(hi, ZB, (q - .9) / .1) : mix(lo, hi, (q - .1) / .8), y = height(x, z, o, r, S), n = j * nx + i, f = r.f; P.setXYZ(n, x, y, z);
        put(C.g1, C.g2, ss(.35, .65, noise(x * 1.1, z * 1.1 + 5))); let e = 0; const rk = rock(x, z), R1 = rk < .5 ? C.r1 : C.r2;
        if (yv > 0) to(R1, yv * Math.max(ss(1.1, .15, r.dd), ss(.55, .72, noise(x * 1.5, z * 1.5 + 9)) * .85));
        if (S.lv > 0) { const w = Math.abs(z - o.c) / o.k; to(C.mud, S.lv * .55 * ss(1, 1.25, w) * (1 - ss(1.5, 2.1, w))); }
        if (f > .012) { const inn = r.u < 0 ? r.a : 0; if (yv > .3) { to(R1, 1); } else if (inn > .02) { const a = [col[0], col[1], col[2]]; put(C.soil, C.sand, ss(.05, .5, inn)); const b = [col[0], col[1], col[2]]; put(a, b, ss(.012, .05, f)); } else put(C.soil, C.deep, ss(.3, .9, f)); if (f > .8 && yv < .3) to(C.bed, ss(.8, 1, f) * .8); if (r.u > 0 || o.n > .03) e = act * (1 - Math.min(1, yv * 3)) * ss(.012, .05, f) * (1 - ss(.93, 1, f)); }
        if (F && y < hy + .02) { const b = Math.floor((y + 20) * 5) % 2; to(y > hy - .42 ? C.hard : b ? C.soft : C.s2, Math.min(1, S.fall)); }
        if (r.hole > 0) to(C.r2, r.hole * .9);
        if (r.sea > 0) { to(C.seab, r.sea); if (r.fan > 0) { to(C.sand, r.fan); to(C.g1, r.fan * (1 - r.ch) * ss(3.1, 1.6, Math.hypot(x - XS, z)) * .85); } }
        Q.setXYZ(n, col[0], col[1], col[2]); E.setX(n, e);
      }
    }
    P.needsUpdate = Q.needsUpdate = E.needsUpdate = true; this.g.computeVertexNormals();
    const bot = BOT - S.sl * 7 - S.fall * .9, band = (y, x, up) => { const w = Math.sin(x * 1.3) * .04; if (F && y < hy) return y > hy - .42 ? C.hard : Math.floor((y + 20) * 2.2) % 2 ? C.soft : C.s2; if (yv > .3) return Math.floor((y + 20 + w * 2) * 1.5) % 2 ? C.r1 : C.r2; y -= up; return y > -.24 + w ? C.l1 : y > -.95 + w ? C.l2 : y > -1.55 + w ? C.l3 : C.l4; }, R = this.rows;
    const wall = (m, c, idx) => { const p = m.geometry.attributes.position, q = m.geometry.attributes.color; for (let i = 0; i < c; i++) { const n = idx(i), top = P.getY(n), x = P.getX(n), z = P.getZ(n); for (let j = 0; j < R; j++) { const y = mix(top, bot, j / (R - 1)), k = j * c + i, b = band(y, x + z, -S.sl * x); p.setXYZ(k, x, y, z); q.setXYZ(k, b[0], b[1], b[2]); } } p.needsUpdate = q.needsUpdate = true; m.geometry.computeVertexNormals(); };
    wall(this.wF, nx, i => (nz - 1) * nx + i); wall(this.wR, nz, i => i * nx + nx - 1); wall(this.wL, nz, i => i * nx);
    /* น้ำเป็นแผ่นระดับเดียวกัน พื้นดินที่สูงกว่าจะบังเอง */
    const a = this.wt.geometry.attributes.position; for (let i = 0; i < this.nw; i++) { const x = X[Math.round(i / (this.nw - 1) * (nx - 1))]; chan(x, S, o); const yn = S.v > .02, h = o.k * 1.08, z1 = yn ? Math.max(-ZB, o.c - h) : -ZB + .012, z2 = yn ? Math.min(ZB, o.c + h) : ZB - .012; a.setXYZ(i * 2, x, o.wl, z1); a.setXYZ(i * 2 + 1, x, o.wl, z2); } a.needsUpdate = true;
    chan(xm, S, o); const w = this.wc.geometry.attributes.position; for (let i = 0; i < nz; i++) { const n = i * nx + nx - 1, z = P.getZ(n); w.setXYZ(i * 2, xm + .012, o.wl, z); w.setXYZ(i * 2 + 1, xm + .012, Math.min(P.getY(n), o.wl), z); } w.needsUpdate = true;
    /* รากไม้ เป็ด และตัวละครเกาะพื้นที่ขยับ */
    const mid = S.v < .02 && S.co < .02 && S.se < .02, g = this.id ? this.id[0] : 'y';
    this.roots.forEach((q, i) => { const x = X0 + (i - 3) * .27; chan(x, S, o); q.visible = mid && g === 'm' && S.A > .55 && x < xm; q.position.set(x, -.02, o.c - 1.03 * o.k); });
    chan(X0 - .35, S, o); this.duck.visible = mid && g === 'm' && S.A > 1.1; this.duck.position.set(X0 - .35, height(X0 - .35, o.c + 1.3 * o.k, o, r, S), o.c + 1.3 * o.k);
    this.deco.forEach(q => { const u = q.userData, x = q.position.x, z = q.position.z; chan(x, S, o); const y = height(x, z, o, r, S), k = u.g; if (k === 'sea') { q.visible = S.se > .8; q.position.y = o.wl + .04; return; } q.position.y = y - .02; q.visible = x < xm - .3 && this.id !== 'm5' && y > o.b - .45 + .12 && (k === 'y' ? S.v > .2 : k === 'low' ? S.v < .06 : S.v < .06 && g === 'o') && !(this.id === 'y2' && Math.abs(z) < 3); });
    if (F || this.cap.visible) { chan(S.xf - .2, S, o); this.cap.visible = this.ws.visible = F && S.fall > .3; const k = o.k; this.cap.position.set(S.xf + .02, o.wl - .3, o.c); this.cap.scale.set(.52, .32, 2 * k + .7); this.ws.position.set(S.xf + .33, o.wl - S.fall / 2 + .02, o.c); this.ws.scale.set(1, S.fall, k * 1.75); }
  }
  loop(now) {
    this.raf = requestAnimationFrame(this.loop); const dt = Math.min(.05, (now - this.last) / 1000); this.last = now; if (document.hidden) return; const S = this.S, V = this.V || (this.V = {}), tm = this.tm = (this.tm || 0) + (this.still ? 0 : dt);
    if (this.k < 1) { this.k = Math.min(1, this.k + dt / 3); const e = ss(0, 1, this.k); Object.assign(V, Z, STEPS[this.i].v); for (const k in V) S[k] = mix(this.from[k], V[k], k === 'cut' ? ss(.1, .75, this.k) : e); this.dirty = true; }
    if (this.dirty) { this.shape(); this.dirty = false; }
    if (this.fly) { const f = this.fly; f.k = Math.min(1, f.k + dt / 1.9); const e = ss(0, 1, f.k); this.cam.position.lerpVectors(f.a, f.p, e); this.ct.target.lerpVectors(f.b, f.t, e); if (f.k >= 1) this.fly = null; }
    this.ct.update(); this.flow(dt, tm); this.cast(tm, dt); this.labels(); this.ink.render(this.sc, this.cam);
    if (this.on && now - this.t0 > 7600) { if (this.i < STEPS.length - 1) this.go(this.i + 1); else this.play(false); }
  }
  flow(dt, tm) {
    const S = this.S, o = this.ko, r = this.ho, M = this._m || (this._m = new T.Object3D()), xm = Math.min(XB, S.cut), c = this._c || (this._c = [new T.Color('#eaf7ff'), new T.Color('#ff5b3c'), new T.Color('#86d2ff'), new T.Color(), new T.Color('#c9b8a6'), new T.Color('#a9713f')]), id = this.id, H = (x, z) => height(x, z, o, r, S), pace = id[0] === 'y' ? 1.7 : id[0] === 'o' ? .62 : 1;
    const lane = (i, x) => { const t = TH[i % 4], X = Math.max(0, x - XS); return Math.tan(t + .1 * Math.sin(X * 1.6 + t * 4)) * X; };
    const op = id === 'y2' ? .42 : id === 'y1' ? .46 : id === 'y0' ? .6 : .74, wm = this.wt.material; wm.opacity += (op - wm.opacity) * (this.still ? 1 : Math.min(1, dt * 3));
    this.fp.forEach((p, i) => {
      chan(p.x, S, o); const u = p.u * o.os, act = Math.max(o.as, S.n * .5 * Math.exp(-(((p.x - X0) / 1.1) ** 2))), v = .95 * pace * (1 + act * u * .85) * (.9 + p.r * .2); p.x += v * dt / Math.max(.8, o.k); if (p.x > XB) p.x = XA;
      chan(p.x, S, o); let z = o.c + p.u * o.k * (o.as > .02 && u < 0 ? .72 : .95), rot = -Math.atan(o.dc); if (S.se > .3 && p.x > XS + .15) { z = lane(i, p.x) + p.u * .07; rot = -TH[i % 4]; }
      const L = H(p.x, z) < o.wl - .05 && p.x < xm - .1 && !(S.fall > .1 && Math.abs(p.x - S.xf - .1) < .3) && !(S.se > .3 && p.x > XS + 4.2 * S.dl) ? 1 : 0, wd = Math.min(1, S.w * 1.3);
      M.position.set(p.x, o.wl + .012, z); M.rotation.set(0, rot, 0); M.scale.set((.09 + v * .13 * wd) * L, .006 * L, .026 * wd * L); M.updateMatrix(); this.fl.setMatrixAt(i, M.matrix);
      const q = act * u; c[3].copy(c[0]).lerp(q > 0 ? c[1] : c[2], Math.min(1, Math.abs(q) * 3)); this.fl.setColorAt(i, c[3]);
    }); this.fl.instanceMatrix.needsUpdate = this.fl.instanceColor.needsUpdate = true;
    /* เศษหินและตะกอนของแต่ละขั้น */
    this.bp.forEach((p, i) => {
      let k = 0, x = 0, y = 0, z = 0, wl = -9; const t = (tm * .33 + p.t) % 1;
      if (id === 'y1' || id === 'y0') { if (i < (id === 'y1' ? 26 : 12)) { x = mix(-1.2, 5, (t * 1.1 + p.a) % 1); chan(x, S, o); z = o.c + (p.a - .5) * 1.1 * o.k; k = .045 + p.b * .06; y = H(x, z) + k + Math.abs(Math.sin(tm * 7 + i * 2)) * .15; } }
      else if (id === 'y2') { if (i < 34) { const h = PH[i % 5], a = tm * (2.6 + p.a * 1.6) + i * 1.3, R = h[2] * (.2 + .42 * p.b); x = h[0] + Math.cos(a) * R; z = h[1] + Math.sin(a) * R; chan(x, S, o); k = .03 + p.a * .03; y = H(x, z) + k; } }
      else if (id === 'y3') { if (i < 22) { const q = i % 2 ? 1 : -1; x = 1 + p.a * 5.6; chan(x, S, o); z = o.c + q * (o.k + mix(2.2, -.1, t)); k = (.05 + p.b * .07) * ss(0, .1, t) * (1 - ss(.9, 1, t)); y = H(x, z) + k + Math.abs(Math.sin(t * 22)) * .1; } }
      else if (id === 'y4' || id === 'y5') { if (i < 14) { const f = Math.min(1, t * 2.2); chan(S.xf - .2, S, o); const top = o.wl - .3; x = S.xf + .2 + p.a * .25 + Math.max(0, t - .45) * 1.4; z = o.c + (p.b - .5) * 1.5 * o.k; k = (.06 + p.a * .07) * (1 - ss(.8, 1, t)); y = Math.max(top - f * f * S.fall * 1.05, 0 * x + top - S.fall * 1.05); } }
      else if (id === 'm1' && this.cause !== 'tree') { if (i < 14) { const a = (tm * 1.1 + p.t) % 1; x = X0 + (p.a - .5) * .7 * a + (this.cause === 'bug' ? (p.b - .5) * 1.2 : 0); y = -.16 + a * .5 - a * a * .95; z = -1.02 + a * (.35 + p.b * .4); k = .018 + p.a * .014; wl = WL; } }
      else if (id === 'm2' || id === 'm4') { if (i < 26) { const a = Math.min(1, t * 2.4); x = X0 + (p.a - .5) * (id === 'm2' ? .8 : 1.9); chan(x, S, o); z = o.c - (1.02 + o.n) * o.k + .06 + a * .16; y = -.02 - a * a * .62; k = (.03 + p.b * .045) * (1 - ss(.55, 1, t)); x += Math.max(0, t - .42) * 1.6; wl = WL; } }
      else if (/^m[678]/.test(id)) { const two = id === 'm8' && i % 2; x = X0 - .3 + p.a * .6 + t * (id === 'm6' ? 1.6 : 4) + (two ? 3.8 : 0); chan(two ? X0 + 3.8 : X0, S, o); const s0 = o.os, zz = o.c + s0 * .92 * o.k; chan(x, S, o); const lim = o.c + s0 * .86 * o.k; z = s0 < 0 ? Math.max(zz, lim) : Math.min(zz, lim); y = WL - .04 + .03 * Math.sin(tm * 5 + i); k = (.026 + p.b * .02) * ss(0, .08, t) * (1 - ss(.85, 1, t)); if (id === 'm6') z = mix(z, o.c - s0 * .55, ss(.2, .9, t) * .9); wl = WL; }
      else if (id === 'o1') { x = -5 + p.a * 10; chan(x, S, o); const q = i % 2 ? 1 : -1; z = o.c + q * o.k * mix(.7, 1.35 + p.b * .25, ss(0, .7, t)); k = (.03 + p.b * .025) * ss(0, .1, t) * (1 - ss(.85, 1, t)); y = Math.max(H(x, z) + k, S.l + .03 - ss(.4, .8, t) * .3); }
      else if (id === 'o5') { x = mix(-1, XS + 3.4, t); chan(x, S, o); z = x > XS ? lane(i, x) + (p.b - .5) * .12 + (p.a - .5) * ss(.8, 1, t) * .5 : o.c + (p.b - .5) * .9; k = (.026 + p.b * .022) * ss(0, .08, t) * (1 - ss(.9, 1, t)); y = S.l + .02; }
      if (x > xm - .05 || y < wl - .06) k = 0; M.position.set(x, y, z); M.rotation.set(tm * 2 + i, i, 0); M.scale.setScalar(k); M.updateMatrix(); this.bt.setMatrixAt(i, M.matrix); this.bt.setColorAt(i, id[0] === 'y' ? c[4] : c[5]);
    }); this.bt.instanceMatrix.needsUpdate = this.bt.instanceColor.needsUpdate = true;
    /* สายน้ำตกและฟอง */
    this.sp.visible = S.fall > .3; if (this.sp.visible) { chan(S.xf - .2, S, o); const top = o.wl; for (let i = 0; i < 60; i++) { const a = hash(i, 11), b = hash(i, 12); if (i < 38) { const t = (tm * (1.1 + a * .4) + b) % 1; M.position.set(S.xf + .35 + a * .05, top - t * t * S.fall, o.c + (hash(i, 13) - .5) * 1.7 * o.k); M.rotation.set(0, 0, 0); M.scale.set(.012, .09 + t * .12, .02); } else { const t = (tm * .9 + b) % 1; M.position.set(S.xf + .4 + a * .35, top - S.fall + .03 + Math.sin(t * Math.PI) * .16, o.c + (hash(i, 13) - .5) * 1.9 * o.k); M.scale.setScalar(.09 * Math.sin(t * Math.PI) + .02); } M.updateMatrix(); this.sp.setMatrixAt(i, M.matrix); } this.sp.instanceMatrix.needsUpdate = true; }
    /* น้องหยดน้ำล่องไปตามน้ำ */
    const dr = this.drop, dx = (tm * .55 * pace + 2) % 13 - 6.4; dr.visible = id[0] !== 'm' && dx < xm - .2 && !(S.se > .3 && dx > XS + 3.4); chan(dx, S, o); dr.position.set(dx, o.wl - .06 + Math.sin(tm * 3) * .03, S.se > .3 && dx > XS ? lane(1, dx) : o.c); dr.rotation.y = Math.atan2(this.cam.position.x - dx, this.cam.position.z - dr.position.z); dr.scale.setScalar(id === 'y2' ? .2 : id[0] === 'y' ? .3 : .36);
    /* เกลียวน้ำที่ระนาบผ่า: ผิวน้ำไหลออกไปฝั่งนอก ก้นน้ำไหลกลับฝั่งใน */
    const hv = id === 'm5' ? ss(X0 + .6, X0 + .05, S.cut) : 0; chan(X0, S, o); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 - tm * .75, rz = .72, ry = .36, z = o.c - .3 + Math.cos(a) * rz, y = -.93 + Math.sin(a) * ry; const b = height(X0, z, o, r, S); M.position.set(X0 + .05, Math.max(y, b + .09), z); M.rotation.set(Math.atan2(Math.sin(a) * rz, -Math.cos(a) * ry) , 0, 0); M.scale.setScalar(.085 * hv); M.updateMatrix(); this.hx.setMatrixAt(i, M.matrix); } this.hx.instanceMatrix.needsUpdate = true; this.hx.visible = hv > .02;
    const f = this.fishy; f.visible = id[0] === 'm' && S.v < .02 && S.A < 1 && S.cut > 6; const fx = ((tm * .35 + 1) % 9) - 5; chan(fx, S, o); f.position.set(fx, WL - .02 + Math.max(0, Math.sin(tm * 1.5)) * .16, o.c + .35); f.rotation.set(0, Math.PI / 2, -Math.cos(tm * 1.5) * .3);
  }
  cast(tm) {
    const S = this.S, h = S.h, c = this.cause, o = chan(X0, S, this.ko), bz = o.c - 1.0 * o.k - o.n, st = this.id, near = ['m1', 'm2', 'm4', 'y1', 'y2'].includes(st);
    const R = this.rat; R.visible = c === 'rat' && h > .05; const p = Math.sin(tm * 9); if (st === 'm2') { R.position.set(X0 + .78, .0, -1.32); R.rotation.set(0, -.5, 0); R.children[0].position.y = Math.abs(Math.sin(tm * 6)) * .14; } else { R.position.set(X0 - .42, -.0 + .02 * p, -1.28); R.rotation.set(.12 + p * .1, .55, 0); R.children[0].position.y = 0; } R.scale.setScalar(.62 * h);
    this.bugs.forEach((g, i) => { g.visible = c === 'bug' && h > .05; const x = X0 + (i - 2) * .34; if (st === 'm2') { g.position.set(x + (i > 2 ? .5 : -.5), .02, -1.3 - i % 2 * .2); g.rotation.set(0, i, 0); } else { const k = .5 + .5 * Math.sin(tm * 1.6 + i * 1.4); g.position.set(x, -.24 + i % 2 * .1, -1.06 + k * .1); g.rotation.set(.1, .2 * Math.sin(tm + i), 0); } });
    this.holes.forEach((m, i) => { const big = c === 'rat', on = big ? i === 0 : c === 'bug'; m.visible = on && h > .05 && S.n < .5; if (big) { m.position.set(X0 + .1, -.2, bz + .035); m.scale.set(.16 * h, .13 * h, .05); } else { m.position.set(X0 + (i - 4) * .17, -.17 - i % 3 * .09, bz + .045); m.scale.set(.05 * h, .045 * h, .03); } });
    const L = this.log; L.visible = c === 'tree' && (st === 'm1' || st === 'm2' || st === 'm3'); const f = st === 'm3' ? 1 : ss(0, 1, h); L.rotation.set(-f * 1.66, -f * .95, 0, 'YXZ'); L.position.y = f * -.12;
    this.duck.children[0].position.y = Math.abs(Math.sin(tm * 2)) * .05; this.deco.forEach((g, i) => { if (g.userData.g === 'sea') g.position.y = S.l + .05 + Math.sin(tm * 1.4 + i) * .04; g.scale.y = g.scale.x * (1 + .02 * Math.sin(tm * 3 + i)); });
    for (const r of this.roots) r.rotation.z = Math.sin(tm * 1.7 + r.position.x * 5) * .12; const n = near; this.ct.minDistance = n ? 1.3 : 1.6;
  }
  labels() {
    const show = this.k > .55, v = this._v || (this._v = new T.Vector3()), used = [];
    for (const l of this.lb || []) { v.copy(l.p).project(this.cam); l.e.style.opacity = show && v.z < 1 ? 1 : 0; const w = l.e.offsetWidth / 2 + 8, x = Math.max(w, Math.min(this.w - w, (v.x * .5 + .5) * this.w)); let y = Math.max(104, Math.min(this.h - 12, (.5 - v.y * .5) * this.h)); for (const u of used) if (Math.abs(u[0] - x) < w + u[2] && Math.abs(u[1] - y) < 36) y = u[1] + (y >= u[1] ? 38 : -38); used.push([x, y, w]); l.e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`; }
  }
  close() {
    if (!open) return; open = null; cancelAnimationFrame(this.raf); removeEventListener('keydown', this.key, true); removeEventListener('hashchange', this.hc); window.__geoPause = false; document.documentElement.style.overflow = '';
    if (this.ro) this.ro.disconnect(); if (this.ct) this.ct.dispose(); if (this.ink) this.ink.dispose(); if (this.sc) this.sc.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (o.material !== toon) o.material.dispose(); } }); if (this.r) { this.r.dispose(); this.r.forceContextLoss(); }
    this.el.remove(); if (/[?&]zoom=/.test(location.hash)) try { history.replaceState(null, '', location.hash.split('?')[0]); } catch { }
    if (this.back && this.back.isConnected) this.back.focus({ preventScroll: true });
  }
}
