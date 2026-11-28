# Architecture Decision Records — Universal Smart Document Studio

รูปแบบ: บริบท → การตัดสินใจ → ผลที่ตามมา → ทางเลือกที่ไม่เลือก
สถานะ: `Accepted` = ใช้เป็นข้อกำหนด · `Proposed` = รอผลทดสอบหรือข้อมูลเพิ่ม

| # | เรื่อง | สถานะ |
|---|---|---|
| [0001](0001-universal-document-core.md) | Universal Document Core และ Document Components | Accepted |
| [0002](0002-hybrid-template-fidelity.md) | Hybrid Template Architecture เพื่อรักษารูปแบบต้นฉบับ | Accepted |
| [0003](0003-rendering-engine-selection.md) | การเลือก Rendering Engine | Proposed — ตัดสินหลัง Phase 3 |
| [0004](0004-document-command-api.md) | Document Command API, State และ Validation ชุดเดียว | Accepted |
| [0005](0005-hermes-integration.md) | การเชื่อม Hermes | Proposed — มี blocker |
| [0006](0006-staff-directory.md) | Staff Directory และสิทธิ์ระดับโรงเรียน | Accepted |
| [0007](0007-data-source-registry.md) | Data Source Registry | Accepted |
| [0008](0008-development-isolation.md) | การแยกสภาพแวดล้อมพัฒนา | Accepted — ข้อ 2–3 ถูกแทนที่โดย 0011 |
| [0009](0009-template-versioning.md) | Template Versioning และแม่แบบที่ตรวจสอบแล้ว | Accepted |
| [0010](0010-numerals-and-dates.md) | เลขไทย/อารบิก และวันที่ | Accepted |
| [0011](0011-single-supabase-project.md) | ใช้ Supabase Project เดิมชุดเดียว (ไม่มี Staging) | Accepted |
| [0012](0012-phase1-data-model.md) | แบบข้อมูลและสิทธิ์ของ Phase 1 | Accepted (0034 ติดตั้งแล้ว) |
| [0013](0013-phase2-directory-model.md) | แบบข้อมูลและสิทธิ์ของทะเบียนบุคลากร/โรงเรียน (Phase 2) | Accepted (0035 ติดตั้งแล้ว) |

การเปลี่ยน ADR ที่ `Accepted` ให้เขียน ADR ใหม่ที่ระบุว่าแทนที่ฉบับใด ไม่แก้ฉบับเดิมย้อนหลัง
