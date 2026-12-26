/* หน้าเรื่องเล่า: ใช้ร่วมกันทั้งในเกมและหน้าเดี่ยว  STORIES.mount(element, {ep}) */
(() => {
const F=window.FILM,E=F.eps,go="https://qrcode.finearts.go.th/index.php/th/historicalpark/",R={
inscription:["Griswold และประเสริฐ ณ นคร: จารึกหลักที่ ๑","https://thesiamsociety.org/wp-content/uploads/1971/03/JSS_059_2k_GriswoldPrasert_InscriptionOfKingRamaGamhenOfSukhodaya1292-1.pdf"],
dharma:["Griswold และประเสริฐ ณ นคร: จารึกพระมหาธรรมราชาที่ ๑","https://thesiamsociety.org/wp-content/uploads/1973/03/JSS_061_1e_GriswoldPrasert_EpigraphyOfMahadharmarajaIofSukhodayaPartI.pdf"],
stone:["UNESCO: จารึกพ่อขุนรามคำแหง","https://www.unesco.org/en/memory-world/king-ram-khamhaeng-inscription"],unesco:["UNESCO: เมืองประวัติศาสตร์สุโขทัย","https://whc.unesco.org/en/list/574/"],
park:["กรมศิลปากร: ประวัติอุทยานฯ สุโขทัย",go+"sukhothai/sukhothai-01"],maha:["กรมศิลปากร: วัดมหาธาตุ",go+"sukhothai/sukhothai02/sukhothai-02-001/item/241-sukhothai03-001"],
sa:["กรมศิลปากร: วัดสระศรี",go+"sukhothai/sukhothai02/sukhothai-02-001/item/245-sukhothai03-005"],ware:["กรมศิลปากร: เตาเผาเครื่องสังคโลก",go+"sukhothai/sukhothai02/sukhothai02-002/item/250-sukhothai03-010"],
kilns:["กรมศิลปากร: แหล่งเตาบ้านเกาะน้อย",go+"sisatchanalai/sisatchanalai-02/item/280-sisatchanalai02-009"],elephant32:["เดลินิวส์: วัดช้างล้อม สุโขทัย ช้าง ๓๒ เชือก และจารึกหลักที่ ๑๐๖","https://www.dailynews.co.th/news/3438571/"],elephantRuwan:["จุฬาฯ: ต้นแบบช้างล้อมจากเจดีย์รุวันเวลิเสยะ","https://cuir.car.chula.ac.th/xmlui/handle/123456789/45152"],elephant68:["ข่าวสด: วัดช้างรอบ กำแพงเพชร","https://www.khaosod.co.th/newspaper-column/amulets/news_4649020"],elephant39:["Renown Travel: วัดช้างล้อม ศรีสัชนาลัย","https://www.renown-travel.com/historicalsites/sisatchanalai/wat-chang-lom.html"],jcl:["ป้ายกรมศิลปากรที่วัดช้างล้อม (HMdb)","https://www.hmdb.org/m.asp?m=199097"],sichum:["ข่าวสด: พระอจนะ วัดศรีชุม","https://www.khaosod.co.th/lifestyle/news_865911"],currency:["ธนาคารแห่งประเทศไทย: เงินตราก่อนธนบัตร","https://www.bot.or.th/th/our-roles/banknotes/History-and-Series-of-Banknote-And-Commemorative/banknote-evolution.html"]};
// เสียงเล่า: เวลาเริ่มของแต่ละประโยค (วินาทีในไฟล์เสียง) ภาพยืดหรือหดตามเสียงพูด
const VO=[[0,5.08,10.16,15.27,20.86,26.18,31.55,36.26,41.88,48.21,53.02,58.4,64.61],[0,5.89,10.71,16.37,20.89,26.33,31.38,36.43,41.77,46.67,53.41],[0,5.57,9.98,15.2,19.5,23.8,28.34,33.13,37.43,41.85,47.59],[0,4.53,8.83,13.52,17.82,22.56,26.86,31.38,35.91,41.26,46.61],[0,4.57,8.87,13.17,17.47,21.77,26.07,31.02,36.12,40.44,45.41],[0,5.26,9.56,14.32,18.69,22.99,28.13,33.47,38.21,42.75,48.22],[0,4.71,9.01,13.31,17.75,22.62,26.92,31.29,35.59,40.22,45.92],[0,4.77,9.39,15.55,19.85,25.01,29.31,33.83,38.12,44.44,50.03],[0,5.48,10.19,15.31,20.72,27.48,32.75,37.54,42.7,47.23,51.53,56.29,61.8],[0,5.39,9.7,14.14,18.81,23.68,28.41,33.73,38.49,44.12,48.88,53.54,59.42]];E.forEach((e,i)=>e.total=VO[i].at(-1));
const film=(n,T)=>{const b=VO[n];let k=0;while(k<b.length-2&&T>=b[k+1])k++;return(k+Math.min(.9999,(T-b[k])/(b[k+1]-b[k])))*F.LEN/2};
let mute=false;const SPK='<path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/>',ON=SPK+'<path d="M16 8.500q3 3.500 0 7M18.500 6q5 6 0 12"/>',OFF=SPK+'<path d="M16.500 9.500l5 5M21.500 9.500l-5 5"/>';
const css=document.createElement("style");css.textContent=`
.sk{container-type:inline-size;font:17px/1.7 Anuphan,"Noto Sans Thai",inherit,sans-serif;color:#2b2219;text-align:left}
.sk *{box-sizing:border-box;min-width:0}.sk p{margin:0;font-size:inherit;line-height:1.7}.sk h3{font-family:Trirong,"Noto Serif Thai",serif;margin:0;line-height:1.4;color:#a8401f;font-size:21px}
.sk canvas{position:static;inset:auto;display:block;touch-action:auto;width:100%;height:auto;margin:0;border-radius:0}.sk button,article .sk button{font:inherit;cursor:pointer;width:auto;display:block;margin:0;color:inherit;text-align:left}
.sk :focus-visible{outline:3px solid #d9831f;outline-offset:2px}
.skGrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,240px),1fr));gap:20px 16px;margin-top:14px}
article .sk .ep,.sk .ep{align-self:start;width:100%;border:0;background:none;padding:0;min-height:0;border-radius:12px}.sk .ep span.pic{display:block;position:relative;border-radius:12px;overflow:hidden;background:#d8c08e}
.sk .ep i{position:absolute;left:10px;bottom:10px;font-style:normal;font-size:13px;font-weight:700;background:#0d2b26e6;color:#fff3d8;padding:3px 11px;border-radius:14px}
.sk .ep b{display:block;margin-top:8px;font:600 19px/1.4 Trirong,serif;color:#123a33}.sk .ep em{display:block;font-style:normal;font-size:15px;line-height:1.55;color:#5a4a38;margin:0}
.skStage{background:#123a33;color:#fff3d8;border-radius:14px;padding:10px 12px 12px;scroll-margin-top:10px}.skScreen{position:relative;border-radius:10px;overflow:hidden;background:#000}
article .sk .big,.sk .big{position:absolute;inset:0;width:100%;height:100%;border:0;border-radius:0;background:#0b241f55;display:grid;place-content:center;justify-items:center;gap:8px;color:#fff;font-weight:700;padding:0}.big svg{width:68px;height:68px}.sk .play .big{display:none}
.skSub{min-height:96px;padding:10px 2px 4px}.skSub b{display:block;font-size:14px;color:#f0b24a}
.skBar{display:flex;align-items:center;gap:10px}article .sk .skBar button,.sk .skBar button{flex:none;width:46px;height:46px;min-height:0;padding:0;border-radius:50%;border:0;background:#f0b24a;color:#123a33;display:grid;place-content:center}article .sk .skBar .q,.sk .skBar .q{background:#1d5347;color:#fff3d8}
.skBar svg{width:21px;height:21px}.skBar input{flex:1;height:44px;margin:0;accent-color:#f0b24a}.skBar span{font-size:13px;font-variant-numeric:tabular-nums}
.beat{display:grid;gap:10px;padding:20px 0;border-top:2px solid #e2c793}.beat:first-child{border:0}.beat figure{margin:0;border-radius:12px;overflow:hidden;background:#d8c08e}.sk .fact{margin-top:8px;padding:9px 13px;background:#fbe3ae;border-radius:10px}
article .sk .go,.sk .go{margin-top:10px;min-height:44px;border:0;border-radius:22px;padding:7px 18px;background:#123a33;color:#fff3d8;font-weight:500}
@container(min-width:700px){.beat{grid-template-columns:5fr 6fr;gap:26px;align-items:center}.beat:nth-child(even) figure{order:2}}
article .sk .back,.sk .back{border:0;background:none;padding:6px 0;min-height:44px;color:#7a4a1f;font-weight:500}
.sk details{margin:8px 0 18px;background:none;padding:0}.sk summary{display:inline-block;padding:8px 18px;border:1.5px solid #b57a44;border-radius:22px;color:#7a4a1f;cursor:pointer;font-size:15px}.sk details div{margin-top:10px;padding:13px 15px;background:#f6dfae;border-radius:12px;font-size:15px}.sk details p+p{margin-top:8px}.sk a{color:#a8401f}
.sk .teach{margin:6px 0 20px;padding:18px 16px;border-radius:14px;background:#e4ecd2;color:#1f3a2c}.teach h3{margin-bottom:6px}.teach>b{display:block;margin:14px 0 4px;color:#123a33}.sk .teach ul{margin:0;padding-left:22px}.sk .teach li{margin:2px 0}.sk .teach dl{margin:0}.teach dt{font-weight:700}.sk .teach dd{margin:0 0 7px}.sk .teach details{margin:0 0 8px;background:#fffaf0;border-radius:12px}.sk .teach summary{display:block;border:0;border-radius:12px;color:#1f3a2c;padding:11px 14px;font-size:16px}.sk .teach details div{margin:0;background:none;padding:0 14px 13px;font-size:16px}.sk .next{border-top:2px solid #e2c793;padding-top:18px}.sk .next>p{font-weight:700;margin-bottom:8px}`;
document.head.append(css);
const mm=s=>Math.floor(s/60)+":"+String(Math.floor(s%60)).padStart(2,"0"),calm=()=>matchMedia("(prefers-reduced-motion:reduce)").matches;
let stop=()=>{};
function still(box){const io=new IntersectionObserver(l=>l.forEach(e=>{if(!e.isIntersecting)return;io.unobserve(e.target);const c=e.target,g=c.getContext("2d");g.scale(c.width/F.W,c.height/F.H);const[a,b]=c.dataset.p.split("/");b===undefined?E[a].cover(g):E[a].scenes[b].paint(g,6.4)}),{rootMargin:"400px"});box.querySelectorAll("canvas[data-p]").forEach(c=>io.observe(c))}
const card=i=>`<button type="button" class="ep" data-ep="${i}"><span class="pic"><canvas width="640" height="360" data-p="${i}" aria-hidden="true"></canvas><i>ตอนที่ ${i+1} · ${mm(E[i].total)}</i></span><b>${E[i].title}</b><em>${E[i].blurb}</em></button>`;
function mount(el,o={}){
stop();const root=document.createElement("div");root.className="sk";el.replaceChildren(root);
const top=()=>{const s=root.closest("article,dialog");if(s){s.scrollTop=0;const d=s.closest("dialog");if(d)d.scrollTop=0}else scrollTo(0,0)};
function list(){stop();root.innerHTML=`<p>กดดูเรื่องไหนก่อนก็ได้</p><div class="skGrid">${E.map((_,i)=>card(i)).join("")}</div>`;still(root);o.title?.("เรื่องเล่าสุโขทัย")}
function open(n){stop();const e=E[n];o.title?.(e.title);
root.innerHTML=`<button type="button" class="back">‹ เรื่องทั้งหมด</button><div class="skStage"><div class="skScreen"><canvas class="film" role="img" aria-label="วิดีโอเรื่อง${e.title}"></canvas><button type="button" class="big"><svg viewBox="0 0 78 78" aria-hidden="true"><circle cx="39" cy="39" r="37" fill="#f0b24a"/><path d="M31 23l26 16-26 16z" fill="#123a33"/></svg><span>ดูและฟังเรื่องนี้ ${Math.round(e.total)} วินาที</span></button></div><div class="skSub"><b></b><span></span></div><div class="skBar"><button type="button" class="pl" aria-label="เล่น"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4l13 8-13 8z"/></svg></button><input type="range" min="0" max="${e.total}" step="0.1" value="0" aria-label="เลื่อนวิดีโอ"><span class="tm"></span><button type="button" class="q snd"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"></svg></button><button type="button" class="q full" aria-label="เต็มจอ"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg></button></div></div>
<div class="beats">${e.scenes.map((s,i)=>`<section class="beat"><figure><canvas width="960" height="540" data-p="${n}/${i}" role="img" aria-label="ภาพฉาก${s.name}"></canvas></figure><div><h3>${s.name}</h3><p>${s.more}</p><p class="fact">${s.fact}</p><button type="button" class="go" data-i="${i}">ดูฉากนี้ในวิดีโอ</button></div></section>`).join("")}</div>
${e.teach?`<section class="teach"><h3>เนื้อหาสอน</h3><b>เรียนแล้วควรทำได้</b><ul>${e.teach.goal.map(x=>`<li>${x}</li>`).join("")}</ul><b>คำที่ควรรู้</b><dl>${e.teach.words.map(([a,b])=>`<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl><b>คำถามชวนคุย · แตะเพื่อดูแนวตอบ</b>${e.teach.ask.map(([a,b])=>`<details><summary>${a}</summary><div>${b}</div></details>`).join("")}<b>กิจกรรมในห้อง</b><p>${e.teach.act}</p></section>`:""}
<details><summary>ดูอ้างอิง</summary><div><p><b>มีหลักฐาน:</b> ${e.real}</p><p><b>จำลองขึ้น:</b> ${e.made}</p><p>${e.who} เสียงเล่าสร้างด้วยคอมพิวเตอร์</p><p>${e.refs.map(k=>`<a href="${R[k][1]}" target="_blank" rel="noopener">${R[k][0]}</a>`).join(" · ")}</p></div></details>
<div class="next"><p>ดูต่อ</p>${card((n+1)%E.length)}</div>`;still(root);top();
const q=s=>root.querySelector(s),c=q(".film"),g=c.getContext("2d"),scr=q(".skScreen"),seek=q("input"),tm=q(".tm");c.width=Math.min(1280,Math.max(720,Math.round((root.clientWidth||400)*Math.min(2,devicePixelRatio))));c.height=Math.round(c.width*9/16);
let T=0,on=false,last=0,shown="",alive=true,wait=0,dead=false,url="";
const file="voice/e"+(n+1)+".mp3",au=new Audio();au.preload="auto";au.muted=mute;
const src=x=>{au.src=x;au.load()},at=()=>{try{if(au.readyState&&Math.abs(au.currentTime-T)>.05)au.currentTime=Math.min(T,e.total-.05)}catch{}};
const play=()=>{at();au.play()?.catch?.(()=>{})};
au.onloadedmetadata=at;au.onerror=()=>{if(au.src.startsWith("blob:")){src(file);if(on)play()}else dead=true};
// โหลดทั้งไฟล์ไว้ก่อน เลื่อนไปมาได้ทุกจุด ถ้ากดเล่นก่อนโหลดเสร็จจะเล่นจากไฟล์ตรง
fetch(file).then(x=>x.ok?x.blob():Promise.reject()).then(b=>{if(alive&&!au.src){url=URL.createObjectURL(new Blob([b],{type:"audio/mpeg"}));src(url)}}).catch(()=>{if(alive&&!au.src)src(file)});
const snd=()=>{const b=q(".snd");b.firstChild.innerHTML=mute?OFF:ON;b.setAttribute("aria-label",mute?"เปิดเสียง":"ปิดเสียง")};snd();q(".snd").onclick=()=>{au.muted=mute=!mute;snd()};
const show=()=>{g.setTransform(c.width/F.W,0,0,c.height/F.H,0,0);const r=F.frame(g,n,film(n,T)),k=r.i+"/"+r.line;if(k!==shown){shown=k;q(".skSub b").textContent=e.scenes[r.i].name;q(".skSub span").textContent=e.scenes[r.i].say[r.line]}seek.value=T;seek.setAttribute("aria-valuetext",mm(T)+" "+e.scenes[r.i].name);tm.textContent=mm(T)+" / "+mm(e.total)};
const tick=a=>{if(!on||!alive)return;const d=c.closest("dialog");if(!c.isConnected||d&&!d.open)return stop();if(a-last>=30){const d=Math.min(.12,(a-last)/1000);last=a;
if(dead)T+=d;else if(au.ended)T=e.total;else if(au.paused||au.readyState<3){wait+=d;if(wait>5){dead=true;au.pause();q(".skSub b").textContent="เปิดเสียงไม่ได้ อ่านคำบรรยายแทนได้"}}else{wait=0;T+=d;const x=au.currentTime-T;T+=Math.abs(x)>.25?x:x*.1}
if(T>=e.total){T=e.total;set(false);q(".big span").textContent="ดูอีกครั้ง";scr.classList.remove("play");return}show()}requestAnimationFrame(tick)};
const set=v=>{if(v===on)return;on=v;q(".pl path").setAttribute("d",v?"M6 4h4v16H6zM14 4h4v16h-4z":"M7 4l13 8-13 8z");q(".pl").setAttribute("aria-label",v?"หยุด":"เล่น");if(v){if(T>=e.total)T=0;if(!au.src)src(file);else if(dead&&au.error)src(file);dead=false;wait=0;play();scr.classList.add("play");last=performance.now();requestAnimationFrame(tick)}else au.pause();show()};
au.onpause=()=>{if(on&&!dead&&!au.ended&&au.readyState>2)set(false)};
q(".big").onclick=()=>set(true);q(".pl").onclick=()=>set(!on);c.onclick=()=>set(!on);seek.oninput=()=>{T=+seek.value;at();scr.classList.add("play");show()};
q(".full").onclick=()=>{try{(document.fullscreenElement?document.exitFullscreen():scr.requestFullscreen?.())?.catch?.(()=>{})}catch{}};
q(".beats").onclick=x=>{const b=x.target.closest(".go");if(b){T=VO[n][b.dataset.i*2]+.01;at();scr.classList.add("play");set(true);show();q(".skStage").scrollIntoView({behavior:calm()?"auto":"smooth"})}};
const hide=()=>document.hidden&&set(false);document.addEventListener("visibilitychange",hide);const quiet=()=>set(false);addEventListener("pause-film",quiet);
stop=()=>{alive=on=false;au.onpause=au.onerror=null;au.pause();if(url)URL.revokeObjectURL(url);document.removeEventListener("visibilitychange",hide);removeEventListener("pause-film",quiet);stop=()=>{}};
T=3;show();T=0;seek.value=0;tm.textContent="0:00 / "+mm(e.total)}
root.addEventListener("click",x=>{const b=x.target.closest("[data-ep]");if(b)open(+b.dataset.ep);else if(x.target.closest(".back"))list()});
o.ep===undefined?list():open(o.ep)}
window.STORIES={mount};
})();
