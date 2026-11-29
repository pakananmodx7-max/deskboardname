#!/usr/bin/env python3
"""
Class N — Hermes runtime readiness check. READ-ONLY.

Run INSIDE the Hermes container, without copying anything into it:

    docker exec -i <hermes> python3 - < hermes_vps_readiness.py

What it does: reads /proc, /sys/fs/cgroup and Hermes' own files; sends
anonymous GET requests (no credential of any kind) to ports that listen on
this container; lists Hermes' scheduled jobs through its own read-only list
command. It writes nothing, starts nothing, opens no port, changes no
config, restarts nothing.

What it prints: port numbers, addresses, process NAMES, HTTP status codes,
content types, the NAMES of configuration keys and environment variables,
and cgroup limits. It never prints a value of a variable, a config value, a
header value that could carry a credential, or a full command line.
"""
import json
import os
import re
import shutil
import socket
import subprocess
import urllib.error
import urllib.request

SECRETISH = re.compile(r"(token|key|secret|password|passwd|auth|credential|cookie|session)", re.I)
LONG_VALUE = re.compile(r"[A-Za-z0-9_\-\.=/+]{20,}")


def section(title):
    print(f"\n== {title}")


def safe_cmd(pid):
    """process name and script only — never arguments that could carry a secret"""
    try:
        raw = open(f"/proc/{pid}/cmdline", "rb").read().split(b"\0")
        args = [a.decode(errors="replace") for a in raw if a]
    except OSError:
        return "?"
    if not args:
        return "?"
    shown = [os.path.basename(args[0])]
    for a in args[1:3]:
        if a.startswith("-") or SECRETISH.search(a) or LONG_VALUE.fullmatch(a.split("/")[-1] or ""):
            shown.append("<arg>")
        else:
            shown.append(a if "/" not in a else a)
    return " ".join(shown) + (" …" if len(args) > 3 else "")


# ── 1. listening ports ───────────────────────────────────────────────
def listening():
    def hexaddr(h, v6):
        if not v6:
            return socket.inet_ntop(socket.AF_INET, bytes.fromhex(h)[::-1])
        b = bytes.fromhex(h)
        return socket.inet_ntop(socket.AF_INET6, b"".join(b[i:i + 4][::-1] for i in range(0, 16, 4)))

    inodes = {}
    for name, v6 in (("/proc/net/tcp", False), ("/proc/net/tcp6", True)):
        try:
            lines = open(name).read().splitlines()[1:]
        except OSError:
            continue
        for line in lines:
            f = line.split()
            if f[3] != "0A":  # LISTEN
                continue
            addr, port = f[1].split(":")
            inodes[f[9]] = (hexaddr(addr, v6), int(port, 16))
    owners = {}
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            for fd in os.listdir(f"/proc/{pid}/fd"):
                link = os.readlink(f"/proc/{pid}/fd/{fd}")
                m = re.match(r"socket:\[(\d+)\]", link)
                if m and m.group(1) in inodes:
                    owners[m.group(1)] = (pid, safe_cmd(pid))
        except OSError:
            continue
    rows = []
    for inode, (addr, port) in inodes.items():
        pid, cmd = owners.get(inode, ("?", "? (other user / no permission)"))
        scope = "loopback only" if addr in ("127.0.0.1", "::1") else ("ALL interfaces" if addr in ("0.0.0.0", "::") else addr)
        rows.append((port, addr, scope, pid, cmd))
    return sorted(set(rows))


section("1. Ports listening inside this container")
ports = listening()
for port, addr, scope, pid, cmd in ports:
    print(f"  {port:>5}  {addr:<15} {scope:<15} pid {pid:<6} {cmd}")
if not ports:
    print("  none found (or /proc/net not readable)")


