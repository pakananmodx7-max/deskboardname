#!/usr/bin/env python3
"""
Web research for the WEB assistant only, behind the Class N research guard. Run INSIDE the Hermes
container. Every mode that writes makes a backup of config.yaml first and refuses, changing nothing,
when the file does not look as expected.

  plan           what is set now and what each step would change (writes nothing)
  enable-guard   write guard.json, add the plugin to plugins.enabled        (Hermes must be restarted to load it)
  verify-guard   RUN WITH HERMES'S INTERPRETER: load plugins with Hermes's own loader in this process and ask
                 its own pre_tool_call path whether the guard refuses personal data and internal addresses for
                 a web session, lets a public query through, and leaves the chat app alone. No model, no search.
  enable-web     add `web` (web_search, web_extract) to platform_toolsets.api_server — only when the guard is
                 installed and enabled. No restart: read when the next web request builds its agent.
  disable-web    take `web` off that list again
  disable-guard  take the plugin off plugins.enabled (refused while `web` is still on the list)

Nothing here touches the chat app's tools, the classn MCP servers, memory or skills. No key is added.
Environment: CONFIG (default /opt/data/config.yaml) · TELEGRAM_ID (only if verify-guard says staff names could
not be loaded: the numeric id the existing connection was linked for, stated by the owner).
"""
import json
import os
import re
import shutil
import sys
import time

CONFIG = os.environ.get("CONFIG", "/opt/data/config.yaml")
HOME = os.path.dirname(CONFIG)
PLUGIN = "classn_research_guard"
PLUGIN_DIR = os.path.join(HOME, "plugins", PLUGIN)
FILES = ("plugin.yaml", "__init__.py", "guard.py")
WEB_SESSION = "classn-web-0123456789abcdef"


def indent(line):
    return len(line) - len(line.lstrip(" "))


def read():
    text = open(CONFIG, encoding="utf-8").read()
    lines = text.split("\n")
    if any("\t" in l[: indent(l) + 1] for l in lines):
        sys.exit("config.yaml is indented with tabs - not edited")
    return lines


def top(lines, key):
    for i, l in enumerate(lines):
        if re.match(rf"^{re.escape(key)}:\s*(#.*)?$", l):
            return i
    return None


def block_end(lines, start):
    end = start + 1
    while end < len(lines) and (not lines[end].strip() or indent(lines[end]) > 0):
        end += 1
    while end > start + 1 and not lines[end - 1].strip():
        end -= 1
    return end


def backup(tag):
    base = f"{CONFIG}.bak-{tag}-{time.strftime('%Y%m%d%H%M%S')}"
    path, n = base, 1
    while os.path.exists(path):
        n += 1
        path = f"{base}-{n}"
    shutil.copy2(CONFIG, path)
    return path


def write(lines, tag):
    path = backup(tag)
    open(CONFIG, "w", encoding="utf-8").write("\n".join(lines))
    print(f"written. backup: {path}")


def inline_list(line):
    m = re.match(r"^(\s*[A-Za-z0-9_-]+:\s*)\[(.*)\]\s*(#.*)?$", line)
    return (m.group(1), [x.strip().strip("'\"") for x in m.group(2).split(",") if x.strip()]) if m else None


# ── plugins.enabled ──────────────────────────────────────────────────
def enabled_plugins(lines):
    """(names, how) — how tells the editor where the list is: None | ('inline', i) | ('block', i, item_indent, end)"""
    p = top(lines, "plugins")
    if p is None:
        if any(re.match(r"^plugins:\s*\S", l) and not re.match(r"^plugins:\s*#", l) for l in lines):
            sys.exit("`plugins:` is written on one line - not edited; change it by hand")
        return [], None
    end = block_end(lines, p)
    for i in range(p + 1, end):
        if re.match(r"^\s+enabled:", lines[i]) and indent(lines[i]) == min(indent(l) for l in lines[p + 1:end] if l.strip() and not l.lstrip().startswith("#")):
            got = inline_list(lines[i])
            if got:
                return got[1], ("inline", i)
            if not re.match(r"^\s+enabled:\s*(#.*)?$", lines[i]):
                sys.exit(f"plugins.enabled (line {i + 1}) has a form this script does not edit")
            names, j = [], i + 1
            while j < end and (not lines[j].strip() or indent(lines[j]) > indent(lines[i])):
                m = re.match(r"^\s*-\s*['\"]?([^'\"#\s]+)", lines[j])
                if m:
                    names.append(m.group(1))
                j += 1
            return names, ("block", i, indent(lines[i]) + 2, j)
    return [], ("none", p)


