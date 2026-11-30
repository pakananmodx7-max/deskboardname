# เมนเนมไม่เห็นเครื่องมือเอกสาร และใช้โทเคนสูง — การวินิจฉัยและวิธีแก้

ปรับปรุง 30 พ.ย. 2569 · branch `feature/universal-smart-documents` · **ยังไม่มีอะไรในเอกสารนี้ถูกติดตั้งบน Production**

ผู้ช่วยเข้า VPS, Supabase และ Gemini ของ Production ไม่ได้ เอกสารนี้จึงแยกชัดว่าข้อใด**พิสูจน์แล้วจากโค้ดและการวัดในเครื่อง** และข้อใด**ต้องยืนยันด้วยคำสั่งอ่านอย่างเดียว** ที่เตรียมไว้ให้ (ไม่มีคำสั่งใดเรียก Gemini)

## 1. อาการ A — "ไม่มีเครื่องมือ search_staff / ไม่พบข้อมูลโรงเรียน"

### สิ่งที่พิสูจน์แล้ว

| ข้อ | หลักฐาน |
|---|---|
| ฝั่ง Class N ทำงานถูก: `hermes-agent` 1.3.0 เสนอเครื่องมือเอกสารเมื่อ Secret เปิด และ `get_school_profile` / `search_staff` / `search_templates` คืนข้อมูลจริงภายใต้ RLS ของบัญชีในรายชื่อ | ชุด `documents-it` 38/38 ทั้งสองโหมดลายเซ็น และการเรียกผ่าน MCP จริงในเครื่อง (หัวข้อ 4) |
| include list ของ Hermes เป็น**ตัวกรอง** ไม่ใช่ตัวสร้าง: ชื่อใน list มีผลเฉพาะเมื่อ MCP server เสนอเครื่องมือชื่อนั้นเอง | พฤติกรรมเดิมที่ยืนยันแล้วใน Phase 6B (เพิ่ม `mark_submission_status` ได้เพราะ bridge มีเครื่องมือนั้นอยู่แล้ว) |
| bridge ใน repo มี**รายการเครื่องมือฝังในตัว** (`mcp-bridge/src/tool-schemas.ts` → `server.ts` ลงทะเบียนเท่าที่ประกาศไว้) ไม่เคยถาม server ว่ามีเครื่องมืออะไร | โค้ด |
| bridge บน VPS เป็นสำเนาดัดแปลงของ bridge นี้ (`bridge-0.2.0`, 11 เครื่องมือ = 6 ตัวจาก repo + 5 ตัวที่เพิ่มบน VPS) | `PHASE_6B3.md` |

### ข้อสรุป (ต้องยืนยันด้วยคำสั่ง D1)

**bridge `classn` บน VPS ไม่ได้เสนอเครื่องมือเอกสาร 8 ตัวให้ Hermes** การเพิ่มชื่อใน include list จึงไม่มีผล โมเดลไม่มีเครื่องมือเหล่านี้จริง และตอบตามที่เห็นว่า "ไม่มีเครื่องมือ search_staff" ส่วน "ไม่พบข้อมูลโรงเรียน" เป็นผลต่อเนื่อง ไม่ใช่ปัญหา RLS

นี่คือจุดที่คู่มือเดิมให้ตรวจในขั้น 3a ก่อนแก้ include list ถ้าผล D1 แสดงว่า bridge เสนอครบ 8 ตัวอยู่แล้ว ข้อสรุปนี้ผิด และต้องดูส่วน C ของผล D1 (toolsets ของ `api_server` กับ `telegram` ต่างกันหรือไม่)

### คำสั่งยืนยัน

**D1 — ถาม MCP server ตรง ๆ โดยไม่ผ่านโมเดล (บน VPS อ่านอย่างเดียว):**

```bash
cd <โฟลเดอร์ repo บน VPS> && git fetch origin feature/universal-smart-documents && git checkout <commit>
docker exec -i <hermes> python3 - < scripts/vps/diagnose-mainname.py
```

