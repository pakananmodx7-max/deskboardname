# Phase 6B.2 — Runtime Reconciliation & Token-based Bridge

29 พ.ย. 2569 · ต่อจาก [PHASE_6B1_REPORT.md](PHASE_6B1_REPORT.md) · ไม่มีการติดตั้งใด ๆ ในรอบนี้

## 1. Hermes สองชุด — สิ่งที่รู้แน่ และสิ่งที่ยังไม่รู้

| | ชุด A: `teacher-agent-tools` บน Windows | ชุด B: `hermes-agent` + `bridge-0.2.0` |
|---|---|---|
| โค้ด | `mcp-bridge` ใน repo นี้ (`dist/` เป็น build เก่า → เห็น 5 เครื่องมือ) | **ไม่มีใน repo ทุก branch** |
| เข้าระบบด้วย | อีเมล + **รหัสผ่านครู** ใน `config.yaml` | connection token (`agent_connections`, ผูก Telegram) |
| เรียก | Edge Function `teacher-agent-tools` | Edge Function `hermes-agent` (สันนิษฐานจากชื่อและรุ่น — ยังไม่เห็นซอร์ส) |
| หลักฐานการใช้งาน | Hermes บน Windows ค้นพบ 5 เครื่องมือ | heartbeat ล่าสุด 29 พ.ย. 08:19 UTC; อ่านข้อมูล 27 ครั้ง (7–25 พ.ย.) รวมเครื่องมือโน้ต งาน ปฏิทิน ที่ชุด A ไม่มี |
| เคยเขียนข้อมูล | (build เก่ามีแต่เครื่องมืออ่าน) | ไม่เคย (`agent_action_requests` = 0 แถว) |

ยังไม่รู้: ชุด B รันอยู่ที่ไหน (`config.yaml` ที่ส่งมามี MCP server เดียวคือชุด A) — อาจเป็น profile อื่นของ Hermes บนเครื่องเดียวกัน เครื่องอื่น หรือโปรแกรมอื่น และ Telegram ที่คุณใช้จริงคุยผ่านชุดไหน

**ข้อเท็จจริงที่ทดสอบแล้วและสำคัญที่สุด:** ฐานข้อมูลยอมให้ **1 connection ที่ใช้งานอยู่ต่อ 1 บัญชี Telegram** การเชื่อม bridge ใหม่ด้วยบัญชี Telegram เดียวกันจะ**ยกเลิก connection ของชุด B ทันที** (`bridge-it.mjs` ยืนยันแล้ว) — จึงห้ามเชื่อมใหม่จนกว่าจะรู้ว่าชุด B ยังต้องใช้หรือไม่

## 2. Bridge แบบ token — พร้อมแล้ว ใช้ของเดิมให้มากที่สุด

ซอร์สของ `bridge-0.2.0` ไม่มีให้ศึกษา สิ่งที่นำกลับมาใช้ได้จริงคือ **connection และกลไกของชุด B**: ตาราง `agent_connections`, `agent_authenticate`, รหัสเชื่อม `CN-XXXXX-XXXXX`, การเพิกถอน — bridge ใน repo ใช้รูปแบบ token เดียวกันทุกประการ

`mcp-bridge` ได้โหมดใหม่ (โหมดรหัสผ่านเดิมไม่เปลี่ยน → Telegram เดิมทำงานต่อได้จนกว่าคุณจะสลับ):

| ข้อกำหนด | ในโหมด token |
|---|---|
| ไม่เก็บรหัสผ่านครูใน `config.yaml` | ใช้ `CLASSN_AGENT_TOKEN_FILE` + `CLASSN_AGENT_TELEGRAM_ID`; ถ้ามี `SUPABASE_TEACHER_*` อยู่ด้วย bridge **ไม่ยอมเริ่ม** |
| ไม่ใช้ Service Role Key | ไม่มีโค้ดอ่าน (guard test เดิม) |
| Agent ไม่เขียนคะแนนเอง / ผ่าน Approval | เครื่องมือเขียน → คำขอรออนุมัติ (ตัดสินที่เซิร์ฟเวอร์); ค่าเริ่มต้นเปิดเฉพาะเครื่องมืออ่าน 6 ตัว, เครื่องมือเขียนแสดงเป็น "PROPOSAL" เมื่อ `CLASSN_BRIDGE_PROPOSALS=1` |
| Token Revocation | ปุ่ม "ยกเลิกการเชื่อมต่อ" ในหน้า Hermes; bridge ที่รันอยู่ถูกปฏิเสธที่คำขอถัดไป และเริ่มใหม่ไม่ได้ |
| Kill Switch | ฝั่งเซิร์ฟเวอร์ (`hermes_settings.enabled`) + ฝั่งเครื่อง (ไม่ตั้ง `CLASSN_BRIDGE_PROPOSALS`) |
| รักษา Telegram เดิม | โหมดรหัสผ่านยังทำงาน (ทดสอบแล้ว); การสลับเป็นการแก้ `env` ใน `config.yaml` ครั้งเดียว |
| ไม่มีงานตั้งเวลา/แจ้งเตือน | heartbeat ครั้งเดียวตอนเริ่ม ไม่มีตัวจับเวลา |

