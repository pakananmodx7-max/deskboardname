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
| [0008](0008-development-isolation.md) | การแยกสภาพแวดล้อมพัฒนา | Accepted |
| [0009](0009-template-versioning.md) | Template Versioning และแม่แบบที่ตรวจสอบแล้ว | Accepted |
| [0010](0010-numerals-and-dates.md) | เลขไทย/อารบิก และวันที่ | Accepted |

การเปลี่ยน ADR ที่ `Accepted` ให้เขียน ADR ใหม่ที่ระบุว่าแทนที่ฉบับใด ไม่แก้ฉบับเดิมย้อนหลัง
