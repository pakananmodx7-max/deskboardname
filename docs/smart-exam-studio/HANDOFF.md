# HANDOFF — Smart Exam Studio (Phase 11)

> เอกสารส่งต่องานสำหรับ session ใหม่ อ่านไฟล์นี้แล้วทำงานต่อได้โดยไม่ต้องอาศัยบทสนทนาเก่า
> อัปเดตล่าสุด: 2026-12-12

## 1. Repository / Branch / Commit

- Repo: `pakananmodx7-max/deskboardname`, โคลนที่ `/home/user/deskboardname`
- Branch งาน: `feature/smart-exam-studio`
- Commit ล่าสุดก่อน handoff: `4b39ab7` (docs 11.9) — งานใหม่ของ handoff นี้ commit ต่อจากนั้น (ดู `git log`)
- **Production branch**: `claude/classroom-management-ui-prototype-m8jk44` = `4b39ab7` — **Deploy แล้วผ่าน Vercel**
  (โค้ด Phase 11.0–11.9 อยู่บน Production แล้ว; Rollback ใช้ Vercel Instant Rollback ไปคอมมิต `39b97cc`)
- ห้าม force push, ห้าม deploy หรือ fast-forward Production branch โดยไม่ได้รับอนุมัติเป็นรายครั้ง

## 2. สถานะ Phase

| Phase | สถานะ |
|---|---|
| 11.0–11.9 (Studio, กระดาษคำตอบ, ข้อสอบอัตนัย, เฉลย, OMR, ตรวจทาน, คะแนนข้อเขียน, รวมคะแนน, ลง Gradebook) | เสร็จ + ผ่าน regression ใน test environment + deploy แล้ว (`4b39ab7`) |
| **11.10 เผยแพร่คะแนน (Score Publication)** | **กำลังทำ** — ดูข้อ 5 |
| **OMR BUG จากกระดาษจริง** | แก้รอบแรกเสร็จ (simulation) — ดูข้อ 6; **รอภาพถ่ายจริงจากผู้ใช้** |
| 11.11 | ยังไม่เริ่ม ห้ามเริ่มจนกว่า 11.10 ผ่าน Quality Gate |

## 3. Migrations

Local test DB `classn_hermes_it` (psql ตรง, หลังรัน migration ต้อง `notify pgrst, 'reload schema'`):

- 0041–0056 ติดตั้งครบ (0056 ลองรันซ้ำแล้ว idempotent)
- หมายเหตุ: `0046_attendance_unmark` อยู่บน branch `feature/attendance-unmark` เท่านั้น ไม่อยู่บน branch นี้

Production (Supabase ของจริง — ผู้ใช้เป็นคนรันเองผ่าน SQL Editor):

- 0047, 0048, 0050: ผู้ใช้ยืนยันว่า "รันหมดแล้ว"
- 0051–0055: ผู้ใช้รันชุดไฟล์ที่เตรียมให้แล้วตามลำดับ และระบบ scan ใช้งานบน Production ได้จริง (ไปถึงขั้น
  "ไม่พบกระดาษคำตอบในภาพ") จึงถือว่าติดตั้งแล้วโดยอนุมาน **แต่ไม่มีผลตาราง post-check แปะยืนยันในแชต**
- **0056: ยังไม่ได้รันบน Production** — ห้ามรันจนกว่าจะได้รับอนุมัติ; ชุดไฟล์ pre-check / run / post-check
  ยังไม่ได้เตรียม (ทำตอนปิด 11.10 เหมือน 0051–0055; ตัวอย่างอยู่ใน scratchpad `sql0051`–`sql0055`)

## 4. ผลทดสอบล่าสุดที่ยืนยันแล้ว

- CI ของ `4b39ab7`: ผ่านทั้ง 6 jobs
- Regression 11.9 (ก่อน handoff): 11 ชุดผ่านครบ — exam-gradebook 124, score-center 99, written-scores 129,
  scan 105, studio 57, sheets 104, written 142, key 148, student-portal 38, exam-review 197 (รันซ้ำ), portal-qa 89 (รันซ้ำ)
