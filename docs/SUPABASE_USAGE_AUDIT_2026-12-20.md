# Supabase Usage Audit — ClassN
Date: 2026-12-20
Repository: pakananmodx7-max/deskboardname
Audit branch: fix/classn-supabase-usage-audit
Scope: read-only source and dashboard evidence review. No Production changes.

## Executive summary

The organization dashboard showed:
- Edge Function Invocations: 654,617 / 500,000 (131%)
- Log Ingestion: 1.377 GB / 1 GB (138%)
- Storage Size: 0.004 GB / 1 GB
- Monthly Active Users: 33 / 50,000

The usage warning is not evidence that student records, exams, or score data are too large. Storage usage is approximately 4 MB in the supplied screenshot. Log ingestion and function invocation counts are separate usage dimensions.

## Supabase dashboard evidence supplied by the owner

Function Overview screenshots (these values are not all from the same time window; do not sum them):
- hermes-agent: 12 invocations in the selected 1-hour window, 0% 4xx and 0% 5xx. Log Explorer showed calls approximately every five minutes in the visible hour.
- hermes-gateway: 0 invocations in the selected 1-hour window; the Overview panel separately stated 11,603 invocations since its last deploy (deployed about 20 days earlier).
- teacher-agent-tools: 0 invocations in the selected 1-hour window; 0 errors since last deploy.
- google-drive-files: 3 invocations since last deploy; no errors.
- google-drive-access-token: 0 invocations since last deploy; no errors.
- google-oauth-start: 0 invocations since last deploy; no errors.
- google-oauth-status: 2 invocations since last deploy; no errors.
- google-oauth-disconnect: 0 invocations since last deploy; no errors.
- google-oauth-callback: screenshot showed 0 invocations since last deploy; no errors.
- line-notify: 7 invocations since last deploy; no errors.
- line-webhook: 9 invocations since last deploy; no errors.

Important: Supabase's function list column showing values such as 42, 30, 40, 17, 34 is the deployment count/version metadata, not invocation counts. Function Overview metrics use different windows/definitions ("selected period" vs "since last deploy"). They cannot be added together to explain the organization quota.

## Source findings

1. `supabase/functions/hermes-agent/index.ts`
   - Supports an agent `heartbeat` action.
   - The action authenticates the agent via `agent_authenticate`, then writes a heartbeat via `agent_heartbeat`.
   - This matches the supplied Logs Explorer rows showing `/functions/v1/hermes-agent`, `/rest/v1/rpc/agent_authenticate`, and `/rest/v1/rpc/agent_heartbeat`.

2. `mcp-bridge/src/index.ts`
   - In agent-token mode, calls `agent.heartbeat(BRIDGE_VERSION)` once during process startup.
   - No five-minute interval is present in this entry point.

3. `mcp-bridge/src/agent-client.ts`
   - The heartbeat method posts `{ action: 'agent_heartbeat', version }` to `hermes-gateway` in the current source snapshot, not to `hermes-agent`.

4. `hermes-worker/src/worker.ts`
   - Worker loop polls when idle with a 3-second wait, and calls heartbeat then claim on each tick.
   - However, `hermes-worker/README.md` explicitly labels this worker as a development prototype, not approved for real-machine installation. Its production deployment/use is unverified.
   - This worker would call `hermes-gateway`, not `hermes-agent`.

## Assessment

- The five-minute `hermes-agent` traffic seen in Logs Explorer does not match the current checked-in MCP bridge startup-only heartbeat path. Likely explanations include a legacy/different bridge build, another scheduled process, or a deployed VPS component outside this repository. This is a discrepancy to investigate, not proof of a specific cause.
- The visible Hermes invocations are far too few by themselves to explain 654,617 project-level invocations. The Hermes gateway's 11,603 since-last-deploy figure is also not sufficient to explain that total.
- The supplied Function Overview screenshots do not identify the source of the 654,617 count. Need a usage breakdown by function over the billing period, or logs/metrics for the same billing period, and confirm whether the quota panel is scoped to this single project or organization.
- Log ingestion may be dominated by Postgres/API Gateway/system logs rather than Edge Function application logs. The supplied Log Explorer screenshots show repeated Postgres checkpoint messages and platform health/network-ban requests; their contribution has not been quantified.

