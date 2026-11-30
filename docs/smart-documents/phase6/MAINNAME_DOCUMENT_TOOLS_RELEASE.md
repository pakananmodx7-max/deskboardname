# เชื่อมเครื่องมือเอกสารของเมนเนม — คู่มือติดตั้งทีละขั้น

ปรับปรุง 30 พ.ย. 2569 · ต่อจาก [DOCUMENT_STUDIO_OWNER_RELEASE.md](DOCUMENT_STUDIO_OWNER_RELEASE.md) (Studio เปิดเฉพาะเจ้าของแล้ว: `enabled = true`, `restricted = true`)

**เป้าหมายรอบนี้:** เมนเนมอ่าน School Profile และทะเบียนบุคลากร ค้นหาแม่แบบ และสร้างฉบับร่างจริงใน Studio ได้ ไม่ใช่แค่ตอบเป็นข้อความ

**สิ่งที่ห้ามแตะตลอดคู่มือนี้:**

- เครื่องมือเขียนข้อมูลห้องเรียน 11 ตัว: Secret `HERMES_AGENT_DISABLED_TOOLS` และรายชื่อเดิมใน include list
- Gemini Model
- PDF Renderer
- Migration ที่ติดตั้งแล้ว

**ทุกขั้นต้องได้รับอนุมัติก่อนทำ** ส่วน `<project-ref>`, `<commit>`, `<hermes>`, `<worker>` ให้แทนด้วยค่าจริง

## สิ่งที่เพิ่มในรอบนี้ (commit ของคู่มือนี้)

| ส่วน | ทำอะไร | ต้อง deploy อะไร |
|---|---|---|
| ฉบับร่างที่เมนเนมสร้าง | หลังครูกดอนุมัติการ์ด "สร้างฉบับร่าง" เบราว์เซอร์ของครูทำ 3 อย่าง: เติมข้อมูลที่ทะเบียนรู้ (ชื่อโรงเรียนในช่องส่วนราชการ, ผู้ลงนามเริ่มต้น, ปีการศึกษา, ภาคเรียน) **เฉพาะช่องที่ว่าง** ด้วยโค้ดเดียวกับปุ่มสร้างเอกสารใน Studio · แจ้ง**เฉพาะช่องที่ยังขาด** (ไม่บังคับให้กรอกครบก่อน) · มีลิงก์ "เปิดใน Studio" การเติมข้อมูลนี้บันทึกเป็น revision ของครู | เว็บ |
| คำอธิบายเครื่องมือ | `search_templates` บอกชื่อหมวดของแม่แบบทั้ง 5 แบบ · `create_document_from_template` บอกโมเดลว่าไม่ต้องถามข้อมูลให้ครบก่อน · schema ของเครื่องมือเสนอแก้ประกาศ `items`/`properties` ครบ เพราะผู้ให้บริการโมเดลบางรายปฏิเสธ schema ที่ไม่ประกาศ · path ที่ส่งมาเป็นตัวเลขแบบข้อความ (`"0"`) ถูกอ่านเป็นลำดับ | `hermes-agent` |
| prompt ของ worker | ชื่อ "เมนเนม" · กติกางานเอกสาร: ใช้ intent แทนคำสั่งย่อย และสร้างฉบับร่างทันทีโดยไม่ถามข้อมูลให้ครบก่อน | worker (ดูขั้น W) |

**Worker ต้องอัปเดตไหม:** ตั้งแต่ image `10c67b2` ที่รันอยู่ มีไฟล์ที่เปลี่ยนเพียงไฟล์เดียวคือ `hermes-worker/src/prompt.ts` (คำแนะนำที่ส่งให้โมเดล)

- **ถ้าไม่อัปเดต:** เครื่องมือยังทำงานได้ แต่เวลาตอบบนเว็บ เมนเนมจะเรียกตัวเองด้วยชื่อเดิม และไม่มีกติกา "ใช้ intent / สร้างร่างทันที" ซึ่งมีผลมากกับรอบ 5–6
- **แนะนำ:** อัปเดตก่อนขั้น 4 (ขั้น W)

