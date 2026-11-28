# Database ERD — Universal Smart Document Studio

| ส่วน | สถานะ |
|---|---|
| 1. Document Core (`smart_doc_*`) | **เขียนแล้ว** ใน `supabase/migrations/0034_smart_documents_core.sql` — ทดสอบบน PostgreSQL ในเครื่อง/CI, **ยังไม่รันบน Production** |
| 2. Staff Directory | แผน Phase 2 |
| 3. ทะเบียนเลขที่เอกสาร / ภาระงาน | แผน Phase 8 |

หลักการ: ตารางใหม่ทั้งหมด ไม่ `alter` ตารางเดิม — ตารางเดิมที่ถูกอ้างถึงมีเพียง `profiles` (เป็น FK ปลายทาง)
ทุกตารางเปิด RLS · รายละเอียดสิทธิ์: [ADR-0012](adr/0012-phase1-data-model.md)

## 1. Document Core (migration 0034)

```mermaid
erDiagram
    profiles ||--o{ smart_doc_templates : "เป็นเจ้าของ"
    profiles ||--o{ smart_doc_source_files : "อัปโหลด"
    profiles ||--o{ smart_doc_documents : "เป็นเจ้าของ"
    smart_doc_categories ||--o{ smart_doc_templates : "จัดหมวด"
    smart_doc_categories ||--o{ smart_doc_documents : "จัดหมวด"
    smart_doc_templates ||--o{ smart_doc_template_versions : "มีเวอร์ชัน"
    smart_doc_templates ||--o{ smart_doc_template_shares : "แชร์"
    smart_doc_source_files |o--o{ smart_doc_template_versions : "ต้นฉบับ"
    smart_doc_template_versions ||--o{ smart_doc_field_mappings : "ตำแหน่งข้อมูล"
    smart_doc_template_versions ||--o{ smart_doc_documents : "สร้างจาก"
    smart_doc_documents |o--o{ smart_doc_documents : "ใช้ซ้ำจาก"
    smart_doc_documents ||--o{ smart_doc_document_shares : "แชร์"
    smart_doc_documents ||--o{ smart_doc_revisions : "ประวัติ"
    smart_doc_documents ||--o{ smart_doc_change_sets : "ข้อเสนอ"
    smart_doc_change_sets |o--o{ smart_doc_revisions : "ยอมรับเป็น"

    smart_doc_categories {
        text key PK
        text name
        text description
        int sort_order
        boolean is_active
    }
    smart_doc_source_files {
        uuid id PK
        uuid owner_id FK
        text file_name
        text format "docx | xlsx | pdf"
        text mime_type
        bigint size_bytes "max 20 MB"
        text sha256
        text storage_path "owner/xxx.ext, unique"
    }
    smart_doc_templates {
        uuid id PK
        uuid owner_id FK
        text category_key FK
        text name
        text description
        text visibility "private | shared | system"
        boolean is_archived
    }
    smart_doc_template_versions {
        uuid id PK
        uuid template_id FK
        int version "unique per template"
        text status "draft | in_review | verified | retired"
        text render_strategy "docx-patch | xlsx-patch | pdf-overlay | native"
        uuid source_file_id FK
        uuid instrumented_file_id FK
        jsonb field_schema "Dynamic Field Schema"
        jsonb repeatable_blocks
        jsonb formatters
        jsonb data_bindings
        int manifest_version
        uuid verified_by FK
        timestamptz verified_at
    }
    smart_doc_field_mappings {
        uuid id PK
        uuid version_id FK
        text field_key "title, groups[].members"
        text target_kind "docx_content_control | xlsx_cell | pdf_form_field | ..."
        jsonb locator
        text formatter
        text block_key
    }
    smart_doc_template_shares {
        uuid template_id PK
        uuid grantee_id PK
        text role "viewer | editor"
    }
    smart_doc_documents {
        uuid id PK
        uuid owner_id FK
        uuid template_version_id FK
        text category_key FK
        text title
        text status "draft | final | cancelled"
        jsonb data
        text numeral_style "thai | arabic | preserve"
        text academic_year
        text semester
        uuid source_document_id FK
        bigint head_seq "optimistic lock"
    }
    smart_doc_document_shares {
        uuid document_id PK
        uuid grantee_id PK
        text role "viewer | editor"
    }
    smart_doc_revisions {
        uuid id PK
        uuid document_id FK
        bigint seq "unique per document"
        jsonb command
        jsonb data_after
        text actor_type "user | agent | system"
        uuid actor_id FK
        uuid change_set_id FK
    }
    smart_doc_change_sets {
        uuid id PK
        uuid document_id FK
        bigint base_seq
        jsonb commands
        text summary
        text status "pending | accepted | rejected | superseded"
        text actor_type "user | agent"
        bigint applied_seq
    }
```

