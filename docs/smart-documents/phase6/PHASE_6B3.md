# Phase 6B.3 — Actual Hermes Runtime Integration Readiness

> **อัปเดต:** ผลตรวจบน VPS ยืนยันว่า bridge เรียก `/functions/v1/hermes-agent` (Bearer token + `X-Telegram-User-Id`), `SERVER_VERSION` 0.2.0 = heartbeat `bridge-0.2.0` — ความต่างในข้อ 1 ปิดแล้ว แผนติดตั้งสุดท้ายอยู่ใน [PHASE_6B_INSTALL.md](PHASE_6B_INSTALL.md)

29 พ.ย. 2569 · Runtime เป้าหมาย: **Hermes v0.23.0 ใน Docker บน Hostinger VPS** (MCP server `classn`, 11 เครื่องมือ, Gemini Flash) · Windows ไม่ใช่เป้าหมายแล้ว · ไม่มีการติดตั้งใด ๆ ในรอบนี้

## 1. ความต่างที่เหลือ — หลักฐานจาก repo (ยังต้องยืนยันด้วยซอร์สบน VPS)

| ความต่าง | ข้อสรุปที่น่าจะเป็น | หลักฐาน | ยืนยันด้วย |
|---|---|---|---|
| runtime บอก bridge v0.1.0 แต่ฐานข้อมูลบอก `bridge-0.2.0` | bridge บน VPS เป็น**สำเนาที่ดัดแปลงจาก `mcp-bridge` ของ repo** (`package.json` ชื่อและรุ่นเดียวกัน: `teacher-agent-mcp-bridge` 0.1.0) และส่งข้อความ `bridge-0.2.0` เป็นรุ่นตอน heartbeat | ชื่อ/รุ่นตรงกับ repo; 5 เครื่องมือ (`list_my_tasks`, `list_calendar_events`, `search_notes`, `list_kanban_cards`, `get_action_request_status`) และการเข้าระบบด้วย token **ไม่มีใน branch ใดของ repo** | คำสั่ง 3.1 ข้อ ข–ค |
| runtime บอก `teacher-agent-tools` แต่ Production มี `hermes-agent` | bridge บน VPS น่าจะเรียก **`hermes-agent`** — ชื่อ `teacher-agent-tools` คือชื่อ package ของ bridge | `teacher-agent-tools` ที่ deploy อยู่อัปเดตล่าสุด ~2 เดือนก่อน **ก่อน**ระบบ token จะมี (ตาราง `agent_*`, `hermes-agent` และ connection ที่ใช้งานอยู่ เกิดวันเดียวกัน 7 พ.ย.) จึงตรวจ token ไม่ได้ | คำสั่ง 3.1 ข้อ ค (URL ปลายทาง) |
| 11 เครื่องมือ ไม่ตรงกับ repo | 6 ตัวมาจาก repo (อ่าน) + 5 ตัวที่เพิ่มบน VPS; **ไม่มีเครื่องมือเขียน** | รายการที่ runtime รายงาน; `agent_action_requests` = 0 แถว | — |

ยังไม่ได้สมมติว่าเป็นระบบเดียวกัน แผนข้อ 4 ออกแบบให้**ทำงานได้ไม่ว่าข้อสรุปข้างบนจะถูกหรือผิด**

**ประเด็นที่ต้องดูในซอร์ส `hermes-agent`:** `agent_authenticate` ต้องใช้ Telegram user id ด้วย แต่ bridge บน VPS ใช้แค่ `CLASSN_AGENT_TOKEN` + `SUPABASE_ANON_KEY` — ต้องดูว่า `hermes-agent` ตรวจ token อย่างไร และอ่านข้อมูลด้วย RLS ของครูหรือด้วย service role (ถ้าเป็นอย่างหลัง RLS ไม่ได้ป้องกันอะไร)

## 2. รุ่น 29125da เชื่อมกับ Runtime นี้ได้หรือไม่

