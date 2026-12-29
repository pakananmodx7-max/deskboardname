(()=>{
 const $=id=>document.getElementById(id)
 const icon=n=>'<svg class="ic" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true">'+symbols[n]+'</svg>'
 document.querySelectorAll('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)))
 const colors={GB:'#83bbef',FR:'#ff9980',DE:'#fdd361',BE:'#c6a0ec',PT:'#e28fb5',IT:'#62d1c4',ES:'#c39772',NL:'#ffc454',US:'#c6a0ec'}
 const regions={asia:'เอเชีย',africa:'แอฟริกา'}
 const codes=Object.keys(empireData)
 const path=polys=>polys.map(poly=>poly.map(ring=>'M'+ring.map(pt=>pt[0]+','+(-pt[1])).join(' ')+'Z').join('')).join('')
 let code,n,geo
 const link=(k,i=0)=>'#'+k+(i?'-'+(i+1):'')
 const selectLabel='เลือกดินแดน'
 const cases=k=>empireData[k].cases
 const readLocation=()=>{
  let [k,i]=location.hash.slice(1).split('-')
  code=codes.includes(k)?k:'GB'
  n=Number.isInteger(+i)&&+i>0&&+i<=cases(code).length?+i-1:0
 }
 function map(){
  if(!geo)return
  const c=cases(code)[n],area=geo[c.region],[left,top,right,bottom]=area.bounds
  const [x,y]=c.xy
  const col=colors[code]
  const shapes=area[c.year].map(a=>{
   const active=c.ids.includes(a.feature),fill=active&&a.category!==code?colors[a.category]||'#a2d878':a.category===code?col:'#efe6d1'
   return '<path d="'+path(a.polygons)+'" fill="'+fill+'" opacity="'+(active?1:a.category===code ? .6 : .78)+'"/>'
  }).join('')
  $('miniMap').innerHTML='<svg viewBox="'+[left,-top,right-left,top-bottom].join(' ')+'" aria-hidden="true"><path d="'+path(area.land)+'" fill="#efe6d1"/>'+shapes+
   '<g transform="translate('+x+' '+(-y)+')"><circle class="mark" r="4.2" fill="#fffc"/><path d="M0 0 C-1-1-2.65-3-2.65-4.7 a2.65 2.65 0 1 1 5.3 0 Q2.65-3 0 0Z" style="stroke:#45271b;stroke-width:.55" fill="#e54b35"/><circle cy="-4.8" r="1.1" fill="#fff"/></g></svg>'
 }
 function render(){
  const group=empireData[code],data=group.cases,c=data[n],cidx=codes.indexOf(code)
  document.querySelector('[data-atlas-play]').innerHTML=icon('play')+'เล่นแผนที่การขยายอำนาจของ'+group.name
  document.title=group.name+' · '+c.name+' | ห้องเรียนครูเนม'
  $('powers').innerHTML=codes.map(k=>'<a href="'+link(k)+'" aria-current="'+(k===code)+'"><i class="swatch" style="--color:'+colors[k]+'"></i>'+empireData[k].name+'</a>').join('')
  $('summary').innerHTML='<h2>'+group.name+'</h2><strong>'+group.title+'</strong><p>'+group.intro+'</p>'
  $('count').textContent=data.length+' กรณี'
  const blocks=Object.entries(regions).map(([r,label])=>({label,items:data.map((d,i)=>({...d,i})).filter(d=>d.region===r)})).filter(b=>b.items.length)
  $('places').innerHTML=blocks.map(b=>'<h3>'+b.label+'</h3>'+b.items.map(d=>'<a href="'+link(code,d.i)+'" aria-current="'+(d.i===n)+'"><span>'+String(d.i+1).padStart(2,'0')+'</span>'+d.name+'</a>').join('')).join('')
  $('picker').innerHTML=blocks.map(b=>'<optgroup label="'+b.label+'">'+b.items.map(d=>'<option value="'+d.i+'" '+(d.i===n?'selected':'')+'>'+d.name+'</option>').join('')+'</optgroup>').join('')
  const prev=n?link(code,n-1):link(codes[(cidx+codes.length-1)%codes.length])
  const next=n<data.length-1?link(code,n+1):link(codes[(cidx+1)%codes.length])
  const labels=['เข้าควบคุมได้อย่างไร','ใช้วิธีปกครองแบบไหน','ชีวิตคนในพื้นที่เปลี่ยนอย่างไร','ผู้คนตอบโต้อย่างไร แล้วเกิดอะไรต่อ']
  const note=code==='IT'&&c.ids[0]===66?'อิตาลียึดครองในช่วงปี 1936–1941 ซึ่งอยู่ระหว่างสองปีที่แผนที่แสดง หมุดชี้เอธิโอเปียขณะยังเป็นเอกราช':code==='ES'&&c.region==='asia'?'สเปนเสียฟิลิปปินส์ให้สหรัฐฯ ในปี 1898 แผนที่ปี 1914 จึงแสดงสีของสหรัฐฯ':''
  const source=c.links.map((url,i)=>{
   const host=new URL(url).hostname.replace(/^www\./,'')
   return '<a target="_blank" rel="noopener" href="'+url.replaceAll('&','&amp;').replaceAll('"','&quot;')+'">'+(i+1)+'. '+host+(url.includes('.pdf')?' (PDF)':'')+' ↗</a>'
  }).join('')
  const mapPower=note?(code==='IT'?'free':'US'):code
  $('caseStudy').innerHTML='<div class="folio"><div>'+group.name+' · '+regions[c.region]+' <span> '+(n+1)+' / '+data.length+'</span></div><a href="#choose">'+icon('list-ordered')+selectLabel+'</a></div>'+
   '<div class="caseBody"><div class="location"><div><span class="period">'+(/^\d/.test(c.period)?'ค.ศ. ':'')+c.period+'</span><h2 tabindex="-1">'+c.name+'</h2><strong>'+c.topic+'</strong></div>'+
   '<a class="mini" href="colonies.html?region='+c.region+'&year='+c.year+'&power='+mapPower+'&case='+link(code,n).slice(1)+'" aria-label="ดูแผนที่ '+regions[c.region]+' ปี '+c.year+'"><div id="miniMap"></div><span>'+icon('map')+'ดูแผนที่ '+c.year+' ›</span></a></div>'+
   (note?'<p class="mapNote">'+note+'</p>':'')+
   c.body.map((p,i)=>'<div class="step" style="--shade:'+['#ffdb69','#98d5ff','#ffb499','#ade3bb'][i]+'"><span>'+(i+1)+'</span><h3>'+labels[i]+'</h3><p style="grid-column:1/-1">'+p+'</p></div>').join('')+
   '<div class="ask"><h3>'+icon('lightbulb')+'ครูเนมชวนคิด</h3>'+group.question+'</div><details class="evidence"><summary>'+icon('book-open')+'อ่านหลักฐานและที่มา</summary>'+source+'</details></div>'+
   '<div class="casesNav"><a href="'+prev+'">‹ '+(n?'ก่อนหน้า':'ชาติก่อน')+'</a><a class="up" href="#choose">เลือกใหม่</a><a href="'+next+'">'+(n<data.length-1?'ถัดไป':'ชาติถัดไป')+' ›</a></div>'
  map()
 }
 function jump(to){
  if(to==='choose'){ $('powers').scrollIntoView();$('powers').querySelector('[aria-current=true]').focus({preventScroll:true});return }
  const isCase=to==='case'
  $(isCase?'caseStudy':'powers').scrollIntoView({block:'start'})
  if(isCase)$('caseStudy').querySelector('h2').focus({preventScroll:true})
 }
 function change(hash,to){
  if(hash==='#choose'){jump('choose');return}
  if(location.hash!==hash)history.pushState(null,'',hash)
  readLocation();render();jump(to)
 }
 document.addEventListener('click',e=>{
  const a=e.target.closest('a[href^="#"]')
  if(!a||e.ctrlKey||e.metaKey||e.shiftKey)return
  e.preventDefault()
  change(a.hash,a.closest('#powers')?'nation':'case')
 })
 $('picker').onchange=e=>change(link(code,+e.target.value),'case')
 window.addEventListener('atlas-lesson',e=>change(e.detail,'case'))
 window.addEventListener('popstate',()=>{readLocation();render()})
 readLocation();render()
 classroomMapFile('colonial-regions.json').then(r=>r.json()).then(d=>{geo=d;map()}).catch(()=>{$('miniMap').textContent='โหลดภาพย่อไม่ได้'})
})()
