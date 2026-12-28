// Lessons live only in this browser, never on Supabase. Online, a lesson made without a teacher
// account clears itself after 3 days. A signed-in teacher's lessons stay, and a teacher can
// release one lesson on a student's device ("ติดต่อครูเนม"). LAN mode has no accounts, so nothing expires there.
const KEEP_DAYS=3,KEEP_MS=KEEP_DAYS*864e5
let keepIsTeacher=null,keepBusy=false
const keepLeft=l=>l.keep?Infinity:(l.at||Date.now())+KEEP_MS-Date.now()
function keepTag(l){
 if(!online.on||l.keep)return ''
 const h=Math.max(1,Math.ceil(keepLeft(l)/36e5))
 return ' · <b class="keep-left">ลบเองใน '+(h>24?Math.ceil(h/24)+' วัน':h+' ชั่วโมง')+'</b>'
}
const keepNote=()=>online.on?'<p class="raid-note">บทเรียนที่นักเรียนสร้างจะลบเองใน '+KEEP_DAYS+' วัน ถ้าต้องการเก็บนานกว่านี้ ให้ติดต่อครูเนมก่อนครบกำหนด ครูเข้าสู่ระบบแล้วบทเรียนไม่ถูกลบ</p>':''
function keepStore(next){
 if(!save('lessons',next))return
 custom=next;lessons=[...custom,...seed]
 lesson=lessons.find(l=>l.id===lesson.id)||seed[0]
 if(screen==='library'&&!modal.open)library()
}
// Runs when a menu page opens. Nothing is deleted until we know that no teacher is signed in here.
async function keepSweep(){
 if(student||!online.on||keepBusy)return
 if(custom.some(l=>!l.keep&&!l.at))keepStore(custom.map(l=>l.keep||l.at?l:{...l,at:Date.now()})) // made before this rule: 3 days from now
 if(!custom.some(l=>!l.keep))return
 keepBusy=true
 try{
  if(online.signedIn()){
   try{keepIsTeacher??=await online.isTeacher()}catch{return}
   if(keepIsTeacher)return keepStore(custom.map(l=>({...l,keep:true})))
  }
  const stay=custom.filter(l=>keepLeft(l)>0),gone=custom.length-stay.length
  if(gone&&!game&&!modal.open){keepStore(stay);flash('ลบบทเรียนที่ครบ '+KEEP_DAYS+' วันแล้ว '+gone+' ชุด')}
 }finally{keepBusy=false}
}
function keepAsk(id){
 const l=custom.find(x=>x.id===id);if(!l)return
 popup('เก็บบทเรียนนานกว่านี้','<h3>'+esc(l.name)+'</h3><p>ติดต่อครูเนมก่อนครบกำหนด ให้ครูเข้าสู่ระบบด้านล่างบนเครื่องนี้ แล้วบทเรียนชุดนี้จะไม่ถูกลบ</p><form class="stack" onsubmit="keepRelease(event,\''+esc(id)+'\')"><label class="field">อีเมลครู<input id="keep-email" type="email" autocomplete="off" required></label><label class="field">รหัสผ่านครู<input id="keep-pass" type="password" autocomplete="off" required></label><p class="small sub">ใช้ยืนยันครั้งเดียว ไม่จำบัญชีครูไว้ในเครื่องนี้</p><div id="status" role="status" class="status"></div><button class="btn primary">ครูอนุญาตให้เก็บ</button></form>')
}
async function keepRelease(e,id){
 e.preventDefault()
 const button=e.target.querySelector('.primary'),say=t=>{if($('status'))$('status').textContent=t};button.disabled=true;say('กำลังตรวจ…')
 try{await online.approve($('keep-email').value.trim(),$('keep-pass').value)}catch(err){say(err.message);button.disabled=false;return}
 modal.close();keepStore(custom.map(l=>l.id===id?{...l,keep:true}:l));flash('เก็บบทเรียนนี้ไว้แล้ว')
}
