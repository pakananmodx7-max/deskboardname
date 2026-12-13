# HANDOFF — Smart Exam Studio (Phase 11)

> เอกสารส่งต่องานสำหรับ session ใหม่ อ่านไฟล์นี้แล้วทำงานต่อได้โดยไม่ต้องอาศัยบทสนทนาเก่า
> อัปเดตล่าสุด: 2026-12-13 — **Production ปัจจุบัน = `2100884`** (ดูข้อ 15–17; ข้อ 1 เป็นประวัติ)

## 1. Repository / Branch / Commit

- Repo: `pakananmodx7-max/deskboardname`, โคลนที่ `/home/user/deskboardname`
- Branch งาน: `feature/smart-exam-studio`
- Commit ล่าสุดก่อน handoff: `4b39ab7` (docs 11.9) — งานใหม่ของ handoff นี้ commit ต่อจากนั้น (ดู `git log`)
- **Production branch**: `claude/classroom-management-ui-prototype-m8jk44` = `ce5a0b7` — **Deploy แล้วผ่าน Vercel**
  (12 ธ.ค. 2569, ผู้ใช้อนุมัติ; Vercel success, deployment `FPsGgfhU6trdWuihMSwKEf5jYtEr`; ก่อนหน้า `665181b`)
  มี Phase 11.11 วิเคราะห์ผลสอบ + UI/UX Polish; ไม่มี migration ใหม่ (Production ยังเป็น 0056)
  Rollback: Vercel Instant Rollback ไป `665181b` (ไม่มีขั้นตอนฐานข้อมูล)
  Smoke (ไม่ล็อกอิน) บน www.krunameclass.com: หน้า public โหลด, หน้าที่ต้องล็อกอิน redirect ถูก, ไม่มี console error / HTTP ≥ 400, bundle มีข้อความของ build ใหม่
- ห้าม force push, ห้าม deploy หรือ fast-forward Production branch โดยไม่ได้รับอนุมัติเป็นรายครั้ง

## 2. สถานะ Phase

| Phase | สถานะ |
|---|---|
| 11.0–11.9 (Studio, กระดาษคำตอบ, ข้อสอบอัตนัย, เฉลย, OMR, ตรวจทาน, คะแนนข้อเขียน, รวมคะแนน, ลง Gradebook) | เสร็จ + ผ่าน regression ใน test environment + deploy แล้ว (`4b39ab7`) |
| **11.10 เผยแพร่คะแนน (Score Publication)** | เสร็จ + ผ่าน Quality Gate ใน test environment + **deploy แล้ว (`665181b`) + 0056 ติดตั้งบน Production แล้ว** — ยังไม่ได้ smoke test บนเว็บจริง |
| **Smart Document Scanner** | เสร็จ + ผ่านเทสใน test environment + deploy แล้ว (`665181b`); มือถือจริง/กระดาษจริง NOT TESTED |
| **OMR BUG จากกระดาษจริง** | แก้ใน simulation เสร็จ + regression ผ่าน (ดูข้อ 6); **Physical = NOT TESTED, รอภาพถ่ายจริงจากผู้ใช้** |
| **11.11 วิเคราะห์ผลสอบ (Exam Analytics)** | เสร็จบน branch (ไม่มี migration) + ผ่าน Quality Gate ใน test environment — regression 12 ชุดบน `46b1a1e` ผ่านครบ (ดูข้อ 4) — **deploy แล้ว `ce5a0b7`** (ยังไม่ได้ทดสอบบนเว็บจริงด้วยบัญชีครู); ดู `ANALYTICS.md` |
| **UI/UX Polish (Modern RawBlock — Academic)** | เสร็จบน branch (UI only, ไม่มี migration) — commit `652c7da` … `b998a1e`; ดู `UI_AUDIT.md` (Closure report) และ `docs/design-system/CSS_ARCHITECTURE.md`; regression 12 ชุดบน `b998a1e` (11/12 + portal-qa 88/89 ข้อเดิม) — **deploy แล้ว `ce5a0b7`** |
| **11.12 Final Acceptance** | ตรวจรับฝั่งซอฟต์แวร์เสร็จใน test environment (ดู `ACCEPTANCE_11_12.md`): End-to-End 108/108, regression 15 ชุดบน `ce5a0b7` = 14 ผ่าน + portal-qa 88/89 (ข้อ password-reset เดิม), vitest 4121, เว็บจริงแบบไม่ล็อกอิน PASS — **ยังไม่ปิด**: รอหลักฐานจากของจริง 3 เรื่อง (ข้อ 9) · ข้อเสนอ: GO คงรุ่นบน Production + ทดลองกับห้องทดสอบ, NO-GO ใช้ OMR กับข้อสอบจริง |

## 3. Migrations

Local test DB `classn_hermes_it` (psql ตรง, หลังรัน migration ต้อง `notify pgrst, 'reload schema'`):

- 0041–0056 ติดตั้งครบ (0056 ลองรันซ้ำแล้ว idempotent)
- หมายเหตุ: `0046_attendance_unmark` อยู่บน branch `feature/attendance-unmark` เท่านั้น ไม่อยู่บน branch นี้

Production (Supabase ของจริง — ผู้ใช้เป็นคนรันเองผ่าน SQL Editor):

