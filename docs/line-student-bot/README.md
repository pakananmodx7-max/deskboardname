# ClassN LINE Student Assistant (ผู้ช่วยนักเรียนผ่าน LINE OA)

สถานะ: **พัฒนาและทดสอบในเครื่องแล้ว ยังไม่ได้ติดตั้งบน Production** (migration ยังไม่รัน, function ยังไม่ deploy,
LINE OA และ Hermes VPS ยังไม่ถูกแก้) — ทุกขั้นตอนบนระบบจริงต้องได้รับอนุมัติก่อน ดู [SETUP.md](SETUP.md)

| เอกสาร | เนื้อหา |
|---|---|
| [SETUP.md](SETUP.md) | ตั้งค่า LINE OA, Supabase (migration, secrets, deploy, ตั้งเวลา line-notify) และลำดับขั้น |
| [VPS.md](VPS.md) | ต่อ Hermes บน VPS เป็น AI สำหรับนักเรียน (profile แยก ไม่มีเครื่องมือ ClassN) |
| [SECURITY.md](SECURITY.md) | ความเสี่ยงของการผูกบัญชีด้วยรหัสนักเรียนอย่างเดียว, threat model, สิ่งที่ป้องกันไว้ |
| [TESTING.md](TESTING.md) | คำสั่งทดสอบและผลการทดสอบ (อะไรจำลอง อะไรยังไม่ได้ทดสอบ) |

## 1. ระบบเดิมที่ตรวจสอบก่อนพัฒนา

| ส่วน | สิ่งที่พบ | ผลต่อการออกแบบ |
|---|---|---|
| 0008–0011, 0014 Student Account Links | ผูก **บัญชี Supabase Auth** ของนักเรียนกับแถว `students` (`students.linked_profile_id`) หลังครู**อนุมัติ** · `student_code` **ไม่ unique** | ใช้กับ LINE User ID ไม่ได้ (LINE ไม่มีบัญชี Auth, เจ้าของต้องการไม่ใช้การอนุมัติ/OTP) → ตารางใหม่ `line_student_links` โดยไม่แตะของเดิม · รหัสที่ซ้ำกันหลายคนผูกไม่ได้ |
| 0014 สิทธิ์อ่านของนักเรียน | งาน = ห้องที่นักเรียนอยู่ตอนนี้, ไม่ archived · การส่งงาน = ของตัวเองเท่านั้น | ฟังก์ชันใหม่อ่านตามกฎเดียวกันทุกประการ |
| 0056 การเผยแพร่คะแนนสอบ | นักเรียนเห็นคะแนนสอบได้ **ทางเดียว** คือ snapshot ที่ครูกดเผยแพร่ (`exam_score_publication_items`, `ended_at is null`) · ครูเลือก "แจ้งเตือน" ได้ต่อการเผยแพร่ | อ่านเฉพาะ snapshot ที่ยังมีผล · ส่ง LINE เฉพาะการเผยแพร่ที่ครูเลือกแจ้งเตือน |
| 0023–0027 `sgs_scores` | **ไม่มีสิทธิ์อ่านของนักเรียนเลย** (0056 ระบุชัด) และไม่มีสถานะ "เผยแพร่" | LINE **ไม่อ่าน `sgs_scores`** — คะแนนสอบที่บันทึกลงสมุดคะแนนจะถึงนักเรียนผ่านการเผยแพร่ของ 0056 เท่านั้น |
| 0043 ประกาศ (`course_announcements`) | นักเรียนเห็นเฉพาะ `published` ของวิชา/ห้องตัวเอง | ใช้เป็น "ประกาศล่าสุด" |
| 0038/0040 Hermes Gateway + `hermes-worker` | runtime ของ Hermes บน VPS เรียก ClassN ผ่าน MCP bridge ที่ผูกกับ **ครูหนึ่งคน** (0040) | **ห้าม**ให้นักเรียนคุยกับ Hermes ตัวที่มีเครื่องมือ ClassN ของครู — ไม่เช่นนั้นนักเรียนอาจถามข้อมูลนักเรียนคนอื่นผ่านสิทธิ์ครูได้ |
| Hermes LINE Adapter (NousResearch, `plugins/platforms/line`) | webhook ของตัวเอง (`/line/webhook`, พอร์ต 8646), allowlist ผู้ใช้แบบกำหนดเอง, ไม่มีขั้นผูกบัญชี, follow event แค่บันทึก log | ใช้ตรง ๆ กับนักเรียนจำนวนมากไม่ได้อย่างปลอดภัย → ให้ ClassN เป็นประตูหน้า แล้วส่งต่อเฉพาะคำถามทั่วไปให้ adapter นี้ (ดูด้านล่าง) |

## 2. สถาปัตยกรรม

