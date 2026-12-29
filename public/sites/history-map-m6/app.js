document.querySelectorAll('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)))
let modal=$('modal'),content=$('content')
$('play').innerHTML=icon('play')
function select(i,world=globalView){
 idx=i;globalView=world
 $('europe').className=world?'':'active';$('world').className=world?'active':''
 $('year').textContent='ค.ศ. '+dates[i]
 $('years').innerHTML=dates.map((y,n)=>'<button aria-pressed="'+(n===i)+'" class="'+(n===i?'active':'')+'" onclick="select('+n+')">'+y+'</button>').join('')
 $('key').innerHTML=world?'<span>'+icon('map-pin')+' เหตุการณ์ในโลกช่วงนี้และผลที่ตามมา</span>':palettes[i].map(([color,name])=>'<span><i style="background:'+color+'"></i>'+name+'</span>').join('')
 $('projectorText').innerHTML='<b>'+scenes[i][0]+'</b> · '+scenes[i][1]
 points();resetMap()
}
$('world').onclick=()=>select(idx,true)
$('europe').onclick=()=>select(idx,false)
function openBox(title,body){
 $('dtitle').textContent=title;content.innerHTML=body
 if(!modal.open)modal.showModal()
 modal.scrollTop=0
}
$('close').onclick=()=>modal.close()
modal.onclick=e=>{if(e.target!==modal)return;let r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close()}
function showPlace(i){
 let [city,title,story]=pins()[i], [date,q,n,s]=scenes[idx]
 openBox(city+' · ค.ศ. '+dates[idx],'<div class="sub">'+(globalView?'มุมมองโลกและเหตุการณ์ที่เกี่ยวข้อง':date)+'</div><h3>'+title+'</h3><p>'+story+'</p><div class="note"><b>ชวนคิด</b>'+q+'</div><button class="full" onclick="playAt('+idx+')">'+icon('play')+'ดูภาพเคลื่อนไหวของตอนนี้</button><div class="opts"><button onclick="showPlace('+(i+1)%pins().length+')">หมุดถัดไป</button><button class="primary" onclick="chapter('+n+','+s+')">เปิดบทเรียน</button></div>')
}
function goToMap(i,g){modal.close();select(i,!!g);$('atlas').scrollIntoView({block:'start'})}
$('chapters').innerHTML=lessons.map(([title,desc,bg],n)=>'<button onclick="chapter('+n+')" style="--bg:'+bg+'"><span class="cover"><span class="art" style="--x:'+n%3*50+'%;--y:'+Math.floor(n/3)*100+'%"></span><span class="num">'+(n+1)+'</span></span><span class="summary"><b>'+title+'</b><small>'+desc+'</small><span class="enter">'+icon('history')+'ดูฝ่ายและไทม์ไลน์</span></span></button>').join('')
function present(){
 const yes=document.body.classList.toggle('projecting')
 $('present').innerHTML=icon(yes?'minimize':'presentation')+(yes?'กลับหน้าหลัก':'หน้าชั้นเรียน')
 window.scrollTo(0,0);resetMap()
}
$('present').onclick=$('teacher').onclick=present
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')&&document.body.classList.contains('projecting'))present()})
$('info').onclick=()=>openBox('วิธีใช้และที่มา','<h3>สำรวจแผนที่</h3><p>เลือกปีแล้วกด ▶ เพื่อดูภาพเหตุการณ์ เริ่มจากปีที่เลือก แต่ละตอนมี 5 ช่วง ช่วงละ 22 วินาที กดหยุดเพื่ออ่านต่อ หรือเลือก “ดูบนแผนที่” เพื่อกลับไปสำรวจเมืองในเรื่อง ฉากเคลื่อนไหวเป็นภาพจำลอง ชื่อปีบนแผนที่เป็นปีหลักของตอน ข้อความในแต่ละช่วงระบุเวลาที่เกิดเหตุจริง ภาพในพิพิธภัณฑ์เป็นภาพผลงานศิลปะ</p><p> กดการ์ดบทเรียนเพื่อดูฝ่าย เลือกช่วงเวลา หรือแตะชื่อประเทศเพื่อไล่ดูเฉพาะเหตุการณ์ที่เกี่ยวข้องกับประเทศนั้น</p><p>แตะชื่อเมืองเพื่ออ่านเรื่อง ลากแผนที่หรือจีบสองนิ้วเพื่อซูม แตะเข็มทิศเพื่อสลับมุมเอียงกับมุมมองจากด้านบน</p><div class="note"><b>ขอบเขตของแผนที่</b>แผนที่ยุโรปจำลองจากแนวชายฝั่งและข้อมูลภูมิศาสตร์ปัจจุบันของ Natural Earth โดยปรับขอบเขตหลักบางส่วนตามยุคโดยประมาณ สีตามคำอธิบายแสดงกลุ่มที่เลือกศึกษา สีอื่นใช้แยกพื้นที่ แผนที่ไม่ได้แสดงแนวรบ เขตยึดครอง หรือพรมแดนทุกแห่งอย่างละเอียด โดยเฉพาะบริเวณที่ยังมีข้อพิพาทในปี 1919</div><p>แผนที่โลกแสดงผืนดินโดยไม่แบ่งประเทศ หมุดบางจุดเชื่อมไปสู่เหตุการณ์ในปีต่อมา อ่านวันที่ในคำอธิบายประกอบเสมอ</p><h3>อ่านเพิ่มเติม</h3>'+[
 ['https://www.iwm.org.uk/history/how-the-world-went-to-war-in-1914','IWM · สู่สงครามปี 1914'],
 ['https://encyclopedia.ushmm.org/content/en/article/treaty-of-versailles','USHMM · สนธิสัญญาแวร์ซาย'],
 ['https://encyclopedia.ushmm.org/content/en/article/invasion-of-poland-fall-1939','USHMM · การบุกโปแลนด์'],
 ['https://encyclopedia.ushmm.org/content/en/article/introduction-to-the-holocaust','USHMM · ฮอโลคอสต์'],
 ['https://history.state.gov/milestones/1945-1952/berlin-airlift','Office of the Historian · เบอร์ลินหลังสงคราม'],
 ['https://history.state.gov/milestones/1961-1968/cuban-missile-crisis','Office of the Historian · วิกฤตการณ์คิวบา'],
 ['https://history.state.gov/milestones/1989-1992/fall-of-communism','Office of the Historian · ยุโรปตะวันออกปี 1989'],
 ['https://www.naturalearthdata.com/','Natural Earth · ข้อมูลพื้นแผนที่ผ่าน QGIS']
].map(([url,name])=>'<a href="'+url+'" target="_blank" rel="noopener">'+name+'</a>').join(''))
const games=[['เรียงเหตุการณ์','อะไรเกิดก่อนกัน','list-ordered','#ffda50'],['เมืองนี้มีเรื่อง','จับคู่เมืองกับเหตุการณ์','map-pin','#ffb5a5'],['เชื่อมเหตุและผล','ทำไมโลกถึงเปลี่ยน','puzzle','#9ddaf0'],['จริงหรือไม่','ทบทวน 5 ข้อ','flag','#b8df98']]
$('activities').innerHTML=games.map(([name,sub,ic,bg],i)=>'<button class="game" onclick="startQuiz('+i+')" style="background:'+bg+'">'+icon(ic)+'<span>'+name+'<small>'+sub+'</small></span></button>').join('')
const bank=[[],
[
 ['การลอบปลงพระชนม์ในปี 1914 เกิดที่เมืองใด',['ซาราเยโว','เบอร์ลิน','วอร์ซอ'],'ซาราเยโวเป็นเมืองในบอสเนียซึ่งขณะนั้นอยู่ภายใต้การปกครองของออสเตรีย-ฮังการี'],
 ['สนธิสัญญาระหว่างเยอรมนีกับฝ่ายชนะลงนามที่ใดในปี 1919',['แวร์ซาย','เวียนนา','ลอนดอน'],'ลงนามที่พระราชวังแวร์ซาย ประเทศฝรั่งเศส วันที่ 28 มิถุนายน 1919'],
 ['เมืองหลวงใดถูกเยอรมนีปิดล้อมในเดือนกันยายน 1939',['วอร์ซอ','ปารีส','มอสโก'],'เยอรมนีบุกโปแลนด์วันที่ 1 กันยายน 1939'],
 ['เมืองใดถูกแบ่งเป็นสี่เขตยึดครองหลังเยอรมนียอมจำนน',['เบอร์ลิน','ลอนดอน','บรัสเซลส์'],'สหรัฐฯ อังกฤษ ฝรั่งเศส และโซเวียตต่างรับผิดชอบพื้นที่ในเบอร์ลิน'],
 ['เมืองหลวงใดอยู่ในประเทศที่เกิดวิกฤตการณ์ขีปนาวุธปี 1962',['ฮาวานา','โตเกียว','โซล'],'ฮาวานาเป็นเมืองหลวงของคิวบา']
],[
 ['อะไรช่วยให้วิกฤตปี 1914 ขยายตัวเป็นสงครามใหญ่',['พันธมิตรและการระดมพล','การก่อตั้งนาโต','วิกฤตเศรษฐกิจปี 1929'],'หลายรัฐตัดสินใจสนับสนุนพันธมิตรและระดมทหาร ทำให้ความขัดแย้งลุกลาม'],
 ['เหตุใดการเมืองสุดโต่งในเยอรมนีจึงได้รับแรงสนับสนุนเพิ่มขึ้นหลังปี 1929',['การว่างงานและความไม่พอใจที่สะสม','เยอรมนีถูกแบ่งเป็นสองประเทศแล้ว','การเปิดกำแพงเบอร์ลิน'],'พรรคนาซีใช้วิกฤตเศรษฐกิจและความไม่พอใจต่อแวร์ซายในการโฆษณาชวนเชื่อ'],
 ['อะไรนำไปสู่การประกาศสงครามของอังกฤษและฝรั่งเศสในปี 1939',['เยอรมนีบุกโปแลนด์','ญี่ปุ่นโจมตีเพิร์ลฮาร์เบอร์','โซเวียตติดตั้งขีปนาวุธในคิวบา'],'ทั้งสองประเทศประกาศสงครามวันที่ 3 กันยายน หลังเยอรมนีบุกโปแลนด์สองวัน'],
 ['เมื่อเยอรมนีแพ้สงคราม เหตุใดความขัดแย้งระหว่างผู้ชนะจึงเด่นชัดขึ้น',['ศัตรูร่วมหมดไป แต่เป้าหมายด้านความมั่นคงต่างกัน','สหรัฐฯ กับโซเวียตอยู่ฝ่ายตรงข้ามมาตลอด','เยอรมนีรวมประเทศทันที'],'การจัดระเบียบยุโรปหลังสงครามเผยให้เห็นความแตกต่างทางการเมืองและความมั่นคง'],
 ['ทำไมสงครามเย็นจึงร้อนแรงสำหรับหลายประเทศในเอเชีย',['มีการรบจริงในเกาหลีและเวียดนาม','ทุกประเทศเป็นสมาชิกนาโต','ไม่มีความขัดแย้งในประเทศเลย'],'ความขัดแย้งภายในภูมิภาคซ้อนทับกับการแข่งขันของมหาอำนาจ']
],[
 ['อิตาลีเข้ารบเคียงข้างเยอรมนีทันทีในปี 1914',['ไม่จริง','จริง'],'อิตาลีเริ่มต้นด้วยการวางตัวเป็นกลาง แล้วเข้าร่วมฝ่ายสัมพันธมิตรในปี 1915'],
 ['การสงบศึกปี 1918 เกิดก่อนการลงนามสนธิสัญญาแวร์ซาย',['จริง','ไม่จริง'],'การสงบศึก 11 พฤศจิกายน 1918 มาก่อนสนธิสัญญา 28 มิถุนายน 1919'],
 ['สงครามจีน–ญี่ปุ่นขยายวงก่อนเยอรมนีบุกโปแลนด์',['จริง','ไม่จริง'],'สงครามขยายตัวในจีนปี 1937 เยอรมนีบุกโปแลนด์ปี 1939'],
 ['สหรัฐฯ และสหภาพโซเวียตเคยอยู่ฝ่ายเดียวกันเพื่อต่อสู้กับนาซีเยอรมนี',['จริง','ไม่จริง'],'ทั้งสองประเทศร่วมฝ่ายสัมพันธมิตรเพื่อต่อสู้กับนาซีเยอรมนี'],
 ['สหภาพโซเวียตล่มสลายในปีเดียวกับที่กำแพงเบอร์ลินเปิด',['ไม่จริง','จริง'],'กำแพงเปิดในปี 1989 สหภาพโซเวียตล่มสลายในปี 1991']
]]
let game,round,score,order,locked
function shuffle(a){let b=[...a];for(let i=b.length-1;i>0;i--){let n=Math.floor(Math.random()*(i+1));[b[i],b[n]]=[b[n],b[i]]}return b}
const events=['การลอบปลงพระชนม์ที่ซาราเยโว','ลงนามสนธิสัญญาแวร์ซาย','เยอรมนีบุกโปแลนด์','สิ้นสุดสงครามโลกครั้งที่ 2','วิกฤตการณ์ขีปนาวุธคิวบา','เปิดกำแพงเบอร์ลิน']
function startQuiz(n){game=n;round=score=0;order=shuffle([0,1,2,3,4,5]);ask()}
function ask(){
 locked=false
 if(round===5){openBox(games[game][0],'<h3>ได้ '+score+' จาก 5 คะแนน</h3><p>'+(score===5?'ครบทุกข้อแล้ว ลองอธิบายให้เพื่อนฟังว่าเหตุการณ์สำคัญเชื่อมกันอย่างไร':'ลองกลับไปดูหมุดบนแผนที่ แล้วเล่นอีกครั้งได้เลย')+'</p><div class="opts"><button onclick="startQuiz(game)">เล่นอีกครั้ง</button><button class="primary" onclick="modal.close()">เสร็จแล้ว</button></div>');return}
 const head='<div class="quizHead"><span>ข้อ '+(round+1)+' / 5</span><span>'+score+' คะแนน</span></div>'
 const [q,a]=game?bank[game][round]:['เหตุการณ์ใดเกิดก่อนสุดในตัวเลือกที่เหลือ',events]
 const ids=game?shuffle(a.map((_,i)=>i)):order.filter(i=>i>=round)
 openBox(games[game][0],head+'<h3>'+q+'</h3>'+ids.map(i=>'<button class="answer" data-id="'+i+'" onclick="grade(this,'+i+')">'+a[i]+'</button>').join('')+'<div id="feedback" aria-live="polite"></div>')
}
function grade(btn,i){
 if(locked)return;locked=true
 let correct=game?0:round,ok=i===correct
 if(ok)score++;else btn.classList.add('bad')
 content.querySelectorAll('.answer').forEach(b=>{b.disabled=true;if(+b.dataset.id===correct)b.classList.add('good')})
 content.querySelector(".quizHead span:last-child").textContent=score+" คะแนน";let exp=game?bank[game][round][2]:events[round]+' เกิดในปี '+dates[round]+(round===4?' ตามด้วยการเปิดกำแพงเบอร์ลินในปี 1989':'')
 $('feedback').innerHTML='<div class="note"><b>'+(ok?'ถูกต้อง':'ดูคำตอบที่เป็นสีเขียว')+'</b>'+exp+'</div><button id="more" class="primary full" onclick="round++;ask()">'+(round===4?'ดูคะแนน':'ข้อต่อไป')+'</button>'
 $('more').focus()
}
select(0)