คำสั่งใหม่: `node dist\index.js link <รหัส> --replace-existing-connection` (สร้าง token บนเครื่องเอง เก็บในไฟล์ที่อ่านได้เฉพาะผู้ใช้นั้น) และ `node dist\index.js probe` (ตรวจการเชื่อมต่อ ไม่เรียกโมเดล)

หน้า Hermes ได้การ์ด **"การเชื่อมต่อ Hermes"**: รายการ connection (ไม่แสดง token, แสดง Telegram 3 หลักท้าย) · ยกเลิก · สร้างรหัสเชื่อม — ใช้ของที่ Production มีอยู่แล้ว ไม่ต้องใช้ 0038

**เงื่อนไข:** โหมด token ต้องใช้ migration 0038 และ Edge Function ของ 6B.1 (`teacher-agent-tools` ใหม่ + `hermes-gateway`) บนโปรเจกต์ — ยังไม่ได้ติดตั้งตามข้อห้าม

## 3. สิ่งที่คุณต้องทำ (สั้นที่สุด)

### 3.1 บน Windows (อ่านอย่างเดียว)

```powershell
# ก. ใครกำลังรัน bridge / Hermes อยู่ (ดูเฉพาะ path ของไฟล์ ถ้ามีค่าลับในบรรทัดให้ลบก่อนส่ง)
Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(node|python|pythonw|hermes)' } | Select-Object ProcessId, Name, CommandLine | Format-List
```

```powershell
# ข. หาโค้ดที่เรียก hermes-agent หรือเป็นรุ่น 0.2.0 (ข้าม node_modules)
Get-ChildItem $env:USERPROFILE -Recurse -File -Include *.js,*.ts,*.py,*.yaml,*.json -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notmatch '\\node_modules\\' } | Select-String -Pattern 'functions/v1/hermes-agent','bridge-0\.2\.0' -List | Select-Object Path
```

```powershell
# ค. build ของ bridge ชุด A เก่าหรือไม่ (False = เก่า, ตามที่วิเคราะห์)
Select-String -Path "$env:USERPROFILE\Desktop\deskboardname\mcp-bridge\dist\tool-schemas.js" -Pattern 'set_assignment_scores_bulk' -Quiet
```

```powershell
# ง. ตัวเลือกของ Hermes (profile, การถามครั้งเดียวจบ)
hermes --help
```

### 3.2 ใน Supabase Dashboard (ดูอย่างเดียว)

1. **Authentication → Sessions:** เปิด "single session per user" อยู่หรือไม่
2. **Authentication → Rate Limits:** ค่า "token verifications" และ "sign-ins"
3. **Table Editor → `agent_connections`:** มีกี่แถวที่ `status = active` และ `label` คืออะไร (ไม่ต้องเปิดคอลัมน์ `token_hash`)

### 3.3 สิ่งที่ต้องสำรอง (เก็บไว้บนเครื่องคุณ ไม่ต้องส่ง)

1. ซอร์ส Edge Functions สองตัว — Dashboard → Edge Functions → เลือกฟังก์ชัน → แท็บโค้ด → ดาวน์โหลด หรือคำสั่ง (หลัง `supabase login`):

```bash
supabase functions download hermes-agent --project-ref <project-ref>
```

```bash
supabase functions download teacher-agent-tools --project-ref <project-ref>
```

2. สำเนา `config.yaml` ของ Hermes และโฟลเดอร์ `mcp-bridge\dist` (ก่อนแก้อะไร)
3. ถ้าข้อ 3.1 ข. พบไฟล์ token ของ `bridge-0.2.0` — เก็บไว้ อาจนำมาใช้ต่อแทนการเชื่อมใหม่ (ข้อ 4)

### 3.4 ส่งกลับมา (ไม่มี secret)

- ผล 3.1 ก.–ง. (path และข้อความ ไม่ต้องส่งค่าใน `env`)
- คำตอบ 3.2 ข้อ 1–3
- ซอร์สของ `hermes-agent` (`index.ts` และไฟล์ที่ import) — ตรวจก่อนว่าไม่มี key หรือรหัสผ่านอยู่ในไฟล์
- คำตอบ: **Telegram ที่คุณใช้ทุกวัน คุยกับ Hermes ชุดไหน** และชุด B ยังต้องใช้หรือไม่

## 4. ทางเลือกหลังรู้คำตอบ

