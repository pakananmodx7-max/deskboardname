# Smart Exam Studio — Phase 11.5: OMR scanning engine

Status: verified on the local stack and in headless Chromium only (`scripts/hermes-local-stack/exam-scan-it.mjs`;
unit tests in `src/features/exam-studio/scan/engine.test.ts`).
**Every image used so far is generated** — a PDF from the real answer-sheet generator with marks drawn in, or
a simulated scan / phone photo. **No printed sheet has been scanned or photographed yet (Physically tested: no).**
Migration 0051 has not been run on Production and nothing of this phase is deployed.

## What the teacher gets

`/teacher/exams/scan` (menu "สแกนข้อสอบ"). Pick an exam with an objective part, choose what the students
wrote with (2B pencil / blue pen) and where the images come from (scanner or PDF / phone camera), then drop
files (JPG, PNG, PDF — several files, PDFs of any number of pages) or open the camera.

- Queue with progress, pause, resume, cancel the rest, retry, and a list of files that failed with the reason.
  Pause and cancel act between pages: the page in flight is finished first.
- Summary: students found, sheets read, sheets to review (and how many questions), unreadable, QR problems,
  duplicates, processing errors; a table with student, room, status, reason, preliminary score, source file;
  "ดูภาพ" opens the straightened sheet through a 5-minute signed link.
- A fixed notice: scores here are preliminary, private to the exam's owner, not in the gradebook, not sent
  to students. There is no publish button in this phase.
- Correcting a reading, naming the student of a sheet whose QR is unreadable, and choosing between two scans
  of one student are done in the review workspace (Phase 11.6, `SCAN_REVIEW.md`); this page links to it.

## Architecture

Open source only, no rented OMR service, no generative AI anywhere in the reading.

| Step | Where | With |
|---|---|---|
| 1 Image input | browser, main thread — `scan/input.ts`, `scan/camera-dialog.tsx` | `createImageBitmap` (JPG/PNG, EXIF rotation applied), **pdf.js** (PDF pages drawn at about 250 dpi, one page in memory at a time), `getUserMedia` (camera stills) |
| 2 Pre-processing | browser, **Web Worker** — `scan/omr-worker.ts` → `scan/engine.ts` | **OpenCV.js** 4.11 (WebAssembly): grey, adaptive threshold, lighting evened out by dividing by a blurred background |
| 3 Sheet detection | worker | the four corner squares and the orientation bar of the Phase 11.2 sheet, found as contours; quads matched to the printed 193 : 131 mm frame |
| 4 QR | worker | **jsQR** on the straightened QR area |
| 5 Perspective correction | worker | `warpPerspective` to 8 px/mm (1680 × 1188) |
| 6 Bubble measurement | worker | positions from the **stored geometry of the template version the sheet was printed from** (`exam_sheet_template_versions.geometry`, Phase 11.2). The scanner has no geometry of its own |
| 7 Classification | worker — `classify()` | rules on measured ink share; see below |
| 8 Key comparison | **database** — `save_exam_scan_result` | `resolve_exam_sheet_answer_key` (11.4) + `exam_answer_key_mark` |
| 9 Private storage | database + private bucket `exam-scans` | migration 0051 |

The page images never leave the teacher's device except as the straightened JPEG of each sheet, stored in
the teacher's own folder of a private bucket. Nothing is sent to any third party.

The reader (≈11 MB, OpenCV) and pdf.js are separate files fetched the first time a teacher uses the scanner;
they are excluded from the PWA's install-time download (`vite.config.ts`, `globIgnores`).

### Finding sheets (and the two sheets on an A4)

Candidates are solid dark squares (area ÷ bounding rectangle ≥ 0.82, ink share ≥ 0.86, which rejects the
ring-shaped QR finder patterns). The best 44 are combined into quadrilaterals whose side ratio and mark size
fit the printed frame; overlapping ones are dropped. Each sheet is therefore located by **its own four
marks** — an A4 page is never cut in half by position. Orientation (0/90/180/270°) comes from the bar printed
beside one mark: it must be dark on one side (> 60 %) and light on the other (< 30 %), otherwise the sheet is
reported as `frame` (not read). Below 3.6 px/mm the sheet is `low_resolution` (not read).

