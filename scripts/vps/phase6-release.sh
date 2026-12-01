#!/usr/bin/env bash
# Class N — Phase 6 release steps on the VPS. ONE stage per run; every stage that changes
# something has a plan (changes nothing) before it and a rollback after it.
#
#   bash phase6-release.sh mcp-plan          put the documents MCP server file in place, show the plan
#   bash phase6-release.sh mcp-apply         add MCP server "classn_documents" to config.yaml (backup first)
#        → then send /reload-mcp in the chat app
#   bash phase6-release.sh mcp-verify        ask the new server directly (no model): 8 of 8, school, staff, templates
#   bash phase6-release.sh mcp-rollback
#
#   bash phase6-release.sh worker-plan       build the worker image of this release, show the swap plan
#   bash phase6-release.sh worker-apply      swap the image, keep every setting, add HERMES_WORKER_HISTORY=session
#   bash phase6-release.sh worker-rollback <backup-name>
#
#   bash phase6-release.sh toolsets-plan     least privilege for the web platform only
#   bash phase6-release.sh toolsets-apply
#   bash phase6-release.sh toolsets-verify   ask Hermes's own code which tools the web platform gets now (no model, no session)
#   bash phase6-release.sh toolsets-rollback
#
#   bash phase6-release.sh web-check         READ-ONLY (Phase 7.0): web search settings, private-address guard, plugin hook — no network
#   bash phase6-release.sh web-check-live    the same + a few fixed public Thai searches with the backend Hermes would use (no key added)
#
#   bash phase6-release.sh research-plan     web research for the WEB assistant: what is set and what each step changes (nothing written)
#   bash phase6-release.sh guard-apply       put the research guard plugin in place and enable it (backup first)
#   bash phase6-release.sh guard-restart     restart the Hermes container so it loads the plugin (the chat app is away for some seconds)
#   bash phase6-release.sh guard-verify      ask Hermes's own plugin path: personal data and internal addresses refused, public passes
#   bash phase6-release.sh web-apply         only after guard-verify passes: add web_search + web_extract to the web platform
#   bash phase6-release.sh research-verify   tools of the web platform now: the two web tools and still no host-level tool
#   bash phase6-release.sh research-rollback web tools off (then, if wanted: guard-off)
#   bash phase6-release.sh guard-off         take the guard off plugins.enabled (refused while web tools are on)
#
#   bash phase6-release.sh measure           tokens per model call, tools per session (read-only) → /tmp/classn-phase6/d4-<time>.txt
#
# Nothing here calls a model, restarts the Hermes container, edits the existing "classn" MCP
# server, touches Supabase, or deletes a backup. Files are fetched at one pinned commit and
# checked by sha256 before use. Environment (optional):
#   HERMES_CONTAINER   default hermes-agent-hw1t-hermes-agent-1
#   WORKER_CONTAINER   default: the one running container of image classn-hermes-worker:*
#   TELEGRAM_ID        only if mcp-plan says the Telegram id is missing: the numeric id the existing
#                      connection was linked for (stated by the owner; never guessed)
#   CLASSN_SRC         a local copy of the repository at this commit (instead of downloading)
set -euo pipefail

COMMIT="98b26cb7902a5a7361ad63e4742da375c6d7741d"
H="${HERMES_CONTAINER:-hermes-agent-hw1t-hermes-agent-1}"
RAW="https://raw.githubusercontent.com/pakananmodx7-max/deskboardname/$COMMIT"
TAR="https://codeload.github.com/pakananmodx7-max/deskboardname/tar.gz/$COMMIT"
D=/tmp/classn-phase6
IMAGE="classn-hermes-worker:${COMMIT:0:7}"

