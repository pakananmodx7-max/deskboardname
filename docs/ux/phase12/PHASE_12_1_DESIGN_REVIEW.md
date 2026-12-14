# Class N — Phase 12.1 Design Review (รออนุมัติ)

Concept: Modern Academic Workspace · หลักการ: Less clicks, less work, more teaching
สถานะ: **เอกสารและ Mockup เท่านั้น ยังไม่มีการแก้โค้ดของแอป**

| | |
|---|---|
| Production ที่ยืนยันล่าสุด | `568b56b` (branch `claude/classroom-management-ui-prototype-m8jk44`) |
| Branch งาน | `feature/ux-redesign-phase12` (แตกจาก `568b56b`) |
| Mockup | https://claude.ai/artifact/W2aLEH9gdgMxcjE5mb9AfP (10 ภาพ) · ต้นฉบับใน `docs/ux/phase12/mockup/` |
| เอกสารประกอบ | `PHASE_12_1_DESIGN_AUDIT.md` (ผลวัด Exam Studio), `docs/ux/WORKFLOW_SIMPLIFICATION_AUDIT.md` (ผลวัดงานครูทั้งระบบ) |
| ภาพก่อนแก้ | `docs/ux/phase12/before/` |

ข้อมูลใน Mockup และภาพหน้าจอเป็นข้อมูลสมมติจากฐานข้อมูลทดสอบในเครื่อง

งานที่ยังไม่ได้รวมเข้า branch หลัก: `feature/attendance-unmark` (ยกเลิกการเช็คชื่อรายคน, migration 0046) ยังไม่อยู่บน Production — เกี่ยวกับ Phase 12.4 ต้องตัดสินใจก่อนเริ่มเฟสนั้น

---

## 1. Complete UX Audit

วิธีตรวจ: อ่านโค้ดทุกโมดูล + เปิดแอปจริงในเครื่อง (ครูทดสอบ 5 ห้อง × 40 คน และรายการสอบ 3 ห้องครบทุกขั้น) วัดคลิกด้วยสคริปต์เบราว์เซอร์
ตัวเลขที่ "วัดจริง" มาจากสองรอบ: รอบงานครูทั้งระบบ (รายงานเดิม) และรอบ Exam Studio (รอบนี้) ช่องที่ไม่ได้วัดเขียนว่า "ยังไม่ได้วัด"

### 1.1 แผนที่โมดูล

