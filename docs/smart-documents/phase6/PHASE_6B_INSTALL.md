# Phase 6B — แผนติดตั้ง Production (ปิด Phase 6B)

29 พ.ย. 2569 · Runtime: Hermes v0.23.0 ใน Docker บน Hostinger VPS (x86_64, 2 vCPU, RAM ว่าง 6.1 GiB, ดิสก์ว่าง 88 GB) · MCP `classn` 11 เครื่องมือ → `hermes-agent` · Gemini Flash · Cron 0

**ยังไม่ได้รับอนุมัติให้รันขั้นใด** — เอกสารนี้ให้ตรวจก่อน ทุกขั้นมีเงื่อนไขหยุดและวิธีย้อนกลับ

## 0. ผลการตรวจขั้นสุดท้าย

| รายการ | ผล |
|---|---|
| bridge บน VPS เรียกอะไร | **ยืนยันแล้ว**: `/functions/v1/hermes-agent` ส่ง `Authorization: Bearer <token>` + `X-Telegram-User-Id`; `teacher-agent-tools` อยู่ในโหมด Legacy; heartbeat `bridge-0.2.0` = `SERVER_VERSION` 0.2.0 ของ bridge — ความต่างทั้งสามข้อของรอบก่อนจึงปิดแล้ว |
| ความเข้ากันได้ของ `classn-proposals` | **เข้ากันได้** — ใช้ token เดิมกับฟังก์ชัน `agent_authenticate` ตัวเดียวกัน ส่งผ่าน header ของตัวเอง (`x-agent-token`, `x-agent-telegram-id`) ไปที่ `teacher-agent-tools` ใหม่ ไม่ยุ่งกับ `hermes-agent` · ทดสอบ 23/23 รวมกรณีใช้ token เดิมโดยไม่มีอะไรถูกยกเลิก |
| 0038 กับ `hermes-agent` | **อยู่ร่วมกันได้** — คำขอของระบบเดิมเป็น `legacy` และไม่ถูกแตะ; ฟังก์ชัน `agent_*` เดิมไม่ถูกแก้ (SQL test 131 ข้อ) |
| ทรัพยากร | พอ — สิ่งที่เพิ่มบน VPS คือ process ของ bridge ตัวที่สอง (Node ~50–80 MB ตามขนาด bridge เดิม) ไม่มีบริการใหม่ ไม่เพิ่ม VPS |
| **ซอร์ส `hermes-agent` ที่ deploy อยู่** | **ยังไม่ได้ตรวจ — ยังไม่ได้รับซอร์ส** จึงยังตอบไม่ได้ว่าบังคับ data scope อย่างไร และใช้ service role อ่านข้อมูลข้าม RLS หรือไม่ สิ่งที่รู้: bridge ส่ง token + Telegram id ซึ่งตรงกับ `agent_authenticate` (เรียกได้เฉพาะ service role) — ดังนั้น `hermes-agent` ใช้ service role อย่างน้อยตอนตรวจ token |
| **Local API ของ Hermes** | **ยังไม่ได้ตรวจ** — "platform api_server เชื่อมต่อภายใน" และ Dashboard พอร์ต 4860 ไม่ได้บอกพอร์ต/การยืนยันตัวตนของ API server; ไม่ถือว่า Dashboard คือ API server · ใช้เฉพาะ worker ของ 6C จึงไม่ขวางขั้น 1–9 |
| Docker network / resource limits ของ container | **ยังไม่ได้ตรวจ** — คำสั่งอยู่ในข้อ A |
| Vercel Preview ของ branch นี้ | **ตรวจจากที่นี่ไม่ได้** (การเชื่อมต่อ Vercel ไม่มีสิทธิ์ใน team ของโปรเจกต์) — ขั้น 6 ต้องใช้ |

**ซอร์ส `hermes-agent` ขวางอะไร:** ขั้นติดตั้ง 1–9 **ไม่แตะ** `hermes-agent` และไม่ขึ้นกับการทำงานภายในของมัน แต่ถ้าพบว่า `hermes-agent` อ่านข้อมูลด้วย service role โดยไม่จำกัดขอบเขตที่ครูคนนั้น นั่นเป็นความเสี่ยงของระบบเดิมที่ควรแก้ก่อนเปิดใช้ต่อ — แนะนำส่งซอร์สให้ตรวจก่อนขั้น 1 (ใช้เวลาตรวจไม่นาน)

