(()=>{
const $=id=>document.getElementById(id)
const ico=(name)=>'<svg class="ic" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.3" aria-hidden="true">'+(symbols[name]||'<path d="'+(name==='left'?'M16 5 9 12l7 7':'M8 5l7 7-7 7')+'"/>')+'</svg>'
const palette={GB:'#67aff0',FR:'#ff866a',DE:'#ffcb49',BE:'#b08ae1',PT:'#ef8fb9',IT:'#42c8b6',ES:'#cc8960',NL:'#ffaa34',US:'#af90e2'}
const labels={P:'สถานีการค้า',E:'เข้ายึดพื้นที่',A:'การปกครอง',C:'อ้างสิทธิ์หรืออยู่ระหว่างขยายอำนาจ',W:'การต่อต้าน',R:'เปลี่ยนผู้ปกครอง',I:'เอกราช'}
const hues={P:'#ffbd2d',R:'#9ca6ad',I:'#80cd71',W:'#ea6740'}
const el=document.createElement('dialog')
el.id='timeShow'
el.setAttribute('aria-label','เล่นแผนที่การขยายอำนาจในเอเชียและแอฟริกา')
el.innerHTML='<div class="tsTop"><div class="tsName">'+ico('globe')+'<span>แผนที่<span class="wide">การล่าอาณานิคม</span></span></div><select id="tsCountry" aria-label="เลือกชาติ">'+Object.keys(atlasFrames).map(k=>'<option value="'+k+'">'+empireData[k].name+'</option>').join('')+'</select><small>เอเชียและแอฟริกา · ค.ศ.</small><button type="button" class="tsButton tsClose" aria-label="ปิดแผนที่" autofocus>'+ico('x')+'</button></div>'+
 '<div class="tsScroll"><div class="tsGrid"><div class="tsLeft"><div class="tsSea"><canvas id="tsCanvas" role="img" aria-label="แผนที่เคลื่อนไหว"></canvas><div class="tsFloat"><b id="tsYear"></b><button type="button" class="tsButton" id="tsZoom" aria-pressed="false"></button></div><span class="tsPlace">'+ico('map-pin')+'<span id="tsSpot"></span></span></div>'+
 '<div class="tsLegend"><span><i class="tsTrade"></i>จุดค้า</span><span><i></i>เขตอำนาจ</span><span><i class="tsClaim"></i>อ้างสิทธิ์</span><span><i style="background:#9ca6ad"></i>เปลี่ยนมือ</span><span><i style="background:#80cd71"></i>เอกราช</span></div>'+
 '<div class="tsDeck"><select id="tsPick" class="tsPick" aria-label="ข้ามไปยังเหตุการณ์"></select><div class="tsSeek"><input id="tsRange" type="range" min="0" step="1" aria-label="เลื่อนเหตุการณ์"><span class="tsCounter"></span></div><div class="tsControls"><button type="button" aria-label="ก่อนหน้า" class="tsButton" id="tsBack">'+ico('left')+'ก่อนหน้า</button><button type="button" class="tsButton" id="tsPlay"></button><button type="button" class="tsButton" id="tsNext" aria-label="ถัดไป">ถัดไป'+ico('right')+'</button><span class="tsClock"><i></i></span><label class="tsSpeed"><span>ความเร็ว</span><select id="tsSpeed" aria-label="ความเร็ว"><option>0.5×</option><option selected>1×</option><option>1.5×</option><option>2×</option></select></label></div></div>'+
 '<div class="tsRead"><div class="tsActions"><b id="tsKind"></b><a id="tsMore" href="empires.html">'+ico('book-open')+'อ่านเรื่องนี้ ›</a></div><h3 id="tsTitle"></h3><p id="tsBody"></p></div></div>'+
 '<div class="tsRight"><div class="tsRail"><div class="tsHead"><span id="tsRoute"></span><small>เลือกช่วงเพื่อหยุดอ่าน · ปี ค.ศ.</small></div><div id="tsList"></div></div></div></div>'+
 '<details class="tsAbout"><summary>วิธีอ่านลูกศร สี และแหล่งข้อมูล</summary><div class="tsNotes"><p>ลูกศรชี้จุดที่กำลังเล่าและทิศทางโดยสังเขป เส้นโค้งไม่ใช่เส้นทางเดินเรือหรือเดินทัพจริง จุดสีเหลืองระบุสถานีการค้า จุดสีขาวระบุเหตุการณ์ก่อนหน้าในลำดับที่เลือกมาในเอเชียและแอฟริกา มีทั้งการค้า สนธิสัญญา และการใช้กำลัง</p><p>สีแสดงเขตอำนาจโดยประมาณในกรณีที่เรียน รวมทั้งรัฐในอารักขาและดินแดนที่บริหารผ่านผู้นำเดิม ลายเฉียงคือขอบเขตอ้างสิทธิ์หรือช่วงที่ยังขยายอำนาจไม่ทั่ว พื้นทรายคือพื้นที่ที่ยังไม่ได้กล่าวถึงในเรื่องนี้</p><p>แต่ละขั้นคือหนึ่งเหตุการณ์ จึงเว้นระยะเวลาไม่เท่ากัน จุดเริ่มและจุดจบเป็นช่วงที่เลือกสอน บางเหตุการณ์รวมหลายปีหรือใช้แนวเขตยุคหลังช่วยบอกตำแหน่ง ภาพจึงไม่ใช่พรมแดนทางกฎหมายรายปี</p><p id="tsRefs"></p><p>ขอบเขตดัดแปลงจาก <a href="https://github.com/aourednik/historical-basemaps">Historical Basemaps</a> และ <a href="https://www.naturalearthdata.com/">Natural Earth</a> · <a href="time-geography.json" download>ข้อมูลแผนที่</a> · <a href="basemap-LICENSE.txt">GPL-3.0</a></p></div></details></div>'
document.body.append(el)
const c=$('tsCanvas'),g=c.getContext('2d'),rail=$('tsList'),country=$('tsCountry'),range=$('tsRange'),speed=$('tsSpeed'),pick=$('tsPick'),play=$('tsPlay'),scroll=el.querySelector('.tsScroll')
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const ease=t=>{t=clamp(t);return t*t*(3-2*t)}
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
let code,steps,at=0,paths,loading,playing=false,finished=false,wide=false,W,H,D,ani=0,elapsed=0,ms=0,tick=0,oldCamera=null,cam=null,picked=false,frame=null
const cache=document.createElement('canvas'),bg=cache.getContext('2d')
const keys=Object.keys(atlasFrames)
function load(){
 if(loading)return loading
 return loading=classroomMapFile('time-geography.json').then(r=>{if(!r.ok)throw Error('geography');return r.json()}).then(data=>{
  paths={}
  for(const [k,polys] of Object.entries(data)){
   if(!Array.isArray(polys))continue
   const p=new Path2D()
   for(const poly of polys){
    p.moveTo(poly[0],poly[1])
    for(let i=2;i<poly.length;i+=2)p.lineTo(poly[i],poly[i+1])
    p.closePath()
   }
   paths[k]=p
  }
  if(el.open){size();tick=performance.now();request()}
 }).catch(()=>{loading=null;playing=false;sync();$('tsTitle').textContent='โหลดแผนที่ไม่ได้ กดเล่นเพื่อลองใหม่'})
}
function size(){
 if(!el.open)return
 W=c.clientWidth;H=c.clientHeight;D=Math.min(2,window.devicePixelRatio||1)
 if(W<1||H<1)return
 c.width=cache.width=Math.round(W*D);c.height=cache.height=Math.round(H*D)
 oldCamera=null;frame=null;render()
}
new ResizeObserver(size).observe(c)
function camera(){
 let [x,y,w]=steps[at].at
 if(wide){
  const box={GB:[-22,125,-38,40],FR:[-22,115,-30,41],IT:[4,57,-6,40],BE:[8,37,-16,9],PT:[-22,110,-31,41],DE:[-6,48,-34,18],US:[115,129,3,22],ES:[-23,133,-6,43],NL:[9,145,-39,11]}[code]
  const [a,b,l,h]=box;x=(a+b)/2;y=(l+h)/2;w=Math.max((b-a)*1.04,(h-l)*W/(H*.74))
 }
 const unit=Math.min(W/w,H/(w*.56))
 return [x,-y,unit]
}
function moveCamera(t){
 const to=camera()
 if(!oldCamera||t>=1||reduce.matches)return to
 const p=ease(t),a=oldCamera
 const travel=Math.hypot(a[0]-to[0],a[1]-to[1])
 return [a[0]+p*(to[0]-a[0]),a[1]+p*(to[1]-a[1]),1/((1-p)/a[2]+p/to[2]+Math.sin(Math.PI*p)*travel/W*.55)]
}
function project(x,y){return [W*.5+(x-cam[0])*cam[2],H*.52+(-y-cam[1])*cam[2]]}
function transform(ctx,offset=0){
 const [cx,cy,z]=cam
 ctx.setTransform(D*z,0,0,D*z,D*(W*.5-cx*z),D*(H*.52-cy*z+offset))
}
function screen(ctx){ctx.setTransform(D,0,0,D,0,0)}
function territory(ctx,key,kind){
 const path=paths[key]
 if(!path)return
 const z=cam[2]
 ctx.save()
 transform(ctx)
 ctx.fillStyle=kind==='='?hues.I:kind==='~'?hues.R:kind==='?'?'#ffe7ab':palette[code]
 ctx.fill(path,'evenodd')
 if(kind==='?'){
  ctx.save();ctx.clip(path,'evenodd');screen(ctx)
  ctx.beginPath();ctx.lineWidth=2.1;ctx.strokeStyle='#906124'
  for(let x=-H;x<W;x+=8){ctx.moveTo(x,H);ctx.lineTo(x+H,0)}
  ctx.stroke();ctx.restore()
 }
 ctx.lineWidth=1.05/z;ctx.strokeStyle='#624837';ctx.stroke(path);ctx.restore()
}
const waters=[[65,13,13,'ทะเลอาหรับ'],[88,12,11,'อ่าวเบงกอล'],[75,-10,44,'มหาสมุทรอินเดีย'],[114,13,9,'ทะเลจีนใต้'],[132,15,20,'ทะเลฟิลิปปินส์'],[111,-5.4,5.6,'ทะเลชวา'],[-16,-13,32,'มหาสมุทรแอตแลนติก'],[17,35,13,'ทะเลเมดิเตอร์เรเนียน'],[0,1,13,'อ่าวกินี'],[50,12.5,6,'อ่าวเอเดน']]
function paintBase(){
 const z=cam[2]
 screen(bg)
 const grad=bg.createLinearGradient(0,0,0,H);grad.addColorStop(0,'#95d5e9');grad.addColorStop(1,'#bbe9e3')
 bg.fillStyle=grad;bg.fillRect(0,0,W,H)
 bg.beginPath();const step=[1,2,5,10,15,20,30].find(s=>s*z>36)||30
 for(let v=-180;v<=180;v+=step){
  const [x,y]=project(v,v);bg.moveTo(x,0);bg.lineTo(x,H);bg.moveTo(0,y);bg.lineTo(W,y)
 }
 bg.lineWidth=.9;bg.strokeStyle='#34758935';bg.stroke()
 transform(bg,Math.min(5,z*.35));bg.fillStyle='#926947';bg.fill(paths.land,'evenodd')
 transform(bg);bg.fillStyle='#f2dfb6';bg.fill(paths.land,'evenodd');bg.strokeStyle='#735539';bg.lineWidth=1.1/z;bg.lineJoin='round';bg.stroke(paths.land)
 const prev=at?steps[at-1].areas:{}
 for(const [k,kind] of Object.entries(prev))territory(bg,k,kind)
 screen(bg)
 bg.save()
 bg.font='600 '+(W<440?11:13)+'px Thai,sans-serif'
 bg.textAlign='center'
 bg.fillStyle='#236278'
 const [tx,ty]=project(...steps[at].at)
 for(const [lon,lat,width,title] of waters){
  const [x,y]=project(lon,lat)
  const textWidth=bg.measureText(title).width
  if(width*z<textWidth||x<textWidth/2+6||x>W-textWidth/2-6||y<62||y>H-50||Math.hypot(x-tx,y-ty)<63)continue
  bg.fillText(title,x,y)
 }
 bg.restore()
 screen(bg)
}
function dot(ctx,x,y,r,fill,stroke='#473527',line=1.5){
 ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fillStyle=fill;ctx.fill()
 if(line){ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke()}
}
function arrow(x,y,x0,y0,p,color){
 const dx=x-x0,dy=y-y0,len=Math.max(1,Math.hypot(dx,dy))
 if(p<=0||len<14)return
 const bend=Math.min(42,len*.27),cx=(x0+x)/2+dy/len*bend,cy=(y0+y)/2-dx/len*bend
 const q=1-p,tx=q*q*x0+2*q*p*cx+p*p*x,ty=q*q*y0+2*q*p*cy+p*p*y
 const bx=x0+p*(cx-x0),by=y0+p*(cy-y0)
 const angle=Math.atan2(ty-by,tx-bx)
 g.save();g.lineCap='round';g.lineJoin='round'
 g.beginPath();g.moveTo(x0,y0);g.quadraticCurveTo(bx,by,tx,ty)
 g.strokeStyle='#fff9e6';g.lineWidth=7.5;g.stroke()
 g.strokeStyle=color;g.lineWidth=4;g.stroke()
 g.translate(tx,ty);g.rotate(angle);g.beginPath();g.moveTo(6,0);g.lineTo(-9,-8);g.lineTo(-6,0);g.lineTo(-9,8);g.closePath()
 g.strokeStyle='#fff9e6';g.lineWidth=3;g.stroke();g.fillStyle=color;g.fill();g.restore()
}
function render(){
 if(!paths||!steps||!W||!H||!el.open)return
 const ev=steps[at],reduced=reduce.matches
 const seconds=elapsed/1000
 const focus=reduced?1:ease(seconds/.85)
 cam=moveCamera(focus)
 if(frame!==cam.join()) {paintBase();frame=cam.join()}
 g.setTransform(1,0,0,1,0,0);g.drawImage(cache,0,0);screen(g)
 const [x,y]=project(...ev.at)
 const reveal=reduced?1:ease((seconds-1.18)/1.8)
 if(reveal>0){
  g.save()
  if(reveal<1){g.beginPath();g.arc(x,y,Math.hypot(Math.max(x,W-x),Math.max(y,H-y))*reveal,0,Math.PI*2);g.clip()}
  const prev=at?steps[at-1].areas:{}
  if(ev.changes.some(k=>k[0]==='-')){
   for(const v of ev.changes.filter(k=>k[0]==='-')){
    g.save();transform(g);g.fillStyle='#f2dfb6';g.fill(paths[v.slice(1)],'evenodd');g.restore()
   }
  }
  for(const [k,kind] of Object.entries(ev.areas))if(prev[k]!==kind||ev.changes.some(c=>c[0]==='-'))territory(g,k,kind)
  g.restore()
 }
 if(!reduced&&reveal>0&&reveal<1&&ev.changes.length){
  const rad=Math.hypot(Math.max(x,W-x),Math.max(y,H-y))*reveal
  g.save();g.beginPath();g.arc(x,y,rad,0,Math.PI*2);g.strokeStyle='rgba(255,255,255,'+(1-reveal)*.66+')';g.lineWidth=2;g.stroke();g.restore()
 }
 const recent=[]
 for(let j=at-1;j>=0;j--){
  const e=steps[j],[a,b]=project(...e.at)
  if(a<5||a>W-5||b<6||b>H-8||Math.hypot(x-a,y-b)<21||recent.some(([u,v])=>Math.hypot(u-a,v-b)<12))continue
  recent.push([a,b])
  dot(g,a,b,wide?3.5:4.6,e.kind==='P'?hues.P:'#fff9e6','#634627',1.5)
  if(recent.length<=2&&!wide&&b>62&&b<H-54&&Math.abs(x-a)>W*.24&&e.place.length<=15){
   g.save();g.font='bold '+(W<440?11:13)+'px Thai,sans-serif';g.textAlign='center'
   const len=g.measureText(e.place).width,xx=clamp(a,len/2+7,W-len/2-7)
   g.lineWidth=3;g.strokeStyle='#fff7dc';g.strokeText(e.place,xx,b-9);g.fillStyle='#513927';g.fillText(e.place,xx,b-9);g.restore()
  }
 }
 const color=ev.kind==='I'?'#13704d':ev.kind==='R'?'#41536a':'#c93b23'
 const arrival=reduced?1:ease((seconds-(oldCamera ? .54 : .05))/1.12)
 if(focus>.15||!oldCamera){
  const from=ev.from||({US:[150,17],GB:[-1,52],DE:[13,52],FR:[2,48],BE:[4,50],IT:[12,42],PT:[-9,39],NL:[5,52],ES:[150,11]})[code]
  let [a,b]=project(...from)
  const len=Math.max(1,Math.hypot(x-a,y-b)),max=Math.min(172,W*.34,H*.39)
  if(len<1||ev.kind==='I'||ev.kind==='R'){a=x+(x>W/2?-1:1)*max*.84;b=y+(y>H/2?-1:1)*max*.52}
  else {const scale=clamp(len,Math.min(68,max),max)/len;a=x+(a-x)*scale;b=y+(b-y)*scale}
  a=clamp(a,18,W-18);b=clamp(b,Math.min(58,H*.24),H-45)
  const d=Math.max(1,Math.hypot(a-x,b-y))
  arrow(x+17*(a-x)/d,y+17*(b-y)/d,a,b,arrival,color)
  if(arrival>.7){
   const r=reduce.matches?0:(seconds*.68)%1
   g.save();g.globalAlpha=.8*(1-r);dot(g,x,y,11+r*17,'#fff5',color,2);g.restore()
   dot(g,x,y,9,ev.kind==='P'?'#ffbc26':color,'#fff9e5',3)
   dot(g,x,y,3,ev.kind==='P'?'#72411a':'#fff','',0)
  }
 }
}
const origins={
 GB:{5:[88.25,23.8],8:[79.85,6.9],10:[88.4,22.6],12:[94,19.5],16:[100.33,5.42],20:[96.16,16.8],23:[33.45,-.45],24:[42,-5],26:[31.2,30]},
 FR:{3:[108.2,16],4:[106.7,10.77],5:[106.7,10.77],9:[108,16],11:[49.4,-18.15]},
 BE:{0:[12.4,-5.85],3:[27.6,-2.4]},IT:{1:[42.74,13.01],3:[39.46,15.61],4:[39,17.9],8:[39.4,15]},
 NL:{1:[128,-3],2:[106.8,-6.2],3:[106.8,-6.2],9:[99,3]},
 ES:{1:[123.9,10.31],3:[-4,40],4:[-6,36],6:[8.7,3.48],7:[-4,40],8:[-4,40]},
 US:{0:[118.2,14],1:[119.7,14.2],3:[120.98,14.59],4:[120.98,14.59],8:[131,9]}
}
const delay=()=>Math.min(14000,Math.max(8300,steps[at].desc.length*63))
function request(){
 if(!ani&&playing&&el.open&&paths)ani=requestAnimationFrame(run)
}
function run(now){
 ani=0
 if(!playing||!el.open)return
 elapsed+=Math.min(520,Math.max(0,now-tick))*parseFloat(speed.value);tick=now
 if(elapsed>=ms){
  if(at===steps.length-1){playing=false;finished=true;elapsed=ms;sync()}
  else select(at+1,true)
 }
 render()
 el.querySelector('.tsClock i').style.transform='scaleX('+clamp(elapsed/ms)+')'
 request()
}
function sync(){
 play.innerHTML=ico(finished?'rotate-ccw':playing?'pause':'play')+(finished?'เล่นซ้ำ':playing?'หยุดชั่วคราว':picked?'เล่นช่วงนี้':elapsed?'เล่นต่อ':'เล่น')
 $('tsBack').disabled=at===0;$('tsNext').disabled=at===steps.length-1
 $('tsZoom').innerHTML=ico(wide?'locate-fixed':'map')+(wide?'ตามเหตุการณ์':'ภาพรวม')
 $('tsZoom').setAttribute('aria-pressed',wide)
}
function pause(){playing=false;cancelAnimationFrame(ani);ani=0;sync()}
function select(i,auto=false){
 if(!auto)pause()
 at=clamp(i,0,steps.length-1);finished=false;picked=!auto
 const ev=steps[at]
 oldCamera=auto?cam:null;ms=delay();elapsed=auto?0:Math.min(ms-1,3200);tick=performance.now();frame=null
 range.value=at;range.setAttribute('aria-valuetext',ev.year+' '+ev.place)
 pick.value=at
 $('tsYear').textContent=(/^\d{3,4}/.test(ev.year)?'ค.ศ. ':'')+ev.year
 $('tsSpot').textContent=ev.place
 $('tsKind').textContent=labels[ev.kind]
 $('tsTitle').textContent=ev.title;$('tsBody').textContent=ev.desc
 $('tsMore').href='empires.html#'+code+(ev.lesson>1?'-'+ev.lesson:'')
 c.setAttribute('aria-label',country.selectedOptions[0].textContent+' '+ev.year+' '+ev.place+' '+ev.title)
 el.querySelector('.tsCounter').textContent=(at+1)+' / '+steps.length
 el.querySelector('.tsClock i').style.transform='scaleX('+clamp(elapsed/ms)+')'
 rail.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-current',i===at))
 const b=rail.children[at]
 if(b&&rail.clientHeight){
  const dy=b.getBoundingClientRect().top-rail.getBoundingClientRect().top
  if(dy<3||dy+b.offsetHeight>rail.clientHeight-4)rail.scrollTop+=dy-rail.clientHeight*.42
 }
 sync();render();request()
}
function start(k,i=0,auto=true){
 code=keys.includes(k)?k:'GB';country.value=code
 const route=atlasFrames[code]
 let zones={}
 steps=route.steps.map((ev,j)=>{
  zones={...zones}
  for(const change of ev.changes){
   const key=change.slice(1)
   if(change[0]==='-')delete zones[key];else zones[key]=change[0]
  }
  return {...ev,areas:zones,from:origins[code]?.[j]}
 })
 el.style.setProperty('--t',palette[code]);$('tsRoute').textContent=route.title
 rail.innerHTML=steps.map((e,i)=>'<button type="button" data-event="'+i+'"><i>'+(i+1)+'</i><span><small>'+e.year+'</small>'+e.place+'</span></button>').join('')
 pick.innerHTML=steps.map((e,i)=>'<option value="'+i+'">'+e.year+' · '+e.place+'</option>').join('')
 range.max=steps.length-1
 $('tsRefs').innerHTML='อ่านต่อเรื่อง'+empireData[code].name+' · '+route.sources.map(u=>'<a href="'+u+'" target="_blank" rel="noopener">'+new URL(u).hostname.replace(/^www\./,'')+'</a>').join(' · ')
 scroll.scrollTop=0;rail.scrollTop=0;el.querySelector('.tsAbout').open=false
 cam=null;wide=false;playing=auto
 select(i,auto);size();load();request()
}
function open(k,i=0){
 if(!el.open)el.showModal()
 start(k,i)
}
play.onclick=()=>{
 if(playing){pause();return}
 playing=true
 if(finished||picked){cam=null;select(finished?0:at,true)}
 else{tick=performance.now();sync();load();request()}
}
$('tsBack').onclick=()=>select(at-1)
$('tsNext').onclick=()=>select(at+1)
range.oninput=()=>select(+range.value)
pick.onchange=()=>select(+pick.value)
rail.onclick=e=>{const b=e.target.closest('button');if(b)select(+b.dataset.event)}
$('tsZoom').onclick=()=>{wide=!wide;oldCamera=null;frame=null;sync();render()}
country.onchange=()=>start(country.value)
el.querySelector('.tsClose').onclick=()=>el.close()
el.addEventListener('close',()=>{pause();if(location.hash.startsWith('#play-'))history.replaceState(null,'',location.href.split('#')[0])})
el.querySelector('.tsAbout').addEventListener('toggle',e=>{if(e.currentTarget.open){pause();e.currentTarget.scrollIntoView({block:'nearest'})}})
document.addEventListener('visibilitychange',()=>{if(el.open&&document.hidden)pause()})
el.addEventListener('keydown',e=>{
 if(e.target.matches('input,select'))return
 if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();select(at+(e.key==='ArrowRight'?1:-1))}
})
$('tsMore').onclick=e=>{
 pause()
 if(e.ctrlKey||e.metaKey||e.shiftKey)return
 if(location.pathname.endsWith('empires.html')){
  e.preventDefault()
  const hash=$('tsMore').hash
  el.close()
  window.dispatchEvent(new CustomEvent('atlas-lesson',{detail:hash}))
 }
}
const introButton=document.querySelector('[data-atlas-play]')
if(introButton&&!$('powers'))introButton.innerHTML=ico('play')+'<span>เล่นแผนที่การขยายอาณานิคม</span>'
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-atlas-play]')
 if(!b)return
 e.preventDefault()
 const power=b.dataset.atlasPlay||$('powers')?.querySelector('[aria-current=true]')?.hash.slice(1)||document.querySelector('#key [aria-pressed=true]')?.dataset.group
 open(power)
})
function routeHash(){
 const m=location.hash.match(/^#play-([A-Z]{2})(?:-(\d+))?$/)
 if(m&&keys.includes(m[1]))open(m[1],Math.max(0,(+m[2]||1)-1))
}
window.addEventListener('hashchange',routeHash)
routeHash()
})()