| โมดูล | Route หลัก (ใต้ `/teacher`) | ตารางหลัก | ผลตรวจ |
|---|---|---|---|
| Dashboard | `dashboard` | อ่านจาก attendance, assignments, submissions | มีการ์ด เช็คชื่อวันนี้ / งานรอตรวจ / นักเรียนที่ควรติดตาม / กิจกรรมล่าสุด แล้ว · ยังไม่มีคิวตรวจทาน OMR และคะแนนรอเผยแพร่ · ลิงก์เช็คชื่อหายไปหลังเช็คแล้ว |
| ห้องเรียน / นักเรียน | `classrooms/:id`, `students`, `requests`, `student-link-requests` | classrooms, classroom_students, students, profiles | ลำดับห้องในการ์ดและ dropdown ไม่เรียง และเปลี่ยนไปมาระหว่างการเข้า |
| รายวิชา | `subjects`, `subjects/:id/classrooms/:id` (แท็บ เช็คชื่อ / งาน / คะแนน SGS) | subjects, subject_classrooms | เป็นศูนย์กลางของงานรายวัน แต่ต้องคลิก 3 ชั้นกว่าจะถึงแท็บ |
| เช็คชื่อ | แท็บในรายวิชา (`attendance` เป็น redirect) | attendance_sessions, attendance_records | วัดจริง: 1 ห้อง (มาครบ + ขาด 2) = 10 คลิก, ห้องถัดไป 7 · "มาครบทุกคน" ถามยืนยันทุกครั้ง · เมนู ⋮ ไม่มี "ยังไม่เช็ค" |
| งาน / การส่งงาน | `assignments`, `subjects/.../assignments/:id` | assignments, assignment_submissions, assignment_resources | วัดจริง: สร้างงาน 1 ชิ้นให้ 5 ห้อง = 12 คลิก + 2 ช่อง, ห้องไม่ถูกติ๊กให้ · ตรวจ 40 คน = 7 คลิก + 40 ช่อง |
| คะแนน SGS (Gradebook) | แท็บคะแนน SGS ในรายวิชา, `grades` | sgs_score_columns, sgs_scores | วัดจริง: สร้างช่อง + กรอก 40 คน = 45 คลิก · Enter ไม่ลงแถวถัดไป · Tab ไปตกปุ่ม "ที่มาคะแนน" ต้องกด 2 ครั้งต่อช่อง |
| Smart Exam Studio (13 เครื่องมือ) | `exams/*` | exam_* (0047–0058) | วัดจริง: 14 คลิกเพื่อผ่าน 7 เครื่องมือ, 7 คลิกคือเลือกรายการสอบซ้ำ · ไม่มีสถานะของขั้น · รายละเอียดใน `PHASE_12_1_DESIGN_AUDIT.md` |
| สื่อการเรียนรู้ | `media`, `media/new`, `media/:id` | learning_media* | มีค้นหา/สถานะ/แก้ไข/เก็บถาวรแล้ว · ยังไม่ได้วัดคลิก |
| เนื้อหาบทเรียน | `subjects/:id/content` | learning_units, learning_lessons, learning_blocks | ยังไม่ได้วัดคลิก |
| ระบบเอกสาร | `documents`, `documents/studio` | document tables | หน้าแรกเหลือ 2 ทางเลือกแล้ว (สร้างใหม่ / เอกสารของฉัน) · ยังไม่ได้วัดคลิก |
| พื้นที่ทำงาน | `workspace` | workspace_notes | ยังไม่ได้วัดคลิก |
| รายงาน | `reports`, หน้าพิมพ์ 2 แบบ | อ่านจาก attendance, assignments | ยังไม่ได้วัดคลิก |
| ตั้งค่า / Hermes | `settings`, `hermes` | — | Hermes อยู่ใต้ตั้งค่าแล้ว |
| Student Portal | `/student/*` (ธีมฟ้า) | อ่านผ่าน RLS / `my_exam_results()` | ผ่าน QA 88/89 ในรอบก่อน (1 ข้อเป็นปัญหา password reset เดิม อยู่ใน BACKLOG) |

### 1.2 ปัญหาร่วมทั้งระบบ

1. **ต้องเลือกบริบทซ้ำ** (รายการสอบ, ห้อง) แทบทุกครั้งที่เปลี่ยนเครื่องมือ
2. **ไม่มีจุดเดียวที่บอกว่าวันนี้ต้องทำอะไร** — คิว OMR, คะแนนรอเผยแพร่ ไม่ขึ้นหน้าหลัก
3. **หน้าตาฝั่งครูมีสองแบบ**: หน้าทั่วไป (ปุ่มแคปซูล + เงา) กับ Studio (มุม 8 px ไม่มีเงา)
4. **ความไม่สม่ำเสมอของ CSS** (นับจากโค้ด): มุมโค้งใช้ 5 ค่า (`rounded-xl` 322, `rounded-full` 307, `rounded-2xl` 235, `rounded-lg` 204, `rounded-md` 99 จุด) · เงา 5 แบบ · สี hex เขียนตรงในหน้า 187 จุด · ตาราง 51 ไฟล์ แต่ใช้ `table-frame` กลาง 3 ไฟล์ · dialog ที่ไม่ผ่าน component กลาง 6 ไฟล์
5. **การกรอกตารางด้วยคีย์บอร์ด** (SGS) ยังไม่ลื่น
6. **Sidebar** ย่อไม่ได้บนจอใหญ่ และจัดกลุ่มไม่ตรงกับงานครู

### 1.3 สิ่งที่ดีอยู่แล้ว (ต้องรักษา)

