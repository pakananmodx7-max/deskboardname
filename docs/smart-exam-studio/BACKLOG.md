# Backlog — Final UI/UX Optimization (recorded 12 Dec 2026)

Found while the school tested the Smart Document Scanner on a real phone: failed scans pile up in the scan
list. Recorded here; **not** changed in Phase 11.11 (checked: the pile-up does not change any score — failed
scans never reach the score centre, which reads confirmed results only — and does not expose data).

| # | Item | Notes |
|---|---|---|
| 1 | Delete one failed scan | Only rows with no score link (not `confirmed`, not used by a review or publication). |
| 2 | Select several and delete | Same rule as 1, per row. |
| 3 | Clear all failed scans of a batch | Same rule; show how many will be removed first. |
| 4 | Cancel a stuck scan job | Stop the worker for that file, mark the row as cancelled, keep the picture rules. |
| 5 | Retry processing | Re-run the reader on the stored picture; keep the old raw detection (never overwrite). |
| 6 | Separate succeeded / failed / needs review | Tabs or filters on the scan page. |
| 7 | Detect duplicate files and sheets | Hash of the file before upload; sheet duplicates already detected in 11.6 — show them earlier. |
| 8 | Fewer clicks and confirmations | Remove repeated confirmation dialogs where nothing is lost. |
| 9 | One workflow for checking answers | Scan → review → confirm on one page instead of three. |
| 10 | Batch scanning on phones | Larger targets, continuous capture, progress that survives screen lock. |
| 11 | Temporary files and storage | Remove unused pictures safely, show storage used. |

Rule for every delete: **never remove a picture, scan row or log row that a score, review, publication or
audit entry points to** — check those links in the database (server side), not in the page.

## Known issue — student password-reset: email typed during startup is lost (recorded 12 Dec 2026)

Pre-existing (also in Production `665181b`, before the UI redesign). Fix separately; not changed in the UI release.

| Item | Detail |
|---|---|
| Symptom | On `/student/forgot-password`, an email filled in within ~0.2–0.7 s of opening the page is sometimes empty when "ส่งลิงก์ตั้งรหัสผ่านใหม่" is pressed; the browser blocks the form (`invalid`), no reset request is sent. portal-qa "student password-reset request" fails 88/89 when it happens. |
| Evidence | Local probe (fictional address), fill + submit right after load, 5 rounds each: `665181b` 3 failed, `652c7da` 3, `b998a1e` 2. Event log: the form is `inert` from ~200–400 ms to ~450–640 ms; in every failed round the fill happened inside that window (`email=""` at click). |
| Likely cause | `StartupGate` (`src/features/startup/startup-gate.tsx`) renders the app under the splash with `inert` while `phase === 'starting'`; it is not inert on the very first frame, becomes inert, then not inert again when startup is ready. Text sent to an inert field is dropped. The "double navigation" seen in the trace is the browser's own page-load events (`history.length` = 2), not an app redirect. |
| Real users | Normally covered by the splash, so a person cannot type then; risk is autofill / very fast input right as the page appears. |
| Fix direction | Let public auth pages (forgot / reset / login) skip the startup hold, or keep focus and value when `inert` is removed; then add browser tests for fill at 0, 100–200 and 500 ms, autofill, paste, one request only, success screen. Keep a separate "wait for ready" in the suite, plus a fast-input test that proves the page itself copes. |
| Traces | Local scratchpad only (not committed): `reset-trace/trace-<commit>-<n>.zip`. |
