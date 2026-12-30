const $=id=>document.getElementById(id)
const icon=n=>'<svg class="ic" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true">'+symbols[n]+'</svg>'
let idx=0,globalView=false,flat=false,z=1,panX=0,panY=0,w,h,scale,depth,yRatio,canvas=$('terrain'),ctx=canvas.getContext('2d'),frame=0
const clamp=(n,low,high)=>Math.min(high,Math.max(n,low))
const colors=['#ddceb5','#b8d5bf','#ccb1e1','#e9bea2','#d4ccba','#b9d8ca','#dacec5']
const pins=()=>globalView?[scenes[idx][4][0],...scenes[idx][5]]:scenes[idx][4]
function points(){
 $('pins').innerHTML=pins().map(([name],i)=>'<button class="pin '+(i===0&&!globalView||globalView&&i===1?'star':'')+'" aria-label="'+name+'"><span class="tag">'+name+'</span><span class="stem"></span><span class="ball"></span></button>').join('')
 Array.from($('pins').children).forEach((p,i)=>p.onclick=()=>showPlace(i))
}
function project(x,y,alt=0){
 let dy=((globalView?14:49.5)-y)*scale*yRatio
 let k=flat?1:1/(1-clamp(dy/(h*3.7*z),-.44,.37))
 return [w*.5+panX+(x-(globalView?0:13))*scale*k,h*.525+panY+dy*k-alt*k]
}
function position(){
 const placed=[],small=w<540
 Array.from($('pins').children).forEach((pin,i)=>{
  let [x,y]=project(...cities[pins()[i][0]],depth),t=pin.firstChild
  pin.style.left=x+'px';pin.style.top=y+'px'
  const tw=t.offsetWidth,th=t.offsetHeight
  let back=small?27:36,offsets=[[0,-back-th/2],[0,th/2+7],[-tw/2-12,-17],[tw/2+12,-16],[-tw*.37,-back-th/2],[tw*.37,-back-th/2],[-tw*.38,th/2+7],[tw*.38,th/2+7]]
  for(let extra of [0,12,24,35])for(let side of [-1,1]){
    offsets.push([side*(tw/2+12),-22-extra],[side*(tw/2+11),extra-4],[side*tw*.34,th/2+9+extra],[side*tw*.34,-back-th/2-extra])
  }
  let best=Infinity,choice
  for(let [dx,dy] of offsets){
    let a=x+dx,b=y+dy,cost=Math.abs(dx)*.1+Math.abs(dy+back+th/2)*.15
    if(!globalView&&idx===1&&small&&i===2&&dx>tw/2&&dy<-18)cost-=40
    if(a-tw/2<3||a+tw/2>w-3||b-th/2<3||b+th/2>h-3)cost+=120
    if(b<65&&(a-tw/2<135||a+tw/2>w-130)||a+tw/2>w-62&&b>h-170||a-tw/2<70&&b>h-80)cost+=95
    for(let [px,py,pw,ph] of placed)if(Math.abs(px-a)<(tw+pw)/2+4&&Math.abs(py-b)<(th+ph)/2+5)cost+=250
    for(let [name] of pins()){let [u,v]=project(...cities[name],depth);if(Math.abs(a-u)<tw/2+8&&b-th/2<v&&b+th/2>v-(small?24:32))cost+=110}
    if(cost<best){best=cost;choice=[dx,dy,a,b]}
  }
  let [dx,dy,a,b]=choice
  const stem=pin.querySelector('.stem'),dy0=small?18:23
  stem.style.cssText='bottom:'+dy0+'px;width:'+Math.hypot(dx,dy+dy0)+'px;transform:rotate('+Math.atan2(dy+dy0,dx)+'rad)'
  t.style.left=dx+'px';t.style.bottom=(-dy-th/2)+'px';placed.push([a,b,tw,th])
 })
}
function path(coords,alt=0){
 let p=new Path2D()
 for(let ring of coords){
  for(let j=0;j<ring.length;j+=2){
   let [x,y]=project(ring[j]/100,ring[j+1]/100,alt)
   if(!j)p.moveTo(x,y);else p.lineTo(x,y)
  }
  p.closePath()
 }
 return p
}
function draw(){
 frame=0
 w=canvas.clientWidth;h=canvas.clientHeight
 if(!w||!h)return
 const dpr=Math.min(devicePixelRatio,2)
 if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)}
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.lineJoin='round'
 depth=flat?1:Math.min(12,(w<540?5.8:8.3)*Math.sqrt(z))*(globalView?.62:1)
 scale=(globalView?Math.min(w/390,h/206):Math.min(w/57,h/42.5))*z
 yRatio=globalView?(flat?1:1.09):(flat?1.54:1.21)
 let grad=ctx.createLinearGradient(0,0,0,h);grad.addColorStop(0,'#754122');grad.addColorStop(1,'#c88447')
 ctx.fillStyle=grad;ctx.fillRect(0,0,w,h)
 for(let i=0;i<h+30;i+=3){
  ctx.beginPath();ctx.moveTo(0,i)
  for(let x=0;x<w+40;x+=25)ctx.lineTo(x,i-10*x/w+Math.sin(i*3+x*.022)*1.5+Math.sin(x*.009)*2)
  ctx.strokeStyle=i%42?'rgba(61,30,12,'+(.06+.09*Math.abs(Math.cos(i)))+')':'#462715';ctx.lineWidth=i%42?1.1:2.3;ctx.stroke()
 }
 ctx.save()
 let inset=(w<540?.105:.093)*w, top=flat?0:h*.065,shift=clamp((z-1)*w+Math.abs(panX)+Math.abs(panY),0,w)
 let table=new Path2D()
 table.moveTo(inset-shift,top-shift);table.lineTo(w-inset+shift,top-shift);table.lineTo(w+w*.18+shift,h+10);table.lineTo(-w*.18-shift,h+10);table.closePath()
 ctx.strokeStyle='#462b1c';ctx.lineWidth=11;ctx.stroke(table)
 ctx.clip(table)
 grad=ctx.createLinearGradient(0,0,0,h);grad.addColorStop(0,'#89c5d6');grad.addColorStop(.7,'#b8e6e6');grad.addColorStop(1,'#94d4df');ctx.fillStyle=grad;ctx.fillRect(0,0,w,h)
 ctx.lineWidth=.85;ctx.strokeStyle='rgba(52,123,147,.19)';ctx.beginPath()
 let step=globalView?30:5
 for(let i=-180;i<=180;i+=step){
  if(i>=-90&&i<=90){ctx.moveTo(...project(-190,i));ctx.lineTo(...project(190,i))}
  ctx.moveTo(...project(i,globalView?-70:20));ctx.lineTo(...project(i,globalView?90:80))
 }
 ctx.stroke()
 const map=globalView?{earth:geo[1]}:geo[0][Math.min(4,idx)]
 let regions=[],all=new Path2D()
 for(let [k,rings] of Object.entries(map)){
  let fill=globalView?'#f2d384':palettes[idx].find(a=>a[2].split(' ').includes(k))?.[0]||colors[(k.charCodeAt(0)+k.charCodeAt(1))%colors.length]
  if(!globalView&&idx===4&&k==='AL')fill='#c8b3dc'
  if(!globalView&&idx===5&&k==='ES')fill='#85b7ec'
  let p=path(rings,depth);regions.push([p,fill]);all.addPath(p)
 }
 ctx.save()
 ctx.translate(0,depth+1);ctx.shadowColor='#204e59aa';ctx.shadowOffsetY=4;ctx.shadowBlur=7;ctx.fillStyle='#776445';ctx.fill(all);ctx.restore()
 ctx.lineWidth=globalView?.65:1.22
 for(let y=Math.ceil(depth);y>0;y-=1.5){
  ctx.save();ctx.translate(0,y)
  for(let [p,c] of regions){ctx.fillStyle=c;ctx.fill(p);ctx.strokeStyle='#5f452ecc';ctx.stroke(p);ctx.fillStyle='#5530195e';ctx.fill(p)}
  ctx.restore()
 }
 for(let [p,c] of regions){
  ctx.fillStyle=c;ctx.fill(p)
  ctx.save();ctx.clip(p);ctx.translate(0,1.5);ctx.lineWidth=2.7;ctx.strokeStyle='#ffffe566';ctx.stroke(p);ctx.restore()
  ctx.strokeStyle='#63462dde';ctx.lineWidth=globalView?.85:1.25;ctx.stroke(p)
 }
 ctx.restore();position()
}
function schedule(){if(!frame)frame=requestAnimationFrame(draw)}
function resetMap(){panX=panY=0;z=1;schedule()}
function bound(){panX=clamp(panX,-w*z*.47,w*z*.47);panY=clamp(panY,-h*z*.46,h*z*.46);schedule()}
function zoom(f,x=w/2,y=h/2){let nz=clamp(z*f,.8,4.4);panX=(panX-x+w/2)*nz/z+x-w/2;panY=(panY-y+h/2)*nz/z+y-h/2;z=nz;bound()}
let touches=new Map()
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);touches.set(e.pointerId,[e.clientX,e.clientY])}
canvas.onpointermove=e=>{
 if(!touches.has(e.pointerId))return
 const [x,y]=touches.get(e.pointerId)
 if(touches.size===1){panX+=e.clientX-x;panY+=e.clientY-y;bound()}
 else{let [a,b]=[...touches].find(([id])=>id!==e.pointerId)[1],r=canvas.getBoundingClientRect();zoom(Math.hypot(a-e.clientX,b-e.clientY)/Math.max(Math.hypot(a-x,b-y),1),(a+x)/2-r.left,(b+y)/2-r.top)}
 touches.set(e.pointerId,[e.clientX,e.clientY])
}
canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=e=>touches.delete(e.pointerId)
canvas.onwheel=e=>{if(!e.ctrlKey&&!e.shiftKey)return;e.preventDefault();zoom(Math.exp(-e.deltaY*.005),e.offsetX,e.offsetY)}
$('plus').onclick=()=>zoom(1.25);$('minus').onclick=()=>zoom(.8)
$('tilt').onclick=()=>{flat=!flat;schedule()};$('reset').onclick=()=>{flat=false;resetMap()}
new ResizeObserver(schedule).observe(canvas)
document.fonts.ready.then(schedule)
