"""
Decision logic of the Class N research guard — pure functions, standard library only.

A web search or page read asked by the WEB assistant is refused (the refusal text becomes the tool's
result, so the model rephrases) when the text that would leave the server contains personal data:
  · a name from the school's staff directory (first name + surname, or either one if 4+ letters)
  · a 13-digit national id, a phone number, an e-mail address
  · a child's or adult's title followed by a name ("เด็กชาย…", "ด.ญ.…", "นาย… …", "นางสาว… …")
A page address must be public http(s): no IP literal, no local / internal host, no user:password,
no unusual port. (Hermes's own check then resolves the host and refuses private addresses.)
Known limit: student names are caught only when written with a title; the roster is not loaded.
"""
import re
import unicodedata
from urllib.parse import urlparse

WEB_TOOLS = {"web_search", "web_extract"}
# sessions of the web assistant: the worker names them "classn-web-…"; "api_…" is the API server's own default
WEB_SESSION_PREFIXES = ("classn-web-", "api_")

_ZERO_WIDTH = re.compile("[\u200b-\u200d\ufeff]")
_THAI_DIGITS = str.maketrans("๐๑๒๓๔๕๖๗๘๙", "0123456789")
_ID13 = re.compile(r"(?<!\d)\d(?:[\s-]?\d){12}(?!\d)")
_PHONE = re.compile(r"(?<!\d)(?:\+66|0)[\s-]?[689]\d(?:[\s-]?\d){7}(?!\d)|(?<!\d)0\d[\s-]\d{3}[\s-]\d{4}(?!\d)")
_EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_CHILD = re.compile(r"(?:เด็กชาย|เด็กหญิง|ด\.\s?ช\.|ด\.\s?ญ\.)\s*[ก-๙]{2,}")
_ADULT = re.compile(r"(?:นางสาว|น\.\s?ส\.|นาย|นาง)\s?([ก-๙]{2,})\s+[ก-๙]{2,}")
# everyday words that begin like a title and are not a person
_NOT_A_PERSON = ("กรัฐมนตรี", "กเทศมนตรี", "กสมาคม", "กองค์การ", "กสโมสร", "อำเภอ", "ทะเบียน", "จ้าง", "ทุน", "แบบ", "ไทย", "งาม", "รำ", "นพมาศ", "ฟ้า", "เอก", "พยาบาล", "ร้อย", "พัน", "สิบ")
_LOCAL_HOST = re.compile(r"(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|invalid)$")
_IP = re.compile(r"^(\d{1,3}\.){3}\d{1,3}$|^\[?[0-9a-f:]+\]?$|^0x[0-9a-f]+$|^\d+$", re.I)


def clean(text):
    return _ZERO_WIDTH.sub("", unicodedata.normalize("NFC", str(text or ""))).translate(_THAI_DIGITS)


def name_keys(names):
    """Search keys from directory names: 'นายสมมติ ใจดี' → the full name without title, and each part of 4+ letters."""
    keys = set()
    for raw in names or []:
        name = re.sub(r"^(ว่าที่ร้อยตรีหญิง|ว่าที่ร้อยตรี|นางสาว|นาง|นาย|ดร\.)\s*", "", clean(raw)).strip()
        parts = [p for p in name.split() if p]
        if len(parts) >= 2:
            keys.add("".join(parts))
        keys.update(p for p in parts if len(p) >= 4)
    return keys


def personal_data(text, keys=()):
    """Why this text may not leave the server, or None."""
    t = clean(text)
    if _ID13.search(t):
        return "เลขประจำตัว 13 หลัก"
    if _PHONE.search(t):
        return "หมายเลขโทรศัพท์"
    if _EMAIL.search(t):
        return "อีเมล"
    if _CHILD.search(t):
        return "ชื่อนักเรียน"
    for m in _ADULT.finditer(t):
        if not m.group(1).startswith(_NOT_A_PERSON):
            return "ชื่อบุคคล"
    squeezed = re.sub(r"\s+", "", t)
    for key in keys:
        if key and key in squeezed:
            return "ชื่อบุคลากรในทะเบียนของโรงเรียน"
    return None


def unsafe_url(url):
    """Why this address may not be opened, or None."""
    try:
        u = urlparse(str(url).strip())
    except Exception:
        return "ที่อยู่เว็บไม่ถูกต้อง"
    if u.scheme not in ("http", "https"):
        return "เปิดได้เฉพาะ http หรือ https"
    host = (u.hostname or "").lower().rstrip(".")
    if not host or u.username or u.password:
        return "ที่อยู่เว็บไม่ถูกต้อง"
    if _IP.match(host) or "." not in host or _LOCAL_HOST.search(host):
        return "ไม่เปิดที่อยู่ภายในเครือข่าย"
    try:
        port = u.port
    except ValueError:
        return "ที่อยู่เว็บไม่ถูกต้อง"
    if port not in (None, 80, 443):
        return "ไม่เปิดพอร์ตที่ไม่ใช่เว็บทั่วไป"
    return None


def _texts(value, depth=0):
    if depth > 4:
        return
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for v in value.values():
            yield from _texts(v, depth + 1)
    elif isinstance(value, (list, tuple)):
        for v in value:
            yield from _texts(v, depth + 1)


def decide(tool_name, args, session_id, keys=(), keys_loaded=True, scope="web"):
    """None = let the call run. Otherwise the refusal text (it becomes the tool's result)."""
    if tool_name not in WEB_TOOLS:
        return None
    if scope != "all" and not str(session_id or "").startswith(WEB_SESSION_PREFIXES):
        return None
    if not keys_loaded:
        return "ยังค้นเว็บไม่ได้ในขณะนี้: ตรวจรายชื่อบุคลากรกับ Class N ไม่สำเร็จ จึงไม่ส่งคำค้นออกภายนอก ลองใหม่ภายหลัง"
    args = args if isinstance(args, dict) else {}
    if tool_name == "web_extract":
        urls = args.get("urls")
        urls = urls if isinstance(urls, (list, tuple)) else [urls] if urls else []
        if len(urls) > 5:
            return "เปิดได้ครั้งละไม่เกิน 5 หน้า"
        for url in urls:
            why = unsafe_url(url)
            if why:
                return f"ไม่เปิดที่อยู่นี้: {why} — ใช้เฉพาะเว็บไซต์สาธารณะ"
    for text in _texts(args):
        why = personal_data(text, keys)
        if why:
            return f"ไม่ส่งคำค้นนี้ออกภายนอก เพราะมี{why} — ค้นด้วยหัวข้อทั่วไปแทน ห้ามใส่ข้อมูลของบุคคลในคำค้น"
    return None