# ── 2–4. what each port is, and whether it asks for a credential ─────
def probe(port, path):
    url = f"http://127.0.0.1:{port}{path}"
    req = urllib.request.Request(url, method="GET", headers={"User-Agent": "classn-readiness"})
    try:
        with urllib.request.urlopen(req, timeout=3) as r:
            body = r.read(400).decode(errors="replace")
            return r.status, r.headers.get("Content-Type", ""), r.headers.get("WWW-Authenticate"), body
    except urllib.error.HTTPError as e:
        body = e.read(400).decode(errors="replace") if e.fp else ""
        return e.code, e.headers.get("Content-Type", ""), e.headers.get("WWW-Authenticate"), body
    except Exception as e:  # noqa: BLE001
        return None, type(e).__name__, None, ""


def describe(body, ctype):
    if "html" in ctype.lower() or body.lstrip().lower().startswith("<!doctype") or "<html" in body.lower():
        return "HTML page (a dashboard / web UI)"
    try:
        data = json.loads(body)
    except Exception:  # noqa: BLE001
        return "other"
    if isinstance(data, dict):
        if data.get("object") == "list" and isinstance(data.get("data"), list):
            return f"OpenAI-style list ({len(data['data'])} items) — an API server"
        return "JSON keys: " + ", ".join(sorted(k for k in data.keys())[:8])
    return "JSON"


section("2–4. What each port answers (anonymous GET, no credential sent)")
for port, addr, scope, pid, cmd in ports:
    for path in ("/", "/health", "/v1/models", "/v1/health"):
        status, ctype, auth, body = probe(port, path)
        if status is None:
            print(f"  {port} {path:<11} no HTTP answer ({ctype})")
            break
        auth_note = f" · asks for: {auth.split()[0]}" if auth else ""
        need = " · REQUIRES A CREDENTIAL" if status in (401, 403) else ""
        print(f"  {port} {path:<11} HTTP {status} · {ctype.split(';')[0] or '-'} · {describe(body, ctype)}{need}{auth_note}")


# ── 4–5. api_server settings and environment: NAMES only ─────────────
section("4. Hermes config: api_server keys (names only, values hidden)")
cfg_paths = [p for p in ("/opt/data/config.yaml", os.path.expanduser("~/.hermes/config.yaml")) if os.path.exists(p)]
for path in cfg_paths:
    text = open(path, errors="replace").read().splitlines()
    inside, indent = False, 0
    for line in text:
        m = re.match(r"^(\s*)([A-Za-z0-9_]+):", line)
        if not m:
            continue
        lvl, key = len(m.group(1)), m.group(2)
        if key == "api_server":
            inside, indent = True, lvl
            print(f"  {path}: api_server (at indent {lvl})")
            continue
        if inside and lvl <= indent:
            inside = False
        if inside:
            value = line.split(":", 1)[1].strip()
            kind = "<hidden>" if SECRETISH.search(key) else ("set" if value else "section")
            # booleans / numbers are not secrets: show them for enabled/port/host
            if key in ("enabled", "port", "host", "max_concurrent_runs") and not SECRETISH.search(key):
                kind = value
            print(f"    {key}: {kind}")
if not cfg_paths:
    print("  config.yaml not found at /opt/data or ~/.hermes")

section("5. Environment variable NAMES related to the API server (values never shown)")
names = set(os.environ)
for envfile in ("/opt/data/.env", os.path.expanduser("~/.hermes/.env")):
    if os.path.exists(envfile):
        for line in open(envfile, errors="replace"):
            m = re.match(r"^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=", line)
            if m:
                names.add(m.group(1) + f"  (in {envfile})")
related = sorted(n for n in names if re.search(r"API|SERVER|HERMES|GATEWAY|DASHBOARD|PORT|HOST", n, re.I))
for n in related:
    print(f"  {n}")
if not related:
    print("  none")


# ── 6. cgroup limits ─────────────────────────────────────────────────
section("6. CPU and memory limits seen from inside (cgroup)")


def read(path):
    try:
        return open(path).read().strip()
    except OSError:
        return None