ไม่มีหน้าไหนใน Studio เลื่อนแนวนอน (6 หน้า × 5 ขนาดจอ) · Quick Review, ป๊อปอัปเผยแพร่, ช่องคะแนนอัตโนมัติ (0058), ระบบ token + theme scope, toast, confirm dialog, sheet, stepper มีอยู่แล้ว

## 2. Workflow ปัจจุบัน → ที่เสนอ (ECRS)

| งาน | ปัจจุบัน (วัดจริง) | ที่เสนอ | ECRS |
|---|---|---|---|
| รายการสอบ 1 รายการ ผ่านทุกเครื่องมือ | 14 คลิก, เลือกซ้ำ 7 | 7 คลิก, เลือกซ้ำ 0 | Eliminate การเลือกซ้ำ · Combine 13 เมนูเป็น 5 ขั้น · Rearrange ตามลำดับงาน |
| เช็คชื่อ 1 ห้อง | 10 คลิก (ห้องถัดไป 7) | เป้า 4–5 (จากหน้าหลักเข้าห้องที่ยังไม่เช็คโดยตรง, ไม่ถามยืนยันซ้ำเมื่อยังไม่มีข้อมูลเดิม) | Eliminate, Simplify |
| สร้างงานให้ 5 ห้อง | 12 คลิก + 2 ช่อง | เป้า 6–7 (ติ๊กห้องของวิชานั้นให้ล่วงหน้า, ปุ่มเลือกทั้งหมด) | Simplify |
| กรอกคะแนน SGS 40 คน | 45 คลิก | เป้า ~6 คลิก + พิมพ์ 40 ค่า (Enter ลงแถวถัดไป) | Simplify |
| หาว่าวันนี้ค้างอะไร | เปิดทีละโมดูล | รายการเดียวบนหน้าหลัก | Combine |

ตัวเลข "ที่เสนอ" เป็นเป้าหมายของดีไซน์ จะวัดจริงหลังพัฒนาแต่ละเฟส
ข้อห้ามที่คงไว้: ไม่ทำเครื่องหมายขาดให้นักเรียนที่ยังไม่เช็ค · ไม่เดาข้อมูลทางวิชาการ · ถามครูเมื่อมีหลายทางเลือก, อาจเขียนทับคะแนนเดิม, ข้อมูลไม่ตรงกัน, ตัวตนไม่ชัด, การลบ, การเผยแพร่

## 3. Design System Proposal

Tokens ตามที่กำหนด (ภาพ "Design System" ใน Mockup):

```css
--cn-primary: #2563eb;  --cn-primary-hover: #1d4ed8;
--cn-bg: #f8fafc;       --cn-surface: #ffffff;
--cn-text: #0f172a;     --cn-muted: #64748b;   --cn-border: #e2e8f0;
--cn-success: #16a34a;  --cn-warning: #d97706; --cn-error: #dc2626;
--cn-radius-sm: 6px; --cn-radius-md: 10px; --cn-radius-lg: 14px;
--cn-space-1..6: 4 8 12 16 24 32px;  --cn-content-max: 1600px;
```

ข้อสังเกตเรื่อง contrast (คำนวณแล้ว):
- ขาวบน Primary 5.2:1 ผ่าน · Muted บนพื้นขาว 4.8:1 ผ่าน
- ตัวอักษรขาวบน Success (3.3:1) และ Warning (3.2:1) **ไม่ผ่าน 4.5:1** → ใช้สีสองตัวนี้กับไอคอน/แถบ/จุดสถานะ ส่วนข้อความสถานะใช้เฉดเข้มบนพื้นอ่อน: `#15803d` บน `#f0fdf4`, `#b45309` บน `#fffbeb`, `#b91c1c` บน `#fef2f2` (เสนอเพิ่มเป็น `--cn-success-text` ฯลฯ)
- เส้นขอบช่องกรอกใช้ `#cbd5e1` (เข้มกว่า border ทั่วไป) เพื่อให้เห็นขอบช่อง