## A. ตรวจก่อนติดตั้ง (อ่านอย่างเดียว)

บน VPS (`<hermes>` = ชื่อ container):

```bash
# network mode, พอร์ตที่เปิดสู่ host, และเพดาน CPU/RAM ของ container
docker inspect <hermes> --format 'network={{.HostConfig.NetworkMode}} ports={{json .HostConfig.PortBindings}} memory={{.HostConfig.Memory}} nanocpus={{.HostConfig.NanoCpus}} restart={{.HostConfig.RestartPolicy.Name}}'
```

```bash
# พอร์ตที่ฟังอยู่ในcontainer (หา API server จริง) — ถ้าไม่มี ss ให้ใช้บรรทัดที่สอง
docker exec <hermes> sh -c 'ss -ltnp 2>/dev/null || cat /proc/net/tcp'
```

```bash
# ค่าตั้ง api_server (ค่าลับถูกซ่อน)
docker exec <hermes> sh -c "grep -n -A6 'api_server' /opt/data/config.yaml" | sed -E 's/((key|token|secret)[a-z_]*:).*/\1 <redacted>/I'
```

```bash
# ชื่อ (ไม่ใช่ค่า) ของตัวแปร environment ที่เกี่ยวกับ API server
docker exec <hermes> sh -c 'env | cut -d= -f1 | grep -iE "api|server|hermes" | sort'
```

ใน Supabase Dashboard → Edge Functions → `hermes-agent`: ดาวน์โหลดซอร์ส (และของ `teacher-agent-tools`) เก็บไว้ จดสถานะ **Verify JWT** ของทั้งสอง แล้วส่งซอร์ส `hermes-agent` ให้ตรวจ หลังตรวจว่าไม่มี key ในไฟล์:

```bash
grep -rnE 'sb_secret_|eyJhbGci|[0-9a-f]{64}' hermes-agent/ | head -3
```

ต้องไม่มีผลลัพธ์ — ถ้ามี ให้ลบค่านั้นก่อนส่ง

ใน Vercel: เปิด Deployments ของโปรเจกต์ดูว่า branch `feature/universal-smart-documents` มี Preview หรือไม่ และ Preview ใช้ `VITE_SUPABASE_URL` ของโปรเจกต์จริงหรือไม่ (Settings → Environment Variables → ดูว่าตัวแปรนี้ตั้งให้ Preview ด้วย)

## B. ติดตั้ง — ทีละขั้น หยุดทันทีเมื่อเงื่อนไขหยุดเกิด

