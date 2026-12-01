"""
Class N research guard — a Hermes plugin (pre_tool_call). See guard.py for the rules.

Staff names come from Class N with the runtime's OWN connection (the env file the classn MCP server
uses, named in guard.json next to this file), cached for ten minutes. If they cannot be loaded, a
web search of the web assistant is refused rather than sent unchecked. Other platforms are not
affected (scope "web"). Every decision is logged without the query: tool, session prefix, verdict.
"""
import json
import logging
import os
import time
import urllib.request
from typing import Any, Optional

from . import guard

logger = logging.getLogger(__name__)
_HERE = os.path.dirname(os.path.abspath(__file__))
_CACHE = {"at": 0.0, "keys": set(), "ok": False}
_TTL = 600
_ENV = {
    "url": ["SUPABASE_URL", "CLASSN_SUPABASE_URL", "CLASSN_URL"],
    "key": ["SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY", "CLASSN_SUPABASE_ANON_KEY", "CLASSN_ANON_KEY", "SUPABASE_KEY"],
    "token": ["CLASSN_AGENT_TOKEN", "CLASSN_TOKEN", "CLASSN_CONNECTION_TOKEN", "HERMES_AGENT_TOKEN"],
    "telegram": ["CLASSN_AGENT_TELEGRAM_ID", "CLASSN_TELEGRAM_USER_ID", "CLASSN_TELEGRAM_ID", "TELEGRAM_USER_ID", "CLASSN_AGENT_TELEGRAM_USER_ID"],
}


def _settings() -> dict:
    try:
        with open(os.path.join(_HERE, "guard.json"), encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def _connection(settings: dict) -> Optional[dict]:
    values = dict(os.environ)
    path = settings.get("env_file") or os.environ.get("CLASSN_ENV_FILE")
    if path:
        try:
            with open(path, encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if line and not line.startswith("#") and "=" in line:
                        k, v = line.removeprefix("export ").split("=", 1)
                        values.setdefault(k.strip(), v.strip().strip("'\""))
        except Exception:
            return None
    out = {name: next((values[k] for k in keys if values.get(k)), "") for name, keys in _ENV.items()}
    out["telegram"] = out["telegram"] or str(settings.get("telegram_id") or "")
    return out if all(out.values()) and out["url"].startswith("https://") else None


def _staff_keys() -> tuple:
    now = time.time()
    if now - _CACHE["at"] < _TTL:
        return _CACHE["keys"], _CACHE["ok"]
    _CACHE["at"] = now
    try:
        c = _connection(_settings())
        if not c:
            raise RuntimeError("no Class N connection")
        req = urllib.request.Request(
            c["url"].rstrip("/") + "/functions/v1/hermes-agent",
            data=json.dumps({"action": "call", "tool": "search_staff", "args": {"limit": 100}}).encode(),
            headers={"Content-Type": "application/json", "apikey": c["key"], "Authorization": "Bearer " + c["token"], "X-Telegram-User-Id": c["telegram"]},
        )
        with urllib.request.urlopen(req, timeout=8) as res:
            body = json.loads(res.read().decode("utf-8"))
        if not body.get("ok"):
            raise RuntimeError("Class N refused")
        _CACHE["keys"] = guard.name_keys(s.get("name") for s in (body.get("data") or {}).get("staff") or [])
        _CACHE["ok"] = True
    except Exception as e:  # never the reason or the response: it may hold data
        logger.warning("classn-research-guard: staff names not loaded (%s)", type(e).__name__)
        _CACHE["keys"], _CACHE["ok"] = set(), False
        _CACHE["at"] = now - _TTL + 60  # try again in a minute
    return _CACHE["keys"], _CACHE["ok"]


def _on_pre_tool_call(tool_name: str = "", args: Any = None, session_id: str = "", **_: Any) -> Optional[dict]:
    try:
        if tool_name not in guard.WEB_TOOLS:
            return None
        scope = str(_settings().get("scope") or "web")
        if scope != "all" and not str(session_id or "").startswith(guard.WEB_SESSION_PREFIXES):
            return None
        keys, ok = _staff_keys()
        refusal = guard.decide(tool_name, args, session_id, keys, ok, scope)
        logger.info("classn-research-guard: %s session=%s… %s", tool_name, str(session_id)[:14], "refused" if refusal else "allowed")
        return {"action": "block", "message": refusal} if refusal else None
    except Exception as e:  # a broken guard must not let a call through unchecked
        logger.warning("classn-research-guard: error (%s)", type(e).__name__)
        return {"action": "block", "message": "ยังค้นเว็บไม่ได้ในขณะนี้ (ตัวตรวจคำค้นขัดข้อง)"}


def register(ctx) -> None:
    ctx.register_hook("pre_tool_call", _on_pre_tool_call)
