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
