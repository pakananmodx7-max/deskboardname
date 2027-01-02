function cleanLesson(l){return {id:l.id,name:l.name,cards:l.cards.map(({t,d,c,q})=>({t,d,c,q}))}}
async function share(i){
 const l=cleanLesson(lessons[i])
 popup('แชร์บทเรียน','<h3>'+esc(l.name)+'</h3><p>ดาวน์โหลดเกมทั้ง 8 แบบเป็นไฟล์เดียว ส่งให้นักเรียนเปิดในเว็บเบราว์เซอร์ได้โดยไม่ต้องเข้าสู่ระบบ ไฟล์มีการ์ดและเฉลยทั้งหมด</p>'+elBtn('ดาวน์โหลดเกมสำหรับนักเรียน','offline('+i+')','primary','game')+'<div id="exportmsg" role="status"></div><div id="linkbox" class="stack"></div>')
 const box=$('linkbox')
 try{
 if(!window.fflate)await loadScript('lib/flate.js')
 let bytes=fflate.deflateSync(fflate.strToU8(JSON.stringify(l)))
 let url=location.origin+location.pathname+'#play='+btoa(Array.from(bytes,x=>String.fromCharCode(x)).join('')).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
 if(url.length>8000){box.textContent='บทเรียนนี้ยาวเกินสำหรับลิงก์ ให้แจกเป็นไฟล์เกม';return}
 box.innerHTML='<h3>ลิงก์สำหรับผู้มีสิทธิ์เข้าเว็บ</h3><p class="small">ลิงก์และ QR มีข้อมูลการ์ดพร้อมเฉลย ถ้าเว็บยังเป็นส่วนตัวจะเข้าได้เฉพาะเจ้าของ ใช้ไฟล์เกมสำหรับแจกในห้องเรียน</p><input aria-label="ลิงก์บทเรียน" readonly id="shareurl" value="'+esc(url)+'">'+elBtn('คัดลอกลิงก์','copyUrl()')
 if(url.length>2200){box.insertAdjacentHTML('beforeend','<p>บทเรียนยาวเกินสำหรับ QR</p>');return}
 if(!window.qrcode)await loadScript('lib/qrcode.js')
 const qr=qrcode(0,'L');qr.addData(url);qr.make()
 box.insertAdjacentHTML('beforeend','<img class="qr" alt="QR บทเรียน" src="'+qr.createDataURL(4,18)+'">')
 }catch{box.textContent='สร้างลิงก์ไม่ได้ กรุณาดาวน์โหลดไฟล์เกมแทน'}
}
async function copyUrl(){const field=$('shareurl');try{await navigator.clipboard.writeText(field.value);field.nextElementSibling.textContent='คัดลอกแล้ว'}catch{field.select();field.nextElementSibling.textContent='เลือกข้อความแล้ว กดคัดลอกได้เลย'}}
async function offline(i){
 let target=$('exportmsg');target.textContent='กำลังเตรียมไฟล์…'
 try{
 const l=cleanLesson(lessons[i])
 const [css,...js]=await Promise.all(['style.css','art.js','games-art.js','app.js','battle.js','skins.js','play.js'].map(async url=>{let r=await fetch(url);if(!r.ok)throw Error();return r.text()}))
 const fonts=await Promise.all([...css.matchAll(/url\((fonts\/[^)]+)\)/g)].map(async m=>[m[1],await new Promise(async(ok,no)=>{try{let r=await fetch(m[1]);if(!r.ok)throw Error();const f=new FileReader();f.onload=()=>ok(f.result);f.onerror=no;f.readAsDataURL(await r.blob())}catch(e){no(e)}})]))
 const style=fonts.reduce((s,[k,v])=>s.replace(k,v),css)
 const data=JSON.stringify(l).replaceAll('<','\\u003c')
 let html='<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ClassPlay · '+esc(l.name)+'</title><style>'+style+'</style><body><header id="header"></header><main id="app"></main><dialog id="modal"></dialog><div role="status" id="toast"></div><script>window.STUDENT='+data+';\n'+js.join('\n;\n')+'\nshow();<\/script></body></html>'
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));a.download='ClassPlay-'+l.name.replace(/[^\p{L}\p{M}\p{N}-]/gu,'_')+'.html';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),15000);target.textContent='เตรียมไฟล์แล้ว เปิดไฟล์ HTML ในเบราว์เซอร์เพื่อเล่น'
 }catch{target.textContent='เตรียมไฟล์ไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'}
}
async function boot(){
 const shared=location.hash.startsWith('#play='),room=!shared&&/^[A-Z2-9]{6}$/i.test(new URLSearchParams(location.search).get('room')||'')
 if(!room&&gateHold(boot))return
 if(!shared&&raidBoot())return
 if(shared){
 try{
 if(location.hash.length>8500)throw Error()
 if(!window.fflate)await loadScript('lib/flate.js')
 let b=Uint8Array.from(atob(location.hash.slice(6).replaceAll('-','+').replaceAll('_','/')),ch=>ch.charCodeAt(0))
 const l=JSON.parse(fflate.strFromU8(fflate.inflateSync(b,{out:new Uint8Array(180000)})))
 if(typeof l.name!=='string'||typeof l.id!=='string'||!Array.isArray(l.cards)||l.cards.length<2||l.cards.length>40||!l.cards.every(v=>typeof v.t==='string'&&typeof v.d==='string'&&(!v.c||typeof v.c==='string')&&(!v.q||typeof v.q==='string')))throw Error()
 student=cleanLesson(l);lessons=[student];lesson=student
 }catch{flash('ลิงก์ไม่สมบูรณ์ กรุณาขอลิงก์ใหม่')}
 }
 if(location.search==='?game=boss')play(2)
 else show()
}
window.addEventListener('hashchange',()=>location.reload())
boot()
