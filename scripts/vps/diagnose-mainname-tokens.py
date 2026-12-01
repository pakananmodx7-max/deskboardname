#!/usr/bin/env python3
"""
READ-ONLY measurement (D4) of what one model call costs in Hermes, from Hermes's
own session store (state.db, schema of Hermes Agent v0.23.0). Run INSIDE the
Hermes container; Python 3 standard library only:

  docker exec -i <hermes> python3 - < /tmp/diagnose-mainname-tokens.py

It opens the database read-only, writes nothing, starts nothing, calls no model.
It prints numbers, tool names, platform names and section labels only - never a
prompt's text, a memory entry, a message, a key or a person's name.

  1. per platform: sessions, model calls, input / cached / output tokens,
     and input tokens PER MODEL CALL (the number a job total hides)
  2. the last web sessions (id contains classn-web-), one line each
  3. extra model calls that are not the answer itself (session_model_usage.task)
  4. the stored SYSTEM PROMPT of the newest web and the newest chat-app session:
     total size and the size of its known blocks (skills index, memory, user profile)
  5. the stored tools[] array of those sessions: total size and size per tool
  6. what a tool round adds: tool results kept per web session

Environment (optional): HERMES_HOME (default /opt/data), STATE_DB (explicit path).
"""
import json
import os
import re
import sqlite3

HOME = os.environ.get("HERMES_HOME", "/opt/data")
WEB = "%classn-web-%"


def head(t):
    print(f"\n== {t}", flush=True)


def find_db():
    explicit = os.environ.get("STATE_DB")
    if explicit:
        return explicit
    best = None
    for root, dirs, files in os.walk(HOME):
        dirs[:] = [d for d in dirs if d not in ("node_modules", ".git", "venv", ".venv", "__pycache__", "skills")]
        if root.count(os.sep) - HOME.count(os.sep) > 4:
            dirs[:] = []
        for f in files:
            if not f.endswith((".db", ".sqlite", ".sqlite3")):
                continue
            p = os.path.join(root, f)
            try:
                con = sqlite3.connect(f"file:{p}?mode=ro", uri=True, timeout=5)
                cols = [r[1] for r in con.execute("pragma table_info('sessions')")]
                con.close()
            except sqlite3.Error:
                continue
            if "api_call_count" in cols and (best is None or os.path.getmtime(p) > os.path.getmtime(best)):
                best = p
    return best


def cols(con, table):
    return [r[1] for r in con.execute(f"pragma table_info('{table}')")]


def n(v):
    return 0 if v is None else int(v)


def per_call(tokens, calls):
    return f"{tokens / calls:,.0f}" if calls else "-"


# Hermes v0.23.0 stores a call's prompt in three columns: input_tokens (NOT served from the provider's
# cache), cache_read_tokens and cache_write_tokens. What the model was sent per call is their sum; what
# the API server reports to a client as prompt_tokens is that same sum (agent/usage_pricing.py).
PROMPT_NOTE = "prompt/call = (input + cache_read + cache_write) / model calls = what ONE call sends; 'input' alone is only the part not served from cache"


def part1(con, sc):
    head("1. per platform: tokens per model call (sessions table)")
    extra = [c for c in ("cache_read_tokens", "cache_write_tokens", "reasoning_tokens") if c in sc]
    q = (f"select coalesce(source, '?'), count(*), sum(api_call_count), sum(input_tokens), sum(output_tokens)"
         f"{''.join(f', sum({c})' for c in extra)} from sessions group by 1 order by 3 desc")
    print(f"  {'platform':<14}{'sessions':>9}{'calls':>8}{'input':>12}{'output':>10}" + "".join(f"{c.replace('_tokens', ''):>12}" for c in extra) + f"{'prompt/call':>13}")
    for row in con.execute(q):
        src, s, calls, tin, tout = row[0], n(row[1]), n(row[2]), n(row[3]), n(row[4])
        cached = sum(n(v) for c, v in zip(extra, row[5:]) if c.startswith("cache_"))
        print(f"  {str(src)[:13]:<14}{s:>9}{calls:>8}{tin:>12,}{tout:>10,}" + "".join(f"{n(v):>12,}" for v in row[5:]) + f"{per_call(tin + cached, calls):>13}")
    print("  " + PROMPT_NOTE)