สคริปต์เปิดสำเนาที่สองของ bridge ด้วยคำสั่งและ environment เดียวกับที่ Hermes ใช้ แล้วถาม `tools/list` และเรียก `list_classrooms`, `get_school_profile`, `search_staff`, `search_templates` ตรง ๆ พิมพ์เฉพาะชื่อเครื่องมือ ขนาด จำนวน และ true/false ไม่พิมพ์ token ค่า env ชื่อคน หรือเนื้อหา

| บรรทัดในผล | แปลว่า |
|---|---|
| `8 document read tools offered: {... False ...}` | ยืนยันข้อสรุป: bridge ไม่เสนอเครื่องมือเอกสาร → แก้ตามหัวข้อ 3.1 |
| `offered` เป็น True ครบ แต่ `call get_school_profile ... school_found: false` | ปัญหาอยู่ที่ identity/RLS → ดูผล D2 |
| `offered` True และ `school_found: true`, `staff: 1` | bridge ถูกต้อง ปัญหาอยู่ที่ Hermes ไม่ส่งเครื่องมือให้โมเดล → ดูส่วน C (toolsets) |

**D2 — สิ่งที่ runtime เห็นภายใต้ RLS (SQL Editor อ่านอย่างเดียว):** รัน `supabase/checks/mainname_agent_view.sql` ทั้งไฟล์ในครั้งเดียว ไฟล์นี้สวมสิทธิ์แบบเดียวกับที่ `hermes-agent` ลงชื่อให้ runtime (role `authenticated`, เจ้าของในรายชื่อ, `smart_doc_actor = agent`) เฉพาะในการรันครั้งนั้น **ไม่ปิด RLS**

ต้องได้: `R0` = authenticated / owner=true · `R1`, `R2` = true · `R3` = 1 · `R4` = school_admin · `R5` ≥ 1 · `R6` ≥ 1 · `R7` ≥ 1 · `R8` = 5

ถ้าได้ตามนี้ แปลว่า Runtime Identity, School Membership, Owner-only Gate และ RLS ถูกต้องครบ

## 2. อาการ B — Input Token สูง (41,033 / 63,145 / 121,019 ต่อคำถามสั้น)

### สิ่งที่วัดได้ (ในเครื่อง ไม่เรียกโมเดล)

| ส่วน | ขนาด |
|---|---|
| prompt ของ worker — เทิร์นแรกของบทสนทนา (กติกา 12 ข้อ + วันที่ + PAGE_CONTEXT + คำถาม) | 2,491 ตัวอักษร (6,007 ไบต์) |
| prompt ของ worker — เทิร์นที่ 2 เป็นต้นไป: กติกาชุดเดิมซ้ำ + EARLIER_TURNS (4 เทิร์นล่าสุด ตัดที่ 500/800 ตัวอักษร) | สูงสุด 7,824 ตัวอักษร (21,820 ไบต์) |
| schema ของเครื่องมือจาก Class N: 22 ตัวเดิม / เอกสารอ่าน 8 ตัว / เอกสารทั้ง 12 ตัว | 13.2 KB / 4.1 KB / 10.9 KB |
| คำตอบของเครื่องมือ: `get_school_profile` / `search_staff` (1 คน) / `search_templates` (5 แบบ) | ไม่เกิน 0.6 KB / 0.9 KB / 5.5 KB |

รวมทุกส่วนที่ Class N ส่งเอง คำถามสั้น 1 ข้อในเทิร์นแรกอยู่ราว 20 KB ซึ่งเป็นหลักพันโทเคน **ไม่ถึงหลักหมื่น** ตัวเลข 41,000–121,000 จึงต้องมาจากการส่งซ้ำ และ/หรือส่วนที่ Hermes เติมเอง

### สาเหตุที่พิสูจน์แล้วจากโค้ด: บริบทซ้ำซ้อนในตัว

worker ทำสองอย่างพร้อมกันในทุกเทิร์น:

1. ส่ง header `X-Hermes-Session-Id: classn-web-<บทสนทนา>` เพื่อให้ Hermes ใช้ session เดียวต่อบทสนทนา (`adapters/api-server.ts`) ซึ่ง session นั้นเก็บทุกเทิร์นก่อนหน้าไว้
2. ใส่กติกาทั้งชุดและ EARLIER_TURNS ซ้ำลงใน prompt ของทุกเทิร์น (`prompt.ts`)

