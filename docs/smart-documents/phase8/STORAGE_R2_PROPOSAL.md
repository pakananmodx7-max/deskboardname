# Architecture Proposal — Storage Provider Adapter และ Cloudflare R2 (Phase 8)

สถานะ: **ข้อเสนอ (Proposed) — ยังไม่ทำ** · 29 พ.ย. 2569

ข้อเสนอนี้บันทึกไว้สำหรับ Phase 8 เท่านั้น **ยังไม่สมัครบริการ ไม่สร้าง Bucket ไม่เพิ่ม migration ไม่เพิ่มโค้ด**
และไม่หยุดการพัฒนา Phase 5B.1 / 5C — ทุกอย่างด้านล่างเป็นการออกแบบให้เจ้าของระบบพิจารณาก่อนอนุมัติ

## 1. หลักการที่เจ้าของระบบกำหนด

| # | ข้อกำหนด | ในข้อเสนอนี้ |
|---|---|---|
| 1 | Supabase PostgreSQL เป็นฐานข้อมูลหลักเหมือนเดิม | metadata, สิทธิ์ และการอ้างอิงไฟล์ทั้งหมดอยู่ใน Postgres (RLS เดิม) |
| 2 | ไม่เพิ่ม Cloudflare D1 | ไม่มีฐานข้อมูลอื่น R2 เก็บเฉพาะ bytes ของไฟล์ |
| 3 | Storage Provider Adapter รองรับ Supabase Storage และ R2 | §3 |
| 4 | เก็บเจ้าของ สิทธิ์ ขนาด checksum object key ใน Supabase | §4 |
| 5 | ไม่ย้ายไฟล์เดิมอัตโนมัติ | ไฟล์เดิมคงอยู่ที่ provider เดิม; provider เลือกต่อไฟล์ใหม่ (§7) |
| 6 | Word, PDF, Excel, รูปภาพ, เอกสารแนบ | allowlist ตาม §4 |
| 7 | R2 Bucket เป็น Private | ไม่มี public URL / custom domain สาธารณะ; เข้าถึงผ่าน Signed URL เท่านั้น |
| 8 | ตรวจสิทธิ์ผ่าน Class N Backend ก่อนสร้าง Signed URL อายุสั้น | Edge Function §5 |
| 9 | ห้ามเปิดเผย R2 Credentials ใน Browser | credentials อยู่ใน Edge Function secrets เท่านั้น ไม่มีตัวแปร `VITE_*` |
| 10 | ห้าม Hermes เข้าถึงไฟล์โดยข้ามสิทธิ์ผู้ใช้ | §6 |
| 11 | ลบไฟล์ชั่วคราวและไฟล์ที่ไม่มีการอ้างอิง | §8 |
| 12 | ไม่เก็บ PDF Preview ทุกเวอร์ชันโดยไม่จำเป็น | §9 |

## 2. สภาพปัจจุบัน (ไม่เปลี่ยนในข้อเสนอนี้)

- **Smart Documents**: ไฟล์ต้นฉบับที่นำเข้า (docx/xlsx/pdf ≤ 20 MB) อยู่ใน Supabase Storage bucket `smart-doc-sources` (private, migration 0034)
  path `<owner uuid>/<random>.<ext>`; metadata ใน `smart_doc_source_files` (owner_id, file_name, format, mime_type, size_bytes, sha256, storage_path) พร้อม RLS
  และ storage policies (อ่านได้เฉพาะเจ้าของหรือผู้ที่อ่านแม่แบบที่ใช้ไฟล์นั้นได้)
- เอกสารที่สร้างในระบบเก็บเป็นข้อมูล (revision) — **ไฟล์ Word/PDF สร้างใหม่ตอนส่งออก ไม่ถูกเก็บ** (เฉลยข้อสอบก็เช่นกัน)
- **Document Center เดิม** เก็บไฟล์ของครูใน Google Drive ของครูผ่าน Edge Function (`docs/DOCUMENT_STORAGE.md`) — ไม่อยู่ในขอบเขตข้อเสนอนี้

## 3. Storage Provider Adapter

สัญญาเดียวที่ทั้งเบราว์เซอร์และ Hermes ใช้ — **ฝั่งเบราว์เซอร์ไม่รู้ว่าไฟล์อยู่ provider ไหน** และไม่เคยถือ credential ของ provider ใด