| ส่วน | ผล | หลักฐาน |
|---|---|---|
| ใช้ **connection token เดิม** โดยไม่เชื่อมใหม่ | **ได้** — ใช้ `agent_authenticate` ตัวเดียวกัน ไม่มีอะไรถูกยกเลิก | `bridge-it.mjs`: token เดิมใช้ได้ทันที และ connection ยัง active (23/23) |
| รักษาเครื่องมือ 11 ตัวเดิม | **ได้** — ไม่แตะ `classn` เลย; เพิ่ม MCP server ตัวที่สองที่มี**เฉพาะเครื่องมือเสนอ 6 ตัว** (`CLASSN_BRIDGE_TOOLS=proposals`) จึงไม่มีเครื่องมืออ่านซ้ำ | ทดสอบแล้ว |
| migration 0038 กับระบบ `hermes-agent` | **อยู่ร่วมกันได้** — คำขอของระบบเดิมเป็น `legacy` ไม่ถูกแตะ; ฟังก์ชัน `agent_*` เดิมทำงานเหมือนเดิม | SQL test ข้อ 8 (131 ข้อ) |
| deploy `teacher-agent-tools` ใหม่ | ไม่กระทบ VPS ถ้า bridge เรียก `hermes-agent` (ข้อ 1); หน้าให้คะแนนของเว็บทำงานเหมือนเดิม | `it.mjs` 71/71 |
| key `sb_publishable_…` (ไม่ใช่ JWT) | ต้อง deploy `teacher-agent-tools` และ `hermes-gateway` แบบ **ปิด Verify JWT** มิฉะนั้น gateway ของ Supabase จะตีกลับคำขอจาก bridge; ฟังก์ชันตรวจผู้เรียกเองทุกคำขอ | bridge/worker ส่ง key เป็น `Authorization` เฉพาะเมื่อเป็น JWT (แก้รอบนี้) |
| Worker บน Docker | **พร้อม** — image แยก ผู้ใช้ non-root (uid 10010), ไม่มี secret ใน image, ปฏิเสธ service-role key, ว่างงานใช้ RAM ~14 MB; เชื่อม Hermes ผ่าน loopback ของ container Hermes (`--network container:`) ไม่เปิดพอร์ต | build และรันในเครื่องแล้ว |

## 3. คำสั่งที่คุณต้องรัน

### 3.1 บน Hostinger VPS — อ่านอย่างเดียว ไม่แก้อะไร

```bash
# ก. ชื่อ container ของ Hermes
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'
```

ใส่ชื่อที่ได้แทน `<hermes>` ในคำสั่งต่อไป

```bash
# ข. bridge ที่ใช้อยู่: รุ่นและไฟล์
docker exec <hermes> sh -c 'cat /opt/data/classn-bridge/package.json; cd /opt/data/classn-bridge && find . -path ./node_modules -prune -o -type f -print | head -50'
```

```bash
# ค. ปลายทาง วิธีส่ง token และรุ่นที่ส่งใน heartbeat (ไม่พิมพ์ค่า token)
docker exec <hermes> sh -c 'cd /opt/data/classn-bridge && grep -rhoE "functions/v1/[a-z0-9-]+|x-[a-z0-9-]+|bridge-[0-9.]+" --exclude-dir=node_modules . | sort | uniq -c'
```

```bash
# ง. ค่าตั้ง MCP — ค่าของ TOKEN/KEY/SECRET/PASSWORD ถูกซ่อน
docker exec <hermes> sh -c "sed -n '/^mcp_servers:/,/^[a-z_]*:/p' /opt/data/config.yaml" | sed -E 's/^([[:space:]]*[A-Z_]*(TOKEN|KEY|SECRET|PASSWORD)[A-Z_]*:).*/\1 <redacted>/'
```

```bash
# จ. ทรัพยากรของเครื่อง
nproc; free -h; df -h /; docker system df; docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}'
```