- **ยืนยันด้วยผลตรวจจริง 12 ธ.ค. 2569** (`sql/production_status_0047_0056.sql`): 0047, 0048, 0050–0056 ติดตั้งครบ;
  0049 ตอนแรกไม่ได้ติดตั้ง → **ผู้ใช้ติดตั้งเองแล้ววันเดียวกัน** post-check ตรง และสถานะ 0047–0056 เป็น true ครบ 14/14 (ดู `REMEDIATION_0049.md` ข้อ 8) — **Production มี 0047–0056 ครบแล้ว** **⚠ ล้าสมัย: ผลตรวจรอบถัดมาในวันเดียวกันพบตาราง 3 และฟังก์ชัน 6 ของ 0049 หายไปอีก (bucket `exam-assets` ยังอยู่) — ดู REMEDIATION_0049.md ข้อ 9; จากนั้นติดตั้งซ้ำและตรวจสถานะได้ 14/14 true อีกครั้ง (ข้อ 10); ยังไม่ยืนยัน policy `exam_assets_*` และการเปิดหน้าเว็บจริง**
- 0047, 0048, 0050: ผู้ใช้ยืนยันว่า "รันหมดแล้ว"
- 0051–0055: ผู้ใช้รันชุดไฟล์ที่เตรียมให้แล้วตามลำดับ และระบบ scan ใช้งานบน Production ได้จริง (ไปถึงขั้น
  "ไม่พบกระดาษคำตอบในภาพ") จึงถือว่าติดตั้งแล้วโดยอนุมาน **แต่ไม่มีผลตาราง post-check แปะยืนยันในแชต**
- **0056: ติดตั้งบน Production แล้ว (12 ธ.ค. 2569)** — ผู้ใช้รันชุดสามไฟล์เอง และแปะผล
  `0056_postcheck.sql` ในแชต: แถว 1–17 เป็น true ครบ, info 18–20 true (ยังไม่มีการเผยแพร่ใด ๆ)

## 4. ผลทดสอบล่าสุดที่ยืนยันแล้ว

- CI ของ `4b39ab7`: ผ่านทั้ง 6 jobs
- Regression 11.9 (ก่อน handoff): 11 ชุดผ่านครบ — exam-gradebook 124, score-center 99, written-scores 129,
  scan 105, studio 57, sheets 104, written 142, key 148, student-portal 38, exam-review 197 (รันซ้ำ), portal-qa 89 (รันซ้ำ)
- หลังแก้ OMR + งาน 11.10: `tsc` ผ่าน, oxlint 108 warnings / 0 errors (เท่า baseline),
  vitest scan 44 + notifications/publication 81 ผ่าน
- Regression หลังแก้ OMR (รอบ 12 ธ.ค.): `exam-scan-it` exit 0, `exam-review-it` 197/197,
  camera sweep (`SCAN_SWEEP=1`) ผ่าน — รวมการแก้เพิ่ม: แผ่นจริงที่ QR ถูกบังรายงานเป็น `no_qr` ไม่ใช่ "ไม่พบกระดาษ"
- `exam-publication-it.mjs` (ชุดใหม่ 11.10): **102/102 ผ่าน** (รอบแรก 94/102 และรอบสอง 95/102 — FAIL ทั้งหมด
  มาจากสคริปต์เทสเอง: เลขคาดหวัง set-up, helper sync ข้าม CONFLICT, ข้อมูลค้างจากรอบก่อนเพราะตาราง
  publication ลบไม่ได้โดยดีไซน์ → fixture ล้างใน replica mode, และ baseline sgs ต้องเก็บใหม่หลัง re-sync ที่ตั้งใจ)
- Regression หลัง wiring 11.10 (chain reg1110e): exam-studio 57/57, exam-gradebook, portal-qa ผ่าน (exit 0);
  student-portal ตก 1 เช็คเพราะโน้ตหน้าคะแนนไม่มีคำว่า "กลางภาค" แล้ว → แก้ข้อความแล้ว รันซ้ำรอบ sds1
- commit `12fc39d` push แล้ว (งาน 11.10 + แก้ OMR no_qr)

- **Regression 11.11 บน `46b1a1e` (stack เปิด `STACK_STORAGE=1`, ไม่มีไฟล์ค้างแก้ทุกชุด (dirty=0)):** exam-analytics 70/70,
  exam-studio 57/57, exam-sheets 104/104, exam-key 148/148, exam-scan 106/106, exam-review 197/197,
  exam-written-scores 129/129, exam-score-center 99/99, exam-gradebook 124/124, exam-publication 102/102,
  student-portal 38/38, portal-qa 89/89; vitest 4118 passed; CI `25dfb5f` และ `46b1a1e` ผ่าน
- **บทเรียน:** รอบแรก exam-scan ตก 68/80 เพราะเปิด stack โดยไม่ได้ใส่ `STACK_STORAGE=1` (storage ตอบ 404) —
  เปิด stack ด้วย `STACK_STORAGE=1 bash scripts/hermes-local-stack/up.sh hs256` เสมอ (พอร์ต 54980 = storage ห้ามใช้ในชุดเทส)

## 4ข. UI/UX Polish — สถานะและวิธีทำงานต่อ

