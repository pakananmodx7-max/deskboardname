#!/bin/sh
# READ-ONLY check of a candidate HERMES_LINE_FORWARD_URL (the Hermes LINE adapter of the student profile).
#   sh scripts/line-bridge/check-forward-url.sh https://<public-host>/<path>/line/webhook
# Sends ONE unauthenticated GET to <url>/health (the adapter's own probe). It never posts an event, so
# Hermes runs no model and sends nothing to LINE. Prints PASS/FAIL per rule; exit 0 = all pass.
set -u
URL="${1:-}"
fail=0
say() { printf '%s\n' "$*"; }
[ -n "$URL" ] || { say "usage: sh check-forward-url.sh <url>"; exit 2; }
case "$URL" in https://*) say "PASS uses https" ;; *) say "FAIL must start with https:// (line-webhook refuses http)"; fail=1 ;; esac
case "$URL" in */line/webhook) say "PASS ends with /line/webhook (the adapter's path)" ;; *) say "FAIL must end with /line/webhook"; fail=1 ;; esac
case "$URL" in *localhost*|*127.0.0.1*|*://10.*|*://192.168.*|*://172.1[6-9].*|*://172.2[0-9].*|*://172.3[01].*) say "FAIL must be the PUBLIC tunnel host (Supabase cannot reach a private address)"; fail=1 ;; esac
out="$(curl -s -m 15 -w '\n%{http_code}' "$URL/health" 2>/dev/null)"
code="$(printf '%s\n' "$out" | tail -n 1)"
body="$(printf '%s\n' "$out" | sed '$d')"
if [ "$code" = 200 ] && printf '%s' "$body" | grep -q '"platform" *: *"line"'; then
  say "PASS $URL/health answers {\"status\":\"ok\",\"platform\":\"line\"}"
else
  say "FAIL $URL/health → HTTP $code (expected 200 with platform line). Check the tunnel, the profile path and that the profile's LINE adapter is enabled."
  fail=1
fi
[ $fail -eq 0 ] && say "ALL PASS — set this URL as HERMES_LINE_FORWARD_URL (after approval)" || { say "NOT READY — do not set HERMES_LINE_FORWARD_URL"; exit 1; }
