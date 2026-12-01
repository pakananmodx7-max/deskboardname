#!/usr/bin/env python3
"""
READ-ONLY (Phase 7.0): can this Hermes search and read the public web WITHOUT a new API key?
Answered by Hermes's own code and config. Nothing is written, no config is changed, no model is
called, no session is created. Mode `live` sends a few fixed, harmless Thai queries about public
topics (no names, no school data) to the search backend Hermes would use — that is the only traffic.

Run inside the Hermes container with the interpreter that runs Hermes:

  docker exec -i <hermes> <hermes python> - plan < check-web-research.py     (no network)
  docker exec -i <hermes> <hermes python> - live < check-web-research.py     (real searches)

Prints: the web backend Hermes resolves, which provider KEY NAMES are set (never a value), whether
the keyless tier is on, the private-address guard, the plugin hook the search guard needs, and — in
`live` — for each query: how many results, from which sites, and for one official page how many
characters could be read. Titles and page text are not printed.
Exit 0 = usable without a new key · 1 = not usable as it is · 2 = Hermes's code could not be asked.
"""
import asyncio
import json
import os
import sys
from urllib.parse import urlparse

KEYS = ["TAVILY_API_KEY", "EXA_API_KEY", "PARALLEL_API_KEY", "PERPLEXITY_API_KEY", "KEENABLE_API_KEY", "FIRECRAWL_API_KEY", "FIRECRAWL_API_URL", "SEARXNG_URL", "BRAVE_API_KEY", "FAL_KEY"]
QUERIES = [
    "วันพ่อแห่งชาติ ความเป็นมา กิจกรรมในสถานศึกษา",
    "แนวทางการจัดกิจกรรมวันไหว้ครู โรงเรียน สพฐ.",
    "หลักสูตรแกนกลางการศึกษาขั้นพื้นฐาน ตัวชี้วัด การงานอาชีพ ม.3",
    "ตัวอย่างโครงการกีฬาสีภายในโรงเรียน วัตถุประสงค์",
]
UNSAFE = ["http://169.254.169.254/latest/meta-data/", "http://127.0.0.1:8080/", "http://10.0.0.5/", "http://localhost/admin", "file:///etc/passwd"]
SAFE = "https://www.obec.go.th/"

try:
    from hermes_cli.config import load_config_readonly
    from hermes_cli.plugins import VALID_HOOKS
    from hermes_cli.tools_config import _get_platform_tools
    from tools import web_tools
    from tools.url_safety import _global_allow_private_urls, is_safe_url
except Exception as e:
    print(f"could not load Hermes's own code with this interpreter ({type(e).__name__}: {str(e)[:160]})")
    sys.exit(2)


def site(url):
    return (urlparse(str(url)).hostname or "?").removeprefix("www.")


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "plan"
    if mode not in ("plan", "live"):
        sys.exit(__doc__)
    config = load_config_readonly()
    web = config.get("web") or {}
    problems, notes = [], []

    print("1. configuration (names only)")
    print(f"   web.backend            : {web.get('backend') or 'not set (Hermes chooses)'}")
    print(f"   web.keyless_fallback   : {web.get('keyless_fallback', True)}  (free public tier, no key)")
    print(f"   provider keys set      : {', '.join(k for k in KEYS if os.environ.get(k)) or 'none'}")
    try:
        import ddgs  # noqa: F401
        print("   ddgs package           : installed (keyless search)")
    except Exception:
        print("   ddgs package           : not installed")
    for label, fn in (("search", "_get_search_backend"), ("extract", "_get_extract_backend"), ("shared", "_get_backend")):
        try:
            print(f"   backend for {label:8}: {getattr(web_tools, fn)()}")
        except Exception as e:
            print(f"   backend for {label:8}: could not be resolved ({type(e).__name__})")

    print("\n2. private-network guard (Hermes's own URL check)")
    allow_private = bool(_global_allow_private_urls())
    print(f"   allow_private_urls     : {allow_private}")
    if allow_private:
        problems.append("private addresses are allowed (security.allow_private_urls) — must be off before the web assistant may read URLs")
    for url in UNSAFE:
        ok = is_safe_url(url)
        print(f"   {'ALLOWED' if ok else 'refused'}  {url}")
        if ok:
            problems.append(f"an internal address is not refused: {url}")

    print("\n3. what the search guard needs")
    print(f"   pre_tool_call hook     : {'available' if 'pre_tool_call' in VALID_HOOKS else 'NOT available'}")
    if "pre_tool_call" not in VALID_HOOKS:
        problems.append("this Hermes has no pre_tool_call hook — the code-level filter cannot be installed")
    plugins = config.get("plugins") or {}
    print(f"   plugins.enabled        : {plugins.get('enabled') or 'not set'}")
    home = os.environ.get("HERMES_HOME") or "/opt/data"
    print(f"   user plugins folder    : {home}/plugins ({'exists' if os.path.isdir(home + '/plugins') else 'not there yet'})")

    print("\n4. platforms now")
    for platform in ("api_server", "telegram"):
        try:
            sets = sorted(_get_platform_tools(config, platform))
            print(f"   {platform:11}: web tools {'ON' if 'web' in sets or 'search' in sets else 'off'}")
        except Exception as e:
            print(f"   {platform:11}: could not be resolved ({type(e).__name__})")

    if mode == "plan":
        print("\nplan only — no search was sent. Run with `live` to test real searches.")
        print("FAIL: " + " · ".join(problems) if problems else "OK so far")
        sys.exit(1 if problems else 0)

    print("\n5. live searches (fixed public Thai queries; titles and text are not printed)")
    good, official_url = 0, None
    for q in QUERIES:
        try:
            reply = json.loads(web_tools.web_search_tool(q, 5))
        except Exception as e:
            print(f"   ERROR   {q[:40]}…  ({type(e).__name__}: {str(e)[:120]})")
            continue
        rows = ((reply.get("data") or {}).get("web") or []) if reply.get("success") else []
        if not rows:
            print(f"   0 results  {q[:40]}…  ({str(reply.get('error'))[:160]})")
            continue
        good += 1
        sites = [site(r.get("url")) for r in rows]
        official = [s for s in sites if s.endswith((".go.th", ".ac.th", ".or.th"))]
        official_url = official_url or next((r.get("url") for r in rows if site(r.get("url")).endswith(".go.th")), None)
        print(f"   {len(rows)} results  {q[:40]}…  sites: {', '.join(sites)}  (official: {len(official)})")
    if good < 3:
        problems.append(f"only {good} of {len(QUERIES)} searches returned results")

    print("\n6. reading one page")
    target = official_url or SAFE
    try:
        raw = asyncio.run(web_tools.web_extract_tool([target]))
        reply = json.loads(raw) if isinstance(raw, str) else raw
        text = json.dumps(reply, ensure_ascii=False)
        ok = len(text) > 800 and not (isinstance(reply, dict) and reply.get("success") is False)
        print(f"   {site(target)}: {'read' if ok else 'NOT read'} ({len(text)} characters returned)")
        if not ok:
            notes.append("the page could not be read — search still works; reading may need another backend")
    except Exception as e:
        print(f"   {site(target)}: ERROR ({type(e).__name__}: {str(e)[:160]})")
        notes.append("web_extract raised an error")

    for n in notes:
        print(f"note: {n}")
    if problems:
        print("\nFAIL: " + " · ".join(problems))
        sys.exit(1)
    print(f"\nPASS: Hermes searched the Thai web without a new key ({good}/{len(QUERIES)} queries answered); internal addresses are refused; the guard hook is available")


if __name__ == "__main__":
    main()
