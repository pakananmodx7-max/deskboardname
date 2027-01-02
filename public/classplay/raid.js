// Shared-screen host and student controllers. State in this file is only presentation.
const raidPrefs={skin:0,look:0,rounds:15,seconds:25},raidRounds=[5,8,10,15,20,24,30],raidSeconds=[10,15,20,25,30,40,60]
let raidSession=null,raidView=null,raidMode='',raidBusy=false,raidTimer,raidCountdown,raidUntil=0,raidSerial=0,raidQR='',raidBase='',raidPending=''
function raidBanner(){
 return `<section class="raid-banner"><div class="raid-stars">${svg('0 0 350 150',star(26,29,.6,white,15)+sparkle(280,104,1.3)+star(326,61,.7,yellow,-9)+sparkle(105,125,.82)+sparkle(232,28,.74))}</div><div class="banner-figures">${portrait(false,1)}${portrait(true,0)}</div><div class="raid-info"><b class="tag">เล่นเป็นทีม · 2–60 คน</b><h2>รวมพลังปราบครูเนม</h2><p>ตอบพร้อมกันทั้งห้อง ทุกคำตอบถูกช่วยลดพลังบอส</p><div class="row">${elBtn('สร้างห้อง',"raidSetup('host')",'primary','plus')}${elBtn('เข้าห้อง',"raidSetup('join')",'','game')}${elBtn('ฝึกคนเดียว',"raidSetup('solo')",'mini solo-cta')}</div></div></section>`+(online.on&&typeof buzzBanner==='function'?buzzBanner():'')
}
function raidHero(){
 const back=raidRecent()
 return `<div class="hero-raid row">${elBtn('สร้างห้อง',"raidSetup('host')",'primary big','plus')}${elBtn('เข้าห้อง',"raidSetup('join')",'big','game')}${online.on&&typeof buzzBanner==='function'?elBtn('<span class="bz">Buzzer</span>',"raidSetup('buzzer')",'big','buzz'):''}</div>${back?elBtn('กลับเข้าห้อง '+back.code,'raidResume()','good mini hero-back','flip'):''}`
}
function raidMenu(){
 popup('เลือกสนามต่อสู้',`<div class="versus-pick">${portrait(true,0)}<div><h3>บอสครูเนม</h3><p>เลือกชุดแล้วช่วยกันทั้งห้อง หรือฝึกดวลคนเดียว</p></div></div><div class="row">${elBtn('สร้างห้อง',"raidSetup('host')",'primary flex','plus')}${elBtn('เข้าห้อง',"raidSetup('join')",'flex','game')}</div>${elBtn('ฝึกดวลครูเนม',"raidSetup('solo')")}${elBtn('สู้บอสม่วงแบบเดิม','play(2)','ghost')}`)
}
function raidToken(){return Array.from(crypto.getRandomValues(new Uint8Array(24)),n=>n.toString(16).padStart(2,'0')).join('')}
function raidReset(){
 clearTimeout(raidTimer);clearInterval(raidCountdown);if(typeof buzzTimer!=='undefined'){clearTimeout(buzzTimer);buzzPressed=0;buzzNote=''}online.drop();raidBusy=false;raidSession=null;raidView=null;raidSerial++;raidMode='';raidQR='';raidPending=''
 if(location.search&&/^(\?room=|\?raid=)/.test(location.search)&&location.protocol!=='file:')history.replaceState(null,'',location.pathname)
}
function raidBoot(){
 const q=new URLSearchParams(location.search),room=q.get('room')?.toUpperCase(),tab=q.get('raid')
 if(room&&/^[A-Z2-9]{6}$/.test(room)){
  let last
  try{last=JSON.parse(sessionStorage.getItem('raid:'+room))}catch{}
  if(!last)last=raidRecent(room)
  if(last?.code===room&&last.token){
   raidSession=last;raidShell('กำลังกลับเข้าห้อง');raidFetch('state');return true
  }
  raidSetup('join',room);return true
 }
 if(tab==='scores'&&online.on){scoresOpen();return true}
 if(['join','host','solo'].includes(tab)||tab==='buzzer'&&online.on){raidSetup(tab);return true}
 return false
}
function raidShell(label){
 modal.close();game=null;clearInterval(timer);screen='raid'
 document.body.className='playbg dueling in-raid';header();window.scrollTo(0,0)
 app.innerHTML=`<div class="raid-shell"><div class="raid-top row spread"><h2 id="raid-label">${esc(label)}</h2>${round('close','raidExit()','ออกจากห้อง')}</div><div id="raid-main"></div><p id="raid-error" role="alert"></p></div>`
}
function outfitPicker(boss){
 const key=boss?'skin':'look',list=boss?masterLooks:teamLooks
 return `<div class="outfit"><div class="row spread"><h3>${boss?'ชุดบอสครูเนม':'ชุดนักรบของฉัน'}</h3><span id="${key}-name" class="tag">${list[raidPrefs[key]][0]}</span></div><div class="closet">${list.map(([title,c],i)=>`<button aria-label="${title}" class="look-${key}" aria-pressed="${i===raidPrefs[key]}" onclick="chooseOutfit('${key}',${i})"><span style="--suit:${c}">${portrait(boss,i)}</span><small>${title}</small></button>`).join('')}</div></div>`
}
function chooseOutfit(key,i){
 raidPrefs[key]=i;save('raid:'+key,i)
 document.querySelectorAll('.look-'+key).forEach((e,k)=>e.setAttribute('aria-pressed',String(i===k)))
 $(key+'-name').textContent=(key==='skin'?masterLooks:teamLooks)[i][0]
}
// The last online room on this device, so a closed tab or a dead phone can come back within the room's two hours
function raidRecent(code=''){
 if(!online.on)return null
 const r=read('room',null)
 return r?.token&&r.until>Date.now()&&(!code||r.code===code)?r:null
}
function raidResume(){raidReset();raidSession=raidRecent();if(!raidSession)return show();raidShell('กำลังกลับเข้าห้อง');raidFetch('state')}
function raidForget(){save('room',null);try{sessionStorage.removeItem('raid:'+raidSession.code)}catch{}}
async function raidGate(){
 let user
 try{user=await online.teacher()}catch(e){if(raidMode==='host'&&!raidView)$('raid-error').textContent=e.message;return}
 if(!['host','buzzer'].includes(raidMode)||raidView||!$('host-gate'))return
 const form=$('raid-form')
 form.hidden=!user
 if(user){
  $('host-gate').innerHTML='<div class="raid-note row spread"><span>ครู · '+esc(user.email||'เข้าสู่ระบบแล้ว')+'</span>'+elBtn('เปลี่ยนบัญชี','raidSignOut()','mini')+'</div>'+elBtn('สรุปผลการเล่นและโหลด PDF','scoresOpen()','good','stats')+'<div id="my-rooms" class="stack"></div>'
  raidRequest({op:'mine'}).then(({rooms})=>{if($('my-rooms'))$('my-rooms').innerHTML=rooms.map(r=>'<button class="pick row" onclick="raidReopen(\''+r.code+'\')"><span class="flex"><b>กลับไปห้อง '+(r.buzz?'Buzzer ':'')+r.code+'</b><small class="small sub" style="display:block">'+esc(r.title)+' · '+r.count+' คน · '+(r.buzz?'Buzzer':r.phase==='wait'?'รอเริ่ม':'กำลังเล่น')+'</small></span></button>').join('')}).catch(e=>{if(e.status===403&&$('my-rooms')){form.hidden=true;$('my-rooms').innerHTML='<div class="raid-note">'+esc(e.message)+' กด “เปลี่ยนบัญชี” เพื่อเข้าด้วยบัญชีครู</div>'}})
  return
 }
 $('host-gate').innerHTML=raidLogin()
}
function raidLogin(){
 return `<form class="stack" onsubmit="raidSignIn(event)"><h3>เข้าสู่ระบบสำหรับครู</h3><p class="raid-note">ใช้อีเมลและรหัสผ่านเดียวกับ KruName Class นักเรียนไม่ต้องเข้าสู่ระบบ กด “เข้าห้อง” แล้วใช้เลขประจำตัว</p><label class="field">อีเมล<input id="host-email" type="email" autocomplete="email" required></label><label class="field">รหัสผ่าน<input id="host-pass" type="password" autocomplete="current-password" required></label><button class="btn primary big">เข้าสู่ระบบ</button></form>`
}
async function raidSignIn(e){
 e.preventDefault()
 const button=e.target.querySelector('.primary');button.disabled=true;$('raid-error').textContent=''
 try{await online.signIn($('host-email').value.trim(),$('host-pass').value);keepIsTeacher=null;keepSweep();raidMode==='scores'?scoresOpen():await raidGate()}
 catch(err){$('raid-error').textContent=err.message;button.disabled=false}
}
async function raidSignOut(){const scores=raidMode==='scores';keepIsTeacher=null;await online.signOut().catch(()=>{});scores?scoresOpen():raidSetup('host')}
function raidReopen(code){raidSession={token:raidToken(),code,host:true};raidFetch('state')}
function raidSetup(mode,room=''){
 raidReset()
 // Practice needs the number first; the join form and the teacher sign-in each do their own check
 if(mode==='solo'&&gateHold(()=>raidSetup(mode)))return
 raidMode=mode;raidShell(mode==='host'?'เปิดห้องปราบครูเนม':mode==='buzzer'?'เปิด Buzzer ใครกดก่อน':mode==='join'?'เข้าห้องนักเรียน':'ฝึกดวลครูเนม')
 for(const key of ['look','skin']){const n=read('raid:'+key,0);raidPrefs[key]=[0,1,2,3].includes(n)?n:0}
 const join=mode==='join',solo=mode==='solo'
 const buzz=mode==='buzzer',offline=location.protocol==='file:'&&!solo,gate=(mode==='host'||buzz)&&online.on
 $('raid-main').innerHTML=`<div class="raid-setup stack">
 <div class="raid-tabs">${[['host','สร้างห้อง'],['join','เข้าห้อง'],...(online.on?[['buzzer','<span class="bz">Buzzer</span>']]:[]),['solo','ฝึกคนเดียว']].map(([m,n])=>`<button aria-pressed="${mode===m}" onclick="raidSetup('${m}')">${n}</button>`).join('')}</div>
 ${offline?'<div class="raid-note">เปิดจากไฟล์เล่นคนเดียวได้ทันที สำหรับเล่นหลายเครื่องให้เปิด START-WINDOWS.cmd บนเครื่องครู แล้วเปิดลิงก์ห้องเรียนในเบราว์เซอร์</div>':''}
 ${buzz&&!online.on?'<div class="raid-note">Buzzer ใช้ได้เมื่อเปิดเกมจาก KruName Class</div>':''}
 ${gate?'<div id="host-gate" class="stack"><p>กำลังตรวจบัญชีครู…</p></div>':''}<div id="raid-form" class="stack" ${gate?'hidden':''}>${buzz?buzzSetup():`
 ${join?`<div class="join-fields"><label class="field">รหัสห้อง<input autocomplete="off" autocapitalize="characters" id="raid-code" maxlength="6" placeholder="6 ตัว" value="${esc(room)}"></label><label class="field">ชื่อเล่น<input autocomplete="off" id="raid-nick" maxlength="20" placeholder="ใช้ชื่อสมมติได้"></label>${online.on?`<label class="field sid-field">เลขประจำตัวนักเรียน<input autocomplete="off" inputmode="numeric" id="raid-sid" maxlength="15" placeholder="ใส่เลข 0 ข้างหน้าด้วย เช่น 01234" value="${esc(gateNumber)}"></label>`:''}</div>`:`<label class="field">บทเรียน<select id="raid-lesson">${lessons.map((l,i)=>`<option value="${i}" ${l===lesson?'selected':''}>${esc(l.name)} · ${l.cards.length} ใบ</option>`).join('')}</select></label>`}
 ${join?'':outfitPicker(true)}
 ${join||solo?outfitPicker(false):''}
 ${join?'':`<div class="raid-choices"><label class="field">${solo?'พลังบอส':'จำนวนข้อสูงสุด'}<select id="raid-length">${(solo?[8,15,24]:raidRounds).map(n=>`<option value="${n}" ${n===15?'selected':''}>${({8:'เร็ว · ',15:'ปกติ · ',24:'มหาศึก · '})[n]||''}${n} ${solo?'HP':'ข้อ'}</option>`).join('')}</select></label>
 ${solo?'':`<label class="field">เวลาตอบต่อข้อ<select id="raid-secs">${raidSeconds.map(n=>`<option value="${n}" ${n===25?'selected':''}>${n} วินาที</option>`).join('')}</select></label>`}</div>`}
 <p class="raid-note">${solo?'ตอบถูกลดพลังบอสครั้งละ 1 ตอบผิดเสียพลัง 1 ข้อจะวนซ้ำเมื่อใช้การ์ดครบ':join?'ใช้ชื่อเล่นที่ไม่ซ้ำกับเพื่อน ตอบได้ 1 ครั้งต่อข้อ แล้วรอเฉลยพร้อมกัน'+(online.on?' เลขประจำตัวใช้ตรวจสิทธิ์เท่านั้น เพื่อนในห้องไม่เห็น':''):'ครูเป็นผู้คุมเกม นักเรียน 2–60 คนช่วยกันตอบถูกให้ได้ 65% ของจำนวนคำตอบที่เป็นไปได้ทุกข้อรวมกัน หากการ์ดน้อยกว่ารอบ ระบบจะสับแล้ววนใหม่'}</p>
 ${elBtn(solo?'เริ่มดวล':join?'เข้าร่วมทีม':'สร้างห้องและแสดง QR','submitSetup()','primary big','game')}`}
 </div></div>`
 if(gate)raidGate()
 if(join)for(const id of ['raid-nick','raid-sid'])if($(id))$(id).onkeydown=e=>{if(e.key==='Enter')submitSetup()}
}
function submitSetup(){
 if(raidBusy)return
 const mode=raidMode,join=mode==='join'
 let body={}
 if(mode==='buzzer'){
  raidSession={token:raidPending||(raidPending=raidToken()),code:'',host:true}
  return raidFetch('buzz_create',{title:$('buzz-title').value.trim()})
 }
 if(join){
  body.nick=$('raid-nick').value.trim()
  body.look=raidPrefs.look
  const code=$('raid-code').value.toUpperCase().trim(),number=online.on?$('raid-sid').value.replace(/[๐-๙]/g,d=>'๐๑๒๓๔๕๖๗๘๙'.indexOf(d)).replace(/\s/g,''):''
  if(number===TEACHER_CODE)return scoresOpen()
  if(!/^[A-Z2-9]{6}$/.test(code)||!body.nick){$('raid-error').textContent='กรอกรหัส 6 ตัวและชื่อเล่น';return}
  if(online.on){
   // Checked by the server against the school register; never saved on this device
   body.sid=number
   if(!/^\d{1,15}$/.test(body.sid)){$('raid-error').textContent='กรอกเลขประจำตัวนักเรียนเป็นตัวเลข ใส่เลข 0 ข้างหน้าด้วย';return}
  }
  raidSession={token:raidPending||(raidPending=raidToken()),code}
 }else{
  lesson=lessons[Number($('raid-lesson').value)];save('last',lesson.id)
  const rounds=Number($('raid-length').value)
  if(mode==='solo'){raidReset();play(2,null,{...raidPrefs,hp:rounds,lives:Math.ceil(rounds*.55)});return}
  body={skin:raidPrefs.skin,rounds,seconds:Number($('raid-secs').value),title:lesson.name,cards:lesson.cards.map(({t,d})=>({t,d}))}
  raidSession={token:raidPending||(raidPending=raidToken()),code:'',host:true}
 }
 raidFetch(join?'join':'create',body)
}
function raidExit(){
 if(!raidView){show();return}
 const host=raidView.host
 const canLeave=raidView.phase==='wait'
 popup(host?'ปิดห้องนี้ไหม?':'ออกจากสนามหรือไม่',`<p>${host?'การปิดห้องจะยุติเกมและลบข้อมูลของห้องนี้สำหรับทุกคน':canLeave?'คุณเข้าห้องใหม่ได้ก่อนครูเริ่มเกม':'หากออกระหว่างเล่น ระบบจะนับข้อที่ไม่ได้ตอบเป็นพลังที่เสียไป '+(online.on?'กลับเข้าได้จากหน้าหลักในเครื่องนี้':'สามารถกลับเข้าด้วยลิงก์เดิมในแท็บนี้')}</p>${elBtn('กลับไปเล่น','modal.close()','primary')}${elBtn(host?'ปิดห้องทุกคน':'ออกจากห้อง',host?"raidFetch('close')":canLeave?"raidFetch('leave')":'show()','danger')}`)
}
function raidSchedule(ms=1450){
 clearTimeout(raidTimer)
 raidTimer=setTimeout(()=>raidFetch('state'),ms)
}
async function raidFetch(op,data={}){
 if(!raidSession)return
 if(raidBusy&&op==='state'){raidSchedule(550);return}
 if(raidBusy&&(op==='answer'||op==='buzz'))return
 const seq=++raidSerial
 clearTimeout(raidTimer)
 if(op!=='state')raidBusy=true
 if(op==='answer')document.querySelectorAll('.raid-answers button').forEach(btn=>btn.disabled=true)
 $('raid-error').textContent=''
 try{
  const r=await raidRequest({op,...raidSession,...data})
  if(seq!==raidSerial)return
  if(r.closed){raidForget();show();return}
  raidApply(r)
 }catch(err){
  if(seq!==raidSerial)return
  if(/^buzz/.test(op)&&err.message==='ไม่รู้จักคำสั่งนี้')err.message='ห้อง Buzzer ยังใช้ไม่ได้ ต้องติดตั้งส่วนฐานข้อมูลของ Buzzer ก่อน'
  if(op==='buzz'&&typeof buzzPressed!=='undefined'){buzzPressed=0;buzzDraw()}
  raidFail(err,op)
 }finally{if(seq===raidSerial)raidBusy=false}
}
function raidApply(r){
  if(!raidView){
   gatePass($('raid-sid')?.value)
   raidSession.code=r.code
   try{sessionStorage.setItem('raid:'+r.code,JSON.stringify(raidSession))}catch{}
   if(online.on)save('room',{...raidSession,until:r.expires})
   history.replaceState(null,'','?room='+r.code)
  }
  // Merged Supabase views keep the time left as it was when the message arrived
  const old=raidView
  raidMode='active'
  if(!online.on||!old||old.rev!==r.rev||old.remaining!==r.remaining)raidUntil=Date.now()+r.remaining
  raidView=r
  renderRoom(r,old)
  if(!['won','lost'].includes(r.phase))raidSchedule(online.on?Math.max(200,online.wait({...r,remaining:raidUntil-Date.now()})):r.phase==='wait'?1750:Math.max(350,Math.min(1200+Math.random()*350,r.remaining+75)))
}
function raidFail(err,op='state'){
  if(!$('raid-main'))return
  const ended=[403,404].includes(err.status)&&(!raidMode||raidView)
  if(ended){
   clearTimeout(raidTimer);clearInterval(raidCountdown);raidForget();online.drop();raidSerial++;raidBusy=false
   raidView=null;raidSession=null;modal.close()
   $('raid-main').innerHTML='<div class="panel stack"><h3>'+esc(err.message)+'</h3>'+elBtn('กลับหน้าหลัก','show()','primary')+'</div>';return
  }
  if(op==='close'||op==='leave')modal.close()
  $('raid-error').textContent=err.message
  if(!raidView&&op==='state'){$('raid-error').textContent='กำลังลองเชื่อมต่ออีกครั้ง…';raidSchedule(2500)}
  if(raidView){
   if(op==='answer')document.querySelectorAll('.raid-answers button').forEach(btn=>btn.disabled=false)
   raidSchedule(online.on?2500+Math.random()*1500:1700)
  }
}
// Realtime: a merged view, an ending, or null for "ask the server again"
online.onPush(next=>{
 if(!raidSession||screen!=='raid')return
 if(next instanceof Error)return raidFail(next)
 if(!raidView||!next)return raidFetch('state')
 if($('raid-error'))$('raid-error').textContent=''
 raidApply(next)
})
if(online.on){
 const wake=()=>{if(document.visibilityState==='visible'&&raidSession&&raidView&&!['won','lost'].includes(raidView.phase))raidFetch('state')}
 document.addEventListener('visibilitychange',wake);addEventListener('online',wake)
}
function raidInvite(code){
 const url=new URL(raidBase||location.href)
 url.search='?room='+code;url.hash='';return url.href
}
async function roomQR(code){
 const url=raidInvite(code);raidQR=url
 try{if(!window.qrcode)await loadScript('lib/qrcode.js')
  const qr=qrcode(0,'M');qr.addData(url);qr.make()
  if($('room-qr')&&raidQR===url)$('room-qr').src=qr.createDataURL(6,26)
 }catch{if($('room-qr'))$('room-qr').hidden=true}
}
async function copyRoom(){
 const url=raidInvite(raidView.code)
 try{await navigator.clipboard.writeText(url);flash('คัดลอกลิงก์แล้ว')}
 catch{const f=$('invite-link');f.focus();f.select();if(document.execCommand('copy'))flash('คัดลอกลิงก์แล้ว');else flash('กดคัดลอกที่ข้อความซึ่งเลือกไว้')}
}
function setRaidBase(value){raidBase=value;$('invite-link').value=raidInvite(raidView.code);roomQR(raidView.code)}
function roster(r){
 return r.members.map((m,i)=>`<div class="raider ${m.self?'is-me':''}"><i style="background:${teamLooks[m.look][1]}">${i+1}</i><b>${esc(m.name)}</b>${r.host&&r.phase==='wait'?'<button aria-label="นำผู้เล่นออก" onclick="removeRaider('+i+')">'+icon('close',16)+'</button>':'<small>'+(r.phase==='wait'?teamLooks[m.look][0]:m.points+' แต้ม')+'</small>'}</div>`).join('')
}
function removeRaider(i){
 const name=raidView.members[i]?.name
 if(name&&confirm('นำ '+name+' ออกจากห้องหรือไม่'))raidFetch('remove',{nick:name})
}
function showLobby(r,old){
 if(!old||old.phase!=='wait'){
  const bases=window.LAN_URLS||[]
  if(bases.length)raidBase=bases[0]
  $('raid-label').textContent=r.host?'ห้องของครู':'รอรวมทีม'
  $('raid-main').innerHTML=`<div class="stack"><div class="room-ticket"><div><p>${esc(r.title)}</p><b>รหัสห้อง</b><div class="room-number">${r.code}</div><p>${r.rounds} ข้อ · ข้อละ ${r.seconds} วินาที</p></div>
  ${r.host?'<img id="room-qr" alt="สแกนเพื่อเข้าห้อง">':'<div class="waiting-avatar">'+portrait(false,r.members.find(m=>m.self)?.look)+'</div>'}</div>
  ${r.host?`${bases.length>1?'<label>เลือกเครือข่ายของโรงเรียน<select onchange="setRaidBase(this.value)">'+bases.map(x=>'<option>'+esc(x)+'</option>').join('')+'</select></label>':''}<div class="row"><input id="invite-link" class="flex" aria-label="ลิงก์ให้เพื่อนร่วมทีม" readonly value="${esc(raidInvite(r.code))}">${elBtn('คัดลอกลิงก์','copyRoom()','mini','share')}</div>${/^(localhost|127\.0\.0\.1)$/.test(new URL(raidInvite(r.code)).hostname)?'<p class="raid-note">ยังไม่พบ IP ของวง Wi-Fi ลิงก์นี้ใช้ได้เฉพาะเครื่องครู ให้เปิดเซิร์ฟเวอร์ในโหมด LAN แล้วเลือก IP ที่นักเรียนเข้าถึงได้</p>':''}`:''}
  <div class="row spread"><h3 id="team-title"></h3><span class="tag" id="boss-size"></span></div>
  <div id="room-members" class="room-members"></div>
  ${r.host?'<button class="btn primary big" id="begin-raid" onclick="raidFetch(\'start\')">เริ่มต่อสู้</button>':'<div class="raid-note">เข้าทีมแล้ว เมื่อครูเริ่มเกม คำถามจะปรากฏที่นี่</div>'}</div>`
  if(r.host)roomQR(r.code)
 }
 $('team-title').textContent='ทีมของเรา · '+r.count+'/60'
 $('boss-size').textContent=r.count>=2?'พลังบอส '+Math.ceil(65*r.rounds*r.count/100):'ขั้นต่ำ 2 คน'
 if(!old||JSON.stringify(r.members)!==JSON.stringify(old.members))$('room-members').innerHTML=roster(r)||'<p>รอนักเรียนเข้าห้อง…</p>'
 if(r.host){$('begin-raid').disabled=r.count<2;$('begin-raid').textContent=r.count>=2?'เริ่มต่อสู้ · '+r.count+' คน':'รอนักเรียนอย่างน้อย 2 คน'}
}
function raidTick(){
 const remaining=Math.max(0,raidUntil-Date.now()),n=Math.ceil(remaining/1000)
 if($('raid-clock')){$('raid-clock').textContent=n+' วิ';$('raid-clock').classList.toggle('urgent',n<=5)}
 if(!remaining&&raidView?.phase==='play')document.querySelectorAll('.raid-answers button').forEach(b=>b.disabled=true)
}
function raidStrike(r){
 const stage=$('arena')
 const swing=(kind,id,amount,now,max)=>{
  if($('arena')!==stage)return
  stage.classList.remove('hero-turn','boss-turn');void stage.offsetWidth;stage.classList.add(kind)
  stage.querySelector('.duel-damage').textContent='−'+amount
  $(id+'-bar').setAttribute('aria-valuenow',now);$(id+'-bar').firstElementChild.style.width=100*now/max+'%'
  $(id+'-value').textContent=now+'/'+max
  if(!now)stage.classList.add(id==='boss'?'won':'lost')
 }
 const {hits,miss}=r.last
 if(hits)swing('hero-turn','boss',hits,r.hp,r.needed)
 if(miss)setTimeout(()=>swing('boss-turn','hero',miss,r.lives,r.maxLives),hits?1500:0)
}
// Damage first, then total answering time when the server measured it
function raidRanks(r){
 const list=r.members.map((m,i)=>({...m,i})).sort((a,b)=>b.points-a.points||(a.ms??0)-(b.ms??0)||a.i-b.i)
 let place=0
 return list.map((m,i)=>{const p=list[i-1];if(!p||p.points!==m.points||(p.ms??0)!==(m.ms??0))place=i+1;return {...m,place}})
}
function raidResults(r,me){
 const ranks=raidRanks(r),mvp=ranks[0]?.points?ranks[0]:null,mine=ranks.find(m=>m.self)
 const row=m=>`<li class="raider ${m.self?'is-me':''} place-${m.place}"><i style="background:${teamLooks[m.look][1]}">${m.place}</i><b>${esc(m.name)}</b><span class="rank-bar"><span style="width:${100*m.points/r.turn}%"></span></span><small>${m.points}</small></li>`
 const top=ranks.filter((m,i)=>i<10||m.self),rest=ranks.filter(m=>!top.includes(m))
 const wrong=(r.review||[]).map((v,i)=>({...v,q:r.summary[i][0],a:r.summary[i][1]}))
 const missed=r.host?wrong.filter(v=>v.miss).sort((a,b)=>b.miss-a.miss).slice(0,8):wrong.filter(v=>v.pick!==v.a)
 return `<div class="panel stack raid-summary"><h2>${r.phase==='won'?'ปราบครูเนมสำเร็จ!':'ทีมของเราพลังหมดแล้ว'}</h2><p>พลังโจมตีรวม ${r.total} / ${r.needed} · เล่นไป ${r.turn} ข้อ</p>
 ${mvp?`<div class="mvp"><div class="mvp-art">${portrait(false,mvp.look)}</div><div><b class="tag">MVP ของทีม</b><h2>${esc(mvp.name)}</h2><p>สร้างความเสียหาย ${mvp.points} หน่วย${mvp.ms?' · ตอบถูกเฉลี่ย '+(mvp.ms/mvp.points/1000).toFixed(1)+' วินาที':''}</p></div></div>`:''}
 ${mine?`<p class="raid-note"><b>คุณได้อันดับ ${mine.place} จาก ${r.count} คน</b> · โจมตีบอส ${mine.points} หน่วย</p>`:''}
 <h3>อันดับผู้สร้างความเสียหาย</h3><ol class="ranks">${top.map(row).join('')}</ol>${rest.length?`<details><summary>ดูอันดับครบ ${r.count} คน</summary><ol class="ranks">${rest.map(row).join('')}</ol></details>`:''}
 ${r.review?`<h3>${r.host?'ข้อที่ห้องนี้พลาดมากที่สุด':'ข้อที่ฉันตอบผิด'}</h3>${missed.length?missed.map(v=>`<div class="missed"><p>${esc(v.q)}</p><p><b>✓ ${esc(v.a)}</b></p><p class="small">${r.host?'พลาด '+v.miss+' จาก '+r.count+' คน':v.pick==null?'ไม่ได้ตอบทันเวลา':'ฉันตอบ · '+esc(v.pick)}</p></div>`).join(''):`<p class="raid-note">${r.host?'ทุกคนตอบถูกทุกข้อ':'ตอบถูกทุกข้อ เก่งมาก!'}</p>`}`:''}
 <details><summary>ทบทวนโจทย์และคำตอบทั้งหมด</summary>${r.summary.map(([q,a],i)=>'<p>'+(i+1)+'. '+esc(q)+'<br><b>'+esc(a)+'</b></p>').join('')}</details>${r.host&&online.on?elBtn('ดูคะแนนและโหลด PDF','scoresOpen()','good','stats'):''}${elBtn(r.host?'เปิดห้องใหม่':'เข้าห้องใหม่',r.host?"raidSetup('host')":"raidSetup('join')",'primary','flip')}${elBtn('กลับหน้าหลัก','show()')}</div>`
}
function renderRoom(r,old){
 if(r.buzz&&typeof buzzRender==='function')return buzzRender(r,old)
 const end=['won','lost'].includes(r.phase),reveal=r.phase==='reveal'
 if(r.phase==='wait')return showLobby(r,old)
 if(old&&r.phase===old.phase&&r.turn===old.turn&&old.pick===r.pick){
  if($('team-count'))$('team-count').textContent='ตอบแล้ว '+r.answered+'/'+r.count
  return
 }
 clearInterval(raidCountdown)
 const me=r.members.find(m=>m.self)
 $('raid-label').textContent='ปราบครูเนม · '+r.code
 // On a reveal the bars start from the previous round, then raidStrike plays the damage
 const spent=r.turn*r.count-r.total
 const field=arena(reveal?{raid:r,hp:Math.max(0,r.needed-r.total+r.last.hits),lives:Math.max(0,r.maxLives-spent+r.last.miss)}:{raid:r,hp:r.hp,lives:r.lives})
 if(end){
  $('raid-main').innerHTML=`<div class="stack">${field}${raidResults(r,me)}</div>`
  beep(r.phase==='won');window.scrollTo(0,0);return
 }
 const locked=r.host||r.pick!==null||reveal
 const row=r.options.map((v,j)=>`<button class="choice ${reveal?(j===r.key?'right':j===r.pick?'wrong':''):j===r.pick?'chosen':''}" ${locked?'disabled':''} onclick="raidFetch('answer',{turn:${r.turn},index:${j}})"><span class="duel-letter">${'กขคง'[j]}</span><span class="flex">${esc(v)}</span></button>`).join('')
 const feedback=reveal?`<div class="raid-note answer-recap"><b>${r.host?'เฉลย':r.pick===null?'หมดเวลา':r.pick===r.key?'ถูกต้อง! คุณช่วยทีม +1':'เฉลย'} · ${esc(r.options[r.key])}</b><p>โจมตีบอส ${r.last.hits} หน่วย · ทีมเสียพลัง ${r.last.miss} หน่วย</p></div>`:`<div class="raid-note">${r.host?'จอครู · รอนักเรียนส่งคำตอบ':locked?'ส่งคำตอบแล้ว รอเพื่อนร่วมทีม…':'เลือกคำตอบให้ตรงกับโจทย์ ตอบได้หนึ่งครั้ง'}</div>`
 $('raid-main').innerHTML=`<div class="raid-field stack">${field}<div class="duel-question"><div class="row spread"><b>ข้อ ${r.turn}/${r.rounds}</b><span id="team-count">ตอบแล้ว ${r.answered}/${r.count}</span><span class="tag" id="raid-clock"></span></div><h3>${esc(r.question)}</h3></div><div class="answers raid-answers">${row}</div>${feedback}<div class="raid-foot">${esc(r.title)} · ทีม ${r.count} คน · โจมตีรวม ${r.total}${me?' · ฉัน '+me.points:''}</div></div>`
 if(reveal){
  raidStrike(r)
  const positive=r.last.hits>=r.last.miss
  beep(me?me.answered&&r.pick===r.key:positive)
 }
 raidTick();raidCountdown=setInterval(raidTick,250)
 if(old?.turn!==r.turn)window.scrollTo(0,0)
}

