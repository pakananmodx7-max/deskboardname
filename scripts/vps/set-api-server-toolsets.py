#!/usr/bin/env python3
"""
Least privilege for the WEB assistant only: give Hermes's `api_server` platform an explicit
toolset list in config.yaml, so a web question no longer carries (and can no longer use) the
terminal, file, browser, code-execution, delegation, cron, web and image tools. Other
platforms (the chat app) are NOT touched: `platform_toolsets` is read per platform
(Hermes Agent v0.23.0, hermes_cli/tools_config.py `_get_platform_tools`).

Run INSIDE the Hermes container (Python 3 standard library):

  docker exec -i <hermes> python3 - plan   < /tmp/set-api-server-toolsets.py
  docker exec -i <hermes> python3 - apply  < /tmp/set-api-server-toolsets.py
  docker exec -i <hermes> python3 - remove < /tmp/set-api-server-toolsets.py

The list written (override with TOOLSETS="a,b,c"):
  memory, skills    long-term memory and the skills index stay (nothing the owner keeps is removed)
  todo, session_search
  + every MCP server named in config.yaml whose name starts with "classn"
    (naming MCP servers makes them the allowlist for this platform)

`apply` writes a backup first (config.yaml.bak-api-toolsets-<time>) and refuses, changing
nothing, when `platform_toolsets.api_server` already exists or the file does not look as
expected. No restart: Hermes reads the platform's toolsets when it builds the agent for the
next web request. Verify with a NEW web chat. Environment: CONFIG (default /opt/data/config.yaml).
"""
import os
import re
import shutil
import sys
import time

CONFIG = os.environ.get("CONFIG", "/opt/data/config.yaml")
BUILTIN = ["memory", "skills", "todo", "session_search"]
VALID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def indent(line):
    return len(line) - len(line.lstrip(" "))


def top(lines, key):
    for i, l in enumerate(lines):
        if re.match(rf"^{re.escape(key)}:\s*(#.*)?$", l):
            return i
    return None


def block_end(lines, start):
    end = start + 1
    while end < len(lines) and (not lines[end].strip() or indent(lines[end]) > 0 or lines[end].lstrip().startswith("#") and indent(lines[end]) > 0):
        end += 1
    while end > start + 1 and not lines[end - 1].strip():
        end -= 1
    return end


def save_backup():
    base = f"{CONFIG}.bak-api-toolsets-{time.strftime('%Y%m%d%H%M%S')}"
    path, n = base, 1
    while os.path.exists(path):
        n += 1
        path = f"{base}-{n}"
    shutil.copy2(CONFIG, path)
    return path


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "plan"
    if mode not in ("plan", "apply", "remove"):
        sys.exit(__doc__)
    text = open(CONFIG, encoding="utf-8").read()
    lines = text.split("\n")
    if any("\t" in l[: indent(l) + 1] for l in lines):
        sys.exit("config.yaml is indented with tabs - not edited")
    mcp = top(lines, "mcp_servers")
    servers = []
    if mcp is not None:
        child = None
        for l in lines[mcp + 1:block_end(lines, mcp)]:
            if not l.strip() or l.lstrip().startswith("#"):
                continue
            child = indent(l) if child is None else child
            m = re.match(r"^\s*([A-Za-z0-9_-]+):\s*(#.*)?$", l)
            if m and indent(l) == child:
                servers.append(m.group(1))
    pt = top(lines, "platform_toolsets")
    inline = next((i for i, l in enumerate(lines) if re.match(r"^platform_toolsets:\s*\S", l) and not re.match(r"^platform_toolsets:\s*#", l)), None)
    if inline is not None:
        sys.exit(f"platform_toolsets is written on one line (line {inline + 1}) - not edited; change it by hand")
    existing = None
    if pt is not None:
        for i in range(pt + 1, block_end(lines, pt)):
            if re.match(r"^\s+api_server:", lines[i]):
                existing = i

    if mode == "remove":
        if existing is None:
            print("platform_toolsets.api_server is not set - nothing to remove")
            return
        end = existing + 1
        while end < len(lines) and lines[end].strip() and indent(lines[end]) > indent(lines[existing]):
            end += 1
        rest = [l for l in lines[pt + 1:block_end(lines, pt)] if l.strip() and not l.lstrip().startswith("#")]
        drop_from, drop_to = (pt, end) if len(rest) == end - existing else (existing, end)
        backup = save_backup()
        open(CONFIG, "w", encoding="utf-8").write("\n".join(lines[:drop_from] + lines[drop_to:]))
        print(f"removed platform_toolsets.api_server (the web platform is back on Hermes's default toolset); backup: {backup}")
        print("applies to the next NEW web chat")
        return

    if existing is not None:
        sys.exit(f"platform_toolsets.api_server already exists (line {existing + 1}) - not edited. Use remove first.")
    override = os.environ.get("TOOLSETS", "").strip()
    wanted = [t.strip() for t in override.split(",") if t.strip()] if override else BUILTIN + [s for s in servers if s.startswith("classn")]
    bad = [t for t in wanted if not VALID.match(t)]
    if bad:
        sys.exit(f"not a toolset name: {bad}")
    class_n = [t for t in wanted if t in servers]
    print(f"config            : {CONFIG}")
    print(f"MCP servers found : {', '.join(servers) or '(none)'}")
    print(f"platform_toolsets : {'exists (other platforms: kept as they are)' if pt is not None else 'not set yet (every platform uses its default)'}")
    print(f"would set         : platform_toolsets.api_server: [{', '.join(wanted)}]")
    print(f"web keeps         : memory, skills, todo, session search + {len(class_n)} Class N MCP server(s) ({', '.join(class_n) or 'NONE'})")
    print("web loses         : terminal, files, browser, code execution, delegation, cron, web search, image tools")
    print("other platforms   : unchanged (no entry is written for them)")
    if not class_n:
        sys.exit("no Class N MCP server would be on the list - the web assistant would have no Class N tools. Nothing was changed.")
    if mode == "plan":
        print("plan only - nothing was changed")
        return
    entry = f"  api_server: [{', '.join(wanted)}]"
    if pt is None:
        new = lines[:]
        while new and not new[-1].strip():
            new.pop()
        new += ["platform_toolsets:", entry, ""]
    else:
        new = lines[:pt + 1] + [entry] + lines[pt + 1:]
    backup = save_backup()
    open(CONFIG, "w", encoding="utf-8").write("\n".join(new))
    print(f"written. backup: {backup}")
    print("no restart needed: start a NEW web chat, ask one question, then check the tool list of that session")


if __name__ == "__main__":
    main()
