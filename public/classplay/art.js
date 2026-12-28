const ink='#35261f',yellow='#ffd448',white='#fffdf3',red='#ff6945',pink='#ff88aa'
const g=(x,y,s,inner,a=0)=>`<g transform="translate(${x} ${y}) rotate(${a}) scale(${s})">${inner}</g>`
const path=(d,f='none',s='',w='')=>`<path d="${d}" fill="${f}" ${s?'stroke="'+s+'"':''} ${w?'stroke-width="'+w+'"':''}/>`
const dot=(x,y,r,f=ink,sw=0,ry=r)=>`<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${ry}" fill="${f}" stroke-width="${sw}"/>`
const box=(x,y,w,h,r,f)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}"/>`
const svg=(v,stuff,w=4,attr='')=>`<svg viewBox="${v}" fill="none" stroke="${ink}" stroke-linecap="round" stroke-linejoin="round" stroke-width="${w}" aria-hidden="true" ${attr}>${stuff}</svg>`
const face=(x,y,s=1,kind=0)=>g(x,y,s,dot(-19,4,6,'#ff947c',0,4)+dot(19,4,6,'#ff947c',0,4)+(kind===1?path('M-16 -1q5 -8 10 0'):dot(-11,-2,3.2,ink,0,4.5))+dot(11,-2,3.2,ink,0,4.5)+ (kind===2?path('M-6 3q6 3 12 0q-5 16 -12 0Z','#ff7569',ink,2.7):path('M-5 3q5 7 10 0','none',ink,3)))
const star=(x,y,s=1,f=yellow,a=0)=>g(x,y,s,path('M0 -24L7 -8L24 -6L12 6L15 22L0 14L-16 22L-13 5L-25 -6L-8 -8Z',f),a)
const sparkle=(x,y,s=1,f=white)=>g(x,y,s,path('M0 -17Q1 -1 13 0Q2 2 0 16Q-2 1 -13 0Q-2 -2 0 -17Z',f))
const cloud=(x,y,s)=>g(x,y,s,path('M0 30Q-3 11 19 13Q28 -14 55 3Q79 -2 81 17Q99 16 98 31Q55 33 0 30Z',white,ink,3.5))
const tree=(x,y,s)=>g(x,y,s,path('M0 -20L0 0','none','#784c32',7)+path('M-4 -13C-31 -12 -22 -47 -10 -52Q8 -60 17 -43C29 -18 15 -11 -4 -13Z','#61be63',ink,3.5)+path('M-11 -33Q-10 -41 -5 -42','none','#c5ee91',4))
const flower=(x,y,s,f=white)=>g(x,y,s,path('M0 0v15M0 12l7 -5','none','#397238',3)+path('M-5 -5C-6 -14 6 -14 6 -5C16 -7 16 5 7 5C9 15 -2 14 -2 7C-12 12 -13 2 -8 1Q-15 -6 -5 -5Z',f,ink,2.3)+dot(1,0,4,yellow,1.6))
const sun=g(1242,77,1,Array.from({length:12},(_,i)=>g(0,0,1,path('M0 -53v-10','none','#ffad18',5.5),i*30)).join('')+dot(0,0,43,yellow,4)+face(0,1,1.3,2))
const roof=(x,y,s)=>g(x,y,s,path('M-59 0v70h118V0Z','#fff1c5')+path('M-40 5v60M-16 5v60M16 5v60M40 5v60','none','#bc723f',6)+path('M-68 60h136v12H-68Z','#f8bd79')+path('M-76 11Q-31 -5 0 -53Q33 -4 76 11Q8 15 -76 11Z','#ff855a')+path('M-76 10l-4 -10M0 -54v-12M76 11l5 -10','none','#ec9823',5))
const temple=g(984,235,1,box(-43,-58,86,115,3,'#d69655')+path('M-16 54v-44Q-14 -18 0 -18Q17 -15 17 10V54Z','#865236')+path('M-42 -53C-68 -105 -14 -105 0 -184C9 -116 66 -109 43 -54Z','#ffcd46')+path('M-25 -68Q-32 -89 -10 -112','none','#fff6bd',6)+path('M-68 42H66V67H-68Z M-85 67H85V90H-85Z M-104 90H105V108H-104Z','#ffd291'))+roof(1118,262,.94)+roof(842,256,1.1)
const elephant=g(748,326,1.09,path('M-81 8q-16 7 -15 28M-97 35l-3 7')+path('M-84 52Q-91 -25 -55 -27L16 -29L21 54H-5L-8 26L-56 25L-58 52Z','#a8a4bc')+path('M-62 -28L-61 -1L-17 -2L-16 -29Z','#f85939')+path('M-56 -9h33','none',yellow,4)+path('M7 4C-10 -46 50 -56 59 -13C66 5 51 40 75 28C85 23 92 34 78 43C49 58 38 22 39 12Q16 17 7 4Z','#bdbbd2')+dot(3,-13,21,'#bdbbd2',4,23)+dot(2,-12,13,'#eeacac',0,15)+dot(41,-14,3.7)+dot(32,-4,6,'#f99e91',0,4)+path('M37 3Q45 12 58 6Q51 20 38 12',white,ink,2.5)+path('M-82 44h7M-68 44h6M-2 46h6M13 46h5','none',white,3))
function kid(x,y,s,girl){
const skin='#ffd19f',hair='#3e2b23'
return g(x,y,s,path('M-13 16v35M13 16v35','none',ink,12)+path('M-13 23v20M13 23v20','none',skin,6)+path('M-13 39v10M13 39v10','none',white,7)+dot(-17,55,10,ink,2,5)+dot(17,55,10,ink,2,5)+
(girl?path('M-18 -7L-25 23Q0 26 25 23L18 -7Z','#3961a8')+path('M-7 10l-2 12M6 10l2 12','none',ink,2):path('M-20 0L-20 22H-1L0 13L2 22H21L20 0Z','#926444'))+
(girl?path('M-18 -17Q-40 3 -52 -26','none',ink,15)+path('M-18 -17Q-40 3 -52 -26','none',skin,8)+dot(-53,-26,7,skin,2.6):path('M17 -16Q40 -3 51 -31','none',ink,15)+path('M17 -16Q40 -3 51 -31','none',skin,8)+dot(52,-31,7,skin,2.6))+
path('M-15 -26L-31 -12L-21 -2L-18 -6L-20 4H20L18 -6L22 -1L30 -12L13 -27Z',white)+path('M-10 -21L0 -8L10 -21M0 -8V4','none',ink,2.5)+(girl?path('M0 -14l-8 -4v10l8 -4l8 4v-10Z','#3564a5',ink,2):'')+
(girl?dot(-32,-60,14,hair,3)+dot(33,-61,14,hair,3):'')+
dot(-36,-45,8,skin,3)+dot(36,-45,8,skin,3)+dot(0,-51,37,skin,3.8,34)+
(girl?path('M-37 -46C-50 -108 50 -104 37 -46Q20 -52 12 -67Q1 -52 -37 -46Z',hair)+path('M-29 -74l-12 -5l3 14l8 -5l9 4l1 -14Z','#ff6c58',ink,2.6):path('M-36 -47Q-50 -75 -23 -83L-30 -90L-9 -88Q0 -98 23 -83Q45 -77 36 -48Q23 -54 18 -63L7 -56L6 -65Q-17 -51 -36 -47Z',hair))+
face(0,-41,1.13,girl?2:0))
}
const cat=g(1084,365,.92,path('M14 10Q40 15 36 -9','none',ink,12)+path('M14 10Q40 15 36 -9','none','#ffa332',6)+dot(0,4,21,'#ffa332',4,20)+path('M-23 -18L-24 -40L-10 -31Q0 -34 10 -31L24 -41L23 -15Q23 2 0 1Q-23 1 -23 -18Z','#ffad39')+face(0,-15,.68)+path('M-4 -30v5M5 -30v5M-7 16v6M6 16v6','none','#a35226',3))
const plane=g(713,163,.78,path('M-118 28C-60 83 -38 -13 -76 10C-100 28 -48 48 -12 3','none',ink,3).replace('<path','<path stroke-dasharray="7 9"')+path('M-5 -1L72 -33L48 21L24 10L15 20L13 6Z',white,ink,3.2)+path('M14 6L70 -32L24 10L15 20Z','#99d9ed',ink,3))
const skyline=cloud(30,24,.61)+cloud(769,80,1.02)+cloud(1069,99,.71)+cloud(1347,153,1.4)+plane+sun+
path('M-50 359Q122 281 276 365Q535 261 694 324Q801 203 891 232Q1015 143 1160 246Q1290 187 1480 283V435H-50Z','#a4e5a0')+
path('M-50 325Q136 283 354 377Q592 288 750 346Q903 279 1130 332Q1305 245 1480 266V445H-50Z','#86d35f')+
tree(600,337,1.2)+tree(649,339,.8)+tree(748,295,.96)+tree(1219,301,1.45)+tree(1279,304,.88)+tree(1392,313,1.14)+temple+
path('M638 366Q866 311 1267 338Q1346 359 1244 388H720Z','#53bbed')+path('M827 361l21 -1M1043 348h24M1200 358l22 -2','none',white,3.5)+
path('M-50 397Q187 314 472 371T854 377Q1023 367 1159 376Q1288 311 1500 341V448H-50Z','#79cb54')+
path('M0 420Q190 385 303 420M462 415Q623 385 781 414M1160 419Q1327 372 1470 400','#63b443','none')+
[48,168,257,405,530,628,811,883,1011,1166,1274,1392].map((x,i)=>g(x,381+(i*29)%34,1,path('M-6 -6l4 6M4 -1l5 -8','none','#387a37',3.2))).join('')+
flower(110,362,1.16)+flower(137,371,.8,yellow)+flower(477,391,.81)+flower(567,366,1,yellow)+flower(1250,371,1)+flower(1342,351,.86,yellow)+
elephant+kid(878,328,1.15,true)+kid(999,330,1.19,false)+cat+flower(1189,400,.88,yellow)
const heroArt=svg('0 0 1440 420',skyline,4,'class="world" preserveAspectRatio="none"')
const book=path('M-39 -26Q-15 -30 0 -20Q18 -31 39 -26V26Q17 21 0 31Q-15 22 -39 27Z',white)+path('M0 -20V-9M0 19V30')+face(0,4,1.1,2)+star(30,-24,.53)
const logo=svg('-46 -43 95 82',book,5)

