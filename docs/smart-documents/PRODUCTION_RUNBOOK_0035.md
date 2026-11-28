# Migration 0035: SQL set for Supabase Production

**Version:** 28 Nov 2569 · branch `feature/universal-smart-documents`

**Status:** **installed on Production (28 Nov 2569) — the 0035 file must never be edited again.** Further changes go in a new migration (0036+).

**Requires:** 0034 already installed (✅ 28 Nov 2569). **Never edit the 0034 file.**

## 0. Production install result (run by the owner, 28 Nov 2569)

| Step | Result |
|---|---|
| Postcheck | ✅ required 13/13 (P1–P10, P12, P13) — `public=26 storage=3` policies |
| P11 | `profiles=37 students=372 classrooms=12 assignments=7 submissions=99 smart_doc_templates=0 smart_doc_documents=0 smart_doc_revisions=0 storage_buckets=5 public_tables=45 public_policies=129` |
| Comparison | Matches the expected values in §2 step 3 exactly: existing data unchanged, `storage_buckets` 4 → 5 |
| Precheck | The result received was taken **after** the migration: R1–R3 = true; A1–A4 = false because the 0035 tables, functions, bucket and policies already exist (expected after install); B1 equals P11 |
| Flag | `smart_doc_settings.enabled = false` (P13 / I1) |
| School members | 0 — step 4 (add yourself as `school_admin`) is still to be done |

> Next time, run the precheck **before** the migration so that B1 is the true pre-install baseline. This time the expected values (computed from the 0034 result) serve as the baseline, and P11 matches them.

## What 0035 adds

| Area | Tables (all `smart_doc_` prefixed, RLS on) |
|---|---|
| School profile | `smart_doc_schools`, `smart_doc_school_members`, `smart_doc_school_signers` |
| Organisation structure | `smart_doc_org_units` (multi-level; defaults to the 4 divisions), `smart_doc_learning_areas` (8 learning areas) |
| Staff directory | `smart_doc_staff`, `smart_doc_staff_assignments` (one person in many units), `smart_doc_staff_history` (append-only) |
| Import / audit | `smart_doc_staff_imports`, `smart_doc_directory_audit` (append-only) |
| Storage | private bucket `smart-doc-assets` (logos and letterhead images, 2 MB, png/jpeg/webp) |

**What 0035 does not do:**
- It does not modify or delete any existing table or data (it only reads `profiles` for account linking).
- It adds no trigger on any existing table.
- It does not touch `app_settings`.
- It does not change the Smart Documents flag, which stays **OFF**.

**Default data seeded:**
- School: โรงเรียนสักงามวิทยา, academic year 2569 / semester 2.
- Divisions: ฝ่ายบริหารวิชาการ, งานบุคคล, งบประมาณ, ทั่วไป.
- The 8 learning areas.
- The director นายสุริยา ปราณี, set as the default signer.

**No mock data is added to Production.**

## 1. Files (in order)

| # | File | Type | Lines | SHA-256 |
|---|---|---|---|---|
| 1 | `supabase/checks/0035_precheck.sql` | Preflight, read-only | 76 | `6cc51f1000228511457e6a64480253629b51c7fadc0f420d2946508933d45abc` |
| 2 | `supabase/migrations/0035_smart_doc_staff_directory.sql` | Migration (`begin … commit`) | 956 | `7b950a5a62c0a9728ac7f4f792474344fc0be091e67f56560a30c630175c0043` |
| 3 | `supabase/checks/0035_postcheck.sql` | Post-check, read-only | 115 | `e39217957e8aa8b32a28954e53965de32ec9464fe8343b907ea2d349447ba5dc` |
| 4 | Add yourself as `school_admin` (SQL in §2 step 4) | Insert 1 row | — | — |
| R | `supabase/checks/0035_rollback.sql` | Rollback (only if needed) | 58 | `b53ab25fdccb33de8555a22d034b942900ad845997308e57ee9f2d017ff4fceb` |

**How to run a file:**
1. Open it on GitHub (branch `feature/universal-smart-documents`) and click **Raw**.
2. Copy the whole file.
3. In Supabase, go to **SQL Editor → New query**, paste it and click **Run**.

## 2. Run order

**Before you start:** make sure Database → Backups has a recent backup, and check the project name in the top-left corner.

### Step 1: Preflight (file 1)

| Must get | Meaning |
|---|---|
| R1–R3 → `ok = true` | 0034 is installed; `profiles`, `set_updated_at()` and Storage exist |
| A1–A4 → `ok = true` | 0035 has not been installed yet (no table, function, bucket or policy) |
| I1 = `false` | The flag is still off |
| B1 | **Copy and keep this.** You need it to compare after the migration. |

