// Teacher results: every finished room, scores out of any total, and an A4 PDF.
// 01122 in the student-number box opens this page. The number is only a shortcut:
// the server answers a signed-in teacher account, and only with that teacher's own rooms.
const TEACHER_CODE='01122'
let scoresNow=null
function scoresOpen(){
 raidReset();raidMode='scores';scoresNow=null;raidShell('สรุปผลการเล่น')
 $('raid-main').innerHTML='<div id="scores" class="raid-setup stack"><p>กำลังโหลด…</p></div>'
 scoresLoad()
}
const scoresLive=()=>raidMode==='scores'&&$('scores')
const scoresDate=ms=>new Date(ms).toLocaleString('th-TH',{day:'numeric',month:'short',year:'2-digit',hour:'2-digit',minute:'2-digit'})+' น.'
const scoresEnd={won:'ชนะ',lost:'แพ้',closed:'ปิดก่อนจบ'}
async function scoresLoad(){
 try{
  const user=await online.teacher()
  if(!scoresLive())return
  if(!user){$('scores').innerHTML='<div class="raid-note">หน้านี้มีชื่อจริงและคะแนนของนักเรียน จึงต้องเข้าด้วยบัญชีครู เครื่องนี้เข้าครั้งเดียว ครั้งต่อไปใส่ '+TEACHER_CODE+' ได้เลย</div>'+raidLogin();return}
  const {results}=await online.results({op:'list'})
  if(!scoresLive())return
  $('scores').innerHTML=`<div class="raid-note row spread"><span>ครู · ${esc(user.email||'')}</span>${elBtn('เปลี่ยนบัญชี','raidSignOut()','mini')}</div>
  <h3>ห้องที่เล่นแล้ว ${results.length} ห้อง</h3>
  ${results.length?results.map(r=>`<button class="pick row" onclick="scoresShow('${r.id}')"><span class="flex"><b>${esc(r.title)}</b>${(r.rooms||[]).map(x=>' <span class="tag">'+esc(x)+'</span>').join('')}<small class="small sub" style="display:block">${scoresDate(r.played)} · รหัส ${r.code} · ${r.count} คน · ${r.turns} ข้อ · เฉลี่ย ${r.average} · ${scoresEnd[r.outcome]}</small></span></button>`).join(''):'<p>ยังไม่มีห้องที่เล่นจบ เมื่อเกมจบ ผลจะมาอยู่ที่นี่เอง</p>'}
  ${elBtn('สร้างห้องใหม่',"raidSetup('host')",'','plus')}`
 }catch(e){scoresFail(e)}
}
function scoresFail(e){
 if(!scoresLive())return
 $('scores').innerHTML='<p class="raid-note">'+esc(e.message)+'</p>'+elBtn('ลองใหม่','scoresOpen()','primary')+(e.status===403?elBtn('เปลี่ยนบัญชี','raidSignOut()'):'')
}
async function scoresShow(id){
 $('scores').innerHTML='<p>กำลังโหลด…</p>'
 try{const r=await online.results({op:'get',id});if(!scoresLive())return;scoresNow=r;scoresPage();window.scrollTo(0,0)}catch(e){scoresFail(e)}
}
const scoresFull=()=>{const n=Number(read('full',10));return n>0&&n<=100?n:10}
const scoresMark=(p,r)=>Number((p.points/r.turns*scoresFull()).toFixed(2))
function scoresRows(){
 return scoresNow.players.map((p,i)=>`<tr><td>${i+1}</td><td>${esc(p.sid||'–')}</td><td class="who">${p.name?esc(p.name):'<i>ไม่อยู่ในทะเบียนของคุณ</i>'}<small>${esc(p.nick)}${p.room?' · '+esc(p.room)+(p.number?' เลขที่ '+p.number:''):''}</small></td><td>${p.points}/${scoresNow.turns}</td><td><b>${scoresMark(p,scoresNow)}</b></td></tr>`).join('')
}
function scoresPage(){
 const r=scoresNow,avg=r.players.reduce((a,p)=>a+scoresMark(p,r),0)/r.players.length
 const hard=r.review.map(([q,a,hits],i)=>({q,a,i,miss:r.players.length-hits})).filter(v=>v.miss).sort((a,b)=>b.miss-a.miss).slice(0,5)
 $('scores').innerHTML=`${elBtn('ห้องทั้งหมด','scoresOpen()','mini','library')}<div><h2>${esc(r.title)}</h2><p>${scoresDate(r.played)} · รหัส ${r.code} · ${r.players.length} คน · เล่น ${r.turns} ข้อ · ${scoresEnd[r.outcome]}</p></div>
 <label class="field">คะแนนเต็ม<input id="full-mark" type="number" inputmode="decimal" min="1" max="100" value="${scoresFull()}" onchange="scoresSetFull(this.value)"></label>
 <p class="raid-note" id="score-note">คะแนน = ตอบถูก ÷ ${r.turns} ข้อ × ${scoresFull()} · เฉลี่ยทั้งห้อง ${avg.toFixed(2)}</p>
 ${elBtn('โหลด PDF','scoresPdf()','primary big','share')}<p id="pdf-status" role="status" class="small"></p>
 <div class="score-wrap"><table class="score-table"><thead><tr><th>ที่</th><th>เลขประจำตัว</th><th>ชื่อ</th><th>ถูก</th><th>คะแนน</th></tr></thead><tbody>${scoresRows()}</tbody></table></div>
 ${hard.length?'<details><summary>ข้อที่พลาดมากที่สุด</summary>'+hard.map(v=>`<div class="missed"><p>${esc(v.q)}</p><p><b>✓ ${esc(v.a)}</b></p><p class="small">พลาด ${v.miss} จาก ${r.players.length} คน</p></div>`).join('')+'</details>':''}
 ${elBtn('ลบผลห้องนี้','scoresAskDelete()','danger')}`
}
function scoresSetFull(v){const n=Number(v);if(!(n>0&&n<=100)){flash('ใส่คะแนนเต็ม 1–100');$('full-mark').value=scoresFull();return}save('full',n);scoresPage()}
function scoresAskDelete(){popup('ลบผลห้องนี้หรือไม่','<p>คะแนนของนักเรียนทุกคนในห้องนี้จะหายถาวร โหลด PDF เก็บไว้ก่อนถ้ายังต้องใช้</p><div class="row">'+elBtn('ยกเลิก','modal.close()','flex')+elBtn('ลบถาวร','scoresDelete()','danger flex')+'</div>')}
async function scoresDelete(){modal.close();try{await online.results({op:'delete',id:scoresNow.id});flash('ลบแล้ว');scoresOpen()}catch(e){scoresFail(e)}}

