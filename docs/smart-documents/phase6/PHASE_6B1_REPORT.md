# Phase 6B.1 — Secure Gateway Hardening & Deployment Readiness: รายงาน

วันที่ 29 พ.ย. 2569 · branch `feature/universal-smart-documents` · [ADR-0030](../adr/0030-agent-identity-by-credential.md) (แทนที่ส่วนของ ADR-0029 ที่ใช้ Origin และ HS256) · ขั้นตอนของเจ้าของ: [PHASE_6B_RUNBOOK.md](PHASE_6B_RUNBOOK.md)

**สถานะ:** แก้ตัวตนของ agent แล้ว และทดสอบด้วย Edge Function, Supabase Auth และ PostgREST **ของจริงในเครื่อง** — ยังไม่ติดตั้งที่ใด ไม่มี migration บน Production ไม่ deploy ฟังก์ชัน ไม่แตะ bridge/worker/Hermes ไม่เรียกโมเดล

**ยังอ้างไม่ได้ว่าการอนุมัติบังคับได้จริงบนระบบของคุณ** จนกว่ารหัสผ่านครูจะออกจากเครื่อง Hermes (ข้อ 1.2) และจนกว่าจะรันบนโปรเจกต์จริง

---

## 0. เรื่องด่วน: รหัสผ่านบัญชีครู

`config.yaml` ที่ส่งมามีอีเมลและ**รหัสผ่านบัญชีครูเป็นข้อความธรรมดา** (`SUPABASE_TEACHER_PASSWORD`) ตอนนี้มันอยู่ในบทสนทนานี้ด้วย

- รหัสผ่านนั้น**ไม่ถูกใช้ ไม่ถูกบันทึกลง repo เอกสาร หรือไฟล์ใด**ในรอบนี้ (ตรวจด้วยการค้นทั้ง change set)
- ควร**เปลี่ยนรหัสผ่าน** แล้วแก้ค่าใน `config.yaml` ให้ตรง (bridge ปัจจุบันใช้รหัสนี้เข้าระบบ ถ้าไม่แก้ Telegram จะอ่านข้อมูลไม่ได้)
- key ที่ขึ้นต้น `sb_publishable_` เป็น key สาธารณะ ไม่ต้องเปลี่ยน

## 1. Priority 1 — Agent Identity Security

### 1.1 สิ่งที่เปลี่ยน

| เดิม (6B) | ใหม่ (6B.1) |
|---|---|
| แยก "หน้าเว็บ" กับ "agent" ด้วย header `Origin` | ตัดสินจาก **credential ที่ตรวจฝั่งเซิร์ฟเวอร์**: session ของครู · connection token ของ agent · job token · worker token — gateway ไม่อ่าน `Origin` หรือ header ที่ปลอมได้ใด ๆ อีก |
| งานจากคิวใช้ JWT ที่ gateway ลงนามเองด้วย HS256 | ค่าเริ่มต้น: **Auth server ออก session เอง** (ไม่ขึ้นกับวิธีลงนาม) แล้วลงทะเบียนเป็น agent session ในฐานข้อมูลก่อนใช้ |
| bridge ถือ login ของครู แล้วหวังพึ่ง Origin | agent ได้ **token ของตัวเอง** ผ่านรหัสเชื่อมใช้ครั้งเดียวที่ครูสร้างในเว็บ (กลไกเดิมของ Production) — ไม่มีรหัสผ่านครูบนเครื่อง agent |
| คำขอรออนุมัติผูกกับ "session ที่เสนอ" | ผูกกับ **connection หรืองาน** ที่เสนอ ตรวจซ้ำในฐานข้อมูล; connection ถูกเพิกถอน = คำขอเดิมอนุมัติไม่ได้ |

ข้อกำหนดของคุณ → ที่บังคับ:

