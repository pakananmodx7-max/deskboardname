const $=id=>document.getElementById(id),app=$('app'),modal=$('modal')
const esc=v=>String(v??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[k])
function read(k,f){try{return JSON.parse(localStorage.getItem('cp3:'+k))??f}catch{return f}}
function save(k,v){try{localStorage.setItem('cp3:'+k,JSON.stringify(v));return true}catch{return false}}
function elBtn(label,fn,type='',ico=''){return '<button class="btn '+type+'" onclick="'+fn+'">'+(ico?icon(ico):'')+label+'</button>'}
const round=(i,fn,label)=>'<button class="round" aria-label="'+label+'" title="'+label+'" onclick="'+fn+'">'+icon(i,20)+'</button>'
const shuffle=a=>{let b=[...a];for(let i=b.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[b[i],b[j]]=[b[j],b[i]]}return b}
let student=window.STUDENT||null
let custom=student?[]:read('lessons',[]),lessons=student?[student]:[...custom,...seed],lesson=lessons.find(d=>d.id===read('last',''))||lessons[0],records=read('scores',[]),sound=read('sound',true),screen='home',timer,game,ctx,notice
function beep(ok=true){if(!sound)return;try{ctx??=new AudioContext();ctx.resume();(ok?[520,740]:[290,220]).forEach((hz,i)=>{let a=ctx.createOscillator(),b=ctx.createGain(),t=ctx.currentTime+i*.09;a.type='sine';a.frequency.value=hz;b.gain.setValueAtTime(.085,t);b.gain.exponentialRampToValueAtTime(.001,t+.18);a.connect(b).connect(ctx.destination);a.start(t);a.stop(t+.2)})}catch{}}
function flash(msg){clearTimeout(notice);$('toast').textContent=msg;notice=setTimeout(()=>$('toast').textContent='',3000)}
function popup(title,html){
 modal.innerHTML='<div class="dhead row spread"><h2>'+title+'</h2>'+round('close','modal.close()','ปิด')+'</div><div class="stack pad">'+html+'</div>'
 if(!modal.open)modal.showModal();modal.scrollTop=0
}
modal.addEventListener('click',e=>{if(e.target===modal){let b=modal.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)modal.close()}})
function header(){
 $('header').innerHTML=`<div class="wrap top row spread"><button class="brand" onclick="leaveHome()">${logo}ClassPlay</button><nav>${[['home','หน้าหลัก'],['library','คลังบทเรียน'],['create','สร้างเกม'],['stats','สถิติของฉัน']].map(([k,l])=>student&&['create','library'].includes(k)?'':`<button class="navitem ${k} ${screen===k?'active':''}" onclick="${k==='create'?'creator()':"show('"+k+"')"}">${icon(k==='create'?'plus':k,23)}${l}</button>`).join('')}</nav><button class="round sound" aria-label="${sound?'ปิดเสียง':'เปิดเสียง'}" onclick="sound=!sound;save('sound',sound);header();beep()">${icon(sound?'sound':'mute',23)}</button></div>`
}
function rays(color){return svg('0 0 50 48',path('M8 26L13 5M20 31L37 13M27 43L45 36','none',color,6),4,'class="rays"')}
function show(k='home'){
 if(typeof raidReset==='function')raidReset()
 if(typeof gateHold==='function'&&gateHold(()=>show(k)))return
 clearInterval(timer);game=null;screen=k;document.body.className='';modal.close();header();window.scrollTo(0,0)
 if(typeof keepSweep==='function')keepSweep()
 if(k==='library')return library()
 if(k==='stats')return stats()
 app.innerHTML=`<section class="hero">${heroArt}<div class="wrap"><div class="lead"><h1>สนามเกมความรู้${rays('#ffdc42')}</h1><p>${student?'บทเรียน '+esc(lesson.name):'เปลี่ยนบทเรียนให้เป็นเกมสนุก ๆ ไปกับครูเนม'}</p>${student?elBtn('เลือกเกม','document.querySelector(\'.ghead\').scrollIntoView()','primary big','game'):typeof raidHero==='function'?raidHero()+elBtn('สร้างเกมจากเนื้อหา','creator()','mini hero-make','magic'):elBtn('สร้างเกมจากเนื้อหา','creator()','primary big','magic')}</div></div></section>
 <section class="wrap section"><div class="row spread ghead"><h2>เลือกเกมทบทวน${rays('#ee5729')}</h2>${student?'':`<button class="select" aria-label="เลือกบทเรียน ${esc(lesson.name)}" onclick="picker()">${icon('library',24)}<span class="flex">${esc(lesson.name)}</span>${icon('down',20)}</button>`}</div>
 ${!student&&typeof raidBanner==='function'?raidBanner():''}<div class="tiles">${games.map(([name,desc,c],i)=>`<button class="tile" style="--color:${c}" onclick="${i===2&&!student&&typeof raidMenu==='function'?'raidMenu()':'play('+i+')'}"><div class="drawing">${picture(i)}</div><div class="tilelabel"><div><strong>${name}</strong><small>${desc}</small></div><div class="start">${icon('play',18)}</div></div></button>`).join('')}</div>${!student&&typeof online!=='undefined'&&online.home?'<p class="center row back-home"><a class="btn mini" href="'+esc(online.home)+'">กลับไป KruName Class</a></p>':''}</section>`
}
function choose(i){lesson=lessons[i];save('last',lesson.id);show()}
function picker(){
 popup('เลือกบทเรียน',lessons.map((l,i)=>`<button class="pick row ${l===lesson?'selected':''}" onclick="choose(${i})"><span class="flex">${esc(l.name)}<small class="small sub" style="display:block">${l.cards.length} การ์ด</small></span>${l===lesson?icon('check'):''}</button>`).join('')+elBtn('สร้างเกมจากเนื้อหา','creator()','primary','plus'))
}
function library(){
 app.innerHTML=`<section class="wrap section stack"><div class="row spread wraprow"><h2>คลังบทเรียน</h2>${elBtn('สร้างบทเรียน','creator()','primary','plus')}</div><p>บทเรียนและสถิติเก็บไว้ในเบราว์เซอร์นี้ กดแชร์เพื่อเก็บไฟล์เกมไว้แจกนักเรียน</p>${typeof keepNote==='function'?keepNote():''}<div class="lesson-list">${lessons.map((l,i)=>`<article class="panel"><div class="row"><div class="thumb" style="background:${games[i%8][2]}">${picture(i%8)}</div><div class="flex"><h3>${esc(l.name)}</h3><p>${l.cards.length} การ์ด · ${i<custom.length?'สร้างเอง'+(typeof keepTag==='function'?keepTag(l):''):'ตัวอย่าง'}</p></div></div><div class="row tools">${elBtn('เลือกเกม','choose('+i+')','primary mini','game')}${elBtn('ตรวจการ์ด','edit('+i+')','mini','edit')}${round('share','share('+i+')','แชร์บทเรียน')}${i<custom.length?round('trash','removeLesson('+i+')','ลบบทเรียน'):''}${i<custom.length&&!l.keep&&typeof online!=='undefined'&&online.on?elBtn('เก็บนานกว่านี้','keepAsk(\''+esc(l.id)+'\')','mini'):''}</div></article>`).join('')}</div></section>`
}
function removeLesson(i){popup('ลบบทเรียนนี้หรือไม่',`<p>${esc(lessons[i].name)} จะถูกลบจากเครื่องนี้ สถิติเดิมยังอยู่</p><div class="row">${elBtn('ยกเลิก','modal.close()','flex')}${elBtn('ลบบทเรียน','erase('+i+')','danger flex')}</div>`)}
function erase(i){let remaining=custom.filter((_,j)=>i!==j);if(!save('lessons',remaining))return;custom=remaining;if(lesson===lessons[i])lesson=seed[0];lessons=[...custom,...seed];show('library')}
let draft,raw='',title='',busy=false
function creator(restore=false){
 if(typeof gateHold==='function'&&gateHold(()=>{show();creator()}))return
 if(!restore){draft=null;raw='';title=''}
 popup('สร้างเกมจากเนื้อหา',`<label class="field">ชื่อบทเรียน<input id="title" maxlength="80" value="${esc(title)}" placeholder="เช่น ปัจจัยการผลิต"></label>
 <label class="file" id="drop">${icon('share',30)}<b>แตะเพื่อเลือกไฟล์ หรือลากมาวาง</b><span class="small">PDF · DOCX · PPTX · TXT · รูปภาพ ไม่เกิน 25 MB</span><input id="file" type="file" accept=".txt,.md,.tsv,.pdf,.docx,.pptx,image/*"></label>
 <details><summary class="small sub">ภาษาสำหรับอ่านภาพสแกน (เริ่มต้นเป็นภาษาไทย)</summary><label class="field">เลือกภาษาก่อนอัปโหลด<select id="lang"><option value="tha">ไทย</option><option value="tha+eng">ไทยและอังกฤษ</option><option value="eng">อังกฤษ</option></select></label></details>
 <label class="field">หรือวางเนื้อหาบทเรียน<textarea id="raw" maxlength="80000" rows="6" placeholder="ที่ดิน คือ ทรัพยากรธรรมชาติที่ใช้ผลิตสินค้า&#10;แรงงาน คือ กำลังกายและความคิดของมนุษย์&#10;ทุน คือ เครื่องมือและเครื่องจักร">${esc(raw)}</textarea></label>
 <div class="row spread wraprow">${elBtn('ใช้ตัวอย่าง','fillSample()','mini','library')}${elBtn('เขียนการ์ดเอง','manual()','mini','edit')}</div>
 <p class="small sub">ระบบคัดคำสำคัญและเว้นช่องว่างในเครื่องอัตโนมัติ สูงสุด 40 ใบ แนะนำให้แยกเรื่องละบรรทัด หรือใช้รูปแบบ คำ | ความหมาย | หมวดหมู่</p>
 <div id="status" class="status" role="status"></div>${elBtn('สร้างการ์ดและตรวจคำตอบ','generate()','primary','magic')}`)
 const drop=$('drop');$('file').onchange=e=>upload(e.target.files[0]);drop.ondragover=e=>e.preventDefault();drop.ondrop=e=>{e.preventDefault();upload(e.dataTransfer.files[0])}
}
async function upload(file){
 if(!file||busy)return
 const status=$('status'),target=$('raw'),field=$('title');busy=true;$('file').value=''
 const tell=t=>status.textContent=t
 tell('กำลังอ่านไฟล์…')
 try{const value=(await readFile(file,tell,$('lang').value)).trim();if(!value)throw Error('ไม่พบข้อความในไฟล์ ลองวางข้อความเอง');target.value=value.slice(0,80000);if(!field.value)field.value=file.name.replace(/\.[^.]+$/,'').slice(0,80);tell((value.length>80000?'นำเข้าเฉพาะ 80,000 ตัวอักษรแรกแล้ว':'อ่านไฟล์แล้ว')+' กรุณาตรวจข้อความก่อนสร้างการ์ด')}
 catch(e){tell(e.message?.match(/[ก-๙]/)?e.message:'อ่านไฟล์ไม่ได้ กรุณาใช้ไฟล์ที่ไม่ติดรหัสผ่าน หรือวางข้อความแทน')}finally{busy=false}
}
function fillSample(){$('title').value='ปัจจัยการผลิต';$('raw').value=seed[0].cards.map(v=>[v.t,v.d,v.c].join(' | ')).join('\n');$('status').textContent=''}
function capture(){title=$('title').value.trim();raw=$('raw').value.trim()}
function manual(){capture();draft={name:title,cards:[{},{}]};review()}
function generate(){
 if(busy)return;capture();let cards=parseLesson(raw)
 if(!cards.length){$('status').textContent='ยังแยกการ์ดไม่ได้ ลองใส่คำ ตามด้วย “คือ” และความหมาย หรือกดเขียนการ์ดเอง';return}
 draft={name:title||'ทบทวนเรื่อง'+cards[0].t,cards};review()
}
function edit(i){let l=lessons[i];draft={id:i<custom.length?l.id:null,copy:i>=custom.length,name:l.name,cards:structuredClone(l.cards)};review()}
function review(){
 popup('ตรวจการ์ด <span class="tag">'+draft.cards.length+' ใบ</span>',`<label class="field">ชื่อบทเรียน<input id="name" maxlength="80" value="${esc(draft.name)}"></label><p class="small">ตรวจคำตอบและลำดับก่อนบันทึก ใช้ 2–40 ใบต่อชุด${draft.copy?' ระบบจะบันทึกเป็นสำเนาของคุณ':''}</p>
 <div id="edits" class="stack">${draft.cards.map((v,i)=>`<div class="cardedit"><div class="row spread"><b>ใบที่ ${i+1}</b><div class="row">${i?elBtn('เลื่อนขึ้น','moveCard('+i+')','mini'):''}${round('trash','deleteCard('+i+')','ลบการ์ด')}</div></div>
 <input aria-label="คำศัพท์" placeholder="คำศัพท์" maxlength="120" value="${esc(v.t)}"><textarea aria-label="ความหมาย" placeholder="ความหมายหรือข้อความเว้นช่องว่าง" maxlength="600" rows="2">${esc(v.d)}</textarea><input aria-label="หมวดหมู่" maxlength="60" placeholder="หมวดหมู่ (ถ้ามี)" value="${esc(v.c)}"><input aria-label="สถานการณ์" maxlength="400" placeholder="เบาะแสเพิ่มเติมสำหรับเกมนักสืบ (ถ้ามี)" value="${esc(v.q)}">${v.src?'<details class="small sub"><summary>ดูข้อความต้นฉบับ</summary>'+esc(v.src)+'</details>':''}</div>`).join('')}</div>
 ${elBtn('เพิ่มการ์ด','addCard()','','plus')}<div class="sticky stack"><div id="status" role="status" class="status"></div><div class="row">${!draft.id&&!draft.copy?elBtn('แก้เนื้อหา','creator(true)','mini'):''}${elBtn('บันทึกและเลือกเกม','commit()','primary flex','check')}</div></div>`)
}
function collect(){draft.name=$('name').value.trim();draft.cards=[...document.querySelectorAll('.cardedit')].map((row,i)=>{const [t,d,c,q]=[...row.querySelectorAll('input,textarea')].map(e=>e.value.trim());return {t,d,c,q,src:draft.cards[i]?.src}})}
function changeCards(fn){const old=modal.scrollTop;collect();fn();review();modal.scrollTop=old}
function moveCard(i){changeCards(()=>{const v=draft.cards;[v[i-1],v[i]]=[v[i],v[i-1]]})}
function deleteCard(i){changeCards(()=>draft.cards.splice(i,1))}
function addCard(){if(draft.cards.length>=40){$('status').textContent='ครบ 40 ใบแล้ว';return}changeCards(()=>draft.cards.push({}));modal.scrollTop=modal.scrollHeight;document.querySelector('.cardedit:last-child input').focus()}
function commit(){
 collect();const {cards,name}=draft,err=t=>$('status').textContent=t
 if(!name)return err('กรุณาตั้งชื่อบทเรียน')
 if(cards.length<2)return err('เพิ่มการ์ดให้ครบอย่างน้อย 2 ใบ')
 let seen=new Set(),defs=new Set()
 for(const [i,v] of cards.entries()){
 if(!v.t||!v.d)return err('กรอกคำศัพท์และความหมายใบที่ '+(i+1))
 if(seen.has(v.t)||defs.has(v.d))return err('ใบที่ '+(i+1)+' มีคำหรือความหมายซ้ำ กรุณาแก้ให้แตกต่าง')
 seen.add(v.t);defs.add(v.d)
 }
 const old=custom.find(x=>x.id===draft.id)
 const l={name,cards,id:draft.id||(crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')),at:old?.at||Date.now(),...(old?.keep?{keep:true}:{})}
 const next=[l,...custom.filter(x=>x.id!==l.id)]
 if(!save('lessons',next))return err('พื้นที่จัดเก็บในเบราว์เซอร์ไม่พอ กรุณาสำรองและลบชุดที่ไม่ใช้')
 custom=next;lessons=[...custom,...seed];choose(0);flash('บันทึก '+cards.length+' ใบแล้ว เลือกเกมได้เลย'+(typeof online!=='undefined'&&online.on&&!l.keep&&!online.signedIn()?' (ลบเองใน 3 วัน)':''));document.querySelector('.ghead').scrollIntoView({block:'start'})
}
function stats(){
 const items=student?records.filter(r=>r.id===student.id):records
 const sum=k=>items.reduce((a,v)=>a+v[k],0)
 app.innerHTML=`<section class="wrap section stack" style="max-width:850px"><h2>สถิติของฉัน</h2><div class="row">${[[items.length,'รอบที่เล่น','#ffa9c4'],[sum('score'),'ตอบถูก','#94e8c2'],[sum('count')?Math.round(100*sum('score')/sum('count'))+'%':'–','ความแม่นยำ','#ffdf73']].map(([a,b,c])=>`<div class="panel stat" style="background:${c}"><strong>${a}</strong>${b}</div>`).join('')}</div>
 <div class="panel stack"><h3>ประวัติในเครื่องนี้</h3>${items.length?items.map(r=>`<div class="history row spread"><div class="flex"><b>${esc(r.name)}</b><p>${games[r.i][0]} · ${new Date(r.at).toLocaleDateString('th-TH')}</p>${r.missed?.length?'<p class="small loss">ทบทวนอีกครั้ง · '+r.missed.map(esc).join(' · ')+'</p>':''}</div><b class="tag">${r.score} / ${r.count}</b></div>`).join(''):'<p>ยังไม่มีเกมที่เล่นจบ ลองเลือกเกมแรกกันเลย</p>'}</div>${elBtn('เลือกเกม','show()','primary','game')}</section>`
}

