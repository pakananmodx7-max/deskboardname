/* ประวัติศาสตร์สากล ม.6 เป็นเว็บเดียว เลขบทต่อกันทั้งชุด
   แต่ละเรื่องอยู่คนละโฟลเดอร์เพื่อให้โหลดเฉพาะภาพ 3 มิติที่ใช้ แต่ใช้หน้าแรก เลขบท และปุ่มก่อนหน้า/ถัดไปร่วมกัน
   A new story: add its folder here, give it the same header scripts as reformation-m6, and list it in SITE_PARTS
   (src/features/guest-media/model.ts) so students still go straight in without the media card page. */
'use strict';
const SERIES = (() => {
  const parts = [
    { dir: 'exploration-m6', off: 0, t: ["โลกก่อนยุคการสำรวจทางทะเล", "สาเหตุของการสำรวจทางทะเล", "เทคโนโลยีที่ทำให้การเดินเรือเป็นไปได้", "นักสำรวจและเส้นทางเดินเรือ", "การแบ่งเขตอำนาจระหว่างสเปนกับโปรตุเกส", "การแลกเปลี่ยนโคลัมเบียน", "ผลกระทบต่อประวัติศาสตร์โลก", "ห้องทดลองนักเดินเรือ", "แบบทดสอบและการคิดวิเคราะห์"] },
    { dir: 'reformation-m6', off: 9, t: ["ยุโรปก่อนการปฏิรูป", "สาเหตุและใบไถ่บาป", "ลูเทอร์กับข้อเสนอ 95 ข้อ", "แท่นพิมพ์เปลี่ยนเกม", "หลายนิกายทั่วยุโรป", "การปฏิรูปคาทอลิก", "สงครามและการอยู่ร่วมกัน", "ผลกระทบและหลายมุมมอง", "แบบทดสอบการปฏิรูปศาสนา"] },
  ];
  const me = parts.find(p => location.pathname.includes('/' + p.dir + '/')) || parts[0];
  const all = parts.flatMap(p => p.t.map((t, i) => ({ n: p.off + i + 1, t })));
  const partOf = n => parts.find(p => n > p.off && n <= p.off + p.t.length) || parts[0];
  const href = (n, scene) => `../${partOf(n).dir}/index.html` + (n ? `#bot-${n}${scene ? '/' + scene : ''}` : '#home');
  /* เลขบทจากที่อยู่: คืนเลขบทภายในเรื่องนี้ ลิงก์เก่าของเรื่องที่สอง (#bot-1 ถึง #bot-9) ยังใช้ได้ */
  const read = () => { const m = /^#bot-(\d+)(?:\/(\w+))?$/.exec(location.hash); if (!m) return [0]; const n = +m[1]; return [me.off && n > me.off ? n - me.off : n, m[2]]; };
  const go = (n, scene) => { if (n && partOf(n) === me) window.X.open(n - me.off, scene); else if (!n && !me.off) window.X.open(0); else location.href = href(n, scene); };
  const nums = () => all.map(c => `<button type="button" data-g="${c.n}" title="${c.t}" aria-label="บทที่ ${c.n} ${c.t}">${c.n}</button>`).join('');
  /* เรียกในส่วนหัวของหน้า ก่อนโหลดไฟล์ใหญ่: ไปให้ถูกโฟลเดอร์ทันที */
  const enter = () => { const n = read()[0]; if (me.off ? !n : n > me.t.length) location.replace(href(n)); };
  return { parts, me, all, last: all.length, href, read, go, nums, enter, title: n => all[n - 1].t };
})();
