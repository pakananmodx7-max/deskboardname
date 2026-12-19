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

## ผล (รอบที่ 2, 2026-12-19, ในเครื่องพัฒนา — branch feature/line-student-linking)

| Gate | ผล |
|---|---|
| TypeScript (`npx tsc -b`) | ผ่าน |
| Lint (`npm run lint`) | ผ่าน (ไม่มีคำเตือนในไฟล์ใหม่) |
| Unit tests (`npm test`) | 4,368 ผ่าน (รวม 52 ข้อของ LINE) |
| Build (`npm run build`) | ผ่าน |
| Deno check ทั้งสอง function | ผ่าน |
| SQL tests 0060 | 18/18 ผ่าน ทั้ง scenario full และ prod-shaped |
| Regression SQL (0034–0046 ใน verify script) | ผ่านทั้งหมดเหมือนเดิม |
| 0060 precheck/postcheck/rollback | baseline P9 = B1, rollback คืนสภาพเดิม, re-apply ได้ |
| End to end LINE (`line-bridge-it.mjs`) | 53/53 ผ่าน |

Regression แบบ integration ของ ClassN เดิม (stack เต็ม: GoTrue + PostgREST + Edge Functions จริง, มี 0060 ติดตั้งอยู่)

| Suite | ผล |
|---|---|
| `it.mjs` (Hermes gateway) | 71 ok, 0 fail |
| `exam-publication-it.mjs` (การเผยแพร่คะแนน — ผ่าน trigger ใหม่ของ 0060) | 82/82 |
| `exam-gradebook-it.mjs` | 99/99 |
| `exam-channels-it.mjs` | 82/82 |
| `exam-score-center-it.mjs` | 65/65 |
| `exam-written-scores-it.mjs` | 89/89 |
| `student-portal-it.mjs` | 38 ok, 0 fail |
| `portal-qa-it.mjs` | 89 ok, 0 fail |
| `learning-it.mjs` | 104 ok, 0 fail |
| `attendance-unmark-it.mjs` | 19/19 |
| `assistant-it.mjs` (web assistant, browser) | 83/83 บน stack ใหม่ — ทั้ง branch นี้และ base branch (รอบแรกที่รันต่อจากชุดอื่นบน stack เดิมล้ม 3 ข้อจากสถานะค้าง; รันบน stack ใหม่ผ่านครบทั้งสอง branch) |
| `exam-delete-it.mjs` | **ไม่ได้รัน** — ต้องใช้ Storage image ซึ่ง Docker Hub จำกัดการดึง (429) |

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
- `line-bridge-it.mjs` ใช้ JWT ที่เซ็นเองกับ PostgREST จริง (ไม่ใช้ GoTrue) — ชุด regression ด้านบนใช้ GoTrue จริง
- `exam-delete-it.mjs` (ต้องใช้ Storage) ยังไม่ได้รัน
- `HERMES_LINE_FORWARD_URL` ของจริงยังไม่ได้ตรวจ — ใช้ `scripts/line-bridge/check-forward-url.sh` บน URL จริงก่อนตั้งค่า (ดู VPS.md ข้อ 3)
