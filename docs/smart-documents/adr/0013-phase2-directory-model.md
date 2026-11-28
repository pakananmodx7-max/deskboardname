# ADR-0013: Data model and permissions for the staff directory, school profile and org structure (Phase 2)

**Status:** Accepted · 28 Nov 2569
**Migration:** `0035_smart_doc_staff_directory.sql` (installed on Production 28 Nov 2569)
**Builds on:** ADR-0006 (principles), ADR-0007 (Data Source Registry), ADR-0012 (Phase 1)

## Context

- 0034 is installed on Production, so the file must not change. New work goes into 0035.
- Production has no `app_settings` (0028 was never applied), so 0035 relies only on objects from 0034 and on `profiles`.
- ADR-0006 set the principles (new tables only, school-level membership, history, Excel import). The table names and roles in it were drafts.

## Decisions

### 1. Table names use the `smart_doc_` prefix

There are 10 tables:
- `schools`, `school_members`, `learning_areas`, `org_units`
- `staff`, `staff_assignments`, `staff_history`, `school_signers`
- `staff_imports`, `directory_audit`

Rollback can drop them all without touching any existing table.

### 2. School membership roles

These names **replace** the ones in ADR-0006 §3.

| role | Read | Edit staff/departments/school | Audit log | Members |
|---|---|---|---|---|
| `viewer` | ✅ | — | — | — |
| `editor` | ✅ | ✅ | ✅ | — |
| `school_admin` | ✅ | ✅ | ✅ | ✅ |

- `smart_doc_school_role()` first requires `smart_doc_is_staff()`, which means the flag must be on and the account must be a teacher or admin. With the flag off, everything stays closed.
- A school always keeps at least one `school_admin` (enforced by a trigger).
- On Production, the owner adds themself as `school_admin` once, with the SQL in RUNBOOK_0035.

### 3. Writes to the directory go only through RPCs

- Clients cannot `insert`/`update`/`delete` on `staff`, `staff_history`, `staff_imports` or `directory_audit`.
- **`smart_doc_save_staff`:**
  - Validates the data with `smart_doc_validate_staff`, which allows only known keys, Thai labels and the right types.
  - Records history only when position, grade, standing or work status changes.
  - Maps duplicates to the hint `smart_doc_duplicate`.
- **`smart_doc_import_staff`:**
  - Runs in two passes and offers a dry run.
  - Matches people by employee code first, then by `name_key`.
  - Rejects duplicates within a file.
  - A real run refuses to write anything if any row has an error (all-or-nothing), so the client sends only the rows that passed.
- **TS validation:** the TS validator (`staff-validation.ts`) mirrors these rules so the UI can report errors immediately. The server rules always take precedence.

### 4. Triggers protect the structure

- Org units, assignments and signers must belong to the same school as the staff member.
- Org units cannot form cycles and can be at most 8 levels deep.
- `staff_history` and `directory_audit` are append-only.
- An audit trigger records every change to the directory tables. No trigger is placed on an existing table.

### 5. Logos and letterhead images

- They go in the private bucket `smart-doc-assets`, under the path `<school_id>/<file>`.
- Storage policies use `smart_doc_school_role_for_path()`, which checks the format with a regex instead of casting to uuid. This means reading other buckets never raises an error.

### 6. The Data Source Registry is a single path

- New sources:
  - `profile`, `school`
  - `staff` (filters: `orgUnitId`, `learningAreaId`, `position`, `status`, `asOf`)
  - `org_units`, `learning_areas`, `signers`
- They sit alongside the existing sources (`semester`, `classrooms`, `students`, `subjects`), which use the existing queries and RLS. No duplicate student or subject database is created.
- The Studio staff picker, the Template Engine and (later) Hermes all read through this registry, with the logged-in user's permissions.

## Consequences

- With the flag still off, installing 0035 changes nothing for existing users. It adds 10 tables and 1 bucket.
- For a multi-school setup, add rows to `smart_doc_schools` and add members. The structure needs no changes.
- **Not done yet:**
  - adding `school_id` to the Phase 1 tables, which waits for document ownership by school
  - issuing document numbers, which is Phase 8

## Alternatives not chosen

- **Expanding `profiles.role`:** this would affect more than 30 existing RLS policies and the Edge Functions.
- **Letting clients write the staff table directly under RLS:** RLS cannot validate the data in full, and history and audit could be skipped.
- **Storing import rows in the database before confirming them:** a dry-run RPC gives the same result without leaving staging data behind.
