#!/usr/bin/env python3
"""
Add (or remove) a SECOND MCP server, "classn_documents", to Hermes's config.yaml —
the document tools of Class N, listed by the server each time. The existing "classn"
server is not edited. Run INSIDE the Hermes container (Python 3 standard library):

  docker exec -i <hermes> python3 - plan   < scripts/vps/add-classn-documents.py
  docker exec -i <hermes> python3 - apply  < scripts/vps/add-classn-documents.py
  docker exec -i <hermes> python3 - remove < scripts/vps/add-classn-documents.py

The new server uses the SAME connection as "classn": its `env:` lines are copied as
they are (values are never printed — names only). Environment, optional:
  CONFIG      (default /opt/data/config.yaml)
  SERVER_JS   (default /opt/data/classn-documents/classn-documents-server.mjs)
  TELEGRAM_ID only if "classn" has no CLASSN_AGENT_TELEGRAM_ID of its own

`apply` writes a backup first (config.yaml.bak-classn-documents-<time>) and refuses,
changing nothing, when the file does not look as expected. Afterwards: /reload-mcp.
"""
import os
import re
import shutil
import sys
import time

CONFIG = os.environ.get("CONFIG", "/opt/data/config.yaml")
SERVER_JS = os.environ.get("SERVER_JS", "/opt/data/classn-documents/classn-documents-server.mjs")
NAME = "classn_documents"


def save_backup():
    """a new file every time — an earlier backup is never overwritten"""
    base = f"{CONFIG}.bak-{NAME}-{time.strftime('%Y%m%d%H%M%S')}"
    path, n = base, 1
    while os.path.exists(path):
        n += 1
        path = f"{base}-{n}"
    shutil.copy2(CONFIG, path)
    return path


def indent(line):
    return len(line) - len(line.lstrip(" "))


def block(lines, start):
    """index after the last line that belongs to the mapping that starts at `start`"""
    base = indent(lines[start])
    end = start + 1
    while end < len(lines) and (not lines[end].strip() or indent(lines[end]) > base):
        end += 1
    while end > start + 1 and not lines[end - 1].strip():
        end -= 1
    return end


def find(lines, key, lo=0, hi=None, at=None):
    hi = len(lines) if hi is None else hi
    for i in range(lo, hi):
        m = re.match(rf"^(\s*){re.escape(key)}:\s*(.*)$", lines[i])
        if m and (at is None or len(m.group(1)) == at):
            return i
    return None


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "plan"
    if mode not in ("plan", "apply", "remove"):
        sys.exit(__doc__)
    text = open(CONFIG, encoding="utf-8").read()
    if "\t" in text.split("mcp_servers:", 1)[-1][:4000]:
        sys.exit("config.yaml uses tabs near mcp_servers — not edited")
    lines = text.split("\n")
    root = find(lines, "mcp_servers", at=0)
    if root is None:
        sys.exit("no top-level mcp_servers: in config.yaml — not edited")
    root_end = block(lines, root)
    classn = find(lines, "classn", root + 1, root_end)
    if classn is None:
        sys.exit("no mcp_servers.classn — not edited")
    ind = indent(lines[classn])
    classn_end = block(lines, classn)
    existing = find(lines, NAME, root + 1, root_end, at=ind)

    if mode == "remove":
        if existing is None:
            print(f"{NAME} is not in the config — nothing to remove")
            return
        end = block(lines, existing)
        backup = save_backup()
        open(CONFIG, "w", encoding="utf-8").write("\n".join(lines[:existing] + lines[end:]))
        print(f"removed {NAME} (lines {existing + 1}–{end}); backup: {backup}\nnow send /reload-mcp")
        return

    if existing is not None:
        sys.exit(f"{NAME} is already in the config (line {existing + 1}) — not edited. Use remove first to re-create it.")
    child = ind + 2
    command = find(lines, "command", classn + 1, classn_end, at=indent(lines[classn + 1]))
    env = find(lines, "env", classn + 1, classn_end, at=indent(lines[classn + 1]))
    if command is None or env is None:
        sys.exit("mcp_servers.classn has no command: or no block env: — not edited")
    child = indent(lines[command])
    if lines[env].split(":", 1)[1].strip():
        sys.exit("mcp_servers.classn.env is written on one line ({...}) — not edited; add the server by hand")
    env_end = block(lines, env)
    # everything classn has, except a group setting of its own: this server's group is written below, once
    env_lines = [l for l in lines[env + 1:env_end] if l.strip() and not re.match(r"^\s*CLASSN_TOOL_GROUPS\s*:", l)]
    names = [l.strip().split(":", 1)[0] for l in env_lines if re.match(r"^\s*[A-Za-z_][A-Za-z0-9_]*\s*:", l)]
    command_value = lines[command].split(":", 1)[1].strip()
    missing = [n for n in ("SUPABASE_URL", "SUPABASE_ANON_KEY") if n not in names]
    if not ("CLASSN_AGENT_TOKEN" in names or "CLASSN_AGENT_TOKEN_FILE" in names):
        missing.append("CLASSN_AGENT_TOKEN (or _FILE)")
    env_ind = indent(env_lines[0]) if env_lines else child + 2
    extra = []
    if "CLASSN_AGENT_TELEGRAM_ID" not in names:
        tid = os.environ.get("TELEGRAM_ID", "")
        if not re.match(r"^[1-9][0-9]{0,14}$", tid):
            missing.append("CLASSN_AGENT_TELEGRAM_ID (pass TELEGRAM_ID=<the numeric id the connection was linked for>)")
        else:
            extra.append(" " * env_ind + f'CLASSN_AGENT_TELEGRAM_ID: "{tid}"')
    print(f"config            : {CONFIG}")
    print(f"classn            : lines {classn + 1}–{classn_end}, command {command_value}")
    print(f"classn env (names): {', '.join(names)}")
    print(f"new server        : {NAME} → {command_value} {SERVER_JS}")
    print(f"server file exists: {os.path.isfile(SERVER_JS)}")
    if missing:
        sys.exit("cannot add the server — missing in classn's env: " + "; ".join(missing))
    if not os.path.isfile(SERVER_JS):
        sys.exit("the server file is not there yet — copy it first (see the guide). Nothing was changed.")
    new = [
        " " * ind + f"{NAME}:",
        " " * child + f"command: {command_value}",
        " " * child + f'args: ["{SERVER_JS}"]',
        " " * child + "env:",
        *env_lines,
        *extra,
        " " * env_ind + 'CLASSN_TOOL_GROUPS: "document"',
    ]
    print(f"would insert {len(new)} lines after line {classn_end} (env values copied, not shown)")
    if mode == "plan":
        print("plan only — nothing was changed")
        return
    backup = save_backup()
    open(CONFIG, "w", encoding="utf-8").write("\n".join(lines[:classn_end] + new + lines[classn_end:]))
    print(f"added. backup: {backup}\nnow send /reload-mcp in the chat app, then run the diagnosis again with MATCH=documents-server")


if __name__ == "__main__":
    main()
