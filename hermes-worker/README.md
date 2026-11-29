# class-n-hermes-worker (ต้นแบบ — Phase 6B)

โปรแกรมเล็ก ๆ ที่อยู่ข้าง Hermes Runtime เดิม: รับงานที่ครูสั่งจากหน้าเว็บ Class N ผ่าน Edge Function `hermes-gateway` ส่งให้ runtime ผ่าน **Runtime Adapter** แล้วรายงานผลกลับ

**สถานะ: ต้นแบบ ทดสอบในเครื่องพัฒนาเท่านั้น ยังไม่ได้รับอนุมัติให้ติดตั้งบนเครื่องจริง** และยังไม่ได้ทดสอบกับ Hermes จริง (ดู "ที่ยังไม่ได้พิสูจน์")

## สิ่งที่มันเป็น และไม่เป็น

| | |
|---|---|
| เครือข่าย | HTTPS **ขาออก**ไปที่ `hermes-gateway` เท่านั้น + runtime บน loopback ของเครื่องเดียวกัน ไม่เปิดพอร์ตใด |
| Credential | ความลับหนึ่งตัวที่**สร้างบนเครื่องนี้** (`init`) ฐานข้อมูลเก็บแค่ SHA-256 |
| ฐานข้อมูล | เข้าไม่ได้: ไม่มี driver ไม่มี Supabase SDK ไม่มี dependency ตอนรันเลย |
| Service role | ไม่มีและไม่รับ — **ปฏิเสธการเริ่ม**ถ้า environment มี `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` ฯลฯ |
| ตัวตนของผู้ใช้ | ไม่ได้รับ user id หรือ session ของครู ได้เพียง prompt, บริบทของหน้า, ชื่อเครื่องมือที่งานใช้ได้ และ tool token ของงานนั้น |
| โมเดล | ไม่รู้และไม่กำหนด — runtime ตัดสินจากค่าตั้งของตัวเอง; worker รายงานตามที่ runtime บอก |
| การตั้งเวลา | ไม่มี: ทำเฉพาะงานที่ครูสั่ง ไม่ส่งข้อความเอง ไม่สร้าง cron |
| แพลตฟอร์ม | Node ≥ 20 ล้วน — Windows และ Linux (x64/arm64) ใช้โค้ดเดียวกัน |

## ต้องรันใต้บัญชีผู้ใช้ที่แยกจาก Hermes

Hermes บนเครื่องเจ้าของมีเครื่องมือ terminal แบบ local: โมเดลอ่านไฟล์ใดก็ได้ที่ผู้ใช้ Windows ของ Hermes อ่านได้ ถ้า worker อยู่ใต้ผู้ใช้เดียวกัน โมเดลจะอ่าน worker token ได้และ claim งานของผู้ใช้อื่นได้ ดังนั้นเมื่อถึงวันติดตั้งจริง worker ต้องอยู่ใต้**บัญชี Windows แยก** (หรือ service account) และโฟลเดอร์สถานะต้องอ่านได้เฉพาะบัญชีนั้น ส่วนไฟล์ `current-job.json` ตั้งใจให้ runtime อ่านได้ — token ในนั้นมีสิทธิ์เท่ากับงานที่กำลังทำอยู่เท่านั้น ([ADR-0030 ข้อ 5](../docs/smart-documents/adr/0030-agent-identity-by-credential.md))

## คำสั่ง

```bash
npm ci && npm run build
node dist/index.js init     # สร้างความลับของเครื่องนี้ พิมพ์ hash และคำสั่ง SQL ลงทะเบียน (ไม่พิมพ์ตัวความลับ)
node dist/index.js probe    # ตรวจว่า gateway และ runtime เชื่อมถึงหรือไม่ — ไม่เรียกโมเดล
node dist/index.js run      # วงรอบงาน
```

## ค่าตั้ง (environment variable)

