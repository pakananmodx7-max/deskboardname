#!/usr/bin/env python3
"""
READ-ONLY diagnosis of เมนเนม's document tools and token use, run INSIDE the
Hermes container on the VPS (Python 3 standard library only):

  docker exec -i <hermes> python3 - < scripts/vps/diagnose-mainname.py

It changes nothing. It prints names, counts, sizes and yes/no — never a token,
key, password, environment value, e-mail, person's name or message content.

  A. the MCP server "classn" as Hermes started it: its process and command line
  B. a SECOND copy of that server, started with the same command and environment,
     asked over MCP (no model): which tools it offers, how big each tool's schema is,
     and the answers of get_school_profile / search_staff / search_templates /
     list_classrooms, reduced to counts and yes/no
  C. what Hermes itself adds to every model call: sizes of its prompt files,
     memory and skills, and the config keys that choose toolsets / turns
  D. Hermes's own session store: for the web sessions (classn-web-…), how many
     model and tool messages one question produced and how large they were

Options (environment): MATCH=<text in the MCP server's command line> (default "classn"),
HERMES_HOME (default /opt/data).
"""
import glob
import json
import os
import re
import sqlite3
import subprocess
import sys
import time

MATCH = os.environ.get("MATCH", "classn")
HOME = os.environ.get("HERMES_HOME", "/opt/data")
DOC8 = ["search_documents", "search_templates", "get_document_outline", "get_document_fields",
        "check_document", "list_document_proposals", "search_staff", "get_school_profile"]
SECRETISH = re.compile(r"(key|token|secret|password|passwd|auth|cookie|bearer)", re.I)


def head(t):
    print(f"\n== {t}")


def find_server():
    found = []
    for d in glob.glob("/proc/[0-9]*"):
        try:
            argv = open(f"{d}/cmdline", "rb").read().split(b"\0")
            argv = [a.decode("utf-8", "replace") for a in argv if a]
            if not argv or MATCH not in " ".join(argv) or "diagnose-mainname" in " ".join(argv):
                continue
            if not re.search(r"(node|python|npx|deno|bun)", os.path.basename(argv[0])):
                continue
            env = {}
            for kv in open(f"{d}/environ", "rb").read().split(b"\0"):
                if b"=" in kv:
                    k, v = kv.split(b"=", 1)
                    env[k.decode()] = v.decode("utf-8", "replace")
            found.append({"pid": int(d[6:]), "argv": argv, "env": env, "cwd": os.readlink(f"{d}/cwd")})
        except (OSError, PermissionError):
            continue
    return found


class Mcp:
    def __init__(self, argv, env, cwd):
        self.p = subprocess.Popen(argv, env=env, cwd=cwd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, bufsize=1)
        self.n = 0

    def call(self, method, params=None, timeout=60):
        self.n += 1
        msg = {"jsonrpc": "2.0", "id": self.n, "method": method}
        if params is not None:
            msg["params"] = params
        self.p.stdin.write(json.dumps(msg) + "\n")
        self.p.stdin.flush()
        end = time.time() + timeout
        while time.time() < end:
            line = self.p.stdout.readline()
            if not line:
                break
            try:
                r = json.loads(line)
            except ValueError:
                continue
            if r.get("id") == self.n:
                return r
        return {"error": {"message": "no answer (timeout or the server exited)"}}

    def notify(self, method):
        self.p.stdin.write(json.dumps({"jsonrpc": "2.0", "method": method}) + "\n")
        self.p.stdin.flush()

    def close(self):
        try:
            self.p.terminate()
            self.p.wait(5)
        except Exception:
            self.p.kill()


def payload(result):
    """the tool's answer as data, from structuredContent or the first text block"""
    res = result.get("result") or {}
    if res.get("structuredContent"):
        return res["structuredContent"], bool(res.get("isError"))
    for c in res.get("content") or []:
        if c.get("type") == "text":
            try:
                return json.loads(c["text"]), bool(res.get("isError"))
            except ValueError:
                return {"text_chars": len(c["text"]), "first_words": re.sub(r"\s+", " ", c["text"])[:80] if res.get("isError") else None}, bool(res.get("isError"))
    err = result.get("error") or {}
    return {"rpc_error": str(err.get("message", ""))[:160]}, True