### Classifying a question

For each bubble: share of the inner disc (72 % of the radius, the printed outline excluded) that is ink,
mean darkness, and how evenly the ink is spread over four quadrants. Pencil mode: ink = darker than the
profile's level after lighting is evened out. Blue-pen mode: ink = hue in the blue band **and** saturated
**and** darker than paper (hue alone is never enough).

| Class | Rule (profile numbers) | Sent to the key as |
|---|---|---|
| blank | every bubble ≤ `blankBelow` (0.15) | blank (if the margin is clear) |
| single | exactly one ≥ `markAt` (0.70), no other ≥ `ambiguousAt` (0.30) | that choice — only at high confidence |
| multiple | two or more ≥ `markAt` | multiple → review |
| partial | something between blank and marked (a dot, a tick, half a bubble) | unclear → review |
| ambiguous | one marked and another with noticeable ink (erased, smudged) | unclear → review |

Confidence is the distance of the measured shares from those thresholds (0–1), not an invented number.
`HIGH CONFIDENCE` = single or blank with confidence ≥ 0.5; `NEEDS REVIEW` = everything else that was read;
`UNREADABLE` = no answers at all (no sheet, no QR, unknown sheet, frame, resolution). Confidence never
turns a non-single class into an answer, and an unsure reading is never guessed.

### Profiles and calibration

`scan/profiles.ts`: four profiles — pencil/scanner, pencil/camera, blue pen/scanner, blue pen/camera. The
profile used (all numbers) is stored with every batch. `calibrate(samples, start)` re-derives `markAt` and
`blankBelow` from sheets whose true answers are known. **The shipped numbers come from simulated images and
have not been tuned on real paper.**

Image quality is judged per sheet, on the straightened sheet: paper lightness, paper minus the printed black
of the corner marks (contrast), and sharpness. A poor sheet is still read but stays in review (`quality`).

## Data (migration 0051 — additive, re-runnable, needs 0047, 0048, 0050 and Storage)

| Object | Holds |
|---|---|
| `exam_scan_batches` | exam, ink mode, source, the profile (thresholds) and reader version used, status open / finished / cancelled, who and when |
| `exam_scan_results` | one row per sheet read, or per page on which no sheet was found: source file and page, picture path, sheet / student / room / set / template version / key version **as established by the server**, status, reason, `raw` (every measurement), `answers` (question → 1–5, 0 blank, −1 multiple, −2 unclear), `corrected` (empty, for 11.6), review count, preliminary score, breakdown, who and when |
| bucket `exam-scans` | private, 3 MB, JPEG/PNG/WebP. Path `<owner>/<exam>/<batch>/<file>` |

Functions: `start_exam_scan_batch`, `save_exam_scan_result`, `finish_exam_scan_batch` (owner only);
`exam_answer_key_mark` (internal, no client role may call it); trigger `exam_scan_reading_is_fixed`.

What the server decides, whatever the browser sends:

- **Identity.** The QR holds only `SES1:` + a random 20-character code + a page digit. The code is looked up
  among the sheets **of the exam being scanned**; a code of another exam (even the same teacher's) is
  `unknown_sheet`, with no student and no score.
- **Key.** `resolve_exam_sheet_answer_key` (11.4): the sheet's own paper set and the version in force. A set
  bubble that was not read (`set_unknown`), contradicts the printed set (`set_mismatch`), no published key
  (`no_key`), a key that does not fit the paper (`incompatible`) or a replaced sheet (`sheet_void`) → no score.
- **Preliminary score.** `exam_answer_key_mark` — the same rule as the app's `markSheet` (equal or custom
  marks, cancelled questions with either policy, blank = zero or review). Null while any question needs a
  person or the reading misses questions.
- **Duplicates.** A second reading of the same sheet page is stored and flagged `duplicate`; nothing is replaced.
- `raw`, `answers`, the sheet code, batch, exam and source name can never be updated (also not by the table owner).

