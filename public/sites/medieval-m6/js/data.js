/* เส้นเวลาของเรื่องสมัยกลาง */
'use strict';
const D = {};
D.num = n => Math.round(n).toLocaleString('en-US');
D.timeline = [
  { y: 476, t: 'โรมันตะวันตกล่ม', c: 1, s: 'feudal' }, { y: 622, t: 'ฮิจเราะห์', c: 3, s: 'wisdom' }, { y: 800, t: 'สวมมงกุฎชาร์เลอมาญ', c: 2, s: 'church' }, { y: 1054, t: 'คริสตจักรแยก', c: 2, s: 'church' },
  { y: 1095, t: 'เรียกร้องครูเสด', c: 3, s: 'crusade', a: 0 }, { y: 1099, t: 'ยึดเยรูซาเลม', c: 3, s: 'crusade', a: 2 }, { y: 1187, t: 'ซาลาดินยึดคืน', c: 3, s: 'crusade', a: 3 }, { y: 1215, t: 'มหากฎบัตร', c: 1, s: 'feudal' }, { y: 1347, t: 'กาฬโรค', c: 1, s: 'feudal' }, { y: 1453, t: 'คอนสแตนติโนเปิลแตก', c: 3, s: 'crusade' }
];
window.D = D;
