// LAN transport. With config.js filled in, every call goes to Supabase through online.js instead.
// Only the room engine may grade answers. Never return session tokens to other players.
async function raidRequest(data){
 if(online.on)return online.request(data)
 if(location.protocol==='file:')throw Error('เล่นหลายเครื่องต้องเปิดผ่านเซิร์ฟเวอร์ ให้ครูเปิด START-WINDOWS.cmd แล้วเข้าผ่านที่อยู่ที่แสดง หรือเลือกฝึกคนเดียว')
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),10000)
 try{
  const response=await fetch('/api/raid',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify(data),signal:abort.signal})
  if(!response.headers.get('content-type')?.includes('application/json'))throw Error('เว็บนี้ยังไม่เปิดระบบห้องเรียน ให้ครูเปิดเซิร์ฟเวอร์ ClassPlay ก่อน')
  const value=await response.json()
  if(!response.ok)throw Object.assign(Error(value.error||'เข้าห้องไม่ได้'),{status:response.status})
  return value
 }catch(e){if(e.status||/[ก-๙]/.test(e.message))throw e;throw Error('เชื่อมต่อห้องไม่ได้ ตรวจ Wi-Fi แล้วลองอีกครั้ง')}
 finally{clearTimeout(timer)}
}