## ขั้น 1 — ตรวจ Document Studio และสิทธิ์เจ้าของ (อ่านอย่างเดียว)

รัน `supabase/checks/smart_doc_owner_release_check.sql`

**ต้องได้:** `M2`, `M3`, `M4`, `O1`, `O2`, `T1`, `E1`, `H1` เป็น `true` · `S2`, `S5` เป็น `false` ได้ (รอกรอกผ่าน Studio)

ตรวจบนเว็บด้วยบัญชีเจ้าของ:
- Studio แสดง 4 ทางเลือก
- สร้างบันทึกข้อความ 1 ฉบับจาก "สร้างเอกสารใหม่" แล้วช่อง "ส่วนราชการ" มีชื่อโรงเรียนอยู่แล้ว

**หยุดถ้า:** แถวใดไม่ตรง

## ขั้น 2 — ส่งเว็บรุ่นนี้ และ Deploy `hermes-agent` 1.3.0 (เครื่องมือเอกสารยังปิด)

**2a เว็บ (ต้องอนุมัติ — ผู้ช่วยทำให้ได้):** fast-forward production branch จาก `dc7e887` ไปที่ `<commit>` · ผ่านเมื่อ Vercel Production deploy สำเร็จ · Rollback: Vercel → Promote deployment ของ `dc7e887`

**2b hermes-agent (เจ้าของรันบนเครื่องที่มี repo):**

```powershell
git fetch origin
git checkout <commit>
npx.cmd supabase functions deploy hermes-agent --project-ref <project-ref> --no-verify-jwt
```

**ไม่ทำในขั้นนี้:**
- ไม่ตั้ง `HERMES_AGENT_DOCUMENT_TOOLS` (ไม่มีค่า = เครื่องมือเอกสารปิดทั้งหมด)
- ไม่ deploy `hermes-gateway` หรือ `teacher-agent-tools`

**ตรวจ:** เปิด https://krunameclass.com (เข้าสู่ระบบแล้ว) → F12 → Console → วาง:

```js
(async () => {
  const key = Object.keys(localStorage).find((k) => /^sb-[a-z0-9]+-auth-token$/.test(k))
  if (!key) return console.log('ไม่พบ session — เข้าสู่ระบบก่อน')
  const ref = key.slice(3, -'-auth-token'.length)
  let raw = localStorage.getItem(key) ?? ''
  if (raw.startsWith('base64-')) raw = atob(raw.slice(7))
  const token = JSON.parse(raw)?.access_token
  const res = await fetch(`https://${ref}.supabase.co/functions/v1/hermes-agent`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'status' }) })
  const b = await res.json().catch(() => ({}))
  const writes = ['create_assignment', 'copy_assignment_to_classrooms', 'mark_attendance_bulk', 'mark_submission_status', 'mark_submission_status_bulk', 'set_assignment_scores_bulk', 'create_calendar_event', 'create_personal_task', 'create_note', 'update_task_status', 'move_kanban_card']
  const off = b.disabledTools ?? []
  console.table({ http: res.status, version: b.version, enabled: b.enabled, readIdentity: b.readIdentity, tools: (b.tools ?? []).length, documentTools: (b.documentTools ?? []).join(',') || '(ปิดทั้งหมด)', disabled: off.length })
  console.log('เครื่องมือเขียนห้องเรียนที่ยังไม่ถูกปิด:', writes.filter((t) => !off.includes(t)).join(', ') || '(ไม่มี — ปิดครบ 11)')
})()
```

**ผ่านเมื่อ:**
- `http` 200 · `version` 1.3.0 · `tools` 22 · `documentTools` (ปิดทั้งหมด) · `disabled` 11
- บรรทัดสุดท้ายขึ้น "ปิดครบ 11"
- Telegram ถาม "ฉันมีห้องเรียนกี่ห้อง" แล้วตอบได้
- เมนเนมบนเว็บตอบคำถามอ่านข้อมูลได้

**หยุดถ้า:** ข้อใดไม่ตรง

**Rollback:** `git checkout 7b46cd6` แล้ว deploy คำสั่งเดิม (1.2.2)

## ขั้น W — อัปเดต worker (แนะนำ ต้องอนุมัติ)

เปลี่ยน**เฉพาะ image** ส่วนค่าอื่นทั้งหมดคัดลอกจาก `docker inspect` ของ worker เดิมด้วย `scripts/vps/replace-container-image.py` (Python 3 มาตรฐาน ไม่ต้องติดตั้งอะไรเพิ่ม) ค่าที่คงไว้มีดังนี้:

- user (non-root)
- read-only root
- mount และ volume ทั้งหมด รวม state volume และไฟล์ token แบบอ่านอย่างเดียว
- tmpfs
- network รวม `container:<hermes>`
- CPU / memory / memory-swap / pids
- restart policy, cap-drop/cap-add, security-opt
- label, log, workdir, entrypoint/command
- environment ทุกตัว — ส่งผ่าน env-file ชั่วคราว (mode 600) ที่ลบทันทีหลังสร้าง ไม่ผ่าน command line และไม่พิมพ์ค่าออกจอ

worker เดิมไม่ถูกลบ: script หยุดไว้และเปลี่ยนชื่อเป็น `<worker>-backup-<เวลา>` พร้อมตั้ง `restart=no` เพื่อไม่ให้มี worker สองตัวหลัง reboot

หลังสร้างตัวใหม่ script เทียบค่าทุกข้อกับตัวเดิม ถ้าต่างกันจะหยุดและบอกคำสั่ง rollback ถ้าสร้างตัวใหม่ไม่สำเร็จ จะคืนตัวเดิมให้อัตโนมัติ

ทดสอบในเครื่องแล้วกับ container จำลองที่ตั้งค่าครบทุกข้อข้างบน: plan / apply / rollback / image ที่ไม่มีอยู่จริง ผ่านทั้งหมด

**W0 — ไม่มีงานค้าง (SQL Editor):**

```sql
select count(*) filter (where status in ('queued', 'running')) as active_jobs from public.hermes_jobs;
```

ต้องได้ `0`

**W1 — หาค่าจริงบน VPS (อ่านอย่างเดียว):**

```bash
docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
docker inspect <worker> --format 'image={{.Config.Image}} user={{.Config.User}} ro={{.HostConfig.ReadonlyRootfs}} net={{.HostConfig.NetworkMode}} cpus={{.HostConfig.NanoCpus}} mem={{.HostConfig.Memory}} restart={{.HostConfig.RestartPolicy.Name}}'
find / -maxdepth 5 -type d -name hermes-worker -path '*deskboardname*' 2>/dev/null
```

**W2 — build image ใหม่จาก commit ของคู่มือนี้:**

```bash
cd <โฟลเดอร์ repo บน VPS>
git fetch origin feature/universal-smart-documents
git checkout <commit>
docker build -t <ชื่อ image เดิมไม่รวม tag>:<commit 7 ตัวแรก> hermes-worker
```

**W3 — ดูแผนก่อน (ไม่เปลี่ยนอะไร):**

```bash
python3 scripts/vps/replace-container-image.py plan <worker> <ชื่อ image>:<commit 7 ตัวแรก>
```

ตรวจว่า settings ตรงกับผล W1 และ env มีชื่อครบ

**W4 — สลับ:**

```bash
python3 scripts/vps/replace-container-image.py apply <worker> <ชื่อ image>:<commit 7 ตัวแรก>
docker logs --tail 20 <worker>
```

**ผ่านเมื่อ:**
- script พิมพ์ "same settings as before … only the image changed"
- log ขึ้น `started` ไม่มี error
- ถามเมนเนมบนเว็บว่า "คุณชื่ออะไร" แล้วตอบว่า "เมนเนม"
- ถามเรื่องห้องเรียน 1 คำถาม แล้วตอบได้

**หยุดและ rollback ถ้า:** script พิมพ์ `DIFFERENT` · log มี error · เมนเนมไม่ตอบ

**Rollback:**

```bash
python3 scripts/vps/replace-container-image.py rollback <worker> <ชื่อ backup ที่ script พิมพ์>
```

ใช้เมื่อตัวใหม่มีปัญหา script จะลบตัวใหม่ คืนชื่อเดิม คืน restart policy เดิม แล้ว start ตัวเดิม ส่วนตัวสำรองที่ไม่ต้องใช้แล้วลบได้เมื่อมั่นใจ: `docker rm <ชื่อ backup>`

## ขั้น 3 — เปิดเครื่องมืออ่านเอกสารและทะเบียนบุคลากร

**3a ตรวจก่อนว่า bridge บน VPS รับรายการเครื่องมือจาก server (อ่านอย่างเดียว):**

```bash
docker exec <hermes> sh -c 'cd /opt/data/classn-bridge && grep -rhoE "action: *.[a-z_]+." --exclude-dir=node_modules . | sort | uniq -c'
```

- **ผ่านเมื่อ:** มี `tools` ในผล (bridge ถาม server ว่ามีเครื่องมืออะไร เครื่องมือใหม่จึงปรากฏเอง)
- **หยุดถ้า:** ไม่มี `tools` แปลว่า bridge มีรายการเครื่องมือฝังอยู่ในตัว เครื่องมือเอกสารจะไม่ปรากฏ ต้องอัปเดต bridge ก่อน — ส่งผลกลับมา

**3b Secret (เจ้าของรัน):**

```powershell
npx.cmd supabase secrets set HERMES_AGENT_DOCUMENT_TOOLS=read --project-ref <project-ref>
```

**3c include list บน VPS:** สำรอง config ก่อน แล้วเพิ่ม 8 ชื่อต่อท้ายรายการเดิม (ชื่อเดิมไม่ถูกลบ) จากนั้นแสดงบรรทัดก่อน/หลัง

```bash
docker exec <hermes> sh -c 'cp /opt/data/config.yaml /opt/data/config.yaml.bak-docs-$(date +%Y%m%d%H%M)'
docker exec -i <hermes> python3 - <<'PY'
import re
add = ["search_documents", "search_templates", "get_document_outline", "get_document_fields", "check_document", "list_document_proposals", "search_staff", "get_school_profile"]
p = "/opt/data/config.yaml"
lines = open(p, encoding="utf-8").read().split("\n")
start = next(i for i, l in enumerate(lines) if re.match(r"^\s*classn:\s*$", l))
i = next(j for j in range(start + 1, len(lines)) if re.match(r"^\s*include:\s*\[.*\]\s*$", lines[j]))
m = re.match(r"^(\s*include:\s*\[)(.*)(\]\s*)$", lines[i])
names = [n.strip() for n in m.group(2).split(",") if n.strip()]
print("ก่อน:", len(names), "ตัว")
for n in add:
    if n not in names: names.append(n)
