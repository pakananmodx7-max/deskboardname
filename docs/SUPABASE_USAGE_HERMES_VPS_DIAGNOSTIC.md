# ClassN — Safe Hermes VPS Diagnostic Runbook
Date: 2026-12-20
Branch: fix/classn-supabase-usage-audit

## Purpose
Identify which Hermes bridge/runtime process is calling Supabase and whether a scheduler/cron exists. This procedure is READ-ONLY. It does not stop/restart services, edit files, alter configuration, call Supabase, or print credentials.

## Before running
- Run this on the Linux VPS that hosts Hermes, not on the Supabase Dashboard.
- Use an account that can run `docker ps` and `docker exec`.
- Do not paste passwords, API keys, JWTs, refresh tokens, cookies, or full environment values into chat.
- The diagnostic prints process names, listening ports, config/environment variable NAMES only, cgroup limits, and scheduled-job metadata. It does not print secret values.

## Step 1 — identify the Hermes container
On the VPS terminal:

```bash
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
```

Find the container that runs Hermes. Do not guess if multiple containers look relevant. The script below must run inside the Hermes container.

## Step 2 — run the checked-in read-only diagnostic
Replace `<HERMES_CONTAINER_NAME>` with the exact container name from Step 1:

```bash
curl -fsSL 'https://raw.githubusercontent.com/pakananmodx7-max/deskboardname/fix/classn-supabase-usage-audit/supabase/diagnostics/hermes_vps_readiness.py' | docker exec -i <HERMES_CONTAINER_NAME> python3 -
```

If the container has no Python 3, stop; do not install packages or modify the container. Report that Python 3 is unavailable.

## Step 3 — share only safe output
Share the command output, after checking it for any unexpected secret values. The script is designed to hide environment/config values, but inspect it before sharing. If any token, key, password, URL containing credentials, or private user data appears, redact it.

## What we need from the output
1. Listening ports and process names — to identify the actual Hermes API/runtime and bridge process.
2. Hermes API server config keys (names only) and enabled/port/host settings.
3. Related environment variable NAMES only (values are hidden).
4. Hermes scheduled jobs / cron list and system cron presence.
5. Container CPU/memory limits.

## Step 4 — compare with the repository
The current repository source shows:
- `mcp-bridge/src/index.ts` calls the agent heartbeat once when the MCP bridge starts (and during an explicit probe), not on a five-minute timer.
- `mcp-bridge/src/agent-client.ts` sends `agent_heartbeat` to `hermes-gateway`.
- `supabase/functions/hermes-agent/index.ts` still accepts a legacy `heartbeat` action and authenticates the connection before writing `agent_heartbeat`.
- `hermes-worker/src/worker.ts` polls the gateway when idle every 3 seconds, but `hermes-worker/README.md` says this worker is a development prototype not approved for real-machine installation.

The diagnostic will help determine whether the five-minute `hermes-agent` traffic comes from an older bridge, another process, or a scheduler. Do not disable anything based only on the five-minute pattern.

## Not authorized / not part of this procedure
- No `docker stop`, `docker restart`, `docker rm`, or image rebuild.
- No editing Hermes config, .env, cron, systemd, PM2, or Docker Compose.
- No Supabase Dashboard changes, secret rotation, function redeploy, or database SQL.
- No production deployment.