ผลคือข้อความของครูทุกเทิร์นที่ Hermes เก็บไว้มีกติกาและบทสนทนาก่อนหน้าฝังอยู่ บทสนทนา N เทิร์นจึงมีกติกา N ชุด และมีบทสนทนาซ้อนกันหลายชั้น:

| เทิร์นที่ | เฉพาะข้อความฝั่งครูใน session (ตัวอักษร ขอบบน) — ปัจจุบัน | หลังแก้ |
|---|---|---|
| 1 | 2,491 | 2,491 |
| 3 | 18,139 | 3,509 |
| 5 | 33,787 | 4,527 |
| 8 | 57,259 | 6,054 |

ตัวเลขนี้ยังไม่รวมคำตอบของผู้ช่วย ผลของเครื่องมือ schema และ system prompt ของ Hermes และโมเดลได้รับทั้งหมดนี้**ซ้ำทุกรอบของการเรียกเครื่องมือ**ในงานเดียว (ถาม 1 ข้อที่เรียกเครื่องมือ 2 ครั้ง = เรียกโมเดล 3 รอบ) โดยค่าที่ Hermes รายงานคือผลรวมทุกรอบ

รูปแบบนี้สอดคล้องกับตัวเลขที่พบซึ่งโตขึ้นเรื่อย ๆ (41k → 63k → 121k) **ถ้า**สามคำถามนั้นอยู่ในบทสนทนาเดียวกัน ซึ่งคำสั่ง D3 ยืนยันได้

### สิ่งที่ยังไม่รู้ และคำสั่งที่ตอบ

| คำถาม | คำสั่ง | อ่านผลอย่างไร |
|---|---|---|
| โทเคนโตตามลำดับเทิร์นในบทสนทนาเดียว หรือสูงตั้งแต่เทิร์นแรกของแชตใหม่ | **D3:** `supabase/checks/mainname_token_usage.sql` (ไม่แสดงเนื้อหา แสดงขนาดและเลขเทิร์น) | `turn` สูงคู่กับ `input_tokens` สูง = บริบทซ้ำซ้อน (หัวข้อ 3.3) · `turn = 1` ก็สูงแล้ว = ส่วนที่ Hermes เติมเอง × จำนวนรอบ |
| Hermes เติมอะไรต่อการเรียกหนึ่งครั้ง (system prompt, MEMORY.md, skills) และ api_server ใช้ toolset อะไร | D1 ส่วน C | ขนาดไฟล์เป็นไบต์ และคีย์ config ที่เกี่ยวข้อง |
| หนึ่งคำถาม = เรียกโมเดลกี่รอบ มีการวนซ้ำหรือไม่ | D1 ส่วน D | "N questions → M model replies (x per question)" และจำนวน/ขนาดข้อความต่อ session |
| Hermes นับโทเคนซ้ำ หรือรวม cached input หรือไม่ | D1 ส่วน D (คอลัมน์ token ของตาราง session) เทียบกับ D3 | ถ้า session บอกค่าใกล้เคียง D3 = ไม่ได้นับซ้ำที่ worker · worker บันทึกค่า `usage.prompt_tokens` ที่ Hermes ตอบมาตรง ๆ ไม่ได้คำนวณเอง |

## 3. วิธีแก้ที่เตรียมไว้ (ทุกข้อต้องอนุมัติก่อนติดตั้ง)

### 3.1 MCP server ตัวที่สองสำหรับเครื่องมือเอกสาร: `classn_documents`

`mcp-bridge/src/documents-server.ts` — ไม่แตะ `classn` เดิมและเครื่องมือ 11 ตัวเดิม

- ถาม `hermes-agent` ว่าตอนนี้ connection นี้ใช้เครื่องมือเอกสารตัวใดได้ ทุกครั้งที่ Hermes ขอรายการ การเปิด/ปิดด้วย Secret จึงมีผลหลัง `/reload-mcp` โดยไม่ต้องแก้ bridge หรือ include list อีก
- ใช้ connection เดิมของ runtime (token + Telegram id ชุดเดียวกับ `classn`) กติกาทั้งหมด (owner-only, RLS, อนุมัติก่อนเขียน) อยู่ที่ server เหมือนเดิม
- เสนอเฉพาะกลุ่ม `document` จึงไม่มีเครื่องมือเขียนห้องเรียนหลุดเข้ามา
- คำตอบเป็นข้อความ JSON แบบกระชับ 1 ก้อน ไม่มีสำเนาที่สอง

