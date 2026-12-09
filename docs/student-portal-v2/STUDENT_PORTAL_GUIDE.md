# Student Portal — what students see (for teachers and support)

Students sign up with e-mail, ask to link their account to their name in the class list, and a
teacher approves (unchanged). Until approval they only see the "waiting for approval" page.

| Menu | What it shows | Source |
|---|---|---|
| หน้าหลัก | greeting, term; score total, attendance rate, work not turned in, subjects; my classrooms; **เรียนต่อจากครั้งล่าสุด**; upcoming work; latest materials; announcements | existing tables + 0043 |
| ห้องเรียนของฉัน | every subject of the student's room(s) — no class code; search, term filter, current / past | `classroom_students` × `subject_classrooms` |
| (รายวิชา) | ภาพรวม · บทเรียน · งาน · คะแนน · การเข้าเรียน · ประกาศ | existing systems + 0043 |
| (บทเรียน) | breadcrumb, course progress, content blocks in the teacher's order, video loads only after **กดเล่น**, PDF preview / download, supporting documents and related work, previous / next, "ทำเครื่องหมายว่าเรียนจบแล้ว" | 0043 |
| คลังการเรียนรู้ | every published material of the student's subjects: search, subject / unit / type filters, newest or course order, cards or list, 24 per page | 0043 + 0015 |
| ประวัติการเรียนรู้ | lessons opened / completed / not started per subject, last opened date, "ทบทวน" | own progress |
| งานของฉัน, ผลการเรียน, การเข้าเรียน | existing data, own rows only; 0 points ≠ not marked; an unrecorded session is never "absent" | existing |
| การแจ้งเตือน | bell + page: new work, due soon, graded, teacher messages, **new lesson, new material, announcement** (0044); unread count, mark read, mark all read, history | 0029 (+0044) |
| โปรไฟล์ | own profile, sign out | existing |

Phones and tablets (< 1024 px): bottom bar with หน้าหลัก · ห้องเรียน · งาน · ผลการเรียน · เพิ่มเติม.
Desktop: sidebar. Opening a lesson or a video is **not** attendance — the school's attendance is
only what teachers record.
