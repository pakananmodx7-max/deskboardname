/* หน้าหลัก หน้าหน่วย เมนู และชีสสอน (โหลดก่อน app.js ซึ่งเรียก GEO.* ตอนเปลี่ยนหน้า) */
{
const U = window.GEO_UNITS, KN = window.GEO_KNOW, KT = Object.values(KN).flat().reduce((s, t) => s + t.x.length, 0), unit = n => U.find(u => u.n === +n);
const IC = {
  home: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>', unit: '<path d="M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v6H4zM13 14h7v6h-7z"/>',
  cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>', sheet: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7"/>',
  down: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>', eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  pic: '<path d="M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4"/><circle cx="15.500" cy="9" r="1.500"/>',
  more: '<path d="M4 6h16M4 12h16M4 18h16"/>', land: '<path d="M3 19l6-11 4 6 2-3 6 8z"/>', rock: '<path d="M5 17l2-8 6-4 6 5-1 8z"/>',
  pin: '<path d="M12 21s-7-6-7-11a7 7 0 0 1 14 0c0 5-7 11-7 11z"/><circle cx="12" cy="10" r="2.4"/>', doc: '<path d="M5 4h14v16H5zM9 9h6M9 13h6"/>', board: '<path d="M3 4h18v12H3zM8 20h8M12 16v4"/>',
  tree: '<path d="M12 4v6M6 20v-5h12v5M12 10v5M9 4h6"/>', lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>'
};
/* ไฟล์ PDF ใน Google Drive ของครู: เปลี่ยนรหัสไฟล์ที่นี่เมื่ออัปไฟล์ใหม่ */
const FOLDER = 'https://drive.google.com/drive/folders/1gOOjeHv-7_6HfiLQViQpDLE5ubEz9dzK';
const pdf = (n, c, t = 'โหลด PDF') => `<a class="${c}" role="button" href="#/sheet/${n}" data-pdf="${n}" aria-label="โหลด PDF ชีสหน่วยที่ ${n}">${ic('down')}<span>${t}</span></a>`;
const ic = k => `<svg class="gi" viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;
/* บทเรียน 6 บท (ข้อมูลอยู่ใน chapters.js) key ของปุ่มดูและโหลด PDF: "3" = ชีสหน่วยที่ 3, "c2" = ใบความรู้บทที่ 2 ทั้งบท, "c3.2" = บทที่ 3 เรื่องที่ 2, "all" = ทุกหน่วย */
const CH = window.GEO_CH, chap = n => CH.find(c => c.n === +n), chOf = n => CH.find(c => c.all === +n || c.topics.some(x => x.u === +n));
const upg = u => Array.from({ length: u.p }, (_, i) => pg(u.n, i + 1));
const tpg = x => x.u ? upg(unit(x.u)) : x.p ? (([n, l]) => l.split(',').map(i => pg(n, i)))(x.p.split(':')) : [];
const cpg = c => c.k ? (c.all ? upg(unit(c.all)) : []).concat(Array.from({ length: c.k }, (_, i) => pg('k' + c.n, i + 1))) : [...new Set(c.topics.flatMap(tpg))].sort();
const tname = x => x.t || unit(x.u).t;
/* ใบงาน: "w" = ทั้งเล่ม, "w3" = บทที่ 3, "w3.2" = บทที่ 3 ใบที่ 2 (ข้อมูลอยู่ใน work.js) */
const WK = window.GEO_WORK, wk = n => WK.ch.find(x => x.n === +n), WN = WK.ch.reduce((s, x) => s + x.s.length, 0), wpg = i => `work/${String(i).padStart(2, '0')}.webp`;
function work(k) {
  if (k === 'w') return { name: 'ใบงานภูมิศาสตร์ ม.5 ทั้งเล่ม', pages: Array.from({ length: WK.p }, (_, i) => wpg(i + 1)) };
  const [n, i] = k.slice(1).split('.'), w = wk(n);
  return i ? { name: `ใบงาน ม.5 บทที่ ${n} ใบที่ ${i} ${w.s[i - 1]}`, pages: [wpg(w.at + +i - 1)] } : { name: `ใบงาน ม.5 บทที่ ${n} ${chap(n).t}`, pages: w.s.map((_, j) => wpg(w.at + j)) };
}
function pack(k) {
  if (k === 'all') return { name: 'ใบความรู้ภูมิศาสตร์ ม.5 ทั้งเล่ม', pages: CH.flatMap(cpg) };
  const [n, i] = k.slice(1).split('.'), c = chap(n), x = i && c.topics[i - 1];
  return { name: `ใบความรู้ ม.5 บทที่ ${n} ${x ? tname(x) : c.t}`, pages: x ? tpg(x) : cpg(c) };
}
window.CLASSN_PDF = n => { if (/^w/.test(n)) return work(n); if (/^(all|c)/.test(n)) return pack(n); const u = unit(+n); return { name: `ชีสสอน ม.5 หน่วยที่ ${u.n} ${u.t}`, pages: Array.from({ length: u.p }, (_, i) => pg(u.n, i + 1)) }; };
const pg = (n, i) => `sheets/${n}-${String(i).padStart(2, '0')}.webp`;
const TOOLS = [['#/know', 'pic', 'คลังภาพความรู้', `${KT} ภาพ`], ['#/rocks', 'rock', 'ตู้ตัวอย่างหิน', '23 ชนิด'], ['#/world', 'pin', 'สถานที่จริง', '77 แห่ง'], ['#/glossary', 'doc', 'คำศัพท์', 'ไทย–อังกฤษ']];
/* ครูเนมบนหน้าแรก: หมุนลูกโลกบนนิ้ว พูดทักทาย แตะแล้วกระโดด (หน้าใช้ภาพเดิมของครู วาดเพิ่มเฉพาะแขนกับลูกโลก) */
const SAY = ['สวัสดีครับนักเรียน', 'วันนี้เรียนบทไหนดี', 'ลองหมุนฉาก 3 มิติดูนะ', 'อ่านชีสแล้วทำข้อสอบด้วย', 'โลกหมุนรอบตัวเองวันละ 1 รอบ', 'แผ่นธรณีภาคเลื่อนปีละไม่กี่เซนติเมตร'];
const LAND = '<path d="M6 -18q14 -8 22 2q-2 10 -10 12q-2 8 -8 4q-8 -8 -4 -18zM22 8q10 -2 12 8q-4 14 -10 20q-6 -12 -2 -28zM62 -24q12 -4 18 0q-2 8 -10 8zM60 -8q14 -4 20 6q-4 18 -12 22q-6 -12 -8 -28zM88 -22q20 -8 34 4q-2 16 -14 16q-6 10 -10 0q-12 -6 -10 -20zM112 14q10 -4 14 4q-4 8 -14 4z"/>';
const nem = `<button type="button" class="kn" id="kn" aria-label="ทักทายครูเนม"><span class="knb" id="knb">${SAY[0]}</span><span class="knj"><img src="img/nem-body.webp" alt="ภาพการ์ตูนครูเนมหมุนลูกโลกบนปลายนิ้ว" width="760" height="622"><span class="kna"><img src="img/nem-arm.webp" alt="" width="760" height="622"><svg viewBox="0 0 1140 933" aria-hidden="true"><defs><clipPath id="knc"><circle cx="963" cy="348" r="153"/></clipPath></defs>
  <circle cx="963" cy="348" r="153" fill="#3aa4f2" stroke="none"/><g clip-path="url(#knc)"><g transform="translate(810 348) scale(3.643) rotate(-12 42 0)"><g class="knl" fill="#74d957" stroke-width="3">${LAND}<g transform="translate(132 0)">${LAND}</g></g></g><path d="M1058 216A160 160 0 0 1 900 500A190 190 0 0 0 1058 216Z" fill="#0b4a94" opacity=".22" stroke="none"/><path d="M858 288q24 -52 76 -68" stroke="#fff" stroke-width="20"/></g><circle cx="963" cy="348" r="153" stroke-width="14"/></svg></span></span></button>`;
/* แถบเลขหน่วย 1–7 ใช้ร่วมกันในหน้าฉาก 3 มิติและคลังภาพ */
const strip = (href, on) => `<nav class="us" aria-label="เลือกหน่วย">${U.map(u => `<a href="${href(u.n)}" data-u="${u.n}" style="--uc:${u.c}" class="${on === u.n ? 'on' : ''}"${on === u.n ? ' aria-current="page"' : ''} aria-label="หน่วยที่ ${u.n} ${u.t}"><b>${u.n}</b><span>${u.t}</span></a>`).join('')}</nav>`;
const band = (u, small, link) => `<div class="ub"><i>${u.n}</i><div><small>หน่วยที่ ${u.n}</small><h2>${u.t}</h2><p>${small}</p></div>${link}</div>`;
const VIEW2UNIT = { external: 3, agent: 3, volcano: 2, rocks: 2 };
const LAB2UNIT = {}; U.forEach(u => u.s.forEach(s => { const m = s.h.match(/#\/lab\/(\w+)/); if (m && !LAB2UNIT[m[1]]) LAB2UNIT[m[1]] = u.n; }));
const OLD = { earth: 1, internal: 2, external: 3, climate: 4, hydro: 5, bio: 6, hazard: 7 };
function unitOf(t) {
  if (t.v === 'u' || t.v === 'sheet' || t.v === 'know') return +t.a;
  if (t.v === 'unit') return OLD[t.a];
  if (t.v === 'lab') return LAB2UNIT[t.a];
  if (t.v === 'climate') return t.a === 'u3' ? 5 : t.a === 'u7' ? 6 : 4;
  return VIEW2UNIT[t.v];
}
/* ชิ้นส่วนหน้าบทแบบ ม.2 */
const see = (k, t = 'ดู') => `<button type="button" class="cb" data-view="${k}">${ic('eye')}<span>${t}</span></button>`;
const get = (k, t = 'โหลด PDF') => `<button type="button" class="cb y" data-pdf="${k}">${ic('down')}<span>${t}</span></button>`;
const WAIT = '<span class="cwait">รอเติม</span>';
const SC16 = new Set(U.filter(u => u.n < 7).flatMap(u => u.s.map(s => s.h))).size;
const cHas = c => { const k = c.topics.filter(x => x.u || x.p).length, w = c.topics.length - k, m = c.media ? c.media.length : SC16; return [k ? `ใบความรู้ ${k} เรื่อง` : '', `สื่อ ${m} ชิ้น`].filter(Boolean).join(' · ') + `<br>ใบงาน ${wk(c.n).s.length} ใบ พร้อมเฉลย` + (w ? `<br>รอเติมใบความรู้ ${w} เรื่อง` : ''); };
const ccard = c => `<a class="cp" style="--uc:${c.c}" href="#/u/c${c.n}"><img src="${c.i}" alt="" loading="lazy"><div><small>บทที่ ${c.n}</small><h3>${c.t}</h3><p>${cHas(c)}</p><span class="cb y">เข้าบทเรียน</span></div></a>`;
const shelf = c => { const N = cpg(c).length; return `<div class="cshr" style="--uc:${c.c}"><h3><small>บทที่ ${c.n}</small>${c.t}</h3><div>${N ? `<button type="button" class="bk1" data-view="c${c.n}"><span>ใบความรู้</span><b>${N} หน้า</b></button>` : `<i class="cw1">ใบความรู้<b>รอเติม</b></i>`}<button type="button" class="bk1" data-view="w${c.n}"><span>ใบงาน</span><b>${wk(c.n).s.length} ใบ</b></button><button type="button" class="bk1 lk" data-key="w-${c.n}"><span>เฉลย</span><b>ใช้รหัส</b></button></div></div>`; };
const wkey = (k, t, d) => `<div class="cslot has"><b>${ic('lock')}${t}</b><p>${d}</p><div class="c2b"><button type="button" class="cb" data-key="${k}" aria-label="ดู${t}">${ic('eye')}<span>ดู</span></button><button type="button" class="cb y" data-key="${k}" data-dl="1" aria-label="โหลด PDF ${t}">${ic('down')}<span>โหลด PDF</span></button></div></div>`;
const wset = (k, t, d) => `<div class="cslot has"><b>${ic('doc')}${t}</b><p>${d}</p><div class="c2b">${see(k)}${get(k)}</div></div>`;
function topic(c, x, i) {
  const u = x.u && unit(x.u), k = `c${c.n}.${i + 1}`, t = tname(x);
  if (!u && !x.p) return `<div class="ct wait"><div class="ctc"><i>${i + 1}</i><b>${t}</b></div>${WAIT}</div>`;
  const im = `<img src="${u ? `art/cov-${u.n}.webp` : x.i}" alt="" loading="lazy"><i>${i + 1}</i><b>${t}${u ? `<small>${u.d}</small>` : ''}</b>`;
  return `<div class="ct">${u ? `<a class="ctc" href="#/u/${u.n}">${im}</a>` : `<button type="button" class="ctc" data-view="${k}" aria-label="ดูใบความรู้ ${t}">${im}</button>`}<div class="c2b">${see(k)}${get(k)}${u ? `<a class="cb" href="#/u/${u.n}">${ic('cube')}<span>ฉาก 3 มิติ ${u.s.length}</span></a>` : ''}</div></div>`;
}
const scene = s => `<a class="gs" href="${s.h}"><span class="gsi"><img src="${s.i}" alt="" loading="lazy"></span><b>${s.t}</b></a>`;

/* สไลด์สอนแยกตามบทในหนังสือ (คนละเลขกับหน่วยของเว็บ) us = หน่วยของเว็บที่เกี่ยวข้อง ch = บทเรียนของเว็บที่ใช้สไลด์ชุดนี้ */
const DECKS = [
  { n: 1, t: 'แผนที่และเครื่องมือทางภูมิศาสตร์', d: 'แผนที่ เส้นชั้นความสูง เข็มทิศ ลูกโลก พิกัด RS GPS GIS', p: 80, img: 'art/ch-1.webp', us: [], ch: [1], lock: '1ENvfidVZldTwpZ+mZX4Tg==' },
  { n: 2, t: 'ปฏิสัมพันธ์เชิงภูมิศาสตร์', d: 'โครงสร้างโลก แผ่นเปลือกโลก หิน ภูเขาไฟ แผ่นดินไหว แม่น้ำ ถ้ำ ชายฝั่ง ลม และธารน้ำแข็ง', p: 175, img: 'art/cov-3.webp', us: [1, 2, 3], ch: [2, 5], lock: 'R0uq8n+oNC/nEKHmt85Z2w==' },
  { n: 3, t: 'ภูมิอากาศ สิ่งแวดล้อม และภัยพิบัติ', d: 'บรรยากาศ ลมและฝน เขตภูมิอากาศ โลกร้อน ทรัพยากร ภัยธรรมชาติ และการจัดการภัย', p: 81, img: 'art/cov-4.webp', us: [4, 6, 7], ch: [2, 5, 6], lock: 'ITy7OET+trLnEctBrJVJcQ==' },
  { n: 4, t: 'ภูมิศาสตร์มนุษย์', d: 'ประชากร การย้ายถิ่น วัฒนธรรม ถิ่นฐานและเมือง เศรษฐกิจ และการพัฒนา', p: 65, img: 'art/ch-3.webp', us: [], ch: [3, 4, 6], lock: 'S0ykFVtldYQ7Cak8GgjI1A==' },
];
/* ข้อสอบโอลิมปิก: ข้อมูลอยู่ใน exams.js หน้านี้พาไปโหลดไฟล์จริงที่คลังข้อสอบของ สอวน. */
const EX = window.GEO_EXAMS, EXN = EX.reduce((s, r) => s + r.y.length, 0), nb = x => `<span class="nb">${x}</span>`;
const exMap = r => `<ul class="exm">${r.map(([a, b, t, u]) => { const k = b - a + 1; return `<li><span class="exq">${nb(`ข้อ ${a}–${b}`)}</span><span class="ext"><b>${t}</b><i style="width:${Math.round(k / 28 * 100)}%"></i></span><span class="exk">${nb(`${k} ข้อ`)}</span>${u ? `<span class="exu">${u.map(n => `<a href="#/u/${n}" aria-label="เรียนหน่วยที่ ${n} ${unit(n).t}">หน่วย ${n}</a>`).join('')}</span>` : ''}</li>`; }).join('')}</ul>`;
const exParts = r => `<ul class="exp">${r.map(x => `<li><b>${x[0]}</b><span>${x[1]}</span></li>`).join('')}</ul>`;
const exKeys = x => `<div class="exa"><p>${ic('lock')}<b>เฉลยพร้อมคำอธิบาย</b><small>สำหรับครู</small></p><ul>${x.keys.map(([k, t, n]) => `<li><span><b>${t}</b><small>${n} หน้า</small></span><button type="button" data-key="${k}" aria-label="ดู${t} ปี ${x.n}">${ic('eye')}<span>ดู</span></button><button type="button" data-key="${k}" data-dl="1" aria-label="โหลด PDF ${t} ปี ${x.n}">${ic('down')}<span>PDF</span></button></li>`).join('')}</ul></div>`;
const exCard = x => `<article class="exc"><div class="exy"><small>พ.ศ.</small><b>${x.n}</b></div><div class="exd"><h3>${x.t}</h3>${x.d ? `<p>${x.d}</p>` : ''}<a class="exl" href="https://www.posn.or.th/examinations/${x.id}/" target="_blank" rel="noopener" aria-label="โหลดข้อสอบ ${x.t} ปี ${x.n} ที่เว็บ สอวน.">${ic('down')}<span>โหลดที่เว็บ สอวน.</span></a></div>${x.map ? `<details><summary>ข้อไหนออกเรื่องอะไร</summary>${exMap(x.map)}</details>` : x.parts ? `<details><summary>ในชุดมีข้อสอบอะไรบ้าง</summary>${exParts(x.parts)}</details>` : ''}${x.keys ? exKeys(x) : ''}</article>`;
/* เฉลยข้อสอบโอลิมปิก: กรอกรหัสครั้งเดียวเปิดได้ทุกชุดจนกว่าจะปิดหน้า รหัสไม่ถูกเก็บไว้ในเว็บ */
const EXKEY = (() => {
  let key = null; const urls = {}, bytes = t => Uint8Array.from(atob(t), x => x.charCodeAt(0));
  const get = f => fetch(`x/${f}.bin`).then(r => { if (!r.ok) throw new Error('load'); return r.arrayBuffer(); });
  const open = (b, k) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, k, b.slice(12));
  const find = k => { if (/^w-/.test(k)) return k === 'w-all' ? 'เฉลยใบงาน ม.5 ทั้งเล่ม' : `เฉลยใบงาน ม.5 บทที่ ${k.slice(2)}`; for (const r of EX) for (const x of r.y) for (const q of x.keys || []) if (q[0] === k) return `${q[1]} ${r.s} ปี ${x.n}`; };
  async function pages(k, kk) {
    if (urls[k]) return urls[k];
    const buf = await open(await get(k), kk), len = new DataView(buf).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len)));
    let at = 4 + len; return (urls[k] = h.map(([w, hh, n]) => { const u = URL.createObjectURL(new Blob([new Uint8Array(buf, at, n)], { type: 'image/webp' })); at += n; return { u, r: `${w}/${hh}` }; }));
  }
  async function run(k, dl, kk) {
    if (dl) { const d = await open(await get(k + 'p'), kk); key = kk; return () => classnPdf.save({ filename: find(k).replace(/\s+/g, '_') + '.pdf', data: new Blob([d], { type: 'application/pdf' }) }); }
    const p = await pages(k, kk); key = kk; return () => classnView.open(find(k), p.map(x => x.u), p.map(x => x.r));
  }
  function ask(k, dl) {
    const d = document.createElement('dialog'); d.className = 'exd-pin'; d.setAttribute('aria-labelledby', 'exPinL');
    d.innerHTML = `<form class="gpin" method="dialog"><label for="exPin" id="exPinL">กรอกรหัสเพื่อ${dl ? 'โหลด' : 'เปิด'} ${find(k).split(/(?= รอบที่| ระดับ| ปี | บทที่ | ทั้งเล่ม)/).map(x => nb(x.trim())).join(' ')}</label><input id="exPin" type="password" inputmode="numeric" maxlength="6" autocomplete="off"><button type="submit">${dl ? 'โหลด PDF' : 'เปิดเฉลย'}</button><button type="button" class="c">ยกเลิก</button><p role="status"></p></form>`;
    document.body.append(d); const p = d.querySelector('input'), b = d.querySelector('[type=submit]'), m = d.querySelector('p');
    d.onclose = () => d.remove(); d.querySelector('.c').onclick = () => d.close();
    d.querySelector('form').onsubmit = async e => {
      e.preventDefault(); if (!p.value || b.disabled) return; b.disabled = true; m.textContent = 'กำลังเปิด รอสักครู่';
      try {
        const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(p.value), 'PBKDF2', false, ['deriveKey']);
        const kk = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: bytes(window.GEO_EXAM_LOCK), iterations: 600000, hash: 'SHA-256' }, raw, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
        const f = await run(k, dl, kk); if (!d.isConnected) return; d.close(); f();
      } catch (x) { b.disabled = false; m.textContent = x.name === 'OperationError' ? 'รหัสไม่ถูกต้อง ลองใหม่อีกครั้ง' : 'เปิดไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่'; p.value = ''; p.focus(); }
    };
    d.showModal(); p.focus();
  }
  async function press(b) {
    const k = b.dataset.key, dl = !!b.dataset.dl; if (!key) return ask(k, dl); if (b.disabled) return;
    const s = b.querySelector('span'), was = s.textContent; b.disabled = true; s.textContent = 'รอสักครู่';
    try { (await run(k, dl, key))(); s.textContent = was; } catch (e) { s.textContent = 'ลองอีกครั้ง'; setTimeout(() => { s.textContent = was; }, 3500); }
    b.disabled = false;
  }
  return { press };
})();
const deckCard = c => `<section class="gsl"><img src="${c.img}" alt="" loading="lazy"><div><small>สไลด์บทที่ ${c.n} · ${c.p} หน้า · ใช้กับบทเรียน ${c.ch.join(', ')}</small><h3>${c.t}</h3><p>${c.d}</p><div class="gb"><a class="b1" href="#/slides/${c.n}">เปิดสไลด์</a><a class="b2" href="#/slides/${c.n}/pdf">โหลด PDF</a></div></div></section>`;
window.GEO = {
  hist: [], y: 0,
  side(t) {
    const cu = unitOf(t), li = (h, k, th, on, em) => `<li><a href="${h}" class="${on ? 'on' : ''}"${on ? ' aria-current="page"' : ''}>${ic(k)}<span>${th}</span>${em ? `<em>${em}</em>` : ''}</a></li>`;
    return `<ul>${li('#/', 'home', 'หน้าหลัก', t.v === 'home')}${li('#/sheets', 'sheet', 'ชีสสอนทุกหน่วย', t.v === 'sheets', '7')}${li('#/slides', 'board', 'สไลด์สอน', t.v === 'slides')}${li('#/exams', 'doc', 'ข้อสอบโอลิมปิก', t.v === 'exams', String(EXN))}${li('#/labs', 'cube', 'ฉาก 3 มิติทั้งหมด', t.v === 'labs')}${li('#/know', 'pic', 'คลังภาพความรู้', t.v === 'know')}</ul>
     <h3>6 บทเรียน</h3><ul class="su">${CH.map(c => `<li><a href="#/u/c${c.n}" style="--uc:${c.c}" class="${t.v === 'u' && t.a === 'c' + c.n ? 'on' : ''}"><i>${c.n}</i><span>${c.t}</span></a></li>`).join('')}</ul>
     <h3>ชีสสอน 7 หน่วย</h3><ul class="su">${U.map(u => `<li><a href="#/u/${u.n}" style="--uc:${u.c}" class="${cu === u.n ? 'on' : ''}"><i>${u.n}</i><span>${u.t}</span></a></li>`).join('')}</ul>
     <h3>เครื่องมือช่วยเรียน</h3><ul>${li('#/library', 'land', 'รายละเอียดภูมิลักษณ์', t.v === 'library')}${TOOLS.slice(1).map(x => li(x[0], x[1], x[2], '#/' + t.v === x[0])).join('')}</ul>
     <h3>สำหรับครู</h3><ul>${li('#/teacher', 'board', 'โหมดนำเสนอ', t.v === 'teacher')}${li('#/map', 'tree', 'แผนผังบทเรียน', t.v === 'map')}${li('#/recent', 'clock', 'ที่เปิดล่าสุด', t.v === 'recent')}</ul>
     <div class="credit"><span class="slb"><img src="img/school-logo.png" alt="ตราโรงเรียนสักงามวิทยา" width="213" height="264"></span><b>จัดทำโดยครูเนม</b><small>ประกอบการสอน ภูมิศาสตร์ตอนปลาย</small></div>`;
  },
  crumbs(t) {
    const n = unitOf(t), u = unit(n), a = ['<a href="#/">หน้าหลัก</a>'], c = t.v === 'u' && /^c/.test(t.a) ? chap(t.a.slice(1)) : null, uc = u && chOf(n);
    if (c) return a.concat(`<b>บทที่ ${c.n} ${c.t}</b>`).join('<i>›</i>');
    if (uc && ['u', 'sheet', 'lab'].includes(t.v)) a.push(`<a href="#/u/c${uc.n}">บทที่ ${uc.n}</a>`);
    if (t.v === 'sheets') a.push('<b>ชีสสอน</b>'); else if (t.v === 'exams') a.push('<b>ข้อสอบโอลิมปิก</b>'); else if (t.v === 'slides') a.push(t.a ? `<a href="#/slides">สไลด์สอน</a><i>›</i><b>บทที่ ${+t.a}</b>` : '<b>สไลด์สอน</b>'); else if (t.v === 'labs') a.push('<b>ฉาก 3 มิติ</b>'); else if (t.v === 'know') a.push(u ? `<a href="#/know">คลังภาพความรู้</a><i>›</i><b>หน่วยที่ ${n} ${u.t}</b>` : '<b>คลังภาพความรู้</b>');
    else if (u) a.push(t.v === 'u' ? `<b>หน่วยที่ ${n} ${u.t}</b>` : `<a href="#/u/${n}">หน่วยที่ ${n} ${u.t}</a>`);
    if (t.v === 'sheet') a.push('<b>ชีสสอน</b>');
    return ['u', 'slides', 'exams', 'sheet', 'sheets', 'lab', 'labs', 'know', 'home'].includes(t.v) ? (t.v === 'home' ? '' : a.join('<i>›</i>')) : null;
  },
  home() {
    return `<div class="gh"><section class="ghero"><img src="art/poster.webp" alt="ภาพวาดภูเขา ภูเขาไฟ แม่น้ำ และทะเล" width="2200" height="817"><div class="ghx"><h1>ภูมิศาสตร์ ม.5</h1><p>GeoLab 3D กับครูเนม เรียน 6 บท ด้วยฉาก 3 มิติและใบความรู้ภาพวาด</p><div class="gb"><a class="b1" href="#gchap">เลือกบทเรียน</a><a class="b2" href="#glib">คลังใบงาน</a></div></div>${nem}</section>
    <a class="ctip" href="#/lab/river"><svg viewBox="0 0 120 94" aria-hidden="true"><g class="cw" fill="none" stroke="#43342c" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"><path fill="#fffaf0" d="M34 70q-16-4-10-20q-8-18 12-20q6-16 24-8q20-10 26 8q18 4 10 20q8 16-10 20z"/><path d="M42 72v10M78 72v10"/><path fill="#f6d9bd" d="M44 44q0-16 17-16t17 16q0 18-17 18t-17-18z"/><path d="M55 53q6 5 12 0"/></g><g fill="#43342c"><circle cx="53" cy="45" r="3.4"/><circle cx="69" cy="45" r="3.4"/></g><g fill="#ff9d97"><circle cx="48" cy="51" r="3"/><circle cx="74" cy="51" r="3"/></g></svg><span><b>กดปุ่มซูมดูทีละขั้น</b><span>ทุกฉากมีปุ่มสีเหลือง พาเข้าไปดูใกล้ ๆ ว่าเกิดอะไรขึ้น</span></span></a>
    <section class="cst" id="gchap"><h2>เลือกบทเรียน</h2><p>6 บท กดเข้าไปเรียนทีละบท</p><div class="cpg">${CH.map(ccard).join('')}</div></section>
    <section class="clib" id="glib"><h2>คลังใบงานภูมิศาสตร์</h2><p>ใบความรู้ ใบงาน และเฉลย แยกตามบท</p>
      <div class="cbooks"><div class="cbook"><img src="${pg('k1', 1)}" alt="หน้าแรกของใบความรู้" loading="lazy"><div><h3>ใบความรู้ทั้งเล่ม</h3><p>${CH.length} บท ${CH.reduce((s, c) => s + cpg(c).length, 0)} หน้า</p>${see('all', 'ดูทั้งเล่ม')}${get('all', 'โหลดทั้งเล่ม')}</div></div>${wset('w', 'ใบงานทั้งเล่ม', `6 บท ${WN} ใบ ${WK.p} หน้า`)}${wkey('w-all', 'เฉลยทั้งเล่ม', `สำหรับครู ใช้รหัส ${WK.k} หน้า`)}</div>
      <div class="cshelf">${CH.map(shelf).join('')}</div><a class="cb call" href="#/sheets">${ic('sheet')}<span>ชีสสอนแยก 7 หน่วยแบบเดิม</span></a></section>
    <h2>สไลด์สอน</h2>${DECKS.map(deckCard).join('')}
    <h2>ข้อสอบโอลิมปิก</h2><section class="exh"><div><h3>ข้อสอบภูมิศาสตร์โอลิมปิก สอวน.</h3><p>${EXN} ชุด แยกตามรอบและปี พร้อมสรุปว่าข้อไหนออกเรื่องอะไร</p></div><div class="exr">${EX.map(r => `<a href="#/exams?r=${r.k}" style="--uc:${r.c}"><b>${r.s}</b><small>${r.y.length} ปี</small></a>`).join('')}</div></section>
    <h2>คลังความรู้</h2><div class="gt">${TOOLS.map(x => `<a href="${x[0]}">${ic(x[1])}<b>${x[2]}</b><small>${x[3]}</small></a>`).join('')}</div>
    <section class="gcr"><img src="img/teacher.png" alt="ภาพการ์ตูนครูเนม"><div><b>จัดทำโดยครูเนม</b><p>กลุ่มสาระสังคมศึกษา ศาสนา และวัฒนธรรม<br>โรงเรียนสักงามวิทยา</p><a href="#/teacher">เปิดโหมดนำเสนอสำหรับครู</a></div></section></div>`;
  },
  /* หน้าบท: ใบความรู้ สื่อ 3 มิติ ใบงานและเฉลย */
  chapter(n) {
    const c = chap(n); if (!c) return this.home();
    const N = cpg(c).length, a = chap(c.n - 1), b = chap(c.n + 1);
    return `<div class="gh cc" style="--uc:${c.c}"><section class="chd"><div><a class="cbk" href="#/">‹ ทุกบทเรียน</a><p><b>บทที่ ${c.n}</b> ภูมิศาสตร์ ม.5</p><h1>${c.t}</h1><p>${c.d}</p></div><img src="${c.i}" alt=""></section>
    ${c.media ? '' : `<a class="cb3" href="#/labs"><img src="art/sc-collide.webp" alt="" loading="lazy"><span><b>ฉาก 3 มิติ ${SC16} ฉาก</b>แผ่นธรณีภาค ภูเขาไฟ แม่น้ำ ถ้ำ ธารน้ำแข็ง ลม และกระแสน้ำ</span><em class="cb y">เปิดฉาก</em></a>`}
    <section class="cls"><div class="clh"><h2>ใบความรู้</h2>${N ? `<div class="c2b">${see('c' + c.n, 'ดูทั้งบท')}${get('c' + c.n, 'โหลด PDF ทั้งบท')}</div>` : ''}</div><div class="ctg">${c.topics.map((x, i) => topic(c, x, i)).join('')}</div></section>
    ${c.media ? `<section class="cls"><div class="clh"><h2>${c.n === 1 ? 'สื่อแผนที่' : 'สื่อ 3 มิติ'}</h2></div><div class="gsg">${c.media.map(scene).join('')}</div></section>` : ''}
    ${(x => x.length ? `<section class="cls"><div class="clh"><h2>สไลด์สอน</h2></div>${x.map(deckCard).join('')}</section>` : '')(DECKS.filter(d => d.ch.includes(c.n)))}
    ${c.more ? `<section class="cls"><div class="clh"><h2>เรียนเพิ่ม</h2></div><div class="c2b">${c.more.map(x => `<a class="cb" href="${x[0]}">${x[1]}</a>`).join('')}</div></section>` : ''}
    <section class="cls"><div class="clh"><h2>ใบงานและเฉลย</h2></div><div class="cgates">${wset('w' + c.n, 'ใบงานทั้งบท', `${wk(c.n).s.length} ใบ ใบละ 20 คะแนน`)}${wkey('w-' + c.n, 'เฉลยใบงาน', `สำหรับครู ใช้รหัส ${wk(c.n).k} หน้า`)}</div><ol class="wls">${wk(c.n).s.map((x, i) => `<li><button type="button" class="wl" data-view="w${c.n}.${i + 1}"><i>${i + 1}</i><span>${x}</span></button><button type="button" class="cb y" data-pdf="w${c.n}.${i + 1}" aria-label="โหลด PDF ใบที่ ${i + 1} ${x}">${ic('down')}<span>PDF</span></button></li>`).join('')}</ol></section>
    <nav class="un">${a ? `<a href="#/u/c${a.n}" style="--uc:${a.c}"><small>บทก่อนหน้า</small><b>${a.n}. ${a.t}</b></a>` : '<span></span>'}${b ? `<a class="nx" href="#/u/c${b.n}" style="--uc:${b.c}"><small>บทถัดไป</small><b>${b.n}. ${b.t}</b></a>` : ''}</nav></div>`;
  },
  unit(n) {
    if (/^c/.test(n)) return this.chapter(n.slice(1));
    const u = unit(n); if (!u) return this.home();
    const a = unit(u.n - 1), b = unit(u.n + 1), main = u.toc.filter(x => x[0] === 1 && !/ทบทวน|ชวนคิด|เฉลย/.test(x[1]));
    return `<div class="gh" style="--uc:${u.c}"><section class="uh"><img src="art/cov-${u.n}.webp" alt=""><div><span>บทที่ ${chOf(u.n).n} · ชีสหน่วยที่ ${u.n}</span><h1>${u.t}</h1><p>${u.d}</p><div class="gb"><a class="b1" href="#/sheet/${u.n}">เปิดชีสสอน ${u.p} หน้า</a>${pdf(u.n, 'b2')}<a class="b2" href="${u.more}">เนื้อหาละเอียด</a>${DECKS.filter(c => c.us.includes(u.n)).map(c => `<a class="b2" href="#/slides/${c.n}">สไลด์สอน บทที่ ${c.n}</a>`).join('')}</div></div></section>
    <h2>ดูฉาก 3 มิติ</h2><div class="gsg">${u.s.map(scene).join('')}</div>
    <h2>อ่านชีสสอน</h2><div class="ush"><a class="ust" href="#/sheet/${u.n}"><img src="sheets/${u.n}-t.webp" alt="หน้าแรกของชีสหน่วยที่ ${u.n}" loading="lazy"></a><ul>${main.map(x => `<li><a href="#/sheet/${u.n}?p=${x[2]}"><span>${x[1]}</span><b>หน้า ${x[2]}</b></a></li>`).join('')}<li class="rv"><a href="#/sheet/${u.n}?p=${(u.toc.find(x => /ทบทวน/.test(x[1])) || [0, 0, 1])[2]}"><span>ข้อสอบทบทวน</span><b>หน้า ${(u.toc.find(x => /ทบทวน/.test(x[1])) || [0, 0, 1])[2]}</b></a></li></ul></div>
    <nav class="un">${a ? `<a href="#/u/${a.n}" style="--uc:${a.c}"><small>หน่วยก่อนหน้า</small><b>${a.n}. ${a.t}</b></a>` : '<span></span>'}${b ? `<a class="nx" href="#/u/${b.n}" style="--uc:${b.c}"><small>หน่วยถัดไป</small><b>${b.n}. ${b.t}</b></a>` : ''}</nav></div>`;
  },
  exams() {
    return `<div class="gh"><h1>ข้อสอบภูมิศาสตร์โอลิมปิก</h1><p class="glead">ข้อสอบจริงของมูลนิธิ สอวน. ${EXN} ชุด แยกตามรอบสอบ แล้วเรียงจากปีล่าสุด</p>
      <nav class="exn" aria-label="เลือกรอบสอบ">${EX.map(r => `<button type="button" data-ex="${r.k}" style="--uc:${r.c}"><b>${r.s}</b><small>${r.y.length} ปี</small></button>`).join('')}</nav>
      <p class="exi">กดโหลดแล้วจะไปที่คลังข้อสอบของ สอวน. ให้เลือกว่าเราเป็นใครและจะเอาไปทำอะไร แล้วกดดาวน์โหลดไฟล์</p>
      ${EX.map(r => `<section class="exs" id="ex-${r.k}" style="--uc:${r.c}"><div class="exb"><h2>${r.t}</h2><p>${r.d}</p></div>${r.y.map(exCard).join('')}${r.no ? `<p class="exo">${r.no}</p>` : ''}</section>`).join('')}
      <p class="exo">ข้อสอบเป็นลิขสิทธิ์ของมูลนิธิ สอวน. หน้านี้รวมลิงก์ไปยังต้นฉบับ ส่วนการแบ่งเรื่องตามเลขข้อเป็นการสรุปโดยประมาณเพื่อช่วยอ่านสอบ เฉลยจัดทำเพื่อใช้สอน ไม่ใช่เฉลยทางการของ สอวน. เปิดได้เมื่อมีรหัสของครู</p></div>`;
  },
  labs() {
    return `<div class="gh"><h1>ฉาก 3 มิติ</h1><p class="glead">เรียงตามหน่วยในชีสสอน หน่วยที่ 1–6 อยู่ในบทที่ 2 หน่วยที่ 7 อยู่ในบทที่ 5 แตะเลขหน่วยเพื่อข้ามไป</p>${strip(n => '#/labs?u=' + n)}
    ${U.map(u => `<section class="lu" id="lu${u.n}" style="--uc:${u.c}">${band(u, `${u.s.length} ฉาก`, `<a href="#/u/${u.n}">หน้าหน่วย</a>`)}<div class="gsg">${u.s.map((s, i) => `<a class="gs" href="${s.h}"><span class="gsi"><img src="${s.i}" alt="" loading="lazy"><i>${u.n}.${i + 1}</i></span><b>${s.t}</b></a>`).join('')}</div></section>`).join('')}</div>`;
  },
  know(n) {
    const u = unit(n);
    if (!u) return `<div class="gh"><h1>คลังภาพความรู้</h1><p class="glead">ภาพวาดพร้อมคำอธิบายสั้น ${KT} ภาพ แบ่งตามหน่วยการเรียน</p>
      <div class="kl">${U.map(x => `<a href="#/know/${x.n}" style="--uc:${x.c}"><img src="art/cov-${x.n}.webp" alt="" loading="lazy"><span><small>หน่วยที่ ${x.n}</small><b>${x.t}</b><em>${KN[x.n].length} เรื่อง · ${KN[x.n].reduce((s, t) => s + t.x.length, 0)} ภาพ</em></span></a>`).join('')}</div>
      <h2>เครื่องมือช่วยเรียน</h2><div class="gt"><a href="#/library">${ic('land')}<b>รายละเอียดภูมิลักษณ์</b><small>56 รายการ</small></a>${TOOLS.slice(1).map(x => `<a href="${x[0]}">${ic(x[1])}<b>${x[2]}</b><small>${x[3]}</small></a>`).join('')}</div></div>`;
    const T = KN[u.n];
    return `<div class="gh" style="--uc:${u.c}"><h1 class="kh">คลังภาพความรู้</h1>${strip(n => '#/know/' + n, u.n)}${band(u, `${T.length} เรื่อง · ${T.reduce((s, t) => s + t.x.length, 0)} ภาพ`, `<a href="#/u/${u.n}">หน้าหน่วย</a>`)}
      <nav class="kt" aria-label="เลือกเรื่อง">${T.map((t, i) => `<button type="button" data-j="kk${i}"><b>${i + 1}</b>${t.t}</button>`).join('')}</nav>
      ${T.map((t, i) => `<section class="kk" id="kk${i}"><div class="kkh"><h3><i>${i + 1}</i>${t.t}</h3><div>${t.h ? `<a href="${t.h}">${ic('cube')}${/^#\/(lab|volcano|rocks)/.test(t.h) ? 'ฉาก 3 มิติ' : 'บทเรียน'}</a>` : ''}<a href="#/sheet/${u.n}?p=${t.p}">${ic('sheet')}ชีสหน้า ${t.p}</a></div></div>
        <div class="kg">${t.x.map((x, k) => `<figure><span role="img" aria-label="ภาพวาด ${x[0].replace(/^\d[กข]?\s/, '')}" style="background-image:url(know/${t.f});background-size:${t.c * 100}% ${t.r * 100}%;background-position:${t.c > 1 ? k % t.c / (t.c - 1) * 100 : 0}% ${t.r > 1 ? Math.floor(k / t.c) / (t.r - 1) * 100 : 0}%"></span><figcaption><b>${x[0]}</b><small>${x[1]}</small><p>${x[2]}</p></figcaption></figure>`).join('')}</div></section>`).join('')}
      <nav class="un">${unit(u.n - 1) ? `<a href="#/know/${u.n - 1}" style="--uc:${unit(u.n - 1).c}"><small>หน่วยก่อนหน้า</small><b>${u.n - 1}. ${unit(u.n - 1).t}</b></a>` : '<span></span>'}${unit(u.n + 1) ? `<a class="nx" href="#/know/${u.n + 1}" style="--uc:${unit(u.n + 1).c}"><small>หน่วยถัดไป</small><b>${u.n + 1}. ${unit(u.n + 1).t}</b></a>` : ''}</nav></div>`;
  },
  sheets() {
    return `<div class="gh"><h1>ชีสสอนทุกหน่วย</h1><p class="glead">สรุปภาพวาดลายมือ รวม ${U.reduce((s, u) => s + u.p, 0)} หน้า หน่วยที่ 1–6 อยู่ในบทที่ 2 หน่วยที่ 7 อยู่ในบทที่ 5 แตะหน่วยเพื่อเปิดอ่าน</p><p class="shd"><a class="dl" href="${FOLDER}" target="_blank" rel="noopener">${ic('down')}ไฟล์ต้นฉบับทุกหน่วยบน Google Drive</a></p><div class="shg">${U.map(u => `<article style="--uc:${u.c}"><a href="#/sheet/${u.n}"><img src="sheets/${u.n}-t.webp" alt="" loading="lazy"><span><i>${u.n}</i><b>${u.t}</b><small>${u.p} หน้า</small></span></a><div class="shb"><a class="dl vw" href="#/sheet/${u.n}" aria-label="ดูชีสหน่วยที่ ${u.n} บนหน้าเว็บ">${ic('eye')}<span>ดู</span></a>${pdf(u.n, 'dl')}</div></article>`).join('')}</div></div>`;
  },
  sheet(el, t) {
    const u = unit(t.a) || U[0], n = u.n;
    el.innerHTML = `<div class="gh sv" style="--uc:${u.c}"><div class="svh"><div class="svb"><a class="bk" href="#/u/${n}">กลับหน่วยที่ ${n}</a>${pdf(n, 'dl')}</div><h1>ชีสสอน ${u.t}</h1>
      <div class="svt"><button type="button" id="svX" class="svx"><svg class="gi" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg><span>${this.backText()}</span></button><button type="button" id="svPrev" aria-label="หน้าก่อนหน้า">ก่อนหน้า</button><label><span>ไปที่</span><select id="svGo" aria-label="เลือกหัวข้อ">${u.toc.map(x => `<option value="${x[2]}">${x[0] === 2 ? '\u2003' : ''}${x[1]} · หน้า ${x[2]}</option>`).join('')}</select></label><output id="svN">1 / ${u.p}</output><button type="button" id="svNext" aria-label="หน้าถัดไป">ถัดไป</button></div></div>
      <div class="svp">${Array.from({ length: u.p }, (_, i) => `<button type="button" class="pgx" id="pg${i + 1}" data-i="${i + 1}" aria-label="ขยายหน้า ${i + 1}"><img src="${pg(n, i + 1)}" width="1191" height="1684" alt="ชีสหน่วยที่ ${n} หน้า ${i + 1}: ${u.toc.filter(x => x[2] === i + 1).map(x => x[1]).join(', ') || 'เนื้อหาต่อเนื่อง'}" loading="${i < 2 ? 'eager' : 'lazy'}"></button>`).join('')}</div>
      <nav class="un">${unit(n - 1) ? `<a href="#/sheet/${n - 1}" style="--uc:${unit(n - 1).c}"><small>ชีสก่อนหน้า</small><b>${unit(n - 1).t}</b></a>` : '<span></span>'}${unit(n + 1) ? `<a class="nx" href="#/sheet/${n + 1}" style="--uc:${unit(n + 1).c}"><small>ชีสถัดไป</small><b>${unit(n + 1).t}</b></a>` : ''}</nav></div>`;
    const $ = i => document.getElementById(i), sel = $('svGo'); let cur = 1;
    const go = (p, smooth) => { p = Math.max(1, Math.min(u.p, p)); const e = $('pg' + p); if (e) { scrollTo({ top: e.getBoundingClientRect().top + scrollY - off(), behavior: smooth && !matchMedia('(prefers-reduced-motion:reduce)').matches ? 'smooth' : 'auto' }); } };
    const off = () => document.querySelector('.top').offsetHeight + document.querySelector('.svt').offsetHeight + 14;
    const mark = () => { cur = 1; document.querySelectorAll('.pgx').forEach(e => { if (e.getBoundingClientRect().top < innerHeight * .45) cur = +e.dataset.i; }); $('svN').textContent = `${cur} / ${u.p}`; $('svPrev').disabled = cur < 2; $('svNext').disabled = cur >= u.p; let k = 0; u.toc.forEach((x, i) => { if (x[2] <= cur) k = i; }); if (document.activeElement !== sel) sel.selectedIndex = k; };
    if (this.off) this.off();
    let q = 0; const on = () => { if (!q) q = requestAnimationFrame(() => { q = 0; if ($('svN')) mark(); }); };
    addEventListener('scroll', on, { passive: true }); this.off = () => { removeEventListener('scroll', on); this.off = null; };
    sel.onchange = () => { go(+sel.value); sel.blur(); }; $('svPrev').onclick = () => go(cur - 1, 1); $('svNext').onclick = () => go(cur + 1, 1);
    el.querySelector('.svp').onclick = e => { const b = e.target.closest('.pgx'); if (b) zoom(n, +b.dataset.i, u.p); };
    $('svX').onclick = () => { const l = this.last; if (l) { this.ret = l; location.hash = l.h; } else location.hash = '#/sheets'; };
    mark(); this.want = t.q && +t.q.p > 1 ? () => go(+t.q.p) : null;
  },
  /* ชีสจำหน้าที่กดเข้ามา เพื่อให้ปุ่มปิดพากลับไปที่เดิม */
  backText() {
    const l = this.last, v = l && l.v;
    return ['lab', 'volcano', 'rocks'].includes(v) ? 'ปิดชีส กลับไปดูฉาก 3 มิติ' : v === 'climate' ? 'ปิดชีส กลับไปบทเรียน' : v === 'know' ? 'ปิดชีส กลับไปคลังภาพ' : v === 'u' ? 'ปิดชีส กลับไปหน้าหน่วย' : v === 'home' ? 'ปิดชีส กลับหน้าหลัก' : 'ปิดชีส';
  },
  /* เรียกหลังวาดหน้าทุกครั้ง */
  after(t) {
    if (t.v !== 'slides' || !t.a || t.b) SLIDES.close();
    if (t.v !== 'sheet' && this.off) this.off();
    /* ปุ่มกลับบนแถบบน: จำเส้นทางที่เดินมา ถ้าเปิดลิงก์ตรงเข้ามาให้กลับหน้าแม่ */
    const h = location.hash || '#/', H = this.hist, p = this.cur;
    if (p && p.h !== h) {
      const i = H.map(x => x.h).lastIndexOf(h);
      if (this.ret) H.length = Math.max(i, 0); else if (i >= 0 && i === H.length - 1) H.pop(); else H.push({ h: p.h, y: this.y });
      if (H.length > 40) H.shift();
    }
    if (h === '#/') H.length = 0;
    if (t.v === 'lab' && !this.ret && (!p || p.h !== h)) scrollTo(0, 0);
    if (t.v === 'lab' && /[?&]zoom=1/.test(h)) { if (window.GEO_ZOOM) window.GEO_ZOOM('y0'); else window.GEO_ZOOM_WANT = true; }
    this.cur = { h }; this.y = 0;
    const bk = document.getElementById('hBack'); bk.hidden = t.v === 'home'; bk.setAttribute('aria-label', 'กลับหน้าก่อน'); bk.title = 'กลับหน้าก่อน';
    bk.onclick = () => {
      const l = H[H.length - 1], n = unitOf(t);
      if (l) { this.ret = l; location.hash = l.h; }
      else { this.ret = { h: t.v === 'know' && t.a ? '#/know' : ['lab', 'sheet', 'unit', 'climate', 'external', 'agent', 'volcano', 'rocks'].includes(t.v) && n ? '#/u/' + n : t.v === 'u' && n ? '#/u/c' + chOf(n).n : '#/', y: 0 }; location.hash = this.ret.h; }
    };
    if (t.v !== 'sheet') {
      this.last = { h: location.hash || '#/', v: t.v, y: 0 };
      if (this.ret && this.ret.h === this.last.h) { const y = this.ret.y; requestAnimationFrame(() => scrollTo(0, y)); }
    }
    if (t.v === 'sheet' && this.ret) { const y = this.ret.y; requestAnimationFrame(() => scrollTo(0, y)); }
    this.ret = null;
    clearInterval(this.talk); const kn = document.getElementById('kn');
    if (kn) {
      const b = document.getElementById('knb'); let i = 0;
      const say = () => { i = (i + 1) % SAY.length; b.textContent = SAY[i]; b.classList.remove('saying'); void b.offsetWidth; b.classList.add('saying'); };
      const start = () => { clearInterval(this.talk); if (!matchMedia('(prefers-reduced-motion:reduce)').matches) this.talk = setInterval(say, 4500); };
      kn.onclick = () => { say(); start(); kn.classList.remove('hop'); void kn.offsetWidth; kn.classList.add('hop'); }; start();
    }
    if (this.want) { const w = this.want; this.want = null; w(); requestAnimationFrame(w); }
    const z = document.getElementById('gz'); if (z) z.remove();
    const go = id => { const e = document.getElementById(id); if (e) e.scrollIntoView({ block: 'start' }); };
    if (t.v === 'labs' && t.q && t.q.u) go('lu' + t.q.u);
    if (t.v === 'exams') { if (t.q && t.q.r) go('ex-' + t.q.r); document.querySelector('.exn').onclick = e => { const b = e.target.closest('button'); if (b) go('ex-' + b.dataset.ex); }; }
    document.querySelectorAll('.exa,.cgates,.cbooks,.cshelf').forEach(a => { a.onclick = e => { const b = e.target.closest('[data-key]'); if (b) EXKEY.press(b); }; });
    if (t.v === 'know' && t.q && t.q.t) go('kk' + t.q.t);
    const kt = document.querySelector('.kt'); if (kt) kt.onclick = e => { const b = e.target.closest('button'); if (b) go(b.dataset.j); };
    const n = unitOf(t), u = unit(n), bar = document.getElementById('gbar');
    if (t.v === 'home' || t.v === 'u') { const h1 = document.querySelector('#page h1'); if (h1) document.title = h1.textContent.trim() + ' · GeoLab 3D'; }
    document.documentElement.style.setProperty('--now', u ? u.c : t.v === 'u' && chap(String(t.a).slice(1)) ? chap(String(t.a).slice(1)).c : '#1971C2');
    bar.innerHTML = [['#/', 'home', 'หน้าหลัก', t.v === 'home'], ['#/labs', 'cube', 'ฉาก 3 มิติ', t.v === 'labs' || t.v === 'lab'], ['#/sheets', 'sheet', 'ชีสสอน', t.v === 'sheets' || t.v === 'sheet'], ['#/know', 'pic', 'คลังความรู้', ['know', 'library', 'rocks', 'world', 'glossary'].includes(t.v)]]
      .map(x => `<a href="${x[0]}" class="${x[3] ? 'on' : ''}"${x[3] ? ' aria-current="page"' : ''}>${ic(x[1])}<span>${x[2]}</span></a>`).join('') + `<button type="button" id="gMore">${ic('more')}<span>เมนู</span></button>`;
    document.getElementById('gMore').onclick = e => { e.stopPropagation(); document.getElementById('sbBtn').click(); };
    /* แถบลัดไปชีสของหน่วย บนหน้าเนื้อหาละเอียดและในห้องฉาก 3 มิติ */
    document.querySelectorAll('.gjump').forEach(e => e.remove());
    if (u && !['u', 'sheet', 'know'].includes(t.v)) {
      const h = `<a class="gjump" style="--uc:${u.c}" href="#/sheet/${u.n}">${ic('sheet')}<span>ชีสสอนหน่วยที่ ${u.n} ${u.t}</span><b>เปิด</b></a>`;
      if (t.v === 'lab') document.getElementById('info').insertAdjacentHTML('afterbegin', h); else document.getElementById('page').insertAdjacentHTML('afterbegin', h);
    }
  },
  /* สไลด์สอนรายบท: #/slides รายการ, #/slides/2 เปิดดู, #/slides/2/pdf โหลด PDF ไฟล์เข้ารหัสอยู่ใน s/ และถอดในเครื่องหลังกรอกรหัสถูก */
  slides(el, t) {
    const c = DECKS.find(x => x.n === +t.a), pdf = t.b === 'pdf';
    if (!c) { el.innerHTML = `<div class="gh"><h1>สไลด์สอน</h1><p class="glead">สำหรับครูใช้ฉายหน้าห้อง ต้องกรอกรหัสก่อนเปิด</p>${DECKS.map(deckCard).join('')}</div>`; return; }
    const here = location.hash, same = () => location.hash === here, name = `สไลด์สอน บทที่ ${c.n} ${c.t}`, fail = 'เปิดไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่';
    const wrap = x => { el.innerHTML = `<div class="gh"><h1>${pdf ? 'โหลด PDF ' : ''}${name}</h1>${x}</div>`; };
    const save = async (b, s, buf) => {
      if (b.disabled) return; const was = s.textContent; b.disabled = true; s.textContent = 'กำลังโหลด';
      try { await classnPdf.save({ filename: `สไลด์_ม5_บทที่_${c.n}_${c.t}.pdf`, data: new Blob([buf || await SLIDES.pdf(c.n)], { type: 'application/pdf' }) }); s.textContent = was; }
      catch (e) { s.textContent = 'ลองอีกครั้ง'; setTimeout(() => { s.textContent = was; }, 3500); }
      b.disabled = false;
    };
    if (SLIDES.ready(c.n) && pdf) {
      wrap(`<div class="gpin"><label>PDF สไลด์ ${c.p} หน้า</label><button type="button" id="slPdf"><span>โหลด PDF</span></button><a href="#/slides/${c.n}">เปิดดูสไลด์</a></div>`);
      const b = document.getElementById('slPdf'); b.onclick = () => save(b, b.firstChild); return;
    }
    if (SLIDES.ready(c.n)) {
      wrap(deckCard(c));
      SLIDES.deck(c.n).then(() => { if (same()) SLIDES.open(c.n, name, '#/slides', save); }).catch(() => { if (same()) wrap(`<p>${fail}</p>`); }); return;
    }
    wrap(`<div class="gpin"><label for="slPin">กรอกรหัสเพื่อ${pdf ? 'โหลด PDF' : 'เปิดสไลด์'}</label><input id="slPin" type="password" inputmode="numeric" maxlength="6" autocomplete="off"><button type="button" id="slGo">${pdf ? 'โหลด PDF' : 'เปิดสไลด์'}</button><p id="slMsg" role="status"></p></div>`);
    const p = document.getElementById('slPin'), b = document.getElementById('slGo'), m = document.getElementById('slMsg');
    const go = async () => {
      if (!p.value || b.disabled) return; b.disabled = true; m.textContent = pdf ? 'กำลังเตรียมไฟล์ รอสักครู่' : 'กำลังเปิดสไลด์ รอสักครู่';
      try { const x = await SLIDES.unlock(c.n, c.lock, p.value, pdf); if (!same()) return; this.slides(el, t); if (pdf) { const d = document.getElementById('slPdf'); save(d, d.firstChild, x); } }
      catch (e) { b.disabled = false; m.textContent = e.name === 'OperationError' ? 'รหัสไม่ถูกต้อง ลองใหม่อีกครั้ง' : fail; p.value = ''; p.focus(); }
    };
    b.onclick = go; p.onkeydown = e => { if (e.key === 'Enter') go(); };
  },
  search(q) {
    q = q.trim().toLowerCase(); if (!q) return [];
    return CH.flatMap(c => c.topics.filter(x => x.t && (x.t + ' ' + c.t).toLowerCase().includes(q)).map(x => ({ k: `บทที่ ${c.n}`, th: x.t, en: c.t + (x.p ? '' : ' · รอเติม'), href: `#/u/c${c.n}` }))).slice(0, 4).concat(U.flatMap(u => u.toc.filter(x => x[1].toLowerCase().includes(q) && !/ทบทวน|ชวนคิด|เฉลย/.test(x[1])).map(x => ({ k: 'ชีสสอน', th: x[1], en: `หน่วยที่ ${u.n} หน้า ${x[2]}`, href: `#/sheet/${u.n}?p=${x[2]}` }))).slice(0, 5), U.flatMap(u => KN[u.n].flatMap((t, i) => t.x.filter(x => (x[0] + ' ' + x[1]).toLowerCase().includes(q)).map(x => ({ k: 'คลังภาพ', th: x[0].replace(/^\d[กข]?\s/, ''), en: `${x[1]} · หน่วยที่ ${u.n}`, href: `#/know/${u.n}?t=${i}` })))).slice(0, 5));
  }
};
/* ขยายหน้าชีสเต็มจอ เลื่อนดูได้ทุกทิศ */
function zoom(n, i, max) {
  const d = document.createElement('div'); d.id = 'gz'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'ขยายหน้าชีส'); const back = document.activeElement;
  let w = innerWidth < 820 ? 2 : 1.2;
  d.innerHTML = '<div class="gzb"><button data-a="p">หน้าก่อน</button><button data-a="o" aria-label="ย่อ">–</button><button data-a="i" aria-label="ขยาย">+</button><button data-a="n">หน้าถัดไป</button><button data-a="x" class="x">ปิด</button></div><div class="gzs"><img alt=""></div>';
  const im = d.querySelector('img'), bx = d.querySelector('.gzs');
  const draw = top => { im.src = pg(n, i); im.alt = `ชีสหน่วยที่ ${n} หน้า ${i}`; im.style.width = Math.min(innerWidth, 900) * w + 'px'; if (top) bx.scrollTop = 0; d.querySelector('[data-a=p]').disabled = i < 2; d.querySelector('[data-a=n]').disabled = i >= max; };
  const close = () => { d.remove(); removeEventListener('keydown', key); if (back && back.focus) back.focus({ preventScroll: true }); };
  const act = a => { if (a === 'x') return close(); if (a === 'p' && i > 1) { i--; draw(1); } if (a === 'n' && i < max) { i++; draw(1); } if (a === 'i') { w = Math.min(4, w + .5); draw(); } if (a === 'o') { w = Math.max(1, w - .5); draw(); } };
  const key = e => { if (!d.isConnected) return removeEventListener('keydown', key); if (e.key === 'Escape') close(); if (e.key === 'ArrowRight') act('n'); if (e.key === 'ArrowLeft') act('p'); };
  d.onclick = e => { const b = e.target.closest('button'); if (b) act(b.dataset.a); }; addEventListener('keydown', key);
  document.body.append(d); draw(1); d.querySelector('.x').focus();
}
/* ปุ่ม "เลือกบทเรียน" และ "คลังใบงาน" เลื่อนลงโดยไม่เปลี่ยนเส้นทางของแอป */
addEventListener('scroll', () => { GEO.y = scrollY; }, { passive: true });
document.addEventListener('click', e => { if (e.target.closest('a[href^="#/"],#hBack,#svX')) GEO.y = scrollY; const k = e.target.closest('a[href^="#/sheet/"]'); if (k && GEO.last) GEO.last.y = scrollY; }, true);
document.addEventListener('click', e => { const s = e.target.closest('.us a'), l = s && document.getElementById('lu' + s.dataset.u); if (l) { e.preventDefault(); l.scrollIntoView({ block: 'start' }); return; } const a = e.target.closest('a[href="#gchap"],a[href="#glib"]'); if (a) { e.preventDefault(); document.getElementById(a.hash.slice(1)).scrollIntoView({ behavior: 'smooth' }); } });
}