Typography: Noto Sans Thai (ไทย) + Inter (อังกฤษ/ตัวเลข) · 22/16/14/12 · line-height ไทย 1.6
หลัก: พื้นเรียบ เส้นขอบ 1 px · เงาเฉพาะชั้นที่ลอย (modal/drawer/toast) · ไม่ซ้อนการ์ดในการ์ด · ปุ่มสีทึบ 1 ปุ่มต่อมุมมอง · เป้าสัมผัส ≥ 40 px (มือถือ ≥ 44)
Student Portal: คงเอกลักษณ์ฟ้าใน scope `.student-portal` ของตัวเอง ปรับเฉพาะใน 12.8

## 4. CSS Architecture Proposal

โครงปัจจุบันใช้ต่อได้ ไม่ต้องรื้อ: `src/index.css` มี `@theme inline` (Tailwind v4) → ตัวแปรกลาง (`--primary`, `--border`, `--radius-control`, `--shadow-card` …) → theme scope (`.theme-academic`, `.student-portal`)

ข้อเสนอ:
1. เพิ่ม scope ใหม่ **`.theme-workspace`** ที่ตั้งค่าตัวแปรกลางเดิมจาก `--cn-*` — component เดิมอ่านตัวแปรเดิมอยู่แล้วจึงเปลี่ยนหน้าตาโดยไม่ต้องแก้ทีละหน้า
2. ใส่ scope ทีละโมดูลตามเฟส (12.2 เฉพาะ Exam Studio แทน `.theme-academic` เดิม) → หน้าที่ยังไม่ถึงคิวไม่เปลี่ยน ไม่มี global override
3. เมื่อครบทุกโมดูลฝั่งครู (หลัง 12.7) จึงย้ายค่าขึ้น `:root` แล้วลบ scope ชั่วคราว
4. สี hex ที่เขียนตรงในหน้า (187 จุด) แก้เป็น token เฉพาะหน้าที่เฟสนั้นแตะ
5. Breakpoints ใช้ของ Tailwind เดิม (sm 640, md 768, lg 1024, xl 1280) · ทดสอบที่ 360, 390, 430, 768, 1024, 1280, 1440, 1920
6. `prefers-reduced-motion`: ปิด transition ของ drawer/sheet/toast

## 5. Component Reuse Map

| ที่ต้องการ | ของที่มีอยู่ | แผน |
|---|---|---|
| Button | `ui/button.tsx` | ใช้ต่อ ปรับผ่าน token |
| Input / Select / Textarea / Label | `ui/input`, `select`, `textarea`, `label` | ใช้ต่อ |
| Search | ช่องค้นหาเขียนแยกในหลายหน้า | รวมเป็น `SearchInput` ตัวเดียว (ครอบ `ui/input`) |
| Tabs | เขียนแยกในหลายหน้า (ไม่มีใน `ui/`) | สร้าง `ui/tabs` ตัวเดียว แล้วย้ายหน้าที่เฟสนั้นแตะมาใช้ |
| Badge / Status | `ui/badge`, `ExamStatusPill`, `filter-chip` | ใช้ต่อ + เพิ่ม tone สถานะ 5 แบบใน badge |
| Card | `ui/card`, `Section`, `StatCard`, `stat-grid` | ใช้ต่อ · ย้าย `Section`/`StatCard`/`EmptyState`/`ErrorState`/`SkeletonRows` จาก `features/student-portal-v2/ui` ไปที่กลาง (ย้ายที่อยู่ ไม่เปลี่ยนหน้าตา) |
| Table | `ui/table-frame` (ใช้ 3 จาก 51 ไฟล์) | ใช้ `table-frame` กับตารางที่แต่ละเฟสแตะ |
| Modal / Confirmation | `ui/dialog`, `ui/confirm-dialog` | ใช้ต่อ · 6 ไฟล์ที่ทำ dialog เองย้ายมาใช้เมื่อถึงเฟส |
| Drawer / Bottom Sheet | `ui/sheet` | ใช้ต่อ: ด้านข้างบนจอใหญ่ ด้านล่างบนมือถือ |
| Stepper | `ui/stepper` (ใช้ใน Gradebook Sync) | ขยายให้รับสถานะ 4 แบบ ใช้กับ Exam Workflow |
| Toast | `ui/toast` | ใช้ต่อ |
| Tooltip | ยังไม่มี (ใช้ `title`) | เพิ่มตัวเล็ก ๆ สำหรับ rail แบบย่อ ไม่เพิ่ม dependency |
| Empty / Loading / Error | `EmptyState`, `SkeletonRows`, `ErrorState`, `ui/notice`, `ui/progress` | ใช้ต่อ (ย้ายไปกลาง) |
| Disclosure | `ui/disclosure` | ใช้กับคำแนะนำที่พับได้ |