// ── PDF ── drawn by the browser itself so Thai vowels and tone marks sit correctly on every device
const A4=[1654,2339] // 200 dpi
async function scoresPages(r){
 await Promise.all([['400','Regular'],['700','Bold']].map(async([weight,file])=>{const f=new FontFace('Sarabun','url(fonts/Sarabun-'+file+'.ttf)',{weight});document.fonts.add(await f.load())}))
 const logo=await new Promise(ok=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>ok(null);i.src='school-logo.png'})
 const perPage=34,total=Math.max(1,Math.ceil(r.players.length/perPage)),pages=[],marks=r.players.map(p=>scoresMark(p,r))
 const rooms=[...new Set(r.players.map(p=>p.room).filter(Boolean))].join(', ')||'–',L=130,R=A4[0]-130
 const cols=[[L,70,'ที่','center'],[L+70,190,'เลขประจำตัว','center'],[L+260,470,'ชื่อ - สกุล','left'],[L+730,220,'ชื่อในเกม','left'],[L+950,190,'ห้อง (เลขที่)','center'],[L+1140,120,'ตอบถูก','center'],[L+1260,R-L-1260,'คะแนน','center']]
 for(let n=0;n<total;n++){
  const c=document.createElement('canvas');[c.width,c.height]=A4
  const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,...A4);x.fillStyle='#111'
  const text=(s,px,py,size=30,bold=false,align='left',max)=>{x.font=(bold?700:400)+' '+size+'px Sarabun';x.textAlign=align;s=String(s);if(max)while(x.measureText(s).width>max&&s.length>2)s=s.slice(0,-2)+'…';x.fillText(s,px,py)}
  const mid=A4[0]/2
  if(logo){const s=Math.min(140/logo.width,140/logo.height);x.drawImage(logo,L,80,logo.width*s,logo.height*s)}
  text('แบบสรุปคะแนนจากเกม ClassPlay · รวมพลังปราบครูเนม',mid,150,42,true,'center')
  text('โรงเรียนสักงามวิทยา · กลุ่มสาระสังคมศึกษา ศาสนา และวัฒนธรรม',mid,200,32,false,'center')
  text('บทเรียน: '+r.title,L,270,32,true,'left',R-L)
  text('วันที่เล่น: '+new Date(r.played).toLocaleString('th-TH',{dateStyle:'long',timeStyle:'short'})+' น.',L,316)
  text('รหัสห้องเกม: '+r.code,R,316,30,false,'right')
  text('ห้องเรียน: '+rooms+'   นักเรียน '+r.players.length+' คน   เล่น '+r.turns+' ข้อ   ผล: '+scoresEnd[r.outcome],L,360,30,false,'left',R-L)
  text('คะแนนเต็ม '+scoresFull()+' (ตอบถูก ÷ '+r.turns+' × '+scoresFull()+')   เฉลี่ย '+(marks.reduce((a,b)=>a+b,0)/marks.length).toFixed(2)+'   สูงสุด '+Math.max(...marks)+'   ต่ำสุด '+Math.min(...marks),L,404)
  const top=436,h=48,rows=r.players.slice(n*perPage,(n+1)*perPage)
  x.fillStyle='#e8edf5';x.fillRect(L,top,R-L,h);x.fillStyle='#111'
  const cell=(k,s,py,bold)=>{const [cx,w,,align]=cols[k];text(s,align==='center'?cx+w/2:cx+12,py,28,bold,align,w-16)}
  cols.forEach((v,k)=>cell(k,v[2],top+34,true))
  rows.forEach((p,i)=>{const y=top+h*(i+1)+34;[n*perPage+i+1,p.sid||'–',p.name||'(ไม่อยู่ในทะเบียนของครู)',p.nick,p.room?p.room+(p.number?' ('+p.number+')':''):'–',p.points+'/'+r.turns,marks[n*perPage+i]].forEach((s,k)=>cell(k,s,y,k===6))})
  x.strokeStyle='#555';x.lineWidth=2;x.beginPath()
  const bottom=top+h*(rows.length+1)
  for(let y=top;y<=bottom;y+=h){x.moveTo(L,y);x.lineTo(R,y)}
  for(const cx of [...cols.map(v=>v[0]),R]){x.moveTo(cx,top);x.lineTo(cx,bottom)}
  x.stroke()
  if(n===total-1){text('ลงชื่อ ........................................................ ครูผู้สอน',R,bottom+90,30,false,'right');text('(........................................................)',R-108,bottom+136,30,false,'right')}
  text('หน้า '+(n+1)+' / '+total,R,A4[1]-50,26,false,'right')
  pages.push(await new Promise(ok=>c.toBlob(ok,'image/jpeg',.9)).then(b=>b.arrayBuffer()))
  c.width=c.height=0
 }
 return pages
}
function scoresFile(pages){
 const parts=[],at=[];let size=0
 const put=v=>{const b=typeof v==='string'?new TextEncoder().encode(v):new Uint8Array(v);parts.push(b);size+=b.length}
 const obj=(n,head,data)=>{at[n]=size;put(n+' 0 obj\n'+head+'\n');if(data){put('stream\n');put(data);put('\nendstream\n')}put('endobj\n')}
 put('%PDF-1.4\n')
 obj(1,'<</Type/Catalog/Pages 2 0 R>>')
 obj(2,'<</Type/Pages/Count '+pages.length+'/Kids['+pages.map((_,i)=>3+i*3+' 0 R').join(' ')+']>>')
 pages.forEach((jpg,i)=>{
  const k=3+i*3,draw='q 595.28 0 0 841.89 0 0 cm /P Do Q'
  obj(k,'<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Resources<</XObject<</P '+(k+1)+' 0 R>>>>/Contents '+(k+2)+' 0 R>>')
  obj(k+1,'<</Type/XObject/Subtype/Image/Width '+A4[0]+'/Height '+A4[1]+'/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length '+jpg.byteLength+'>>',jpg)
  obj(k+2,'<</Length '+draw.length+'>>',draw)
 })
 const start=size
 put('xref\n0 '+at.length+'\n0000000000 65535 f \n'+at.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<</Size '+at.length+'/Root 1 0 R>>\nstartxref\n'+start+'\n%%EOF\n')
 return new Blob(parts,{type:'application/pdf'})
}
async function scoresPdf(){
 const r=scoresNow,say=t=>{if($('pdf-status'))$('pdf-status').textContent=t}
 say('กำลังทำ PDF…')
 try{
  const day=new Date(r.played),name='คะแนนเกม_'+(r.title+'_'+day.toLocaleDateString('en-CA')+'_'+r.code).replace(/[^\p{L}\p{M}\p{N}_-]+/gu,'_')+'.pdf'
  const file=new File([scoresFile(await scoresPages(r))],name,{type:'application/pdf'})
  // An installed iPhone web app cannot save a download, so it opens the share sheet instead
  if(navigator.standalone&&navigator.canShare?.({files:[file]}))await navigator.share({files:[file]})
  else{const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000)}
  say('ทำ PDF แล้ว · '+name)
 }catch(e){say(e.name==='AbortError'?'':'ทำ PDF ไม่สำเร็จ ลองอีกครั้ง')}
}
