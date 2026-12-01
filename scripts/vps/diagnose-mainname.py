#!/usr/bin/env python3
"""
READ-ONLY diagnosis (D1) of the assistant's document tools and token use.
Run INSIDE the Hermes container; Python 3 standard library only:

  docker exec -i <hermes> python3 - < /tmp/diagnose-mainname.py

It changes nothing: no file is written, no config edited, nothing restarted, no
model called. It prints names, counts, sizes and yes/no only - never a token,
key, password, environment VALUE, e-mail, person's name or message content.

  A. MCP servers as config.yaml declares them (command, argument paths, env NAMES,
     include filter) - the source of truth; a running process is looked for only
     as extra information (a server may be started on demand).
  B. each server is started ONCE MORE from that configuration and asked over MCP:
     which tools it offers, how large each schema is, whether the 8 document read
     tools are offered AND pass the include filter, and what get_school_profile /
     search_staff / search_templates / list_classrooms answer (counts, yes/no).
  C. what Hermes adds to every model call: sizes of its prompt, memory and skill
     files, and the config keys that choose toolsets, turns and memory.
  D. Hermes's session store: do web sessions keep several turns, how many model
     replies and tool results one question produced, and their sizes.

A failure in one part is reported and the next part still runs.
Environment (optional): HERMES_HOME (default /opt/data), CONFIG, ONLY=<server name>.
"""
import glob
import json
import os
import re
import select
import sqlite3
import subprocess
import sys
import time
import traceback

HOME = os.environ.get("HERMES_HOME", "/opt/data")
CONFIG = os.environ.get("CONFIG", os.path.join(HOME, "config.yaml"))
ONLY = os.environ.get("ONLY", "")
DOC8 = ["search_documents", "search_templates", "get_document_outline", "get_document_fields",
        "check_document", "list_document_proposals", "search_staff", "get_school_profile"]
SECRETISH = re.compile(r"(key|token|secret|password|passwd|auth|cookie|bearer|credential)", re.I)
DIRECTOR = "ผู้อำนวยการ"  # the Thai word for "director"


def head(t):
    print(f"\n== {t}", flush=True)


def mask(text):
    text = re.sub(r"\b(cna_|sk-|sb_secret_|ghp_|gho_|xox[bap]-|AIza|eyJ)[A-Za-z0-9_\-\.]+", "<...>", str(text))
    return re.sub(r"[A-Za-z0-9_\-\.]{24,}", "<...>", text)


def safe_args(args):
    """arguments as shown: a value that follows a secret-looking flag, or looks like a secret itself, is hidden"""
    out, hide_next = [], False
    for a in args:
        a = str(a)
        if hide_next or (SECRETISH.search(a) and "=" in a):
            out.append(a.split("=", 1)[0] + "=<hidden>" if "=" in a and not hide_next else "<hidden>")
            hide_next = False
            continue
        hide_next = a.startswith("-") and bool(SECRETISH.search(a))
        out.append(mask(a) if not a.startswith("/") else a)
    return out


# ---------------------------------------------------------------- config.yaml (no PyYAML needed)

def scalar(v):
    v = v.strip()
    if v and v[0] not in "\"'":
        v = re.sub(r"\s+#.*$", "", v).strip()
    if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
        return v[1:-1]
    if v.startswith("[") and v.endswith("]"):
        inner = v[1:-1].strip()
        return [scalar(x) for x in re.split(r",(?=(?:[^\"']|\"[^\"]*\"|'[^']*')*$)", inner)] if inner else []
    if v.startswith("{") and v.endswith("}"):
        out = {}
        for part in re.split(r",(?=(?:[^\"']|\"[^\"]*\"|'[^']*')*$)", v[1:-1]):
            if ":" in part:
                k, x = part.split(":", 1)
                out[scalar(k)] = scalar(x)
        return out
    return v