def part2(con, sc):
    head("2. the last web sessions (id contains classn-web-)")
    want = [c for c in ("api_call_count", "input_tokens", "cache_read_tokens", "output_tokens", "reasoning_tokens", "message_count", "tool_call_count") if c in sc]
    rows = con.execute(f"select id, source, {', '.join(want)} from sessions where id like ? order by started_at desc limit 12", (WEB,)).fetchall()
    if not rows:
        print("  none found")
        return
    print(f"  {'session':<10}{'platform':<12}" + "".join(f"{c.replace('_tokens', '').replace('_count', ''):>12}" for c in want) + f"{'prompt/call':>13}")
    for r in rows:
        d = dict(zip(want, r[2:]))
        prompt = n(d.get("input_tokens")) + n(d.get("cache_read_tokens"))
        print(f"  ..{str(r[0])[-6:]:<8}{str(r[1])[:11]:<12}" + "".join(f"{n(d[c]):>12,}" for c in want) + f"{per_call(prompt, n(d.get('api_call_count'))):>13}")
    print("  " + PROMPT_NOTE)


def part3(con):
    head("3. model calls that are not the answer itself (session_model_usage, web sessions)")
    if not cols(con, "session_model_usage"):
        print("  table not present in this version")
        return
    rows = con.execute("select case when task = '' then '(main answer loop)' else task end, model, sum(api_call_count), sum(input_tokens), sum(cache_read_tokens), sum(output_tokens) "
                       "from session_model_usage where session_id like ? group by 1, 2 order by 4 desc", (WEB,)).fetchall()
    if not rows:
        print("  no rows for web sessions")
    for task, model, calls, tin, cached, tout in rows:
        print(f"  {str(task)[:28]:<30}{str(model)[:26]:<28} calls {n(calls):>5}  input {n(tin):>10,}  cached {n(cached):>9,}  output {n(tout):>8,}  prompt/call {per_call(n(tin) + n(cached), n(calls))}")


BLOCKS = [
    ("skills index (<available_skills>)", r"<available_skills>.*?</available_skills>"),
    ("skills section (## Skills … end of index)", r"## Skills.*?</available_skills>"),
    ("memory block (MEMORY …)", r"═{10,}\nMEMORY \(your personal notes\).*?(?=\n═{10,}\n(?:USER PROFILE)|\n## |\Z)"),
    ("user profile block (USER PROFILE …)", r"═{10,}\nUSER PROFILE \(who the user is\).*?(?=\n## |\n═{10,}\nMEMORY|\Z)"),
]


def prompt_of(con, sc, session_id):
    if "system_prompt_hash" in sc and cols(con, "system_prompts"):
        row = con.execute("select coalesce(sp.prompt, s.system_prompt) from sessions s left join system_prompts sp on sp.hash = s.system_prompt_hash where s.id = ?", (session_id,)).fetchone()
    else:
        row = con.execute("select system_prompt from sessions where id = ?", (session_id,)).fetchone()
    return row[0] if row and row[0] else None


def tools_of(con, sc, session_id):
    if "tool_names" not in sc:
        return None
    row = con.execute("select tool_names from sessions where id = ?", (session_id,)).fetchone()
    raw = row[0] if row else None
    if not raw:
        return None
    if cols(con, "system_prompts") and re.fullmatch(r"[0-9a-f]{16,128}", str(raw)):
        hit = con.execute("select prompt from system_prompts where hash = ?", (raw,)).fetchone()
        raw = hit[0] if hit else None
    try:
        return json.loads(raw) if raw else None
    except ValueError:
        return None


def newest(con, where, args=()):
    row = con.execute(f"select id, source from sessions where {where} and api_call_count > 0 order by started_at desc limit 1", args).fetchone()
    return row if row else (None, None)


