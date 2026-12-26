/* จัดวางตัวละครในแต่ละฉาก: [ชนิด, x, z, { s ขนาด, r หันหน้า, y ความสูงคงที่ (ไม่ใส่ = ยืนบนพื้น), w [เวลาเริ่ม, เวลาจบ], a ท่าทาง, say เกร็ดเมื่อแตะ }]
   ท่าทาง: idle ยืนโยก, walk เดินไปมา, swim ลอยน้ำ, leap กระโดดเหนือน้ำ, fly บินวน, hang ลอยกลางอากาศ, cell วนตามวงพาความร้อน */
import { ka as T } from './chunks/chunk-BESSECSP.js';
import { TOY, flat } from './cute-kit.js';

const D = Math.PI / 180;
const birds = (x, y, z, r, n = 3, k = 'bird', say) => Array.from({ length: n }, (_, i) => [k, x, z, { s: 1, y: y + i * .5, a: 'fly', rad: r + i * .5, ph: i * .55, say }]);
const NEM = 'สวัสดีครับ ครูเนมพานั่งบอลลูนชมภูมิประเทศจากมุมสูง ตัวละครในฉากวาดให้น่ารัก ไม่ได้เทียบขนาดจริงนะครับ';
const nem = (x, y, z, s = 1.5) => ['balloon', x, z, { s, y, a: 'hang', say: NEM }];
const cell = (cx, rx, dir, ph, k) => [k, cx, 4.15, { s: .95, y: -3.8, a: 'cell', rx, ry: 1.8, dir, ph, hot: 1, say: 'หนูคือเนื้อโลก ร้อนก็ลอยขึ้น เย็นก็จมลง วนแบบนี้เรียกว่าการพาความร้อน จริง ๆ แล้วเนื้อโลกเป็นของแข็งที่ไหลได้ช้ามาก' }];