`smart_doc_settings (key, value, updated_at)` — feature flag ของโมดูล (`enabled`), ไม่มี FK, ไม่มี policy

`smart_doc_audit_log` (append-only) ไม่มี FK โดยเจตนา เพื่อให้บันทึกอยู่ต่อแม้ข้อมูลต้นทางถูกลบ:
`id`, `occurred_at`, `actor_id`, `actor_type`, `action` (เช่น `document.status`), `resource_type`, `resource_id`, `resource_owner_id`, `details`

Storage: bucket `smart-doc-sources` (private, 20 MB, docx/xlsx/pdf) — path ต้องขึ้นต้นด้วย uuid ของเจ้าของ;
ลบไฟล์ไม่ได้ขณะยังลงทะเบียนอยู่ใน `smart_doc_source_files`

### ฟังก์ชัน (RPC) — ทางเดียวในการเขียนเอกสาร

| RPC | ใครเรียกได้ |
|---|---|
| `smart_doc_create_template_version(template, copy_from)` | owner/editor ของแบบฟอร์ม |
| `smart_doc_transition_template_version(version, to)` | owner/editor; `verified` ตามกฎใน ADR-0012; agent ไม่ได้ |
| `smart_doc_create_document(version, title, data, …)` | ผู้ที่อ่านแบบฟอร์มได้ (เวอร์ชัน verified) |
| `smart_doc_commit_revision(doc, base_seq, command, data_after, change_set?)` | owner/editor ของเอกสาร, ฉบับร่าง |
| `smart_doc_propose_change_set(doc, base_seq, commands, summary)` | owner/editor (รวม agent) |
| `smart_doc_reject_change_set(change_set)` | owner/editor |
| `smart_doc_update_document_meta(doc, title, year, semester, numerals)` | owner/editor, ฉบับร่าง |
| `smart_doc_finalize_document(doc, base_seq)` / `smart_doc_cancel_document` / `smart_doc_delete_draft` | owner เท่านั้น; agent ไม่ได้ |
| `smart_doc_clone_document(source, title)` | ผู้ที่อ่านเอกสารต้นทางได้ |

## 2. Staff Directory (แผน Phase 2)

```mermaid
erDiagram
    profiles |o--o| staff_members : "เชื่อมบัญชี (optional)"
    schools ||--o{ school_members : "มี"
    profiles ||--o{ school_members : "เป็นสมาชิก"
    schools ||--o{ staff_members : "มี"
    schools ||--o{ org_units : "มี"
    org_units |o--o{ org_units : "ฝ่ายย่อย"
    staff_members ||--o{ staff_org_assignments : "อยู่ในฝ่าย"
    org_units ||--o{ staff_org_assignments : "มีบุคลากร"
    staff_members ||--o{ staff_position_history : "ประวัติตำแหน่ง"
    learning_areas |o--o{ staff_members : "กลุ่มสาระ"

    staff_members {
        uuid id PK
        uuid school_id FK
        uuid profile_id FK "nullable"
        text prefix
        text first_name
        text last_name
        text position
        text academic_standing
        smallint civil_grade
        text work_status
    }
    staff_position_history {
        uuid id PK
        uuid staff_id FK
        text position
        text academic_standing
        smallint civil_grade
        date effective_from
        date effective_to
    }
    org_units {
        uuid id PK
        uuid school_id FK
        uuid parent_id FK
        text name
        text kind
    }
    staff_org_assignments {
        uuid id PK
        uuid staff_id FK
        uuid org_unit_id FK
        text role_label
        boolean is_primary
    }
```

ชื่อตารางจริงจะใช้ prefix `smart_doc_` (เช่น `smart_doc_staff_members`) และเพิ่ม `school_id` ให้ตาราง Phase 1 แบบ nullable

## 3. ทะเบียนเอกสาร / ภาระงาน (แผน Phase 8)

- `smart_doc_registry_counters (school_id, registry_key, year_be, last_number)` + RPC ออกเลขแบบ lock
- `smart_doc_registry_entries (document_id, registry_key, number, year_be, issued_on)`
- `smart_doc_document_people` (อนุพันธ์จาก `data` เมื่อ finalize ตามที่ component ประกาศ) → view ภาระงาน
