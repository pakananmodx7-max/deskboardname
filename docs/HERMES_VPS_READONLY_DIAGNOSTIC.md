# Read-only Hermes VPS diagnostic

Purpose: identify the actual Hermes process, API listener, scheduled jobs, and configuration shape without exposing credentials or changing the VPS.

## Safety

The diagnostic script `supabase/diagnostics/hermes_vps_readiness.py` is read-only:
- reads process metadata, listening ports, cgroup limits, config key names, and environment-variable names;
- probes local HTTP endpoints anonymously (no Authorization header, token, cookie, or API key);
- runs `hermes cron list` only to list scheduled jobs;
- does not write files, change configuration, start/stop/restart services, deploy functions, or access Supabase data.
- it deliberately hides values of secret-like configuration and environment variables.

## Run from the VPS host

1. Find the Hermes container name:

```bash
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
```

2. Run the diagnostic by streaming the script into the container. Replace `<HERMES_CONTAINER_NAME>` with the exact container name from step 1:

```bash
curl -fsSL https://raw.githubusercontent.com/pakananmodx7-max/deskboardname/fix/classn-supabase-usage-audit/supabase/diagnostics/hermes_vps_readiness.py | docker exec -i <HERMES_CONTAINER_NAME> python3 -
```

If the container does not have Python 3, stop and report that; do not install anything as part of this diagnostic.

## What to share

Share the command output only after checking it. The script is designed not to print secret values, but still review the output before sharing. Never share:
- `.env` file contents;
- tokens, API keys, passwords, cookies, Authorization headers;
- full process command lines copied from other tools;
- the contents of `config.yaml`.

The output should tell us:
- which process owns the Hermes API port;
- whether an API server is enabled and which port/host it uses;
- whether the API is loopback-only or exposed on all interfaces;
- which Hermes-related environment variable NAMES are present (values hidden);
- whether Hermes cron jobs are configured;
- the container CPU/memory limits.

## After the diagnostic

Compare the actual VPS process/config with the current repository MCP bridge source. In the current source snapshot, `mcp-bridge/src/index.ts` sends the agent heartbeat at startup, while Supabase Logs Explorer showed `hermes-agent` calls at approximately five-minute intervals. Do not change heartbeat intervals or disable Hermes until the caller/version discrepancy is explained.

No Supabase SQL, migrations, Edge Function deploys, database changes, or production changes are part of this procedure.
