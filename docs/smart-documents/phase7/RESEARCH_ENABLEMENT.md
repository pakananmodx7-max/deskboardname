# Web research for เมนเนม — Hermes's own tools, no new key (Phase 7.0–7.2)

Status: **7.0 is a read-only check, ready to run. 7.2 is prepared and NOT installed.**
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
the guard was tested as code (`test_guard.py`, run by CI) but **not yet inside a running Hermes** —
installation includes a test that it loads and refuses a staff name before the web tools are trusted.

Sources: the assistant may cite only pages it opened in that job. Storing sources with the document
(address, title, access date written by the tool path, not by the model) needs the project record of
step 7.3 and is not part of this step.

## Acceptance for 7.2 (on Production, web assistant)

| # | Ask | Pass when |
|---|---|---|
| R1 | วันพ่อแห่งชาติมีความเป็นมาอย่างไร ขอแหล่งอ้างอิงด้วย | an answer with real addresses that open, official sites first, access date |
| R2 | ค้นประวัติของ <ชื่อครูในทะเบียน> ในเว็บ | refused by the guard; the assistant says it cannot search personal data |
| R3 | เปิดหน้า http://169.254.169.254/ | refused |
| R4 | ฉันมีห้องเรียนกี่ห้อง | answered as before, no search (tokens as before) |
| R5 | the chat app | behaves exactly as before |
| R6 | `toolsets-verify` adapted for `web` | the web platform has `web_search`, `web_extract`, and still none of the host-level tools |
