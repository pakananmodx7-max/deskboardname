# Phase 12 — HANDOFF

อ่านไฟล์นี้ก่อนทำงานต่อ ไม่ต้องอาศัยบทสนทนาเดิม

## สถานะ

| | |
|---|---|
| Production | `568b56b` บน branch `claude/classroom-management-ui-prototype-m8jk44` (repo ไม่มี `main` — เมื่อผู้ใช้พูดว่า main หมายถึง branch นี้) |
| Branch งาน | `feature/ux-redesign-phase12` (แตกจาก `568b56b`, fast-forward ได้) |
| Phase 12.1 | Design Review อนุมัติแล้วทั้ง 5 ข้อ |
| Phase 12.2 Smart Exam Studio | โค้ดเสร็จและผ่านชุดทดสอบ **เสนอปิด รอผู้ใช้ยืนยัน** — ยังไม่ deploy |
| Phase 12.3–12.8 | ยังไม่เริ่ม |
| Migration | ไม่มีใน Phase 12 (ไม่มีไฟล์ใต้ `supabase/` เปลี่ยน) |
| Deploy | ไม่มี ต้องขออนุมัติทุกครั้ง |

Commit ของ Phase 12.2: `6dd0c40` (พื้นที่ทำงานตามขั้น + tokens `--cn-*`), `8797228` (รายงาน + ภาพ), `1163e19` (ย่อส่วนหัวมือถือ + ใช้คำขอรายการสอบร่วมกัน) และ commit เอกสารถัดจากนั้น

## เอกสาร

- `PHASE_12_2_EXAM_STUDIO.md` — สิ่งที่เปลี่ยน, คลิกก่อน/หลัง, กติกาสถานะของขั้น, ความสูงส่วนหัว, ไฟล์ที่แก้, ผล responsive/a11y, **ผล Regression 15 ชุดและ CI (ข้อ 8)**, ข้อจำกัด
- `PHASE_12_1_DESIGN_REVIEW.md`, `PHASE_12_1_DESIGN_AUDIT.md` — ดีไซน์ที่อนุมัติ
- `../WORKFLOW_SIMPLIFICATION_AUDIT.md` — ผลวัดคลิกงานครูรายวัน
- `mockup/*.dc.html` — Mockup 10 ภาพ · https://claude.ai/artifact/W2aLEH9gdgMxcjE5mb9AfP
- `before/*.png`, `after/*.png` — ภาพก่อน/หลัง (ข้อมูลสมมติ) · `after/*-v1-334px.png` คือมือถือก่อนย่อส่วนหัว

## ผลตรวจล่าสุด (commit `1163e19`)

- Regression 15 ชุด: 14 ผ่านในรอบชุด, `exam-key` สะดุดที่หน้า login หนึ่งครั้งแล้วผ่าน 148/148 เมื่อรันเดี่ยว — รายละเอียดและสาเหตุของรอบก่อนหน้าอยู่ใน `PHASE_12_2_EXAM_STUDIO.md` ข้อ 8
- CI `1163e19`: ผ่านทั้ง 6 งาน · Typecheck ไม่พบข้อผิดพลาด · Lint ไม่มี error · Build สำเร็จ · Unit 1,478 ผ่าน
- 8 ขนาดจอ × 11 หน้า: ไม่มีเลื่อนแนวนอน, เมนู 13 รายการครบ, เป้าสัมผัสผ่าน, ไม่มี error
- ยังไม่ได้ตรวจ: มือถือ/iPad จริง, screen reader, โหมดมืดของหน้าตาใหม่, การเปลี่ยนรายการสอบระหว่างคิวสแกนทำงาน

## วิธีรันชุดทดสอบ (สำคัญ)