def set_plugin(lines, on):
    names, how = enabled_plugins(lines)
    if on == (PLUGIN in names):
        return None
    if on:
        if how is None:
            while lines and not lines[-1].strip():
                lines.pop()
            return lines + ["plugins:", "  enabled:", f"    - {PLUGIN}", ""]
        if how[0] == "none":
            return lines[: how[1] + 1] + ["  enabled:", f"    - {PLUGIN}"] + lines[how[1] + 1:]
        if how[0] == "inline":
            head, items = inline_list(lines[how[1]])
            return lines[: how[1]] + [f"{head}[{', '.join(items + [PLUGIN])}]"] + lines[how[1] + 1:]
        _, i, item_indent, end = how
        last = max([k for k in range(i + 1, end) if lines[k].strip()], default=i)
        return lines[: last + 1] + [" " * item_indent + f"- {PLUGIN}"] + lines[last + 1:]
    if how[0] == "inline":
        head, items = inline_list(lines[how[1]])
        return lines[: how[1]] + [f"{head}[{', '.join(x for x in items if x != PLUGIN)}]"] + lines[how[1] + 1:]
    _, i, _, end = how
    return [l for k, l in enumerate(lines) if not (i < k < end and re.match(rf"^\s*-\s*['\"]?{PLUGIN}['\"]?\s*(#.*)?$", l))]


# ── platform_toolsets.api_server ─────────────────────────────────────
def api_toolsets(lines):
    pt = top(lines, "platform_toolsets")
    if pt is None:
        return None, None
    for i in range(pt + 1, block_end(lines, pt)):
        if re.match(r"^\s+api_server:", lines[i]):
            got = inline_list(lines[i])
            if not got:
                sys.exit(f"platform_toolsets.api_server (line {i + 1}) is not a one-line list - not edited")
            return i, got
    return None, None


def classn_env_file(lines):
    m = re.search(r"CLASSN_ENV_FILE['\"]?\s*:\s*['\"]?([^'\"\s#]+)", "\n".join(lines))
    return m.group(1) if m else None