Nothing in this phase writes `sgs_scores`, `assignment_submissions` or `notifications`, and the scan tables
have no "published" column.

Order on Production (owner only, after a backup): `sql/0051_precheck.sql` → the migration →
`sql/0051_postcheck.sql`. Until then the page says the tool is not installed.

### Retention and deletion

Kept: the straightened JPEG of each sheet (about 100–250 KB) and of each page where no sheet was found. The
original upload (PDF, photo) is **not** stored. Only the owner's account can read or delete the files.
Deleting an exam deletes its scan rows but not its files. There is no automatic expiry. Since Phase 11.6
(migration 0052) a picture that a result in use points to can no longer be deleted or overwritten, and the
review hub has a "delete unneeded pictures" action — see `SCAN_REVIEW.md`. The retention period is still a
decision for the school.

## Security review

| Risk | Control | Checked by |
|---|---|---|
| Another teacher, a student or a visitor reads results | RLS: SELECT only for the exam's owner; no other policy | script: three accounts read nothing |
| Writing around the rules | no INSERT/UPDATE/DELETE privilege; three SECURITY DEFINER functions check the owner | script |
| Forged identity or score from the browser | server looks the code up and marks; extra fields ignored | script |
| IDOR on sheet codes | code must belong to the batch's exam | script (own other exam, other teacher's exam, other teacher using this code) |
| Picture leak | private bucket, owner folder + own exam, signed link 5 min, no public URL | script |
| Wrong file types / size | bucket limits (3 MB, images); client accepts JPG/PNG/PDF ≤ 60 MB and decodes locally | script |
| Student sees a preliminary score | no student policy or function; nothing written to student-visible tables | script (linked student reads nothing; side-effect counters unchanged) |
| Tampering with the machine's reading | trigger | script |
| Images sent to external AI | none: no network call in the reader | code |
| `service_role` in the client | not used | grep |

## Test results (test environment only)

`exam-scan-it.mjs`: **105 of 105** checks — database, API and storage with real sign-ins (owner, another
teacher, a linked student, a signed-out visitor), then the **built** app in headless Chromium: a PDF from the
real answer-sheet generator (A4 two-up, 5 students, the odd sheet alone on the last page), an A5 page, a
24-student 12-page PDF with pause / cancel / retry, a fake camera stream, a simulated blue-pen phone photo,
a text file, a broken PDF, a blank page, an archived exam, other accounts, six widths.
Unit tests (`engine.test.ts`): **41** — classification rules, calibration, 20 groups of simulated sheets, refusals.
Regression on the same build: exam-studio 57/57, exam-sheets 104/104, exam-written 142/142, exam-key 148/148,
student-portal 38/38, portal-qa 89/89. Three older scripts now look at "ตรวจทานผล" / "ตรวจข้อเขียน" as the
example of a tool that is still closed, because the scanner is open — that is the only change to them.

### Simulated ground truth (not real paper)

Unit-test dataset, 3 sheets per group: 66 sheets, 2,670 questions.

| Measure | Result on SIMULATED images |
|---|---|
| Sheets found and identified by QR | 66 of 66 |
| Questions read exactly as drawn (answer, blank, or correctly sent to review) | 2,670 of 2,670 |
| False positives (a wrong answer accepted) | 0 |
| False negatives (a clear answer read as blank) | 0 |
| Needless reviews (a clear mark sent to review) | 0 |
| Sent to review by design (double marks, half-filled, ticks, dots, erased-and-refilled) | 310 (11.6 %) |

Pencil groups: scanner 300 and 200 dpi, light hand, 50 questions × 5 choices, sets A/B, A4 two-up, skew 4°,
rotation 90/180/270°, phone photo, phone A4 two-up, dim, bright, blurred. Blue-pen groups: scanner, dark ink,
light ink, phone photo, light ink in dim light. All groups: 0 false positives, 0 false negatives.

These numbers describe the simulator, **not** real paper. Real pencils, pens, printers, scanners and phones
have not been tried; no accuracy figure is claimed for them, and 100 % is not claimed anywhere.