def unwrap(d):
    # some bridges return {ok, data}, some the data itself
    if isinstance(d, dict) and "data" in d and isinstance(d["data"], dict):
        return d["data"]
    return d


def summarise(name, d, is_error):
    d = unwrap(d)
    out = {"error": is_error}
    if is_error or not isinstance(d, dict):
        out["detail"] = d if isinstance(d, dict) and ("rpc_error" in d or "first_words" in d) else str(type(d).__name__)
        return out
    if name == "get_school_profile":
        s = d.get("school")
        out["school_found"] = isinstance(s, dict)
        if isinstance(s, dict):
            out["school_fields_filled"] = sorted(k for k, v in s.items() if v not in (None, "", [], {}))
        out["signers"] = len(d.get("signers") or [])
        out["signer_titles_filled"] = sum(1 for g in d.get("signers") or [] if isinstance(g, dict) and (g.get("title") or g.get("position")))
    elif name == "search_staff":
        st = d.get("staff") or []
        out["staff"] = len(st)
        out["with_director_position"] = sum(1 for p in st if "ผู้อำนวยการ" in json.dumps(p, ensure_ascii=False))
        out["note_present"] = bool(d.get("note"))
    elif name == "search_templates":
        t = d.get("templates") or []
        out["templates"] = len(t)
        out["usable"] = sum(1 for x in t if x.get("usable"))
        out["categories"] = sorted({x.get("category") for x in t if x.get("category")})
    elif name == "list_classrooms":
        c = d.get("classrooms", d if isinstance(d, list) else [])
        out["classrooms"] = len(c) if isinstance(c, list) else "?"
    return out