def installed():
    return all(os.path.isfile(os.path.join(PLUGIN_DIR, f)) for f in FILES)


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "plan"
    lines = read()
    names, _ = enabled_plugins(lines)
    row, got = api_toolsets(lines)
    sets = got[1] if got else None
    env_file = classn_env_file(lines)

    if mode == "plan":
        print(f"config                      : {CONFIG}")
        print(f"guard files                 : {'in place' if installed() else 'not there yet'} ({PLUGIN_DIR})")
        print(f"plugins.enabled             : {names or 'not set'}  → guard {'ENABLED' if PLUGIN in names else 'not enabled'}")
        print(f"Class N connection for names: {'the env file of the classn MCP server' if env_file else 'NOT FOUND (CLASSN_ENV_FILE is not in config.yaml)'}")
        print(f"platform_toolsets.api_server: {sets if sets is not None else 'NOT SET (run toolsets-apply of the Phase 6 release first)'}")
        print(f"web tools on the web        : {'ON' if sets and 'web' in sets else 'off'}")
        print("\nsteps: enable-guard → restart Hermes → verify-guard → enable-web   (undo: disable-web, then disable-guard)")
        print("plan only - nothing was changed")
        return

    if mode == "enable-guard":
        if not installed():
            sys.exit(f"the guard's files are not in {PLUGIN_DIR} - nothing was changed")
        if not env_file:
            sys.exit("CLASSN_ENV_FILE was not found in config.yaml: the guard could not load staff names and would refuse every search - nothing was changed")
        settings = {"env_file": env_file, "scope": "web"}
        # the id the existing connection was linked for: stated by the owner (TELEGRAM_ID), or already written in
        # config.yaml for a Class N server — never guessed. Only needed when the env file does not hold it.
        stated = os.environ.get("TELEGRAM_ID", "").strip()
        found = re.search(r"(?:CLASSN_AGENT_TELEGRAM_ID|CLASSN_TELEGRAM_USER_ID|CLASSN_TELEGRAM_ID|CLASSN_AGENT_TELEGRAM_USER_ID|TELEGRAM_USER_ID)['\"]?\s*:\s*['\"]?([0-9]{4,15})", "\n".join(lines))
        if stated and not stated.isdigit():
            sys.exit("TELEGRAM_ID must be the numeric id - nothing was changed")
        if stated or found:
            settings["telegram_id"] = stated or found.group(1)
        with open(os.path.join(PLUGIN_DIR, "guard.json"), "w", encoding="utf-8") as f:
            json.dump(settings, f)
        new = set_plugin(lines, True)
        if new is None:
            print("the guard is already on plugins.enabled - config.yaml not changed")
        else:
            write(new, "research-guard")
        print("Hermes loads plugins when it starts: restart the Hermes container, then run verify-guard")
        return

    if mode == "verify-guard":
        if not installed() or PLUGIN not in names:
            sys.exit("FAIL: the guard is not installed and enabled")
        try:
            from hermes_cli.plugins import _get_pre_tool_call_directive_details as ask, discover_plugins
        except Exception as e:
            print(f"could not load Hermes's own code with this interpreter ({type(e).__name__}: {str(e)[:160]})")
            sys.exit(2)
        discover_plugins()
        blocked = lambda tool, args, session: getattr(ask(tool, args, session_id=session), "action", None) == "block"
        message = lambda tool, args, session: str(getattr(ask(tool, args, session_id=session), "message", "") or "")
        checks = [
            ("a 13-digit id in a query is refused (web)", blocked("web_search", {"query": "ตรวจสอบ 1234567890123"}, WEB_SESSION)),
            ("a phone number in a query is refused (web)", blocked("web_search", {"query": "ติดต่อ 0812345678"}, WEB_SESSION)),
            ("a child's name with a title is refused (web)", blocked("web_search", {"query": "เด็กชายทดสอบ สมมติ ผลการเรียน"}, WEB_SESSION)),
            ("an internal address is refused (web)", blocked("web_extract", {"urls": ["http://169.254.169.254/latest/meta-data/"]}, WEB_SESSION)),
            ("a local address is refused (web)", blocked("web_extract", {"urls": ["http://localhost:8080/"]}, WEB_SESSION)),
            ("the chat app is left alone", not blocked("web_search", {"query": "ติดต่อ 0812345678"}, "telegram:1")),
            ("other tools are left alone", not blocked("memory", {"action": "read"}, WEB_SESSION)),
        ]
        public = message("web_search", {"query": "วันพ่อแห่งชาติ ความเป็นมา"}, WEB_SESSION)
        checks.append(("staff names were loaded from Class N and a public query passes (web)", public == ""))
        for label, ok in checks:
            print(f"{'ok  ' if ok else 'FAIL'} {label}")
        if public:
            print(f"     the guard said: {public[:160]}")
        if not all(ok for _, ok in checks):
            sys.exit("\nFAIL: do not enable web tools")
        print("\nPASS: the guard loads in Hermes's own plugin system and decides as designed")
        return

    if mode == "enable-web":
        if not installed() or PLUGIN not in names:
            sys.exit("the guard is not installed and enabled - web tools are not added. Nothing was changed.")
        if sets is None:
            sys.exit("platform_toolsets.api_server is not set - run the Phase 6 toolsets-apply first. Nothing was changed.")
        if "web" in sets:
            print("`web` is already on the list - nothing was changed")
            return
        banned = {"terminal", "file", "browser", "code_execution", "delegation", "cronjob", "computer_use", "hermes-cli", "debugging", "safe", "coding", "image_gen"}
        if banned & set(sets):
            sys.exit(f"the list already holds toolsets the web assistant must not have ({sorted(banned & set(sets))}) - not edited")
        lines[row] = f"{got[0]}[{', '.join(sets + ['web'])}]"
        write(lines, "research-web")
        print(f"platform_toolsets.api_server: {sets + ['web']}")
        print("no restart needed: start a NEW web chat")
        return

    if mode == "disable-web":
        if sets is None or "web" not in sets:
            print("`web` is not on the list - nothing to do")
            return
        lines[row] = f"{got[0]}[{', '.join(x for x in sets if x != 'web')}]"
        write(lines, "research-web-off")
        print("web tools are off for the web assistant from the next NEW chat")
        return

    if mode == "disable-guard":
        if sets and "web" in sets:
            sys.exit("`web` is still on the web assistant's list - run disable-web first. Nothing was changed.")
        new = set_plugin(lines, False)
        if new is None:
            print("the guard is not on plugins.enabled - nothing to do")
            return
        write(new, "research-guard-off")
        print("the guard stops being loaded at the next restart of Hermes (its files are left in place)")
        return

    sys.exit(__doc__)


if __name__ == "__main__":
    main()
