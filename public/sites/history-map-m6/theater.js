// The landscape is a painted background. The foreground, props, joints and timing are drawn live.
const theater=(()=>{
const cv=$('scenePic'),c=cv.getContext('2d'),ink='#392823',skin='#ffdbb2',gold='#ffce56',blue='#3e6588',coal='#263547',red='#d86646',paper='#fff4d7'
const {PI,sin,cos,abs}=Math,tau=PI*2
let t=0,b=0,year=0
function group(x,y,s=1,r=0,flip=1){c.save();c.translate(x,y);c.scale(s*flip,s);c.rotate(r)}
function end(){c.restore()}
function paint(p,f,line=ink,w=3){if(f){c.fillStyle=f;c.fill(p)}if(line){c.lineWidth=w;c.strokeStyle=line;c.stroke(p)}}
function path(d,...s){paint(new Path2D(d),...s)}
function box(x,y,w,h,f,r=4,l=ink,z=3){let p=new Path2D;p.roundRect(x,y,w,h,r);paint(p,f,l,z)}
function oval(x,y,w,h,f,l=ink,z=3){let p=new Path2D;p.ellipse(x,y,w,h,0,0,tau);paint(p,f,l,z)}
function line(x,y,a,d,l=ink,w=3){c.beginPath();c.moveTo(x,y);c.lineTo(a,d);c.strokeStyle=l;c.lineWidth=w;c.stroke()}
// Browser layout shapes Thai text. Match each label to its prop's live canvas transform.
const labels=$('sceneLabels'),pool=[]
let used=0
function textAt(s,x,y,size=24,color=ink){
 let node=pool[used]
 if(!node){
  node=document.createElement('span')
  labels.append(node)
  pool.push(node)
 }
 used++
 if(node.hidden)node.hidden=false
 if(node.textContent!==s)node.textContent=s
 const m=c.getTransform().translate(x,y)
 const style=node.style
 style.left=(100*m.e/cv.width)+'%'
 style.top=(100*m.f/cv.height)+'%'
 style.fontSize=(100*size*Math.hypot(m.a,m.b)/cv.width)+'cqw'
 style.color=color
 style.transform='translate(-50%,-50%) rotate('+Math.atan2(m.b,m.a)+'rad)'
}
function shadow(x,y,w,h=10){oval(x,y,w,h,'#271b204d',null)}
function limb(x,y,x2,y2,color,w=13){line(x,y,x2,y2,ink,w+5);line(x,y,x2,y2,color,w)}
function wheel(x,y,r,spin){
 group(x,y,r/36,spin);oval(0,0,36,36,'#30313a');oval(0,0,27,27,'#ba9868');oval(0,0,23,23,coal)
 for(let i=0;i<12;i++){c.rotate(PI/6);line(0,0,0,23,'#f8d890',3)}
 oval(0,0,8,8,gold);end()
}
function hat(x,y,r){group(x,y,1,r);box(-27,-21,53,23,'#a57841',9);box(-26,-7,52,8,'#663e2d');oval(0,1,35,5,'#e0ad6d');end()}
function head(style,color,phase,joy=false){
 const teacher=style==='name',lady=style==='lady'||style==='duchess'
 const hair=teacher?'#251f24':lady?'#653929':style==='duke'?'#89705b':'#48332d'
 if(lady)oval(-12,0,36,36,hair)
 oval(0,2,35,33,skin);oval(-34,6,6,9,skin);oval(34,6,6,9,skin)
 oval(-20,14,7,5,'#ed9b83',null);oval(22,14,7,5,'#ed9b83',null)
 path('M-35 4Q-48 -26 -25 -33Q-10 -46 13 -35Q42 -32 36 4L28 -7L19 -20L22 -10Q8 -11 2 -24Q-7 -10 -24 -10L-24 -16Z',hair)
 if(teacher){
 path('M-29 -23Q-21 -35 -11 -32M2 -32L13 -23M13 -30L23 -20',null,'#75645b',2)
 line(-34,-3,34,-3,ink,4)
 for(let x of [-16,16]){box(x-14,-9,28,21,'#2e2928',9);line(x-8,-5,x,-5,'#81716a',2)}
 }else{
 for(let x of [-13,15]){
  if((t+phase)%3.5<.13||joy)path('M'+(x-4)+' 5q4 -6 8 0',null,ink,3)
  else oval(x,3,3.6,4.6,ink,null)
  if(!joy)line(x-5,-6,x+5,-6+(x>0?3:-3),ink,2)
 }
 }
 if(style==='duke'||style==='clerk')path('M0 11Q-9 6 -19 15Q-8 22 0 15Q12 22 19 14Q8 8 0 11','#695444')
 else path(teacher||joy?'M-6 17Q0 23 7 17':'M-4 20Q0 16 5 20',null,ink,2.7)
 if(style==='duke'||style==='driver'){box(-35,-39,68,27,coal,8);box(-35,-22,70,6,gold);oval(6,-15,35,5,ink);oval(4,-29,5,6,gold)
 if(style==='duke')path('M-6 -39Q-15 -72 -36 -56Q-31 -80 0 -70Q22 -66 6 -39Z',paper)}
 if(style==='duchess'){oval(0,-33,32,24,paper);oval(0,-24,49,8,paper);oval(21,-34,10,9,'#ed9278')}
 if(style==='cap'){oval(-1,-28,36,15,color);oval(10,-18,34,5,'#75442e')}
 if(style==='lady')path('M-34 -3 Q-34 -47 8 -40Q34 -38 36 -7Q-1 -25 -34 -3L-39 9L-48 3Z',color)
}
function person(x,y,s,style,color,action='',ph=0,dir=1){
 const teacher=style==='name',walk=['walk','carry','case','push'].includes(action),cycle=t*5.5+ph,leg=walk?sin(cycle):0,joy=action==='cheer'
 group(x,y,s,0,dir);shadow(0,0,36,6)
 for(let side of [-1,1]){
 let k=leg*side,dx=side*8+k*15,dy=-6-(walk?Math.max(0,side*cos(cycle))*8:0)
 limb(side*8,-39,side*9+7*k+3,-24,teacher?'#a98557':coal,11)
 limb(side*9+7*k+3,-24,dx,dy,teacher?'#b39162':coal,10);box(dx-6,dy-4,17,9,'#483329',4)
 }
 group(0,-(walk?abs(leg)*3:joy?Math.max(0,sin(cycle))*9:1.3*sin(t*2+ph)))
 path('M-24 -31L-20 -72Q0 -82 20 -72L25 -31Z',color)
 if(teacher){
 box(-23,-45,46,6,'#685135',1);box(-5,-45,10,6,gold,1)
 for(let i of [-1,1]){box(15*i-8,-74,16,6,gold,2);box(10*i-6,-60,12,9,'#d8bc91',1,ink,1.6)}
 }else if(style==='clerk'){path('M-12 -72L0 -44L12 -72Z',paper);path('M-4 -69L4 -69L0 -52Z',red)}
 else{line(0,-67,0,-32,ink,1.5);for(let k=0;k<3;k++)oval(4,-63+k*11,1.8,1.8,gold,null)}
 group(0,-104,teacher?1.15:1,.04*sin(cycle)+(teacher?.11*sin(2*t):0))
 head(style,color,ph,joy);end()
 for(let side of [-1,1]){
  let hx=side*(25+leg*13),hy=-36
  if(joy||action==='wave'&&side===1){hx=side*(45+8*sin(cycle));hy=-97+6*sin(cycle)}
  if(action==='carry'){hx=side*18;hy=-53}
  if(action==='sign'&&side===1){hx=51+sin(5*t)*18;hy=-42+cos(t*9)*5}
  if(action==='push'){hx=43+side*10;hy=-53}
  if(action==='hold'){hx=side*23;hy=-70+sin(t*3)*2}
  limb(side*20,-67,hx,hy,color,12);oval(hx,hy,7,7,skin)
  if(action==='case'&&side===1){box(hx-9,hy+4,18,13,'#84502a');box(hx-22,hy+10,46,32,'#ad6735');box(hx-5,hy+12,9,8,gold)}
  if(action==='sign'&&side===1){line(hx-5,hy+11,hx+10,hy-17,ink,4);path('M'+(hx+6)+' '+(hy-11)+'q1 -25 22 -28q1 24 -22 28',paper)}
 }
 if(action==='carry'){box(-21,-61,42,18,'#c5674c',2);line(-15,-57,10,-57,'#f4a76d',2)}
 if(action==='hold'){group(0,-61+sin(t*3)*2,1,.18*sin(3*t));box(-28,-16,56,39,paper);line(-10,-14,-10,22,'#a27852',1);line(10,-14,10,22,'#a27852',1);path('M-25 6L-6 -7L6 10L25 -7',null,red,3);end()}
 end();end()
}
function cameo(){
 let x=[775,86,803,72,119,802][year],y=[416,420,405,415,455,455][year],s=.79
 const cheering=year===5&&(b===4||b===3&&t>3.5),a=(t+1)%9,jump=cheering?Math.max(0,sin(t*4))*13:0
 group(x,y-jump,s)
 const drift=year===0&&b<2?Math.max(0,sin(a/9*PI))**3:0
 person(-drift*53,0,1,'name','#dabe95',cheering?'cheer':year===1||year===4||year===5?'hold':year===0||year===2?'wave':'carry',0,year===0||year===2?-1:1)
 if(year===0&&b<2)hat(-drift*83,-144-drift*60,drift*4)
 if(year===1||year===4){let u=sin(t*3);textAt(a>5?'?':'!',51,-131+u*6,36,paper)}
 if(year===2){group(-55,-110+sin(t*3)*6,.88,.15*sin(t*4));box(-22,-19,45,37,paper);line(-14,-7,12,-7,ink);line(-14,2,9,2,ink);end()}
 if(year===3&&b===0)box(-25,-169-abs(sin(t*3))*5,50,20,'#c76843',3)
 if(cheering){group(0,-172+sin(4*t)*14,1,.17*sin(4*t));box(-46,-19,92,48,'#ffe288');textAt('เย้!',0,5,28);end()}
 end()
}
function car(){
 let x=-280+((t*72+535)%1460)
 group(x,450,1,0);shadow(0,4,245,16)
 group(0,1.8*sin(t*8))
 box(-204,-128,294,69,'#803833',20)
 person(-147,-39,1.04,'duke','#8fbed4','',0);person(-58,-39,1,'duchess',paper,'',2);person(62,-39,.92,'driver',coal,'',1)
 line(92,-97,121,-126,ink,6);line(116,-137,127,-113,ink,7)
 path('M-236 -126H-182L-155 -107H-18L-6 -122H12L22 -103H111L122 -134H151L158 -111H220Q236 -105 237 -79V-46H-211Z','#263748',ink,5)
 line(-218,-98,216,-98,'#db9a46',5);box(-131,-95,110,49,'#293a49',8,gold,2);box(-48,-88,19,6,gold)
 box(123,-170,25,60,'#a9dee198',3,'#e1b66e',5);box(214,-115,21,69,'#af803f',6)
 for(let i=0;i<6;i++)line(150+i*9,-92,150+i*9,-68,'#0e1721',4)
 box(-246,-48,501,13,'#deb161',6);oval(228,-98,15,17,'#ffe38c');oval(233,-100,6,10,paper,null)
 for(let i of [-166,163]){group(i,0);path('M-54 -45Q0 -124 54 -45',null,ink,18);path('M-54 -45Q0 -124 54 -45',null,'#51616b',9);end()}
 end()
 for(let i of [-166,163])wheel(i,-36,41,t*72/41)
 end()
}
function train(){
 line(0,460,900,460,ink,7)
 group(966-((t*128+311)%1920),429,1)
 for(let i=0;i<2;i++){
 let x=185+291*i;box(x,-132,288,137,'#567164',6);box(x-7,-136,298,12,coal)
 for(let k=0;k<5;k++)box(x+13+k*54,-110,42,55,'#ffe3a4')
 for(let k of [41,235])wheel(x+k,7,24,-t*5)
 }
 box(-157,-99,276,92,coal,26);box(34,-161,133,162,'#344e49');box(26,-172,154,17,ink);box(57,-138,79,61,'#fbdd95')
 box(-118,-156,41,64,coal);box(-126,-165,58,18,red);box(-175,-30,350,25,red)
 oval(-151,-70,16,20,gold)
 for(let x of [-110,-37,36,109])wheel(x,0,32,-t*4)
 for(let i=0;i<10;i++){let v=(t*.4+i/10)%1;c.globalAlpha=.78*(1-v);oval(-99+v*256,-178-v*105+sin(v*9)*13,21+v*40,19+v*32,'#fff9e3',null)}
 end()
}
function plane(x,y,s,dir=1,passenger=false){
 group(x,y,s,-.06,dir)
 path('M-38 -5L-103 -65L-61 -67L38 -7Z','#758590')
 path('M-141 -6L-159 -46L-134 -46L-104 -16L83 -19Q119 -17 131 -6Q151 10 116 15L-79 12Z',passenger?'#e4e1c7':'#536170')
 box(89,-14,23,11,'#9fc8ce',3);for(let i=0;i<9;i++)box(-90+i*18,-9,9,9,'#142938',3,null)
 path('M-11 5L-113 53L-71 60L54 6Z',passenger?'#bfc4b5':'#425162')
 box(32,-1,40,19,coal,7);oval(72,9,4,3+abs(sin(t*30))*33,'#e8e6d994',null)
 end()
}
function ship(x,y,s,dir,navy){
 group(x,y+3*sin(t*2),s,sin(t)*.017,dir)
 let color=navy?'#7e91a3':'#c05538'
 line(-92,-50,-92,-145,ink,4);line(-92,-144,-161,-35,ink,2);line(-92,-144,127,-47,ink,2)
 box(-135,-90,106,62,paper,2);box(-110,-120,72,30,color,2)
 for(let k=0;k<5;k++)box(-123+17*k,-80,10,12,coal,2)
 if(navy){box(-21,-72,92,33,color);box(89,-69,39,22,color);line(119,-62,168,-74,ink,6)}
 else{box(-9,-82,104,43,'#b39b66');line(104,-44,104,-127,ink,5);line(104,-127,50,-79,ink);line(104,-127,156,-43,ink)}
 path('M-186 -48H64L170 -61L202 -62L156 -1H-154Z',navy?'#6b8299':'#2c4056')
 line(-161,-11,159,-11,color,9)
 for(let j=0;j<9;j++)oval(-132+j*32,-31,4,4,paper)
 for(let j=0;j<9;j++){let u=(t*.62+j/9)%1;line(190-u*510,sin(j*4)*7,160-u*510,sin(j*4)*7,'#f4fcffbf',3)}
 end()
}
function envelope(x,y,s,r){
 group(x,y,s,r);box(-61,-36,122,72,paper,4);path('M-60 -33L0 9L60 -33M-59 34L-16 -1M59 34L17 -1',null,'#9d7553');oval(0,6,11,11,'#cd5840');end()
}
function documentProp(x,y,s,memo){
 group(x,y+sin(t*2)*6,s,.04*sin(t*1.4))
 box(-120,-114,252,235,'#65423164',8,null);box(-128,-125,255,238,paper,8,'#6d472f',5)
 textAt(memo,0,-78,29)
 for(let i=0;i<4;i++)line(-93,-34+i*26,-93+(i===3?93:180)*Math.min(1,(t%6)*3/(i+1)),-34+i*26,'#a88f70',7)
 oval(76,64,29,29,red);oval(76,64,21,21,'#b73827','#f89d66');end()
}
function treaty(){
 for(let i=0;i<6;i++)person(194+i*108,342,.96,'clerk',i%2?coal:'#635449','',i)
 box(132,327,665,151,'#764124',13);box(125,316,677,42,'#bc8244',11)
 for(let i of [179,680])box(i,369,75,115,'#93532f',9)
 group(448,340,1.32);person(0,0,1.08,'clerk','#354962','',1);end()
 path('M238 310H674L784 417H120Z','#a76739',ink,4);box(118,415,670,35,'#77442c')
 path('M382 321H577L622 404H324Z',paper)
 for(let i=0;i<3;i++)line(387,332+i*12,501,332+i*12,'#b09b7b',3)
 for(let i=0;i<38;i++)line(429+i*3,383+sin(i)*6,432+i*3,383+sin(i+1)*6,'#3b4b72',2)
 const hx=483+sin(t*3)*46,hy=365+sin(t*8)*6
 limb(485,280,542,318,coal,31);limb(542,318,hx,hy,coal,27);oval(hx,hy,15,15,skin)
 line(hx-6,hy+15,hx+49,hy-81,ink,7);line(hx+9,hy-12,hx+12,hy-18,gold,6)
 box(261,341,46,43,coal,8);box(269,331,31,10,gold)
 if(b===2||b===4)documentProp(661,233,.87,b===2?'100,000':'1929')
 for(let i=0;i<18;i++){let x=(i*117+33)%910,y=(i*191+t*16)%280
 c.globalAlpha=.48+.4*sin(i+t*3);line(x-6,y,x+6,y,paper,2);line(x,y-6,x,y+6,paper,2)}
 c.globalAlpha=1
}
function street(){
 if(b<2)cameo()
 if(b<3){for(let i=0;i<3;i++)person(285+i*105,405,.85,i===1?'lady':'cap',[blue,'#ad6250','#8e9370'][i],i===1?'wave':'',i)
 if(b===2){for(let i=0;i<3;i++)envelope(((t*108+350*i)%1100)-100,162+40*sin(t+i),.83,.13*sin(t*3+i));documentProp(437,296,.98,'48 ชั่วโมง')}
 else car()
 }else train()
}
function refugees(){
 for(let i=0;i<3;i++)plane(1070-(t*104+270*i+270)%1330,90+48*sin(i*2+.2*t),.45+i*.13,-1)
 for(let j=0;j<2;j++)for(let k=0;k<9;k++){
 let a=(k/9+t*.125)%1;c.globalAlpha=(1-a)*.38;oval(486+j*275+105*a,288-j*13-153*a,12+42*a,19+38*a,'#5a4e58',null)
 }
 c.globalAlpha=1
 if(b===1){documentProp(456,273,1.24,'23 • VIII • 1939');return}
 for(let i=0;i<4;i++)person((t*36+125*i+99)%1040-75,385,.69,i%2?'cap':'lady',i%2?blue:'#a9775b','walk',i)
 let x=1130-(t*52+553)%1500
 person(x+142,463,1.47,'cap','#8f7954','case',.9,-1);person(x+23,470,.94,'cap','#7597a8','walk',2,-1);person(x-89,465,1.39,'lady','#ac5841','case',0,-1)
}
function rebuild(){
 for(let i=0;i<15;i++)box(680+i%5*40+Math.floor(i/5)*9,420-Math.floor(i/5)*22,39,22,i%2?'#bd6750':'#a25139')
 const signs=b===1||b===2
 if(signs){
  const tags=b===1?['สหรัฐฯ','อังกฤษ','ฝรั่งเศส','โซเวียต']:['ตะวันตก','โซเวียต']
  const w=b===1?192:234
  tags.forEach((n,i)=>{
   const x=450+(i-(tags.length-1)/2)*(w+22),y=192+sin(t*1.8+i)*8
   line(x,y,x,364,ink,6)
   box(x-w/2,y-37,w,74,i===tags.length-1?'#ffae8c':'#b0dcff',12,ink,4)
   textAt(n,x,y,b===1?36:38)
  })
 }
 // Walkers pass in front of the signposts, below the lettering.
 for(let i=0;i<2;i++)person(850-((t*53+205*i+150)%1020),393,.82,'lady',i?blue:'#96754e','carry',i,-1)
 if(b>=3)plane(-177+((t*118+435)%1290),112+sin(t*.6)*29,.95,1,true)
 if(!signs){
 let x=-260+((t*61+494)%1320)
 person(x,458,1.38,'cap','#65827b','push');line(x+38,383,x+208,415,ink,8)
 for(let i=0;i<6;i++)box(x+83+i%3*45,363-Math.floor(i/3)*23,43,23,'#c77556')
 group(x,0);path('M69 374H232L195 421H106Z','#637584');end();wheel(x+189,429,30,t*2)
 }
}
function water(){
 for(let i=0;i<42;i++){let x=237+(i*139+t*29)%650,y=278+(i*73)%107;line(x,y,x+11+9*sin(t*2+i),y,'#fffce59c',2)}
 ship(762-((t*11+53)%340),311,.55,-1,false)
 ship(323+((t*16+21)%372),378,.86,1,true)
 if(b===1)plane(-109+(t*148+300)%1240,111+17*sin(t*.5),.87)
 if(b===3){envelope(394+149*sin(t),157,.83,sin(t)*.19);envelope(560-160*sin(t),86,.8,-sin(t)*.15)}
 if(b===4)documentProp(512,191,.9,'1963')
}
function border(){
 const open=b===4?1:b===3?Math.min(1,t/3.5):0
 
 for(let side of [0,1])for(let k=0;k<4;k++){let x=side?623+k*79:-26+k*79
 box(x,219,78,189,'#a29b96',2,'#554f51');box(x-3,208,85,20,'#d3cab9',4)
 group(x+40,311,.83,.2*sin(k));oval(0,0,30,30,null,k%2?'#83425a':'#436991',8);path('M0 -30V30M-25 18L0 -5L25 18',null,k%2?'#83425a':'#436991',7);end()}
 for(let i=0;i<7;i++)person(310+i*44,377,.65,i%2?'cap':'lady',[red,'#e2af53',blue,'#61968c'][i%4],open?'cheer':'',i)
 group(273,294,1,-open*1.35);box(0,-11,355,22,paper,5);for(let k=0;k<6;k++)box(14+k*59,-10,27,20,red,2,null);end()
 box(245,265,51,153,'#df8258',9);oval(271,293,14,14,gold)
 const dx=open?Math.min(1,Math.max(0,(t-2)/3)):0
 for(let i=0;i<4;i++)person(316+i*87+dx*74,454+i%2*13,1.16,i%2?'lady':'cap',['#cf7646','#458ca2','#8c5777','#d29a42'][i],open?'cheer':i===1?'wave':'',i)
 if(open)for(let i=0;i<64;i++){group((i*163+sin(t*2+i)*20)%905,(i*79+75*t)%485,1,t*4+i);box(-4,-7,8,14,[gold,red,paper,'#86d7ff'][i%4],1,null);end()}
}
const plate=new Image();plate.src='stages.png'
const frame=document.createElement('canvas');frame.width=1080;frame.height=600
let prev=-1
function paintScene(n,k,seconds){
 year=n;b=k;t=seconds;used=0
 c.setTransform(1.2,0,0,1.2,0,0);c.lineJoin='round';c.lineCap='round'
 if(plate.naturalWidth){
  const backdrop=n===5&&k===0?6:n
  if(prev!==backdrop){
   const sw=plate.naturalWidth/2,sh=plate.naturalHeight/3
   const crop=backdrop===6?.81:1
   frame.getContext('2d').drawImage(plate,(n%2)*sw+3,Math.floor(n/2)*sh+3+(sh-6)*(1-crop),(sw-6)*crop,(sh-6)*crop,0,0,1080,600);prev=backdrop
  }
  c.drawImage(frame,0,0,900,500)
 }else{c.fillStyle='#e9c894';c.fillRect(0,0,900,500)}
 ;[street,treaty,refugees,rebuild,water,border][n]()
 if(year!==0||b>=2)cameo()
 for(let i=used;i<pool.length;i++)pool[i].hidden=true
}
return paintScene
})()