ทดสอบในเครื่องแล้ว: เรียกผ่าน MCP จริงกับ `hermes-agent` ได้ 12 เครื่องมือ, `get_school_profile` พบโรงเรียน, `search_staff` พบ 1 คนที่มีตำแหน่งผู้อำนวยการ, `search_templates` พบ 5 แบบ

**ติดตั้ง (บน VPS):**

```bash
# build ในคอนเทนเนอร์ชั่วคราว (ไม่ติดตั้งอะไรบนเครื่อง)
docker run --rm -v "$PWD/mcp-bridge":/src -w /src node:22-bookworm-slim sh -c "npm ci --no-audit --no-fund && npm run build && npm prune --omit=dev"
docker exec <hermes> mkdir -p /opt/data/classn-documents
docker cp mcp-bridge/dist <hermes>:/opt/data/classn-documents/
docker cp mcp-bridge/node_modules <hermes>:/opt/data/classn-documents/
docker cp mcp-bridge/package.json <hermes>:/opt/data/classn-documents/
# ดูแผนก่อน (ไม่เปลี่ยนอะไร พิมพ์เฉพาะชื่อ env)
docker exec -i <hermes> python3 - plan  < scripts/vps/add-classn-documents.py
# เพิ่ม server (สำรอง config.yaml ก่อนเขียน)
docker exec -i <hermes> python3 - apply < scripts/vps/add-classn-documents.py
```

แล้วสั่ง `/reload-mcp` และตรวจด้วย:

```bash
docker exec -i -e MATCH=documents-server <hermes> python3 - < scripts/vps/diagnose-mainname.py
```

**ผ่านเมื่อ:** ส่วน B แสดง `8 document read tools offered` เป็น True ครบ · `school_found: true` · `staff` ≥ 1 · `templates: 5`

**Rollback:** `docker exec -i <hermes> python3 - remove < scripts/vps/add-classn-documents.py` แล้วสั่ง `/reload-mcp`

ชื่อ 8 ตัวที่เพิ่มไว้ใน include list ของ `classn` ไม่มีผลอะไรและปล่อยไว้ได้

### 3.2 Fast Path: คำถามอ่านข้อมูลตรง ๆ ไม่ผ่านโมเดล (เว็บ)

คำถามสั้นเกี่ยวกับ**ข้อมูลโรงเรียน / บุคลากรในทะเบียน / แม่แบบที่ใช้ได้** ตอบจากฐานข้อมูลในเบราว์เซอร์ของครูภายใต้ RLS ของครูเอง: ไม่สร้างงาน ไม่เรียกโมเดล **0 โทเคน** และแต่งข้อมูลไม่ได้ (ช่องที่ว่างบอกว่า "ยังไม่ได้กรอก") ใต้คำตอบระบุว่า "ตอบจากฐานข้อมูล Class N โดยตรง · ไม่ใช้ AI · 0 โทเคน"

- จับเฉพาะคำถามไม่เกิน 80 ตัวอักษรที่ไม่มีคำสั่งให้ทำงาน (ทำ สร้าง แก้ เพิ่ม สรุป ช่วย ฯลฯ) นอกนั้นส่งให้เมนเนมเหมือนเดิม ความสามารถไม่ลดลง
- ใช้กติกา owner-only เดียวกับ Studio
- ทดสอบในเบราว์เซอร์จริง: 3 คำถามไม่สร้างงานและไม่ถึง runtime · คำถามนอกขอบเขตยังไปที่เมนเนม (`builders-ui-it` 28/28)

### 3.3 Worker: ให้ session ของ Hermes เป็นผู้ถือบทสนทนา

`HERMES_WORKER_HISTORY=session` (ค่าเริ่มต้นยังเป็น `prompt` = พฤติกรรมเดิม):