const SET = {
  layers: [
    ['core', 0, 0, { s: 1.1, y: 0, a: 'cam', w: [.215, 1.1], say: 'หนูคือแก่นโลกชั้นใน เป็นเหล็กกับนิกเกิลที่ร้อนมาก แต่ยังเป็นของแข็งเพราะความดันสูง' }],
    ['moon', 0, 0, { s: 1.05, y: 4.6, a: 'orbit', rad: 10.5, sp: .1, ph: 1.2, say: 'ผมคือดวงจันทร์ บริวารดวงเดียวตามธรรมชาติของโลก (ในฉากอยู่ใกล้กว่าความจริงมาก)' }],
    ['rocket', 0, 0, { s: 1, y: -3, a: 'orbit', rad: 9.2, sp: -.2, ph: .2, tilt: 1.2, say: 'มนุษย์ไปถึงดวงจันทร์แล้ว แต่เจาะลงใต้ดินได้ลึกที่สุดเพียงราว 12 กิโลเมตร' }],
    ['ufo', 0, 0, { s: 1.2, y: 6.6, a: 'orbit', rad: 7.5, sp: .13, ph: 3.6, say: 'ครูเนมอยู่นี่ครับ ลองกดเล่น แล้วดูว่าโลกข้างในมีกี่ชั้น' }]],
  drift: [
    ['dino', 0, 0, { s: 1, a: 'globe', at: [14, 14], w: [0, .56], say: 'ตอนแพนเจียยังรวมกัน ไดโนเสาร์เดินข้ามทวีปได้ ซากของสัตว์บกชนิดเดียวกันจึงพบได้ในหลายทวีป' }],
    ['dino2', 0, 0, { s: .85, a: 'globe', at: [-8, 24], w: [0, .56], say: 'แผ่นทวีปเลื่อนปีละไม่กี่เซนติเมตร เร็วพอ ๆ กับเล็บที่ยาวขึ้น' }],
    ['elephant', 0, 0, { s: 1, a: 'globe', at: [-4, 23], w: [.8, 1.1], say: 'ปัจจุบันแอฟริกายังเคลื่อนอยู่ และแผ่นดินฝั่งตะวันออกกำลังค่อย ๆ แยกออก' }],
    ['giraffe', 0, 0, { s: .95, a: 'globe', at: [14, 8], w: [.8, 1.1], say: 'ขอบทวีปอเมริกาใต้กับแอฟริกาต่อกันได้พอดีเหมือนจิ๊กซอว์ เป็นหลักฐานหนึ่งของทวีปเลื่อน' }],
    ['whale', 0, 0, { s: .75, a: 'globe', at: [-22, -8], w: [.6, 1.1], say: 'มหาสมุทรแอตแลนติกเปิดกว้างขึ้นเรื่อย ๆ เพราะแผ่นธรณีภาคแยกออกจากกันที่สันเขากลางมหาสมุทร' }],
    ['moon', 0, 0, { s: 1, y: 5, a: 'orbit', rad: 10, sp: .09, ph: 2, say: 'ฝันดีนะแพนเจีย ชื่อนี้มาจากภาษากรีก แปลว่า แผ่นดินทั้งหมด' }],
    ['ufo', 0, 0, { s: 1.15, y: 6.5, a: 'orbit', rad: 7, sp: -.12, ph: .8, say: 'อัลเฟรด เวเกเนอร์ เสนอแนวคิดทวีปเลื่อนเมื่อ พ.ศ. 2455 ครับ' }]],
  convect: [cell(0, 5, -1, 0, 'magma'), cell(0, 5, -1, 2.1, 'magma'), cell(0, 5, -1, 4.2, 'magma'), cell(-9, 4, 1, 1, 'magma'), cell(-9, 4, 1, 4.1, 'magma'),
    ['whale', 0, .6, { s: 1.05, y: -.35, a: 'swim', say: 'ใต้ทะเลมีสันเขากลางมหาสมุทร เป็นแนวภูเขาใต้น้ำที่ยาวที่สุดในโลก' }], ['sub', -9, 1, { s: .85, y: -.2, a: 'swim', say: 'พื้นมหาสมุทรใหม่สุดอยู่ที่สันเขา ยิ่งห่างออกไปหินยิ่งเก่า' }], ['sheep', 9.6, 1.6, { s: .95, say: 'แผ่นทวีปที่หนูยืนอยู่เบากว่าแผ่นมหาสมุทร จึงไม่จมลงง่าย ๆ' }], nem(-1, 2.6, -6, 1.3)],
  diverge: [['sheep', -8.6, 1.5, { s: 1.05, a: 'walk', say: 'หนูอยู่คนละฝั่งกับพี่วัวแล้ว แผ่นดินกำลังแยกจากกันช้า ๆ' }], ['cow', 8.4, 1.2, { s: 1.1, a: 'walk', say: 'แอฟริกาตะวันออกมีหุบเขาทรุดแบบนี้จริง ๆ' }], ['giraffe', -9.6, -2, { s: 1.35, say: 'บ้านผมอยู่แถวหุบเขาทรุดแอฟริกาตะวันออก' }], ['tree', 10, -2.4, { s: 1.3 }], ['tree', -6.8, -3, { s: 1.1 }],
    ['magma', 0, 4.4, { s: .9, y: -3, a: 'bobup', say: 'แมกมาแทรกขึ้นมาตรงรอยแยก แล้วเย็นตัวเป็นพื้นมหาสมุทรใหม่' }], ['whale', 2.8, .4, { s: 1, y: .1, a: 'swim', w: [.8, 1.1], say: 'ทะเลแดงเป็นตัวอย่างของทะเลที่เพิ่งเกิดจากแผ่นดินแยก' }], ['boat', -3, 1.4, { s: 1, y: .25, a: 'swim', r: .9, w: [.86, 1.1], say: 'มหาสมุทรแอตแลนติกกว้างขึ้นปีละไม่กี่เซนติเมตร' }], nem(-3.4, 2.4, -6.5, 1.3)],
  subduct: [['whale', -7.5, 0, { s: 1.2, y: .5, a: 'swim', say: 'แผ่นมหาสมุทรเย็นและหนาแน่นกว่า จึงมุดลงใต้แผ่นทวีป' }], ['turtle', -4.2, 2.4, { s: .8, y: .62, a: 'swim', r: .6, say: 'ร่องลึกก้นสมุทรเกิดตรงแนวที่แผ่นมุดลง จุดที่ลึกที่สุดคือร่องลึกมาเรียนา' }], ['boat', -9.6, -2.8, { s: 1, y: .62, a: 'swim', r: 1.2, say: 'แผ่นดินไหวใต้ทะเลขนาดใหญ่อาจทำให้เกิดสึนามิ ถ้าอยู่ชายหาดแล้วน้ำลดผิดปกติ ให้รีบขึ้นที่สูง' }], ['cow', 8.8, 1.8, { s: 1.1, a: 'walk', say: 'ดินจากเถ้าภูเขาไฟอุดมสมบูรณ์ หญ้าเลยอร่อย' }], ['tree', 10.4, -2, { s: 1.3 }], ['house', 7, -2.6, { s: 1.15, w: [0, .6] }], ['magma', 5, 4.4, { s: .85, y: -4.6, a: 'bobup', w: [.44, 1.1], say: 'น้ำจากแผ่นที่มุดลงทำให้เนื้อโลกหลอมง่ายขึ้น กลายเป็นหนูนี่เอง' }], nem(-4.6, 2.2, -6.5, 1.3)],
  collide: [['plesio', -4.5, .4, { s: 1.15, y: .35, a: 'swim', w: [0, .24], say: 'เมื่อ 70 ล้านปีก่อน ตรงนี้คือมหาสมุทรเททิส ทะเลที่ปิดหายไปเมื่อทวีปชนกัน' }], ['elephant', -8, 1.4, { s: 1.2, a: 'walk', w: [.72, 1.1], say: 'แผ่นอินเดียยังดันขึ้นเหนืออยู่ เทือกเขาหิมาลัยจึงยังสูงขึ้นช้า ๆ' }], ['tiger', -5.4, -1.8, { s: 1.1, w: [.72, 1.1], say: 'ทวีปชนทวีปไม่มีแผ่นไหนมุดลงง่าย ๆ เปลือกโลกเลยหนาและยกตัวสูง' }], ['yak', 7.6, 1.6, { s: 1.15, w: [.85, 1.1], a: 'walk', say: 'ที่ราบสูงทิเบตได้ชื่อว่าหลังคาโลก สูงเฉลี่ยกว่า 4,500 เมตร' }], ['kid', 5.4, 2.4, { s: 1, w: [.9, 1.1], say: 'บนยอดเขาหิมาลัยมีหินที่เคยเป็นตะกอนก้นทะเล และพบซากสัตว์ทะเลด้วย' }], ['tree', -10, -2.4, { s: 1.3, w: [.72, 1.1] }], nem(-4, 2.6, -6.5, 1.3)],
  indothai: [['elephant', 3.1, -4.1, { s: .72, say: 'การชนกันของอินเดียกับยูเรเซียส่งแรงมาถึงภาคเหนือของไทย เกิดแอ่งและรอยเลื่อนหลายแนว' }], ['tiger', -4.2, -4.3, { s: .72, say: 'อินเดียเคยเป็นเกาะใหญ่ ล่องขึ้นเหนือมาชนกับเอเชีย' }], ['yak', -1, -8.2, { s: .7, say: 'ที่ราบสูงทิเบตยกตัวขึ้นเพราะแผ่นดินชนกัน' }], ['panda', 4.9, -7.6, { s: .72, say: 'แรงชนยังดันแผ่นดินด้านตะวันออกให้เลื่อนออกไปทางจีนและอินโดจีน' }], ['whale', -3.6, 3.6, { s: 1, y: .1, a: 'swim', say: 'แผ่นอินเดีย-ออสเตรเลียมุดลงใต้หมู่เกาะสุมาตราและชวา จึงมีทั้งภูเขาไฟและแผ่นดินไหว' }], ['turtle', 3.4, -1.1, { s: .6, y: .1, a: 'swim', r: -.5, say: 'อ่าวไทยเป็นทะเลตื้น ลึกเฉลี่ยราว 45 เมตร' }], ['boat', -7.4, 1, { s: .8, y: .1, a: 'swim', r: .8 }], ['dolphin', .4, 5.6, { s: 1, y: .1, a: 'leap', r: 1.57 }], nem(6.6, 2.8, 3, 1)],
  transform: [['car', -6.3, 1.05, { s: .95, r: 1.57 + .1, say: 'ถนนเส้นนี้เคยตรง พอแผ่นดินเลื่อนผ่านกัน ถนนเลยขาดและเหลื่อมกัน' }], ['cow', 6.6, -1.6, { s: 1.05, a: 'walk', say: 'ตรงรอยเลื่อนผ่านกัน เปลือกโลกไม่ถูกสร้างหรือทำลาย แค่ไถลผ่านกันไป' }], ['sheep', -7.4, -2, { s: 1, a: 'walk', say: 'รอยเลื่อนซานแอนเดรียสในสหรัฐอเมริกาเป็นตัวอย่างที่มีชื่อเสียง' }], ['house', 8, 3.4, { s: 1.25, say: 'ถ้าเกิดแผ่นดินไหวขณะอยู่ในอาคาร ให้หมอบ ป้อง และเกาะใต้โต๊ะที่แข็งแรง' }], ['bunny', -3.4, 4.3, { s: .9, say: 'หินสะสมแรงเครียดนานหลายปี แล้วดีดตัวในไม่กี่วินาที' }], ['sign', 1.7, 4.8, { s: 1.05, say: 'ระวังแนวรอยเลื่อน ลำธารข้ามรอยเลื่อนจะหักมุมให้เห็น' }], nem(-3, 2.4, -8.5, 1.4)],
  rockcycle: [['magma', -8, 4.35, { s: 1, y: -3.75, a: 'idle', say: 'หนูคือแมกมา ถ้าเย็นช้า ๆ ใต้ดินจะเป็นหินอัคนีแทรกซอน เช่น แกรนิต ถ้าเย็นเร็วบนผิวโลกจะเป็นหินอัคนีพุ เช่น บะซอลต์' }], ['sheep', 1.6, 2.7, { s: 1, a: 'walk', say: 'หินบนผิวโลกถูกลม น้ำ และแดดทำให้ผุพังทีละนิด' }], ['crab', 5.2, 1.6, { s: .75, a: 'walk', say: 'ทรายบนหาดคือเศษหินที่แม่น้ำพัดมา ทับถมนาน ๆ กลายเป็นหินทราย' }], ['fish', 8.6, 2.6, { s: .9, y: -.6, a: 'swim', r: -1.2, say: 'ซากสัตว์ทะเลและตะกอนก้นทะเลกลายเป็นหินปูนได้' }], ['whale', 9.4, -.6, { s: .9, y: -.45, a: 'swim' }], ['tree', 3.2, -2.2, { s: 1.1 }], nem(6.8, 2.3, -6, 1.3)],
  river: [['goat', -12.4, 4.6, { s: 1.6, say: 'ต้นน้ำอยู่บนที่สูง น้ำไหลแรง กัดเซาะลงแนวดิ่งจนเป็นหุบเขารูปตัววี' }], ['bear', -8, -5, { s: 1.6, say: 'น้ำตกเกิดตรงที่หินแข็งวางทับหินอ่อน หินอ่อนสึกเร็วกว่า' }], ['bunny', -4.6, 5, { s: 1.4, a: 'walk', say: 'กลางน้ำ แม่น้ำเริ่มกัดเซาะด้านข้าง หุบเขาเลยกว้างขึ้น' }], ['hut', 7.4, 5.4, { s: 1.9, say: 'คนตั้งบ้านเรือนบนที่ราบน้ำท่วมถึงเพราะดินดี บ้านยกพื้นสูงช่วยเวลาน้ำหลาก' }], ['buffalo', 4.6, 5.6, { s: 1.6, a: 'walk', say: 'ตะกอนที่น้ำพามาทำให้ที่ราบอุดมสมบูรณ์ เหมาะกับปลูกข้าว' }], ['duck', 9.6, -4.4, { s: 1.4, say: 'ปลายน้ำไหลช้า ตะกอนจึงตกทับถมเป็นดินดอนสามเหลี่ยม' }], ['tree', 2.4, -5.4, { s: 1.8 }], ['pine', -10, 6.6, { s: 1.9 }], ['pine', -6.6, -6.8, { s: 1.9 }], ['tree', 9.6, 6.6, { s: 1.6 }], ['boat', 14, 4.6, { s: 1.7, y: .15, a: 'swim', r: .4 }], ['whale', 14.1, -4.6, { s: 1.4, y: .1, a: 'swim' }], ['mole', -9.4, 8.1, { s: 1.5, y: .4, a: 'peek', say: 'ชั้นหินใต้ดินบอกเรื่องราวในอดีต ชั้นล่างมักเก่ากว่าชั้นบน' }], ['drop', -12.7, 0, { s: 1.3, a: 'idle', dy: 1.4, say: 'หนูคือหยดน้ำ จากยอดเขาไหลลงทะเล ระเหยเป็นเมฆ แล้วตกเป็นฝนอีกครั้ง' }], nem(4, 5.4, -10, 2.4)],
  oxbow: [['buffalo', 7.6, 4.2, { s: 1.15, a: 'walk', say: 'ที่ราบน้ำท่วมถึงมีตะกอนใหม่มาเติมทุกครั้งที่น้ำหลาก' }], ['hut', -8.6, 4.4, { s: 1.35, say: 'ฝั่งโค้งนอกน้ำไหลแรงและกัดเซาะ จึงไม่ควรสร้างบ้านชิดตลิ่งด้านนี้' }], ['sheep', -5.8, 5.4, { s: 1, a: 'walk', say: 'ฝั่งโค้งในน้ำไหลช้า ทรายจึงมาทับถมเป็นหาด' }], ['duck', 5.2, 1.9, { s: .95, say: 'ก้าบ แม่น้ำยิ่งคดเคี้ยว คอคอดก็ยิ่งแคบลง' }], ['frog', .3, 4.3, { s: 1, a: 'hop', say: 'อ๊บ พอน้ำตัดผ่านคอคอด โค้งเดิมก็กลายเป็นทะเลสาบรูปแอก คนอีสานเรียกว่า กุด' }], ['bunny', -10.4, -3.6, { s: 1, a: 'walk' }], ['tree', 10.6, 5.6, { s: 1.4 }], ['tree', -11, 5.8, { s: 1.3 }], ['cow', 10, -3.8, { s: 1.05 }], nem(4.6, 1.4, -8.6, 1.3)],
  cave: [['bunny', -2.9, 1.5, { s: .46, y: 1.08, a: 'walk', say: 'ฝนละลายคาร์บอนไดออกไซด์ในอากาศและในดิน กลายเป็นกรดอ่อนที่ละลายหินปูนได้' }], ['sheep', 2.2, 1.6, { s: .5, y: 1.05, a: 'walk', say: 'ใต้เท้าหนูอาจมีโพรงถ้ำ ถ้าเพดานถล่มลงมาจะเกิดเป็นหลุมยุบ' }], ['bat', -.35, 1.5, { s: .42, y: -1.05, a: 'fly', rad: .4, w: [.58, 1.1], say: 'ถ้ำคือบ้านของค้างคาว ช่วยกินแมลงและมูลเป็นปุ๋ยได้' }], ['bat', .7, 1.5, { s: .36, y: -.85, a: 'fly', rad: .5, ph: 2, w: [.62, 1.1], say: 'หินย้อยห้อยจากเพดาน หินงอกงอกจากพื้น ถ้ามาเจอกันเรียกว่าเสาหิน' }], ['mole', -3.5, 2.55, { s: .5, y: -1.1, a: 'peek', say: 'หินย้อยโตช้ามาก มักไม่ถึง 1 มิลลิเมตรต่อปี เข้าถ้ำแล้วอย่าจับนะ' }], ['drop', 1.9, 2.6, { s: .42, y: -.1, a: 'bobup', w: [.05, .5], say: 'หนูไหลตามรอยแตก ละลายหินปูนไปทีละนิด' }], nem(-1.7, 1.75, -3.2, .6)],
  geyser: [['capy', -5.2, 1.7, { s: .95, say: 'แช่น้ำแร่สบายจัง น้ำพุร้อนเกิดจากน้ำใต้ดินที่ได้ความร้อนจากหินด้านล่าง' }], ['capy', -2.7, 1.5, { s: .8, r: -.5, say: 'น้ำพุร้อนบางแห่งร้อนเกือบเดือด ของจริงห้ามลงไปแช่ถ้าไม่มีป้ายบอกว่าปลอดภัย' }], ['bear', 7.4, 1.4, { s: 1.1, say: 'ไกเซอร์มีน้อยมากในโลก กว่าครึ่งอยู่ในอุทยานเยลโลว์สโตน สหรัฐอเมริกา' }], ['bunny', .3, 2.2, { s: .85, a: 'walk', say: 'ไทยมีน้ำพุร้อนหลายแห่ง เช่น ฝางและสันกำแพงในเชียงใหม่' }], ['tree', -7.8, -2, { s: 1.4 }], ['tree', 8, -2.2, { s: 1.4 }], ['flower', -.9, 2.8, { s: .9 }], ['magmaCool', -7.6, 4.2, { s: .8, y: -4.6, a: 'peek', say: 'หินร้อนใต้ดินคอยอุ่นน้ำให้ร้อน แต่น้ำพุร้อนไม่จำเป็นต้องมีภูเขาไฟเสมอไป' }], nem(-.4, 2.3, -5.6, 1.2)],
  arch: [['sheep', .05, -.9, { s: .58, y: 2.42, say: 'แหลมยื่นออกไปในทะเล คลื่นเลยเข้ามากัดเซาะทั้งสองด้าน' }], ['lighthouse', 0, -3.9, { s: 1, y: 2.72, say: 'หน้าผาชายฝั่งถอยร่นได้ ประภาคารบางแห่งในโลกต้องย้ายหนีจริง ๆ' }], ['whale', 8, 1.5, { s: .8, y: .02, a: 'swim', r: -.5, say: 'เกาะตะปูที่พังงาเป็นเสาหินกลางทะเล ส่วนซุ้มหินทะเลในไทยมีให้ดูที่เกาะไข่ จังหวัดสตูล' }], ['crab', 4.1, -2.9, { s: .55, y: .2, say: 'เศษหินที่คลื่นกัดจากแหลมถูกพัดมาทับถมเป็นหาดทรายในอ่าว' }], ['parasol', 5.4, -3.3, { s: .8, y: .16 }], ['boat', -5.5, 5, { s: .8, y: .1, a: 'swim', r: 1.1 }], ['dolphin', 2.6, 6.6, { s: .8, y: 0, a: 'leap', r: 1.57, say: 'คลื่นอัดอากาศเข้าไปในรอยแตกของหิน ทำให้หินแตกออกเร็วขึ้น' }], ...birds(1.5, 4.4, .5, 1.8, 3, 'gull', 'ลำดับจำง่าย ๆ รอยแตก ถ้ำทะเล ซุ้มหิน เสาหิน')],
  coastdep: [['crab', -1.4, -1.5, { s: .95, a: 'walk', say: 'คลื่นซัดเข้าเฉียง แต่น้ำไหลกลับตรง ทรายเลยขยับไปตามชายหาดแบบซิกแซก' }], ['parasol', 3.4, -2.4, { s: 1.25, say: 'หาดทรายคือที่พักของตะกอนที่คลื่นพามา' }], ['palm', .8, -4, { s: 1.6 }], ['palm', 6, -4, { s: 1.7 }], ['palm', -2.6, -4.4, { s: 1.4 }], ['turtle', 5.6, -1.9, { s: .95, say: 'เต่าทะเลขึ้นมาวางไข่บนหาดทราย ช่วยกันรักษาหาดให้สะอาดนะ' }], ['sheep', -8.4, -4, { s: 1.1, a: 'walk', say: 'แหลมหินแข็งกว่า คลื่นกัดเซาะแล้วพัดเศษหินไปทับถมในอ่าว' }], ['whale', -5.4, 5, { s: 1.2, y: .05, a: 'swim', say: 'ทะเลสาบสงขลาเป็นลากูน คือน้ำที่ถูกสันทรายกั้นไว้หลังชายฝั่ง' }], ['boat', 2, 4.6, { s: 1.1, y: .15, a: 'swim', r: .9 }], ['dolphin', 7.2, 6, { s: 1.1, y: 0, a: 'leap', r: 1.57 }], ...birds(-3, 5, -1, 2.4, 3, 'gull'), nem(2.6, 3, -9, 1.5)],
  glacier: [['goat', -7.4, -5, { s: 1.5, w: [0, .15], say: 'ก่อนยุคน้ำแข็ง แม่น้ำกัดเซาะหุบเขาเป็นรูปตัววี' }], ['goat', 6.6, 3.6, { s: 1.4, w: [0, .2], a: 'walk' }], ['pine', -8, 5.4, { s: 1.7, w: [0, .14] }], ['polar', -7.4, 2.6, { s: 1.7, w: [.12, .7], say: 'หิมะทับถมหลายปีจนอัดแน่นเป็นน้ำแข็ง แล้วไหลลงเขาเพราะน้ำหนักของตัวเอง' }], ['snowman', -8.6, 6.2, { s: 1.6, w: [.1, .68], say: 'ธารน้ำแข็งดูเหมือนอยู่นิ่ง แต่จริง ๆ เคลื่อนที่อยู่ตลอด' }], ['igloo', -9.4, -2.4, { s: 1.6, w: [.14, .7] }], ['fox', 7.6, -3.4, { s: 1.4, w: [.14, .7], say: 'น้ำแข็งพาก้อนหินไปด้วย เลยครูดพื้นหินเหมือนกระดาษทราย' }], ['seal', -3.4, 12.4, { s: 1.4, y: .2, a: 'swim', w: [.15, .74], say: 'ถ้าน้ำแข็งบนแผ่นดินละลาย ระดับน้ำทะเลจะสูงขึ้น' }], ['whale', 5, 12.2, { s: 1.3, y: 0, a: 'swim', w: [.72, 1.1], say: 'พอน้ำแข็งละลาย น้ำทะเลเข้ามาท่วมหุบเขาตัวยู กลายเป็นฟยอร์ด' }], ['kid', -7, 3.6, { s: 1.5, w: [.78, 1.1], say: 'หุบเขาตัวยูก้นกว้างและข้างชัน ดูต่างจากหุบเขาแม่น้ำชัดเจน' }], ['pine', -9.2, 6.4, { s: 1.8, w: [.8, 1.1] }], ['pine', 7.4, 2.4, { s: 1.7, w: [.8, 1.1] }], ['sheep', 8.4, 5, { s: 1.4, w: [.8, 1.1], a: 'walk', say: 'กองหินที่น้ำแข็งทิ้งไว้เรียกว่า มอเรน' }], nem(7, 7, -11, 2)],
  wind: [['camel', -2.4, 5.2, { s: 1.35, a: 'walk', say: 'ฝั่งที่รับลมจะลาดชันน้อย ฝั่งอับลมจะชันกว่า' }], ['camel', -5.2, 5.6, { s: 1.15, a: 'walk', say: 'เนินทรายรูปเสี้ยวหันปลายแหลมไปทางเดียวกับที่ลมพัดไป' }], ['fox', 6.6, 5.4, { s: 1, say: 'เม็ดทรายกระโดดสูงจากพื้นไม่มาก จึงขัดฐานหินให้คอดเป็นรูปเห็ด' }], ['tent', 6.8, -3.6, { s: 1.5, say: 'โครงการปลูกต้นไม้และทำรั้วช่วยชะลอไม่ให้ทรายรุกพื้นที่เกษตร' }], ['palm', 7.9, -5.6, { s: 1.6 }], ['palm', 5.4, -5.9, { s: 1.3 }], ['kid', 2, 6, { s: 1.05, say: 'ลมพาฝุ่นละเอียดไปได้ไกลข้ามทวีป แต่ทรายเม็ดใหญ่ไปได้ไม่ไกล' }], nem(-7.6, 2.4, -8.5, 1.4)],
  weathering: [['sheep', -5, -1.6, { s: .95, a: 'walk', say: 'การผุพังอยู่กับที่คือหินแตกหรือเปลี่ยนไปโดยยังไม่ถูกพัดพาไปไหน' }], ['frog', 4.2, 4.4, { s: .8, a: 'hop', say: 'น้ำแข็งมีปริมาตรมากกว่าน้ำราวร้อยละ 9 เลยดันรอยแตกให้กว้างขึ้น' }], ['bunny', 4.6, -1.4, { s: .85, a: 'walk', say: 'รากไม้และสัตว์ที่ขุดโพรงก็ช่วยให้หินแตกได้' }], ['tree', -6.2, -4.8, { s: 1.4, say: 'รากของผมชอนไชเข้าไปในรอยแตกของหิน' }], ['tree', 6, -4.8, { s: 1.3 }], ['flower', -3.6, 1, { s: .9, say: 'หินที่ผุพังผสมกับซากพืชซากสัตว์ กลายเป็นดินให้หนูเติบโต' }], ['flower', 3.4, .9, { s: .8, c: '#ffd23f' }], ['kid', -4.6, 4.6, { s: 1, say: 'เมืองร้อนชื้นอย่างไทย หินผุพังทางเคมีเร็วกว่าเมืองหนาวหรือแห้งแล้ง' }], nem(1.6, 2.2, -7.6, 1.2)],
  landslide: [['sheep', 3.4, -5.4, { s: .95, say: 'ต้นไม้ช่วยยึดดินไว้ ลาดเขาที่ถูกตัดไม้จึงเสี่ยงดินถล่มมากกว่า' }], ['bunny', 4.6, 5.8, { s: .85, a: 'walk', say: 'ฝนตกหนักติดต่อกันทำให้ดินอุ้มน้ำจนหนักและลื่น' }], ['cow', -5.6, -4.8, { s: 1, w: [0, .3], a: 'walk' }], ['sign', -2.6, 6.2, { s: 1.15, say: 'สัญญาณเตือน น้ำในลำธารขุ่นข้น มีเสียงดังจากภูเขา ให้รีบออกจากทางน้ำและขึ้นที่สูง' }], ['cloudy', 1, 0, { s: 2, y: 8.2, a: 'hang', w: [.06, .8], say: 'หนูคือเมฆฝน ตกหนักหลายวันติดกันอาจทำให้ดินถล่มได้' }], ['tree', -6, 2, { s: 1.2 }], nem(-5.4, 3, -8, 1.3)]
};
/* หน้าตาให้ของที่มีอยู่แล้วในฉาก */
import { Kit } from './cute-kit.js';
const EXTRA = {
  rockcycle(root, add) { root.traverse(o => { if (o.isMesh && o.geometry.type === 'SphereGeometry' && Math.abs(o.geometry.parameters.radius - .2) < .001) add(o, new Kit().a('s', '#fffdf6', [0, 0, 0], .5).face([0, 0, 0], .5, { w: .42, e: .15 }).mesh(), 0, 'หนูคือก้อนหิน เปลี่ยนจากหินอัคนี เป็นหินตะกอน เป็นหินแปร แล้วกลับเป็นแมกมาได้ วนไปไม่รู้จบ'); }); },
  weathering(root, add) { const b = []; root.traverse(o => { if (o.isMesh && o.geometry.type === 'BoxGeometry' && o.geometry.attributes.position.count > 1500) b.push(o); }); b.forEach((o, i) => { if (i % 2) add(o, new Kit().face([0, 0, 0], .5, { w: .34, e: .13, y: .1 }).mesh(), 0, i % 4 === 1 ? 'รอยแตกในตัวผมคือทางให้น้ำซึมเข้ามา' : 'ผมเป็นหินแกรนิต แข็งแรงมาก แต่เจอน้ำกับอากาศนาน ๆ ก็ผุได้', .02); }); }
};

