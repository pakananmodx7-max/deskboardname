// Battle illustrations use the shared ClassPlay drawing primitives.
const duelGroup=(name,content)=>'<g class="'+name+'">'+content+'</g>'
const duelScene=(()=>{
 const line='#475347'
 const mountains=path('M-12 228Q85 88 185 168Q270 85 383 181Q509 73 638 182L745 149V335H-12Z','#92dba8','#46756e',3)+
 path('M-12 244Q115 187 220 211Q330 145 467 210Q616 160 750 216V338H-12Z','#71c681','#40805b',3)
 const hall=(x,y,s)=>g(x,y,s,
  path('M-71 1H71V75H-71Z','#fff0c9',line,4)+
  path('M-48 8v58M-20 8v58M20 8v58M48 8v58','none','#c47842',8)+
  path('M-85 9Q-60 -1 -41 -31L0 -61L38 -35Q64 0 87 9Z','#ffb942',line,4)+
  path('M-94 4Q-54 -21 -19 -69L0 -94L21 -66Q56 -20 94 4L92 -12L109 14H-110L-95 -12Z','#ea7350',line,4)+
  path('M-58 6L0 -56L56 6Z','#ffcf65',line,4)+
  path('M-35 6L0 -30L34 6Z','#d15736',line,3)+path('M0 -94L0 -119','none',line,5)+dot(0,-119,5,yellow,2)+
  box(-81,65,162,14,2,'#fab067'))
 const flag=(x,y,f)=>g(x,y,.9,path('M0 0v-98','none','#61412d',5)+path('M0 -95Q-28 -105 -59 -83L-39 -76L-47 -54L0 -64Z',f,line,3)+dot(0,-99,6,yellow,3))
 const bushes=(x,y,s)=>g(x,y,s,path('M-56 0Q-71 -29 -41 -33Q-40 -62 -14 -54C-5 -96 50 -78 39 -38Q66 -41 69 -9L66 0Z','#6abf49','#386839',3.4)+path('M4 -55q5 -8 13 -6M-23 -38l6 -3','none','#c8f487',5))
 const floor=path('M-10 264Q153 230 335 253Q570 230 735 260V412H-10Z','#9dde55',line,4)+
 path('M-20 346Q55 267 231 269Q360 263 510 272Q699 282 740 350Q638 396 360 397Q129 398 -20 346Z','#fdd17b','#93623e',4)+
 path('M3 337Q176 236 569 291Q685 310 714 342Q599 373 412 375Q148 388 3 337Z','#ffe19c','none')+
 Array.from({length:26},(_,i)=>{let x=(i*159+53)%662+24,y=303+(i*17+3)%60;return path('M'+x+' '+y+'l'+(6+i%4*3)+' -1','none','#e6ad59',3.7)}).join('')
 const bg='<defs><linearGradient id="daySky" x2="0" y2="1"><stop stop-color="#6fcbff"/><stop offset="1" stop-color="#d1f7ff"/></linearGradient></defs>'+
 path('M0 -26H720V283H0Z','url(#daySky)','none')+
 cloud(-23,101,.98)+cloud(244,94,.77)+cloud(459,92,.64)+cloud(657,90,1.02)+
 path('M318 121q7 -4 13 3q6 -10 14 -8M405 103q9 -3 13 5q6 -9 12 -8','none','#325d71',3)+
 mountains+hall(34,199,.75)+hall(692,184,.83)+tree(260,231,.9)+tree(464,232,1.13)+tree(296,232,.68)+tree(434,223,.55)+
 flag(97,222,'#399df3')+flag(652,225,'#ff5164')+
 path('M-9 231Q356 203 730 225V248H-9Z','#f4ce87','#805836',3)+
 Array.from({length:17},(_,i)=>box(i*46-10,214-7*Math.sin(i/5),13,52,3,'#ce9452')).join('')+
 bushes(32,270,1.1)+bushes(690,264,1.2)+bushes(303,257,.65)+bushes(408,254,.57)+floor+
 flower(24,286,.82)+flower(674,273,.94)+flower(648,267,.68,'#ff8980')+
 bushes(-12,400,.92)+bushes(732,395,.84)+flower(52,378,1.09)+flower(664,380,.91,'#ff9488')+
 path('M93 386l-7 -11M100 387l6 -13M624 385l-4 -9M632 385l5 -11','none','#47934e',4)
 const vs=g(358,189,.92,path('M-5 -60L-34 9L-9 7L-24 60L32 -13L9 -10L35 -60Z','#ffcd22',ink,4)+
 '<text x="0" y="19" text-anchor="middle" font-family="Baloo,Arial,sans-serif" font-size="64" font-weight="900" font-style="italic" stroke-width="11" paint-order="stroke" fill="#fff9ed">VS</text>',-7)
 return bg+duelGroup('duel-vs',vs)
})()
const duelHero=(()=>{
 const skin='#ffcd95',hair='#442c26',blue='#2875da',trim='#ffc935',cloth='#ff4f40'
 const boots=path('M-29 -72L-43 -23L-16 -16L5 -53L19 -22L46 -28L31 -78Z','#234f92')+
 path('M-48 -37L-16 -31L-15 -17Q-4 -15 -6 -3H-58L-57 -18L-50 -23Z','#925038')+
 path('M15 -30L44 -40L49 -21Q69 -21 66 -4H20Z','#a65e36')+
 path('M-51 -39L-14 -33L-16 -22L-54 -28ZM13 -34L44 -44L48 -34L16 -23Z',trim)
 const cape=duelGroup('duel-cloth',path('M-20 -116C-78 -122 -93 -59 -143 -71L-121 -46L-144 -34C-80 -6 -42 -68 -12 -56Z',cloth)+
 path('M-37 -91C-68 -85 -86 -46 -120 -51','none','#b82e29',6))
 const body=path('M-31 -111Q3 -128 34 -112L41 -60Q2 -44 -39 -65Z',blue)+
 path('M16 -103L24 -63M-20 -107L7 -80L18 -101','none',white,5)+
 path('M-36 -75Q3 -61 39 -73L42 -58Q5 -43 -38 -60Z','#764335')+box(3,-72,23,18,4,trim)+
 path('M30 -110L56 -92L76 -107L87 -82Q59 -56 29 -86Z',blue)+path('M56 -96L66 -100L77 -80L64 -74Z',trim)
 const blade=g(80,-99,.98,duelGroup('duel-blade',g(0,0,1,
 path('M-7 -2L-14 -79L0 -113L15 -79L7 -2Z','#ecfcff')+
 path('M0 -99L10 -79L4 -12H0Z','#6fc7ff','none')+
 path('M0 -76V-16','none','#3794ca',3.2)+
 box(-7,-5,14,40,6,'#8d5437')+dot(0,35,9,trim,4)+
 path('M-28 -21L-10 -16L0 -21L12 -15L29 -20L24 -4H-24Z',trim)+dot(0,-11,8,'#2f9bfe',3)+
 dot(-1,10,15,skin,4)+path('M-10 9l6 2M-8 16l5 1','none','#ba673e',2.4),28)))
 const scarf=path('M-47 -126L-33 -106L14 -96L42 -115L39 -129Z',cloth)+dot(12,-100,8,trim,3.2)
 const head=g(0,-160,1,
 path('M-54 -5C-60 -79 56 -70 60 -15L62 8Q72 49 12 50Q-56 48 -54 -5Z',skin)+
 path('M-45 20Q-62 13 -61 -6L-82 -11L-63 -25L-75 -46Q-44 -36 -34 -59Q-14 -87 22 -73L11 -89Q52 -86 60 -55Q78 -57 83 -42Q81 -28 60 -21L62 1L37 -22L28 -11L19 -29L-11 -8L-12 -20L-36 -2Z',hair)+
 path('M-46 -3C-70 -20 -82 16 -50 21',skin)+path('M-57 7l6 3','none','#ca7653',3)+
 path('M-54 -34Q-42 -49 -18 -54M12 -61l9 3','none','#82543b',6)+
 path('M-59 -24Q5 -50 65 -24L61 -12Q5 -31 -53 -9Z',cloth)+star(3,-29,.62,trim,5)+
 path('M-62 -22Q-89 -49 -115 -25L-102 -23L-109 -10L-65 -15ZM-63 -20Q-90 -8 -95 9L-82 6L-83 18L-55 -10Z',cloth)+dot(-62,-17,10,'#d63733',4)+
 duelGroup('duel-eyes',dot(-3,13,6.2,ink,0,10)+dot(44,10,5.6,ink,0,9)+dot(-1,9,2,white)+dot(46,7,1.8,white))+
 path('M-15 -4l17 5M35 -1l14 -8','none',ink,5.2)+
 dot(-19,25,10,'#ff8e76',0,5)+dot(51,20,6,'#ff8e76',0,4)+path('M13 26Q24 32 35 21','none',ink,4.2))
 const shield=g(-43,-70,.94,path('M0 -44Q21 -32 41 -33Q46 18 0 46Q-45 23 -42 -33Q-21 -32 0 -44Z',trim)+
 path('M0 -32Q17 -22 31 -22Q33 11 0 34Q-30 16 -31 -22Z','#3085e7',ink,3.4)+star(0,-2,.81,white),-12)
 return cape+boots+duelGroup('duel-breathe',body+scarf+head+blade+shield)
})()
const duelBoss=(()=>{
 const violet='#9760eb',dark='#6138ad',gold='#ffcf33',light='#c399ff'
 const wings=duelGroup('duel-wings',path('M-53 -123Q-117 -198 -159 -168Q-135 -149 -150 -116Q-120 -126 -119 -86Q-90 -104 -87 -76ZM57 -121Q123 -203 163 -169Q134 -144 149 -109Q115 -123 111 -80Q94 -99 78 -77Z',dark)+
 path('M75 -89Q109 -149 144 -159M-64 -88Q-109 -152 -141 -158','none','#cca5ff',5))
 const legs=path('M-60 -57Q-89 -53 -94 -13Q-94 2 -43 -2L-10 -44ZM38 -52Q86 -57 94 -17Q100 3 37 -1L9 -44Z',dark)+
 path('M-90 -4Q-87 -26 -75 -4M-68 -3Q-61 -26 -53 -4M48 -2Q52 -23 65 -3M72 -2Q76 -23 86 -4Z',white,ink,3)
 const horns=path('M-50 -168Q-99 -155 -116 -213Q-138 -136 -68 -124ZM44 -167Q102 -169 116 -224Q146 -154 62 -121Z',gold)+
 path('M-112 -156L-96 -170M95 -166l21 14','none','#d8831a',5)+path('M95 -173l11 -10','none',white,5)
 const body=path('M-90 -101Q-98 -188 -12 -193C66 -203 95 -145 95 -84C105 -10 47 -8 2 -9Q-112 -6 -90 -101Z',violet)+
 path('M-73 -44Q-49 -107 20 -73Q54 -58 49 -22Q-10 -4 -58 -26Z','#e7c8ff','none')+
 path('M-79 -137Q-65 -166 -48 -165','none',light,9)+
 path('M-58 -178L-80 -221L-40 -208L-21 -241L0 -204L38 -225L22 -184Q-25 -196 -58 -178Z',gold)+
 dot(-80,-221,6,gold,4)+dot(-21,-241,7,gold,4)+dot(38,-225,6,gold,4)+path('M-21 -218l10 11l-10 11l-10 -11Z','#ff5162',ink,3)
 const faceParts=duelGroup('duel-eyes',
 path('M-75 -135L-30 -118Q-68 -87 -75 -135ZM-5 -118L51 -142Q46 -89 -5 -118Z','#ffef93')+
 dot(-57,-120,5,ink,0,9)+dot(10,-121,5.6,ink,0,9))+
 path('M-78 -142L-30 -120M-5 -120L49 -146','none',ink,8)+
 dot(-72,-99,10,'#ff87ae',0,5)+dot(45,-102,12,'#ff87ae',0,6)+
 path('M-51 -96Q-19 -87 24 -101Q-9 -55 -51 -96Z','#692442')+
 path('M-49 -94L-40 -78L-30 -92ZM3 -93L13 -81L21 -99Z',white,ink,3.3)
 const fist=path('M-15 -26Q-30 -32 -35 -18Q-49 -6 -35 10Q-26 30 6 25Q33 18 28 -7Q22 -35 -15 -26Z',light)+
 path('M-25 -19l2 9M-11 -22l2 9M4 -19L6 -12','none',ink,3.7)
 const punch=duelGroup('duel-punch',g(-106,-66,1,path('M20 -16L31 -11L20 26L4 20Z',gold)+fist,13))
 return wings+legs+duelGroup('duel-breathe',horns+body+faceParts+punch+g(83,-60,1.1,path('M5 -18L19 -28L38 9L25 18Z',gold)+fist,-21))
})()
function duelImpact(x,y){
 return g(x,y,1,duelGroup('impact-art',
 path('M-26 -32L-23 -82L8 -44L53 -79L43 -28L88 -9L42 10L60 61L12 38L-26 84L-32 38L-84 44L-54 0L-89 -45Z',yellow,ink,5)+
 path('M-18 -11L-12 -40L4 -16L30 -37L19 -10L46 0L17 9L28 30L-5 22L-24 42L-18 14L-42 3Z',white,'none')+
 star(-85,-55,.7,white)+star(69,66,.78,white)+star(80,-64,.59,'#ff6e3b')))
}
function duelMeter(id,label,hp,max){
 return `<div class="duel-meter ${id}"><div class="duel-name"><strong>${label}</strong><span id="${id}-value">${hp}/${max}</span></div><div class="duel-health" id="${id}-bar" role="meter" aria-label="พลัง${label}" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${hp}"><div style="width:${100*hp/max}%"></div></div></div>`
}
function arena(a){
 const raid=a.raid,look=raid||a.practice
 const hero=raid?partyArt(raid.members,raid.members.find(p=>p.self)||raid.members[0]):look?studentArt(look.look):duelHero
 const foe=look?masterArt(look.skin):duelBoss
 const heroName=raid?'ทีมนักเรียน':'เรา',bossName=look?'ครูเนม':'บอส'
 const maxLives=raid?.maxLives||a.practice?.lives||3,maxHp=raid?.needed||a.maxHp||Math.min(6,a.deck.length)
 const finished=!a.hp?' won':!a.lives?' lost':''
 let stage=duelScene+dot(165,336,110,'#be803c77',0,15)+dot(550,336,119,'#be803c77',0,15)
 stage+=g(165,335,raid?.85:.94,duelGroup('duel-player',hero))+g(550,335,look?.90:.94,duelGroup('duel-monster',foe))
 stage+=duelGroup('hero-impact',duelImpact(212,227))+duelGroup('boss-impact',duelImpact(490,221))
 stage+=g(395,208,1,duelGroup('duel-slash',path('M-68 -105Q19 -81 85 89Q52 -13 -68 -105Z','#fffdf5','#ffba2e',6)))
 return `<section id="arena" class="arena${finished}" aria-label="สนามต่อสู้">${svg('0 -26 720 414',stage,5,'class="battle-world"')}${duelMeter('hero',heroName,a.lives,maxLives)}${duelMeter('boss',bossName,a.hp,maxHp)}<div class="duel-damage" aria-hidden="true">−1</div></section>`
}
function duelQuestion(a){
 const v=a.deck[a.pos]
 const top=`<div class="duel-question"><div class="row spread"><span class="duel-index">คำถามที่ ${a.done+1}</span><b id="duel-score">ตอบถูก ${a.score}</b></div><h3>${esc(v.d)}</h3></div>`
 const options=a.choices.map((label,j)=>`<button class="choice" onclick="answer(${j})"><span class="duel-letter">${'กขคง'[j]}</span><span class="flex">${esc(label)}</span></button>`).join('')
 $('board').innerHTML=arena(a)+top+'<div class="answers">'+options+'</div><div id="feedback" class="duel-result" role="status"><span>เลือกคำให้ตรงกับข้อความเพื่อโจมตีบอส</span></div>'
}
function duelStrike(a,ok){
 const id=ok?'boss':'hero',hp=ok?a.hp:a.lives,limit=ok?a.maxHp:(a.practice?.lives||3)
 const stage=$('arena'),bar=$(id+'-bar')
 stage.classList.add(ok?'hero-turn':'boss-turn')
 if(!hp)stage.classList.add(ok?'won':'lost')
 bar.setAttribute('aria-valuenow',hp)
 bar.firstElementChild.style.width=(100*hp/limit)+'%'
 $(id+'-value').textContent=hp+'/'+limit
 $('duel-score').textContent='ตอบถูก '+a.score
 const msg=ok?(hp?'โจมตีสำเร็จ!':'ปราบบอสสำเร็จ!'):'เฉลย · '+esc(a.correct)
 const box=$('feedback')
 box.classList.add(ok?'hit-right':'hit-wrong')
 box.innerHTML='<strong>'+msg+'</strong>'+elBtn(hp?'ข้อต่อไป':'ดูผลเกม','nextQuestion()','primary')
 box.querySelector('button').disabled=true
 if(stage.getBoundingClientRect().bottom<100)stage.scrollIntoView({block:'start'})
 setTimeout(()=>{
  if(game!==a||a.finished||$('arena')!==stage)return
  const button=box.querySelector('button')
  button.disabled=false
  if(box.getBoundingClientRect().bottom>window.innerHeight)box.scrollIntoView({block:'nearest',behavior:'smooth'})
 },800)
}
