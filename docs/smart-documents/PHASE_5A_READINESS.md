# Readiness before Phase 5A — Committee Builder

29 Nov 2569 · branch `feature/universal-smart-documents`

**Phase 5A has not been started.** Production untouched: no merge, no migration run or added, feature flags unchanged, no real document, staff data or font file in the repository.

## 1. Verdict

| Area | State |
|---|---|
| Document engine, commands, revisions, change sets | ✅ ready (Phase 1–3) |
| Staff Directory and Data Source Registry | ✅ ready; 0035 installed on Production |
| Native layouts for the five document types | ✅ built; **Word fidelity not yet confirmed** |
| Word typography fix | ✅ in the file (OOXML compared before/after); ⏳ **waiting for the owner to open the new files in Microsoft Word** |
| Automatic staff binding | ✅ ready |
| Order content parts (rationale / activity / objectives / legal basis) | ✅ ready |
| Rendering Service | 🟡 code, container definition and guide prepared; **not installed, image not built** |
| Template verification evidence (migration 0036) | 🟡 prepared, not installed |

**Fidelity is not claimed.** Everything was rendered with LibreOffice only; the previous round showed that LibreOffice can hide a Word problem.

## 2. What the Committee Builder can build on

| Need of the builder | Already there |
|---|---|
| Staff with position, คศ., วิทยฐานะ, unit, learning area | `staff` source of the registry; `applyPerson()` binds a pick into a document |
| Divisions and sub-divisions | `org_units` source (tree); the order schema nests `groups[].subs[]` |
| Roles and duties per person and per division | `role` on each member, `duties[]` per group and sub-group |
| Position as of the document's date | `staff` source accepts `asOf`; position history in 0035 |
| "Who is already in how many committees" | derivable from the document's own data (`staffId` is stored on every bound member) |
| Every change as a command, with history | the Document Command API; `apply_source` records the registry source |
| The page that results | `official-order` layout: numbering, aligned columns, switches for the position and คศ. columns |
| A non-drag alternative for mobile and keyboard | the existing list editor (add / move up / move down / remove) and the staff picker |

**Not needed for 5A:** a migration, a change to the Document Core, a new command type.

## 3. What 5A still has to add

1. A board view: staff on one side, divisions and sub-divisions on the other; drag and drop on desktop, with the list editor kept as the equal alternative.
2. Moving a person between divisions (`transfer_block_item` exists) and showing each person's load.
3. Standard duties per division offered from earlier orders (lookup, no LLM).
4. Checks while building: a division without a chair, a person twice in one division, a division without duties — the Phase 3 committee checks already compute these.

## 4. Open before 5A can be called done

| # | Item | Who |
|---|---|---|
| 1 | Open the attached .docx files in Microsoft Word: letter spacing, justified right edge, page breaks | Owner |
| 2 | Decide whether a short last word on its own line is acceptable, or whether a template should opt into `orphanControl` | Owner |
| 3 | Install the Rendering Service on the Oracle VPS (guide ready) and set `VITE_RENDER_SERVICE_URL` | Owner |
| 4 | TH SarabunPSK files for the VPS and a decision on fonts in teachers' browsers | Owner |
| 5 | A screen for a template's `x-style` settings (today they are template data) | Development — proposed as part of 5A or 4.3 |
| 6 | The school's real staff list and its own Word templates | School |
| 7 | Migration 0036 | Owner |

## 5. This round in numbers

| Check | Result |
|---|---|
| Layout / typography tests (`layouts/`) | 42 passed |
| Staff binding, form, directory, import, renderer client | 63 passed |
| Rendering Service (`services/render`) | 17 passed — configuration, file validation, authentication, queue, errors |
| Real conversions through the service code (outside Docker) | PDF with only TH SarabunPSK embedded; job directory removed; a non-docx refused |
| All five types exported from the real web page | 5 .docx + 5 .pdf, no page or console error |
| OOXML of the order, before → after | `thaiDistribute` 4 → 0 · invisible characters 170 → 0 · `w:lang th-TH` added · scale 100 % explicit · spacing and indent unchanged |

The whole-project suite was not re-run for this round, as instructed; CI runs it on push.
