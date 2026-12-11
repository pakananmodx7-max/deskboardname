# Smart Exam Studio — Phase 11.3: Written Exam Designer

Branch `feature/smart-exam-studio`. **Not deployed. Migration 0049 has not been run on Production.**
Printing on paper and scanning are **NOT TESTED** (no printer or camera in the build environment).

## What it is

A document builder inside Exam Studio (`/teacher/exams/paper`, reached from the second tab of
"ออกแบบกระดาษคำตอบ") for the written part of an exam. One document prints in two forms:

| Form (`kind`) | Prints |
|---|---|
| `exam` — ข้อสอบพร้อมพื้นที่เขียนตอบ | question text, marks, answer space, teacher's mark box |
| `answer` — กระดาษคำตอบอัตนัย | the same numbers, marks and answer space, without the question text |

Teachers never have to type objective questions; a written document may also be only answer space.

## Files

| File | Role |
|---|---|
| `src/features/exam-studio/written/model.ts` | document schema `classn-written/1`, normalisation of untrusted JSON, numbering, score checks, edit operations |
| `…/written/layout.ts` | the one layout engine: pages of drawing primitives in millimetres + answer/score regions per question |
| `…/written/fonts.ts`, `written-assets.ts` | the six shipped font files (Sarabun ×4, Noto Sans Thai ×2, SIL OFL); the same bytes measure text, are registered for the screen, and are embedded in the PDF |
| `…/written/render-pdf.ts` | PDF from the primitives (vector, real page sizes, only the used fonts embedded) |
| `…/written/sheet-code.ts` | QR payload `SEW1:` + 20-hex code + 2-digit page |
| `…/written/written-canvas.tsx` | the paper on screen (SVG in mm), selection, drag, resize handles, guides |
| `…/written/written-editor.tsx`, `written-props.tsx` | toolbar, toolbox, properties, page setup, checks, autosave, export |
| `src/pages/teacher/exams/exam-written-page.tsx` | library: documents, templates, archive |
| `src/services/exam-written-service.ts` | reads (RLS) and the four RPCs; private picture upload/download |
| `supabase/migrations/0049_exam_written_docs.sql` | tables, RLS, functions, private bucket |
| `scripts/hermes-local-stack/exam-written-it.mjs` | database, security, storage, PDF raster and browser checks |

No new dependency: `@cantoo/pdf-lib`, `fontkit`, `qrcode`, `jsqr` were already in the project.
TH Sarabun PSK is **not** offered: no licensed font file is in the repository.

## Document schema (`classn-written/1`)

```jsonc
{
  "schema": "classn-written/1",
  "kind": "exam",                       // or "answer"
  "title": "…",
  "page": { "size": "a4", "orientation": "portrait",          // a4 | a5, portrait | landscape
            "margin": { "top": 15, "right": 15, "bottom": 15, "left": 15 },   // mm, at least 10
            "header": "", "footer": "", "pageNumbers": true,
            "studentStrip": true, "qr": true, "font": "sarabun", "fontSize": 14 },
  "startNumber": 1,
  "blocks": [
    { "id": "b_…", "type": "heading", "x": 0, "w": 0, "gap": 4, "text": "…", "level": 1, "align": "center" },
    { "id": "b_…", "type": "question", "x": 0, "w": 0, "gap": 5,
      "qid": "q_…",            // stable identity: never changes on move, resize or renumber
      "number": null,          // null = numbered in order from startNumber
      "text": "…", "note": "", "score": 5,
      "subs": [ { "id": "s_…", "text": "…", "score": 2 } ],
      "answer": "lines",       // lines | box | none
      "answerHeight": 40, "lineGap": 8,
      "scoreCell": true,       // teacher's mark box, apart from the student's writing space
      "rubric": "" }           // grading reference: never printed
  ]
}
```

Block types: `text, heading, instructions, question, lines, box, table, image, map, drawing, score,
signature, divider, break`. Every block has `x` (mm from the left margin), `w` (mm; 0 = to the right
margin) and `gap` (mm above). Blocks flow down the page and break onto new pages automatically;
ruled-line blocks may split across pages; a block taller than a page is reported as an error.
A full example is produced by the sample generator (`template-example.json`).

