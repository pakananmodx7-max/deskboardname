# Architecture Decision Records — Universal Smart Document Studio

รูปแบบ: บริบท → การตัดสินใจ → ผลที่ตามมา → ทางเลือกที่ไม่เลือก
สถานะ: `Accepted` = ใช้เป็นข้อกำหนด · `Proposed` = รอผลทดสอบหรือข้อมูลเพิ่ม

| # | เรื่อง | สถานะ |
|---|---|---|
| [0001](0001-universal-document-core.md) | Universal Document Core และ Document Components | Accepted |
| [0002](0002-hybrid-template-fidelity.md) | Hybrid Template Architecture เพื่อรักษารูปแบบต้นฉบับ | Accepted |
| [0003](0003-rendering-engine-selection.md) | การเลือก Rendering Engine | ตัดสินแล้วใน 0014 (fill) และ 0015 (PDF) — preview รอ Phase 4 |
| [0004](0004-document-command-api.md) | Document Command API, State และ Validation ชุดเดียว | Accepted |
| [0005](0005-hermes-integration.md) | การเชื่อม Hermes | Proposed — ปรับตามข้อเท็จจริง (Gemini Flash + MCP Bridge เดิม; ความสามารถเอกสารเป็นเป้าหมาย Phase 6) |
| [0006](0006-staff-directory.md) | Staff Directory และสิทธิ์ระดับโรงเรียน | Accepted |
| [0007](0007-data-source-registry.md) | Data Source Registry | Accepted |
| [0008](0008-development-isolation.md) | การแยกสภาพแวดล้อมพัฒนา | Accepted — ข้อ 2–3 ถูกแทนที่โดย 0011 |
| [0009](0009-template-versioning.md) | Template Versioning และแม่แบบที่ตรวจสอบแล้ว | Accepted |
| [0010](0010-numerals-and-dates.md) | เลขไทย/อารบิก และวันที่ | Accepted |
| [0011](0011-single-supabase-project.md) | ใช้ Supabase Project เดิมชุดเดียว (ไม่มี Staging) | Accepted |
| [0012](0012-phase1-data-model.md) | แบบข้อมูลและสิทธิ์ของ Phase 1 | Accepted (0034 ติดตั้งแล้ว) |
| [0013](0013-phase2-directory-model.md) | แบบข้อมูลและสิทธิ์ของทะเบียนบุคลากร/โรงเรียน (Phase 2) | Accepted (0035 ติดตั้งแล้ว) |
| [0014](0014-fidelity-engine.md) | Template Fidelity Engine — จุดยึด การเติมข้อมูล ชุดทดสอบ | Accepted (แนวทาง) · Fidelity บนไฟล์จริงรอ .docx |
| [0015](0015-rendering-service-and-fonts.md) | Rendering Service และมาตรฐานฟอนต์ (TH SarabunPSK 16 pt) | Proposed (บริการ) · Accepted (ฟอนต์) |
| [0016](0016-document-modes-repair-adaptation.md) | Working Modes, Repair, School Adaptation, Template Learning | Accepted |
| [0017](0017-lesson-plan-and-local-curriculum.md) | Smart Lesson Plan เป็น Document Component และ Local Curriculum Registry | Accepted (แนวทาง) · ฐานข้อมูล Proposed |
| [0018](0018-phase3-hardening.md) | Phase 3 Hardening: Numbering, Overflow Detection, Font Policy, Capability Registry, Renderer, Phase 4 Contract | Accepted |
| [0019](0019-phase4-workspace.md) | Phase 4: Universal Dynamic Document Workspace, Template Import, หลักฐานการตรวจสอบแม่แบบ (0036) | Accepted · 0036 เตรียมไว้ ยังไม่ติดตั้ง |
| [0020](0020-native-layouts-and-real-preview.md) | Phase 4.2: Native Document Layouts ต่อประเภทเอกสาร, Default Style + `x-style`, Real Preview ผ่าน Rendering Service, Automatic Staff Binding | Accepted (แนวทาง) · §2–§3 ถูกแก้โดย 0021 |
| [0021](0021-word-typography-content-parts-render-service.md) | Word Typography Fix (Justify `both`, ไม่แทรกอักขระ), ส่วนเนื้อหาของคำสั่ง, Rendering Service สำหรับ Oracle VPS | Accepted · รอเจ้าของตรวจผลใน Word · บริการยังไม่ติดตั้ง |
| [0026](0026-smart-lesson-plan-builder.md) | Smart Lesson Plan Builder: แบบฟอร์มสำเร็จรูป ขั้นการสอน แบบประเมิน ใบงาน วางแผนทั้งฉบับ รายการหลักสูตรใน snapshot | Accepted · รอเจ้าของตรวจใน Word · registry ยังรอ migration
| [0027](0027-bulk-learning-activity-import.md) | Bulk Learning Activity Import: วางกิจกรรมทั้งหมดด้วย parser เดิม คำถามกระตุ้นคิด สื่อ เวลา เพิ่มต่อ/แทนที่ คำสั่งเดียว | Accepted · รอเจ้าของตรวจ
| [0028](0028-hermes-class-n-integration-architecture.md) | Hermes × Class N (Universal AI Secretary): deterministic · Universal Tool Registry ใน registry เดิม · authenticated job queue + worker · การอนุมัติฝั่งเซิร์ฟเวอร์; บริบทเป็น pointer | เสนอ (Phase 6A) · ส่วนที่ขึ้นกับ runtime จริงรอ spike ใน 6B
| [0029](0029-secure-hermes-gateway-and-server-side-approval.md) | Secure Universal Hermes Gateway (Phase 6B): ต่อยอดตาราง `agent_*` ของ Production · สามช่องทาง web/bridge/job · การอนุมัติฝั่งเซิร์ฟเวอร์ครอบคลุมเครื่องมือเขียนเดิม · คิว + worker + Runtime Adapter · การป้องกันคะแนน | เสนอ · เขียนและทดสอบในเครื่อง · ยังไม่ติดตั้งที่ใด
| [0030](0030-agent-identity-by-credential.md) | ตัวตนของ Agent จาก Credential ไม่ใช่ Origin (Phase 6B.1): connection token / job token ตรวจฝั่งเซิร์ฟเวอร์ · agent session ที่ Auth server ออกเอง (ไม่สมมติ HS256) · แผนเอารหัสผ่านครูออกจากเครื่อง agent — แทนที่ 0029 ข้อ 2.1, 2.5, 6 | เสนอ · ทดสอบกับ Edge Function/Auth/PostgREST จริงในเครื่อง (HS256 และ ES256) · ยังไม่ติดตั้งที่ใด

การเปลี่ยน ADR ที่ `Accepted` ให้เขียน ADR ใหม่ที่ระบุว่าแทนที่ฉบับใด ไม่แก้ฉบับเดิมย้อนหลัง
