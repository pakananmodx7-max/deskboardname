# Font Provenance — ชุดฟอนต์ใน Rendering Environment (เครื่องทดลอง)

28 พ.ย. 2569 · **ไฟล์ฟอนต์ไม่อยู่ใน repository** — เอกสารนี้บันทึกแหล่งที่มา รุ่น checksum และหลักฐานสัญญาอนุญาตเท่านั้น

## 1. มาตรฐานโรงเรียน

ฟอนต์ข้อความทั่วไป **TH SarabunPSK 16 pt** · กระดาษ **A4** (`SAKNGAM_STANDARD` ใน `fidelity/docx/standardize.ts`)

## 2. แหล่งที่มา

| รายการ | ค่า |
|---|---|
| แหล่งที่ได้ไฟล์ | Git repository สาธารณะ `github.com/sansirit/sipa-fonts` (mirror ของชุด "ฟอนต์แห่งชาติ" 13 ฟอนต์) |
| Commit | `5bc76de965aaa304f693997a9276ccc766314d22` (18 ต.ค. 2563) |
| วันที่นำมาใช้ | 28 พ.ย. 2569 |
| ติดตั้งที่ | `~/.fonts/th-sarabun/` ของเครื่องทดลอง (ไม่ใช่ Production; ไม่ใช่ VPS) |
| สถานะ | **ชุดทดลอง** — เนื้อไฟล์ระบุลิขสิทธิ์ DIP/SIPA และรุ่น 1.000 แต่มาจาก mirror ของบุคคลที่สาม: รอเจ้าของยืนยันว่าตรงกับชุดที่โรงเรียนใช้ หรือส่งชุดของโรงเรียนมาแทน |

## 3. รายการไฟล์ รุ่น และ SHA-256

| Family | Style | Version (name table) | ไฟล์ในแหล่งที่มา | SHA-256 |
|---|---|---|---|---|
| TH SarabunPSK | Regular | 1.000 | `THSarabun.ttf` | `2936ea292bf2b82c572ed50837dc4a04170076b561bbfc5a9306037a989b470a` |
| TH SarabunPSK | Bold | 1.000 | `THSarabun Bold.ttf` | `969fe7493a68f136dab33f51fabcbcaa44fe040582bec1a575e707f1850eb06c` |
| TH SarabunPSK | Italic | 1.000 | `THSarabun Italic.ttf` | `9fd6e9672f5a78edf186591b8a9f376b8c27d0aac37875f818670a075995cec9` |
| TH SarabunPSK | Bold Italic | 1.000 | `THSarabun BoldItalic.ttf` | `d52e0c8a058afc18f45c50b90f48de5954a46c0868ac826932ba5248b128ffc0` |
| TH SarabunIT๙ | Regular | 1.000 | `THSarabunIT๙.ttf` | `d39887e71f9d17b7c02c1dce28e99f40f9f1cc04de2abb8a9081c146a9258b06` |
| TH SarabunIT๙ | Bold | 1.000 | `THSarabunIT๙ Bold.ttf` | `b888a24016eedea974c4d7c8a9d0121d9f98771bd37b25a1601069bca7f20d37` |
| TH SarabunIT๙ | Italic | 1.000 | `THSarabunIT๙ Italic.ttf` | `3930a6f8c95311512ff8df45275d1380ee351f331410e2ccce9151d58cdf67a6` |
| TH SarabunIT๙ | Bold Italic | 1.000 | `THSarabunIT๙ BoldItalic.ttf` | `8c3390c524ca8ec3cb5d32ced4e1b51abbc7fb4465e4d19e1d5c14894749fb3b` |

ตรวจด้วย `fc-match`: `TH SarabunPSK`, `:bold`, `:italic`, `:bold:italic` ได้ไฟล์ของ family เดียวกันครบ 4 แบบ (ไม่ใช่ฟอนต์ทดแทน)
หมายเหตุ: แหล่งที่มามี `THSarabun Bold Italic.ttf` อีกไฟล์ (รุ่นภายในต่างกัน) — ไม่ได้ติดตั้ง เพื่อให้ทั้ง 4 แบบเป็นรุ่น 1.000 เดียวกัน

## 4. หลักฐานสัญญาอนุญาต

ข้อความที่ฝังอยู่ในไฟล์ฟอนต์ (name table: copyright = nameID 0, license = nameID 13) ของ TH SarabunPSK:

- ลิขสิทธิ์: *Department of Intellectual Property (DIP), Ministry of Commerce and Software Industry Promotion Agency (Public Organization) (SIPA)* — ผู้สร้าง: Suppakit Chalermlarp
- **Font Computer Program License Agreement** ข้อ (1): *"Allow to use without any charges and allow to reproduce, study, adapt and distribute this Font Computer Program. Neither the original version nor adapted version of Font Computer Program may be sold by itself, except bundled and/or sold with any computer program."*
- ข้อ (2)–(4): การดัดแปลงต้องแจ้งเจ้าของลิขสิทธิ์, ฟอนต์ดัดแปลงห้ามใช้ชื่อสงวน (รวม "TH Sarabun PSK"), และต้องเผยแพร่ภายใต้สัญญาเดียวกัน

การใช้งานของโครงการอยู่ในขอบเขตนี้: ติดตั้งบนเครื่อง render, ฝังแบบ subset ลง PDF, ไม่ดัดแปลง ไม่ขาย

## 5. ฟอนต์ที่**ไม่**ติดตั้งและจะไม่ดาวน์โหลด/แจกจ่าย

Times New Roman, Angsana New, Cordia New, Calibri, Arial, Aptos, Courier New, Segoe UI Symbol, Wingdings — ฟอนต์ลิขสิทธิ์ของผู้ผลิตซอฟต์แวร์ (`PROPRIETARY_FONTS` ใน `fidelity/fonts/policy.ts`)
เมื่อเอกสารใช้ฟอนต์เหล่านี้ ระบบ: แจ้งเตือน → เสนอ (ก) คงต้นฉบับและส่งออก DOCX ให้ Microsoft Word ของผู้ใช้เป็นผู้ render (ข) เปลี่ยนเป็น TH SarabunPSK (ค) เจ้าของติดตั้งสำเนาที่มีสิทธิ์ใช้งานเอง

ฟอนต์ Sarabun (Google, OFL-1.1) มีใน `node_modules` เป็น devDependency สำหรับทดสอบ**กลไก**ของ PDF ใน CI เท่านั้น — ไม่ได้ติดตั้งในระบบ render และไม่ใช้แทน TH SarabunPSK

## 6. สิ่งที่รอเจ้าของ

- [ ] ยืนยันชุดฟอนต์ (เทียบ SHA-256 ข้างต้นกับไฟล์ที่โรงเรียนใช้ หรือส่งชุดของโรงเรียน)
- [ ] ตัดสินว่าจะนำฟอนต์เข้า repository/Storage หรือคงไว้เฉพาะบน Rendering Environment (ปัจจุบัน: เฉพาะบนเครื่อง render)