export function toys(id, mod, st) {
  const L = SET[id]; if (!L) return null;
  return new Scene(L, mod && mod.root, st, EXTRA[id]);
}
const BASE = { controls: [.665, .07, -.87], volcano: [.661, 0, -.5] };
const src0 = s => s.children.find(c => c.type === 'Group' && c.children.length > 7 && Math.abs(c.scale.x - 1) > .01);
const V = new T.Vector3(), W = new T.Vector3(), R = new T.Raycaster(), DOWN = new T.Vector3(0, -1, 0), Q = new T.Quaternion();
const calm = matchMedia('(prefers-reduced-motion:reduce)');
export class Scene {
  constructor(list, src, st, extra, min = 1500) {
    this.st = st; this.src = src; this.min = min; this.k = 1; this.tk = 1; this.root = new T.Group(); this.it = []; this.fol = []; this.n = 0;
    this.scan();
    for (const [k, x, z, o] of list) {
      const m = TOY[k](o.c), g = new T.Group(), s = (o.s || 1) * (['moon', 'core', 'ufo', 'rocket', 'balloon'].includes(k) ? 1 : 1.28); g.add(m); g.scale.setScalar(.0001); this.root.add(g);
      const t = { k, x, z, o, g, m, s, on: 0, ph: o.ph ?? (x * 1.7 + z * 2.3), hop: 0, wl: m.getObjectByName('wl'), wr: m.getObjectByName('wr'), yy: 0 };
      if (o.lit) m.material = flat;
      if (o.a === 'globe') { const [la, lo] = o.at, a = la * D, b = lo * D; t.dir = new T.Vector3(Math.cos(a) * Math.cos(b), Math.sin(a), -Math.cos(a) * Math.sin(b)); }
      if (o.y == null && o.a !== 'globe') t.gr = this.find(x, z, o.ray);
      if (o.b && t.gr) t.gr = 'g';
      m.userData.toy = t; this.it.push(t);
    }
    if (extra && src) extra(src, (o, m, y, say, z = 0, lit) => { if (lit) m.material = flat; const g = new T.Group(), t = { fol: o, g, m, s: 1, o: { say }, hop: 0, on: 1, dz: z }; g.add(m); m.userData.toy = t; this.root.add(g); this.fol.push(t); });
    if (list.length && st.labelLayer) this.bind();
  }
  scan() {
    this.grids = []; this.solid = []; const src = this.src; if (!src) return; src.updateWorldMatrix(true, true);
    const go = o => {
      if (o === this.root) return; for (const c of o.children) go(c); if (!o.isMesh || o.isInstancedMesh) return; const m = [].concat(o.material)[0]; if (m.transparent) return;
      const p = o.geometry.attributes.position; if (!p) return;
      if (o.geometry.type === 'PlaneGeometry' && p.count > this.min && o.geometry.parameters.widthSegments) this.grids.push(this.grid(o)); else if (o.visible) this.solid.push(o);
    }; go(src);
  }
  /* พื้นที่เป็นตาราง: จำเลขจุดไว้แล้วอ่านความสูงได้ทันที ไม่ต้องยิงเส้นทุกเฟรม */
  grid(o) {
    const p = o.geometry.attributes.position, nx = o.geometry.parameters.widthSegments + 1, nz = Math.round(p.count / nx), M = o.matrixWorld, f = i => V.fromBufferAttribute(p, i).applyMatrix4(M).clone();
    const a = f(0), b = f(p.count - 1), c = f(Math.min(nx - 1, p.count - 1));
    return { o, p, nx, nz, x0: a.x, x1: b.x, z0: a.z, z1: b.z, ok: nx * nz === p.count && Math.abs(c.x - b.x) < .01 && Math.abs(a.x - b.x) > 1 && Math.abs(a.z - b.z) > 1 };
  }
  hAt(x, z) {
    let y = -1e9;
    for (const g of this.grids) {
      if (!g.ok) continue; const u = (x - g.x0) / (g.x1 - g.x0) * (g.nx - 1), v = (z - g.z0) / (g.z1 - g.z0) * (g.nz - 1); if (u < 0 || v < 0 || u > g.nx - 1 || v > g.nz - 1) continue;
      const i = Math.min(g.nx - 2, u | 0), j = Math.min(g.nz - 2, v | 0), a = u - i, b = v - j, k = j * g.nx + i, Y = n => g.p.getY(n);
      V.set(0, (Y(k) * (1 - a) + Y(k + 1) * a) * (1 - b) + (Y(k + g.nx) * (1 - a) + Y(k + g.nx + 1) * a) * b, 0); y = Math.max(y, V.y * g.o.matrixWorld.elements[5] + g.o.matrixWorld.elements[13]);
    }
    return y > -1e8 ? y : null;
  }
  find(x, z, ray) { return !ray && this.hAt(x, z) != null ? 'g' : 'r'; }
  cast(x, z) { R.set(W.set(x, 40, z), DOWN); R.far = 90; const h = this.src ? R.intersectObjects(this.solid.filter(o => o.visible), false)[0] : null; return h ? h.point.y : null; }
  bind() {
    const c = this.st.renderer.domElement, b = this.b = document.createElement('div'); b.className = 'cbub'; b.hidden = true; this.st.labelLayer.parentNode.appendChild(b);
    let d = null; this.pd = e => { d = [e.clientX, e.clientY]; };
    this.pu = e => {
      if (!d || !this.root.visible || Math.hypot(e.clientX - d[0], e.clientY - d[1]) > 8) return; const r = c.getBoundingClientRect();
      R.far = Infinity; R.setFromCamera(new T.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), this.st.camera);
      const h = R.intersectObject(this.root, true).find(q => { let o = q.object; while (o && !o.userData.toy) o = o.parent; return o; });
      if (!h) { b.hidden = true; this.sel = null; return; }
      let o = h.object; while (!o.userData.toy) o = o.parent; const t = o.userData.toy; t.hop = 1;
      if (t.o.say) { this.sel = t; b.textContent = t.o.say; b.hidden = false; b.style.animation = 'none'; void b.offsetWidth; b.style.animation = ''; clearTimeout(this.tm); this.tm = setTimeout(() => { b.hidden = true; this.sel = null; }, 11000); }
    };
    c.addEventListener('pointerdown', this.pd); c.addEventListener('pointerup', this.pu); this.c = c;
  }
  show(v) { if (this.root.visible !== v) { this.root.visible = v; if (!v && this.b) { this.b.hidden = true; this.sel = null; } } }
  tick(time, t, st, snap) {
    this.n++; const q = calm.matches ? 0 : 1, dt = Math.min(.05, Math.max(0, time - (this.last || time))); this.last = time; const cam = st.camera;
    if (this.min < 1500 && this.n % 45 === 0) this.scan();
    if (st.biome) this.k = st.biome.B.scale.x;
    /* บางฉากย่อขนาดตามจอมือถือ: ให้ตัวละครย่อและเลื่อนตาม */
    const B = BASE[st.id], ref = B && (this.ref || (this.ref = src0(this.src))); if (ref) this.k = ref.scale.x / B[0];
    const px = ref ? ref.position.x - B[1] * this.k : 0, py = ref ? ref.position.y - B[2] * this.k : 0;
    for (let i = 0; i < this.it.length; i++) {
      const e = this.it[i], o = e.o, g = e.g, m = e.m, w = o.w, want = (o.b ? st.biome && st.biome.f.b === o.b && st.biome.f.ani : !w || t == null || (t >= w[0] && t <= w[1])) ? 1 : 0;
      e.on += (want - e.on) * Math.min(1, dt * 7 + (this.n < 3 || snap ? 1 : 0)); g.visible = e.on > .03; if (!g.visible) continue;
      const pop = e.on * (1 + .18 * Math.sin(e.on * Math.PI)); g.scale.setScalar(e.s * pop * this.k * this.tk); if (this.near && o.a !== 'cam' && cam.position.distanceTo(g.position) < this.near) { g.visible = false; g.position.y = e.yy || g.position.y; }
      const T0 = time * q + e.ph; let x = e.x * this.k + px, z = e.z * this.k, y = o.y == null ? null : ref ? o.y * this.k + py : o.y, ry = o.r || 0, bob = 0, sq = 1 + .025 * Math.sin(T0 * 3.2); m.rotation.set(0, 0, 0);
      if (o.a === 'walk') { const c = Math.sin(T0 * .45), vx = Math.cos(T0 * .45); x += c * .7 * e.s * this.k; ry = vx > 0 ? 1.05 : -1.05; bob = Math.abs(Math.sin(T0 * 5)) * .05 * Math.min(1, Math.abs(vx) * 2); m.rotation.z = Math.sin(T0 * 5) * .04; }
      else if (o.a === 'hop') { const c = (T0 * .5) % 1; bob = c < .3 ? Math.sin(c / .3 * Math.PI) * .45 : 0; }
      else if (o.a === 'swim') { y += Math.sin(T0 * 1.3) * .07 * e.s;  m.rotation.x = Math.sin(T0 * 1.3 + 1) * .07; m.rotation.z = Math.sin(T0 * .9) * .05; x += Math.sin(T0 * .22) * .32 * e.s; }
      else if (o.a === 'leap') { const c = (T0 * .22) % 1, L = c < .42; const f = c / .42; y += L ? Math.sin(f * Math.PI) * 1.25 * e.s - .3 : -3; x += (f - .5) * 2.4 * e.s; m.rotation.x = L ? (f - .5) * 1.9 : 0; g.visible = L; }
      else if (o.a === 'fly') { const a = T0 * .7; x += Math.cos(a) * o.rad; z += Math.sin(a) * o.rad * .6; y += Math.sin(T0 * 1.6) * .16 * e.s; ry = -a; m.rotation.z = -.2; }
      else if (o.a === 'hang') { y += Math.sin(T0 * .8) * .16 * e.s; x += Math.sin(T0 * .16) * .7 * e.s; m.rotation.z = Math.sin(T0 * .7) * .03; }
      else if (o.a === 'bobup') y += Math.sin(T0 * 1.4) * .22 * e.s;
      else if (o.a === 'peek') y += Math.max(0, Math.sin(T0 * .7)) * .1 * e.s;
      else if (o.a === 'cell') { const a = e.ph + o.dir * time * q * .16; x += o.rx * Math.cos(a); y += o.ry * Math.sin(a) - .25; m.rotation.z = -Math.cos(a) * .15; }
      else if (o.a === 'orbit') { const a = e.ph + time * q * o.sp; x = Math.sin(a) * o.rad; z = Math.cos(a) * o.rad; }
      else if (o.a === 'globe') {
        /* ยืนหันหน้าหากล้อง เห็นหน้าเต็ม ๆ ไม่ใช่เห็นแต่หัว */
        const v = V.copy(e.dir).multiplyScalar(o.R || 6.05); g.position.copy(v); const f = W.copy(cam.position).sub(v).normalize(), up = new T.Vector3().copy(cam.up).addScaledVector(e.dir, .5); up.addScaledVector(f, .22 - up.dot(f)).normalize(); f.addScaledVector(up, -f.dot(up)).normalize(); const sx = new T.Vector3().crossVectors(up, f); g.position.addScaledVector(up, -.45 * e.s);
        if (e.dir.dot(cam.position) < 0) { g.visible = false; continue; }
        g.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(sx, up, f)); m.scale.set(1, sq, 1); this.hopTick(e, m, dt); continue;
      }
      if (y == null) { if (e.gr === 'g') y = this.hAt(x, z) ?? 0; else { if (e.cy == null || (this.n + i * 7) % 45 === 0) e.cy = this.cast(x, z) ?? e.cy ?? 0; y = e.cy; } e.yy = this.n < 60 && this.min < 1500 || this.n < 4 ? y : e.yy + (y - e.yy) * .35; y = e.yy - .025 * e.s * this.k; }
      g.position.set(x, y + bob * e.s * this.k + (o.dy || 0), z);
      if (o.a === 'orbit' || o.a === 'cam' || o.a === 'face') { W.copy(cam.position).sub(g.position); ry = Math.atan2(W.x, W.z); m.rotation.x = -Math.atan2(W.y, Math.hypot(W.x, W.z)) * (o.a === 'orbit' ? .6 : 1); if (o.tilt) m.rotation.z = o.tilt * Math.sign(o.sp); }
      else if (!o.r && !['walk', 'fly', 'leap'].includes(o.a)) { W.copy(cam.position).sub(g.position); ry = Math.max(-.7, Math.min(.7, Math.atan2(W.x, W.z))); }
      g.rotation.y = ry; m.scale.set(2 - sq, sq, 2 - sq); this.hopTick(e, m, dt);
      if (e.wl) { const f = Math.sin(T0 * 9) * .55; e.wl.rotation.z = -f; e.wr.rotation.z = f; }
    }
    for (const e of this.fol) {
      const o = e.fol, P = o.geometry.parameters; o.updateWorldMatrix(true, false); o.matrixWorld.decompose(V, Q, W); e.g.visible = o.visible && (!o.parent || o.parent.visible); e.g.position.copy(V);
      if (P.depth) { e.g.quaternion.copy(Q); if (!e.bb || this.n % 24 === 0) { o.geometry.computeBoundingBox(); e.bb = 1; } const b = o.geometry.boundingBox; const S = o.scale; e.m.position.set((b.min.x + b.max.x) / 2 * S.x, (b.min.y + b.max.y) / 2 * S.y + .04, b.max.z * S.z - .43 + e.dz); }
      else { W.copy(cam.position).sub(V); e.g.rotation.set(-Math.atan2(W.y, Math.hypot(W.x, W.z)) * .8, Math.atan2(W.x, W.z), 0, 'YXZ'); }
      this.hopTick(e, e.m, dt, 1);
    }
    if (this.sel) {
      const e = this.sel; e.g.getWorldPosition(V); V.y += (e.k === 'balloon' ? 2.4 : 1.25) * e.s; V.project(cam); const w = st.w, h = st.h, bw = this.b.offsetWidth / 2 + 8, bh = this.b.offsetHeight + 14;
      this.b.style.transform = `translate(${Math.max(bw, Math.min(w - bw, (V.x * .5 + .5) * w)).toFixed(1)}px,${Math.max(bh + 58, Math.min(h - 12, (-V.y * .5 + .5) * h)).toFixed(1)}px) translate(-50%,-100%)`; if (!e.g.visible) { this.b.hidden = true; this.sel = null; }
    }
  }
  hopTick(e, m, dt, k) { if (e.hop > 0) { e.hop = Math.max(0, e.hop - dt * 1.5); const f = 1 - e.hop, j = Math.abs(Math.sin(f * Math.PI * 2)) * (1 - f); if (!k) { m.position.y = j * .7; m.rotation.y = f * Math.PI * 2; } else m.rotation.z = Math.sin(f * 12) * .2 * (1 - f); } else if (!k) { m.position.y = 0; } }
  dispose() {
    clearTimeout(this.tm); if (this.c) { this.c.removeEventListener('pointerdown', this.pd); this.c.removeEventListener('pointerup', this.pu); this.b.remove(); }
    this.root.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (o.material.map) o.material.dispose(); } });
  }
}

