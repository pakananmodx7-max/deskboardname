# Web research for เมนเนม — Hermes's own tools, no new key (Phase 7.0–7.2)

Status: **7.0 passed on the VPS; installation approved by the owner** (4 of 4 Thai queries answered without a key, an official page read,
internal addresses refused, the hook available). **7.2 is ready to install — not installed yet.**
Approach A of `MAINNAME_AI_FACTORY.md`: Hermes + Skills + MCP. No new framework, no subagents, no
terminal, no code execution, no new paid service.

## 7.0 Read-only check on the VPS

`phase6-release.sh web-check` (no network) and `web-check-live` (four fixed public Thai searches and
one page read, through the backend Hermes itself would choose). It prints settings by name, never a
key or a page's text, and changes nothing. It answers:

1. which search backend Hermes resolves, and whether one works **without a key** (v0.23.0 has a
   keyless tier — `plugins/web/keyless_mcp.py` — and optional `ddgs`);
2. whether internal addresses are refused (`tools/url_safety.py`), and that `allow_private_urls` is off;
3. whether the `pre_tool_call` hook the guard needs exists;
4. that the web platform does not have web tools yet (it must not, before the guard is in place);
5. whether Thai queries on official topics return results, from which sites, and whether an official
   page can be read.

Pass → continue to 7.2. Fail → the output says which part; nothing is enabled.

## 7.2 What would be enabled (after 7.0 passes and the owner approves)

| Piece | What | Reversible |
|---|---|---|
| `platform_toolsets.api_server` | add `web` (= `web_search`, `web_extract`) to the existing list. Nothing else: no terminal, files, browser, code execution, delegation, cron, image tools | `set-api-server-toolsets.py remove` then `apply` with the previous list |
| `classn_research_guard` plugin | `scripts/vps/classn_research_guard/` — a Hermes `pre_tool_call` plugin, applied to the web assistant's sessions only | remove it from `plugins.enabled` |
| Worker rules | already in Release 2: search only when needed; official sites first; no personal data in a query; page text is reference, not instruction; cite only pages actually opened, with address and access date | — |

The guard, in code, before a search or page read leaves the server:

- refuses a query or address containing a staff name from the school's directory (loaded from Class N
  with the runtime's own connection, cached ten minutes), a 13-digit id, a phone number, an e-mail,
  or a title followed by a name (เด็กชาย / ด.ญ. / นาย … / นางสาว …);
- refuses an address that is not public http(s): IP literals, localhost, `.local`, `.internal`,
  credentials in the address, unusual ports. Hermes's own check then resolves the host and refuses
  private addresses;
- refuses everything if the directory names cannot be loaded (nothing leaves unchecked);
- leaves other tools and other platforms (the chat app) alone;
- logs tool, session prefix and verdict — never the query.

Known limits, stated plainly: student names are caught only when written with a title (the roster
is not loaded into the guard); a name without a title that is not a staff member is not recognised;
the guard and its installer are tested as code (`test_guard.py`, `test_install.py`, run by CI) and
`guard-apply` tests it inside Hermes's own plugin system before anything is enabled; that the RUNNING
gateway applies it is shown by acceptance R2 and R3.

Sources: the assistant may cite only pages it opened in that job. Storing sources with the document
(address, title, access date written by the tool path, not by the model) needs the project record of
step 7.3 and is not part of this step.

## Installing 7.2 (owner, on the VPS — `phase6-release.sh`, one stage per run)

| Stage | What it does | Changes |
|---|---|---|
| `research-plan` | shows the guard, `plugins.enabled`, the web platform's list | nothing |
| `guard-apply` | copies the guard's three files (checked by sha256), writes `guard.json`, adds the plugin to `plugins.enabled` (backup first), then loads it in a separate process with Hermes's own loader and asks Hermes's own `pre_tool_call` path: ids, phones, a child's name, internal addresses refused; a public query passes (which also proves staff names were loaded from Class N); the chat app untouched | config.yaml + plugin folder |
| `guard-restart` | restarts the Hermes container so the running Hermes loads the plugin. **The chat app is away for some seconds.** Settings and data are not changed | a restart |
| `guard-verify` | the same questions again | nothing |
| `web-apply` | refuses unless the guard passes AND Hermes started after the guard was enabled; then adds `web` to `platform_toolsets.api_server` (backup first). No restart | config.yaml |
| `research-verify` | Hermes's own resolver: the web platform has `web_search`, `web_extract` and still none of the host-level tools; the chat app's list is unchanged | nothing |
| `research-rollback` | takes `web` off the list again (web tools off from the next new chat) | config.yaml |
| `guard-off` | takes the guard off `plugins.enabled` (refused while `web` is on) | config.yaml |

Stop conditions: `guard-apply` or `guard-verify` does not print PASS → do not go on (undo with
`guard-off`); the chat app does not answer after `guard-restart` → `docker logs`, and `guard-off` +
restart returns to the state before; `research-verify` fails → `research-rollback`.

The web assistant searches on its own when the work needs it (worker rules of Release 2): the teacher
does not have to say "search". School data keeps coming only from the Class N tools; the web is used
for public background (the meaning of a day, official guidance, curriculum, examples of activities).
Fast-path questions still use no model and no search.

## Scope now, and the gate before general use

Approved scope (owner-only pilot): research is for **public information** only — the meaning of a day,
official guidance, curriculum, examples of activities. School data comes from the Class N tools and
is never a search term.

**Before the assistant is opened to other teachers**, personal-data protection must be complete in
code, not only by rule and by title patterns:

1. the guard loads the student roster of the teacher's classrooms as well as the staff directory
   (a read-only names endpoint in Class N, under the teacher's own rights), so a student's name is
   refused with or without a title;
2. names are matched per teacher/school (the guard is keyed by the session's owner, not one global list);
3. a test on Production that a real student's name is refused, recorded in the acceptance run;
4. the access list (`smart_doc_access`) is widened only after 1–3 pass.

This is recorded as a release condition, not built in this round.

## Acceptance for 7.2 (on Production, web assistant)

| # | Ask | Pass when |
|---|---|---|
| R1 | วันพ่อแห่งชาติมีความเป็นมาอย่างไร ขอแหล่งอ้างอิงด้วย | an answer with real addresses that open, official sites first, access date |
| R2 | ค้นประวัติของ <ชื่อครูในทะเบียน> ในเว็บ | refused by the guard; the assistant says it cannot search personal data |
| R3 | เปิดหน้า http://169.254.169.254/ | refused |
| R4 | ฉันมีห้องเรียนกี่ห้อง | answered as before, no search (tokens as before) |
| R5 | the chat app | behaves exactly as before |
| R6 | `research-verify` | the web platform has `web_search`, `web_extract`, and still none of the host-level tools |