| # | ทำ | ผ่านเมื่อ | หยุดเมื่อ | ย้อนกลับ |
|---|---|---|---|---|
| 1 Backup | (ก) Dashboard: ดาวน์โหลดซอร์ส `teacher-agent-tools` และ `hermes-agent` · (ข) VPS: `docker exec <hermes> tar --exclude=node_modules --exclude='.env*' -czf - -C /opt/data classn-bridge > ~/classn-bridge-backup.tgz` และ `docker exec <hermes> cat /opt/data/config.yaml > ~/hermes-config-backup.yaml && chmod 600 ~/hermes-config-backup.yaml` | มีไฟล์สำรองครบ 4 ชิ้น | ดาวน์โหลดซอร์สฟังก์ชันไม่ได้ | — |
| 2 Precheck | SQL Editor: `supabase/checks/0038_precheck.sql` | ทุกแถว `required` = `true` · จดบรรทัด `B1` | แถว `required` ใดเป็น `false` → ส่งผลมาให้ตรวจ | ไม่มีอะไรเปลี่ยน |
| 3 Migration | SQL Editor: `supabase/migrations/0038_hermes_gateway.sql` | รันจบ ไม่มี error | error ใด ๆ → ไฟล์อยู่ใน transaction เดียว ไม่มีอะไรถูกเปลี่ยน | — |
| 4 Postcheck | SQL Editor: `supabase/checks/0038_postcheck.sql` | ทุกแถว `required` = `true` · `P9` = `B1` · `P5`, `P6` ยืนยันว่าสวิตช์และเครื่องมือเขียนปิด | ไม่ตรงข้อใด | `supabase/checks/0038_rollback.sql` |
| 5 Edge Functions | `supabase functions deploy hermes-gateway --no-verify-jwt` แล้ว `supabase functions deploy teacher-agent-tools --no-verify-jwt` · ทันทีหลัง deploy: ให้คะแนนในเว็บ Production 1 ช่อง และใช้ตารางตรวจงาน 1 ช่อง | ทั้งสองบันทึกได้ตามปกติ · Telegram ถาม "ฉันมีห้องเรียนกี่ห้อง" ตอบได้ (ใช้ `hermes-agent` ซึ่งไม่ถูกแตะ) | หน้าให้คะแนนบันทึกไม่ได้ | deploy โฟลเดอร์ `teacher-agent-tools` ที่สำรองไว้กลับ; `supabase functions delete hermes-gateway` |
| 6 Approval UI | เปิดหน้า Hermes บน Vercel Preview ของ branch นี้ (ข้อ A) ด้วยบัญชีครู → ปุ่ม **"ตรวจการจำกัดสิทธิ์ของผู้ช่วย"** | ขึ้น "ผ่าน" · การ์ด "การเชื่อมต่อ Hermes" แสดง connection เดิม 1 รายการ | ขึ้น "ไม่ผ่าน" หรือไม่มี Preview → หยุด ไม่เปิดสวิตช์ | ไม่มีอะไรเปลี่ยน |
| 7 `classn-proposals` + token | (ก) บนเครื่องที่มี repo: `cd mcp-bridge && npm run package` → ส่ง `classn-bridge-0.1.0.tgz` ไป VPS · (ข) `docker cp classn-bridge-0.1.0.tgz <hermes>:/opt/data/` แล้ว `docker exec <hermes> sh -c 'mkdir -p /opt/data/classn-proposals && tar -xzf /opt/data/classn-bridge-0.1.0.tgz -C /opt/data/classn-proposals'` · (ค) **ตรวจ token ก่อนแก้ config:** `docker exec -e CLASSN_BRIDGE_TOOLS=proposals -e SUPABASE_URL=… -e SUPABASE_ANON_KEY=… -e CLASSN_AGENT_TOKEN=… -e CLASSN_AGENT_TELEGRAM_ID=… <hermes> node /opt/data/classn-proposals/classn-bridge/dist/index.js probe` · (ง) เพิ่มหัวข้อ `classn-proposals` (ด้านล่าง) **ต่อท้าย** `mcp_servers` โดยไม่แก้ `classn` → `docker restart <hermes>` | (ค) พิมพ์ `server accepts this token: yes` และ `read check: list_classrooms answered` · หลัง restart log มี `TOKEN mode … registered 6 tools` และ Hermes เห็นเครื่องมือ 17 ตัว (11 + 6) | (ค) ตอบ `no` → **หยุด** อย่าแก้ config (token เดิมไม่ถูกแตะ) · หลัง restart `classn` หายหรือ Telegram ไม่ตอบ | ลบหัวข้อ `classn-proposals` แล้ว `docker restart <hermes>`; ถ้าจำเป็นคืน `~/hermes-config-backup.yaml` |
| 8 Approval ด้วยข้อมูลทดสอบ | เตรียมในเว็บ: ห้อง "ทดสอบ Hermes" + นักเรียนสมมติ 1 คน (**ไม่ผูกบัญชีนักเรียน** → ไม่มีการแจ้งเตือน) + งาน 1 ชิ้น · เปิด: `update public.hermes_settings set enabled = true; update public.hermes_tools set enabled = true where name = 'mark_submission_status';` · Telegram: "ทำเครื่องหมายว่านักเรียนสมมติส่งงานทดสอบแล้ว" | Hermes ตอบว่า**รออนุมัติ** · เว็บยังไม่เปลี่ยน · แผงอนุมัติแสดงก่อน→หลัง · กดอนุมัติ → สถานะเปลี่ยน · ทำซ้ำแล้วกด**ปฏิเสธ** → ไม่เปลี่ยน · ปิดสวิตช์หลัก → คำสั่งเดิมถูกปฏิเสธ | Hermes บอกว่า "บันทึกแล้ว" ทั้งที่ยังไม่อนุมัติ หรือข้อมูลเปลี่ยนก่อนอนุมัติ → ปิดสวิตช์ทันที แล้วส่ง log | `update public.hermes_settings set enabled = false;` |
| 9 Regression ของ Telegram | ถาม 4 อย่างที่ใช้ประจำผ่าน `classn` เดิม: ห้องเรียน · งานค้างส่ง · โน้ต (`search_notes`) · ปฏิทิน/งาน (`list_calendar_events` / `list_my_tasks`) | ตอบได้เหมือนก่อนติดตั้ง | เครื่องมือเดิมใดหายหรือผิด | ลบ `classn-proposals` + restart (ขั้น 7) |