```
 นักเรียน (LINE)
      │  ข้อความ / follow / unfollow
      ▼
 LINE Platform ──── webhook (X-Line-Signature) ────►  Supabase Edge Function  line-webhook
                                                     │ 1. ตรวจลายเซ็นด้วย Channel Secret (ผิด → 401 ไม่แตะฐานข้อมูล)
                                                     │ 2. กันเหตุการณ์ซ้ำ (webhookEventId)
                                                     │ 3. หาเจ้าของจาก LINE User ID → line_student_links
                                                     │ 4a. ยังไม่ผูก: รับรหัสนักเรียน → line_link_student (rate limit)
                                                     │ 4b. งานค้าง/คะแนน/กำหนดส่ง/ประกาศ → ฟังก์ชัน line_my_* (ข้อมูลจริง, ของตัวเองเท่านั้น)
                                                     │ 4c. คำถามทั่วไปของนักเรียนที่ผูกแล้ว ─────────┐
                                                     ▼                                             │ ส่งต่อ event เดิม
                                              LINE Reply API (ตอบทันที)                             │ เซ็นใหม่ด้วย Channel Secret
                                                                                                    ▼
                                                                Hermes VPS — profile "classn-students"
                                                                LINE Adapter → โมเดลหลักตามค่าเดิม (Kob AI)
                                                                ไม่มี MCP ClassN · ไม่มีเครื่องมือเครื่อง
                                                                ตอบนักเรียนเองด้วย reply token
 ครู (เว็บ ClassN)
      │ กดเผยแพร่คะแนน + เลือก "แจ้งเตือน"  (publish_exam_scores ของ 0056 เดิม)
      ▼
 exam_score_publication_items ── trigger (0060, ไม่ทำให้การเผยแพร่ล้ม) ──► line_outbox (pending)
                                                                              │
 ตัวตั้งเวลา (pg_cron ทุก 1 นาที) ─► Edge Function line-notify (Bearer secret) │
      line_outbox_claim: ตรวจซ้ำว่าคะแนนยังเผยแพร่อยู่ (ถอนแล้ว → ยกเลิก) และนักเรียนยังผูกอยู่
      LINE Push API (X-Line-Retry-Key = id ของรายการ → ไม่ส่งซ้ำ)
      line_outbox_result: sent / ลองใหม่ 1,5,15,60 นาที / failed หลัง 5 ครั้ง
```

หลักการสำคัญ
- **AI ไม่แตะข้อมูลนักเรียน**: คำถามเรื่อง ClassN ตอบจากฐานข้อมูลโดยตรง; Hermes ได้แค่ข้อความคำถามทั่วไปและ LINE User ID ที่ต้องตอบกลับ
- **ไม่มีการรับ student_id จากข้อความ**: ทุกฟังก์ชันหาเจ้าของจาก LINE User ID ที่มาจาก event ที่ตรวจลายเซ็นแล้ว
- **Service Role Key อยู่ใน Edge Function เท่านั้น** (ไม่อยู่ใน browser, Hermes หรือ worker) และใช้เรียกเฉพาะฟังก์ชัน `line_*` ของ 0060
- **ไม่แก้ระบบเดิม**: 0060 เพิ่มอย่างเดียว (ตาราง/ฟังก์ชัน/trigger ใหม่) — ตรวจด้วย baseline ก่อน/หลังใน postcheck

เหตุที่**ไม่**ให้ Hermes เป็นผู้ส่งแจ้งเตือนคะแนน: การแจ้งเตือนไม่ต้องใช้ AI และต้องอ่านคะแนน — ถ้าให้ AI/VPS ทำ
จะต้องเปิดสิทธิ์อ่านคะแนนให้ฝั่ง VPS ซึ่งขัดกับ "ห้าม AI เข้าถึง Supabase ด้วย Service Role Key" จึงให้ `line-notify`
(ฝั่ง Supabase) ส่งตรง ส่วน Hermes ยังเป็นตัวกลางของการสนทนา AI ผ่าน LINE Adapter เดิมของมัน

## 3. ไฟล์

| ไฟล์ | หน้าที่ |
|---|---|
| `supabase/migrations/0060_line_student_bridge.sql` | ตาราง `line_student_links`, `line_link_attempts`, `line_webhook_events`, `line_bridge_audit`, `line_outbox` และฟังก์ชัน `line_*`, trigger แจ้งเตือน |
| `supabase/checks/0060_precheck.sql` · `0060_postcheck.sql` · `0060_rollback.sql` | ตรวจก่อน/หลัง (baseline ต้องเท่ากัน) และย้อนกลับ |
| `supabase/functions/line-webhook/index.ts` | webhook ของ LINE OA |
| `supabase/functions/line-notify/index.ts` | ส่งแจ้งเตือนคะแนนตามคิว |
| `supabase/functions/_shared/line/*.ts` | ตรวจลายเซ็น, จำแนกคำสั่ง, ข้อความภาษาไทย, ตรรกะ webhook/การส่ง (ไม่มี I/O — ทดสอบได้) |
| `supabase/tests/0060_line_student_bridge.sql` | SQL/RLS tests (เพิ่มใน `scripts/verify-migrations-local.sh`) |
| `src/services/line-bridge.test.ts` | unit tests 49 ข้อ |
| `scripts/hermes-local-stack/line-bridge-it.mjs` | end-to-end 52 ข้อ |

## 4. คำสั่งที่นักเรียนใช้

`สวัสดี` · `เมนู` · `งานค้างของฉัน` / `งานที่ยังไม่ได้ส่ง` · `กำหนดส่งงาน` · `สถานะงาน` · `คะแนนของฉัน` / `คะแนนรายวิชา` ·
`คะแนนสอบ` · `ประกาศล่าสุด` · `ช่วยเหลือ` · `ถาม AI` · `ยกเลิกการเชื่อมต่อ` — รองรับประโยคธรรมชาติ (เช่น "มีการบ้านอะไรบ้าง")
ทุกคำตอบมีปุ่มลัด (Quick Reply): งานค้าง · คะแนน · กำหนดส่งงาน · ประกาศ · ถาม AI