if read("/sys/fs/cgroup/cgroup.controllers") is not None:
    cpu = read("/sys/fs/cgroup/cpu.max")
    mem = read("/sys/fs/cgroup/memory.max")
    cur = read("/sys/fs/cgroup/memory.current")
    if cpu:
        quota, period = cpu.split()
        print(f"  cpu.max: {'no limit' if quota == 'max' else f'{int(quota) / int(period):.2f} CPU'}")
    print(f"  memory.max: {'no limit' if mem == 'max' else f'{int(mem) / 2**30:.2f} GiB' if mem else 'unknown'}")
    if cur:
        print(f"  memory.current: {int(cur) / 2**20:.0f} MiB")
    print(f"  cpuset: {read('/sys/fs/cgroup/cpuset.cpus.effective') or 'unknown'} · pids.max: {read('/sys/fs/cgroup/pids.max') or 'unknown'}")
else:
    q = read("/sys/fs/cgroup/cpu/cpu.cfs_quota_us")
    p = read("/sys/fs/cgroup/cpu/cpu.cfs_period_us")
    m = read("/sys/fs/cgroup/memory/memory.limit_in_bytes")
    mem_text = "unknown" if m is None else ("no limit" if int(m) >= 2**60 else f"{int(m) / 2**30:.2f} GiB")
    print(f"  (cgroup v1) cpu: {'no limit' if q in (None, '-1') else f'{int(q) / int(p):.2f} CPU'} · memory: {mem_text}")
print(f"  CPUs visible: {os.cpu_count()}")


# ── 7. reach into the host ───────────────────────────────────────────
section("7. Docker socket and host access")
for sock in ("/var/run/docker.sock", "/run/docker.sock", "/run/containerd/containerd.sock"):
    print(f"  {sock}: {'PRESENT' if os.path.exists(sock) else 'absent'}")
mounts = read("/proc/self/mountinfo") or ""
flagged = [ln.split()[4] for ln in mounts.splitlines() if re.search(r"docker\.sock|containerd\.sock", ln) or ln.split()[4] in ("/host", "/rootfs")]
print(f"  suspicious mounts: {', '.join(flagged) if flagged else 'none'}")
status = read("/proc/self/status") or ""
cap = re.search(r"CapEff:\s*([0-9a-f]+)", status)
if cap:
    eff = int(cap.group(1), 16)
    print(f"  effective capabilities: {hex(eff)} · CAP_SYS_ADMIN: {'YES' if eff & (1 << 21) else 'no'} · looks privileged: {'YES' if eff == 0x1ffffffffff or eff >= 0x3fffffffff else 'no'}")
print(f"  running as uid {os.getuid()} · docker CLI present: {'yes' if shutil.which('docker') else 'no'}")
pid1 = (read("/proc/1/comm") or "?")
print(f"  pid 1 in this namespace: {pid1} ({'host PID namespace?' if pid1 in ('systemd', 'init') else 'container PID namespace'})")


# ── 8. scheduled jobs ────────────────────────────────────────────────
section("8. Scheduled jobs")
hermes = shutil.which("hermes")
if hermes:
    try:
        out = subprocess.run([hermes, "cron", "list"], capture_output=True, text=True, timeout=30)
        text = (out.stdout or out.stderr).strip()
        lines = [ln for ln in text.splitlines() if ln.strip()]
        print(f"  `hermes cron list` exit {out.returncode}: {len(lines)} line(s) of output")
        for ln in lines[:15]:
            print("   ", LONG_VALUE.sub("<…>", ln)[:160])
    except Exception as e:  # noqa: BLE001
        print(f"  `hermes cron list` could not run: {type(e).__name__}")
else:
    print("  hermes CLI not on PATH inside this container")
for path in ("/opt/data/cron", os.path.expanduser("~/.hermes/cron")):
    if os.path.isdir(path):
        files = sorted(os.listdir(path))
        print(f"  {path}: {len(files)} file(s): {', '.join(files[:10])}")
for path in ("/etc/crontab", "/var/spool/cron/crontabs", "/etc/cron.d"):
    if os.path.exists(path):
        print(f"  system cron present: {path}")
print("\n(read-only check finished — nothing was changed)")