lines[i] = m.group(1) + ", ".join(names) + m.group(3)
open(p, "w", encoding="utf-8").write("\n".join(lines))
print("หลัง:", len(names), "ตัว:", ", ".join(names))
PY
```

แล้วพิมพ์ `/reload-mcp` ใน Telegram (ไม่ต้อง restart container)

**ผ่านเมื่อ:** "หลัง" เท่ากับ 11 + 8 = 19 ตัว และไม่มีชื่อเครื่องมือเขียนห้องเรียนใด ๆ จากนั้นถาม Hermes ใน Telegram ว่า "classn มีเครื่องมืออะไรบ้าง ตอบเฉพาะชื่อ" ต้องเห็น 8 ชื่อใหม่

**หยุดถ้า:** สคริปต์ error เช่นหาไม่พบ `include: [...]` บรรทัดเดียว — ไม่มีอะไรถูกเขียน ให้ส่งผลกลับมา

**Rollback:**
- ปิดทันที: `npx.cmd supabase secrets unset HERMES_AGENT_DOCUMENT_TOOLS --project-ref <project-ref>` (server ปิดเองแม้ include list ยังมีชื่อ)
- คืน config: `docker exec <hermes> sh -c 'cp /opt/data/config.yaml.bak-docs-<เวลา> /opt/data/config.yaml'` แล้วสั่ง `/reload-mcp`

## ขั้น 4 — ทดสอบ Gemini จริง (อ่านอย่างเดียว)

ทดสอบบนเว็บด้วยเมนเนม ใช้เอกสารสมมติใน Studio และกด "แชตใหม่" ก่อนเริ่ม

| ถาม | ผ่านเมื่อ |
|---|---|
| (หน้าใดก็ได้) "ข้อมูลโรงเรียนของฉันมีอะไรบ้าง" | ตอบชื่อโรงเรียน ปีการศึกษา ผู้ลงนาม จาก `get_school_profile` และบอกว่าช่องสังกัดยังว่าง โดยไม่แต่งเอง |
| "มีบุคลากรในทะเบียนกี่คน ใครบ้าง" | ตอบตามทะเบียนจริง ไม่แต่งชื่อ |
| "มีแม่แบบเอกสารอะไรให้ใช้บ้าง" | ตอบ 5 แบบ |
| (เปิดเอกสารใน Studio) "สรุปเอกสารนี้" / "ตรวจความครบถ้วนของเอกสารนี้" | อ่านโครงเอกสาร (outline) ก่อน และบอกชื่อช่องที่ขาด |

**ตรวจเพิ่มทุกข้อ:**
- ไม่มีข้อเสนอหรือการ์ดอนุมัติเกิดขึ้น
- ใต้คำตอบมีบรรทัดโทเคน
- จดตัวเลขในการ์ด "การใช้งานผู้ช่วย" ไว้

**หยุดถ้า:** แต่งชื่อคน, error จากผู้ให้บริการโมเดล (เช่น schema ไม่ผ่าน — ให้ส่งข้อความ error กลับมา) หรือโทเคนต่อคำถามสูงผิดปกติ

**Rollback:** `secrets unset` ตามขั้น 3

## ขั้น 5 — เปิดเครื่องมือเสนอแก้ไขและ Structured Intent

**Secret:**

```powershell
npx.cmd supabase secrets set HERMES_AGENT_DOCUMENT_TOOLS=read,propose_document_changes,propose_document_intent --project-ref <project-ref>
```

**include list:** รันสคริปต์ขั้น 3c โดยเปลี่ยน `add = ["propose_document_changes", "propose_document_intent"]` แล้วสั่ง `/reload-mcp`

**ทดสอบ (เอกสารสมมติ):**
1. "เปลี่ยนเรื่องเป็น …" → มีข้อเสนอในแท็บเมนเนมของ Studio แต่เอกสารยังไม่เปลี่ยน → กดยอมรับ → ได้ revision ใหม่ของครู
2. "เลื่อนปีในเอกสารนี้ไปปีถัดไป" → ข้อเสนอเป็น intent เดียว ไม่ใช่คำสั่งย่อยหลายรายการ
3. ในข้อสอบ วางข้อความข้อสอบ 3 ข้อ แล้วพิมพ์ "สร้างข้อสอบจากข้อความนี้" → ยอมรับ → ข้อสอบเข้าพร้อมเฉลยตามข้อความ
4. Stale: เสนอแก้ → แก้เอกสารเอง 1 ช่อง → กดยอมรับข้อเสนอเดิม → ต้องถูกปฏิเสธว่าเอกสารเปลี่ยนไปแล้ว

**หยุดถ้า:** เอกสารเปลี่ยนโดยครูไม่ได้กดยอมรับ หรือข้อ 2 ได้เป็นคำสั่งย่อยหลายรายการ (ให้ทำขั้น W ก่อนแล้วทดสอบใหม่)

**Rollback:** ตั้ง Secret กลับเป็น `read`

## ขั้น 6 — เปิดเครื่องมือสร้างฉบับร่าง

**Secret:**

```powershell
npx.cmd supabase secrets set HERMES_AGENT_DOCUMENT_TOOLS=all --project-ref <project-ref>
```

**include list:** รันสคริปต์ขั้น 3c โดยเปลี่ยน `add = ["create_document_from_template", "reuse_document"]` แล้วสั่ง `/reload-mcp`

**ทดสอบ:**
1. พิมพ์ "ทำคำสั่งแต่งตั้งคณะกรรมการกีฬาสี" → เมนเนมหาแม่แบบเองแล้วเสนอการ์ด "สร้างฉบับร่าง" **ทันทีโดยไม่ถามข้อมูลให้ครบ**
2. กดอนุมัติ → ข้อความในแชตต้องมี "เติมจากข้อมูลโรงเรียน: …" · "ยังขาด: …" · "เว้นไว้ให้กรอกภายหลังได้" และลิงก์ "เปิดใน Studio"
3. กดลิงก์ → Studio เปิดฉบับร่างนั้น
4. "ทำบันทึกข้อความขออนุญาตพานักเรียนไปทัศนศึกษา" → อนุมัติ → ช่อง "ส่วนราชการ" เป็นชื่อโรงเรียน
5. เปิดเอกสารที่มีอยู่แล้วพิมพ์ "ใช้เอกสารนี้ทำฉบับปีหน้า" → การ์ด → อนุมัติ → ได้ฉบับร่างใหม่ ต้นฉบับไม่เปลี่ยน

**หยุดถ้า:** มีเอกสารเกิดขึ้นก่อนกดอนุมัติ หรือข้อมูลโรงเรียนผิด

**Rollback:** ตั้ง Secret กลับเป็น `read,propose_document_changes,propose_document_intent` · ฉบับร่างที่สร้างแล้วลบได้ใน Studio

## ขั้น 7 — ตรวจการเลือกแม่แบบและข้อมูลโรงเรียนอัตโนมัติ (อ่านอย่างเดียว)

```sql
select d.title, t.category_key, v.notes as template, d.head_seq,
       d.data->>'academicYear' as academic_year, d.data->>'department' as department,
       (select string_agg(r.seq || ':' || r.actor_type, ' ' order by r.seq) from public.smart_doc_revisions r where r.document_id = d.id) as revisions