SUM_BUNDLE="edd5f0c32c141d69c0c0cbfe12f6059c35aab3731c168eb0f731c7fa699577e0"
SUM_ADD="785ec62961bfd3e34fcee477c702721ab1d981ad10dceaf51b63ab6767a40479"
SUM_DIAG="16bb3bbbca321c536d1412a6f9b0e1e373eebab29ade463511dd283dd370d455"
SUM_TOKENS="dcb4dfc480c0123624ca9fb3fe5497489ca5ebf963e2990808ad1bd00f1a1931"
SUM_SWAP="c9e2465238e80e3b6ca46b4411d30d2c7cd7bb06f550b0554252b3c2f39c1d63"
SUM_TOOLSETS="6c1089a4c922448951c463f42cbbc72f5c56d630b187bf36cf59ad9f7be4a108"
SUM_CHECK="5f2e3028cae4b507ae217ffaf5e4e23ad3bd044614f724050ffe0ca67ca34d3e"
SUM_WEBCHECK="6746ae852b5aa11f69bd516045173878810bb3a72cbcf6003b3f83eb18903669"
SUM_RG="f6c9cb5405d5173662bb8cb8663d76b3cf55a0694fb09387a8c2a8323a5a7996"
SUM_G_INIT="9f896827199424e41c5f698a8a83f6e9d93ab9e7926261d5a49aa2ffcca05186"
SUM_G_CORE="4ba84af7e4507d2bd12a1549e97275df1b6bd201b1d05283d6142d513d407e43"
SUM_G_YAML="0c0ab007cae987b37033ca2d8e05f96ff3b04994e9f525634d6a5beea22bd220"
SUM_WORKER_TREE="cf3a1e33fd5be02a34f1fb5677dc9f082083fa9ee5d3d9ab3a588a21ffa228e3"

say() { printf '\n== %s\n' "$*"; }
stop() { printf '\nSTOPPED: %s\n' "$*" >&2; exit 1; }

fetch() { # <path in the repository> <sha256> → prints the local file
  local path="$1" sum="$2" out="$D/$(basename "$1")"
  mkdir -p "$D"
  if [ -n "${CLASSN_SRC:-}" ]; then cp "$CLASSN_SRC/$path" "$out"; else curl -fsSL "$RAW/$path" -o "$out"; fi
  echo "$sum  $out" | sha256sum -c - >/dev/null 2>&1 || stop "checksum mismatch for $path — nothing was run"
  printf '%s\n' "$out"
}

# is the documents MCP server declared in Hermes's config? (read-only)
installed() { docker exec "$H" grep -Eq '^[[:space:]]+classn_documents:[[:space:]]*$' /opt/data/config.yaml; }

need_hermes() { docker inspect "$H" >/dev/null 2>&1 || stop "container $H not found (set HERMES_CONTAINER)"; }

worker_name() {
  if [ -n "${WORKER_CONTAINER:-}" ]; then printf '%s\n' "$WORKER_CONTAINER"; return; fi
  local names
  names="$(docker ps --format '{{.Names}} {{.Image}}' | awk '$2 ~ /^classn-hermes-worker:/ && $1 !~ /-backup-/ {print $1}')"
  [ "$(printf '%s\n' "$names" | grep -c .)" = "1" ] || stop "expected exactly one running worker container, found: ${names:-none} (set WORKER_CONTAINER)"
  printf '%s\n' "$names"
}

worker_source() { # → prints the directory holding hermes-worker at this commit, verified
  local src="$D/src"
  rm -rf "$src"; mkdir -p "$src"
  if [ -n "${CLASSN_SRC:-}" ]; then
    (cd "$CLASSN_SRC" && git archive "$COMMIT" hermes-worker) | tar -x -C "$src"
  else
    curl -fsSL "$TAR" | tar -xz -C "$src" --strip-components=1 "deskboardname-$COMMIT/hermes-worker"
  fi
  local tree
  tree="$(cd "$src" && find hermes-worker -type f | LC_ALL=C sort | xargs sha256sum | sha256sum | cut -c1-64)"
  [ "$tree" = "$SUM_WORKER_TREE" ] || stop "the worker sources do not match this release (tree $tree) — nothing was built"
  printf '%s\n' "$src/hermes-worker"
}