## Safe next diagnostics (no Production mutation)

1. In Supabase Usage/Billing, open Edge Function Invocations and inspect the usage breakdown for the exact billing period. Capture the per-function contribution if available.
2. In Logs Explorer, select the same billing period (or the widest available time range) and group/filter by Log Type and Pathname. Quantify Postgres, API Gateway, Edge Function, Auth, and Realtime volumes separately.
3. On the actual Hermes VPS, inspect the running process/service definition, bridge package version, process manager (systemd/PM2/Docker), and any cron/timer/scheduled task. Do not print or share tokens, authorization headers, cookies, or secret environment values.
4. Compare the deployed `hermes-agent` code/version in Supabase with this repository snapshot.
5. Only after identifying the high-volume caller, implement a bounded change on this branch and add regression tests.

## Safety constraints

- No database migrations or SQL were run.
- No Supabase secrets, project URL, anon key, service-role key, or environment configuration were changed.
- No student, teacher, exam, score, attendance, or history data was accessed or modified.
- No Edge Function was disabled or redeployed.
- No Production deployment was performed.
- No runtime code has been changed in this audit commit; this file is an audit report only.


## Additional source inspection (20 Dec 2026)

### Browser-side Hermes usage
- `src/services/hermes-gateway-client.ts` defines the browser invocation helper for `hermes-gateway`; its `invoke()` function is called for explicit approval/rejection/self-test actions, not from a visible interval in this file.
- `getHermesGatewayStatus()` uses the database RPC `hermes_status`, not an Edge Function invocation.
- `src/features/hermes/agent-connections.tsx` loads connections and status once on component mount; no polling interval is present in that component.
- `src/features/hermes/hermes-status.ts` is static metadata and makes no network calls.
- No `setInterval`, `setTimeout`, or query polling was found in the inspected Hermes browser files listed above.

### Important discrepancy
The Logs Explorer screenshot shows `POST /functions/v1/hermes-agent` every ~5 minutes, followed by `agent_authenticate` and `agent_heartbeat` RPC calls. But the checked-in current bridge:
- `mcp-bridge/src/index.ts` calls heartbeat at startup (and in the explicit `probe` command), not on a five-minute timer.
- `mcp-bridge/src/agent-client.ts` routes its heartbeat action to `hermes-gateway`, not `hermes-agent`.
- The current `hermes-agent` function still supports a legacy `heartbeat` action.

This points to a deployed/legacy bridge or another external caller that differs from the current source snapshot. It does not establish how many invocations it contributes to the quota.

### What has been changed on this branch
- Added this audit report only.
- No runtime, frontend, Edge Function, migration, or configuration file has been changed.
- No test/build was run because no executable code was changed.
- No Supabase or Production action was taken.


## Critical finding: ClassN Hermes Worker is actually deployed

The owner provided VPS output confirming:
- Container `classn-hermes-worker` is running (uptime shown as 2 weeks).
- It runs Node.js v22.3.5.
- Environment variable names include `HERMES_GATEWAY_URL`, `HERMES_API_BASE_URL`, `HERMES_ADAPTER`, `HERMES_WORKER_STATE_DIR`, and `HERMES_WORKER_HISTORY`.
- No secret values were exposed in the supplied output.

This contradicts the repository README's stale status text that says the worker is only a local prototype and not approved for real-machine installation. The README should be reconciled with the actual deployment after confirming the deployment owner and configuration.

### Exact idle-loop behavior found in source