ไม่เพิ่ม dependency ใหม่

## 6. Mockups

| ภาพใน Mockup | เนื้อหา |
|---|---|
| Design System | สี, ตัวอักษร, ระยะ, มุม, ปุ่ม, ช่องกรอก (รวมสถานะผิดพลาด/โฟกัส/ปิดใช้งาน), สถานะ, แท็บ, toast, card, table, modal, empty state |
| Navigation | Sidebar 6 กลุ่ม แบบขยาย · แบบย่อ/iPad · มือถือ (แถบล่าง 5 ปุ่ม + แผ่น "เพิ่มเติม") |
| Dashboard (Desktop, มือถือ) | "งานที่รอ" รายการเดียว + เช็คชื่อวันนี้รายห้อง + นักเรียนที่ควรติดตาม + สรุปการเข้าเรียน + ปุ่มลัด |
| Exam Studio (Desktop, iPad, มือถือ 2 ภาพ, หน้าแรก) | Context Header, Stepper 5 ขั้น, ขั้นถัดไป, หน้าสแกน, ป๊อปอัปเผยแพร่แบบ Bottom Sheet |
| Workflow | คลิกก่อน/หลังของ Exam Studio |

Navigation 6 กลุ่ม (ทุกเมนูและ route เดิมอยู่ครบ สิทธิ์เดิม):
ภาพรวม (หน้าหลัก, พื้นที่ทำงาน) · ชั้นเรียน (รายวิชาและห้องเรียน, งานและสื่อการสอน) · วัดและประเมินผล (ตรวจข้อสอบ) · การเรียนรู้ (สื่อการเรียนรู้) · เอกสารและรายงาน (ระบบเอกสาร, รายงาน) · ตั้งค่า
เช็คชื่อและคะแนน SGS อยู่ในหน้ารายวิชาเหมือนเดิม

Dashboard — ที่มาของข้อมูล (ไม่สร้างตัวเลขใหม่):

| ส่วน | มาจาก | หมายเหตุ |
|---|---|---|
| งานรอตรวจ, เช็คชื่อวันนี้, นักเรียนที่ควรติดตาม, สรุปการเข้าเรียน | การ์ดเดิมใน `features/dashboard-real` | จัดวางใหม่ |
| คิวตรวจทาน OMR | ผลสแกนที่รอตรวจทานของครู (อ่านด้วยสิทธิ์เจ้าของเดิม) | เพิ่มรายการ |
| คะแนนพร้อมเผยแพร่ | `exam_publication_overview` ที่มีอยู่ | เพิ่มรายการ |
| คำขอเชื่อมบัญชี | หน้าคำขอเดิม | เพิ่มรายการ |
| **คาบเรียนวันนี้** | **ระบบยังไม่มีตารางสอน** | **ไม่แสดง** — ใช้สถานะเช็คชื่อรายห้องแทน ถ้าต้องการตารางสอนจริงต้องเพิ่มข้อมูลใหม่ (นอกขอบเขต "ไม่เพิ่ม schema") |

## 7. Implementation Roadmap

แต่ละเฟส: Audit → Design → Mockup → อนุมัติ → Implement → Test → Before/After → Regression → เอกสาร/HANDOFF · branch ของตัวเอง · ไม่ deploy จนกว่าจะอนุมัติ

