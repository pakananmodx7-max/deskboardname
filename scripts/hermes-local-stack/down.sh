#!/usr/bin/env bash
# Stops the local Hermes integration stack and drops its disposable database.
set -uo pipefail
STATE="${HERMES_STACK_STATE:-/tmp/classn-hermes-stack}"
export PGHOST="${PGHOST:-/var/run/postgresql}"
for f in proxy fn-tools fn-gateway fn-agent; do
  pidfile="${STATE:?}/${f:?}.pid"
  if [ -f "$pidfile" ]; then
    kill "$(cat "$pidfile")" 2>/dev/null
    : >"$pidfile"
  fi
done
# anything of an earlier run that outlived its pid file
# matches only the stack's own Deno processes (their exact command line), never a shell that merely mentions the path
pkill -f 'run --allow-net --allow-env supabase/functions/(teacher-agent-tools|hermes-gateway|hermes-agent)/index.ts' 2>/dev/null
pkill -f '^node scripts/hermes-local-stack/proxy.mjs' 2>/dev/null
docker rm -f classn-hermes-auth classn-hermes-rest classn-hermes-storage >/dev/null 2>&1
case "$PGHOST" in localhost | 127.0.0.1 | ::1 | /*) psql -q -X -d postgres -c "drop database if exists classn_hermes_it" >/dev/null 2>&1 ;; esac
echo "stack down"
