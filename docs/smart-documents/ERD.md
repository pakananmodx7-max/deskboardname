# Database ERD เบื้องต้น — Universal Smart Document Studio

สถานะ: ร่างเพื่อทบทวน · **ยังไม่มี migration** · ชื่อและคอลัมน์อาจเปลี่ยนหลัง Phase 1–3

หลักการ:

- ตารางใหม่ทั้งหมด ไม่ `alter` ตารางเดิม ตารางเดิมที่ถูกอ้างถึงมีเพียง `profiles` (เป็น FK ปลายทาง)
- ทุกตารางมี `school_id` (ตรงหรือผ่านตารางแม่), `created_at`, `updated_at` และเปิด RLS
- ไม่มีตารางใดใน Core ที่เป็นของประเภทเอกสารเฉพาะ ([ADR-0001](adr/0001-universal-document-core.md))

## 1. องค์กรและบุคลากร

```mermaid
erDiagram
    profiles ||--o{ school_members : "เป็นสมาชิก"
    schools ||--o{ school_members : "มี"
    schools ||--o{ staff_members : "มี"
    schools ||--o{ learning_areas : "มี"
    schools ||--o{ org_units : "มี"
    profiles |o--o| staff_members : "เชื่อมบัญชี (optional)"
    learning_areas |o--o{ staff_members : "สังกัดกลุ่มสาระ"
    org_units |o--o{ org_units : "ฝ่ายย่อย"
    staff_members ||--o{ staff_org_assignments : "อยู่ในฝ่าย"
    org_units ||--o{ staff_org_assignments : "มีบุคลากร"
    staff_members ||--o{ staff_position_history : "ประวัติตำแหน่ง"
    schools ||--o{ staff_import_batches : "นำเข้า Excel"

    schools {
        uuid id PK
        text name
        text affiliation
        text address
        uuid director_staff_id FK
        text default_numeral_style
    }
    school_members {
        uuid school_id PK
        uuid profile_id PK
        text role "school_admin | document_editor | staff"
    }
    learning_areas {
        uuid id PK
        uuid school_id FK
        text name
        int sort_order
    }
    staff_members {
        uuid id PK
        uuid school_id FK
        uuid profile_id FK "nullable, unique"
        text prefix
        text first_name
        text last_name
        text position
        text academic_standing "nullable"
        smallint civil_grade "คศ. nullable"
        uuid learning_area_id FK "nullable"
        text employment_type
        text work_status "active | on_leave | transferred | retired | resigned"
        int sort_order
    }
    staff_position_history {
        uuid id PK
        uuid staff_id FK
        text position
        text academic_standing
        smallint civil_grade
        date effective_from
        date effective_to "nullable"
        text note
        uuid recorded_by FK
    }
    org_units {
        uuid id PK
        uuid school_id FK
        uuid parent_id FK "nullable"
        text name
        text kind "division | subdivision | unit"
        int sort_order
        boolean is_active
    }
    staff_org_assignments {
        uuid id PK
        uuid staff_id FK
        uuid org_unit_id FK
        text role_label
        boolean is_primary
        text academic_year
        date starts_on "nullable"
        date ends_on "nullable"
    }
    staff_import_batches {
        uuid id PK
        uuid school_id FK
        text file_name
        text status "uploaded | validated | committed | discarded"
        jsonb rows
        jsonb summary
        uuid uploaded_by FK
    }
```

## 2. แม่แบบ

```mermaid
erDiagram
    document_types ||--o{ document_templates : "จัดหมวด"
    schools |o--o{ document_templates : "เป็นเจ้าของ (null = system)"
    document_templates ||--o{ document_template_versions : "มีเวอร์ชัน"

    document_types {
        text key PK "order | memo | letter | exam | answer_sheet | worksheet | lesson_plan | assessment | report | ..."
        text name
        int sort_order
    }
    document_templates {
        uuid id PK
        uuid school_id FK "nullable"
        uuid owner_id FK "nullable (personal)"
        text scope "system | school | personal"
        text type_key FK
        text name
        text description
        boolean is_active
    }
    document_template_versions {
        uuid id PK
        uuid template_id FK
        int version
        text status "draft | in_review | verified | retired"
        text render_strategy "docx-patch | xlsx-patch | pdf-overlay | native"
        text source_path
        text source_sha256
        text instrumented_path
        text instrumented_sha256
        jsonb manifest "schema + field mapping + repeatable blocks + formatters + sources"
        int manifest_version
        uuid created_by FK
        uuid verified_by FK "nullable"
        timestamptz verified_at "nullable"
    }
```

## 3. เอกสาร

