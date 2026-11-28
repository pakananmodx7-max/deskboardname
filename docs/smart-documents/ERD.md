# Database ERD — Universal Smart Document Studio

| ส่วน | สถานะ |
|---|---|
| 1. Document Core (`smart_doc_*`) | `supabase/migrations/0034_smart_documents_core.sql` — **ติดตั้งบน Production แล้ว 28 พ.ย. 2569** |
| 2. Staff Directory / School / Org | `supabase/migrations/0035_smart_doc_staff_directory.sql` — ทดสอบในเครื่อง/CI แล้ว, **ยังไม่รันบน Production** ([RUNBOOK_0035](PRODUCTION_RUNBOOK_0035.md)) |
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

## 2. Staff Directory, School Profile, Org Structure (migration 0035)

```mermaid
erDiagram
    smart_doc_schools ||--o{ smart_doc_school_members : "สมาชิก (school_admin/editor/viewer)"
    profiles ||--o{ smart_doc_school_members : "เป็นสมาชิก"
    smart_doc_schools ||--o{ smart_doc_org_units : "ฝ่าย/งาน"
    smart_doc_org_units |o--o{ smart_doc_org_units : "งานย่อย (≤ 8 ระดับ)"
    smart_doc_schools ||--o{ smart_doc_learning_areas : "กลุ่มสาระ"
    smart_doc_schools ||--o{ smart_doc_staff : "บุคลากร"
    profiles |o--o| smart_doc_staff : "เชื่อมบัญชี (optional)"
    smart_doc_learning_areas |o--o{ smart_doc_staff : "กลุ่มสาระ"
    smart_doc_staff ||--o{ smart_doc_staff_assignments : "อยู่ในฝ่าย"
    smart_doc_org_units ||--o{ smart_doc_staff_assignments : "มีบุคลากร"
    smart_doc_staff ||--o{ smart_doc_staff_history : "ประวัติตำแหน่ง (append-only)"
    smart_doc_staff ||--o{ smart_doc_school_signers : "ผู้ลงนาม"
    smart_doc_schools ||--o{ smart_doc_staff_imports : "ประวัติการนำเข้า"
    smart_doc_schools ||--o{ smart_doc_directory_audit : "audit (append-only)"

    smart_doc_schools {
        uuid id PK
        text name
        text logo_path "smart-doc-assets/<school_id>/..."
        text address
        text affiliation
        jsonb letterhead
        int current_academic_year
        smallint current_semester
    }
    smart_doc_staff {
        uuid id PK
        uuid school_id FK
        uuid profile_id FK "nullable, unique"
        text prefix "รวมยศ"
        text first_name
        text last_name
        text name_key "generated, unique ต่อโรงเรียน"
        text position
        smallint civil_grade "คศ. 1–5 (ข้าราชการเท่านั้น)"
        text academic_standing
        text staff_type
        uuid learning_area_id FK
        text work_status
        text employee_code "unique ต่อโรงเรียน"
    }
    smart_doc_staff_assignments {
        uuid id PK
        uuid staff_id FK
        uuid org_unit_id FK
        text role_in_unit
        boolean is_primary
        date started_on
        date ended_on
    }
    smart_doc_staff_history {
        uuid id PK
        uuid staff_id FK
        date effective_on
        text position
        smallint civil_grade
        text academic_standing
        text note
    }
    smart_doc_school_signers {
        uuid id PK
        uuid school_id FK
        uuid staff_id FK
        text role "director/deputy_director/acting_director/authorized_signer"
        boolean is_default
    }
```

**สิทธิ์:**
- ทุก policy ต้องผ่าน `smart_doc_is_staff()` (flag ของ 0034) ก่อน แล้วจึงดู `smart_doc_school_role(school_id)`:
  - `viewer`: อ่านได้
  - `editor`: แก้ไขได้ และดู audit ได้
  - `school_admin`: ทำได้ทุกอย่าง และจัดการสมาชิกได้
- นักเรียนและครูที่ไม่ใช่สมาชิกมองไม่เห็นข้อมูลเลย
- `staff`, `history`, `imports` และ `audit` เขียนได้ผ่าน RPC เท่านั้น:
  - `smart_doc_save_staff`
  - `smart_doc_delete_staff`
  - `smart_doc_import_staff`
  - `smart_doc_find_profile`
- RPC เหล่านี้ใช้ validator ฝั่งเซิร์ฟเวอร์ `smart_doc_validate_staff`

รายละเอียด: [ADR-0013](adr/0013-phase2-directory-model.md)

## 3. ทะเบียนเอกสาร / ภาระงาน (แผน Phase 8)

- `smart_doc_registry_counters (school_id, registry_key, year_be, last_number)` + RPC ออกเลขแบบ lock
- `smart_doc_registry_entries (document_id, registry_key, number, year_be, issued_on)`
- `smart_doc_document_people` (อนุพันธ์จาก `data` เมื่อ finalize ตามที่ component ประกาศ) → view ภาระงาน
