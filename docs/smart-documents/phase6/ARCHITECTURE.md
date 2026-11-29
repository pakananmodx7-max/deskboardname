# Architecture — Universal Hermes AI Secretary (Phase 6A)

วันที่ 29 พ.ย. 2569 · การตัดสินใจ: [ADR-0028](../adr/0028-hermes-class-n-integration-architecture.md) · ส่วนที่ทำเครื่องหมาย ⚠ ขึ้นกับ Hermes runtime จริงและยังไม่ได้ยืนยัน

## 1. ภาพรวมระบบ

```mermaid
flowchart LR
  subgraph Browser["เบราว์เซอร์ของครู (krunameclass.com — Vercel, static SPA)"]
    FA["ผู้ช่วยลอย + แผง Hermes<br/>(ตัวเดียว ทุกหน้า)"]
    DW["Document Workspace"]
    SR["Score Review Workspace"]
    L0["ชั้น 0: คำสั่ง deterministic<br/>(โค้ดเดิม ไม่ใช้โมเดล)"]
  end
  subgraph Supabase["Supabase เดิม"]
    RPC["RPC enqueue / approve<br/>(session ของครู + RLS)"]
    Q[("agent_jobs · events<br/>proposals · approvals")]
    EF1["Edge Fn: teacher-agent-tools<br/>(Universal Tool Registry)"]
    EF2["Edge Fn: agent-jobs<br/>(claim · report · heartbeat)"]
    DB[("ข้อมูล Class N<br/>RLS เดิม")]
    RT["Realtime"]
  end
  subgraph Host["เครื่องที่รัน Hermes (ขาออก HTTPS อย่างเดียว)"]
    W["hermes-worker (ใหม่ เล็ก)"]
    H["Hermes Agent Runtime ⚠<br/>API บน 127.0.0.1"]
    B["mcp-bridge (เดิม)"]
    G["Gemini Flash<br/>(key อยู่ที่นี่เท่านั้น)"]
    TG["Telegram Gateway (เดิม)"]
  end
  FA --> L0 --> DB
  FA -- "คำสั่ง + บริบท (pointer)" --> RPC --> Q
  W -- "claim / report" --> EF2 --> Q
  W -- "ข้อความ + บริบท" --> H
  H --> G
  H -- "tool calls (stdio)" --> B -- "HTTPS + worker cred + งานปัจจุบัน" --> EF1
  TG --> H
  EF1 -- "ในนามผู้สั่ง ใต้ RLS" --> DB
  EF1 -- "ข้อเสนอ" --> Q
  Q --> RT --> FA
  RT --> SR
  SR -- "อนุมัติ (session ของครู)" --> RPC
  DW --- FA
```

- **ช่องทางเดียวกันทุกหน้า:** Telegram, หน้า Hermes Agent, ผู้ช่วยลอย และ Document Workspace ใช้ registry เดียว (`teacher-agent-tools`) และ Hermes ตัวเดียว
- **สิ่งใหม่มีสามชิ้น:** ตารางคิว/ข้อเสนอ (migration ที่ต้องอนุมัติ), Edge Function `agent-jobs`, และ `hermes-worker` — ที่เหลือเป็นของเดิมที่ขยาย
- **Vercel ไม่เปลี่ยน** (ยังเป็น static SPA); ไม่มี Cloudflare D1/R2; ไม่มี LLM backend ใน Class N

## 2. ลำดับการทำงาน: คำสั่งจากผู้ช่วยลอย

```mermaid
sequenceDiagram
  autonumber
  participant U as ครู (เบราว์เซอร์)
  participant S as Supabase (RPC / Edge Fn / RLS)
  participant W as hermes-worker
  participant H as Hermes + Gemini Flash
  U->>U: ชั้น 0 ทำได้เองไหม? (intent ที่ llm:false) → ทำทันที จบ
  U->>S: enqueue(คำสั่ง, บริบท pointer, kind, idempotency key)
  S-->>U: job id (สถานะ queued) — Realtime
  W->>S: claim (credential ของ worker)
  S-->>W: งาน + ชุดเครื่องมือที่อนุญาต + เพดาน token
  W->>H: ข้อความ + บริบท (งานปัจจุบันตั้งที่ bridge ไม่ผ่านมือโมเดล)
  loop เครื่องมือ (≤ เพดานจำนวนครั้ง)
    H->>S: tool call ผ่าน mcp-bridge
    S->>S: ตรวจ worker → งาน → ชุดเครื่องมือ → ทำในนามผู้สั่งใต้ RLS
    S-->>H: ผลลัพธ์ (มีเพดาน, เนื้อหาเอกสาร/งานอยู่ในซองข้อมูล)
    W-->>S: ความคืบหน้า → Realtime → U
  end
  H-->>W: คำตอบ + รหัสข้อเสนอ (ถ้ามี) + usage
  W->>S: report(completed, usage)
  S-->>U: คำตอบ + การ์ดข้อเสนอ
  U->>S: (ถ้ามีข้อเสนอ) ตรวจ → อนุมัติด้วย session ของครู
  S->>S: ตรวจค่าปัจจุบัน = ค่าที่ครูเห็น → เขียน → audit ก่อน/หลัง
  S-->>U: ผลรายรายการ (สำเร็จ / ข้าม / ล้มเหลว)
```