| ถ้า… | ทำ | ผล |
|---|---|---|
| ชุด B คือ Hermes ที่ใช้อยู่ และพบไฟล์ token ของมัน | ชี้ `CLASSN_AGENT_TOKEN_FILE` ของ bridge ชุด A ไปที่ token เดิม | ใช้ connection เดิม **ไม่ต้องเชื่อมใหม่ ไม่มีอะไรถูกยกเลิก** |
| ชุด B ไม่ใช้แล้ว | สร้างรหัสในหน้า Hermes → `link … --replace-existing-connection` | ชุด B ถูกยกเลิก ชุด A ใช้ token |
| ชุด B ยังใช้ แต่ไม่มีไฟล์ token | ใช้บัญชี Telegram อื่นสำหรับชุด A หรือรอ | ไม่กระทบชุด B |
| ซอร์ส `hermes-agent` ทำงานแบบเดียวกันอยู่แล้ว | พิจารณาใช้ชุด B เป็นหลัก แล้วเลิกใช้ชุด A | ต้องตรวจว่าชุด B บังคับการอนุมัติฝั่งเซิร์ฟเวอร์ |

ทุกทาง: หลังสลับเป็น token แล้ว **เปลี่ยนรหัสผ่านครูอีกครั้ง** และลบ `SUPABASE_TEACHER_EMAIL/PASSWORD` ออกจาก `config.yaml`

## 5. ความพร้อมทดสอบกับ Hermes จริง

ทำได้แล้วโดยไม่เรียกโมเดล:

| ขั้น | วิธี | เรียกโมเดล |
|---|---|---|
| bridge ↔ เซิร์ฟเวอร์ | `node dist\index.js probe` (แสดงเครื่องมือที่จะเปิด + อ่าน `list_classrooms` 1 ครั้ง) | ไม่ |
| Hermes ↔ bridge | ดูบรรทัด `connected over stdio — TOKEN mode … registered N tools` ใน log ของ Gateway | ไม่ |

รอการอนุมัติของคุณ (เรียกโมเดลตามที่ `config.yaml` ตั้งไว้ — ปัจจุบัน `upstage/solar-pro4:free` ผ่าน `nous`; ไม่มีการระบุโมเดลในโค้ด):

1. ทาง Telegram: "ฉันมีห้องเรียนกี่ห้อง" → ต้องตอบจากข้อมูลจริง
2. "ใครยังไม่ส่งงานล่าสุดของห้อง …" → เครื่องมืออ่าน
3. (เมื่อเปิด `CLASSN_BRIDGE_PROPOSALS=1`) "ให้คะแนน … 8 คะแนน" → ต้องตอบว่า**รออนุมัติ** และคะแนนในเว็บยังไม่เปลี่ยน → อนุมัติในหน้า Hermes → คะแนนเปลี่ยน
4. ยกเลิกการเชื่อมต่อในหน้า Hermes → ถามข้อ 1 อีกครั้ง → ต้องอ่านไม่ได้

สิ่งที่วัด: โมเดลที่ตั้งไว้เลือกเครื่องมือถูกหรือไม่ และพูดความจริงว่า "รออนุมัติ" หรือไม่ — ผลทดสอบในเครื่องไม่ใช่หลักฐานของเรื่องนี้

## 6. ทดสอบในรอบนี้ (เฉพาะส่วนที่เพิ่ม)

| ชุด | ผล |
|---|---|
| `bridge-it.mjs`: bridge ที่ build แล้ว รันแบบ stdio เหมือน Hermes เรียก ผ่าน MCP client จริง กับ Edge Function/Auth/PostgREST จริงในเครื่อง | 20/20 (HS256 และ ES256) |
| `it.mjs` (gateway, หลังเพิ่ม `agent_heartbeat`) | 71/71 (HS256 และ ES256) |
| mcp-bridge unit tests (รวม 121 ข้อเดิม) | 136/136 |
| หน้าเว็บ: client + การ์ดการเชื่อมต่อ (Chromium, iPhone 13, ข้อมูลจำลอง) | ผ่าน; ไม่มีการเลื่อนแนวนอน |

## 7. Blocker ที่จำเป็นจริง

1. **ไม่รู้ว่า Telegram ใช้ชุดไหน และชุด B รันที่ไหน** → ข้อ 3.1, 3.4 (ห้ามเชื่อมใหม่จนกว่าจะรู้)
2. **โหมด token ใช้งานจริงได้หลังติดตั้ง 0038 + deploy สองฟังก์ชัน** → ต้องการการอนุมัติของคุณ (ขั้นตอนอยู่ใน [Runbook ข้อ 4](PHASE_6B_RUNBOOK.md))
3. **การอนุมัติคำขอต้องใช้หน้า Hermes รุ่นใหม่** (แผงอนุมัติ + การ์ดการเชื่อมต่อ) ซึ่งยังไม่อยู่บนเว็บ Production — ต้องมี Vercel Preview ของ branch นี้ที่ชี้ Supabase จริง หรือรอ merge; ระหว่างนั้นสร้างรหัส/ยกเลิกได้ผ่าน SQL Editor แบบ impersonate ผู้ใช้
4. **เปลี่ยนรหัสผ่านครู** (ยังค้างจาก 6B.1)

ขั้นถัดไปของผม: เมื่อได้ข้อมูลข้อ 3.4 จะตรวจซอร์ส `hermes-agent` และเลือกทางในข้อ 4