| ชื่อ | ความหมาย |
|---|---|
| `HERMES_GATEWAY_URL` | `https://<project>.supabase.co/functions/v1/hermes-gateway` (ต้องเป็น https) |
| `HERMES_GATEWAY_PUBLIC_KEY` | (ถ้าแพลตฟอร์มต้องการ) key **สาธารณะ** ของโปรเจกต์ — ไม่ใช่ความลับ และถ้าใส่ service-role key จะถูกปฏิเสธ |
| `HERMES_WORKER_TOKEN_FILE` / `HERMES_WORKER_STATE_DIR` | ที่เก็บความลับและไฟล์ชั่วคราว (ค่าเริ่มต้น `~/.class-n-hermes-worker`) |
| `HERMES_ADAPTER` | `api` · `cli` · `mock` (ไม่มีค่าเริ่มต้น; `mock` ต้องมี `HERMES_ALLOW_MOCK=1`) |
| `HERMES_API_BASE_URL` | สำหรับ `api`: ค่าเริ่มต้น `http://127.0.0.1:8642/v1` — **ต้องเป็น loopback** |
| `HERMES_API_AGENT_NAME` | (ไม่บังคับ) ชื่อที่ API ของ runtime ใช้เรียก agent ของมัน — ไม่ใช่ชื่อโมเดล; ถ้าไม่ตั้ง worker ถามจาก `GET /models` |
| `HERMES_CLI_COMMAND`, `HERMES_CLI_ARGS` | สำหรับ `cli`: คำสั่งและอาร์กิวเมนต์เป็น JSON array; `"{prompt}"` ถูกแทนด้วยข้อความ ถ้าไม่มีจะส่งทาง stdin — **ตรวจกับ `--help` ของ runtime ก่อน** ไม่มีค่าที่เดาไว้ในโค้ด |

## Runtime Adapter

`src/adapters/types.ts` — `probe()` และ `run(job)` คืน `{ text, usage }` โดย `usage` คือสิ่งที่ runtime รายงานเท่านั้น การเปลี่ยนผู้ให้บริการหรือโมเดลที่ runtime ไม่ต้องแก้ worker

| Adapter | สถานะ |
|---|---|
| `mock` | ทดสอบแล้ว — ไม่เรียกโมเดล |
| `api` | เขียนตามรูปแบบ OpenAI-compatible ทั่วไป; **ยังไม่ได้ทดสอบกับ Hermes จริง** |
| `cli` | หนึ่ง process ต่องาน ไม่ใช้ shell; **ยังไม่ได้ทดสอบกับ Hermes จริง** |

## ทดสอบในเครื่อง (ไม่ต้องมี Hermes, โมเดล หรือ Supabase)

```bash
npm test                       # 52 ข้อ: config, client, adapter, วงรอบงาน, ตรวจซอร์ส
```

ครบวงจรกับ SQL จริงของ migration 0038 บน PostgreSQL ในเครื่อง (ฐานข้อมูลใช้แล้วทิ้ง):

```bash
npm run build
node scripts/local-e2e.mjs <ชื่อฐานข้อมูลในเครื่องที่มี migration 0001–0038>
```

สคริปต์นี้เป็นตัวแทน `hermes-gateway` บน loopback และเรียกฟังก์ชันฐานข้อมูลชุดเดียวกัน พิสูจน์ว่า worker ที่ลงทะเบียน claim งาน เรียกเครื่องมือด้วย token ของงาน ส่งผลครั้งเดียว และถูกปฏิเสธเมื่อเรียกเครื่องมือนอกขอบเขตของงาน

## ที่ยังไม่ได้พิสูจน์

- ยังไม่ได้รันบน Windows หรือ Linux ARM64 จริง (ทดสอบบน Linux x64)
- adapter `api` / `cli` ยังไม่เคยคุยกับ Hermes จริง
- **เครื่องมือของงานจากเว็บ:** runtime เรียกเครื่องมือผ่าน MCP bridge ของตัวเอง ไม่ใช่ผ่าน worker — worker เขียน tool token ของงานลง `current-job.json` (สิทธิ์ 0600, มีเฉพาะช่วงที่งานรัน) ให้ bridge ใช้ แต่ฝั่ง bridge ที่อ่านไฟล์นี้ยังไม่สร้าง เพราะต้องรู้ก่อนว่า Hermes เลือก MCP server ต่อ session/profile อย่างไร
