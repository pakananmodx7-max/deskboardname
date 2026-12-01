#!/usr/bin/env python3
"""
READ-ONLY: which tools Hermes gives each platform RIGHT NOW, answered by Hermes's own code and
config (hermes_cli.tools_config._get_platform_tools — the function the gateway calls when it
builds the agent for a request). No model call, no session needed, nothing written.

Run with the interpreter that runs Hermes, inside the Hermes container:

  docker exec -i <hermes> "$(hermes's python)" - < check-platform-tools.py

Exit 0 = the web platform (api_server) has none of the host-level tools and still has the
Class N MCP servers and memory. Exit 1 = it does not. Exit 2 = Hermes's code could not be asked.
"""
import os
import sys

# tools that act on the VPS itself or reach outside it — nothing the web assistant needs
HOST_LEVEL = {
    "terminal", "process_manage", "execute_code", "read_file", "write_file", "patch", "search_files",
    "browser_exec", "browser_cdp", "browser_dialog", "browser_vault", "computer_use",
    "delegate_task", "cronjob_manage", "web_search", "web_extract", "image_generate", "vision_analyze",
    "manage_connections", "text_to_speech",
}
WEB = "api_server"
# tools the owner has approved for the web platform on top of the Phase 6 list (e.g. "web_search,web_extract"
# once the research guard is in place) — they are reported, and no longer counted as host-level
ALLOWED = {t.strip() for t in os.environ.get("ALLOWED_ON_WEB", "").split(",") if t.strip()}

try:
    from hermes_cli.config import load_config_readonly
    from hermes_cli.tools_config import _get_platform_tools, enabled_mcp_server_names
    from toolsets import resolve_toolset
except Exception as e:  # not Hermes's interpreter, or another version
    print(f"could not load Hermes's own code with this interpreter ({type(e).__name__}: {str(e)[:160]})")
    sys.exit(2)


def tools_of(config, platform):
    toolsets = set(_get_platform_tools(config, platform))
    mcp = set(enabled_mcp_server_names(config))
    servers = sorted(t for t in toolsets if t in mcp or (t.startswith("mcp-") and t[4:] in mcp))
    tools = set()
    for name in toolsets:
        if name in servers:
            continue
        try:
            tools |= set(resolve_toolset(name, include_registry=False))
        except Exception:
            pass
    return sorted(toolsets - set(servers)), servers, sorted(tools)


def main():
    config = load_config_readonly()
    explicit = (config.get("platform_toolsets") or {}).get(WEB)
    print(f"platform_toolsets.{WEB} in config: {explicit if explicit is not None else 'not set (Hermes default)'}")
    report = {}
    for platform in (WEB, "telegram"):
        try:
            report[platform] = tools_of(config, platform)
        except Exception as e:
            print(f"{platform}: could not be resolved ({type(e).__name__}: {str(e)[:160]})")
            sys.exit(2)
        toolsets, servers, tools = report[platform]
        print(f"\n{platform}")
        print(f"  toolsets    ({len(toolsets)}): {', '.join(toolsets) or '-'}")
        print(f"  MCP servers ({len(servers)}): {', '.join(servers) or '-'}")
        print(f"  built-in tools ({len(tools)}): {', '.join(tools) or '-'}")
        print(f"  host-level tools ({len(HOST_LEVEL & set(tools))}): {', '.join(sorted(HOST_LEVEL & set(tools))) or 'none'}")
    toolsets, servers, tools = report[WEB]
    problems = []
    forbidden = (HOST_LEVEL - ALLOWED) & set(tools)
    if ALLOWED:
        print(f"\napproved for the web platform: {', '.join(sorted(ALLOWED))} — present: {', '.join(sorted(ALLOWED & set(tools))) or 'none'}")
        if ALLOWED - set(tools):
            problems.append("approved tools are not on the web platform: " + ", ".join(sorted(ALLOWED - set(tools))))
    if forbidden:
        problems.append("the web platform still has host-level tools: " + ", ".join(sorted(forbidden)))
    if not any(s.replace("mcp-", "").startswith("classn") for s in servers):
        problems.append("the web platform has no Class N MCP server")
    if "memory" not in tools:
        problems.append("the web platform lost the memory tool")
    other = report["telegram"][2]
    print(f"\nchat app (telegram): {len(other)} built-in tools, {len(HOST_LEVEL & set(other))} of them host-level — its list is not written by this release")
    if problems:
        print("\nFAIL: " + " · ".join(problems))
        sys.exit(1)
    print(f"\nPASS: the web platform has {len(tools)} built-in tools, none host-level{' beyond the approved ones' if ALLOWED else ''}, memory kept, and Class N through {', '.join(servers)}")


if __name__ == "__main__":
    main()