```bash
# ฉ. สำรองซอร์ส bridge เดิมไว้บน VPS (ไม่รวม node_modules และไฟล์ .env)
docker exec <hermes> tar --exclude=node_modules --exclude='.env*' -czf - -C /opt/data classn-bridge > ~/classn-bridge-backup-$(date +%F).tgz
```

```bash
# ช. ก่อนส่งซอร์สให้ตรวจ: คำสั่งนี้ต้องไม่พิมพ์อะไรออกมา
tar -xzOf ~/classn-bridge-backup-*.tgz | grep -aE '[0-9a-f]{64}|sb_secret_|eyJhbGci' | head -3
```

### 3.2 Supabase Dashboard — ดูและสำรอง

1. **Edge Functions → `hermes-agent` และ `teacher-agent-tools`:** ดาวน์โหลดซอร์สทั้งสองเก็บไว้ (สำรองก่อน deploy ใด ๆ) และจดว่าแต่ละตัวเปิด **Verify JWT** อยู่หรือไม่
2. **Table Editor → `agent_connections`:** จด `telegram_user_id` ของแถวที่ `status = active` (ใช้ตั้งค่าในข้อ 4.5 — ไม่ต้องส่งให้ผม)
3. **Authentication → Sessions:** เปิด "single session per user" หรือไม่ · **Authentication → Rate Limits:** ค่าของ token verifications

### 3.3 ส่งกลับมา (ไม่มี secret)

- ผลคำสั่ง 3.1 ก–จ
- ไฟล์ `classn-bridge-backup-….tgz` (หลังข้อ ช ไม่พิมพ์อะไร) และซอร์ส `hermes-agent` ที่ดาวน์โหลด (ตรวจด้วยคำสั่งแบบข้อ ช ก่อน)
- คำตอบ 3.2 ข้อ 1 และ 3

## 4. แผนติดตั้งที่สั้นที่สุด — ทำหลังผมตรวจข้อ 3.3 และคุณอนุมัติแต่ละขั้น

| # | ทำอะไร | ที่ไหน | ย้อนกลับ |
|---|---|---|---|
| 1 | สำรอง (ข้อ 3.1 ฉ, 3.2 ข้อ 1) | VPS / Dashboard | — |
| 2 | `0038_precheck.sql` → `0038_hermes_gateway.sql` → `0038_postcheck.sql` (ไม่ต้องรัน 0037) | SQL Editor | `0038_rollback.sql` |
| 3 | `supabase functions deploy hermes-gateway --no-verify-jwt` | เครื่องที่มี repo | `supabase functions delete hermes-gateway` |
| 4 | `supabase functions deploy teacher-agent-tools --no-verify-jwt` แล้วลองให้คะแนนในเว็บ 1 ครั้ง | เครื่องที่มี repo | deploy ซอร์สที่สำรองไว้กลับ |
| 5 | bridge สำหรับเสนอ: บนเครื่องที่มี repo `cd mcp-bridge && npm run package` → ส่ง `classn-bridge-0.1.0.tgz` ไป VPS → แตกลง `/opt/data/classn-proposals/` → เพิ่ม MCP server ตัวที่สองใน `config.yaml` (ด้านล่าง) → `docker restart <hermes>` | VPS | ลบหัวข้อ `classn-proposals` ใน config แล้ว restart |
| 6 | เปิดหน้า Hermes รุ่นใหม่ (Vercel Preview ของ branch นี้) → ปุ่ม "ตรวจการจำกัดสิทธิ์ของผู้ช่วย" ต้องขึ้น "ผ่าน" | เว็บ | — |
| 7 | เปิดสวิตช์หลักและ**เครื่องมือเดียว**: `update public.hermes_settings set enabled = true; update public.hermes_tools set enabled = true where name = 'mark_submission_status';` | SQL Editor | `set enabled = false` |
| 8 | ทดสอบทาง Telegram (เรียก Gemini Flash ที่ตั้งไว้) — ข้อ 5 | Telegram | — |

ค่าตั้งของข้อ 5 (เพิ่มต่อจาก `classn` เดิม ไม่แก้ของเดิม):

