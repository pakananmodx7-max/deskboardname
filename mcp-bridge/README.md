# teacher-agent-mcp-bridge

A **local** MCP (Model Context Protocol) stdio server that exposes the
already-deployed production `teacher-agent-tools` Supabase Edge
Function's 6 read tools and 6 safe write tools to an MCP client such as
Hermes.

It runs entirely on the teacher's own machine (this is what makes it a
"bridge," not a hosted service), talks to Supabase Auth to sign in as a
real teacher, and calls the Edge Function over plain HTTPS. It never
touches the database directly, never holds a `service_role` key, and
never adds or changes any business rule — every actual answer or write
(which classrooms this teacher owns, attendance rates, missing
submissions, creating an assignment, copying one, recording attendance)
comes from the Edge Function and the Row Level Security policies behind
it, exactly as it does for the real web app.

## Two modes

**Teacher-login mode (unchanged).** `SUPABASE_TEACHER_EMAIL` +
`SUPABASE_TEACHER_PASSWORD` (or a refresh token). To the server every call
is the teacher's own; a write tool writes directly. Keep it read-only: do
not rebuild an old build that shows five tools, and do not give the agent
that runs it any way to read this configuration (the password is in it).

**Token mode (Phase 6B.2).** The bridge holds its own connection token
instead of a login — bound on the server to one teacher and one Telegram
account, stored there only as a SHA-256, revocable from the Class N Hermes
page. A read runs as that teacher; a write becomes a request the teacher
approves in Class N. Needs the Phase 6B.1 Edge Functions and migration 0038
on the project.

```
SUPABASE_URL, SUPABASE_ANON_KEY   (the public key, as before)
CLASSN_AGENT_TELEGRAM_ID          the Telegram user id the code was made for
CLASSN_AGENT_TOKEN_FILE           where `link` wrote the token
CLASSN_BRIDGE_PROPOSALS=1         optional: also expose the six write tools, as proposals
CLASSN_BRIDGE_TOOLS=proposals     optional: ONLY the six write tools (as proposals) — to run next to
                                  another bridge that already provides the read tools
CLASSN_AGENT_TOKEN                alternative to the file: the token itself (e.g. an existing one)
```

The bridge refuses to start in token mode while any `SUPABASE_TEACHER_*`
variable is set.

```
node dist/index.js link CN-XXXXX-XXXXX --replace-existing-connection   # once
node dist/index.js probe                                               # no model, no change
```

`npm run package` builds `classn-bridge-<version>.tgz`: dist + production
dependencies, no configuration and no secret — for copying to a Linux host.

`link` replaces the Telegram account's current connection (one active
connection per account) — which stops any other bridge that uses it. See
docs/smart-documents/phase6/PHASE_6B2.md before running it.

## What this is not

- Not a new Supabase Edge Function, and it does not modify the deployed
  one.
- Not a database or RLS change.
- Not a place that reimplements any argument-validation or ownership
  rule. Every tool's argument shape is mirrored field-for-field from
  `supabase/functions/teacher-agent-tools/tools/{read,write}-tools.ts`,
  but the Edge Function remains the sole authority: a request this
  bridge's own zod schema let through can still be refused server-side
  (`invalid_arguments`, `forbidden`, `not_found`) exactly as if the
  bridge had forwarded it as-is — because that is exactly what happens.
- Not a place with a delete/destroy tool — none exists on the Edge
  Function, so none is exposed here.

## Tools exposed (12 total)

**Read (6)** — `list_classrooms`, `list_assignments`,
`get_missing_submissions`, `get_classroom_summary`, `get_student_summary`,
`get_classroom_submission_summary`.

**Write (6)** — `create_assignment`, `copy_assignment_to_classrooms`,
`mark_attendance_bulk`, `mark_submission_status`,
`mark_submission_status_bulk`, `set_assignment_scores_bulk`. Each of
these **mutates real production data** through the same production Edge
Function every read tool uses:

- Their MCP tool description is prefixed with
  `[WRITE — mutates production data]`, ahead of the exact upstream
  description, so an agent reading the tool list sees which tools can
  change data before ever calling one.
