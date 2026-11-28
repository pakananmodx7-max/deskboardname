# Phase 2 — Staff Directory & Data Source Registry: Results Report

28 Nov 2569 · branch `feature/universal-smart-documents`

**Status:**
- Migration 0035 is **installed on Production (28 Nov 2569, run by the owner)**: postcheck 13/13, P11 matches the expected values — see [RUNBOOK_0035 §0](PRODUCTION_RUNBOOK_0035.md).
- The feature flag is off.
- Nothing has been merged or deployed to Production.
- No mock data has been added to Production.

## 0. Result of installing 0034 (recorded from the owner's report)

- Precheck: 10/10
- Migration: "Success"
- Postcheck: 15/15
- P11: `profiles=37 students=372 classrooms=12 assignments=7 submissions=99 workspace_tasks=1 storage_buckets=4 public_tables=33 public_policies=102`
- The DB flag is still OFF.

The 0034 file is now locked by its SHA-256 in `scripts/verify-migrations-local.sh`. CI fails if the file changes.

## 1. What was delivered

| Requirement | Location |
|---|---|
| **Staff directory:** prefix (including military/police ranks), first and last name, position, คศ., วิทยฐานะ, staff type, กลุ่มสาระ, departments plus role in each department, work status, employee code | `smart_doc_staff`, `smart_doc_staff_assignments` · `directory/ui/staff-form-dialog.tsx` |
| One person in several departments; no account required; optional link to a Class N account (looked up by email; student accounts are never offered) | `staff_assignments` (many-to-many) · `smart_doc_find_profile` |
| **Position history** (a new entry when position, grade or standing changes; positions can be looked up as of a past date) | `smart_doc_staff_history` (append-only) · `staffAsOf()` · `staff` source `asOf` |
| **School profile:** name, logo, address, affiliation, educational service area, contact details, letterhead, academic year/semester, director/deputies/signers | `smart_doc_schools`, `smart_doc_school_signers`, bucket `smart-doc-assets` · `ui/school-profile-panel.tsx` |
| Defaults (editable in the UI, not hard-coded): โรงเรียนสักงามวิทยา; director นายสุริยา ปราณี | seed in 0035 (rows of data, not code) |
| **Organisation structure** as a tree: add, delete, rename, reorder; defaults are the 4 divisions; 8 learning areas | `smart_doc_org_units` (≤ 8 levels, cycles prevented) · `ui/org-structure-panel.tsx` |
| **Excel import:** column mapping (recognises Thai/English headers), preview, duplicate check (within the file and against existing records), incomplete-data check, insert/update, blank template, import history, audit log | `smart_doc_import_staff` (dry run + real run) · `directory/staff-import.ts`, `excel.ts`, `ui/staff-import-panel.tsx` |
| **Data Source Registry** (one shared registry): `profile`, `school`, `staff`, `org_units`, `learning_areas`, `signers` plus the existing `semester`, `classrooms`, `students`, `subjects` | `api/app-data-sources.ts` |
| The Template Engine, the Studio staff picker and (later) Hermes all use the same registry with the user's permissions; no duplicate student/subject database | `ui/staff-picker-dialog.tsx` reads only through the registry · ADR-0013 §6 |
| **UI:** existing Design System, blue/white; fast search; filters by department (including sub-departments), learning area, position and status; multi-select → "ใช้กับเอกสาร"; mobile support | `/teacher/documents/directory` (lazy, behind the flag) |
| Lists of people in a document get a "เพิ่มจากทะเบียนบุคลากร" button, which inserts the selected people as Document Commands (the same path Hermes uses) | `ui/dynamic-form.tsx`, `ui/people-items.ts` |

## 2. Database schema (migration 0035)

There are 10 new tables, all prefixed `smart_doc_` with RLS on, plus one private bucket. Diagram: [ERD.md §2](ERD.md). Decisions: [ADR-0013](adr/0013-phase2-directory-model.md).

**Permissions:**
- Access requires the 0034 flag to be on and the user to be a teacher or admin who is a member of the school.
- `viewer` can read. `editor` can edit and read the audit log. `school_admin` can also manage members.

**Writes:**
- The staff, history, import and audit tables can be written only through RPCs.
- Every RPC validates on the server with `smart_doc_validate_staff`.
- Triggers enforce same-school relationships, no cycles, at least one `school_admin`, append-only tables and audit logging.

**Effect on the existing system:**
- No existing table is modified.
- There are no triggers or policies on existing tables.
- Nothing depends on `app_settings`.

## 3. Migration 0035

The full procedure and SHA-256 checksums are in **[PRODUCTION_RUNBOOK_0035.md](PRODUCTION_RUNBOOK_0035.md)**.

