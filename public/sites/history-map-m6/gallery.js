function fromStory(i){
 if(modal.open)modal.close()
 room=rooms.findIndex(r=>r.works.includes(i));work=i
 openPicture();museum.showModal()
}
const rooms=[{title:'ชีวิตและสังคม',works:[1,0,2,3],color:'#1a625d',era:'1814–1893'},{title:'บาดแผลสงคราม',works:[4,5,6,7],color:'#683f42',era:'1919–1940'},{title:'อำนาจและสิทธิ',works:[8,9],color:'#294d79',era:'1951–1964'}]
const gallery=$('gallery')
gallery.innerHTML='<h2>'+icon('layers')+'ประวัติศาสตร์ผ่านภาพวาด</h2><button class="artDoor" onclick="enterMuseum()"><span class="doorText"><small>HISTORY THROUGH ART</small><b>ถ้าภาพนี้พูดได้…</b><span>3 ห้องจัดแสดง · 10 ผลงาน</span><strong>'+icon('box')+'เข้าพิพิธภัณฑ์ 3 มิติ</strong></span><span class="doorArt">'+[2,3,9].map(i=>'<img src="art/'+i+'.jpg" alt="">').join('')+'</span></button>'
const museum=document.createElement('dialog')
museum.id='museum';museum.setAttribute('aria-label','พิพิธภัณฑ์ประวัติศาสตร์ผ่านภาพวาด')
document.body.appendChild(museum)
let room=0,work=0,view='hall',tabArt=0,spot=-1,compareId=1
const thoughts={},feelings={},moods=['มีหวัง','ฮึกเหิม','อึดอัด','กลัว','เศร้า','โดดเดี่ยว','สงสัย','สะเทือนใจ']
const plateImg=i=>'<img src="art/'+i+'.jpg" alt="'+collection[i].alt+'" draggable="false">'
const artwork=()=>collection[work]
const museumHead=()=>'<div class="mh"><button onclick="'+(view==='hall'?'museum.close()':view==='pair'?'detail()':'hall()')+'">'+icon(view==='hall'?'map':'layers')+(view==='hall'?(player.open?'กลับฉาก':'แผนที่'):view==='pair'?'กลับไปดูภาพ':'ห้องจัดแสดง')+'</button><b>History Through Art</b><button aria-label="ปิดพิพิธภัณฑ์" onclick="museum.close()">'+icon('x')+'</button></div>'
function fillGallery(s){
 museum.style.setProperty('--wall',rooms[room].color)
 museum.innerHTML=museumHead()+s
 museum.scrollTop=0
 if(museum.open) museum.querySelector('.mh button').focus({preventScroll:true})
}
function enterMuseum(r=0){
 room=r;work=rooms[r].works[0];hall();museum.showModal()
}
$('museumEntry').onclick=()=>enterMuseum(0)
function switchRoom(r){room=r;work=rooms[r].works[0];hall()}
function turn(n){
 const a=rooms[room].works
 work=a[(a.indexOf(work)+a.length+n)%a.length]
 if(view==='hall')hall(n);else{tabArt=0;detail()}
}
function hall(direction=0){
 view='hall';const a=rooms[room].works,ix=a.indexOf(work),p=artwork()
 let walls=['leftWall','backWall','rightWall'].map((cl,j)=>{
 const i=a[(ix+j-1+a.length)%a.length]
 const info=(a.length===2&&j===2)
 return '<div class="wall '+cl+'"><div class="lamp"></div>'+(info?'<div class="wallLabel">สิทธิของใคร<br>เสียงของใคร</div>':'<button class="frameArt" aria-label="'+(j===1?'เปิดภาพ ':'หันไปดู ')+collection[i].title+'" onclick="'+(j===1?'openPicture()':'turn('+(j-1)+')')+'">'+plateImg(i)+'</button>')+'</div>'
 }).join('')
 fillGallery('<div class="roomBar">'+rooms.map((r,i)=>'<button onclick="switchRoom('+i+')" aria-pressed="'+(room===i)+'"><b>'+r.title+'</b><small>'+r.era+'</small></button>').join('')+'</div><div class="hall"><div class="floor"></div><div class="walls">'+walls+'</div><div class="rope"><i></i><i></i></div></div><div class="labelArt"><small>ห้อง '+(room+1)+' · ภาพ '+(ix+1)+' จาก '+a.length+'</small><h3>'+p.title+'</h3>'+p.artist+' · '+p.year+'<div class="tourButtons"><button onclick="turn(-1)">ก่อนหน้า</button><button class="sun" onclick="openPicture()">'+icon('locate-fixed')+'สำรวจภาพ</button><button onclick="turn(1)">ถัดไป</button></div><p class="fine">ปัดซ้ายขวาเพื่อเปลี่ยนภาพ หรือแตะกรอบภาพที่ต้องการดู</p></div><p class="notice">บางภาพแสดงความรุนแรง ความสูญเสีย หรือการเหยียดผิว เลือกข้ามภาพได้</p>')
 const stage=museum.querySelector('.hall')
 if(direction&&!matchMedia('(prefers-reduced-motion: reduce)').matches)stage.querySelector('.walls').animate([{transform:'translateX('+direction*8+'%) rotateY('+direction*-12+'deg)'},{transform:'none'}],{duration:350,easing:'ease-out'})
 let startX,slid=false
 stage.onpointerdown=e=>{startX=e.clientX;slid=false}
 stage.onpointerup=e=>{if(startX==null)return;let diff=e.clientX-startX;startX=null;if(Math.abs(diff)>40){slid=true;turn(diff<0?1:-1)}}
 stage.addEventListener('click',e=>{if(slid)e.stopImmediatePropagation()},true)
}
function openPicture(){tabArt=0;detail()}
function detail(){
 view='detail';spot=-1
 const p=artwork()
 fillGallery('<div class="detailWrap"><section class="artPreview"><div class="painting"><div class="paperArt">'+plateImg(work)+p.look.map(([x,y,title],i)=>'<button class="hot" style="left:'+x+'%;top:'+y+'%" aria-label="'+title+'" onclick="focusSpot('+i+')">'+(i+1)+'</button>').join('')+'</div></div><div class="viewActions"><button onclick="zoomArt()">'+icon('maximize')+'ขยายภาพ</button><button onclick="pair('+p.pair+')">'+icon('layers')+'เทียบภาพ</button></div></section><section class="artText"><div class="smallArt">'+p.artist+' · '+p.year+'</div><h3>'+p.title+'</h3><div class="thaiName">'+p.th+'</div><div class="artTabs">'+['ลองมอง','สังคมยุคนั้น','ตีความ'].map((t,i)=>'<button onclick="artTab('+i+')">'+t+'</button>').join('')+'</div><div id="artPane"></div></section></div><div class="detailNav"><button onclick="turn(-1)">ภาพก่อนหน้า</button><button onclick="hall()">กลับห้อง</button><button onclick="turn(1)">ภาพถัดไป</button></div>')
 artTab(tabArt)
}
function artTab(n){
 tabArt=n;const p=artwork()
 museum.querySelectorAll('.artTabs button').forEach((el,i)=>el.setAttribute('aria-pressed',n===i))
 const links='<div class="artLinks"><a href="'+p.url+'" target="_blank" rel="noopener">'+p.museum+' · ดูข้อมูลผลงาน</a><a href="'+reproductions[work]+'" target="_blank" rel="noopener">ที่มาของไฟล์ภาพ</a></div>'
 let html=''
 if(n===0)html='<div id="obs" aria-live="polite">'+(spot<0?'<p>แตะหมายเลข 1–3 บนภาพ แล้วลองบอกสิ่งที่เห็นก่อนอ่านเรื่องราว</p>':'<b>'+p.look[spot][2]+'</b><p>'+p.look[spot][3]+'</p>')+'</div><b>ภาพนี้ทำให้คุณรู้สึกอย่างไร</b><div class="moods">'+moods.map((m,i)=>'<button aria-pressed="'+(feelings[work]===i)+'" onclick="feel('+i+')">'+m+'</button>').join('')+'</div><label for="reflection">รายละเอียดใดในภาพทำให้รู้สึกเช่นนั้น</label><textarea id="reflection" rows="2" maxlength="900" placeholder="ฉันสังเกตเห็น… จึงคิดว่า…"></textarea><small class="fine">เก็บคำตอบไว้ในหน้านี้จนกว่าจะรีโหลด</small>'
 if(n===1)html='<h4>ผู้คนกำลังเผชิญอะไร</h4><p>'+p.context+'</p><div class="thought"><b>ย้อนดูภาพอีกครั้ง</b><p>เมื่อรู้บริบทแล้ว คุณเห็นสิ่งใดเพิ่มขึ้น ลองชี้หลักฐานหนึ่งจุดที่เปลี่ยนความคิดของคุณ</p></div>'
 if(n===2)html='<h4>ศิลปินอาจกำลังสื่ออะไร</h4><p>'+p.reading+'</p><div class="thought"><b>ชวนแลกเปลี่ยน</b><p>'+p.ask+'</p></div><p>ลองยกหลักฐานจากภาพ 2 จุดเพื่อสนับสนุนคำตอบของคุณ</p>'
 $('artPane').innerHTML=html+links
 if(!n){$('reflection').value=thoughts[work]||'';$('reflection').oninput=e=>thoughts[work]=e.target.value}
}
function feel(i){
 feelings[work]=feelings[work]===i?undefined:i
 museum.querySelectorAll('.moods button').forEach((el,n)=>el.setAttribute('aria-pressed',feelings[work]===n))
}
function focusSpot(i){
 spot=i;artTab(0)
 museum.querySelectorAll('.hot').forEach((el,n)=>el.setAttribute('aria-pressed',i===n))
 if($('obs').getBoundingClientRect().bottom>innerHeight*.94)$('obs').scrollIntoView({block:'center'})
}
function zoomArt(){
 const z=document.createElement('dialog');z.id='zoomArt'
 z.innerHTML='<div class="zoomBar"><button aria-label="ย่อภาพ">−</button><b>100%</b><button aria-label="ขยายเพิ่ม">+</button><button>ปิด</button></div><div class="zoomBox">'+plateImg(work)+'</div>'
 document.body.appendChild(z);z.showModal()
 const pic=z.querySelector('img'),pane=z.querySelector('.zoomBox'),btn=z.querySelectorAll('button')
 let zoom=1,tx=0,ty=0,drag
 function update(v){
 zoom=Math.min(4,Math.max(1,v));tx=clamp(tx,-pane.clientWidth*(zoom-1)/2,pane.clientWidth*(zoom-1)/2);ty=clamp(ty,-pane.clientHeight*(zoom-1)/2,pane.clientHeight*(zoom-1)/2)
 pic.style.transform='translate('+tx+'px,'+ty+'px) scale('+zoom+')';z.querySelector('b').textContent=Math.round(zoom*100)+'%'
 btn[0].disabled=zoom===1;btn[1].disabled=zoom===4
 }
 update(1);btn[0].onclick=()=>update(zoom-.5);btn[1].onclick=()=>update(zoom+.5);btn[2].onclick=()=>z.close()
 pane.onpointerdown=e=>{pane.setPointerCapture(e.pointerId);drag=[e.clientX-tx,e.clientY-ty]}
 pane.onpointermove=e=>{if(drag){tx=e.clientX-drag[0];ty=e.clientY-drag[1];update(zoom)}}
 pane.onlostpointercapture=()=>drag=null;pane.ondblclick=()=>update(zoom>1?1:2)
 z.onclose=()=>z.remove()
}
function pair(i){
 view='pair';compareId=i
 const q=[work,i].includes(1)&&[work,i].includes(8)?'ภาพทั้งสองแบ่งผู้ถืออาวุธกับผู้เผชิญอาวุธอย่างไร การเห็นหรือไม่เห็นใบหน้าเปลี่ยนความรู้สึกต่ออำนาจอย่างไร': [work,i].includes(4)&&[work,i].includes(5)?'จิตรกรที่ไปเห็นผู้บาดเจ็บในแนวรบ กับศิลปินที่เคยเป็นทหาร เลือกถ่ายทอดผลของสงครามต่างกันอย่างไร':'มองหาจุดที่ศิลปินดึงสายตาเราในแต่ละภาพ ใครมีอำนาจ ใครเปราะบาง และอะไรในภาพทำให้คิดเช่นนั้น'
 fillGallery('<div class="pairHeading"><b>เปรียบเทียบสองผลงาน</b><select aria-label="เลือกผลงานที่สอง" onchange="pair(+this.value)">'+collection.map((p,j)=>j===work?'':'<option value="'+j+'" '+(j===i?'selected':'')+'>'+p.title+'</option>').join('')+'</select></div><div class="pairGrid">'+[work,i].map(n=>'<section><div>'+plateImg(n)+'</div><strong>'+collection[n].title+'</strong><small>'+collection[n].artist+' · '+collection[n].year+'</small></section>').join('')+'</div><div class="thought compareQ"><b>เหมือนหรือต่าง</b><p>'+q+'</p></div><div class="detailNav"><button onclick="detail()">กลับไปดูภาพแรก</button><button onclick="openOther()">สำรวจภาพที่สอง</button></div>')
}
function openOther(){work=compareId;room=rooms.findIndex(r=>r.works.includes(work));openPicture()}
museum.onkeydown=e=>{if(view==='pair'||e.target.tagName==='TEXTAREA')return;if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();turn(e.key==='ArrowLeft'?-1:1)}}
