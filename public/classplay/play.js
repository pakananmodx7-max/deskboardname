function leaveHome(){if(screen==='raid')return raidExit();if(!game||game.finished||game.waiting)return show();popup('ออกจากเกมหรือไม่','<p>รอบนี้ยังเล่นไม่จบ คะแนนจะไม่ถูกบันทึก</p><div class="row">'+elBtn('เล่นต่อ','modal.close()','primary flex')+elBtn('ออกจากเกม','show()','flex')+'</div>')}
function play(i,subset=null,practice=null){
 clearInterval(timer);modal.close();screen='game';header();window.scrollTo(0,0)
 document.body.className=i===2?'playbg dueling':'playbg';document.body.style.setProperty('--playbg','color-mix(in srgb,'+games[i][2]+' 42%, #fffdf5)')
 let list=subset||lesson.cards,deck=i===4?list.slice():shuffle(list)
 if(i===6)deck=deck.slice(0,5)
 game={i,deck,pos:0,score:0,miss:[],done:0,lives:practice?.lives||3,practice,maxHp:practice?.hp||Math.min(deck.length,6),hp:practice?.hp||Math.min(deck.length,6),finished:false,waiting:[3,4].includes(i),used:new Set(),keys:[],flipped:false,pairs:[],round:0}
 const thumb=i===2?'':'<div class="thumb" style="background:'+games[i][2]+'">'+picture(i)+'</div>'
 app.innerHTML=`<div class="game stack"><div class="row gamehead">${thumb}<div class="flex"><h2>${practice?'ท้าดวลครูเนม':games[i][0]}</h2><p>${esc(lesson.name)}</p></div>${round('close','leaveHome()','ออกจากเกม')}</div><div id="board" class="stack"></div></div>`
 if(i===1)return setupPairs()
 if(i===4)return orderPreview()
 if(i===3){$('board').innerHTML='<div class="panel stack"><div class="mascot">'+picture(i)+'</div><h2>พร้อมแข่งกับเวลาหรือยัง?</h2><p>เลือกคำให้ตรงกับโจทย์ภายใน 60 วินาที ตอบถูกต่อเนื่องเพื่อทำสถิติคอมโบ</p>'+elBtn('เริ่มจับเวลา','startClock()','primary','play')+'</div>';return}
 if(i===0)return flipCard()
 quiz()
}
function progress(label=''){
 const a=game,all=a.deck.length
 return `<div class="row spread"><b>${label||'ข้อที่ '+(a.pos+1)+' / '+all}</b><span class="tag">${a.i===0?'จำได้':'ตอบถูก'} ${a.score}</span></div><div class="bar"><div style="width:${100*(a.i===3?(a.seconds??60)/60:a.done/all)}%"></div></div>`
}
function result(ok,card){
 const a=game;beep(ok);a.done++
 if(ok)a.score++
 else if(!a.miss.includes(card))a.miss.push(card)
}
function flipCard(){
 const a=game,v=a.deck[a.pos]
 $('board').innerHTML=progress('ใบที่ '+(a.pos+1)+' / '+a.deck.length)+`<button class="deck panel bounce" onclick="game.flipped=!game.flipped;flipCard()" style="background:${a.flipped?'#fff1b9':'white'}"><span class="tag">${a.flipped?'ด้านหลัง':'ด้านหน้า'}</span><span class="${a.flipped?'back':'front'}">${esc(a.flipped?v.d:v.t)}</span><span class="row sub small">${icon('flip',18)} แตะเพื่อพลิกการ์ด</span></button>${a.flipped?'<div class="row">'+elBtn('ยังจำไม่ได้','rate(false)','danger flex','flip')+elBtn('จำได้แล้ว','rate(true)','good flex','check')+'</div>':elBtn('ดูคำตอบ','game.flipped=true;flipCard()','primary')}`
}
function rate(ok){let a=game;result(ok,a.deck[a.pos++]);a.flipped=false;if(a.pos===a.deck.length)return finish();flipCard()}
function setupPairs(){
 const a=game
 a.set=a.deck.slice(a.pos,a.pos+(a.deck.length-a.pos===5?3:4));a.right=shuffle(a.set);a.left=-1;a.rightPick=-1;a.failed=new Set();a.note='';a.lock=false
 pairs()
}
function pairs(){
 const a=game
 const cell=(v,i,side)=>`<button class="choice ${a.used.has(v)?'gone':(side?a.rightPick:a.left)===i?'chosen':''}" ${a.used.has(v)||a.lock?'disabled':''} onclick="selectPair(${side},${i})">${esc(side?v.d:v.t)}${a.used.has(v)?' ✓':''}</button>`
 $('board').innerHTML=progress('จับคู่แล้ว '+a.done+' / '+a.deck.length)+'<p>แตะคำและความหมายที่คู่กัน นับคะแนนจากการจับคู่ครั้งแรก</p><div class="pairs">'+a.set.map((v,i)=>cell(v,i,0)+cell(a.right[i],i,1)).join('')+'</div><b role="status">'+a.note+'</b>'
}
function selectPair(side,i){
 let a=game;if(a.lock)return
 if(side)a.rightPick=i;else a.left=i
 a.note=''
 if(a.left<0||a.rightPick<0)return pairs()
 let v=a.set[a.left],ok=v===a.right[a.rightPick]
 if(ok){a.used.add(v);a.done++;if(!a.failed.has(v))a.score++;a.note='ถูกคู่แล้ว!'}
 else{a.failed.add(v);if(!a.miss.includes(v))a.miss.push(v);a.note='ยังไม่ใช่คู่นี้ ลองใหม่อีกครั้ง'}
 a.lock=true;beep(ok);pairs()
 setTimeout(()=>{if(game!==a)return;a.lock=false;a.left=a.rightPick=-1;if(a.set.every(v=>a.used.has(v))){a.pos+=a.set.length;return a.pos===a.deck.length?finish():setupPairs()}pairs()},ok?350:680)
}
function orderPreview(){
 const a=game;a.group=a.deck.slice(a.pos,a.pos+(a.deck.length-a.pos===7?5:6));a.order=shuffle(a.group);a.waiting=true
 $('board').innerHTML=progress('จำลำดับตามบทเรียน')+'<div class="panel stack"><p>อ่านลำดับจากบนลงล่าง แล้วลองเรียงให้เหมือนเดิม</p>'+a.group.map((v,i)=>'<h3>'+(i+1)+'. '+esc(v.t)+'</h3>').join('')+elBtn('พร้อมเรียงแล้ว','game.waiting=false;orderBoard()','primary')+'</div>'
}
function orderBoard(){
 const a=game
 $('board').innerHTML=progress('แตะคำลำดับที่ '+(a.pos+1))+'<div class="panel stack">'+a.group.filter(v=>a.used.has(v)).map(v=>'<b>✓ '+esc(v.t)+'</b>').join('')+'<div class="answers">'+a.order.map((v,i)=>a.used.has(v)?'':'<button class="choice" onclick="orderPick('+i+')">'+esc(v.t)+'</button>').join('')+'</div><p class="sub">เรียงตามที่เพิ่งอ่าน ถ้าตอบผิดระบบจะแสดงคำที่ถูกให้</p></div>'
}
function orderPick(i){
 const a=game,v=a.deck[a.pos++],ok=a.order[i]===v;a.used.add(v);result(ok,v)
 if(!ok)flash('คำที่ถูกคือ '+v.t)
 if(a.pos===a.deck.length)return finish()
 if(a.group.every(x=>a.used.has(x)))return orderPreview()
 orderBoard()
}
function startClock(){
 const a=game;a.waiting=false;a.until=Date.now()+60000;a.seconds=60;a.combo=0;a.best=0
 timer=setInterval(()=>{if(game!==a||a.finished)return;a.seconds=Math.max(0,Math.ceil((a.until-Date.now())/1000));if(!a.seconds)return finish('หมดเวลาแล้ว!');if($('clock'))$('clock').textContent=a.seconds+' วินาที'},200)
 quiz()
}
function quiz(){
 const a=game,{i,deck,pos}=a,v=deck[pos]
 let title=v.d,helper='คำใดตรงกับข้อความนี้',extra='',correct=v.t,others=lesson.cards.filter(x=>x!==v).map(x=>x.t)
 a.lock=false
 if(i===3)extra='<b>คอมโบ × '+a.combo+'</b>'
 if(i===5){
 const groupNames=[...new Set(lesson.cards.map(u=>u.c).filter(Boolean))]
 if(groupNames.length>=2&&v.c){title=v.t;helper='จัดคำนี้ลงหมวดหมู่ใด';correct=v.c;others=groupNames.filter(n=>n!==v.c)}
 else{helper='จัดข้อความนี้ลงกล่องคำที่ตรงกัน';others=shuffle(others).slice(0,1)}
 extra='<div class="mascot">'+picture(5)+'</div>'
 }
 if(i===6){
 helper='ไขกุญแจจากเบาะแส แล้วจดจำตัวเลขที่ได้รับ'
 extra='<div class="row center wraprow"><div class="thumb">'+picture(6)+'</div>'+deck.map((_,j)=>'<span class="tag">'+(a.keys[j]??'?')+'</span>').join('')+'</div>'
 }
 if(i===7){
 const claim=Math.random()>.5?v.t:shuffle(others)[0]
 helper='คำที่เสนอเข้าคู่กับเบาะแสนี้จริงไหม'
 title=(v.q||v.d)+'<br>'
 title=esc(title.slice(0,-4))+'<br><br>“'+esc(claim)+'”'
 correct=claim===v.t?'จริง':'เท็จ';others=[correct==='จริง'?'เท็จ':'จริง'];extra='<div class="mascot">'+picture(7)+'</div>'
 }
 a.choices=i===7?['จริง','เท็จ']:shuffle([correct,...shuffle(others).slice(0,3)]);a.correct=correct
 if(i===2)return duelQuestion(a)
 $('board').innerHTML=progress(i===3?'<span id="clock">'+a.seconds+' วินาที</span>':'')+extra+`<div class="panel stack"><p class="sub">${helper}</p><h3>${i===7?title:esc(title)}</h3></div><div class="answers">${a.choices.map((t,j)=>`<button class="choice" onclick="answer(${j})">${esc(t)}</button>`).join('')}</div><div id="feedback" class="stack" role="status"></div>`
}
function answer(j){
 const a=game;if(a.lock||a.finished)return
 if(a.i===3&&Date.now()>=a.until)return finish('หมดเวลาแล้ว!')
 const v=a.deck[a.pos],ok=a.choices[j]===a.correct
 a.lock=true;result(ok,v)
 document.querySelectorAll('.choice').forEach((b,k)=>{b.disabled=true;if(a.choices[k]===a.correct)b.classList.add('right');else if(j===k)b.classList.add('wrong')})
 let msg=ok?'ถูกต้อง!':'เฉลย · '+esc(a.correct)
 if(a.i===2){if(ok)a.hp--;else a.lives--;return duelStrike(a,ok)}
 if(a.i===6){let key=Math.floor(Math.random()*10);a.keys.push(key);msg+=' · '+(ok?'ได้กุญแจเลข ':'กุญแจช่วยเหลือเลข ')+key}
 if(a.i===7)msg+=' · '+esc(v.t)+' — '+esc(v.d)
 if(a.i===3){a.combo=ok?a.combo+1:0;a.best=Math.max(a.best,a.combo);setTimeout(()=>{if(game===a&&!a.finished)nextQuestion()},ok?380:900)}
 $('feedback').innerHTML='<div class="hint '+(ok?'correct':'incorrect')+'">'+msg+'</div>'+(a.i===3?'':elBtn(a.i===6&&a.pos===a.deck.length-1?'เปิดประตู':a.pos===a.deck.length-1||!a.lives||!a.hp?'ดูผลเกม':'ข้อต่อไป','nextQuestion()','primary'))
 if(a.i!==3)$('feedback').scrollIntoView({block:'nearest'})
}
function nextQuestion(){
 const a=game;a.pos++
 if(a.i===2){if(!a.hp)return finish('ปราบบอสสำเร็จ!');if(!a.lives)return finish('พลังหมดแล้ว')}
 if(a.pos===a.deck.length){
 if(a.i===6)return unlock()
 if(a.i===2||a.i===3){a.deck=shuffle(a.deck);a.pos=0}
 else return finish()
 }
 window.scrollTo(0,0);quiz()
}
function unlock(){
 const a=game
 $('board').innerHTML='<div class="panel stack"><div class="mascot">'+picture(6)+'</div><h2>ใส่รหัสเปิดประตู</h2><p>เรียงเลขกุญแจตามลำดับที่ได้รับ</p><input aria-label="รหัสกุญแจ" id="code" inputmode="numeric" maxlength="'+a.keys.length+'" placeholder="รหัส '+a.keys.length+' หลัก"><p id="clue"></p>'+elBtn('ลองเปิดประตู','tryCode()','primary')+elBtn('ดูเลขกุญแจอีกครั้ง','revealKeys()')+'</div>'
}
function tryCode(){if($('code').value===game.keys.join('')){beep();finish('เปิดประตูสำเร็จ!')}else{beep(false);$('clue').textContent='รหัสยังไม่ถูก ลองดูเลขกุญแจอีกครั้ง'}}
function revealKeys(){$('clue').textContent=game.keys.join('  ·  ')}
function finish(title){
 const a=game;if(a.finished)return;a.finished=true;clearInterval(timer);window.scrollTo(0,0)
 const r={name:lesson.name,id:lesson.id,i:a.i,score:a.score,count:a.done,missed:a.miss.map(v=>v.t),at:Date.now()}
 records=[r,...records].slice(0,100);const saved=save('scores',records)
 $('board').innerHTML=`${a.i===2?arena(a):''}<div class="panel stack bounce">${a.i===2?'':'<div class="mascot">'+picture(a.i)+'</div>'}<h2>${title||(a.score===a.done?'ยอดเยี่ยม!':'จบรอบแล้ว')}</h2><h2>${a.score} / ${a.done}</h2><p>${a.i===0?'จำนวนการ์ดที่จำได้':a.i===1?'จำนวนคู่ที่จับถูกครั้งแรก':a.i===3?'คอมโบสูงสุด × '+a.best:'จำนวนข้อที่ตอบถูก'}${saved?'':' · เบราว์เซอร์นี้ไม่บันทึกสถิติ'}</p>
 ${a.miss.length?'<h3>ลองทบทวนอีกครั้ง</h3>'+a.miss.map(v=>'<p><b>'+esc(v.t)+'</b> · '+esc(v.d)+'</p>').join('')+elBtn('ฝึกเฉพาะข้อที่พลาด','play(0,game.miss)','good','cards'):''}
 <div class="row wraprow">${elBtn('เล่นอีกครั้ง','play(game.i,null,game.practice)','primary flex','flip')}${elBtn('เปลี่ยนเกม','show()','flex','game')}</div></div>`
}