In `hermes-worker/src/worker.ts`:
- Each `tick()` calls `gateway.heartbeat(...)` and then `gateway.claim()`.
- When the result is `idle`, `runForever()` waits 3,000 ms before the next tick.
- Therefore an idle worker can make up to 2 gateway Edge Function requests per 3-second loop: approximately 40 requests/minute, 2,400/hour, or 57,600/day if continuously idle.
- When the result is `disabled` or `unbound`, it waits 30 seconds instead.
- When offline, exponential backoff applies (up to 60 seconds).
- While a job runs, it renews its lease at roughly one-third of the lease duration; this is expected job lifecycle traffic.

The gateway client confirms these requests are to the single `hermes-gateway` Edge Function:
- `worker_heartbeat`
- `worker_claim`
- `worker_renew` while a job runs
- `worker_complete` / `worker_fail` after a job

This makes the ClassN Worker a credible candidate contributor to Edge Function usage and logs. It is not yet proven to account for the full 654,617 project/organization usage figure.

### Reconciliation against supplied metrics

- `hermes-gateway` showed 11,603 invocations since deploy (about 20 days), despite 0 in the selected last hour.
- The worker container uptime was shown as 2 weeks.
- These figures are substantially lower than the theoretical continuous idle-loop rate, suggesting the worker may not have been continuously polling in idle mode, may often have been disabled/unbound, or the dashboard's metric window/aggregation differs. Do not infer actual worker request counts from the theoretical maximum.
- `hermes-agent` calls every ~5 minutes remain a separate discrepancy: current checked-in MCP bridge sends heartbeat at startup to `hermes-gateway`, while logs show calls to the legacy `hermes-agent` endpoint. Inspect the separate Hermes Agent container/runtime caller too.

### Safe recommendation (not yet implemented)

1. Do not stop the worker or change production config yet.
2. Measure actual worker request cadence using container logs or gateway logs for the same time period.
3. Consider changing idle behavior to a longer adaptive backoff or server-supported long polling, while preserving prompt pickup of jobs, worker heartbeat freshness, lease renewals, cancellation, and shutdown behavior.
4. Do not combine heartbeat and claim into a single request unless the gateway API and tests are deliberately redesigned; they have distinct semantics.
5. Add tests proving no duplicate concurrent ticks and correct heartbeat/claim cadence.
6. Confirm the worker's actual deployment mode and update stale README deployment status.

No runtime code, migration, database, Supabase secret, Edge Function deployment, or production configuration was changed by this finding.


## Isolated code change prepared on the audit branch

Based on the confirmed idle loop, a narrowly scoped candidate optimization has been committed on `fix/classn-supabase-usage-audit`:
- `hermes-worker/src/worker.ts`: changed only the idle wait from 3 seconds to 10 seconds.
- `hermes-worker/tests/worker.test.ts`: added a test asserting the idle wait is 10,000 ms and that an idle check still sends its heartbeat.
- This reduces the theoretical idle polling rate from 40 requests/minute to 12 requests/minute (one heartbeat + one claim every 10 seconds), a 70% reduction in idle gateway requests. This is a theoretical rate; actual savings depend on the worker's real idle/disabled/unbound periods.
- Active-job lease renewal timing, job claim semantics, completion/failure reporting, cancellation, authorization, and database functions were not changed.
- No tests or build have been executed in this environment; CI verification is still required.
- This is source code only on the isolated feature branch. It has not been merged, deployed, or installed into the running VPS container. Production behavior is unchanged.

## Remaining blocker

The actual VPS diagnostic has not yet established whether the worker is usually idle, disabled, or unbound. The worker container output did not expose process command arguments or scheduled jobs because Python was unavailable and the fallback command was intentionally limited. The separate Hermes Agent container still needs caller/version inspection. The project-level 654,617 invocation and 1.377 GB log totals remain unexplained in full.


## Additional idle-loop optimization prepared (branch only)