> If any `required` row is `false`, **stop** and send the result to the developer.

### Step 2: Migration (file 2)

- The expected result is "Success. No rows returned".
- The file is a single `begin … commit` transaction. If anything fails, everything is rolled back automatically.
- It checks its dependencies first. If you run it a second time, it refuses and says it is already installed.

### Step 3: Post-check (file 3)

| Must get | Meaning |
|---|---|
| P1–P10, P12, P13 → `ok = true` | 10 tables with RLS · 26 + 3 policies · authenticated only · anon has no access · writes go only through RPCs · search_path pinned · private bucket · defaults complete · server-side validation works · no trigger on existing tables · flag still off |
| I1 = `0` | No members yet (you add yourself in step 4) |
| P11 | **Must equal B1 exactly, except `storage_buckets`, which goes up by 1.** |

**Expected values, computed from the 0034 results (P11 of 0034 + the 12 tables / 27 policies of 0034):**

| Value | B1 (before 0035) | P11 (after 0035) |
|---|---|---|
| `profiles` | 37 | 37 |
| `students` | 372 | 372 |
| `classrooms` | 12 | 12 |
| `assignments` | 7 | 7 |
| `submissions` | 99 | 99 |
| `smart_doc_templates` | the B1 value | equal to B1 |
| `smart_doc_documents` | the B1 value | equal to B1 |
| `smart_doc_revisions` | the B1 value | equal to B1 |
| `storage_buckets` | 4 | **5** |
| `public_tables` | 45 | 45 |
| `public_policies` | 129 | 129 |

`public_tables` and `public_policies` do not count the 0035 tables. If B1 differs from this table (for example because rows were added in the meantime), compare against your actual B1.

### Step 4: Add yourself as the school `school_admin` (once)

Replace `<your email>` with the email of your Class N account (a teacher or admin role):

```sql
insert into public.smart_doc_school_members (school_id, profile_id, role)
select s.id, p.id, 'school_admin'
from public.smart_doc_schools s
join public.profiles p on lower(p.email) = lower('<your email>')
where s.name = 'โรงเรียนสักงามวิทยา' and p.role in ('teacher', 'admin')
on conflict do nothing;

select m.role, p.email from public.smart_doc_school_members m join public.profiles p on p.id = m.profile_id;
```

You must see exactly 1 row with your email. To add more people later, use the app (the school admin can manage this) or the same SQL with a different `role` (`editor` or `viewer`).

> Even after you add yourself, **nobody can use the directory yet**, because `smart_doc_settings.enabled = false` (RLS checks the flag first). That is intended.

## 3. Rollback (only if needed)

1. If you uploaded a logo or letterhead images: go to **Dashboard → Storage → smart-doc-assets**, delete every file, and empty the bucket.
2. Run `supabase/checks/0035_rollback.sql`.
   - It refuses if the bucket still contains files.
   - It deletes only what 0035 created. 0034 and the earlier systems are not touched.
3. Go to **Dashboard → Storage → bucket `smart-doc-assets` → ⋯ → Delete bucket**. Supabase does not allow deleting bucket rows from SQL.
4. Run `0035_precheck.sql` again. Every `required` row must be `true`, and B1 must equal your original value.

> The rollback **deletes all staff, school, department, import and audit data** for this module. Export what you need before rolling back.

## 4. Testing before delivery (local PostgreSQL 16 with the Supabase shim)

Run with `scripts/verify-migrations-local.sh` (also runs in CI). It covers two scenarios:

- **`full`:** migrations 0001–0033, then 0034, then 0035.
- **`prod`:** the database is reshaped to match the Production preflight result (`supabase/tests/fixtures/production_shape_2026_11_28.sql`): no 0012 or 0028, the `agent_*` tables exist, and there are 3 buckets.

Each scenario runs the same cycle:
1. precheck
2. apply
3. postcheck (+1 bucket only)
4. rollback
5. delete the bucket (simulating the Dashboard)
6. precheck, with B1 matching the original
7. apply again
8. confirm a second run is refused
9. SQL tests: 0034 has 60 assertions, 0035 has 47 assertions

**Result: both scenarios pass.** The script also checks that the 0034 file still has the same SHA-256 as the version installed on Production.

**Limits:**
- The shim is not real Supabase.
- It does not test GoTrue, PostgREST or the Storage API (logo uploads in the browser).
- Test those on Production after installing, once the flag is on, and only when the owner is ready.