Kept apart for the grading phase (11.7): question content (`text/note/subs`), maximum score
(`score`), grading reference (`rubric`), answer area and mark box (`layout_map` regions keyed by
`qid`), the student's paper (`exam_written_sheets`), and — later — teacher annotations.

## Page furniture and QR

- Corner marks 4 mm, 5 mm from each edge; QR 16 mm (version 2, EC level Q) top right, on every page.
- QR content: `SEW1:<20 hex code><page 01–99>`. The code is random and opaque; name, student code
  and room are only in the database. Every page of one student's paper carries the same code.
- Preview files use the code `00000000000000000000` and print "ตัวอย่าง — ห้ามใช้สอบ".

## Database (0049, additive, one transaction, re-runnable; needs 0047 and 0048)

```
exam_sessions ─1──<─ exam_written_docs ─1──<─ exam_written_doc_versions ─1──<─ exam_written_sheets
  (0047)             draft (autosaved)        content, checksum,                code, student, room,
                     exam_id null = template  question_map, layout_map,         status active|void
                                              page_count
storage bucket exam-assets (private): <owner uid>/<doc id>/<file>.png|jpg, 2 MB, PNG/JPEG
```

- All three tables: RLS on, **owner-only SELECT**, no write privilege for `authenticated`.
- `save_exam_written_doc` — teacher/admin only; schema, size (600 kB) and block count (300) checked;
  pictures must be in the caller's own folder; a stale copy is refused (`P0002`), not merged.
- `publish_exam_written_doc` — for an exam document: every question scored, question count and
  total equal to the exam's written section. Identical content = no new version. A version with
  issued papers is never changed; the next publish makes a new version.
- `issue_exam_written_sheets` — rooms and students must belong to the exam; a reprint keeps the
  code; a paper from an older version is voided (`replaced`), never deleted; one valid paper per
  (document, student).
- Writes **no score and no notification**. Publication of scores stays in Phase 11.10.

Install order on Production (when approved): **0047 → 0048 → 0049**, each with its
`docs/smart-exam-studio/sql/00NN_precheck.sql` before and `00NN_postcheck.sql` after.

## Security review

| Requirement | How it is met | Checked by |
|---|---|---|
| Existing sign-in and roles | RPCs check `auth.uid()` and teacher/admin role | it: student/visitor refused |
| Teacher sees only own documents | owner-only RLS | it: other teacher reads 0 rows, direct URL shows nothing |
| Exam documents private, draft unreadable by students | no student policy at all | it: student reads 0 rows, turned away from the route |
| Private storage, type and size | private bucket, 2 MB, PNG/JPEG; client also checks the file's first bytes | it: wrong type, oversize, other folder, public URL, signed URL |
| XSS | documents are data; the paper is SVG text nodes, never HTML; JSON is normalised on read | unit tests |
| IDOR | every function resolves ownership from the row, not from the caller's input | it |
| No personal data in the QR | opaque code + page only | it |
| No service_role key in the client | only the anon key is used | code review |

## Verification

- Unit: `npx vitest run src/features/exam-studio/written` — 22 tests (sizes, wrapping, margins,
  page breaks, regions, PDF sizes, embedded fonts, rasterised QR/marks/areas).
- Integration + browser: `node scripts/hermes-local-stack/exam-written-it.mjs` — 142 checks.
- Sample PDFs: `WRITTEN_SAMPLES_DIR=<dir> npx vitest run src/features/exam-studio/written -t "sample set"`.

## Known limits

- Printing and scanning on real paper: NOT TESTED. Print at 100 % (Actual size).
- Layout is a flow (top to bottom) with indent and width per block, not free placement of
  overlapping objects; this keeps the answer regions unambiguous for grading.
- Multi-select supports move, duplicate, delete and align; resizing is one block at a time.
- Rich text is per block (bold/italic/underline/size/colour for the whole block), not per word.
- Pictures: PNG/JPEG up to 2 MB, uploaded per document; there is no shared picture library yet.
  Pictures of deleted blocks stay in the teacher's private folder (no automatic clean-up yet).
- Noto Sans Thai has no italic file; its italic is drawn by slanting.
- Safari and real phones: NOT TESTED (Chromium desktop and phone emulation only).
- Time to build very large print runs (hundreds of multi-page papers) on slow devices: not measured.