A second narrowly scoped change is now prepared on the same feature branch:
- Keep a successful worker heartbeat cached for 60 seconds, while continuing to call `worker_claim` on each 10-second idle poll.
- The database marks a worker online when `last_heartbeat_at > now() - interval '2 minutes'` (migration 0040), so a 60-second heartbeat refresh leaves a one-minute margin.
- This removes the redundant heartbeat RPC from most idle polls without delaying job claims.
- If heartbeat fails, the cache is cleared immediately so the next tick retries.
- Added a regression test that two immediate idle ticks make one heartbeat while still making both claim checks (via the existing fake gateway path).

Combined theoretical idle traffic:
- Before: heartbeat + claim every 3 seconds = 40 requests/minute.
- After first change: heartbeat + claim every 10 seconds = 12 requests/minute.
- After heartbeat caching: one heartbeat per 60 seconds plus one claim every 10 seconds = approximately 6.5 requests/minute, about 83.75% fewer requests during continuous idle time than the original 40/minute.
- These are theoretical rates. Actual reduction depends on worker state, idle time, network behavior, and how Supabase counts requests.

No lease renewal, job claim, job result, cancellation, or permission behavior was changed. No production runtime has been updated.


## Final time-box assessment (20 Dec 2026)

### Verified
- GitHub Actions run `50573433506` completed successfully for head `65eb7a320ea938a03a5c8cbc19ed38baffac1c17`.
- All six jobs succeeded: disposable Postgres migration/release rehearsal; Hermes gateway integration (ES256); standalone Worker typecheck/test/build; standalone MCP Bridge typecheck/test/build; main app lint/test/build; Hermes gateway integration (HS256).
- Live VPS old worker was restored to `classn-hermes-worker:bd109be`, is running, and uses the current Hermes container network namespace after the failed attempt. User supplied `docker stats` showed it running at low CPU/memory.
- New image `usage-fix-65eb7a3` built successfully, offline smoke test passed, token/state read-only test passed, Hermes API health returned 200, and `probe` returned gateway reachable/registered/jobsEnabled plus runtime reachable.
- No database, student records, production Edge Function, or Supabase secrets were changed.

### Explicit blockers to full completion
- `hermes-worker/src/handoff.ts` writes `current-job.json`, but repository docs/ADR and source state that the Hermes MCP bridge-side job-mode reader is not implemented. Existing MCP servers in the live Hermes config use a persistent bridge credential. Therefore a new Worker must NOT be promoted as fully safe for multi-teacher/tool calls until per-job identity is enforced in the bridge/runtime.
- Live Hermes data mount is `/docker/hermes-agent-hw1t/data -> /opt/data`; worker state is a separate bind mount `/opt/classn-worker/state -> /run/hermes-worker`. They are not shared. Do not solve this by exposing the worker token/state directory broadly to the Hermes process.
- The live Hermes API and MCP configuration confirm the runtime is configured with existing `classn` and `classn_documents` MCP servers; this does not itself prove they can safely consume per-job worker tokens.
- The original worker image was restored and is running. The failed switch occurred because a stale Hermes container ID was used in `--network container:<id>`; the worker was recovered using the current Hermes ID. Do not repeat this deployment command without resolving network lifecycle.
- The current PR #2 targets `claude/classroom-management-ui-prototype-m8jk44`, not verified `main`. It is open and not merged. Do not merge to main or deploy solely to meet a time deadline.
- Project/organization usage of 654,617 Edge Function invocations and 1.377 GB Log Ingestion has not been fully attributed. Current worker idle-loop estimates are theoretical and do not prove they account for those totals. The observed legacy `hermes-agent` calls every five minutes are a separate caller requiring attribution.

### Safe conclusion
The original service is restored. The candidate polling optimization is built and CI-verified but not deployed. Full production completion cannot be claimed until the per-job MCP identity/handoff is implemented and tested against the real Hermes runtime, the correct PR base is confirmed, and usage is attributed per project/function. Keep the current worker running; no further production changes are authorized by this report.