- เทิร์นแรกเหมือนเดิม
- เทิร์นถัดไปส่งเพียงข้อความเตือนกติกาหลัก 1 บรรทัด + วันที่ + PAGE_CONTEXT + คำถาม (509 ตัวอักษร แทนที่สูงสุด 7,824)
- ไม่ส่ง EARLIER_TURNS ซ้ำ

**เปิดได้เมื่อ D1 ส่วน D ยืนยันว่า session `classn-web-…` เก็บหลายเทิร์นจริง** (มีข้อความ `user` มากกว่า 1 ต่อ session) ถ้า Hermes ไม่เก็บ การเปิดโหมดนี้จะทำให้เมนเนมจำเทิร์นก่อนหน้าไม่ได้ จึงไม่ตั้งเป็นค่าเริ่มต้น

ติดตั้งด้วยสคริปต์สลับ image เดิม ซึ่งรับตัวแปร env ที่ไม่ใช่ความลับเพิ่มได้:

```bash
python3 scripts/vps/replace-container-image.py apply <worker> <image>:<commit> HERMES_WORKER_HISTORY=session
```

### 3.4 สิ่งที่อยู่ใน Hermes เอง (ตัดสินใจหลังเห็นผล D1)

ถ้า D3 แสดงว่าเทิร์นแรกของแชตใหม่ก็สูงแล้ว ส่วนที่เหลือคือสิ่งที่ Hermes เติมทุกการเรียก ทางเลือกตามผล D1 ส่วน C:

- toolset ของ `api_server` กว้างเกินจำเป็น (เครื่องมือในตัวของ Hermes ที่งานเว็บไม่ใช้) → จำกัดเฉพาะแพลตฟอร์ม api_server
- skills จำนวนมากถูกแนบดัชนีทุกครั้ง → จำกัดสำหรับ api_server
- MEMORY.md ใหญ่ → เจ้าของต้องการเก็บความจำไว้ จึง**ไม่ปิด** แต่ตรวจขนาดได้

ผู้ช่วยยังไม่เสนอคำสั่งแก้ config ส่วนนี้จนกว่าจะเห็นผล D1 เพราะชื่อคีย์จริงของ Hermes รุ่นที่ติดตั้งต้องอ่านจากผล ไม่ใช่เดา

## 4. หลักฐานการทดสอบในเครื่อง

| รายการ | ผล |
|---|---|
| `scripts/vps/diagnose-mainname.py` กับ MCP server จริง + `hermes-agent` ในเครื่อง + โฟลเดอร์ Hermes จำลอง | ทำงานครบ 4 ส่วน ไม่พิมพ์ค่า env |
| `classn_documents` ผ่าน MCP: tools/list และการเรียก 3 เครื่องมือ | 12 เครื่องมือ · school_found true · staff 1 · templates 5 |
| `supabase/checks/mainname_agent_view.sql` บนฐานข้อมูลในเครื่อง | R0–R8 ตรงตามข้อมูลที่ใส่ |
| `scripts/vps/add-classn-documents.py` plan / apply / apply ซ้ำ / remove บน config จำลอง | YAML ถูกต้อง · `classn` ไม่ถูกแก้ · สำรองไม่ถูกเขียนทับ |
| unit: fast path, history mode ของ worker, documents server | ผ่าน |
| เบราว์เซอร์: fast path 3 คำถาม ไม่สร้างงาน | ผ่าน |

## 5. ลำดับที่แนะนำ

1. รัน D1, D2, D3 (อ่านอย่างเดียว ไม่เรียก Gemini) แล้วส่งผลกลับมา
2. ติดตั้ง 3.1 → ตรวจด้วย D1 อีกครั้ง → ถามเมนเนม 1 คำถาม ("มีครูในทะเบียนกี่คน" ผ่าน Telegram) เพื่อยืนยันว่าโมเดลเห็นเครื่องมือ
3. ส่งเว็บที่มี 3.2 ขึ้น Production
4. ถ้า D1 ส่วน D ยืนยัน session → อัปเดต worker พร้อม 3.3
5. วัดซ้ำด้วย D3 (คำถามเดิม 3 ข้อ แชตใหม่) ก่อนทดสอบ Gemini เพิ่ม
