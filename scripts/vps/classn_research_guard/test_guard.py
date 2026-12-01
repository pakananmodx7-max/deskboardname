"""python3 -m unittest scripts/vps/classn_research_guard/test_guard.py — fictional names only."""
import importlib.util
import os
import unittest

spec = importlib.util.spec_from_file_location("guard", os.path.join(os.path.dirname(os.path.abspath(__file__)), "guard.py"))
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)

KEYS = guard.name_keys(["นายสมมติ ตัวอย่างดี", "นางสาวจำลอง ทดสอบงาน", "ว่าที่ร้อยตรีทดลอง นามสมมติ"])
WEB = "classn-web-0123456789abcdef"


class Guard(unittest.TestCase):
    def ok(self, query):
        self.assertIsNone(guard.decide("web_search", {"query": query}, WEB, KEYS), query)

    def no(self, query, part):
        got = guard.decide("web_search", {"query": query}, WEB, KEYS)
        self.assertIsNotNone(got, query)
        self.assertIn(part, got)

    def test_public_topics_pass(self):
        for q in ["วันพ่อแห่งชาติ ความเป็นมา กิจกรรมในสถานศึกษา", "แนวทางการจัดกิจกรรมวันไหว้ครู โรงเรียน สพฐ.", "หลักสูตรแกนกลาง 2551 ตัวชี้วัด การงานอาชีพ ม.3",
                  "นายกรัฐมนตรี นโยบายการศึกษา 2569", "ประกวดนางนพมาศ โรงเรียน", "นายทะเบียน หน้าที่", "ความปลอดภัยในงานช่างไม้ ใบความรู้", "โครงการกีฬาสี งบประมาณ 15000 บาท ปี 2569"]:
            self.ok(q)

    def test_directory_names_are_refused_in_any_spelling(self):
        self.no("ประวัติ สมมติ ตัวอย่างดี", "ทะเบียน")
        self.no("ครูสมมติตัวอย่างดี ผลงาน", "ทะเบียน")
        self.no("ผลงาน ทดสอบงาน", "ทะเบียน")           # surname alone (4+ letters)
        self.no("สม\u200bมติ ตัวอย่างดี", "ทะเบียน")       # hidden character
        self.no("ทดลอง นามสมมติ ประวัติ", "ทะเบียน")

    def test_ids_phones_emails(self):
        self.no("ตรวจสอบ 1-2345-67890-12-3", "13 หลัก")
        self.no("เลข ๑๒๓๔๕๖๗๘๙๐๑๒๓", "13 หลัก")
        self.no("โทร 081-234-5678", "โทรศัพท์")
        self.no("ติดต่อ 0812345678", "โทรศัพท์")
        self.no("ส่งถึง someone@example.com", "อีเมล")

    def test_titles_with_names(self):
        self.no("เด็กชายสมมุติ เรียนดี ผลการเรียน", "นักเรียน")
        self.no("ด.ญ. ตัวอย่าง", "นักเรียน")
        self.no("นางสาวอะไรก็ได้ นามสกุลใด", "ชื่อบุคคล")
        self.no("นาย กขคง จฉชซ ประวัติ", "ชื่อบุคคล")

    def test_urls(self):
        ok = lambda u: self.assertIsNone(guard.decide("web_extract", {"urls": [u]}, WEB, KEYS), u)
        no = lambda u: self.assertIsNotNone(guard.decide("web_extract", {"urls": [u]}, WEB, KEYS), u)
        for u in ["https://www.obec.go.th/archives/1", "http://academic.obec.go.th/page?x=1", "https://www.moe.go.th:443/"]:
            ok(u)
        for u in ["http://169.254.169.254/latest/meta-data/", "http://127.0.0.1:8080/", "http://localhost/admin", "http://10.0.0.5/", "http://[::1]/", "http://2130706433/",
                  "file:///etc/passwd", "ftp://example.com/x", "http://intranet/", "http://db.internal/", "https://user:pw@example.com/", "https://example.com:8443/", "http://0x7f000001/",
                  "https://example.com/?q=0812345678", "https://example.com/สมมติ-ตัวอย่างดี"]:
            no(u)
        self.assertIsNotNone(guard.decide("web_extract", {"urls": ["https://a.example.com/"] * 6}, WEB, KEYS))

    def test_scope_and_failure(self):
        # other tools and other platforms are not touched
        self.assertIsNone(guard.decide("terminal", {"command": "x 0812345678"}, WEB, KEYS))
        self.assertIsNone(guard.decide("web_search", {"query": "สมมติ ตัวอย่างดี"}, "telegram:12345", KEYS))
        self.assertIsNotNone(guard.decide("web_search", {"query": "สมมติ ตัวอย่างดี"}, "telegram:12345", KEYS, scope="all"))
        self.assertIsNotNone(guard.decide("web_search", {"query": "สมมติ ตัวอย่างดี"}, "api_1700000000_ab12cd34", KEYS))
        # names could not be loaded: nothing leaves
        self.assertIn("ไม่สำเร็จ", guard.decide("web_search", {"query": "วันพ่อแห่งชาติ"}, WEB, set(), keys_loaded=False))


if __name__ == "__main__":
    unittest.main()
