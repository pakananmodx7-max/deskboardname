// The way in: a student number from the school register, asked before any ClassPlay page, like คลังสื่อ (/visit).
// It uses that page's own server check (guest_media_library, 0060): the only thing that comes back about a
// student is "this number exists". The number stays in this page's memory: not saved, not put in the URL.
// A room link or QR (?room=) goes straight to the join form, which asks for the number itself and has the
// server check it (0062). Entering a room, or a teacher opening one, therefore opens the rest as well.
// Without Supabase (LAN copy, downloaded game file, Preview) there is no register to ask, so there is no gate.
const GATE_KEY='classplay-gate',GATE_MS=2*36e5
const gateOn=online.on||location.protocol==='https:'&&!window.CLASSPLAY
const GATE_ERRORS={
 bad_number:'กรุณาใส่เลขประจำตัวเป็นตัวเลขเท่านั้น (ใส่เลข 0 ข้างหน้าด้วย ถ้ามี)',
 not_found:'ไม่พบเลขประจำตัวนี้ในระบบ ตรวจดูอีกครั้ง (อย่าลืมเลข 0 ข้างหน้า)',
 rate_limited:'ลองผิดหลายครั้งเกินไป กรุณารอประมาณ 15 นาทีแล้วลองใหม่',
 failed:'เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่อีกครั้ง'
}
let gateNumber='',gateNext=null,gateBusy=false,gateOpen=gateKept()
// A refresh or the Back button does not ask again. Opening ClassPlay anew does, so the next student on a shared device is asked.
function gateKept(){
 if(!gateOn)return true
 try{return performance.getEntriesByType('navigation')[0]?.type!=='navigate'&&Number(sessionStorage.getItem(GATE_KEY))>Date.now()}catch{return false}
}
function gatePass(number=''){
 if(number)gateNumber=number
 if(gateOpen)return
 gateOpen=true
 try{sessionStorage.setItem(GATE_KEY,Date.now()+GATE_MS)}catch{}
}
// true while the number is still owed: shows the page and remembers where the visitor was going
function gateHold(next){if(gateOpen)return false;gateShow(next);return true}
const gateDigits=v=>v.replace(/[๐-๙]/g,d=>'๐๑๒๓๔๕๖๗๘๙'.indexOf(d)).replace(/\D/g,'').slice(0,15)
function gateShow(next){
 gateNext=next;gateBusy=false
 clearInterval(timer);game=null;screen='gate';modal.close();document.body.className='gated';header();window.scrollTo(0,0)
 app.innerHTML=`<section class="hero gate">${heroArt}<div class="wrap"><form class="panel gate-card" onsubmit="gateEnter(event)" novalidate><h1>สนามเกมความรู้</h1>
 <label class="field" for="gate-sid"><span>เลขประจำตัวนักเรียน <small>(ใส่เลข 0 ข้างหน้าด้วย เช่น 01234)</small></span></label>
 <input id="gate-sid" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" maxlength="15" placeholder="เช่น 01234" aria-describedby="gate-note" oninput="gateType(this)">
 <p id="gate-error" role="alert"></p>
 <button id="gate-go" class="btn primary big" disabled>${icon('game')}<span>เข้าเล่นเกม</span></button>
 <div id="gate-more" class="stack" hidden><p class="small">ระหว่างรอ เข้าห้องของครูได้ตามปกติ</p><div class="row"><button type="button" class="btn flex" onclick="raidSetup('join')">เข้าห้อง</button><button type="button" class="btn flex" onclick="raidSetup('host')">ครูสร้างห้อง</button></div></div>
 <p id="gate-note" class="small sub">ใช้เลขประจำตัวที่มีในระบบของโรงเรียน ระบบใช้เพื่อเปิดเกมและเข้าห้องเท่านั้น หน้านี้ไม่แสดงชื่อหรือคะแนนของใคร</p></form>
 ${online.home?'<a class="btn mini gate-back" href="'+esc(online.home)+'">กลับไป KruName Class</a>':''}</div></section>`
}
function gateType(box){
 const v=gateDigits(box.value);if(v!==box.value)box.value=v
 gateSay('');$('gate-go').disabled=gateBusy||!v
}
function gateSay(error){
 $('gate-error').textContent=error&&(GATE_ERRORS[error]||GATE_ERRORS.failed)
 $('gate-sid').setAttribute('aria-invalid',String(['bad_number','not_found'].includes(error)))
 $('gate-more').hidden=error!=='rate_limited'||!online.on
}
// '' when the number belongs to an active student, otherwise the reason
async function gateCheck(number){
 const {url,key}=window.CLASSPLAY||{}
 const ask=async(fn,body)=>{
  const r=await fetch(url+'/rest/v1/rpc/'+fn,{method:'POST',headers:{'Content-Type':'application/json',apikey:key,Authorization:'Bearer '+key},body:JSON.stringify(body),signal:AbortSignal.timeout(10000)})
  if(!r.ok)throw Error('HTTP '+r.status)
  return r.json()
 }
 const look=track=>ask('guest_media_library',{p_track:track,p_student_number:number})
 let r=await look('social_m2')
 // The check belongs to one library subject; if that one was switched off, any other does
 if(r.error==='bad_track')r=await look((await ask('guest_media_tracks',{}))[0].code)
 return r.ok===true?'':r.error||'failed'
}
async function gateEnter(e){
 e.preventDefault()
 const number=gateDigits($('gate-sid').value)
 if(gateBusy)return
 if(!number)return gateSay('bad_number')
 const button=$('gate-go'),label=button.querySelector('span')
 gateBusy=true;button.disabled=true;label.textContent='กำลังตรวจเลขประจำตัว…';gateSay('')
 let error
 try{error=await gateCheck(number)}catch{error='failed'}
 gateBusy=false
 if($('gate-go')!==button)return
 if(!error){const next=gateNext;gateNext=null;gatePass(number);return next()}
 button.disabled=false;label.textContent='เข้าเล่นเกม';gateSay(error);$('gate-sid').focus()
}