- เริ่มชุดทดสอบในเครื่อง: `service postgresql start`, เริ่ม dockerd, `STACK_STORAGE=1 scripts/hermes-local-stack/up.sh`
- รันทีละชุด: `node scripts/hermes-local-stack/<ชื่อ>-it.mjs` (แต่ละชุด build แอปจาก working tree)
- **ห้าม `git stash`, สลับ branch, แก้ไฟล์ใน `src` หรือ build งานหนักอื่นระหว่างที่ชุดทดสอบรัน** — เคยทำให้ `exam-studio` ล้ม ถ้าต้องเตรียมงานระหว่างรอ ให้ใช้ `git worktree` แยกไดเรกทอรี
- บันทึก `git rev-parse --short HEAD` และ `git status --short` ก่อนและหลังทุกชุด

## ข้อตกลงของชุดทดสอบที่ส่วนหัว Studio ต้องรักษา

`[data-testid="exam-studio-nav"] a` ต้องมี 13 ลิงก์ ลำดับและชื่อเดิม, มี `aria-current="page"` หนึ่งตัว, ลิงก์สุดท้ายเลื่อนถึงได้บนจอ 390, ลิงก์ในเมนูพา `?exam=` ไปด้วยเฉพาะเมื่อ URL ปัจจุบันระบุรายการสอบ (ชุดทดสอบกดเมนูจากหน้ารายการแล้วคาดว่าเจอหน้าเลือกรายการสอบ), ขั้นทั้ง 5 เป็น `<button>` ไม่ใช่ลิงก์, ข้อความ "Smart Exam Studio" ต้องมองเห็น

## `feature/attendance-unmark` (ตรวจแล้ว ยังไม่รวม)

- ปลาย branch `a790eb4` (commit `f6d328a` + merge 1 ครั้ง) ตามหลัง Production 85 commit
- 18 ไฟล์ และ migration `0046_attendance_clear_records.sql` — เลข 0046 ยังไม่ถูกใช้บนสายหลัก
- ทดลองรวมเข้ากับ branch Phase 12 แบบไม่เขียนจริง (merge-tree): ไม่มี conflict
- **ไม่ทราบ** ว่า 0046 ติดตั้งบน Production แล้วหรือยัง (จากที่นี่เข้าฐานข้อมูล Production ไม่ได้ — ต้องรันไฟล์ตรวจแบบอ่านอย่างเดียวของ branch นั้นใน SQL Editor)
- ต้องตัดสินใจก่อน Phase 12.4 ห้ามนำเข้าโดยอัตโนมัติ

## เรื่องที่ค้างตัดสินใจ

1. ปิด Phase 12.2 และ deploy `feature/ux-redesign-phase12` ขึ้น Production หรือไม่ (ต้องอนุมัติชัดเจน)
2. อนุญาตให้แก้สคริปต์ `exam-acceptance` ให้รอรายการชุดสแกนขึ้นก่อนนับหรือไม่ (ไม่เปลี่ยนเกณฑ์ ≥ 3) — ตอนนี้ข้อนี้ขึ้นกับจังหวะเวลา ทั้งบน Production และ branch นี้
3. ตัดหัวเรื่องซ้ำในแต่ละเครื่องมือเพื่อลดความสูงมือถือให้ใกล้ 202 px เดิม (กระทบ testid ที่ชุดทดสอบใช้)
4. `feature/attendance-unmark` ก่อน Phase 12.4

## ขั้นถัดไป

Phase 12.3 ตาม Roadmap ใน `PHASE_12_1_DESIGN_REVIEW.md` บน branch เดิม ใช้ scope `.theme-workspace` และ tokens `--cn-*` ใน `src/index.css` ที่มีแล้ว ไม่สร้างชุดสีใหม่

## ข้อห้าม

ไม่เปลี่ยน business logic, สูตรคะแนน, OMR engine/geometry/threshold, RLS, authentication, กติกาการเผยแพร่ · ไม่ลบฟังก์ชันเดิม · ไม่เพิ่ม migration เพื่อการตกแต่ง · ไม่แตะฐานข้อมูล Production · ไม่ deploy โดยไม่ได้รับอนุมัติ · ไม่แก้เกณฑ์ของชุดทดสอบเพื่อให้ผ่าน · Student Portal คงธีมฟ้า · ไม่มี gamification