Run in this order:
1. `0035_precheck.sql`
2. `0035_staff_directory.sql`
3. `0035_postcheck.sql`
4. Add yourself as `school_admin`.

If needed, run `0035_rollback.sql`, then delete the bucket in the Dashboard.

## 4. Test results (changed parts only)

| Test suite | Result |
|---|---|
| Local migrations: scenarios `full` and `prod` (shaped like Production as of 28 Nov) — precheck → apply → postcheck (+1 bucket) → rollback → precheck (B1 unchanged) → reapply → second run refused | ✅ both scenarios |
| SQL `0034_smart_documents_core.sql` (regression) | ✅ 60 assertions |
| SQL `0035_staff_directory.sql` | ✅ 47 assertions |
| Vitest: smart-documents, document-center, environment, scripts | ✅ 10 files / 171 tests |
| Typecheck | ✅ |
| Lint on the changed folders | ✅ 0 errors, 0 warnings |
| Build | ✅ the directory page is a separate lazy chunk of 53 kB and the studio chunk is 70 kB; the main bundle grew by only 0.65 kB |
| Chromium browser, Preview-style build with the flag on (demo) | ✅ see below |

### What the SQL tests cover

| Topic | Tests |
|---|---|
| Staff CRUD | Create (no account needed), update, delete; types/keys/numbers checked on the server; 3.0 → 3 |
| Import validation | Dry run writes nothing; any error row means a real run writes nothing; duplicates within a file; incomplete data; invalid values |
| Duplicate matching | Matched by employee code before name; re-importing the same file produces updates, not new records |
| Department assignments | One person in 2 departments; sub-departments; units must belong to the same school; no cycles |
| Position history | A new entry when grade/standing changes; no entry for a note-only change; effective date |
| RLS | Flag off means nothing is visible; other schools are invisible; students and anon see nothing; a viewer cannot edit or read the audit log; the logo is visible only to members |
| Registry permissions | Every source reads through RLS-protected stores; the Studio staff picker reads only through the registry (Vitest) |
| Migration / rollback | The cycle above, plus refusing rollback while the bucket still holds files |

### Browser (Chromium, demo build like Preview)

1. The staff list shows 11 people. Filtering by department gives 3.
2. Editing a person, changing their standing and entering an effective date adds a second history entry.
3. A sub-department can be added under a division.
4. The school profile and signers can be edited.
5. The downloaded blank template is a valid .xlsx with the sheets บุคลากร and ค่าที่ใช้ได้.
6. Importing a mock file:
   - the preview shows insert 2, update 1, error 2
   - the result is "นำเข้าแล้ว: เพิ่ม 2 คน · อัปเดต 1 คน · ข้าม 2 แถวที่ไม่ถูกต้อง"
7. Selecting 2 people and choosing "ใช้กับเอกสาร" opens Studio with the picker already set to those 2.
8. The document preview shows the names and position lines.
9. On mobile (390 px) there is no horizontal scroll, and no page errors occurred.

**Limitation:** the shim is not real Supabase. GoTrue, PostgREST and the Storage API (uploading a logo for real) were not tested. Test them after installing on Production, when the owner is ready to turn the flag on.

## 5. Preview URL

`https://deskboardname-git-feature-universal-sma-5d15f7-pakananmodx7-max.vercel.app` (protected by Vercel Authentication, Demo Mode)

The directory and Studio stay hidden until the branch's Preview environment variables `VITE_ENABLE_SMART_DOCUMENTS=true` and `VITE_APP_ENV=preview` are set and the branch is redeployed (PHASE_1_REPORT §7 item 1).

## 6. Remaining blockers

| # | Blocker | Who unblocks it |
|---|---|---|
| 1 | ~~Run 0035 on Production~~ ✅ installed 28 Nov 2569 · still to do: add yourself as `school_admin` (RUNBOOK_0035 §2 step 4) | Owner |
| 2 | Set the Vercel Preview variables for this branch so the directory/Studio appear on Preview | Owner |
| 3 | The real staff list (Excel), plus a person responsible for verifying it; import shapes have not been tested against the real file | School |
| 4 | Logo file, address, affiliation and educational service area, the list of deputies/signers | School |
| 5 | Teacher sign-up is not gated in the database (0028 was never applied); decide whether to turn off sign-up in the Dashboard or approve 0028 separately | Owner |
| 6 | The 0012 features (`student_calendar_entries`, `teacher_student_notifications`, avatars bucket) do not exist on Production | Owner (separate decision) |
| 7 | Revoke the Vercel token that was pasted into the chat; set up branch protection on the Production branch | Owner |
| 8 | Hermes runtime R1–R8 (Phase 6), and the school's original documents (Phase 3) | Owner / school |