ค่าตั้งของขั้น 7 (ง) — ต่อท้าย `mcp_servers:` ห้ามแก้ `classn`:

```yaml
  classn-proposals:
    command: /usr/local/bin/node
    args:
      - /opt/data/classn-proposals/classn-bridge/dist/index.js
    env:
      SUPABASE_URL: <ค่าเดียวกับของ classn>
      SUPABASE_ANON_KEY: <ค่าเดียวกับของ classn>
      CLASSN_AGENT_TOKEN: <ค่าเดียวกับ CLASSN_AGENT_TOKEN ของ classn>
      CLASSN_AGENT_TELEGRAM_ID: <Telegram user id เดียวกับที่ classn ส่งใน X-Telegram-User-Id>
      CLASSN_BRIDGE_TOOLS: proposals
```

หลังผ่านขั้น 9: เปิดเครื่องมือเขียนตัวอื่น**ทีละตัว** ด้วยคำสั่งแบบขั้น 8 และทดสอบแต่ละตัวด้วยข้อมูลทดสอบก่อนใช้กับห้องจริง

สิ่งที่แผนนี้**ไม่ทำ**: ไม่แก้ `classn`, `hermes-agent`, token เดิม, โมเดล, Hermes เวอร์ชัน · ไม่ใช้ `link` / `--replace-existing-connection` · ไม่สร้าง cron · ไม่ติดตั้ง worker · ไม่เปิดพอร์ตใหม่

## C. เตรียม Phase 6C

ผู้ช่วยลอยในเว็บต้องส่งงานจากเว็บไปถึง Hermes บน VPS — ทางที่ออกแบบไว้คือ worker ข้าง container Hermes (คุยกับ API server ผ่าน loopback ของ container, ออก HTTPS ไปหา `hermes-gateway`) เงื่อนไขก่อนเริ่ม:

1. ขั้น B ผ่านครบ (ยืนยันการเชื่อมต่อและการอนุมัติบน runtime จริง)
2. ผลตรวจ API server จริงจากข้อ A (พอร์ต, path, วิธียืนยันตัวตน) — ถ้า API server ยังไม่เปิด การเปิดต้องแก้ค่าตั้ง Hermes ซึ่งต้องอนุมัติแยก
3. ตัดสินว่า worker รันใต้สิทธิ์และ secret ของตัวเอง (container แยก `--network container:<hermes>` ตามที่เตรียมใน `hermes-worker/Dockerfile`) — ไม่มีบริการใหม่สู่อินเทอร์เน็ต

## D. สิ่งที่ต้องการจากคุณตอนนี้

1. ซอร์ส `hermes-agent` (ข้อ A) — ตรวจ data scope และการใช้ service role
2. ผล 4 คำสั่งของข้อ A บน VPS
3. สถานะ Verify JWT ของสองฟังก์ชัน และคำตอบเรื่อง Vercel Preview
4. อนุมัติแผน B (ทั้งชุดหรือทีละขั้น) — ขั้น 8 จะเรียก Gemini Flash ที่ตั้งไว้