stage="${1:-}"
case "$stage" in
  mcp-plan)
    need_hermes
    bundle="$(fetch mcp-bridge/release/classn-documents-server.mjs "$SUM_BUNDLE")"; add="$(fetch scripts/vps/add-classn-documents.py "$SUM_ADD")"
    say "Node in the Hermes container"
    node="$(docker exec "$H" node --version)"; echo "$node"
    case "$node" in v1[89].*|v[2-9][0-9].*) ;; *) stop "Node $node is older than 18 — the MCP server file needs Node 18+";; esac
    say "put the MCP server file in place (Hermes does not use it until mcp-apply)"
    docker exec "$H" mkdir -p /opt/data/classn-documents
    docker cp "$bundle" "$H:/opt/data/classn-documents/classn-documents-server.mjs"
    docker exec "$H" node --check /opt/data/classn-documents/classn-documents-server.mjs && echo "the file loads in this Node"
    say "plan (config.yaml is not changed)"
    docker exec -i ${TELEGRAM_ID:+-e TELEGRAM_ID="$TELEGRAM_ID"} "$H" python3 - plan < "$add" || stop "the plan did not pass — config.yaml was not changed. Do NOT run mcp-apply; send the lines above back."
    printf '\nPLAN PASSED. NEXT: bash %s mcp-apply\n' "$0"
    ;;
  mcp-apply)
    need_hermes
    add="$(fetch scripts/vps/add-classn-documents.py "$SUM_ADD")"
    docker exec "$H" test -f /opt/data/classn-documents/classn-documents-server.mjs || stop "the MCP server file is not in place — run mcp-plan first"
    docker exec -i ${TELEGRAM_ID:+-e TELEGRAM_ID="$TELEGRAM_ID"} "$H" python3 - apply < "$add" || stop "APPLY FAILED — config.yaml was not changed. Do not run mcp-verify; send the lines above back."
    installed || stop "APPLY reported success but classn_documents is not in config.yaml — send the lines above back"
    printf '\nAPPLIED. NEXT: send /reload-mcp in the chat app, wait for its answer, then: bash %s mcp-verify\n' "$0"
    ;;
  mcp-verify)
    need_hermes
    installed || stop "classn_documents is not in config.yaml yet — there is nothing to verify. Run mcp-plan, then mcp-apply."
    diag="$(fetch scripts/vps/diagnose-mainname.py "$SUM_DIAG")"
    out="$D/mcp-verify-$(date +%Y%m%d%H%M%S).txt"
    docker exec -i -e ONLY=classn_documents "$H" python3 - < "$diag" > "$out" 2>&1 || true
    sed -n '/^== B\./,/^== C\./p' "$out" | grep -v '^== C\.'
    ok=1
    grep -q "document tools the model can use through 'classn_documents': 8 of 8" "$out" || { ok=0; echo "FAIL: not 8 of 8"; }
    grep -q '"school_found": true' "$out" || { ok=0; echo "FAIL: the school was not found"; }
    grep -Eq '"staff": [1-9]' "$out" || { ok=0; echo "FAIL: no staff returned"; }
    grep -Eq '"templates": [1-9]' "$out" || { ok=0; echo "FAIL: no template returned"; }
    [ "$ok" = "1" ] && printf '\nPASS: 8 of 8 document read tools, school, staff and templates answer through MCP (saved: %s)\n' "$out" || stop "verification failed — see $out ; undo with: bash $0 mcp-rollback"
    ;;
  mcp-rollback)
    need_hermes
    add="$(fetch scripts/vps/add-classn-documents.py "$SUM_ADD")"
    docker exec -i "$H" python3 - remove < "$add"
    ;;
  worker-plan|worker-apply)
    swap="$(fetch scripts/vps/replace-container-image.py "$SUM_SWAP")"
    w="$(worker_name)"; echo "worker container: $w"
    if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
      say "build $IMAGE from the sources of this release"
      docker build -t "$IMAGE" "$(worker_source)"
    fi
    say "${stage#worker-}"
    python3 "$swap" "${stage#worker-}" "$w" "$IMAGE" HERMES_WORKER_HISTORY=session
    if [ "$stage" = "worker-apply" ]; then
      sleep 5; say "worker log"; docker logs --tail 15 "$w" 2>&1 | sed -E 's/[A-Za-z0-9_-]{32,}/<...>/g'
      printf '\nThe backup container named above is kept. Undo with: bash %s worker-rollback <backup-name>\n' "$0"
    else
      printf '\nNEXT if every setting is as before and only HERMES_WORKER_HISTORY=session is added: bash %s worker-apply\n' "$0"
    fi
    ;;
  worker-rollback)
    [ -n "${2:-}" ] || stop "usage: bash $0 worker-rollback <backup-name>"
    swap="$(fetch scripts/vps/replace-container-image.py "$SUM_SWAP")"
    python3 "$swap" rollback "$(worker_name 2>/dev/null || echo "${WORKER_CONTAINER:-${2%-backup-*}}")" "$2"
    ;;
  toolsets-plan|toolsets-apply|toolsets-rollback)
    need_hermes
    ts="$(fetch scripts/vps/set-api-server-toolsets.py "$SUM_TOOLSETS")"
    mode="${stage#toolsets-}"; [ "$mode" = "rollback" ] && mode=remove
    docker exec -i "$H" python3 - "$mode" < "$ts"
    if [ "$stage" = "toolsets-apply" ]; then
      printf '\nNEXT: bash %s toolsets-verify\n' "$0"
    fi
    ;;
  toolsets-verify)
    need_hermes
    chk="$(fetch scripts/vps/check-platform-tools.py "$SUM_CHECK")"
    # the interpreter that runs Hermes (first line of its launcher); the check only reads
    py="$(docker exec "$H" sh -c 'h="$(command -v hermes 2>/dev/null)"; [ -n "$h" ] && head -n 1 "$h" | sed -n "s/^#! *//p"' 2>/dev/null || true)"
    case "$py" in *python*) ;; *) py="python3" ;; esac
    echo "Hermes interpreter: $py"
    set +e
    # shellcheck disable=SC2086
    docker exec -i "$H" $py - < "$chk"
    code=$?
    set -e
    if [ "$code" = "2" ] && [ "$py" != "python3" ]; then
      echo "(retrying with python3)"; set +e; docker exec -i "$H" python3 - < "$chk"; code=$?; set -e
    fi
    [ "$code" = "0" ] || stop "the web platform's tool list did not pass (exit $code) — undo with: bash $0 toolsets-rollback"
    ;;
  measure)
    need_hermes
    tok="$(fetch scripts/vps/diagnose-mainname-tokens.py "$SUM_TOKENS")"
    out="$D/d4-$(date +%Y%m%d%H%M%S).txt"
    docker exec -i "$H" python3 - < "$tok" 2>&1 | tee "$out"
    printf '\nsaved: %s\n' "$out"
    ;;
  web-check|web-check-live)
    need_hermes
    chk="$(fetch scripts/vps/check-web-research.py "$SUM_WEBCHECK")"
    mode="plan"; [ "$stage" = "web-check-live" ] && mode="live"
    py="$(docker exec "$H" sh -c 'h="$(command -v hermes 2>/dev/null)"; [ -n "$h" ] && head -n 1 "$h" | sed -n "s/^#! *//p"' 2>/dev/null || true)"
    case "$py" in *python*) ;; *) py="python3" ;; esac
    echo "Hermes interpreter: $py"
    set +e
    # shellcheck disable=SC2086
    docker exec -i "$H" $py - "$mode" < "$chk"
    code=$?
    set -e
    if [ "$code" = "2" ] && [ "$py" != "python3" ]; then
      echo "(retrying with python3)"; set +e; docker exec -i "$H" python3 - "$mode" < "$chk"; code=$?; set -e
    fi
    [ "$code" = "0" ] || stop "web research is not usable as it is (see above) — nothing was changed"
    if [ "$mode" = "plan" ]; then printf '\nNEXT (sends 4 fixed public searches, changes nothing): bash %s web-check-live\n' "$0"; fi
    ;;
  research-plan|guard-apply|guard-verify|web-apply|research-rollback|guard-off)
    need_hermes
    rg="$(fetch scripts/vps/research-guard.py "$SUM_RG")"
    hermes_py() {
      py="$(docker exec "$H" sh -c 'h="$(command -v hermes 2>/dev/null)"; [ -n "$h" ] && head -n 1 "$h" | sed -n "s/^#! *//p"' 2>/dev/null || true)"
      case "$py" in *python*) ;; *) py="python3" ;; esac
      echo "$py"
    }
    verify_guard() {
      py="$(hermes_py)"; echo "Hermes interpreter: $py"
      set +e
      # shellcheck disable=SC2086
      docker exec -i "$H" $py - verify-guard < "$rg"; code=$?
      if [ "$code" = "2" ] && [ "$py" != "python3" ]; then echo "(retrying with python3)"; docker exec -i "$H" python3 - verify-guard < "$rg"; code=$?; fi
      set -e
      return "$code"
    }
    case "$stage" in
      research-plan)
        docker exec -i "$H" python3 - plan < "$rg"
        printf '\nNEXT: bash %s guard-apply\n' "$0"
        ;;
      guard-apply)
        g1="$(fetch scripts/vps/classn_research_guard/__init__.py "$SUM_G_INIT")"; g2="$(fetch scripts/vps/classn_research_guard/guard.py "$SUM_G_CORE")"; g3="$(fetch scripts/vps/classn_research_guard/plugin.yaml "$SUM_G_YAML")"
        home="$(docker exec "$H" sh -c 'dirname "${CONFIG:-/opt/data/config.yaml}"')"
        say "put the guard's three files in $home/plugins/classn_research_guard"
        docker exec "$H" mkdir -p "$home/plugins/classn_research_guard"
        docker cp "$g1" "$H:$home/plugins/classn_research_guard/__init__.py"
        docker cp "$g2" "$H:$home/plugins/classn_research_guard/guard.py"
        docker cp "$g3" "$H:$home/plugins/classn_research_guard/plugin.yaml"
        docker exec "$H" sh -c "chmod -R a+rX '$home/plugins/classn_research_guard'"
        say "enable"
        docker exec -i -e "TELEGRAM_ID=${TELEGRAM_ID:-}" "$H" python3 - enable-guard < "$rg"
        say "check before any restart (a separate process loads the plugin with Hermes's own loader)"
        verify_guard || stop "the guard does not pass in Hermes's own plugin system — do not restart, do not enable web tools. Undo: bash $0 guard-off"
        printf '\nNEXT: bash %s guard-restart   (the running Hermes loads plugins only when it starts)\n' "$0"
        ;;
      guard-verify)
        verify_guard || stop "the guard does not pass — web tools must stay off"
        printf '\nNEXT: bash %s web-apply\n' "$0"
        ;;
      web-apply)
        say "the guard is checked once more before web tools are added"
        verify_guard || stop "the guard does not pass — nothing was changed"
        # the RUNNING Hermes has the guard only if it started after the guard was enabled
        home="$(docker exec "$H" sh -c 'dirname "${CONFIG:-/opt/data/config.yaml}"')"
        started="$(date -d "$(docker inspect -f '{{.State.StartedAt}}' "$H")" +%s 2>/dev/null || echo 0)"
        enabled="$(docker exec "$H" stat -c %Y "$home/plugins/classn_research_guard/guard.json" 2>/dev/null || echo 9999999999)"
        [ "$started" -gt "$enabled" ] || stop "Hermes has not been restarted since the guard was enabled, so the running Hermes does not have it — run: bash $0 guard-restart. Nothing was changed."
        docker exec -i "$H" python3 - enable-web < "$rg"
        printf '\nNEXT: bash %s research-verify   then a NEW web chat for the acceptance questions\n' "$0"
        ;;
      research-rollback)
        docker exec -i "$H" python3 - disable-web < "$rg"
        printf '\nWeb tools are off for the web assistant. The guard stays (harmless). To remove it too: bash %s guard-off\n' "$0"
        ;;
      guard-off)
        docker exec -i "$H" python3 - disable-guard < "$rg"
        ;;
    esac
    ;;
  guard-restart)
    need_hermes
    rg="$(fetch scripts/vps/research-guard.py "$SUM_RG")"
    say "restart $H (its settings and data are not changed; the chat app answers again when it is up)"
    docker restart "$H" >/dev/null
    for i in $(seq 1 30); do
      [ "$(docker inspect -f '{{.State.Running}}' "$H" 2>/dev/null)" = "true" ] && docker exec "$H" true 2>/dev/null && break
      sleep 2
    done
    [ "$(docker inspect -f '{{.State.Running}}' "$H" 2>/dev/null)" = "true" ] || stop "$H is not running after the restart — look at: docker logs --tail 50 $H"
    sleep 8
    docker ps --filter "name=$H" --format 'container: {{.Names}} · {{.Status}}'
    docker logs --tail 12 "$H" 2>&1 | sed -E 's/[A-Za-z0-9_-]{32,}/<...>/g'
    printf '\nNEXT: send one message in the chat app to see it answers, then: bash %s guard-verify\n' "$0"
    ;;
  research-verify)
    need_hermes
    chk="$(fetch scripts/vps/check-platform-tools.py "$SUM_CHECK")"
    py="$(docker exec "$H" sh -c 'h="$(command -v hermes 2>/dev/null)"; [ -n "$h" ] && head -n 1 "$h" | sed -n "s/^#! *//p"' 2>/dev/null || true)"
    case "$py" in *python*) ;; *) py="python3" ;; esac
    set +e
    # shellcheck disable=SC2086
    docker exec -i -e ALLOWED_ON_WEB=web_search,web_extract "$H" $py - < "$chk"; code=$?
    if [ "$code" = "2" ] && [ "$py" != "python3" ]; then echo "(retrying with python3)"; docker exec -i -e ALLOWED_ON_WEB=web_search,web_extract "$H" python3 - < "$chk"; code=$?; fi
    set -e
    [ "$code" = "0" ] || stop "the web platform's tools are not as approved (see above). Undo: bash $0 research-rollback"
    ;;
  *)
    sed -n '2,36p' "$0" | sed 's/^# \{0,1\}//'
    exit 2
    ;;
esac