### Speed and memory (test machine only: 4 virtual CPUs, 16 GB, Linux)

Reader alone, Node 22, simulated images (the same six images repeated):

| Kind | Sheets | Total | Per sheet | Process memory (start → peak) |
|---|---|---|---|---|
| Scanner, A5 | 1 / 10 / 30 / 100 / 500 | 0.2 s / 1.3 s / 3.6 s / 11.9 s / 61 s | 206 → 122 ms | 369 → 393 MB at 500 |
| Scanner, A4 two-up | 30 / 100 / 500 | 3.6 s / 11.6 s / 59 s | 119 ms | 443 → 477 MB at 500 |
| Phone photo | 30 / 100 / 500 | 6.3 s / 20.9 s / 103 s | 207 ms | 451 → 498 MB at 500 |

No sheet failed and memory stayed flat across 500 sheets (every OpenCV object is released per page).

Whole pipeline in headless Chromium (PDF page drawn by pdf.js → worker → JPEG → upload → database), local server:
5 sheets (3 pages) 3 s; 24 sheets (12 pages) about 20 s including a pause and a cancel; **504 sheets in one
sitting: 120 s, 237 ms per sheet, no failed file**, main-thread heap 15 → 39 MB (the worker's own memory was
not measured in the browser).

Not measured: any real phone, tablet or school laptop; a real network to Supabase (each sheet uploads a
100–250 KB picture). **500 sheets in one sitting is therefore not certified for any real device.**

## Known limits

- Thresholds are untuned on real paper; a pilot room compared with hand marking is required before real use.
- Physical testing (printer, 2B pencil, blue pens, scanner, phones): not done.
- Safari / iOS and real Android phones: not tested. The camera dialog needs `getUserMedia`; without it the
  file picker still works.
- A sheet template that spans more than one page gets no score in this phase (each page is stored as its
  own result with the questions it carries; joining pages was planned for 11.6 and is still not implemented).
- A sheet with a QR that cannot be read is unreadable to the scanner; the teacher names the student in the
  review workspace (11.6), which then reads the stored picture again.
- Blue-pen answers on a sheet scanned in pencil mode are usually still read (dark blue is dark); light blue
  ink needs blue-pen mode. Other ink colours are not supported.
- The first use downloads about 11 MB (OpenCV) and takes a few seconds to start.
- The local test storage server is older than its database's delete guard, so "owner deletes a picture" is
  verified at the database level, not through the Storage API.
- The local auth server rate-limits sign-ins; the script reuses one sign-in for the six-width check.

## Real-camera detection (first physical test, Dec 2026)

The first photo of a printed sheet taken with a phone came back "ไม่พบกระดาษคำตอบในภาพ". The investigation
ran on a simulation harness (`scan/camera-harness.test.ts`, run with `SCAN_SWEEP=1`) that renders sheets with
phone-like perspective, tilt, shadow, blur and resolution. Three root causes were found and fixed:

1. **Pre-warp shape gates were tuned for scans, not photos.** `quadOf` rejected legitimate perspective from
   about −16 % far-edge shrink (opposite-side 0.22, aspect 0.1, mark-size 0.22). The shape gates are now wide
   (0.5 / 0.35 / 0.45) and safety moved to post-warp CONTENT checks: four solid marks, a quiet ring around
   each mark, a relative orientation-bar test, QR-shaped ink density, and the QR decode itself.
2. **Absolute orientation-bar thresholds** (dark > 0.6 on one side, < 0.3 on the other) rejected imperfect
   warps. The test is now relative: the darker side must clearly beat the lighter one.
3. **Greedy mark grouping** let a near-miss quad consume the marks a real sheet needed. Verification now
   tries quads best-first; a failed frame leaves its marks free; a read that cannot name itself (QR did not
   decode) is held back and reported only when no named sheet claims its corners or area.