def part_b(server):
    head("B. a second copy of the MCP server, asked directly (no model)")
    m = Mcp(server["argv"], server["env"], server["cwd"])
    try:
        init = m.call("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "classn-diagnose", "version": "1"}})
        if "error" in init:
            print("initialize failed:", init["error"].get("message"))
            return
        info = (init.get("result") or {}).get("serverInfo") or {}
        print("server:", info.get("name"), info.get("version"))
        m.notify("notifications/initialized")
        listed = m.call("tools/list")
        tools = (listed.get("result") or {}).get("tools") or []
        names = [t["name"] for t in tools]
        print(f"tools offered: {len(tools)}")
        print("  " + ", ".join(names))
        print("8 document read tools offered:", {n: (n in names) for n in DOC8})
        total = 0
        print("schema + description size per tool (bytes, what the model is sent):")
        for t in tools:
            b = len(json.dumps({"name": t["name"], "description": t.get("description"), "inputSchema": t.get("inputSchema")}, ensure_ascii=False).encode())
            total += b
            print(f"  {t['name']:<34} {b}")
        print(f"  total {total} bytes for {len(tools)} tools")
        for name in ["list_classrooms", "get_school_profile", "search_staff", "search_templates"]:
            r = m.call("tools/call", {"name": name, "arguments": {}})
            data, is_error = payload(r)
            raw = json.dumps((r.get("result") or {}), ensure_ascii=False)
            print(f"call {name:<20} offered={name in names} answer_bytes={len(raw.encode())} ->", json.dumps(summarise(name, data, is_error), ensure_ascii=False))
    finally:
        m.close()
        err = (m.p.stderr.read() or "") if m.p.stderr else ""
        lines = [re.sub(r"[A-Za-z0-9_\-]{24,}", "<…>", l) for l in err.splitlines() if l.strip()]
        if lines:
            print("server log (last lines, long strings masked):")
            for l in lines[-6:]:
                print("  " + l[:200])


def part_c():
    head("C. what Hermes adds to each model call (sizes only)")
    for rel in ["SOUL.md", "AGENTS.md", "USER.md", "memories/MEMORY.md", "memories/USER.md", "MEMORY.md", "config.yaml", ".hermes.md"]:
        p = os.path.join(HOME, rel)
        if os.path.isfile(p):
            print(f"  {rel:<22} {os.path.getsize(p)} bytes")
    skills = glob.glob(os.path.join(HOME, "skills", "**", "SKILL.md"), recursive=True)
    print(f"  skills: {len(skills)} SKILL.md files, {sum(os.path.getsize(s) for s in skills)} bytes in total")
    cfg = os.path.join(HOME, "config.yaml")
    if os.path.isfile(cfg):
        print("  config keys that shape every call (values shown only for non-secret keys):")
        want = re.compile(r"^(\s*)(toolsets|enabled_toolsets|disabled_toolsets|platform_toolsets|api_server|telegram|cli|max_turns|max_iterations|max_tool_calls|compression|context|memory|memory_enabled|user_profile_enabled|skills|model|provider|include|exclude|mcp_servers|classn\w*|nudge_interval|session\w*|reasoning\w*)\s*:(.*)$")
        for line in open(cfg, encoding="utf-8", errors="replace"):
            m = want.match(line.rstrip("\n"))
            if not m:
                continue
            key, val = m.group(2), m.group(3).strip()
            if SECRETISH.search(key) or SECRETISH.search(val) or "http" in val:
                val = "<hidden>"
            print(f"    {m.group(1)}{key}: {val[:220]}")


def part_d():
    head("D. Hermes session store: one question = how many model calls, how much context")
    dbs = [p for p in glob.glob(os.path.join(HOME, "**", "*.db"), recursive=True) if os.path.getsize(p) > 0][:6]
    if not dbs:
        print("  no .db file under", HOME)
    for path in dbs:
        try:
            con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        except sqlite3.Error as e:
            print("  cannot open", path, e)
            continue
        tables = [r[0] for r in con.execute("select name from sqlite_master where type='table'")]
        cols = {t: [r[1] for r in con.execute(f"pragma table_info('{t}')")] for t in tables}
        print(f"  {os.path.relpath(path, HOME)}: tables {', '.join(f'{t}({len(c)})' for t, c in cols.items())[:400]}")
        msg = next((t for t in tables if {"session_id", "role"} <= set(cols[t])), None)
        if not msg:
            continue
        content = next((c for c in ("content", "text", "body") if c in cols[msg]), None)
        sess = next((t for t in tables if t != msg and "id" in cols[t] and any(c in cols[t] for c in ("input_tokens", "message_count", "source", "started_at"))), None)
        if sess:
            tok = [c for c in cols[sess] if re.search(r"token|count|source|model", c)]
            print(f"    session table {sess}: columns {', '.join(tok)}")
            q = f"select id, {', '.join(tok) or 'null'} from {sess} where id like 'classn-web-%' order by rowid desc limit 8"
            for r in con.execute(q):
                print("     ", "web-" + r[0][-6:], dict(zip(tok, r[1:])))
        size = f"sum(length({content}))" if content else "0"
        print(f"    messages in the last 8 web sessions (role: count / chars):")
        q = f"select session_id, role, count(*), {size}, max(length({content or 'role'})) from {msg} where session_id like 'classn-web-%' and session_id in (select session_id from {msg} where session_id like 'classn-web-%' group by session_id order by max(rowid) desc limit 8) group by session_id, role order by session_id"
        cur = None
        for sid, role, n, chars, biggest in con.execute(q):
            if sid != cur:
                print(f"      web-{sid[-6:]}")
                cur = sid
            print(f"        {role:<10} {n:>4} messages · {chars or 0:>8} chars · largest {biggest or 0}")
        user_n = con.execute(f"select count(*) from {msg} where session_id like 'classn-web-%' and role = 'user'").fetchone()[0]
        asst_n = con.execute(f"select count(*) from {msg} where session_id like 'classn-web-%' and role = 'assistant'").fetchone()[0]
        tool_n = con.execute(f"select count(*) from {msg} where session_id like 'classn-web-%' and role = 'tool'").fetchone()[0]
        if user_n:
            print(f"    all web sessions: {user_n} questions → {asst_n} model replies ({asst_n / user_n:.1f} per question), {tool_n} tool results")
        con.close()


def main():
    head("A. the MCP server as Hermes started it")
    servers = find_server()
    if not servers:
        sys.exit(f"no running process with '{MATCH}' in its command line — set MATCH=<part of the command>")
    for s in servers:
        names = sorted(s["env"])
        shown = [n for n in names if n.startswith(("CLASSN_", "SUPABASE_", "HERMES_", "MCP_"))]
        print(f"pid {s['pid']}: {' '.join(s['argv'])[:200]}")
        print(f"  cwd {s['cwd']} · {len(names)} env variables; Class N ones (names only): {', '.join(shown)}")
    server = max(servers, key=lambda s: s["pid"])
    part_b(server)
    part_c()
    part_d()
    print("\ndone — nothing was changed")


if __name__ == "__main__":
    main()
