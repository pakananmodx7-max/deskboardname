/* กษัตริย์สุโขทัย ๙ พระองค์: KINGS.mount(element,{title,place})  ใช้ฉากและสไตล์ร่วมกับ film.js / stories.js */
(() => {
const F=window.FILM,{land,put,man,soldier,walker,stele,bell,boat,waves,sky,hills,ground,glow,clouds,poly,ell,shape,lamp,label,ringed,DAY,DUSK,DAWN,NIGHT,GOLD}=F.kit;
const flag=(g,x,y,s=2.2)=>put(g,"flag",x,y,s);
const A={
found(g){land(g,3,DAWN,["#a4b45e","#7b9a4b"]);glow(g,480,230,380,"#fff4cb",1);put(g,"tree",60,425,2);put(g,"palm",905,430,2);put(g,"royal",480,432,1.95);flag(g,285,450);flag(g,675,450);[130,215,745,830].forEach((x,i)=>soldier(g,x,505,2.5,i,2,i<2?1:-1));man(g,"leader",432,512,3.2,1,3);man(g,"leader",535,512,3.2,2,3,-1)},
towns(g){land(g,5,DAY);put(g,"tree",900,425,2.1);put(g,"gate",700,440,2.2);poly(g,"#dcb277",-200,470,600,440,800,440,1100,560,-200,580);walker(g,330,505,1.65,1);soldier(g,110,512,2.6,1,0);soldier(g,520,518,2.6,2,0);flag(g,190,512,2.3)},
stone(g){land(g,3,GOLD,["#c4a467","#93713e"],["#cfa67a","#b48a5e"]);glow(g,480,220,380,"#fff4cb",1);put(g,"royal",800,436,1.45);bell(g,190,488,1.1,.08);stele(g,480,496,1.12,11);man(g,"farmer",300,512,3,1,3,-1);man(g,"merchant",655,515,3,2,3,-1)},
monks(g){land(g,4,DAWN,["#a4b45e","#7b9a4b"]);glow(g,300,200,300,"#fff4cb",1);put(g,"chedi",300,432,1.65);put(g,"vihara",665,432,1.9);put(g,"palm",905,440,2);poly(g,"#dcb277",-200,478,1200,462,1200,540,-200,556);[470,565,660,755].forEach((x,i)=>man(g,"monk",x,512,2.9,i,0,-1));man(g,"visitor",250,516,2.9,1,3);man(g,"weaver",150,518,2.9,2,3)},
restless(g){land(g,2,DUSK,["#9b8a4d","#6f6b3a"],["#8a6a7c","#5f5f6b"]);put(g,"mainStupa",480,430,1.15);[[130,412],[300,392],[690,392],[850,412]].forEach(([x,y],i)=>{put(g,"house",x,y,1.05);flag(g,x+(i<2?62:-62),y+8,1.7)});g.strokeStyle="#f6d79a";g.lineWidth=5;g.setLineDash([12,14]);for(const x of[150,310,670,830]){g.beginPath();g.moveTo(480,462);g.quadraticCurveTo((x+480)/2,490,x,430);g.stroke()}g.setLineDash([]);soldier(g,405,518,2.7,1,2);soldier(g,555,518,2.7,2,2,-1)},
dharma(g){land(g,3,NIGHT,["#4b5a45","#2f3d33"],["#2b3f5c","#223650"]);glow(g,480,220,360,"#ffd98c",.75);g.strokeStyle="#ffd98c";g.lineWidth=2.5;[0,1,2].forEach(i=>{g.globalAlpha=.8-i*.2;g.beginPath();g.ellipse(480,225,180+i*85,130+i*42,0,0,7);g.stroke()});g.globalAlpha=1;put(g,"mainStupa",480,425,1.75);put(g,"tree",85,440,2);put(g,"tree",880,440,2);
g.save();g.translate(480,492);for(let i=0;i<4;i++){poly(g,i%2?"#d9b66f":"#f2dca4",-150,-i*9+6,150,-i*9+6,150,-i*9-2,-150,-i*9-2)}poly(g,"#f7e7b8",-158,-30,158,-30,140,-52,-140,-52);g.strokeStyle="#7a4a26";g.lineWidth=2;for(let r=0;r<3;r++){g.beginPath();for(let x=-128;x<128;x+=8)g.lineTo(x,-46+r*6+((x*7+r)%5>1?1.5:-1.5));g.stroke()}ell(g,-60,-41,4,3,"#7a4a26");ell(g,60,-41,4,3,"#7a4a26");g.restore();man(g,"monk",255,512,3,1,2);man(g,"monk",705,512,3,2,2,-1);lamp(g,330,508,1,1.3);lamp(g,632,508,2,1.3)},
two(g){land(g,3,DUSK,["#a08c50","#756b3c"],["#8a6a7c","#5f5f6b"]);poly(g,"#4d8fa0",430,350,530,350,680,560,280,560);put(g,"mainStupa",190,432,1.3);put(g,"prang",770,432,1.75);label(g,"สุโขทัย",190,480,25);label(g,"อยุธยา",770,480,25);flag(g,320,445,2);flag(g,640,445,2);boat(g,480,470,.62,2)},
march(g){land(g,2,GOLD,["#b9a052","#8a753a"],["#cfa67a","#b48a5e"]);glow(g,760,250,280,"#fff4cb",1);put(g,"gate",790,430,2);poly(g,"#dcb277",-200,470,700,436,880,436,1200,540,-200,580);walker(g,430,508,1.75,2);walker(g,190,490,1.25,1);soldier(g,590,520,2.6,1,0);soldier(g,660,508,2.5,2,0);flag(g,290,516,2.4);soldier(g,60,520,2.6,3,0)},
end(g){sky(g,...DUSK);clouds(g,4,"#ffb98a66");hills(g,30,1,"#8a6a7c","#5f5f6b");glow(g,650,300,230,"#ffd68e",1);waves(g,372,2,"#c98a6c","#3f5f78");poly(g,"#6f6b3a",-200,400,250,388,400,430,300,560,-200,560);put(g,"mainStupa",150,425,1.4);put(g,"column",290,455,1.5);put(g,"column",335,470,1.5);boat(g,650,465,1.05,1)}
};
const S={silpa:["ศิลปวัฒนธรรม: ๙ กษัตริย์สุโขทัย","https://www.silpa-mag.com/history/article_153647"],pu:["ศิลปวัฒนธรรม: จารึกหลักที่ ๔๕ และปู่ไสสงคราม","https://www.silpa-mag.com/?p=162286"],
royal:["สำนักงานราชบัณฑิตยสภา: พระยางั่วนำถุม","https://www.orst.go.th/FILEROOM/CABROYINWEB/DRAWER004/GENERAL/DATA0004/00004226.FLP/html/110/"],one:["Griswold และประเสริฐ ณ นคร: จารึกหลักที่ ๑","https://thesiamsociety.org/wp-content/uploads/1971/03/JSS_059_2k_GriswoldPrasert_InscriptionOfKingRamaGamhenOfSukhodaya1292-1.pdf"],
dharma:["Griswold และประเสริฐ ณ นคร: จารึกพระมหาธรรมราชาที่ ๑","https://thesiamsociety.org/wp-content/uploads/1973/03/JSS_061_1e_GriswoldPrasert_EpigraphyOfMahadharmarajaIofSukhodayaPartI.pdf"],stone:["UNESCO: จารึกพ่อขุนรามคำแหง","https://www.unesco.org/en/memory-world/king-ram-khamhaeng-inscription"],
found:["ทรูปลูกปัญญา: พัฒนาการของอาณาจักรสุโขทัย","https://www.trueplookpanya.com/learning/detail/31263"],song:["ศิลปวัฒนธรรม: พระยาลิไทไปอยู่สองแคว","https://www.silpa-mag.com/?p=87926"],loe:["Wikipedia: Loethai","https://en.wikipedia.org/wiki/Loethai"],sai:["Wikipedia: Maha Thammaracha III","https://www.wikiwand.com/en/articles/Sailuethai"],pal:["Wikipedia: Maha Thammaracha IV","https://www.wikipedia.org/wiki/Borommapan"]};
const G=["ตั้งอาณาจักรและขยายอำนาจ","หัวเมืองแยกตัว แล้วกลับมาฟื้นฟู","อยุธยาเข้ามามีอำนาจ"];
const K=[
{e:0,art:"found",n:"พ่อขุนศรีอินทราทิตย์",y:"พ.ศ. ๑๗๙๒ – ไม่ทราบปี",tag:"ผู้ก่อตั้งราชวงศ์พระร่วง",kin:"พระนามเดิมคือพ่อขุนบางกลางหาว เจ้าเมืองบางยาง มเหสีคือนางเสือง",
why:"ทรงเป็นปฐมกษัตริย์ของราชวงศ์พระร่วง ทำให้สุโขทัยเป็นอิสระและมีราชวงศ์ปกครองต่อเนื่องกันมา",
do:["ร่วมกับพ่อขุนผาเมือง พระสหาย ยึดสุโขทัยคืนจากขอมสบาดโขลญลำพง","พ่อขุนผาเมืองยกเมืองให้พระองค์ครอง และอภิเษกให้เป็นกษัตริย์","ทรงรบกับขุนสามชน เจ้าเมืองฉอด โดยมีพระโอรสองค์เล็กช่วยรบจนชนะ ต่อมาคือพ่อขุนรามคำแหง"],
real:"เรื่องพ่อขุนผาเมืองอยู่ในจารึกหลักที่ ๒ วัดศรีชุม ส่วนศึกขุนสามชนอยู่ในจารึกหลักที่ ๑",doubt:"ปีที่ขึ้นครองราชย์เป็นปีโดยประมาณ บางตำราใช้ พ.ศ. ๑๗๘๑ ส่วนปีสิ้นรัชกาลไม่มีหลักฐาน",src:["silpa","found","one"],pl:[],ep:[]},
{e:0,art:"towns",n:"พ่อขุนบานเมือง",y:"ไม่ทราบปี – พ.ศ. ๑๘๒๒",tag:"ผู้รวบรวมเมืองรอบสุโขทัย",kin:"พระโอรสของพ่อขุนศรีอินทราทิตย์ และเป็นพระเชษฐาของพ่อขุนรามคำแหง",
why:"ทรงทำให้อาณาจักรที่เพิ่งตั้งใหม่มั่นคงขึ้น เป็นฐานให้รัชกาลต่อมาเติบโต",
do:["สืบราชสมบัติต่อจากพระบิดา ทำให้การสืบราชวงศ์เริ่มลงตัว","มีพระอนุชาคือพ่อขุนรามคำแหงเป็นกำลังสำคัญในการออกศึกตีบ้านตีเมือง"],
real:"จารึกหลักที่ ๑ เล่าว่าพ่อขุนรามคำแหงรับใช้พระเชษฐา และได้ครองเมืองต่อเมื่อพระเชษฐาสิ้นพระชนม์",doubt:"หลักฐานเรื่องพระองค์มีน้อยมาก ไม่ทราบปีเริ่มครองราชย์ พระนามเขียนได้ทั้ง บานเมือง และ บาลเมือง",src:["silpa","one"],pl:[],ep:[]},
{e:0,art:"stone",n:"พ่อขุนรามคำแหงมหาราช",y:"ราว พ.ศ. ๑๘๒๒ – ๑๘๔๑",tag:"ยุครุ่งเรือง และลายสือไทย",kin:"พระโอรสของพ่อขุนศรีอินทราทิตย์ และเป็นพระอนุชาของพ่อขุนบานเมือง",
why:"ทรงพาสุโขทัยสู่ยุคที่มีอิทธิพลกว้างขวางที่สุด และทรงประดิษฐ์ลายสือไทย ซึ่งเป็นต้นแบบของอักษรไทย",
do:["ประดิษฐ์ลายสือไทย พ.ศ. ๑๘๒๖","ปกครองแบบพ่อปกครองลูก แขวนกระดิ่งไว้ที่ประตูให้คนมาร้องทุกข์","ให้ค้าขายเสรี ไม่เก็บจกอบ คือภาษีผ่านทาง","อุปถัมภ์พุทธศาสนาลังกาวงศ์ที่มาจากนครศรีธรรมราช","ส่งทูตไปจีน เพื่อสร้างไมตรีและการค้า"],
real:"จารึกหลักที่ ๑ เล่าเรื่องลายสือไทย กระดิ่ง การค้า และศาสนาไว้ UNESCO ขึ้นทะเบียนเป็นมรดกความทรงจำแห่งโลก",doubt:"นักวิชาการบางส่วนเห็นว่าจารึกหลักที่ ๑ อาจทำขึ้นหลังสมัยพระองค์ และอำนาจเหนือเมืองไกลอาจเป็นการยอมรับบารมี ไม่ใช่การปกครองโดยตรง",src:["one","stone","silpa"],pl:[0],ep:[4,3,7]},
{e:1,art:"monks",n:"พญาเลอไท",y:"ราว พ.ศ. ๑๘๔๑ – ๑๘๖๖",tag:"ศาสนารุ่งเรือง แต่หัวเมืองแยกตัว",kin:"พระโอรสของพ่อขุนรามคำแหง และเป็นพระบิดาของพญาลิไท",
why:"รัชกาลของพระองค์คือจุดเปลี่ยน พุทธศาสนาเจริญขึ้น แต่อำนาจเหนือหัวเมืองเริ่มลดลง",
do:["อุปถัมภ์พระสงฆ์ให้ศึกษาพระธรรมและภาษาบาลี","เมืองที่เคยขึ้นกับสุโขทัยทยอยแยกตัวเป็นอิสระ"],
real:"พระนามอยู่ในรายพระนามบรรพบุรุษของจารึกหลักที่ ๔๕",doubt:"ปีครองราชย์ของแต่ละตำราต่างกันเล็กน้อย และลำดับเมืองที่แยกตัวอาศัยเอกสารหลายแหล่งประกอบกัน",src:["silpa","pu","loe"],pl:[],ep:[]},
{e:1,art:"restless",n:"พญางั่วนำถุม",y:"ราว พ.ศ. ๑๘๖๖ – ๑๘๙๐",tag:"พยายามรวมหัวเมืองที่แตกแยก",kin:"สันนิษฐานว่าเป็นพระโอรสของพ่อขุนบานเมือง คือเป็นลูกพี่ลูกน้องกับพญาเลอไท",
why:"รัชกาลของพระองค์แสดงให้เห็นว่า เมื่อหัวเมืองไม่ยอมรับศูนย์กลาง อาณาจักรก็อ่อนแอลง",
do:["พยายามปราบหัวเมืองที่แข็งข้อ แต่ไม่สำเร็จ","ให้พญาลิไทไปครองเมืองศรีสัชนาลัย พ.ศ. ๑๘๘๓","เมื่อสิ้นรัชกาล เกิดความวุ่นวายที่สุโขทัย พญาลิไทจึงยกทัพมาปราบ"],
real:"พระนามอยู่ในจารึกหลักที่ ๔๕ ระหว่างพญาเลอไทกับพระมหาธรรมราชาที่ ๑",doubt:"ความเป็นเครือญาติเป็นข้อสันนิษฐานจากธรรมเนียมตั้งชื่อ คำว่า งั่ว หมายถึงลูกชายคนที่ ๕",src:["royal","pu","silpa"],pl:[],ep:[]},
{e:1,art:"dharma",n:"พระมหาธรรมราชาที่ ๑ (พญาลิไท)",y:"พ.ศ. ๑๘๙๐ – ๑๙๑๑",tag:"ธรรมราชา ผู้แต่งไตรภูมิพระร่วง",kin:"พระโอรสของพญาเลอไท และเป็นพระราชนัดดา (หลานปู่) ของพ่อขุนรามคำแหง",
why:"ทรงฟื้นฟูสุโขทัยที่แตกแยก โดยใช้ธรรมะเป็นหลักในการปกครอง เรียกว่าแบบธรรมราชา",
do:["ปราบความวุ่นวายแล้วขึ้นครองราชย์ พ.ศ. ๑๘๙๐","ทรงพระราชนิพนธ์ไตรภูมิพระร่วง สอนเรื่องบุญ บาป นรก และสวรรค์","นิมนต์พระมหาสามีสังฆราชจากลังกา แล้วเสด็จออกผนวชที่ป่ามะม่วง พ.ศ. ๑๙๐๔","ไปประทับที่เมืองสองแคว คือพิษณุโลก ๗ ปี"],
real:"มีจารึกในสมัยพระองค์หลายหลัก เรื่องผนวชอยู่ในจารึกวัดป่ามะม่วง เรื่องประทับสองแคว ๗ ปี อยู่ในจารึกหลักที่ ๘",doubt:"ต้นฉบับไตรภูมิที่เหลืออยู่เป็นฉบับคัดลอกรุ่นหลัง ส่วนเหตุผลที่เสด็จไปสองแควยังตีความต่างกัน",src:["dharma","song","silpa"],pl:[35,10],ep:[1]},
{e:2,art:"two",n:"พระมหาธรรมราชาที่ ๒",y:"ราว พ.ศ. ๑๙๑๑ – ๑๙๔๒",tag:"ต้องยอมเป็นประเทศราชของอยุธยา",kin:"พระโอรสของพญาลิไท",
why:"รัชกาลนี้สุโขทัยเสียความเป็นอิสระ จึงเป็นจุดเปลี่ยนสำคัญของอาณาจักร",
do:["รับศึกจากอยุธยาหลายครั้ง ในสมัยขุนหลวงพะงั่ว","ยอมเป็นประเทศราชของอยุธยา พ.ศ. ๑๙๒๑","ปลายรัชกาล สุโขทัยทำสัตย์สาบานเป็นไมตรีกับเมืองน่าน"],
real:"พระราชพงศาวดารกรุงศรีอยุธยาบันทึกการศึกไว้ ส่วนคำสาบานกับเมืองน่านอยู่ในจารึกหลักที่ ๔๕ ราว พ.ศ. ๑๙๓๕",doubt:"พระนามเดิมมีทั้งที่ใช้ว่า ลือไท และ เลอไท ปีสิ้นรัชกาลไม่ตรงกัน และบางบทความเห็นว่าผู้ทำจารึกหลักที่ ๔๕ คือพญาไสลือไท",src:["silpa","pu","royal"],pl:[],ep:[]},
{e:2,art:"march",n:"พระมหาธรรมราชาที่ ๓ (พญาไสลือไท)",y:"ราว พ.ศ. ๑๙๔๓ – ๑๙๖๒",tag:"พยายามกู้อำนาจครั้งสุดท้าย",kin:"พระโอรสของพระมหาธรรมราชาที่ ๒",
why:"ทรงพยายามทำให้สุโขทัยกลับมาเข้มแข็ง ก่อนจะตกอยู่ใต้อำนาจอยุธยาอีกครั้ง",
do:["ยึดเมืองพระบาง คือนครสวรรค์ และเมืองแพร่กลับคืน โดยมีพระมารดาร่วมด้วย","ยกทัพไปช่วยท้าวยี่กุมกามชิงราชสมบัติล้านนา แต่ไม่สำเร็จ","ต่อมาสุโขทัยกลับไปอยู่ใต้อำนาจอยุธยา"],
real:"เรื่องยึดเมืองคืนอยู่ในจารึกหลักที่ ๔๖",doubt:"ปีเริ่มครองราชย์เป็นปีโดยประมาณ และเรื่องศึกล้านนาอาศัยตำนานฝ่ายเหนือเป็นหลัก",src:["sai","silpa"],pl:[],ep:[]},
{e:2,art:"end",n:"พระมหาธรรมราชาที่ ๔ (บรมปาล)",y:"พ.ศ. ๑๙๖๒ – ๑๙๘๑",tag:"กษัตริย์พระองค์สุดท้ายของสุโขทัย",kin:"พระโอรสของพญาไสลือไท",
why:"เมื่อสิ้นรัชกาลของพระองค์ ราชวงศ์พระร่วงก็ไม่ได้ปกครองสุโขทัยในฐานะกษัตริย์อีก",
do:["ชิงราชสมบัติกับพญารามผู้เป็นพี่น้อง อยุธยาเข้ามาไกล่เกลี่ยและตั้งพระองค์เป็นกษัตริย์","ครองราชย์ในฐานะประเทศราชของอยุธยา","สวรรคต พ.ศ. ๑๙๘๑ อยุธยาส่งพระราเมศวรมาครองพิษณุโลก สุโขทัยจึงค่อย ๆ รวมกับอยุธยา"],
real:"การชิงราชสมบัติและการส่งพระราเมศวรอยู่ในพระราชพงศาวดารกรุงศรีอยุธยา",doubt:"เอกสารเรียกพระนามไว้หลายแบบ พระราเมศวรต่อมาคือสมเด็จพระบรมไตรโลกนาถ ซึ่งมีพระมารดาจากราชวงศ์พระร่วง การรวมกันจึงมีเรื่องเครือญาติด้วย",src:["pal","silpa"],pl:[],ep:[]}];
const nm=n=>n.replace(/\(.*\)/,x=>`<span style="white-space:nowrap">${x}</span>`);
const th=n=>String(n).replace(/\d/g,d=>"๐๑๒๓๔๕๖๗๘๙"[d]);
const css=document.createElement("style");css.textContent=`
.sk .kEra{margin:26px 0 4px;font-size:20px}.sk .kLine{list-style:none;margin:0;padding:0 0 0 17px;position:relative}.kLine:before{content:"";position:absolute;left:0;top:26px;bottom:26px;border-left:3px solid #d9a94f}
.sk .kLine li{position:relative;margin:0;padding:0}.kLine li:before{content:"";position:absolute;left:-22px;top:50%;width:13px;height:13px;margin-top:-7px;border-radius:50%;background:#123a33;box-shadow:0 0 0 3px #fff3d8}
article .sk .kRow,.sk .kRow{display:grid;grid-template-columns:clamp(108px,31%,210px) 1fr;gap:14px;align-items:center;width:100%;padding:10px 0;border:0;border-radius:0;background:none;min-height:0;white-space:normal}
.kRow .pic{display:block;border-radius:10px;overflow:hidden;background:#d8c08e}.kRow small{display:block;margin:0;font-size:13.5px;line-height:1.5;color:#7a4a1f;letter-spacing:0}.kRow b{display:block;font:600 18px/1.45 Trirong,"Noto Serif Thai",serif;color:#123a33}.kRow em{display:block;font-style:normal;font-size:15px;line-height:1.55;color:#5a4a38}
@media(hover:hover){.kRow:hover b{color:#a8401f}}
.kHead{display:grid;gap:14px}.kHead figure{margin:0;border-radius:14px;overflow:hidden;background:#d8c08e}.sk .kYear{font-weight:700;color:#7a4a1f}.sk .kWhy{margin-top:10px;padding:13px 16px;border-radius:12px;background:#123a33;color:#fff3d8;font-size:18px}.sk .kWhy b{display:block;font-size:14px;color:#f0b24a}
@container(min-width:700px){.kHead{grid-template-columns:6fr 5fr;gap:26px;align-items:center}}
.sk .kDo{margin:4px 0 18px;padding-left:22px}.sk .kDo li{margin:6px 0;line-height:1.7}.sk .kH{margin-top:20px}.kGo{display:flex;flex-wrap:wrap;gap:0 10px;margin-bottom:14px}
.kNav{display:grid;grid-template-columns:1fr 1fr;gap:12px;border-top:2px solid #e2c793;padding-top:14px}article .sk .kNav button,.sk .kNav button{border:0;background:none;padding:8px 0;min-height:48px;color:#123a33;font-weight:600;line-height:1.5;white-space:normal}.sk .kNav .nx{grid-column:2;text-align:right}.kCredit{display:flex;align-items:center;justify-content:center;gap:16px;margin-top:22px;padding:16px;border-radius:14px;background:#fff}.sk .kCredit img{display:block;width:76px;height:auto;flex:none}.sk .kCredit p{font-size:15px;line-height:1.6}.kCredit b{display:block;font:600 18px/1.45 Trirong,"Noto Serif Thai",serif;color:#123a33}.kCredit span{display:inline-block}
.kNav small{display:block;margin:0;font-size:13px;color:#7a4a1f;letter-spacing:0}`;
document.head.append(css);
const cv=(k,w,l)=>`<canvas width="${w}" height="${w*9/16}" data-a="${k}" ${l?`role="img" aria-label="${l}"`:'aria-hidden="true"'}></canvas>`;
const paint=r=>r.querySelectorAll("canvas[data-a]").forEach(c=>{const g=c.getContext("2d");g.scale(c.width/F.W,c.height/F.H);A[c.dataset.a](g)});
const refs=l=>l.map(k=>`<a href="${S[k][1]}" target="_blank" rel="noopener">${S[k][0]}</a>`).join(" · ");
const credit=()=>{const s=document.getElementById("creditImg")?.src;return `<footer class="kCredit">${s?`<img src="${s}" alt="ตราโรงเรียนสักงามวิทยา" width="213" height="264">`:""}<p><b>โรงเรียนสักงามวิทยา</b>จัดทำโดยครูเนม<br><span>กลุ่มสาระการเรียนรู้</span><span>สังคมศึกษา ศาสนา และวัฒนธรรม</span></p></footer>`};
function mount(el,o={}){
const root=document.createElement("div");root.className="sk";el.replaceChildren(root);
const top=()=>{const d=root.closest("dialog");if(d)d.scrollTop=0;else scrollTo(0,0)};
function list(back){o.title?.("กษัตริย์สุโขทัย");
root.innerHTML=`<p>ราชวงศ์พระร่วงมีกษัตริย์ ๙ พระองค์ แตะแต่ละพระองค์เพื่ออ่านความสำคัญ</p>${G.map((t,e)=>`<h3 class="kEra">${t}</h3><ol class="kLine">${K.map((k,i)=>k.e===e?`<li><button type="button" class="kRow" data-k="${i}"><span class="pic">${cv(k.art,420)}</span><span><small>ลำดับที่ ${th(i+1)} · ${k.y}</small><b>${nm(k.n)}</b><em>${k.tag}</em></span></button></li>`:"").join("")}</ol>`).join("")}
<details style="margin-top:20px"><summary>ก่อนราชวงศ์พระร่วง มีใครบ้าง</summary><div><p><b>พ่อขุนศรีนาวนำถุม</b> ครองสุโขทัยและศรีสัชนาลัยมาก่อน เมื่อสิ้นพระองค์ ขอมสบาดโขลญลำพงจึงเข้ายึดเมือง</p><p><b>พ่อขุนผาเมือง</b> พระโอรสของพ่อขุนศรีนาวนำถุม ช่วยยึดเมืองคืน แล้วยกให้พระสหายคือพ่อขุนบางกลางหาว</p><p><b>ปู่ไสสงคราม</b> มีชื่ออยู่ในจารึกหลักที่ ๔๕ ต่อจากพ่อขุนรามคำแหง แต่นักวิชาการเห็นว่าน่าจะไม่ได้เป็นกษัตริย์ จึงไม่นับรวมใน ๙ พระองค์</p><p>${refs(["found","pu"])}</p></div></details>
<details><summary>เรื่องปีและภาพ</summary><div><p>ปีครองราชย์หลายพระองค์เป็นปีโดยประมาณ ตำราแต่ละเล่มอาจต่างกันเล็กน้อย</p><p>ไม่มีภาพเหมือนของกษัตริย์สุโขทัยหลงเหลืออยู่ ภาพในหน้านี้จึงวาดเหตุการณ์ในรัชกาล ไม่ใช่พระพักตร์จริง</p></div></details>${credit()}`;
paint(root);if(back===undefined)top();else{const b=root.querySelector(`[data-k="${back}"]`);b.scrollIntoView({block:"center"});b.focus({preventScroll:true})}}
function open(i){const k=K[i],p=K[i-1],n=K[i+1];o.title?.(k.n);
root.innerHTML=`<button type="button" class="back" data-back="${i}">‹ กษัตริย์ทั้ง ๙ พระองค์</button>
<div class="kHead"><figure>${cv(k.art,960,"ภาพวาดเหตุการณ์ในรัชกาล"+k.n)}</figure><div><p class="kYear">ลำดับที่ ${th(i+1)} · ${k.y}</p><p>${k.kin}</p><p class="kWhy"><b>ความสำคัญ</b>${k.why}</p></div></div>
<h3 class="kH">เหตุการณ์สำคัญ</h3><ul class="kDo">${k.do.map(x=>`<li>${x}</li>`).join("")}</ul>
${k.pl.length||k.ep.length?`<div class="kGo">${k.ep.map(e=>`<button type="button" class="go" data-story="${e}">▶︎ ดูเรื่อง “${F.eps[e].title}”</button>`).join("")}${k.pl.map(x=>`<button type="button" class="go" data-pl="${x}">ไปดู${o.placeName?.(x)||"สถานที่"}</button>`).join("")}</div>`:""}
<details><summary>ดูหลักฐานและอ้างอิง</summary><div><p><b>มีหลักฐาน:</b> ${k.real}</p><p><b>ยังไม่แน่ชัด:</b> ${k.doubt}</p><p>${refs(k.src)}</p></div></details>
<div class="kNav">${p?`<button type="button" data-k="${i-1}"><small>‹ พระองค์ก่อนหน้า</small>${nm(p.n)}</button>`:""}${n?`<button type="button" class="nx" data-k="${i+1}"><small>พระองค์ถัดไป ›</small>${nm(n.n)}</button>`:""}</div>${credit()}`;paint(root);top()}
root.addEventListener("click",x=>{const b=x.target.closest("button");if(!b)return;if(b.dataset.k)open(+b.dataset.k);else if(b.dataset.back)list(+b.dataset.back);else if(b.dataset.pl)o.place?.(+b.dataset.pl)});
list()}
window.KINGS={mount};
})();
