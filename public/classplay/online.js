// Supabase transport. The server decides every rule; this file only signs in, asks, listens and merges.
// Teachers share the KruName Class sign-in of this site. Students get a separate anonymous sign-in,
// so joining a game never replaces a ClassN session on the same device.
const online=(()=>{
 const cfg=window.CLASSPLAY||{},on=!!(cfg.url&&cfg.key)&&location.protocol!=='file:'
 let lib,clients={},channel=null,topic='',live=false,view=null,vote=null,push=()=>{},catchUp,leaving=false
 const oops=(message,status)=>Object.assign(Error(message),{status})
 const NET='เชื่อมต่อห้องไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง'
 async function client(host){
  if(!window.supabase)await (lib??=loadScript('lib/supabase.js').catch(()=>{lib=null;throw oops(NET)}))
  return clients[host?'host':'guest']??=supabase.createClient(cfg.url,cfg.key,{auth:{detectSessionInUrl:false,...(host?{}:{storageKey:'classplay-guest'})}})
 }
 async function teacher(){
  const {data}=await (await client(true)).auth.getSession(),user=data.session?.user
  return user&&!user.is_anonymous?user:null
 }
 const signInError=error=>oops(error.status===429?'ลองหลายครั้งเกินไป รอสักครู่แล้วลองใหม่':error.code==='invalid_credentials'||error.status===400?'อีเมลหรือรหัสผ่านไม่ถูกต้อง':NET)
 async function signIn(email,password){
  const {error}=await (await client(true)).auth.signInWithPassword({email,password})
  if(error)throw signInError(error)
 }
 // Cheap look for a saved ClassN session, so visitors without one never load the library or call the server
 const signedIn=()=>{try{return Object.keys(localStorage).some(k=>/^sb-.+-auth-token$/.test(k))}catch{return false}}
 // The server decides: a signed-in student account gets 403 here
 const teacherOnly=async ask=>{const {error,status}=await ask;if(!error)return true;if(status===403)return false;throw oops(NET)}
 async function isTeacher(){return !!await teacher()&&teacherOnly((await client(true)).rpc('classplay_raid',{p:{op:'mine'}}))}
 // One-time check on a student's device. Kept in memory only, so any session already here is untouched.
 async function approve(email,password){
  await client(false)
  const c=supabase.createClient(cfg.url,cfg.key,{auth:{storageKey:'classplay-approve',persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
  const {error}=await c.auth.signInWithPassword({email,password})
  if(error)throw signInError(error)
  try{if(!await teacherOnly(c.rpc('classplay_raid',{p:{op:'mine'}})))throw oops('ใช้ได้เฉพาะบัญชีครู')}finally{await c.auth.signOut({scope:'local'}).catch(()=>{})}
 }
 async function signOut(){await (await client(true)).auth.signOut({scope:'local'})}
 async function guest(){
  const c=await client(false),{data}=await c.auth.getSession()
  if(data.session)return
  // intended_role keeps ClassN from treating a visitor as a new teacher account
  const {error}=await c.auth.signInAnonymously({options:{data:{intended_role:'student',app:'classplay'}}})
  if(!error)return
  if(error.status===429)throw oops('มีคนเข้าพร้อมกันมากเกินไป รอสักครู่แล้วกดอีกครั้ง หรือแจ้งครู')
  if(error.code==='anonymous_provider_disabled')throw oops('ระบบยังไม่เปิดให้เข้าแบบไม่ต้องสมัคร แจ้งครูให้เปิด Anonymous sign-ins')
  throw oops(error.status?'เข้าใช้งานไม่ได้ กรุณาแจ้งครู':NET)
 }
 async function call(host,p,fn='classplay_raid'){
  const c=await client(host)
  if(!host)await guest()
  let out
  try{out=await c.rpc(fn,{p}).abortSignal(AbortSignal.timeout(10000))}catch{throw oops(NET)}
  if(out.error)throw /[ก-๙]/.test(out.error.message)?oops(out.error.message,out.status):oops(out.status===404||out.error.code==='PGRST202'?'ระบบห้องออนไลน์ยังไม่ได้ติดตั้งฐานข้อมูล':[401,403].includes(out.status)?'หมดเวลาเข้าสู่ระบบ กรุณาเข้าอีกครั้ง':NET)
  if(out.data?.error)throw oops(out.data.error,out.data.status)
  return out.data
 }
 function drop(){
  clearTimeout(catchUp)
  if(channel){const c=channel;channel=null;(clients.host?.getChannels().includes(c)?clients.host:clients.guest)?.removeChannel(c)}
  topic='';live=false;view=null;vote=null
 }
 // Buzzer rooms: a newer round wins, and within one round the presses add up
 function buzzMerge(a,b){
  if(!a||b.ver>a.ver||b.round>a.round)return b
  if(b.ver<a.ver)return {...a,skew:b.skew??a.skew}
  const hits=[...a.hits];for(const h of b.hits)if(!hits.some(x=>x.seq===h.seq))hits.push(h)
  hits.sort((x,y)=>x.place-y.place)
  return {...a,...b,hits,mine:b.mine??a.mine,late:b.late??a.late}
 }
 // Merge an answer receipt or an older snapshot without going back in time
 function settle(r){
  if(r.slim==='buzz'){
   const b=view?.buzz
   if(!b||view.code!==r.code)return view
   if(r.round>b.round)return null
   if(r.round<b.round)return view
   let next={...b,...(r.now?{skew:r.now-Date.now()}:{})}
   if(r.mine)next.mine=r.mine
   if(r.late)next.late=r.round
   return view={...view,buzz:typeof buzzReply==='function'?buzzReply(next,r):next}
  }
  if(r.buzz){
   r.buzz.skew=r.buzz.now-Date.now()
   if(view?.room===r.room&&view.buzz)r.buzz=buzzMerge(view.buzz,r.buzz)
  }
  if(r.slim){
   if(!view||view.turn!==r.turn||view.code!==r.code)return view
   vote={turn:r.turn,pick:r.pick}
   return view={...view,pick:r.pick,...(view.phase==='play'?{answered:Math.max(view.answered,r.answered)}:{})}
  }
  if(view&&view.room===r.room&&r.rev<view.rev)return view={...view,pick:r.turn===view.turn?r.pick??view.pick:view.pick}
  if(view?.room===r.room&&view.rev===r.rev&&r.phase==='play')r.answered=Math.max(r.answered,view.answered)
  if(r.pick!=null)vote={turn:r.turn,pick:r.pick}
  return view=r
 }
 function resync(max=0){clearTimeout(catchUp);catchUp=setTimeout(()=>push(null),max*Math.random())}
 function heard({event,payload:p}){
  if(!view||leaving)return
  if(event==='closed')return push(oops('ครูปิดห้องนี้แล้ว',404))
  if(event==='buzz'){
   const b=view.buzz
   if(!b||p.ver<b.ver)return
   if(p.k==='open'&&p.ver>b.ver)return push(view={...view,buzz:{...b,round:p.round,state:'open',go:p.go,ver:p.ver,hits:[],mine:null,late:null,skew:b.skew??p.now-Date.now()}})
   if(p.k==='lock'&&p.ver>b.ver)return push(view={...view,buzz:{...b,state:'lock',ver:p.ver}})
   if(p.k!=='hit')return
   if(p.ver!==b.ver||p.round!==b.round)return resync(400)
   if(b.hits.some(h=>h.seq===p.seq))return
   const hits=[...b.hits,{seq:p.seq,place:p.place,ms:p.ms}].sort((x,y)=>x.place-y.place)
   const self=view.members.find(m=>m.seq===p.seq)?.self
   let firsts=b.firsts
   if(p.place===1){const has=firsts.some(f=>f[0]===p.seq);firsts=(has?firsts.map(f=>f[0]===p.seq?[f[0],f[1]+1]:f):[...firsts,[p.seq,1]]).sort((x,y)=>y[1]-x[1]||x[0]-y[0])}
   return push(view={...view,buzz:{...b,hits,firsts,...(self?{mine:{place:p.place,ms:p.ms}}:{})}})
  }
  if(event==='tick'){if(view.phase==='play'&&view.turn===p.turn&&p.answered>view.answered)push(view={...view,answered:p.answered});return}
  if(p.rev<=view.rev)return
  if(event==='gone'&&view.members.find(m=>m.seq===p.seq)?.self)return push(oops('ครูนำคุณออกจากห้องแล้ว ขอเข้าใหม่ได้ก่อนเริ่มเกม',403))
  if(event==='end')return resync(view.host?0:1500)
  if(p.rev!==view.rev+1)return resync(400)
  let members=view.members
  if(event==='join')members=[...members,{seq:p.seq,name:p.name,look:p.look,self:false,answered:false,points:0}]
  if(event==='gone')members=members.filter(m=>m.seq!==p.seq)
  if(event==='join'||event==='gone')return push(view={...view,rev:p.rev,members,count:members.length})
  if(p.count!==members.length)return resync(400)
  const {key,last,outcome,...rest}=view,{points,...news}=p
  if(event==='play')view={...rest,...news,answered:0,pick:null,members:members.map(m=>({...m,answered:false}))}
  if(event==='reveal'){
   const pick=vote?.turn===p.turn?vote.pick:null
   view={...rest,...news,pick,members:members.map((m,i)=>({...m,points:points[i],answered:m.self&&pick!==null}))}
  }
  push(view)
 }
 async function listen(host){
  const name='classplay:'+view.room
  if(topic===name)return
  if(channel)drop()
  topic=name
  const c=await client(host)
  await c.realtime.setAuth()
  if(topic!==name)return
  channel=c.channel(name,{config:{private:true}}).on('broadcast',{event:'*'},heard).subscribe(status=>{
   if(topic!==name)return
   live=status==='SUBSCRIBED'
   // Closes the gap between the first snapshot and the subscription, and again after every reconnect
   push(null)
  })
 }
 async function request({op,host,token,code,...data}){
  if(op==='create'||op==='mine'||op==='buzz_create')host=true
  if(op==='answer')vote=null
  // Our own close or leave comes back on the channel too; the reply below already handles it
  leaving=op==='close'||op==='leave'
  let r
  try{r=await call(!!host,{op,code,...(op==='create'||op==='buzz_create'?{token}:{}),...data})}finally{leaving=false}
  if(r.closed){drop();return r}
  if(op==='mine')return r
  const next=settle(r)
  if(!next)return call(!!host,{op:'state',code}).then(settle)
  listen(!!host).catch(()=>{})
  return next
 }
 // With a live channel only the deadline needs a call: the teacher's screen first, students as backup.
 function wait(r){
  if(!live)return 3500+Math.random()*1500
  if(['play','reveal'].includes(r.phase))return r.remaining+(r.host?150:1500+Math.random()*2500)
  return 60000+Math.random()*20000
 }
 return {on,home:cfg.home||'',results:p=>call(true,p,'classplay_results'),teacher,signIn,signOut,signedIn,isTeacher,approve,request,wait,drop,onPush:fn=>push=fn}
})()
