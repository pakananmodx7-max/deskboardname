#!/usr/bin/env python3
"""
Replace the IMAGE of a running container and keep EVERY other setting, as read
from `docker inspect` — user, read-only root, mounts and volumes, tmpfs, network
(including `container:<hermes>`), CPU / memory / pids limits, restart policy,
capabilities, security options, labels, log settings, environment, command.

Written for the Class N Hermes worker on the VPS (docs/smart-documents/phase6/
MAINNAME_DOCUMENT_TOOLS_RELEASE.md, step W). Python 3 standard library only.

  plan (changes nothing, prints what would run — environment VALUES are never printed):
    python3 replace-container-image.py plan  <container> <new-image>
  apply (old container stopped, kept as <container>-backup-<time> with restart=no):
    python3 replace-container-image.py apply <container> <new-image> [NAME=VALUE ...]
  NAME=VALUE (plan and apply): set or replace NON-SECRET environment variables on the new
  container, e.g. HERMES_WORKER_HISTORY=session. Everything else stays as inspected.
  rollback (new one removed, the backup renamed back, its restart policy restored, started):
    python3 replace-container-image.py rollback <container> <backup-name>

Environment variables reach the new container through a temporary env-file
(mode 600, deleted right after `docker run`), never through the command line.
After `apply` the old and new settings are compared field by field; any
difference other than the image stops with a non-zero exit and the hint to roll back.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import time


def sh(*args, check=True):
    r = subprocess.run(list(args), capture_output=True, text=True)
    if check and r.returncode != 0:
        sys.exit(f"FAILED: {' '.join(args[:3])} …\n{r.stderr.strip()}")
    return r


def inspect(kind, name):
    return json.loads(sh("docker", kind, "inspect", name).stdout)[0]


def run_args(c, image_env):
    cfg, host = c["Config"], c["HostConfig"]
    a = []
    if cfg.get("User"):
        a += ["--user", cfg["User"]]
    if host.get("ReadonlyRootfs"):
        a += ["--read-only"]
    for m in c.get("Mounts", []):
        if m["Type"] == "volume":
            spec = f"type=volume,source={m['Name']},target={m['Destination']}"
        elif m["Type"] == "bind":
            spec = f"type=bind,source={m['Source']},target={m['Destination']}"
        else:
            continue  # tmpfs mounts are carried by HostConfig.Tmpfs below
        if not m.get("RW", True):
            spec += ",readonly"
        a += ["--mount", spec]
    for target, opts in (host.get("Tmpfs") or {}).items():
        a += ["--tmpfs", f"{target}:{opts}" if opts else target]
    net = host.get("NetworkMode") or "default"
    if net != "default":
        a += ["--network", net]
    if host.get("NanoCpus"):
        a += ["--cpus", str(host["NanoCpus"] / 1e9)]
    if host.get("CpuQuota"):
        a += ["--cpu-quota", str(host["CpuQuota"])]
    if host.get("CpuPeriod"):
        a += ["--cpu-period", str(host["CpuPeriod"])]
    if host.get("Memory"):
        a += ["--memory", str(host["Memory"])]
    if host.get("MemorySwap"):
        a += ["--memory-swap", str(host["MemorySwap"])]
    if host.get("MemoryReservation"):
        a += ["--memory-reservation", str(host["MemoryReservation"])]
    if host.get("PidsLimit"):
        a += ["--pids-limit", str(host["PidsLimit"])]
    rp = host.get("RestartPolicy") or {}
    if rp.get("Name") and rp["Name"] != "no":
        a += ["--restart", rp["Name"] + (f":{rp['MaximumRetryCount']}" if rp["Name"] == "on-failure" and rp.get("MaximumRetryCount") else "")]
    for cap in host.get("CapDrop") or []:
        a += ["--cap-drop", cap]
    for cap in host.get("CapAdd") or []:
        a += ["--cap-add", cap]
    for opt in host.get("SecurityOpt") or []:
        a += ["--security-opt", opt]
    if host.get("Init"):
        a += ["--init"]
    for u in host.get("Ulimits") or []:
        a += ["--ulimit", f"{u['Name']}={u['Soft']}:{u['Hard']}"]
    log = host.get("LogConfig") or {}
    if log.get("Type"):
        a += ["--log-driver", log["Type"]]
        for k, v in (log.get("Config") or {}).items():
            a += ["--log-opt", f"{k}={v}"]
    if host.get("ExtraHosts"):
        for h in host["ExtraHosts"]:
            a += ["--add-host", h]
    if host.get("Dns"):
        for d in host["Dns"]:
            a += ["--dns", d]
    if cfg.get("StopSignal"):
        a += ["--stop-signal", cfg["StopSignal"]]
    if cfg.get("StopTimeout") is not None:
        a += ["--stop-timeout", str(cfg["StopTimeout"])]
    if cfg.get("WorkingDir"):
        a += ["--workdir", cfg["WorkingDir"]]
    if cfg.get("Healthcheck"):
        hc = cfg["Healthcheck"]
        if hc.get("Test") == ["NONE"]:
            a += ["--no-healthcheck"]
    for k, v in (cfg.get("Labels") or {}).items():
        if k != "classn.replaced.from":
            a += ["--label", f"{k}={v}"]
    env = [e for e in (cfg.get("Env") or []) if e not in image_env]
    return a, env


def command_of(c, image):
    """The container's own entrypoint/command, only where it differs from the image's."""
    cfg = c["Config"]
    img = inspect("image", image)["Config"]
    out, cmd = [], []
    if cfg.get("Entrypoint") != img.get("Entrypoint") and cfg.get("Entrypoint"):
        out += ["--entrypoint", cfg["Entrypoint"][0]]
        cmd = cfg["Entrypoint"][1:]
    if cfg.get("Cmd") != img.get("Cmd") or cmd:
        cmd += cfg.get("Cmd") or []
    return out, cmd


SETTINGS = [
    ("user", lambda c: c["Config"].get("User")),
    ("read-only root", lambda c: c["HostConfig"].get("ReadonlyRootfs")),
    ("mounts", lambda c: sorted((m["Type"], m.get("Name") or m.get("Source"), m["Destination"], m.get("RW")) for m in c.get("Mounts", []))),
    ("tmpfs", lambda c: c["HostConfig"].get("Tmpfs")),
    ("network", lambda c: c["HostConfig"].get("NetworkMode")),
    ("cpus", lambda c: c["HostConfig"].get("NanoCpus")),
    ("memory", lambda c: c["HostConfig"].get("Memory")),
    ("memory-swap", lambda c: c["HostConfig"].get("MemorySwap")),
    ("pids-limit", lambda c: c["HostConfig"].get("PidsLimit")),
    ("restart", lambda c: (c["HostConfig"].get("RestartPolicy") or {}).get("Name")),
    ("cap-drop", lambda c: sorted(c["HostConfig"].get("CapDrop") or [])),
    ("cap-add", lambda c: sorted(c["HostConfig"].get("CapAdd") or [])),
    ("security-opt", lambda c: sorted(c["HostConfig"].get("SecurityOpt") or [])),
    ("log", lambda c: c["HostConfig"].get("LogConfig")),
]


def compare(old, new, restart_of_old):
    bad = []
    for name, get in SETTINGS:
        a, b = get(old), get(new)
        if name == "restart":
            a = restart_of_old
        # env: the new image may bring its own defaults (NODE_VERSION…) — what was set on the container is checked by the caller
        if a != b and not name.startswith("env"):
            bad.append(name)
    return bad


SECRETISH = re.compile(r"(key|token|secret|password|passwd|auth|credential)", re.I)


def shown(parts):
    """settings as printed: label values and anything that follows a secret-looking flag are hidden"""
    out, prev = [], ""
    for part in parts:
        if prev == "--label":
            out.append(part.split("=", 1)[0] + "=<value>")
        elif SECRETISH.search(prev) and prev.startswith("-") or (SECRETISH.search(part) and "=" in part):
            out.append(part.split("=", 1)[0] + "=<hidden>" if "=" in part else "<hidden>")
        else:
            out.append(part)
        prev = part
    return out


def not_carried(c):
    """settings this script does not copy: a container that uses one is refused BEFORE anything is stopped"""
    host, net = c["HostConfig"], c.get("NetworkSettings") or {}
    found = []
    if host.get("Privileged"):
        found.append("privileged")
    if any(v for v in (host.get("PortBindings") or {}).values()):
        found.append("published ports")
    if host.get("Devices"):
        found.append("devices")
    if host.get("GroupAdd"):
        found.append("group-add")
    if host.get("Sysctls"):
        found.append("sysctls")
    if (host.get("IpcMode") or "") not in ("", "private", "shareable") or (host.get("PidMode") or "") not in ("",):
        found.append("ipc/pid mode")
    if len(net.get("Networks") or {}) > 1:
        found.append("more than one network")
    return found


def show_plan(name, image, args, env, entry, cmd):
    print(f"container : {name}")
    print(f"new image : {image}")
    print("settings  :", " ".join(shown(args + entry)))
    if cmd:
        print("command   :", " ".join(shown(cmd)))
    print(f"env       : {len(env)} variables set on the container: {', '.join(sorted(e.split('=', 1)[0] for e in env)) or '(none)'}")


def main():
    if len(sys.argv) < 4 or sys.argv[1] not in ("plan", "apply", "rollback"):
        sys.exit(__doc__)
    mode, name, third = sys.argv[1:4]
    extra = sys.argv[4:]
    if (mode == "rollback" and extra) or any(not re.match(r"^[A-Z][A-Z0-9_]*=[A-Za-z0-9_.:/-]*$", e) for e in extra):
        sys.exit("extra arguments must be NAME=VALUE (plain, non-secret values) and only with plan/apply")
    if mode == "rollback":
        backup = third
        inspect("container", backup)  # it must exist before anything is removed
        current = sh("docker", "inspect", name, check=False)
        # the new container was created with the old restart policy: give it back to the old one
        restart = (json.loads(current.stdout)[0]["HostConfig"].get("RestartPolicy") or {}).get("Name") if current.returncode == 0 else None
        restart = restart if restart and restart != "no" else "unless-stopped"
        sh("docker", "rm", "-f", name, check=False)
        sh("docker", "rename", backup, name)
        sh("docker", "update", "--restart", restart, name)
        sh("docker", "start", name)
        print(f"rolled back: {name} is the old container again (restart={restart}), running")
        return

    image = third
    old = inspect("container", name)
    unsupported = not_carried(old)
    if unsupported:
        sys.exit(f"this container uses settings this script does not copy ({', '.join(unsupported)}) — nothing was changed; replace it by hand")
    old_image_env = set(inspect("image", old["Image"])["Config"].get("Env") or [])
    args, env = run_args(old, old_image_env)
    if extra:
        names = {e.split("=", 1)[0] for e in extra}
        env = [e for e in env if e.split("=", 1)[0] not in names] + extra
        print("set on the new container:", ", ".join(extra))
    entry, cmd = command_of(old, old["Image"])
    sh("docker", "image", "inspect", image)  # the new image must exist
    show_plan(name, image, args, env, entry, cmd)
    if mode == "plan":
        print("\nplan only — nothing was changed")
        return

    restart = (old["HostConfig"].get("RestartPolicy") or {}).get("Name") or "no"
    backup = f"{name}-backup-{time.strftime('%Y%m%d%H%M%S')}"
    sh("docker", "stop", name)
    moved = sh("docker", "rename", name, backup, check=False)
    if moved.returncode != 0:
        sh("docker", "start", name, check=False)
        sys.exit(f"could not rename the container ({moved.stderr.strip()[:200]}) — it was started again; nothing else changed")
    if sh("docker", "update", "--restart", "no", backup, check=False).returncode != 0:  # never two workers after a reboot
        sh("docker", "rename", backup, name, check=False)
        sh("docker", "start", name, check=False)
        sys.exit("could not change the restart policy of the backup — the old container was restored and started; nothing else changed")
    fd, envfile = tempfile.mkstemp(prefix="worker-env-")
    try:
        os.chmod(envfile, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write("".join(e + "\n" for e in env))
        r = sh("docker", "run", "-d", "--name", name, "--env-file", envfile, "--label", f"classn.replaced.from={backup}", *args, *entry, image, *cmd, check=False)
    finally:
        os.remove(envfile)
    if r.returncode != 0:
        print(r.stderr.strip())
        sh("docker", "rm", "-f", name, check=False)
        sh("docker", "rename", backup, name)
        sh("docker", "update", "--restart", restart, name)
        sh("docker", "start", name)
        sys.exit("FAILED to start the new container — the old one is back and running. Nothing else changed.")
    new = inspect("container", name)
    bad = compare(old, new, restart)
    new_env = set(new["Config"].get("Env") or [])
    changed_env = sorted(e.split("=", 1)[0] for e in env if e not in new_env)  # names only: values are never printed
    if changed_env:
        bad.append("env " + ",".join(changed_env))
    print(f"\nbackup kept as: {backup} (stopped, restart=no; its old restart policy was {restart})")
    if bad:
        sys.exit(f"DIFFERENT: {', '.join(bad)} — run: python3 {sys.argv[0]} rollback {name} {backup}")
    print("same settings as before (user, read-only, mounts, tmpfs, network, limits, restart, caps, security, env, log) — only the image changed")
    print("(checked: the settings listed above; a container with ports, devices, privileged or extra networks is refused before the swap)")
    print(f"rollback if needed: python3 {sys.argv[0]} rollback {name} {backup}")


if __name__ == "__main__":
    main()