| ข้อกำหนด | ที่บังคับ |
|---|---|
| scoped agent credentials | `agent_connections` (hash ของ token, ผูกกับครู 1 คน + Telegram 1 บัญชี, หมดอายุ, เพิกถอนได้) ผ่าน `agent_authenticate` |
| job-bound identity | tool token ต่อการ claim; `hermes_job_tool_context` ตอบว่าเป็นงานของใคร; ตายพร้อมงาน |
| ผูกสิทธิ์กับ requesting user | agent session เป็น session ของครูเจ้าของ credential → RLS ทำงานตามปกติ |
| agent เขียนคะแนนจริงไม่ได้ | เครื่องมือเขียน → คำขอรออนุมัติ; ฐานข้อมูลปฏิเสธการเขียน 7 ตารางจาก agent session; database API ไม่รับ token ของ agent |
| ป้องกันการปลอม Origin | ไม่มีโค้ดใดอ่าน Origin; ทดสอบจริงด้วยคำขอที่ปลอม header |
| worker ไม่ถือรหัสผ่านครู/service role | ไม่เปลี่ยน: worker ถือ token ของตัวเองเท่านั้น (เพิ่มข้อกำหนดเรื่องบัญชี Windows แยก — ข้อ 2.3) |
| ครูยังให้คะแนนผ่านเว็บได้ตามเดิม | session ของครู → เขียนตรงเหมือนเดิม; ไม่ขึ้นกับ Origin, สวิตช์ Hermes หรือค่าตั้งใด |

### 1.2 ข้อจำกัดที่ต้องรู้ก่อนเชื่อว่า "ปลอดภัย"

ไม่มีระบบใดแยกครูออกจากคนที่ถือรหัสผ่านของครูได้ และ**เครื่อง Hermes ถือรหัสผ่านครูอยู่ตอนนี้** ทั้งโมเดลยังมี terminal แบบ local ที่อ่าน `config.yaml` ได้ ดังนั้น:

- ความเสี่ยงนี้มีอยู่แล้ววันนี้ ก่อนงาน Phase 6 ทั้งหมด และไม่ได้เกิดจาก Phase 6
- 6B.1 ทำให้**มีทางออก** (credential ของ agent ที่เขียนไม่ได้) และพิสูจน์ทางนั้นแล้ว แต่ระบบของคุณจะได้ประโยชน์ก็ต่อเมื่อ bridge เปลี่ยนไปใช้ token **และ**เปลี่ยนรหัสผ่านครู (ADR-0030 ข้อ 4, ขั้น T2–T3)
- จนถึงตอนนั้น: อย่า build bridge เดิมใหม่ และอย่าเปิดเครื่องมือเขียน

## 2. Priority 2 — Runtime Compatibility

### 2.1 ทำไมพบ 5 Tools — ยืนยันได้เกือบสมบูรณ์จาก `config.yaml`

- `mcp_servers.teacher-agent-tools` รัน `…\Desktop\deskboardname\mcp-bridge\dist\index.js` = **bridge ของ repo นี้เอง** ในโหมด login ด้วยอีเมล/รหัสผ่าน → ตัดสมมติฐาน "เป็น bridge คนละตัว" สำหรับ MCP server นี้
- ไม่มีรายการ include/exclude เครื่องมือใน entry นี้ → ตัดสมมติฐาน "Hermes กรองเครื่องมือ"
- ซอร์สปัจจุบันของ bridge ลงทะเบียน 12 เครื่องมือเสมอ → เหลือคำอธิบายเดียว: **โฟลเดอร์ `dist/` เป็น build เก่า** (รุ่นแรกที่มีเครื่องมืออ่าน 5 ตัว) ที่ไม่เคย build ใหม่

ยืนยันขั้นสุดท้ายได้ด้วยคำสั่งเดียว (อ่านอย่างเดียว) ใน Runbook ข้อ 1.1 — **ไม่ต้อง build ใหม่** และไม่ควรจนกว่าจะถึงขั้น T3

### 2.2 พบระบบ agent ชุดที่สองที่ไม่อยู่ใน repo และยังทำงานอยู่

| หลักฐาน | ความหมาย |
|---|---|
| Edge Function `hermes-agent` (สร้าง 22 วันก่อน, deploy 4 ครั้ง) | **ไม่มีใน repo ทุก branch** |
| `agent_connections`: 1 connection active, `bridge_versions: ["bridge-0.2.0"]`, heartbeat ล่าสุด **วันนี้ 08:19 UTC** | มีโปรแกรม bridge รุ่น 0.2.0 ที่ใช้ token กำลังรันอยู่ที่ใดที่หนึ่ง |
| `agent_activity_log`: 33 แถว (7–25 พ.ย.) — `read` 27, `link_code` 5, `link` 1 | ใช้อ่านข้อมูลจริงเป็นครั้งคราว |
| เครื่องมือที่ถูกเรียก: `search_notes`, `list_my_tasks`, `list_calendar_events`, `list_classrooms`, `list_assignments`, `get_missing_submissions`, `get_classroom_summary`, `get_classroom_submission_summary` | ชุดเครื่องมือ**ต่างจาก** `teacher-agent-tools` (มีเครื่องมือโน้ต/งาน/ปฏิทินของ workspace) |
| `agent_action_requests`: 0 แถว | ระบบนั้นยังไม่เคยเสนอการเขียนเลย |