ผู้ใช้ยกเลิกงานได้ทุกเมื่อ (สถานะ `cancelled` → worker หยุดที่ขั้นถัดไปและไม่เรียกเครื่องมืออีก)

## 3. สถานะของงานและข้อเสนอ

```mermaid
stateDiagram-v2
  [*] --> queued: ผู้ใช้สั่ง
  queued --> running: worker claim (lease)
  running --> queued: lease หมด (worker ตาย) — ลองใหม่ ≤ 3
  running --> completed: ตอบแล้ว (ไม่มีข้อเสนอ)
  running --> awaiting_review: มีข้อเสนอ (ระดับ 2)
  awaiting_review --> approved: ครูอนุมัติ (บางรายการหรือทั้งหมด)
  awaiting_review --> rejected: ครูปฏิเสธ
  awaiting_review --> stale: ข้อมูลจริงเปลี่ยนไปแล้ว
  approved --> executed: เขียนสำเร็จ (รายงานรายรายการ)
  queued --> cancelled: ผู้ใช้ยกเลิก
  running --> cancelled
  running --> failed: เกินงบ/เวลา/ข้อผิดพลาด
  completed --> [*]
  executed --> [*]
```

## 4. ชั้นของระบบ และสิ่งที่ใช้ได้เมื่อชั้นบนไม่พร้อม

| ชั้น | สิ่งที่ได้ | ใช้ได้เมื่อ Hermes ออฟไลน์ | ระยะ |
|---|---|---|---|
| 0 Deterministic | คำสั่งด่วน: ตรวจคะแนน คำนวณ รวบรวม ตรวจเอกสาร เปลี่ยนปี นำเข้ากิจกรรม/คะแนน | ✅ | 6C–6F (ตามโมดูล) |
| 1 Universal Tool Registry | เครื่องมือทุกโมดูลผ่าน bridge เดิม (Telegram ใช้ได้ทันที) | — | 6D–6F |
| 2 Gateway (คิว + worker) | แชตในหน้าเว็บ บริบทของหน้า หลายผู้ใช้ สถานะจริง | — | 6B |
| 3 Approval & Execution | อนุมัติเป็นชุด ตรวจ revision audit | ✅ (ข้อเสนอที่มีอยู่แล้วอนุมัติได้) | 6G |

## 5. ขอบเขตความเชื่อถือ

```mermaid
flowchart TB
  subgraph T1["เชื่อถือ: ผู้ใช้ที่ยืนยันตัวแล้ว"]
    A["session ของครู → RPC enqueue / approve"]
  end
  subgraph T2["เชื่อถือบางส่วน: worker (credential เฉพาะ, เพิกถอนได้)"]
    Bx["claim / report / เรียกเครื่องมือของงานที่ตน claim"]
  end
  subgraph T3["ไม่เชื่อถือ: ผลลัพธ์ของโมเดล"]
    C["ข้อความตอบ · อาร์กิวเมนต์ของเครื่องมือ · คะแนนที่เสนอ"]
  end
  subgraph T4["ไม่เชื่อถือ: เนื้อหา"]
    D["งานนักเรียน · เอกสารนำเข้า · หน้าเว็บภายนอก"]
  end
  D -- "เข้าโมเดลในซองข้อมูลเท่านั้น" --> C
  C -- "ตรวจ schema + ช่วงค่า + ชุดเครื่องมือ" --> Bx
  Bx -- "ทำได้แค่อ่าน/เสนอ ในนามผู้สั่ง" --> A
  A -- "อนุมัติ = การกระทำของผู้ใช้" --> E["ข้อมูลทางการ (RLS)"]
```

ไม่มีเส้นทางจาก T3/T4 ไปยังข้อมูลทางการโดยไม่ผ่านการอนุมัติของผู้ใช้ (ช่องทางเว็บ)

## 6. ทางเลือกที่พิจารณา (สรุปจาก ADR-0028)

| | Direct API Gateway | **Authenticated Job Queue (เลือก)** | MCP Bridge อย่างเดียว |
|---|---|---|---|
| ต้องเปิดทางเข้าเครื่อง Hermes | ต้อง | ไม่ต้อง | ไม่ต้อง |
| ใช้ได้เมื่อ Hermes อยู่บนเครื่องครู | ไม่ได้ | ได้ | ได้ |
| หลายผู้ใช้ | ต้องแก้ตัวตน | งานผูกผู้สั่ง | ครูหนึ่งคนต่อ bridge |
| แชตในเว็บ | ได้ (สตรีมตรง) | ได้ (ผ่าน Realtime) | ไม่ได้ |
| ยกเลิก/ลองใหม่/audit | สร้างเพิ่ม | มีในตัว | — |

การเลือกสุดท้ายระหว่าง Direct API กับคิว "ตามความสามารถจริงของ Runtime" ทำใน 6B หลังเจ้าของส่งข้อมูล runtime ([MIGRATIONS_OWNER_COSTS §3](MIGRATIONS_OWNER_COSTS.md)) —
ถ้า Hermes อยู่บน VPS ที่มี TLS และ API server ใช้ได้ สัญญาเดียวกันสลับตัวขนส่งเป็น Direct API ได้โดยหน้าเว็บไม่ต้องแก้