```mermaid
erDiagram
    document_template_versions ||--o{ documents : "สร้างจาก"
    documents |o--o{ documents : "ใช้ซ้ำจาก"
    documents ||--o{ document_revisions : "ประวัติ"
    documents ||--o{ document_change_sets : "ข้อเสนอการแก้ไข"
    documents ||--o{ document_exports : "ไฟล์ที่ส่งออก"
    documents ||--o{ document_people : "ดัชนีบุคคล (อนุพันธ์)"
    staff_members ||--o{ document_people : "ถูกอ้างถึง"
    documents |o--o| document_registry_entries : "เลขที่เอกสาร"
    schools ||--o{ document_registry_counters : "ตัวนับเลข"

    documents {
        uuid id PK
        uuid school_id FK
        uuid template_version_id FK
        uuid owner_id FK
        text scope "school | personal"
        text type_key FK
        text title
        text status "draft | final | cancelled"
        jsonb data "ตรวจด้วย schema ของ template version"
        text academic_year
        text semester "nullable"
        text numeral_style "thai | arabic | preserve"
        uuid source_document_id FK "nullable"
        bigint head_seq "revision ล่าสุด"
        timestamptz finalized_at "nullable"
    }
    document_revisions {
        uuid id PK
        uuid document_id FK
        bigint seq
        jsonb command
        text actor_type "user | agent"
        uuid actor_id FK
        uuid change_set_id FK "nullable"
        timestamptz created_at
    }
    document_change_sets {
        uuid id PK
        uuid document_id FK
        bigint base_seq
        jsonb commands
        text summary
        text status "pending | accepted | rejected | superseded"
        text actor_type "user | agent"
        uuid proposed_by FK
        uuid decided_by FK "nullable"
    }
    document_exports {
        uuid id PK
        uuid document_id FK
        bigint seq "revision ที่ส่งออก"
        text format "docx | xlsx | pdf"
        text storage_path
        text sha256
        uuid created_by FK
    }
    document_people {
        uuid id PK
        uuid document_id FK
        uuid staff_id FK
        text role_label
        text group_path
        text duties
    }
    document_registry_entries {
        uuid id PK
        uuid school_id FK
        uuid document_id FK
        text registry_key "order | outgoing_letter | memo | ..."
        int number
        int year_be
        date issued_on
        uuid issued_by FK
    }
    document_registry_counters {
        uuid school_id PK
        text registry_key PK
        int year_be PK
        int last_number
    }
```

## 4. หมายเหตุการออกแบบ

| เรื่อง | รายละเอียด |
|---|---|
| ข้อมูลเฉพาะประเภท | อยู่ใน `documents.data` ตาม schema ของแม่แบบ เช่น โครงสร้างคณะกรรมการหรือชุดข้อสอบ ไม่มีตารางเฉพาะ |
| `document_people` | ตารางอนุพันธ์ สร้างใหม่จาก `data` ทุกครั้งที่เอกสาร finalize ตาม index declaration ของ component ใช้ทำภาระงานและค้นหา "เอกสารที่มีชื่อฉัน" |
| ภาระงาน | view `staff_workload` รวมจาก `document_people` ของเอกสารสถานะ `final` (Phase 8) |
| เลขที่เอกสาร | ออกผ่าน RPC ที่ lock แถวใน `document_registry_counters`; unique (`school_id`, `registry_key`, `year_be`, `number`) |
| การแก้ไข | เขียนผ่าน RPC/Edge Function ของ Command API เท่านั้น ไม่เปิด `update documents.data` ตรงจาก client |
| ช่องทาง Hermes ในหน้าเว็บ | ตารางคำขอ/ข้อความของ agent ยังไม่กำหนด รอผล [ADR-0005](adr/0005-hermes-integration.md) |
| Storage | bucket ส่วนตัวใหม่ 2 ชุด: ไฟล์แม่แบบ และไฟล์ส่งออก; ไม่ใช้ bucket เดิม |

## 5. RLS โดยสรุป (ร่าง)

| ตาราง | อ่าน | เขียน |
|---|---|---|
| `schools`, `learning_areas`, `org_units` | สมาชิกโรงเรียน | `school_admin` |
| `school_members` | ตนเอง + `school_admin` | `school_admin` |
| `staff_members`, `staff_org_assignments` | สมาชิกโรงเรียน (ครู/บุคลากร ไม่รวมนักเรียน) | `school_admin` |
| `staff_position_history`, `staff_import_batches` | `school_admin` | `school_admin` |
| `document_templates`, `_versions` | ตาม scope: system = ทุกคน, school = สมาชิก, personal = เจ้าของ | เจ้าของ/`document_editor`; ตั้ง `verified` = `school_admin` |
| `documents` scope `personal` | เจ้าของ | เจ้าของ (ผ่าน Command API) |
| `documents` scope `school` | ร่าง: เจ้าของ + `document_editor` + `school_admin`; final: สมาชิกโรงเรียน | `document_editor`, `school_admin` |
| `document_revisions`, `_change_sets`, `_exports`, `_people` | ตามสิทธิ์อ่านของเอกสาร | ผ่าน Command API เท่านั้น |
| `document_registry_*` | สมาชิกโรงเรียน | RPC ออกเลขเท่านั้น |

นักเรียน (`profiles.role = 'student'`) ไม่มีสิทธิ์ในตารางใดของโมดูลนี้