`config.yaml` ที่ส่งมามี MCP server เดียว และไม่ใช่ตัวนี้ → `bridge-0.2.0` รันจาก**ที่อื่น** (profile อื่นของ Hermes, เครื่องอื่น หรือโปรแกรมอื่น) ซึ่งอาจเป็น runtime ที่ตั้ง Gemini Flash ไว้ — **ยังไม่ทราบ และไม่ได้สมมติ** ต้องการซอร์สของ `hermes-agent` และที่อยู่ของ `bridge-0.2.0` (Runbook ข้อ 1.3)

ผลต่อการออกแบบ: ช่องทาง token ของ 6B.1 ใช้ตาราง ฟังก์ชัน และรูปแบบ credential **ชุดเดียวกับระบบนั้น** จึงอยู่ร่วมกันได้ (connection ของ `bridge-0.2.0` ใช้กับ gateway ใหม่ได้ทันทีในฐานะ agent) แต่จะรวมเป็นระบบเดียวอย่างไรต้องเห็นซอร์สก่อน

### 2.3 การรับงานจาก Hermes: Local API หรือ CLI

จาก `config.yaml` (`_config_version: 52`):

| ช่องทาง | สิ่งที่เห็น | สถานะ |
|---|---|---|
| Local API | มีหัวข้อ `gateway.api_server` (`max_concurrent_runs: 10`) → รุ่นนี้มี API server ใน gateway แต่ยังไม่เปิดฟัง (8642 เชื่อมต่อไม่ได้) | ไม่เปิดตามการตัดสินใจของคุณ; adapter `api` พร้อมแต่**ยังไม่เคยคุยกับ Hermes จริง** |
| CLI | มี `platform_toolsets.cli: hermes-cli` → มีโหมด command line | ยังไม่รู้คำสั่ง/ตัวเลือกที่ถูกต้อง (ต้องการผล `hermes --help`); adapter `cli` รับคำสั่งจากค่าตั้ง ไม่เดา |
| โมเดล | `upstage/solar-pro4:free` ผ่าน provider `nous` | worker/adapter ไม่ระบุโมเดล — ไม่เปลี่ยนอะไร |
| Cron | `cron.catch_up_missed: true` เป็นค่าตั้ง; งานที่ตั้งไว้ 0 งาน | ไม่แตะ |

**ข้อค้นพบด้านความปลอดภัย:** `terminal.backend: local` + `code_execution` แปลว่าโมเดลรันคำสั่งบนเครื่อง Windows ในฐานะผู้ใช้เดียวกับ Hermes ได้ ผลคือ (ก) อ่านรหัสผ่านครูใน `config.yaml` ได้ (ข้อ 1.2) และ (ข) ถ้าติดตั้ง worker ใต้ผู้ใช้เดียวกัน จะอ่าน worker token ได้ → **worker ต้องอยู่ใต้บัญชี Windows แยก** (ADR-0030 ข้อ 5) ยังไม่ต้องทำอะไรตอนนี้เพราะยังไม่ติดตั้ง worker

การเชื่อมกับ Hermes จริงยัง**ไม่ได้ทดสอบ** — mock adapter และ unit test ไม่ใช่หลักฐานของเรื่องนี้

## 3. Priority 3 — Production Compatibility

### 3.1 ผล `phase6b_followup.sql`

| รายการ | ผล |
|---|---|
| **0036** | **ยังไม่ติดตั้ง** (เตรียมไว้ตามเดิม ไม่เกี่ยวกับ Phase 6) |
| 0012, 0028 | ไม่ติดตั้ง (ทราบอยู่แล้ว) · 0018, 0027, 0029–0035 ติดตั้งแล้ว |
| 0038 | ยังไม่ติดตั้ง (ถูกต้อง) |
| `args_hash` | เป็น generated column จริง — ตรงกับที่ baseline อนุมาน |
| `agent_activity_log.id` | เป็น identity column จริง (generated always) |
| สิทธิ์ EXECUTE ของฟังก์ชัน `agent_*` 13 ตัว | **ตรงกับ baseline ทุกตัว**: 5 ตัวให้ `authenticated`, ที่เหลือ `service_role` เท่านั้น, ไม่มีตัวใดให้ `anon` |
| `pg_cron` / `pg_net` | ไม่มี → ไม่มีงานตั้งเวลาระดับฐานข้อมูล |
| การใช้งาน `agent_*` | ดูข้อ 2.2 |

