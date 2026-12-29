// Buzzer: the teacher opens a round, everyone races to press, the teacher's screen shows who was first.
// The server decides the order and the time. This file only draws the room and sends presses.
// A buzzer room is an ordinary online room (code, QR, join, remove, close come from raid.js) with view.buzz set.
icons.buzz='M4 19H20M6 19V14A6 6 0 0 1 18 14V19M12 4V6M4.5 7.5L6 9M19.5 7.5L18 9'
let buzzTimer,buzzPressed=0,buzzNote='',buzzSeen=new Set()
const buzzMedals=['#ffc935','#c9d3dd','#e8a36b']
function buzzArt(size=150){
 return svg('0 0 160 150',dot(80,128,62,'#f3c069',4,14)+path('M18 124Q18 104 80 104Q142 104 142 124Q142 139 80 139Q18 139 18 124Z','#ffb33f',ink,4)+path('M34 104Q34 52 80 52Q126 52 126 104Z','#ff5a3a',ink,4.5)+path('M50 84Q53 66 70 62','none','#ffd0bd',7)+path('M80 18V34M38 32L49 45M122 32L111 45','none',ink,5),4,'width="'+size+'" height="'+size+'"')
}
function buzzBanner(){
 return `<section class="buzz-banner"><div class="buzz-banner-art">${buzzArt(132)}</div><div class="raid-info"><b class="tag">ครูถาม นักเรียนแข่งกด · 2–60 คน</b><h2><span class="bz">Buzzer</span> ใครกดก่อน</h2><p>ครูเปิดรอบ ทุกเครื่องนับ 3-2-1 พร้อมกัน จอครูเห็นทันทีว่าใครกดก่อน</p><div class="row">${elBtn('เปิด <span class="bz">Buzzer</span>',"raidSetup('buzzer')",'primary','buzz')}${elBtn('เข้าห้อง',"raidSetup('join')",'','game')}</div></div></section>`
}
function buzzSetup(){
 return `<label class="field">ชื่อรอบถาม<input id="buzz-title" maxlength="80" placeholder="เช่น ถามท้ายบท อาณาจักรสุโขทัย"></label>
 <div class="buzz-how"><div>${buzzArt(92)}</div><ol><li>นักเรียนสแกน QR เข้าห้องด้วยชื่อเล่นและเลขประจำตัว มาทีหลังก็เข้าได้</li><li>ครูถามปากเปล่าหรือขึ้นจอ แล้วกด <b>เปิดรอบ</b> ทุกเครื่องนับ 3-2-1 พร้อมกัน</li><li>จอครูเรียงลำดับคนกดพร้อมเวลา 10 คนแรก กด <b>รอบต่อไป</b> เพื่อถามข้อใหม่</li></ol></div>
 ${elBtn('สร้างห้อง <span class="bz">Buzzer</span> และแสดง QR','submitSetup()','primary big','buzz')}`
}
// Server time on this device: views and presses carry the server's clock
const buzzNow=b=>Date.now()+(b.skew||0)
function buzzStage(b){
 if(b.state==='idle')return 'idle'
 if(b.state==='lock')return 'lock'
 return buzzNow(b)<b.go?'count':'live'
}
function buzzName(r,seq){return r.members.find(m=>m.seq===seq)}
const buzzTime=ms=>(ms/1000).toFixed(2)+' วิ'
function buzzHits(r,limit=10){
 const b=r.buzz
 if(!b.hits.length)return `<p class="buzz-empty">${b.state==='open'?'ยังไม่มีใครกด…':b.round?'รอบนี้ไม่มีใครกด':'เปิดรอบแรกเมื่อพร้อม'}</p>`
 return '<ol class="buzz-hits">'+b.hits.slice(0,limit).map(h=>{const m=buzzName(r,h.seq);const key=b.ver+':'+h.seq,fresh=!buzzSeen.has(key);buzzSeen.add(key)
  return `<li class="buzz-hit ${fresh?'fresh':''} ${m?.self?'is-me':''} place-${h.place}"><i style="background:${h.place<=3?buzzMedals[h.place-1]:'#fff'}">${h.place}</i><span class="buzz-face" style="--suit:${teamLooks[m?.look??0][1]}">${portrait(false,m?.look??0)}</span><b>${esc(m?.name??'ออกจากห้องแล้ว')}</b><small>${h.place===1?buzzTime(h.ms):'+'+buzzTime(h.ms-b.hits[0].ms)}</small></li>`}).join('')+'</ol>'
}
function buzzFirsts(r){
 const list=r.buzz.firsts.map(([seq,n])=>({m:buzzName(r,seq),n})).filter(x=>x.m).slice(0,5)
 if(!list.length)return ''
 return `<div class="buzz-firsts"><h3>กดได้ที่ 1 บ่อยที่สุด</h3>${list.map(({m,n})=>`<span class="tag">${esc(m.name)} · ${n} ครั้ง</span>`).join('')}</div>`
}
function buzzHost(r,stage){
 const b=r.buzz,count=Math.max(0,Math.ceil((b.go-buzzNow(b))/1000))
 const head=stage==='idle'?'พร้อมแล้ว ถามคำถามแล้วกดเปิดรอบ':stage==='count'?'ทุกเครื่องกำลังนับ '+count:stage==='live'?'เปิดแล้ว! นักเรียนกดได้':'ปิดรอบที่ '+b.round+' แล้ว'
 const first=b.hits[0]&&buzzName(r,b.hits[0].seq)
 const actions=stage==='count'||stage==='live'?elBtn('ปิดรอบ',"raidFetch('buzz_lock')",'big','close')+elBtn('รอบต่อไป',"raidFetch('buzz_open')",'primary big','flip'):elBtn(b.round?'เปิดรอบที่ '+(b.round+1):'เปิดรอบแรก',"raidFetch('buzz_open')",'primary big','buzz')
 return `<div class="buzz-board stage-${stage}"><div class="row spread"><b class="tag">รอบที่ ${b.round||'-'}</b><span class="tag">${r.count} คนในห้อง</span></div>
 ${first?`<div class="buzz-winner ${buzzSeen.has('w'+b.ver)?'':'fresh'}"><span class="buzz-face" style="--suit:${teamLooks[first.look][1]}">${portrait(false,first.look)}</span><div><small>กดก่อน!</small><h2>${esc(first.name)}</h2><p>${buzzTime(b.hits[0].ms)} หลังเปิดปุ่ม</p></div></div>`:`<h2 class="buzz-head">${stage==='count'?'<span class="buzz-count">'+count+'</span>':''}${head}</h2>`}
 ${(first&&buzzSeen.add('w'+b.ver),'')}${buzzHits(r)}${b.hits.length>=b.cap?'<p class="raid-note">ครบ 10 คนแรกแล้ว คนที่กดหลังจากนี้จะเห็นว่าช้ากว่า 10 คนแรก</p>':''}
 <div class="row buzz-actions">${actions}</div></div>${buzzFirsts(r)}`
}
function buzzStudent(r,stage){
 const b=r.buzz,me=r.members.find(m=>m.self),mine=b.mine,count=Math.max(0,Math.ceil((b.go-buzzNow(b))/1000))
 const late=b.late===b.round&&!mine,pending=buzzPressed===b.round&&!mine&&!late
 const can=stage==='live'&&!mine&&!late&&!pending
 const face=mine?(mine.place===1?'ที่ 1!':'ที่ '+mine.place):late?'ช้าไป':stage==='count'?count:stage==='live'?(pending?'…':'กด!'):stage==='lock'?'ปิด':'รอ'
 const line=mine?(mine.place===1?'เร็วที่สุดในห้อง! ':'คุณกดเป็นคนที่ '+mine.place+' ')+'· '+buzzTime(mine.ms):late?'กดแล้ว แต่ช้ากว่า 10 คนแรก รอบหน้าลองใหม่':stage==='idle'?'รอครูเปิดรอบ ปุ่มจะเปิดพร้อมกันทุกเครื่อง':stage==='count'?'เตรียมตัว… ปุ่มจะเปิดพร้อมกันทุกเครื่อง':stage==='live'?(pending?'ส่งแล้ว รอผล…':'กดให้เร็วที่สุด!'):'ครูปิดรอบแล้ว รอรอบต่อไป'
 const top=b.hits.slice(0,3).map(h=>{const m=buzzName(r,h.seq);return `<span class="tag ${m?.self?'is-me':''}">${h.place}. ${esc(m?.name??'-')}</span>`}).join('')
 return `<div class="buzz-player stage-${stage} ${mine?'got place-'+mine.place:''}"><div class="row spread"><span class="buzz-me"><span class="buzz-face" style="--suit:${teamLooks[me?.look??0][1]}">${portrait(false,me?.look??0)}</span><b>${esc(me?.name||'')}</b></span><b class="tag">รอบที่ ${b.round||'-'}</b></div>
 <button class="buzz-button" id="buzz-button" ${can?'':'disabled'} onpointerdown="buzzPress(event)" onclick="buzzPress(event)" aria-label="กดปุ่ม Buzzer"><span>${face}</span></button>
 <p class="buzz-line" role="status">${esc(buzzNote||line)}</p>${top?`<div class="buzz-top"><small>กดก่อน</small>${top}</div>`:''}</div>`
}
function buzzRender(r,old){
 const b=r.buzz,first=!old?.buzz||old.code!==r.code
 $('raid-label').textContent=(r.host?'Buzzer · ':'Buzzer · ')+r.code
 if(first){
  $('raid-main').innerHTML=r.host?`<div class="stack buzz-room"><div class="buzz-split"><div id="buzz-live"></div><div class="stack"><div class="room-ticket buzz-ticket"><div><p>${esc(r.title)}</p><b>รหัสห้อง</b><div class="room-number">${r.code}</div><p class="small">สแกนหรือเข้าห้องด้วยรหัส</p></div><img id="room-qr" alt="สแกนเพื่อเข้าห้อง"></div><div class="row"><input id="invite-link" class="flex" aria-label="ลิงก์เข้าห้อง" readonly value="${esc(raidInvite(r.code))}">${elBtn('คัดลอกลิงก์','copyRoom()','mini','share')}</div><details class="buzz-roster" open><summary><b id="team-title"></b></summary><div id="room-members" class="room-members"></div></details></div></div></div>`:'<div id="buzz-live"></div>'
  if(r.host)roomQR(r.code)
 }
 if(r.host){
  $('team-title').textContent='นักเรียนในห้อง · '+r.count+'/60'
  if(first||JSON.stringify(r.members)!==JSON.stringify(old.members))$('room-members').innerHTML=roster(r)||'<p>รอนักเรียนเข้าห้อง…</p>'
 }
 if(!first&&old.buzz.ver!==b.ver)buzzNote=''
 buzzDraw()
 if(!first&&r.host&&b.hits.length>old.buzz.hits.length&&!old.buzz.hits.length)beep(true)
 if(!first&&!r.host&&b.mine&&!old.buzz.mine){beep(b.mine.place===1);try{navigator.vibrate?.(b.mine.place===1?[60,40,60]:40)}catch{}}
}
// Redraws the live part only, so the countdown can run without a server call
function buzzDraw(){
 clearTimeout(buzzTimer)
 const r=raidView
 if(!r?.buzz||!$('buzz-live'))return
 const b=r.buzz,stage=buzzStage(b)
 const was=$('buzz-live').dataset.key,key=JSON.stringify([stage,b.ver,b.hits,b.mine,b.late,b.firsts,buzzPressed,buzzNote,stage==='count'?Math.ceil((b.go-buzzNow(b))/1000):0,r.members.length])
 if(was!==key){$('buzz-live').dataset.key=key;$('buzz-live').innerHTML=r.host?buzzHost(r,stage):buzzStudent(r,stage)}
 if(stage==='count'){
  const left=b.go-buzzNow(b)
  buzzTimer=setTimeout(buzzDraw,Math.max(20,Math.min(left,left%1000||1000)+5))
  if(was!==key&&!r.host&&left<=3000)beep(left<1000)
 }
}
function buzzPress(e){
 e?.preventDefault()
 const r=raidView,b=r?.buzz
 if(!b||r.host||buzzStage(b)!=='live'||b.mine||buzzPressed===b.round)return
 buzzPressed=b.round;buzzNote='';buzzDraw()
 raidFetch('buzz',{round:b.round})
}
// A press that came back without a place: too early (clock off), too late, or the round already moved on
function buzzReply(b,res){
 if(res.early){buzzPressed=0;buzzNote='เร็วไปนิด รอให้ปุ่มเปิดแล้วกดอีกครั้ง'}
 else if(res.late)buzzNote=''
 else if(res.missed){buzzPressed=0;buzzNote=res.state==='lock'?'ครูปิดรอบไปแล้ว':''}
 return b
}
