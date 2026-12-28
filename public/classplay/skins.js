// Original, layered chibi characters, drawn in the coordinate system of battle.js.
const masterLooks=[
 ['ราชองครักษ์','#fffaf3','#1b2e58','#ffce51','#3867c4'],
 ['จอมเวทดารา','#542e92','#24204d','#ffdf68','#ca92ff'],
 ['เกราะเพลิง','#c43d30','#5a202d','#ffbc2d','#ff8044'],
 ['มังกรวารี','#14766e','#103a57','#aaffef','#24dbcb']
]
const teamLooks=[
 ['อัศวินดาว','#2875da','#ff4f40','#ffc935','#6fc7ff'],
 ['นินจาเงา','#372662','#9652ee','#bafcff','#af87ff'],
 ['เทพอัคคี','#bd3121','#482e3e','#ffca39','#ff813b'],
 ['ผู้พิทักษ์ป่า','#138477','#39d4be','#fff49a','#69ffd5']
]
function studentArt(i=0){
 const [,suit,cape,metal,glow]=teamLooks[i]||teamLooks[0]
 let figure=duelHero.replaceAll('#2875da',suit).replaceAll('#ff4f40',cape).replaceAll('#ffc935',metal).replaceAll('#6fc7ff',glow)
 const hats=['',
 path('M-56 -188Q4 -218 62 -191L57 -171Q-7 -183 -50 -166Z',suit)+box(-23,-201,55,24,7,'#cfe6ff')+path('M-6 -188l8 -6l8 6l-8 5Z',cape,ink,2.8)+path('M-37 -139Q4 -151 60 -140Q48 -106 5 -111Q-21 -114 -37 -139Z',suit),
 path('M-49 -178L-74 -229L-33 -207L-15 -251L4 -208L39 -238L43 -195L5 -175L-9 -201Z',metal)+path('M-26 -198L-16 -223L-2 -199L-14 -183Z',cape)+sparkle(105,-194,.75,metal),
 path('M-40 -187Q-113 -197 -95 -245Q-55 -239 -40 -187Z',cape)+path('M-42 -191l-36 -33','none',ink,3)+path('M-70 -189Q-22 -255 44 -189L-12 -202Z',suit)+star(-33,-184,.64,metal)]
 return figure+(hats[i]||'')
}
function masterArt(idx=0){
 const [,coat,shade,gold,accent]=masterLooks[idx]||masterLooks[0]
 const skin='#ffccaa',hair='#24212b'
 const cape=duelGroup('duel-cloth',path('M-42 -119C46 -155 66 -93 88 -82Q119 -67 148 -77L129 -41L146 -22Q76 10 12 -36L-53 -37Z',shade)+path('M31 -75Q77 -14 130 -37','none',gold,6)+path('M66 -84Q99 -50 135 -67','none',accent,4))
 const feet=path('M-45 -62L-52 -13L-18 -12L-6 -37L9 -10L45 -15L34 -69Z',shade)+
 path('M-52 -29L-16 -22L-21 -2H-70Q-75 -12 -55 -18ZM8 -24L42 -31L57 -14Q72 -2 46 -2H12Z','#302a39')+
 path('M-52 -23l30 5M14 -17l30 -7','none',gold,4)
 const epaulet=(x,y,a)=>g(x,y,.94,box(-24,-10,48,19,7,shade)+path('M-17 1H17','none',gold,4)+[-13,0,13].map(n=>dot(n,-1,4.8,gold,1.7)).join(''),a)
 const jacket=path('M-49 -118Q-65 -116 -84 -86L-66 -67L-42 -83L-48 -41L-7 -38L-2 -44L7 -38L47 -42L35 -86L57 -63L80 -82Q68 -112 48 -119L22 -127H-20Z',coat)+
 path('M-44 -54L41 -55L43 -44L-46 -42Z',shade,ink,3)+box(-18,-57,22,16,3,gold)+path('M-9 -112V-61','none',shade,2.5)+
 [-97,-81,-66].map(y=>dot(-9,y,5,gold,2.1)).join('')+
 path('M-29 -124L-29 -108L-10 -104L-6 -110L-1 -104L22 -108L22 -125Z',coat,ink,3)+
 dot(-19,-112,3.5,gold,1.5)+dot(9,-112,3.5,gold,1.5)+
 epaulet(-49,-111,-21)+epaulet(48,-111,19)+
 path('M5 -92h22','none',shade,4)+dot(10,-86,4,red,1.7)+dot(19,-86,4,accent,1.7)+
 path('M50 -71l25 -22l8 12l-25 21ZM-87 -85l18 16l10 -10l-20 -17Z',gold)+dot(67,-64,12,skin,4)
 const head=g(-5,-173,1,
 dot(-69,1,11,skin,4.5,15)+dot(68,1,11,skin,4.5,15)+
 path('M-67 -27C-68 -69 54 -82 67 -31L65 7C64 39 34 62 -4 62C-48 61 -69 31 -67 -4Z',skin)+
 path('M-63 -3L-72 -40C-77 -74 -49 -83 -15 -84Q46 -89 66 -62Q82 -43 64 -1L52 -34L45 -20L26 -42L28 -26L7 -45L6 -29L-11 -48L-24 -29L-24 -41L-45 -24L-50 -33Z',hair)+
 path('M-48 -57Q-33 -71 -14 -69M-4 -70L7 -70','none','#50444a',5)+
 duelGroup('duel-eyes',dot(-34,7,8,ink,0,10.5)+dot(21,7,8,ink,0,10.5)+dot(-37,3,2.8,white)+dot(18,3,2.8,white))+
 path('M-50 -12Q-39 -17 -23 -9M9 -10Q25 -18 38 -13','none',ink,5.4)+
 dot(-47,22,10,'#fa9882',0,5)+dot(39,22,10,'#fa9882',0,5)+
 path('M-12 20q3 3 7 0','none','#bb6c52',2.6)+path('M-23 34Q-5 41 11 31','none','#793931',4))
 const crest=[
 '',g(0,-210,1,path('M-78 3Q-35 -9 -23 -43Q-1 -76 52 -56L27 -38L64 0Z',shade)+path('M-83 -6Q1 -30 82 -5Q71 15 2 7Q-67 15 -83 -6Z',coat)+star(3,-12,.72,gold)),
 path('M-56 -214L-96 -263Q-58 -257 -30 -220L-10 -256L11 -223Q51 -254 78 -258L44 -205L-8 -191Z',gold)+path('M-26 -218L-10 -241L5 -215L-9 -198Z',red),
 path('M-55 -217Q-97 -228 -88 -267Q-68 -238 -32 -236L-3 -252L23 -237Q59 -243 70 -269Q84 -227 46 -213L-7 -203Z',gold)+dot(-7,-225,12,coat,4)]
 const weapon=duelGroup('duel-punch',g(-77,-85,1,
 box(-6,-72,13,115,5,shade)+dot(0,41,8,gold,3)+
 path('M-20 -70Q-42 -93 -17 -111L0 -87L17 -111Q43 -92 18 -70L4 -57H-4Z',gold)+
 dot(0,-95,16,accent,4)+dot(-5,-101,5,white)+sparkle(-24,-117,.7,gold)+dot(-2,4,15,skin,4)+path('M-10 -1l10 1M-11 6l10 1','none','#bc7756',2.5),-18))
 const tome=g(56,-91,.62,box(-37,-45,75,90,8,shade)+box(-35,-43,70,79,6,accent)+path('M-24 -39v71','none',gold,5)+star(5,-5,.85,gold),13)
 return cape+feet+duelGroup('duel-breathe',jacket+head+crest[idx]+weapon+tome)+sparkle(101,-134,.8,gold)+sparkle(85,-166,.47,white)
}
const portrait=(boss,look)=>svg('-166 -293 332 310',dot(0,0,92,'#34204136',0,11)+(boss?masterArt(look):studentArt(look)),5.6)
function partyArt(players,me){
 const allies=players.filter(p=>p!==me).slice(0,2)
 const rear=allies.map((p,i)=>g(i?61:-67,i?-33:-26,.71,studentArt(p.look))).join('')
 return rear+g(0,6,allies.length?.94:1,studentArt(me?.look||0))
}