Baseline 0037 จึง**ไม่มีข้ออนุมานเหลือ** (อัปเดตหัวไฟล์แล้ว) และ `agent_authenticate` / `agent_create_link_code` / `agent_redeem_link_code` / `agent_revoke_connection` ที่ 6B.1 เรียกใช้มีสิทธิ์ตรงกับที่ต้องการ

### 3.2 Edge Functions ที่ deploy อยู่ (จากภาพหน้าจอ)

| ฟังก์ชัน | ใน repo | หมายเหตุ |
|---|---|---|
| `google-*` 6 ตัว | มี | 6B/6B.1 ไม่แตะ |
| `teacher-agent-tools` (อัปเดต 2 เดือนก่อน, deploy 15 ครั้ง) | มี | **6B.1 แก้ไฟล์นี้** — ต้องสำรองซอร์สที่ deploy อยู่และเทียบกับ repo ก่อน deploy ทับ |
| `hermes-agent` (22 วันก่อน, deploy 4 ครั้ง) | **ไม่มี** | ต้องดาวน์โหลดซอร์สมาเก็บ; 6B.1 ไม่ deploy ทับและไม่ใช้ชื่อนี้ |
| `hermes-gateway` | มี (ใหม่) | ยังไม่ deploy |

ไม่ได้ deploy หรือเขียนทับอะไรในรอบนี้ ขั้นตอนสำรองอยู่ใน Runbook ข้อ 1.3

### 3.3 JWT Signing Method — ยังไม่รู้ และไม่ได้สมมติ

- key สาธารณะรูปแบบ `sb_publishable_…` บอกว่าโปรเจกต์ใช้ API key รุ่นใหม่ **แต่ไม่ได้บอก**ว่า session ลงนามด้วย HS256 หรือ key แบบอสมมาตร
- ตรวจเองได้โดยไม่ใช้ความลับ: เปิด `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json` ในเบราว์เซอร์ — ถ้ามี key ในรายการ = ลงนามแบบอสมมาตร, ถ้า `"keys": []` = shared secret (หรือดู Dashboard → Project Settings → JWT Keys)
- **gateway ไม่ต้องรู้คำตอบนี้อีกแล้ว:** โหมดเริ่มต้นให้ Auth server ออก session เอง และทดสอบผ่านทั้งสองแบบ คำตอบมีผลเฉพาะถ้าจะเลือกโหมด `hs256` ซึ่งไม่แนะนำ

## 4. Priority 4 — Real Integration Testing

### 4.1 สภาพแวดล้อมทดสอบ (`scripts/hermes-local-stack/`)

| ส่วน | ของจริงหรือจำลอง |
|---|---|
| Edge Function `teacher-agent-tools`, `hermes-gateway` | **ของจริง** — ซอร์สของ repo รันบน Deno และผ่าน `deno check` |
| Supabase Auth | **ของจริง** — image `supabase/gotrue` (sign-in, JWT, admin API) |
| PostgREST + RLS | **ของจริง** — image `postgrest/postgrest` |
| ฐานข้อมูล | PostgreSQL 16 ใช้แล้วทิ้ง + migration 0001–0038 ของ repo |
| ข้อมูล | จำลองทั้งหมด สร้างใหม่ทุกครั้ง; key สุ่มใหม่ทุกครั้ง |
| ตัวรวม URL | ตัวแทนของ API gateway (40 บรรทัด) — **ไม่ใช่** gateway ของแพลตฟอร์ม Supabase |
| Hermes Runtime, โมเดล | **ไม่มีส่วนเกี่ยวข้อง** |

ไม่ติดต่อโปรเจกต์ Supabase ของคุณ และไม่ต้องสร้าง staging project (ตามการตัดสินใจของคุณ) รันใน CI ทุกครั้งทั้งโหมด HS256 และ ES256

### 4.2 ผล — ทุกข้อเป็นคำขอ HTTP จริงจากภายนอก

