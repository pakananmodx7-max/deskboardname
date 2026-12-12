# Phase 11.11 — Exam Analytics (วิเคราะห์ผลสอบ)

Status: **Implemented, verified in the test environment only.** No migration. Not deployed.
Real classes, Safari and real phones: NOT TESTED.

## 1. What the teacher gets

Route `/teacher/exams/analytics` (pick an exam) → `/teacher/exams/:examId/analytics`.

| Block | Content |
|---|---|
| Data used | Basis switch: **ตรวจครบแล้ว (ร่าง)** = complete totals from the score centre (teacher-only draft) or **เผยแพร่แล้ว** = the live published snapshot. Pass mark in % (default 50, computed on the page only, never stored). |
| Coverage | "นำมาคำนวณ X จาก Y คน" plus a chip per excluded reason. Labels: ขาดสอบ, รอสอบเพิ่มเติม, รอสแกน, ผลสแกนรอตรวจทาน, รอกรอกคะแนนข้อเขียน, ข้อเขียนยังไม่ครบ, ต้องแก้ไข, ตรวจครบแล้วแต่ยังไม่เผยแพร่. Excluded students are **never counted as zero**. Small-sample warning under 30. |
| Summary | n, absent, mean, sample S.D., max, min, median; objective and written means. |
| Distribution | 10 equal bands of the full score, one hue, counts under every bar, tooltip on hover/focus. |
| Pass / rooms | Passed / not passed with percentages; per room: n / roster, absent, mean, S.D., max, min, pass %. |
| Objective items (per paper set) | Key, P, D, r, choice counts with upper/lower group counts, blank, multiple mark, flags and a verdict (ใช้ได้ / ควรพิจารณา / ควรปรับปรุง / ข้อมูลไม่พอ). KR-20 per set. Filter "only items to fix". |
| Written items | Mean, P (= mean / full marks), D, r per written question; Cronbach's alpha. |
| Methods | A collapsible section that states every formula and threshold below. |
| Export | CSV of aggregates only (no names, codes or ids). Logged through the existing `log_exam_score_export(exam, rows, 'analytics:<basis>')`. |

## 2. Data sources (no new tables)

All reads go through objects that already enforce "owner of the exam only":

| Source | Migration | Used for |
|---|---|---|
| `exam_score_center(exam)` | 0054 | roster, rooms, statuses, objective / written / total per student |
| `exam_scan_results` (status `confirmed`, `reviewed_detail`) | 0051/0052 | per-question outcome and the bubble(s) read, set label, key version |
| `exam_answer_key_versions` | 0050 | number of choices and label style per version |
| `exam_written_gradings` / `exam_written_scores` | 0053 | marks per written question |
| `exam_publication_detail(exam)` | 0056 | live published score per student |

Students have no policy on any of these. Nothing is written except one export-log row per export.

## 3. Methods (checked against independent reference values)

- Mean; **sample** S.D. (n−1) for display; median.
- Distribution: band = floor(score × 10 / full), the full score falls in the last band.
- Pass mark = ceil(full × % / 100).
- Upper / lower groups: 27 % of n (at least 1, at most n/2) by score; ties at the cut broken by student id
  (stated on the page).
- Objective items: ranking uses each student's **proportion correct over the items that count for them**,
  so a question voided for one student does not bias the ranking.
- **P** = correct / n. **D** = (mean of upper − mean of lower) / item full marks.
  **r** = corrected item–rest Pearson (item vs. the rest of the test without that item).
- **KR-20** (objective, 0/1) and **Cronbach's alpha** (written) use population variances.
- Distractors: share of each wrong choice, with upper / lower counts.

Thresholds: P < 0.20 very hard, P > 0.80 very easy; D < 0.20 low, D < 0 negative; a wrong choice chosen by
< 5 % is "not working" (only when the key is known); a wrong choice that the upper group picks at least
2 more times than the lower group is "attractive"; blank + multiple ≥ 20 % flagged.
Verdict "ควรปรับปรุง" = negative D, low D, or very hard.

Sample-size rules (so small groups are not over-interpreted):

| n | What is shown |
|---|---|
| < 10 | P and counts only; D, r, KR-20, alpha shown as "—" |
| 10–19 | indices shown, **no flags or verdicts** ("ข้อมูลไม่พอ") |
| < 30 | indices and verdicts with a small-sample warning |

Special cases: cancelled questions are dropped for everyone; a question voided for one student (full credit
or dropped) is left out for that student; if the key of a question differs between the key versions used,
its indices are not computed and it is flagged "เฉลยข้อนี้ต่างกันระหว่างฉบับที่ใช้ตรวจ".
Objective items are analysed as right / wrong even when the exam gives questions different marks (stated on the page).

**Published basis:** totals come from the live snapshot. Part means and item statistics use only students
whose current total still equals the published one; the page shows how many differ.

## 4. Tests

| Kind | File | Result |
|---|---|---|
| Statistics, known answers | `src/features/exam-studio/analytics/stats.test.ts` | 27/27 — reference values computed separately in Python (mean / S.D., KR-20 = alpha = 0.66712 on a 12×5 matrix, P / D / r per item, alpha 0.85095), edge cases: empty, one student, all equal, zero variance, thresholds |
| Model | `src/features/exam-studio/analytics/model.test.ts` | 17/17 — counting and exclusions, rooms, pass mark, sets A/B, cancelled, voided, key changed, published basis, empty exam, all-equal, CSV (no names, BOM, formula guard) |
| Integration + browser + security | `scripts/hermes-local-stack/exam-analytics-it.mjs` | 70/70 — fictional exam with 28 students in two rooms, sets A/B, written part; UI numbers compared to an independent computation; other teacher / student / signed-out cannot read any source; `my_exam_results` returns only the student's own published score; export logged; 1024 / 390 / 360 px without sideways scroll; scans, written scores, `sgs_scores`, `assignment_submissions` and notifications unchanged |

Regression of all earlier Studio and portal suites on `46b1a1e` passed (12 suites, see `HANDOFF.md` section 4).

An independent review checked the formulas and reference values and found three main issues (key changed across
versions, draft data mixed into the published basis, voided questions biasing the ranking) and several smaller
ones (distractor and flag thresholds on small groups); all are fixed and covered by tests.

## 5. Limits

- The pass mark is a page setting, not stored per exam.
- Ties at the 27 % cut are broken by id (deterministic, but arbitrary).
- No comparison across exams or terms; no PDF report (CSV only).
- Scan data in the tests is generated, not photographed. Accuracy on printed paper is Phase 11.12.
