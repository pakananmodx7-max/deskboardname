# ADR-0012: แบบข้อมูลและสิทธิ์ของ Phase 1 (Universal Document Core)

สถานะ: Accepted (รอเจ้าของตรวจ migration ก่อนรันบน Production) · 28 พ.ย. 2569
ไฟล์: `supabase/migrations/0034_smart_documents_core.sql` · ERD: [../ERD.md](../ERD.md)

## การตัดสินใจ

### 1. Namespace

ทุกอย่างใหม่ใช้ prefix `smart_doc_` (ตาราง ฟังก์ชัน policy) และ bucket `smart-doc-sources`
ไม่มีการ `alter`/`drop`/`update`/`delete` ของ object หรือข้อมูลเดิม ยกเว้นเพิ่มแถว `smart_doc_settings.enabled`

### 2. ตาราง (12)

| ตาราง | หน้าที่ |
|---|---|
| `smart_doc_settings` | feature flag ของโมดูล (`enabled`) — ไม่มี policy, แก้ได้จาก SQL Editor เท่านั้น (แทน `app_settings` ที่ Production ไม่มี) |
| `smart_doc_categories` | หมวดเอกสาร 10 หมวด (ข้อมูลอ้างอิง แก้ผ่าน migration เท่านั้น) |
| `smart_doc_source_files` | ไฟล์ต้นฉบับ DOCX/XLSX/PDF + SHA-256 (แก้ไม่ได้) |
| `smart_doc_templates` | ตัวตนของแบบฟอร์ม + การมองเห็น `private`/`shared`/`system` |
| `smart_doc_template_versions` | Dynamic Field Schema, repeatable blocks, formatters, data bindings, render strategy, สถานะ |
| `smart_doc_field_mappings` | Field Mapping: field → ตำแหน่งในต้นฉบับ (content control, bookmark, cell, AcroForm, พิกัด, native slot) |
| `smart_doc_template_shares` | แชร์แบบฟอร์มรายบุคคล (viewer/editor) |
| `smart_doc_documents` | เอกสาร (draft/final/cancelled) + `data` JSON + `head_seq` |
| `smart_doc_document_shares` | แชร์เอกสารรายบุคคล (viewer/editor) |
| `smart_doc_revisions` | ประวัติทุกคำสั่ง + `data_after` (append-only) |
| `smart_doc_change_sets` | ข้อเสนอการแก้ไข (Hermes/ผู้ใช้) รออนุมัติ |
| `smart_doc_audit_log` | Audit log (append-only, เขียนโดย trigger/definer เท่านั้น) |

ไม่มีตารางหรือคอลัมน์เฉพาะประเภทเอกสาร (ADR-0001) — คำสั่งราชการ ข้อสอบ ใบงาน ใช้โครงเดียวกัน

### 3. สิทธิ์

| บทบาท | แบบฟอร์ม | เอกสาร |
|---|---|---|
| เจ้าของ | ทุกอย่าง | ทุกอย่าง รวม finalize/cancel/delete draft |
| editor (share) | แก้ฉบับร่างของเวอร์ชัน, สร้างเวอร์ชันใหม่ | แก้ฉบับร่าง เสนอ/ยอมรับข้อเสนอ |
| viewer (share) | อ่าน, สร้างเอกสารจากเวอร์ชันที่ verified | อ่าน, clone ไปเป็นของตน |
| ครูทุกคน | อ่าน `shared`/`system` | — |
| admin (`profiles.role`) | editor ของ `shared`/`system` และรับรองแบบฟอร์มเหล่านั้น | **ไม่มีสิทธิ์โดยปริยาย** (ข้อสอบและข้อมูลนักเรียนเป็นของครูเจ้าของ) |
| นักเรียน / anon | ไม่มีสิทธิ์ใด ๆ | ไม่มีสิทธิ์ใด ๆ |

- อ่านผ่าน RLS; เขียนเอกสาร/revision/change set/สถานะเวอร์ชัน **ผ่าน RPC เท่านั้น** (ไม่มี INSERT/UPDATE grant)
- column-level grant กันการแก้ `owner_id`, `status`, `verified_*` ตรง ๆ
- ฟังก์ชันช่วยสิทธิ์เป็น SECURITY DEFINER เพื่อตัดวง RLS ระหว่างตารางหลักกับตาราง share
- นโยบาย SELECT ตรวจ `owner_id = auth.uid()` ก่อนเรียกฟังก์ชัน เพราะฟังก์ชันมองไม่เห็นแถวที่กำลัง INSERT

### 4. Template Versioning