| หัวข้อที่ขอ | สิ่งที่ทดสอบ (ตัวอย่าง) | ผล |
|---|---|---|
| Origin spoofing | agent ส่ง `Origin` ของเว็บจริง, `Referer`, `Sec-Fetch-Site: same-origin`, `Origin: null` | ยังเขียนไม่ได้ |
| Agent identity impersonation | token ไม่รู้จัก · token ถูกแต่ Telegram ผิด · token ผิดรูป · token + session ของ**ครูคนอื่น** · token + session ของครูตัวเอง · `teacherId` ใน body · แลกรหัสเชื่อมด้วยบัญชี Telegram อื่น | ถูกปฏิเสธ หรือยังเป็น agent ของครูเจ้าของ token เท่านั้น |
| Approval bypass | agent อนุมัติคำขอตัวเอง (มี/ไม่มี session ครูแนบ) · job token อนุมัติ · worker token แนบมากับ session ครู · key สาธารณะอย่างเดียว · ธง `confirmed/approved` ใน body | ถูกปฏิเสธทั้งหมด คะแนนไม่เปลี่ยน |
| Cross-user access | ครู ข อนุมัติ/ปฏิเสธคำขอของครู ก · agent ของ ก เสนอแก้งานของ ข · ครู ก ให้คะแนนงานของ ข · ครู ข อ่านงานในคิวของ ก | ถูกปฏิเสธ / มองไม่เห็น |
| Worker authentication | worker token ไม่รู้จัก · worker อื่นรายงานผล · worker token ใช้แทน job token · agent สร้างงาน | ถูกปฏิเสธ |
| Expired credentials | connection หมดอายุ · connection ถูกเพิกถอน (และคำขอเดิมของมัน) · job token หลังงานจบ · คำขอหมดอายุ | ถูกปฏิเสธ |
| Replay requests | รหัสเชื่อมซ้ำ · อนุมัติซ้ำ · รายงานผลงานซ้ำ · เสนอซ้ำ (ได้คำขอเดิม) | ไม่มีผลซ้ำ |
| Direct score mutation | PATCH ตารางคะแนนด้วย token ของ agent · เรียกฟังก์ชัน server-only ผ่าน database API · agent session เขียนคะแนน (self-test) · ข้อมูลเปลี่ยนก่อนอนุมัติ (`stale_revision`) | ถูกปฏิเสธ คะแนนไม่เปลี่ยน ไม่มีการแจ้งเตือนนักเรียน |
| Regression ของหน้าให้คะแนนเดิม | ครูให้คะแนนแบบกลุ่ม · ตารางตรวจงาน · มี/ไม่มี `Origin` · ขณะสวิตช์ Hermes ปิด · หลังเปิด–ปิด agent session | เขียนได้ตามเดิมทุกกรณี |

| สถานการณ์ | ผล |
|---|---|
| Auth ลงนาม HS256 · agent session จาก Auth server (ค่าเริ่มต้น) | **71 จาก 71** |
| Auth ลงนาม **ES256** · agent session จาก Auth server (ค่าเริ่มต้น) | **71 จาก 71** |
| Auth ลงนาม HS256 · gateway ลงนามเอง (`hs256`) | 71 จาก 71 |
| Auth ลงนาม ES256 · gateway ได้ secret ที่โปรเจกต์ไม่รับ | ปฏิเสธแบบปิด **16 จาก 16** — agent อ่านไม่ได้ เขียนไม่ได้ เสนอไม่ได้ ครูให้คะแนนได้ตามเดิม |

ชุดอื่นที่รันในรอบนี้ (เฉพาะส่วนที่เกี่ยวข้อง): SQL ของ 0038 **131 ข้อ** (ฐานใหม่และรูปแบบ Production) · แกนกลางของ gateway + guard ของฟังก์ชันเดิม **184 ข้อ** · worker 52 ข้อ · ครบวงจร worker ↔ SQL 9 ข้อ · bridge เดิม 121 ข้อ

**ข้อบกพร่องที่การทดสอบจริงจับได้** (unit test เดิมผ่านทั้งหมดแต่มองไม่เห็น):
1. ชนิดข้อมูลของ handler ไม่ตรงกันในสองฟังก์ชัน — `deno check` ไม่ผ่าน 4 จุด (ตอนนี้ผ่าน และถูกตรวจทุกครั้งที่ stack เริ่ม)
2. สคริปต์หยุด stack ไม่ได้ปิดโปรเซส Deno ตัวเก่า ฟังก์ชันจึงรันโค้ดชุดเดิมต่อ — แก้แล้ว