def parse_block(lines, i, indent):
    """a small YAML subset: nested maps, block lists, flow lists/maps, quoted scalars"""
    result = None
    while i < len(lines):
        raw = lines[i]
        if not raw.strip() or raw.lstrip().startswith("#"):
            i += 1
            continue
        ind = len(raw) - len(raw.lstrip(" "))
        if ind < indent:
            break
        text = raw.strip()
        if text.startswith("- ") or text == "-":
            if result is None:
                result = []
            if not isinstance(result, list):
                break
            item = text[1:].strip()
            if not item:
                value, i = parse_block(lines, i + 1, ind + 1)
                result.append(value)
            elif re.match(r"^[A-Za-z_][\w\-]*:\s", item + " ") and not item.startswith(("\"", "'")):
                lines[i] = " " * (ind + 2) + item
                value, i = parse_block(lines, i, ind + 2)
                result.append(value)
            else:
                result.append(scalar(item))
                i += 1
            continue
        m = re.match(r"^([^:#]+?):(\s+.*|)$", text)
        if not m:
            i += 1
            continue
        if result is None:
            result = {}
        if not isinstance(result, dict):
            break
        key, rest = scalar(m.group(1)), m.group(2).strip()
        if rest in ("", "|", ">", "|-", ">-"):
            if rest:
                j = i + 1
                while j < len(lines) and (not lines[j].strip() or len(lines[j]) - len(lines[j].lstrip(" ")) > ind):
                    j += 1
                result[key] = "<text block>"
                i = j
            else:
                value, i = parse_block(lines, i + 1, ind + 1)
                result[key] = value if value is not None else ""
        else:
            result[key] = scalar(rest)
            i += 1
    return result, i


def load_config():
    text = open(CONFIG, encoding="utf-8", errors="replace").read()
    try:
        import yaml  # used when the image has it
        return yaml.safe_load(text) or {}, text, "PyYAML"
    except Exception:
        data, _ = parse_block(text.replace("\t", "  ").split("\n"), 0, 0)
        return data or {}, text, "built-in parser"