- ธีม Studio อยู่ใต้ `.theme-academic` เท่านั้น (`src/index.css`) + `ThemeScope` ส่งคลาสเข้า Dialog/Sheet; Student Portal ยังเป็น `.student-portal` สีฟ้า
- Components กลางใหม่: `Notice`, `StatGrid`, `TableFrame`, `Stepper`, `FilterChip`, `useScrollEdges` — ใช้ตัวนี้แทนการเขียน CSS ซ้ำ
- เมนู Studio 13 รายการ 4 กลุ่ม: `studioNavGroups` ใน `src/features/exam-studio/studio-nav.ts` (เทส `studio-nav.test.ts`)
- Regression: UI-1 `652c7da` และรอบสุดท้าย `b998a1e` — ผลอยู่ในรายงาน/ข้อ 4 เมื่อรันเสร็จ
- ค้าง: ภาพอ้างอิง stepper จากผู้ใช้ยังไม่ได้รับ; ยังไม่ทดสอบบนมือถือจริง
- Regression รอบสุดท้ายบน `b998a1e`: 11/12 ชุดผ่าน; **portal-qa 88/89** — ข้อที่ไม่ผ่านคือ "student password-reset request" (ไม่ผ่าน 2 รอบติด)
  ตรวจแล้ว **ไม่ใช่ regression จาก UI**: probe แบบเดียวกับเทส (กรอกทันทีหลังเปิดหน้า แล้วกดส่ง) 5 รอบต่อ commit →
  Production `665181b` ไม่ผ่าน 3/5, UI-1 `652c7da` 3/5, `b998a1e` 2/5; อีกรอบบน `665181b` ที่บันทึก event: ไม่ผ่าน 1/5 โดยช่องอีเมล**ว่างตอนกด**
  (`invalid` → ไม่ส่งคำขอ) — เป็น race เดิมของหน้า: ค่าที่กรอกภายใน ~0.5 วินาทีแรกหลังเปิดหน้าอาจหาย (คนจริงพิมพ์ไม่ทันช่วงนั้น)
  "double navigation" เป็น event การโหลดหน้าของเบราว์เซอร์เอง (`history.length` = 2 = about:blank + หน้า) ไม่ใช่แอป redirect
  ยังไม่แก้ (ผู้ใช้สั่งให้บันทึกเป็น known issue — ดู `BACKLOG.md`); สาเหตุที่น่าจะเป็น: `StartupGate` ใส่ `inert` ช่วงเริ่มต้น — เสนอแก้แยก: หาเหตุที่ state ของฟอร์มถูกรีเซ็ตช่วงเริ่มต้น แล้วให้เทสรอฟอร์มพร้อมก่อนกรอก

## 5. Phase 11.10 — ทำแล้ว / เหลือ

ทำแล้ว (อยู่ใน working tree / commit ของ handoff นี้):

- `supabase/migrations/0056_exam_score_publication.sql` — snapshot publications / items (live = `ended_at is null`),
  history, outbox (dedupe + retry ≤5), RPC: `exam_publication_overview/detail/rows/log`, `publish_exam_scores`
  (all-or-nothing, advisory lock, request-key replay, partial ต้อง confirm), `revoke_exam_scores`,
  `deliver_exam_score_notices`, `my_exam_results` (ประตูเดียวของนักเรียน, เห็นเฉพาะ snapshot live ของตัวเอง)
- `src/features/exam-studio/publication/model.ts` + `model.test.ts` (18 เทส), `src/services/exam-publication-service.ts`,
  `publication/publication-ui.tsx`, `src/pages/teacher/exams/exam-publication-page.tsx` (หน้า `:examId/publication`)

ทำเพิ่มแล้ว (รอบนี้): หน้า list `/teacher/exams/publication` + หน้า history `/:examId/publication/history` +
หน้านักเรียน `/student/grades/exams` (การ์ดลิงก์จากหน้าคะแนน + แก้โน้ต), router 4 เส้นทาง, studio-nav รายการที่ 13
(`เผยแพร่คะแนนสอบ`, `activeStudioKey` ครอบ `<examId>/publication(/history)`), exam-studio-it assert 13 เมนู,
notification-model type `exam_scores_published` (ไอคอน graded, target `/student/grades/exams`, ไม่มีคะแนนใน payload),
ลิงก์จากหน้า gradebook, `exam-publication-it.mjs` (~102 เช็ค DB+browser), `PUBLICATION.md`, ชุด SQL 0056