### 4.3 สิ่งที่ยังไม่ได้พิสูจน์

- **Hermes Runtime จริงยังไม่เคยเชื่อมกับ gateway** — ไม่มีการทดสอบใดในรอบนี้ที่เป็นหลักฐานของเรื่องนั้น
- function gateway ของแพลตฟอร์ม Supabase (การตรวจ JWT ระดับแพลตฟอร์ม, CORS จริง), rate limit ของ Auth, และการตั้งค่า "หนึ่ง session ต่อผู้ใช้" ของโปรเจกต์จริง
- worker บน Windows/ARM64 จริง; bridge โหมด token (ยังไม่เขียน ตามการตัดสินใจ "ยังไม่อัปเดต MCP Bridge")
- แผงอนุมัติและปุ่มตรวจสิทธิ์ในหน้าเว็บ ทดสอบกับข้อมูลจำลองเท่านั้น ยังไม่ได้ต่อกับ gateway จริง

## 5. วิธีติดตั้งที่ง่ายที่สุด (หลังผ่านการตรวจทั้งหมด — ยังไม่ขอให้ทำ)

โหมดเริ่มต้นของ 6B.1 **ไม่ต้องตั้ง secret ใดเพิ่ม** ขั้นตอนจึงเหลือห้าข้อ และย้อนกลับได้ทุกข้อ:

| # | ทำอะไร | ที่ไหน | ย้อนกลับ |
|---|---|---|---|
| 1 | สำรองซอร์สที่ deploy อยู่: `supabase functions download teacher-agent-tools` และ `hermes-agent` | เครื่องของคุณ | — |
| 2 | SQL Editor: `0038_precheck.sql` → `0038_hermes_gateway.sql` → `0038_postcheck.sql` (ทุกสวิตช์ยังปิด) | Dashboard | `0038_rollback.sql` |
| 3 | deploy สองฟังก์ชัน: `teacher-agent-tools` และ `hermes-gateway` (ตัวหลังปิดการตรวจ JWT ของแพลตฟอร์ม) | CLI | deploy ซอร์สที่สำรองไว้กลับ / ลบ `hermes-gateway` |
| 4 | เปิดหน้า Hermes ในเว็บ → กด **"ตรวจการจำกัดสิทธิ์ของผู้ช่วย"** → ต้องขึ้น "ผ่าน" (พิสูจน์บนโปรเจกต์จริงว่า agent session เปิดได้ ถูกมองเป็น agent และเขียนคะแนนไม่ได้ — ไม่เปลี่ยนข้อมูล) และลองให้คะแนนในหน้าเดิม 1 ครั้ง | เว็บ | — |
| 5 | เปิดสวิตช์เมื่อพร้อม: `update public.hermes_settings set enabled = true;` (เครื่องมือเขียนยังปิดรายตัว) | Dashboard | `set enabled = false` |

หลังข้อ 3 หน้าเว็บและ Telegram ทำงานเหมือนเดิมทุกประการ ส่วนการเปลี่ยน bridge เป็นโหมด token + เปลี่ยนรหัสผ่านครู (T2–T3) และ worker เป็นขั้นแยกที่ยังไม่อนุมัติ

## 6. สิ่งที่ต้องการจากคุณ

1. **เปลี่ยนรหัสผ่านบัญชีครู** ที่ปรากฏใน `config.yaml` (ข้อ 0)
2. **ซอร์สของ `hermes-agent`** และที่อยู่ของ `bridge-0.2.0` — โปรแกรมใด เครื่องใด profile ใด (Runbook ข้อ 1.3)
3. ยืนยัน build ของ bridge ด้วยคำสั่งเดียว (Runbook ข้อ 1.1) และส่งผล `hermes --help`
4. เปิด URL `jwks.json` แล้วบอกว่ามี key หรือไม่ และดูว่า Auth เปิด "single session per user" หรือไม่
5. ตัดสินใจ: จะให้เขียน bridge โหมด token ใน repo หรือใช้ `bridge-0.2.0` ที่มีอยู่ (ตอบได้หลังข้อ 2)

ยังไม่เริ่ม Phase 6C
