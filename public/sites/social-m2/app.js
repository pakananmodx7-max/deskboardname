{
const $ = q => document.querySelector(q), page = $("#page");
const ch = n => CHAPTERS.find(c => c.n === n);
const work = c => c.wsName || "ใบงาน";
const kind = (c, k) => k === "k" ? "ใบความรู้" : k === "w" ? work(c) : "เฉลย" + work(c);
const late = (c, k) => !!c.wait?.includes(k); // ยังไม่มีไฟล์: แสดงว่า รออัปเดต
const count = (c, k) => late(c, k) ? 0 : k === "k" ? c.kpages || c.lessons.length : k === "a" ? c.as || c.ws : c.ws;
const name = l => l.t || l, num = (c, i) => (c.first || 1) + i - 1; // i = ลำดับเรื่องในบท เริ่มที่ 1
const has = c => `ใบความรู้ ${c.lessons.length} เรื่อง${c.ws ? ` ${work(c)}${late(c, "a") ? "" : " และเฉลย"}` : ""}`;
const IC = { eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', home: '<path d="M3 11l9-8 9 8M6 9v11h12V9"/>', coin: '<circle cx="12" cy="12" r="9"/><path d="M10 7v10M10 7h3a2.3 2.3 0 010 5h-3m3 0a2.4 2.4 0 010 5h-3"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18"/>', lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 018 0v4"/>', down: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>' };
const ic = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;
const MENU = [["home", "หน้าหลัก", "home"], ["econ", "เศรษฐศาสตร์", "coin"], ["geo", "ภูมิศาสตร์", "globe"]];
$("#tnav").innerHTML = MENU.map(m => `<a href="#${m[0]}">${m[1]}</a>`).join("");
$("#gbar").innerHTML = MENU.map(m => `<a href="#${m[0]}">${ic(m[2])}${m[1]}</a>`).join("");

const OPEN = CHAPTERS.filter(c => !c.soon), KN = { k: "ใบความรู้", w: "ใบงาน", a: "เฉลย" };
const of = id => OPEN.filter(c => c.strand === id), total = (id, k) => of(id).reduce((s, c) => s + count(c, k), 0), tint = k => k === "k" ? "b1k" : "b" + k;
// เฉลยที่ล็อก: ถอดรหัสในเครื่องหลังกรอกรหัสถูก
window.LOCKED = {}; const KEYS = {}, PICS = {};
const salt = c => STRANDS.find(s => s.id === c.strand).lock, shut = (c, k) => k === "a" && salt(c) && !KEYS[c.strand];
const bytes = t => Uint8Array.from(atob(t), x => x.charCodeAt(0));
const load = id => LOCKED[id] ? Promise.resolve() : new Promise((ok, no) => { const t = document.createElement("script"); t.src = `a/${id}.js`; t.onload = ok; t.onerror = () => no(new Error("load")); document.head.append(t); });
async function open_(id, key) {
  await load(id); const d = bytes(LOCKED[id]), u = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: d.slice(0, 12) }, key, d.slice(12)));
  let t = ""; for (let i = 0; i < u.length; i += 8192) t += String.fromCharCode(...u.subarray(i, i + 8192));
  return PICS[id] = "data:image/webp;base64," + btoa(t);
}
async function unlock(c, pin) {
  const raw = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: bytes(salt(c)), iterations: 300000, hash: "SHA-256" }, raw, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  await open_(`${c.n}-1`, key); KEYS[c.strand] = key;
}
const pic = async (c, k, i) => { const id = `${c.n}-${i}`; return k === "a" && salt(c) ? PICS[id] || open_(id, KEYS[c.strand]) : `${k}/${id}.webp`; };
function gate(c) {
  page.innerHTML = `<div class="wrap pg">${crumb(c)}<h1>เฉลย${work(c)} บทที่ ${c.n}</h1><div class="pin">${ic("lock")}<label for="pin">กรอกรหัสเพื่อดูเฉลย</label><input id="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off"><button class="btn y" id="pinb">ดูเฉลย</button><p id="pinm" role="status"></p></div><div class="nx"><a class="btn" href="#c${c.n}-w">‹ กลับไป${work(c)}</a><span></span></div></div>`;
  const p = $("#pin"), b = $("#pinb"), m = $("#pinm"), go = async () => {
    if (!p.value || b.disabled) return; b.disabled = true; m.textContent = "กำลังตรวจรหัส";
    try { await unlock(c, p.value); route(); }
    catch (e) { b.disabled = false; m.textContent = e.name === "OperationError" ? "รหัสไม่ถูกต้อง ลองใหม่อีกครั้ง" : "เปิดเฉลยไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่"; p.value = ""; p.focus(); }
  };
  b.onclick = go; p.onkeydown = e => { if (e.key === "Enter") go(); };
}
// สไลด์สอน: ใส่รหัสก่อนทุกครั้งที่เปิดเว็บใหม่
const slideCard = c => `<section class="ls"><div class="lsh"><h2>สไลด์สอน</h2></div><a class="gate slg" style="--c:#ffd9a0" href="#c${c.n}-s"><img src="art/c${c.n}.webp" alt="" loading="lazy"><span><b>สไลด์${c.title}${ic("lock")}</b>${c.slides.n} หน้า ต้องกรอกรหัส</span></a><div class="two slp">${see(`#c${c.n}-s`, "ดูสไลด์")}<a class="btn y" href="#c${c.n}-p">${ic("down")}<span>โหลด PDF</span></a></div></section>`;
async function slidePdf(c, b, s, buf) {
  if (b.disabled) return; const was = s.textContent; b.disabled = true; s.textContent = "กำลังโหลด";
  try { await saver.save({ filename: `สไลด์_บทที่_${c.n}_${c.title}.pdf`.replace(/[\\/:*?"<>|\s]+/g, "_"), data: new Blob([buf || await SLIDES.pdf(c.n)], { type: "application/pdf" }) }); s.textContent = was; }
  catch { s.textContent = "ลองอีกครั้ง"; setTimeout(() => s.textContent = was, 3500); }
  b.disabled = false;
}
function slides(c, pdf) {
  const here = location.hash, same = () => location.hash === here;
  const head = `<div class="wrap pg">${crumb(c)}<h1>${pdf ? "โหลด PDF สไลด์สอน" : "สไลด์สอน"} บทที่ ${c.n}</h1>`, foot = `<div class="nx"><a class="btn" href="#c${c.n}">‹ กลับบทที่ ${c.n}</a><span></span></div></div>`;
  const fail = "เปิดไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่";
  if (SLIDES.ready(c.n) && pdf) { // รหัสถูกแล้ว: โหลดให้เลย และมีปุ่มให้กดซ้ำ
    page.innerHTML = `${head}<div class="pin" style="background:#d3f5b4">${ic("down")}<label>PDF สไลด์ ${c.slides.n} หน้า</label><button class="btn y" id="slpdf" style="width:auto"><span>โหลด PDF</span></button><a class="btn" href="#c${c.n}-s" style="width:auto">เปิดดูสไลด์</a></div>${foot}`;
    const b = $("#slpdf"), run = x => slidePdf(c, b, b.firstChild, x); b.onclick = () => run(); return run(pdf === true ? null : pdf);
  }
  if (SLIDES.ready(c.n)) {
    chapter(c);
    return SLIDES.deck(c.n).then(() => { if (same()) SLIDES.open(c.n, `สไลด์สอน บทที่ ${c.n} ${c.title}`, `#c${c.n}`, (b, s) => slidePdf(c, b, s)); }).catch(() => { if (same()) page.innerHTML = `${head}<p class="tip">${fail}</p>${foot}`; });
  }
  page.innerHTML = `${head}<div class="pin">${ic("lock")}<label for="pin">กรอกรหัสเพื่อ${pdf ? "โหลด PDF" : "เปิดสไลด์"}</label><input id="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="off"><button class="btn y" id="pinb">${pdf ? "โหลด PDF" : "เปิดสไลด์"}</button><p id="pinm" role="status"></p></div>${foot}`;
  const p = $("#pin"), b = $("#pinb"), m = $("#pinm"), go = async () => {
    if (!p.value || b.disabled) return; b.disabled = true; m.textContent = pdf ? "กำลังเตรียมไฟล์ รอสักครู่" : "กำลังเปิดสไลด์ รอสักครู่";
    try { const x = await SLIDES.unlock(c.n, c.slides.lock, p.value, !!pdf); if (same()) pdf ? slides(c, x) : route(); }
    catch (e) { b.disabled = false; m.textContent = e.name === "OperationError" ? "รหัสไม่ถูกต้อง ลองใหม่อีกครั้ง" : fail; p.value = ""; p.focus(); }
  };
  b.onclick = go; p.onkeydown = e => { if (e.key === "Enter") go(); };
}
const HAS3D = { geo: [7, 8] }, AFRICA = { geo: [9, 10] };
const africa = n => `<a class="b3" href="africa/index.html${n ? `?b=${n}` : ""}"><img src="art/africa-map.webp" alt="" loading="lazy"><span><b>สำรวจแผนที่แอฟริกา</b>แตะดูผู้คน วัฒนธรรม ความเชื่อ สัตว์ และที่เที่ยว</span><i class="btn y">เปิดแผนที่</i></a>`;
const banner = '<a class="b3" href="#map3d"><img src="art/map3d.webp" alt="" loading="lazy"><span><b>สำรวจยุโรป 3 มิติ</b>แตะดูผู้คน วัฒนธรรม ความเชื่อ สัตว์ และที่เที่ยว</span><i class="btn y">เปิดแผนที่</i></a>';
// ดาวน์โหลด PDF: ปุ่มแสดงเฉพาะเมื่อหน้านี้บันทึกไฟล์ได้
let saver = null;
const dl = (k, label, c, one, cls = "btn y") => `<button class="${cls}" data-dl="${k}"${c ? ` data-ch="${c.n}"` : ""}${one ? ` data-one="${one}"` : ""} aria-label="${label}${one && c ? ` ${kind(c, k)} บทที่ ${c.n} หน้า ${one}` : ""}" ${saver ? "" : "hidden"}>${ic("down")}<span>${label}</span></button>`;
// ปุ่มดู: เปิดอ่านบนหน้าเว็บได้เลย ไม่ต้องโหลด PDF
const see = (href, label, cls = "btn") => `<a class="${cls}" href="${href}">${ic("eye")}<span>${label}</span></a>`;
// หน้าหลัก: เลือกวิชาก่อน
$("#pick").innerHTML = STRANDS.map(s => `<a class="pk" style="--s:${s.color}" href="#${s.id}"><img src="art/c${of(s.id)[0].n}.webp" alt=""><div><h2>${s.name}</h2><p>${s.about}</p><span class="btn y">เข้าเรียน</span></div></a>`).join("");
// หน้าวิชา: บทเรียน และคลังใบงานของวิชานั้นเท่านั้น
const cards = s => CHAPTERS.filter(c => c.strand === s.id).map(c => c.soon
  ? `<div class="cp soon"><img src="art/c${c.n}.webp" alt="" loading="lazy"><div><small>บทที่ ${c.n}</small><h3>${c.title}</h3><span class="pill">เร็ว ๆ นี้</span></div></div>`
  : `<a class="cp" href="#c${c.n}"><img src="art/c${c.n}.webp" alt="" loading="lazy"><div><small>บทที่ ${c.n}</small><h3>${c.title}</h3><p>${has(c)}</p><span class="btn y">เข้าบทเรียน</span></div></a>`).join("");
const books = s => ["k", "w", "a"].map(k => `<div class="book ${tint(k)}"><img src="${s.lock && k === "a" ? "w" : k}/${of(s.id)[0].n}-1.webp" alt="" loading="lazy"><div><h3>${KN[k]}ทั้งเล่ม${s.lock && k === "a" ? ic("lock") : ""}</h3><p>${of(s.id).filter(c => count(c, k)).length} บท ${total(s.id, k)} หน้า</p><div class="two"><button type="button" class="btn" data-see="${k}" data-all="${s.id}">${ic("eye")}<span>ดูทั้งเล่ม</span></button><button class="btn y" data-dl="${k}" data-all="${s.id}" hidden>${ic("down")}<span>โหลดทั้งเล่ม</span></button></div></div></div>`).join("");
const shelf = s => of(s.id).map(c => `<div class="row" style="--c:${c.color}"><h3><small>บทที่ ${c.n}</small>${c.title}</h3><div>${["k", "w", "a"].map(k => late(c, k) ? `<span class="lt"><span>${KN[k]}</span><b>รออัปเดต</b></span>` : `<a class="${tint(k)}" href="#c${c.n}-${k}"><span>${KN[k]}${k === "a" && salt(c) ? ic("lock") : ""}</span><b>${count(c, k)} หน้า</b></a>`).join("")}${["k", "w", "a"].map(k => !late(c, k) && (c.ws || k === "k") ? dl(k, "PDF", c, 0, "pdfb") : "<i></i>").join("")}</div></div>`).join("");
$("#strands").innerHTML = STRANDS.map(s => `<div id="${s.id}" hidden><section class="st" style="--s:${s.color}"><div class="wrap"><a class="bk" href="#home">‹ เลือกวิชา</a><h1>${s.name}</h1><p>${s.about}</p>${HAS3D[s.id] ? banner : ""}${AFRICA[s.id] ? africa() : ""}<div class="cpg">${cards(s)}</div></div></section>
<section class="lib"><div class="wrap"><h2>คลังใบงาน${s.name}</h2><p>เฉพาะวิชา${s.name} ครบทุกบท</p><div class="books">${books(s)}</div><div class="shelf">${shelf(s)}</div></div></section></div>`).join("");

// แผนที่ 3 มิติ: โหลดเมื่อเปิดครั้งแรก
let m3 = null;
const js = u => new Promise((ok, no) => { const t = document.createElement("script"); t.src = u; t.onload = ok; t.onerror = no; document.head.append(t); });
function map3d(on) {
  $("#m3").hidden = !on; document.body.classList.toggle("in3", on);
  if (!on) return window.MAP3D?.stop();
  if (!m3) m3 = js("m3/data.js").then(() => js("m3/culture.js")).then(() => js("m3/app.js")).catch(() => { m3 = null; $("#m3 .m3w").innerHTML = "<p>โหลดแผนที่ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วเปิดหน้านี้ใหม่</p>"; });
  m3.then(() => { if (location.hash === "#map3d") window.MAP3D?.start(); });
}
// หน้าบท
const fan = (c, k) => `<span class="fan">${c.ws > 1 ? `<img src="${k}/${c.n}-2.webp" alt="">` : ""}<img src="${k}/${c.n}-1.webp" alt=""></span>`;
const gates = c => `<section class="ls"><div class="lsh"><h2>${work(c)}${late(c, "a") ? "" : "และเฉลย"}</h2><div class="act"><div class="two">${see(`#c${c.n}-w`, `ดู${work(c)}`)}${dl("w", `โหลด${work(c)}`, c)}</div>${late(c, "a") ? "" : `<div class="two">${see(`#c${c.n}-a`, "ดูเฉลย")}${dl("a", "โหลดเฉลย", c)}</div>`}</div></div><div class="gates"><a class="gate" style="--c:#ffd43b" href="#c${c.n}-w">${fan(c, "w")}<span><b>${work(c)}</b>${c.ws} หน้า ทำเองก่อนนะ</span></a>${late(c, "a") ? `<div class="gate lt"><span class="fan"></span><span><b>เฉลย${work(c)}</b>รออัปเดต</span></div>` : `<a class="gate" style="--c:#ffb3c7" href="#c${c.n}-a">${fan(c, salt(c) ? "w" : "a")}<span><b>เฉลย${work(c)}${salt(c) ? ic("lock") : ""}</b>${count(c, "a")} หน้า ${salt(c) ? "ต้องกรอกรหัส" : "ใช้ตรวจคำตอบหลังทำเสร็จ"}</span></a>`}</div></section>`;
function chapter(c) {
  page.innerHTML = `<div class="chd" style="--c:${c.color}"><div class="wrap"><div><a class="bk" href="#${c.strand}">‹ ทุกบทเรียน</a><p><b>บทที่ ${c.n}</b> สาระ${STRANDS.find(s => s.id === c.strand).name}</p><h1>${c.title}</h1><p>${c.about}</p></div><img src="art/c${c.n}.webp" alt=""></div></div>
<div class="wrap">${HAS3D[c.strand]?.includes(c.n) ? banner : ""}${AFRICA[c.strand]?.includes(c.n) ? africa(c.n) : ""}<section class="ls"><div class="lsh"><h2>ใบความรู้</h2><div class="act"><div class="two">${see(`#c${c.n}-k`, "ดูทั้งบท")}${dl("k", "โหลด PDF ทั้งบท", c)}</div></div></div><div class="lg2">${c.lessons.map((t, i) => `<div class="ucw"><a class="uc" style="--c:${c.color}" href="#c${c.n}-k${i + 1}"><img src="art/c${c.n}-${i + 1}.webp" alt="" loading="lazy"><i>${num(c, i + 1)}</i><b>${name(t)}${t.fin ? "<em>สมรรถนะการเงิน</em>" : ""}</b></a><div class="two">${see(`#c${c.n}-k${i + 1}`, "ดู")}${dl("k", "โหลด PDF", c, (t.p || [i + 1]).join())}</div></div>`).join("")}</div></section>
${c.slides ? slideCard(c) : ""}${c.ws ? gates(c) : ""}${around(c)}</div>`;
}
function around(c) {
  const open = of(c.strand), at = open.indexOf(c), p = open[at - 1], x = open[at + 1], l = (d, y, a) => d ? `<a class="btn ${y}" href="#c${d.n}">${a(`บทที่ ${d.n} ${d.title}`)}</a>` : "<span></span>";
  return `<div class="nx">${l(p, "", t => "‹ " + t)}${l(x, "y", t => t + " ›")}</div>`;
}
const crumb = c => `<a class="bk dark" href="#c${c.n}">‹ บทที่ ${c.n} ${c.title}</a>`;
const sheet = (src, alt) => `<button class="rd" aria-label="${alt} แตะเพื่อขยายหรือย่อ"><img src="${src}" width="1158" height="1638" alt="${alt}" loading="lazy"></button>`;

// ใบความรู้ทีละเรื่อง
function lesson(c, i) {
  const t = name(c.lessons[i - 1]), pv = c.lessons[i - 2], nt = c.lessons[i], ps = c.lessons[i - 1].p || [i];
  const next = nt ? `<a class="btn y" href="#c${c.n}-k${i + 1}">${name(nt)} ›</a>` : c.ws ? `<a class="btn y" href="#c${c.n}-w">ไปทำ${work(c)} ›</a>` : `<a class="btn y" href="#c${c.n}">กลับบทที่ ${c.n} ›</a>`;
  page.innerHTML = `<div class="wrap pg">${crumb(c)}<h1>${num(c, i)}. ${t}</h1><div class="act">${dl("k", "โหลด PDF เรื่องนี้", c, ps.join())}${dl("k", "โหลดใบความรู้ทั้งบท").replace("btn y", "btn")}</div><p class="tip">แตะที่ใบความรู้เพื่อขยาย</p><div class="stack">${ps.map((p, j) => sheet(`k/${c.n}-${p}.webp`, `ใบความรู้เรื่อง${t}${ps.length > 1 ? ` แผ่นที่ ${j + 1}` : ""}`)).join("")}</div><div class="nx">${pv ? `<a class="btn" href="#c${c.n}-k${i - 1}">‹ ${name(pv)}</a>` : "<span></span>"}${next}</div></div>`;
}
// ใบความรู้ทั้งบท / ใบงาน / เฉลย ทุกหน้า
function papers(c, k) {
  if (late(c, k)) return page.innerHTML = `<div class="wrap pg">${crumb(c)}<h1>${kind(c, k)} บทที่ ${c.n}</h1><p class="wt">รออัปเดต</p><div class="nx"><a class="btn" href="#c${c.n}-w">‹ ไปที่${work(c)}</a><span></span></div></div>`;
  if (shut(c, k)) return gate(c);
  const lk = k === "a" && salt(c), blank = "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=";
  const o = k === "w" ? "a" : "w", N = count(c, k);
  page.innerHTML = `<div class="wrap pg">${crumb(c)}<h1>${kind(c, k)} บทที่ ${c.n}</h1><div class="act">${dl(k, "โหลด PDF")}${late(c, o) ? "" : `<a class="btn" href="#c${c.n}-${o}">${o === "a" ? "ดูเฉลย" : k === "k" ? "ไปทำ" + work(c) : "กลับไป" + work(c)}</a>`}</div><p class="tip">${k === "a" ? c.tip || "คำตอบเป็นตัวสีแดง (ตย.) คือตัวอย่างคำตอบ ตอบต่างได้" : "แตะที่หน้ากระดาษเพื่อขยาย"}</p><div class="stack">${Array.from({ length: N }, (_, i) => `<figure>${sheet(lk ? blank : `${k}/${c.n}-${i + 1}.webp`, `${kind(c, k)} บทที่ ${c.n} หน้า ${i + 1}`)}<figcaption>หน้า ${i + 1} จาก ${N}</figcaption>${N > 1 ? `<div class="one">${dl(k, "โหลด PDF หน้านี้", c, i + 1, "btn")}</div>` : ""}</figure>`).join("")}</div>${k === "a" && N < c.ws ? `<p class="wt">เฉลย${work(c)}อีก ${c.ws - N} หน้าสุดท้าย รออัปเดต</p>` : ""}${around(c)}</div>`;
  if (lk) page.querySelectorAll(".rd img").forEach((im, i) => pic(c, k, i + 1).then(u => { im.loading = "eager"; im.src = u; }).catch(() => im.alt = "โหลดหน้านี้ไม่ได้ ลองเปิดใหม่"));
}

// นอก Claude (เช่นบน ClassN) ใช้การดาวน์โหลดของเบราว์เซอร์เอง
const browserSaver = window.classnPdf || { save: async ({ filename, data }) => { const u = URL.createObjectURL(data), a = document.createElement("a"); a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); } };
const useSaver = d => { saver = d; document.querySelectorAll("[data-dl]").forEach(b => b.hidden = false); };
if (window.claude?.use) window.claude.use("downloads").then(d => useSaver(d || browserSaver)).catch(() => useSaver(browserSaver));
else useSaver(browserSaver);
async function jpeg(src) {
  const im = new Image(); im.crossOrigin = "anonymous"; im.src = src; await im.decode();
  const cv = document.createElement("canvas"); cv.width = im.naturalWidth; cv.height = im.naturalHeight;
  const x = cv.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(im, 0, 0);
  const b = await new Promise(r => cv.toBlob(r, "image/jpeg", .9));
  return { w: cv.width, h: cv.height, d: new Uint8Array(await b.arrayBuffer()) };
}
function pdf(imgs) { // หนึ่งภาพต่อหนึ่งหน้า A4
  const parts = [], off = [], enc = new TextEncoder(); let len = 0;
  const put = s => { const u = typeof s === "string" ? enc.encode(s) : s; parts.push(u); len += u.length; };
  const obj = (n, f) => { off[n] = len; put(`${n} 0 obj\n`); f(); put("\nendobj\n"); };
  put("%PDF-1.4\n");
  obj(1, () => put("<</Type/Catalog/Pages 2 0 R>>"));
  obj(2, () => put(`<</Type/Pages/Count ${imgs.length}/Kids[${imgs.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}]>>`));
  imgs.forEach((m, i) => { const n = 3 + i * 3, c = "q 595 0 0 842 0 0 cm /I Do Q";
    obj(n, () => put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</I ${n + 1} 0 R>>>>/Contents ${n + 2} 0 R>>`));
    obj(n + 1, () => { put(`<</Type/XObject/Subtype/Image/Width ${m.w}/Height ${m.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${m.d.length}>>stream\n`); put(m.d); put("\nendstream"); });
    obj(n + 2, () => put(`<</Length ${c.length}>>stream\n${c}\nendstream`)); });
  const x = len, N = off.length;
  put(`xref\n0 ${N}\n0000000000 65535 f \n${off.slice(1).map(o => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer<</Size ${N}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
  return new Blob(parts, { type: "application/pdf" });
}
async function download(b, c, k, all, one) {
  const first = c || of(all)[0]; if (shut(first, k)) return location.hash = `c${first.n}-a`;
  const pages = d => one ? one.split(",").map(Number) : Array.from({ length: count(d, k) }, (_, i) => i + 1);
  const cs = c ? [c] : of(all), s = b.querySelector("span"), was = s.textContent, N = cs.reduce((t, d) => t + pages(d).length, 0); b.disabled = true;
  try {
    const im = []; for (const d of cs) for (const i of pages(d)) { s.textContent = `กำลังรวมหน้า ${im.length + 1}/${N}`; im.push(await jpeg(await pic(d, k, i))); }
    await saver.save({ filename: c ? `${kind(c, k)}_บทที่_${c.n}_${one ? k === "k" ? name(c.lessons.find((l, i) => (l.p || [i + 1]).join() === one) || c.title) : "หน้า_" + one : c.title}.pdf`.replace(/[\\/:*?"<>|\s]+/g, "_") : `${KN[k]}_${STRANDS.find(t => t.id === all).name}_ม2_ทั้งเล่ม.pdf`, data: pdf(im) }); s.textContent = was;
  } catch { s.textContent = "ยังไม่ได้บันทึก ลองอีกครั้ง"; setTimeout(() => s.textContent = was, 3500); }
  b.disabled = false;
}
window.__pdf = { jpeg, pdf };
// ดูทั้งเล่มในตัวอ่านเต็มจอ (เฉลยที่ล็อกไว้ต้องกรอกรหัสก่อน เหมือนตอนโหลด)
function look(k, all) {
  const cs = of(all); if (shut(cs[0], k)) return location.hash = `c${cs[0].n}-a`;
  const pages = cs.flatMap(d => Array.from({ length: count(d, k) }, (_, i) => () => pic(d, k, i + 1)));
  window.classnView?.open(`${KN[k]}${STRANDS.find(t => t.id === all).name} ม.2 ทั้งเล่ม`, pages);
}

let from3 = false, prev = "";
const exit = c => `<a class="out" href="${from3 ? "#map3d" : "#c" + c.n}">✕ ${from3 ? "กลับแผนที่ 3 มิติ" : "ออก"}</a>`;
function route() {
  const h = location.hash.slice(1) || "home", m = h.match(/^c(\d+)(?:-([kwasp])(\d*))?$/), c = m && ch(+m[1]), ok = c && !c.soon;
  const sub = !ok && STRANDS.find(s => s.id === h);
  const in3 = h === "map3d"; map3d(in3); SLIDES.close();
  from3 = !!(ok && m[2]) && (prev === "map3d" || from3); prev = h;
  $("#home").hidden = !!(ok || sub || in3); page.hidden = !ok; STRANDS.forEach(s => document.getElementById(s.id).hidden = s !== sub);
  if (ok) {
    const i = +m[3];
    if ((m[2] === "s" || m[2] === "p") && c.slides) slides(c, m[2] === "p"); else if (m[2] === "k" && c.lessons[i - 1]) lesson(c, i); else if (m[2] === "k" && !m[3] || c.ws && (m[2] === "w" || m[2] === "a")) papers(c, m[2]); else chapter(c);
    if (m[2]) page.insertAdjacentHTML("beforeend", exit(c));
  } else page.innerHTML = "";
  scrollTo({ top: 0, behavior: "instant" });
  const on = ok ? c.strand : sub ? h : in3 ? "geo" : "home";
  document.querySelectorAll("#tnav a,#gbar a").forEach(a => { const y = a.hash === "#" + on; a.classList.toggle("on", y); y ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); });
}
addEventListener("click", e => {
  const v = e.target.closest("[data-see]"); if (v) return look(v.dataset.see, v.dataset.all);
  const b = e.target.closest("[data-dl]"); if (b) return download(b, b.dataset.all ? null : ch(+(b.dataset.ch || location.hash.match(/\d+/)[0])), b.dataset.dl, b.dataset.all, b.dataset.one);
  e.target.closest(".rd")?.classList.toggle("z");
});
addEventListener("hashchange", route); route();
}