```ts
// ฝั่งเบราว์เซอร์ / Hermes: เรียกผ่าน Class N Backend เท่านั้น
interface FileService {
  requestUpload(input: { purpose: FilePurpose; fileName: string; mime: string; size: number; sha256: string; documentId?: string }): Promise<{ fileId: string; uploadUrl: string; headers: Record<string, string>; expiresAt: string }>
  confirmUpload(fileId: string): Promise<FileRecord>            // backend ตรวจขนาด + checksum ของ object จริงก่อนลงทะเบียน
  requestDownload(fileId: string): Promise<{ url: string; expiresAt: string }>
  remove(fileId: string): Promise<void>                         // ลบการอ้างอิง; ลบ object ภายหลังตาม §8
}

// ฝั่ง Backend (Edge Function) เท่านั้น
interface StorageProvider {
  key: 'supabase' | 'r2'
  presignPut(objectKey: string, o: { mime: string; size: number; sha256: string; ttlSeconds: number }): Promise<{ url: string; headers: Record<string, string> }>
  presignGet(objectKey: string, o: { ttlSeconds: number; downloadName?: string }): Promise<string>
  head(objectKey: string): Promise<{ size: number; sha256?: string } | null>
  delete(objectKey: string): Promise<void>
}
```

- `supabase`: ใช้ Storage API ของ Supabase (createSignedUploadUrl / createSignedUrl) ด้วย service role **ภายใน Edge Function**
- `r2`: ใช้ S3-compatible API ของ R2 (presigned URL แบบ SigV4) ด้วย Access Key ที่เก็บใน Edge Function secrets
- provider ของไฟล์ใหม่กำหนดด้วยค่าตั้งของระบบฝั่ง Backend (ไม่ใช่ตัวแปรเบราว์เซอร์); ไฟล์แต่ละไฟล์จำ provider ของตนเอง

## 4. Metadata ใน Supabase (ร่างตาราง — migration ของ Phase 8 ยังไม่เขียน)

ขยายแนวทางของ `smart_doc_source_files` เป็นทะเบียนไฟล์กลาง (ชื่อที่เสนอ `smart_doc_files`):

| คอลัมน์ | ความหมาย |
|---|---|
| `id`, `owner_id` | เจ้าของ (auth.uid) |
| `school_id` | โรงเรียน — ใช้กับสิทธิ์ระดับโรงเรียน |
| `purpose` | `source` (ต้นฉบับแม่แบบ) · `attachment` (เอกสารแนบ) · `image` (ภาพในเอกสาร/ข้อสอบ) · `export` (ไฟล์ฉบับจริงที่ต้องเก็บ) · `preview` (PDF ตัวอย่าง) · `temp` |
| `provider`, `bucket`, `object_key` | ตำแหน่งจริง; `object_key` = `<school>/<owner>/<purpose>/<uuid>.<ext>` ไม่มีชื่อไฟล์จริงหรือข้อมูลบุคคลใน key |
| `file_name`, `mime_type`, `size_bytes`, `sha256` | ข้อมูลที่ตรวจแล้วตอน confirm |
| `status` | `pending` → `ready` → `deleting`; `pending` ที่ไม่ยืนยันภายในเวลาที่กำหนดถูกเก็บกวาด |
| `expires_at` | ไฟล์ชั่วคราว/preview |
| `created_at`, `confirmed_at`, `deleted_at` | ประวัติ |

ตารางอ้างอิง `smart_doc_file_links (file_id, document_id | template_version_id | change_set_id, role)` — ไฟล์ที่ไม่มีแถวอ้างอิงคือไฟล์กำพร้า (§8)

**Allowlist** (ตรวจทั้งที่ Backend และด้วย magic bytes หลังอัปโหลด): docx, xlsx, pdf, png, jpeg (webp แปลงเป็น png ก่อนใช้ใน Word) ·
ขนาดสูงสุดแยกตาม purpose (เช่น ต้นฉบับ 20 MB เท่าเดิม, ภาพ 2 MB เท่าตัวจัดข้อสอบปัจจุบัน) · ไฟล์ Office ผ่าน `validate-docx` เดียวกับ Rendering Service (ปฏิเสธ macro, external link)

## 5. Class N Backend — ตรวจสิทธิ์ก่อนออก Signed URL

Edge Function ใหม่ (ชื่อที่เสนอ `smart-doc-files`) ทำตามลำดับนี้ทุกครั้ง:

1. ตรวจ Supabase session ของผู้เรียก (`auth.getUser`) — ไม่เชื่อ user id ที่ส่งมาจาก client
2. ตรวจสิทธิ์ด้วย **ฟังก์ชัน SQL เดิม** (`smart_doc_is_staff`, `smart_doc_document_access`, `smart_doc_can_read_source_file`) ภายใต้ JWT ของผู้เรียก — กติกาสิทธิ์อยู่ที่เดียว คือ Postgres
3. ออก Signed URL **อายุสั้น** (ดาวน์โหลด 60–300 วินาที, อัปโหลด ≤ 10 นาที), กำหนด `Content-Type` / `Content-Length` และ `Content-Disposition: attachment`
4. บันทึก audit (`smart_doc_audit_log` เดิม): ใคร ไฟล์ใด เพื่ออะไร

นักเรียนและผู้ไม่ได้เข้าสู่ระบบไม่ผ่านข้อ 2 (เหมือน RLS 0034 ปัจจุบัน) — **เฉลยข้อสอบไม่ถูกเก็บเป็นไฟล์อยู่แล้ว**

## 6. Hermes

- Hermes เรียก `FileService` ผ่าน MCP Bridge **ด้วย JWT ของผู้ใช้ที่สั่งงาน** — ไม่มี service role, ไม่มี R2 key, ไม่มี path ตรงไปยัง bucket
- ทุกคำขอผ่าน §5 ข้อ 1–4 เหมือนผู้ใช้; Signed URL ที่ได้มีอายุสั้นและใช้ได้กับไฟล์นั้นไฟล์เดียว
- การเขียนไฟล์ของ Hermes (เช่น แนบไฟล์ที่ร่าง) เป็น Change Set ที่ผู้ใช้ยอมรับก่อน — ไฟล์ที่ไม่ได้รับการยอมรับเป็น `temp` และถูกเก็บกวาด

## 7. การย้ายไฟล์

- **ไม่ย้ายอัตโนมัติ**: ไฟล์เดิมใน `smart-doc-sources` คงอยู่และอ่านผ่าน adapter `supabase` ตามเดิม
- ถ้าต้องการย้ายในอนาคต: เครื่องมือที่เจ้าของระบบสั่งเอง ทีละชุด — copy → ตรวจ sha256 ตรงกัน → เปลี่ยน `provider`/`object_key` → ลบต้นทางหลังพ้นระยะเก็บสำรอง — มี dry-run และรายงาน

## 8. ไฟล์ชั่วคราวและไฟล์กำพร้า

- `pending` ที่ไม่ confirm ภายใน 1 ชั่วโมง → ลบ object และแถว
- `temp` / `preview` ที่ `expires_at` ผ่านแล้ว → ลบ
- ไฟล์ `ready` ที่ไม่มีแถวอ้างอิงนานเกินระยะผ่อนผัน (เช่น 7 วัน) → `deleting` → ลบ object → ลบแถว (ลำดับนี้เพื่อไม่ให้เหลือแถวชี้ไปยัง object ที่หายไป)
- รันเป็นงานตามเวลา (scheduled Edge Function หรือ pg_cron) พร้อมรายงานจำนวนที่ลบ; R2 lifecycle rule บน prefix `tmp/` เป็นตาข่ายรองรับอีกชั้น
- ไฟล์ของเอกสารฉบับจริง (final) ไม่ถูกลบอัตโนมัติ

## 9. PDF Preview

- ภาพ/ PDF ตัวอย่างสร้างจาก Rendering Service **ตามคำขอ** ไม่เก็บทุก revision
- ถ้าเก็บ: เก็บเฉพาะของ revision ล่าสุดต่อเอกสาร (`purpose = preview`, `expires_at` สั้น เช่น 24 ชั่วโมง) แทนที่ของเดิมเมื่อ revision เปลี่ยน
- เก็บ PDF ถาวรเฉพาะเอกสารที่ออกเป็นฉบับจริงและต้องการหลักฐานไฟล์ (`purpose = export`)

## 10. สิ่งที่ต้องตัดสินใจก่อนเริ่ม Phase 8

1. ใช้ R2 หรือคงไว้ที่ Supabase Storage — พิจารณาปริมาณไฟล์จริง ค่าใช้จ่ายและเงื่อนไขของผู้ให้บริการ **ณ วันที่ตัดสินใจ** (ราคาและโควตาเปลี่ยนได้)
2. ระยะเก็บไฟล์กำพร้าและ preview
3. ขนาดสูงสุดต่อประเภทไฟล์
4. ใครเป็นผู้ถือ R2 credentials และขั้นตอนหมุนเวียน key
5. migration ของตาราง `smart_doc_files` / `smart_doc_file_links` — เขียนพร้อม precheck/postcheck/rollback และรันเมื่อเจ้าของอนุมัติเท่านั้น