def part4and5(con, sc):
    picks = [("newest WEB session", *newest(con, "id like ?", (WEB,)))]
    for src in ("telegram",):
        picks.append((f"newest {src} session", *newest(con, "source = ? and id not like ?", (src, WEB))))
    for label, sid, source in picks:
        head(f"4. system prompt - {label}" + (f" (platform {source})" if sid else ""))
        if not sid:
            print("  no such session")
            continue
        prompt = prompt_of(con, sc, sid)
        if not prompt:
            print("  no stored system prompt for this session")
        else:
            print(f"  total: {len(prompt):,} characters, {len(prompt.encode()):,} bytes, {prompt.count(chr(10)) + 1:,} lines")
            for name, pattern in BLOCKS:
                m = re.search(pattern, prompt, re.S)
                if m:
                    extra = f", {len(re.findall(r'^\s*- ', m.group(0), re.M))} entries" if "index" in name else ""
                    print(f"    {name:<46} {len(m.group(0)):>8,} chars{extra}")
                else:
                    print(f"    {name:<46} not present")
            headings = re.findall(r"^#{1,3} [A-Za-z][A-Za-z0-9 /&\-]{1,40}$", prompt, re.M)
            print(f"    markdown headings (English labels only): {', '.join(dict.fromkeys(h.strip('# ') for h in headings)) or '-'}")
        head(f"5. tools[] sent with every model call - {label}")
        pin = tools_of(con, sc, sid)
        tools = pin.get("tools") if isinstance(pin, dict) else pin if isinstance(pin, list) else None
        if not tools:
            print("  no stored tools[] for this session")
            continue
        if tools and isinstance(tools[0], str):
            print(f"  {len(tools)} tool names stored (older format, no schemas): {', '.join(tools)}")
            continue
        sized = []
        for t in tools:
            fn = t.get("function", t) if isinstance(t, dict) else {}
            sized.append((str(fn.get("name", "?")), len(json.dumps(t, ensure_ascii=False).encode())))
        total = sum(b for _, b in sized)
        mcp = [(nm, b) for nm, b in sized if nm.startswith("mcp_") or "classn" in nm]
        print(f"  {len(sized)} tools, {total:,} bytes of JSON in all  |  MCP tools: {len(mcp)} = {sum(b for _, b in mcp):,} bytes  |  Hermes built-in tools: {len(sized) - len(mcp)} = {total - sum(b for _, b in mcp):,} bytes")
        for nm, b in sorted(sized, key=lambda x: -x[1]):
            print(f"    {nm:<44} {b:>7,}")


def part6(con):
    head("6. what the tool rounds add (messages of web sessions)")
    mc = cols(con, "messages")
    if not mc:
        print("  no messages table")
        return
    tok = "sum(coalesce(token_count, 0))" if "token_count" in mc else "0"
    for role, cnt, chars, biggest, tokens in con.execute(
            f"select role, count(*), coalesce(sum(length(content)), 0), coalesce(max(length(content)), 0), {tok} from messages where session_id like ? group by role order by 3 desc", (WEB,)):
        print(f"  {str(role):<10} {n(cnt):>5} messages  {n(chars):>9,} chars  largest {n(biggest):>7,}" + (f"  token_count {n(tokens):,}" if n(tokens) else ""))
    if "tool_name" in mc:
        print("  tool results by tool (count, total chars, largest):")
        for name, cnt, chars, biggest in con.execute(
                "select coalesce(tool_name, '?'), count(*), coalesce(sum(length(content)), 0), coalesce(max(length(content)), 0) from messages where session_id like ? and role = 'tool' group by 1 order by 3 desc limit 15", (WEB,)):
            print(f"    {str(name)[:44]:<46} {n(cnt):>4}  {n(chars):>9,}  {n(biggest):>7,}")


def main():
    path = find_db()
    if not path or not os.path.exists(path):
        print(f"no Hermes session database found under {HOME} (set STATE_DB=<path>)")
        return
    print(f"database: {os.path.relpath(path, HOME) if path.startswith(HOME) else path} ({os.path.getsize(path):,} bytes), opened read-only")
    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=10)
    sc = cols(con, "sessions")
    for label, fn in (("1", lambda: part1(con, sc)), ("2", lambda: part2(con, sc)), ("3", lambda: part3(con)), ("4-5", lambda: part4and5(con, sc)), ("6", lambda: part6(con))):
        try:
            fn()
        except Exception as e:
            print(f"part {label} failed: {type(e).__name__}: {str(e)[:160]}")
    con.close()
    print("\ndone - nothing was changed")


if __name__ == "__main__":
    main()