Additions: a one-corner refinement (three clean marks and one weak one → the weak mark's ink centroid moves
that corner and the sheet is read once more), and a rectified second pass for two-up A4 (both sheets share a
plane, so a found sheet's homography straightens the whole page and the hidden sheet is searched again).
`readPage` now reports `noSheet` (`no_marks` / `no_quad` / `verify`), the queue stores it in `raw`, and the
scan page shows the stage-specific Thai reason instead of the generic line.

One correction after the first regression round: the new "QR-shaped ink" content check had rejected a
REAL sheet whose QR is covered or torn as "no sheet in the picture". A warp that passes the bar, the
marks and the quiet rings but has nothing QR-like in the QR region is now reported as a sheet with an
unreadable QR (`no_qr`, stage `qr_region`) — an unnamed read, so the caller still holds it back and
drops it if it crosses a sheet that named itself. The teacher identifies the student by hand in the
review workspace, exactly as for any other unreadable QR.

Simulation envelope after the fix (15/19 sweep cases): single sheet up to −16 % far-edge perspective,
tilt 15°, heavy shadow, dim light, blur 3.5, 5–14 px/mm, rotated 90°; two-up A4 to −12 %. Still failing in
simulation: −20 % far-edge and steeper (a phone held ~35–40° off vertical) and two-up A4 at −20 %. The sheet
is NOT accepted in those cases — the teacher gets the stage reason and retakes the photo straighter.

**Physical testing: NOT TESTED.** The failing photo was never uploaded to the session, so camera/scanner
tests on real paper (pencil 2B, blue pen, tilted, shadowed, scanner) remain open; the simulation numbers
above must not be quoted as real-paper accuracy.

## Smart Document Scanner (camera enhancement, Dec 2026)

The camera dialog on `/teacher/exams/scan` is now a live document scanner
(`src/features/exam-studio/scan/scanner/`). What it adds, and what it deliberately does not do:

- **Live probe with the real engine.** About twice a second a ~1100 px preview frame goes to a
  dedicated worker (`probe-worker.ts`) that runs the SAME `readPage` (same shared template
  geometry from 11.2, same profiles) and returns a verdict: sheet outlines, how many sheets
  (an A4 two-up outlines both — never a fixed half-split), and Thai advice built from the
  engine's own trace stages and warnings (`verdict.ts`). No second set of detection thresholds.
- **Auto capture, gated.** The shutter fires by itself only after the sheet probes READY on
  consecutive frames with the camera still (`stability.ts`), and after a visible countdown
  (~1.2 s). Any frame that goes bad resets the countdown; a below-quality frame is never
  auto-captured. The manual shutter always works and never waits for the probe engine.
- **Torch / camera switch / focus** are capability-checked (`getCapabilities`) with graceful
  fallbacks; a browser without a camera keeps the file-picker path unchanged.
- **Manual framing** ("ถ่ายแล้วปรับกรอบเอง"): the teacher drags four corners on a captured
  still; `manual.ts` straightens that quadrilateral (OpenCV perspective warp) and the result
  still goes through every reader validation — corner marks, QR, geometry. Manual framing
  cannot bypass a single check, and nothing is guessed on an unreadable image.
- **Display-only lighting correction** (`enhance.ts`): shadows are evened by a bounded,
  equal-per-channel gain from a paper-background map (max-of-blocks + blur). Equal gains keep
  blue ink blue. **The OMR reader never reads this output** — it reads the original pixels
  through its own calibrated pencil/blue-pen pipelines, so enhancement can neither create nor
  erase a mark and bubble positions never move off the template geometry. Unit tests pin this
  (shadowed pencil and blue marks stay marks; clean paper stays far above every ink threshold).
- **Storage unchanged:** original page JPEG + straightened per-sheet JPEG in the private
  bucket, as before; the enhanced view is computed on demand and never uploaded (no duplicate
  uploads, no public URLs).

Tests: `scanner/scanner.test.ts` (22 cases — stability, verdict mapping, auto-capture reducer,
enhancement safety, manual warp, and live-probe runs of the real engine on synthetic A5 /
A4-two-up / empty-desk frames at preview size). Browser flow covered in `exam-scan-it.mjs`
(fake-camera capture, status line, auto toggle). **Real-phone and real-paper behaviour remains
NOT TESTED** — the simulation envelope above applies to the probe as well.
