# Testing — LINE student bridge

## คำสั่ง

```bash
# SQL + RLS (ฐานข้อมูลใช้แล้วทิ้งในเครื่อง ทุก migration + 0060: precheck → apply → postcheck → rollback → test)
PGHOST=/var/run/postgresql scripts/verify-migrations-local.sh

# unit tests (signature, intents, ข้อความไทย, routing, security, dispatcher, source guards)
npx vitest run src/services/line-bridge.test.ts

# end to end: Postgres + PostgREST (Docker) + Edge Functions จริงบน Deno + LINE API จำลอง + Hermes adapter จำลอง
PGHOST=/var/run/postgresql node scripts/hermes-local-stack/line-bridge-it.mjs

# ตรวจชนิดข้อมูลของ function
deno check supabase/functions/line-webhook/index.ts supabase/functions/line-notify/index.ts
```

## ผล (2026-12-19, ในเครื่องพัฒนา)

| Gate | ผล |
|---|---|
| TypeScript (`npx tsc -b`) | ผ่าน |
| Lint (`npm run lint`) | ผ่าน (ไม่มีคำเตือนในไฟล์ใหม่) |
| Unit tests (`npm test`) | 4,365 ผ่าน (รวม 49 ข้อของ LINE) |
| Build (`npm run build`) | ผ่าน |
| Deno check ทั้งสอง function | ผ่าน |
| SQL tests 0060 | 18/18 ผ่าน ทั้ง scenario full และ prod-shaped |
| Regression SQL (0034–0046 ใน verify script) | ผ่านทั้งหมดเหมือนเดิม |
| 0060 precheck/postcheck/rollback | baseline P9 = B1, rollback คืนสภาพเดิม, re-apply ได้ |
| End to end | 52/52 ผ่าน |

ครอบคลุมตามข้อกำหนด
- **A Linking:** รหัสถูก/ผิด/ว่าง/รูปแบบผิด/ซ้ำหลายคน, LINE ซ้ำ, นักเรียนที่ผูกแล้ว, ผูกสำเร็จ, ครั้งต่อไปไม่ถามรหัส
- **B Security:** A ขอคะแนน B, LINE ที่ไม่ผูก, แก้ student_id ในข้อความ, ลายเซ็นผิด, event ซ้ำ, rate limit, คะแนนยังไม่เผยแพร่, ยกเลิกการผูก, kill switch, log
- **C Assignment:** งานค้าง, ส่งแล้ว, รอตรวจ, เกินกำหนด, ไม่มีงาน, งาน archived ไม่แสดง
- **D Score:** เผยแพร่แล้ว, ยังไม่เผยแพร่ (ทั้งที่บันทึกลงสมุดคะแนนแล้ว), ถอนแล้ว, ไม่พบคะแนน, ข้ามนักเรียน
- **แจ้งเตือน (addendum):** ครูเผยแพร่จริง (`publish_exam_scores`) → คิว → line-notify → LINE ของนักเรียนแต่ละคนได้คะแนนของตัวเอง,
  ไม่ส่งซ้ำ, ล้มแล้วลองใหม่ด้วย retry key เดิม, ถอนก่อนส่ง → ไม่ส่ง, ไม่เลือกแจ้งเตือน → ไม่ส่ง

## สิ่งที่จำลอง / ยังไม่ได้ทดสอบ (ห้ามถือว่าผ่าน Production)

- **LINE Messaging API เป็นตัวจำลองในเครื่อง** — ยังไม่ได้ส่งข้อความถึง LINE จริง (ต้องมี Channel Secret/Token และอนุมัติ)
- **Hermes LINE Adapter เป็นตัวจำลอง** — ยังไม่ได้ทดสอบกับ Hermes จริงบน VPS, Kob AI, profile นักเรียน
- **Supabase hosted** (Edge Runtime, `EdgeRuntime.waitUntil`, pg_cron/pg_net) — ยังไม่ได้ทดสอบ
- **GoTrue ไม่ได้รันใน E2E** (Docker Hub จำกัดการดึง image) — ใช้ JWT ที่เซ็นเองกับ PostgREST จริงแทน
- **Regression แบบ integration ของระบบสอบ/Student Portal** (`exam-*-it.mjs`, `student-portal-it.mjs`) ต้องใช้ GoTrue จึงยังไม่ได้รันรอบนี้
  — ส่วนที่แตะระบบสอบ (trigger บน `exam_score_publication_items`) ถูกเรียกผ่าน `publish_exam_scores` จริงใน E2E และ SQL test แล้ว
