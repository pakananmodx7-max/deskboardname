const player=$('story'),duration=22000,last=films.length-1
let elapsed=0,started=0,clock=0,playing=false,ended=false,part=0,painted=-100
$('jump').innerHTML=dates.map((yr,n)=>'<button type="button" aria-label="ดูเหตุการณ์ปี '+yr+'" data-slide="'+n+'"><span></span>'+yr+'</button>').join('')
const jumps=Array.from($('jump').children)
jumps.forEach((btn,n)=>btn.onclick=()=>renderSlide(n,0,playing))
function syncControls(){
 const label=ended?'เล่นใหม่':playing?'หยุดชั่วคราว':'เล่นต่อ'
 $('toggleScene').innerHTML=icon(ended?'rotate-ccw':playing?'pause':'play')+label
 $('prevScene').disabled=idx===0&&part===0
 $('nextScene').textContent=idx===last&&part===4?'จบเรื่อง':'ถัดไป'
}
function paintTime(ms){
 jumps[idx].style.setProperty('--progress',(part+ms/duration)/5)
 theater(idx,part,ms/1000)
}
function tick(now){
 if(!playing||!player.open)return
 const time=Math.min(duration,elapsed+Math.max(0,now-started))
 if(time-painted>=33||time===duration){painted=time;paintTime(time)}
 if(time<duration){clock=requestAnimationFrame(tick);return}
 if(idx<last||part<4){moveScene(1);return}
 playing=false;ended=true;syncControls()
}
function setRunning(on){
 cancelAnimationFrame(clock)
 if(playing)elapsed=Math.min(duration,elapsed+performance.now()-started)
 playing=on
 if(on){started=performance.now();clock=requestAnimationFrame(tick)}
 syncControls()
}
function renderSlide(n,k,auto){
 cancelAnimationFrame(clock)
 playing=false;ended=false;elapsed=0;part=k;painted=-100
 if(n!==idx||globalView!==(n===4))select(n,n===4)
 const film=films[n],[date,title,body,sub,effect,prompt,answer]=film.parts[k]
 $('count').textContent='ช่วงที่ '+(part+1)+'/5'
 $('scenePic').setAttribute('aria-label','ภาพจำลอง '+film.art)
 $('where').innerHTML=icon('map-pin')+film.city+' · '+date
 $('sceneTitle').textContent=title
 $('sceneText').textContent=body
 $('subHead').textContent=sub
 $('sceneEffect').textContent=effect
 $('sceneMore').open=false
 $('scenePrompt').textContent=prompt
 $('sceneAnswer').textContent=answer
 $('storyBody').scrollTop=0
 jumps.forEach((btn,i)=>{
  btn.setAttribute('aria-pressed',i===n)
  btn.style.setProperty('--progress',i<n?1:0)
 })
 paintTime(0)
 setRunning(auto)
}
function moveScene(dir){
 let n=idx*5+part+dir
 if(n<0)return
 if(n>=films.length*5){player.close();return}
 renderSlide(Math.floor(n/5),n%5,playing)
}
function playAt(n){
 if(modal.open)modal.close()
 if(!player.open)player.showModal()
 renderSlide(n,0,true)
}
$('sceneMore').addEventListener('toggle',()=>{
 if(!$('sceneMore').open || !player.open)return
 if(playing)setRunning(false)
 const panel=$('storyBody')
 const overflow=$('sceneMore').getBoundingClientRect().bottom-panel.getBoundingClientRect().bottom
 if(overflow>0)panel.scrollTop+=overflow+12
})
$('play').onclick=()=>playAt(idx)
$('toggleScene').onclick=()=>ended?renderSlide(0,0,true):setRunning(!playing)
$('prevScene').onclick=()=>moveScene(-1)
$('nextScene').onclick=()=>moveScene(1)
$('storyClose').onclick=()=>player.close()
$('discuss').onclick=()=>{
 setRunning(false)
 const f=films[idx],related=[4,5,6,7,8,9][idx]
 const bridge=[
 'ลองดูทหารที่ได้รับบาดเจ็บจากแก๊สพิษในภาพ Gassed พวกเขาช่วยกันเดินอย่างไร สังเกตได้จากส่วนไหนของภาพ',
 'ออตโต ดิกซ์ วาดภาพนี้หลังสงครามจบไปกว่าสิบปี รายละเอียดใดทำให้เรานึกถึงสิ่งที่ทหารอาจยังลืมไม่ลง',
 'ในภาพ Guernica ชาวเมืองในสเปนกำลังเผชิญอะไรบ้าง มีอะไรคล้ายกับครอบครัวที่หนีภัยในวอร์ซอ',
 'ดาลีวาดภาพนี้ระหว่างสงครามในปี 1940 ถ้าคุณเคยเจอสงครามมาก่อน ส่วนไหนของภาพอาจทำให้คุณกลัวว่าสงครามจะเกิดขึ้นอีก',
 'ภาพนี้เล่าถึงเกาหลีในปี 1951 ลองเปรียบเทียบสิ่งที่ชาวบ้านในภาพเผชิญกับสิ่งที่ชาวคิวบากลัวว่าจะเกิดขึ้นในปี 1962',
 'ลองเปรียบเทียบสิทธิในการข้ามแดนที่เบอร์ลินกับสิทธิในการเข้าโรงเรียนที่สหรัฐฯ ในปี 1960 ใครมีอำนาจเปิดหรือปิดทางในแต่ละกรณี'
 ][idx]
 openBox(f.name,'<h3>'+f.q+'</h3><details class="note"><summary>เปิดแนวคำตอบ</summary><p>'+f.a+'</p></details><p>'+bridge+'</p><button class="full artRel"  onclick="fromStory('+related+')">'+icon('layers')+'ชวนเทียบกับภาพ '+collection[related].title+'</button><a target="_blank" rel="noopener" href="'+f.source[1]+'">'+f.source[0]+'</a><button class="primary full" onclick="modal.close()">กลับไปดูฉาก</button>')
}
$('toMap').onclick=()=>{
 if($('reader').open)$('reader').close()
 player.close()
 $('board').scrollIntoView({block:'center'})
 const i=pins().findIndex(([city])=>city===films[idx].city)
 if(i!==-1)$('pins').children[i].focus({preventScroll:true})
}
player.addEventListener('close',()=>{cancelAnimationFrame(clock);playing=false})
player.addEventListener('keydown',e=>{
 if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
  e.preventDefault()
  if(e.key==='ArrowRight'&&idx===last&&part===4)return
  moveScene(e.key==='ArrowLeft'?-1:1)
 }
})
document.addEventListener('visibilitychange',()=>{if(document.hidden&&player.open&&playing)setRunning(false)})