- Each carries standard MCP annotations (`readOnlyHint: false`,
  `destructiveHint: false` — nothing here can delete anything,
  `idempotentHint`) any MCP-aware client can use to decide whether to
  confirm with the user before calling one. `mark_attendance_bulk` and
  `mark_submission_status` are idempotent (both upsert); `create_assignment`
  and `copy_assignment_to_classrooms` are not (each call creates new rows).
- `mark_attendance_bulk` preserves the Edge Function's exact allowed
  status values (`present`, `late`, `leave`, `absent`) and its required
  `classroomId`/`date`/`updates` shape — nothing here invents a
  different vocabulary. `mark_submission_status` does the same for
  `assignment_submissions.status` (`not_submitted`, `submitted`, `late`,
  `missing` — the table's own CHECK constraint), taking only
  `assignmentId`/`studentId`/`status`.
- `mark_submission_status_bulk` sets status for up to 50
  `{ assignmentId, studentId, status }` pairs in ONE call — each pair
  goes through the exact same authorization/validation/upsert path as
  `mark_submission_status`, run once per pair server-side. Use it
  instead of many sequential `mark_submission_status` calls when
  updating several assignments and/or students at once (this is what it
  exists to prevent — an agent hitting model/tool-output limits after
  10-50 one-at-a-time calls). It returns only a compact summary
  (`requestedCount`/`changedCount`/`unchangedCount`/`failedCount` and a
  `failures[]` list naming which pairs failed and why) — never the full
  updated submission rows. One failing pair never blocks or rolls back
  the others.
- `set_assignment_scores_bulk` sets the score for up to 50
  `{ assignmentId, studentId, score }` pairs in ONE call — the SAME write
  path the KrunameClass web app's own ตรวจงานและคะแนน bulk grading bar
  uses (one shared server-side implementation, not a separate one for
  Hermes). `score` must be `>= 0` and `<= ` that assignment's own max
  score, enforced server-side since max score varies per assignment row;
  `0` is a valid, explicit score, never confused with "no score." An
  untouched `not_submitted` row is promoted to `submitted` the moment a
  score is recorded. Same compact result shape and same "one failing
  pair never blocks the others" guarantee as `mark_submission_status_bulk`.
- Ownership/authorization is still enforced entirely server-side: a
  classroom, assignment, subject, or student the calling teacher doesn't
  own (or, for `mark_submission_status`/`set_assignment_scores_bulk`, a
  student who isn't a member of the assignment's classroom on a
  first-ever write) is refused by the Edge Function's own RLS-scoped
  checks, not by anything in this bridge.

## How authentication works

The bridge signs in to Supabase Auth as one specific teacher account —
the same identity/authorization boundary the web app itself uses (Row
Level Security scoped to `auth.uid()`), never a `service_role` key. Pick
one of two credential modes:

- **Email + password** (`SUPABASE_TEACHER_EMAIL` / `SUPABASE_TEACHER_PASSWORD`)
  — simplest to set up; the bridge calls the same `signInWithPassword`
  the login page uses.
- **Refresh token** (`SUPABASE_TEACHER_REFRESH_TOKEN`) — avoids storing a
  plaintext password in the Hermes config. Obtain one once (e.g. by
  signing in through the browser app and reading `refresh_token` from
  the resulting Supabase session, or via `supabase.auth.signInWithPassword`
  in a one-off script) and store only that.

Whichever mode is used, the bridge:

- Refreshes the session automatically before it expires, and once more
  (forcing a fresh sign-in/refresh) if the Edge Function itself ever
  returns 401 — never more than that one retry, so a genuinely dead
  credential fails clearly instead of looping.
- Fails **fast** at startup with a clear, non-zero-exit error if the
  credential is missing or rejected — a broken config is visible
  immediately in Hermes, not just on first tool call.
- Never prints, logs, or returns the access token, refresh token, or
  password anywhere — not in error messages shown to the MCP client, not
  in the bridge's own stderr diagnostics. All stderr output is scrubbed
  of anything JWT-shaped as defense in depth on top of the fact that no
  code path ever passes a credential into a log call.
- If a `SUPABASE_SERVICE_ROLE_KEY` variable happens to be present in the
  environment (e.g. copy-pasted from the Edge Function's own `.env`),
  the bridge only checks that it's *present* to print a one-line warning
  that it's unused — its value is never read into any variable.

## Environment variables

| Variable | Required | Notes |
|---|---|---|
| `SUPABASE_URL` | yes | The project URL, e.g. `https://hmlcebcbfyhbmicdbnkr.supabase.co`. |
| `SUPABASE_ANON_KEY` | yes | The project's **public** anon/publishable key — the same one already shipped in the web app's browser bundle. Not a secret, but still project-specific. |
| `SUPABASE_TEACHER_EMAIL` + `SUPABASE_TEACHER_PASSWORD` | one of these two credential pairs | The teacher account the bridge signs in as. |
| `SUPABASE_TEACHER_REFRESH_TOKEN` | | Alternative to the email/password pair — see above. |

Never set `SUPABASE_SERVICE_ROLE_KEY` here.

## Building and running locally (Windows or otherwise)

```bash
cd mcp-bridge
npm install
npm run build
```

This produces `dist/index.js`, a plain Node ESM script. Run it directly
with `node`:

```powershell
node C:\path\to\deskboardname\mcp-bridge\dist\index.js
```

Using `node <script>.js` explicitly (rather than relying on the file's
shebang or an npm-installed `.cmd` shim) is the most portable way to run
it from Hermes on Windows — no shell, no PATH assumptions, just Node.

## Hermes `config.yaml` — `mcp_servers` block

Hermes spawns stdio MCP servers as `command` + `args`, with `env` for
the process's environment variables — the same shape most MCP-compatible
clients use. Add an entry like this:

```yaml
mcp_servers:
  teacher-agent-tools:
    command: node
    args:
      - "C:\\path\\to\\deskboardname\\mcp-bridge\\dist\\index.js"
    env:
      SUPABASE_URL: "https://hmlcebcbfyhbmicdbnkr.supabase.co"
      SUPABASE_ANON_KEY: "<the project's public anon/publishable key>"
      SUPABASE_TEACHER_EMAIL: "teacher@example.com"
      SUPABASE_TEACHER_PASSWORD: "<the teacher's password>"
```

or, using a refresh token instead of a password:

```yaml
mcp_servers:
  teacher-agent-tools:
    command: node
    args:
      - "C:\\path\\to\\deskboardname\\mcp-bridge\\dist\\index.js"
    env:
      SUPABASE_URL: "https://hmlcebcbfyhbmicdbnkr.supabase.co"
      SUPABASE_ANON_KEY: "<the project's public anon/publishable key>"
      SUPABASE_TEACHER_REFRESH_TOKEN: "<a refresh token obtained once via login>"
```

**This shape (`command`/`args`/`env` under `mcp_servers`) is the
standard MCP stdio-server configuration convention used by most
MCP-compatible clients (e.g. Claude Desktop's equivalent `mcpServers`
block) and matches the terminology in the task this bridge was built
for. It has not been verified against Hermes v0.21.2's own schema from
inside this environment — this sandbox has no network access to Hermes
or its documentation. Please confirm the exact key names against
Hermes's own docs/config validation before relying on this verbatim.**

Whatever file holds this block sits on the teacher's own Windows
machine and contains a real credential (a password or refresh token) —
treat it like any other secret file: restrict its file permissions and
never commit it to a repository.

## Development

```bash
npm run typecheck   # tsc --noEmit
npm test            # vitest run
npm run build       # tsc -p tsconfig.json -> dist/
```

This package is intentionally separate from the main `deskboardname`
Vite app — its own `package.json`, `tsconfig.json`, and
`vitest.config.ts`, excluded from the root project's own test run (see
the root `vitest.config.ts`'s `test.exclude`). It has its own
`node_modules`, installed independently.
