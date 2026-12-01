#!/usr/bin/env python3
"""
Add (or remove) a SECOND MCP server, "classn_documents", to Hermes's config.yaml —
the document tools of Class N, listed by the server each time. The existing "classn"
server is not edited. Run INSIDE the Hermes container (Python 3 standard library):

  docker exec -i <hermes> python3 - plan   < scripts/vps/add-classn-documents.py
  docker exec -i <hermes> python3 - apply  < scripts/vps/add-classn-documents.py
  docker exec -i <hermes> python3 - remove < scripts/vps/add-classn-documents.py

The new server uses the SAME connection as "classn": its `env:` lines are copied as
they are (values are never printed — names only), whether classn holds the values inline or
points at an env file with CLASSN_ENV_FILE. Before anything is written, the new server is
started once with that environment and asked for its tools: if it cannot start, the reason
is shown (variable NAMES only) and config.yaml is left alone. Environment, optional:
  CONFIG      (default /opt/data/config.yaml)
  SERVER_JS   (default /opt/data/classn-documents/classn-documents-server.mjs)
  TELEGRAM_ID only if the probe says the Telegram id is missing: the numeric id the existing
              connection was linked for, stated by the owner (it is never guessed)

`apply` writes a backup first (config.yaml.bak-classn-documents-<time>) and refuses,
changing nothing, when the file does not look as expected. Afterwards: /reload-mcp.
"""
import json
import os
import re
import select
import shutil
import subprocess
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


def unquote(v):
    v = str(v).strip()
    if v and v[0] not in "\"'":
        v = re.sub(r"\s+#.*$", "", v).strip()
    return v[1:-1] if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'" else v


def hide(text):
    """long strings are masked — except variable NAMES (capitals, digits, underscores), which the owner needs to see"""
    return re.sub(r"[A-Za-z0-9_\-\.]{28,}", lambda m: m.group(0) if re.fullmatch(r"[A-Z][A-Z0-9_]*", m.group(0)) else "<...>", str(text))


def dotenv_values():
    out = {}
    try:
        for line in open(os.path.join(os.path.dirname(CONFIG), ".env"), encoding="utf-8", errors="replace"):
            m = re.match(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$", line.rstrip("\n"))
            if m:
                out[m.group(1)] = unquote(m.group(2))
    except OSError:
        pass
    return out


def probe(command, env_lines, cwd):
    """Start the documents server once with the environment the new entry will have; ask tools/list."""
    base = {**dotenv_values(), **os.environ}
    env = dict(os.environ)
    for line in env_lines:
        m = re.match(r"^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$", line)
        if m:
            value = unquote(m.group(2))
            env[m.group(1)] = re.sub(r"\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-[^}]*)?\}", lambda x: base.get(x.group(1), ""), value)
    env["CLASSN_TOOL_GROUPS"] = "document"
    try:
        p = subprocess.Popen([command, SERVER_JS], env=env, cwd=cwd if cwd and os.path.isdir(cwd) else os.path.dirname(CONFIG) or "/",
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    except OSError as e:
        return False, f"could not start {command}: {e.strerror}"
    buf = b""

    def ask(n, method, params=None):
        nonlocal buf
        msg = {"jsonrpc": "2.0", "id": n, "method": method}
        if params is not None:
            msg["params"] = params
        try:
            p.stdin.write((json.dumps(msg) + "\n").encode())
            p.stdin.flush()
        except OSError:
            return None
        end = time.time() + 40
        while time.time() < end:
            while b"\n" in buf:
                line, buf = buf.split(b"\n", 1)
                try:
                    r = json.loads(line)
                except ValueError:
                    continue
                if isinstance(r, dict) and r.get("id") == n:
                    return r
            if not select.select([p.stdout], [], [], 1.0)[0]:
                if p.poll() is not None:
                    return None
                continue
            chunk = os.read(p.stdout.fileno(), 65536)
            if not chunk:
                return None
            buf += chunk
        return None

    try:
        init = ask(1, "initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "classn-install", "version": "1"}})
        if not init or "result" not in init:
            p.kill()
            err = (p.stderr.read() or b"").decode("utf-8", "replace").strip().splitlines()
            # the server's own messages name variables, never values; long strings are masked all the same
            return False, hide(err[-1])[:1200] if err else "the server did not answer"
        p.stdin.write((json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}) + "\n").encode())
        p.stdin.flush()
        listed = ask(2, "tools/list")
        tools = [t.get("name") for t in ((listed or {}).get("result") or {}).get("tools") or []]
        if not listed or "result" not in listed:
            return False, "the server started but did not list its tools"
        if not tools:
            p.kill()
            err = (p.stderr.read() or b"").decode("utf-8", "replace").strip().splitlines()
            said = hide(err[-1])[:600] if err else ""
            return False, "the server started but Class N offered it no document tool — the connection was refused, or no document tool is switched on there (Secret HERMES_AGENT_DOCUMENT_TOOLS)" + (f" · server said: {said}" if said else "")
        return True, f"the server started with classn's connection and Class N offers it {len(tools)} document tools"
    finally:
        try:
            p.kill()
        except OSError:
            pass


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
    cwd = find(lines, "cwd", classn + 1, classn_end, at=child)
    env_ind = indent(env_lines[0]) if env_lines else child + 2
    extra = []
    tid = os.environ.get("TELEGRAM_ID", "")
    if tid:
        # only when the owner states it: the id the existing connection was linked for is never guessed
        if not re.match(r"^[1-9][0-9]{0,14}$", tid):
            sys.exit("TELEGRAM_ID must be the numeric id the connection was linked for. Nothing was changed.")
        extra.append(" " * env_ind + f'CLASSN_AGENT_TELEGRAM_ID: "{tid}"')
    print(f"config            : {CONFIG}")
    print(f"classn            : lines {classn + 1}–{classn_end}, command {unquote(command_value)}")
    print(f"classn env (names): {', '.join(names)}" + (" + CLASSN_AGENT_TELEGRAM_ID (from TELEGRAM_ID)" if extra else ""))
    print(f"new server        : {NAME} → {unquote(command_value)} {SERVER_JS}")
    print(f"server file exists: {os.path.isfile(SERVER_JS)}")
    if not os.path.isfile(SERVER_JS):
        sys.exit("the server file is not there yet — copy it first (see the guide). Nothing was changed.")
    # the connection is proved BEFORE the config is touched: the new server is started once with exactly
    # the environment it will get (the same connection as classn — inline values or CLASSN_ENV_FILE) and
    # asked which tools it offers. Nothing is guessed, no model is called, and no value is printed.
    ok, detail = probe(unquote(command_value), [l for l in env_lines + extra], unquote(lines[cwd].split(":", 1)[1]) if cwd is not None else None)
    print(f"connection probe  : {'OK — ' if ok else 'FAILED — '}{detail}")
    if not ok:
        sys.exit("cannot add the server: it cannot start with classn's connection (see the line above). Nothing was changed.")
    new = [
        " " * ind + f"{NAME}:",
        " " * child + f"command: {command_value}",
        " " * child + f'args: ["{SERVER_JS}"]',
        *([lines[cwd]] if cwd is not None else []),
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
    print(f"added. backup: {backup}\nnow send /reload-mcp in the chat app")


if __name__ == "__main__":
    main()
