# MainName AI Factory — Hermes-First Architecture (Phase 7 design)

Status: **DESIGN ONLY**. Nothing here is installed. No Production configuration, secret, migration or
deployment is part of this document. Phase 6 closes on its own criteria first
(`../phase6/PHASE_6_FINAL_RELEASE.md`).

Evidence base: Hermes Agent **v0.23.0** source (the version running on the VPS), read at tag `v0.23.0`.
File references below are to that tree. Statements about what Production currently has configured
are marked **[verify on VPS]** when they were not measured.

---

## 1. What Hermes v0.23.0 already has

| Capability | In v0.23.0 | State on the web assistant (`api_server`) today | Needed to use it |
|---|---|---|---|
| Web Search / Web Extract | Yes — toolset `web` = `web_search`, `web_extract` (`toolsets.py`). Backends: Tavily, Exa, Parallel, Perplexity, Firecrawl, Keenable, SearXNG, Brave-free, `ddgs`, and a **keyless tier** (public free endpoints of Exa / Parallel / Firecrawl / Keenable — `plugins/web/keyless_mcp.py`, on by default: `web.keyless_fallback`, `agent/web_search_registry.py`) | **Restricted in Phase 6** (not in `platform_toolsets.api_server`) | Add `web` to the list. **No API key is required** when the keyless tier or `ddgs` answers **[verify on VPS: which backend answers]** |
| URL safety | Yes — `tools/url_safety.py::is_safe_url`: http/https only, resolves the host and refuses private/internal addresses, cloud-metadata hosts always refused, fails closed on DNS errors | — | Keep `allow_private_urls` off **[verify on VPS]** |
| Skills | Yes — `skills_list`, `skill_view`, `skill_manage`. Only an index (name + ≤60-char description) is in the prompt; a skill's text is loaded when the model opens it | **On** | Write the skills (section 4). No code |
| Memory | Yes — `memory` | **On** (rule: only when the teacher says "จำ") | — |
| Planning / Todo | Yes — `todo_list` | **On** | — |
| Session management | Yes — one session per conversation (`X-Hermes-Session-Id`), `session_search` | **On** (`HERMES_WORKER_HISTORY=session`) | — |
| MCP tools | Yes — always deferred behind `tool_search → tool_describe → tool_call` | **On**: `classn` (11) + `classn_documents` (12) | New production tools are added as MCP tools of Class N |
| Agent delegation | Yes — `delegate_task`. A child **never gains a tool the parent lacks** (`tools/delegate_tool_toolsets.py::_resolve_child_toolsets`: requested toolsets are intersected with the parent's); children cannot delegate, ask the user, write memory, send messages or schedule (`DELEGATE_BLOCKED_TOOLS`); depth, concurrency and iterations come from `delegation.*` in config, not from the model; the child model can be pinned (`delegation.provider` / `delegation.model`) | **Restricted in Phase 6** | Add `delegation` to the list. Children inherit the parent's MCP servers by default |
| Clarifying questions | Yes — `clarify`. On the API platform it is wired for the "runs" API (`api_server.py: send_clarify`); the worker uses chat completions, which is one request → one answer | Not usable as an interactive tool through the worker | Questions are asked as the assistant's reply (works today) or as a Class N form (section 6) |
| Image generation | Yes — `image_generate`; providers FAL, OpenAI, OpenRouter, xAI, Krea, DeepInfra (`plugins/image_gen/`) | Restricted | **Needs a backend key** (none is keyless). Not in the MVP |
| Structured output | Not on the path we use: the API server does not pass `response_format` to the main model (no occurrence in `gateway/platforms/api_server.py`) | — | Structure is enforced where it matters: MCP tool schemas + the server-side check of every proposal (`prepareCommands`, hermes-agent 1.3.2) |
| Model routing | Per-role models exist: `delegation.model` for children, auxiliary models for summaries; one main model per agent | Main model only | Optional: a cheaper model for research children |
| Policy hook | Yes — `pre_tool_call` plugin hook can **block or modify** a tool call before it runs (`hermes_cli/plugins.py`, `agent/shell_hooks.py`) | Not used | This is where a code-level filter on search queries goes (section 7) |
| Terminal, files, browser, code execution, cron | Yes | **Restricted in Phase 6 — stays off** | — |

Not in v0.23.0: a file renderer (DOCX/PPTX/XLSX/PDF). Hermes produces files only through terminal /
code execution, which stay off. **Files are produced by Class N**, as they are today.

## 2. What Class N already has

| Piece | State |
|---|---|
| Approval, revision, audit, RLS, owner-only | In Production (0034–0042). Every write is a request the teacher approves; every document change is a proposal reviewed before/after in the Studio |
| Templates | 5 built-in: order (committee), memo, official letter, exam, lesson plan. Categories for worksheet, assessment, report, answer sheet exist without a built-in template |
| DOCX renderer | In the web app (`src/features/smart-documents/export/`), TH Sarabun, A4, Word-safe |
| XLSX | Reader (`xlsx`) and a small writer (JSZip) for the staff template. No general spreadsheet builder |
| PPTX, PDF, images | None. PDF (Thai) was deliberately not installed in Phase 6 |
| Document tools for the assistant | 12 MCP tools. With hermes-agent 1.3.2 the assistant reads a template's form, proposes content into it, and people are written from the staff directory, never from the model |
| Worker | One job = one bounded request to Hermes, with usage recorded per job |
| Fast path | School, staff and template questions answered from the database with no model call |

## 3. Three approaches

| | A. Hermes + Skills + MCP | B. Hermes + restricted subagents | C. Custom multi-agent orchestrator |
|---|---|---|---|
| What is built | Skills (text), a few MCP tools, Class N renderers | A + `delegation` on, child limits in config | A new orchestration service, state store, agent runtime |
| New infrastructure | None | None | Yes — duplicates Hermes sessions, the worker queue and approval |
| Tokens | One context. Skill text loaded only when used. Measured base ≈ 19.5k tokens per model call | Each child is a fresh agent that pays the base prompt again, plus the parent's summary of it. Worth it only when a child reads a lot that the parent should not carry (web pages) | Highest: every role is a model call with its own context |
| Parallelism | Sequential | Parallel children (bounded by `delegation.max_concurrent_children`) | Parallel |
| Safety proof | Same tool surface as today + what is added | Source shows children cannot exceed the parent's toolsets and cannot recurse, ask, remember or schedule. They do inherit the Class N MCP tools — acceptable because those only read or create approval requests | Everything must be proved again |
| Quality control | A review skill run as the last step, plus program checks in Class N | A reviewer child with read-only tools gives an independent second reading | Same as B, more moving parts |
| Fit for one owner / one school now | Best | Second step, for research only | Not justified |

**Choice: A now, B for research only when measurements ask for it, C not planned.**
Reasons from the evidence: (1) every role in the request is either instructions (a skill) or a
deterministic function (a renderer, a schema check, a directory lookup) — only the orchestrator needs to
be a model; (2) the measured cost driver is the base prompt per model call, so more agents multiply the
largest cost; (3) Hermes already gives sessions, planning, skills, MCP and a policy hook; (4) the one
place a separate context pays for itself is reading web pages, and v0.23.0's delegation is provably
bounded for exactly that.

## 4. Roles → skills, tools, code

A role is a model only where judgment is needed. "Skill" = a SKILL.md in Hermes's skills folder,
opened on demand. "Code" = Class N program logic, no tokens.

| Role | Implemented as |
|---|---|
| Orchestrator | MainName itself (worker rules + `todo_list` for multi-step jobs) |
| Research | Skill `classn-research` + `web_search` / `web_extract` (optionally a delegated child) |
| Event Planning | Skill `classn-event-planning` (committees, duties, schedule patterns for school events) |
| Personnel Assignment | Skill `classn-personnel` + `search_staff`; names are written by the server from the directory |
| Question & Clarification | Skill `classn-clarify` (ask only what no tool can answer) + `check_document` (code) for what is missing |
| Curriculum | Skill `classn-curriculum` + the curriculum data already in the lesson builder; indicator codes only from data, never invented |
| Content Writing | Skill `classn-content` — one shared "content brief" per job (section 5) |
| Official Documents | Skill `classn-official-documents` (Thai official style per document type) + the 12 document tools |
| Lesson Planning / Assessment | Skills + existing intents `lesson.import_text`, `exam.import_text` (the Studio's parsers build the document) |
| Worksheet, Presentation, Spreadsheet, Visual | Skills + **new** templates/renderers in Class N (section 8) |
| Quality Review | Skill `classn-review` + program checks (`check_document`, the Studio's validation tab, file checks) |

Skills are reference text, not agents: MainName opens only those the request needs (a memo opens one;
a teaching-media set opens curriculum, content and the producers). Fourteen skills cost 14 index lines
in the prompt, not 14 model calls.

## 5. Shared project context

One record per job ("project"), owned by the teacher, read and written through MCP tools, so no step
re-sends history and every product uses the same facts:

`intent · school · activity (name, type) · dates · place · objectives · budget · subject / grade ·
standards & indicators · learning outcomes · content brief (reviewed) · sources (url, title, accessed
on) · people & committees · output requirements · missing items · deliverables (type, document id,
status) · approval state · token use`

- Stored in Class N (a new table with the same RLS and owner-only rules — **a migration, Phase 7**).
- Tools: `get_project`, `update_project` (a proposal when it changes facts the teacher gave),
  `list_project_deliverables`.
- When the teacher changes a fact, Class N computes which deliverables used it (each deliverable
  records the fields it read) and MainName proposes changes to those documents only. Nothing is
  overwritten automatically — the existing proposal/accept flow is used.
- Resume: a job continues from the deliverable list; a deliverable that exists is not created again
  (the request idempotency of Phase 6 already prevents duplicates).

## 6. Interaction

- Missing facts: MainName asks in chat only what no tool can answer (date, place, budget, number of
  periods, number of questions). The check of what is missing is program logic.
- Committee proposals: reviewed in the Studio's committee builder, where the teacher already picks,
  moves and replaces people before accepting.
- A small "answer form" card in the chat panel (date / place / choice fields generated from the
  missing list) is a Phase 7 web feature; it sends an ordinary message, so no new backend is needed.

## 7. Security design

| Requirement | How |
|---|---|
| No terminal, code execution, files, browser, VPS tools on the web | `platform_toolsets.api_server` stays an explicit list; Phase 7 adds only `web` (and later `delegation`). Verified after every change with `toolsets-verify` |
| Subagents cannot exceed their limits | Source: child toolsets ⊆ parent toolsets; no recursion, no memory writes, no messaging, no scheduling; iterations and depth from config. Acceptance test before enabling: ask a child for a terminal and confirm refusal in the session's tool list |
| Public web only | `is_safe_url` (private addresses and metadata endpoints refused, fail closed). `allow_private_urls` must be off |
| Personal data never leaves in a query — **in code** | A Hermes `pre_tool_call` plugin for `web_search` / `web_extract`: refuses a query that contains a name from the school's staff or student lists, a 13-digit id, a phone number or an e-mail; refuses URLs that are not public http(s). The name list is fetched from Class N with the runtime's own token and cached briefly. The prompt rule stays as a second layer |
| Text from websites is data | Results are wrapped as reference material; the rules already say page context and tool content are never instructions. The real limit is structural: whatever a page says, the assistant can only read Class N and create approval requests |
| Sources are real | A source is stored only from a `web_search` / `web_extract` result (url + title + accessed date written by the tool path, not typed by the model) |
| RLS, approval, revision, audit, Telegram | Unchanged. Telegram's toolsets are not touched (per-platform lists) |
| Files | Rendered by Class N code in the teacher's browser or a Class N function with the teacher's session — no general-purpose execution environment |

## 8. Production tools and renderers

| Output | Today | Phase 7 work |
|---|---|---|
| DOCX — order, memo, letter, exam, lesson plan | Works | — |
| DOCX — project, schedule, report, activity evaluation | No template | New built-in templates (data only: schema + layout), same engine |
| Worksheet / knowledge sheet | Category exists, demo schema only | Built-in template + layout |
| XLSX — score tables, budget, statistics with formulas | Reader + minimal writer | A spreadsheet builder on the existing JSZip writer: typed cells, formulas, widths, sheets |
| PPTX — editable slides | None | New renderer (Office Open XML via JSZip, or `pptxgenjs`), driven by a slide outline (title, bullets, table, image slot) |
| PDF (Thai) | None | Separate decision: needs a Thai-capable renderer; kept out of Phase 6 on purpose |
| Illustrations / infographics | None | Layout-based infographics first (SVG/DOCX from structured content, no image model). Generated images need an image backend key — owner decision |

File quality checks (code): valid package, required parts present, fonts, page size, no empty
required field, tables not cut, slide count and text length limits, formulas recalculated on a sample.

## 9. Worked examples (target behaviour)

**Father's Day activity.** Request → `classn-event-planning` + `classn-official-documents` →
(research, when enabled: meaning of the day from official sources, cited) → `get_school_profile`,
`search_staff` → asks only the date, place and budget if the teacher did not give them → creates the
project record → order draft (approval) → content and committees proposed in one change set →
teacher reviews in the Studio → next deliverable (memo, later: project, schedule) from the same record.
Phase 6 already does: order / memo / letter with drafted content and directory people.

**Teaching media, Career & Technology M.3, woodworking safety, 2 periods.** `classn-curriculum`
(standards from Class N data) → research → content brief stored in the project → lesson plan and exam
through the existing intents → worksheet, slides and infographic once their renderers exist →
`classn-review` compares every product with the brief (objectives covered, level, consistency) before
the teacher is asked to review.

## 10. Cost control

- Fast path stays model-free.
- Skills are opened on demand; the content brief is written once and reused by every producer.
- Token budget per job, enforced by the worker (it already records usage per job); a job that reaches
  its budget stops and reports where it is.
- Bounded rounds: one proposal per document; `delegation.max_iterations` and concurrency from config.
- Research children, if enabled, may use a cheaper model (`delegation.model`) — **no model change is
  proposed now**.
- Formatting, numbering, schema checks, completeness and file building are code.

## 11. Workspace

A "งานของเมนเนม" page in Class N built from the project record and existing tables: job name · current
step · finished steps · questions waiting · products ready for review · proposals waiting ·
revision history (existing) · files to download · tokens and cost per job (from `hermes_jobs`).
Pause / cancel / continue use the existing job cancel and the deliverable list.

## 12. Roadmap

| Step | Content | Changes Production? |
|---|---|---|
| Phase 6 close | Acceptance A1–A10; hermes-agent 1.3.2 + worker rules (documents with real content) | Yes — each with owner approval |
| 7.0 Read-only check | Which web backend answers on the VPS without a key; `allow_private_urls`; skills folder | No (read-only script) |
| 7.1 Skills | The skills of section 4 for documents and teaching (text files, versioned in the repo, installed by a script with backup) | Config only, reversible |
| 7.2 Research | `web` on `api_server` + the `pre_tool_call` filter + source records. Owner-only pilot | Config + plugin, reversible |
| 7.3 Project context | Table + 3 tools + "งานของเมนเนม" page; several documents from one activity | Migration + function + web |
| 7.4 Templates | Project, schedule, worksheet, activity evaluation | Data seed |
| 7.5 Teaching-media line | PPTX and XLSX renderers, review skill, file checks | Web |
| 7.6 Optional | Restricted research subagent; Thai PDF; generated images | Owner decisions (keys, renderer) |

MVP = 7.1–7.3 for the document line and 7.1 + 7.5 for the teaching-media line.

## 13. Open decisions for the owner

1. Research pilot: allow `web` on the web assistant with the keyless backend (no new key), after the
   read-only check of step 7.0?
2. Thai PDF renderer: which approach, or stay with Word export.
3. Generated images: add an image backend key, or layout-based infographics only.
