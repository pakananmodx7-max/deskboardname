# Hermes บน VPS เป็น AI ของนักเรียน (ขั้น F — ไม่บังคับ, ต้องอนุมัติ)

ใช้ Hermes ตัวเดิมบน VPS (ไม่ติดตั้ง agent ตัวใหม่) แต่ให้นักเรียนคุยกับ **profile แยก** ของ Hermes ตัวเดียวกัน
เพราะ profile หลักมี MCP bridge ที่ผูกกับ**ครู** (migration 0040) — ถ้านักเรียนคุยกับ profile นั้น AI อาจใช้สิทธิ์ครูอ่านข้อมูล
นักเรียนคนอื่นได้ **ห้ามตั้ง `HERMES_LINE_FORWARD_URL` ไปที่ profile หลักเด็ดขาด**

สิ่งที่ยังไม่ได้ทดสอบกับ Hermes จริง (ทดสอบด้วยตัวจำลองเท่านั้น): คำสั่ง profile/toolset ด้านล่างอ้างจากเอกสาร Hermes
(`apps/docs/.../messaging/line.md`, `multi-profile-gateways.md`) — ตรวจกับ `hermes --help` ของเวอร์ชันที่ติดตั้งก่อนรัน

## 1. สร้าง profile นักเรียน (ไม่แตะ profile เดิม, Telegram, Gemini, Qwen3)

```bash
docker exec -it <hermes-container> hermes profile create classn-students
```

ในไฟล์ config ของ profile `classn-students`:
- **โมเดล:** คัดลอกเฉพาะส่วนโมเดล/provider จาก config ของ profile หลัก ให้ใช้ Kob AI เป็นหลักเหมือนเดิม — ไม่เปลี่ยน provider,
  ไม่ลบ Gemini/Qwen3 ที่ตั้งไว้
- **ไม่มี `mcp_servers`** (ไม่มี ClassN, ไม่มีเครื่องมือข้อมูลใด ๆ)
- **ปิดเครื่องมือที่เข้าถึงเครื่อง** (terminal, file, browser ฯลฯ) — ตรวจด้วย `hermes -p classn-students tools` ว่าเหลือเฉพาะการสนทนา
- **บุคลิก/คำสั่งระบบ** (เช่น SOUL.md ของ profile): "คุณคือผู้ช่วยตอบคำถามทั่วไปสำหรับนักเรียน ตอบภาษาไทยสุภาพ กระชับ
  ห้ามบอกหรือเดาคะแนน งาน หรือข้อมูลส่วนตัวของนักเรียน ถ้าถูกถามให้ตอบว่า 'ขออภัยครับ ยังไม่พบข้อมูลในระบบ ClassN
  — พิมพ์ เมนู เพื่อดูงานและคะแนน'"

## 2. LINE Adapter ของ profile นักเรียน

`.env` ของ profile `classn-students` (ใช้ OA เดียวกัน):

```env
LINE_CHANNEL_ACCESS_TOKEN=<ของ OA เดิม>
LINE_CHANNEL_SECRET=<ของ OA เดิม>
LINE_ALLOW_ALL_USERS=true
LINE_SLOW_RESPONSE_THRESHOLD=45
```

`LINE_ALLOW_ALL_USERS=true` ปลอดภัยในโครงสร้างนี้เพราะ LINE ไม่ได้ส่งเข้ามาที่ Hermes โดยตรงแล้ว: มีแต่ `line-webhook`
ที่ส่งต่อ และส่งเฉพาะนักเรียนที่ผูกบัญชีแล้ว — adapter ตรวจลายเซ็นด้วย Channel Secret ทุกคำขอ คนที่ไม่มี secret ส่งเข้าไม่ได้

เปิด LINE ใน config ของ profile (`gateway.platforms.line.enabled: true`) และให้ URL สาธารณะผ่าน tunnel เดิม (เช่น Cloudflare)
ปลายทาง adapter คือ `/line/webhook` (โหมด multiplex อาจเป็น `/p/classn-students/line/webhook` — ดู log ตอนเริ่ม gateway)

การ reload/restart Hermes ต้องได้รับอนุมัติ (ห้าม restart container ที่ใช้งานโดยไม่แจ้ง)

## 3. เชื่อมกับ ClassN

Supabase secret: `HERMES_LINE_FORWARD_URL=https://<tunnel>/<path>/line/webhook` (ต้องเป็น https)

ตรวจ: นักเรียนที่ผูกแล้วพิมพ์ "ช่วยอธิบายการสังเคราะห์แสง" → Hermes ตอบ · พิมพ์ "คะแนนของฉัน" → ClassN ตอบ (ไม่ผ่าน AI)
· บัญชีที่ยังไม่ผูก → ถูกขอรหัสนักเรียน (ไม่ถึง AI)

## 4. ปุ่ม "Get answer" ของ Hermes

เมื่อโมเดลตอบช้าเกิน 45 วินาที adapter ส่งปุ่ม postback ให้นักเรียนกดรับคำตอบ — postback นั้นกลับมาที่ `line-webhook`
ซึ่งส่งต่อให้ Hermes โดยอัตโนมัติ (เฉพาะนักเรียนที่ผูกแล้ว)
