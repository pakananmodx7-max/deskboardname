// PREVIEW ONLY: a pretend server in this browser, so the Buzzer screens can be tried without the database.
// Loaded only by buzzer-demo.html. Remove both files before merging.
;(()=>{
 const q=new URLSearchParams(location.search),asStudent=q.get('as')==='student'
 const names=['ต้นข้าว','ปาล์ม','มิวมิว','ภูผา','น้ำหวาน','กัปตัน','ใบเตย','ฟ้าใส','ข้าวหอม','ธันวา','ซันนี่','โบ๊ท','แพรวา','ไอติม','บีม','เฟิร์น','ก้อง','พลอย']
 let push=()=>{},room=null,timers=[]
 const later=(fn,ms)=>timers.push(setTimeout(fn,ms))
 const now=()=>Date.now()
 function fresh(title){
  room={room:'00000000-0000-4000-8000-000000000001',code:'BZ7K4Q',title:title||'ถามท้ายบท อาณาจักรสุโขทัย',rev:1,phase:'wait',expires:now()+7200000,
   members:[],buzz:{round:0,state:'idle',go:null,ver:1,cap:10,hits:[],mine:null,firsts:[],now:now()}}
 }
 function view(host){
  const b=room.buzz,me=room.members.find(m=>m.me),mine=!host&&me&&b.hits.find(h=>h.seq===me.seq)
  return {...room,host,count:room.members.length,members:room.members.map(m=>({...m,self:!host&&m.me})),remaining:0,
   buzz:{...b,now:now(),hits:[...b.hits],firsts:[...b.firsts],mine:mine?{place:mine.place,ms:mine.ms}:null,late:!host&&b.late===b.round?b.round:null}}
 }
 const isHost=()=>!asStudent
 function emit(){push(view(isHost()))}
 function join(name,look,me=false){const seq=room.members.length+1;room.members.push({seq,name,look,me,answered:false,points:0});room.rev++}
 function hit(seq){
  const b=room.buzz
  if(b.state!=='open'||now()<b.go||b.hits.some(h=>h.seq===seq)||b.hits.length>=b.cap)return null
  const h={seq,place:b.hits.length+1,ms:now()-b.go}
  b.hits.push(h)
  if(h.place===1){const f=b.firsts.find(x=>x[0]===seq);f?f[1]++:b.firsts.push([seq,1]);b.firsts.sort((x,y)=>y[1]-x[1]||x[0]-y[0])}
  return h
 }
 function open(){
  const b=room.buzz;timers.forEach(clearTimeout);timers=[]
  Object.assign(b,{round:b.round+1,state:'open',go:now()+3000,ver:b.ver+1,hits:[],mine:null})
  // Classmates press between 0.25 s and 2.5 s after the button opens
  room.members.filter(m=>!m.me).forEach(m=>{if(Math.random()<.8)later(()=>{if(hit(m.seq))emit()},3000+250+Math.random()*2250)})
 }
 function lock(){const b=room.buzz;if(b.state==='open'){b.state='lock';b.ver++}}
 Object.assign(online,{
  on:true,
  teacher:async()=>({email:'ครูเนม (ตัวอย่าง)'}),
  isTeacher:async()=>true,signedIn:()=>true,
  wait:()=>600000,
  drop(){},
  onPush:fn=>{push=fn},
  async request({op,round,title,nick,look}){
   await new Promise(r=>setTimeout(r,120))
   if(op==='mine')return {rooms:[]}
   if(op==='buzz_create'){fresh(title);names.slice(0,14).forEach((n,i)=>later(()=>{join(n,i%4);emit()},400+i*350));return view(true)}
   if(op==='join'){
    if(!room){fresh();names.slice(0,11).forEach((n,i)=>join(n,i%4))}
    join(nick||'ฉัน',look??0,true)
    // The teacher opens a round, waits, then starts the next one
    const cycle=()=>{open();emit();later(()=>{lock();emit()},9000);later(cycle,13000)}
    later(cycle,2500)
    return view(false)
   }
   if(op==='state')return view(isHost())
   if(op==='buzz_open'){open();return view(true)}
   if(op==='buzz_lock'){lock();return view(true)}
   if(op==='buzz'){
    const b=room.buzz,me=room.members.find(m=>m.me)
    if(b.state!=='open'||round!==b.round)return view(false)
    if(now()<b.go)return view(false)
    if(!hit(me.seq)&&!b.hits.some(h=>h.seq===me.seq))b.late=b.round
    return view(false)
   }
   if(op==='remove'){room.members=room.members.filter(m=>m.name!==nick);room.rev++;return view(true)}
   if(op==='close'||op==='leave'){timers.forEach(clearTimeout);room=null;return {closed:true}}
   return view(isHost())
  }
 })
})()
