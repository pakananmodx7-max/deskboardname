// PREVIEW ONLY. Fake server for pictures and tests: no real student number, room or account. Never merge.
window.CLASSPLAY={url:'https://demo.invalid',key:'demo',home:'/'}
window.calls=[]
const realFetch=window.fetch.bind(window)
window.fetch=async(u,o)=>{
 if(!String(u).startsWith('https://demo.invalid'))return realFetch(u,o)
 const b=JSON.parse(o.body),n=b.p_student_number;calls.push(['fetch',n]);await new Promise(r=>setTimeout(r,150))
 if(n==='00000')throw TypeError('Failed to fetch')
 return new Response(JSON.stringify(['01234','01122'].includes(n)?{ok:true,items:[]}:{ok:false,error:n==='77777'?'rate_limited':'not_found'}))
}
window.supabase={createClient:(_,__,o)=>{
 const host=!o?.auth?.storageKey;let user=null
 const ch={on(){return ch},subscribe(f){setTimeout(()=>f('SUBSCRIBED'),50);return ch}}
 const room=(code,h,buzz,nick)=>({room:'r'+code,code,rev:1,phase:'wait',title:'ตัวอย่าง',rounds:15,seconds:25,turn:0,remaining:0,expires:Date.now()+72e5,host:h,members:h?[]:[{seq:1,name:nick||'ตัวอย่าง',look:0,self:true,answered:false,points:0}],count:h?0:1,answered:0,pick:null,...(buzz?{buzz:{round:0,state:'idle',ver:1,cap:10,go:null,now:Date.now(),hits:[],mine:null,firsts:[]}}:{})})
 return {auth:{getSession:async()=>({data:{session:user||!host?{user:user||{is_anonymous:true}}:null}}),signInWithPassword:async()=>{user={email:'teacher@example.com'};return {}},signOut:async()=>{user=null;return {}},signInAnonymously:async()=>({})},
  realtime:{setAuth:async()=>{}},channel:()=>ch,removeChannel(){},getChannels:()=>[],
  rpc:(fn,{p})=>{calls.push([fn,p.op,p.sid]);let data
   if(fn==='classplay_results')data={results:[]}
   else if(p.op==='mine')data={rooms:[]}
   else if(p.op==='join')data=['01234','01122'].includes(p.sid)?room(p.code,false,p.code[0]==='B',p.nick):{error:'ไม่พบเลขประจำตัวนี้ในระบบ ตรวจดูอีกครั้ง (อย่าลืมเลข 0 ข้างหน้า)',status:422}
   else if(p.op==='create')data=room('ABC234',true)
   else if(p.op==='buzz_create')data=room('BZZ234',true,true)
   else if(p.op==='state')data=room(p.code,!!host,p.code[0]==='B')
   else if(p.op==='close'||p.op==='leave')data={closed:true}
   const r=Promise.resolve({data,error:null,status:200});r.abortSignal=()=>r;return r}}
}}
