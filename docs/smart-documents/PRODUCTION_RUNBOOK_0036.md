# Migration 0036: SQL set for Supabase Production

**Version:** 28 Nov 2569 · branch `feature/universal-smart-documents`

**Status:** **prepared, NOT applied.** Run it only when you decide to. Phase 4 works without it — in Demo Mode the verification evidence lives in memory; on Production the Studio cannot record evidence until this is installed.

**Requires:** 0034 (✅ installed 28 Nov 2569) and 0035 (✅ installed 28 Nov 2569). **Never edit those two files.**

## What 0036 adds

| Object | Purpose |
|---|---|
| `smart_doc_template_verifications` (table, RLS on, append-only) | One row per test or sign-off: template version, capability, kind of test, result, renderer, the fonts actually used, the file tested, the reviewer, the date, a reference to the artifact, a note |
| `smart_doc_template_verification_summary` (view) | One row per version and capability, for lists |
| `smart_doc_record_verification(...)` (RPC) | The only way to write a row. Refuses a human sign-off from anyone who is not a school `editor`/`school_admin` (or a Class N admin) |
| `smart_doc_verification_status(version)` (function) | The status per capability, computed from the evidence — the same rule as `fidelity/capabilities.ts` |
| `smart_doc_can_review_template(version)` (function) | Whether the signed-in user may sign off |

**What 0036 does not do:**
- It does not modify or delete any existing table, policy, trigger or row.
- It adds no bucket and no Storage policy, and touches no existing table.
- It does not store a status anywhere: a status only ever follows from evidence, so nobody can mark a template "ตรวจสอบแล้ว" by hand.
- It seeds nothing: after installing, every template is still `ยังไม่ได้ตรวจสอบกับไฟล์จริง`.
- The Smart Documents flag stays **OFF**.

## 1. Files (in order)

| # | File | Type | Lines | SHA-256 |
|---|---|---|---|---|
| 1 | `supabase/checks/0036_precheck.sql` | Preflight, read-only | 74 | `4eea6af719dcd3b9e37d740de4f099c5450b7486724dad82a9379b8dea994c31` |
| 2 | `supabase/migrations/0036_smart_doc_template_verification.sql` | Migration (`begin … commit`) | 237 | `c9950ebbea45a350e203cf2f0f6c69403e8c2ff936c1e81f292779247ec3ed22` |
| 3 | `supabase/checks/0036_postcheck.sql` | Post-check, read-only | 112 | `e5ee104d2a578b935d17bb11027ebf1540568c6501b86f953288648cf2f6ee4a` |
| R | `supabase/checks/0036_rollback.sql` | Rollback (only if needed) | 19 | `1a28bfe609e7f1bf550dea4538d25ce433446a05813df3a82210e894fd645840` |

**How to run a file:** open it on GitHub (branch `feature/universal-smart-documents`) → **Raw** → copy everything → Supabase **SQL Editor → New query** → paste → **Run**.

## 2. Run order

**Before you start:** check that Database → Backups has a recent backup, and that the project in the top-left corner is the right one.

### Step 1: Preflight (file 1)

| Must get | Meaning |
|---|---|
| R1–R3 → `ok = true` | 0034 and 0035 are installed; `profiles` exists |
| A1–A4 → `ok = true` | 0036 has not been installed yet (no table, function, view or policy) |
| I1 | The flag — expected `false` |
| I2 | How many template versions exist (may be 0) |
| B1 | **Copy and keep this.** The post-check must match it. |

> If any `required` row is `false`, **stop** and send the result to the developer.

### Step 2: Migration (file 2)

- Expected: "Success. No rows returned".
- One `begin … commit` transaction: if anything fails, nothing is changed.
- It checks its dependencies first and refuses a second run.

### Step 3: Post-check (file 3)

| Must get | Meaning |
|---|---|
| P1–P8, P10, P12–P14 → `ok = true` | Table with RLS · records version/capability/renderer/fonts/reviewer/date/evidence · exactly one read-only policy · clients cannot write directly · anon has no access · append-only · the three functions and the view exist · `search_path` pinned · no trigger on any other table · no seeded evidence · the flag is still off · the two sign-off constraints exist |
| P11 | **Must equal B1 exactly** (0036 adds no bucket and no row) |

There is no step 4: nothing needs to be added by hand.

## 3. Rollback (only if needed)

1. Export the evidence first if it matters — the rollback deletes it:
   ```sql
   select * from public.smart_doc_template_verifications;
   ```
2. Run `supabase/checks/0036_rollback.sql`.
3. Run `0036_precheck.sql` again: every `required` row must be `true`, and B1 must equal your original value.

The rollback removes only the 0036 table, view and functions. 0034, 0035 and everything older are untouched, and no Storage object is involved.

## 4. Testing before delivery (local PostgreSQL 16 with the Supabase shim)

`scripts/verify-migrations-local.sh` (also in CI) runs, in both the `full` and `prod` scenarios:

1. precheck → apply → postcheck (counts identical to B1) → rollback → precheck (B1 unchanged) → re-apply → a second run is refused
2. `supabase/tests/0036_template_verification.sql`: **17 assertions** covering
   - a new version has no status at all
   - a passing synthetic test leaves the capability unverified
   - a real-file test alone is only `partially_verified`
   - a teacher who is not a school reviewer cannot sign off (and the refusal does not raise the status)
   - a school admin's sign-off gives `verified`, and the row records who did it
   - a later failing real test takes the status back to `unverified`
   - the table is append-only even for a role that holds the privileges, and clients cannot insert directly
   - the two constraints (a sign-off names its reviewer, a comparison names its renderer) and the capability/kind whitelists
   - RLS: another teacher's template, a school editor without template access, a student and anon all see nothing
   - with the flag off nothing is visible and the RPC refuses
   - the summary view counts the evidence, and every result reaches the audit log

**Result: both scenarios pass** (0034 60 assertions, 0035 47, 0036 17).

**Limits:** the shim is not Supabase. It does not exercise GoTrue, PostgREST or the Storage API. Those are tested on Production after installing, when the owner turns the flag on.
