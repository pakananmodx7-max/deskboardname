(()=>{
const $=id=>document.getElementById(id)
const icon=n=>'<svg class="ic" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true">'+symbols[n]+'</svg>'
document.querySelectorAll('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)))
const key={
 GB:['อังกฤษ','#83bbef'],FR:['ฝรั่งเศส','#ff9980'],NL:['เนเธอร์แลนด์','#ffc454'],US:['สหรัฐฯ','#c6a0ec'],
 BE:['เบลเยียม','#c6a0ec'],DE:['เยอรมนี','#fdd361'],IT:['อิตาลี','#62d1c4'],PT:['โปรตุเกส','#e28fb5'],ES:['สเปน','#c39772'],
 free:['รัฐเอกราช','#a2d878'],land:['ไม่ได้จำแนก','#ebe1c9']
}
const examples={
 asia:[
 {GB:'อินเดียรวมพม่า ซีลอน และดินแดนในมลายูอยู่ใต้อำนาจอังกฤษในรูปแบบต่างกัน',FR:'อินโดจีนของฝรั่งเศสครอบคลุมดินแดนที่ปัจจุบันคือเวียดนาม ลาว และกัมพูชา',NL:'หมู่เกาะอินเดียตะวันออกของดัตช์รวมถึงชวา สุมาตรา และบางส่วนของเกาะบอร์เนียว',US:'ฟิลิปปินส์อยู่ใต้อำนาจสหรัฐฯ หลังสงครามระหว่างสเปนกับสหรัฐฯ',free:'สยามมีรัฐบาลของตน แต่ต้องต่อรองกับอังกฤษและฝรั่งเศส'},
 {GB:'ซาราวักและบอร์เนียวเหนือยังเป็นอาณานิคมอังกฤษ ส่วนบรูไนเป็นรัฐในอารักขา',NL:'ดัตช์ยังปกครองนิวกินีตะวันตก ทางขอบขวาของแผนที่',free:'ตัวอย่างเช่น ไทย พม่า อินเดีย ปากีสถาน ลาว กัมพูชา ฟิลิปปินส์ และอินโดนีเซีย'}],
 africa:[
 {GB:'ตัวอย่างเช่น อียิปต์ โกลด์โคสต์ ไนจีเรีย และแอฟริกาตะวันออกของอังกฤษ แต่ละแห่งอยู่ใต้อำนาจอังกฤษต่างรูปแบบกัน',FR:'ตัวอย่างเช่น แอลจีเรีย ตูนิเซีย ดินแดนส่วนใหญ่ของโมร็อกโก แอฟริกาตะวันตกของฝรั่งเศส และมาดากัสการ์',BE:'เบลเยียมปกครองคองโกโดยตรงตั้งแต่ปี 1908',PT:'โปรตุเกสปกครองแองโกลา โมซัมบิก และโปรตุกีสกินี',DE:'ดินแดนของเยอรมนีรวมถึงโตโกแลนด์ คาเมรูน แอฟริกาตะวันตกเฉียงใต้ และแอฟริกาตะวันออกของเยอรมนี',IT:'อิตาลีอ้างอำนาจเหนือลิเบีย เอริเทรีย และโซมาลิแลนด์ของอิตาลี การควบคุมพื้นที่ภายในลิเบียยังจำกัด',ES:'สเปนควบคุมบางส่วนของโมร็อกโก สแปนิชสะฮารา และสแปนิชกินี',free:'เอธิโอเปียและไลบีเรียยังรักษาเอกราชไว้ได้ในปี 1914'},
 {GB:'ตัวอย่างเช่น เคนยา ยูกันดา และแทนกันยีกา ซึ่งอังกฤษบริหารภายใต้ระบบทรัสตีของสหประชาชาติ',FR:'แอลจีเรียยังทำสงครามเรียกร้องเอกราช ส่วนบริเวณจิบูตีในปัจจุบันยังอยู่ใต้การปกครองของฝรั่งเศส',BE:'เบลเยียมบริหารรวันดาและบุรุนดีในฐานะดินแดนทรัสตีของสหประชาชาติ',PT:'แองโกลา โมซัมบิก และโปรตุกีสกินียังไม่ได้เอกราช',ES:'สเปนยังควบคุมสแปนิชสะฮาราและสแปนิชกินี',free:'ตัวอย่างเช่น กานา อียิปต์ เอธิโอเปีย คองโก ไนจีเรีย และเซเนกัล แต่ละแห่งได้เอกราชต่างเวลากัน'}]
}
const overview={
 asia:[
 ['เอเชียใต้และเอเชียตะวันออกเฉียงใต้ · 1914','ลองเริ่มที่สยาม แล้วดูพม่าทางตะวันตกกับอินโดจีนทางตะวันออก อังกฤษและฝรั่งเศสขยายอำนาจเข้ามาจากคนละด้าน สยามยังรักษารัฐบาลของตนเองไว้ได้'],
 ['เอเชียหลังสงครามโลกครั้งที่ 2 · ปลายปี 1960','การยึดครองของญี่ปุ่นทำให้อำนาจของยุโรปในหลายพื้นที่สะดุด หลังสงคราม ขบวนการเอกราชใช้ทั้งการเจรจาและการต่อสู้ ลองเปรียบเทียบอินเดียกับอินโดนีเซียว่าการเปลี่ยนผ่านต่างกันอย่างไร']
 ],
 africa:[
 ['แอฟริกาก่อนสงครามโลกครั้งที่ 1 · 1914','มหาอำนาจแข่งขันกันยึดเส้นทางค้า ที่ดิน และทรัพยากร ชุมชนต่าง ๆ ทั้งต่อรองและต่อต้าน ลองเทียบเอธิโอเปียที่เอาชนะอิตาลีกับคองโกที่ผู้คนถูกบังคับให้เก็บยางป่า'],
 ['ปีแห่งแอฟริกา · ปลายปี 1960','หลายประเทศในแอฟริกาได้เอกราชในปีนี้ ลองดูคองโกเทียบกับแอลจีเรียและแทนกันยีกา ทั้งสามแห่งยังต้องเผชิญปัญหาต่างกัน แม้จะอยู่ในช่วงเวลาเดียวกัน']
 ]}
const params=new URLSearchParams(location.search)
const originCase=params.get('case')||''
const [sourceCode,num]=originCase.split('-')
const sourcePlace=Object.hasOwn(empireData,sourceCode)?empireData[sourceCode].cases[Number(num||1)-1]:null
let region=params.get('region')==='africa'?'africa':'asia',year=new URLSearchParams(location.search).get('year')==='1960'?1960:1914,index=0,filter='',geo,zoom=1,x=0,y=0,drag
const sea=$('sea'),stage=$('stage'),pins=$('pins')
const current=()=>casesByRegion[region]
const era=()=>year===1914?0:1
const status=place=>place[era()?'now':'then']
const swatch=k=>'<i class="swatch" style="--color:'+key[k][1]+'"></i>'
$('nationList').innerHTML=Object.entries(empireData).map(([k,v])=>'<a href="empires.html#'+k+'">'+swatch(k)+v.name+'</a>').join('')
function draw(){
 const area=geo[region],[left,top,right,bottom]=area.bounds,w=right-left,h=top-bottom
 const path=polys=>polys.map(poly=>poly.map(ring=>'M'+ring.map(pt=>pt[0]+','+(-pt[1])).join(' ')+'Z').join('')).join('')
 sea.className=region
 stage.style.setProperty('--gw',1000/w+'%');stage.style.setProperty('--gh',1000/h+'%')
 $('land').setAttribute('viewBox',[left,-top,w,h].join(' '))
 $('land').setAttribute('preserveAspectRatio','none')
 const land=path(area.land)
 $('land').innerHTML='<path d="'+land+'" transform="translate(0 .63)" fill="#93643e"/><path d="'+land+'" fill="'+key.land[1]+'"/>'+
 area[year].map(a=>'<path class="country" data-group="'+a.category+'" fill="'+key[a.category][1]+'" d="'+path(a.polygons)+'"><title>'+key[a.category][0]+'</title></path>').join('')
 pins.innerHTML=current().map(({pin:[p,q,lon,lat,dx,dy],name},i)=>'<button class="pin" data-pin="'+i+'" style="left:'+100*(lon-left)/w+'%;top:'+100*(top-lat)/h+'%;--dx:'+dx*100+'%;'+(dy>0?'--dy:23px':'')+'" aria-label="'+name+'"><span>'+(era()?q:p)+'</span></button>').join('')
 $('key').innerHTML=Object.keys(key).filter(k=>area[year].some(a=>a.category===k)).map(k=>'<button data-group="'+k+'">'+swatch(k)+key[k][0]+'</button>').join('')+'<span>'+swatch('land')+key.land[0]+'</span>'
 $('seaName').textContent=region==='asia'?'มหาสมุทรอินเดีย':'มหาสมุทรแอตแลนติก'
 const [when,context]=overview[region][era()]
 $('when').textContent=when;$('context').textContent=context
 document.querySelectorAll('[data-year]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.year===year))
 document.querySelectorAll('[data-region]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.region===region))
 highlight('');read();position()
}
function highlight(k){
 const custom=$('caseMarker')
 if(custom)custom.remove()
 if(filter&&!k)read()
 filter=k
 $('land').querySelectorAll('path[data-group]').forEach(a=>a.style.opacity=filter&&a.dataset.group!==filter ? .15 : 1)
 $('key').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.group===filter))
 pins.querySelectorAll('button').forEach((p,i)=>p.hidden=!!(k&&status(current()[i])[0]!==k))
 $('example').textContent=k?key[k][0]+' · '+examples[region][era()][k]:''
 if(k&&Object.hasOwn(empireData,k)){
  const list=empireData[k].cases
  $('example').innerHTML+='<button type="button" style="margin:9px 0 3px" class="atlasGo" data-atlas-play="'+k+'">'+icon('play')+'เล่นแผนที่ของ'+key[k][0]+'</button>'
  const hit=list.findIndex(d=>d.region===region&&d.year===year&&!(k==='ES'&&region==='asia'))
  const place=hit>=0?hit:list.findIndex(d=>d.region===region)
  $('example').innerHTML+='<a class="studyLink" href="empires.html#'+k+(place>0?'-'+(place+1):'')+'">'+icon('book-open')+'อ่านนโยบายของ'+key[k][0]+' · '+list.length+' กรณี ›</a>'
 }
 if(k&&Object.hasOwn(empireData,k)){
  const group=empireData[k]
  const links=group.cases.map((d,i)=>({d,i})).filter(({d})=>d.region===region && !(k==='ES'&&d.region==='asia') && !(k==='IT'&&d.ids[0]===66))
  $('reading').innerHTML='<div class="storytop"><div><small>นโยบายอาณานิคม · '+(region==='asia'?'เอเชีย':'แอฟริกา')+'</small><h2>'+group.name+'</h2></div></div><div class="storybody"><div class="status">'+swatch(k)+group.title+'</div><p>'+group.intro+'</p><h3>'+icon('book-open')+'เลือกดินแดนเพื่ออ่านนโยบาย</h3>'+
  links.sort((a,b)=>(b.d.year===year)-(a.d.year===year)).map(({d,i})=>'<a class="pickRegion" href="empires.html#'+k+(i?'-'+(i+1):'')+'"><b>'+d.name+' ›</b><span>'+d.topic+' · '+d.period+'</span></a>').join('')+
  '<a class="studyLink" href="empires.html#'+k+'">ดูทุกกรณีของ'+group.name+' ›</a></div>'
 }else if(k) {
  const chosen=current().findIndex(c=>status(c)[0]===k)
  if(chosen>=0){index=chosen;read()}
 }
 $('clear').textContent=k?'ล้างสีที่เลือก':'แสดงทุกสี'
}
function read(){
 const place=current()[index],[k,head,summary]=status(place)
 pins.querySelectorAll('button').forEach((p,i)=>p.setAttribute('aria-pressed',i===index))
 $('reading').innerHTML='<div class="storytop"><div><small>'+ (era()?'ปลายปี ':'')+'ค.ศ. '+year+' · พ.ศ. '+(year+543)+'</small><h2>'+place.name+'</h2></div><span>'+(index+1)+' / '+current().length+'</span></div>'+
 '<div class="storybody"><div class="status">'+swatch(k)+head+'</div><p>'+summary+'</p><h3>'+icon('history')+'เกิดอะไรขึ้นบ้าง</h3><ol>'+
 place.events.map(([when,text])=>'<li><b>'+when+'</b>'+text+'</li>').join('')+'</ol><div class="ask"><h3>'+icon('lightbulb')+'ครูเนมชวนคิด</h3>'+place.ask+'</div></div>'+
 '<div class="next"><button data-step="-1">‹ ก่อนหน้า</button><button data-step="0">'+icon('map')+'แผนที่</button><button data-step="1">ถัดไป ›</button></div>'
}
function choose(i,scroll=true){
 index=i;highlight('');read()
 if(scroll&&($('reading').getBoundingClientRect().top>innerHeight*.48||$('reading').getBoundingClientRect().top<0))$('reading').scrollIntoView({block:'start'})
}
function position(){
 x=Math.max(sea.clientWidth*(1-zoom),Math.min(0,x));y=Math.max(sea.clientHeight*(1-zoom),Math.min(0,y))
 stage.style.transform='translate('+x+'px,'+y+'px) scale('+zoom+')'
 stage.style.setProperty('--inv',1/zoom)
 sea.style.touchAction=zoom>1?'none':'pan-y'
 sea.style.cursor=zoom>1?'grab':'auto'
 $('zoomout').disabled=zoom===1;$('zoomin').disabled=zoom>=3.5
 $('ship').style.display=$('seaName').style.display=zoom>1?'none':''
}
function scale(z){
 const ratio=z/zoom
 x=(x-sea.clientWidth/2)*ratio+sea.clientWidth/2;y=(y-sea.clientHeight/2)*ratio+sea.clientHeight/2
 zoom=z;position()
}
$('zoomin').onclick=()=>scale(Math.min(zoom+.5,3.5))
$('zoomout').onclick=()=>scale(Math.max(zoom-.5,1))
$('reset').onclick=()=>{scale(1);highlight('')}
window.addEventListener('resize',position)
let moved=false
stage.onpointerdown=e=>{
 moved=false
 if(zoom===1||!e.isPrimary)return
 drag=[e.pointerId,e.clientX-x,e.clientY-y,e.clientX,e.clientY]
}
stage.onpointermove=e=>{
 if(!drag||e.pointerId!==drag[0])return
 if(!moved&&Math.hypot(e.clientX-drag[3],e.clientY-drag[4])<5)return
 stage.setPointerCapture(e.pointerId);moved=true
 x=e.clientX-drag[1];y=e.clientY-drag[2];position()
}
window.addEventListener('pointerup',()=>drag=null)
window.addEventListener('pointercancel',()=>drag=null)
stage.onclick=e=>{
 if(moved&&e.detail)return
 const p=e.target.closest('[data-pin]'),g=e.target.closest('[data-group]')
 if(p)choose(+p.dataset.pin)
 else highlight(g&&filter!==g.dataset.group?g.dataset.group:'')
}
$('clear').onclick=()=>highlight('')
$('key').onclick=e=>{const b=e.target.closest('button');if(b)highlight(filter===b.dataset.group?'':b.dataset.group)}
$('reading').onclick=e=>{
 const b=e.target.closest('button')
 if(!b||!geo)return
 const step=+b.dataset.step
 if(step){scale(1);choose((index+step+current().length)%current().length)}
 else{highlight('');scale(1);document.querySelector('.atlas').scrollIntoView({block:'start'});pins.children[index].focus({preventScroll:true})}
}
document.querySelectorAll('[data-region]').forEach(b=>b.onclick=()=>{
 if(!geo||region===b.dataset.region)return
 region=b.dataset.region;index=0;scale(1);draw()
})
document.querySelectorAll('[data-year]').forEach(b=>b.onclick=()=>{
 if(!geo||year===+b.dataset.year)return
 year=+b.dataset.year;draw()
})
const sources=[
 ['ภาพรวมการปลดปล่อยอาณานิคมในเอเชียและแอฟริกา','https://history.state.gov/milestones/1945-1952/asia-and-africa'],
 ['การแข่งขันยึดครองแอฟริกาและการประชุมเบอร์ลิน','https://www.worldhistory.org/Scramble_for_Africa/'],
 ['สยามกับมหาอำนาจยุโรป · หอสมุดรัฐสภาสหรัฐฯ','https://tile.loc.gov/storage-services/master/frd/frdcstdy/th/thailandcountrys00lepo/thailandcountrys00lepo.pdf#page=57'],
 ['พม่ากับสงครามอังกฤษครั้งที่สาม','https://www.nam.ac.uk/explore/third-burma-war'],
 ['อินเดียกับการแบ่งประเทศ','https://www.nam.ac.uk/explore/independence-and-partition-1947'],
 ['อินโดจีนและการประชุมเจนีวา','https://history.state.gov/milestones/1953-1960/dien-bien-phu'],
 ['ฟิลิปปินส์กับสหรัฐฯ','https://history.state.gov/milestones/1899-1913/war'],
 ['เอกราชของอินโดนีเซีย','https://history.state.gov/countries/indonesia'],
 ['การประชุมบันดุง','https://history.state.gov/milestones/1953-1960/bandung-conf'],
 ['แรงงานในรัฐอิสระคองโก','https://www.africamuseum.be/en/discover/history_articles/the_yeke_and_the_congo_free_state'],
 ['วิกฤตคองโกและสงครามเย็น','https://history.state.gov/milestones/1961-1968/congo-decolonization'],
 ['เอธิโอเปียกับยุทธการอัดวา · สมิธโซเนียน','https://www.si.edu/object/nmafa_2004-7-60'],
 ['กานากับการเรียกร้องเอกราช','https://gar-education-pfpart.afp.com/en/dossiers-documentaires/decolonisation-sub-saharan-africa/ghana-paves-way'],
 ['เอกราชของแอลจีเรีย','https://history.state.gov/countries/algeria/recognition'],
 ['สงครามมาจีมาจี · พิพิธภัณฑสถานแห่งชาติแทนซาเนีย','https://www.nmt.go.tz/uploads/documents/en-1701943278-THE%20GERMANS%20AND%20THE%20MAJIMAJI%20WAR%20OF%20RESISTANCE.pdf#page=8'],
 ['แทนกันยีกา · สหประชาชาติ','https://mandates.un.org/mandate/A/RES/1609%28XV%29'],
 ['อียิปต์กับวิกฤตสุเอซ','https://www.nam.ac.uk/explore/suez-crisis']
]
$('refs').innerHTML=sources.map(([name,url])=>'<a href="'+url+'" target="_blank" rel="noopener">'+name+' ↗</a>').join('')
classroomMapFile('colonial-regions.json').then(res=>res.json()).then(data=>{geo=data
 const power=params.get('power')
 const valid=geo[region][year].some(a=>a.category===power)
 if(valid)index=Math.max(0,current().findIndex(c=>status(c)[0]===power))
 draw()
 if(valid)highlight(power)
 if(sourcePlace&&sourcePlace.region===region&&sourcePlace.year===year&&/^[A-Z]{2}(-[1-9][0-9]?)?$/.test(originCase)){
  const link=document.createElement('a')
  link.className='returnCase';link.href='empires.html#'+originCase;link.textContent='‹ กลับไปอ่านเรื่อง'+sourcePlace.name
  document.querySelector('.empireMenu').before(link)
  const [l,t,r,b]=geo[region].bounds,[x0,y0]=sourcePlace.xy
  const mark=document.createElement('a')
  mark.id='caseMarker';mark.className='pin';mark.href=link.href
  mark.setAttribute('aria-pressed','true')
  mark.setAttribute('aria-label',sourcePlace.name)
  mark.style.left=(x0-l)/(r-l)*100+'%';mark.style.top=(t-y0)/(t-b)*100+'%'
  mark.innerHTML='<span>'+sourcePlace.name.split(' (')[0].split('และ')[0].split('สมัย')[0].split(' ')[0]+'</span>'
  if(x0>111)mark.style.setProperty('--dx',x0>127?'-46%':'-15%')
  if(y0>27)mark.style.setProperty('--dy','25px')
  if(mark.textContent.length>15)mark.innerHTML='<span>จุดศึกษา</span>'
  mark.onclick=e=>e.stopPropagation()
  pins.querySelectorAll('button').forEach(p=>p.hidden=true)
  pins.append(mark)
  $('reading').innerHTML='<div class="storytop"><div><small>'+empireData[sourceCode].name+' · '+sourcePlace.period+'</small><h2>'+sourcePlace.name+'</h2></div></div><div class="storybody"><div class="status">'+sourcePlace.topic+'</div><p>'+sourcePlace.body[0]+'</p><h3>นโยบายที่ใช้</h3><p>'+sourcePlace.body[1]+'</p><a href="empires.html#'+originCase+'" class="studyLink">อ่านผลกระทบและการตอบโต้ ›</a></div>'
 }}).catch(err=>{
 console.error(err);$('context').textContent='โหลดแผนที่ไม่ได้ กรุณารีเฟรชเพื่อดูแผนที่อีกครั้ง';read()
})
})()
