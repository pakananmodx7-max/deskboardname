# ตั้งค่าและติดตั้ง (ทุกขั้นบน Production ต้องได้รับอนุมัติก่อน)

ลำดับ: **A** ฐานข้อมูล → **B** Edge Functions (ปิดไว้ก่อน) → **C** LINE OA → **D** เปิดใช้ → **E** แจ้งเตือนคะแนน → **F** ถาม AI (ไม่บังคับ)

## A. ฐานข้อมูล — migration 0060

1. Backup พร้อม (Dashboard → Database → Backups หรือ `supabase db dump`)
2. SQL Editor: `supabase/checks/0060_precheck.sql` → R1–R5 ต้องเป็น `true` · เก็บค่า **B1**
   (I1 บอกจำนวนรหัสนักเรียนที่ซ้ำกันหลายคน — นักเรียนกลุ่มนี้จะผูก LINE ด้วยรหัสไม่ได้)
3. รันทั้งไฟล์ `supabase/migrations/0060_line_student_bridge.sql` (มี `begin … commit` ในไฟล์ — ผิดพลาดจะย้อนทั้งไฟล์)
4. `supabase/checks/0060_postcheck.sql` → P1–P8 `true` และ **P9 ต้องเท่ากับ B1** (ของเดิมไม่เปลี่ยน)
5. ย้อนกลับ: `supabase/checks/0060_rollback.sql` (ลบลิงก์ LINE และคิวแจ้งเตือนทั้งหมด — ไม่แตะคะแนน)

## B. Edge Functions

Secrets (Dashboard → Edge Functions → Secrets — ห้ามวางในแชต/ไฟล์/git):

| ชื่อ | ค่า |
|---|---|
| `LINE_CHANNEL_SECRET` | Channel secret ของ LINE OA (Basic settings) |
| `LINE_CHANNEL_ACCESS_TOKEN` | Channel access token (long-lived) ของ OA เดิม |
| `LINE_BRIDGE_ENABLED` | `false` ก่อน · `true` เมื่อพร้อม (สวิตช์ปิดฉุกเฉิน) |
| `LINE_NOTIFY_SECRET` | สุ่มอย่างน้อย 32 ตัว (`openssl rand -hex 32`) — ใช้เรียก line-notify |
| `LINE_NOTIFY_INCLUDE_SCORE` | ไม่ตั้ง/`true` = ข้อความแจ้งเตือนมีคะแนน · `false` = แจ้งว่าเผยแพร่แล้วโดยไม่แสดงคะแนน (กันคะแนนโผล่บนหน้าจอล็อก) |
| `HERMES_LINE_FORWARD_URL` | (ขั้น F) URL ของ LINE Adapter ใน Hermes profile นักเรียน — ไม่ตั้ง = "ถาม AI" ปิด |

```bash
supabase functions deploy line-webhook --no-verify-jwt --project-ref <ref>
supabase functions deploy line-notify  --no-verify-jwt --project-ref <ref>
```

`--no-verify-jwt` จำเป็น: LINE ไม่ส่ง JWT ของ Supabase — `line-webhook` ยืนยันทุกคำขอด้วยลายเซ็น LINE ก่อนแตะฐานข้อมูล,
`line-notify` ต้องมี `Authorization: Bearer <LINE_NOTIFY_SECRET>`

## C. LINE OA (LINE Developers Console → channel เดิม → Messaging API)

> **ผลกระทบ:** OA มี webhook URL ได้ทีละหนึ่ง ถ้าตอนนี้ webhook ชี้ไปที่ Hermes LINE Adapter อยู่ การเปลี่ยนเป็น `line-webhook`
> ทำให้ Hermes ไม่ได้รับ event จาก LINE โดยตรงอีก (จะได้เฉพาะคำถามทั่วไปที่ `line-webhook` ส่งต่อในขั้น F) — ต้องอนุมัติก่อน
> และจด URL เดิมไว้เพื่อย้อนกลับ

1. Webhook URL: `https://<ref>.supabase.co/functions/v1/line-webhook` → กด **Verify** (ต้องได้ 200)
2. Use webhook: **On** · Webhook redelivery: **On** (ระบบกันซ้ำไว้แล้ว)
3. Auto-reply messages: **Off** · Greeting messages: **Off** (ข้อความต้อนรับมาจาก `line-webhook`)
4. (ไม่บังคับ) Rich menu 5 ปุ่ม ส่งข้อความ: `งานค้างของฉัน` · `คะแนนของฉัน` · `กำหนดส่งงาน` · `ประกาศล่าสุด` · `ถาม AI`
   (ไม่มี rich menu ก็ใช้ได้ — ทุกคำตอบมีปุ่มลัดเดียวกัน)

## D. เปิดใช้และทดสอบจริง (อ่านอย่างเดียว)

1. `LINE_BRIDGE_ENABLED=true`
2. เพิ่มเพื่อน OA ด้วยบัญชีทดสอบ → ได้ข้อความต้อนรับ → พิมพ์รหัสนักเรียนทดสอบ → "เชื่อมต่อบัญชีสำเร็จแล้วครับ 🎉"
3. พิมพ์ `งานค้างของฉัน`, `คะแนนของฉัน`, `คะแนนสอบ`, `ประกาศล่าสุด` → เทียบกับหน้า Student Portal ของนักเรียนคนเดียวกัน
4. ตรวจใน SQL Editor (ไม่แสดงข้อมูลส่วนตัว):
   ```sql
   select event, code, count(*) from public.line_bridge_audit where at > now() - interval '1 hour' group by 1, 2 order by 1;
   select status, count(*) from public.line_student_links group by 1;
   ```
5. ปิดฉุกเฉิน: `LINE_BRIDGE_ENABLED=false` (รับ webhook แต่ไม่ทำอะไร) หรือคืน webhook URL เดิมใน LINE Console

## E. แจ้งเตือนคะแนนสอบ (ตั้งเวลาเรียก line-notify ทุกนาที)

SQL Editor (ครั้งเดียว — ใส่ secret ใน Vault ไม่ใช่ในคำสั่ง cron):

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;
select vault.create_secret('<LINE_NOTIFY_SECRET เดียวกับใน Edge Function secrets>', 'line_notify_secret');
select cron.schedule('classn-line-notify', '* * * * *', $$
  select net.http_post(
    url := 'https://<ref>.supabase.co/functions/v1/line-notify',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'line_notify_secret')),
    body := '{}'::jsonb)
$$);
```

- ส่งเฉพาะการเผยแพร่ที่ครูเลือก **แจ้งเตือน** และเฉพาะนักเรียนที่ผูก LINE แล้ว (เผยแพร่ทั้งห้องหรือรายคนก็ได้)
- คะแนนที่ถูกถอน/แทนที่ก่อนส่ง → ยกเลิก ไม่ส่ง · ส่งไม่สำเร็จ → ลองใหม่ 1, 5, 15, 60 นาที แล้ว `failed`
- ดูสถานะ: `select status, last_error, count(*) from public.line_outbox group by 1, 2;`
- หยุด: `select cron.unschedule('classn-line-notify');`

## F. ถาม AI ผ่าน Hermes (ไม่บังคับ) — ดู [VPS.md](VPS.md)

ตั้ง `HERMES_LINE_FORWARD_URL` เป็น URL ของ LINE Adapter ใน Hermes profile **นักเรียน** เท่านั้น
(ห้ามชี้ไปที่ Hermes profile ที่มี MCP ClassN ของครู)