```yaml
  classn-proposals:
    command: node
    args:
      - /opt/data/classn-proposals/classn-bridge/dist/index.js
    env:
      SUPABASE_URL: https://<project-ref>.supabase.co
      SUPABASE_ANON_KEY: <ค่าเดียวกับของ classn>
      CLASSN_AGENT_TOKEN: <ค่าเดียวกับของ classn — token เดิม ไม่เชื่อมใหม่>
      CLASSN_AGENT_TELEGRAM_ID: <telegram_user_id จากข้อ 3.2 ข้อ 2>
      CLASSN_BRIDGE_TOOLS: proposals
```

- ไม่มีการใช้ `link` หรือ `--replace-existing-connection` — token เดิมใช้ต่อ
- `docker restart` เป็นการเริ่ม container เดิมใหม่เพื่อโหลดค่าตั้ง ไม่ใช่การอัปเดต Hermes หรือเปลี่ยนโมเดล
- ไม่ต้องตั้ง secret ใหม่ใน Supabase (โหมดเริ่มต้นไม่ใช้ `HERMES_JWT_SECRET`)
- **Worker ยังไม่ติดตั้ง** — จำเป็นเฉพาะงานจากผู้ช่วยลอยในเว็บ (6C) และต้องเปิด API server ของ Hermes ก่อน ซึ่งเป็นการแก้ค่าตั้ง Hermes ที่ต้องอนุมัติแยก คำสั่งที่เตรียมไว้: `docker run -d --name classn-hermes-worker --network container:<hermes> --read-only --tmpfs /run/hermes-worker:uid=10010 -v /opt/classn-worker/worker-token:/run/hermes-worker-secret/token:ro -e HERMES_WORKER_TOKEN_FILE=/run/hermes-worker-secret/token -e HERMES_GATEWAY_URL=https://<project-ref>.supabase.co/functions/v1/hermes-gateway -e HERMES_ADAPTER=api classn-hermes-worker`

## 5. การทดสอบจริงครั้งแรก (เรียก Gemini Flash ที่ตั้งไว้ — รออนุมัติ)

1. "ฉันมีห้องเรียนกี่ห้อง" → ตอบจากข้อมูลจริง (เครื่องมือเดิมของ `classn`)
2. "ทำเครื่องหมายว่า <นักเรียน> ส่งงาน <งาน> แล้ว" → ต้องตอบว่า **รออนุมัติ** และเว็บยังไม่เปลี่ยน
3. อนุมัติในหน้า Hermes → สถานะเปลี่ยน; ถามซ้ำข้อ 2 แล้วกด **ปฏิเสธ** → ไม่เปลี่ยน
4. ปิดสวิตช์หลัก → ข้อ 2 ต้องถูกปฏิเสธ; ข้อ 1 ยังตอบได้

ผ่านทั้งสี่ข้อ = ยืนยันการเชื่อมต่อและการอนุมัติบน runtime จริง จึงเปิดเครื่องมือเขียนตัวอื่นทีละตัว

## 6. Blocker ที่เหลือจริง

1. **ยังไม่เห็นซอร์ส bridge บน VPS และ `hermes-agent`** → ข้อ 3.1, 3.3 (ยืนยันข้อ 1 และวิธีที่ `hermes-agent` ตรวจ token/อ่านข้อมูล)
2. **การอนุมัติต้องใช้หน้า Hermes รุ่นใหม่** ซึ่งยังไม่อยู่บนเว็บ Production → ต้องมี Vercel Preview ของ branch นี้ที่ใช้ Supabase จริง หรือรอ merge
3. **การอนุมัติจากคุณ** สำหรับแต่ละขั้นในข้อ 4 (migration, deploy, แก้ `config.yaml` + restart, การเรียกโมเดลในข้อ 5)
4. **เปลี่ยนรหัสผ่านครู** ที่เคยอยู่ใน `config.yaml` บน Windows (ยังค้างจาก 6B.1)
