"""python3 -m unittest scripts/vps/classn_research_guard/test_install.py — the installer's config edits on sample configs."""
import importlib.util
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(os.path.dirname(HERE), "research-guard.py")
BASE = """model:
  default: some-model
mcp_servers:
  classn:
    command: /usr/local/bin/node
    env:
      CLASSN_ENV_FILE: /opt/data/classn.env
  classn_documents:
    command: /usr/local/bin/node
platform_toolsets:
  api_server: [memory, skills, todo, session_search, classn, classn_documents]
"""


class Install(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.config = os.path.join(self.dir, "config.yaml")

    def tearDown(self):
        shutil.rmtree(self.dir)

    def put(self, text, files=True):
        open(self.config, "w", encoding="utf-8").write(text)
        if files:
            target = os.path.join(self.dir, "plugins", "classn_research_guard")
            os.makedirs(target, exist_ok=True)
            for f in ("plugin.yaml", "__init__.py", "guard.py"):
                shutil.copy(os.path.join(HERE, f), target)

    def run_mode(self, mode):
        r = subprocess.run([sys.executable, SCRIPT, mode], env={**os.environ, "CONFIG": self.config}, capture_output=True, text=True)
        return r.returncode, r.stdout + r.stderr

    def text(self):
        return open(self.config, encoding="utf-8").read()

    def test_whole_sequence_and_undo(self):
        self.put(BASE)
        code, out = self.run_mode("plan")
        self.assertEqual(code, 0)
        self.assertIn("not enabled", out)
        self.assertEqual(self.text(), BASE)
        # web tools are refused before the guard is enabled
        code, out = self.run_mode("enable-web")
        self.assertNotEqual(code, 0)
        self.assertEqual(self.text(), BASE)
        code, out = self.run_mode("enable-guard")
        self.assertEqual(code, 0, out)
        self.assertIn("plugins:\n  enabled:\n    - classn_research_guard", self.text())
        self.assertIn('"env_file": "/opt/data/classn.env"', open(os.path.join(self.dir, "plugins", "classn_research_guard", "guard.json")).read())
        self.assertNotIn("telegram_id", open(os.path.join(self.dir, "plugins", "classn_research_guard", "guard.json")).read())
        code, out = self.run_mode("enable-web")
        self.assertEqual(code, 0, out)
        self.assertIn("api_server: [memory, skills, todo, session_search, classn, classn_documents, web]", self.text())
        self.assertEqual(len([f for f in os.listdir(self.dir) if ".bak-" in f]), 2)
        # the guard cannot be taken off while web tools are on
        code, _ = self.run_mode("disable-guard")
        self.assertNotEqual(code, 0)
        self.assertEqual(self.run_mode("disable-web")[0], 0)
        self.assertEqual(self.run_mode("disable-guard")[0], 0)
        self.assertNotIn("classn_research_guard", self.text())
        self.assertIn("api_server: [memory, skills, todo, session_search, classn, classn_documents]", self.text())
        self.assertIn("CLASSN_ENV_FILE: /opt/data/classn.env", self.text())

    def test_existing_plugin_lists_are_kept(self):
        for existing, expect in (
            ("plugins:\n  enabled:\n    - other-plugin\n  disabled: []\n", "    - other-plugin\n    - classn_research_guard\n  disabled: []"),
            ("plugins:\n  enabled: [other-plugin]\n", "  enabled: [other-plugin, classn_research_guard]"),
            ("plugins:\n  disabled: []\n", "plugins:\n  enabled:\n    - classn_research_guard\n  disabled: []"),
        ):
            self.put(BASE + existing)
            self.assertEqual(self.run_mode("enable-guard")[0], 0)
            self.assertIn(expect, self.text(), existing)
            self.assertEqual(self.run_mode("enable-guard")[0], 0)  # again: nothing twice
            self.assertEqual(self.text().count("classn_research_guard"), 1)
            self.assertEqual(self.run_mode("disable-guard")[0], 0)
            self.assertNotIn("classn_research_guard", self.text())
            self.assertIn("other-plugin" if "other" in existing else "disabled: []", self.text())

    def test_connection_id_comes_from_config_or_the_owner_never_a_guess(self):
        self.put(BASE.replace("  classn_documents:\n    command: /usr/local/bin/node\n", "  classn_documents:\n    command: /usr/local/bin/node\n    env:\n      CLASSN_AGENT_TELEGRAM_ID: '123456789'\n"))
        self.assertEqual(self.run_mode("enable-guard")[0], 0)
        self.assertIn('"telegram_id": "123456789"', open(os.path.join(self.dir, "plugins", "classn_research_guard", "guard.json")).read())

    def test_refusals_change_nothing(self):
        self.put(BASE, files=False)
        self.assertNotEqual(self.run_mode("enable-guard")[0], 0)  # files not in place
        self.assertEqual(self.text(), BASE)
        no_env = BASE.replace("      CLASSN_ENV_FILE: /opt/data/classn.env\n", "")
        self.put(no_env)
        self.assertNotEqual(self.run_mode("enable-guard")[0], 0)  # the guard could not load names
        self.assertEqual(self.text(), no_env)
        risky = BASE.replace("[memory, skills,", "[terminal, memory, skills,") + "plugins:\n  enabled: [classn_research_guard]\n"
        self.put(risky)
        self.assertNotEqual(self.run_mode("enable-web")[0], 0)  # a host-level toolset is on the list
        self.assertEqual(self.text(), risky)
        no_list = BASE.split("platform_toolsets:")[0] + "plugins:\n  enabled: [classn_research_guard]\n"
        self.put(no_list)
        self.assertNotEqual(self.run_mode("enable-web")[0], 0)  # the Phase 6 list is not there
        self.assertEqual(self.text(), no_list)


class Hook(unittest.TestCase):
    """The plugin module itself, loaded as a package the way Hermes loads it (no Hermes needed for these)."""

    def load(self):
        spec = importlib.util.spec_from_file_location("classn_research_guard", os.path.join(HERE, "__init__.py"), submodule_search_locations=[HERE])
        module = importlib.util.module_from_spec(spec)
        sys.modules["classn_research_guard"] = module
        spec.loader.exec_module(module)
        return module

    def test_hook_blocks_and_fails_closed(self):
        m = self.load()
        hooks = {}
        m.register(type("Ctx", (), {"register_hook": lambda self, name, fn: hooks.__setitem__(name, fn)})())
        hook = hooks["pre_tool_call"]
        web = "classn-web-0123456789abcdef"
        # no Class N connection here: names cannot be loaded, so a web search of the web assistant is refused
        m._CACHE.update(at=0.0, keys=set(), ok=False)
        got = hook(tool_name="web_search", args={"query": "วันพ่อแห่งชาติ"}, session_id=web)
        self.assertEqual(got["action"], "block")
        # names loaded: public passes, personal data is refused, other platforms and tools are untouched
        import time
        m._CACHE.update(at=time.time(), keys=m.guard.name_keys(["นายสมมติ ตัวอย่างดี"]), ok=True)
        self.assertIsNone(hook(tool_name="web_search", args={"query": "วันพ่อแห่งชาติ"}, session_id=web))
        self.assertEqual(hook(tool_name="web_search", args={"query": "ประวัติ สมมติ ตัวอย่างดี"}, session_id=web)["action"], "block")
        self.assertEqual(hook(tool_name="web_extract", args={"urls": ["http://127.0.0.1/"]}, session_id=web)["action"], "block")
        self.assertIsNone(hook(tool_name="web_search", args={"query": "ประวัติ สมมติ ตัวอย่างดี"}, session_id="telegram:1"))
        self.assertIsNone(hook(tool_name="terminal", args={"command": "x"}, session_id=web))


if __name__ == "__main__":
    unittest.main()