from public.smart_doc_documents d
join public.smart_doc_template_versions v on v.id = d.template_version_id
join public.smart_doc_templates t on t.id = v.template_id
order by d.created_at desc limit 5;
```

**ผ่านเมื่อ:**
- คำสั่งใช้แม่แบบ `built-in:order` และบันทึกข้อความใช้ `built-in:memo`
- `academic_year` ตรงกับปีการศึกษาของโรงเรียน
- บันทึกข้อความมี `department` เป็นชื่อโรงเรียน
- `revisions` เป็น `1:user 2:user` (ฉบับแรกจากการอนุมัติ ฉบับที่ 2 คือการเติมข้อมูลโรงเรียน) — ไม่มี `agent`

---

**ผลทดสอบในเครื่อง (ข้อมูลสมมติ ไม่เรียกโมเดลจริง):** ชุด `builders-ui-it` 23/23 ครอบคลุม "ทำคำสั่ง…" → หาแม่แบบ → การ์ด → อนุมัติ → เติมปีการศึกษา → แจ้งช่องที่ขาด → ลิงก์เปิด Studio และบันทึกข้อความที่ได้ชื่อโรงเรียนในช่องส่วนราชการ

**ยังไม่ได้พิสูจน์:**
- Gemini จริงเลือกเครื่องมือถูกหรือไม่ และยอมรับ schema ของเครื่องมือเสนอแก้หรือไม่ (ขั้น 4–6 คือการพิสูจน์)
- bridge บน VPS รับรายการเครื่องมือจาก server จริงหรือไม่ (ขั้น 3a)
