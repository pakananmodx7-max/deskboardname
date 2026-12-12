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