def dotenv():
    out = {}
    p = os.path.join(HOME, ".env")
    try:
        for line in open(p, encoding="utf-8", errors="replace"):
            m = re.match(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$", line.rstrip("\n"))
            if m:
                out[m.group(1)] = scalar(m.group(2))
    except OSError:
        pass
    return out


def expand(value, env):
    return re.sub(r"\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-[^}]*)?\}|\$([A-Za-z_][A-Za-z0-9_]*)",
                  lambda m: env.get(m.group(1) or m.group(2), ""), str(value))


def servers_of(cfg):
    raw = cfg.get("mcp_servers") or cfg.get("mcpServers") or (cfg.get("mcp") or {}).get("servers") or {}
    return raw if isinstance(raw, dict) else {}


def tool_filter(spec):
    tools = spec.get("tools") if isinstance(spec.get("tools"), dict) else {}
    inc = tools.get("include", spec.get("include_tools"))
    exc = tools.get("exclude", spec.get("exclude_tools"))
    return (inc if isinstance(inc, list) else None), (exc if isinstance(exc, list) else None)


# ---------------------------------------------------------------- MCP over stdio

class Mcp:
    def __init__(self, argv, env, cwd):
        self.p = subprocess.Popen(argv, env=env, cwd=cwd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.n = 0
        self.buf = b""

    def _line(self, deadline):
        while b"\n" not in self.buf:
            left = deadline - time.time()
            if left <= 0 or self.p.poll() is not None and not select.select([self.p.stdout], [], [], 0)[0]:
                return None
            if select.select([self.p.stdout], [], [], min(left, 1.0))[0]:
                chunk = os.read(self.p.stdout.fileno(), 65536)
                if not chunk:
                    return None
                self.buf += chunk
        line, self.buf = self.buf.split(b"\n", 1)
        return line.decode("utf-8", "replace")

    def call(self, method, params=None, timeout=45):
        self.n += 1
        msg = {"jsonrpc": "2.0", "id": self.n, "method": method}
        if params is not None:
            msg["params"] = params
        try:
            self.p.stdin.write((json.dumps(msg) + "\n").encode())
            self.p.stdin.flush()
        except (BrokenPipeError, OSError):
            return {"error": {"message": "the server exited before answering"}}
        deadline = time.time() + timeout
        while True:
            line = self._line(deadline)
            if line is None:
                return {"error": {"message": "no answer (timeout, or the server exited)"}}
            try:
                r = json.loads(line)
            except ValueError:
                continue
            if isinstance(r, dict) and r.get("id") == self.n:
                return r

    def notify(self, method):
        try:
            self.p.stdin.write((json.dumps({"jsonrpc": "2.0", "method": method}) + "\n").encode())
            self.p.stdin.flush()
        except (BrokenPipeError, OSError):
            pass

    def close(self):
        try:
            self.p.stdin.close()
        except OSError:
            pass
        try:
            self.p.terminate()
            self.p.wait(5)
        except Exception:
            self.p.kill()
        try:
            return self.p.stderr.read().decode("utf-8", "replace")
        except Exception:
            return ""


def payload(result):
    res = result.get("result") or {}
    if isinstance(res.get("structuredContent"), dict) and res["structuredContent"]:
        return res["structuredContent"], bool(res.get("isError"))
    for c in res.get("content") or []:
        if c.get("type") == "text":
            try:
                return json.loads(c["text"]), bool(res.get("isError"))
            except ValueError:
                return {"text_chars": len(c["text"]), "says": mask(re.sub(r"\s+", " ", c["text"])[:120])}, bool(res.get("isError"))
    err = result.get("error") or {}
    return {"rpc_error": mask(str(err.get("message", ""))[:160])}, True


def unwrap(d):
    return d["data"] if isinstance(d, dict) and isinstance(d.get("data"), dict) else d


def summarise(name, d, is_error):
    d = unwrap(d)
    out = {"error": is_error}
    if is_error or not isinstance(d, dict):
        if isinstance(d, dict):
            out["detail"] = {k: d[k] for k in ("rpc_error", "says", "text_chars") if k in d}
        return out
    if name == "get_school_profile":
        s = d.get("school")
        out["school_found"] = isinstance(s, dict)
        if isinstance(s, dict):
            out["school_fields_filled"] = sorted(k for k, v in s.items() if v not in (None, "", [], {}))
        signers = d.get("signers") or []
        out["signers"] = len(signers)
        out["signers_with_title"] = sum(1 for g in signers if isinstance(g, dict) and (g.get("title") or g.get("position")))
    elif name == "search_staff":
        st = d.get("staff") or []
        out["staff"] = len(st)
        out["with_director_position"] = sum(1 for p in st if DIRECTOR in json.dumps(p, ensure_ascii=False))
    elif name == "search_templates":
        t = d.get("templates") or []
        out["templates"] = len(t)
        out["usable"] = sum(1 for x in t if isinstance(x, dict) and x.get("usable"))
        out["categories"] = sorted({x.get("category") for x in t if isinstance(x, dict) and x.get("category")})
    elif name == "list_classrooms":
        c = d.get("classrooms")
        out["classrooms"] = len(c) if isinstance(c, list) else "?"
    return out


def tool_size(t):
    return len(json.dumps({"name": t.get("name"), "description": t.get("description"), "inputSchema": t.get("inputSchema")}, ensure_ascii=False).encode())


# ---------------------------------------------------------------- parts

def part_a(cfg, how):
    head("A. MCP servers declared in config.yaml (the source of truth)")
    servers = servers_of(cfg)
    print(f"config: {CONFIG} (read with {how}) - {len(servers)} MCP server(s): {', '.join(servers) or '(none found)'}")
    running = []
    for d in glob.glob("/proc/[0-9]*"):
        try:
            argv = [a.decode("utf-8", "replace") for a in open(f"{d}/cmdline", "rb").read().split(b"\0") if a]
            if argv:
                running.append((int(d[6:]), argv))
        except OSError:
            continue
    for name, spec in servers.items():
        if not isinstance(spec, dict):
            print(f"- {name}: not a mapping - skipped")
            continue
        args = spec.get("args") if isinstance(spec.get("args"), list) else []
        env = spec.get("env") if isinstance(spec.get("env"), dict) else {}
        inc, exc = tool_filter(spec)
        kind = "url" if spec.get("url") else "stdio"
        print(f"- {name}: {kind} | command {mask(spec.get('command', '-'))} | args {safe_args(args)}")
        print(f"    env names: {', '.join(sorted(env)) or '(none)'} | enabled: {spec.get('enabled', 'not set')}")
        print(f"    include filter: {len(inc) if inc is not None else 'none (all offered tools pass)'}" + (f" -> {', '.join(map(str, inc))}" if inc else ""))
        if exc:
            print(f"    exclude filter: {', '.join(map(str, exc))}")
        for a in args:
            if isinstance(a, str) and a.startswith("/"):
                print(f"    file {a}: {'exists' if os.path.exists(a) else 'MISSING inside this container'}")
        paths = [a for a in args if isinstance(a, str) and "/" in a]
        # a server process: an interpreter whose own arguments include the configured path exactly
        live = [pid for pid, argv in running
                if pid != os.getpid() and re.search(r"(node|python|deno|bun|npx|uv)", os.path.basename(argv[0]))
                and any(p in argv[1:] for p in paths)] if paths else []
        print(f"    running now: {'pid ' + ', '.join(map(str, live)) if live else 'no process with these arguments right now (started on demand, or under another name) - not an error'}")
    return servers


def part_b(servers):
    head("B. each server started once more from its configuration and asked over MCP (no model)")
    file_env = dotenv()
    base_env = {**os.environ, **{k: v for k, v in file_env.items() if k not in os.environ}}
    for name, spec in servers.items():
        if ONLY and name != ONLY:
            continue
        print(f"\n--- server {name}")
        try:
            if not isinstance(spec, dict):
                print("  not a mapping - skipped")
                continue
            if spec.get("url"):
                print("  url-based server: not started by this script (ask Hermes itself: /mcp or its tool list)")
                continue
            command = spec.get("command")
            if not command:
                print("  no command - skipped")
                continue
            args = [expand(a, base_env) for a in (spec.get("args") if isinstance(spec.get("args"), list) else [])]
            env = dict(base_env)
            for k, v in (spec.get("env") if isinstance(spec.get("env"), dict) else {}).items():
                env[str(k)] = expand(v, base_env)
            cwd = spec.get("cwd") if isinstance(spec.get("cwd"), str) and os.path.isdir(spec.get("cwd")) else HOME if os.path.isdir(HOME) else "/"
            inc, exc = tool_filter(spec)
            try:
                m = Mcp([expand(command, base_env)] + args, env, cwd)
            except OSError as e:
                print(f"  could not start: {type(e).__name__} ({e.strerror})")
                continue
            try:
                init = m.call("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "classn-diagnose", "version": "2"}})
                if "error" in init:
                    print("  initialize failed:", mask(init["error"].get("message")))
                    continue
                info = (init.get("result") or {}).get("serverInfo") or {}
                print(f"  server says it is: {info.get('name')} {info.get('version')}")
                m.notify("notifications/initialized")
                tools = (m.call("tools/list").get("result") or {}).get("tools") or []
                names = [t.get("name") for t in tools]
                passes = lambda n: (inc is None or n in inc) and not (exc and n in exc)  # noqa: E731
                visible = [n for n in names if passes(n)]
                print(f"  tools OFFERED by the server: {len(names)}")
                print("    " + ", ".join(map(str, names)))
                print(f"  tools that pass the include filter (what the model can be given): {len(visible)}")
                if inc:
                    ghost = [n for n in inc if n not in names]
                    print(f"  names in the include filter that the server does NOT offer: {len(ghost)}" + (f" -> {', '.join(map(str, ghost))}" if ghost else ""))
                print("  the 8 document read tools:")
                for n in DOC8:
                    print(f"    {n:<26} offered={n in names!s:<5} reaches_model={n in visible}")
                print(f"  => document tools the model can use through '{name}': {sum(1 for n in DOC8 if n in visible)} of 8")
                total = sum(tool_size(t) for t in tools)
                seen = sum(tool_size(t) for t in tools if t.get("name") in visible)
                print(f"  schema bytes: all offered {total} | passing the filter {seen} (sent with EVERY model call)")
                for t in sorted(tools, key=tool_size, reverse=True)[:6]:
                    print(f"    largest: {t.get('name'):<32} {tool_size(t)}")
                for tool in ["list_classrooms", "get_school_profile", "search_staff", "search_templates"]:
                    if tool not in names:
                        print(f"  call {tool:<20} not offered by this server - not called")
                        continue
                    r = m.call("tools/call", {"name": tool, "arguments": {}})
                    data, is_error = payload(r)
                    size = len(json.dumps(r.get("result") or {}, ensure_ascii=False).encode())
                    print(f"  call {tool:<20} answer_bytes={size} -> {json.dumps(summarise(tool, data, is_error), ensure_ascii=False)}")
            finally:
                err = m.close()
                lines = [mask(l)[:200] for l in err.splitlines() if l.strip()]
                if lines:
                    print("  server log (last lines, long strings masked):")
                    for l in lines[-5:]:
                        print("    " + l)
        except Exception as e:  # one server must not stop the rest
            print(f"  FAILED for this server: {type(e).__name__}: {mask(e)}")


def part_c(cfg, text):
    head("C. what Hermes adds to each model call (sizes only)")
    for rel in ["SOUL.md", "AGENTS.md", "USER.md", "MEMORY.md", "memories/MEMORY.md", "memories/USER.md", ".hermes.md", "config.yaml", ".env"]:
        p = os.path.join(HOME, rel)
        if os.path.isfile(p):
            print(f"  {rel:<22} {os.path.getsize(p):>8} bytes" + ("  (size only)" if rel == ".env" else ""))
    for pattern, label in [("skills/**/SKILL.md", "skills (SKILL.md)"), ("memories/**/*", "memory files"), ("prompts/**/*", "prompt files")]:
        files = [f for f in glob.glob(os.path.join(HOME, pattern), recursive=True) if os.path.isfile(f)]
        if files:
            print(f"  {label}: {len(files)} files, {sum(os.path.getsize(f) for f in files)} bytes in total")
    print("  config keys that shape every call (secret-looking values hidden):")
    want = re.compile(r"(toolset|max_turn|max_iter|max_tool|compress|context|memory|skill|^model$|^provider$|reasoning|session|api_server|telegram|platform|cache|nudge|history)", re.I)

    def walk(node, path, depth):
        if depth > 4 or not isinstance(node, dict):
            return
        for k, v in node.items():
            key = str(k)
            here = path + [key]
            if path and path[0] in ("mcp_servers", "mcpServers"):
                continue
            if isinstance(v, dict):
                if want.search(key) or any(want.search(p) for p in path):
                    print(f"    {'.'.join(here)}: (section, {len(v)} keys)")
                walk(v, here, depth + 1)
            elif want.search(key) or any(want.search(p) for p in path):
                shown = "<hidden>" if SECRETISH.search(key) or SECRETISH.search(str(v)) or "://" in str(v) else (json.dumps(v, ensure_ascii=False) if isinstance(v, list) else str(v))
                print(f"    {'.'.join(here)}: {mask(shown)[:200]}")

    walk(cfg, [], 0)
    print(f"  config.yaml: {len(text.splitlines())} lines")


def part_d():
    head("D. Hermes session store: turns kept per web session, model replies per question")
    dbs = []
    for root, dirs, files in os.walk(HOME):
        dirs[:] = [d for d in dirs if d not in ("node_modules", ".git", "venv", ".venv", "__pycache__")]
        if root.count(os.sep) - HOME.count(os.sep) > 4:
            dirs[:] = []
        for f in files:
            if f.endswith((".db", ".sqlite", ".sqlite3")) and os.path.getsize(os.path.join(root, f)) > 0:
                dbs.append(os.path.join(root, f))
    if not dbs:
        print(f"  no SQLite file under {HOME} (depth 4)")
    found = False
    for path in dbs[:8]:
        try:
            con = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5)
            tables = [r[0] for r in con.execute("select name from sqlite_master where type='table'")]
            cols = {t: [r[1] for r in con.execute(f'pragma table_info("{t}")')] for t in tables}
        except sqlite3.Error as e:
            print(f"  {os.path.relpath(path, HOME)}: cannot read ({e})")
            continue
        print(f"  {os.path.relpath(path, HOME)} ({os.path.getsize(path)} bytes): {', '.join(tables)[:300]}")
        msg = next((t for t in tables if "role" in cols[t] and any(c in cols[t] for c in ("session_id", "conversation_id", "thread_id"))), None)
        if not msg:
            continue
        found = True
        sid = next(c for c in ("session_id", "conversation_id", "thread_id") if c in cols[msg])
        content = next((c for c in ("content", "text", "body", "message") if c in cols[msg]), None)
        size = f"coalesce(sum(length({content})), 0)" if content else "0"
        big = f"coalesce(max(length({content})), 0)" if content else "0"
        try:
            for t in tables:
                tok = [c for c in cols[t] if re.search(r"token|cache|cost|message_count|source|platform|model", c, re.I)]
                idc = next((c for c in ("id", "session_id") if c in cols[t]), None)
                if t != msg and tok and idc:
                    print(f"    table {t}: usage columns: {', '.join(tok)}")
                    rows = con.execute(f'select {idc}, {", ".join(tok)} from "{t}" where {idc} like \'%classn-web-%\' order by rowid desc limit 6').fetchall()
                    for r in rows:
                        print("      web.." + str(r[0])[-6:], {k: (mask(v) if isinstance(v, str) else v) for k, v in zip(tok, r[1:])})
                    if not rows:
                        print("      (no row whose id contains classn-web-)")
            total = con.execute(f'select count(distinct {sid}) from "{msg}"').fetchone()[0]
            web = con.execute(f'select count(distinct {sid}) from "{msg}" where {sid} like \'%classn-web-%\'').fetchone()[0]
            print(f"    messages table {msg}: {total} sessions in all, {web} web sessions (id contains classn-web-)")
            q = (f'select {sid}, role, count(*), {size}, {big} from "{msg}" where {sid} in '
                 f'(select {sid} from "{msg}" where {sid} like \'%classn-web-%\' group by {sid} order by max(rowid) desc limit 8) group by {sid}, role order by {sid}')
            cur = None
            for s, role, n, chars, biggest in con.execute(q):
                if s != cur:
                    print(f"      web..{str(s)[-6:]}")
                    cur = s
                print(f"        {str(role):<10} {n:>4} messages | {chars:>8} chars | largest {biggest}")
            per = con.execute(f'select {sid}, sum(role = \'user\'), sum(role = \'assistant\'), sum(role = \'tool\') from "{msg}" where {sid} like \'%classn-web-%\' group by {sid}').fetchall()
            if per:
                users = sum(r[1] or 0 for r in per)
                multi = sum(1 for r in per if (r[1] or 0) > 1)
                print(f"    web sessions holding MORE THAN ONE user turn: {multi} of {len(per)}  (more than 0 = Hermes keeps the session across turns)")
                if users:
                    print(f"    {users} questions -> {sum(r[2] or 0 for r in per)} model replies ({sum(r[2] or 0 for r in per) / users:.1f} per question), {sum(r[3] or 0 for r in per)} tool results")
        except sqlite3.Error as e:
            print(f"    could not read {msg}: {e}")
        finally:
            con.close()
    if not found:
        files = [f for f in glob.glob(os.path.join(HOME, "sessions", "**", "*"), recursive=True) if os.path.isfile(f)]
        web = [f for f in files if "classn-web-" in os.path.basename(f)]
        print(f"  no SQLite table with session id + role; sessions/ has {len(files)} files, {len(web)} named classn-web-*")
        for f in sorted(web, key=os.path.getmtime)[-6:]:
            roles = {}
            try:
                body = open(f, encoding="utf-8", errors="replace").read()
                for r in re.findall(r'"role"\s*:\s*"(\w+)"', body):
                    roles[r] = roles.get(r, 0) + 1
                print(f"    web..{os.path.splitext(os.path.basename(f))[0][-6:]}: {len(body)} chars, roles {roles}")
            except OSError:
                pass


def main():
    cfg, text, servers = {}, "", {}
    try:
        cfg, text, how = load_config()
        servers = part_a(cfg, how)
    except Exception as e:
        print(f"A failed: {type(e).__name__}: {mask(e)}")
    for label, fn in (("B", lambda: part_b(servers)), ("C", lambda: part_c(cfg, text)), ("D", part_d)):
        try:
            fn()
        except Exception as e:
            print(f"{label} failed: {type(e).__name__}: {mask(e)}")
            print("  at " + mask(traceback.format_exc().strip().splitlines()[-3].strip()))
    print("\ndone - nothing was changed")


if __name__ == "__main__":
    main()
