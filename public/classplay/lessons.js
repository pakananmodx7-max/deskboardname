const seed=[
['economy','ปัจจัยการผลิต',[
['ที่ดิน','ทรัพยากรธรรมชาติที่ใช้ในการผลิต เช่น ดิน น้ำ และป่าไม้','ปัจจัยการผลิต','ชาวนาใช้พื้นที่ทำนาและน้ำจากคลอง'],
['แรงงาน','กำลังกายหรือความคิดที่มนุษย์ใช้ในการผลิต','ปัจจัยการผลิต','พนักงานใช้ทักษะในการตัดเย็บเสื้อผ้า'],
['ทุน','สิ่งที่มนุษย์สร้างขึ้นเพื่อใช้ผลิตสินค้าและบริการ เช่น เครื่องจักร','ปัจจัยการผลิต','ร้านขนมใช้เตาอบและเครื่องตีแป้ง'],
['ผู้ประกอบการ','ผู้รวบรวมปัจจัยการผลิต ตัดสินใจ และรับความเสี่ยง','ปัจจัยการผลิต','เจ้าของร้านวางแผนลงทุนและรับความเสี่ยงหากขาดทุน'],
['ค่าเช่า','ผลตอบแทนของเจ้าของที่ดิน','ผลตอบแทน','เจ้าของนาได้รับเงินจากการให้ผู้อื่นใช้ที่นา'],
['ค่าจ้าง','ผลตอบแทนของแรงงาน','ผลตอบแทน','ร้านจ่ายเงินให้พนักงานตามชั่วโมงทำงาน'],
['ดอกเบี้ย','ผลตอบแทนของทุนตามแบบจำลองปัจจัยการผลิต','ผลตอบแทน','ธนาคารได้รับผลตอบแทนจากการให้กู้เงิน'],
['กำไร','ผลตอบแทนของผู้ประกอบการเมื่อรายรับมากกว่าต้นทุน','ผลตอบแทน','เจ้าของร้านยังมีเงินเหลือหลังหักต้นทุนทั้งหมด']]],
['history','ประวัติศาสตร์สุโขทัย',[
['พ่อขุนศรีอินทราทิตย์','ปฐมกษัตริย์แห่งราชวงศ์พระร่วง','บุคคล'],
['พ่อขุนรามคำแหงมหาราช','กษัตริย์ที่ศิลาจารึกหลักที่ ๑ กล่าวถึงการประดิษฐ์ลายสือไทย','บุคคล'],
['พระมหาธรรมราชาที่ ๑ (ลิไทย)','พระมหากษัตริย์ผู้ทรงพระราชนิพนธ์ไตรภูมิพระร่วง','บุคคล'],
['ลายสือไทย','อักษรที่ศิลาจารึกหลักที่ ๑ ระบุว่าประดิษฐ์ขึ้นเมื่อ พ.ศ. ๑๘๒๖','วัฒนธรรม'],
['ไตรภูมิพระร่วง','วรรณคดีทางพระพุทธศาสนาที่อธิบายภพภูมิต่าง ๆ','วัฒนธรรม'],
['สังคโลก','เครื่องปั้นดินเผาเคลือบที่เป็นสินค้าสำคัญของสุโขทัย','วัฒนธรรม']]],
['rock','หิน 3 ประเภท',[
['หินแกรนิต','แมกมาเย็นตัวช้าใต้ผิวโลก มีผลึกแร่ขนาดใหญ่','หินอัคนี'],
['หินบะซอลต์','ลาวาเย็นตัวเร็วบริเวณผิวโลก เนื้อละเอียด สีเข้ม','หินอัคนี'],
['หินทราย','เม็ดทรายสะสม อัดแน่น และเชื่อมประสานกัน','หินตะกอน'],
['หินดินดาน','เกิดจากตะกอนขนาดเล็กมาก อัดแน่นและแตกเป็นแผ่นบาง','หินตะกอน'],
['หินอ่อน','เกิดจากการแปรสภาพของหินปูนเป็นหลัก','หินแปร'],
['หินควอร์ตไซต์','เกิดจากการแปรสภาพของหินทรายที่มีควอตซ์มาก','หินแปร']]],
['buddha','วันสำคัญทางพระพุทธศาสนา',[
['วันมาฆบูชา','วันที่ระลึกถึงจาตุรงคสันนิบาตและการแสดงโอวาทปาติโมกข์','มีพิธีเวียนเทียน'],
['วันวิสาขบูชา','วันที่ระลึกถึงการประสูติ ตรัสรู้ และปรินิพพาน','มีพิธีเวียนเทียน'],
['วันอาสาฬหบูชา','วันที่ระลึกถึงการแสดงปฐมเทศนาแก่ปัญจวัคคีย์','มีพิธีเวียนเทียน'],
['วันเข้าพรรษา','วันเริ่มต้นที่พระภิกษุอยู่ประจำวัดตลอดฤดูฝน','โดยทั่วไปไม่เวียนเทียน'],
['วันออกพรรษา','วันสิ้นสุดการจำพรรษาและพระภิกษุทำปวารณา','โดยทั่วไปไม่เวียนเทียน']]]].map(([id,name,items])=>({id,name,cards:items.map(([t,d,c,q])=>({t,d,c,q}))}))
// Undirected TextRank graph over nearby content words. The original order is retained for sequencing.
function textRank(tokens){
 const graph=new Map()
 for(const line of tokens){
  for(let j=0;j<line.length;j++){
   const a=line[j].segment
   if(!graph.has(a))graph.set(a,new Map())
   for(let k=Math.max(j-3,0);k<=Math.min(j+3,line.length-1);k++){
    const b=line[k].segment
    if(a!==b)graph.get(a).set(b,(graph.get(a).get(b)||0)+1/Math.abs(j-k))
   }
  }
 }
 const weight=new Map([...graph].map(([k,v])=>[k,[...v.values()].reduce((a,b)=>a+b,0)||1]))
 let rank=new Map([...graph.keys()].map(k=>[k,1]))
 for(let i=0;i<12;i++){
  let next=new Map()
  for(const [k,list] of graph){
   let sum=0
   for(const [neighbor,value] of list)sum+=rank.get(neighbor)*value/weight.get(neighbor)
   next.set(k,.15+.85*sum)
  }
  rank=next
 }
 return rank
}
function parseLesson(raw){
 const words=new Intl.Segmenter('th',{granularity:'word'}), parts=s=>Array.from(words.segment(s)).filter(w=>w.isWordLike&&w.segment.length>=2&&!/^(ที่|การ|ใน|ใช้|ของ|ด้วย|และ|ให้|นั้น|เป็น|มี|อัน|คือ|จาก|เมื่อ|เพื่อ|ได้|แล้ว|เกี่ยวกับ|ซึ่ง|หรือ|เช่น|โดย|ความ|ว่า|กัน|ขึ้น|ต่าง|กับ|ทาง|the|and|for|are|is|to|of)$/i.test(w.segment))
 const lines=raw.replace(/\r/g,'').split(/\n|[;；•]/).flatMap(l=>/[|\t]/.test(l)?[l]:l.split(/(?<!พ\.ศ\.|ค\.ศ\.|ด\.ช\.|ด\.ญ\.|ร\.ร\.)(?<=[.!?。])\s+(?!\d)|\s+(?!(?:โดย|ซึ่ง|และ|นั้น|อาจ|แบ่ง|จะ|จัด|ยัง|ถือ|มัก|จึง))(?=[ก-๙A-Za-z0-9()]{2,30}\s*(?:หมายถึง|คือ|ได้แก่|เป็น|เกิดจาก|สร้างโดย|ประกอบด้วย|มีหน้าที่|เรียกว่า|ทำหน้าที่|ตั้งอยู่|[:=]))/u)).map(l=>l.trim().replace(/^(?:[-*#]\s*|\d{1,2}[.)]\s+)/,'')).filter(Boolean)
 let group='',cards=[],seen=new Set()
 const tokens=lines.map(parts),freq=textRank(tokens)
 const add=(t,d,c,src,q='')=>{
 t=t?.trim();d=d?.trim()
 if(t&&d&&t!==d&&!seen.has(t)&&t.length<=120&&d.length<=600&&cards.length<40){cards.push({t,d,c,src,q});seen.add(t)}
 }
 function cloze(src,ws,c,count=1){
 const score=w=>(Math.log(1+(freq.get(w.segment)||.1))+.6)*Math.min(w.segment.length,10)/(1+w.index/60)
 let remaining=count
 for(let k of [...ws].sort((a,b)=>score(b)-score(a))){
 const t=k.segment
 if(seen.has(t)||src.length<7||src.length<t.length+4)continue
 add(t,src.replaceAll(t,'______'),c,src)
 if(--remaining<=0)break
 }
 }
 for(let i=0;i<lines.length&&cards.length<40;i++){
 let src=lines[i],c=group
 if(/^\[.+\]$/.test(src)||/^.{2,32}[:：]$/.test(src)){group=src.replace(/^\[|\]$|[:：]$/g,'');continue}
 let fields=src.split(/\s*[|\t]\s*/)
 const m=src.match(/^(.{1,60}?)\s*(หมายถึง|ได้แก่|หมายความว่า|เรียกว่า|คือ|[:：=]|\s[-–—]\s|เป็น|ประกอบด้วย|เกิดจาก|สร้างโดย|มีหน้าที่|ทำหน้าที่|ตั้งอยู่|\s(?:is|are)\s)\s*(.{2,})$/i)
 if(fields.length>=2)add(fields[0],fields[1],fields[2]||c,src,fields[3])
 else if(m){
 let [,t,link,d]=m
 if(link==='เรียกว่า'&&d.length<70)[t,d]=[d,t]
 if(/เกิดจาก|สร้างโดย|ประกอบด้วย|ทำหน้าที่|มีหน้าที่|ตั้งอยู่/.test(link))d=link+d
 add(t,d,c,src)
 }
 else if(src.length<32&&lines[i+1]?.length>40&&!/[:：=]|หมายถึง|คือ|เป็น|เกิดจาก/.test(lines[i+1])){let d=lines[++i];add(src,d,c,src+'\n'+d)}
 else if(src.length>360){
 let chunk=''
 for(let w of words.segment(src)){chunk+=w.segment;if(chunk.length>=190){cloze(chunk,parts(chunk),c,2);chunk=''}}
 if(chunk)cloze(chunk,parts(chunk),c)
 }else cloze(src,tokens[i],c,src.length>110?2:1)
 }
 if(cards.length===1&&cards[0].src.length>20)cloze(cards[0].src,parts(cards[0].src),cards[0].c)
 return cards
}
const loadScript=src=>new Promise((ok,no)=>{const e=document.createElement('script');e.src=src;e.onload=ok;e.onerror=no;document.head.append(e)})
async function readFile(file,progress,lang='tha'){
 if(file.size>25*1024*1024)throw Error('ไฟล์ใหญ่เกิน 25 MB ลองแบ่งเป็นไฟล์ย่อย')
 const ext=file.name.toLowerCase().split('.').pop()
 if(['txt','md','tsv'].includes(ext))return file.text()
 if(['docx','pptx'].includes(ext)){
 if(!window.fflate)await loadScript('lib/flate.js')
 let total=0
 const zip=fflate.unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:f=>{if(!/^(word\/document|ppt\/slides\/slide\d+)\.xml$/.test(f.name))return false;total+=f.originalSize;if(total>30e6)throw Error('เอกสารมีขนาดใหญ่เกินไป');return true}})
 return Object.keys(zip).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).map(k=>Array.from(new DOMParser().parseFromString(fflate.strFromU8(zip[k]),'application/xml').getElementsByTagNameNS('*','p'),p=>Array.from(p.getElementsByTagNameNS('*','t'),t=>t.textContent).join('')).join('\n')).join('\n')
 }
 let worker
 async function recognize(input){
 if(!worker){
 progress('กำลังเตรียมตัวอ่านภาพ…')
 if(!window.Tesseract)await loadScript('lib/tesseract.min.js')
 const dir=new URL('lib/',location.href).href
 worker=await Tesseract.createWorker(lang,1,{workerPath:dir+'worker.min.js',corePath:dir+'tesseract-core-lstm.wasm.js',langPath:dir,workerBlobURL:false,cacheMethod:'none',logger:m=>{if(m.status==='recognizing text')progress('กำลังอ่านข้อความในภาพ '+Math.round(m.progress*100)+'%')}})
 }
 return (await worker.recognize(input)).data.text.split('\n').map(line=>{
const fragments=line.trim().split(/ +/)
if(fragments.length>=5&&fragments.filter(s=>s.length<=2&&/[ก-๙]/.test(s)).length>fragments.length*.55)line=line.replace(/([ก-๙]) +(?=[ก-๙])/g,'$1')
return line.replaceAll('ํา','ำ')
}).join('\n')
 }
 try{
 if(ext==='pdf'){
 const pdf=await import('./lib/pdf.min.mjs');pdf.GlobalWorkerOptions.workerSrc=new URL('lib/pdf.worker.min.mjs',location.href).href
 const doc=await pdf.getDocument({data:await file.arrayBuffer(),isEvalSupported:false}).promise
 const pages=[]
 try{for(let n=1;n<=doc.numPages;n++){
 progress('กำลังอ่านหน้า '+n+' / '+doc.numPages)
 const page=await doc.getPage(n),items=(await page.getTextContent()).items
 let str=items.map(it=>(it.str||'')+(it.hasEOL?'\n':'')).join('')
 if(!str.trim()){
 const canvas=document.createElement('canvas'),v=page.getViewport({scale:Math.min(2,1900/page.getViewport({scale:1}).width)});canvas.width=v.width;canvas.height=v.height;await page.render({canvasContext:canvas.getContext('2d'),viewport:v}).promise;str=await recognize(canvas)
 }
 pages.push(str);page.cleanup();if(pages.join('').length>80000)break
 }}finally{await doc.destroy()}
 return pages.join('\n')
 }
 if(file.type.startsWith('image/'))return await recognize(file)
 throw Error('ยังไม่รองรับไฟล์นี้')
 }finally{if(worker)await worker.terminate()}
}
