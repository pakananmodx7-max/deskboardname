# Phase 12 — HANDOFF

อ่านไฟล์นี้ก่อนทำงานต่อ ไม่ต้องอาศัยบทสนทนาเดิม

## สถานะ

| | |
|---|---|
| Production | `568b56b` บน branch `claude/classroom-management-ui-prototype-m8jk44` (repo ไม่มี `main`) |
| Branch งาน | `feature/ux-redesign-phase12` (แตกจาก `568b56b`) |
| Phase 12.1 | Audit + Design Review + Mockup เสร็จ **รออนุมัติ** — ยังไม่มีการแก้โค้ดของแอป |
| Phase 12.2–12.8 | ยังไม่เริ่ม ห้ามเริ่มก่อนอนุมัติ Design Review |
| Migration | ไม่มีใน Phase 12 |
| Deploy | ไม่มี ต้องขออนุมัติทุกครั้ง |

## เอกสาร

- `PHASE_12_1_DESIGN_REVIEW.md` — ทั้งแพลตฟอร์ม: audit, design system, CSS architecture, component reuse map, mockups, roadmap, รายการที่ขออนุมัติ (ข้อ 9)
- `PHASE_12_1_DESIGN_AUDIT.md` — รายละเอียด Smart Exam Studio: stepper 5 ขั้น, กติกาสถานะของขั้น, Next Best Action, ผลวัดคลิก
- `../WORKFLOW_SIMPLIFICATION_AUDIT.md` — ผลวัดคลิกงานครูรายวัน (เช็คชื่อ, งาน, SGS)
- `mockup/*.dc.html` — ต้นฉบับ Mockup 10 ภาพ (ชุดสี `--cn-*`) · ดูได้ที่ https://claude.ai/artifact/W2aLEH9gdgMxcjE5mb9AfP
- `before/*.png` — ภาพหน้าจอก่อนแก้ (ข้อมูลสมมติ)

## ผลตรวจล่าสุด

- exam-acceptance บน `568b56b`: ผ่าน 108/108 (ฐานเทียบก่อน Phase 12)
- CI บน `217eb03` (เอกสาร): ผ่าน
- ยังไม่ได้ตรวจ: การแสดงผล Mockup ในเบราว์เซอร์, a11y และ 8 ขนาดจอของดีไซน์ใหม่ (ทำได้เมื่อมีโค้ด)

## เรื่องที่ค้างตัดสินใจ

1. อนุมัติ Design Review ข้อ 9 (5 เรื่อง)
2. "คาบเรียนวันนี้" บน Dashboard: ระบบไม่มีตารางสอน จึงเสนอไม่แสดง
3. `feature/attendance-unmark` (migration 0046) ยังไม่รวมและไม่อยู่บน Production — ต้องตัดสินใจก่อน Phase 12.4

## ขั้นถัดไปเมื่อได้รับอนุมัติ

1. Foundation: scope `.theme-workspace` + tokens `--cn-*` ใน `src/index.css`, `ui/tabs`, ย้าย `Section/StatCard/EmptyState/ErrorState/SkeletonRows` ไปที่กลาง — ยังไม่มีหน้าไหนเปลี่ยน
2. Phase 12.2 Smart Exam Studio บน branch ของตัวเอง ทดสอบด้วยชุด exam-* ทั้งหมด วัดคลิกซ้ำ

## ข้อห้าม

ไม่เปลี่ยน business logic, สูตรคะแนน, OMR engine/geometry/threshold, RLS, authentication, กติกาการเผยแพร่ · ไม่ลบฟังก์ชันเดิม · ไม่เพิ่ม migration เพื่อการตกแต่ง · ไม่แตะฐานข้อมูล Production · ไม่ deploy โดยไม่ได้รับอนุมัติ · Student Portal คงธีมฟ้า · ไม่มี gamification