`draft → in_review → verified → retired` (ส่งกลับ `in_review → draft` ได้)
- เนื้อหาเวอร์ชันและ mapping แก้ได้เฉพาะ `draft` (RLS + trigger สองชั้น)
- รับรอง: เจ้าของรับรองแบบฟอร์ม `private` ของตนได้; `shared`/`system` ต้องเป็น admin; **agent รับรองไม่ได้**
- แบบที่มีไฟล์ต้นฉบับต้องมี field mapping อย่างน้อยหนึ่งรายการก่อนรับรอง
- เอกสารใหม่สร้างได้จาก `verified` เท่านั้น ยกเว้นผู้แก้ไขแบบฟอร์มทดลองฉบับร่างของตน; `retired` ใช้ไม่ได้

### 5. Draft lifecycle และ revision

- สร้าง → revision #1; ทุก commit ต้องส่ง `base_seq = head_seq` (optimistic lock, error `40001`/`smart_doc_conflict`)
- finalize (เจ้าของ, ข้อมูลครบตาม schema ตรวจฝั่ง client) → ล็อก; ข้อเสนอที่ค้างเป็น `superseded`
- cancel ได้เฉพาะ final; ฉบับร่างใช้ลบแทน; clone สร้างฉบับร่างใหม่อ้าง `source_document_id`

### 6. Agent (Hermes) ในระดับฐานข้อมูล

- `actor_type = 'agent'` เมื่อ JWT มี claim `smart_doc_actor = 'agent'` (เบราว์เซอร์เพิ่ม claim เองไม่ได้)
- agent: เสนอ change set / สร้างหรือ clone ฉบับร่างได้ · commit โดยตรง, แก้ meta, ยอมรับข้อเสนอ, finalize, cancel, ลบ, รับรองแบบฟอร์ม **ไม่ได้**
- (ปรับใน Phase 1.1) revision ที่เกิดจากการยอมรับข้อเสนอบันทึกเป็น `user` = ผู้กดยอมรับ และอ้าง `change_set_id`
  (ผู้เสนอดูได้จาก change set) — เพราะ server ไม่ได้ replay คำสั่งเอง จึงไม่ให้ใครทำให้ข้อมูลดูเหมือน agent เขียน

### 7. Validation (ปิดช่องโหว่แล้วใน Phase 1.1)

- **Server-side:** ทุก RPC ที่เขียน `data` (`create_document`, `commit_revision`, `clone_document`) ตรวจกับ `field_schema`
  ด้วย `smart_doc_validate_data` (PL/pgSQL); `finalize_document` ตรวจแบบครบทุกช่องบังคับ;
  เวอร์ชันแบบฟอร์มต้องมี schema ถูกต้องก่อนออกจาก draft (`smart_doc_validate_schema`)
- กฎเดียวกับ TypeScript (`core/schema.ts`) — ทดสอบด้วยชุดกรณีเดียวกัน `supabase/tests/fixtures/smart_doc_validation_cases.json` ทั้งสองฝั่ง
- ช่องที่ schema ไม่ได้ประกาศถือว่าไม่ถูกต้อง (กันการแอบเก็บข้อมูลนอกแบบฟอร์ม)
- ข้อจำกัดที่ยังมี: server ไม่ replay คำสั่ง (ตรวจผลลัพธ์ ไม่ใช่ที่มา) — ผลลัพธ์จึงถูกต้องตาม schema เสมอ แต่ความตรงกันระหว่าง command กับ data เป็นความรับผิดชอบของ client/Edge Function

#### บันทึกเดิม (ก่อน Phase 1.1)

- reducer + JSON Schema validator อยู่ใน TypeScript (`src/features/smart-documents/core/`) ใช้ได้ทั้งเบราว์เซอร์และ Deno
- **Phase 1 ฝั่งฐานข้อมูลตรวจเฉพาะโครง** (object, ขนาด ≤ 1 MB, คำสั่งมี `type`) ไม่ได้ตรวจ `data` เทียบ schema
  ผู้ใช้ที่จงใจเรียก RPC เองเขียนข้อมูลผิดรูปลงเอกสาร **ของตนเองหรือที่ได้สิทธิ์ editor** ได้ แต่ข้ามสิทธิ์ไม่ได้
- ปิดช่องนี้เมื่อเพิ่ม Edge Function ของ Document API (ก่อน Phase 6) ที่รัน reducer/validator เดียวกันฝั่ง server
  หรือใช้ `pg_jsonschema` ของ Supabase (ทดสอบในเครื่องไม่ได้ จึงไม่ใส่ใน 0034)

### 8. สิ่งที่เลื่อนไป Phase อื่น

- `school_id` / สิทธิ์ระดับโรงเรียน → Phase 2 (Staff Directory) เพิ่มคอลัมน์ nullable + FK ในตาราง `smart_doc_*`
- ทะเบียนเลขที่เอกสาร, ภาระงาน, `document_people` → Phase 8
- ตารางคิวงานของ Hermes → Phase 6 (ADR-0005)
