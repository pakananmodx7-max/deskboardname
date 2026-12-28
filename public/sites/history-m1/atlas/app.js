const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)]
const paths={
global:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18',
start:'M6 4v16l14-8z',pause:'M8 5v14M16 5v14',note:'M4 2h12l4 4v16H4zM8 9h8M8 13h8M8 17h5',
flag:'M5 21V4q3-3 7 0t8 0v10q-4 3-8 0t-7 0',
list:'M9 6h12M9 12h12M9 18h12M3 6h.2M3 12h.2M3 18h.2',
compare:'M3 6h16l-4-4M21 18H5l4 4',
people:'M15 21v-2a6 6 0 0 0-12 0v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4a4 4 0 0 1 0 7m0 3q5 1 5 7',
chart:'M3 20V4m0 16h18M7 16v-3m6 3V9m6 7V5',
gov:'M2 9h20L12 3 2 9zM5 12v6m5-6v6m4-6v6m5-6v6M2 21h20',
map:'M3 5l6-3 6 3 6-3v17l-6 3-6-3-6 3zM9 2v17m6-14v17',
time:'M3 12a9 9 0 1 0 2-5.65L3 9m0-5v5h5m4-2v5l3 2',
quiz:'M9 5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3M9 3h6v4H9zM8 14l3 3 5-6',
help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 4 2.83q-1 .45-1 2M12 17v.1',
plus:'M4 12h16M12 4v16',minus:'M4 12h16',x:'M6 6l12 12M18 6L6 18',
home:'M3 11l9-8 9 8M5 10v11h5v-7h4v7h5V10',search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
expand:'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',touch:'M9 11V5a1.8 1.8 0 1 1 3.6 0v6-2a1.7 1.7 0 0 1 3.4 0v2a1.6 1.6 0 0 1 3.2 0v1c1-1 3-1 3 1v2q0 4-3 7h-9l-7-8a2 2 0 0 1 3-2l3 2zM5 8a6 6 0 0 1 10-6'
}
const svg=i=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[i]+'"/></svg>'
const asset=n=>"p/"+n+".webp"
const pic=n=>'<img src="p/'+n+'.webp" draggable="false" alt="">'
$$('[data-i]').forEach(e=>e.insertAdjacentHTML('afterbegin',svg(e.dataset.i)))
let seen=new Set()
try{seen=new Set(JSON.parse(localStorage.getItem('sea.history.read')||'[]').filter(i=>places[i]))}catch{}
function progress(){
const count=countryMode?visited.size:seen.size, total=countryMode?11:places.length
$('#count').textContent=count+' / '+total
$('.bar i').style.width=100*count/total+'%'
try{localStorage.setItem('sea.history.read',JSON.stringify([...seen]))}catch{}
}
progress()
let layer=0,cat=0,zoomLevel=1,cx=111.4,cy=6,w,h,topGap,base,baseX,mid,scale,sx,small,originX,originY
const map=$('#map'),terrain=$('#terrain'),box=$('#box'),inner=$('#inner')
$('#filters').innerHTML=groups.map((g,i)=>'<button onclick="filter('+i+')" aria-pressed="'+(i===0)+'">'+pic(groupIcons[i])+g+'</button>').join('')
$('#pins').innerHTML=places.map(p=>'<div id="p'+p.id+'" style="--c:'+colors[p.group]+'"><i class="leader"></i><i class="dot"></i><button aria-label="'+p.name+' '+p.where+'" class="pin '+(seen.has(p.id)?'read':'')+'" onclick="detail('+p.id+')">'+pic(p.icon)+'<span>'+p.name+'</span></button></div>').join('')
const marks=places.map(p=>{let root=$('#p'+p.id);return {root,pin:root.children[2],dot:root.children[1],line:root.children[0]}})
marks.forEach((m,i)=>m.dot.onclick=()=>detail(i))
initNations()
function setLayer(value){
 changeMode(false)
 layer=value
 $$('#layers button').forEach((b,i)=>b.setAttribute('aria-pressed',i===1-layer))
 marks.forEach(({pin},i)=>{
  const p=places[i],item=artifacts[i]
  pin.children[0].src=asset(layer?item.icon:p.icon)
  pin.children[1].textContent=layer?item.label:p.name
  pin.setAttribute('aria-label',(layer?item.name+' · ':'')+p.name+' '+p.where)
  pin.title=layer?item.name+' · '+p.name:p.name+' · '+item.name
 })
 measured=''
 resize()
}
const labels=[
['ทะเลจีนใต้',114.2,12],['มหาสมุทรอินเดีย',87.5,-3],['มหาสมุทรแปซิฟิก',137,13],['อ่าวเบงกอล',86,13],['ทะเลชวา',112.6,-5.1],['ทะเลฟิลิปปิน',131.5,18],['ทะเลอันดามัน',94.8,8.3],['ทะเลเซเลเบส',123,3.5],
['จีน',106,26,'outer'],['อินเดีย',80.2,17.5,'outer'],['ออสเตรเลีย',134,-16.7,'outer'],
['เมียนมา',96.7,23.5,'land'],['ไทย',100.3,16,'land'],['ลาว',102.3,20.5,'land'],['กัมพูชา',105.2,12,'land'],['เวียดนาม',106.1,21.2,'land'],['มาเลเซีย',117.1,5.4,'land'],['บรูไน',114.9,4.8,'land'],['อินโดนีเซีย',114,-1,'land'],['ฟิลิปปินส์',122.6,11.2,'land'],['สิงคโปร์',103.84,1.28,'land'],['ติมอร์-เลสเต',126.1,-8.8,'land'],['เกาะสุมาตรา',101.5,-.4,'land'],['เกาะชวา',108,-7,'land'],['เกาะบอร์เนียว',114,.8,'land'],['อ่าวไทย',101.6,10.4],['ทะเลบันดา',127,-5.3]]
$('#names').innerHTML=labels.map(([n,x,y,k])=>'<div class="geo '+(k||'')+'">'+n+'</div>').join('')
const names=$$('.geo')
function ocean(){
let waves='',seed=3819,rand=()=>((seed=seed*16807%2147483647)/2147483647)
for(let i=0;i<500;i++){
 let x=rand()*112+56,y=40-rand()*68
 if(y>7&&x<84||x>89&&x<110&&y>0||x<123&&y>19||x>108&&x<121&&y<6&&y>-9||x>120&&x<145&&y<1||y<-11&&x>120)continue
 waves+='<path transform="translate('+((x-56)*48)+' '+((40-y)*48)+') scale('+(1.2+rand())+')" d="M0 0q6 5 12 0 6 5 12 0m-18 6q6 5 12 0"/>'
}
let a='<svg viewBox="0 0 5376 3264" fill="none" stroke-linecap="round"><g stroke="#d3ffff" opacity=".42" stroke-width="1.5">'+waves+'</g><g stroke="#ffefbe" opacity=".76" stroke-width="4" stroke-dasharray="10 15"><path d="M1070 2010 Q1450 1190 1775 1850 T2340 2405"/><path d="M3730 650 Q3330 1070 3720 1480 T3930 2050"/></g></svg>'
for(let [icon,x,y,size] of [[17,88,4.45,5.6],[18,134.5,6.2,4.3]]){
a+='<img alt="" src="p/'+icon+'.webp" style="left:'+((x-56)/112*100)+'%;top:'+((40-y)/68*100)+'%;width:'+size/112*100+'%;filter:drop-shadow(0 3px 2px #12415a44)">'}
$('#ocean').innerHTML=a
}
ocean()
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),pos=(e,x,y)=>e.style.transform='translate('+Math.round(x)+'px,'+Math.round(y)+'px)'
function resize(){
 w=map.clientWidth;h=map.clientHeight;small=w<=610
 const bar=$(aseanMode?'#aseanBar':countryMode?'#lens':'#filters')
 topGap=bar.offsetTop+bar.offsetHeight+8
 let bottom=small?77:74
 mid=(h+topGap-bottom)*.5
 base=Math.max(7,Math.min((h-topGap-bottom)/36.6,w/42*(small?1.32:1.06)))
 baseX=Math.min(w/42,base*1.18)
 if(small)base=Math.min(base,baseX*1.28)
 render()
}
function reset(){zoomLevel=1;cx=111.4;cy=6.45;resize()}
function home(){aseanMode?aseanMap(stage):openMap(countryMode)}
function filter(i){
 cat=i;$$('#filters button').forEach((b,j)=>b.setAttribute('aria-pressed',i===j))
 if(zoomLevel>1.5||Math.abs(cx-111.4)>3||Math.abs(cy-6.45)>3)reset();else render()
}
function zoom(f,x=w/2,y=mid){
 const next=clamp(zoomLevel*f,.83,6)
 cx+=(x-w/2)/sx*(1-zoomLevel/next);cy-=(y-mid)/scale*(1-zoomLevel/next);zoomLevel=next;render()
}
function focusOn(id){
 closeBox();let p=places[id];if(cat&&cat!==p.group)filter(0)
 zoomLevel=small?3.1:2.6;cx=p.x;cy=p.y+1;render()
 const e=marks[id].pin
 e.animate([{scale:1},{scale:1.24},{scale:1},{scale:1.16},{scale:1}],{duration:900})
}
let measured='',widths=[]
function render(){
 scale=base*zoomLevel;sx=baseX*zoomLevel
 cx=clamp(cx,Math.min(111.4,Math.max(90,56+w/2/sx)),Math.max(111.4,Math.min(139,168-w/2/sx)))
 cy=clamp(cy,Math.min(6.45,Math.max(-11,-28+(h-mid)/scale)),Math.max(6.45,Math.min(26,40-mid/scale)))
 originX=w/2-cx*sx;originY=mid+cy*scale
 const X=x=>originX+x*sx,Y=y=>originY-y*scale
 terrain.style.width=112*sx+'px';terrain.style.height=68*scale+'px'
 terrain.style.transform='translate('+X(56)+'px,'+Y(40)+'px)'
 const activeMarks=countryMode?nationMarks:marks
 const sz=clamp(Math.min(baseX*.8,base)*3.25*(cat?1.19:1)*Math.pow(zoomLevel,.36),small?clamp((h-295)/10,25,35):h<430?25:39,small?57:80)
 const font=clamp(sz*.288,small?12:h<430?12:14,small?15:18)
 let key=countryMode+" "+sz+' '+font
 if(key!==measured){measured=key;map.style.setProperty('--s',sz+'px');map.style.setProperty('--f',font+'px')
 activeMarks.forEach(m=>m.root.hidden=false);widths=activeMarks.map(m=>[m.pin.offsetWidth,m.pin.offsetHeight])}
 let points=(countryMode?nations:places).map(({id,x,y,group})=>({id,x:X(x),y:Y(y),show:aseanMode?stageOf(id)<=stage:(countryMode||!cat||cat===group)}))
 let busy=small?[{x:w/2,y:h-32,a:w/2,b:30}]:[{x:w-37,y:h-133,a:34,b:125},{x:76,y:h-44,a:87,b:34}]
 const active=points.filter(t=>t.show)
 const collisions=(x,y,a,b,rect)=>Math.max(0,a+rect.a-Math.abs(x-rect.x))*Math.max(0,b+rect.b-Math.abs(y-rect.y))
 const order=countryMode?[1,2,0,3,4,5,6,7,8,9,10]:[2,1,18,4,0,5,3,6,22,16,9,10,8,15,7,20,11,21,12,13,19,14,17]
 let bias=[[-.3,-.45],[.32,-.55],[0,0],[.43,.55],[-.67,-.1],[-1.35,.2],[.62,-.22],[.35,-.05],[-.55,-.3],[-.99,-.48],[.8,-.15],[0,0],[0,0],[.25,0],[0,0],[-.9,.15],[-.45,1.45],[0,0]]
 if(small){bias[0]=[1,-.15];bias[1]=[.45,-.7];bias[4]=[-1.5,.1];bias[5]=[-1.5,.35];bias[16]=[-.8,1.85];bias[3]=[1,1.5];bias[2]=[.05,.1];bias[14]=[-.6,0];bias[15]=[-1,.7]}
 bias.push([1.52,-.75],[-.95,-.6],[1.34,.52],[-.88,.67],[1.7,-1.05])
 if(!cat&&zoomLevel<1.6){bias[4]=[-1.25,.08];bias[0]=[.6,.05];bias[11]=[.62,-.05];bias[7]=[-.3,.52];bias[6]=[.9,.5];bias[1]=[-.18,-.55];if(small){bias[18]=[1.5,-.7];bias[0]=[.7,.05]}}
 if(!small)busy.push({x:w/2,y:h-47,a:148,b:34})
 if(countryMode){
  bias=[[-.82,.4],[-.48,-.1],[.25,-.5],[.62,.75],[1.04,-.14],[-.76,-.08],[.56,1.25],[0,-.14],[.4,.16],[.14,-.15],[.48,0]]
  busy.push({x:small?113:w/2,y:h-45,a:small?113:174,b:34})
 }
 for(let id of order){
  let {x,y,show}=points[id],{root,dot,line,pin}=activeMarks[id],[pw,ph]=widths[id],a=pw/2+2,b=ph/2+2
  root.hidden=!show||x<-110||x>w+110||y<-110||y>h+110
  if(root.hidden)continue
  let best=Infinity,px=x,py=y-b-8
  let [bx,by]=bias[id],k=cat||zoomLevel>1.7?0:1
  for(let ring=0;ring<=10;ring++){
   let r=ring*.22*ph,nn=ring?8+ring*4:1
   for(let j=0;j<nn;j++){
    let theta=2*Math.PI*j/nn,dx=r*Math.sin(theta),dy=-b-8+r*Math.cos(theta)
    let xx=x+dx,yy=y+dy,score=(dx-bx*sz*k)**2+(dy+b+8-by*sz*k)**2+(.22*r*r)
    if(score>=best)continue
    let oob=Math.max(0,a+4-xx,xx+a+4-w,b+topGap-yy,yy+b+5-h)
    if(oob>0&&x>=0&&x<w&&y>=topGap-16&&y<h)score+=oob*oob*450
    for(let rect of busy)score+=collisions(xx,yy,a,b,rect)*65
    for(let d of active)score+=collisions(xx,yy,a-2,b-2,{x:d.x,y:d.y,a:8,b:9})*55
    if(score<best){best=score;px=xx;py=yy}
   }
   if(best<(r*.6)**2&&ring>5)break
  }
  busy.push({x:px,y:py,a,b})
  pos(pin,px,py);pos(dot,x,y)
  let dx=px-x,dy=py-y
  line.style.width=Math.hypot(dx,dy)+'px'
  line.style.transform='translate('+x+'px,'+y+'px) rotate('+Math.atan2(dy,dx)+'rad)'
  pin.style.zIndex=2
 }
 labels.forEach(([n,x,y,type],i)=>{
  let e=names[i],xx=X(x),yy=Y(y),a=n.length*(type?4.25:5.2),b=12
  let hidden=(countryMode&&nations.some(c=>c.name===n))||xx<a+12||xx>w-a-12||yy<topGap||yy>h-15||type==='land'&&zoomLevel<1.25&&[12,13,14,16,17,20,21,22,23].includes(i)||busy.some(rect=>collisions(xx,yy,a,b,rect))
  e.hidden=hidden
  if(!hidden){pos(e,xx,yy);busy.push({x:xx,y:yy,a,b})}
 })
}
const pointers=new Map()
let moved=false,start
function pair(){
 let [a,b]=[...pointers.values()];return b?[(a.x+b.x)/2,(a.y+b.y)/2,Math.hypot(a.x-b.x,a.y-b.y)]:[a.x,a.y,0]
}
map.addEventListener('pointerdown',e=>{
 if(e.button!==0)return
 if(!pointers.size){moved=false;start=[e.clientX,e.clientY]}
 pointers.set(e.pointerId,{x:e.clientX,y:e.clientY})
 e.target.setPointerCapture(e.pointerId)
 if(pointers.size>1)moved=true
})
map.addEventListener('pointermove',e=>{
 if(!pointers.has(e.pointerId))return
 if(!moved&&Math.hypot(e.clientX-start[0],e.clientY-start[1])<5)return
 moved=true;map.classList.add('moving')
 let [ax,ay,r]=pair();pointers.set(e.pointerId,{x:e.clientX,y:e.clientY})
 let [bx,by,q]=pair();cx-=(bx-ax)/sx;cy+=(by-ay)/scale
 if(r&&q)zoom(q/r,bx,by-map.getBoundingClientRect().top);else render()
})
function end(e){pointers.delete(e.pointerId);if(!pointers.size)map.classList.remove('moving')}
for(let key of ['pointerup','pointercancel','lostpointercapture'])map.addEventListener(key,end)
map.addEventListener('click',e=>{if(moved&&e.detail){e.stopPropagation();moved=false}},true)
map.addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(clamp(-e.deltaY*.0015,-.4,.4)),e.clientX,e.clientY-map.getBoundingClientRect().top)},{passive:false})
map.ondblclick=e=>{if(!e.target.closest('.pin'))zoom(1.5,e.clientX,e.clientY-map.getBoundingClientRect().top)}
map.onkeydown=e=>{if(e.key.startsWith('Arrow')){e.preventDefault();cx+=({'ArrowLeft':-1,'ArrowRight':1}[e.key]||0)*70/sx;cy+=({'ArrowUp':1,'ArrowDown':-1}[e.key]||0)*70/scale;render()}if(e.key==='+'||e.key==='=')zoom(1.3);if(e.key==='-')zoom(1/1.3)}
window.addEventListener('resize',resize)
if(!document.fullscreenEnabled)$('#full').style.display='none'
async function full(){try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{$('#full').style.display='none'}}
let back=null
setLayer(0);document.fonts.ready.then(()=>{measured='';resize()})
function show(html,from=null){
 back=from;inner.innerHTML=html
 if(!box.open)box.showModal()
 inner.scrollTop=0
 $('.close').focus({preventScroll:true})
}
function closeBox(){box.close();back=null}
box.onclick=e=>{if(e.target===box)closeBox()}
function detail(id,from=null,view=layer,which=0){
 let p=places[id]
 seen.add(id);marks[id].pin.classList.add('read');progress()
 let item=artifacts[id],a=view?item:p
 let [cap1,cap2,topic,meaning,reference]=scenes[id]
 let title=a.name,meta=view?p.name+' · '+p.where:p.where
 let tabs='<div class="choice"><button aria-pressed="'+!!view+'">'+pic(item.icon)+item.label+'</button><button aria-pressed="'+!view+'">'+pic(p.icon)+p.name+'</button></div>'
 let body=view?'<div class="date">'+item.material+'</div><h2>สังเกตอะไรได้บ้าง</h2><p>'+item.look+'</p><div class="fact"><b>สิ่งของชิ้นนี้บอกอะไรเรา</b><div class="text">'+item.insight+'</div></div>':'<div class="date">'+svg('time')+p.time+'</div><h2>'+p.question+'</h2><p>'+p.body+'</p><div class="fact"><b>หลักฐานที่พบ</b><div class="text">'+p.evidence+'</div></div>'
 let type=[9,12].includes(id)?'ตัวอย่างการใช้งาน':id===14?'สินค้าในท้องถิ่น':'สิ่งของและหลักฐาน'
 const source=reference?'<a class="extraSource" href="'+reference[1]+'" target="_blank" rel="noopener noreferrer">'+reference[0]+'</a>':''
 let photos='<section class="visual"><div class="gallery"></div><div class="impact"><div class="eyebrow">ลักษณะอิทธิพลที่ได้รับ</div><h2>'+topic+'</h2><p>'+meaning+'</p>'+source+'</div></section>'
 show('<div class="hero">'+pic(a.icon)+'<div><span class="tag" style="--c:'+colors[p.group]+'">'+(view?type:groups[p.group])+'</span><h1 id="heading">'+title+'</h1><div class="meta">'+meta+'</div></div></div>'+tabs+'<div class="spread">'+photos+'<section class="article">'+body+'<div class="think"><b>ชวนคิด</b><div class="text">'+a.think+'</div></div><button class="linkNation" onclick="fromSite('+id+','+view+')">'+svg('flag')+'พัฒนาการของ'+nationFor(id).name+'</button>'+(id===0?plate(51):id===10?plate(54):'')+'<div class="credit">ไอคอนบนแผนที่เป็นภาพวาดจำลอง</div><a class="source" rel="noopener noreferrer" target="_blank" href="'+a.source[1]+'">อ่านต่อจาก '+a.source[0]+'</a><div class="flex"><button class="ghost" onclick="back?back():closeBox()">'+(from?'ย้อนกลับ':'ปิด')+'</button><button class="primary" onclick="setLayer('+view+');focusOn('+id+')">'+svg('map')+'ดูบนแผนที่</button></div></section></div>',from)
 galleryId=id;picture=which;paintGallery()
 $$('.choice button').forEach((b,i)=>b.onclick=()=>detail(id,from,1-i,picture))
}
function list(mode='all',q='',scroll=0){
 show('<h1 id="heading">ค้นหาสิ่งของและสถานที่</h1><input id="query" placeholder="ค้นหาสถานที่ สิ่งของ หรืออิทธิพล เช่น ฮินดู" aria-label="ค้นหา" type="search"><div class="flex" id="tabs"></div><div id="rows"></div>')
 let input=$('#query');input.value=q
 function update(){
  let val=input.value.trim().toLowerCase(),items=places.filter(p=>(mode==='all'||(mode==='read')===seen.has(p.id))&&[p.name,p.where,p.time,p.body,p.question,p.evidence,scenes[p.id].slice(0,4).join(" "),groups[p.group],artifacts[p.id].name,artifacts[p.id].label,artifacts[p.id].material].join(' ').toLowerCase().includes(val))
  $('#tabs').innerHTML=['ทั้งหมด','สำรวจแล้ว','ยังไม่ได้สำรวจ'].map((n,i)=>'<button class="chip '+(['all','read','new'][i]===mode?'sel':'')+'">'+n+'</button>').join('')
  $$('#tabs button').forEach((b,i)=>b.onclick=()=>{mode=['all','read','new'][i];update()})
  $('#rows').innerHTML=items.map(p=>'<button class="row" data-id="'+p.id+'">'+pic(artifacts[p.id].icon)+'<span>'+p.name+' · '+artifacts[p.id].label+'<small>'+p.where+'</small></span>'+(seen.has(p.id)?'<i>อ่านแล้ว</i>':'')+'</button>').join('')+extraResults(mode,val)||'<p>'+(val?'ไม่พบรายการ ลองค้นหาด้วยคำอื่น':mode==='read'?'ยังไม่มีจุดที่อ่าน ลองแตะภาพบนแผนที่เพื่อเริ่มสำรวจ':'สำรวจครบทุกจุดแล้ว')+'</p>'
  $$('#rows [data-spot]').forEach(b=>b.onclick=()=>{const pos=inner.scrollTop;spot(+b.dataset.spot,()=>list(mode,input.value,pos))})
  $$('#rows [data-id]').forEach(b=>b.onclick=()=>{let scroll=inner.scrollTop;let i=+b.dataset.id;detail(i,()=>list(mode,input.value,scroll),val?[artifacts[i].name,artifacts[i].label,artifacts[i].material].join(" ").includes(val)?1:0:layer)})
 }
 input.oninput=update;update();inner.scrollTop=scroll
}
function showTimeline(scroll=0){
 show('<h1 id="heading">เส้นเวลาพัฒนาการ</h1><div class="meta" style="margin-bottom:22px">ช่วงเวลาโดยประมาณ บางเหตุการณ์เกิดขึ้นคาบเกี่ยวกัน<br>แตะชื่อสถานที่เพื่ออ่านเรื่องราวของแต่ละยุค</div>'+eras.map(([time,name,body,ids])=>'<section class="era"><div class="date">'+time+'</div><h2>'+name+'</h2><p>'+body+'</p><div class="flex">'+ids.map(i=>'<button class="chip" data-id="'+i+'">'+pic(places[i].icon)+places[i].name+'</button>').join('')+'</div></section>').join(''))
 $$('.era button').forEach(b=>b.onclick=()=>{let scroll=inner.scrollTop;detail(+b.dataset.id,()=>showTimeline(scroll),0)});inner.scrollTop=scroll
}
function help(){
 show('<h1 id="heading">วิธีสำรวจแผนที่</h1><p>กด “อาเซียน” เพื่อชมภาพจำลองการก่อตั้ง กด “ไปที่แผนที่” แล้วเลือกปี พ.ศ. เพื่อดูการเพิ่มสมาชิก แตะธงเพื่ออ่านเรื่องประเทศนั้น เลือก “3 เสาหลัก” หรือ “5 ด้านความร่วมมือ” เพื่อดูตัวอย่างการทำงานร่วมกัน</p><p>กด “ประเทศ” เลือกด้านที่สนใจ แล้วแตะธงเพื่ออ่านการเปลี่ยนแปลง 3 ช่วงเวลา กด “เปรียบเทียบ” เพื่อเลือกสองประเทศ เครื่องหมายถูกบนธงหมายถึงเปิดอ่านประเทศนั้นแล้วอย่างน้อยหนึ่งด้าน ธงชี้ตำแหน่งตัวอย่างในประเทศปัจจุบัน</p><h2>แหล่งอารยธรรม</h2><p>กด “แหล่งอารยธรรม” เลือก “สิ่งของ” หรือ “สถานที่” ด้านล่าง แล้วแตะภาพเพื่อเปิดเรื่องราว สลับดูของกับสถานที่ที่เกี่ยวข้องได้ในหน้าต่างเดียวกัน แต่ละคู่นับเป็นหนึ่งจุดสำรวจ ค้นหาชื่อเมือง เช่น ศรีเกษตร หรือพนมรุ้ง เพื่อเปิดแผนที่ย่อยของสถานที่เพิ่มเติม กดที่ภาพถ่ายเพื่อขยาย แล้วเลือกภาพที่ 1 หรือ 2 เพื่อสังเกตรายละเอียด จุดสีแสดงตำแหน่งโดยประมาณของแหล่งเรียนรู้ ส่วนเส้นสีขาวสั้น ๆ เชื่อมจุดกับภาพเมื่อพื้นที่แคบ</p><h2>เลื่อนและซูม</h2><p>ลากแผนที่ด้วยนิ้วหรือเมาส์ ใช้สองนิ้ว ล้อเมาส์ หรือปุ่มบวกและลบเพื่อซูม กดปุ่มบ้านเพื่อกลับมาดูทั้งภูมิภาค</p><h2>ค้นหาและทบทวน</h2><p>เลือกหมวดด้านบนหรือค้นหาด้วยชื่อประเทศ เครื่องหมายถูกแสดงจุดที่เปิดอ่านแล้วในเบราว์เซอร์นี้ กด “ทบทวน” แล้วเปิดเส้นเวลาเพื่อเปรียบเทียบแต่ละยุค แล้วทดสอบความรู้ได้ 8 ข้อ</p><h2>อ่านแผนที่อย่างไร</h2><p>เส้นเขตประเทศปัจจุบันใช้สำหรับเทียบตำแหน่ง ไม่ได้แสดงอาณาเขตของรัฐในอดีต หมุดของรัฐโบราณแสดงศูนย์กลางตัวอย่าง หมุดสิ่งของชี้แหล่งที่เกี่ยวข้องกับเรื่องราว อาจต่างจากที่จัดแสดงปัจจุบัน ภาพประกอบและเส้นประในทะเลใช้ตกแต่ง ไม่ได้แสดงเส้นทางเดินเรือจริง</p><h2>แหล่งข้อมูล</h2><p>ภาพธงจาก <a href="https://flagcdn.com/" target="_blank" rel="noopener">FlagCDN</a> แผนที่ฐานและภูมิประเทศจาก <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener">Natural Earth</a> มาตราส่วนข้อมูล 1:50 ล้าน ปรับสีเพื่อการเรียนรู้ ไอคอนภาพวาดสร้างด้วย AI ภาพถ่ายจาก Wikimedia Commons ย่อขนาดและแปลงเป็น WebP เพื่อเปิดได้ออฟไลน์ กดชื่อช่างภาพเพื่อดูหน้าต้นฉบับและดูสัญญาอนุญาตใต้ภาพแต่ละภาพ ภาพที่มีเงื่อนไขอนุญาตแบบเดียวกันยังคงใช้สัญญาเดิม อ้างอิงประวัติศาสตร์จาก UNESCO อาเซียน สหประชาชาติ และหน่วยงานด้านประวัติศาสตร์ ดูลิงก์ท้ายเรื่องแต่ละจุด</p>')
 const parts=[...inner.children]
 if(unit===5){[2,3,4,7,8].forEach(i=>parts[i].remove());parts[1].textContent=parts[1].textContent.replace('“อาเซียน”','“วิดีโอ”').replace('เลือก “3 เสาหลัก”','กด “ความร่วมมือ” แล้วเลือก “3 เสาหลัก”').replace('“5 ด้านความร่วมมือ”','“5 ด้าน”')}
 if(unit===6)parts[1].remove()
}
let quizIndex=0,answers=[],order=[]
function play(restart=false){
 if(restart||!order.length){quizIndex=0;answers=[];order=quiz.map(()=>{let a=[0,1,2];for(let i=2;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a})}
 if(quizIndex>=quiz.length){
  let score=answers.filter(x=>x===0).length
  show('<div class="result">'+pic(23)+'<h1 id="heading">ได้ '+score+' จาก '+quiz.length+' คะแนน</h1><p>'+(score===quiz.length?'ตอบถูกครบทุกข้อแล้ว':'แตะชื่อสถานที่เพื่อทบทวนข้อที่พลาด')+'</p><div class="flex" style="justify-content:center">'+quiz.map((q,i)=>answers[i]===0?'':'<button class="chip" onclick="detail('+q[2]+',play,0)">'+places[q[2]].name+'</button>').join('')+'</div><div class="flex"><button class="ghost" onclick="home()">กลับแผนที่</button><button class="primary" onclick="play(true)">ทำอีกครั้ง</button></div></div>');return
 }
 let [question,options,id,why]=quiz[quizIndex]
 show('<h1 id="heading">ทดสอบความรู้</h1><div class="date">ข้อที่ '+(quizIndex+1)+' จาก '+quiz.length+'</div><h2>'+question+'</h2>'+order[quizIndex].map((i,j)=>'<button class="option" data-k="'+i+'"><b>'+'กขค'[j]+'</b>'+options[i]+'</button>').join('')+'<div id="answer"></div>')
 function pick(k){
  answers[quizIndex]=k
  $$('.option').forEach(b=>{b.disabled=true;b.classList.add(+b.dataset.k===0?'yes':+b.dataset.k===k?'no':'skip')})
  $('#answer').innerHTML='<div class="think"><b>'+(k===0?'ถูกต้อง':'คำตอบที่ถูกคือ '+options[0])+'</b><p>'+why+'</p></div><div class="flex"><button class="ghost" onclick="detail('+id+',play,0)">อ่านเพิ่มเติม</button><button class="primary" onclick="quizIndex++;play()">'+(quizIndex===quiz.length-1?'ดูคะแนน':'ข้อถัดไป')+'</button></div>'
  inner.scrollTop=inner.scrollHeight
 }
 if(answers[quizIndex]!==undefined)pick(answers[quizIndex]);else $$('.option').forEach(b=>b.onclick=()=>pick(+b.dataset.k))
}

const photoURL=n=>'photos/'+n+'.webp'
const viewer=$('#viewer')
let galleryId=0,picture=0
const esc=t=>t.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function currentPhoto(large){
 const number=galleryId*2+picture,cap=scenes[galleryId][picture]
 const [name,src,lic,license,title]=credits[number]
 const attr='<a target="_blank" rel="noopener noreferrer" href="'+esc(src)+'" title="'+esc(title)+'">'+esc(name)+'</a> · '+(license?'<a target="_blank" rel="noopener noreferrer" href="'+esc(license)+'">'+esc(lic)+'</a>':'สาธารณสมบัติ')
 const visual='<img src="'+photoURL(number)+'" alt="'+esc(cap)+'">'
 const buttons=[0,1].map((idx)=>'<button aria-label="ภาพที่ '+(idx+1)+'" title="'+esc(scenes[galleryId][idx])+'" aria-pressed="'+(picture===idx)+'" onclick="switchPhoto('+idx+','+large+')"><img src="'+photoURL(galleryId*2+idx)+'" alt="">ภาพที่ '+(idx+1)+'</button>').join('')
 return '<figure>'+(large?'<div class="bigpic">'+visual+'</div>':'<button class="openpic" onclick="enlarge()" aria-label="ขยายภาพถ่าย '+esc(cap)+'">'+visual+'<span>'+svg('expand')+'ขยายภาพ</span></button>')+'<figcaption>'+cap+'</figcaption><div class="byline">'+attr+'</div></figure><div class="thumbnails">'+buttons+'</div>'
}
function paintGallery(){$('.gallery').innerHTML=currentPhoto(false)}
function switchPhoto(n,big){
 picture=n;paintGallery()
 if(big)$('#large').innerHTML=currentPhoto(true)
 $$(big?'#large .thumbnails button':'.gallery .thumbnails button')[n].focus({preventScroll:true})
}
function enlarge(){
 $('#large').innerHTML=currentPhoto(true)
 viewer.showModal()
}
viewer.onclick=e=>{if(e.target===viewer)viewer.close()}
viewer.onkeydown=e=>{if(!$("#large .thumbnails"))return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();switchPhoto(1-picture,true)}}
viewer.onclose=()=>{$('#large').replaceChildren();$('.openpic')?.focus({preventScroll:true})}
// The M.1 site opens one part at a time, e.g. index.html#places. ASEAN (chapter 5) and the region (chapter 6)
// each show only their own menu; with no part in the address the whole atlas is available.
const study=k=>{aseanMap();aseanStudy(k)}
const parts={countries:()=>openMap(true),places:()=>openMap(false),asean:()=>aseanMap(),film:launchASEAN,story:()=>study(0),pillars:()=>study(1),fields:()=>study(2),time:showTimeline,compare:()=>{openMap(true);countryPanel(0,4)},quiz:()=>{openMap(true);play()}}
const part=location.hash.slice(1),unit=!parts[part]?0:['asean','film','story','pillars','fields'].includes(part)?5:6
if(unit===5){
 const nav=$('nav'),[flagTab,mapTab,member,review]=$$('nav button')
 flagTab.hidden=mapTab.hidden=review.hidden=true
 member.onclick=()=>aseanMap()
 member.lastChild.textContent='แผนที่สมาชิก'
 const tab=(icon,name,go)=>{const b=document.createElement('button');b.innerHTML=svg(icon)+name;b.onclick=go;return b}
 const film=tab('touch','วิดีโอ',launchASEAN);film.style.order=-1;nav.append(film) // first on screen, last in the list that openMap highlights by position
 nav.append(tab('gov','ความร่วมมือ',()=>study(1)))
 $('.brand').onclick=()=>aseanMap()
 $('.brand span').innerHTML='อาเซียน<small>ความร่วมมือในภูมิภาค</small>'
 $('#progress').hidden=true
}
if(unit===6)$$('nav button')[2].hidden=true
;(parts[location.hash.slice(1)]||parts.countries)()
if(parent!==window){
 const ready=()=>parent.postMessage('city-ready','*'),sea=$('#terrain img')
 sea.complete?ready():(sea.onload=sea.onerror=ready)
}