เหลือ (งาน #105): รอผล chain sds1 (exam-scan + student-portal หลังแก้โน้ต), commit งาน Smart Document Scanner,
push, CI, รายงานภาษาไทย

## 5ข. Smart Document Scanner (งานต่อจาก 11.10 — spec "OMR CAMERA ENHANCEMENT")

ทำแล้ว (ยังไม่ commit ณ จุดที่เขียน): โมดูลใหม่ `src/features/exam-studio/scan/scanner/` —
`probe-worker.ts` (live probe ด้วย `readPage` เดิม ~2 เฟรม/วิ), `verdict.ts` (สถานะ+คำแนะนำไทยจาก trace/warnings
ของ engine เอง + reducer auto-capture), `stability.ts` (จับกล้องนิ่ง), `enhance.ts` (ปรับแสงเฉพาะการแสดงผล,
gain เท่ากันทุก channel — OMR ไม่อ่านภาพนี้), `manual.ts` (ลาก 4 มุม → warp → เข้าการตรวจปกติ),
`use-doc-scanner.ts` (กล้อง/torch/สลับกล้อง/countdown), `scanner-dialog.tsx` แทน `camera-dialog.tsx` (ลบแล้ว);
wire ที่ `exam-scan-page.tsx`; เทส `scanner/scanner.test.ts` 22 เช็ค (รวม probe บน engine จริง: A5 ready,
A4 สองชุด 2 outlines, โต๊ะเปล่า searching); exam-scan-it เพิ่ม assert sds-status/sds-auto; เอกสารท้าย OMR_SCANNER.md
ของจริงบนกระดาษ/มือถือจริง: **NOT TESTED**

สถานะปิดงาน (commit `f8bd478` + `6056611`, push + CI ผ่านแล้วทั้งคู่): probe worker แยกทำ build PWA พัง
(OpenCV ซ้ำ ~11MB เกิน workbox limit) → ยุบ probe เป็น message บน omr-worker เดิม + เพิ่ม `cv-loader-*.js`
ใน globIgnores; ผลยืนยัน: vitest เต็ม 4,074 ผ่าน, exam-scan-it **106/106**, student-portal **38/38**
(หลังแก้โน้ต "กลางภาค"), vite build ผ่าน

กติกาที่ล็อกไว้: นักเรียนเห็นคะแนนเฉพาะผ่าน snapshot ที่ครูกดเผยแพร่; ห้ามเปิด student SELECT บน `sgs_scores`;
ห้ามแตะ `assignment_submissions`; แจ้งเตือนเฉพาะหลัง transaction สำเร็จ และห้ามมีคะแนนใน payload;
ห้ามเปลี่ยนสูตรคะแนนสะสมเดิม

## 6. OMR bug จากกระดาษจริง — สถานะ

สาเหตุ (พิสูจน์บน harness จำลอง) และการแก้: ดูรายละเอียดท้ายไฟล์ `OMR_SCANNER.md` (หัวข้อ "Real-camera detection")
สรุป: เกตรูปทรงก่อน warp แคบเกิน + เกณฑ์แถบทิศทางแบบ absolute + การจับกลุ่ม mark แบบ greedy → แก้เป็น
เกตกว้าง + ตรวจเนื้อหาหลัง warp (marks/quiet/bar สัมพัทธ์/QR) + hold-back read ที่ไม่มี QR + refine มุมอ่อน 1 มุม +
rectified second pass สำหรับ A4 สองชุด และ `readPage` รายงานขั้นที่พลาด (`no_marks`/`no_quad`/`verify`)
→ หน้า scan แสดงเหตุผลภาษาไทยเฉพาะขั้นแทนข้อความกว้าง ๆ

- Sweep จำลอง: 15/19 (เดิม 10/19) — ยังไม่ผ่าน: perspective −20% ขึ้นไป (มือถือเอียง ~35–40°) และ A4 สองชุดที่ −20%
- harness: `SCAN_SWEEP=1 npx vitest run src/features/exam-studio/scan/camera-harness.test.ts` (ใน CI ถูก skip)
- regression ยืนยันแล้ว (ข้อ 4); การแก้เพิ่มรอบ regression: แผ่นที่ผ่าน bar/marks/quiet แต่บริเวณ QR ว่าง
  (ถูกบัง/ฉีกขาด) รายงานเป็น `no_qr` ให้ครูจับคู่เอง แทนที่จะถูกทิ้งเป็น "ไม่พบกระดาษ" (ดู OMR_SCANNER.md)
- เหลือ: (ก) **ขอภาพถ่ายจริงที่สแกนไม่ผ่านจากผู้ใช้**
  (ยังไม่เคยได้รับ) แล้วทดสอบ A–E ตามสเปก (กล้อง/สแกนเนอร์/เอียง/เงา, ดินสอ 2B / ปากกาน้ำเงิน) — ตอนนี้สถานะ
  Physical = **NOT TESTED**, (ข) ถ้าต้องการ: หน้า diagnostic overlay สำหรับผู้ดูแล (PageTrace มีข้อมูลครบแล้ว)

## 7. Known issues คงค้าง (ก่อน handoff)

- Backlog คิวสแกนที่ล้มเหลวค้าง (ลบ/ลองใหม่/ยกเลิก ฯลฯ): บันทึกใน `BACKLOG.md` — ตรวจแล้วไม่กระทบคะแนนหรือความปลอดภัย จึงยังไม่แก้ใน 11.11
- 11.11: เกณฑ์ผ่านเป็นค่าบนหน้าเท่านั้น (ไม่บันทึก), ส่งออกเป็น CSV อย่างเดียว

- จับคู่ช่องคะแนน 1:1 เท่านั้น (คะแนนเต็มช่องต้องเท่าคะแนนเต็มสอบ, ช่องสูตรคำนวณใช้ไม่ได้)
- `sgs_scores` ไม่มีคอลัมน์ผู้แก้ไข (ประวัติอยู่ฝั่ง 11.9 log)
- กระดาษปรนัยหลายหน้า: ยังไม่รวมคะแนน — 11.8/11.9 บล็อกไว้ไม่ให้สรุปผิด
- Safari / มือถือจริง / การลบไฟล์ผ่าน Storage API: ยังไม่ได้ทดสอบ
- จอ 1024px: ช่องค้นหาแถบบนฝั่งครูถูกตัวเลือกภาคเรียนบัง (มีมาก่อน 11.9)
- หัวตาราง "เลขที่" ใน Sync Center ตัดสองบรรทัด

## 8. วิธีทำงานในโปรเจกต์นี้ (ต้องทำตาม)

- Integration suites: `node scripts/hermes-local-stack/<suite>-it.mjs <shots-dir>` อ่าน env จาก `/tmp/classn-hermes-stack/stack.env`;
  รันเว้นช่วง ~150 วินาทีต่อชุด (GoTrue rate limit) — ดูตัวอย่าง chain ใน scratchpad `reg119/chain.sh`
- ก่อน commit ทุกครั้ง: `git diff --cached | python3 -I <scratchpad>/scan.py` ต้องขึ้น "HITS in the change set: none"
  (สแกนชื่อนักเรียนจริง/ความลับ/อักขระล่องหน)
- ท้าย commit message: ใส่บรรทัด `Co-Authored-By:` และ `Claude-Session:` ตามที่ระบบกำหนดในเซสชันนั้น (ห้ามใส่ชื่อรุ่นโมเดลในไฟล์ของ repo)
- Push: `git push -u origin feature/smart-exam-studio` (retry + backoff); CI = GitHub Actions 6 jobs
- ห้ามรายงานว่าทดสอบผ่านโดยไม่ได้รัน; แยกผล simulation ออกจากกระดาษจริงเสมอ; ห้ามใช้ข้อมูลนักเรียนจริงใน fixture

## 9. Phase 11.12 — สถานะและสิ่งที่รอ (อัปเดต 2026-12-12)

ทำแล้ว (ไม่มีการแก้โค้ดของแอป, ไม่ deploy, ไม่แตะ Production DB):

- `ACCEPTANCE_11_12.md` — รายงานตรวจรับ (PASS / FAIL / NOT TESTED รายหัวข้อ + GO / NO-GO)
- `scripts/hermes-local-stack/exam-acceptance-it.mjs` — End-to-End หนึ่งรายการสอบ สามห้อง (108 ข้อ, พอร์ต 54968)
  กระดาษที่ "ฝน" เป็นภาพจำลองทั้งหมด — ไม่ใช่หลักฐานของกระดาษจริง; ห้ามรันพร้อมชุดอื่น
- `PHYSICAL_TEST_PROTOCOL.md`, `PRODUCTION_ACCEPTANCE_CHECKLIST.md` (A ครู, B นักเรียน, C เก็บกวาด, D ตรวจฐานข้อมูล)
- `sql/production_status_0047_0056.sql` — SELECT เดียว อ่านอย่างเดียว ยืนยัน 0047–0056 บน Production (ลองบน local แล้วทุกแถว true)

รอจากผู้ใช้ (ต้องมีครบก่อนเสนอ Final Release Acceptance):

1. สถานะ migration: **เสร็จ** (14/14 true หลังติดตั้ง 0049) — เหลือเพียงเปิดแท็บ "ข้อสอบ / กระดาษข้อเขียน" บนเว็บจริงและลองใส่รูป (รวมอยู่ในเช็กลิสต์ข้อ 2) **⚠ ล้าสมัย: ผลตรวจรอบถัดมาในวันเดียวกันพบตาราง 3 และฟังก์ชัน 6 ของ 0049 หายไปอีก (bucket `exam-assets` ยังอยู่) — ดู REMEDIATION_0049.md ข้อ 9; จากนั้นติดตั้งซ้ำและตรวจสถานะได้ 14/14 true อีกครั้ง (ข้อ 10); ยังไม่ยืนยัน policy `exam_assets_*` และการเปิดหน้าเว็บจริง**
2. ผลเช็กลิสต์เว็บจริง A1–A14, B1–B8 ด้วยห้องทดสอบ
3. ผล Physical OMR ตามโปรโตคอล พร้อมภาพต้นฉบับ — ถ้าได้ภาพมา ให้เก็บในโฟลเดอร์นอก repo (ห้าม commit ภาพที่มีชื่อนักเรียนจริง)
   แล้วเทียบ Ground Truth ทุกข้อ รายงานแยกจากผลจำลอง

ถ้า container ถูกรีสตาร์ต (psql ต่อไม่ได้ / Docker ไม่ทำงาน): เปิด `dockerd` เบื้องหลัง → `pg_ctlcluster 16 main start` →
`STACK_STORAGE=1 bash scripts/hermes-local-stack/up.sh hs256` (สร้าง DB `classn_hermes_it` ใหม่และลง migration ครบ)
ห้ามพิมพ์เนื้อหา `/tmp/classn-hermes-stack/stack.env` ออกจอ

ข้อสังเกตที่ยังไม่ได้แก้: ฟังก์ชัน trigger 6 ตัว (`*_is_fixed`, `*_keep`) มี execute สำหรับ anon ตามค่าเริ่มต้น (เรียกผ่าน API ไม่ได้);
ที่ 768 px ชื่อครูยาวและปุ่มออกจากระบบในแถบบนขึ้นสองบรรทัด; ปัญหา password-reset อยู่ใน `BACKLOG.md` (ยังไม่อนุมัติให้แก้)

## 10. งานค้าง: ตรวจกระดาษจริงที่ขึ้น "สแกนซ้ำ · 15 ข้อไม่ชัด" (12 ธ.ค. 2569)

- ยังไม่มี Root Cause — ภาพและค่าที่วัดอยู่บน Production (Storage ส่วนตัว) ต้องให้เจ้าของระบบส่งมา
- เครื่องมือที่เตรียมไว้ (ไม่แก้ engine, ไม่แก้ threshold, ไม่แตะคะแนน):
  - `sql/scan_duplicate_diagnostics.sql` — อ่านอย่างเดียว: ค่าที่วัดรายข้อของการสแกนครั้งแรกและครั้งที่สอง, โหมดหมึก, คุณภาพภาพ, การตรวจซ้ำ, geometry ของแม่แบบ
  - `src/features/exam-studio/scan/debug-overlay.test.ts` — รันด้วยมือกับภาพ PNG: วาด overlay วงตาม template, fill รายวง, HSV ของหมึก, ระยะเคลื่อนของวง, เทียบสองโหมดหมึก (ทดสอบกับภาพจำลองเท่านั้น)
- ข้อจำกัด: ระบบเก็บเฉพาะภาพที่ปรับตรงแล้ว ไม่เก็บภาพต้นฉบับจากกล้อง


### ผลวิเคราะห์จากค่าที่ Production เก็บไว้ (12 ธ.ค. 2569) — ยังไม่ได้ดูภาพ

- ครั้งแรก (โหมดไฟล์/scanner, 11.6 px/มม.): 20/20 ข้ออ่านได้เอง วงที่ระบาย fill = 1 ทุกข้อ → geometry ของแม่แบบ งานพิมพ์ และการอ่านหมึกน้ำเงินใช้ได้กับกระดาษใบนี้
- ครั้งที่สอง (กล้อง, 15 px/มม.): วงที่ระบายอ่านได้ fill 1 เฉพาะข้อ 6, 7, 12 แล้วลดลงตามตำแหน่ง (คอลัมน์ซ้ายแย่สุดที่ข้อ 1 และ 10, คอลัมน์ขวาแย่สุดที่ข้อ 16–20) วงว่างหลายวงมีหมึกด้านเดียว (spread 1)
  → สอดคล้องกับ "วงวัดเลื่อนจากวงจริง 1–3.4 มม. ตามตำแหน่งบนกระดาษ" ไม่ใช่ปัญหาสีหมึกหรือ threshold
- มุมทั้งสี่ผ่านการตรวจหลังปรับตรง (คลาดได้ไม่เกินราว 1.5 มม.) แต่ด้านในเลื่อนถึง 3.4 มม. → สมมติฐานหลัก: กระดาษไม่แบน (โค้ง/งอ) ตอนถ่าย; ยังไม่ยืนยันจนกว่าจะเห็นภาพ
- ช่องโหว่ความปลอดภัยของ engine ที่พบ: ครั้งที่สองข้อ 19 ถูกอ่านเป็น "ไม่ตอบ" แบบมั่นใจ (conf 0.65) ทั้งที่ครั้งแรกอ่านได้ตัวเลือก 2 — engine ไม่มีการตรวจว่าวงที่พิมพ์อยู่ตรงตำแหน่ง template ก่อนตัดสิน
- ข้อเสนอ (รออนุมัติ ยังไม่ได้ทำ): เพิ่มการตรวจการวางตัวของวงที่พิมพ์ก่อนอ่าน ถ้าเลื่อนเกินเกณฑ์ให้ทั้งใบเป็น "ถ่ายใหม่/ตรวจทาน" และไม่ตัดสินข้อใดเอง; ไม่ลด threshold
- Duplicate Detection: ถูกต้องตามที่ออกแบบ (ใบเดียวกัน หน้าเดียวกัน ครั้งแรกไม่ถูกเขียนทับ ครั้งที่สองไม่มีคะแนนเบื้องต้น)

## 11. OMR Geometry Validation Gate (12 ธ.ค. 2569)

- รายละเอียดทั้งหมด: `GEOMETRY_GATE.md` (root cause, การออกแบบ, เกณฑ์ชั่วคราว, ผลทดสอบ, สิ่งที่ยังไม่ได้ทดสอบ)
- อยู่บน `feature/smart-exam-studio` เท่านั้น — ยังไม่ Deploy, ไม่มี Migration, ไม่แก้ threshold ของหมึก, ไม่แก้ผลสแกนเดิม
- คำขอ "ปรับ OMR Detection Threshold" (ข้อ 18–20): ตรวจแล้วเป็น Bubble ROI Geometry ไม่ใช่ threshold — ไม่ได้ปรับ threshold; ตัวเลข % ในหน้าตรวจทานคือ conf
- ค้าง: ภาพจริงของใบต้นเหตุ, ชุดภาพจริงพร้อมคำตอบ เพื่อกำหนดเกณฑ์สุดท้าย

## 12. Smart OMR Scanner 2.0 (12 ธ.ค. 2569)

- รายละเอียดทั้งหมด: `SMART_SCANNER_2.md` (สถาปัตยกรรม, ผลทดสอบ ข้อ 10, ข้อจำกัด ข้อ 11, เรื่องรอตัดสินใจ ข้อ 9)
- โค้ด: `src/features/exam-studio/scan/scanner/` (`modes.ts`, `capture-check.ts`, `use-doc-scanner.ts`, `scanner-dialog.tsx`, `review-panel.tsx`) + `omr-worker.ts` (คำขอ `inspect`) + `use-scan-queue.ts` (`raw.capture`)
- หลักสำคัญ: ตัวอ่าน OMR อ่านพิกเซลที่ถ่ายมาเสมอ; โหมดภาพเป็นการแสดงผลเท่านั้น; ภาพที่หมุน/ครอปแล้วถูกอ่านซ้ำและเทียบกับภาพที่ถ่าย — อ่านไม่ตรงกัน → ต้องตรวจทาน
- `engine.ts`, Migration, RLS, Storage, คะแนน, Gradebook, Publication: **ไม่ได้แตะ**
- ทดสอบแล้วเฉพาะภาพจำลอง/กล้องปลอม; กระดาษจริงและมือถือจริง **NOT TESTED** → OMR ยัง NO-GO สำหรับสอบจริง
- ยังไม่ Deploy; Production = `ce5a0b7`
- รอผู้ใช้: เก็บภาพต้นฉบับลง Storage หรือไม่, ชนิดปัญหา `geometry`, ภาพจริงสำหรับตั้งเกณฑ์เงา/แสงสะท้อน

## 13. Scanner 2.0 — เตรียมทดสอบกระดาษจริง (13 ธ.ค. 2569)

- รายละเอียด: `REAL_WORLD_VALIDATION.md`
- เพิ่มใน `engine.ts`: วัดตามตำแหน่งวงที่พบจริงสำหรับกระดาษโค้ง ≤ 2.4 มม. (`fitMovement`, `readChecked`, `ROI_CORRECTION` — ค่าชั่วคราว) Gate เดิมรันซ้ำที่ตำแหน่งใหม่; เกินขีดยังปฏิเสธทั้งใบ; เกณฑ์หมึกและ Template ไม่ถูกแก้
- ขั้นตรวจภาพอ่าน 2 ครั้ง (ภาพเดิม / ภาพปรับแสง): ไม่ตรงกัน → ตรวจทาน; บันทึกหลักฐานใน `raw.capture.lit`
- ปุ่ม "บันทึกต้นฉบับ" (ภาพเต็ม + รายงาน JSON ลงเครื่อง ไม่อัปโหลด) สำหรับเก็บชุดภาพจริง
- รายการที่ส่งแล้วจำข้ามการปิด/เปิดสแกนเนอร์ในหน้าเดียวกัน
- Regression บนฐานข้อมูลทดสอบในเครื่อง (ภาพจำลอง): exam-scan 141/141 · exam-review 197/197 · exam-score-center 99/99 · exam-gradebook 124/124 · exam-publication 102/102 · exam-acceptance 108/108 · Unit 1,407 ผ่าน 4 ข้าม
- **ไม่มี Staging Database**: Preview ของ Vercel มีอยู่ แต่ยังไม่รู้ว่าชี้ฐานข้อมูลใด — รอผู้ใช้เลือก (ใช้ Production กับรายการสอบทดสอบ หรือสร้าง Supabase Staging)
- Threshold หมึก: ไม่เปลี่ยน รอภาพจริง
- Production = `ce5a0b7` ไม่ได้ Deploy ไม่มี Migration

## 14. Smart OMR Vision 3.0 — ตรวจจับกระดาษและเครื่องหมาย (13 ธ.ค. 2569)

รายละเอียด: `VISION_3.md`
- Root cause ของ "ไม่พบกระดาษ" บน A4: ภาพตรวจสดถูกย่อเหลือ 1,100 px → A4 ทั้งแผ่น ≈ 3 px/มม. < 3.6 → แก้เป็น 1,800 px
- ตัวหาขอบกระดาษแยกจากเครื่องหมาย (`scanner/paper.ts`) ใช้บอกสถานะและวาดกรอบเขียวเท่านั้น ไม่ใช้ในการอ่าน
- สถานะมีรหัสเฉพาะ + เหตุผลไทย, Overlay แยกสี (เขียว/ฟ้า/ส้ม/แดง), ตัวบอกขอบกระดาษ/เครื่องหมายแยกกัน
- ภาพนิ่ง: takePhoto เมื่อมี, ถอยไปเฟรมวิดีโอ · รายงานต้นฉบับรุ่น 2 บอกวิธีถ่ายและขนาดภาพ
- ไม่แก้ Engine อ่านวง / Geometry Gate / เกณฑ์หมึก / ฐานข้อมูล / Storage
- PDF อ้างอิงและภาพหน้าจอกล้องไม่ได้แนบมา → ขั้นอ่านพิกัด Vector = BLOCKED
- Production ตอนนี้ = `0265a39` (ผู้ใช้สั่ง push main ก่อนรอบนี้) — งานรอบนี้อยู่บน feature branch เท่านั้น

## 15. ลบรายการสอบถาวร — Migration 0057 (13 ธ.ค. 2569)

รายละเอียด: `PERMANENT_DELETE.md`
- ดูก่อนลบ → พิมพ์ชื่อหรือ DELETE → ลบใน transaction เดียว (ลบทีละตาราง ไม่ใช้ CASCADE เหมารวม) → เบราว์เซอร์ลบไฟล์ของรายการนั้น → เซิร์ฟเวอร์นับไฟล์ที่เหลือ
- ห้ามลบ: เคยเผยแพร่คะแนน / เคยบันทึกลงสมุดคะแนน (ยังไม่มีขั้นอนุมัติพิเศษ)
- บันทึกการลบ `exam_deletion_log` (ไม่มีเนื้อหา/คะแนน/ข้อมูลนักเรียน, แก้หรือลบไม่ได้)
- `exam-delete-it.mjs` 68/68 บนฐานข้อมูลทดสอบในเครื่อง · `up.sh` ตั้ง `storage.allow_delete_query` ให้ Storage API ในเครื่อง
- Regression: exam-studio 57/57, exam-scan 144/144, exam-written 142/142, exam-review 197/197, exam-acceptance 108/108 · CI `f885ab9` 6/6
- **0057 ติดตั้งบน Production แล้ว (ผู้ใช้รันเอง) · Deploy แล้ว = `2100884`** · SQL: `sql/0057_precheck.sql`, migration, `sql/0057_postcheck.sql`

## 16. Quick Review Queue — ตรวจทานด่วนในหน้าสแกน (13 ธ.ค. 2569)

รายละเอียด: `QUICK_REVIEW.md` · ไม่มี migration · ใช้ RPC เดิม `correct_exam_scan_answers`
- ไฟล์ใหม่: `review/quick-model.ts` (+test), `review/quick-review.tsx`, `scripts/hermes-local-stack/exam-quick-review-it.mjs`
- แก้: `use-scan-queue.ts` (onBatchDone), `exam-scan-page.tsx`, `review/model.ts` + `exam-review-service.ts` (อ่าน geometry verdict)
- หน้าต่างสรุปเด้งหลังชุดเสร็จ **เฉพาะเมื่อมีสิ่งที่ครูต้องดู**; ทุกแผ่นอ่านสำเร็จ = แค่ข้อความสั้น; เปิดกล้องอยู่ = รอปิดกล้อง
- ชุดเดิม exam-scan/review/acceptance ลงทะเบียน `addLocatorHandler` ตอบ "ตรวจภายหลัง"
- ยังไม่ Deploy

## 17. ตัวอย่างการฝนบนกระดาษคำตอบ (13 ธ.ค. 2569)

รายละเอียด: `ANSWER_SHEETS.md` ข้อ 9 · ไม่มี migration · geometry `classn-omr/1` ไม่เปลี่ยน
- `omr/marking-guide.ts` (+test 10 ข้อ รวม raster 200 dpi), `sheet-pdf.ts`, `sheet-preview.tsx`, `spec.ts` (`show.markingGuide`, คำชี้แจงใหม่), `exam-sheets-page.tsx`
- แม่แบบรุ่นเก่า = ปิดกล่อง (พิมพ์ซ้ำเหมือนเดิม); เปิด = บันทึกเป็นเวอร์ชันใหม่
- พิมพ์จริง = NOT TESTED · ยังไม่ Deploy

## 18. ช่องคะแนนอัตโนมัติ + เผยแพร่ในขั้นตอนเดียว — Migration 0058 (13 ธ.ค. 2569)

รายละเอียด: `GRADEBOOK_CHANNELS.md`, `UX_WORKFLOW_AUDIT.md`
- Migration ใหม่ `0058_exam_gradebook_channels.sql` (ต้องมี 0055): 2 ตาราง + `exam_gradebook_channels` / `resolve_exam_gradebook_channels`
  ติดตั้งแล้วเฉพาะ test DB ในเครื่อง · **Production ยังไม่ได้ติดตั้ง — รออนุมัติ**
  SQL: `sql/0058_precheck.sql` → migration → `sql/0058_postcheck.sql`; ตรวจสาเหตุช่องไม่ขึ้น: `sql/gradebook_channels_diagnostics.sql` (อ่านอย่างเดียว)
- หน้าเว็บ: `publication/quick-publish.ts` (+test), `publication/quick-publish-dialog.tsx`, `services/exam-gradebook-channel-service.ts`
  ปุ่มเปิด popup: รายการเผยแพร่ (`publist-quick`), หน้าเผยแพร่ (`pub-quick`), หน้าจัดการคะแนน (`center-quick-publish`), หน้าบันทึกลงสมุด (`gb-quick`, ไม่เผยแพร่)
  ปุ่มเลือกนักเรียนเองในหน้าเผยแพร่เปลี่ยนข้อความเป็น "เผยแพร่ที่เลือก (n)" (testid เดิม `pub-publish`)
- ชุดทดสอบ: `exam-channels-it.mjs` 119/119
- Deploy หน้าเว็บก่อน 0058 ได้: popup จะบอกให้เลือกช่องเองแทน · ยังไม่ Deploy