| เฟส | งาน | สิ่งที่แตะ | ความเสี่ยง |
|---|---|---|---|
| 12.1 | Audit + Design Review (รอบนี้) แล้วตามด้วย Foundation หลังอนุมัติ: scope `.theme-workspace`, tokens `--cn-*`, `ui/tabs`, ย้าย component กลาง | CSS + component กลาง (ยังไม่มีหน้าไหนเปลี่ยน) | ต่ำ |
| 12.2 | Smart Exam Studio: Workspace layout, Stepper + สถานะจริง, Context Header, Next Best Action, หน้าสแกน, หน้าแรก Studio | `pages/teacher/exams/*`, `features/exam-studio/*` (เฉพาะ layout และการอ่าน) | กลาง — ทดสอบด้วยชุด exam-* ทั้งหมด |
| 12.3 | ห้องเรียนและนักเรียน: เรียงห้องคงที่, ตัวเลือกห้องด่วน, ค้นหา, drawer รายละเอียดนักเรียน, import preview | classrooms, students | ต่ำ |
| 12.4 | เช็คชื่อและงาน: ลดคลิกเช็คชื่อ, ติ๊กห้องล่วงหน้า, ตรวจงานต่อเนื่อง | attendance, assignments | กลาง — ต้องตัดสินใจเรื่อง `feature/attendance-unmark` ก่อน |
| 12.5 | Gradebook (SGS) และรายงาน: คีย์บอร์ดในตาราง, ตัวกรอง, ป้องกันเขียนทับ | sgs pages (ไม่แตะ `sgs_scores` contract) | กลาง |
| 12.6 | Dashboard และพื้นที่ทำงาน + Sidebar/Header ใหม่ทั้งเว็บ | layout กลาง | กลาง — กระทบทุกหน้า จึงทำหลังโมดูลหลักเสร็จ |
| 12.7 | สื่อการเรียนรู้และเอกสาร | media, documents | ต่ำ |
| 12.8 | Student Portal polish + Final Acceptance ทั้งระบบ (8 ขนาดจอ, a11y, regression เต็ม) | student pages | ต่ำ |

เกณฑ์ผ่านของทุกเฟส: ฟังก์ชันเดิมเข้าถึงได้ครบ · business logic / RLS / auth / สูตรคะแนน / OMR / publication ไม่เปลี่ยน · ไม่มี migration เว้นแต่เสนอและได้อนุมัติ · ไม่เลื่อนแนวนอน · typecheck, lint, unit, ชุด regression ที่เกี่ยวข้อง, CI ผ่าน · วัดคลิกซ้ำด้วยสคริปต์เดิม

## 8. ผลทดสอบของรอบนี้

| รายการ | ผล |
|---|---|
| exam-acceptance บน `568b56b` (ฐานเทียบ) | ผ่าน 108/108 |
| CI ของ `82f7c26` (เอกสารรอบแรก) | ผ่าน |
| ภาพก่อนแก้ Studio 6 หน้า × 5 ขนาดจอ, เลื่อนแนวนอน | ไม่พบ |
| Mockup: ตรวจด้วยการเปิดดูในเบราว์เซอร์ | **ยังไม่ได้ตรวจ** (ตรวจจากซอร์สเท่านั้น) |
| ทดสอบ a11y / 8 ขนาดจอของดีไซน์ใหม่ | ยังไม่ได้ทำ — ทำได้เมื่อมีโค้ดจริง |

## 9. สิ่งที่ขออนุมัติ

1. Design System (tokens `--cn-*` + เฉดข้อความสถานะที่เสนอเพิ่ม)
2. Navigation 6 กลุ่ม และให้ทำ Sidebar/Header ใน 12.6 (หรือเลื่อนขึ้นมาทำพร้อม 12.2)
3. Exam Studio: Stepper 5 ขั้นและการจัดเครื่องมือเข้าแต่ละขั้น
4. Dashboard: ไม่แสดง "คาบเรียนวันนี้" เพราะไม่มีตารางสอน ใช้สถานะเช็คชื่อรายห้องแทน
5. ลำดับเฟสตาม Roadmap