/* ฉากย่อยภูมิอากาศ */
const an = (b, L) => L.map(([k, x, z, s, a, say, y]) => [k, x, z, { b, s, a, say, ...(y != null ? { y, rad: .5 } : {}) }]);
const CSET = {
  gcirc: [['moon', -1.5, -.3, { s: .17, y: -.95, a: 'face', lit: 1, say: 'ลมพัดจากบริเวณความกดอากาศสูงไปหาความกดอากาศต่ำ แล้วเบนเพราะโลกหมุน' }]],
  ocean: [['moon', -1.28, -.4, { s: .17, y: 1.02, a: 'face', lit: 1, say: 'กระแสน้ำผิวหน้าเกิดจากลมเป็นหลัก ส่วนน้ำขึ้นน้ำลงเกิดจากแรงดึงดูดของผมกับดวงอาทิตย์' }], ['whale', 0, 0, { s: .13, a: 'globe', R: 1.03, at: [28, -45], say: 'กระแสน้ำอุ่นและเย็นช่วยกระจายความร้อนไปทั่วโลก' }], ['turtle', 0, 0, { s: .12, a: 'globe', R: 1.03, at: [-22, -18], say: 'ตรงที่กระแสน้ำอุ่นพบกระแสน้ำเย็น มักมีปลาชุกชุม' }]],
  koppen: [['moon', -1.28, -.4, { s: .17, y: 1.02, a: 'face', lit: 1, say: 'เคิปเปนแบ่งภูมิอากาศจากอุณหภูมิและปริมาณฝน โดยดูจากพืชพรรณที่ขึ้นได้' }]],
  atmos: [],
  seasons: [['rocket', 0, 0, { s: .2, y: .55, lit: 1, a: 'orbit', rad: 1.9, sp: -.14, ph: 2.6, tilt: 1.2, say: 'ฤดูกาลเกิดเพราะแกนโลกเอียง 23.5 องศา ไม่ใช่เพราะโลกอยู่ใกล้หรือไกลดวงอาทิตย์' }]],
  enso: [['palm', -1.27, .14, { s: .19, y: -.13, say: 'ปีเอลนีโญ ฝั่งอินโดนีเซียและออสเตรเลียมักแล้งกว่าปกติ ไทยก็มักมีฝนน้อยลงด้วย' }], ['palm', -1.2, -.16, { s: .17, y: -.13 }], ['boat', -.2, .12, { s: .2, y: -.18, a: 'swim', r: 1, say: 'ปกติลมสินค้าพัดน้ำอุ่นไปกองทางตะวันตกของแปซิฟิก' }], ['fish', .72, .36, { s: .2, y: -.52, a: 'swim', r: -1.1, say: 'น้ำผุดเย็นพาธาตุอาหารขึ้นมา ทะเลเปรูจึงมีปลาชุก ปีเอลนีโญน้ำผุดอ่อนลง ปลาจึงลดลง' }], ['whale', .45, -.08, { s: .15, y: -.16, a: 'swim', say: 'ลานีญาคือช่วงที่ลมสินค้าแรงกว่าปกติ ฝั่งตะวันตกฝนมากขึ้น' }], ['goat', 1.24, .28, { s: .14, y: -.12, say: 'ฝั่งเปรูปกติแห้งแล้ง แต่ปีเอลนีโญอาจมีฝนหนักและน้ำท่วม' }]],
  controls: [['sheep', .15, .36, { s: .15, a: 'walk', say: 'ยิ่งสูงยิ่งหนาว อุณหภูมิลดราว 6.5 องศาเซลเซียสต่อความสูง 1 กิโลเมตร' }], ['camel', 1.72, .3, { s: .17, say: 'ฝั่งหลังเขาที่ลมแห้งไหลลงมา เรียกว่าเขตเงาฝน' }], ['whale', -1.35, .1, { s: .16, y: -.86, a: 'swim', say: 'ทะเลร้อนช้าเย็นช้า เมืองชายทะเลจึงอุณหภูมิไม่ต่างกันมากตลอดปี' }], ['bunny', .8, .38, { s: .12, a: 'walk' }]],
  volcano: [['sheep', 1.25, -.35, { s: .2, a: 'walk', say: 'ภูเขาไฟกรวยสลับชั้นสูงชัน เพราะลาวากับเถ้าสะสมสลับกันเป็นชั้น' }], ['bunny', -1.3, -.35, { s: .18, say: 'ภูเขาไฟรูปโล่ลาดกว้าง เพราะลาวาเหลวไหลไปได้ไกล' }], ['tree', -1.45, -1.3, { s: .26 }], ['tree', 1.45, -1.25, { s: .28 }], ['magma', 0, .04, { s: .2, y: -1.2, a: 'bobup', say: 'อยู่ใต้ดินเรียกหนูว่า แมกมา พอไหลออกมาบนผิวโลกเรียกว่า ลาวา' }]],
  biome: [
    ...an('rain', [['elephant', -.2, 1.1, .36, 'walk', 'ป่าฝนเขตร้อนมีพืชและสัตว์หลากหลายที่สุดบนบก'], ['frog', 1.5, 1.2, .24, 'hop', 'ป่าฝนได้ฝนมากเกือบตลอดปี พื้นป่าจึงชื้นอยู่เสมอ'], ['tiger', -1.7, 1.15, .32, 0, 'ดินป่าฝนมีธาตุอาหารน้อยกว่าที่คิด เพราะฝนชะล้างไปมาก'], ['birdY', .5, .4, .28, 'fly', '', .95], ['birdP', -.8, .3, .26, 'fly', '', 1.05]]),
    ...an('sav', [['giraffe', -1.2, 1.05, .42, 0, 'สะวันนามีฤดูฝนสลับฤดูแล้งชัดเจน หญ้าสูง มีต้นไม้ห่าง ๆ'], ['elephant', .4, 1.1, .38, 'walk', 'ผมเดินตามหาแหล่งน้ำในฤดูแล้ง'], ['birdY', 1.2, .3, .24, 'fly', '', .5]]),
    ...an('desert', [['camel', -.1, 1.1, .38, 'walk', 'โหนกของผมเก็บไขมัน ไม่ได้เก็บน้ำนะ'], ['fox', 1.6, 1.15, .27, 0, 'ทะเลทรายมีฝนน้อยกว่าราว 250 มิลลิเมตรต่อปี กลางวันร้อน กลางคืนเย็นจัด'], ['fox', -1.8, 1.1, .24, 0, 'หูใหญ่ช่วยระบายความร้อน']]),
    ...an('grass', [['cow', -1.1, 1.1, .34, 'walk', 'ทุ่งหญ้าเขตอบอุ่นดินดีมาก เป็นแหล่งปลูกข้าวสาลีและเลี้ยงสัตว์'], ['bunny', .5, 1.2, .24, 'walk', 'ฝนไม่มากพอให้เป็นป่า จึงกลายเป็นทุ่งหญ้ากว้าง'], ['sheep', 1.6, 1.0, .3, 'walk', 'แพรรีในอเมริกาเหนือและสเตปป์ในยูเรเซียคือทุ่งหญ้าแบบนี้']]),
    ...an('decid', [['bear', -1.2, 1.15, .34, 0, 'ป่าผลัดใบเขตอบอุ่นมี 4 ฤดู ใบไม้เปลี่ยนสีแล้วร่วงก่อนหน้าหนาว'], ['bunny', .5, 1.2, .24, 'walk', 'ใบไม้ที่ร่วงทับถมทำให้ดินอุดมสมบูรณ์'], ['fox', 1.6, 1.1, .27, 'walk']]),
    ...an('taiga', [['bear', -1.1, 1.15, .35, 0, 'ป่าสนไทกาเป็นไบโอมป่าบนบกที่กว้างที่สุดในโลก'], ['fox', .7, 1.2, .28, 'walk', 'ต้นสนทรงกรวยช่วยให้หิมะไถลลง กิ่งจึงไม่หัก'], ['bunny', 1.7, 1.1, .23, 'hop']]),
    ...an('tundra', [['polar', -1, 1.1, .38, 0, 'ใต้ดินทุนดรามีชั้นดินเยือกแข็งคงตัว ต้นไม้ใหญ่จึงหยั่งรากไม่ได้'], ['bunny', .6, 1.2, .25, 'hop', 'หน้าร้อนที่นี่สั้นมาก พืชจึงเตี้ยและโตเร็ว'], ['snowman', 1.6, 1.0, .3, 0, 'ถ้าดินเยือกแข็งละลาย จะปล่อยแก๊สเรือนกระจกออกมาเพิ่ม']]),
    ...an('mtn', [['yak', -1.2, 1.1, .36, 'walk', 'ขึ้นเขาสูงเหมือนเดินทางไปขั้วโลก พืชเปลี่ยนไปตามความสูง'], ['goat', .6, 1.15, .32, 0, 'บนที่สูงอากาศเบาบางและหนาวกว่าด้านล่าง'], ['sheep', 1.7, 1.05, .28, 'walk']])]
};
const isSun = o => { const m = o.material, c = m && m.color; return o.isMesh && o.geometry.type === 'SphereGeometry' && m.type === 'MeshBasicMaterial' && c && c.r > .9 && c.g > .35 && c.g < .9 && c.b < .2; };
const sunFace = (src, add) => src.traverse(o => { if (isSun(o)) { const s = o.geometry.parameters.radius; add(o, new Kit().a('s', '#ffd84f', [0, 0, 0], s * 1.12).face([0, 0, 0], s * 1.12, { w: .36, e: .13 }).mesh(), 0, 'ฉันคือดวงอาทิตย์ พลังงานเกือบทั้งหมดที่ขับเคลื่อนลม ฝน และกระแสน้ำมาจากฉัน', 0, 1); } });
const CX = { seasons: sunFace, controls: sunFace, coast: sunFace };
export function climToys(id, st) { const L = CSET[id] || [], x = CX[id]; return L.length || x ? new Scene(L, st.scene, st, x, 200) : null; }