- หลังแก้ OMR + งาน 11.10 (ยังไม่ commit ตอนเขียนไฟล์นี้): `tsc` ผ่าน, oxlint 108 warnings / 0 errors (เท่า baseline),
  `vitest run src/features/exam-studio/scan` 46/46 ผ่าน, publication model 18/18 ผ่าน
- **ยังไม่ได้รันใหม่หลังแก้ OMR**: ชุด integration `exam-scan-it.mjs`, `exam-review-it.mjs` (browser) — ต้องรันก่อนปิดงาน OMR

## 5. Phase 11.10 — ทำแล้ว / เหลือ

ทำแล้ว (อยู่ใน working tree / commit ของ handoff นี้):

- `supabase/migrations/0056_exam_score_publication.sql` — snapshot publications / items (live = `ended_at is null`),
  history, outbox (dedupe + retry ≤5), RPC: `exam_publication_overview/detail/rows/log`, `publish_exam_scores`
  (all-or-nothing, advisory lock, request-key replay, partial ต้อง confirm), `revoke_exam_scores`,
  `deliver_exam_score_notices`, `my_exam_results` (ประตูเดียวของนักเรียน, เห็นเฉพาะ snapshot live ของตัวเอง)
- `src/features/exam-studio/publication/model.ts` + `model.test.ts` (18 เทส), `src/services/exam-publication-service.ts`,
  `publication/publication-ui.tsx`, `src/pages/teacher/exams/exam-publication-page.tsx` (หน้า `:examId/publication`)

เหลือ (งาน #104–#105):

1. หน้า list `/teacher/exams/publication` + หน้า history `/:examId/publication/history` (ใช้ `getPublicationLog`)
2. Router: เพิ่ม 3 เส้นทางก่อน route `:other`; `studio-nav.ts` เพิ่มรายการที่ 13 `{key:'publication', label:'เผยแพร่คะแนนสอบ'}`
   + map `activeStudioKey` ของ `<examId>/publication(/history)`; **exam-studio-it.mjs assert จำนวนเมนู 12 → ต้องแก้เป็น 13**
3. ฝั่งนักเรียน: หน้า `/student/grades/exams` (ใช้ `getMyExamResults`), การ์ดลิงก์ในหน้าคะแนน, แก้โน้ตที่บอกว่ายังไม่แสดงคะแนนสอบ
4. notification-model: type `exam_scores_published` → ข้อความ + target `/student/grades/exams`
5. เทส: `exam-publication-it.mjs` (25 เคสตามสเปก 11.10 + idempotency, stale, partial, revoke/republish, นักเรียนอ่านก่อนเผยแพร่ไม่ได้,
   payload ไม่มีคะแนน, no_account), browser screenshots desktop+mobile, อัปเดต ARCHITECTURE.md + PUBLICATION.md,
   เตรียมชุด SQL 0056 สามไฟล์, รัน regression ครบ, commit, CI, รายงานภาษาไทย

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
- เหลือ: (ก) รัน `exam-scan-it` + `exam-review-it` ยืนยัน regression, (ข) **ขอภาพถ่ายจริงที่สแกนไม่ผ่านจากผู้ใช้**
  (ยังไม่เคยได้รับ) แล้วทดสอบ A–E ตามสเปก (กล้อง/สแกนเนอร์/เอียง/เงา, ดินสอ 2B / ปากกาน้ำเงิน) — ตอนนี้สถานะ
  Physical = **NOT TESTED**, (ค) ถ้าต้องการ: หน้า diagnostic overlay สำหรับผู้ดูแล (PageTrace มีข้อมูลครบแล้ว)

## 7. Known issues คงค้าง (ก่อน handoff)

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
- ท้าย commit message: `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>` + บรรทัด `Claude-Session: …` ตามที่ระบบกำหนดในเซสชัน
- Push: `git push -u origin feature/smart-exam-studio` (retry + backoff); CI = GitHub Actions 6 jobs
- ห้ามรายงานว่าทดสอบผ่านโดยไม่ได้รัน; แยกผล simulation ออกจากกระดาษจริงเสมอ; ห้ามใช้ข้อมูลนักเรียนจริงใน fixture
